import {
  WEAPONS, WEAPON_ORDER, PRIMARIES, SECONDARIES, DEFAULT_LOADOUT, LEG_MULTIPLIER, MAX_HEALTH, speedMul,
} from '../../../shared/weapons.js';
import { BOXES, SPAWNS } from '../../../shared/map.js';
import { PLAYER, stepPlayer, decodeCmd, KEY } from '../../../shared/movement.js';
import { rayBox, dirFromAngles } from '../../../shared/raycast.js';

export const TICK_MS = 33;
const RESPAWN_MS = 3000;
const INVULN_MS = 2000;
const RESULTS_MS = 12000;
const HISTORY_MS = 1000;
const MAX_BUDGET = 20; // max buffered movement commands (anti speed-hack): 60 cmds/s sustained
const MAX_RANGE = 150;

const clamp = (v, a, b) => Math.min(b, Math.max(a, v));
const r3 = (v) => Math.round(v * 1000) / 1000;
const isNum = (v) => typeof v === 'number' && Number.isFinite(v);
const TEAMS = ['red', 'blue'];

function hitboxes(px, py, pz) {
  return [
    { part: 'head', x0: px - 0.22, x1: px + 0.22, y0: py + 1.45, y1: py + 1.75, z0: pz - 0.22, z1: pz + 0.22 },
    { part: 'body', x0: px - 0.35, x1: px + 0.35, y0: py + 0.7, y1: py + 1.45, z0: pz - 0.35, z1: pz + 0.35 },
    { part: 'legs', x0: px - 0.3, x1: px + 0.3, y0: py, y1: py + 0.7, z0: pz - 0.3, z1: pz + 0.3 },
  ];
}

function newRecord(p) {
  return {
    userId: p.userId, username: p.username, team: p.team,
    kills: 0, deaths: 0, headshots: 0, damage: 0, shots: 0, hits: 0, seconds: 0, weapons: {},
  };
}
const wrec = (rec, id) => (rec.weapons[id] ||= { kills: 0, headshots: 0, shots: 0, hits: 0, damage: 0 });

export class Room {
  constructor(code, opts = {}, deps = {}) {
    this.code = code;
    this.clock = deps.clock || Date.now;
    this.persist = deps.persist || (async () => {});
    this.onEmpty = deps.onEmpty || (() => {});
    this.rand = deps.rand || Math.random;
    this.settings = {
      name: String(opts.name || '').trim().slice(0, 24) || `Room ${code}`,
      killLimit: clamp(Math.round(opts.killLimit) || 50, 1, 200),
      timeLimit: clamp(Math.round(opts.timeLimit) || 600, 20, 1800),
      maxPlayers: clamp(Math.round(opts.maxPlayers) || 10, 2, 16),
    };
    this.players = new Map();
    this.nextId = 1;
    this.hostId = null;
    this.status = 'lobby'; // lobby | playing | ended
    this.score = { red: 0, blue: 0 };
    this.participants = new Map();
    this.killLog = [];
    this.startedAt = 0;
    this.endsAt = 0;
    this.timer = null;
    this.resultTimer = null;
    this.lastSlow = 0;
    this.lastTick = 0;
    this.winner = null;
    this.lastResults = null;
  }

  // ---------- membership ----------
  teamCount(team) {
    let n = 0;
    for (const p of this.players.values()) if (p.team === team) n++;
    return n;
  }
  teamCap() { return Math.ceil(this.settings.maxPlayers / 2); }

