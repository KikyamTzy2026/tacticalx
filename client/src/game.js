import * as THREE from 'three';
import { WEAPONS, WEAPON_ORDER, PRIMARIES, SECONDARIES, speedMul } from '../../shared/weapons.js';
import { BOXES } from '../../shared/map.js';
import { PLAYER, stepPlayer, decodeCmd } from '../../shared/movement.js';
import { buildWorld, getTextures } from './world.js';
import { makeGun, makePlayerModel, makeNameTag } from './models.js';
import { sfx } from './audio.js';
import { net } from './net.js';

const $ = (id) => document.getElementById(id);
const lerp = (a, b, t) => a + (b - a) * t;
const clamp = (v, a, b) => Math.min(b, Math.max(a, v));
const angDiff = (a, b) => { let d = (b - a) % (Math.PI * 2); if (d > Math.PI) d -= Math.PI * 2; if (d < -Math.PI) d += Math.PI * 2; return d; };
const TEAM_COLOR = { red: '#ff5a4d', blue: '#4d9bff' };

let renderer, scene, camera, vmScene, vmCam, canvas;
let inited = false, running = false, raf = 0, G = null, ctx = null;
let tracers = [], decals = [], particles = null, remoteGroup, vm = null;
const keys = {};
const mouse = { l: false, r: false };
let listeners = [];

// ---------------------------------------------------------------- init
function init(settings) {
  if (inited) return;
  canvas = $('game');
  renderer = new THREE.WebGLRenderer({ canvas, antialias: true, powerPreference: 'high-performance' });
  renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, 1.75));
  renderer.toneMapping = THREE.ACESFilmicToneMapping;
  renderer.toneMappingExposure = 1.0;
  renderer.shadowMap.enabled = settings.shadows !== false;
  renderer.shadowMap.type = THREE.PCFSoftShadowMap;
  renderer.autoClear = false;

  scene = new THREE.Scene();
  camera = new THREE.PerspectiveCamera(75, 1, 0.05, 600);
  camera.rotation.order = 'YXZ';
  buildWorld(scene);
  remoteGroup = new THREE.Group();
  scene.add(remoteGroup);

  vmScene = new THREE.Scene();
  vmCam = new THREE.PerspectiveCamera(58, 1, 0.01, 10);
  vmScene.add(new THREE.AmbientLight(0xffffff, 1.6));
  const vl = new THREE.DirectionalLight(0xfff0d8, 3);
  vl.position.set(0.5, 1, 0.8);
  vmScene.add(vl);
  vm = { root: new THREE.Group(), gun: null, flashSprite: null, kick: 0, draw: 0, adsAmt: 0, bobT: 0, swayX: 0, swayY: 0, flash: 0, id: null };
  vmScene.add(vm.root);

  // particles (sparks, blood, dust)
  const MAXP = 500;
  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.BufferAttribute(new Float32Array(MAXP * 3).fill(-999), 3));
  geo.setAttribute('color', new THREE.BufferAttribute(new Float32Array(MAXP * 3), 3));
  particles = {
    geo, max: MAXP, next: 0, vel: new Float32Array(MAXP * 3), life: new Float32Array(MAXP),
    points: new THREE.Points(geo, new THREE.PointsMaterial({ size: 0.09, vertexColors: true, transparent: true, depthWrite: false })),
  };
  particles.points.frustumCulled = false;
  scene.add(particles.points);

  // muzzle flash texture
  const c = document.createElement('canvas'); c.width = c.height = 64;
  const g = c.getContext('2d'); const gr = g.createRadialGradient(32, 32, 2, 32, 32, 32);
  gr.addColorStop(0, 'rgba(255,255,220,1)'); gr.addColorStop(0.35, 'rgba(255,170,60,0.9)'); gr.addColorStop(1, 'rgba(255,90,0,0)');
  g.fillStyle = gr; g.fillRect(0, 0, 64, 64);
  vm.flashTex = new THREE.CanvasTexture(c);

  window.addEventListener('resize', resize);
  resize();
  inited = true;
}

function resize() {
  if (!renderer) return;
  const w = window.innerWidth, h = window.innerHeight;
  renderer.setSize(w, h, false);
  camera.aspect = vmCam.aspect = w / h;
  camera.updateProjectionMatrix(); vmCam.updateProjectionMatrix();
}

// ---------------------------------------------------------------- viewmodel
function setViewmodel(id) {
  if (vm.gun) vm.root.remove(vm.gun);
  vm.gun = makeGun(id, { hands: true });
  vm.id = id;
  const sp = new THREE.Sprite(new THREE.SpriteMaterial({ map: vm.flashTex, blending: THREE.AdditiveBlending, transparent: true, depthTest: false, opacity: 0 }));
  sp.scale.set(0.28, 0.28, 1);
  vm.gun.userData.muzzle.add(sp);
  vm.flashSprite = sp;
  vm.root.add(vm.gun);
}

