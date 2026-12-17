// Unit tests for the authoritative simulation (no database / network needed): node --test test/sim.test.js
import test from 'node:test';
import assert from 'node:assert/strict';
import { Room } from '../src/game/room.js';
import { KEY } from '../../shared/movement.js';
import { WEAPONS } from '../../shared/weapons.js';

function fakeSocket() {
  const s = { log: [], emit(ev, p) { s.log.push([ev, p]); }, volatile: null };
  s.volatile = s;
  return s;
}

function setup(opts = {}) {
  let now = 1_000_000;
  const persisted = [];
  const room = new Room('TEST1', { killLimit: 50, timeLimit: 600, ...opts }, {
    clock: () => now, rand: () => 0, persist: async (m) => { persisted.push(m); },
  });
  const sa = fakeSocket(), sb = fakeSocket();
  const a = room.addPlayer(sa, { id: 'ua', username: 'Alpha' }, { team: 'red' }).player;
  const b = room.addPlayer(sb, { id: 'ub', username: 'Bravo' }, { team: 'blue' }).player;
  assert.equal(a.team, 'red'); assert.equal(b.team, 'blue');
  assert.equal(room.start(a), null);
  return { room, a, b, sa, sb, persisted, advance: (ms) => { now += ms; }, clock: () => now };
}

let seq = 0;
const cmd = (k, yaw, pitch) => ({ seq: ++seq, k, yaw, pitch });
const place = (p, x, z, now) => {
  Object.assign(p, { x, y: 0, z, vx: 0, vy: 0, vz: 0, og: true, invulnUntil: 0, nextFire: 0, history: [], reloadEnd: 0 });
  p.lastCmdAt = now;
};
// Aim from shooter eye at target height.
const aim = (from, to, h) => {
  const dx = to.x - from.x, dz = to.z - from.z;
  return { yaw: Math.atan2(-dx, -dz), pitch: Math.atan2(h - 1.62, Math.hypot(dx, dz)) };
};
const EAST = -Math.PI / 2;

test('movement is blocked by walls and stays authoritative', () => {
  const { room, a, advance, clock } = setup();
  place(a, -30, 0, clock());
  // walk west into the perimeter wall for a long time (batches arrive at realistic pace)
  for (let i = 0; i < 400; i++) { advance(33); room.handleCmds(a, [cmd(KEY.F, Math.PI / 2, 0), cmd(KEY.F, Math.PI / 2, 0)]); }
  assert.ok(a.x > -49.9, `player should be stopped by the wall, x=${a.x}`);
  room.destroy();
});

test('body shots damage and kill an enemy; headshot one-shots', () => {
  const { room, a, b, advance, clock, persisted } = setup();
  place(a, -30, 0, clock()); place(b, -22, 0, clock());
  const body = aim(a, b, 1.1);
  for (let i = 0; i < 3; i++) {
    advance(200);
    room.handleCmds(a, [cmd(KEY.FIRE, body.yaw, body.pitch), cmd(0, body.yaw, body.pitch)]);
  }
  assert.equal(b.alive, false, 'three AK body shots kill');
  assert.equal(room.score.red, 1);
  assert.equal(a.stats.kills, 1); assert.equal(b.stats.deaths, 1);
  assert.ok(a.stats.hits >= 1 && a.stats.shots === 3);

  // respawn after 3s
  advance(3100); room.tick();
  assert.equal(b.alive, true); assert.equal(b.hp, 100);

  // headshot
  place(a, -30, 0, clock()); place(b, -22, 0, clock());
  const head = aim(a, b, 1.62);
  advance(200);
  room.handleCmds(a, [cmd(KEY.FIRE, head.yaw, head.pitch)]);
  assert.equal(b.alive, false, 'headshot kills in one bullet');
  assert.equal(a.stats.headshots, 1);
  room.destroy();
  assert.equal(persisted.length, 0);
});

test('walls block bullets', () => {
  const { room, a, b, advance, clock } = setup();
  place(a, -8, 0, clock()); place(b, 8, 0, clock()); // container stack between them
  const d = aim(a, b, 1.1);
  advance(200);
  room.handleCmds(a, [cmd(KEY.FIRE, d.yaw, d.pitch)]);
  assert.equal(b.hp, 100);
  room.destroy();
});

