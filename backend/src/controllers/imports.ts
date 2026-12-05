import { raw, Router, type Request } from 'express';
import { z } from 'zod';
import { adminImport, commitImport, createImport, importPreview, pptxMime, prepareImport, reviewCandidate } from '../imports/jobs.js';
import { HttpError } from '../middleware/errors.js';
import { sessionUser } from '../services/accounts.js';
import { getPrivateObject } from '../services/objectStorage.js';

const uuid = z.uuid();
async function context(request: Request) {
  return { company: uuid.parse(request.params.company), actor: await sessionUser(request) };
}

export const importsRouter = Router({ mergeParams: true });
importsRouter.get('/', async (request, response) => {
  const { company, actor } = await context(request);
  response.json(await importPreview(company, actor));
});
importsRouter.post('/', async (request, _response, next) => {
  const { company, actor } = await context(request);
  await adminImport(company, actor, async () => undefined);
  next();
}, raw({ type: [pptxMime, 'application/octet-stream'], limit: '64mb' }), async (request, response) => {
  const { company, actor } = await context(request);
  const project = uuid.parse(request.query.project);
  const name = z.string().trim().min(1).max(240).regex(/^[^/\\\u0000-\u001f]+$/).parse(request.query.filename);
  if (!Buffer.isBuffer(request.body)) throw new HttpError(415, 'Choose a PowerPoint .pptx file.');
  response.status(201).json({ id: await createImport(company, actor, project, name, request.body) });
});
importsRouter.get('/:job', async (request, response) => {
  const { company, actor } = await context(request);
  response.json(await importPreview(company, actor, uuid.parse(request.params.job)));
});
importsRouter.post('/:job/process', async (request, response) => {
  const { company, actor } = await context(request);
  await prepareImport(company, actor, uuid.parse(request.params.job));
  response.sendStatus(202);
});
importsRouter.patch('/:job/candidates/:candidate', async (request, response) => {
  const { company, actor } = await context(request);
  await reviewCandidate(company, actor, uuid.parse(request.params.job), uuid.parse(request.params.candidate), request.body);
  response.sendStatus(204);
});
importsRouter.post('/:job/commit', async (request, response) => {
  const { company, actor } = await context(request);
  response.json(await commitImport(company, actor, uuid.parse(request.params.job)));
});
importsRouter.get('/:job/source', async (request, response) => {
  const { company, actor } = await context(request);
  const job = uuid.parse(request.params.job);
  const source = await adminImport(company, actor, async client => {
    const { rows: [record] } = await client.query('SELECT source_key,source_name FROM import_jobs WHERE company_id=$1 AND id=$2', [company, job]);
    if (!record) throw new HttpError(404, 'Import not found.');
    return record;
  });
  response.attachment(source.source_name).type(pptxMime).send(await getPrivateObject(source.source_key));
});
importsRouter.get('/:job/images/:image', async (request, response) => {
  const { company, actor } = await context(request);
  const job = uuid.parse(request.params.job);
  const image = uuid.parse(request.params.image);
  const media = await adminImport(company, actor, async client => {
    const { rows: [record] } = await client.query('SELECT object_key,mime_type FROM import_media WHERE company_id=$1 AND job_id=$2 AND id=$3', [company, job, image]);
    if (!record) throw new HttpError(404, 'Import image not found.');
    return record;
  });
  response.type(media.mime_type).send(await getPrivateObject(media.object_key));
});