// ---------------------------------------------------------------- start / stop
export function start(context) {
  ctx = context;
  init(ctx.settings);
  const now = performance.now();
  G = {
    me: ctx.me, settings: ctx.settings, pos: { x: 0, y: 0, z: 0, vx: 0, vy: 0, vz: 0, og: true }, yaw: 0, pitch: 0, seq: 0,
    pending: [], unsent: [], snaps: [], offset: null, remotes: new Map(), alive: false, hp: 100, weaponId: 'ak47', cur: 'primary',
    mag: 0, reserve: 0, reloadEnd: 0, reloadLocal: 0, nextFire: 0, lastShotT: -1e5, recoilAcc: 0, bloom: 0, fireClick: false, dryT: 0,
    ads: false, fov: ctx.settings.fov, last: now, acc: 0, lastSend: 0, slots: ['ak47', 'deagle'], lo: ['ak47', 'deagle'], invuln: 0,
    respawnMs: 0, rsAt: now, killedBy: '', timeLeft: 0, tlAt: now, score: [0, 0], stepAcc: 0, bobT: 0, fpsN: 0, fpsT: now, deathCam: 0,
    over: false, bannerT: 0, weaponsInit: false, hudCache: {},
  };
  clearEffects();
  for (const m of G.remotes.values()) remoteGroup.remove(m.model.root);
  $('hud').classList.remove('hidden');
  $('results').classList.add('hidden');
  $('death').classList.add('hidden');
  $('killfeed').innerHTML = '';
  applySettings(ctx.settings);
  bindInput();
  running = true;
  G.last = performance.now();
  raf = requestAnimationFrame(frame);
  showBanner('MATCH STARTED — Team Deathmatch', 3000);
}

export function stop() {
  running = false;
  cancelAnimationFrame(raf);
  unbindInput();
  if (document.pointerLockElement) document.exitPointerLock();
  $('hud').classList.add('hidden');
  if (G) for (const m of G.remotes.values()) remoteGroup.remove(m.model.root);
  G = null;
}

export const isRunning = () => running;

export function applySettings(s) {
  if (!G) return;
  G.settings = s;
  sfx.setVolume(s.masterVolume ?? 0.7);
  const root = $('crosshair');
  root.style.setProperty('--ch-color', s.crosshairColor || '#00ff88');
  root.style.setProperty('--ch-size', `${s.crosshairSize ?? 8}px`);
  $('fps').classList.toggle('hidden', !s.showFps);
}

function clearEffects() {
  for (const t of tracers) scene.remove(t.mesh);
  tracers = [];
  for (const d of decals) scene.remove(d);
  decals = [];
  if (particles) { particles.life.fill(0); particles.geo.attributes.position.array.fill(-999); particles.geo.attributes.position.needsUpdate = true; }
}

// ---------------------------------------------------------------- input
function on(target, ev, fn, opt) { target.addEventListener(ev, fn, opt); listeners.push([target, ev, fn, opt]); }
function unbindInput() { for (const [t, e, f, o] of listeners) t.removeEventListener(e, f, o); listeners = []; for (const k in keys) keys[k] = false; mouse.l = mouse.r = false; }

function locked() { return document.pointerLockElement === canvas; }
function lockPointer() { sfx.unlock(); try { const p = canvas.requestPointerLock(); if (p?.catch) p.catch(() => {}); } catch { /* ignore */ } }

function bindInput() {
  unbindInput();
  on(document, 'keydown', (e) => {
    if (!running || G.over && e.code !== 'Tab') return;
    if (['Tab', 'Space', 'KeyW', 'KeyA', 'KeyS', 'KeyD'].includes(e.code)) e.preventDefault();
    if (e.repeat) return;
    keys[e.code] = true;
    if (e.code === 'Tab') showScoreboard(true);
    if (!locked()) return;
    if (e.code === 'KeyR') doReload();
    else if (e.code === 'Digit1') net.emit('weapon', 'primary');
    else if (e.code === 'Digit2') net.emit('weapon', 'secondary');
    else if (e.code === 'KeyQ') net.emit('weapon', 'toggle');
    else if (e.code === 'KeyZ' && !G.alive) cycleLoadout('primary');
    else if (e.code === 'KeyX' && !G.alive) cycleLoadout('secondary');
  });
  on(document, 'keyup', (e) => { keys[e.code] = false; if (e.code === 'Tab') showScoreboard(false); });
  on(document, 'mousemove', (e) => {
    if (!running || !locked()) return;
    const s = G.settings;
    const w = WEAPONS[G.weaponId];
    const scale = 0.0022 * (s.sensitivity ?? 1) * (G.ads ? (s.adsMultiplier ?? 0.8) * (G.fov / s.fov) : 1);
    G.yaw -= e.movementX * scale;
    G.pitch = clamp(G.pitch - e.movementY * scale * (s.invertY ? -1 : 1), -1.5533, 1.5533);
    vm.swayX = clamp(vm.swayX - e.movementX * 0.00035, -0.05, 0.05);
    vm.swayY = clamp(vm.swayY + e.movementY * 0.00035, -0.05, 0.05);
    void w;
  });
  on(document, 'mousedown', (e) => {
    if (!running) return;
    if (!locked()) return;
    if (e.button === 0) { mouse.l = true; G.fireClick = true; }
    if (e.button === 2) mouse.r = true;
  });
  on(document, 'mouseup', (e) => { if (e.button === 0) mouse.l = false; if (e.button === 2) mouse.r = false; });
  on(document, 'contextmenu', (e) => { if (running) e.preventDefault(); });
  on(document, 'wheel', (e) => { if (running && locked() && e.deltaY !== 0) net.emit('weapon', 'toggle'); }, { passive: true });
  on(document, 'pointerlockchange', () => { if (!locked()) { mouse.l = mouse.r = false; for (const k in keys) keys[k] = false; } });
  on($('pause'), 'click', (e) => { if (e.target.id !== 'leaveBtn') lockPointer(); });
  on(window, 'blur', () => { mouse.l = mouse.r = false; for (const k in keys) keys[k] = false; });
}

