import assert from 'node:assert/strict';
import { once } from 'node:events';
import { createServer, type Server } from 'node:http';
import { after, before, test } from 'node:test';
import { SMTPServer } from 'smtp-server';
import { Pool } from 'pg';
import { fixtureImage, fixturePptx } from './pptxFixture.js';

const dbUrl = process.env.TEST_DATABASE_URL;
if (!dbUrl) throw new Error('Set TEST_DATABASE_URL to an isolated, migrated PostgreSQL database.');
const run = crypto.randomUUID();
const origin = 'http://localhost:5173';
const password = 'A long test password only';
const mail: string[] = [];
let server: Server;
let smtp: SMTPServer;
let objectServer: Server;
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
  const objects = new Map<string, Buffer>();
  objectServer = createServer(async (request, response) => {
    const path = request.url!.split('?')[0];
    assert(request.headers.authorization?.startsWith('AWS4-HMAC-SHA256 '));
    if (request.method === 'PUT') {
      const chunks: Buffer[] = [];
      for await (const chunk of request) chunks.push(chunk);
      objects.set(path, Buffer.concat(chunks));
      response.end();
    } else if (request.method === 'DELETE') {
      objects.delete(path);
      response.writeHead(204).end();
    } else {
      const file = objects.get(path);
      if (!file) response.writeHead(404).end();
      else response.end(file);
    }
  });
  objectServer.listen(0, '127.0.0.1');
  await once(objectServer, 'listening');
  const objectAddress = objectServer.address();
  assert(objectAddress && typeof objectAddress !== 'string');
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
  delete process.env.AWS_PROFILE;
  delete process.env.AWS_SESSION_TOKEN;
  Object.assign(process.env, {
    DATABASE_URL: dbUrl, NODE_ENV: 'test', ACCOUNT_FRONTEND_URL: origin + '/ColorCosmetic/',
    SMTP_URL: `smtp://127.0.0.1:${smtpAddress.port}`, MAIL_FROM: 'color@example.test',
    OBJECT_STORAGE_ENDPOINT: `http://127.0.0.1:${objectAddress.port}`, OBJECT_STORAGE_BUCKET: 'disposable-test',
    OBJECT_STORAGE_REGION: 'us-east-1', AWS_ACCESS_KEY_ID: 'fixture', AWS_SECRET_ACCESS_KEY: 'fixture',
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
  if (objectServer) await new Promise<void>(resolve => objectServer.close(() => resolve()));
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
  assert.equal((await request(`/companies/${companyA}/projects`, { method: 'POST', cookie: employee, body: {
    name: 'Unapproved project', category: 'Lipstick', description: 'Permission test', status: 'approved',
  } })).status, 403);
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
  assert(database);
  await database.query("UPDATE account_sessions SET expires_at=now() - interval '1 minute' WHERE user_id=$1", [adminId]);
  assert.equal((await request('/me', { cookie: cookieFrom(login) })).status, 401);
  const updatedCookie = cookieFrom(await request('/login', { method: 'POST', body: { email: adminEmail, password: replacement } }));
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
  assert.equal((await request(`/companies/${companyA}/workspace-report?scope=colors&export=1`, { cookie: viewer })).status, 403);
  assert.equal((await request(`/companies/${companyA}/imports`, { cookie: viewer })).status, 403);
  assert.equal((await request(`/companies/${companyA}/catalog/colors`, { cookie: viewer })).status, 200);
  assert.equal((await request(`/companies/${companyA}/catalog/colors`, { method: 'POST', cookie: viewer, body: { name: 'Viewer write', internal_code: 'VIEWER' } })).status, 403);
  assert.equal((await request(pathA, { cookie: viewer })).status, 200);
  assert.equal((await request(pathA, { method: 'POST', cookie: viewer, body: project })).status, 403);
  assert.equal((await request(pathB, { cookie: viewer })).status, 404);
});

