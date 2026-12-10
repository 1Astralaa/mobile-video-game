import * as THREE from 'three';

/* =========================================================================
   LILY LEAP — a one-tap low-poly hopper
   Tap to hop forward. Land on the drifting lily pads.
   Pads sink if you wait too long; the current sweeps you into the banks.
   ========================================================================= */

const $ = (id) => document.getElementById(id);
const lerp = (a, b, t) => a + (b - a) * t;
const clamp = (v, a, b) => Math.max(a, Math.min(b, v));
const rand = (a, b) => a + Math.random() * (b - a);
const smooth = (a, b, x) => { const t = clamp((x - a) / (b - a), 0, 1); return t * t * (3 - 2 * t); };

/* ---------------- Save data ---------------- */
const SAVE_KEY = 'lilyleap.v1';
let stored = {};
try { stored = JSON.parse(localStorage.getItem(SAVE_KEY) || '{}') || {}; } catch { stored = {}; }
const save = Object.assign({ best: 0, gems: 0, owned: ['pip'], skin: 'pip', muted: false, plays: 0 }, stored);
const persist = () => { try { localStorage.setItem(SAVE_KEY, JSON.stringify(save)); } catch { /* private mode */ } };

/* ---------------- Tunables ---------------- */
const ROW_GAP = 2.3;      // distance between rows
const DEATH_X = 3.2;      // carried past this → swept away
const BANK_X = 3.55;      // inner edge of the river banks
const FADE_A = 3.35, FADE_B = 3.95; // pads shrink as they slide under banks
const WRAP = 4.6;         // pads wrap around at ±WRAP
const HOP_TIME = 0.26;
const HOP_HEIGHT = 1.15;
const ROWS_AHEAD = 18;
const REVIVE_COST = 20;

const SKINS = [
  { id: 'pip', name: 'Pip', cost: 0, body: 0x5cc64a, belly: 0xd8f59a },
  { id: 'sunny', name: 'Sunny', cost: 25, body: 0xffc83d, belly: 0xfff2b0 },
  { id: 'berry', name: 'Berry', cost: 50, body: 0xff6f9f, belly: 0xffd1e0 },
  { id: 'frost', name: 'Frost', cost: 80, body: 0x7fd8ff, belly: 0xeafcff },
  { id: 'ember', name: 'Ember', cost: 120, body: 0xff5a2a, belly: 0xffc46b, glow: true },
  { id: 'midnight', name: 'Midnight', cost: 180, body: 0x34305a, belly: 0x7b6fc0, eye: 0xfff27a, glowEyes: true },
  { id: 'mossy', name: 'Mossy', cost: 240, body: 0x6f8f3a, belly: 0xc9d68a, hat: 'leaf' },
  { id: 'king', name: 'King Croak', cost: 300, body: 0x3fb37a, belly: 0xf3e08a, hat: 'crown' },
  { id: 'ghost', name: 'Boo', cost: 400, body: 0xf2f4ff, belly: 0xffffff, ghost: true },
];

const PHASES = [
  { name: 'Morning', icon: '🌅', sky: 0xffd8b0, water: 0x56c6c4, bank: 0x9ccf68, leaf: 0x5aae4c, sun: 0xfff0d8, sunI: 2.3, hemi: 1.15 },
  { name: 'Midday', icon: '☀️', sky: 0x9fd9ff, water: 0x32a8d0, bank: 0x7cc95a, leaf: 0x3d9d49, sun: 0xffffff, sunI: 2.6, hemi: 1.2 },
  { name: 'Sunset', icon: '🌇', sky: 0xff9d7e, water: 0x4c7cb0, bank: 0x93a85a, leaf: 0x5f873b, sun: 0xffb27a, sunI: 2.1, hemi: 1.0 },
  { name: 'Night', icon: '🌙', sky: 0x1d2850, water: 0x1f4068, bank: 0x2f5a4c, leaf: 0x23483b, sun: 0xa6b8ff, sunI: 1.0, hemi: 0.65 },
];
const ROWS_PER_PHASE = 40;

/* ---------------- Renderer / scene ---------------- */
const canvas = $('c');
const renderer = new THREE.WebGLRenderer({ canvas, antialias: true, powerPreference: 'high-performance' });
renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, 2));
renderer.shadowMap.enabled = true;
renderer.shadowMap.type = THREE.PCFSoftShadowMap;

const scene = new THREE.Scene();
scene.background = new THREE.Color(PHASES[0].sky);
scene.fog = new THREE.Fog(PHASES[0].sky, 22, 52);

const camera = new THREE.PerspectiveCamera(40, 1, 0.1, 140);
let camDist = 16;

const hemi = new THREE.HemisphereLight(0xffffff, 0x557755, 1.1);
scene.add(hemi);
const sun = new THREE.DirectionalLight(0xffffff, 2.3);
sun.castShadow = true;
sun.shadow.mapSize.set(1024, 1024);
Object.assign(sun.shadow.camera, { left: -9, right: 9, top: 12, bottom: -12, near: 1, far: 40 });
sun.shadow.bias = -0.0015;
scene.add(sun, sun.target);

function resize() {
  const w = window.innerWidth, h = window.innerHeight;
  renderer.setSize(w, h, false);
  camera.aspect = w / h;
  // Keep the river (plus a bit of bank) visible on any screen shape.
  camDist = clamp(4.0 / (Math.tan(THREE.MathUtils.degToRad(20)) * camera.aspect), 13, 27);
  camera.updateProjectionMatrix();
}
window.addEventListener('resize', resize);
resize();