function cycleLoadout(slot) {
  const list = slot === 'primary' ? PRIMARIES : SECONDARIES;
  const cur = slot === 'primary' ? G.lo[0] : G.lo[1];
  const next = list[(list.indexOf(cur) + 1) % list.length];
  net.emit('room:loadout', slot === 'primary' ? { primary: next } : { secondary: next });
  sfx.ui();
}

function doReload() {
  if (!G.alive) return;
  net.emit('reload');
  startReloadLocal(performance.now());
}
function startReloadLocal(now) {
  const w = WEAPONS[G.weaponId];
  if (now < G.reloadEnd || G.mag >= w.mag || G.reserve <= 0) return;
  G.reloadEnd = now + w.reload * 1000;
  G.reloadLocal = now;
  sfx.reload(w.reload);
}

// ---------------------------------------------------------------- simulation (fixed 60 Hz)
function simStep(now) {
  if (!G.alive || G.over) return;
  const w = WEAPONS[G.weaponId];
  const lk = locked();
  const reloading = now < G.reloadEnd;
  const k = lk ? (keys.KeyW ? 1 : 0) | (keys.KeyS ? 2 : 0) | (keys.KeyA ? 4 : 0) | (keys.KeyD ? 8 : 0) | (keys.Space ? 16 : 0) : 0;
  const ads = lk && mouse.r && !reloading;
  const fire = lk && (w.auto ? mouse.l : G.fireClick);
  G.fireClick = false;
  const cmd = { seq: ++G.seq, k: k | (ads ? 32 : 0) | (fire ? 64 : 0), yaw: G.yaw, pitch: G.pitch };
  stepPlayer(G.pos, decodeCmd(cmd), BOXES, speedMul(G.weaponId, ads));
  G.pending.push(cmd);
  G.unsent.push(cmd);
  if (G.pending.length > 240) G.pending.shift();
  if (G.unsent.length > 60) G.unsent.shift();
  G.ads = ads;
  if (fire) predictFire(now, w, ads);
}

function predictFire(now, w) {
  if (now < G.nextFire || now < G.reloadEnd) return;
  if (G.mag <= 0) {
    if (now > G.dryT) { sfx.click(); G.dryT = now + 350; if (G.reserve > 0) startReloadLocal(now); }
    return;
  }
  G.mag--;
  G.nextFire = now + w.rate * 1000;
  G.lastShotT = now;
  G.bloom = Math.min(w.bloomMax, G.bloom + w.bloom);
  G.pitch = clamp(G.pitch + w.recoil, -1.5533, 1.5533);
  G.yaw += (Math.random() * 2 - 1) * w.recoilYaw;
  G.recoilAcc += w.recoil;
  vm.kick = 1; vm.flash = 0.05;
  sfx.shot(w.id, 1, 0);
}

// ---------------------------------------------------------------- network input
export function onSnap(s) {
  if (!running || !G) return;
  const now = performance.now();
  const off = s.t - now;
  G.offset = G.offset === null || Math.abs(off - G.offset) > 250 ? off : G.offset * 0.95 + off * 0.05;
  const byId = new Map();
  for (const a of s.ps) byId.set(a[0], a);
  G.snaps.push({ t: s.t, byId });
  while (G.snaps.length > 24) G.snaps.shift();
  G.score = s.sc;
  G.timeLeft = s.tl; G.tlAt = now;
  if (!G.yawInit) { // the spawn event can arrive before the game screen starts: take the facing from the first snapshot
    const mine = byId.get(G.me.id);
    if (mine) { G.yaw = mine[4]; G.pitch = 0; G.yawInit = true; }
  }

  const y = s.you;
  G.hp = y.hp;
  const wasAlive = G.alive;
  G.alive = !!y.al;
  G.slots = y.sl; G.lo = y.lo; G.cur = y.cur; G.invuln = y.iv;
  G.respawnMs = y.rs; G.rsAt = now;
  if (y.w !== G.weaponId || !G.weaponsInit) {
    G.weaponId = y.w; G.weaponsInit = true;
    setViewmodel(y.w);
    vm.draw = 1;
    G.nextFire = now + WEAPONS[y.w].draw * 1000;
    G.reloadEnd = 0;
  }
  if (now - G.lastShotT > 160) G.mag = y.mag; else G.mag = Math.min(G.mag, y.mag);
  G.reserve = y.res;
  if (y.rl > 0) {
    if (now >= G.reloadEnd && G.alive) { G.reloadLocal = now; sfx.reload(y.rl / 1000); }
    G.reloadEnd = now + y.rl;
  } else if (G.reloadEnd > now && now - G.reloadLocal > 450) G.reloadEnd = 0;

  if (wasAlive && !G.alive) onDeathLocal();

  // reconcile prediction with the authoritative state
  if (G.alive) {
    G.pending = G.pending.filter((c) => c.seq > y.seq);
    const st = { x: y.x, y: y.y, z: y.z, vx: y.vx, vy: y.vy, vz: y.vz, og: !!y.og };
    for (const c of G.pending) stepPlayer(st, decodeCmd(c), BOXES, speedMul(G.weaponId, !!(c.k & 32)));
    Object.assign(G.pos, st);
  }
}