test('the catalog persists the complete item-to-revision chain and rejects duplicate or cross-company links', async () => {
  const projectInput = { name: 'Collection', category: 'Lipstick', description: 'Catalog fixture', status: 'development' };
  const projectResponse = await request(`/companies/${companyB}/projects`, { method: 'POST', cookie: adminB, body: projectInput });
  assert.equal(projectResponse.status, 201);
  const { id: project } = await projectResponse.json();
  const root = `/companies/${companyB}/catalog`;
  async function add(resource: string, body: object) {
    const response = await request(`${root}/${resource}`, { method: 'POST', cookie: adminB, body });
    const result = await response.json();
    assert.equal(response.status, 201, resource + ': ' + JSON.stringify(result));
    return result;
  }
  const item = await add('items', { project_id: project, item_number: 'ROSCOSQ134', name: 'Lip duo', category: 'Lip', packaging: 'Dual case' });
  assert.equal((await request(root + '/items', { method: 'POST', cookie: adminB,
    body: { project_id: project, item_number: ' roscosq134 ', name: 'Duplicate', category: 'Lip' } })).status, 409);
  const component = await add('components', { item_id: item.id, name: 'Left pan' });
  const supplier = await add('suppliers', { name: 'Example supplier' });
  const factory = await add('factories', { name: 'Example factory', supplier_id: supplier.id });
  const color = await add('colors', { name: 'Berry', internal_code: 'BERRY', pantone: '202 C', target_hex: '#862633' });
  const formula = await add('formulas', { code: 'FORM', version: '1', supplier_id: supplier.id, factory_id: factory.id,
    ingredients: [{ name: 'Castor oil', description: 'Base', special: true }] });
  assert.equal(formula.supplier_id, supplier.id);
  assert.equal(formula.factory_id, factory.id);
  assert.equal(formula.ingredients[0].special, true);
  const selection = await add('selections', { item_id: item.id, component_id: component.id, name: 'Berry shade', selection_number: 1,
    library_color_id: color.id, formula_id: formula.id, supplier_id: supplier.id, factory_id: factory.id });
  await add('selections', { item_id: item.id, name: 'Second shade', selection_number: 2, library_color_id: color.id });
  const sample = await add('samples', { selection_id: selection.id, library_color_id: color.id, factory_id: factory.id, sample_number: 'S-1', product_type: 'Lipstick' });
  const revisionInput = { sample_id: sample.id, sample_date: '2026-11-01', formula_id: formula.id };
  const revision = await add('revisions', { ...revisionInput, status: 'approved' });
  assert(revision.approved_by);
  assert.equal((await add('revisions', revisionInput)).revision_number, 2);
  assert.equal((await request(`${root}/formulas/${formula.id}`, { method: 'PATCH', cookie: adminB, body: { notes: 'Rewrite' } })).status, 409);
  const image = await add('images', { description: 'Retained drawdown', item_id: item.id, component_id: component.id,
    library_color_id: color.id, selection_id: selection.id, sample_revision_id: revision.id });
  assert.equal(image.has_file, false);
  assert(!('object_key' in image));
  const edited = await request(`${root}/items/${item.id}`, { method: 'PATCH', cookie: adminB, body: { name: 'Reviewed duo' } });
  assert.equal(edited.status, 200);
  assert.equal((await edited.json()).packaging, 'Dual case');
  const batch = await add('runs', {
    item_id: item.id, batch_reference: 'RUN-001', manufactured_on: '2026-11-05', status: 'completed',
    library_color_id: color.id, factory_id: factory.id, formula_id: formula.id, sample_revision_id: revision.id,
  });
  assert.equal(batch.sample_revision_id, revision.id);
  assert.equal((await request(root + '/runs', { method: 'POST', cookie: adminB, body: {
    item_id: item.id, batch_reference: 'RUN-001', manufactured_on: '2026-11-05',
  } })).status, 409);
  const baseB = `/companies/${companyB}`;
  const history = await (await request(`${baseB}/history/items/${item.id}`, { cookie: adminB })).json();
  assert.deepEqual(history.map(change => change.action), ['UPDATE', 'INSERT']);
  assert.equal(history[0].previous.name, 'Lip duo');
  assert.equal(history[0].current.name, 'Reviewed duo');
  const overview = await (await request(baseB + '/workspace', { cookie: adminB })).json();
  assert.equal(overview.counts.production_runs, 1);
  assert(overview.activity.some(event => event.record_id === batch.id));
  const report = await request(`${baseB}/workspace-report?scope=project&record=${project}&export=1`, { cookie: adminB });
  assert.equal(report.status, 200);
  const snapshot = await report.json();
  assert.equal(snapshot.items[0].name, 'Reviewed duo');
  assert.equal(snapshot.shades.length, 2);
  assert(snapshot.shades.some(shade => shade.formula_supplier === supplier.name && shade.formula_factory === factory.name));
  assert.equal(snapshot.colors.length, 1);
  assert.equal(snapshot.revisions.find(entry => entry.id === revision.id).status, 'approved');
  assert.equal((await request(`${baseB}/workspace/items/${item.id}`, { method: 'DELETE', cookie: adminB })).status, 409);
  const earlier = await add('items', { project_id: project, item_number: '25882', name: 'Previous shade set', category: 'Lip' });
  const reference = await add('references', { item_id: item.id, source_text: '25882', relationship: 'reuse_colors' });
  assert.equal(reference.target_item_id, null);
  const confirmed = await request(`${root}/references/${reference.id}`, { method: 'PATCH', cookie: adminB, body: { target_item_id: earlier.id } });
  assert.equal(confirmed.status, 200);
  assert.equal((await confirmed.json()).target_item_id, earlier.id);
  assert.equal((await request(`${root}/references/${reference.id}`, { method: 'PATCH', cookie: adminB, body: { target_item_id: item.id } })).status, 400);
  const document = await add('documents', { filename: 'spec.pdf', description: 'Manufacturing tolerances',
    item_id: item.id, component_id: component.id, factory_id: factory.id, run_id: batch.id });
  assert.equal(document.has_file, false);
  const filePath = `${root}/documents/${document.id}/file`;
  const pdf = Buffer.from('%PDF-1.4\n%%EOF');
  const sendFile = (body: Buffer) => fetch(base + filePath, { method: 'POST',
    headers: { Cookie: adminB, Origin: origin, 'Content-Type': 'application/octet-stream' }, body });
  assert.equal((await sendFile(Buffer.from('invalid'))).status, 415);
  assert.equal((await sendFile(pdf)).status, 204);
  const downloaded = await request(filePath, { cookie: adminB });
  assert.match(downloaded.headers.get('content-disposition') ?? '', /attachment/);
  assert.deepEqual(Buffer.from(await downloaded.arrayBuffer()), pdf);
  assert.equal((await request(filePath + '?view=1', { cookie: adminB })).headers.get('content-type'), 'application/pdf');
  const deck = await add('documents', { filename: 'factory.pptx', description: 'Factory presentation', item_id: item.id });
  const deckPath = `${root}/documents/${deck.id}/file`;
  const deckBytes = await fixturePptx();
  assert.equal((await fetch(base + deckPath, { method: 'POST', headers: {
    Cookie: adminB, Origin: origin, 'Content-Type': 'application/octet-stream',
  }, body: deckBytes })).status, 204);
  assert.deepEqual(Buffer.from(await (await request(deckPath, { cookie: adminB })).arrayBuffer()), deckBytes);


  const archive = await request(`${baseB}/workspace-report`, { method: 'POST', cookie: adminB,
    body: { scope: 'project', record: project, sections: ['items', 'colors'] } });
  assert.equal(archive.status, 201);
  const archiveId = (await archive.json()).id;
  const archivePath = `${baseB}/saved-reports/${archiveId}`;
  assert.equal((await request(`${root}/items/${item.id}`, { method: 'PATCH', cookie: adminB,
    body: { name: 'Changed after snapshot' } })).status, 200);
  const persisted = await (await request(archivePath, { cookie: adminB })).json();
  assert(persisted.items.some(item => item.name === 'Reviewed duo'));
  assert.deepEqual(persisted.revisions, []);
  const reportDownload = await request(archivePath + '/download', { cookie: adminB });
  assert.match(reportDownload.headers.get('content-disposition') ?? '', /attachment/);
  assert.match(await reportDownload.text(), /Reviewed duo/);
  const temporary = await add('colors', { name: 'Temporary swatch', internal_code: 'TEMP' });
  assert.equal((await request(`${baseB}/workspace/colors/${temporary.id}`, { method: 'DELETE', cookie: adminB })).status, 204);
  assert.equal((await request(`${root}/colors/${temporary.id}`, { cookie: adminB })).status, 404);


  const otherCompany = await register(`Catalog outsider ${run}`, `outsider-${run}@example.test`);
  const otherRoot = `/companies/${otherCompany.id}/catalog`;
  const recent = await (await request(baseB + '/workspace', { cookie: adminB })).json();
  const older = await (await request(baseB + '/workspace?page=2', { cookie: adminB })).json();
  assert.equal(recent.activity.length, 20);
  assert.equal(recent.hasMore, true);
  assert(older.activity.length > 0);
  const ids = [...recent.activity, ...older.activity].map(event => event.id);
  assert.equal(new Set(ids).size, ids.length);
  assert.equal((await request(baseB + '/workspace?page=2', { cookie: otherCompany.cookie })).status, 404);
  assert.equal((await request(filePath, { cookie: otherCompany.cookie })).status, 404);
  assert.equal((await request(archivePath + '/download', { cookie: otherCompany.cookie })).status, 404);
  assert.equal((await request(`${otherRoot}/references/${reference.id}`, { cookie: otherCompany.cookie })).status, 404);

  assert.equal((await request(`${baseB}/workspace-report?scope=item&record=${item.id}`, { cookie: otherCompany.cookie })).status, 404);
  assert.equal((await request(`/companies/${otherCompany.id}/workspace-report?scope=item&record=${item.id}`, { cookie: otherCompany.cookie })).status, 404);
  assert.equal((await request(`${baseB}/history/items/${item.id}`, { cookie: otherCompany.cookie })).status, 404);
  assert.equal((await request(`${root}/items`, { cookie: otherCompany.cookie })).status, 404);
  assert.equal((await request(`${otherRoot}/items/${item.id}`, { cookie: otherCompany.cookie })).status, 404);
  assert.deepEqual(await (await request(`${otherRoot}/items`, { cookie: otherCompany.cookie })).json(), []);
  assert.equal((await request(`${otherRoot}/components`, { method: 'POST', cookie: otherCompany.cookie,
    body: { item_id: item.id, name: 'Foreign component' } })).status, 400);
});

