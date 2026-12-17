import * as THREE from 'three';

const std = (c, r = 0.55, m = 0.35) => new THREE.MeshStandardMaterial({ color: c, roughness: r, metalness: m });
const boxCache = new Map();
const BOX = (w, h, d) => {
  const k = `${w},${h},${d}`;
  if (!boxCache.has(k)) boxCache.set(k, new THREE.BoxGeometry(w, h, d));
  return boxCache.get(k);
};

// [sx, sy, sz, px, py, pz, color, rotX?]  -  barrel points to -Z, grip near origin.
const GUNS = {
  ak47: { muzzle: -0.66, parts: [
    [0.05, 0.08, 0.40, 0, 0, -0.10, 0x2d2d30], [0.022, 0.022, 0.34, 0, 0.02, -0.47, 0x1a1a1a], [0.058, 0.05, 0.22, 0, -0.01, -0.32, 0xa5521f],
    [0.02, 0.02, 0.22, 0, 0.055, -0.33, 0x222222], [0.01, 0.04, 0.01, 0, 0.05, -0.63, 0x111111], [0.04, 0.17, 0.07, 0, -0.13, -0.13, 0x222222, -0.35],
    [0.04, 0.10, 0.05, 0, -0.09, 0.04, 0x6b3f1c, 0.3], [0.045, 0.10, 0.24, 0, -0.025, 0.22, 0xa5521f]] },
  m4a1: { muzzle: -0.68, parts: [
    [0.05, 0.085, 0.42, 0, 0, -0.10, 0x26282b], [0.02, 0.02, 0.38, 0, 0.02, -0.52, 0x111111], [0.06, 0.06, 0.26, 0, 0, -0.36, 0x1d1f22],
    [0.03, 0.05, 0.12, 0, 0.075, -0.06, 0x181818], [0.035, 0.16, 0.06, 0, -0.13, -0.10, 0x1a1a1a], [0.04, 0.10, 0.05, 0, -0.09, 0.05, 0x111111, 0.3],
    [0.05, 0.08, 0.22, 0, -0.01, 0.22, 0x1a1a1a]] },
  awp: { muzzle: -0.92, parts: [
    [0.05, 0.08, 0.55, 0, 0, -0.10, 0x3b4a3a], [0.025, 0.025, 0.55, 0, 0.015, -0.62, 0x1a1a1a], [0.045, 0.045, 0.22, 0, 0.09, -0.12, 0x111111],
    [0.03, 0.03, 0.05, 0, 0.09, -0.26, 0x222222], [0.02, 0.02, 0.07, 0.04, 0.03, 0.0, 0x999999], [0.05, 0.12, 0.30, 0, -0.02, 0.28, 0x3b4a3a],
    [0.03, 0.10, 0.05, 0, -0.08, 0.04, 0x222222, 0.3], [0.03, 0.08, 0.06, 0, -0.07, -0.08, 0x1a1a1a]] },
  deagle: { muzzle: -0.30, parts: [
    [0.04, 0.055, 0.26, 0, 0.03, -0.1, 0xb9bcc0], [0.036, 0.05, 0.2, 0, -0.01, -0.1, 0x8d9094], [0.036, 0.11, 0.06, 0, -0.07, 0.02, 0x222222, 0.2],
    [0.012, 0.012, 0.06, 0, 0.065, -0.2, 0x111111], [0.03, 0.03, 0.04, 0, -0.03, -0.12, 0x444444]] },
  glock: { muzzle: -0.22, parts: [
    [0.035, 0.05, 0.22, 0, 0.03, -0.08, 0x1d1d1f], [0.032, 0.04, 0.2, 0, -0.01, -0.08, 0x2a2a2c], [0.032, 0.1, 0.05, 0, -0.065, 0.02, 0x161616, 0.2],
    [0.01, 0.015, 0.02, 0, 0.06, -0.17, 0x888888]] },
  shotgun: { muzzle: -0.85, parts: [
    [0.045, 0.07, 0.30, 0, 0, -0.05, 0x2a2a2a], [0.028, 0.028, 0.62, 0, 0.025, -0.5, 0x1c1c1c], [0.026, 0.026, 0.5, 0, -0.012, -0.45, 0x1c1c1c],
    [0.06, 0.05, 0.2, 0, -0.035, -0.4, 0x8b5a2b], [0.045, 0.09, 0.28, 0, -0.02, 0.24, 0x8b5a2b], [0.03, 0.09, 0.05, 0, -0.075, 0.04, 0x2a2a2a, 0.3]] },
};

