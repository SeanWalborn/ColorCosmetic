import type { RequestHandler } from 'express';
import { z } from 'zod';
import { companyAccess, sessionUser, transaction } from '../services/accounts.js';
import { catalog, catalogResource } from '../services/catalog.js';
import { HttpError } from '../middleware/errors.js';

const uuid = z.uuid();
const stats = ['projects', 'product_items', 'library_colors', 'factory_samples', 'production_runs'] as const;

export const workspaceOverview: RequestHandler = async (request, response) => {
  const actor = await sessionUser(request);
  const company = uuid.parse(request.params.company);
  const page = z.coerce.number().int().min(1).max(1000000).default(1).parse(request.query.page);
  const pageSize = 20;
  response.json(await transaction(async client => {
    await companyAccess(client, company, actor);
    const { rows: [counts] } = await client.query(`SELECT ${stats.map(table =>
      `(SELECT count(*)::integer FROM ${table} WHERE company_id=$1) AS ${table}`).join(', ')}`, [company]);
    const { rows: activity } = await client.query(
      `SELECT h.id,h.record_id,h.recorded_at,h.resource,h.action,
        coalesce(h.current->>'name',h.current->>'code',h.current->>'sample_number',h.current->>'batch_reference',h.current->>'description',
                 h.previous->>'name',h.previous->>'code',h.previous->>'description',h.resource) AS label,
        u.first_name, u.last_name
       FROM workspace_history h LEFT JOIN users u ON u.id=h.actor_id
       WHERE h.company_id=$1 ORDER BY h.recorded_at DESC,h.id DESC LIMIT 21 OFFSET $2`, [company, (page - 1) * pageSize]);
    return { counts, activity: activity.slice(0, pageSize), hasMore: activity.length > pageSize };
  }));
};

export const workspaceHistory: RequestHandler = async (request, response) => {
  const actor = await sessionUser(request);
  const company = uuid.parse(request.params.company);
  const table = request.params.resource === 'projects' ? 'projects' : catalog[catalogResource.parse(request.params.resource)].table;
  const record = uuid.parse(request.params.record);
  response.json(await transaction(async client => {
    await companyAccess(client, company, actor);
    return (await client.query(
      `SELECT h.id,h.action,h.recorded_at,h.previous,h.current,u.first_name,u.last_name
       FROM workspace_history h LEFT JOIN users u ON u.id=h.actor_id
       WHERE h.company_id=$1 AND h.resource=$2 AND h.record_id=$3 ORDER BY h.recorded_at DESC,h.id DESC`,
      [company, table, record])).rows;
  }));
};

export const removeWorkspaceRecord: RequestHandler = async (request, response) => {
  const actor = await sessionUser(request);
  const company = uuid.parse(request.params.company);
  const record = uuid.parse(request.params.record);
  const resource = z.enum(['projects', 'items', 'colors', 'images']).parse(request.params.resource);
  const table = resource === 'projects' ? 'projects' : catalog[resource].table;
  await transaction(async client => {
    const role = await companyAccess(client, company, actor, undefined, true);
    if (role !== 'administrator' && role !== 'manager') throw new HttpError(403, 'Only managers and administrators can remove these records.');
    const dependents = resource === 'projects' ? ['product_items:project_id'] : resource === 'items'
      ? ['item_components:item_id', 'item_color_selections:item_id'] : [];
    for (const relation of dependents) {
      const [source, column] = relation.split(':');
      if ((await client.query(`SELECT 1 FROM ${source} WHERE company_id=$1 AND ${column}=$2 LIMIT 1`, [company, record])).rowCount) {
        throw new HttpError(409, 'This record has dependent product records.');
      }
    }
    try {
      const deleted = await client.query(`DELETE FROM ${table} WHERE company_id=$1 AND id=$2`, [company, record]);
      if (!deleted.rowCount) throw new HttpError(404, 'Record not found.');
    } catch (error) {
      if ((error as { code?: string }).code === '23503') throw new HttpError(409, 'This record is still referenced.');
      throw error;
    }
  });
  response.sendStatus(204);
};