export function onEvent(e) {
  if (!running || !G) return;
  const now = performance.now();
  switch (e.k) {
    case 'sp': {
      Object.assign(G.pos, { x: e.x, y: e.y, z: e.z, vx: 0, vy: 0, vz: 0, og: true });
      G.yaw = e.yaw; G.pitch = 0; G.pending = []; G.unsent = []; G.alive = true; G.deathCam = 0; G.recoilAcc = 0; G.bloom = 0;
      $('death').classList.add('hidden');
      sfx.spawn();
      break;
    }
    case 's': onShot(e); break;
    case 'h': {
      sfx.hit(e.hs);
      const hm = $('hitmarker');
      hm.className = e.kill ? 'kill' : e.hs ? 'head' : '';
      void hm.offsetWidth; hm.classList.add('show');
      break;
    }
    case 'd': {
      sfx.hurt();
      const dx = e.x - G.pos.x, dz = e.z - G.pos.z;
      const ang = Math.atan2(-dx, -dz) - G.yaw; // angle of attacker relative to view
      const el = document.createElement('div');
      el.className = 'dmg';
      el.style.transform = `rotate(${-ang}rad)`;
      $('hud').appendChild(el);
      setTimeout(() => el.remove(), 900);
      break;
    }
    case 'k': {
      addKillFeed(e);
      if (e.killer === G.me.id) { sfx.kill(); showBanner(`${e.hs ? '★ HEADSHOT — ' : ''}You eliminated ${e.vn}`, 1800); }
      if (e.victim === G.me.id) G.killedBy = e.kn;
      break;
    }
    case 'rl': {
      if (e.id !== G.me.id) {
        const r = G.remotes.get(e.id);
        if (r) {
          const d = r.model.root.position.distanceTo(camera.position);
          if (d < 30) sfx.click(clamp(0.5 - d / 80, 0.05, 0.5));
        }
      }
      break;
    }
    case 'start': showBanner('MATCH STARTED — Team Deathmatch', 3000); break;
    case 'end': onMatchEnd(e); break;
    default: break;
  }
  void now;
}

function onDeathLocal() {
  sfx.death();
  G.deathCam = 0.0001;
  G.reloadEnd = 0;
  mouse.l = mouse.r = false;
  $('death').classList.remove('hidden');
}

// ---------------------------------------------------------------- effects
const tracerGeo = new THREE.BoxGeometry(1, 1, 1);
function spawnTracer(from, to, life = 0.09) {
  const len = from.distanceTo(to);
  if (len < 1.2) return;
  const mat = new THREE.MeshBasicMaterial({ color: 0xffe2a0, transparent: true, opacity: 0.9, depthWrite: false, fog: false });
  const m = new THREE.Mesh(tracerGeo, mat);
  m.position.copy(from).lerp(to, 0.5);
  m.lookAt(to);
  m.scale.set(0.014, 0.014, len);
  scene.add(m);
  tracers.push({ mesh: m, life, max: life });
}

function burst(p, n, color, speed, up = 2) {
  const P = particles, pos = P.geo.attributes.position.array, col = P.geo.attributes.color.array;
  for (let i = 0; i < n; i++) {
    const j = P.next; P.next = (P.next + 1) % P.max;
    pos[j * 3] = p.x; pos[j * 3 + 1] = p.y; pos[j * 3 + 2] = p.z;
    P.vel[j * 3] = (Math.random() - 0.5) * speed; P.vel[j * 3 + 1] = Math.random() * speed * 0.6 + up; P.vel[j * 3 + 2] = (Math.random() - 0.5) * speed;
    P.life[j] = 0.35 + Math.random() * 0.35;
    const c = new THREE.Color(color).multiplyScalar(0.7 + Math.random() * 0.5);
    col[j * 3] = c.r; col[j * 3 + 1] = c.g; col[j * 3 + 2] = c.b;
  }
}

