import assert from 'node:assert/strict';
import { chromium } from 'playwright-core';

const url = process.env.COMPANY_TEST_BASE_URL;
if (!url) throw new Error('Set COMPANY_TEST_BASE_URL to the frontend connected to an isolated test API and database.');
const browser = await chromium.launch({
  executablePath: process.env.CHROMIUM_PATH,
  chromiumSandbox: process.env.CHROMIUM_DISABLE_SANDBOX !== '1',
});
const suffix = crypto.randomUUID().slice(0, 8);

async function signup(page, label) {
  await page.goto(url);
  await page.getByRole('link', { name: 'Create Company Account', exact: true }).click();
  const company = `${label} ${suffix}`;
  for (const [field, value] of Object.entries({
    'Company name': company, 'Company email': `${label}-company-${suffix}@example.test`,
    'First name': 'Browser', 'Last name': 'Tester', 'Administrator email': `${label}-admin-${suffix}@example.test`,
    Password: 'A long browser test password', 'Confirm password': 'A long browser test password',
  })) await page.getByLabel(field, { exact: true }).fill(value);
  await page.getByRole('button', { name: 'Create Company Account', exact: true }).click();
  await page.getByRole('heading', { name: company }).waitFor();
  return page.url();
}

try {
  const a = await browser.newPage();
  const b = await browser.newPage();
  const pathA = await signup(a, 'A');
  const pathB = await signup(b, 'B');
  await a.getByRole('button', { name: 'Create Project', exact: true }).click();
  await a.getByLabel('Project name', { exact: true }).fill('Private browser project');
  await a.getByLabel('Category', { exact: true }).fill('Lipstick');
  await a.locator('form').filter({ has: a.getByRole('button', { name: 'Save Project' }) }).getByLabel('Description').fill('Private company fixture');
  await a.getByRole('button', { name: 'Save Project' }).click();
  await a.getByRole('heading', { name: 'Private browser project' }).waitFor();
  await a.reload();
  await a.getByRole('heading', { name: 'Private browser project' }).waitFor();
  await a.getByText('Product and color workspace', { exact: true }).click();
  const catalog = a.locator('section').filter({ has: a.getByRole('heading', { name: 'Product development', exact: true }) });
  await catalog.getByRole('button', { name: 'Add record' }).click();
  await catalog.getByLabel('Project', { exact: true }).selectOption({ label: 'Private browser project' });
  await catalog.getByLabel('Item number').fill('26909');
  await catalog.getByLabel('Product name').fill('Satin Lipstick');
  await catalog.getByLabel('Category', { exact: true }).fill('Lipstick');
  await catalog.getByRole('button', { name: 'Save record' }).click();
  await catalog.getByText('26909 · Satin Lipstick', { exact: true }).waitFor();
  await a.reload();
  await a.getByText('Product and color workspace', { exact: true }).click();
  await catalog.getByText('26909 · Satin Lipstick', { exact: true }).waitFor();
  await catalog.getByRole('button', { name: 'Edit record' }).click();
  await catalog.getByLabel('Product name').fill('Satin Lipstick Updated');
  await catalog.getByRole('button', { name: 'Save record' }).click();
  await catalog.getByText('26909 · Satin Lipstick Updated', { exact: true }).waitFor();
  console.log('PASS signed-in dashboard creates, reloads, and edits a PostgreSQL product item');
  await b.goto(pathA);
  await b.getByRole('alert').getByText('Company not found.').waitFor();
  await a.goto(pathB);
  await a.getByRole('alert').getByText('Company not found.').waitFor();

  const guest = await browser.newPage();
  await guest.goto(pathA);
  await guest.getByRole('heading', { name: 'Log In' }).waitFor();
  const accountRequests = [];
  guest.on('request', request => { if (request.url().includes('/api/account')) accountRequests.push(request.url()); });
  await guest.getByRole('link', { name: 'Try Demo' }).click();
  await guest.getByText('Demo Mode', { exact: true }).waitFor();
  await guest.getByRole('link', { name: 'Projects', exact: true }).click();
  await guest.getByRole('heading', { name: 'Projects', exact: true }).waitFor();
  assert.equal(await guest.getByText('Private browser project', { exact: true }).count(), 0);
  assert.deepEqual(accountRequests, []);

  await a.goto(pathA);
  await a.getByRole('button', { name: 'Log Out' }).click();
  await a.getByRole('heading', { name: 'Log In' }).waitFor();
  await a.goto(pathA);
  await a.getByRole('heading', { name: 'Log In' }).waitFor();
  await a.getByLabel('Email', { exact: true }).fill(`A-admin-${suffix}@example.test`);
  await a.getByLabel('Password', { exact: true }).fill('A long browser test password');
  await a.getByRole('button', { name: 'Log In', exact: true }).click();
  await a.getByRole('heading', { name: 'Private browser project' }).waitFor();
  await a.reload();
  await a.getByRole('heading', { name: 'Private browser project' }).waitFor();
  await a.getByRole('button', { name: 'Log Out' }).click();
  await a.getByRole('heading', { name: 'Log In' }).waitFor();
  console.log('PASS browser signup, login, session refresh, private projects, two-company denial, demo isolation, and logout');
} finally {
  await browser.close();
}
