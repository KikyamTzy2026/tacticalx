import http from 'node:http';
import express from 'express';
import cors from 'cors';
import helmet from 'helmet';
import { Server } from 'socket.io';
import { config } from './config.js';
import { buildRouter } from './routes.js';
import { createGameServer } from './game/sockets.js';
import { pool } from './db/index.js';

void config.jwtSecret; // fail fast if JWT_SECRET is missing/weak

const allowAll = config.clientUrls.includes('*');
const originOk = (origin) => !origin || allowAll || config.clientUrls.includes(origin);

const app = express();
app.set('trust proxy', 1);
app.use(helmet());
app.use(cors({ origin: (origin, cb) => cb(null, originOk(origin)) }));
app.use(express.json({ limit: '10kb' }));

const server = http.createServer(app);
const io = new Server(server, {
  transports: ['websocket'],
  cors: { origin: (origin, cb) => cb(null, originOk(origin)) },
  maxHttpBufferSize: 1e5,
  pingInterval: 10000,
  pingTimeout: 15000,
});

const game = createGameServer(io);
app.use('/api', buildRouter(game.stats));
app.get('/', (_req, res) => res.json({ name: 'Tactical Strike Online server', ok: true }));
app.use((req, res) => res.status(404).json({ error: 'Not found' }));
app.use((err, _req, res, _next) => {
  console.error('[http]', err.message);
  res.status(err.status || 500).json({ error: err.status && err.status < 500 ? err.message : 'Server error' });
});

server.listen(config.port, () => console.log(`[server] listening on :${config.port} (CORS: ${config.clientUrls.join(', ')})`));

const shutdown = () => {
  console.log('[server] shutting down');
  io.close();
  server.close(() => pool.end().finally(() => process.exit(0)));
  setTimeout(() => process.exit(0), 5000).unref();
};
process.on('SIGTERM', shutdown);
process.on('SIGINT', shutdown);
process.on('unhandledRejection', (e) => console.error('[unhandledRejection]', e));