function addDecal(p, n) {
  const tex = getTextures().bullet;
  const m = new THREE.Mesh(new THREE.PlaneGeometry(0.16, 0.16), new THREE.MeshBasicMaterial({ map: tex, transparent: true, depthWrite: false, polygonOffset: true, polygonOffsetFactor: -4 }));
  m.position.set(p.x + n.x * 0.012, p.y + n.y * 0.012, p.z + n.z * 0.012);
  m.lookAt(p.x + n.x, p.y + n.y, p.z + n.z);
  scene.add(m);
  decals.push(m);
  if (decals.length > 70) { const o = decals.shift(); scene.remove(o); o.geometry.dispose(); o.material.dispose(); }
}

function onShot(e) {
  const mine = e.id === G.me.id;
  const origin = new THREE.Vector3(e.o[0], e.o[1], e.o[2]);
  const wid = WEAPON_ORDER[e.w];
  let start;
  if (mine) start = camera.localToWorld(new THREE.Vector3(0.17, -0.13, -0.7));
  else {
    const r = G.remotes.get(e.id);
    start = r ? new THREE.Vector3(r.model.root.position.x, e.o[1] - 0.25, r.model.root.position.z) : origin.clone();
  }
  for (const en of e.end || e.e) {
    const end = new THREE.Vector3(en[0], en[1], en[2]);
    if (!mine) { // keep the tracer starting near the shooter's gun
      const dir = end.clone().sub(origin).normalize();
      start = origin.clone().addScaledVector(dir, 0.8); start.y -= 0.25;
    }
    spawnTracer(start, end);
    if (en[3] === 0) {
      burst(end, 6, 0xffd9a0, 3, 1.5);
      burst(end, 3, 0x9a8f80, 1.5, 0.6);
      addDecal(end, new THREE.Vector3(en[4], en[5], en[6]));
    } else if (en[3] === 1 || en[3] === 2) burst(end, en[3] === 2 ? 14 : 9, 0xb01818, 2.5, 1.2);
  }
  if (!mine) {
    const dx = origin.x - camera.position.x, dz = origin.z - camera.position.z;
    const dist = Math.hypot(dx, dz, origin.y - camera.position.y) || 1;
    const pan = (dx * Math.cos(G.yaw) - dz * Math.sin(G.yaw)) / dist;
    sfx.shot(wid, clamp(1.1 - dist / 70, 0.06, 1), pan);
    const r = G.remotes.get(e.id);
    if (r) r.flash = 0.06;
  }
}

// ---------------------------------------------------------------- remotes
function getRemote(id) {
  let r = G.remotes.get(id);
  const info = ctx.getState()?.players.find((p) => p.id === id);
  if (!info) return null;
  if (r && r.team !== info.team) { remoteGroup.remove(r.model.root); G.remotes.delete(id); r = null; }
  if (!r) {
    const model = makePlayerModel(info.team);
    if (info.team === ctx.myTeam()) {
      model.tag = makeNameTag(info.name, TEAM_COLOR[info.team]);
      model.tag.position.set(0, 2.15, 0);
      model.root.add(model.tag);
    }
    remoteGroup.add(model.root);
    r = { model, team: info.team, prev: null, stepAcc: 0, flash: 0, dead: 0, dir: 0 };
    G.remotes.set(id, r);
  }
  return r;
}

function updateRemotes(dt, now) {
  const sn = G.snaps;
  if (!sn.length || G.offset === null) return;
  const rt = now + G.offset - 100;
  let i = -1;
  for (let k = sn.length - 1; k >= 0; k--) if (sn[k].t <= rt) { i = k; break; }
  const a = sn[Math.max(i, 0)], b = sn[Math.min(i + 1, sn.length - 1)];
  const f = b.t > a.t && i >= 0 ? clamp((rt - a.t) / (b.t - a.t), 0, 1) : 0;
  const latest = sn[sn.length - 1].byId;
  for (const id of [...G.remotes.keys()]) if (!latest.has(id)) { remoteGroup.remove(G.remotes.get(id).model.root); G.remotes.delete(id); }
  for (const [id, pb] of b.byId) {
    if (id === G.me.id) continue;
    const r = getRemote(id);
    if (!r) continue;
    const pa = a.byId.get(id) || pb;
    const m = r.model;
    const x = lerp(pa[1], pb[1], f), y = lerp(pa[2], pb[2], f), z = lerp(pa[3], pb[3], f);
    const yaw = pa[4] + angDiff(pa[4], pb[4]) * f, pitch = lerp(pa[5], pb[5], f);
    const flags = pb[8], alive = !!(flags & 1);
    m.root.position.set(x, y, z);
    m.root.rotation.y = yaw;
    m.setWeapon(WEAPON_ORDER[pb[7]] || 'ak47');
    m.mount.rotation.x = pitch;
    if (m.tag) m.tag.visible = alive;
    const sp = r.prev ? Math.hypot(x - r.prev.x, z - r.prev.z) / Math.max(dt, 0.001) : 0;
    r.prev = { x, z };
    if (alive) {
      r.dead = 0;
      m.root.visible = true;
      m.body.rotation.x = lerp(m.body.rotation.x, 0, 0.3);
      m.body.position.y = 0;
      const sw = Math.sin(now * 0.012) * clamp(sp / 6, 0, 1) * 0.8;
      m.legL.rotation.x = sw; m.legR.rotation.x = -sw;
      m.body.position.y = (flags & 32) ? 0 : 0.05;
      if (sp > 2.5 && (flags & 32)) {
        r.stepAcc += sp * dt;
        if (r.stepAcc > 2.4) {
          r.stepAcc = 0;
          const dx = x - camera.position.x, dz = z - camera.position.z, d = Math.hypot(dx, dz) || 1;
          if (d < 28) sfx.step(clamp(0.28 - d / 120, 0.02, 0.28), (dx * Math.cos(G.yaw) - dz * Math.sin(G.yaw)) / d);
        }
      }
    } else {
      r.dead += dt;
      m.body.rotation.x = lerp(m.body.rotation.x, -1.45, 0.15);
      m.body.position.y = lerp(m.body.position.y, 0.2, 0.15);
      m.root.visible = r.dead < 3;
    }
    // blink during spawn protection
    if (flags & 16) m.root.visible = Math.floor(now / 120) % 2 === 0;
  }
}

