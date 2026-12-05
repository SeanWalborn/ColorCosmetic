import type { RequestHandler } from 'express';
import { z } from 'zod';
import { companyAccess, sessionUser, transaction } from '../services/accounts.js';
import { environment } from '../config/environment.js';
import { getPrivateObject } from '../services/objectStorage.js';
import { HttpError } from '../middleware/errors.js';

const uuid = z.uuid();
const scopes = ['project', 'item', 'colors'] as const;
const sectionKeys = ['items','shades','colors','revisions','images'] as const;
const focusFields = {
  scope: z.enum(scopes),
  record: uuid.optional(),
};
const focus = z.object({ ...focusFields, export: z.literal('1').optional() }).strict();
const saveInput = z.object({ ...focusFields, sections: z.array(z.enum(sectionKeys)).min(1).max(5) }).strict();
const canExport = (role: string) => role === 'administrator' || role === 'manager';

function publicSnapshot<T extends { images: Record<string, unknown>[] }>(snapshot: T) {
  return { ...snapshot, images: snapshot.images.map(({ object_key: _key, mime_type: _type, ...image }) => image) };
}

export const companyReport: RequestHandler = async (request, response) => {
  const actor = await sessionUser(request);
  const company = uuid.parse(request.params.company);
  const saving = request.method === 'POST';
  const input = saving ? saveInput.parse(request.body) : focus.parse(request.query);
  const { scope, record } = input;
  if (scope !== 'colors' && !record) throw new HttpError(400, 'Choose a report source.');
  const snapshot = await transaction(async client => {
    await client.query('SET TRANSACTION ISOLATION LEVEL REPEATABLE READ');
    const role = await companyAccess(client, company, actor);
    if ((saving || ('export' in input && input.export)) && !canExport(role)) {
      throw new HttpError(403, 'Only managers and administrators can export company reports.');
    }
    const { rows: [profile] } = await client.query('SELECT name FROM companies WHERE id=$1', [company]);
    let title = 'Color Library';
    if (scope !== 'colors') {
      const table = scope === 'project' ? 'projects' : 'product_items';
      const { rows: [parent] } = await client.query(`SELECT name FROM ${table} WHERE company_id=$1 AND id=$2`, [company, record]);
      if (!parent) throw new HttpError(404, 'Report source not found.');
      title = parent.name;
    }

    const where = scope === 'project' ? ' AND item.project_id=$2' : scope === 'item' ? ' AND item.id=$2' : '';
    const parameters = scope === 'colors' ? [company] : [company, record];
    const { rows: items } = await client.query(
      `SELECT item.id,item.item_number,item.name,item.category,item.status,item.quantity,item.description,
        item.packaging,item.vessel_details,item.production_notes,item.updated_at
       FROM product_items item WHERE item.company_id=$1${where} ORDER BY item.item_number`, parameters);
    const { rows: shades } = await client.query(
      `SELECT sel.id,item.id AS item_id,item.item_number,c.id AS color_id,c.internal_code,c.name AS library_name,c.target_hex,c.pantone,
        sel.name,sel.selection_number,sel.status,sel.updated_at,f.id AS formula_id, comp.name AS component, f.code AS formula_code,f.version AS formula_version,
        f.ingredients,f.notes AS formula_notes,fsup.name AS formula_supplier,ffac.name AS formula_factory,s.name AS supplier,fac.name AS factory
       FROM item_color_selections sel
       JOIN product_items item ON item.company_id=sel.company_id AND item.id=sel.item_id
       JOIN library_colors c ON c.company_id=sel.company_id AND c.id=sel.library_color_id
       LEFT JOIN item_components comp ON comp.company_id=sel.company_id AND comp.id=sel.component_id
       LEFT JOIN formulas f ON f.company_id=sel.company_id AND f.id=sel.formula_id
       LEFT JOIN suppliers fsup ON fsup.company_id=f.company_id AND fsup.id=f.supplier_id
       LEFT JOIN factories ffac ON ffac.company_id=f.company_id AND ffac.id=f.factory_id
       LEFT JOIN suppliers s ON s.company_id=sel.company_id AND s.id=sel.supplier_id
       LEFT JOIN factories fac ON fac.company_id=sel.company_id AND fac.id=sel.factory_id
       WHERE sel.company_id=$1${where} ORDER BY item.item_number,sel.selection_number`, parameters);
    const colorIds = [...new Set(shades.map(shade => shade.color_id))];
    const colorParameters = scope === 'colors' ? [company] : [company, colorIds];
    const colorScope = scope === 'colors' ? '' : ' AND id=ANY($2::uuid[])';
    const { rows: colors } = await client.query(
      `SELECT id,internal_code,name,pantone,target_hex,category,updated_at FROM library_colors WHERE company_id=$1${colorScope} ORDER BY name`, colorParameters);
    const sampleScope = scope === 'colors' ? '' : ' AND fs.library_color_id=ANY($2::uuid[]) AND (fs.selection_id IS NULL OR fs.selection_id=ANY($3::uuid[]))';
    const { rows: revisions } = await client.query(
      `SELECT r.id,fs.id AS sample_id, fs.library_color_id AS color_id,c.name AS color,fs.sample_number,fac.name AS factory,
         r.revision_number,r.updated_at,r.formula_id,r.sample_date,r.approximate_hex,r.appearance,r.notes,r.status,f.code AS formula_code,f.version AS formula_version,
         concat_ws(' ', approver.first_name, approver.last_name) AS approved_by, r.approved_at,
         concat_ws(' ', author.first_name, author.last_name) AS author
       FROM sample_revisions r
       JOIN factory_samples fs ON fs.company_id=r.company_id AND fs.id=r.sample_id
       JOIN library_colors c ON c.company_id=fs.company_id AND c.id=fs.library_color_id
       JOIN factories fac ON fac.company_id=fs.company_id AND fac.id=fs.factory_id
       JOIN formulas f ON f.company_id=r.company_id AND f.id=r.formula_id
       LEFT JOIN users approver ON approver.id=r.approved_by
       LEFT JOIN users author ON author.id=r.created_by
       WHERE r.company_id=$1${sampleScope} ORDER BY fac.name,fs.sample_number,r.revision_number`, scope === 'colors' ? colorParameters : [...colorParameters, shades.map(shade => shade.id)]);
    const { rows: images } = await client.query(
      `SELECT id,description,notes,item_id,library_color_id,sample_revision_id,object_key,mime_type FROM image_metadata
       WHERE company_id=$1 AND object_key IS NOT NULL
       AND (item_id=ANY($2::uuid[]) OR library_color_id=ANY($3::uuid[]) OR selection_id=ANY($4::uuid[])
         OR sample_revision_id=ANY($5::uuid[]) OR factory_sample_id=ANY($6::uuid[]))
       ORDER BY created_at,id`, [company, items.map(item => item.id), colors.map(color => color.id),
        shades.map(shade => shade.id), revisions.map(revision => revision.id), revisions.map(revision => revision.sample_id)]);
    const snapshot = {
      title, company: profile.name, scope, source_id: record ?? null, generated_at: new Date().toISOString(),
      sections: 'sections' in input ? [...new Set(input.sections)] : [...sectionKeys],
      items: scope === 'colors' ? [] : items, shades, colors, revisions, images,
    };
    if (!saving) return publicSnapshot(snapshot);
    for (const key of sectionKeys) if (!snapshot.sections.includes(key)) snapshot[key] = [];
    const { rows: [saved] } = await client.query(
      'INSERT INTO reports (company_id,project_id,generated_by,snapshot) VALUES ($1,$2,$3,$4) RETURNING id',
      [company, scope === 'project' ? record : null, actor, JSON.stringify(snapshot)]);
    return { ...publicSnapshot(snapshot), id: saved.id };
  });
  response.status(saving ? 201 : 200).json(snapshot);
};