/* ---------------- Shared geometry & materials ---------------- */
const G = {
  ico0: new THREE.IcosahedronGeometry(1, 0),
  ico1: new THREE.IcosahedronGeometry(1, 1),
  box: new THREE.BoxGeometry(1, 1, 1),
  cone: new THREE.ConeGeometry(1, 1, 6),
  cyl: new THREE.CylinderGeometry(1, 1, 1, 7),
  dodec: new THREE.DodecahedronGeometry(1, 0),
  octa: new THREE.OctahedronGeometry(1, 0),
  tetra: new THREE.TetrahedronGeometry(1, 0),
  pad: new THREE.CylinderGeometry(1, 1, 0.12, 11, 1, false, 0.35, Math.PI * 2 - 0.7),
  log: new THREE.CylinderGeometry(0.36, 0.36, 1, 7).rotateZ(Math.PI / 2),
  logEnd: new THREE.CylinderGeometry(0.3, 0.3, 0.02, 7).rotateZ(Math.PI / 2),
  ring: new THREE.RingGeometry(0.82, 1, 18).rotateX(-Math.PI / 2),
};
const mat = (color, o = {}) => new THREE.MeshStandardMaterial({ color, flatShading: true, roughness: 0.85, metalness: 0, ...o });
const M = {
  bank: mat(PHASES[0].bank),
  bank2: mat(PHASES[0].bank),
  dirt: mat(0xb48a5a),
  rock: mat(0x9aa0a8),
  trunk: mat(0x8a5a36),
  leaf: mat(PHASES[0].leaf),
  leaf2: mat(PHASES[0].leaf),
  flower: mat(0xff8fb8),
  flowerC: mat(0xffe066),
  reed: mat(0x6a9a3a),
  log: mat(0x9b6a3c),
  logEnd: mat(0xe0b07a),
  gem: mat(0x45dcf5, { emissive: 0x0f7f99, emissiveIntensity: 0.6, roughness: 0.3, metalness: 0.1 }),
  lotus: mat(0xffb3d1, { emissive: 0x803050, emissiveIntensity: 0.3 }),
};

function mesh(geo, material, sx, sy, sz, x = 0, y = 0, z = 0, shadow = true) {
  const m = new THREE.Mesh(geo, material);
  m.scale.set(sx, sy, sz);
  m.position.set(x, y, z);
  m.castShadow = shadow;
  m.receiveShadow = true;
  return m;
}

/* ---------------- Water ---------------- */
const WATER_W = 18, WATER_L = 70;
const waterGeo = new THREE.PlaneGeometry(WATER_W, WATER_L, WATER_W, WATER_L).rotateX(-Math.PI / 2).toNonIndexed();
const waterBase = waterGeo.attributes.position.array.slice();
const waterMat = new THREE.MeshStandardMaterial({ color: PHASES[0].water, flatShading: true, roughness: 0.35, metalness: 0.05 });
const water = new THREE.Mesh(waterGeo, waterMat);
water.receiveShadow = true;
scene.add(water);

function updateWater(t) {
  const p = waterGeo.attributes.position.array;
  const ox = water.position.x, oz = water.position.z;
  for (let i = 0; i < p.length; i += 3) {
    const x = waterBase[i] + ox, z = waterBase[i + 2] + oz;
    p[i + 1] = Math.sin(x * 1.1 + t * 1.4) * 0.07 + Math.cos(z * 0.8 + t * 1.1 + x * 0.3) * 0.08;
  }
  waterGeo.attributes.position.needsUpdate = true;
}

/* ---------------- Frog ---------------- */
function buildFrog(skin) {
  const g = new THREE.Group();
  const ghostOpts = skin.ghost ? { transparent: true, opacity: 0.82 } : {};
  const body = mat(skin.body, { ...ghostOpts, ...(skin.glow ? { emissive: skin.body, emissiveIntensity: 0.25 } : {}) });
  const belly = mat(skin.belly, ghostOpts);
  const eye = mat(skin.eye ?? 0xffffff, skin.glowEyes ? { emissive: skin.eye, emissiveIntensity: 0.9 } : {});
  const dark = mat(0x18181f);
  const blush = mat(0xff8fa8);

  g.add(mesh(G.ico1, body, 0.42, 0.31, 0.48, 0, 0.34, 0));
  g.add(mesh(G.ico1, belly, 0.33, 0.21, 0.34, 0, 0.27, -0.13));
  g.add(mesh(G.ico1, body, 0.34, 0.25, 0.3, 0, 0.5, -0.22));
  g.add(mesh(G.box, dark, 0.22, 0.018, 0.02, 0, 0.45, -0.505, false));
  for (const s of [-1, 1]) {
    g.add(mesh(G.ico1, body, 0.13, 0.13, 0.13, 0.18 * s, 0.66, -0.24));
    g.add(mesh(G.ico1, eye, 0.11, 0.11, 0.1, 0.19 * s, 0.7, -0.31));
    g.add(mesh(G.ico0, dark, 0.05, 0.065, 0.04, 0.2 * s, 0.71, -0.4, false));
    g.add(mesh(G.ico0, blush, 0.06, 0.035, 0.03, 0.24 * s, 0.47, -0.45, false));
    g.add(mesh(G.ico0, body, 0.16, 0.12, 0.27, 0.36 * s, 0.16, 0.12));
    g.add(mesh(G.box, belly, 0.17, 0.04, 0.22, 0.41 * s, 0.03, -0.03));
    g.add(mesh(G.box, body, 0.07, 0.2, 0.07, 0.22 * s, 0.12, -0.32));
    g.add(mesh(G.box, belly, 0.12, 0.03, 0.1, 0.24 * s, 0.02, -0.37));
  }
  if (skin.hat === 'crown') {
    const gold = mat(0xffcc33, { emissive: 0x664400, emissiveIntensity: 0.3, metalness: 0.4, roughness: 0.4 });
    g.add(mesh(G.cyl, gold, 0.15, 0.08, 0.15, 0, 0.8, -0.12));
    for (let i = 0; i < 5; i++) {
      const a = (i / 5) * Math.PI * 2;
      g.add(mesh(G.cone, gold, 0.05, 0.12, 0.05, Math.cos(a) * 0.12, 0.89, -0.12 + Math.sin(a) * 0.12));
    }
    g.add(mesh(G.octa, mat(0xff3b6b), 0.04, 0.05, 0.04, 0, 0.82, -0.28));
  } else if (skin.hat === 'leaf') {
    const lm = mat(0x3f9e3a);
    const leaf = mesh(G.pad, lm, 0.36, 0.5, 0.36, 0, 0.8, -0.12);
    leaf.rotation.set(0.15, 0.8, 0.1);
    g.add(leaf, mesh(G.cyl, mat(0x6b8a2a), 0.015, 0.12, 0.015, 0, 0.88, -0.12));
  }
  g.scale.setScalar(1.12);
  return g;
}

