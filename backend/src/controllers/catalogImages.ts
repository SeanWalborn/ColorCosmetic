import { randomUUID } from 'node:crypto';
import type { RequestHandler } from 'express';
import { z } from 'zod';
import { HttpError } from '../middleware/errors.js';
import { companyAccess, sessionUser, transaction } from '../services/accounts.js';
import { getPrivateObject, imageType, putPrivateObject, removePrivateObject } from '../services/objectStorage.js';

export const companyImageFile: RequestHandler = async (request, response) => {
  const actor = await sessionUser(request);
  const company = z.uuid().parse(request.params.company);
  const id = z.uuid().parse(request.params.image);
  if (request.method === 'GET') {
    const image = await transaction(async client => {
      await companyAccess(client, company, actor);
      const { rows } = await client.query(
        'SELECT object_key, mime_type FROM image_metadata WHERE company_id=$1 AND id=$2 AND object_key IS NOT NULL', [company, id]);
      if (!rows[0]) throw new HttpError(404, 'The image file is unavailable.');
      return rows[0];
    });
    const bytes = await getPrivateObject(image.object_key);
    response.set('Cache-Control', 'private, no-store').type(image.mime_type).send(bytes);
    return;
  }

  const bytes = request.body;
  const contentType = Buffer.isBuffer(bytes) && imageType(bytes);
  if (!contentType || contentType !== request.headers['content-type']) throw new HttpError(415, 'Select a JPEG, PNG, or WebP image.');
  const key = `companies/${company}/images/${randomUUID()}`;
  let stored = false;
  try {
    await transaction(async client => {
      const role = await companyAccess(client, company, actor, undefined, true);
      if (role === 'viewer') throw new HttpError(403, 'Your company role cannot upload images.');
      const { rows } = await client.query('SELECT object_key FROM image_metadata WHERE company_id=$1 AND id=$2 FOR UPDATE', [company, id]);
      if (!rows[0]) throw new HttpError(404, 'Image reference not found.');
      if (rows[0].object_key) throw new HttpError(409, 'This reference already has an image file.');
      await putPrivateObject(key, bytes, contentType);
      stored = true;
      await client.query('UPDATE image_metadata SET object_key=$3, mime_type=$4, byte_size=$5, uploaded_by=$6 WHERE company_id=$1 AND id=$2',
        [company, id, key, contentType, bytes.length, actor]);
    });
  } catch (error) {
    if (stored) {
      // A lost COMMIT response can be ambiguous. Check the reference before removing an object.
      await transaction(async client => {
        await companyAccess(client, company, actor);
        const { rowCount } = await client.query('SELECT 1 FROM image_metadata WHERE company_id=$1 AND id=$2 AND object_key=$3',
          [company, id, key]);
        if (!rowCount) await removePrivateObject(key);
      }).catch(() => console.error('Image upload cleanup could not be confirmed.'));
    }
    throw error;
  }
  response.sendStatus(204);
};