// ---------------------------------------------------------------- per-frame updates
function updateEffects(dt) {
  for (let i = tracers.length - 1; i >= 0; i--) {
    const t = tracers[i];
    t.life -= dt;
    t.mesh.material.opacity = Math.max(0, t.life / t.max) * 0.9;
    if (t.life <= 0) { scene.remove(t.mesh); t.mesh.material.dispose(); tracers.splice(i, 1); }
  }
  const P = particles, pos = P.geo.attributes.position.array;
  for (let j = 0; j < P.max; j++) {
    if (P.life[j] <= 0) continue;
    P.life[j] -= dt;
    if (P.life[j] <= 0) { pos[j * 3 + 1] = -999; continue; }
    P.vel[j * 3 + 1] -= 9.8 * dt;
    pos[j * 3] += P.vel[j * 3] * dt; pos[j * 3 + 1] += P.vel[j * 3 + 1] * dt; pos[j * 3 + 2] += P.vel[j * 3 + 2] * dt;
    if (pos[j * 3 + 1] < 0.02) { pos[j * 3 + 1] = 0.02; P.vel[j * 3 + 1] *= -0.3; }
  }
  P.geo.attributes.position.needsUpdate = true;
  P.geo.attributes.color.needsUpdate = true;
}

function updateCamera(dt, now) {
  const w = WEAPONS[G.weaponId] || WEAPONS.ak47;
  // recoil recovery when not firing
  if (now - G.lastShotT > 130 && G.recoilAcc > 0) {
    const dec = Math.min(G.recoilAcc, dt * 1.1);
    G.pitch -= dec; G.recoilAcc -= dec;
  }
  G.bloom = Math.max(0, G.bloom - dt * 0.06);
  const baseFov = G.settings.fov;
  const targetFov = G.ads ? baseFov / w.zoom : baseFov;
  G.fov = lerp(G.fov, targetFov, clamp(dt * 16, 0, 1));
  if (Math.abs(camera.fov - G.fov) > 0.01) { camera.fov = G.fov; camera.updateProjectionMatrix(); }

  const sp = Math.hypot(G.pos.vx, G.pos.vz);
  let eye = PLAYER.eye;
  if (G.alive) {
    if (G.pos.og && sp > 1.5) { G.bobT += dt * sp * 1.7; eye += Math.sin(G.bobT) * 0.018 * clamp(sp / 6, 0, 1) * (G.ads ? 0.2 : 1); }
    G.deathCam = 0;
  } else {
    G.deathCam = Math.min(1, G.deathCam + dt * 1.6);
    eye = lerp(PLAYER.eye, 0.35, G.deathCam);
  }
  camera.position.set(G.pos.x, G.pos.y + eye, G.pos.z);
  camera.rotation.set(G.pitch * (G.alive ? 1 : 1 - G.deathCam * 0.5), G.yaw, G.alive ? 0 : G.deathCam * 0.6);

  // footsteps
  if (G.alive && G.pos.og && sp > 2.5) {
    G.stepAcc += sp * dt;
    if (G.stepAcc > 2.4) { G.stepAcc = 0; sfx.step(0.16, 0); }
  }
}

