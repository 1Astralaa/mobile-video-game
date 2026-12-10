import * as THREE from 'three';

/* =========================================================================
   TONGUE SWING: a one-thumb low-poly swinging game
   Hold to shoot your tongue at a glowing flower and swing.
   Let go to fling yourself forward. Don't fall in the swamp.
   ========================================================================= */

const $ = (id) => document.getElementById(id);
const lerp = (a, b, t) => a + (b - a) * t;
const clamp = (v, a, b) => Math.max(a, Math.min(b, v));
const rand = (a, b) => a + Math.random() * (b - a);
const smooth = (a, b, x) => { const t = clamp((x - a) / (b - a), 0, 1); return t * t * (3 - 2 * t); };

/* ---------------- Save data ---------------- */
const SAVE_KEY = 'tongueswing.v1';
let stored = null;
try { stored = JSON.parse(localStorage.getItem(SAVE_KEY) || 'null'); } catch { stored = null; }
if (!stored) {
  // carry gems & skins over from the earlier Lily Leap build
  try {
    const old = JSON.parse(localStorage.getItem('lilyleap.v1') || 'null');
    if (old) stored = { gems: old.gems || 0, owned: old.owned || ['pip'], skin: old.skin || 'pip', muted: !!old.muted };
  } catch { /* ignore */ }
}
const save = Object.assign({ best: 0, bestDist: 0, gems: 0, owned: ['pip'], skin: 'pip', muted: false, plays: 0 }, stored || {});
const persist = () => { try { localStorage.setItem(SAVE_KEY, JSON.stringify(save)); } catch { /* private mode */ } };

/* ---------------- Tunables ---------------- */
const GRAV = 26;
const MAX_SPEED = 30;
const TONGUE_RANGE = 10.5;
const PUMP = 5;           // swing assist while hanging
const REEL = 1.3;         // tongue shortens while held → faster swing
const MIN_ROPE = 3.2;
const CANOPY_Y = 21.5;
const CEIL_Y = 19.2;
const METRES_PER_UNIT = 0.5;
const REVIVE_COST = 20;
const STEP = 1 / 120;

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
  { name: 'Misty Morning', icon: '🌿', sky: 0xbfe6cf, water: 0x3f8f7a, leaf: 0x3f9a4f, leaf2: 0x5bb85a, trunk: 0x7a5a3e, sun: 0xfff4dc, sunI: 2.2, hemi: 1.2 },
  { name: 'Golden Hour', icon: '🌇', sky: 0xffcf8f, water: 0x5f8a5a, leaf: 0x5f8f3a, leaf2: 0x8cb04a, trunk: 0x8a5a36, sun: 0xffc07a, sunI: 2.4, hemi: 1.05 },
  { name: 'Dusk', icon: '🌆', sky: 0xb889c4, water: 0x3d5a78, leaf: 0x3f6a52, leaf2: 0x5a8a5f, trunk: 0x5f4a52, sun: 0xffa0c0, sunI: 1.6, hemi: 0.9 },
  { name: 'Firefly Night', icon: '🌙', sky: 0x16223f, water: 0x1a3550, leaf: 0x1f4038, leaf2: 0x2f5a48, trunk: 0x3a3040, sun: 0xa6b8ff, sunI: 0.9, hemi: 0.6 },
];
const UNITS_PER_PHASE = 400; // 200 m

/* ---------------- Renderer / scene ---------------- */
const canvas = $('c');
const renderer = new THREE.WebGLRenderer({ canvas, antialias: true, powerPreference: 'high-performance' });
renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, 2));
renderer.shadowMap.enabled = true;
renderer.shadowMap.type = THREE.PCFSoftShadowMap;

const scene = new THREE.Scene();
scene.background = new THREE.Color(PHASES[0].sky);
scene.fog = new THREE.Fog(PHASES[0].sky, 26, 80);

const camera = new THREE.PerspectiveCamera(50, 1, 0.1, 160);
let camDist = 26;
const hemi = new THREE.HemisphereLight(0xffffff, 0x446644, 1.2);
scene.add(hemi);
const sun = new THREE.DirectionalLight(0xffffff, 2.2);
sun.castShadow = true;
sun.shadow.mapSize.set(1024, 1024);
Object.assign(sun.shadow.camera, { left: -16, right: 16, top: 16, bottom: -16, near: 1, far: 60 });
sun.shadow.bias = -0.0015;
scene.add(sun, sun.target);

