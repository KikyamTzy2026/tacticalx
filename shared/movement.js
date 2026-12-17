// Deterministic player movement shared by the server (authoritative) and the client (prediction).
// State object: { x, y, z, vx, vy, vz, og }  (y = feet height, og = on ground)
// Command: { f, b, l, r, j, yaw }  (truthy flags)
export const PLAYER = {
  radius: 0.35,
  height: 1.75,
  eye: 1.62,
  speed: 6.0,
  accel: 48,
  airAccel: 8,
  gravity: 24,
  jump: 7.4,
  step: 0.5,
  dt: 1 / 60,
};

const EPS = 1e-4;

function overlaps(x, y, z, b) {
  const r = PLAYER.radius;
  return x + r > b.x0 && x - r < b.x1 && y + PLAYER.height > b.y0 && y < b.y1 && z + r > b.z0 && z - r < b.z1;
}

function anyOverlap(x, y, z, boxes) {
  for (let i = 0; i < boxes.length; i++) if (overlaps(x, y, z, boxes[i])) return true;
  return false;
}

function moveHorizontal(s, axis, d, boxes) {
  if (d === 0) return;
  const r = PLAYER.radius;
  s[axis] += d;
  for (let i = 0; i < boxes.length; i++) {
    const b = boxes[i];
    if (!overlaps(s.x, s.y, s.z, b)) continue;
    // Walk up small ledges / stairs.
    if (s.og && b.y1 > s.y && b.y1 - s.y <= PLAYER.step && !anyOverlap(s.x, b.y1, s.z, boxes)) {
      s.y = b.y1;
      continue;
    }
    if (axis === 'x') {
      s.x = d > 0 ? b.x0 - r - EPS : b.x1 + r + EPS;
      s.vx = 0;
    } else {
      s.z = d > 0 ? b.z0 - r - EPS : b.z1 + r + EPS;
      s.vz = 0;
    }
  }
}

function moveVertical(s, d, boxes) {
  s.y += d;
  s.og = false;
  if (s.y <= 0) {
    s.y = 0;
    if (s.vy < 0) s.vy = 0;
    s.og = true;
  }
  for (let i = 0; i < boxes.length; i++) {
    const b = boxes[i];
    if (!overlaps(s.x, s.y, s.z, b)) continue;
    if (d <= 0) {
      s.y = b.y1;
      s.vy = 0;
      s.og = true;
    } else {
      s.y = b.y0 - PLAYER.height - EPS;
      if (s.vy > 0) s.vy = 0;
    }
  }
}

/** Advance one fixed step (PLAYER.dt). Mutates and returns `s`. */
export function stepPlayer(s, cmd, boxes, mul = 1) {
  const P = PLAYER;
  const dt = P.dt;
  const ix = (cmd.r ? 1 : 0) - (cmd.l ? 1 : 0);
  const iz = (cmd.f ? 1 : 0) - (cmd.b ? 1 : 0);
  const sy = Math.sin(cmd.yaw);
  const cy = Math.cos(cmd.yaw);
  // forward = (-sin, -cos), right = (cos, -sin)
  let wx = ix * cy - iz * sy;
  let wz = -ix * sy - iz * cy;
  const len = Math.hypot(wx, wz);
  if (len > 0) { wx /= len; wz /= len; }
  const sp = P.speed * mul;
  const tx = wx * sp;
  const tz = wz * sp;
  const acc = (s.og ? P.accel : P.airAccel) * dt;
  const dx = tx - s.vx;
  const dz = tz - s.vz;
  const dl = Math.hypot(dx, dz);
  if (dl <= acc) { s.vx = tx; s.vz = tz; } else { s.vx += (dx / dl) * acc; s.vz += (dz / dl) * acc; }
  if (cmd.j && s.og) { s.vy = P.jump; s.og = false; }
  s.vy -= P.gravity * dt;
  moveHorizontal(s, 'x', s.vx * dt, boxes);
  moveHorizontal(s, 'z', s.vz * dt, boxes);
  moveVertical(s, s.vy * dt, boxes);
  return s;
}

/** Decode the packed key bitmask used on the wire. */
export const KEY = { F: 1, B: 2, L: 4, R: 8, J: 16, ADS: 32, FIRE: 64 };
export function decodeCmd(c) {
  const k = c.k | 0;
  return { f: k & KEY.F, b: k & KEY.B, l: k & KEY.L, r: k & KEY.R, j: k & KEY.J, yaw: c.yaw };
}
