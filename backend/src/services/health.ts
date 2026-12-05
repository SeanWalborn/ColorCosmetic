import { database } from '../models/database.js';

export async function databaseHealth() {
  if (!database) return 'unconfigured';
  try {
    await database.query('SELECT 1');
    return 'connected';
  } catch {
    return 'unavailable';
  }
}