function resize() {
  const w = window.innerWidth, h = window.innerHeight;
  renderer.setSize(w, h, false);
  camera.aspect = w / h;
  const k = 2 * Math.tan(THREE.MathUtils.degToRad(25));
  // show at least 12 units across and 21 units tall, whatever the screen
  camDist = Math.max(12 / (k * camera.aspect), 21 / k);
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
  cyl6: new THREE.CylinderGeometry(1, 1.15, 1, 6),
  dodec: new THREE.DodecahedronGeometry(1, 0),
  octa: new THREE.OctahedronGeometry(1, 0),
  tetra: new THREE.TetrahedronGeometry(1, 0),
  pad: new THREE.CylinderGeometry(1, 1, 0.14, 12, 1, false, 0.35, Math.PI * 2 - 0.7),
  vine: new THREE.CylinderGeometry(0.06, 0.06, 1, 5).translate(0, -0.5, 0), // hangs down from its origin
  tongue: new THREE.CylinderGeometry(0.09, 0.07, 1, 6).translate(0, 0.5, 0).rotateZ(-Math.PI / 2), // points +x
  ring: new THREE.TorusGeometry(1, 0.06, 5, 20),
  flag: (() => { const g = new THREE.BufferGeometry(); g.setAttribute('position', new THREE.Float32BufferAttribute([0, 0, 0, 1.4, -0.45, 0, 0, -0.9, 0], 3)); g.computeVertexNormals(); return g; })(),
};
const mat = (color, o = {}) => new THREE.MeshStandardMaterial({ color, flatShading: true, roughness: 0.85, metalness: 0, ...o });
const M = {
  leaf: mat(PHASES[0].leaf), leaf2: mat(PHASES[0].leaf2), trunk: mat(PHASES[0].trunk),
  vine: mat(0x4f7a2f), rock: mat(0x7d8a80), reed: mat(0x5f8a3a),
  bulb: mat(0xffd84d, { emissive: 0xffa020, emissiveIntensity: 0.7 }),
  bulbPetal: mat(0xff7fb0, { emissive: 0x802040, emissiveIntensity: 0.35 }),
  pad: mat(0x6fd05a), padFlower: mat(0xff8fc0, { emissive: 0x803050, emissiveIntensity: 0.3 }),
  thorn: mat(0x7a2a2a), spike: mat(0xe8d8c0),
  fly: mat(0xfff27a, { emissive: 0xffe040, emissiveIntensity: 1.2 }),
  gold: mat(0xffc533, { emissive: 0xff9900, emissiveIntensity: 0.8, metalness: 0.3, roughness: 0.4 }),
  wing: new THREE.MeshBasicMaterial({ color: 0xffffff, transparent: true, opacity: 0.7, side: THREE.DoubleSide }),
  tongue: mat(0xff5d8f, { roughness: 0.5 }),
  ring: new THREE.MeshBasicMaterial({ color: 0xffffff, transparent: true, opacity: 0.85 }),
  pole: mat(0xe8e0d0), flag: mat(0xff4d5e, { side: THREE.DoubleSide }),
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
const WATER_W = 90, WATER_D = 80;
const waterGeo = new THREE.PlaneGeometry(WATER_W, WATER_D, 60, 40).rotateX(-Math.PI / 2).toNonIndexed();
const waterBase = waterGeo.attributes.position.array.slice();
const waterMat = new THREE.MeshStandardMaterial({ color: PHASES[0].water, flatShading: true, roughness: 0.3, metalness: 0.1 });
const water = new THREE.Mesh(waterGeo, waterMat);
water.receiveShadow = true;
scene.add(water);
const WATER_STEP = WATER_W / 60;
function updateWater(t) {
  const p = waterGeo.attributes.position.array;
  const ox = water.position.x;
  for (let i = 0; i < p.length; i += 3) {
    const x = waterBase[i] + ox, z = waterBase[i + 2];
    p[i + 1] = Math.sin(x * 0.7 + t * 1.3) * 0.12 + Math.cos(z * 0.9 + t * 1.1 + x * 0.2) * 0.1;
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
    const leaf = mesh(G.pad, mat(0x3f9e3a), 0.36, 0.5, 0.36, 0, 0.8, -0.12);
    leaf.rotation.set(0.15, 0.8, 0.1);
    g.add(leaf, mesh(G.cyl, mat(0x6b8a2a), 0.015, 0.12, 0.015, 0, 0.88, -0.12));
  }
  return g;
}

const FROG_SCALE = 1.9;
const frogRoot = new THREE.Group();   // position + pitch (rotation.z)
const frogSquash = new THREE.Group(); // squash & stretch
const frogFace = new THREE.Group();   // turns the model to face +x
frogFace.rotation.y = -Math.PI / 2;
frogFace.scale.setScalar(FROG_SCALE);
frogRoot.add(frogSquash);
frogSquash.add(frogFace);
frogSquash.position.y = -0.45 * FROG_SCALE; // pivot around the body centre
scene.add(frogRoot);
let frogModel = null;
function equipSkin(id) {
  const skin = SKINS.find((s) => s.id === id) || SKINS[0];
  if (frogModel) { frogFace.remove(frogModel); frogModel.traverse((o) => { if (o.material) o.material.dispose(); }); }
  frogModel = buildFrog(skin);
  frogFace.add(frogModel);
}
equipSkin(save.skin);

const tongue = new THREE.Mesh(G.tongue, M.tongue);
tongue.visible = false;
scene.add(tongue);
const tongueTip = mesh(G.ico0, M.tongue, 0.18, 0.18, 0.18);
tongue.add(tongueTip);

const targetRing = new THREE.Mesh(G.ring, M.ring);
targetRing.visible = false;
scene.add(targetRing);

/* ---------------- World ---------------- */
let anchors = [], pads = [], flies = [], thorns = [];
const worldGroup = new THREE.Group();
scene.add(worldGroup);
let genX = 0, lastAnchorY = 12;

function vineTo(x, yBottom, z = 0) {
  const len = CANOPY_Y + 1 - yBottom;
  const v = mesh(G.vine, M.vine, 1, len, 1, x, CANOPY_Y + 1, z, false);
  v.rotation.z = rand(-0.03, 0.03);
  return v;
}

function addAnchor(x, y) {
  const g = new THREE.Group();
  g.position.set(x, y, 0);
  g.add(mesh(G.ico0, M.bulb, 0.42, 0.42, 0.42, 0, 0, 0));
  for (let i = 0; i < 5; i++) {
    const a = (i / 5) * Math.PI * 2;
    const p = mesh(G.cone, M.bulbPetal, 0.18, 0.5, 0.18, Math.cos(a) * 0.3, 0.2, Math.sin(a) * 0.3, false);
    p.rotation.set(Math.sin(a) * 0.9, 0, -Math.cos(a) * 0.9);
    g.add(p);
  }
  const v = vineTo(x, y + 0.3);
  worldGroup.add(g, v);
  anchors.push({ x, y, g, v, phase: rand(0, 6) });
}

function addPad(x) {
  const r = rand(1.2, 1.5);
  const g = new THREE.Group();
  g.position.set(x, 0.12, 0);
  const leaf = mesh(G.pad, M.pad, r, 1, r, 0, 0, 0);
  leaf.rotation.y = rand(0, 6);
  g.add(leaf);
  for (let i = 0; i < 6; i++) {
    const a = (i / 6) * Math.PI * 2;
    const p = mesh(G.cone, M.padFlower, 0.13, 0.35, 0.13, Math.cos(a) * 0.14, 0.22, Math.sin(a) * 0.14, false);
    p.rotation.set(Math.sin(a) * 0.6, 0, -Math.cos(a) * 0.6);
    g.add(p);
  }
  worldGroup.add(g);
  pads.push({ x, r, g, used: false, squish: 0, sink: 0 });
}

function addFly(x, y, golden) {
  const g = new THREE.Group();
  g.position.set(x, y, 0);
  g.add(mesh(golden ? G.octa : G.ico0, golden ? M.gold : M.fly, golden ? 0.3 : 0.2, golden ? 0.22 : 0.2, golden ? 0.22 : 0.2, 0, 0, 0, false));
  const w1 = mesh(G.box, M.wing, 0.05, 0.35, 0.2, -0.05, 0.2, 0.12, false);
  const w2 = mesh(G.box, M.wing, 0.05, 0.35, 0.2, -0.05, 0.2, -0.12, false);
  g.add(w1, w2);
  worldGroup.add(g);
  flies.push({ x, y, g, w1, w2, golden, phase: rand(0, 6), taken: false });
}

function addThorn(x, y) {
  const g = new THREE.Group();
  g.position.set(x, y, 0);
  g.add(mesh(G.dodec, M.thorn, 0.65, 0.65, 0.65, 0, 0, 0));
  const dirs = [[1, 0, 0], [-1, 0, 0], [0, 1, 0], [0, -1, 0], [0, 0, 1], [0, 0, -1], [0.7, 0.7, 0], [-0.7, 0.7, 0], [0.7, -0.7, 0], [-0.7, -0.7, 0]];
  for (const [dx, dy, dz] of dirs) {
    const s = mesh(G.cone, M.spike, 0.12, 0.45, 0.12, dx * 0.7, dy * 0.7, dz * 0.7, false);
    s.lookAt(dx * 2, dy * 2, dz * 2);
    s.rotateX(Math.PI / 2);
    g.add(s);
  }
  const v = vineTo(x, y + 0.6);
  worldGroup.add(g, v);
  thorns.push({ x, y, g, v, phase: rand(0, 6), baseY: y });
}

function genUntil(limit) {
  while (genX < limit) {
    const t = clamp(genX / 1600, 0, 1);
    const gap = genX === 0 ? 4 : rand(lerp(4.5, 6.2, t), lerp(6.5, 9.5, t));
    const nx = genX + gap;
    const ny = genX === 0 ? 11 : clamp(lastAnchorY + rand(-3, 3), lerp(10.5, 9.5, t), 17);
    addAnchor(nx, ny);
    if (genX > 0) {
      if (Math.random() < lerp(0.4, 0.1, t)) addPad(genX + gap * rand(0.35, 0.75));
      if (Math.random() < 0.6) addFly(genX + gap * rand(0.3, 0.7), rand(5, 15), Math.random() < 0.05);
      if (genX > 70 && Math.random() < lerp(0.15, 0.45, t)) {
        const low = Math.random() < 0.65;
        addThorn(genX + gap * rand(0.4, 0.6), low ? rand(2.5, 6.5) : rand(Math.min(ny, lastAnchorY) - 1.5, 17.5));
      }
    }
    genX = nx;
    lastAnchorY = ny;
  }
}

function pruneBehind(x) {
  const keep = (arr, extra) => arr.filter((o) => {
    if (o.x > x) return true;
    worldGroup.remove(o.g); if (o.v) worldGroup.remove(o.v); if (extra) extra(o);
    return false;
  });
  anchors = keep(anchors); pads = keep(pads); flies = keep(flies); thorns = keep(thorns);
}

function clearWorld() {
  for (const o of [...anchors, ...pads, ...flies, ...thorns]) { worldGroup.remove(o.g); if (o.v) worldGroup.remove(o.v); }
  anchors = []; pads = []; flies = []; thorns = [];
  genX = 0; lastAnchorY = 12;
}

/* Scenery chunks (pure decoration, streamed with the camera) */
const CHUNK = 6;
const chunks = new Map();
function makeChunk(ci) {
  const g = new THREE.Group();
  const x0 = ci * CHUNK;
  // canopy ceiling
  for (let k = 0; k < 3; k++) {
    const s = rand(2.2, 3.8);
    const c = mesh(G.ico0, Math.random() < 0.5 ? M.leaf : M.leaf2, s * 1.2, s * 0.8, s, x0 + rand(0, CHUNK), CANOPY_Y + rand(0.5, 2.5), rand(-10, 1.5), false);
    c.rotation.set(rand(0, 3), rand(0, 3), 0);
    g.add(c);
  }
  // big background trunks
  if (Math.random() < 0.55) {
    const r = rand(0.7, 1.5), z = rand(-7, -22), x = x0 + rand(0, CHUNK);
    g.add(mesh(G.cyl6, M.trunk, r, 26, r, x, 11, z, false));
    g.add(mesh(G.cone, M.trunk, r * 2.2, 1.5, r * 2.2, x, 0.5, z, false)); // roots
  }
  // background hanging vines
  for (let k = 0; k < 2; k++) {
    if (Math.random() < 0.6) g.add(vineTo(x0 + rand(0, CHUNK), rand(7, 17), rand(-3, -9)));
  }
  // mossy rocks & stumps out in the water
  if (Math.random() < 0.45) {
    const s = rand(0.6, 1.4);
    const r = mesh(G.dodec, M.rock, s * 1.3, s, s, x0 + rand(0, CHUNK), 0, rand(-3, -10), false);
    r.rotation.set(rand(0, 3), rand(0, 3), 0);
    g.add(r, mesh(G.ico0, M.leaf2, s * 0.9, s * 0.35, s * 0.8, r.position.x, s * 0.75, r.position.z, false));
  }
  // decorative lily pads (dark, far back so they never read as bounce pads)
  if (Math.random() < 0.5) {
    const dp = mesh(G.pad, M.leaf, rand(0.6, 1), 1, rand(0.6, 1), x0 + rand(0, CHUNK), 0.1, rand(-4, -12), false);
    dp.rotation.y = rand(0, 6);
    g.add(dp);
  }
  // foreground reeds
  if (Math.random() < 0.7) {
    const bx = x0 + rand(0, CHUNK), bz = rand(2.5, 5);
    for (let k = 0; k < 4; k++) {
      const reed = mesh(G.cone, M.reed, 0.08, rand(1.4, 2.6), 0.08, bx + rand(-0.4, 0.4), 0.8, bz + rand(-0.3, 0.3), false);
      reed.rotation.z = rand(-0.25, 0.25);
      g.add(reed);
    }
  }
  scene.add(g);
  chunks.set(ci, g);
}
function updateChunks(cx) {
  const a = Math.floor((cx - 40) / CHUNK), b = Math.floor((cx + 50) / CHUNK);
  for (let i = a; i <= b; i++) if (!chunks.has(i)) makeChunk(i);
  for (const [i, g] of chunks) if (i < a - 1 || i > b + 1) { scene.remove(g); chunks.delete(i); }
}

/* Best-distance flag */
const bestFlag = new THREE.Group();
bestFlag.add(mesh(G.cyl, M.pole, 0.07, 4, 0.07, 0, 2, 0), mesh(G.flag, M.flag, 1, 1, 1, 0.05, 4, 0, false));
scene.add(bestFlag);

/* ---------------- Particles ---------------- */
const PM = {
  splash: new THREE.MeshBasicMaterial({ color: 0xe8fbff }),
  water: new THREE.MeshBasicMaterial({ color: 0x7fd6c0 }),
  gem: new THREE.MeshBasicMaterial({ color: 0xfff27a }),
  gold: new THREE.MeshBasicMaterial({ color: 0xffd34d }),
  leaf: new THREE.MeshBasicMaterial({ color: 0x7ed957 }),
  pink: new THREE.MeshBasicMaterial({ color: 0xffa6c9 }),
  red: new THREE.MeshBasicMaterial({ color: 0xc23a3a }),
};
const particles = [];
for (let i = 0; i < 110; i++) {
  const m = new THREE.Mesh(G.tetra, PM.splash);
  m.visible = false;
  scene.add(m);
  particles.push({ m, vx: 0, vy: 0, vz: 0, life: 0, max: 1, size: 0.1, spin: 0 });
}
let pIdx = 0;
function burst(x, y, z, count, material, speed = 3, size = 0.12, up = 4) {
  for (let i = 0; i < count; i++) {
    const p = particles[pIdx = (pIdx + 1) % particles.length];
    p.m.material = material;
    p.m.position.set(x, y, z);
    const a = rand(0, Math.PI * 2), s = rand(0.3, 1) * speed;
    p.vx = Math.cos(a) * s; p.vz = Math.sin(a) * s * 0.6; p.vy = rand(0.3, 1) * up;
    p.life = p.max = rand(0.45, 0.9);
    p.size = size * rand(0.7, 1.3);
    p.spin = rand(-10, 10);
    p.m.visible = true;
  }
}
function trailPuff(x, y) {
  const p = particles[pIdx = (pIdx + 1) % particles.length];
  p.m.material = PM.splash;
  p.m.position.set(x + rand(-0.2, 0.2), y + rand(-0.2, 0.2), rand(-0.2, 0.2));
  p.vx = rand(-0.5, 0.5); p.vy = rand(0, 0.8); p.vz = 0;
  p.life = p.max = 0.35; p.size = 0.09; p.spin = 5; p.m.visible = true;
  p.noGrav = true;
}
function updateParticles(dt) {
  for (const p of particles) {
    if (p.life <= 0) continue;
    p.life -= dt;
    if (p.life <= 0) { p.m.visible = false; p.noGrav = false; continue; }
    if (!p.noGrav) p.vy -= 14 * dt;
    p.m.position.x += p.vx * dt; p.m.position.y += p.vy * dt; p.m.position.z += p.vz * dt;
    p.m.rotation.x += p.spin * dt; p.m.rotation.y += p.spin * dt;
    p.m.scale.setScalar(p.size * (p.life / p.max));
  }
}

/* Ambient fireflies */
const ambient = [];
const ambMat = new THREE.MeshBasicMaterial({ color: 0xfff49a, transparent: true, opacity: 0.5 });
for (let i = 0; i < 30; i++) {
  const m = new THREE.Mesh(G.octa, ambMat);
  m.scale.setScalar(0.07);
  scene.add(m);
  ambient.push({ m, ox: rand(-20, 30), oy: rand(1, 18), oz: rand(-8, 3), ph: rand(0, 6) });
}

/* ---------------- Audio (synthesized) ---------------- */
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
  thwip: () => { tone(1100, 0.09, 'triangle', 0.12, 380); noise(0.06, 0.05, 4000, 1500); },
  miss: () => tone(500, 0.12, 'triangle', 0.08, 200),
  whoosh: () => noise(0.25, 0.12, 600, 2400),
  perfect: (c) => { const n = PENTA[Math.min(c - 1, PENTA.length - 1)]; tone(n, 0.2, 'triangle', 0.17); tone(n * 1.5, 0.22, 'sine', 0.07, 0, 0.05); },
  gulp: () => { tone(320, 0.07, 'sine', 0.2, 160); tone(1400, 0.08, 'square', 0.04, 0, 0.05); },
  golden: () => [784, 988, 1175, 1568].forEach((n, k) => tone(n, 0.18, 'sine', 0.12, 0, k * 0.05)),
  boing: () => tone(180, 0.3, 'sine', 0.25, 620),
  splash: () => { noise(0.6, 0.4, 2200, 200); tone(300, 0.35, 'sine', 0.12, 90); },
  ouch: () => { tone(200, 0.25, 'sawtooth', 0.12, 70); noise(0.2, 0.2, 900, 200); },
  click: () => tone(620, 0.05, 'square', 0.04),
  buy: () => [523, 659, 784, 1047].forEach((n, k) => tone(n, 0.16, 'triangle', 0.13, 0, k * 0.07)),
  deny: () => tone(180, 0.18, 'sawtooth', 0.06, 120),
  best: () => [659, 784, 1047, 1319].forEach((n, k) => tone(n, 0.2, 'triangle', 0.12, 0, k * 0.08)),
};
const buzz = (ms) => { if (!save.muted && navigator.vibrate) try { navigator.vibrate(ms); } catch { /* unsupported */ } };

