import * as THREE from 'three';
import { BOXES } from '../../shared/map.js';

function canvasTex(size, draw) {
  const c = document.createElement('canvas');
  c.width = c.height = size;
  draw(c.getContext('2d'), size);
  const t = new THREE.CanvasTexture(c);
  t.wrapS = t.wrapT = THREE.RepeatWrapping;
  t.colorSpace = THREE.SRGBColorSpace;
  t.anisotropy = 8;
  return t;
}
const rnd = (a, b) => a + Math.random() * (b - a);
function speckle(g, s, n, lo, hi, a) {
  for (let i = 0; i < n; i++) {
    const v = Math.floor(rnd(lo, hi));
    g.fillStyle = `rgba(${v},${v},${v},${a})`;
    g.fillRect(rnd(0, s), rnd(0, s), rnd(1, 4), rnd(1, 4));
  }
}

const TEX = {};
function textures() {
  if (TEX.plaster) return TEX;
  TEX.plaster = canvasTex(256, (g, s) => {
    g.fillStyle = '#e6dcc8'; g.fillRect(0, 0, s, s);
    speckle(g, s, 2600, 120, 255, 0.12);
    for (let i = 0; i < 14; i++) { g.strokeStyle = `rgba(90,70,50,${rnd(0.04, 0.1)})`; g.lineWidth = rnd(1, 3); g.beginPath(); g.moveTo(rnd(0, s), rnd(0, s)); g.lineTo(rnd(0, s), rnd(0, s)); g.stroke(); }
    g.fillStyle = 'rgba(70,55,40,0.12)'; g.fillRect(0, s * 0.86, s, s * 0.14); // damp lower band
  });
  TEX.cobble = canvasTex(512, (g, s) => {
    g.fillStyle = '#4a463f'; g.fillRect(0, 0, s, s);
    const rows = 8, h = s / rows;
    for (let r = 0; r < rows; r++) {
      let x = r % 2 ? -h * 0.5 : 0;
      while (x < s) {
        const w = rnd(h * 0.9, h * 1.4); const v = Math.floor(rnd(105, 150));
        g.fillStyle = `rgb(${v},${v - 4},${v - 12})`; g.fillRect(x + 2, r * h + 2, w - 4, h - 4);
        x += w;
      }
    }
    speckle(g, s, 3000, 60, 200, 0.1);
  });
  TEX.crate = canvasTex(256, (g, s) => {
    g.fillStyle = '#9a6b3c'; g.fillRect(0, 0, s, s);
    for (let i = 0; i < 6; i++) { g.fillStyle = `rgba(${rnd(40, 90)},${rnd(25, 50)},10,0.25)`; g.fillRect(i * s / 6, 0, 2, s); }
    g.strokeStyle = '#5a3a1a'; g.lineWidth = 10; g.strokeRect(5, 5, s - 10, s - 10);
    g.beginPath(); g.moveTo(8, 8); g.lineTo(s - 8, s - 8); g.moveTo(s - 8, 8); g.lineTo(8, s - 8); g.stroke();
    speckle(g, s, 800, 0, 120, 0.12);
  });
  TEX.container = canvasTex(256, (g, s) => {
    g.fillStyle = '#d0d0d0'; g.fillRect(0, 0, s, s);
    for (let x = 0; x < s; x += 16) { g.fillStyle = 'rgba(0,0,0,0.22)'; g.fillRect(x, 0, 6, s); g.fillStyle = 'rgba(255,255,255,0.18)'; g.fillRect(x + 8, 0, 3, s); }
    speckle(g, s, 900, 40, 140, 0.18);
    g.fillStyle = 'rgba(120,60,20,0.15)'; for (let i = 0; i < 6; i++) g.fillRect(rnd(0, s), rnd(0, s), rnd(8, 40), rnd(8, 40));
  });
  TEX.barrel = canvasTex(128, (g, s) => {
    g.fillStyle = '#8a5a2c'; g.fillRect(0, 0, s, s);
    for (let x = 0; x < s; x += 16) { g.fillStyle = 'rgba(30,15,0,0.35)'; g.fillRect(x, 0, 2, s); }
    speckle(g, s, 300, 0, 100, 0.15);
  });
  TEX.roof = canvasTex(256, (g, s) => {
    g.fillStyle = '#a8553a'; g.fillRect(0, 0, s, s);
    for (let y = 0; y < s; y += 16) { g.fillStyle = 'rgba(0,0,0,0.25)'; g.fillRect(0, y, s, 2); for (let x = (y / 16) % 2 ? 0 : 8; x < s; x += 16) g.fillRect(x, y, 2, 16); }
    speckle(g, s, 1500, 60, 200, 0.1);
  });
  TEX.bullet = canvasTex(64, (g, s) => {
    const gr = g.createRadialGradient(s / 2, s / 2, 1, s / 2, s / 2, s / 2);
    gr.addColorStop(0, 'rgba(10,10,10,0.95)'); gr.addColorStop(0.5, 'rgba(20,20,20,0.6)'); gr.addColorStop(1, 'rgba(0,0,0,0)');
    g.fillStyle = gr; g.fillRect(0, 0, s, s);
  });
  TEX.bullet.wrapS = TEX.bullet.wrapT = THREE.ClampToEdgeWrapping;
  return TEX;
}
export const getTextures = textures;

