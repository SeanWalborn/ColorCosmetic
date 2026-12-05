import type { PoolClient } from 'pg';
import { z } from 'zod';
import { HttpError } from '../middleware/errors.js';
import type { Role } from './accounts.js';

const name = z.string().trim().min(1).max(160);
const notes = z.string().trim().max(4000);
const id = z.uuid();
const optionalId = id.nullable();
const hex = z.string().trim().regex(/^#[a-f\d]{6}$/i).transform(value => value.toUpperCase()).nullable();
const itemStatus = z.enum(['development', 'review', 'approved', 'production']);
const sampleStatus = z.enum(['submitted', 'under_review', 'revision_requested', 'approved', 'rejected']);
const documentation = { description: notes.default(''), packaging: notes.default(''), production_notes: notes.default('') };

export const catalog = {
  items: { table: 'product_items', input: z.object({
    project_id: id, item_number: name, name, category: name, status: itemStatus.default('development'), ...documentation,
    quantity: z.number().int().min(0).max(2147483647).nullable().default(null),
    vessel_details: notes.default(''), reference_notes: notes.default(''),
  }).strict(), fixed: [] },
  components: { table: 'item_components', input: z.object({
    item_id: id, name, ...documentation,
  }).strict(), fixed: ['item_id'] },
  colors: { table: 'library_colors', input: z.object({
    internal_code: name, name, pantone: name.nullable().default(null), target_hex: hex.default(null), category: notes.default(''),
  }).strict(), fixed: [] },
  selections: { table: 'item_color_selections', input: z.object({
    item_id: id, name, selection_number: z.number().int().positive().max(9999), library_color_id: id,
    component_id: optionalId.default(null), formula_id: optionalId.default(null), supplier_id: optionalId.default(null),
    factory_id: optionalId.default(null), status: sampleStatus.default('submitted'),
  }).strict(), fixed: ['item_id'] },
  suppliers: { table: 'suppliers', input: z.object({ name }).strict(), fixed: [] },
  factories: { table: 'factories', input: z.object({ name, supplier_id: optionalId.default(null) }).strict(), fixed: [] },
  formulas: { table: 'formulas', input: z.object({
    code: name, version: name, notes: notes.default(''),
    supplier_id: optionalId.default(null), factory_id: optionalId.default(null),
    ingredients: z.array(z.object({ name, description: notes, special: z.boolean().default(false) }).strict()).max(30).default([]),
  }).strict(), fixed: [] },
  samples: { table: 'factory_samples', input: z.object({
    library_color_id: id, selection_id: optionalId.default(null), factory_id: id, sample_number: name, product_type: name,
  }).strict(), fixed: ['library_color_id', 'factory_id'] },
  revisions: { table: 'sample_revisions', input: z.object({
    sample_id: id, sample_date: z.iso.date(), formula_id: id, supplier_id: optionalId.default(null),
    approximate_hex: hex.default(null),
    appearance: z.enum(['too_pink', 'too_brown', 'too_dark', 'too_light', 'too_saturated', 'matches_reference']).nullable().default(null),
    notes: notes.default(''), status: sampleStatus.default('submitted'),
  }).strict(), fixed: ['sample_id'] },
  references: { table: 'product_references', input: z.object({
    item_id: id, target_item_id: optionalId.default(null), source_text: name,
    relationship: z.enum(['reference', 'reuse_colors', 'packaging', 'supersedes']).default('reference'), notes: notes.default(''),
  }).strict(), fixed: ['item_id'] },
  documents: { table: 'manufacturing_documents', input: z.object({
    filename: z.string().trim().min(1).max(200).regex(/^[^/\\\u0000-\u001f]+\.(?:pdf|pptx|docx|xlsx)$/i),
    description: name, notes: notes.default(''), item_id: optionalId.default(null), component_id: optionalId.default(null),
    factory_id: optionalId.default(null), run_id: optionalId.default(null),
  }).strict(), fixed: [] },
  runs: { table: 'production_runs', input: z.object({
    item_id: id, batch_reference: name, manufactured_on: z.iso.date(), notes: notes.default(''),
    status: z.enum(['planned', 'scheduled', 'in_production', 'completed', 'cancelled']).default('planned'),
    factory_id: optionalId.default(null), library_color_id: optionalId.default(null),
    formula_id: optionalId.default(null), sample_revision_id: optionalId.default(null),
  }).strict(), fixed: ['item_id'] },
  images: { table: 'image_metadata', input: z.object({
    description: name, notes: notes.default(''), production_run_id: optionalId.default(null), factory_sample_id: optionalId.default(null), item_id: optionalId.default(null), component_id: optionalId.default(null),
    library_color_id: optionalId.default(null), selection_id: optionalId.default(null), sample_revision_id: optionalId.default(null),
    supplier_id: optionalId.default(null), factory_id: optionalId.default(null),
  }).strict(), fixed: [] },
} as const;

export type CatalogResource = keyof typeof catalog;
export const catalogResource = z.enum(Object.keys(catalog) as [CatalogResource, ...CatalogResource[]]);

export async function readCatalog(client: PoolClient, company: string, resource: CatalogResource, record?: string) {
  const { table } = catalog[resource];
  const projection = resource === 'images'
    ? 'id, description, notes, item_id, component_id, library_color_id, selection_id, sample_revision_id, supplier_id, factory_id, production_run_id, factory_sample_id, (object_key IS NOT NULL) AS has_file'
    : resource === 'documents'
      ? 'id,filename,description,notes,item_id,component_id,factory_id,run_id,mime_type,(object_key IS NOT NULL) AS has_file'
      : '*';
  const { rows } = record
    ? await client.query(`SELECT ${projection} FROM ${table} WHERE company_id = $1 AND id = $2`, [company, record])
    : await client.query(`SELECT ${projection} FROM ${table} WHERE company_id = $1 ORDER BY created_at, id`, [company]);
  if (record && !rows.length) throw new HttpError(404, 'Record not found.');
  return record ? rows[0] : rows;
}

export async function saveCatalog(client: PoolClient, company: string, actor: string, role: Role,
  resource: CatalogResource, raw: unknown, record?: string) {
  if (role === 'viewer') throw new HttpError(403, 'Your company role cannot edit product records.');
  const { table, input, fixed } = catalog[resource];
  const parsed = record ? input.partial().parse(raw) : input.parse(raw);
  const changes: Record<string, unknown> = record
    ? Object.fromEntries(Object.entries(parsed).filter(([key]) => Object.hasOwn(raw as object, key)))
    : parsed;
  const current = record ? await readCatalog(client, company, resource, record) : undefined;
  for (const column of fixed) {
    if (current && column in changes && changes[column] !== current[column]) {
      throw new HttpError(400, 'This record cannot be moved to a different parent.');
    }
  }

  if (resource === 'items' || resource === 'selections' || resource === 'revisions') {
    if ((changes.status === 'approved' || current?.status === 'approved') &&
        role !== 'administrator' && role !== 'manager') {
      throw new HttpError(403, 'Only managers and administrators can change approved records.');
    }
  }
  if (resource === 'formulas' && record) {
    const references = await client.query(
      `SELECT 1 FROM sample_revisions WHERE company_id=$1 AND formula_id=$2
       UNION ALL SELECT 1 FROM item_color_selections WHERE company_id=$1 AND formula_id=$2
       UNION ALL SELECT 1 FROM production_runs WHERE company_id=$1 AND formula_id=$2 LIMIT 1`,
      [company, record]);
    if (references.rowCount) throw new HttpError(409, 'Create a new formula version to keep existing product and sample references intact.');
  }
  if (resource === 'runs' && (changes.sample_revision_id ?? current?.sample_revision_id)) {
    const combined = { ...current, ...changes };
    if (combined.sample_revision_id) {
      const { rows: [revision] } = await client.query(
        `SELECT r.formula_id,s.factory_id,s.library_color_id,c.item_id
         FROM sample_revisions r JOIN factory_samples s ON s.company_id=r.company_id AND s.id=r.sample_id
         LEFT JOIN item_color_selections c ON c.company_id=s.company_id AND c.id=s.selection_id
         WHERE r.company_id=$1 AND r.id=$2`, [company, combined.sample_revision_id]);
      if (!revision || (revision.item_id && revision.item_id !== combined.item_id) ||
          ['formula_id', 'factory_id', 'library_color_id'].some(key => combined[key] && combined[key] !== revision[key])) {
        throw new HttpError(400, 'The selected revision does not match this run’s item, formula, factory, or color.');
      }
    }
  }
  if (resource === 'revisions') {
    if (!record) {
      const sample = await client.query('SELECT id FROM factory_samples WHERE company_id=$1 AND id=$2 FOR UPDATE',
        [company, changes.sample_id]);
      if (!sample.rowCount) throw new HttpError(400, 'Choose an available factory sample.');
      const next = await client.query('SELECT coalesce(max(revision_number), 0) + 1 AS number FROM sample_revisions WHERE company_id=$1 AND sample_id=$2',
        [company, changes.sample_id]);
      changes.revision_number = next.rows[0].number;
      changes.created_by = actor;
    } else if (Object.keys(changes).some(key => key !== 'status' && key !== 'sample_id')) {
      throw new HttpError(409, 'Create another revision to change the sample details.');
    }
    changes.updated_by = actor;
    if (changes.status === 'approved' && current?.status !== 'approved') {
      changes.approved_by = actor;
      changes.approved_at = new Date();
    } else if (changes.status && changes.status !== 'approved') {
      changes.approved_by = null;
      changes.approved_at = null;
    }
  }
  if (resource === 'documents' && record && current.has_file && 'filename' in changes && changes.filename !== current.filename) {
    throw new HttpError(409, 'Create a new document reference to attach a different file.');
  }
  if (resource === 'documents') {
    const document = { ...current, ...changes };
    if (document.run_id) {
      const { rows: [run] } = await client.query('SELECT item_id, factory_id FROM production_runs WHERE company_id=$1 AND id=$2',
        [company, document.run_id]);
      if (!run || (document.item_id && document.item_id !== run.item_id) ||
        (document.factory_id && document.factory_id !== run.factory_id)) {
        throw new HttpError(400, 'The document must match its production run’s item and factory.');
      }
    }
  }
  if (resource === 'images' && !record) changes.uploaded_by = actor;
  const columns = Object.keys(changes);
  if (!columns.length) throw new HttpError(400, 'Provide at least one field to update.');
  // Column names come from strict schemas or server assignments. User values are parameters.
  const values = columns.map(column => column === 'ingredients' ? JSON.stringify(changes[column]) : changes[column]);
  try {
    const result = record
      ? await client.query(
        `UPDATE ${table} SET ${columns.map((column, index) => `${column}=$${index + 3}`).join(', ')}
         WHERE company_id=$1 AND id=$2 RETURNING id`, [company, record, ...values])
      : await client.query(
        `INSERT INTO ${table} (company_id, ${columns.join(', ')})
         VALUES ($1, ${columns.map((_, index) => `$${index + 2}`).join(', ')}) RETURNING id`, [company, ...values]);
    if (!result.rows.length) throw new HttpError(404, 'Record not found.');
    return readCatalog(client, company, resource, result.rows[0].id);
  } catch (error) {
    const code = (error as { code?: string }).code;
    if (code === '23503' || code === '23514') throw new HttpError(400, 'The selected records cannot be linked.');
    if (code === '23505') throw new HttpError(409, 'That record identifier is already in use.');
    throw error;
  }
}
