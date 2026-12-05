import 'dotenv/config';
import { z } from 'zod';

export const environment = z.object({
  NODE_ENV: z.enum(['development', 'test', 'production']).default('development'),
  PORT: z.coerce.number().int().min(1).max(65535).default(3001),
  DATABASE_URL: z.string().url().optional(),
  FRONTEND_ORIGINS: z.string().optional(),
  ACCOUNT_FRONTEND_URL: z.string().url().optional(),
  SMTP_URL: z.string().url().optional(),
  MAIL_FROM: z.email().optional(),
  OBJECT_STORAGE_BUCKET: z.string().min(1).optional(),
  OBJECT_STORAGE_REGION: z.string().min(1).optional(),
  OBJECT_STORAGE_ENDPOINT: z.url().optional(),
  TRUST_PROXY_HOPS: z.coerce.number().int().min(0).max(3).default(0),
}).parse(process.env);

const configured = environment.FRONTEND_ORIGINS?.split(',').map(value => value.trim()).filter(Boolean) ?? [];
export const origins = new Set(environment.NODE_ENV === 'production'
  ? configured : [...configured, 'http://localhost:5173', 'http://127.0.0.1:5173']);

for (const origin of origins) {
  const url = new URL(origin);
  if (url.origin !== origin || !['http:', 'https:'].includes(url.protocol) ||
      (environment.NODE_ENV === 'production' && url.protocol !== 'https:')) {
    throw new Error('FRONTEND_ORIGINS must contain exact origins. Production requires HTTPS.');
  }
}
if (environment.NODE_ENV === 'production' && (!environment.DATABASE_URL || !origins.size)) {
  throw new Error('Production requires DATABASE_URL and FRONTEND_ORIGINS.');
}


if (environment.ACCOUNT_FRONTEND_URL) {
  const accountUrl = new URL(environment.ACCOUNT_FRONTEND_URL);
  if (!origins.has(accountUrl.origin) || accountUrl.username || accountUrl.password || accountUrl.search || accountUrl.hash ||
      (environment.NODE_ENV === 'production' && accountUrl.protocol !== 'https:')) {
    throw new Error('ACCOUNT_FRONTEND_URL must be an allowed frontend URL without query or fragment.');
  }
}

if (environment.OBJECT_STORAGE_BUCKET && !environment.OBJECT_STORAGE_REGION) {
  throw new Error('OBJECT_STORAGE_REGION is required for object storage.');
}
if (environment.NODE_ENV === 'production' && environment.OBJECT_STORAGE_ENDPOINT &&
    new URL(environment.OBJECT_STORAGE_ENDPOINT).protocol !== 'https:') {
  throw new Error('Production object storage requires an HTTPS endpoint.');
}
