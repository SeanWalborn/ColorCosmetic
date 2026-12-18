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

async function testNavigation(page, dashboard) {
  const heading = name => page.getByRole('heading', { name, exact: true }).waitFor();
  const button = name => page.getByRole('button', { name, exact: true });
  const activity = page.locator('nav').getByRole('link', { name: 'Activity History' });
  await button('Create Project').waitFor();
  assert.equal(await page.getByText('Recent activity', { exact: true }).count(), 0);
  assert.equal(await page.locator('.company-activity').count(), 0);
  await activity.click();
  await heading('Activity History');
  const entry = page.locator('.company-activity li').filter({ hasText: 'Private browser project' });
  await entry.waitFor();
  assert.match(await entry.innerText(), /Browser Tester/);
  assert.match(await entry.innerText(), /insert|create/i);
  assert.ok(Date.parse(await entry.locator('time').getAttribute('datetime')));
  await page.goBack();
  await button('Create Project').waitFor();
  await page.goForward();
  await entry.waitFor();
  await page.reload();
  await entry.waitFor();
  await page.setViewportSize({ width: 390, height: 844 });
  await button('Open navigation').click();
  await activity.click();
  assert.ok(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth));
  await page.setViewportSize({ width: 1280, height: 800 });

  for (const route of ['login', 'signup']) {
    await page.goto(new URL('#/about/' + route, url).href);
    await page.waitForURL(dashboard);
    await button('Create Project').waitFor();
  }
  assert.equal(await page.locator('main').evaluate(el => getComputedStyle(el).borderTopWidth), '0px');
  await page.goto(url);
  const publicNav = page.getByRole('navigation', { name: 'Public navigation' });
  const homeDashboard = publicNav.getByRole('link', { name: 'Dashboard' });
  await homeDashboard.waitFor();
  assert.equal(await publicNav.getByText('Log In').count(), 0);
  await homeDashboard.click();
  await page.waitForURL(dashboard);
  await button('Create Project').waitFor();
  await page.goto(url);
  await publicNav.getByRole('button', { name: 'Log Out' }).click();
  await publicNav.getByText('Log In').waitFor();
  await page.goBack();
  await heading('Log In');
  for (const path of [dashboard, new URL('#/account/profile', url).href]) {
    await page.goto(path);
    await page.waitForURL(/#\/about\/login$/);
    await heading('Log In');
    assert.equal(await button('Create Project').count(), 0);
  }

  await page.goto(url);
  await page.route('**/api/account/me', route => route.abort('failed'));
  await page.getByRole('link', { name: 'Log In', exact: true }).click();
  await page.getByRole('alert').filter({ hasText: 'Cannot reach' }).waitFor();
  await page.unroute('**/api/account/me');
  const anonymous = page.waitForResponse(response => response.url().endsWith('/api/account/me'));
  await button('Retry connection').click();
  assert.equal((await anonymous).status(), 401);
  await heading('Log In');
  assert.equal(await page.getByRole('alert').count(), 0);
  await page.getByLabel('Email', { exact: true }).fill(`A-admin-${suffix}@example.test`);
  await page.getByLabel('Password', { exact: true }).fill('A long browser test password');
  await button('Log In').click();
  await page.waitForURL(dashboard);
  await button('Create Project').waitFor();
  await page.goBack();
  await page.waitForURL(url);
  await page.goForward();
  await heading('Private browser project');
  console.log('PASS activity, mobile layout, session restoration, auth redirects, logout and browser history');
}

