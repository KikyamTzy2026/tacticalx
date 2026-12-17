// Verifies persistMatch writes every table correctly (run with the server STOPPED if using the single-connection test DB):
//   DATABASE_URL=... JWT_SECRET=... node test/persist.test.js
import assert from 'node:assert/strict';
import { sql } from 'drizzle-orm';
import { db, pool } from '../src/db/index.js';
import { users, playerStats, playerSettings } from '../src/db/schema.js';
import { persistMatch } from '../src/persist.js';

const tag = Math.random().toString(36).slice(2, 7);
const mk = async (n) => {
  const [u] = await db.insert(users).values({ username: `${n}_${tag}`, usernameLower: `${n}_${tag}`, passwordHash: 'x' }).returning();
  await db.insert(playerStats).values({ userId: u.id });
  await db.insert(playerSettings).values({ userId: u.id });
  return u;
};
const a = await mk('pa'), b = await mk('pb');
const now = Date.now();
const payload = () => ({
  roomCode: 'SYNTH', killLimit: 5, timeLimit: 60, score: { red: 5, blue: 2 }, winner: 'red', reason: 'killlimit',
  hostUserId: a.id, startedAt: now - 60000, endedAt: now,
  participants: [
    { userId: a.id, username: 'pa', team: 'red', kills: 5, deaths: 2, headshots: 2, damage: 640.4, shots: 40, hits: 18, seconds: 60,
      weapons: { ak47: { kills: 4, headshots: 2, shots: 30, hits: 14, damage: 500 }, glock: { kills: 1, headshots: 0, shots: 10, hits: 4, damage: 140 } } },
    { userId: b.id, username: 'pb', team: 'blue', kills: 2, deaths: 5, headshots: 0, damage: 250, shots: 25, hits: 9, seconds: 60,
      weapons: { m4a1: { kills: 2, headshots: 0, shots: 25, hits: 9, damage: 250 } } },
  ],
  killLog: [
    { killer: a.id, victim: b.id, weapon: 'ak47', hs: true, kt: 'red', vt: 'blue', t: 5000 },
    { killer: b.id, victim: a.id, weapon: 'm4a1', hs: false, kt: 'blue', vt: 'red', t: 9000 },
  ],
});
await persistMatch(payload());
await persistMatch(payload()); // second match accumulates
const q = async (t) => (await db.execute(t)).rows;
const [s] = await q(sql`select * from player_stats where user_id = ${a.id}`);
assert.equal(s.kills, 10); assert.equal(s.deaths, 4); assert.equal(s.matches_played, 2); assert.equal(s.matches_won, 2);
const [sb] = await q(sql`select * from player_stats where user_id = ${b.id}`);
assert.equal(sb.matches_lost, 2);
const w = await q(sql`select * from weapon_stats where user_id = ${a.id} and weapon = 'ak47'`);
assert.equal(w[0].kills, 8); assert.equal(w[0].shots_fired, 60);
assert.equal((await q(sql`select count(*)::int c from kills where killer_id = ${a.id}`))[0].c, 2);
assert.equal((await q(sql`select count(*)::int c from match_teams`))[0].c >= 4, true);
console.log('persist test passed: matches, match_teams, match_players, kills, player_stats, weapon_stats');
await pool.end();