  addPlayer(socket, user, prefs = {}) {
    if (this.players.size >= this.settings.maxPlayers) return { error: 'Room is full' };
    for (const q of this.players.values()) if (q.userId === user.id) return { error: 'Already in this room' };
    const existing = this.status === 'playing' ? this.participants.get(user.id) : null;
    let team = existing?.team;
    if (!team) {
      const want = TEAMS.includes(prefs.team) ? prefs.team : null;
      const r = this.teamCount('red'), b = this.teamCount('blue');
      team = want && this.teamCount(want) < this.teamCap() ? want : r <= b ? 'red' : 'blue';
    }
    const lo = {
      primary: PRIMARIES.includes(prefs.primary) ? prefs.primary : DEFAULT_LOADOUT.primary,
      secondary: SECONDARIES.includes(prefs.secondary) ? prefs.secondary : DEFAULT_LOADOUT.secondary,
    };
    const p = {
      id: this.nextId++, userId: user.id, username: user.username, socket, team,
      x: 0, y: 0, z: 0, vx: 0, vy: 0, vz: 0, og: true, yaw: 0, pitch: 0,
      hp: MAX_HEALTH, alive: false, lastSeq: 0, budget: MAX_BUDGET, lastCmdAt: this.clock(),
      loadout: { ...lo }, pendingLoadout: { ...lo }, inv: null, cur: 'primary',
      reloadEnd: 0, nextFire: 0, firePrev: false, ads: false, bloom: 0,
      invulnUntil: 0, respawnAt: 0, history: [], rtt: 80, pingSent: 0, stats: null,
    };
    this.players.set(p.id, p);
    if (!this.hostId) this.hostId = p.id;
    if (!this.timer) this.startTimer();
    if (this.status === 'playing') {
      if (!existing) this.participants.set(user.id, newRecord(p));
      p.stats = this.participants.get(user.id);
      this.spawn(p);
    } else {
      p.stats = existing || newRecord(p);
    }
    this.broadcastState();
    return { player: p };
  }

  removePlayer(p) {
    if (!this.players.delete(p.id)) return;
    if (this.hostId === p.id) this.hostId = this.players.keys().next().value ?? null;
    if (!this.players.size) {
      if (this.status === 'playing' && this.killLog.length) this.end('abandoned');
      this.destroy();
      this.onEmpty(this);
      return;
    }
    this.broadcastState();
  }

  destroy() {
    clearInterval(this.timer);
    clearTimeout(this.resultTimer);
    this.timer = null;
    this.resultTimer = null;
  }

  setTeam(p, team) {
    if (!TEAMS.includes(team) || this.status === 'playing' || p.team === team) return false;
    if (this.teamCount(team) >= this.teamCap()) return false;
    p.team = team;
    p.stats.team = team;
    this.broadcastState();
    return true;
  }

  setLoadout(p, primary, secondary) {
    if (PRIMARIES.includes(primary)) p.pendingLoadout.primary = primary;
    if (SECONDARIES.includes(secondary)) p.pendingLoadout.secondary = secondary;
    if (this.status !== 'playing' || !p.alive) p.loadout = { ...p.pendingLoadout };
    this.broadcastState();
  }

  // ---------- match flow ----------
  start(p) {
    if (p.id !== this.hostId) return 'Only the host can start the match';
    if (this.status === 'playing') return 'Match already running';
    clearTimeout(this.resultTimer);
    this.status = 'playing';
    this.score = { red: 0, blue: 0 };
    this.killLog = [];
    this.winner = null;
    this.lastResults = null;
    this.participants = new Map();
    this.startedAt = this.clock();
    this.endsAt = this.startedAt + this.settings.timeLimit * 1000;
    for (const q of this.players.values()) {
      q.stats = newRecord(q);
      this.participants.set(q.userId, q.stats);
      q.budget = MAX_BUDGET;
    }
    for (const q of this.players.values()) this.spawn(q);
    this.emitAll({ k: 'start' });
    this.broadcastState();
    return null;
  }

  end(reason) {
    if (this.status !== 'playing') return;
    const now = this.clock();
    this.status = 'ended';
    const { red, blue } = this.score;
    this.winner = red === blue ? null : red > blue ? 'red' : 'blue';
    for (const q of this.players.values()) { q.alive = false; q.ads = false; }
    const parts = [...this.participants.values()];
    this.lastResults = parts.map((r) => ({
      name: r.username, team: r.team, kills: r.kills, deaths: r.deaths, hs: r.headshots, dmg: Math.round(r.damage),
    }));
    this.emitAll({ k: 'end', winner: this.winner, red, blue, reason, players: this.lastResults });
    const payload = {
      roomCode: this.code, killLimit: this.settings.killLimit, timeLimit: this.settings.timeLimit,
      score: { ...this.score }, winner: this.winner, reason,
      hostUserId: [...this.players.values()].find((q) => q.id === this.hostId)?.userId ?? parts[0]?.userId ?? null,
      startedAt: this.startedAt, endedAt: now, participants: parts.map((r) => ({ ...r })), killLog: this.killLog.slice(),
    };
    if (parts.length) {
      Promise.resolve(this.persist(payload)).catch((e) => console.error(`[room ${this.code}] persist failed:`, e.message));
    }
    this.broadcastState();
    if (this.players.size) this.resultTimer = setTimeout(() => this.toLobby(), RESULTS_MS);
  }