/* ---------------- Game state ---------------- */
let state = 'menu'; // menu | play | dying | over
const frog = {
  x: 0, y: 0.25, vx: 0, vy: 0,
  anchor: null, rope: 0, lastAnchor: null, lastReleaseT: -1,
  airT: 0, onGround: true, dip: false,
  squash: 0, squashV: 0, deadT: 0, deathType: '', tongueT: 0,
};
let holding = false;
let score = 0, bonus = 0, combo = 0, runGems = 0, revived = false, shake = 0, time = 0, lastPhaseIdx = 0, passedBest = false;
let camX = 0, camY = 9;
let startPad = null;

function resetRun() {
  clearWorld();
  genUntil(80);
  // start on a stump-pad at x=0
  addPad(0);
  startPad = pads[pads.length - 1];
  startPad.used = true;
  Object.assign(frog, {
    x: 0, y: 0.3, vx: 0, vy: 0, anchor: null, rope: 0, lastAnchor: null, lastReleaseT: -1,
    airT: 0, onGround: true, dip: false, squash: 0, squashV: 0, deadT: 0, tongueT: 0, maxX: 0,
  });
  frogRoot.visible = true;
  frogRoot.rotation.set(0, 0, 0);
  score = 0; bonus = 0; combo = 0; runGems = 0; revived = false; lastPhaseIdx = 0; passedBest = false;
  camX = 0.6; camY = 3.5;
  bestFlag.visible = save.bestDist > 0;
  bestFlag.position.set(save.bestDist / METRES_PER_UNIT, 0, -0.6);
  updateHud(true);
}

