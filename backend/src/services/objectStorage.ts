import { DeleteObjectCommand, GetObjectCommand, PutObjectCommand, S3Client } from '@aws-sdk/client-s3';
import { environment } from '../config/environment.js';
import { HttpError } from '../middleware/errors.js';

const { OBJECT_STORAGE_BUCKET: bucket, OBJECT_STORAGE_REGION: region, OBJECT_STORAGE_ENDPOINT: endpoint } = environment;
const storage = bucket ? new S3Client({ region, endpoint, forcePathStyle: Boolean(endpoint),
  requestChecksumCalculation: 'WHEN_REQUIRED', responseChecksumValidation: 'WHEN_REQUIRED' }) : undefined;

export function imageType(bytes: Buffer) {
  if (bytes.subarray(0, 8).equals(Buffer.from('89504e470d0a1a0a', 'hex'))) return 'image/png';
  if (bytes.subarray(0, 3).equals(Buffer.from('ffd8ff', 'hex'))) return 'image/jpeg';
  if (bytes.toString('ascii', 0, 4) === 'RIFF' && bytes.toString('ascii', 8, 12) === 'WEBP') return 'image/webp';
}

function requireStorage() {
  if (!storage) throw new HttpError(503, 'Private file storage is unavailable.');
  return storage;
}

export async function putPrivateObject(key: string, bytes: Buffer, contentType: string) {
  await requireStorage().send(new PutObjectCommand({ Bucket: bucket, Key: key, Body: bytes, ContentType: contentType,
    CacheControl: 'private, no-store' }), { abortSignal: AbortSignal.timeout(30000) });
}

export async function getPrivateObject(key: string) {
  const result = await requireStorage().send(new GetObjectCommand({ Bucket: bucket, Key: key }),
    { abortSignal: AbortSignal.timeout(30000) });
  if (!result.Body) throw new HttpError(404, 'The file is unavailable.');
  return Buffer.from(await result.Body.transformToByteArray());
}

export async function removePrivateObject(key: string) {
  await requireStorage().send(new DeleteObjectCommand({ Bucket: bucket, Key: key }),
    { abortSignal: AbortSignal.timeout(10000) });
}