  toLobby() {
    if (this.status !== 'ended') return;
    this.status = 'lobby';
    for (const q of this.players.values()) { q.alive = false; q.stats = newRecord(q); }
    this.score = { red: 0, blue: 0 };
    this.broadcastState();
  }

  // ---------- spawning / inventory ----------
  freshInventory(lo) {
    const mk = (id) => ({ id, mag: WEAPONS[id].mag, reserve: WEAPONS[id].reserve });
    return { primary: mk(lo.primary), secondary: mk(lo.secondary) };
  }

  pickSpawn(p) {
    const list = SPAWNS[p.team];
    const enemies = [...this.players.values()].filter((q) => q.alive && q.team !== p.team);
    let best = list[0], bestScore = -1;
    for (const sp of list) {
      let d = 1e9;
      for (const e of enemies) d = Math.min(d, Math.hypot(e.x - sp.x, e.z - sp.z));
      const score = d + this.rand() * 4;
      if (score > bestScore) { bestScore = score; best = sp; }
    }
    return best;
  }

  spawn(p) {
    const now = this.clock();
    const sp = this.pickSpawn(p);
    p.loadout = { ...p.pendingLoadout };
    p.inv = this.freshInventory(p.loadout);
    p.cur = 'primary';
    Object.assign(p, {
      x: sp.x, y: 0, z: sp.z, vx: 0, vy: 0, vz: 0, og: true, yaw: sp.yaw, pitch: 0,
      hp: MAX_HEALTH, alive: true, reloadEnd: 0, nextFire: now + 400, firePrev: false, ads: false, bloom: 0,
      invulnUntil: now + INVULN_MS, history: [], budget: MAX_BUDGET, lastCmdAt: now,
    });
    this.emitTo(p, { k: 'sp', x: sp.x, y: 0, z: sp.z, yaw: sp.yaw });
  }

  // ---------- input ----------
  handleCmds(p, cmds) {
    if (!Array.isArray(cmds)) return;
    if (cmds.length > MAX_BUDGET) cmds = cmds.slice(-MAX_BUDGET);
    const now = this.clock();
    const el = Math.min(0.3, Math.max(0, (now - p.lastCmdAt) / 1000));
    p.lastCmdAt = now;
    p.budget = Math.min(MAX_BUDGET, p.budget + el * 60 * 1.05);
    for (const c of cmds) {
      if (!c || !isNum(c.seq) || !isNum(c.yaw) || !isNum(c.pitch) || !isNum(c.k)) continue;
      if (c.seq <= p.lastSeq) continue;
      p.lastSeq = c.seq;
      if (this.status !== 'playing' || !p.alive) continue;
      if (p.budget < 1) continue; // moving faster than real time: ignore the excess
      p.budget -= 1;
      this.applyCmd(p, c, now);
    }
  }

  applyCmd(p, c, now) {
    p.yaw = c.yaw % (Math.PI * 2);
    p.pitch = clamp(c.pitch, -1.5533, 1.5533);
    const k = c.k | 0;
    const slot = p.inv[p.cur];
    p.ads = !!(k & KEY.ADS) && !p.reloadEnd;
    stepPlayer(p, decodeCmd({ k, yaw: p.yaw }), BOXES, speedMul(slot.id, p.ads));
    const fire = !!(k & KEY.FIRE);
    if (fire) this.tryFire(p, now, !p.firePrev);
    p.firePrev = fire;
  }

