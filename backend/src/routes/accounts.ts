import { authorizeDocumentUpload, companyDocument } from '../controllers/documents.js';
import { companyReport, companySavedReports } from '../controllers/reports.js';
import { removeWorkspaceRecord, workspaceHistory, workspaceOverview } from '../controllers/workspace.js';
import { importsRouter } from '../controllers/imports.js';
import { raw } from 'express';
import { companyImageFile } from '../controllers/catalogImages.js';
import { companyCatalog } from '../controllers/catalog.js';
import { getCompanyProjects, saveCompanyProject } from '../controllers/projects.js';
import { Router } from 'express';
import { rateLimit } from 'express-rate-limit';
import { z } from 'zod';
import { origins } from '../config/environment.js';
import { HttpError } from '../middleware/errors.js';
import {
  clearSession, companyAccess, createSession, requireDatabase, roles,
  sessionToken, sessionUser, setSession, transaction,
} from '../services/accounts.js';
import { hashPassword, hashToken, makeToken, verifyPassword } from '../services/credentials.js';
import { requireMailer } from '../services/mailer.js';

const email = z.email().max(254).transform(value => value.toLowerCase());
const name = z.string().trim().min(1).max(100);
const password = z.string().min(12).max(128);
const confirmation = { password, confirmation: z.string().max(128) };
const matches = (value: { password: string; confirmation: string }) => value.password === value.confirmation;
const token = z.string().regex(/^[\w-]{43}$/);
const uuid = z.uuid();
const role = z.enum(roles);

export const accountsRouter = Router();
accountsRouter.use((request, response, next) => {
  response.set('Cache-Control', 'no-store');
  if (request.method !== 'GET' && !origins.has(request.get('Origin') ?? '')) {
    return next(new HttpError(403, 'A trusted frontend origin is required.'));
  }
  next();
});
const attemptLimit = rateLimit({
  windowMs: 15 * 60 * 1000, limit: 20, standardHeaders: 'draft-8', legacyHeaders: false,
  handler: (_request, _response, next) => next(new HttpError(429, 'Too many attempts. Try again later.')),
});

accountsRouter.post('/signup', attemptLimit, async (request, response) => {
  const data = z.object({
    companyName: name, companyEmail: email, firstName: name, lastName: name, email, ...confirmation,
  }).strict().refine(matches).parse(request.body);
  requireDatabase();
  const hash = await hashPassword(data.password);
  const result = await transaction(async client => {
    const { rows: [company] } = await client.query<{ id: string }>('INSERT INTO companies (name,email) VALUES ($1,$2) RETURNING id',
      [data.companyName, data.companyEmail]);
    const { rows: [user] } = await client.query<{ id: string }>('INSERT INTO users (email,first_name,last_name,password_hash) VALUES ($1,$2,$3,$4) RETURNING id',
      [data.email, data.firstName, data.lastName, hash]);
    await client.query("INSERT INTO company_memberships (company_id,user_id,role) VALUES ($1,$2,'administrator')", [company.id, user.id]);
    return { companyId: company.id, session: await createSession(client, user.id, sessionToken(request)) };
  });
  setSession(response, result.session);
  response.status(201).json({ companyId: result.companyId });
});

accountsRouter.post('/login', attemptLimit, async (request, response) => {
  const data = z.object({ email, password: z.string().min(1).max(128) }).strict().parse(request.body);
  const session = await transaction(async client => {
    const { rows: [user] } = await client.query<{ id: string; password_hash: string | null }>(
      'SELECT id,password_hash FROM users WHERE lower(btrim(email)) = $1 FOR UPDATE', [data.email]);
    if (!(await verifyPassword(data.password, user?.password_hash)) || !user) throw new HttpError(401, 'Invalid email or password.');
    return createSession(client, user.id, sessionToken(request));
  });
  setSession(response, session);
  response.sendStatus(204);
});

accountsRouter.post('/logout', async (request, response) => {
  const hash = sessionToken(request);
  if (hash) await requireDatabase().query('DELETE FROM account_sessions WHERE token_hash = $1', [hash]);
  clearSession(response);
  response.sendStatus(204);
});