function updateViewmodel(dt, now) {
  const w = WEAPONS[G.weaponId] || WEAPONS.ak47;
  const reloading = now < G.reloadEnd;
  vm.adsAmt = lerp(vm.adsAmt, G.ads ? 1 : 0, clamp(dt * 12, 0, 1));
  vm.kick = Math.max(0, vm.kick - dt * 9);
  vm.draw = Math.max(0, vm.draw - dt / Math.max(0.2, w.draw));
  vm.swayX = lerp(vm.swayX, 0, clamp(dt * 9, 0, 1)); vm.swayY = lerp(vm.swayY, 0, clamp(dt * 9, 0, 1));
  const sp = Math.hypot(G.pos.vx, G.pos.vz) * (G.pos.og ? 1 : 0.2);
  vm.bobT += dt * sp * 1.7;
  const a = vm.adsAmt;
  let x = lerp(0.19, 0, a), y = lerp(-0.2, -0.125, a), z = lerp(-0.4, -0.32, a);
  let rx = 0, rz = 0;
  x += Math.sin(vm.bobT) * 0.006 * (sp / 6) * (1 - a) + vm.swayX;
  y += Math.abs(Math.cos(vm.bobT)) * 0.006 * (sp / 6) * (1 - a) + vm.swayY - vm.draw * 0.3;
  z += vm.kick * 0.04;
  rx += vm.kick * 0.05;
  if (reloading) {
    const p = clamp(1 - (G.reloadEnd - now) / (w.reload * 1000), 0, 1), dip = Math.sin(p * Math.PI);
    rx -= dip * 0.7; y -= dip * 0.1; rz += dip * 0.35;
  }
  if (!G.alive) y -= 0.5;
  vm.root.position.set(x, y, z);
  vm.root.rotation.set(rx, 0, rz);
  const scoped = w.scope && vm.adsAmt > 0.85;
  vm.root.visible = !scoped && G.alive;
  $('scope').classList.toggle('hidden', !scoped);
  if (vm.flash > 0) { vm.flash -= dt; if (vm.flashSprite) vm.flashSprite.material.opacity = 1; } else if (vm.flashSprite) vm.flashSprite.material.opacity = 0;
  for (const r of G.remotes.values()) r.flash = Math.max(0, r.flash - dt);
  return scoped;
}

// ---------------------------------------------------------------- HUD
function setText(id, v) {
  if (G.hudCache[id] !== v) { G.hudCache[id] = v; $(id).textContent = v; }
}
function updateHud(now, dt) {
  const w = WEAPONS[G.weaponId] || WEAPONS.ak47;
  setText('hp', String(Math.max(0, G.hp)));
  const bar = $('hpbar').firstElementChild;
  bar.style.width = `${clamp(G.hp, 0, 100)}%`;
  bar.style.background = G.hp > 60 ? '#38d27a' : G.hp > 30 ? '#f1c232' : '#e8453c';
  $('hp').classList.toggle('low', G.hp <= 30);
  setText('wname', w.name);
  setText('mag', String(G.mag));
  setText('res', `/ ${G.reserve}`);
  const reloading = now < G.reloadEnd;
  $('ammo').classList.toggle('empty', G.mag === 0);
  setText('reloading', reloading ? 'RELOADING' : G.mag === 0 && G.reserve === 0 ? 'NO AMMO' : '');
  const slotsHtml = ['primary', 'secondary'].map((s, i) => `<span class="${G.cur === s ? 'on' : ''}">${i + 1} ${WEAPONS[G.slots[i]]?.name || ''}</span>`).join('');
  if (G.hudCache.slots !== slotsHtml) { G.hudCache.slots = slotsHtml; $('wslots').innerHTML = slotsHtml; }
  setText('sRed', String(G.score[0]));
  setText('sBlue', String(G.score[1]));
  const left = Math.max(0, G.timeLeft - (now - G.tlAt));
  const secs = Math.ceil(left / 1000);
  setText('timer', `${Math.floor(secs / 60)}:${String(secs % 60).padStart(2, '0')}`);
  $('invuln').textContent = G.invuln && G.alive ? 'SPAWN PROTECTION' : '';

  // dynamic crosshair
  const sp = Math.hypot(G.pos.vx, G.pos.vz);
  let spread = w.spread + G.bloom + (sp > 1.2 ? w.moveSpread : 0) + (G.pos.og ? 0 : w.airSpread) + (w.scope && !G.ads ? w.unscoped : 0);
  if (G.ads && !w.scope) spread *= 0.6;
  const px = Math.tan(spread) * (window.innerHeight / 2) / Math.tan((G.fov * Math.PI) / 360);
  const ch = $('crosshair');
  ch.style.setProperty('--gap', `${clamp(px, 2, 160) + 3}px`);
  ch.classList.toggle('hidden', (w.scope && G.ads) || !G.alive);

  if (!G.alive) {
    const ms = Math.max(0, G.respawnMs - (now - G.rsAt));
    setText('respawn', `Respawning in ${Math.ceil(ms / 1000)}…`);
    setText('killer', G.killedBy ? `Eliminated by ${G.killedBy}` : '');
    const lo = `Z  Primary: ${WEAPONS[G.lo[0]]?.name}   |   X  Secondary: ${WEAPONS[G.lo[1]]?.name}`;
    setText('loadoutHint', lo);
  }
  $('pause').classList.toggle('hidden', locked() || G.over);
  G.fpsN++;
  if (now - G.fpsT > 500) { if (G.settings.showFps) setText('fps', `${Math.round((G.fpsN * 1000) / (now - G.fpsT))} FPS`); G.fpsN = 0; G.fpsT = now; }
  void dt;
}