  swapWeapon(p, which) {
    if (!p.alive || this.status !== 'playing') return;
    const slot = which === 'secondary' ? 'secondary' : which === 'primary' ? 'primary' : p.cur === 'primary' ? 'secondary' : 'primary';
    if (slot === p.cur) return;
    p.cur = slot;
    p.reloadEnd = 0;
    p.nextFire = this.clock() + WEAPONS[p.inv[slot].id].draw * 1000;
    p.bloom = 0;
  }

  startReload(p, now = this.clock()) {
    if (!p.alive || p.reloadEnd || this.status !== 'playing') return;
    const s = p.inv[p.cur];
    const w = WEAPONS[s.id];
    if (s.mag >= w.mag || s.reserve <= 0) return;
    p.reloadEnd = now + w.reload * 1000;
    this.emitAll({ k: 'rl', id: p.id });
  }

  finishReload(p) {
    const s = p.inv[p.cur];
    const w = WEAPONS[s.id];
    const take = Math.min(w.mag - s.mag, s.reserve);
    s.mag += take;
    s.reserve -= take;
    p.reloadEnd = 0;
  }

  // ---------- shooting ----------
  rewound(q, t) {
    const h = q.history;
    if (!h.length) return { x: q.x, y: q.y, z: q.z };
    if (t >= h[h.length - 1].t) return { x: q.x, y: q.y, z: q.z };
    if (t <= h[0].t) return h[0];
    for (let i = h.length - 1; i > 0; i--) {
      if (h[i - 1].t <= t) {
        const a = h[i - 1], b = h[i];
        const f = (t - a.t) / Math.max(1, b.t - a.t);
        return { x: a.x + (b.x - a.x) * f, y: a.y + (b.y - a.y) * f, z: a.z + (b.z - a.z) * f };
      }
    }
    return h[0];
  }

  tryFire(p, now, pressed) {
    const slot = p.inv[p.cur];
    const w = WEAPONS[slot.id];
    if (!w.auto && !pressed) return;
    if (p.reloadEnd || now < p.nextFire) return;
    if (slot.mag <= 0) { this.startReload(p, now); return; }

    slot.mag--;
    p.nextFire = now + w.rate * 1000;
    const rec = p.stats;
    const wr = wrec(rec, w.id);
    rec.shots++; wr.shots++;

    const horiz = Math.hypot(p.vx, p.vz);
    let spread = w.spread + p.bloom;
    if (horiz > 1.2) spread += w.moveSpread * Math.min(1, horiz / (PLAYER.speed * 0.8));
    if (!p.og) spread += w.airSpread;
    if (w.scope && !p.ads) spread += w.unscoped;
    else if (p.ads) spread *= 0.6;
    p.bloom = Math.min(w.bloomMax, p.bloom + w.bloom);

    const ox = p.x, oy = p.y + PLAYER.eye, oz = p.z;
    const lag = clamp(p.rtt / 2 + 100, 0, 300);
    const t = now - lag;
    const targets = [];
    for (const q of this.players.values()) {
      if (q === p || !q.alive || q.team === p.team || now < q.invulnUntil) continue;
      const pos = this.rewound(q, t);
      targets.push({ q, boxes: hitboxes(pos.x, pos.y, pos.z) });
    }

    const ends = [];
    const dealt = new Map(); // victim -> { dmg, head }
    const base = dirFromAngles(p.yaw, p.pitch);
    for (let i = 0; i < w.pellets; i++) {
      const dir = this.spreadDir(p.yaw, p.pitch, base, spread);
      let tWall = MAX_RANGE, wallHit = null;
      for (const b of BOXES) {
        const h = rayBox(ox, oy, oz, dir[0], dir[1], dir[2], b);
        if (h && h.t < tWall) { tWall = h.t; wallHit = h; }
      }
      if (dir[1] < 0) { // ground plane
        const tg = -oy / dir[1];
        if (tg < tWall) { tWall = tg; wallHit = { t: tg, axis: 1, sign: 1 }; }
      }
      let best = null;
      for (const tg of targets) {
        for (const bx of tg.boxes) {
          const h = rayBox(ox, oy, oz, dir[0], dir[1], dir[2], bx);
          if (h && h.t < tWall && (!best || h.t < best.t)) best = { t: h.t, q: tg.q, part: bx.part };
        }
      }
      if (best) {
        let dmg = w.damage * Math.pow(w.rangeMod, best.t / 12.7);
        if (best.part === 'head') dmg *= w.headshot;
        else if (best.part === 'legs') dmg *= LEG_MULTIPLIER;
        const d = dealt.get(best.q) || { dmg: 0, head: false };
        d.dmg += dmg;
        d.head ||= best.part === 'head';
        dealt.set(best.q, d);
        ends.push([r3(ox + dir[0] * best.t), r3(oy + dir[1] * best.t), r3(oz + dir[2] * best.t), best.part === 'head' ? 2 : 1, 0, 0, 0]);
      } else if (wallHit) {
        const n = [0, 0, 0];
        n[wallHit.axis] = wallHit.sign;
        ends.push([r3(ox + dir[0] * tWall), r3(oy + dir[1] * tWall), r3(oz + dir[2] * tWall), 0, n[0], n[1], n[2]]);
      } else {
        ends.push([r3(ox + dir[0] * MAX_RANGE), r3(oy + dir[1] * MAX_RANGE), r3(oz + dir[2] * MAX_RANGE), 3, 0, 0, 0]);
      }
    }
    this.emitAll({ k: 's', id: p.id, w: WEAPON_ORDER.indexOf(w.id), o: [r3(ox), r3(oy), r3(oz)], e: ends });

    if (dealt.size) { rec.hits++; wr.hits++; }
    for (const [q, d] of dealt) {
      const applied = Math.min(q.hp, d.dmg);
      q.hp -= d.dmg;
      rec.damage += applied; wr.damage += applied;
      const killed = q.hp <= 0;
      this.emitTo(p, { k: 'h', dmg: Math.round(applied), hs: d.head, kill: killed });
      this.emitTo(q, { k: 'd', x: r3(p.x), z: r3(p.z), dmg: Math.round(applied) });
      if (killed) this.kill(q, p, w.id, d.head, now);
    }
    if (slot.mag <= 0) this.startReload(p, now);
  }

