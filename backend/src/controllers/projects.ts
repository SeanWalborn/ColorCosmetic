import type { RequestHandler } from 'express';
import { z } from 'zod';
import { HttpError } from '../middleware/errors.js';
import { companyAccess, sessionUser, transaction } from '../services/accounts.js';

const projectInput = z.object({
  name: z.string().trim().min(1).max(100),
  category: z.string().trim().min(1).max(100),
  description: z.string().trim().min(1).max(1200),
  status: z.enum(['development', 'review', 'approved', 'production']),
}).strict();

export const getCompanyProjects: RequestHandler = async (request, response) => {
  const user = await sessionUser(request);
  const company = z.uuid().parse(request.params.company);
  const projects = await transaction(async client => {
    await companyAccess(client, company, user);
    const result = await client.query(
      'SELECT id,name,category,description,status,updated_at FROM projects WHERE company_id=$1 ORDER BY updated_at DESC', [company]);
    return result.rows;
  });
  response.json(projects);
};

export const saveCompanyProject: RequestHandler = async (request, response) => {
  const user = await sessionUser(request);
  const company = z.uuid().parse(request.params.company);
  const id = request.params.project ? z.uuid().parse(request.params.project) : undefined;
  const data = projectInput.parse(request.body);
  const project = await transaction(async client => {
    const role = await companyAccess(client, company, user, undefined, true);
    if (role === 'viewer') throw new HttpError(403, 'Your company role cannot edit projects.');
    if (role === 'developer') {
      const existing = id ? await client.query('SELECT status FROM projects WHERE company_id=$1 AND id=$2', [company, id]) : undefined;
      if (data.status === 'approved' || existing?.rows[0]?.status === 'approved') {
        throw new HttpError(403, 'Only managers and administrators can change approved projects.');
      }
    }
    const fields = [company, data.name, data.category, data.description, data.status, user];
    const result = id ? await client.query(
      `UPDATE projects SET name=$2,category=$3,description=$4,status=$5,updated_by=$6
       WHERE company_id=$1 AND id=$7 RETURNING id,name,category,description,status,updated_at`, [...fields, id])
      : await client.query(
        `INSERT INTO projects (company_id,name,category,description,status,created_by,updated_by)
         VALUES ($1,$2,$3,$4,$5,$6,$6) RETURNING id,name,category,description,status,updated_at`, fields);
    if (!result.rows[0]) throw new HttpError(404, 'Project not found.');
    return result.rows[0];
  });
  response.status(id ? 200 : 201).json(project);
};
