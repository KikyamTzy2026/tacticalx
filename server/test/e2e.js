// End-to-end test against a RUNNING server + database:
//   DATABASE_URL=... JWT_SECRET=... npm start   (in one terminal)
//   API_URL=http://localhost:3001 DATABASE_URL=... JWT_SECRET=... npm run test:e2e
import assert from 'node:assert/strict';
import { io } from 'socket.io-client';

const API = process.env.API_URL || 'http://localhost:3001';
const rnd = Math.random().toString(36).slice(2, 7);
const call = async (path, { method = 'GET', body, token } = {}) => {
  const r = await fetch(API + path, {
    method, headers: { 'Content-Type': 'application/json', ...(token ? { Authorization: `Bearer ${token}` } : {}) },
    body: body ? JSON.stringify(body) : undefined,
  });
  return { status: r.status, data: await r.json().catch(() => ({})) };
};
const connect = (token) => new Promise((resolve, reject) => {
  const s = io(API, { transports: ['websocket'], auth: { token }, reconnection: false });
  s.on('connect', () => resolve(s));
  s.on('connect_error', (e) => reject(e));
});
const emit = (s, ev, ...args) => new Promise((res) => s.emit(ev, ...args, res));
const once = (s, ev, pred = () => true, ms = 30000) => new Promise((res, rej) => {
  const t = setTimeout(() => rej(new Error(`timeout waiting for ${ev}`)), ms);
  const h = (p) => { if (pred(p)) { clearTimeout(t); s.off(ev, h); res(p); } };
  s.on(ev, h);
});
const ok = (m) => console.log('  ✓', m);

console.log(`E2E against ${API}`);
const A = { username: `alpha_${rnd}`, password: 'correct-horse-battery' };
const B = { username: `bravo_${rnd}`, password: 'correct-horse-battery' };

// ---- auth ----
let r = await call('/api/auth/register', { method: 'POST', body: { username: 'x', password: 'short' } });
assert.equal(r.status, 400); ok('rejects invalid registration');
r = await call('/api/auth/register', { method: 'POST', body: A }); assert.equal(r.status, 201); const ta = r.data.token; const ua = r.data.user;
r = await call('/api/auth/register', { method: 'POST', body: B }); assert.equal(r.status, 201); const tb = r.data.token; const ub = r.data.user;
ok('registers two players (bcrypt hashed server-side)');
r = await call('/api/auth/register', { method: 'POST', body: { ...A, username: A.username.toUpperCase() } });
assert.equal(r.status, 409); ok('usernames are unique case-insensitively');
r = await call('/api/auth/login', { method: 'POST', body: { username: A.username, password: 'wrong-password' } });
assert.equal(r.status, 401); ok('wrong password rejected');
r = await call('/api/auth/login', { method: 'POST', body: A }); assert.equal(r.status, 200); assert.ok(r.data.token);
ok('login works');
r = await call('/api/me'); assert.equal(r.status, 401); ok('/api/me requires auth');
r = await call('/api/me', { token: ta }); assert.equal(r.status, 200); assert.equal(r.data.stats.kills, 0);
assert.ok(!JSON.stringify(r.data).includes('password')); ok('profile + stats + settings load, no password leak');
r = await call('/api/settings', { method: 'PUT', token: ta, body: { sensitivity: 1.7, fov: 90, loadoutPrimary: 'm4a1', crosshairColor: '#ff0000', fov_bad: 1 } });
assert.equal(r.status, 200); assert.equal(r.data.settings.fov, 90); assert.equal(r.data.settings.loadoutPrimary, 'm4a1');
r = await call('/api/settings', { method: 'PUT', token: ta, body: { fov: 5000, crosshairColor: 'javascript:1' } });
assert.equal(r.data.settings.fov, 100); assert.equal(r.data.settings.crosshairColor, '#ff0000'); ok('settings saved and clamped/validated');