  spreadDir(yaw, pitch, base, spread) {
    if (spread <= 0) return base;
    const a = this.rand() * Math.PI * 2;
    const r = spread * Math.sqrt(this.rand());
    // orthonormal basis around base direction
    const right = [Math.cos(yaw), 0, -Math.sin(yaw)];
    // up = right x base
    const up = [
      right[1] * base[2] - right[2] * base[1],
      right[2] * base[0] - right[0] * base[2],
      right[0] * base[1] - right[1] * base[0],
    ];
    const ux = Math.cos(a) * r, uy = Math.sin(a) * r;
    const d = [base[0] + right[0] * ux + up[0] * uy, base[1] + right[1] * ux + up[1] * uy, base[2] + right[2] * ux + up[2] * uy];
    const l = Math.hypot(d[0], d[1], d[2]) || 1;
    return [d[0] / l, d[1] / l, d[2] / l];
  }

  kill(victim, killer, weaponId, hs, now) {
    victim.alive = false;
    victim.hp = 0;
    victim.ads = false;
    victim.reloadEnd = 0;
    victim.respawnAt = now + RESPAWN_MS;
    victim.stats.deaths++;
    killer.stats.kills++;
    const wr = wrec(killer.stats, weaponId);
    wr.kills++;
    if (hs) { killer.stats.headshots++; wr.headshots++; }
    this.score[killer.team]++;
    this.killLog.push({
      killer: killer.userId, victim: victim.userId, weapon: weaponId, hs, kt: killer.team, vt: victim.team, t: now - this.startedAt,
    });
    this.emitAll({
      k: 'k', killer: killer.id, victim: victim.id, kn: killer.username, vn: victim.username,
      kt: killer.team, vt: victim.team, w: weaponId, hs,
    });
    this.broadcastState();
    if (this.score[killer.team] >= this.settings.killLimit) this.end('killlimit');
  }