/* ---------------- HUD ---------------- */
const elScore = $('score'), elCombo = $('combo'), elGems = $('gemCount');
let shownScore = -1;
function updateHud(force) {
  if (score !== shownScore || force) { elScore.textContent = score; shownScore = score; }
  elGems.textContent = save.gems;
  if (combo >= 2) { elCombo.textContent = `FLING COMBO x${combo}`; elCombo.classList.add('show'); } else elCombo.classList.remove('show');
}
const bumpScore = () => { elScore.classList.remove('bump'); void elScore.offsetWidth; elScore.classList.add('bump'); };
const tmpV = new THREE.Vector3();
function popText(text, cls = '', yOff = 2.2) {
  tmpV.set(frog.x, frog.y + yOff, 0).project(camera);
  const el = document.createElement('div');
  el.className = 'pop ' + cls;
  el.textContent = text;
  el.style.left = clamp((tmpV.x * 0.5 + 0.5) * window.innerWidth, 80, window.innerWidth - 80) + 'px';
  el.style.top = clamp((-tmpV.y * 0.5 + 0.5) * window.innerHeight, 120, window.innerHeight - 80) + 'px';
  document.body.appendChild(el);
  setTimeout(() => el.remove(), 950);
}
function banner(html) {
  const b = $('banner');
  b.innerHTML = html;
  b.classList.remove('show'); void b.offsetWidth; b.classList.add('show');
}