const frogRoot = new THREE.Group();
const frogSquash = new THREE.Group();
frogRoot.add(frogSquash);
scene.add(frogRoot);
let frogModel = null;
function equipSkin(id) {
  const skin = SKINS.find((s) => s.id === id) || SKINS[0];
  if (frogModel) {
    frogSquash.remove(frogModel);
    frogModel.traverse((o) => { if (o.material) o.material.dispose(); });
  }
  frogModel = buildFrog(skin);
  frogSquash.add(frogModel);
}
equipSkin(save.skin);

// soft blob shadow helper so the frog reads well mid-air
const blob = new THREE.Mesh(new THREE.CircleGeometry(0.42, 12).rotateX(-Math.PI / 2),
  new THREE.MeshBasicMaterial({ color: 0x000000, transparent: true, opacity: 0.18, depthWrite: false }));
scene.add(blob);

/* ---------------- World rows ---------------- */
const rows = new Map(); // index → row
let highestRow = -1;
let lastDir = 1;
let lastSpeed = 0;
const sinkTimeAt = (row) => lerp(3.0, 1.45, Math.min(1, row / 170));

function addDecor(row, side) {
  const z = row.z;
  const sx = side;
  const g = row.group;
  // terraced bank slab
  const h = rand(0.25, 0.45);
  const slab = mesh(G.box, Math.random() < 0.5 ? M.bank : M.bank2, 5, 1.2, ROW_GAP + 0.02, sx * (BANK_X + 2.5), h - 0.6, z, false);
  g.add(slab);
  g.add(mesh(G.box, M.dirt, 0.25, 0.9, ROW_GAP + 0.02, sx * (BANK_X + 0.1), h - 0.5, z, false));
  // edge rocks
  if (Math.random() < 0.55) {
    const r = rand(0.18, 0.38);
    const rock = mesh(G.dodec, M.rock, r, r * rand(0.6, 0.9), r, sx * (BANK_X + rand(-0.05, 0.25)), h * 0.5, z + rand(-0.8, 0.8));
    rock.rotation.set(rand(0, 3), rand(0, 3), 0);
    g.add(rock);
  }
  // reeds in the shallows
  if (Math.random() < 0.4) {
    for (let k = 0; k < 3; k++) {
      const reed = mesh(G.cone, M.reed, 0.04, rand(0.6, 1.0), 0.04, sx * (BANK_X - rand(0.05, 0.25)), 0.35, z + rand(-0.9, 0.9), false);
      reed.rotation.z = rand(-0.2, 0.2);
      g.add(reed);
    }
  }
  // trees & bushes
  const items = Math.random() < 0.75 ? (Math.random() < 0.4 ? 2 : 1) : 0;
  for (let k = 0; k < items; k++) {
    const x = sx * (BANK_X + rand(0.8, 3.6));
    const zz = z + rand(-0.9, 0.9);
    const kind = Math.random();
    if (kind < 0.45) { // pine
      const s = rand(0.8, 1.3);
      g.add(mesh(G.cyl, M.trunk, 0.09 * s, 0.5 * s, 0.09 * s, x, h + 0.25 * s, zz));
      g.add(mesh(G.cone, M.leaf, 0.55 * s, 1.0 * s, 0.55 * s, x, h + 0.9 * s, zz));
      g.add(mesh(G.cone, M.leaf2, 0.42 * s, 0.8 * s, 0.42 * s, x, h + 1.4 * s, zz));
    } else if (kind < 0.75) { // round tree
      const s = rand(0.8, 1.2);
      g.add(mesh(G.cyl, M.trunk, 0.08 * s, 0.7 * s, 0.08 * s, x, h + 0.35 * s, zz));
      const top = mesh(G.ico0, M.leaf2, 0.55 * s, 0.5 * s, 0.55 * s, x, h + 0.95 * s, zz);
      top.rotation.y = rand(0, 3);
      g.add(top);
    } else if (kind < 0.9) { // bush with flowers
      const s = rand(0.5, 0.8);
      g.add(mesh(G.ico0, M.leaf, 0.5 * s, 0.35 * s, 0.5 * s, x, h + 0.15, zz));
      g.add(mesh(G.ico0, M.flower, 0.08, 0.08, 0.08, x + 0.15, h + 0.35, zz - 0.1, false));
    } else { // boulder
      const s = rand(0.35, 0.6);
      const b = mesh(G.dodec, M.rock, s, s * 0.8, s, x, h + s * 0.3, zz);
      b.rotation.set(rand(0, 3), rand(0, 3), 0);
      g.add(b);
    }
  }
}

function makePad(x, r, opts = {}) {
  const group = new THREE.Group();
  const pad = { x, r, s: 1, sink: 0, phase: rand(0, 6), group, isLog: !!opts.log, half: 0, gem: null, lotus: !!opts.lotus, material: null };
  if (pad.isLog) {
    const len = opts.len;
    pad.half = len / 2;
    pad.material = M.log.clone();
    const logMesh = mesh(G.log, pad.material, len, 1, 1, 0, 0.14, 0);
    group.add(logMesh);
    group.add(mesh(G.logEnd, M.logEnd, 1, 1, 1, len / 2, 0.14, 0, false), mesh(G.logEnd, M.logEnd, 1, 1, 1, -len / 2, 0.14, 0, false));
    pad.baseColor = new THREE.Color(0x9b6a3c);
  } else {
    pad.baseColor = new THREE.Color(opts.lotus ? 0x8be07a : 0x4fbf4a).offsetHSL(rand(-0.02, 0.03), 0, rand(-0.05, 0.05));
    pad.material = mat(pad.baseColor);
    const leaf = mesh(G.pad, pad.material, r, 1, r, 0, 0, 0, false);
    leaf.rotation.y = rand(0, Math.PI * 2);
    group.add(leaf);
    if (opts.lotus) {
      for (let i = 0; i < 6; i++) {
        const a = (i / 6) * Math.PI * 2;
        const petal = mesh(G.cone, M.lotus, 0.09, 0.25, 0.09, Math.cos(a) * 0.09, 0.16, Math.sin(a) * 0.09, false);
        petal.rotation.set(Math.sin(a) * 0.6, 0, -Math.cos(a) * 0.6);
        group.add(petal);
      }
      group.add(mesh(G.ico0, M.flowerC, 0.06, 0.05, 0.06, 0, 0.16, 0, false));
    } else if (Math.random() < 0.25) {
      const a = rand(0, Math.PI * 2);
      group.add(mesh(G.ico0, M.flower, 0.09, 0.07, 0.09, Math.cos(a) * r * 0.6, 0.09, Math.sin(a) * r * 0.6, false));
    }
  }
  if (opts.gem) {
    pad.gem = mesh(G.octa, M.gem, 0.15, 0.24, 0.15, 0, 0.65, 0);
    group.add(pad.gem);
  }
  return pad;
}