test('teammates cannot be damaged and invulnerable spawns are protected', () => {
  const { room, a, b, advance, clock } = setup();
  b.team = 'red';
  place(a, -30, 0, clock()); place(b, -22, 0, clock());
  const d = aim(a, b, 1.1);
  advance(200);
  room.handleCmds(a, [cmd(KEY.FIRE, d.yaw, d.pitch)]);
  assert.equal(b.hp, 100);
  b.team = 'blue'; b.invulnUntil = clock() + 5000;
  advance(200);
  room.handleCmds(a, [cmd(KEY.FIRE, d.yaw, d.pitch), cmd(0, d.yaw, d.pitch), cmd(KEY.FIRE, d.yaw, d.pitch)]);
  assert.equal(b.hp, 100);
  room.destroy();
});

test('fire rate, ammo and reload are enforced by the server', () => {
  const { room, a, advance, clock } = setup();
  place(a, -30, 0, clock());
  const mag = WEAPONS.ak47.mag;
  advance(100);
  room.handleCmds(a, [cmd(KEY.FIRE, EAST, 0), cmd(0, EAST, 0), cmd(KEY.FIRE, EAST, 0), cmd(0, EAST, 0), cmd(KEY.FIRE, EAST, 0)]);
  assert.equal(a.inv.primary.mag, mag - 1, 'cannot exceed fire rate within one instant');
  // empty the mag
  for (let i = 0; i < 40; i++) { advance(110); room.handleCmds(a, [cmd(KEY.FIRE, EAST, 0)]); if (a.reloadEnd) break; }
  assert.equal(a.inv.primary.mag, 0);
  assert.ok(a.reloadEnd > 0, 'auto reload starts on empty mag');
  const before = a.inv.primary.reserve;
  advance(2500); room.tick();
  assert.equal(a.inv.primary.mag, mag);
  assert.equal(a.inv.primary.reserve, before - mag);
  room.destroy();
});

test('speed hacking (flooding movement commands) is capped', () => {
  const { room, a, advance, clock } = setup();
  place(a, -30, 20, clock());
  advance(1);
  const flood = Array.from({ length: 200 }, () => cmd(KEY.F, EAST, 0));
  room.handleCmds(a, flood);
  assert.ok(Math.abs(a.x - -30) <= 2.2, `moved ${Math.abs(a.x + 30)}m from a flood of commands`);
  room.destroy();
});

test('kill limit ends the match and persists participants', async () => {
  const { room, a, b, advance, clock, persisted, sa } = setup({ killLimit: 1 });
  place(a, -30, 0, clock()); place(b, -22, 0, clock());
  const d = aim(a, b, 1.62);
  advance(200);
  room.handleCmds(a, [cmd(KEY.FIRE, d.yaw, d.pitch)]);
  assert.equal(room.status, 'ended');
  assert.equal(room.winner, 'red');
  await new Promise((r) => setImmediate(r));
  assert.equal(persisted.length, 1);
  const m = persisted[0];
  assert.equal(m.score.red, 1);
  assert.equal(m.participants.length, 2);
  assert.equal(m.killLog.length, 1);
  assert.equal(m.killLog[0].weapon, 'ak47');
  assert.ok(sa.log.some(([ev, p]) => ev === 'ev' && p.k === 'end'));
  room.destroy();
});

test('time limit ends the match; shotgun fires multiple pellets', () => {
  const { room, a, b, advance, clock, sa } = setup({ timeLimit: 30 });
  a.pendingLoadout.primary = 'shotgun'; a.inv = room.freshInventory({ primary: 'shotgun', secondary: 'glock' });
  place(a, -30, 0, clock()); place(b, -27, 0, clock());
  const d = aim(a, b, 1.1);
  advance(500);
  room.handleCmds(a, [cmd(KEY.FIRE, d.yaw, d.pitch)]);
  const shot = sa.log.map(([, p]) => p).find((p) => p && p.k === 's');
  assert.equal(shot.e.length, WEAPONS.shotgun.pellets, 'one shell fires 8 pellets');
  assert.ok(b.hp < 100, `pellets hit (hp ${b.hp})`);
  advance(31_000); room.tick();
  assert.equal(room.status, 'ended');
  room.destroy();
});