/* ---------------- Core mechanics ---------------- */
function findTarget() {
  let best = null, bestD = Infinity;
  for (const a of anchors) {
    if (a === frog.lastAnchor && time - frog.lastReleaseT < 0.35) continue;
    if (a.x < frog.x + 0.3 || a.y < frog.y + 1) continue;
    const d = Math.hypot(a.x - frog.x, a.y - frog.y);
    if (d < TONGUE_RANGE && d < bestD) { best = a; bestD = d; }
  }
  return best;
}

function attach(a) {
  frog.anchor = a;
  frog.rope = Math.max(MIN_ROPE, Math.hypot(a.x - frog.x, a.y - frog.y));
  frog.tongueT = 0;
  frog.onGround = false;
  sfx.thwip();
  if (frog.airT > 1.3 && state === 'play') {
    const b = 5;
    bonus += b;
    popText(`BIG AIR +${b}`, 'perfect');
  }
  frog.airT = 0;
  $('hint').classList.remove('show');
}

function release() {
  const a = frog.anchor;
  if (!a) return;
  frog.anchor = null;
  frog.lastAnchor = a;
  frog.lastReleaseT = time;
  frog.airT = 0;
  const speed = Math.hypot(frog.vx, frog.vy);
  const ang = Math.atan2(frog.vy, frog.vx) * 180 / Math.PI;
  if (frog.vx > 0 && ang > 22 && ang < 68 && speed > 9) {
    combo++;
    const k = Math.min(1.14, MAX_SPEED / speed);
    frog.vx *= k; frog.vy *= k;
    const b = Math.min(combo, 6) * 2;
    bonus += b;
    sfx.perfect(combo);
    popText(combo > 1 ? `PERFECT FLING +${b}` : `PERFECT FLING +${b}`, 'perfect');
    burst(frog.x, frog.y, 0, 12, PM.gold, 3, 0.12, 3);
    buzz(12);
    frog.squashV = 8;
  } else {
    if (combo > 0 && (frog.vx <= 0 || ang < 0)) combo = 0;
    sfx.whoosh();
  }
  updateHud();
}

function die(type) {
  if (state !== 'play') return;
  state = 'dying';
  frog.deathType = type;
  frog.deadT = 0;
  frog.anchor = null;
  combo = 0;
  shake = 0.5;
  holding = false;
  buzz([40, 30, 60]);
  if (type === 'thorn') {
    sfx.ouch();
    burst(frog.x, frog.y, 0, 20, PM.red, 4, 0.13, 5);
    frog.vx = -4; frog.vy = 8;
  } else {
    sfx.splash();
    burst(frog.x, 0.2, 0, 28, PM.splash, 3.5, 0.14, 7);
    burst(frog.x, 0.2, 0, 14, PM.water, 2.5, 0.12, 5);
  }
  $('hint').classList.remove('show');
}