function makeRow(i) {
  const z = -i * ROW_GAP;
  const row = { i, z, pads: [], speed: 0, group: new THREE.Group() };
  scene.add(row.group);
  addDecor(row, -1);
  addDecor(row, 1);

  if (i === 0) {
    row.pads.push(makePad(0, 1.15));
  } else {
    const t = Math.min(1, i / 170);
    const isLog = i > 5 && Math.random() < 0.12;
    let n;
    if (isLog) n = 2;
    else if (i < 10) n = 3;
    else n = Math.random() < lerp(0.75, 0.3, t) ? 3 : 2;

    // Rows always alternate direction, so the pads weave past each other.
    const dir = -lastDir;
    lastDir = dir;
    const spacing = (2 * WRAP) / n;
    let base = lerp(0.7, 2.35, t) * rand(0.8, 1.2) * (isLog ? 0.85 : 1);
    if (i < 4) base = Math.min(base, 0.8);
    // Fairness: the next landing chance must come well before the current pad sinks.
    if (i > 1) {
      const minRel = spacing / (0.6 * sinkTimeAt(i - 1));
      base = Math.max(base, minRel - Math.abs(lastSpeed));
    }
    row.speed = dir * base;
    lastSpeed = base;

    const off = rand(0, spacing);
    for (let k = 0; k < n; k++) {
      const x = -WRAP + off + k * spacing + rand(-0.12, 0.12) * spacing;
      if (isLog) {
        row.pads.push(makePad(x, 0.5, { log: true, len: rand(1.8, 2.6), gem: Math.random() < 0.15 }));
      } else {
        const r = lerp(0.95, 0.62, t) * rand(0.92, 1.1);
        const lotus = i > 8 && Math.random() < 0.05;
        row.pads.push(makePad(x, lotus ? r * 1.05 : r, { lotus, gem: !lotus && Math.random() < 0.16 }));
      }
    }
  }
  for (const p of row.pads) {
    p.group.position.set(p.x, 0.08, z);
    row.group.add(p.group);
  }
  rows.set(i, row);
  highestRow = Math.max(highestRow, i);
  return row;
}

function disposeRow(row) {
  scene.remove(row.group);
  for (const p of row.pads) if (p.material) p.material.dispose();
  rows.delete(row.i);
}

function clearWorld() {
  for (const row of [...rows.values()]) disposeRow(row);
  highestRow = -1;
}

/* ---------------- Particles ---------------- */
const PM = {
  splash: new THREE.MeshBasicMaterial({ color: 0xe8fbff }),
  water: new THREE.MeshBasicMaterial({ color: 0x7fd6ea }),
  gem: new THREE.MeshBasicMaterial({ color: 0x9ff3ff }),
  gold: new THREE.MeshBasicMaterial({ color: 0xffe066 }),
  leaf: new THREE.MeshBasicMaterial({ color: 0x7ed957 }),
  pink: new THREE.MeshBasicMaterial({ color: 0xffa6c9 }),
};
const particles = [];
for (let i = 0; i < 90; i++) {
  const m = new THREE.Mesh(G.tetra, PM.splash);
  m.visible = false;
  scene.add(m);
  particles.push({ m, vx: 0, vy: 0, vz: 0, life: 0, max: 1, size: 0.1, spin: 0 });
}
let pIdx = 0;
function burst(x, y, z, count, material, speed = 3, size = 0.1, up = 4) {
  for (let i = 0; i < count; i++) {
    const p = particles[pIdx = (pIdx + 1) % particles.length];
    p.m.material = material;
    p.m.position.set(x, y, z);
    const a = rand(0, Math.PI * 2), s = rand(0.3, 1) * speed;
    p.vx = Math.cos(a) * s; p.vz = Math.sin(a) * s; p.vy = rand(0.5, 1) * up;
    p.life = p.max = rand(0.45, 0.85);
    p.size = size * rand(0.7, 1.3);
    p.spin = rand(-10, 10);
    p.m.visible = true;
  }
}
const ripples = [];
for (let i = 0; i < 6; i++) {
  const m = new THREE.Mesh(G.ring, new THREE.MeshBasicMaterial({ color: 0xffffff, transparent: true, opacity: 0, depthWrite: false }));
  m.visible = false;
  scene.add(m);
  ripples.push({ m, t: 1 });
}
let rIdx = 0;
function ripple(x, z, size = 1) {
  const r = ripples[rIdx = (rIdx + 1) % ripples.length];
  r.t = 0; r.size = size;
  r.m.position.set(x, 0.12, z);
  r.m.visible = true;
}
function updateParticles(dt) {
  for (const p of particles) {
    if (p.life <= 0) continue;
    p.life -= dt;
    if (p.life <= 0) { p.m.visible = false; continue; }
    p.vy -= 14 * dt;
    p.m.position.x += p.vx * dt; p.m.position.y += p.vy * dt; p.m.position.z += p.vz * dt;
    p.m.rotation.x += p.spin * dt; p.m.rotation.y += p.spin * dt;
    p.m.scale.setScalar(p.size * (p.life / p.max));
  }
  for (const r of ripples) {
    if (r.t >= 1) { r.m.visible = false; continue; }
    r.t += dt * 1.6;
    const s = r.size * (0.4 + r.t * 1.4);
    r.m.scale.set(s, 1, s);
    r.m.material.opacity = (1 - r.t) * 0.55;
  }
}

/* Fireflies (night only) */
const fireflies = [];
const ffMat = new THREE.MeshBasicMaterial({ color: 0xfff49a, transparent: true, opacity: 0 });
for (let i = 0; i < 26; i++) {
  const m = new THREE.Mesh(G.octa, ffMat);
  m.scale.setScalar(0.05);
  scene.add(m);
  fireflies.push({ m, side: Math.random() < 0.5 ? -1 : 1, ox: rand(0, 3), oz: rand(-24, 6), ph: rand(0, 6) });
}