  // ---------- tick / networking ----------
  startTimer() {
    this.lastTick = this.clock();
    this.timer = setInterval(() => {
      try { this.tick(); } catch (e) { console.error(`[room ${this.code}] tick error:`, e); }
    }, TICK_MS);
  }

  tick() {
    const now = this.clock();
    const dt = Math.min(0.2, (now - this.lastTick) / 1000);
    this.lastTick = now;
    if (this.status === 'playing') {
      if (now >= this.endsAt) { this.end('time'); return; }
      for (const p of this.players.values()) {
        p.stats.seconds += dt;
        if (!p.alive) { if (now >= p.respawnAt) this.spawn(p); continue; }
        if (p.reloadEnd && now >= p.reloadEnd) this.finishReload(p);
        p.bloom = Math.max(0, p.bloom - dt * 0.06);
        p.history.push({ t: now, x: p.x, y: p.y, z: p.z });
        while (p.history.length && p.history[0].t < now - HISTORY_MS) p.history.shift();
      }
      this.sendSnapshots(now);
    }
    if (now - this.lastSlow > 2000) {
      this.lastSlow = now;
      for (const p of this.players.values()) { p.pingSent = now; p.socket.emit('p', now); }
      this.broadcastState();
    }
  }

  sendSnapshots(now) {
    const ps = [];
    for (const p of this.players.values()) {
      const flags = (p.alive ? 1 : 0) | (p.reloadEnd ? 2 : 0) | (p.ads ? 4 : 0) | (now < p.invulnUntil ? 16 : 0) | (p.og ? 32 : 0);
      ps.push([
        p.id, r3(p.x), r3(p.y), r3(p.z), r3(p.yaw), r3(p.pitch), Math.ceil(p.hp),
        p.inv ? WEAPON_ORDER.indexOf(p.inv[p.cur].id) : 0, flags,
      ]);
    }
    const msBase = { t: now, ps, sc: [this.score.red, this.score.blue], tl: Math.max(0, this.endsAt - now) };
    for (const p of this.players.values()) {
      if (!p.inv) continue;
      const s = p.inv[p.cur];
      p.socket.volatile.emit('snap', {
        ...msBase,
        you: {
          seq: p.lastSeq, x: r3(p.x), y: r3(p.y), z: r3(p.z), vx: r3(p.vx), vy: r3(p.vy), vz: r3(p.vz), og: p.og ? 1 : 0,
          hp: Math.ceil(p.hp), al: p.alive ? 1 : 0, w: s.id, cur: p.cur, mag: s.mag, res: s.reserve,
          rl: p.reloadEnd ? Math.max(0, p.reloadEnd - now) : 0, rs: p.alive ? 0 : Math.max(0, p.respawnAt - now),
          iv: now < p.invulnUntil ? 1 : 0, sl: [p.inv.primary.id, p.inv.secondary.id], lo: [p.pendingLoadout.primary, p.pendingLoadout.secondary],
        },
      });
    }
  }

  onPong(p, t) {
    if (t === p.pingSent) p.rtt = clamp(this.clock() - t, 0, 400);
  }

  emitAll(ev) { for (const p of this.players.values()) p.socket.emit('ev', ev); }
  emitTo(p, ev) { p.socket.emit('ev', ev); }

  lobbyState() {
    const now = this.clock();
    return {
      code: this.code, status: this.status, host: this.hostId, settings: this.settings,
      score: this.score, timeLeft: this.status === 'playing' ? Math.max(0, this.endsAt - now) : 0,
      winner: this.winner, results: this.status === 'ended' ? this.lastResults : null,
      players: [...this.players.values()].map((p) => ({
        id: p.id, name: p.username, team: p.team, host: p.id === this.hostId, alive: p.alive,
        kills: p.stats?.kills ?? 0, deaths: p.stats?.deaths ?? 0, ping: Math.round(p.rtt),
        lo: [p.pendingLoadout.primary, p.pendingLoadout.secondary],
      })),
    };
  }

  broadcastState() {
    const s = this.lobbyState();
    for (const p of this.players.values()) p.socket.emit('room:state', s);
  }
}
