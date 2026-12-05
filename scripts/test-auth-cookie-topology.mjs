import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { createHash, X509Certificate } from 'node:crypto';
import { once } from 'node:events';
import { mkdtemp, readFile, rm } from 'node:fs/promises';
import { createServer } from 'node:https';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { test } from 'node:test';
import { chromium } from 'playwright-core';

test('production cookies work on same-site and same-origin HTTPS and are blocked cross-site', async () => {
  const testDatabase = process.env.TEST_DATABASE_URL;
  assert(testDatabase && ['localhost', '127.0.0.1', '[::1]'].includes(new URL(testDatabase).hostname),
    'Set TEST_DATABASE_URL to a disposable, migrated loopback PostgreSQL database.');
  const directory = await mkdtemp(join(tmpdir(), 'cc-cookie-test-'));
  const key = join(directory, 'key.pem');
  const cert = join(directory, 'cert.pem');
  const seenCookies = [];
  let app, browser, database, server;
  const hosts = {
    frontend: 'app.color.test',
    api: 'api.color.test',
    renderFrontend: 'color-cosmetic-web.onrender.com',
    renderApi: 'color-cosmetics-api.onrender.com',
  };

  try {
    execFileSync('openssl', ['req', '-x509', '-newkey', 'rsa:2048', '-nodes', '-days', '1',
      '-subj', '/CN=Color Cosmetics Test', '-keyout', key, '-out', cert], { stdio: 'ignore' });
    const certificate = await readFile(cert);
    const publicKey = new X509Certificate(certificate).publicKey.export({ type: 'spki', format: 'der' });
    const pin = createHash('sha256').update(publicKey).digest('base64');
    server = createServer({ cert: certificate, key: await readFile(key) }, (request, response) => {
      if (request.url === '/') return response.end('Local cookie test');
      if (request.url === '/api/account/me') {
        seenCookies.push(Boolean(request.headers.cookie?.includes('__Host-color-session=')));
      }
      app(request, response);
    });
    server.listen(0, '127.0.0.1');
    await once(server, 'listening');
    const origin = host => `https://${host}:${server.address().port}`;
    Object.assign(process.env, {
      NODE_ENV: 'production',
      DATABASE_URL: testDatabase,
      FRONTEND_ORIGINS: [origin(hosts.frontend), origin(hosts.renderFrontend)].join(','),
      ACCOUNT_FRONTEND_URL: origin(hosts.frontend),
    });
    ({ app } = await import('../backend/dist/app.js'));
    ({ database } = await import('../backend/dist/models/database.js'));
    browser = await chromium.launch({
      executablePath: process.env.CHROMIUM_PATH,
      chromiumSandbox: process.env.CHROMIUM_DISABLE_SANDBOX !== '1',
      args: ['--no-proxy-server', `--ignore-certificate-errors-spki-list=${pin}`,
        `--host-resolver-rules=${Object.values(hosts).map(host => `MAP ${host} 127.0.0.1`).join(', ')}`],
    });

    const password = 'Cookie integration test password';
    const email = `test-${crypto.randomUUID()}@example.test`;
    async function call(page, api, route, body) {
      return page.evaluate(async ({ url, body }) => {
        const response = await fetch(url, {
          credentials: 'include',
          ...(body === undefined ? {} : {
            method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body),
          }),
        });
        return response.status;
      }, { url: `${origin(api)}/api/account/${route}`, body });
    }

    for (const [frontend, api, expectedStatus] of [
      [hosts.frontend, hosts.api, 200],
      [hosts.frontend, hosts.frontend, 200],
      [hosts.renderFrontend, hosts.renderApi, 401],
    ]) {
      const context = await browser.newContext();
      try {
        const page = await context.newPage();
        await page.goto(origin(frontend));
        if (api === hosts.api) {
          assert.equal(await call(page, api, 'signup', {
            companyName: `Cookie test ${crypto.randomUUID()}`, companyEmail: email, firstName: 'Cookie',
            lastName: 'Test', email, password, confirmation: password,
          }), 201);
          assert.equal(await call(page, api, 'me'), 200);
          assert.equal(await call(page, api, 'logout', {}), 204);
          assert.equal(await call(page, api, 'me'), 401);
        }

        const loginResponse = page.waitForResponse(response =>
          response.url().endsWith('/api/account/login') && response.request().method() === 'POST');
        assert.equal(await call(page, api, 'login', { email, password }), 204);
        const cookie = (await (await loginResponse).headersArray()).find(header => header.name.toLowerCase() === 'set-cookie')?.value;
        assert(cookie?.startsWith('__Host-color-session='));
        for (const attribute of ['Secure', 'HttpOnly', 'SameSite=Lax', 'Path=/']) {
          assert(cookie.split(';').map(part => part.trim()).includes(attribute), `Missing ${attribute}`);
        }
        assert(!/;\s*Domain=/i.test(cookie));
        const stored = (await context.cookies(origin(api))).some(entry => entry.name === '__Host-color-session');
        assert.equal(stored, expectedStatus === 200, `Cookie storage for ${frontend} → ${api}`);
        assert.equal(await call(page, api, 'me'), expectedStatus);
        assert.equal(seenCookies.at(-1), expectedStatus === 200, `Cookie delivery for ${frontend} → ${api}`);
      } finally {
        await context.close();
      }
    }
  } finally {
    await browser?.close();
    if (server?.listening) await new Promise(resolve => server.close(resolve));
    await database?.end();
    await rm(directory, { recursive: true, force: true });
  }
});