accountsRouter.post('/reset-request', attemptLimit, async (request, response) => {
  const { email: address } = z.object({ email }).strict().parse(request.body);
  const mail = requireMailer();
  const key = makeToken();
  const created = await transaction(async client => {
    const { rows: [user] } = await client.query<{id: string}>(
      'SELECT id FROM users WHERE lower(btrim(email)) = $1 FOR UPDATE', [address]);
    if (!user) return false;
    await client.query('DELETE FROM password_resets WHERE user_id = $1', [user.id]);
    await client.query("INSERT INTO password_resets (token_hash,user_id,expires_at) VALUES ($1,$2,now() + interval '30 minutes')", [hashToken(key), user.id]);
    return true;
  });
  if (created) void mail(address, 'reset', key).catch(() => console.error('Password reset delivery failed.'));
  response.sendStatus(202);
});

accountsRouter.post('/reset', attemptLimit, async (request, response) => {
  const data = z.object({ token, ...confirmation }).strict().refine(matches).parse(request.body);
  requireDatabase();
  const hash = await hashPassword(data.password);
  await transaction(async client => {
    const { rows: [candidate] } = await client.query<{user_id: string}>(
      'SELECT user_id FROM password_resets WHERE token_hash = $1 AND expires_at > now()', [hashToken(data.token)]);
    if (!candidate) throw new HttpError(400, 'The reset link expired or has already been used.');
    await client.query('SELECT id FROM users WHERE id = $1 FOR UPDATE', [candidate.user_id]);
    const consumed = await client.query(
      'DELETE FROM password_resets WHERE token_hash = $1 AND expires_at > now()', [hashToken(data.token)]);
    if (!consumed.rowCount) throw new HttpError(400, 'The reset link expired or has already been used.');
    await client.query('UPDATE users SET password_hash = $1 WHERE id = $2', [hash, candidate.user_id]);
    await client.query('DELETE FROM account_sessions WHERE user_id = $1', [candidate.user_id]);
  });
  clearSession(response);
  response.sendStatus(204);
});

accountsRouter.get('/me', async (request, response) => {
  const userId = await sessionUser(request);
  const result = await requireDatabase().query(
    'SELECT id,email,first_name,last_name,job_title FROM users WHERE id = $1', [userId]);
  const { rows: memberships } = await requireDatabase().query(
    'SELECT companies.id,companies.name,m.role FROM company_memberships m JOIN companies ON companies.id = m.company_id WHERE m.user_id = $1 AND m.active ORDER BY companies.name', [userId]);
  response.json({ user: result.rows[0], memberships });
});

accountsRouter.patch('/me', async (request, response) => {
  const userId = await sessionUser(request);
  const data = z.object({ firstName: name, lastName: name, jobTitle: z.string().trim().max(100) }).strict().parse(request.body);
  await requireDatabase().query('UPDATE users SET first_name=$1,last_name=$2,job_title=$3 WHERE id=$4',
    [data.firstName, data.lastName, data.jobTitle, userId]);
  response.sendStatus(204);
});

accountsRouter.get('/companies/:company', async (request, response) => {
  const userId = await sessionUser(request);
  const companyId = uuid.parse(request.params.company);
  const company = await transaction(async client => {
    const membership = await companyAccess(client, companyId, userId);
    const { rows: [details] } = await client.query('SELECT id,name,email,contact,description FROM companies WHERE id = $1', [companyId]);
    const { rows: team } = await client.query(
      `SELECT users.id,users.first_name,users.last_name,users.job_title,m.role
            ${membership === 'administrator' ? ',users.email' : ''}
       FROM company_memberships m JOIN users ON users.id = m.user_id
       WHERE m.company_id = $1 AND m.active ORDER BY users.first_name,users.last_name`, [companyId]);
    const pending = membership === 'administrator' ? (await client.query(
      'SELECT id,email,role,expires_at FROM company_invitations WHERE company_id=$1 AND accepted_at IS NULL AND expires_at > now() ORDER BY created_at',
      [companyId])).rows : [];
    return { details, role: membership, team, pending };
  });
  response.json(company);
});