export function showBanner(text, ms = 2000) {
  const b = $('banner');
  b.textContent = text;
  b.classList.add('show');
  clearTimeout(G?.bannerT);
  const t = setTimeout(() => b.classList.remove('show'), ms);
  if (G) G.bannerT = t;
}

function addKillFeed(e) {
  const feed = $('killfeed');
  const row = document.createElement('div');
  row.className = 'kf' + (e.killer === G.me.id || e.victim === G.me.id ? ' mine' : '');
  const k = document.createElement('b'); k.textContent = e.kn; k.style.color = TEAM_COLOR[e.kt];
  const wp = document.createElement('span'); wp.textContent = ` [${WEAPONS[e.w]?.name || e.w}]${e.hs ? ' ✦' : ''} `;
  const v = document.createElement('b'); v.textContent = e.vn; v.style.color = TEAM_COLOR[e.vt];
  row.append(k, wp, v);
  feed.prepend(row);
  while (feed.children.length > 6) feed.lastChild.remove();
  setTimeout(() => row.remove(), 6000);
}

export function renderScoreboard() {
  const st = ctx?.getState();
  const el = $('scoreboard');
  if (!st || el.classList.contains('hidden')) return;
  const col = (team) => {
    const rows = st.players.filter((p) => p.team === team).sort((a, b) => b.kills - a.kills || a.deaths - b.deaths);
    const body = rows.map((p) => `<tr class="${p.id === G.me.id ? 'me' : ''} ${p.alive ? '' : 'dead'}"><td>${esc(p.name)}${p.host ? ' ★' : ''}</td><td>${p.kills}</td><td>${p.deaths}</td><td>${p.ping}</td></tr>`).join('');
    return `<div class="sbteam ${team}"><h3>${team.toUpperCase()} — ${st.score[team]}</h3><table><tr><th>Player</th><th>K</th><th>D</th><th>Ping</th></tr>${body}</table></div>`;
  };
  el.innerHTML = `<h2>SCOREBOARD</h2><div class="sbwrap">${col('red')}${col('blue')}</div>`;
}
const esc = (s) => String(s).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
function showScoreboard(on) {
  $('scoreboard').classList.toggle('hidden', !on);
  if (on) renderScoreboard();
}

function onMatchEnd(e) {
  G.over = true;
  mouse.l = mouse.r = false;
  if (document.pointerLockElement) document.exitPointerLock();
  const res = $('results');
  const mine = ctx.myTeam();
  const verdict = !e.winner ? 'DRAW' : e.winner === mine ? 'VICTORY' : 'DEFEAT';
  const rows = (team) => e.players.filter((p) => p.team === team).sort((a, b) => b.kills - a.kills)
    .map((p) => `<tr><td>${esc(p.name)}</td><td>${p.kills}</td><td>${p.deaths}</td><td>${p.hs}</td><td>${p.dmg}</td></tr>`).join('');
  res.innerHTML = `<div class="resbox"><h1 class="${verdict.toLowerCase()}">${verdict}</h1>
    <div class="resscore"><span class="red">RED ${e.red}</span><span class="blue">${e.blue} BLUE</span></div>
    <div class="sbwrap"><div class="sbteam red"><table><tr><th>Red</th><th>K</th><th>D</th><th>HS</th><th>DMG</th></tr>${rows('red')}</table></div>
    <div class="sbteam blue"><table><tr><th>Blue</th><th>K</th><th>D</th><th>HS</th><th>DMG</th></tr>${rows('blue')}</table></div></div>
    <p class="muted">Stats saved to your profile. Returning to the lobby…</p></div>`;
  res.classList.remove('hidden');
  $('pause').classList.add('hidden');
  $('death').classList.add('hidden');
}

export function onRoster() { if (running && !$('scoreboard').classList.contains('hidden')) renderScoreboard(); }

// ---------------------------------------------------------------- main loop
function frame() {
  if (!running) return;
  raf = requestAnimationFrame(frame);
  const now = performance.now();
  const dt = Math.min(0.1, (now - G.last) / 1000);
  G.last = now;
  G.acc += dt;
  let steps = 0;
  while (G.acc >= PLAYER.dt && steps < 6) { simStep(now); G.acc -= PLAYER.dt; steps++; }
  if (steps >= 6) G.acc = 0;
  if (G.unsent.length && now - G.lastSend >= 33) { net.emit('in', G.unsent.splice(0, 20)); G.lastSend = now; }

  updateCamera(dt, now);
  updateRemotes(dt, now);
  updateEffects(dt);
  const scoped = updateViewmodel(dt, now);
  updateHud(now, dt);

  renderer.clear();
  renderer.render(scene, camera);
  if (!scoped && vm.root.visible) { renderer.clearDepth(); renderer.render(vmScene, vmCam); }
}