/* ---------------- Audio (synthesized, no assets) ---------------- */
let actx = null, master = null, noiseBuf = null;
function unlockAudio() {
  if (!actx) {
    try {
      actx = new (window.AudioContext || window.webkitAudioContext)();
      master = actx.createGain();
      master.gain.value = 0.55;
      master.connect(actx.destination);
      noiseBuf = actx.createBuffer(1, actx.sampleRate * 0.6, actx.sampleRate);
      const d = noiseBuf.getChannelData(0);
      for (let i = 0; i < d.length; i++) d[i] = Math.random() * 2 - 1;
    } catch { actx = null; }
  }
  if (actx && actx.state === 'suspended') actx.resume();
}
function tone(freq, dur, type = 'sine', vol = 0.2, slideTo = 0, delay = 0) {
  if (!actx || save.muted) return;
  const t0 = actx.currentTime + delay;
  const o = actx.createOscillator(), g = actx.createGain();
  o.type = type;
  o.frequency.setValueAtTime(freq, t0);
  if (slideTo) o.frequency.exponentialRampToValueAtTime(slideTo, t0 + dur);
  g.gain.setValueAtTime(0.0001, t0);
  g.gain.exponentialRampToValueAtTime(vol, t0 + 0.012);
  g.gain.exponentialRampToValueAtTime(0.0001, t0 + dur);
  o.connect(g); g.connect(master);
  o.start(t0); o.stop(t0 + dur + 0.03);
}
function noise(dur, vol, from = 1800, to = 300) {
  if (!actx || save.muted) return;
  const t0 = actx.currentTime;
  const src = actx.createBufferSource(); src.buffer = noiseBuf;
  const f = actx.createBiquadFilter(); f.type = 'bandpass'; f.Q.value = 0.8;
  f.frequency.setValueAtTime(from, t0); f.frequency.exponentialRampToValueAtTime(to, t0 + dur);
  const g = actx.createGain();
  g.gain.setValueAtTime(vol, t0); g.gain.exponentialRampToValueAtTime(0.0001, t0 + dur);
  src.connect(f); f.connect(g); g.connect(master);
  src.start(t0); src.stop(t0 + dur);
}
const PENTA = [523, 587, 659, 784, 880, 1047, 1175, 1319, 1568, 1760];
const sfx = {
  hop: () => tone(rand(360, 400), 0.12, 'triangle', 0.13, 760),
  land: () => { tone(170, 0.1, 'sine', 0.28, 80); noise(0.08, 0.06, 2500, 900); },
  perfect: (c) => { const n = PENTA[Math.min(c - 1, PENTA.length - 1)]; tone(n, 0.2, 'triangle', 0.17); tone(n * 1.5, 0.22, 'sine', 0.07, 0, 0.05); },
  gem: () => { tone(1320, 0.09, 'square', 0.05); tone(1980, 0.14, 'square', 0.05, 0, 0.07); },
  splash: () => { noise(0.55, 0.4, 2200, 200); tone(300, 0.35, 'sine', 0.12, 90); },
  click: () => tone(620, 0.05, 'square', 0.04),
  buy: () => [523, 659, 784, 1047].forEach((n, k) => tone(n, 0.16, 'triangle', 0.13, 0, k * 0.07)),
  deny: () => tone(180, 0.18, 'sawtooth', 0.06, 120),
  lotus: () => [784, 988, 1175, 1568].forEach((n, k) => tone(n, 0.18, 'sine', 0.12, 0, k * 0.05)),
  warn: () => tone(880, 0.05, 'square', 0.03),
};
const buzz = (ms) => { if (!save.muted && navigator.vibrate) try { navigator.vibrate(ms); } catch { /* unsupported */ } };

/* ---------------- Game state ---------------- */
let state = 'menu'; // menu | play | dying | over
const frog = {
  row: 0, x: 0, z: 0, y: 0, pad: null, offset: 0,
  hopping: false, hopT: 0, queued: false,
  squash: 0, squashV: 0, deadT: 0, deathType: '',
};
let score = 0, combo = 0, runGems = 0, revived = false, shake = 0, time = 0, lastPhaseIdx = 0, warnT = 0, hopsThisRun = 0;
let camZ = 0, camX = 0;

function resetRun() {
  clearWorld();
  lastDir = 1; lastSpeed = 0;
  for (let i = 0; i <= ROWS_AHEAD; i++) makeRow(i);
  const r0 = rows.get(0);
  Object.assign(frog, { row: 0, x: 0, z: r0.z, y: 0, pad: r0.pads[0], offset: 0, hopping: false, hopT: 0, queued: false, squash: 0, squashV: 0, deadT: 0 });
  frogRoot.visible = true;
  frogRoot.rotation.set(0, 0, 0);
  score = 0; combo = 0; runGems = 0; revived = false; lastPhaseIdx = 0; hopsThisRun = 0;
  camZ = frog.z; camX = 0;
  updateHud(true);
}

/* ---------------- HUD ---------------- */
const elScore = $('score'), elCombo = $('combo'), elGems = $('gemCount');
function updateHud(silent) {
  elScore.textContent = score;
  if (!silent) { elScore.classList.remove('bump'); void elScore.offsetWidth; elScore.classList.add('bump'); }
  elGems.textContent = save.gems;
  if (combo >= 2) { elCombo.textContent = `PERFECT x${combo}`; elCombo.classList.add('show'); } else elCombo.classList.remove('show');
}
const tmpV = new THREE.Vector3();
function popText(text, cls = '', yOff = 1.4) {
  tmpV.set(frog.x, frog.y + yOff, frog.z).project(camera);
  const el = document.createElement('div');
  el.className = 'pop ' + cls;
  el.textContent = text;
  el.style.left = ((tmpV.x * 0.5 + 0.5) * window.innerWidth) + 'px';
  el.style.top = ((-tmpV.y * 0.5 + 0.5) * window.innerHeight) + 'px';
  document.body.appendChild(el);
  setTimeout(() => el.remove(), 950);
}
function banner(html) {
  const b = $('banner');
  b.innerHTML = html;
  b.classList.remove('show'); void b.offsetWidth; b.classList.add('show');
}

