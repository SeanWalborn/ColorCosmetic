import { chromium } from 'playwright-core';
import assert from 'node:assert/strict';
import { mkdtemp } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

const browser = await chromium.launch({
  executablePath: process.env.CHROMIUM_PATH,
  chromiumSandbox: process.env.CHROMIUM_DISABLE_SANDBOX !== '1',
});
const context = await browser.newContext();
const page = await context.newPage();
const errors = [];
page.on('pageerror', error => errors.push(error.message));
const base = process.env.DEMO_BASE_URL ?? 'http://127.0.0.1:5173/ColorCosmetic/';
const artifacts = await mkdtemp(join(tmpdir(), 'color-cosmetics-test-'));
const wait = async (text, root = page) => { await root.getByText(text, { exact: true }).first().waitFor(); };
const click = (name, root = page) => root.getByRole('button', { name, exact: true }).click();
const fill = (label, value, root = page) => root.getByLabel(label, { exact: true }).fill(value);
const option = (label, value, root = page) => root.getByLabel(label, { exact: true }).selectOption(value);
const dialog = () => page.getByRole('dialog');
const go = async path => page.goto(base + '#/' + path);
const log = message => console.log('PASS', message);

try {
  await page.goto(base);
  await wait('Manage every shade from reference to approval.');
  await page.getByRole('link', { name: 'Try Demo' }).click();
  await wait('Demo Mode');
  await wait('Welcome back, Alex.');
  await go('projects/summer-lip/items/demo-item-26909');
  await wait('Item #26909 · Satin Lipstick');
  log('public homepage opens the interactive seeded demo');

  const exitDemo = async () => {
    const toolbar = page.locator('.demo-toolbar');
    const controls = await toolbar.locator('a, button').evaluateAll(nodes => nodes.map(node => {
      const style = getComputedStyle(node);
      return [style.height, style.padding, style.backgroundColor, style.border, style.color];
    }));
    assert.equal(controls.length, 3);
    assert.equal(new Set(controls.map(JSON.stringify)).size, 1);
    assert.equal(controls[0][0], '44px');
    assert.equal(await page.locator('main').evaluate(el => getComputedStyle(el).borderTop), '2px solid rgb(188, 48, 57)');
    await page.evaluate(() => window.scrollTo(0, document.body.scrollHeight));
    await page.waitForFunction(() => document.querySelector('.demo-toolbar strong').getBoundingClientRect().top >= 0);
    const before = await page.evaluate(() => localStorage.getItem('color-cosmetics-workspace-v1'));
    await page.getByRole('link', { name: 'Back to Home', exact: true }).click();
    await wait('Manage every shade from reference to approval.');
    assert.equal(new URL(page.url()).hash, '#/');
    assert.equal(await page.evaluate(() => localStorage.getItem('color-cosmetics-workspace-v1')), before);
  };
  await exitDemo();
  await go('projects/summer-lip/items/demo-item-26909');
  await wait('Item #26909 · Satin Lipstick');

  await page.evaluate(() => {
    const key = 'color-cosmetics-workspace-v1';
    const state = JSON.parse(localStorage.getItem(key));
    delete state.items;
    delete state.samples;
    localStorage.setItem(key, JSON.stringify(state));
  });
  await page.reload();
  await wait('Item not found');
  await go('demo');
  await click('Create Project');
  await fill('Project name', 'Summer Collection', dialog());
  await fill('Company', 'Aurelia Beauty', dialog());
  await fill('Description', 'Customer workflow test project', dialog());
  await fill('Project members', 'Alex Morgan', dialog());
  await click('Create Project', dialog());
  await go('projects');
  const projectCard = page.getByRole('article').filter({ has: page.getByRole('heading', { name: 'Summer Collection', exact: true }) });
  await projectCard.getByRole('link', { name: 'Summer Collection', exact: true }).click();
  const projectPath = page.url().split('#/')[1];
  await wait('Summer Collection');
  log('legacy workspace opens and retains existing projects; local project creation works');

  async function createItem(number, name) {
    await go(projectPath);
    await click('Add Item');
    await fill('Item number', number, dialog());
    await fill('Product name', name, dialog());
    await fill('Product category', 'Lipstick', dialog());
    await fill('Description', 'A customer workflow test product', dialog());
    await click('Save Item', dialog());
    await page.getByRole('link', { name: new RegExp('Item #' + number) }).click();
    await page.getByRole('heading', { name: new RegExp('Item #' + number) }).waitFor();
    return page.url().split('#/')[1];
  }

  async function linkColor(search, id, name) {
    await click('Link Existing Color');
    await fill('Search library colors', search, dialog());
    await option('Library color', id, dialog());
    if (name) await fill('Item color name', name, dialog());
    await click('Confirm Color Link', dialog());
    await dialog().waitFor({ state: 'hidden' });
  }
  const firstItem = await createItem('26909', 'Satin Lipstick');
  await linkColor('Pantone 202 C', 'LIP-001');
  await linkColor('LIP-002', 'LIP-002');
  await linkColor('Rosewood', 'LIP-003');
  assert.equal(await page.locator('details.item-selection').count(), 3);
  await page.locator('details.item-selection summary').first().click();
  await click('Edit Selection');
  await fill('Formula version', '2', dialog());
  await click('Add Ingredient', dialog());
  await fill('Ingredient name', 'Castor oil', dialog());
  await fill('Description', 'Pigment dispersion and glide', dialog());
  await click('Save Selection', dialog());
  await wait('Castor oil');
  await page.getByText('Record Production Run', { exact: true }).click();
  await fill('Production date', '2026-11-01');
  await fill('Batch or order reference', 'BATCH-26909');
  await click('Save Production Run');
  await wait('BATCH-26909');
  assert.equal(await page.locator('details.item-selection').count(), 3);
  log('production run records remain separate from color selections');

  const secondItem = await createItem('25438', 'Tinted Lip Oil');
  await linkColor('26909', 'LIP-001', 'Watermelon Dew');
  await go('colors/LIP-001');
  const usage = page.locator('section').filter({ has: page.getByRole('heading', { name: 'Used In Other Items', exact: true }) });
  await wait('2 items', usage);
  await wait('Item #26909 · Satin Lipstick', usage);
  await wait('Item #25438 · Tinted Lip Oil', usage);
  log('three selections, Pantone and item number search, ingredient editing, and distinct shared-color usages');

  async function addSample(factory, sequence, appearance, notes) {
    await click('Add Factory Sample');
    await fill('Factory name', factory, dialog());
    await fill('Sample number', 'S-' + sequence, dialog());
    await dialog().getByLabel('Associated item color selection').selectOption({ label: 'Item #26909 · Color #1 · Guava Kiss' });
    await fill('Formula identifier', 'FORM-' + factory, dialog());
    await option('Appearance', appearance, dialog());
    await fill('Appearance notes', notes, dialog());
    await click('Save Sample Revision', dialog());
    await dialog().waitFor({ state: 'hidden' });
  }
  await addSample('Lanxi', 1, 'Too pink', 'Pink undertone');
  await addSample('Meko', 2, 'Too brown', 'Brown undertone');
  await addSample('Coco', 3, 'Matches reference', 'Closest visual match');
  await page.getByRole('checkbox', { name: 'Compare Lanxi' }).check();
  await page.getByRole('checkbox', { name: 'Compare Coco' }).check();
  await wait('Selected Samples');
  const sampleCard = (factory) => page.locator('article').filter({ has: page.getByRole('heading', { name: new RegExp('^' + factory + ' · S-') }) });
  await click('New Revision', sampleCard('Lanxi'));
  await fill('Formula identifier', 'LANXI-TWO', dialog());
  await click('Save Sample Revision', dialog());
  assert.match(await sampleCard('Lanxi').innerText(), /Revision 2/);
  assert.match(await sampleCard('Meko').innerText(), /Revision 1/);
  await click('Approve Sample', sampleCard('Coco'));
  await wait('Approved by Alex Morgan', sampleCard('Coco'));
  log('three factory records, multi-sample comparison, independent revision and approval');

  const png = await page.evaluate(() => {
    const canvas = document.createElement('canvas');
    canvas.width = canvas.height = 12;
    const context = canvas.getContext('2d');
    context.fillStyle = '#862633';
    context.fillRect(0, 0, 12, 12);
    return canvas.toDataURL('image/png').split(',')[1];
  });
  await page.locator('#reference-file-input').setInputFiles({ name: 'invalid.txt', mimeType: 'text/plain', buffer: Buffer.from('invalid image') });
  await page.getByRole('alert').getByText(/use JPEG, PNG, or WebP/).waitFor();
  for (const [factory, sample, revision] of [['Lanxi', 1, 2], ['Meko', 2, 1], ['Coco', 3, 1]]) {
    await page.locator('#reference-file-input').setInputFiles({ name: factory + '.png', mimeType: 'image/png', buffer: Buffer.from(png, 'base64') });
    await fill('Image description', factory + ' drawdown');
    await click('Link to Existing Color');
    await fill('Search library colors', 'Pantone 202 C');
    await option('Library color', 'LIP-001');
    await page.getByLabel('Associated item color selection', { exact: true }).selectOption({ label: 'Item #26909 · Color #1 · Guava Kiss' });
    await page.getByLabel('Factory sample revision').selectOption({ label: factory + ' · S-' + sample + ' · Revision ' + revision });
    await fill('Supplier or factory', factory);
    await fill('Sample notes', 'Fixture photography for ' + factory);
    await click('Save Images');
    await wait('1 image saved to this browser.');
    await page.getByRole('button', { name: 'View image: ' + factory + ' drawdown' }).waitFor();
  }
  await go(firstItem);
  await page.locator('details.item-selection summary').first().click();
  await wait('Approved Factory Samples');
  await wait('Coco · S-3 · Revision 1 · Formula FORM-Coco');
  await page.getByRole('button', { name: 'View image: Coco drawdown' }).click();
  await dialog().getByRole('heading', { name: 'Coco drawdown' }).waitFor();
  await click('Close image preview', dialog());
  log('three photos indexed by library, item selection, and factory revision; approved sample and preview work');

  await go('colors/LIP-001');
  const photo = page.locator('.uploaded-image-card').filter({ has: page.getByRole('button', { name: 'View image: Meko drawdown' }) });
  await click('Edit Image Associations', photo);
  await click('Remove Color Association');
  await click('Save Associations');
  await wait('Image details saved.');
  await photo.waitFor();
  await go(firstItem);
  await page.locator('details.item-selection summary').first().click();
  await page.getByRole('button', { name: 'View image: Coco drawdown' }).waitFor();
  assert.equal(await page.getByRole('button', { name: 'View image: Meko drawdown' }).count(), 0);
  log('removing a photo association preserves the original file and removes it from the item gallery');

  await go('reports');
  await page.getByLabel('Select project').selectOption({ label: 'Summer Collection — Aurelia Beauty' });
  await click('Generate Report');
  await wait('Product Items and Color Selections');
  await wait('Color #1 · Watermelon Dew');
  await wait('Coco · S-3 · Revision 1 · FORM-Coco · Approved');
  await page.evaluate(() => { window.print = () => document.documentElement.setAttribute('data-print-requested', 'yes'); });
  await click('Export / Save as PDF');
  assert.equal(await page.locator('html').getAttribute('data-print-requested'), 'yes');
  await page.pdf({ path: join(artifacts, 'report.pdf'), printBackground: true });
  log('report includes item names, linked colors, and factory approvals; print action and PDF rendering');

  await go('colors/LIP-001');
  await page.getByLabel('Simulated logged-in user').selectOption('sofia');
  assert.equal(await page.getByRole('button', { name: 'Approve Sample' }).count(), 0);
  await page.getByLabel('Simulated logged-in user').selectOption('alex');
  await page.reload();
  await wait('2 items');
  await go(secondItem);
  await page.locator('details.item-selection summary').first().click();
  page.once('dialog', confirm => confirm.accept());
  await click('Unlink Color');
  await wait('No color selections yet.');
  await go('colors/LIP-001');
  await wait('1 item');
  await page.getByRole('heading', { name: 'Guava Kiss' }).waitFor();
  await page.setViewportSize({ width: 390, height: 844 });
  assert.equal(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth), true);
  await exitDemo();
  await go('colors/LIP-001');
  await wait('Guava Kiss');
  log('desktop item and mobile color details exit to home without changing demo data');
  await click('Open navigation');
  await page.getByRole('navigation', { name: 'Main navigation' }).getByRole('link', { name: 'Projects' }).click();
  await page.getByRole('heading', { name: 'Projects', exact: true }).waitFor();
  log('reload, item unlink, master preservation, demo viewer controls, and mobile navigation');

  page.once('dialog', confirm => confirm.accept());
  await click('Reset Demo');
  await wait('Welcome back, Alex.');
  const state = await page.evaluate(() => JSON.parse(localStorage.getItem('color-cosmetics-workspace-v1')));
  assert(!state.projects.some(project => project.name === 'Summer Collection'));
  assert(state.items.some(item => item.id === 'demo-item-26909'));
  assert.deepEqual(errors, []);
  log('reset removes browser edits and restores fixtures with no uncaught page errors');
} finally {
  await browser.close();
}