/** BoxGeometry with UVs scaled to world size so textures tile at a constant density. */
function boxGeo(w, h, d, tile) {
  const g = new THREE.BoxGeometry(w, h, d);
  const uv = g.attributes.uv;
  const dims = [[d, h], [d, h], [w, d], [w, d], [w, h], [w, h]]; // +x -x +y -y +z -z
  for (let f = 0; f < 6; f++) {
    for (let v = 0; v < 4; v++) {
      const i = f * 4 + v;
      uv.setXY(i, (uv.getX(i) * dims[f][0]) / tile, (uv.getY(i) * dims[f][1]) / tile);
    }
  }
  return g;
}

export function buildWorld(scene, { shadows = true } = {}) {
  const T = textures();
  const mats = {
    plaster: (c) => new THREE.MeshStandardMaterial({ map: T.plaster, color: c, roughness: 0.95 }),
    roof: new THREE.MeshStandardMaterial({ map: T.roof, roughness: 0.9 }),
    crate: new THREE.MeshStandardMaterial({ map: T.crate, roughness: 0.85 }),
    container: (c) => new THREE.MeshStandardMaterial({ map: T.container, color: c, roughness: 0.6, metalness: 0.35 }),
    barrel: new THREE.MeshStandardMaterial({ map: T.barrel, roughness: 0.8 }),
    hoop: new THREE.MeshStandardMaterial({ color: 0x2a2a2a, roughness: 0.5, metalness: 0.7 }),
  };
  const cache = new Map();
  const tinted = (key, fn) => { if (!cache.has(key)) cache.set(key, fn()); return cache.get(key); };
  const group = new THREE.Group();

  // ground
  T.cobble.repeat.set(26, 26);
  const ground = new THREE.Mesh(new THREE.PlaneGeometry(104, 104), new THREE.MeshStandardMaterial({ map: T.cobble, roughness: 1 }));
  ground.rotation.x = -Math.PI / 2;
  ground.receiveShadow = true;
  group.add(ground);

  for (const b of BOXES) {
    const w = b.x1 - b.x0, h = b.y1 - b.y0, d = b.z1 - b.z0;
    const cx = (b.x0 + b.x1) / 2, cy = (b.y0 + b.y1) / 2, cz = (b.z0 + b.z1) / 2;
    let mesh;
    if (b.kind === 'barrel') {
      const g = new THREE.Group();
      const body = new THREE.Mesh(new THREE.CylinderGeometry(0.46, 0.42, h, 14), mats.barrel);
      g.add(body);
      for (const y of [-0.3, 0.3]) { const hp = new THREE.Mesh(new THREE.CylinderGeometry(0.475, 0.475, 0.05, 14), mats.hoop); hp.position.y = y * h / 1.1; g.add(hp); }
      g.position.set(cx, cy, cz);
      g.traverse((o) => { o.castShadow = shadows; o.receiveShadow = shadows; });
      group.add(g);
      continue;
    }
    let mat, tile = 3;
    switch (b.kind) {
      case 'crate': mat = mats.crate; tile = 1.4; break;
      case 'container': mat = tinted('c' + b.color, () => mats.container(b.color)); tile = 2.6; break;
      case 'roof': mat = mats.roof; tile = 3; break;
      default: mat = tinted('p' + b.color, () => mats.plaster(b.color));
    }
    mesh = new THREE.Mesh(boxGeo(w, h, d, tile), mat);
    mesh.position.set(cx, cy, cz);
    mesh.castShadow = shadows;
    mesh.receiveShadow = shadows;
    group.add(mesh);
  }

  // string lights across the mid lanes
  const bulbGeo = new THREE.SphereGeometry(0.09, 8, 6);
  const bulbMat = new THREE.MeshBasicMaterial({ color: 0xffe6a0 });
  const strings = [[-24, -8, -24, 8], [-20.5, -8, -20.5, 8], [-27.5, -8, -27.5, 8]];
  for (const [x1, z1, x2, z2] of strings) for (const sx of [1, -1]) {
    const n = 14, pts = [];
    for (let i = 0; i <= n; i++) {
      const t = i / n;
      pts.push(new THREE.Vector3(sx * x1 + (x2 - x1) * t * sx, 5.4 - Math.sin(t * Math.PI) * 0.9, z1 + (z2 - z1) * t));
    }
    group.add(new THREE.Line(new THREE.BufferGeometry().setFromPoints(pts), new THREE.LineBasicMaterial({ color: 0x222222 })));
    const inst = new THREE.InstancedMesh(bulbGeo, bulbMat, n + 1);
    pts.forEach((p, i) => inst.setMatrixAt(i, new THREE.Matrix4().makeTranslation(p.x, p.y - 0.1, p.z)));
    group.add(inst);
  }
  scene.add(group);

  // sky dome
  const sky = new THREE.Mesh(
    new THREE.SphereGeometry(400, 24, 12),
    new THREE.ShaderMaterial({
      side: THREE.BackSide, depthWrite: false, fog: false,
      uniforms: { top: { value: new THREE.Color(0x3f7fd0) }, bottom: { value: new THREE.Color(0xf2dcb4) } },
      vertexShader: 'varying vec3 vP; void main(){ vP = position; gl_Position = projectionMatrix * modelViewMatrix * vec4(position,1.0); }',
      fragmentShader: 'uniform vec3 top; uniform vec3 bottom; varying vec3 vP; void main(){ float h = clamp(normalize(vP).y*1.6, 0.0, 1.0); gl_FragColor = vec4(mix(bottom, top, pow(h,0.7)), 1.0); }',
    }),
  );
  scene.add(sky);
  scene.fog = new THREE.Fog(0xe9d9b8, 70, 240);

  // lighting: warm low sun
  scene.add(new THREE.HemisphereLight(0xcfe3ff, 0x8a7a64, 1.5));
  const sun = new THREE.DirectionalLight(0xfff0d0, 3.2);
  sun.position.set(-40, 60, 25);
  sun.castShadow = shadows;
  sun.shadow.mapSize.set(2048, 2048);
  const sc = sun.shadow.camera;
  sc.left = -70; sc.right = 70; sc.top = 70; sc.bottom = -70; sc.near = 10; sc.far = 160;
  sun.shadow.bias = -0.0005;
  sun.shadow.normalBias = 0.04;
  scene.add(sun);
  return { sun, group };
}