test('an administrator can stage, review, and commit a private PowerPoint without duplicate records', async () => {
  const root = `/companies/${companyB}`;
  const projects = await (await request(root + '/projects', { cookie: adminB })).json();
  const project = projects[0].id;
  const bytes = await fixturePptx();
  const uploaded = await fetch(base + `${root}/imports?project=${project}&filename=fixture.pptx`, {
    method: 'POST', headers: { Origin: origin, Cookie: adminB, 'Content-Type': 'application/octet-stream' }, body: bytes,
  });
  assert.equal(uploaded.status, 201);
  const { id } = await uploaded.json();
  const job = `${root}/imports/${id}`;
  const outsider = await register(`Other import tenant ${run}`, `import-other-${run}@example.test`);
  assert.equal((await request(job, { cookie: outsider.cookie })).status, 404);
  assert.equal((await request(`/companies/${outsider.id}/imports/${id}/source`, { cookie: outsider.cookie })).status, 404);
  assert.equal((await request(job + '/process', { method: 'POST', cookie: adminB })).status, 202);
  let preview;
  for (let attempt = 0; attempt < 30; attempt++) {
    preview = await (await request(job, { cookie: adminB })).json();
    if (preview.state !== 'processing') break;
    await new Promise(resolve => setTimeout(resolve, 100));
  }
  assert.equal(preview.state, 'review', preview.message);
  assert.equal(preview.candidates.length, 2);
  const duplicate = preview.candidates.find(candidate => candidate.item_number === 'ROSCOSQ134');
  const fresh = preview.candidates.find(candidate => candidate.item_number === 'ROSCOSQ135');
  assert.deepEqual(duplicate.source_slides, [1, 2]);
  assert(duplicate.existing_item_id);
  assert.equal(preview.images.length, 1);
  const photo = preview.images[0].id;
  assert.equal((await request(`${job}/images/${photo}`, { cookie: outsider.cookie })).status, 404);
  assert.equal((await request(`${job}/candidates/${duplicate.id}`, { method: 'PATCH', cookie: outsider.cookie,
    body: { decision: 'skip', draft: duplicate.draft } })).status, 404);
  assert.equal((await request(job + '/commit', { method: 'POST', cookie: outsider.cookie })).status, 404);
  assert.equal((await request(job + '/commit', { method: 'POST', cookie: adminB })).status, 409);
  assert.deepEqual(Buffer.from(await (await request(job + '/source', { cookie: adminB })).arrayBuffer()), bytes);
  assert.deepEqual(Buffer.from(await (await request(`${job}/images/${photo}`, { cookie: adminB })).arrayBuffer()), fixtureImage);
  async function review(candidate, decision, draft = candidate.draft) {
    const response = await request(`${job}/candidates/${candidate.id}`, { method: 'PATCH', cookie: adminB, body: { decision, draft: { visual_review_confirmed: true, ...draft } } });
    assert.equal(response.status, 204);
  }
  await review(fresh, 'create', { ...fresh.draft, visual_review_confirmed: false });
  await review(duplicate, 'skip');
  assert.equal((await request(job + '/commit', { method: 'POST', cookie: adminB })).status, 409);
  await review(duplicate, 'create', { ...duplicate.draft, image_ids: [photo] });
  await review(fresh, 'create');
  assert.equal((await request(job + '/commit', { method: 'POST', cookie: adminB })).status, 409);
  const before = await (await request(root + '/catalog/items', { cookie: adminB })).json();
  assert(!before.some(item => item.item_number === 'ROSCOSQ135'));
  await review(duplicate, 'skip');
  const color = (await (await request(root + '/catalog/colors', { cookie: adminB })).json())[0];
  await review(fresh, 'create', { ...fresh.draft, image_ids: [photo], components: [{ name: 'Gloss pan' }],
    shades: [{ name: 'Plum', selection_number: 1, library_color_id: color.id, component_index: 0 }] });
  // Slide 1's photo is not attached to the slide 2 only candidate.
  assert.equal((await request(job + '/commit', { method: 'POST', cookie: adminB })).status, 400);
  await review(duplicate, 'create', { ...duplicate.draft, item: { ...duplicate.draft.item, item_number: 'ROSCOSQ136' }, image_ids: [photo] });
  const visualDecisions = [
    { slide: 2, label: 'New gloss pan', disposition: 'selected', notes: 'Confirmed against slide', color_id: null },
    { slide: 2, label: 'Discarded shade', disposition: 'excluded', notes: 'Reviewer confirmed exclusion', color_id: null },
    { slide: 2, label: 'Prior plum shade', disposition: 'reused', notes: 'Confirmed master color', color_id: color.id },
  ];
  await review(fresh, 'create', { ...fresh.draft, visual_decisions: visualDecisions });
  assert.equal((await request(job + '/commit', { method: 'POST', cookie: adminB })).status, 400);
  await review(fresh, 'create', { ...fresh.draft, components: [{ name: 'Gloss pan' }], visual_decisions: visualDecisions,
    shades: [{ name: 'Plum', selection_number: 1, library_color_id: color.id, component_index: 0 }] });
  const committed = await request(job + '/commit', { method: 'POST', cookie: adminB });
  assert.equal(committed.status, 200);
  const result = await committed.json();
  assert.equal(result.itemIds.length, 2);
  const committedPreview = await (await request(job, { cookie: adminB })).json();
  assert.deepEqual(committedPreview.candidates.find(candidate => candidate.id === fresh.id).draft.visual_decisions, visualDecisions);
  assert.deepEqual(await (await request(job + '/commit', { method: 'POST', cookie: adminB })).json(), result);
  const items = await (await request(root + '/catalog/items', { cookie: adminB })).json();
  const created = items.find(item => item.item_number === 'ROSCOSQ135');
  const renamed = items.find(item => item.item_number === 'ROSCOSQ136');
  assert(result.itemIds.includes(created.id));
  assert(result.itemIds.includes(renamed.id));
  const sourceReferences = await (await request(root + '/catalog/references', { cookie: adminB })).json();
  assert(sourceReferences.some(reference => reference.item_id === renamed.id &&
    reference.source_text === '25882' && reference.target_item_id === null));

  const images = await (await request(root + '/catalog/images', { cookie: adminB })).json();
  const imported = images.find(image => image.item_id === renamed.id);
  assert.equal(imported.has_file, true);
  assert.deepEqual(Buffer.from(await (await request(`${root}/catalog/images/${imported.id}/file`, { cookie: adminB })).arrayBuffer()), fixtureImage);

  const imageResponse = await request(root + '/catalog/images', { method: 'POST', cookie: adminB,
    body: { description: 'Manual attachment', item_id: created.id } });
  const image = await imageResponse.json();
  const imageFile = `${root}/catalog/images/${image.id}/file`;
  const imageUpload = await fetch(base + imageFile, { method: 'POST',
    headers: { Origin: origin, Cookie: adminB, 'Content-Type': 'image/png' }, body: fixtureImage });
  assert.equal(imageUpload.status, 204);
  assert.equal((await request(imageFile, { cookie: outsider.cookie })).status, 404);
  assert.deepEqual(Buffer.from(await (await request(imageFile, { cookie: adminB })).arrayBuffer()), fixtureImage);
});