function physicsStep(dt) {
  if (frog.onGround) return;
  // gravity
  frog.vy -= GRAV * dt;
  const a = frog.anchor;
  if (a) {
    // swing assist: push along the current swing direction when below the anchor
    const dx = frog.x - a.x, dy = frog.y - a.y;
    const len = Math.hypot(dx, dy) || 1;
    const tx = -dy / len, ty = dx / len; // tangent
    const vt = frog.vx * tx + frog.vy * ty;
    if (dy < 0) { const s = Math.sign(vt) || 1; frog.vx += tx * s * PUMP * dt; frog.vy += ty * s * PUMP * dt; }
    frog.rope = Math.max(MIN_ROPE, frog.rope - REEL * dt);
  } else {
    frog.vx *= 1 - 0.05 * dt;
  }
  const sp = Math.hypot(frog.vx, frog.vy);
  if (sp > MAX_SPEED) { frog.vx *= MAX_SPEED / sp; frog.vy *= MAX_SPEED / sp; }
  frog.x += frog.vx * dt;
  frog.y += frog.vy * dt;
  if (a) {
    // rope constraint (a rope, not a rod: it only pulls)
    const dx = frog.x - a.x, dy = frog.y - a.y;
    const len = Math.hypot(dx, dy);
    if (len > frog.rope) {
      const nx = dx / len, ny = dy / len;
      frog.x = a.x + nx * frog.rope;
      frog.y = a.y + ny * frog.rope;
      const vr = frog.vx * nx + frog.vy * ny;
      if (vr > 0) { frog.vx -= vr * nx; frog.vy -= vr * ny; }
    }
  }
  if (frog.y > CEIL_Y) { frog.y = CEIL_Y; if (frog.vy > 0) frog.vy = -frog.vy * 0.2; }

  // bounce pads
  if (frog.vy < 0 && frog.y < 0.55) {
    for (const p of pads) {
      if (p.used || Math.abs(frog.x - p.x) > p.r + 0.45) continue;
      p.used = true; p.squish = 1;
      frog.y = 0.55;
      frog.vy = clamp(Math.abs(frog.vy) * 0.8, 13, 17);
      frog.vx = Math.max(frog.vx, 6);
      frog.squashV = -9;
      sfx.boing();
      buzz(15);
      burst(p.x, 0.3, 0, 12, PM.pink, 3, 0.12, 4);
      popText('BOING!', '', 1.6);
      break;
    }
  }
  if (frog.y < 0.05) { frog.y = 0.05; die('splash'); return; }

  // close calls
  if (frog.y < 1.6) frog.dip = true;
  else if (frog.dip && frog.y > 4) { frog.dip = false; popText('Close call!', 'close'); bonus += 2; }

  // flies
  for (const f of flies) {
    if (f.taken) continue;
    if (Math.hypot(f.g.position.x - frog.x, f.g.position.y - frog.y) < 1.15) {
      f.taken = true;
      f.g.visible = false;
      const n = f.golden ? 5 : 1;
      save.gems += n; runGems += n;
      if (f.golden) { sfx.golden(); popText('GOLDEN FLY +5 💎', 'gem'); bonus += 10; } else { sfx.gulp(); popText('+1 💎', 'gem', 1.8); }
      burst(f.g.position.x, f.g.position.y, 0, f.golden ? 18 : 8, f.golden ? PM.gold : PM.gem, 2.5, 0.1, 3);
      updateHud();
    }
  }
  // thorns
  for (const t of thorns) {
    if (Math.hypot(t.g.position.x - frog.x, t.g.position.y - frog.y) < 1.25) { die('thorn'); return; }
  }
}

/* ---------------- Flow ---------------- */
function startGame() {
  if (state !== 'menu') return;
  state = 'play';
  save.plays++;
  persist();
  $('menu').classList.add('hide');
  $('hud').classList.add('show');
  if (save.plays <= 3) $('hint').classList.add('show');
  // leap off the starting pad
  frog.onGround = false;
  frog.vx = 6.5; frog.vy = 12;
  frog.squashV = 9;
  sfx.boing();
}

const REASONS = {
  splash: ['Splash!', 'You fell in the swamp'],
  thorn: ['Ouch!', 'Thorn balls are prickly'],
};
function showGameOver() {
  state = 'over';
  const bonusGems = Math.floor(score / 25);
  save.gems += bonusGems; runGems += bonusGems;
  const metres = Math.floor(frog.maxX * METRES_PER_UNIT);
  if (metres > save.bestDist) save.bestDist = metres;
  const isBest = score > save.best;
  if (isBest) save.best = score;
  persist();
  const [title, reason] = REASONS[frog.deathType] || REASONS.splash;
  document.querySelector('#over h2').textContent = title;
  $('reason').textContent = reason;
  $('finalScore').textContent = score;
  $('newBest').style.display = isBest && score > 0 ? 'inline-block' : 'none';
  $('overBest').textContent = save.best;
  $('overGems').textContent = '+' + runGems;
  $('reviveCost').textContent = REVIVE_COST;
  const rb = $('reviveBtn');
  rb.style.display = revived || score < 15 ? 'none' : '';
  rb.disabled = save.gems < REVIVE_COST;
  const card = document.querySelector('#over .card');
  card.style.animation = 'none'; void card.offsetWidth; card.style.animation = '';
  $('over').classList.remove('hide');
  updateHud(true);
}

