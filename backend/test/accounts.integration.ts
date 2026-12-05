import assert from 'node:assert/strict';
import { once } from 'node:events';
import type { Server } from 'node:http';
import { after, before, test } from 'node:test';
import { SMTPServer } from 'smtp-server';
import { Pool } from 'pg';

const dbUrl = process.env.TEST_DATABASE_URL;
if (!dbUrl) throw new Error('Set TEST_DATABASE_URL to an isolated, migrated PostgreSQL database.');
const run = crypto.randomUUID();
const origin = 'http://localhost:5173';
const password = 'A long test password only';
const mail: string[] = [];
let server: Server;
let smtp: SMTPServer;
let base: string;
let database: Pool | undefined;
let companyA: string;
let companyB: string;
let adminA: string;
let adminB: string;
let employee: string;
let adminId: string;
let employeeId: string;
const adminEmail = `admin-${run}@example.test`;
const employeeEmail = `employee-${run}@example.test`;

before(async () => {
  smtp = new SMTPServer({
    disabledCommands: ['STARTTLS', 'AUTH'], authOptional: true,
    onData(stream, _session, callback) {
      let content = '';
      stream.on('data', chunk => { content += chunk; });
      stream.on('end', () => { mail.push(content.replace(/=\r?\n/g, '')); callback(); });
    },
  });
  await new Promise<void>(resolve => smtp.listen(0, '127.0.0.1', resolve));
  const smtpAddress = smtp.server.address();
  assert(smtpAddress && typeof smtpAddress !== 'string');
  Object.assign(process.env, {
    DATABASE_URL: dbUrl, NODE_ENV: 'test', ACCOUNT_FRONTEND_URL: origin + '/ColorCosmetic/',
    SMTP_URL: `smtp://127.0.0.1:${smtpAddress.port}`, MAIL_FROM: 'color@example.test',
  });
  const { app } = await import('../src/app.js');
  database = (await import('../src/models/database.js')).database;
  server = app.listen(0, '127.0.0.1');
  await once(server, 'listening');
  const address = server.address();
  assert(address && typeof address !== 'string');
  base = `http://127.0.0.1:${address.port}/api/account`;
});

after(async () => {
  if (server) await new Promise<void>(resolve => server.close(() => resolve()));
  await database?.end();
  if (smtp) await new Promise<void>(resolve => smtp.close(resolve));
});

function request(path: string, { method = 'GET', body, cookie, requestOrigin = origin }: {
  method?: string; body?: object; cookie?: string; requestOrigin?: string;
} = {}) {
  return fetch(base + path, {
    method, headers: {
      Origin: requestOrigin, ...(body ? { 'Content-Type': 'application/json' } : {}), ...(cookie ? { Cookie: cookie } : {}),
    }, body: body ? JSON.stringify(body) : undefined,
  });
}
function cookieFrom(response: Response) {
  const header = response.headers.get('set-cookie');
  assert(header?.includes('HttpOnly'));
  assert(header?.includes('SameSite=Lax'));
  return header!.split(';')[0];
}
async function register(name: string, email: string) {
  const response = await request('/signup', { method: 'POST', body: {
    companyName: name, companyEmail: email, firstName: 'Test', lastName: 'Admin', email, password, confirmation: password,
  } });
  assert.equal(response.status, 201);
  return { cookie: cookieFrom(response), id: (await response.json()).companyId as string };
}
async function emailToken(action: string) {
  for (let i = 0; i < 30; i++) {
    const message = mail.find(value => value.includes(`/account/${action}/`));
    const found = message?.match(new RegExp(`/account/${action}/([\\w-]{43})`));
    if (found) return found[1];
    await new Promise(resolve => setTimeout(resolve, 100));
  }
  throw new Error(`No ${action} message was received`);
}

test('registration creates independent administrators, sessions are protected, and company guesses are denied', async () => {
  const a = await register(`Company A ${run}`, adminEmail);
  const b = await register(`Company B ${run}`, `other-${run}@example.test`);
  companyA = a.id; companyB = b.id; adminA = a.cookie; adminB = b.cookie;
  assert.notEqual(companyA, companyB);
  assert.equal((await request('/me')).status, 401);
  const profile = await (await request('/me', { cookie: adminA })).json();
  adminId = profile.user.id;
  assert.deepEqual(profile.memberships, [{ id: companyA, name: `Company A ${run}`, role: 'administrator' }]);
  assert.equal((await request(`/companies/${companyB}`, { cookie: adminA })).status, 404);
  assert.equal((await request(`/companies/${companyA}`, { cookie: adminB })).status, 404);
  const body = { name: 'Unauthorized rename', email: adminEmail, contact: '', description: '' };
  assert.equal((await request(`/companies/${companyB}`, { method: 'PATCH', cookie: adminA, body })).status, 404);
  assert.equal((await request(`/companies/${companyA}`, { method: 'PATCH', cookie: adminA, body, requestOrigin: '' })).status, 403);
  assert.equal((await request('/login', { method: 'POST', body: { email: adminEmail, password: 'incorrect' } })).status, 401);
  assert.equal((await request('/signup', { method: 'POST', body: {
    companyName: `Company A ${run}`, companyEmail: adminEmail, firstName: 'Test', lastName: 'Duplicate',
    email: adminEmail, password, confirmation: password,
  } })).status, 409);
});

