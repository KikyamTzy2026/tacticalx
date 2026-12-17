// Local Postgres-compatible server (PGlite) used ONLY for automated tests - production uses Neon.
import { PGlite } from '@electric-sql/pglite';
import { PGLiteSocketServer } from '@electric-sql/pglite-socket';

const db = await PGlite.create();
const server = new PGLiteSocketServer({ db, port: 5433, host: '127.0.0.1' });
await server.start();
console.log('local test database on postgres://postgres@127.0.0.1:5433/postgres');
process.on('SIGTERM', async () => { await server.stop(); process.exit(0); });