function revive() {
  if (state !== 'over' || revived || save.gems < REVIVE_COST) { sfx.deny(); return; }
  save.gems -= REVIVE_COST;
  const bonusGems = Math.floor(score / 25);
  save.gems -= bonusGems; runGems -= bonusGems;
  revived = true;
  persist();
  sfx.buy();
  // clear nearby thorns and drop the frog onto a fresh bounce pad
  for (const t of thorns) if (Math.abs(t.x - frog.x) < 10) { worldGroup.remove(t.g); worldGroup.remove(t.v); t.x = -1e9; }
  thorns = thorns.filter((t) => t.x > -1e8);
  const px = frog.x + 1;
  addPad(px);
  Object.assign(frog, { x: px, y: 7, vx: 3, vy: 0, anchor: null, onGround: false, dip: false, airT: 0 });
  frogRoot.visible = true; frogRoot.rotation.set(0, 0, 0);
  $('over').classList.add('hide');
  state = 'play';
  burst(frog.x, frog.y, 0, 20, PM.gold, 3, 0.12, 5);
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
  const hex = (c) => '#' + c.toString(16).padStart(6, '0');
  for (const s of SKINS) {
    const owned = save.owned.includes(s.id);
    const el = document.createElement('button');
    el.className = 'skin' + (save.skin === s.id ? ' equipped' : '') + (owned ? '' : ' locked');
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

/* ---------------- Input: hold to grab, release to fling ---------------- */
function press() {
  unlockAudio();
  if (state === 'menu') { if ($('shop').classList.contains('hide')) { startGame(); holding = true; } return; }
  if (state !== 'play') return;
  holding = true;
  if (!frog.anchor && !findTarget()) { sfx.miss(); frog.tongueT = -1; } // flick at nothing
}
function unpress() {
  if (!holding) return;
  holding = false;
  if (state === 'play') release();
}
canvas.addEventListener('pointerdown', (e) => { e.preventDefault(); press(); });
window.addEventListener('pointerup', unpress);
window.addEventListener('pointercancel', unpress);
window.addEventListener('blur', unpress);
window.addEventListener('keydown', (e) => {
  if (e.repeat) return;
  if (['Space', 'ArrowUp', 'KeyW', 'Enter'].includes(e.code)) {
    e.preventDefault();
    if (state === 'over' && $('shop').classList.contains('hide')) { retry(); return; }
    press();
  }
});
window.addEventListener('keyup', (e) => { if (['Space', 'ArrowUp', 'KeyW', 'Enter'].includes(e.code)) unpress(); });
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
const cA = new THREE.Color(), cB = new THREE.Color(), tmpC = new THREE.Color();
const mixHex = (a, b, t, out) => out.copy(cA.set(a)).lerp(cB.set(b), t);
function applyPhase(x) {
  const f = (Math.max(0, x) / UNITS_PER_PHASE) % PHASES.length;
  const i = Math.floor(f);
  const t = smooth(0.75, 1, f - i);
  const a = PHASES[i], b = PHASES[(i + 1) % PHASES.length];
  mixHex(a.sky, b.sky, t, scene.background);
  scene.fog.color.copy(scene.background);
  mixHex(a.water, b.water, t, waterMat.color);
  mixHex(a.leaf, b.leaf, t, M.leaf.color);
  mixHex(a.leaf2, b.leaf2, t, M.leaf2.color);
  mixHex(a.trunk, b.trunk, t, M.trunk.color);
  mixHex(a.sun, b.sun, t, sun.color);
  sun.intensity = lerp(a.sunI, b.sunI, t);
  hemi.intensity = lerp(a.hemi, b.hemi, t);
  hemi.color.copy(scene.background).lerp(tmpC.set(0xffffff), 0.5);
  hemi.groundColor.copy(M.leaf.color).multiplyScalar(0.6);
  const night = (i === 3 ? 1 - t : 0) + (i === 2 ? t : 0);
  return { night, idx: i };
}

/* ---------------- Main loop ---------------- */
let last = performance.now(), acc = 0;

function update(dt) {
  time += dt;

  if (state === 'play') {
    // grabbing: while held, latch onto the best flower in reach
    if (holding && !frog.anchor) { const tgt = findTarget(); if (tgt) attach(tgt); }
    acc += dt;
    while (acc >= STEP && state === 'play') { physicsStep(STEP); acc -= STEP; }
    if (!frog.anchor && !frog.onGround) frog.airT += dt;
    frog.maxX = Math.max(frog.maxX || 0, frog.x);
    const metres = Math.floor(frog.maxX * METRES_PER_UNIT);
    const newScore = metres + bonus;
    if (newScore !== score) {
      if (Math.floor(newScore / 50) > Math.floor(score / 50)) bumpScore();
      score = newScore;
      updateHud();
    }
    if (!passedBest && save.bestDist > 10 && metres > save.bestDist) {
      passedBest = true;
      sfx.best();
      banner('🏁 New best distance!<small>keep swinging</small>');
      burst(frog.x, frog.y, 0, 20, PM.gold, 4, 0.12, 5);
    }
    const ph = Math.floor(Math.max(0, frog.x) / UNITS_PER_PHASE) % PHASES.length;
    if (ph !== lastPhaseIdx) {
      lastPhaseIdx = ph;
      banner(`${PHASES[ph].icon} ${PHASES[ph].name}<small>${Math.floor(frog.x * METRES_PER_UNIT)} m · gaps get wider</small>`);
    }
    genUntil(frog.x + 60);
    pruneBehind(frog.x - 40);
    if (!frog.anchor && Math.hypot(frog.vx, frog.vy) > 16 && Math.random() < dt * 30) trailPuff(frog.x, frog.y);
  } else if (state === 'dying') {
    frog.deadT += dt;
    if (frog.deathType === 'thorn') {
      frog.vy -= GRAV * dt; frog.x += frog.vx * dt; frog.y = Math.max(-1, frog.y + frog.vy * dt);
      frogRoot.rotation.z += dt * 10;
    } else {
      frog.y = lerp(frog.y, -2, dt * 4);
    }
    if (frog.deadT > 0.4 && frog.y < 0.2) frogRoot.visible = false;
    if (frog.deadT > 1.0) showGameOver();
  }

  // frog visuals
  frogRoot.position.set(frog.x, frog.y + 0.45 * FROG_SCALE, 0);
  if (state === 'play' || state === 'menu') {
    let targetRot = 0;
    if (frog.anchor) targetRot = Math.atan2(frog.anchor.y - frog.y, frog.anchor.x - frog.x) - Math.PI / 2;
    else if (!frog.onGround) targetRot = clamp(Math.atan2(frog.vy, Math.max(frog.vx, 0.1)) * 0.6, -1, 1);
    frogRoot.rotation.z = lerp(frogRoot.rotation.z, targetRot, Math.min(1, dt * 12));
  }
  frog.squashV += (-frog.squash * 180 - frog.squashV * 12) * dt;
  frog.squash += frog.squashV * dt;
  const breathe = frog.onGround ? Math.sin(time * 4) * 0.025 : 0;
  const sq = clamp(frog.squash * 0.06 + breathe, -0.35, 0.35);
  frogSquash.scale.set(1 - sq * 0.6, 1 + sq, 1 - sq * 0.6);

  // tongue
  const mouthX = frog.x + Math.cos(frogRoot.rotation.z) * 0.7, mouthY = frog.y + 0.45 * FROG_SCALE + Math.sin(frogRoot.rotation.z) * 0.7 + 0.2;
  if (frog.anchor && (state === 'play')) {
    frog.tongueT = Math.min(1, frog.tongueT + dt / 0.07);
    const dx = frog.anchor.x - mouthX, dy = frog.anchor.y - mouthY;
    const len = Math.hypot(dx, dy) * frog.tongueT;
    tongue.visible = true;
    tongue.position.set(mouthX, mouthY, 0.25);
    tongue.rotation.z = Math.atan2(dy, dx);
    tongue.scale.set(len, 1, 1);
    tongueTip.scale.set(0.18 / Math.max(len, 0.01), 0.18, 0.18);
    tongueTip.position.set(1, 0, 0);
  } else if (frog.tongueT < 0 && state === 'play') {
    // missed flick
    frog.tongueT = Math.max(-1, frog.tongueT) + dt / 0.18;
    const len = Math.sin(Math.min(1, frog.tongueT + 1) * Math.PI) * 2.2;
    tongue.visible = len > 0.05;
    tongue.position.set(mouthX, mouthY, 0.25);
    tongue.rotation.z = 0.7;
    tongue.scale.set(Math.max(len, 0.01), 1, 1);
    tongueTip.scale.set(0.18 / Math.max(len, 0.01), 0.18, 0.18);
    if (frog.tongueT >= 0) frog.tongueT = 0;
  } else tongue.visible = false;

  // target hint ring (only while not swinging)
  const tgt = state === 'play' && !frog.anchor ? findTarget() : (state === 'menu' ? anchors[0] : null);
  if (tgt) {
    targetRing.visible = true;
    targetRing.position.set(tgt.x, tgt.y, 0.3);
    const s = 0.85 + Math.sin(time * 8) * 0.1;
    targetRing.scale.setScalar(s);
    targetRing.rotation.z = time * 2;
  } else targetRing.visible = false;

  // world animation
  for (const a of anchors) {
    a.g.rotation.y = time * 0.8 + a.phase;
    const s = 1 + Math.sin(time * 3 + a.phase) * 0.06 + (a === frog.anchor ? 0.15 : 0);
    a.g.scale.setScalar(s);
  }
  for (const p of pads) {
    p.squish = Math.max(0, p.squish - dt * 3);
    if (p.used && p !== startPad) p.sink = Math.min(1, p.sink + dt * 0.6);
    p.g.position.y = 0.12 + Math.sin(time * 2 + p.x) * 0.04 - Math.sin(p.squish * Math.PI) * 0.3 - p.sink * 0.6;
  }
  for (const f of flies) {
    if (f.taken) continue;
    f.g.position.set(f.x + Math.sin(time * 1.3 + f.phase) * 0.6, f.y + Math.sin(time * 2.1 + f.phase) * 0.4, 0);
    const flap = Math.sin(time * 40) * 0.6;
    f.w1.rotation.x = flap; f.w2.rotation.x = -flap;
  }
  for (const t of thorns) {
    t.g.position.y = t.baseY + Math.sin(time * 1.2 + t.phase) * 0.35;
    t.g.rotation.y += dt;
  }

  // camera
  const lookAhead = state === 'menu' ? 0.6 : 3 + clamp(frog.vx, 0, 25) * 0.1;
  camX = lerp(camX, frog.x + lookAhead, Math.min(1, dt * 4));
  const camYTarget = state === 'menu' ? 3.5 : clamp(frog.y * 0.5 + 5, 8.5, 12);
  camY = lerp(camY, camYTarget, Math.min(1, dt * 3));
  shake = Math.max(0, shake - dt);
  const sh = shake * shake * 0.8;
  // low camera looking up into the canopy: the swamp is a band at the bottom
  camera.position.set(camX + rand(-sh, sh), Math.max(1.6, 3.2 + (camY - 9) * 0.6) + rand(-sh, sh), camDist);
  camera.lookAt(camX, camY, 0);

  sun.position.set(camX - 8, 30, 14);
  sun.target.position.set(camX, 6, 0);

  water.position.set(Math.round(camX / WATER_STEP) * WATER_STEP, 0, -WATER_D / 2 + 40);
  updateWater(time);
  updateChunks(camX);

  const { night } = applyPhase(frog.x);
  ambMat.opacity = 0.25 + night * 0.6 * (0.7 + 0.3 * Math.sin(time * 5));
  for (const f of ambient) {
    f.m.position.set(camX + f.ox + Math.sin(time * 0.5 + f.ph) * 1.2, f.oy + Math.sin(time * 0.9 + f.ph) * 0.6, f.oz);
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
  window.__ts = {
    frog, get anchors() { return anchors; }, get thorns() { return thorns; }, save,
    get state() { return state; }, get score() { return score; },
    press, unpress,
  };
}
