import type { Request, Response } from 'express';
import { databaseHealth } from '../services/health.js';

export async function getHealth(_request: Request, response: Response) {
  const database = await databaseHealth();
  const ok = database !== 'unavailable';
  response.set('Cache-Control', 'no-store').status(ok ? 200 : 503).json({ ok, database });
}
