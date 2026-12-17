import { eq } from 'drizzle-orm';
import { db } from '../db/index.js';
import { playerSettings } from '../db/schema.js';
import { verifyToken } from '../auth.js';
import { persistMatch } from '../persist.js';
import { PRIMARIES, SECONDARIES } from '../../../shared/weapons.js';
import { Room } from './room.js';

const CODE_CHARS = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';
const MAX_ROOMS = 200;

export function createGameServer(io) {
  const rooms = new Map();
  const online = new Map(); // userId -> socket

  const newCode = () => {
    for (let i = 0; i < 50; i++) {
      let c = '';
      for (let j = 0; j < 5; j++) c += CODE_CHARS[Math.floor(Math.random() * CODE_CHARS.length)];
      if (!rooms.has(c)) return c;
    }
    return null;
  };

  const ack = (cb, payload) => { if (typeof cb === 'function') cb(payload); };

  async function loadPrefs(userId) {
    try {
      const [s] = await db.select().from(playerSettings).where(eq(playerSettings.userId, userId)).limit(1);
      return s ? { primary: s.loadoutPrimary, secondary: s.loadoutSecondary, team: s.preferredTeam } : {};
    } catch (e) {
      console.error('[sockets] prefs lookup failed:', e.message);
      return {};
    }
  }

  io.use((socket, next) => {
    const user = verifyToken(socket.handshake.auth?.token);
    if (!user) return next(new Error('unauthorized'));
    socket.data.user = user;
    next();
  });

  io.on('connection', (socket) => {
    const user = socket.data.user;
    const prev = online.get(user.id);
    if (prev && prev.id !== socket.id) { prev.emit('kicked', 'Signed in from another location'); prev.disconnect(true); }
    online.set(user.id, socket);

    let bucket = 400;
    const refill = setInterval(() => { bucket = Math.min(400, bucket + 150); }, 1000);
    const allow = () => (bucket-- > 0);

    const current = () => {
      const room = rooms.get(socket.data.roomCode);
      const player = room && [...room.players.values()].find((p) => p.socket === socket);
      return room && player ? { room, player } : null;
    };

    const leave = () => {
      const c = current();
      socket.data.roomCode = null;
      if (c) c.room.removePlayer(c.player);
    };

    const join = async (room, cb) => {
      leave();
      const prefs = await loadPrefs(user.id);
      const res = room.addPlayer(socket, user, prefs);
      if (res.error) return ack(cb, { ok: false, error: res.error });
      socket.data.roomCode = room.code;
      ack(cb, { ok: true, id: res.player.id, state: room.lobbyState() });
    };

    socket.on('rooms:list', (cb) => {
      ack(cb, [...rooms.values()]
        .filter((r) => r.players.size < r.settings.maxPlayers)
        .slice(0, 30)
        .map((r) => ({ code: r.code, name: r.settings.name, status: r.status, players: r.players.size, max: r.settings.maxPlayers })));
    });

    socket.on('room:create', async (opts, cb) => {
      if (!allow()) return;
      if (rooms.size >= MAX_ROOMS) return ack(cb, { ok: false, error: 'Server is busy, try again later' });
      const code = newCode();
      if (!code) return ack(cb, { ok: false, error: 'Could not allocate a room code' });
      const room = new Room(code, typeof opts === 'object' && opts ? opts : {}, {
        persist: persistMatch,
        onEmpty: (r) => rooms.delete(r.code),
      });
      rooms.set(code, room);
      await join(room, cb);
      if (!room.players.size) rooms.delete(code);
    });

    socket.on('room:join', async (data, cb) => {
      if (!allow()) return;
      const code = String(data?.code || '').trim().toUpperCase().slice(0, 8);
      const room = rooms.get(code);
      if (!room) return ack(cb, { ok: false, error: 'Room not found' });
      await join(room, cb);
    });

    socket.on('room:leave', (cb) => { leave(); ack(cb, { ok: true }); });

    socket.on('room:team', (team, cb) => {
      const c = current();
      if (!allow() || !c) return ack(cb, { ok: false });
      ack(cb, { ok: c.room.setTeam(c.player, team) });
    });

    socket.on('room:loadout', (lo) => {
      const c = current();
      if (!allow() || !c || typeof lo !== 'object' || !lo) return;
      c.room.setLoadout(c.player, lo.primary, lo.secondary);
      const patch = {};
      if (PRIMARIES.includes(lo.primary)) patch.loadoutPrimary = lo.primary;
      if (SECONDARIES.includes(lo.secondary)) patch.loadoutSecondary = lo.secondary;
      if (Object.keys(patch).length) {
        db.update(playerSettings).set(patch).where(eq(playerSettings.userId, user.id)).catch((e) => console.error('[sockets] loadout save:', e.message));
      }
    });

    socket.on('room:start', (cb) => {
      const c = current();
      if (!allow() || !c) return ack(cb, { ok: false, error: 'Not in a room' });
      const err = c.room.start(c.player);
      ack(cb, err ? { ok: false, error: err } : { ok: true });
    });

    socket.on('in', (cmds) => {
      const c = current();
      if (!c || !allow()) return;
      c.room.handleCmds(c.player, cmds);
    });
    socket.on('reload', () => { const c = current(); if (c && allow()) c.room.startReload(c.player); });
    socket.on('weapon', (which) => { const c = current(); if (c && allow()) c.room.swapWeapon(c.player, which); });
    socket.on('pp', (t) => { const c = current(); if (c && typeof t === 'number') c.room.onPong(c.player, t); });

    socket.on('disconnect', () => {
      clearInterval(refill);
      leave();
      if (online.get(user.id) === socket) online.delete(user.id);
    });
  });

  return { rooms, online, stats: () => ({ rooms: rooms.size, online: online.size }) };
}