async function run() {
  const chooser = await browser.newPage();
  await chooser.route('**/api/account/me', route => route.fulfill({ json: {
    user: { first_name: 'Fixture', last_name: 'User', email: 'fixture@example.test' },
    memberships: ['One', 'Two'].map(id => ({ id, name: id, role: 'viewer' })),
  } }));
  await chooser.goto(url);
  await chooser.getByRole('link', { name: 'Dashboard', exact: true }).click();
  await chooser.waitForURL(/#\/account\/profile$/);
  for (const name of ['One', 'Two']) await chooser.getByRole('link', { name: name + ' · viewer' }).waitFor();
  await chooser.close();
  console.log('PASS public dashboard preserves company selection for multiple memberships');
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
  const overview = a.getByRole('heading', { name: 'Workspace overview', exact: true });
  const sidebar = a.getByRole('navigation', { name: 'Company workspace navigation' });
  for (let visit = 0; visit <= 5; visit++) {
    if (visit) {
      await sidebar.getByRole('link', { name: 'Projects', exact: true }).click();
      await a.waitForURL(/section=projects$/);
      assert.equal(await overview.count(), 0);
      await sidebar.getByRole('link', { name: 'Dashboard' }).click();
    }
    await overview.first().waitFor();
    assert.equal(await overview.count(), 1);
    assert.deepEqual(await a.locator('.sample-grid a strong').allTextContents(), ['1', '0', '0', '0', '0']);
  }
  console.log('PASS five dashboard returns with a single overview and accurate counts');
  await testNavigation(a, pathA);
  if (process.argv.includes('--navigation-only')) return;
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
  const nav = a.getByRole('navigation', { name: 'Company workspace navigation' });
  await nav.getByRole('link', { name: 'Color Library' }).click();
  await a.getByRole('button', { name: 'Add record' }).click();
  await a.getByLabel('Internal color code').fill('BERRY-1');
  await a.getByLabel('Color name').fill('Berry Red');
  await a.getByLabel('Red', { exact: true }).fill('134');
  await a.getByLabel('Green', { exact: true }).fill('38');
  await a.getByLabel('Blue', { exact: true }).fill('51');
  assert.equal(await a.getByLabel('Target HEX').inputValue(), '#862633');
  await a.getByRole('button', { name: 'Save record' }).click();
  await a.getByText('BERRY-1 · Berry Red', { exact: true }).waitFor();
  await a.getByLabel('Search records').fill('unmatched');
  await a.getByText('No matching records.', { exact: true }).waitFor();
  await a.getByLabel('Search records').fill('');
  const workspacePath = new URL(pathA).hash.split('?')[0].replace('#/company/', '/api/account/companies/');
  const runName = await a.evaluate(async root => {
    const get = async resource => {
      const response = await fetch(`${root}/catalog/${resource}`, { credentials: 'include' });
      if (!response.ok) throw new Error(resource + ' failed');
      return response.json();
    };
    const add = async (resource, body) => {
      const response = await fetch(`${root}/catalog/${resource}`, {
        method: 'POST', credentials: 'include', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body),
      });
      if (!response.ok) throw new Error(resource + ' failed: ' + await response.text());
      return response.json();
    };
    const [item] = await get('items');
    const [color] = await get('colors');
    const supplier = await add('suppliers', { name: 'Synthetic supplier' });
    const approvedFactory = await add('factories', { name: 'Coco', supplier_id: supplier.id });
    const component = await add('components', { item_id: item.id, name: 'Lipstick pan', packaging: 'Refill tray' });
    const update = await fetch(`${root}/catalog/items/${item.id}`, {
      method: 'PATCH', headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ packaging: 'Twin-pan compact', vessel_details: 'Refillable shell', production_notes: 'Check signed drawdown' }),
    });
    if (!update.ok) throw new Error('Could not save product manufacturing metadata.');
    const formula = await add('formulas', { code: 'FORM-1', version: '1', supplier_id: supplier.id, factory_id: approvedFactory.id,
      ingredients: [{ name: 'Synthetic conditioning oil', description: 'Special finish', special: true }] });
    await add('formulas', { code: 'FORM-1', version: '2', supplier_id: supplier.id, factory_id: approvedFactory.id,
      ingredients: [{ name: 'Synthetic base oil', description: 'Trial finish' }] });
    const shade = await add('selections', { item_id: item.id, library_color_id: color.id, component_id: component.id, name: 'Berry shade', selection_number: 1, formula_id: formula.id });
    for (const [factoryName, appearance, hex] of [['Lanxi', 'too_dark', '#663333'], ['Meko', 'too_pink', '#AD536A'], ['Coco', 'matches_reference', '#862633']]) {
      const factory = factoryName === 'Coco' ? approvedFactory : await add('factories', { name: factoryName, supplier_id: supplier.id });
      const sample = await add('samples', { library_color_id: color.id, selection_id: shade.id, factory_id: factory.id, sample_number: factoryName + ' S1', product_type: 'Lipstick' });
      const revision = await add('revisions', { sample_id: sample.id, sample_date: '2026-11-05', formula_id: formula.id, appearance, approximate_hex: hex,
        status: factoryName === 'Coco' ? 'approved' : 'submitted' });
      if (factoryName === 'Lanxi') await add('revisions', {
        sample_id: sample.id, sample_date: '2026-11-09', formula_id: formula.id, appearance: 'too_saturated', notes: 'Second drawdown',
      });
      if (factoryName === 'Coco') {
        const image = await add('images', { description: 'Coco approved sample photo', sample_revision_id: revision.id });
        const png = Uint8Array.from(atob('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+jN1sAAAAASUVORK5CYII='), char => char.charCodeAt(0));
        const uploaded = await fetch(`${root}/catalog/images/${image.id}/file`, {
          method: 'POST', headers: { 'Content-Type': 'image/png' }, body: png,
        });
        if (!uploaded.ok) throw new Error('Could not attach the sample photograph.');
        await add('runs', {
        item_id: item.id, factory_id: factory.id, sample_revision_id: revision.id, batch_reference: 'BATCH-22',
        manufactured_on: '2026-11-08', status: 'completed', formula_id: formula.id, library_color_id: color.id,
      });
      }
    }
    return 'BATCH-22';
  }, workspacePath);
  await nav.getByRole('link', { name: 'Factory samples' }).click();
  await a.getByRole('checkbox', { name: 'Compare Lanxi S1' }).check();
  await a.getByRole('checkbox', { name: 'Compare Meko S1' }).check();
  await a.getByRole('checkbox', { name: 'Compare Coco S1' }).check();
  await a.getByRole('heading', { name: 'Factory sample comparison' }).waitFor();
  await a.getByRole('cell', { name: 'approved', exact: true }).waitFor();
  await nav.getByRole('link', { name: 'Production runs' }).click();
  await a.locator('strong').getByText(runName, { exact: true }).waitFor();
  await a.reload();
  await a.locator('strong').getByText(runName, { exact: true }).waitFor();
  await nav.getByRole('link', { name: 'Reports' }).click();
  await a.getByLabel('Report source').selectOption({ label: 'Private browser project' });
  await a.getByRole('button', { name: 'Generate company report' }).click();
  const report = a.getByRole('article', { name: 'Company report' });
  await report.getByText('Berry shade', { exact: true }).waitFor();
  await report.getByText('Coco', { exact: true }).first().waitFor();
  await a.evaluate(() => { window.print = () => { document.body.dataset.printRequested = 'yes'; }; });
  await a.getByRole('button', { name: 'Print / Save PDF' }).click();
  await a.locator('body[data-print-requested="yes"]').waitFor();
  const pdf = await a.pdf({ printBackground: true });
  assert.equal(pdf.subarray(0, 4).toString(), '%PDF');
  await a.getByRole('button', { name: 'Generate and save snapshot' }).click();
  await a.getByText('Report snapshot saved.', { exact: true }).waitFor();

  const fixture = await a.evaluate(async root => {
    const response = await fetch(root + '/catalog/items');
    const [item] = await response.json();
    const previous = await fetch(root + '/catalog/items', {
      method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({
        project_id: item.project_id, item_number: '25882', name: 'Prior lip collection', category: 'Lipstick',
      }),
    });
    if (!previous.ok) throw new Error('Could not create earlier product fixture.');
    const earlier = (await previous.json()).id;
    const [libraryColor] = await (await fetch(root + '/catalog/colors')).json();
    const olderShade = await fetch(root + '/catalog/selections', {
      method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({
        item_id: earlier, library_color_id: libraryColor.id, name: 'Earlier berry shade', selection_number: 1,
      }),
    });
    if (!olderShade.ok) throw new Error('Could not create earlier shade fixture.');
    const updated = await fetch(root + '/catalog/items/' + item.id, {
      method: 'PATCH', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ name: 'Current lipstick' }),
    });
    if (!updated.ok) throw new Error('Could not edit the current product fixture.');
    return { current: item.id, earlier, color: libraryColor.id };
  }, workspacePath);
  await a.reload();
  await a.getByRole('button', { name: 'Open snapshot' }).click();
  const savedReport = a.getByRole('article', { name: 'Company report' });
  await savedReport.getByText('Satin Lipstick Updated', { exact: true }).waitFor();
  assert.equal(await savedReport.getByText('Current lipstick', { exact: true }).count(), 0);
  const reportDownload = a.waitForEvent('download');
  await a.getByRole('link', { name: 'Download report' }).click();
  assert.match((await reportDownload).suggestedFilename(), /\.html$/);

  await nav.getByRole('link', { name: 'Product references' }).click();
  await a.getByRole('button', { name: 'Add record' }).click();
  await a.getByLabel('Product item', { exact: true }).selectOption(fixture.current);
  await a.getByLabel('Earlier product number or source text').fill('25882');
  await a.getByLabel('Relationship', { exact: true }).selectOption('reuse_colors');
  await a.getByRole('button', { name: 'Save record' }).click();
  await a.getByText('Unresolved reference', { exact: true }).waitFor();
  await a.getByRole('button', { name: 'Edit record' }).click();
  await a.getByLabel('Find earlier product').fill('25882');
  await a.getByLabel('Confirmed earlier product').selectOption(fixture.earlier);
  await a.getByRole('button', { name: 'Save record' }).click();
  await a.getByText('Unresolved reference', { exact: true }).waitFor({ state: 'hidden' });
  await a.getByText('Colors on the earlier product', { exact: true }).click();
  await a.getByRole('link', { name: 'Reuse color on this product' }).click();
  assert.equal(await a.getByLabel('Library color', { exact: true }).inputValue(), fixture.color);
  assert.equal(await a.getByLabel('Product item', { exact: true }).inputValue(), fixture.current);
  await a.getByLabel('Shade name').fill('Reused berry shade');
  await a.getByRole('button', { name: 'Save record' }).click();
  await a.locator('strong').getByText('Reused berry shade', { exact: true }).waitFor();
  await nav.getByRole('link', { name: 'Product references' }).click();
  await a.getByText('View details', { exact: true }).click();
  await a.getByRole('link', { name: '25882 · Prior lip collection' }).click();
  await a.getByText('25882 · Prior lip collection', { exact: true }).waitFor();

  await nav.getByRole('link', { name: 'Documents' }).click();
  await a.getByRole('button', { name: 'Add record' }).click();
  await a.getByLabel('Filename').fill('spec.pdf');
  await a.getByLabel('Document description').fill('Production reference');
  await a.getByLabel('Product item', { exact: true }).selectOption(fixture.current);
  await a.getByRole('button', { name: 'Save record' }).click();
  await a.getByLabel('Attach document').setInputFiles({ name: 'spec.pdf', mimeType: 'application/pdf', buffer: pdf });
  await a.getByText('Document uploaded.', { exact: true }).waitFor();
  const documentHref = await a.getByRole('link', { name: 'Download document' }).getAttribute('href');
  const documentResponse = await a.evaluate(async href => {
    const response = await fetch(href);
    return { status: response.status, signature: (await response.text()).slice(0, 4) };
  }, documentHref);
  assert.deepEqual(documentResponse, { status: 200, signature: '%PDF' });
  assert.equal(await b.evaluate(async href => (await fetch(href)).status, documentHref), 404);
  await a.setViewportSize({ width: 390, height: 844 });
  await a.getByRole('button', { name: 'Open navigation' }).click();
  await nav.getByRole('link', { name: 'Dashboard' }).click();
  await a.getByRole('heading', { name: 'Workspace overview' }).waitFor();
  await a.setViewportSize({ width: 1280, height: 800 });
  console.log('PASS product references, private documents, immutable report archive download, and mobile navigation');
  console.log('PASS company RGB colors, search, factory comparisons, persistent production runs, and PDF reports');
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
  const restored = await a.evaluate(async root => {
    const data = await Promise.all(['items', 'components', 'selections', 'formulas', 'factories', 'revisions', 'references', 'images', 'runs', 'documents']
      .map(async resource => {
        const response = await fetch(`${root}/catalog/${resource}`);
        if (!response.ok) throw new Error('Reloaded catalog request failed: ' + resource);
        return response.json();
      }));
    const [items, components, shades, formulas, factories, revisions, references, images, runs, documents] = data;
    const archive = await (await fetch(root + '/saved-reports')).json();
    const active = items.find(item => item.item_number === '26909');
    const formula = formulas.find(item => item.code === 'FORM-1' && item.version === '1');
    const approved = revisions.find(item => item.status === 'approved');
    const photo = images.find(item => item.description === 'Coco approved sample photo');
    const photoResponse = await fetch(`${root}/catalog/images/${photo.id}/file`);
    const history = await (await fetch(`${root}/history/revisions/${approved.id}`)).json();
    return {
      packing: active.packaging, vessel: active.vessel_details, instructions: active.production_notes,
      componentShade: shades.some(shade => components.some(component => component.id === shade.component_id && component.item_id === active.id)),
      special: formula.ingredients[0].special, hasSupplier: !!formula.supplier_id,
      factory: factories.find(factory => factory.id === formula.factory_id).name,
      versions: formulas.filter(item => item.code === 'FORM-1').length, revisions: revisions.length,
      approval: Boolean(approved.approved_by && approved.approved_at && history.length && approved.formula_id === formula.id),
      reused: references.some(reference => reference.item_id === active.id && reference.target_item_id),
      photo: photoResponse.ok && photo.sample_revision_id === approved.id,
      run: runs.some(run => run.sample_revision_id === approved.id), document: documents.some(doc => doc.has_file),
      savedReports: archive.length,
    };
  }, workspacePath);
  assert.deepEqual(restored, {
    packing: 'Twin-pan compact', vessel: 'Refillable shell', instructions: 'Check signed drawdown', componentShade: true,
    special: true, hasSupplier: true, factory: 'Coco', versions: 2, revisions: 4, approval: true, reused: true,
    photo: true, run: true, document: true, savedReports: 1,
  });
  await a.getByRole('button', { name: 'Log Out' }).click();
  await a.getByRole('heading', { name: 'Log In' }).waitFor();
  console.log('PASS browser signup, login, session refresh, private projects, two-company denial, demo isolation, and logout');
}

try {
  await run();
} finally {
  await browser.close();
}