/* ---------------- Actions ---------------- */
function startGame() {
  if (state !== 'menu') return;
  state = 'play';
  save.plays++;
  persist();
  $('menu').classList.add('hide');
  $('hud').classList.add('show');
  if (save.plays <= 3) $('hint').classList.add('show');
  requestHop();
}

function requestHop() {
  if (state !== 'play') return;
  if (frog.hopping) { if (frog.hopT > 0.35) frog.queued = true; return; }
  frog.hopping = true;
  frog.hopT = 0;
  frog.pad = null;
  frog.fromZ = frog.z;
  frog.toZ = -(frog.row + 1) * ROW_GAP;
  frog.squashV = 6; // stretch on takeoff
  sfx.hop();
  $('hint').classList.remove('show');
}

function land() {
  frog.hopping = false;
  frog.z = frog.toZ;
  frog.y = 0;
  const target = rows.get(frog.row + 1);
  let best = null, bestD = Infinity;
  for (const p of target.pads) {
    const d = Math.abs(frog.x - p.x);
    const reach = p.isLog ? p.half + 0.1 : p.r * p.s + 0.12;
    if (d < reach && d < bestD) { best = p; bestD = d; }
  }
  if (!best) { die('splash'); return; }

  frog.row++;
  hopsThisRun++;
  frog.pad = best;
  frog.offset = frog.x - best.x;
  frog.squash = 0; frog.squashV = -7; // squash on landing
  best.bounce = 1;

  const reach = best.isLog ? best.half : best.r * best.s;
  const perfect = best.isLog ? bestD < 0.25 : bestD < Math.max(0.17, reach * 0.3);
  let gained = 1;
  if (perfect) {
    combo++;
    gained += Math.min(combo, 5);
    sfx.perfect(combo);
    popText(combo > 1 ? `PERFECT +${gained}` : 'PERFECT!', 'perfect');
    burst(frog.x, 0.3, frog.z, 10, PM.gold, 2.2, 0.08, 3);
    buzz(12);
  } else {
    combo = 0;
    if (bestD > reach - 0.05) { popText('Close!', 'close', 1.1); }
  }
  sfx.land();
  ripple(best.x, frog.z, best.isLog ? 1.4 : best.r * 1.3);
  burst(frog.x, 0.15, frog.z, 5, PM.water, 1.6, 0.07, 2);

  if (best.gem) {
    best.group.remove(best.gem); best.gem = null;
    save.gems++; runGems++;
    sfx.gem();
    popText('+1 💎', 'gem', 2.0);
    burst(frog.x, 0.8, frog.z, 10, PM.gem, 2.5, 0.09, 3);
  }
  if (best.lotus && !best.used) {
    best.used = true;
    save.gems += 3; runGems += 3; gained += 3;
    sfx.lotus();
    popText('LOTUS +3 💎', 'gem', 2.2);
    burst(frog.x, 0.4, frog.z, 18, PM.pink, 3, 0.1, 4);
  }

  score += gained;
  updateHud();

  // phase change banner
  const phaseIdx = Math.floor(frog.row / ROWS_PER_PHASE) % PHASES.length;
  if (phaseIdx !== lastPhaseIdx) {
    lastPhaseIdx = phaseIdx;
    const ph = PHASES[phaseIdx];
    banner(`${ph.icon} ${ph.name}<small>Row ${frog.row} · the river speeds up</small>`);
  }
  if (score > save.best && save.best > 0 && !frog.celebrated) {
    frog.celebrated = true;
    banner('🏆 New best!<small>keep going</small>');
  }

  // stream world forward
  while (highestRow < frog.row + ROWS_AHEAD) makeRow(highestRow + 1);
  for (const row of [...rows.values()]) if (row.i < frog.row - 6) disposeRow(row);

  if (frog.queued) { frog.queued = false; requestHop(); }
}

const REASONS = {
  splash: ['Splash!', 'You missed the pad'],
  sink: ['Glub glub…', 'Your pad sank — keep hopping!'],
  swept: ['Whoosh!', 'The current swept you away'],
};
function die(type) {
  if (state !== 'play') return;
  state = 'dying';
  frog.deathType = type;
  frog.deadT = 0;
  frog.pad = null;
  frog.hopping = false;
  combo = 0;
  shake = 0.5;
  sfx.splash();
  buzz([40, 30, 60]);
  burst(frog.x, 0.2, frog.z, 26, PM.splash, 3.5, 0.12, 6);
  burst(frog.x, 0.2, frog.z, 14, PM.water, 2.5, 0.1, 4);
  ripple(frog.x, frog.z, 1.4);
  $('hint').classList.remove('show');
  $('danger').style.opacity = 0;
}

function showGameOver() {
  state = 'over';
  // reward: 1 bonus gem per 10 points
  const bonus = Math.floor(score / 10);
  save.gems += bonus; runGems += bonus;
  const isBest = score > save.best;
  if (isBest) save.best = score;
  persist();
  frog.celebrated = false;
  const [title, reason] = REASONS[frog.deathType] || REASONS.splash;
  document.querySelector('#over h2').textContent = title;
  $('reason').textContent = reason;
  $('finalScore').textContent = score;
  $('newBest').style.display = isBest && score > 0 ? 'inline-block' : 'none';
  $('overBest').textContent = save.best;
  $('overGems').textContent = '+' + runGems;
  $('reviveCost').textContent = REVIVE_COST;
  const rb = $('reviveBtn');
  rb.style.display = revived || score < 5 ? 'none' : '';
  rb.disabled = save.gems < REVIVE_COST;
  const card = document.querySelector('#over .card');
  card.style.animation = 'none'; void card.offsetWidth; card.style.animation = '';
  $('over').classList.remove('hide');
  updateHud(true);
}