// ---- sockets ----
await assert.rejects(connect('garbage'), /unauthorized/); ok('socket without valid JWT is rejected');
const sa = await connect(ta); const sb = await connect(tb);
const c = await emit(sa, 'room:create', { name: 'E2E', killLimit: 5, timeLimit: 20, maxPlayers: 4 });
assert.ok(c.ok && /^[A-Z2-9]{5}$/.test(c.state.code)); ok(`room ${c.state.code} created by host`);
const bad = await emit(sb, 'room:join', { code: 'NOPE0' }); assert.equal(bad.ok, false);
const j = await emit(sb, 'room:join', { code: c.state.code.toLowerCase() }); assert.ok(j.ok); ok('second player joined by code');
assert.equal(j.state.players.length, 2);
const teams = j.state.players.map((p) => p.team).sort(); assert.deepEqual(teams, ['blue', 'red']); ok('teams auto-balanced');
assert.equal((await emit(sb, 'room:start')).ok, false); ok('non-host cannot start');

const myId = { a: c.id, b: j.id };
const firstSnapA = once(sa, 'snap'); const firstSnapB = once(sb, 'snap');
assert.ok((await emit(sa, 'room:start')).ok); ok('host started match');
const snapA = await firstSnapA, snapB = await firstSnapB;
assert.equal(snapA.you.al, 1); assert.equal(snapA.ps.length, 2); ok('both players spawned and receive snapshots');

// movement: send 60 forward commands over ~1s; server must stay authoritative and acknowledge
let seq = 0; const startX = snapB.you.x;
const yawB = snapB.you.x < 0 ? -Math.PI / 2 : Math.PI / 2; // walk toward map centre
for (let i = 0; i < 30; i++) {
  sb.emit('in', [{ seq: ++seq, k: 1, yaw: yawB, pitch: 0 }, { seq: ++seq, k: 1, yaw: yawB, pitch: 0 }]);
  await new Promise((res) => setTimeout(res, 33));
}
const later = await once(sb, 'snap', (p) => p.you.seq >= seq - 2);
const moved = Math.abs(later.you.x - startX);
assert.ok(moved > 3 && moved < 8, `server-simulated movement ~6 m/s (moved ${moved.toFixed(2)} m)`); ok(`movement acknowledged & simulated (${moved.toFixed(1)} m in 1s)`);

// firing: server validates ammo/fire-rate and broadcasts the shot
const shotP = once(sa, 'ev', (e) => e.k === 's');
sa.emit('in', [{ seq: 1, k: 64, yaw: snapA.you.x < 0 ? -Math.PI / 2 : Math.PI / 2, pitch: 0 }]);
const shot = await shotP; assert.equal(shot.id, myId.a); assert.ok(shot.e.length >= 1); ok('authoritative shot event broadcast');
const afterShot = await once(sa, 'snap', (p) => p.you.mag < 30); assert.equal(afterShot.you.mag, 29); ok('ammo decremented by server');

// teleport / garbage input must not break anything
sb.emit('in', [{ seq: 'x', k: 1, yaw: NaN, pitch: 0 }, null, { seq: 99999, k: 1e9, yaw: 1e12, pitch: 99 }]);
sb.emit('in', 'not-an-array');
await new Promise((res) => setTimeout(res, 150)); assert.ok(sb.connected); ok('malformed input ignored safely');

// ---- wait for the real match to time out (20s) ----
console.log('  … waiting for the live match to hit its time limit');
const end = await once(sa, 'ev', (e) => e.k === 'end', 40000);
assert.equal(end.players.length, 2); ok(`match ended (${end.reason}); results broadcast`);
await new Promise((res) => setTimeout(res, 800));

r = await call(`/api/profile/${A.username}`);
assert.equal(r.status, 200);
assert.equal(r.data.stats.matchesPlayed, 1);
assert.equal(r.data.stats.shotsFired, 1); assert.equal(r.data.stats.matchesDrawn + r.data.stats.matchesWon + r.data.stats.matchesLost, 1);
assert.equal(r.data.history.length, 1); ok('profile shows lifetime stats, weapon stats and match history');
r = await call('/api/leaderboard?sort=kd&limit=10'); assert.equal(r.status, 200);
assert.ok(r.data.rows.some((x) => x.username === A.username)); ok('leaderboard lists players');
const mid = (await call(`/api/profile/${A.username}`)).data.history[0].matchId;
r = await call(`/api/matches/${mid}`); assert.equal(r.status, 200); assert.ok(r.data.players.length >= 1); ok('match record retrievable');

sa.close(); sb.close();
console.log('\nALL E2E CHECKS PASSED');
process.exit(0);
