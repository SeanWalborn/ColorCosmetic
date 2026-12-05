import { Pool } from 'pg';
import { environment } from '../config/environment.js';

export const database = environment.DATABASE_URL ? new Pool({
  connectionString: environment.DATABASE_URL,
  connectionTimeoutMillis: 3000,
  statement_timeout: 5000,
}) : undefined;

database?.on('error', () => console.error('An idle PostgreSQL connection failed.'));
