// "Dockside" - an original Mediterranean-style courtyard map. Everything is an axis-aligned box, so the
// same data drives rendering (client), collision and hit detection (server and client prediction).
// X = east/west (Red spawns west, Blue east), Z = north/south, Y = up. Ground is y = 0, world is +-50 m.
export const MAP_NAME = 'dockside';
export const WORLD = { half: 50 };
export const BOXES = [];

const add = (kind, x0, z0, x1, z1, y0, y1, color = 0xd8cdb8) => {
  BOXES.push({
    kind, color, y0, y1,
    x0: Math.min(x0, x1), x1: Math.max(x0, x1),
    z0: Math.min(z0, z1), z1: Math.max(z0, z1),
  });
};
const mir = (kind, x0, z0, x1, z1, y0, y1, color) => {
  add(kind, x0, z0, x1, z1, y0, y1, color);
  add(kind, -x0, z0, -x1, z1, y0, y1, color);
};
const crate = (x, z, s = 1.4, y = 0) => add('crate', x - s / 2, z - s / 2, x + s / 2, z + s / 2, y, y + s, 0xffffff);
const barrel = (x, z) => add('barrel', x - 0.5, z - 0.5, x + 0.5, z + 0.5, 0, 1.1, 0xffffff);
const mcrate = (x, z, s, y) => { crate(x, z, s, y); crate(-x, z, s, y); };
const mbarrel = (x, z) => { barrel(x, z); barrel(-x, z); };

/**
 * Hollow building with openings. gaps: [{ s:'N'|'S'|'E'|'W', at, w, y0=0, y1=2.7 }]
 * `at` is the offset of the opening centre from the building centre along that wall.
 */
function bld(cx, cz, w, d, h, gaps, color, mirrorX = false) {
  if (mirrorX) {
    cx = -cx;
    gaps = gaps.map((g) => ({
      ...g,
      s: g.s === 'E' ? 'W' : g.s === 'W' ? 'E' : g.s,
      at: g.s === 'N' || g.s === 'S' ? -g.at : g.at,
    }));
  }
  const t = 0.6;
  const x0 = cx - w / 2, x1 = cx + w / 2, z0 = cz - d / 2, z1 = cz + d / 2;
  const sides = {
    N: { a0: x0, a1: x1, fixed: [z0, z0 + t], axis: 'x', center: cx },
    S: { a0: x0, a1: x1, fixed: [z1 - t, z1], axis: 'x', center: cx },
    W: { a0: z0 + t, a1: z1 - t, fixed: [x0, x0 + t], axis: 'z', center: cz },
    E: { a0: z0 + t, a1: z1 - t, fixed: [x1 - t, x1], axis: 'z', center: cz },
  };
  for (const [name, sd] of Object.entries(sides)) {
    const gs = gaps
      .filter((g) => g.s === name)
      .map((g) => ({ lo: sd.center + g.at - g.w / 2, hi: sd.center + g.at + g.w / 2, y0: g.y0 ?? 0, y1: g.y1 ?? 2.7 }))
      .sort((a, b) => a.lo - b.lo);
    const seg = (lo, hi, ya, yb) => {
      if (hi - lo < 0.01 || yb - ya < 0.01) return;
      if (sd.axis === 'x') add('building', lo, sd.fixed[0], hi, sd.fixed[1], ya, yb, color);
      else add('building', sd.fixed[0], lo, sd.fixed[1], hi, ya, yb, color);
    };
    let cur = sd.a0;
    for (const g of gs) {
      seg(cur, g.lo, 0, h);
      seg(g.lo, g.hi, 0, g.y0);
      seg(g.lo, g.hi, g.y1, h);
      cur = g.hi;
    }
    seg(cur, sd.a1, 0, h);
  }
  add('roof', x0, z0, x1, z1, h, h + 0.4, 0x7a5a48);
}
const bldM = (cx, cz, w, d, h, gaps, color) => { bld(cx, cz, w, d, h, gaps, color, false); bld(cx, cz, w, d, h, gaps, color, true); };

// ---- Perimeter ----
add('wall', -51, -51, 51, -50, 0, 7, 0x8d8272);
add('wall', -51, 50, 51, 51, 0, 7, 0x8d8272);
add('wall', -51, -50, -50, 50, 0, 7, 0x8d8272);
add('wall', 50, -50, 51, 50, 0, 7, 0x8d8272);

// ---- Spawn cover ----
mir('lowwall', -36, -10, -35.4, -4, 0, 1.2, 0xb9ab94);
mir('lowwall', -36, 4, -35.4, 10, 0, 1.2, 0xb9ab94);

