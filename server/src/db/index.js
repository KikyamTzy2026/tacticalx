import pg from 'pg';
import { drizzle } from 'drizzle-orm/node-postgres';
import { config } from '../config.js';
import * as schema from './schema.js';

// DATABASE_URL (Neon) is only ever read here, on the server. Neon connection strings carry sslmode=require.
export const pool = new pg.Pool({
  connectionString: config.databaseUrl,
  max: Number(process.env.DB_POOL_MAX) || 10,
  idleTimeoutMillis: 30_000,
  connectionTimeoutMillis: 15_000,
});
pool.on('error', (e) => console.error('[db] idle client error:', e.message));

export const db = drizzle(pool, { schema });
export { schema };
