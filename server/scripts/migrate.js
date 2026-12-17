// Applies SQL migrations from ./drizzle to the database in DATABASE_URL (Neon). Safe to run repeatedly.
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { migrate } from 'drizzle-orm/node-postgres/migrator';
import { db, pool } from '../src/db/index.js';

const here = path.dirname(fileURLToPath(import.meta.url));
try {
  await migrate(db, { migrationsFolder: path.resolve(here, '../drizzle') });
  console.log('[migrate] database is up to date');
} catch (e) {
  console.error('[migrate] failed:', e.message);
  process.exitCode = 1;
} finally {
  await pool.end();
}
