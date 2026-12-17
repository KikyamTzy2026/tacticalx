import express from 'express';
import { randomBytes } from 'node:crypto';
import { rateLimit } from 'express-rate-limit';
import { and, desc, eq, gt, sql } from 'drizzle-orm';
import { db } from './db/index.js';
import { users, playerStats, playerSettings, weaponStats, matches, matchPlayers } from './db/schema.js';
import { hashPassword, verifyPassword, signToken, requireAuth } from './auth.js';
import { PRIMARIES, SECONDARIES } from '../../shared/weapons.js';

const USERNAME_RE = /^[A-Za-z0-9_-]{3,16}$/;
const EMAIL_RE = /^[^\s@]{1,64}@[^\s@]{1,190}\.[^\s@]{2,}$/;
const HEX_RE = /^#[0-9a-fA-F]{6}$/;
const clamp = (v, a, b) => Math.min(b, Math.max(a, v));

const limiter = (windowMs, max) => rateLimit({
  windowMs, limit: max, standardHeaders: 'draft-7', legacyHeaders: false,
  message: { error: 'Too many requests, slow down.' },
});

const publicUser = (u) => ({ id: u.id, username: u.username, createdAt: u.createdAt });
const num = (v) => (typeof v === 'number' && Number.isFinite(v) ? v : null);

function shapeStats(s) {
  const kd = s.deaths ? s.kills / s.deaths : s.kills;
  return {
    ...s,
    kd: Math.round(kd * 100) / 100,
    accuracy: s.shotsFired ? Math.round((s.shotsHit / s.shotsFired) * 1000) / 10 : 0,
    headshotRate: s.kills ? Math.round((s.headshots / s.kills) * 1000) / 10 : 0,
    winRate: s.matchesPlayed ? Math.round((s.matchesWon / s.matchesPlayed) * 1000) / 10 : 0,
  };
}

export function sanitizeSettings(b) {
  const out = {};
  if (num(b.sensitivity) !== null) out.sensitivity = clamp(b.sensitivity, 0.1, 5);
  if (num(b.adsMultiplier) !== null) out.adsMultiplier = clamp(b.adsMultiplier, 0.2, 2);
  if (num(b.fov) !== null) out.fov = Math.round(clamp(b.fov, 60, 100));
  if (num(b.masterVolume) !== null) out.masterVolume = clamp(b.masterVolume, 0, 1);
  if (typeof b.invertY === 'boolean') out.invertY = b.invertY;
  if (typeof b.crosshairColor === 'string' && HEX_RE.test(b.crosshairColor)) out.crosshairColor = b.crosshairColor;
  if (num(b.crosshairSize) !== null) out.crosshairSize = Math.round(clamp(b.crosshairSize, 2, 20));
  if (typeof b.shadows === 'boolean') out.shadows = b.shadows;
  if (typeof b.showFps === 'boolean') out.showFps = b.showFps;
  if (PRIMARIES.includes(b.loadoutPrimary)) out.loadoutPrimary = b.loadoutPrimary;
  if (SECONDARIES.includes(b.loadoutSecondary)) out.loadoutSecondary = b.loadoutSecondary;
  if (['auto', 'red', 'blue'].includes(b.preferredTeam)) out.preferredTeam = b.preferredTeam;
  return out;
}

const stripSettings = ({ userId, updatedAt, ...rest }) => rest;