function revive() {
  if (state !== 'over' || revived || save.gems < REVIVE_COST) { sfx.deny(); return; }
  save.gems -= REVIVE_COST;
  // the bonus gems were granted assuming the run ended — take them back, they'll be re-granted at the real end
  const bonus = Math.floor(score / 10);
  save.gems -= bonus; runGems -= bonus;
  revived = true;
  persist();
  sfx.buy();
  const row = rows.get(frog.row);
  let best = row.pads[0];
  for (const p of row.pads) if (Math.abs(p.x) < Math.abs(best.x)) best = p;
  const shift = -best.x;
  for (const p of row.pads) { p.x += shift; p.sink = 0; }
  frog.pad = best; frog.offset = 0; frog.x = best.x; frog.z = row.z; frog.y = 0;
  frogRoot.visible = true; frogRoot.rotation.set(0, 0, 0);
  frog.squashV = 8;
  $('over').classList.add('hide');
  state = 'play';
  burst(frog.x, 0.5, frog.z, 20, PM.gold, 3, 0.1, 5);
  popText('Saved!', 'perfect');
  updateHud(true);
}

function toMenu() {
  $('over').classList.add('hide');
  $('hud').classList.remove('show');
  resetRun();
  state = 'menu';
  refreshMenu();
  $('menu').classList.remove('hide');
}
function retry() {
  $('over').classList.add('hide');
  resetRun();
  state = 'menu';
  $('menu').classList.add('hide');
  startGame();
}

function refreshMenu() {
  $('menuBest').textContent = save.best;
  $('menuGems').textContent = save.gems;
  $('menuMute').textContent = save.muted ? '🔇 Sound' : '🔊 Sound';
  $('muteBtn').textContent = save.muted ? '🔇' : '🔊';
}

/* ---------------- Shop ---------------- */
let shopReturn = 'menu';
function openShop(from) {
  shopReturn = from;
  renderShop();
  $('shop').classList.remove('hide');
  if (from === 'over') $('over').classList.add('hide');
}
function closeShop() {
  $('shop').classList.add('hide');
  if (shopReturn === 'over') $('over').classList.remove('hide');
  refreshMenu();
  updateHud(true);
}
function renderShop() {
  $('shopGems').textContent = save.gems;
  const grid = $('skinGrid');
  grid.innerHTML = '';
  for (const s of SKINS) {
    const owned = save.owned.includes(s.id);
    const el = document.createElement('button');
    el.className = 'skin' + (save.skin === s.id ? ' equipped' : '') + (owned ? '' : ' locked');
    const hex = (c) => '#' + c.toString(16).padStart(6, '0');
    el.innerHTML = `<div class="swatch" style="--c:${hex(s.body)};background:radial-gradient(circle at 50% 75%, ${hex(s.belly)} 0 34%, ${hex(s.body)} 36%)"></div>
      <div>${s.name}</div>
      <div class="price">${save.skin === s.id ? 'Equipped' : owned ? 'Owned' : `<span class="gem-ico"></span>${s.cost}`}</div>`;
    el.addEventListener('click', () => {
      if (owned) { save.skin = s.id; sfx.click(); }
      else if (save.gems >= s.cost) { save.gems -= s.cost; save.owned.push(s.id); save.skin = s.id; sfx.buy(); }
      else { sfx.deny(); el.classList.remove('shake'); void el.offsetWidth; el.classList.add('shake'); return; }
      persist();
      equipSkin(save.skin);
      frog.squashV = 8;
      renderShop();
    });
    grid.appendChild(el);
  }
}

/* ---------------- Input ---------------- */
canvas.addEventListener('pointerdown', (e) => {
  e.preventDefault();
  unlockAudio();
  if (state === 'play') requestHop();
  else if (state === 'menu' && $('shop').classList.contains('hide')) startGame();
});
window.addEventListener('keydown', (e) => {
  if (e.repeat) return;
  if (['Space', 'ArrowUp', 'KeyW', 'Enter'].includes(e.code)) {
    e.preventDefault();
    unlockAudio();
    if (state === 'play') requestHop();
    else if (state === 'menu' && $('shop').classList.contains('hide')) startGame();
    else if (state === 'over' && $('shop').classList.contains('hide')) retry();
  }
});
const onBtn = (id, fn) => $(id).addEventListener('click', (e) => { e.stopPropagation(); unlockAudio(); sfx.click(); fn(); });
onBtn('retryBtn', retry);
onBtn('homeBtn', toMenu);
onBtn('reviveBtn', revive);
onBtn('skinsBtn', () => openShop('menu'));
onBtn('overSkins', () => openShop('over'));
onBtn('shopClose', closeShop);
const toggleMute = () => { save.muted = !save.muted; persist(); refreshMenu(); };
onBtn('menuMute', toggleMute);
onBtn('muteBtn', toggleMute);
document.addEventListener('visibilitychange', () => { if (document.hidden && actx) actx.suspend(); else if (actx) actx.resume(); });
document.addEventListener('gesturestart', (e) => e.preventDefault());

/* ---------------- Palette blending ---------------- */
const cA = new THREE.Color(), cB = new THREE.Color();
function mixHex(a, b, t, out) { return out.copy(cA.set(a)).lerp(cB.set(b), t); }
const tmpC = new THREE.Color();
function applyPhase(rowPos) {
  const f = (rowPos / ROWS_PER_PHASE) % PHASES.length;
  const i = Math.floor(f);
  // hold each phase, blend during the last 30% into the next
  const t = smooth(0.7, 1, f - i);
  const a = PHASES[i], b = PHASES[(i + 1) % PHASES.length];
  mixHex(a.sky, b.sky, t, scene.background);
  scene.fog.color.copy(scene.background);
  mixHex(a.water, b.water, t, waterMat.color);
  mixHex(a.bank, b.bank, t, M.bank.color);
  M.bank2.color.copy(M.bank.color).offsetHSL(0.015, 0, -0.04);
  mixHex(a.leaf, b.leaf, t, M.leaf.color);
  M.leaf2.color.copy(M.leaf.color).offsetHSL(-0.02, 0.05, 0.05);
  mixHex(a.sun, b.sun, t, sun.color);
  sun.intensity = lerp(a.sunI, b.sunI, t);
  hemi.intensity = lerp(a.hemi, b.hemi, t);
  hemi.color.copy(scene.background).lerp(tmpC.set(0xffffff), 0.5);
  hemi.groundColor.copy(M.bank.color).multiplyScalar(0.6);
  const night = (i === 3 ? 1 - t : 0) + (i === 2 ? t : 0);
  return night;
}

/* ---------------- Main loop ---------------- */
let last = performance.now();
const danger = $('danger');