// ---- Buildings ----
// Apartments (north-west / south-west + mirrored east)
bldM(-24, -14, 12, 12, 6, [{ s: 'E', at: 0, w: 3.2 }, { s: 'S', at: 0, w: 3.2 }, { s: 'N', at: 0, w: 2, y0: 1.1, y1: 2.4 }], 0xc9a77c);
bldM(-24, 14, 12, 12, 6, [{ s: 'E', at: 0, w: 3.2 }, { s: 'N', at: 0, w: 3.2 }, { s: 'S', at: -3, w: 2, y0: 1.1, y1: 2.4 }], 0xb8704f);
// Market (north centre)
bld(0, -34, 22, 12, 4.5, [
  { s: 'S', at: -6, w: 3.2 }, { s: 'S', at: 6, w: 3.2 }, { s: 'W', at: 0, w: 3.2 }, { s: 'E', at: 0, w: 3.2 },
  { s: 'N', at: 0, w: 2, y0: 1.1, y1: 2.4 },
], 0xd9c3a0);
add('crate', -3, -37, 3, -35.6, 0, 1.1, 0xffffff); // market counter
// Warehouse (south centre)
bld(0, 34, 24, 14, 5.5, [{ s: 'N', at: 0, w: 5 }, { s: 'W', at: 0, w: 3.5 }, { s: 'E', at: 0, w: 3.5 }], 0x9aa0a6);
add('platform', -10.5, 38, 10.5, 40.4, 0, 2.6, 0x8a8f94); // warehouse catwalk along the back wall
for (let i = 0; i < 5; i++) add('step', -10.5 + 0, 38 - 1.1 * (i + 1), -8.5, 38 - 1.1 * i, 0, 0.45 * (i + 1), 0xa59a85);

// ---- Centre plaza containers ----
add('container', -14, -1.3, -3, 1.3, 0, 2.6, 0xb5452f);
add('container', 3, -1.3, 14, 1.3, 0, 2.6, 0x2f5fa8);
add('container', -1.3, -16, 1.3, -6, 0, 2.6, 0x3d7a4a);
add('container', -1.3, 6, 1.3, 16, 0, 2.6, 0xd08a2b);
for (let i = 0; i < 5; i++) mir('step', -19.3 + 1.1 * i, -1.3, -18.2 + 1.1 * i, 1.3, 0, 0.45 * (i + 1), 0xa59a85);

// ---- Sniper nests (stairs up from the south side) ----
mir('platform', -44, -30, -38, -24.5, 0, 2.6, 0x9d927d);
for (let i = 0; i < 5; i++) mir('step', -43, -19 - 1.1 * (i + 1), -39, -19 - 1.1 * i, 0, 0.45 * (i + 1), 0xa59a85);
mir('lowwall', -44, -30.4, -38, -30, 2.6, 3.6, 0xb9ab94);

// ---- Cover scatter ----
[[-33, -3, 1.4], [-33.2, -1.5, 1.1], [-27, 5.5, 1.4], [-25.2, 6.6, 1.1], [-12, -22, 1.4], [-16, -26, 1.4], [-8, -20, 1.1],
  [-40, -17, 1.4], [-40, 18, 1.4], [-14, 22, 1.4], [-8, 21, 1.1], [-30, 30, 1.4], [-18, 36, 1.4], [-26, -34, 1.4],
  [-38, -8, 1.1], [-30, -26, 1.1], [-12, 30, 1.1]].forEach(([x, z, s]) => mcrate(x, z, s, 0));
mcrate(-12, -22, 1.4, 1.4); // stacked
mcrate(-14, 22, 1.4, 1.4);
[[-12, 10], [-12, 11.2], [-13.1, 10.6], [-33, 12], [-34.2, 12.4], [-22, -2], [-22, 2.4], [-30, -30], [-8, -12], [-8, 12], [-20, 28],
  [-38, 30], [-36, -34]].forEach(([x, z]) => mbarrel(x, z));
// Low walls forming lanes
mir('lowwall', -32, -16, -31.4, -11, 0, 1.2, 0xb9ab94);
mir('lowwall', -32, 11, -31.4, 16, 0, 1.2, 0xb9ab94);
mir('lowwall', -10, -9, -4.5, -8.4, 0, 1.2, 0xb9ab94);
mir('lowwall', -10, 8.4, -4.5, 9, 0, 1.2, 0xb9ab94);

// ---- Spawn points ----
export const SPAWNS = { red: [], blue: [] };
for (let i = 0; i < 8; i++) {
  const z = -14 + i * 4;
  const x = i % 2 === 0 ? -44 : -41;
  SPAWNS.red.push({ x, z, yaw: -Math.PI / 2 });
  SPAWNS.blue.push({ x: -x, z, yaw: Math.PI / 2 });
}