export function buildRouter(getStats) {
  const r = express.Router();

  r.get('/health', (_req, res) => res.json({ ok: true, ...getStats() }));


  // Server-issued guest identity. The signed token is stored on this device.
  r.post('/auth/guest', limiter(60 * 60 * 1000, 30), async (_req, res) => {
    try {
      for (let attempt = 0; attempt < 8; attempt++) {
        const suffix = randomBytes(4).toString('hex').slice(0, 6).toUpperCase();
        const username = `Player${suffix}`;
        const passwordHash = await hashPassword(randomBytes(32).toString('hex'));
        try {
          const user = await db.transaction(async (tx) => {
            const [u] = await tx.insert(users).values({
              username, usernameLower: username.toLowerCase(),
              email: null, emailLower: null, passwordHash,
            }).returning();
            await tx.insert(playerStats).values({ userId: u.id });
            await tx.insert(playerSettings).values({ userId: u.id });
            return u;
          });
          return res.status(201).json({ token: signToken(user), user: publicUser(user), guest: true });
        } catch (e) {
          if ((e.cause?.code ?? e.code) !== '23505') throw e;
        }
      }
      return res.status(503).json({ error: 'Could not create a guest session. Please retry.' });
    } catch (e) {
      console.error('[guest]', e.cause?.message ?? e.message);
      return res.status(500).json({ error: 'Could not start a guest session' });
    }
  });

  r.post('/auth/register', limiter(60 * 60 * 1000, 15), async (req, res) => {
    const { username, password, email } = req.body || {};
    if (typeof username !== 'string' || !USERNAME_RE.test(username)) {
      return res.status(400).json({ error: 'Username must be 3-16 characters: letters, numbers, _ or -' });
    }
    if (typeof password !== 'string' || password.length < 8 || password.length > 72) {
      return res.status(400).json({ error: 'Password must be 8-72 characters' });
    }
    let cleanEmail = null;
    if (email !== undefined && email !== null && email !== '') {
      if (typeof email !== 'string' || email.length > 254 || !EMAIL_RE.test(email)) {
        return res.status(400).json({ error: 'Invalid email address' });
      }
      cleanEmail = email.trim();
    }
    try {
      const passwordHash = await hashPassword(password);
      const user = await db.transaction(async (tx) => {
        const [u] = await tx.insert(users).values({
          username, usernameLower: username.toLowerCase(), email: cleanEmail,
          emailLower: cleanEmail ? cleanEmail.toLowerCase() : null, passwordHash,
        }).returning();
        await tx.insert(playerStats).values({ userId: u.id });
        await tx.insert(playerSettings).values({ userId: u.id });
        return u;
      });
      res.status(201).json({ token: signToken(user), user: publicUser(user) });
    } catch (e) {
      if ((e.cause?.code ?? e.code) === '23505') return res.status(409).json({ error: 'Username or email is already taken' });
      console.error('[register]', e.cause?.message ?? e.message);
      res.status(500).json({ error: 'Could not create account' });
    }
  });

  r.post('/auth/login', limiter(15 * 60 * 1000, 30), async (req, res) => {
    const { username, password } = req.body || {};
    if (typeof username !== 'string' || typeof password !== 'string' || password.length > 200) {
      return res.status(400).json({ error: 'Username and password are required' });
    }
    try {
      const key = username.trim().toLowerCase();
      const [u] = await db.select().from(users)
        .where(key.includes('@') ? eq(users.emailLower, key) : eq(users.usernameLower, key)).limit(1);
      const ok = await verifyPassword(password, u?.passwordHash);
      if (!u || !ok) return res.status(401).json({ error: 'Invalid username or password' });
      await db.update(users).set({ lastLoginAt: new Date() }).where(eq(users.id, u.id));
      res.json({ token: signToken(u), user: publicUser(u) });
    } catch (e) {
      console.error('[login]', e.message);
      res.status(500).json({ error: 'Login failed' });
    }
  });

  r.get('/me', requireAuth, async (req, res) => {
    const [u] = await db.select().from(users).where(eq(users.id, req.user.id)).limit(1);
    if (!u) return res.status(401).json({ error: 'Account no longer exists' });
    const [s] = await db.select().from(playerStats).where(eq(playerStats.userId, u.id));
    const [set] = await db.select().from(playerSettings).where(eq(playerSettings.userId, u.id));
    res.json({ user: publicUser(u), stats: shapeStats(s), settings: stripSettings(set) });
  });

  r.get('/settings', requireAuth, async (req, res) => {
    const [set] = await db.select().from(playerSettings).where(eq(playerSettings.userId, req.user.id));
    res.json({ settings: stripSettings(set) });
  });

  r.put('/settings', requireAuth, limiter(60 * 1000, 60), async (req, res) => {
    const patch = sanitizeSettings(req.body || {});
    if (!Object.keys(patch).length) return res.status(400).json({ error: 'No valid settings supplied' });
    const [set] = await db.update(playerSettings).set({ ...patch, updatedAt: new Date() })
      .where(eq(playerSettings.userId, req.user.id)).returning();
    res.json({ settings: stripSettings(set) });
  });

  r.get('/profile/:username', async (req, res) => {
    const key = String(req.params.username || '').toLowerCase();
    if (!USERNAME_RE.test(key)) return res.status(404).json({ error: 'Player not found' });
    const [u] = await db.select().from(users).where(eq(users.usernameLower, key)).limit(1);
    if (!u) return res.status(404).json({ error: 'Player not found' });
    const [s] = await db.select().from(playerStats).where(eq(playerStats.userId, u.id));
    const weapons = await db.select({
      weapon: weaponStats.weapon, kills: weaponStats.kills, headshots: weaponStats.headshots,
      shotsFired: weaponStats.shotsFired, shotsHit: weaponStats.shotsHit, damageDealt: weaponStats.damageDealt,
    }).from(weaponStats).where(eq(weaponStats.userId, u.id)).orderBy(desc(weaponStats.kills));
    const history = await db.select({
      matchId: matches.id, endedAt: matches.endedAt, mode: matches.mode, map: matches.map,
      redScore: matches.redScore, blueScore: matches.blueScore, durationSeconds: matches.durationSeconds,
      team: matchPlayers.team, kills: matchPlayers.kills, deaths: matchPlayers.deaths, result: matchPlayers.result,
    }).from(matchPlayers).innerJoin(matches, eq(matches.id, matchPlayers.matchId))
      .where(eq(matchPlayers.userId, u.id)).orderBy(desc(matches.endedAt)).limit(15);
    res.json({ user: publicUser(u), stats: shapeStats(s), weapons, history });
  });

  r.get('/leaderboard', async (req, res) => {
    const sorts = {
      kills: desc(playerStats.kills),
      wins: desc(playerStats.matchesWon),
      headshots: desc(playerStats.headshots),
      matches: desc(playerStats.matchesPlayed),
      kd: desc(sql`${playerStats.kills}::float / greatest(${playerStats.deaths}, 1)`),
    };
    const sort = sorts[req.query.sort] ? req.query.sort : 'kills';
    const limit = clamp(parseInt(req.query.limit, 10) || 25, 1, 100);
    const rows = await db.select({
      username: users.username, kills: playerStats.kills, deaths: playerStats.deaths, headshots: playerStats.headshots,
      shotsFired: playerStats.shotsFired, shotsHit: playerStats.shotsHit, matchesPlayed: playerStats.matchesPlayed,
      matchesWon: playerStats.matchesWon, matchesLost: playerStats.matchesLost, matchesDrawn: playerStats.matchesDrawn,
      damageDealt: playerStats.damageDealt, playtimeSeconds: playerStats.playtimeSeconds,
    }).from(playerStats).innerJoin(users, eq(users.id, playerStats.userId))
      .where(and(gt(playerStats.matchesPlayed, 0)))
      .orderBy(sorts[sort], desc(playerStats.kills)).limit(limit);
    res.json({ sort, rows: rows.map((s, i) => ({ rank: i + 1, ...shapeStats(s) })) });
  });

  r.get('/matches/:id', async (req, res) => {
    if (!/^[0-9a-f-]{36}$/i.test(req.params.id)) return res.status(404).json({ error: 'Match not found' });
    const [m] = await db.select().from(matches).where(eq(matches.id, req.params.id)).limit(1);
    if (!m) return res.status(404).json({ error: 'Match not found' });
    const players = await db.select({
      username: users.username, team: matchPlayers.team, kills: matchPlayers.kills, deaths: matchPlayers.deaths,
      headshots: matchPlayers.headshots, damageDealt: matchPlayers.damageDealt, result: matchPlayers.result,
    }).from(matchPlayers).innerJoin(users, eq(users.id, matchPlayers.userId)).where(eq(matchPlayers.matchId, m.id));
    res.json({ match: m, players });
  });

  return r;
}