export function makeGun(id, { hands = false } = {}) {
  const def = GUNS[id] || GUNS.ak47;
  const g = new THREE.Group();
  for (const [sx, sy, sz, px, py, pz, color, rx] of def.parts) {
    const m = new THREE.Mesh(BOX(sx, sy, sz), std(color, 0.5, 0.5));
    m.position.set(px, py, pz);
    if (rx) m.rotation.x = rx;
    g.add(m);
  }
  if (hands) {
    const glove = std(0x151515, 0.9, 0);
    const parts = [
      [0.075, 0.07, 0.13, 0, -0.065, def.muzzle * 0.45, 0], [0.065, 0.085, 0.1, 0.0, -0.1, 0.05, 0.3],
      [0.07, 0.07, 0.45, 0.02, -0.16, 0.32, 0.35], [0.07, 0.07, 0.45, -0.03, -0.16, def.muzzle * 0.2 + 0.25, -0.25],
    ];
    for (const [sx, sy, sz, px, py, pz, rx] of parts) {
      const m = new THREE.Mesh(BOX(sx, sy, sz), glove); m.position.set(px, py, pz); m.rotation.x = rx; g.add(m);
    }
  }
  const muzzle = new THREE.Object3D();
  muzzle.position.set(0, 0.02, def.muzzle);
  g.add(muzzle);
  g.userData.muzzle = muzzle;
  return g;
}

export function makeNameTag(text, color) {
  const c = document.createElement('canvas');
  c.width = 256; c.height = 64;
  const g = c.getContext('2d');
  g.font = 'bold 34px Rajdhani, Arial, sans-serif';
  g.textAlign = 'center';
  g.lineWidth = 6; g.strokeStyle = 'rgba(0,0,0,0.8)'; g.strokeText(text, 128, 42);
  g.fillStyle = color; g.fillText(text, 128, 42);
  const t = new THREE.CanvasTexture(c);
  t.colorSpace = THREE.SRGBColorSpace;
  const s = new THREE.Sprite(new THREE.SpriteMaterial({ map: t, depthTest: false, transparent: true }));
  s.scale.set(1.6, 0.4, 1);
  s.renderOrder = 10;
  return s;
}

const TEAM = { red: 0xc0392b, blue: 0x2e6fd0 };
export function makePlayerModel(team) {
  const root = new THREE.Group();
  const body = new THREE.Group();
  root.add(body);
  const vest = std(TEAM[team] || 0x888888, 0.8, 0.05);
  const pants = std(0x2e3138, 0.9, 0);
  const skin = std(0xd6a47c, 0.8, 0);
  const dark = std(0x1d2024, 0.8, 0.1);
  const mk = (geo, mat, x, y, z) => { const m = new THREE.Mesh(geo, mat); m.position.set(x, y, z); m.castShadow = true; return m; };
  const legGeo = BOX(0.2, 0.85, 0.22); legGeo.translate(0, -0.425, 0);
  const legL = mk(legGeo, pants, -0.14, 0.85, 0); const legR = mk(legGeo, pants, 0.14, 0.85, 0);
  body.add(legL, legR);
  body.add(mk(BOX(0.5, 0.62, 0.28), vest, 0, 1.16, 0));
  body.add(mk(BOX(0.52, 0.2, 0.3), dark, 0, 0.9, 0));
  const upper = new THREE.Group(); upper.position.set(0, 1.45, 0); body.add(upper);
  const head = mk(BOX(0.24, 0.26, 0.24), skin, 0, 0.16, 0);
  const helm = mk(BOX(0.28, 0.14, 0.28), dark, 0, 0.3, 0);
  upper.add(head, helm);
  const mount = new THREE.Group(); mount.position.set(0, -0.12, 0); upper.add(mount);
  const armGeo = BOX(0.12, 0.12, 0.5);
  const armR = mk(armGeo, vest, 0.2, -0.05, -0.22); const armL = mk(armGeo, vest, -0.16, -0.05, -0.28);
  mount.add(armR, armL);
  const api = {
    root, body, legL, legR, upper, mount, gunId: null, gun: null, tag: null, deadT: 0,
    setWeapon(id) {
      if (api.gunId === id) return;
      if (api.gun) mount.remove(api.gun);
      api.gun = makeGun(id); api.gun.position.set(0.12, -0.08, -0.15); api.gun.scale.setScalar(0.95);
      api.gun.traverse((o) => { o.castShadow = true; });
      mount.add(api.gun); api.gunId = id;
    },
  };
  return api;
}