accountsRouter.patch('/companies/:company', async (request, response) => {
  const userId = await sessionUser(request);
  const companyId = uuid.parse(request.params.company);
  const data = z.object({ name, email, contact: z.string().trim().max(250), description: z.string().trim().max(2000) }).strict().parse(request.body);
  await transaction(async client => {
    await companyAccess(client, companyId, userId, 'administrator', true);
    await client.query('UPDATE companies SET name=$1,email=$2,contact=$3,description=$4 WHERE id=$5',
      [data.name, data.email, data.contact, data.description, companyId]);
  });
  response.sendStatus(204);
});

accountsRouter.post('/companies/:company/invitations', attemptLimit, async (request, response) => {
  const userId = await sessionUser(request);
  const companyId = uuid.parse(request.params.company);
  const data = z.object({ email, role }).strict().parse(request.body);
  const key = makeToken();
  await transaction(async client => {
    await companyAccess(client, companyId, userId, 'administrator', true);
    const mail = requireMailer();
    const member = await client.query(
      'SELECT 1 FROM company_memberships m JOIN users ON users.id = m.user_id WHERE m.company_id=$1 AND m.active AND lower(btrim(users.email))=$2',
      [companyId, data.email]);
    if (member.rowCount) throw new HttpError(409, 'That person is already a member.');
    await client.query('UPDATE company_invitations SET expires_at=now() WHERE company_id=$1 AND email=$2 AND accepted_at IS NULL',
      [companyId, data.email]);
    await client.query(`INSERT INTO company_invitations (company_id,email,role,token_hash,invited_by,expires_at)
      VALUES ($1,$2,$3,$4,$5,now() + interval '7 days')`, [companyId, data.email, data.role, hashToken(key), userId]);
    try { await mail(data.email, 'invitation', key); }
    catch { throw new HttpError(503, 'Invitation email could not be sent.'); }
  });
  response.sendStatus(201);
});

accountsRouter.post('/invitations/accept', attemptLimit, async (request, response) => {
  const data = z.object({ token, profile: z.object({ firstName: name, lastName: name, jobTitle: z.string().trim().max(100),
    ...confirmation }).strict().refine(matches).optional() }).strict().parse(request.body);
  requireDatabase();
  const hash = data.profile ? await hashPassword(data.profile.password) : null;
  const result = await transaction(async client => {
    const key = hashToken(data.token);
    const candidate = await client.query<{ company_id: string }>(
      'SELECT company_id FROM company_invitations WHERE token_hash=$1', [key]);
    if (!candidate.rows[0]) throw new HttpError(400, 'The invitation is invalid or expired.');
    const companyId = candidate.rows[0].company_id;
    await client.query('SELECT id FROM companies WHERE id=$1 FOR UPDATE', [companyId]);
    const { rows: [invitation] } = await client.query<{ email: string; role: typeof roles[number] }>(
      'SELECT email,role FROM company_invitations WHERE token_hash=$1 AND accepted_at IS NULL AND expires_at > now()', [key]);
    if (!invitation) throw new HttpError(400, 'The invitation is invalid or expired.');
    const existing = await client.query<{ id: string }>('SELECT id FROM users WHERE lower(btrim(email))=$1', [invitation.email]);
    let userId = existing.rows[0]?.id;
    if (userId) {
      if (await sessionUser(request) !== userId) throw new HttpError(403, 'Sign in using the invited email address.');
    } else {
      if (!data.profile || !hash) throw new HttpError(400, 'Create a profile to accept this invitation.');
      const created = await client.query<{ id: string }>(
        'INSERT INTO users (email,first_name,last_name,job_title,password_hash) VALUES ($1,$2,$3,$4,$5) RETURNING id',
        [invitation.email, data.profile.firstName, data.profile.lastName, data.profile.jobTitle, hash]);
      userId = created.rows[0].id;
    }
    await client.query(`INSERT INTO company_memberships (company_id,user_id,role) VALUES ($1,$2,$3)
      ON CONFLICT (company_id,user_id) DO UPDATE SET active=true,role=EXCLUDED.role WHERE NOT company_memberships.active`,
      [companyId, userId, invitation.role]);
    await client.query('UPDATE company_invitations SET accepted_at=now() WHERE token_hash=$1', [key]);
    return { companyId, session: await createSession(client, userId, sessionToken(request)) };
  });
  setSession(response, result.session);
  response.json({ companyId: result.companyId });
});

