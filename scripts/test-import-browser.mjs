import assert from 'node:assert/strict';
import { chromium } from 'playwright-core';

const base = process.env.COMPANY_TEST_BASE_URL;
const fixture = process.env.PPTX_TEST_FILE;
if (!base || !['localhost', '127.0.0.1'].includes(new URL(base).hostname) || !fixture) {
  throw new Error('Set COMPANY_TEST_BASE_URL to a disposable loopback application and PPTX_TEST_FILE to the synthetic fixture.');
}
const browser = await chromium.launch({
  executablePath: process.env.CHROMIUM_PATH,
  chromiumSandbox: process.env.CHROMIUM_DISABLE_SANDBOX !== '1',
});
try {
  const page = await browser.newPage();
  const suffix = crypto.randomUUID().slice(0, 8);
  const email = `import-${suffix}@example.test`;
  await page.goto(base);
  await page.getByRole('link', { name: 'Create Company Account', exact: true }).click();
  for (const [field, value] of Object.entries({
    'Company name': `Import fixture ${suffix}`, 'Company email': email, 'First name': 'Import', 'Last name': 'Tester',
    'Administrator email': email, Password: 'A long browser test password', 'Confirm password': 'A long browser test password',
  })) await page.getByLabel(field, { exact: true }).fill(value);
  await page.getByRole('button', { name: 'Create Company Account', exact: true }).click();
  await page.getByRole('button', { name: 'Create Project', exact: true }).click();
  const project = page.locator('form').filter({ has: page.getByRole('button', { name: 'Save Project' }) });
  await project.getByLabel('Project name', { exact: true }).fill('Import staging');
  await project.getByLabel('Category', { exact: true }).fill('Lipstick');
  await project.getByLabel('Description', { exact: true }).fill('Synthetic test only');
  await page.getByRole('button', { name: 'Save Project' }).click();
  await page.getByRole('heading', { name: 'Import staging' }).waitFor();
  await page.getByText('PowerPoint import', { exact: true }).click();
  await page.getByLabel('Destination project').selectOption({ label: 'Import staging' });
  await page.getByLabel('PowerPoint file').setInputFiles(fixture);
  await page.getByRole('button', { name: 'Upload for review' }).click();
  const duplicate = page.getByRole('article').filter({ has: page.getByRole('heading', { name: /^ROSCOSQ134/ }) });
  const fresh = page.getByRole('article').filter({ has: page.getByRole('heading', { name: /^ROSCOSQ135/ }) });
  await duplicate.getByText('Repeated item number.', { exact: false }).waitFor();
  await duplicate.getByLabel('Import decision').selectOption('skip');
  await duplicate.getByRole('button', { name: 'Save review decision' }).click();
  await fresh.getByLabel('Import decision').selectOption('create');
  await fresh.getByLabel('Product name').fill('Reviewed fixture item');
  await fresh.getByLabel('I reviewed the original slides and visual annotations').check();
  await fresh.getByRole('button', { name: 'Add visual decision' }).click();
  await fresh.getByLabel('Shade or annotation label').fill('Red X candidate');
  await fresh.getByLabel('Visual disposition').selectOption('excluded');
  await fresh.getByRole('button', { name: 'Save review decision' }).click();
  page.once('dialog', dialog => dialog.accept());
  await page.getByRole('button', { name: 'Commit import' }).click();
  await page.getByRole('status').filter({ hasText: /^committed$/ }).waitFor();
  await fresh.getByText('Saved visual decisions', { exact: true }).click();
  await fresh.getByText(/Red X candidate · excluded/).waitFor();
  await page.getByText('Product and color workspace', { exact: true }).click();
  await page.getByText('ROSCOSQ135 · Reviewed fixture item', { exact: true }).waitFor();
  assert.equal(await page.getByText(/^ROSCOSQ134 ·/).filter({ visible: true }).count(), 1);
  console.log('PASS synthetic upload, duplicate review, editable import, commit, and company catalog visibility');
} finally {
  await browser.close();
}
