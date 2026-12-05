import type { PoolClient } from 'pg';
import type { Request, Response } from 'express';
import { environment } from '../config/environment.js';
import { database } from '../models/database.js';
import { HttpError } from '../middleware/errors.js';
import { hashToken, makeToken } from './credentials.js';

export type Role = 'administrator' | 'manager' | 'developer' | 'viewer';
export const roles = ['administrator', 'manager', 'developer', 'viewer'] as const;
const production = environment.NODE_ENV === 'production';
const cookieName = production ? '__Host-color-session' : 'color-session';
const cookieOptions = { httpOnly: true, secure: production, sameSite: 'lax' as const, path: '/' };
const lifetime = 8 * 60 * 60 * 1000;

export function requireDatabase() {
  if (!database || !environment.ACCOUNT_FRONTEND_URL) throw new HttpError(503, 'Company accounts are unavailable.');
  return database;
}

export async function transaction<T>(work: (client: PoolClient) => Promise<T>) {
  const client = await requireDatabase().connect();
  try {
    await client.query('BEGIN');
    const result = await work(client);
    await client.query('COMMIT');
    return result;
  } catch (error) {
    await client.query('ROLLBACK');
    if ((error as { code?: string }).code === '23505') throw new HttpError(409, 'An account, company, or invitation already uses those details.');
    throw error;
  } finally {
    client.release();
  }
}

export function sessionToken(request: Request) {
  const entry = request.headers.cookie?.split(';').map(part => part.trim()).find(part => part.startsWith(cookieName + '='));
  const value = entry?.slice(cookieName.length + 1);
  return value && /^[\w-]{43}$/.test(value) ? hashToken(value) : undefined;
}

export async function createSession(client: PoolClient, userId: string, oldHash?: string) {
  const token = makeToken();
  if (oldHash) await client.query('DELETE FROM account_sessions WHERE token_hash = $1', [oldHash]);
  await client.query('INSERT INTO account_sessions (token_hash, user_id, expires_at) VALUES ($1, $2, $3)', [
    hashToken(token), userId, new Date(Date.now() + lifetime),
  ]);
  return token;
}

export function setSession(response: Response, token: string) {
  response.cookie(cookieName, token, { ...cookieOptions, maxAge: lifetime });
}

export function clearSession(response: Response) {
  response.clearCookie(cookieName, cookieOptions);
}

export async function sessionUser(request: Request) {
  const token = sessionToken(request);
  if (!token) throw new HttpError(401, 'Sign in to continue.');
  const { rows } = await requireDatabase().query<{ id: string }>(
    'SELECT user_id AS id FROM account_sessions WHERE token_hash = $1 AND expires_at > now()', [token],
  );
  if (!rows[0]) throw new HttpError(401, 'Sign in to continue.');
  return rows[0].id;
}

export async function companyAccess(client: PoolClient, company: string, user: string, role?: Role, lock = false) {
  if (lock) await client.query('SELECT id FROM companies WHERE id = $1 FOR UPDATE', [company]);
  const { rows } = await client.query<{ role: Role }>(
    'SELECT role FROM company_memberships WHERE company_id = $1 AND user_id = $2 AND active', [company, user],
  );
  if (!rows[0]) throw new HttpError(404, 'Company not found.');
  if (role && rows[0].role !== role) throw new HttpError(403, 'Your company role cannot perform this action.');
  await client.query("SELECT set_config('app.company_id', $1, true), set_config('app.actor_id', $2, true)", [company, user]);
  return rows[0].role;
}
