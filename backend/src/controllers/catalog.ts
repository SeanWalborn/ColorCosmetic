import type { RequestHandler } from 'express';
import { z } from 'zod';
import { companyAccess, sessionUser, transaction } from '../services/accounts.js';
import { catalogResource, readCatalog, saveCatalog } from '../services/catalog.js';

export const companyCatalog: RequestHandler = async (request, response) => {
  const actor = await sessionUser(request);
  const company = z.uuid().parse(request.params.company);
  const resource = catalogResource.parse(request.params.resource);
  const record = z.uuid().optional().parse(request.params.record);
  const read = request.method === 'GET';
  const result = await transaction(async client => {
    const role = await companyAccess(client, company, actor, undefined, !read);
    return read
      ? readCatalog(client, company, resource, record)
      : saveCatalog(client, company, actor, role, resource, request.body, record);
  });
  response.status(request.method === 'POST' ? 201 : 200).json(result);
};
