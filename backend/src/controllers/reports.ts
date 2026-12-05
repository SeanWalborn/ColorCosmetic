import type { RequestHandler } from 'express';
import { z } from 'zod';
import { companyAccess, sessionUser, transaction } from '../services/accounts.js';
import { HttpError } from '../middleware/errors.js';

const uuid = z.uuid();
const scopes = ['project', 'item', 'colors'] as const;
const focus = z.object({
  scope: z.enum(scopes),
  record: uuid.optional(),
  export: z.literal('1').optional(),
}).strict().refine(({ scope, record }) => scope === 'colors' || !!record);

export const companyReport: RequestHandler = async (request, response) => {
  const actor = await sessionUser(request);
  const company = uuid.parse(request.params.company);
  const { scope, record, export: exportMode } = focus.parse(request.query);
  const snapshot = await transaction(async client => {
    await client.query('SET TRANSACTION ISOLATION LEVEL REPEATABLE READ');
    const role = await companyAccess(client, company, actor);
    if (exportMode && role !== 'administrator' && role !== 'manager') {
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
        item.packaging,item.vessel_details,item.production_notes
       FROM product_items item WHERE item.company_id=$1${where} ORDER BY item.item_number`, parameters);
    const { rows: shades } = await client.query(
      `SELECT sel.id,item.id AS item_id,item.item_number,c.id AS color_id,c.internal_code,c.name AS library_name,c.target_hex,c.pantone,
        sel.name,sel.selection_number,sel.status, comp.name AS component, f.code AS formula_code,f.version AS formula_version,
        f.ingredients,f.notes AS formula_notes,s.name AS supplier,fac.name AS factory
       FROM item_color_selections sel
       JOIN product_items item ON item.company_id=sel.company_id AND item.id=sel.item_id
       JOIN library_colors c ON c.company_id=sel.company_id AND c.id=sel.library_color_id
       LEFT JOIN item_components comp ON comp.company_id=sel.company_id AND comp.id=sel.component_id
       LEFT JOIN formulas f ON f.company_id=sel.company_id AND f.id=sel.formula_id
       LEFT JOIN suppliers s ON s.company_id=sel.company_id AND s.id=sel.supplier_id
       LEFT JOIN factories fac ON fac.company_id=sel.company_id AND fac.id=sel.factory_id
       WHERE sel.company_id=$1${where} ORDER BY item.item_number,sel.selection_number`, parameters);
    const colorIds = [...new Set(shades.map(shade => shade.color_id))];
    const colorParameters = scope === 'colors' ? [company] : [company, colorIds];
    const colorScope = scope === 'colors' ? '' : ' AND id=ANY($2::uuid[])';
    const { rows: colors } = await client.query(
      `SELECT id,internal_code,name,pantone,target_hex,category FROM library_colors WHERE company_id=$1${colorScope} ORDER BY name`, colorParameters);
    const sampleScope = scope === 'colors' ? '' : ' AND fs.library_color_id=ANY($2::uuid[]) AND (fs.selection_id IS NULL OR fs.selection_id=ANY($3::uuid[]))';
    const { rows: revisions } = await client.query(
      `SELECT r.id,fs.id AS sample_id, fs.library_color_id AS color_id,c.name AS color,fs.sample_number,fac.name AS factory,
         r.revision_number,r.sample_date,r.approximate_hex,r.appearance,r.notes,r.status,f.code AS formula_code,f.version AS formula_version,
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
      `SELECT id,description,notes,item_id,library_color_id,sample_revision_id FROM image_metadata
       WHERE company_id=$1 AND object_key IS NOT NULL
       AND (item_id=ANY($2::uuid[]) OR library_color_id=ANY($3::uuid[]) OR selection_id=ANY($4::uuid[])
         OR sample_revision_id=ANY($5::uuid[]) OR factory_sample_id=ANY($6::uuid[]))
       ORDER BY created_at,id`, [company, items.map(item => item.id), colors.map(color => color.id),
        shades.map(shade => shade.id), revisions.map(revision => revision.id), revisions.map(revision => revision.sample_id)]);
    return { title, company: profile.name, scope, items: scope === 'colors' ? [] : items, shades, colors, revisions, images };
  });
  response.json(snapshot);
};
