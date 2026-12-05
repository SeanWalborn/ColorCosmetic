import { randomUUID } from 'node:crypto';
import type { RequestHandler } from 'express';
import { fromBuffer } from 'yauzl';
import { z } from 'zod';
import { companyAccess, sessionUser, transaction } from '../services/accounts.js';
import { getPrivateObject, putPrivateObject, removePrivateObject } from '../services/objectStorage.js';
import { HttpError } from '../middleware/errors.js';

const office = {
  pptx: { part: 'ppt/presentation.xml', mime: 'application/vnd.openxmlformats-officedocument.presentationml.presentation' },
  docx: { part: 'word/document.xml', mime: 'application/vnd.openxmlformats-officedocument.wordprocessingml.document' },
  xlsx: { part: 'xl/workbook.xml', mime: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet' },
};

async function documentType(bytes: Buffer, filename: string) {
  const extension = filename.split('.').at(-1)?.toLowerCase();
  if (extension === 'pdf') {
    if (bytes.subarray(0, 5).toString() === '%PDF-' && bytes.subarray(-1024).includes(Buffer.from('%%EOF'))) return 'application/pdf';
  } else if (extension && Object.hasOwn(office, extension)) {
    const format = office[extension as keyof typeof office];
    const valid = await new Promise<boolean>(resolve => {
      fromBuffer(bytes, { lazyEntries: true, strictFileNames: true }, (error, zip) => {
        if (error || !zip) { resolve(false); return; }
        let part = false, types = false, expanded = 0;
        const invalid = () => { zip.close(); resolve(false); };
        if (zip.entryCount > 3000) { invalid(); return; }
        zip.on('error', invalid);
        zip.on('entry', entry => {
          expanded += entry.uncompressedSize;
          if (entry.isEncrypted() || expanded > 160 * 1024 * 1024 ||
            /(?:vbaProject\.bin|\/activeX\/)/i.test(entry.fileName)) { invalid(); return; }
          part ||= entry.fileName === format.part;
          types ||= entry.fileName === '[Content_Types].xml';
          zip.readEntry();
        });
        zip.on('end', () => resolve(part && types));
        zip.readEntry();
      });
    });
    if (valid) return format.mime;
  }
  throw new HttpError(415, 'Upload a valid PDF, PPTX, DOCX, or XLSX matching the reference filename.');
}

export const authorizeDocumentUpload: RequestHandler = async (req, _res, next) => {
  const actor = await sessionUser(req);
  const company = z.uuid().parse(req.params.company);
  await transaction(async client => {
    if (await companyAccess(client, company, actor) === 'viewer') throw new HttpError(403, 'Your company role cannot upload documents.');
  });
  next();
};

export const companyDocument: RequestHandler = async (req, res) => {
  const actor = await sessionUser(req);
  const company = z.uuid().parse(req.params.company);
  const record = z.uuid().parse(req.params.document);
  const document = await transaction(async client => {
    const role = await companyAccess(client, company, actor);
    const { rows: [document] } = await client.query('SELECT filename,object_key,mime_type FROM manufacturing_documents WHERE company_id=$1 AND id=$2',
      [company, record]);
    if (!document) throw new HttpError(404, 'Document not found.');
    if (req.method !== 'GET' && role === 'viewer') throw new HttpError(403, 'Your company role cannot upload documents.');
    return document;
  });
  if (req.method === 'GET') {
    if (!document.object_key) throw new HttpError(404, 'The document file is unavailable.');
    const bytes = await getPrivateObject(document.object_key);
    res.set('Cache-Control', 'private, no-store');
    if (req.query.view === '1' && document.mime_type === 'application/pdf') {
      res.set('Content-Security-Policy', "sandbox; default-src 'none'").type('application/pdf').send(bytes);
    } else res.attachment(document.filename).type(document.mime_type).send(bytes);
    return;
  }
  if (document.object_key) throw new HttpError(409, 'This document already has a file.');
  const bytes: unknown = req.body;
  if (!Buffer.isBuffer(bytes)) throw new HttpError(415, 'A file upload is required.');
  const mime = await documentType(bytes, document.filename);
  const key = `companies/${company}/documents/${randomUUID()}`;
  await putPrivateObject(key, bytes, mime);
  try {
    await transaction(async client => {
      if (await companyAccess(client, company, actor, undefined, true) === 'viewer') throw new HttpError(403, 'Document upload denied.');
      const updated = await client.query(
        `UPDATE manufacturing_documents SET object_key=$3,mime_type=$4,byte_size=$5,uploaded_by=$6
         WHERE company_id=$1 AND id=$2 AND object_key IS NULL AND filename=$7`, [company, record, key, mime, bytes.length, actor, document.filename]);
      if (!updated.rowCount) throw new HttpError(409, 'The document changed during upload. Refresh and retry.');
    });
  } catch (error) {
    await transaction(async client => {
      await companyAccess(client, company, actor);
      if (!(await client.query('SELECT 1 FROM manufacturing_documents WHERE company_id=$1 AND object_key=$2', [company, key])).rowCount) {
        await removePrivateObject(key);
      }
    }).catch(() => console.error('Manufacturing document upload cleanup could not be confirmed.'));
    throw error;
  }
  res.sendStatus(204);
};