accountsRouter.patch('/companies/:company/members/:member', async (request, response) => {
  const userId = await sessionUser(request);
  const companyId = uuid.parse(request.params.company);
  const memberId = uuid.parse(request.params.member);
  const data = z.union([z.object({ role }).strict(), z.object({ remove: z.literal(true) }).strict()]).parse(request.body);
  await transaction(async client => {
    await companyAccess(client, companyId, userId, 'administrator', true);
    const { rows: [member] } = await client.query(
      'SELECT role FROM company_memberships WHERE company_id=$1 AND user_id=$2 AND active', [companyId, memberId]);
    if (!member) throw new HttpError(404, 'Member not found.');
    if (member.role === 'administrator' && (!('role' in data) || data.role !== 'administrator')) {
      const other = await client.query("SELECT 1 FROM company_memberships WHERE company_id=$1 AND user_id<>$2 AND role='administrator' AND active",
        [companyId, memberId]);
      if (!other.rowCount) throw new HttpError(409, 'Assign a replacement administrator before removing this role.');
    }
    if ('role' in data) {
      await client.query('UPDATE company_memberships SET role=$1 WHERE company_id=$2 AND user_id=$3', [data.role, companyId, memberId]);
    } else {
      await client.query('UPDATE company_memberships SET active=false WHERE company_id=$1 AND user_id=$2', [companyId, memberId]);
    }
  });
  response.sendStatus(204);
});

accountsRouter.get('/companies/:company/projects', getCompanyProjects);
accountsRouter.post('/companies/:company/projects', saveCompanyProject);
accountsRouter.patch('/companies/:company/projects/:project', saveCompanyProject);

accountsRouter.get('/companies/:company/catalog/:resource', companyCatalog);
accountsRouter.get('/companies/:company/catalog/:resource/:record', companyCatalog);
accountsRouter.post('/companies/:company/catalog/:resource', companyCatalog);
accountsRouter.patch('/companies/:company/catalog/:resource/:record', companyCatalog);

accountsRouter.get('/companies/:company/catalog/images/:image/file', companyImageFile);
accountsRouter.post('/companies/:company/catalog/images/:image/file',
  raw({ type: ['image/jpeg', 'image/png', 'image/webp'], limit: '10mb' }), companyImageFile);

accountsRouter.use('/companies/:company/imports', importsRouter);

accountsRouter.get('/companies/:company/workspace', workspaceOverview);
accountsRouter.get('/companies/:company/history/:resource/:record', workspaceHistory);
accountsRouter.delete('/companies/:company/workspace/:resource/:record', removeWorkspaceRecord);
accountsRouter.get('/companies/:company/workspace-report', companyReport);
accountsRouter.get('/companies/:company/catalog/documents/:document/file', companyDocument);
accountsRouter.post('/companies/:company/catalog/documents/:document/file', authorizeDocumentUpload,
  raw({ type: 'application/octet-stream', limit: '20mb' }), companyDocument);

accountsRouter.post('/companies/:company/workspace-report', companyReport);
accountsRouter.get('/companies/:company/saved-reports', companySavedReports);
accountsRouter.get('/companies/:company/saved-reports/:saved', companySavedReports);
accountsRouter.get('/companies/:company/saved-reports/:saved/:output', companySavedReports);
accountsRouter.get('/companies/:company/saved-reports/:saved/:output/:image', companySavedReports);