function escapeHtml(value: unknown) {
  return String(value ?? '').replace(/[&<>"']/g, character => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[character]!);
}
function reportText(value: unknown) {
  return typeof value === 'object' && value !== null ? JSON.stringify(value) : String(value ?? '');
}

export const companySavedReports: RequestHandler = async (request, response) => {
  const actor = await sessionUser(request);
  const company = uuid.parse(request.params.company);
  const id = request.params.saved ? uuid.parse(request.params.saved) : undefined;
  const mode = z.enum(['download', 'export', 'image']).optional().parse(request.params.output);
  const result = await transaction(async client => {
    const role = await companyAccess(client, company, actor);
    if ((mode === 'download' || mode === 'export') && !canExport(role)) throw new HttpError(403, 'Only managers and administrators can download reports.');
    if (!id) return (await client.query(
      `SELECT id,snapshot->>'title' AS title,snapshot->>'scope' AS scope,created_at FROM reports
       WHERE company_id=$1 AND format_version=1 AND snapshot ? 'sections' ORDER BY created_at DESC,id DESC LIMIT 100`, [company])).rows;
    const { rows: [row] } = await client.query(
      "SELECT snapshot FROM reports WHERE company_id=$1 AND id=$2 AND format_version=1 AND snapshot ? 'sections'", [company, id]);
    if (!row) throw new HttpError(404, 'Saved report not found.');
    return row.snapshot;
  });
  if (!id) { response.json(result); return; }
  if (mode === 'export') { response.sendStatus(204); return; }
  if (mode === 'image') {
    const imageId = uuid.parse(request.params.image);
    const image = result.images.find((image: { id: string }) => image.id === imageId);
    if (!image?.object_key) throw new HttpError(404, 'Report image not found.');
    response.type(image.mime_type).send(await getPrivateObject(image.object_key));
    return;
  }
  if (mode === 'download') {
    const title = escapeHtml(result.title);
    const origin = new URL(environment.ACCOUNT_FRONTEND_URL!).origin;
    const content = sectionKeys.filter(key => result.sections.includes(key)).map(key => {
      const values = (result[key] as Record<string, unknown>[]).map(row => key === 'images'
        ? `<figure><a href="${escapeHtml(origin + `/api/account/companies/${company}/saved-reports/${id}/image/${row.id}`)}">Open private photo</a><figcaption>${escapeHtml(row.description)} ${escapeHtml(row.notes)}</figcaption></figure>`
        : `<dl>${Object.entries(row).filter(([field, value]) => !field.endsWith('_id') && field !== 'id' && value != null && value !== '')
          .map(([field, value]) => `<dt>${escapeHtml(field.replaceAll('_', ' '))}</dt><dd>${escapeHtml(reportText(value))}</dd>`).join('')}</dl>`);
      return `<section><h2>${escapeHtml(key)}</h2>${values.join('')}</section>`;
    }).join('');
    response.attachment(`color-cosmetics-report-${id}.html`).type('html').send(
      `<!doctype html><html lang="en"><meta charset="utf-8"><title>${title}</title><h1>${title}</h1><p>${escapeHtml(result.company)}</p><p>${escapeHtml(result.generated_at)}</p>${content}</html>`);
    return;
  }
  response.json({ ...publicSnapshot(result), id });
};