test('a delivered invitation is single-use, grants the correct role, and cannot grant admin capabilities', async () => {
  const invitation = await request(`/companies/${companyA}/invitations`, { method: 'POST', cookie: adminA,
    body: { email: employeeEmail, role: 'developer' } });
  assert.equal(invitation.status, 201);
  const pending = await (await request(`/companies/${companyA}`, { cookie: adminA })).json();
  assert.equal(pending.pending[0].email, employeeEmail);
  const key = await emailToken('invitation');
  const body = { token: key, profile: { firstName: 'Invited', lastName: 'Developer', jobTitle: 'Chemist', password, confirmation: password } };
  const joined = await request('/invitations/accept', { method: 'POST', body });
  assert.equal(joined.status, 200);
  assert.equal((await joined.json()).companyId, companyA);
  employee = cookieFrom(joined);
  assert.equal((await request('/invitations/accept', { method: 'POST', body })).status, 400);
  const profile = await (await request('/me', { cookie: employee })).json();
  employeeId = profile.user.id;
  assert.deepEqual(profile.memberships, [{ id: companyA, name: `Company A ${run}`, role: 'developer' }]);
  assert.equal((await request(`/companies/${companyB}`, { cookie: employee })).status, 404);
  assert.equal((await request(`/companies/${companyA}/invitations`, { method: 'POST', cookie: employee,
    body: { email: 'other@example.test', role: 'administrator' } })).status, 403);
  assert.equal((await request(`/companies/${companyA}/members/${adminId}`, { method: 'PATCH', cookie: adminA, body: { remove: true } })).status, 409);
  assert.equal((await request(`/companies/${companyA}/members/${employeeId}`, { method: 'PATCH', cookie: adminA, body: { role: 'manager' } })).status, 204);
  assert.equal((await request(`/companies/${companyA}/members/${employeeId}`, { method: 'PATCH', cookie: adminA, body: { remove: true } })).status, 204);
  assert.equal((await request(`/companies/${companyA}`, { cookie: employee })).status, 404);
});

test('password reset consumes the email token and invalidates prior sessions', async () => {
  assert.equal((await request('/reset-request', { method: 'POST', body: { email: adminEmail } })).status, 202);
  const key = await emailToken('reset');
  const replacement = 'A different strong test password';
  const body = { token: key, password: replacement, confirmation: replacement };
  assert.equal((await request('/reset', { method: 'POST', body })).status, 204);
  assert.equal((await request('/reset', { method: 'POST', body })).status, 400);
  assert.equal((await request('/me', { cookie: adminA })).status, 401);
  const login = await request('/login', { method: 'POST', body: { email: adminEmail, password: replacement } });
  assert.equal(login.status, 204);
  const updatedCookie = cookieFrom(login);
  assert.equal((await request('/logout', { method: 'POST', cookie: updatedCookie })).status, 204);
  assert.equal((await request('/me', { cookie: updatedCookie })).status, 401);
});

test('project endpoints enforce both membership and project roles', async () => {
  const pathA = `/companies/${companyA}/projects`;
  const pathB = `/companies/${companyB}/projects`;
  const project = { name: 'Private project', category: 'Lipstick', description: 'Company A only', status: 'development' };
  const login = await request('/login', { method: 'POST', body: { email: adminEmail, password: 'A different strong test password' } });
  const session = cookieFrom(login);
  assert.equal((await request(pathA)).status, 401);
  assert.equal((await request(pathA, { method: 'POST', cookie: session, body: { ...project, company_id: companyB } })).status, 400);
  const created = await request(pathA, { method: 'POST', cookie: session, body: project });
  assert.equal(created.status, 201);
  const { id } = await created.json();
  assert.equal((await request(pathA, { cookie: adminB })).status, 404);
  assert.equal((await request(`${pathB}/${id}`, { method: 'PATCH', cookie: adminB, body: project })).status, 404);
  assert.deepEqual(await (await request(pathB, { cookie: adminB })).json(), []);
  assert.equal((await request(`${pathA}/${id}`, { method: 'PATCH', cookie: session, body: { ...project, status: 'review' } })).status, 200);
  assert.equal((await request(`${pathA}/${id}`, { method: 'PATCH', cookie: employee, body: project })).status, 404);
  const invite = await request(`/companies/${companyA}/invitations`, { method: 'POST', cookie: session,
    body: { email: employeeEmail, role: 'viewer' } });
  assert.equal(invite.status, 201);
  const key = mail.at(-1)?.match(/\/account\/invitation\/([\w-]{43})/)?.[1];
  assert(key);
  const rejoined = await request('/invitations/accept', { method: 'POST', cookie: employee, body: { token: key } });
  assert.equal(rejoined.status, 200);
  const viewer = cookieFrom(rejoined);
  assert.equal((await request(pathA, { cookie: viewer })).status, 200);
  assert.equal((await request(pathA, { method: 'POST', cookie: viewer, body: project })).status, 403);
  assert.equal((await request(pathB, { cookie: viewer })).status, 404);
});
