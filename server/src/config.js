import dotenv from 'dotenv';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const here = path.dirname(fileURLToPath(import.meta.url));
// server/.env first, then repo-root .env. Real environment variables always win.
dotenv.config({ path: path.resolve(here, '../.env'), quiet: true });
dotenv.config({ path: path.resolve(here, '../../.env'), quiet: true });

function need(name) {
  const v = process.env[name];
  if (!v || !v.trim()) {
    console.error(`[config] Missing required environment variable ${name}. See .env.example.`);
    process.exit(1);
  }
  return v.trim();
}

export const config = {
  port: Number(process.env.PORT) || 3001,
  databaseUrl: need('DATABASE_URL'),
  clientUrls: (process.env.CLIENT_URL || 'http://localhost:5173').split(',').map((s) => s.trim()).filter(Boolean),
  isProd: process.env.NODE_ENV === 'production',
  get jwtSecret() {
    const v = need('JWT_SECRET');
    if (v.length < 24) {
      console.error('[config] JWT_SECRET must be at least 24 characters. Generate one with: openssl rand -hex 32');
      process.exit(1);
    }
    return v;
  },
};