function update(dt) {
  time += dt;

  // pads drift
  for (const row of rows.values()) {
    for (const p of row.pads) {
      p.x += row.speed * dt;
      if (p.x > WRAP) p.x -= 2 * WRAP;
      else if (p.x < -WRAP) p.x += 2 * WRAP;
      p.s = Math.max(0.001, 1 - smooth(FADE_A, FADE_B, Math.abs(p.x)));
      p.bounce = Math.max(0, (p.bounce || 0) - dt * 4);
      const sinkY = p.sink * 0.22;
      const shakeAmt = p.sink > 0.6 ? (p.sink - 0.6) * 0.12 : 0;
      p.group.position.set(
        p.x + Math.sin(time * 50 + p.phase) * shakeAmt,
        0.08 + Math.sin(time * 2 + p.phase) * 0.03 - sinkY - Math.sin(p.bounce * Math.PI) * 0.07,
        row.z,
      );
      p.group.scale.setScalar(p.s);
      p.group.rotation.y = Math.sin(time * 0.6 + p.phase) * 0.15;
      if (p.material && p.sink > 0) p.material.color.copy(p.baseColor).lerp(waterMat.color, p.sink * 0.65);
      if (p.gem) { p.gem.rotation.y += dt * 2.5; p.gem.position.y = 0.65 + Math.sin(time * 3 + p.phase) * 0.08; }
    }
  }

  // frog
  if (state === 'play' || state === 'menu') {
    if (frog.hopping) {
      frog.hopT += dt / HOP_TIME;
      const t = Math.min(1, frog.hopT);
      frog.z = lerp(frog.fromZ, frog.toZ, t);
      frog.y = Math.sin(t * Math.PI) * HOP_HEIGHT;
      frogRoot.rotation.x = Math.sin(t * Math.PI * 2) * -0.25;
      if (frog.hopT >= 1) land();
    } else if (frog.pad) {
      const p = frog.pad;
      frog.x = p.x + frog.offset;
      frog.y = p.group.position.y - 0.08 + 0.06;
      frogRoot.rotation.x = 0;
      if (state === 'play' && frog.row > 0) {
        // the pad sinks the longer you stand on it
        const sinkTime = sinkTimeAt(frog.row) * (p.isLog ? 1.25 : 1) * (p.lotus ? 1.6 : 1);
        p.sink += dt / sinkTime;
        if (p.sink > 0.6) {
          warnT -= dt;
          if (warnT <= 0) { sfx.warn(); warnT = lerp(0.3, 0.08, (p.sink - 0.6) / 0.4); }
          if (Math.random() < dt * 10) burst(frog.x + rand(-0.3, 0.3), 0.1, frog.z + rand(-0.3, 0.3), 1, PM.splash, 0.3, 0.05, 1.5);
        }
        if (p.sink >= 1) die('sink');
        else if (Math.abs(frog.x) > DEATH_X) die('swept');
      }
    }
    // squash & stretch spring
    frog.squashV += (-frog.squash * 180 - frog.squashV * 12) * dt;
    frog.squash += frog.squashV * dt;
    const breathe = !frog.hopping ? Math.sin(time * 4) * 0.025 : 0;
    const sq = clamp(frog.squash * 0.06 + breathe, -0.35, 0.35);
    frogSquash.scale.set(1 - sq * 0.6, 1 + sq, 1 - sq * 0.6);
    // jittery when the pad is about to go under
    const nerves = frog.pad && frog.pad.sink > 0.6 ? (frog.pad.sink - 0.6) * 0.15 : 0;
    frogSquash.position.x = Math.sin(time * 60) * nerves;
  } else if (state === 'dying') {
    frog.deadT += dt;
    frog.y = lerp(frog.y, -1.2, dt * 4);
    frogRoot.rotation.z += dt * 6;
    if (frog.deadT > 0.4) frogRoot.visible = false;
    if (frog.deadT > 0.95) showGameOver();
  }

  frogRoot.position.set(frog.x, frog.y, frog.z);
  blob.visible = frogRoot.visible && state !== 'dying';
  blob.position.set(frog.x, 0.1, frog.z);
  blob.scale.setScalar(1 - Math.min(frog.y, 1.2) * 0.4);

  // edge danger vignette
  if (state === 'play' && frog.pad) danger.style.opacity = smooth(2.2, DEATH_X, Math.abs(frog.x)).toFixed(3);
  else if (state !== 'dying') danger.style.opacity = 0;

  // camera
  camZ = lerp(camZ, frog.z, Math.min(1, dt * 5));
  camX = lerp(camX, frog.x * 0.25, Math.min(1, dt * 3));
  shake = Math.max(0, shake - dt);
  const sh = shake * shake * 0.6;
  camera.position.set(camX + rand(-sh, sh), camDist * 0.8 + rand(-sh, sh), camZ + camDist * 0.6);
  camera.lookAt(camX, 0, camZ - 3.2);

  // light follows player
  sun.position.set(frog.x + 4, 12, camZ + 5);
  sun.target.position.set(frog.x, 0, camZ - 3);

  // water follows camera, snapped to its grid so the waves stay put
  water.position.set(0, 0, Math.round(camZ) - WATER_L / 2 + 16);
  updateWater(time);

  // palette by progress
  const night = applyPhase(Math.max(0, frog.row));
  ffMat.opacity = night * 0.9;
  for (const f of fireflies) {
    f.m.visible = night > 0.02;
    if (!f.m.visible) continue;
    f.m.position.set(
      f.side * (BANK_X + 0.2 + f.ox + Math.sin(time * 0.7 + f.ph) * 0.4),
      0.6 + Math.sin(time * 1.3 + f.ph) * 0.35,
      camZ + f.oz + Math.cos(time * 0.5 + f.ph) * 0.6,
    );
    ffMat.opacity = night * (0.6 + 0.4 * Math.sin(time * 5));
  }

  updateParticles(dt);
}

function frame(now) {
  const dt = Math.min(0.05, (now - last) / 1000);
  last = now;
  update(dt);
  renderer.render(scene, camera);
  requestAnimationFrame(frame);
}

resetRun();
refreshMenu();
requestAnimationFrame(frame);

// Test hook, only exposed with ?debug in the URL
if (new URLSearchParams(location.search).has('debug')) {
  window.__lily = { frog, rows, save, get state() { return state; }, get score() { return score; }, ROW_GAP, HOP_TIME };
}
