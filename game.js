import * as THREE from 'three';
import * as CANNON from 'cannon-es';

/* =========================================================================
   FROG'S DAY OUT: cosy low-poly physics puzzles
   Drag back anywhere and let go to fling a tiny, floppy frog around
   giant dioramas. Knock things over, drop things in, ring the bell.
   ========================================================================= */

const $ = (id) => document.getElementById(id);
const lerp = (a, b, t) => a + (b - a) * t;
const clamp = (v, a, b) => Math.max(a, Math.min(b, v));
const rand = (a, b) => a + Math.random() * (b - a);
const DEG = Math.PI / 180;

/* ---------------- Save ---------------- */
const SAVE_KEY = 'frogsdayout.v1';
let stored = null;
try { stored = JSON.parse(localStorage.getItem(SAVE_KEY) || 'null'); } catch { stored = null; }
const save = Object.assign({ levels: {}, skin: 'pip', muted: false, seenHint: false }, stored || {});
const persist = () => { try { localStorage.setItem(SAVE_KEY, JSON.stringify(save)); } catch { /* private mode */ } };
const totalStars = () => Object.values(save.levels).reduce((s, l) => s + (l.stars || 0), 0);
const totalFlies = () => Object.values(save.levels).filter((l) => l.fly).length;

/* ---------------- Tunables ---------------- */
const GRAVITY = 20;
const LAUNCH_ELEV = 55 * DEG;
const MIN_SPEED = 3.2, MAX_SPEED = 14.5;
const FROG_R = 0.34;
const FROG_SCALE = 0.78;

/* ---------------- Skins (unlocked by stars) ---------------- */
const SKINS = [
  { id: 'pip', name: 'Pip', need: 0, body: 0x5cc64a, belly: 0xd8f59a },
  { id: 'sunny', name: 'Sunny', need: 3, body: 0xffc83d, belly: 0xfff2b0 },
  { id: 'berry', name: 'Berry', need: 6, body: 0xff6f9f, belly: 0xffd1e0 },
  { id: 'frost', name: 'Frost', need: 9, body: 0x7fd8ff, belly: 0xeafcff },
  { id: 'ember', name: 'Ember', need: 12, body: 0xff5a2a, belly: 0xffc46b, glow: true },
  { id: 'midnight', name: 'Midnight', need: 15, body: 0x34305a, belly: 0x7b6fc0, eye: 0xfff27a, glowEyes: true },
  { id: 'mossy', name: 'Mossy', need: 18, body: 0x6f8f3a, belly: 0xc9d68a, hat: 'leaf' },
  { id: 'king', name: 'King Croak', need: 22, body: 0x3fb37a, belly: 0xf3e08a, hat: 'crown' },
  { id: 'ghost', name: 'Boo', need: 0, flies: 8, body: 0xf2f4ff, belly: 0xffffff, ghost: true },
];
const skinUnlocked = (s) => (s.flies ? totalFlies() >= s.flies : totalStars() >= s.need);

/* ---------------- Renderer / scene ---------------- */
const canvas = $('c');
const renderer = new THREE.WebGLRenderer({ canvas, antialias: true, powerPreference: 'high-performance' });
renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, 2));
renderer.shadowMap.enabled = true;
renderer.shadowMap.type = THREE.PCFSoftShadowMap;
const scene = new THREE.Scene();
scene.background = new THREE.Color(0xcfe8f3);
scene.fog = new THREE.Fog(0xcfe8f3, 30, 70);
const camera = new THREE.PerspectiveCamera(45, 1, 0.1, 200);
const hemi = new THREE.HemisphereLight(0xfff6e8, 0x8a7a6a, 1.25);
const sun = new THREE.DirectionalLight(0xfff1dc, 2.4);
sun.position.set(-6, 14, 8);
sun.castShadow = true;
sun.shadow.mapSize.set(2048, 2048);
Object.assign(sun.shadow.camera, { left: -10, right: 10, top: 10, bottom: -10, near: 1, far: 50 });
sun.shadow.bias = -0.0008;
sun.shadow.normalBias = 0.02;
scene.add(hemi, sun, sun.target);

/* ---------------- Physics ---------------- */
const world = new CANNON.World({ gravity: new CANNON.Vec3(0, -GRAVITY, 0) });
world.allowSleep = true;
world.solver.iterations = 18;
world.broadphase = new CANNON.SAPBroadphase(world);
const PMAT = { def: new CANNON.Material('def'), frog: new CANNON.Material('frog'), slick: new CANNON.Material('slick'), ice: new CANNON.Material('ice') };
world.defaultContactMaterial.friction = 0.45;
world.defaultContactMaterial.restitution = 0.12;
world.addContactMaterial(new CANNON.ContactMaterial(PMAT.def, PMAT.def, { friction: 0.45, restitution: 0.12 }));
world.addContactMaterial(new CANNON.ContactMaterial(PMAT.frog, PMAT.def, { friction: 0.9, restitution: 0.22 }));
world.addContactMaterial(new CANNON.ContactMaterial(PMAT.slick, PMAT.def, { friction: 0.05, restitution: 0.25 }));
world.addContactMaterial(new CANNON.ContactMaterial(PMAT.frog, PMAT.slick, { friction: 0.3, restitution: 0.3 }));
world.addContactMaterial(new CANNON.ContactMaterial(PMAT.frog, PMAT.ice, { friction: 0.025, restitution: 0.05 }));
world.addContactMaterial(new CANNON.ContactMaterial(PMAT.def, PMAT.ice, { friction: 0.4, restitution: 0.1 }));

/* ---------------- Shared geometry/materials ---------------- */
const G = {
  ico0: new THREE.IcosahedronGeometry(1, 0), ico1: new THREE.IcosahedronGeometry(1, 1),
  box: new THREE.BoxGeometry(1, 1, 1), cone: new THREE.ConeGeometry(1, 1, 6), cyl: new THREE.CylinderGeometry(1, 1, 1, 8),
  octa: new THREE.OctahedronGeometry(1, 0), tetra: new THREE.TetrahedronGeometry(1, 0),
  leaf: new THREE.CylinderGeometry(1, 1, 0.1, 10, 1, false, 0.3, Math.PI * 2 - 0.6),
};
const matCache = new Map();
const mat = (color, o = {}) => {
  const key = color + JSON.stringify(o);
  if (!o.noCache && matCache.has(key)) return matCache.get(key);
  const m = new THREE.MeshStandardMaterial({ color, flatShading: true, roughness: 0.8, metalness: 0, ...o });
  delete m.noCache;
  if (!o.noCache) matCache.set(key, m);
  return m;
};
function vmesh(geo, material, sx, sy, sz, x = 0, y = 0, z = 0, shadow = true) {
  const m = new THREE.Mesh(geo, material);
  m.scale.set(sx, sy, sz); m.position.set(x, y, z);
  m.castShadow = shadow; m.receiveShadow = true;
  return m;
}

/* ---------------- Frog ---------------- */
let frogEyes = [];
function buildFrog(skin) {
  const g = new THREE.Group();
  frogEyes = [];
  const ghost = skin.ghost ? { transparent: true, opacity: 0.82, noCache: true } : {};
  const body = mat(skin.body, { ...ghost, ...(skin.glow ? { emissive: skin.body, emissiveIntensity: 0.25 } : {}) });
  const belly = mat(skin.belly, ghost);
  const eye = mat(skin.eye ?? 0xffffff, skin.glowEyes ? { emissive: skin.eye, emissiveIntensity: 0.9 } : {});
  const dark = mat(0x18181f), blush = mat(0xff8fa8);
  g.add(vmesh(G.ico1, body, 0.42, 0.31, 0.48, 0, 0.34, 0));
  g.add(vmesh(G.ico1, belly, 0.33, 0.21, 0.34, 0, 0.27, -0.13));
  g.add(vmesh(G.ico1, body, 0.34, 0.25, 0.3, 0, 0.5, -0.22));
  g.add(vmesh(G.box, dark, 0.22, 0.018, 0.02, 0, 0.45, -0.505, false));
  for (const s of [-1, 1]) {
    g.add(vmesh(G.ico1, body, 0.13, 0.13, 0.13, 0.18 * s, 0.66, -0.24));
    const e = new THREE.Group(); e.position.set(0.19 * s, 0.7, -0.31);
    e.add(vmesh(G.ico1, eye, 0.11, 0.11, 0.1), vmesh(G.ico0, dark, 0.05, 0.065, 0.04, 0.01 * s, 0.01, -0.09, false));
    g.add(e); frogEyes.push(e);
    g.add(vmesh(G.ico0, blush, 0.06, 0.035, 0.03, 0.24 * s, 0.47, -0.45, false));
    g.add(vmesh(G.ico0, body, 0.16, 0.12, 0.27, 0.36 * s, 0.16, 0.12));
    g.add(vmesh(G.box, belly, 0.17, 0.04, 0.22, 0.41 * s, 0.03, -0.03));
    g.add(vmesh(G.box, body, 0.07, 0.2, 0.07, 0.22 * s, 0.12, -0.32));
    g.add(vmesh(G.box, belly, 0.12, 0.03, 0.1, 0.24 * s, 0.02, -0.37));
  }
  if (skin.hat === 'crown') {
    const gold = mat(0xffcc33, { emissive: 0x664400, emissiveIntensity: 0.3, metalness: 0.4, roughness: 0.4 });
    g.add(vmesh(G.cyl, gold, 0.15, 0.08, 0.15, 0, 0.8, -0.12));
    for (let i = 0; i < 5; i++) { const a = (i / 5) * Math.PI * 2; g.add(vmesh(G.cone, gold, 0.05, 0.12, 0.05, Math.cos(a) * 0.12, 0.89, -0.12 + Math.sin(a) * 0.12)); }
  } else if (skin.hat === 'leaf') {
    const leaf = vmesh(G.leaf, mat(0x3f9e3a), 0.36, 0.5, 0.36, 0, 0.8, -0.12); leaf.rotation.set(0.15, 0.8, 0.1); g.add(leaf);
  }
  return g;
}
const frogRoot = new THREE.Group();   // follows physics body (feet level), yaw
const frogTilt = new THREE.Group();   // pitch while flying
const frogSquash = new THREE.Group(); // squash & stretch
frogRoot.add(frogTilt); frogTilt.add(frogSquash);
frogSquash.scale.setScalar(FROG_SCALE);
scene.add(frogRoot);
let frogModel = null;
function equipSkin(id) {
  const skin = SKINS.find((s) => s.id === id) || SKINS[0];
  if (frogModel) frogSquash.remove(frogModel);
  frogModel = buildFrog(skin);
  frogSquash.add(frogModel);
}
equipSkin(save.skin);

const frogBody = new CANNON.Body({ mass: 1, material: PMAT.frog, shape: new CANNON.Sphere(FROG_R), fixedRotation: true, linearDamping: 0.08 });
frogBody.allowSleep = false;
world.addBody(frogBody);
const frog = { yaw: 0, squash: 0, squashV: 0, blinkT: 2, still: 0, lastImpactT: 0 };
frogBody.addEventListener('collide', (e) => {
  const v = Math.abs(e.contact.getImpactVelocityAlongNormal());
  if (v > 2 && time - frog.lastImpactT > 0.08) {
    frog.lastImpactT = time;
    frog.squashV = -clamp(v * 0.9, 2, 12);
    sfx.plop(v);
    if (v > 6) puff(frogBody.position.x, frogBody.position.y - FROG_R, frogBody.position.z, 6);
  }
});

/* ---------------- Level building ---------------- */
let levelGroup = new THREE.Group();
scene.add(levelGroup);
let objs = [];        // dynamic objects to sync
let constraints = [];
let levelBodies = [];
let flyMesh = null;
let level = null, levelIdx = 0, checkFn = null;

function addObj(shape, geo, pos, o = {}) {
  const body = new CANNON.Body({ mass: o.mass || 0, material: o.slick ? PMAT.slick : PMAT.def, linearDamping: o.ld ?? 0.04, angularDamping: o.ad ?? 0.12 });
  body.addShape(shape);
  body.position.set(pos[0], pos[1], pos[2]);
  if (o.rot) body.quaternion.setFromEuler(o.rot[0] || 0, o.rot[1] || 0, o.rot[2] || 0);
  body.sleepSpeedLimit = 0.12; body.sleepTimeLimit = 0.4;
  world.addBody(body);
  levelBodies.push(body);
  let mesh = null;
  if (!o.invisible) {
    mesh = new THREE.Mesh(geo, o.material || mat(o.color ?? 0xffffff));
    mesh.castShadow = true; mesh.receiveShadow = true;
    levelGroup.add(mesh);
  }
  const obj = { body, mesh, start: new CANNON.Vec3(pos[0], pos[1], pos[2]) };
  if (mesh) { mesh.position.copy(body.position); mesh.quaternion.copy(body.quaternion); }
  if (o.mass) {
    objs.push(obj);
    body.addEventListener('collide', (e) => {
      const v = Math.abs(e.contact.getImpactVelocityAlongNormal());
      if (v > 1.6) sfx.clack(v, o.sound);
    });
  }
  return obj;
}
const B = {
  box(size, pos, o) { const [w, h, d] = size; return addObj(new CANNON.Box(new CANNON.Vec3(w / 2, h / 2, d / 2)), new THREE.BoxGeometry(w, h, d), pos, o); },
  cyl(rt, rb, h, pos, o = {}) { const n = o.seg || 10; return addObj(new CANNON.Cylinder(rt, rb, h, n), new THREE.CylinderGeometry(rt, rb, h, n), pos, o); },
  ball(r, pos, o = {}) { return addObj(new CANNON.Sphere(r), new THREE.IcosahedronGeometry(r, 1), pos, o); },
  // a static ring of wall pieces: cups, bowls, baskets
  ring(cx, cz, r, h, y0, o = {}) {
    const n = o.n || 14, thick = o.thick || 0.12, segLen = (2 * Math.PI * r / n) * 1.12;
    for (let i = 0; i < n; i++) {
      const a = (i / n) * Math.PI * 2;
      B.box([segLen, h, thick], [cx + Math.cos(a) * r, y0 + h / 2, cz + Math.sin(a) * r], { ...o, rot: [0, -a + Math.PI / 2, 0] });
    }
  },
  vis(obj3d) { levelGroup.add(obj3d); return obj3d; },
};
const near2 = (b, x, z, r) => (b.position.x - x) ** 2 + (b.position.z - z) ** 2 < r * r;
const upness = (b) => { const v = b.quaternion.vmult(new CANNON.Vec3(0, 1, 0)); return v.y; };

/* Ground & scenery per theme */
const THEMES = {
  picnic: { sky: 0xcfe8f3, tiles: [0xe8574f, 0xfff3e0], cell: 1.3, around: 0x8fd16a, deco: 'meadow' },
  kitchen: { sky: 0xf6e2c6, tiles: [0xc8915a, 0xb98350], cell: 0.9, stripes: true, around: 0xa8744a, deco: 'kitchen' },
  tiles: { sky: 0xe3eef5, tiles: [0xf6f7fb, 0xa9cfe0], cell: 1.0, around: 0x8aa8b8, deco: 'kitchen', ice: true },
  garden: { sky: 0xd6efd2, tiles: [0x86cf5c, 0x7cc455], cell: 1.6, around: 0x6fbf4f, deco: 'garden' },
};
function buildGround(theme, camYaw = 0) {
  const T = THEMES[theme];
  scene.background.set(T.sky); scene.fog.color.set(T.sky);
  // physics floor
  const floor = new CANNON.Body({ mass: 0, material: T.ice ? PMAT.ice : PMAT.def, shape: new CANNON.Box(new CANNON.Vec3(8, 0.5, 8)) });
  floor.position.set(0, -0.5, -1);
  world.addBody(floor); levelBodies.push(floor);
  // tablecloth / floorboards: a flat-shaded grid with per-tile colours
  const size = 16, n = Math.round(size / T.cell);
  const geo = new THREE.PlaneGeometry(size, size, n, n).rotateX(-Math.PI / 2).toNonIndexed();
  const col = new Float32Array(geo.attributes.position.count * 3);
  const c = new THREE.Color();
  for (let f = 0; f < geo.attributes.position.count / 3; f++) {
    const q = Math.floor(f / 2), ix = q % n, iz = Math.floor(q / n);
    const k = T.stripes ? (ix % 2) : ((ix + iz) % 2);
    c.set(T.tiles[k]);
    if (T.stripes) c.offsetHSL(0, 0, ((iz * 7 + ix * 13) % 5) * 0.012 - 0.02);
    else if (theme === 'garden') c.offsetHSL(rand(-0.01, 0.01), 0, rand(-0.03, 0.03));
    for (let v = 0; v < 3; v++) col.set([c.r, c.g, c.b], (f * 3 + v) * 3);
  }
  geo.setAttribute('color', new THREE.BufferAttribute(col, 3));
  const ground = new THREE.Mesh(geo, new THREE.MeshStandardMaterial({ vertexColors: true, flatShading: true, roughness: T.ice ? 0.25 : 0.95, metalness: T.ice ? 0.1 : 0 }));
  ground.position.set(0, 0, -1);
  ground.receiveShadow = true;
  levelGroup.add(ground);
  // the world beyond the edge (where the frog can fall off)
  const beyond = vmesh(G.box, mat(T.around), 120, 1, 120, 0, -3.5, -1, false);
  levelGroup.add(beyond);
  const edge = vmesh(G.box, mat(new THREE.Color(T.tiles[0]).multiplyScalar(0.8).getHex()), 16.02, 0.3, 16.02, 0, -0.16, -1, false);
  levelGroup.add(edge);
  buildDeco(T.deco, camYaw);
}
function buildDeco(kind, camYaw) {
  // keep the giant scenery out of the camera's line of sight
  const cx = Math.sin(camYaw * DEG), cz = Math.cos(camYaw * DEG);
  const add = (m) => {
    const dx = m.position.x, dz = m.position.z + 1, l = Math.hypot(dx, dz) || 1;
    if (l > 6 && (dx * cx + dz * cz) / l > 0.2) return;
    levelGroup.add(m);
  };
  const ringPos = (i, n, r0, r1) => { const a = (i / n) * Math.PI * 2 + rand(-0.2, 0.2), r = rand(r0, r1); return [Math.cos(a) * r, -1 + Math.sin(a) * r]; };
  if (kind === 'meadow' || kind === 'garden') {
    // giant grass blades and flowers around the edges: everything is huge to a frog
    for (let i = 0; i < 46; i++) {
      const [x, z] = ringPos(i, 46, 10, 16);
      const h = rand(3, 7);
      const blade = vmesh(G.cone, mat(i % 3 ? 0x5fae4c : 0x79c25a), rand(0.25, 0.5), h, rand(0.1, 0.2), x, -3 + h / 2, z);
      blade.rotation.set(rand(-0.2, 0.2), rand(0, 3), rand(-0.25, 0.25));
      add(blade);
    }
    const petals = [0xff8fb8, 0xffe066, 0xffffff, 0xb79cff];
    for (let i = 0; i < 9; i++) {
      const [x, z] = ringPos(i, 9, 11, 15);
      const h = rand(5, 9), col = petals[i % petals.length];
      add(vmesh(G.cyl, mat(0x4f9a3a), 0.15, h, 0.15, x, -3 + h / 2, z));
      for (let k = 0; k < 6; k++) {
        const a = (k / 6) * Math.PI * 2;
        const p = vmesh(G.ico0, mat(col), 1.1, 0.25, 0.6, x + Math.cos(a) * 1.1, -3 + h, z + Math.sin(a) * 1.1);
        p.rotation.y = -a; add(p);
      }
      add(vmesh(G.ico0, mat(0xffc533), 0.6, 0.4, 0.6, x, -3 + h + 0.1, z));
    }
    if (kind === 'garden') {
      for (let i = 0; i < 4; i++) {
        const [x, z] = ringPos(i + 0.5, 4, 11, 14);
        add(vmesh(G.cyl, mat(0xf3ead8), 0.7, 3, 0.7, x, -1.5, z));
        add(vmesh(G.ico0, mat(0xe8574f), 2.4, 1.3, 2.4, x, 0.4, z));
      }
    }
  } else {
    // kitchen: a giant mug, a fork, a back wall of tiles
    add(vmesh(G.box, mat(0xf0e6d8), 40, 26, 1, 0, 8, -15, false));
    for (let i = -5; i <= 5; i++) for (let j = 0; j < 4; j++) add(vmesh(G.box, mat((i + j) % 2 ? 0x9fd3c7 : 0xffffff), 3.1, 3.1, 0.2, i * 3.2, 1.5 + j * 3.2, -14.4, false));
    add(vmesh(G.cyl, mat(0xe8574f), 2.6, 6, 2.6, -11, 0, -8));
    add(vmesh(G.cyl, mat(0x5a3a2a), 2.3, 0.1, 2.3, -11, 3.02, -8, false));
    const fork = vmesh(G.box, mat(0xc9ccd6, { metalness: 0.5, roughness: 0.3 }), 0.5, 0.15, 9, 11, -2.9, 0); fork.rotation.y = 0.4; add(fork);
  }
}

function clearLevel() {
  for (const c of constraints) world.removeConstraint(c);
  for (const b of levelBodies) world.removeBody(b);
  constraints = []; levelBodies = []; objs = [];
  scene.remove(levelGroup);
  levelGroup.traverse((o) => { if (o.geometry && !Object.values(G).includes(o.geometry)) o.geometry.dispose(); });
  levelGroup = new THREE.Group();
  scene.add(levelGroup);
  flyMesh = null;
}

/* ---------------- The levels ---------------- */
// cam: c = look-at centre, R = radius to keep in frame, el = elevation (deg), yaw (deg)
const LEVELS = [
  {
    name: 'Snack Time', goal: 'Hop onto the cupcake', par: 1, theme: 'picnic',
    cam: { c: [0, 0.6, 0.6], R: 4.4, el: 40, yaw: 0 }, start: [0, 3.2], fly: [2.6, 1.7, 0.4],
    build() {
      const cake = B.cyl(0.95, 0.72, 0.9, [0, 0.45, -1.6], { color: 0xf2c38b, seg: 12 });
      B.vis(vmesh(G.ico1, mat(0xffb6d0), 1.0, 0.45, 1.0, 0, 0.95, -1.6));
      B.vis(vmesh(G.ico1, mat(0xe83a4a), 0.2, 0.2, 0.2, 0, 1.42, -1.6));
      for (let i = 0; i < 7; i++) { const a = i * 0.9; B.vis(vmesh(G.box, mat([0xffe066, 0x7fd8ff, 0xffffff][i % 3]), 0.05, 0.05, 0.16, Math.cos(a) * 0.6, 1.2, -1.6 + Math.sin(a) * 0.6, false)); }
      B.ball(0.32, [-2.2, 0.32, -0.8], { mass: 0.3, color: 0xffd84d, sound: 'soft' }); // a lemon drop to play with
      return () => near2(frogBody, 0, -1.6, 0.95) && frogBody.position.y > 0.9 + FROG_R - 0.1;
    },
  },
  {
    name: 'Tea for One', goal: 'Land in the teacup', par: 1, theme: 'picnic',
    cam: { c: [0, 0.8, 0.3], R: 4.6, el: 44, yaw: 0 }, start: [0, 3.3], fly: [-2.4, 0.5, -2.2],
    build() {
      B.cyl(1.6, 1.4, 0.12, [0, 0.06, -2.3], { color: 0xf7f2ff, seg: 14 });
      B.cyl(0.95, 0.8, 0.14, [0, 0.19, -2.3], { color: 0xf7f2ff, seg: 14 });
      B.ring(0, -2.3, 0.98, 1.05, 0.12, { color: 0xf7f2ff, n: 14 });
      B.vis(vmesh(G.cyl, mat(0x9a5a2a), 0.9, 0.04, 0.9, 0, 0.36, -2.3, false));
      const handle = vmesh(new THREE.TorusGeometry(0.32, 0.08, 5, 10), mat(0xf7f2ff), 1, 1, 1, 1.18, 0.7, -2.3); B.vis(handle);
      B.vis(vmesh(G.box, mat(0x6fa8dc), 0.02, 0.12, 0.02, 0, 0, 0, false)); // tiny tag
      B.box([0.6, 0.6, 0.6], [-1.3, 0.3, 0.6], { mass: 0.4, color: 0xffffff, sound: 'soft' });
      B.box([0.6, 0.6, 0.6], [1.5, 0.3, -0.4], { mass: 0.4, color: 0xffffff, sound: 'soft', rot: [0, 0.5, 0] });
      return () => near2(frogBody, 0, -2.3, 0.85) && frogBody.position.y < 1.0;
    },
  },
  {
    name: 'Sugar Rush', goal: 'Topple the sugar-cube tower', par: 1, theme: 'kitchen',
    cam: { c: [0, 1.2, 0.2], R: 4.6, el: 32, yaw: 0 }, start: [0, 3.2], fly: [2.4, 2.6, -1.2],
    build() {
      const cubes = [];
      for (let i = 0; i < 5; i++) cubes.push(B.box([0.75, 0.75, 0.75], [rand(-0.03, 0.03), 0.375 + i * 0.75, -1.4], { mass: 0.35, color: 0xffffff, sound: 'soft', rot: [0, rand(-0.1, 0.1), 0] }));
      B.cyl(0.9, 0.7, 0.8, [-2.4, 0.4, -1.8], { color: 0x9fd3c7 }); // sugar bowl
      B.vis(vmesh(G.ico1, mat(0xffffff), 0.8, 0.25, 0.8, -2.4, 0.82, -1.8));
      return () => cubes.every((c) => c.body.position.y < 1.6);
    },
  },
  {
    name: 'Cherry Drop', goal: 'Knock the cherry into the bowl', par: 1, theme: 'kitchen',
    cam: { c: [0, 1.0, -0.5], R: 4.8, el: 38, yaw: 22 }, start: [0, 3.0], fly: [-2.3, 2.2, -1.0],
    build() {
      B.box([1.8, 0.4, 1.3], [0, 0.2, -1], { color: 0x8a5a9a });
      B.box([1.6, 0.4, 1.2], [0.05, 0.6, -1.05], { color: 0x4f9a6a, rot: [0, 0.06, 0] });
      B.box([1.7, 0.4, 1.25], [-0.05, 1.0, -1], { color: 0x3f6fb0, rot: [0, -0.05, 0] });
      const cherry = B.ball(0.3, [0, 1.5, -1.15], { mass: 0.15, color: 0xd8203a, sound: 'soft' });
      const stem = vmesh(G.cyl, mat(0x4f7a2f), 0.03, 0.35, 0.03, 0, 0.35, 0, false); cherry.mesh.add(stem);
      B.cyl(1.3, 1.1, 0.12, [0, 0.06, -3.4], { color: 0xffe9a8, seg: 16 });
      B.ring(0, -3.4, 1.35, 0.55, 0.1, { color: 0xffe9a8, n: 16 });
      return () => near2(cherry.body, 0, -3.4, 1.25) && cherry.body.position.y < 0.9;
    },
  },
  {
    name: 'Ding Dong', goal: 'Ring the bell', par: 2, theme: 'garden',
    cam: { c: [0, 1.6, -0.6], R: 4.8, el: 30, yaw: -18 }, start: [0, 3.0], fly: [2.6, 0.5, -2.6],
    build() {
      B.box([1.6, 1.2, 1.6], [0, 0.6, 0.3], { color: 0xc8915a });
      for (const y of [0.3, 0.9]) B.vis(vmesh(G.box, mat(0xa8744a), 1.62, 0.06, 1.62, 0, y, 0.3, false));
      B.cyl(1.0, 0.8, 2.4, [0, 1.2, -2.4], { color: 0xd9764a, seg: 10 });
      B.vis(vmesh(G.cyl, mat(0xc0603a), 1.08, 0.25, 1.08, 0, 2.3, -2.4));
      const bell = B.ball(0.42, [0, 2.88, -2.4], { color: 0xffc533, invisible: true });
      const bellVis = new THREE.Group(); bellVis.position.set(0, 2.62, -2.4);
      bellVis.add(vmesh(G.cone, mat(0xffc533, { metalness: 0.4, roughness: 0.35 }), 0.48, 0.7, 0.48, 0, 0.35, 0), vmesh(G.ico0, mat(0xffc533, { metalness: 0.4, roughness: 0.35 }), 0.18, 0.18, 0.18, 0, 0.75, 0));
      B.vis(bellVis);
      let rung = false;
      bell.body.addEventListener('collide', () => { if (!rung && state === 'play') { rung = true; sfx.ding(); bellVis.userData.ring = 1; } });
      levelFx = (dt) => { const r = bellVis.userData.ring || 0; bellVis.rotation.z = Math.sin(time * 18) * r * 0.5; bellVis.userData.ring = Math.max(0, r - dt * 0.8); };
      return () => rung;
    },
  },
  {
    name: 'Domino Day', goal: 'Get the apple into the basket', par: 1, theme: 'kitchen',
    cam: { c: [0, 1.0, -1.4], R: 5.6, el: 36, yaw: 38 }, start: [0, 3.4], fly: [-2.2, 1.6, -3],
    build() {
      const cols = [0xe8574f, 0x4f9a6a, 0x3f6fb0, 0xffc533, 0x8a5a9a, 0xff8fb8];
      for (let i = 0; i < 6; i++) B.box([0.95, 1.3, 0.22], [0, 0.65, 0.4 - i * 0.72], { mass: 0.5, color: cols[i], sound: 'wood' });
      B.box([0.6, 1.0, 0.6], [0, 0.5, -4.25], { color: 0xf3ead8 });
      const apple = B.ball(0.33, [0, 1.33, -4.25], { mass: 0.15, color: 0x7cc94a, sound: 'soft' });
      apple.mesh.add(vmesh(G.cyl, mat(0x6b4a2a), 0.03, 0.25, 0.03, 0, 0.35, 0, false));
      B.cyl(1.0, 0.85, 0.12, [0, 0.06, -5.6], { color: 0xc8915a, seg: 12 });
      B.ring(0, -5.6, 1.0, 0.6, 0.1, { color: 0xb57e4b, n: 12 });
      return () => near2(apple.body, 0, -5.6, 0.95) && apple.body.position.y < 0.9;
    },
  },
  {
    name: 'Marble Run', goal: 'Roll the marble into the bucket', par: 1, theme: 'garden',
    cam: { c: [0, 1.1, -1.2], R: 5.6, el: 30, yaw: 50 }, start: [0, 3.4], fly: [-2.4, 2.8, -2.0],
    build() {
      // a platform of stacked flower-pot saucers with a marble on top
      B.box([1.6, 1.6, 1.4], [0, 0.8, 0.2], { color: 0xd9764a });
      B.vis(vmesh(G.box, mat(0xc0603a), 1.64, 0.12, 1.44, 0, 1.2, 0.2, false));
      const marble = B.ball(0.26, [0, 1.87, -0.3], { mass: 0.25, color: 0x6fd0ff, sound: 'glass', ad: 0.02 });
      marble.mesh.material = mat(0x6fd0ff, { roughness: 0.15, metalness: 0.2, emissive: 0x0a4a6a, emissiveIntensity: 0.3, noCache: true });
      // ramp with side rails, down to the bucket
      const len = 3.1, drop = 0.85, ang = Math.atan2(drop, len - 0.2);
      const rz = -0.5 - (len / 2) * Math.cos(ang), ry = 1.6 - drop / 2 - 0.06;
      B.box([0.9, 0.12, len], [0, ry, rz], { color: 0xffc533, rot: [-ang, 0, 0] });
      for (const sx of [-1, 1]) B.box([0.1, 0.35, len], [sx * 0.5, ry + 0.15, rz], { color: 0xe8a820, rot: [-ang, 0, 0] });
      for (const sz of [-0.9, -2.0, -3.0]) B.vis(vmesh(G.cyl, mat(0x8a5a36), 0.07, 1.4, 0.07, 0.4, 0.5, sz));
      B.cyl(0.95, 0.85, 0.12, [0, 0.06, -4.5], { color: 0x9fb8c8, seg: 12 });
      B.ring(0, -4.5, 0.95, 0.65, 0.1, { color: 0x9fb8c8, n: 12, thick: 0.1 });
      B.box([1.9, 1.4, 0.12], [0, 0.8, -5.5], { color: 0x9fb8c8 }); // backboard so fast marbles drop in
      return () => near2(marble.body, 0, -4.5, 0.9) && marble.body.position.y < 0.8;
    },
  },
  {
    name: 'Spool Bowling', goal: 'Slide into the spools: knock all 6 over', par: 2, theme: 'tiles',
    cam: { c: [0, 0.8, 0.0], R: 4.6, el: 40, yaw: 0 }, start: [0, 3.3], fly: [-2.6, 0.5, -2.6],
    build() {
      const cols = [0xe8574f, 0x6fa8dc, 0xffc533, 0x8fd16a, 0xff8fb8, 0xb79cff];
      const spots = [[0, -1.9], [-0.3, -2.4], [0.3, -2.4], [-0.6, -2.9], [0, -2.9], [0.6, -2.9]];
      const spools = spots.map(([x, z], i) => {
        const s = B.cyl(0.19, 0.19, 1.0, [x, 0.5, z], { mass: 0.15, color: cols[i], sound: 'wood', seg: 9 });
        s.mesh.add(vmesh(G.cyl, mat(0xe0b07a), 0.25, 0.08, 0.25, 0, 0.5, 0, false), vmesh(G.cyl, mat(0xe0b07a), 0.25, 0.08, 0.25, 0, -0.5, 0, false));
        return s;
      });
      return () => spools.every((s) => upness(s.body) < 0.6 || s.body.position.y < -0.5);
    },
  },
];
let levelFx = null;

/* ---------------- Loading a level ---------------- */
const camTarget = new THREE.Vector3(), camPos = new THREE.Vector3(), lookAt = new THREE.Vector3();
function frameCamera(snap) {
  const c = level.cam;
  const tanH = Math.tan(camera.fov * DEG / 2);
  const d = Math.max(c.R / tanH, c.R / (tanH * camera.aspect)) * 1.02;
  const el = c.el * DEG, yw = c.yaw * DEG;
  camTarget.set(c.c[0], c.c[1], c.c[2]);
  camPos.set(c.c[0] + Math.sin(yw) * Math.cos(el) * d, c.c[1] + Math.sin(el) * d, c.c[2] + Math.cos(yw) * Math.cos(el) * d);
  if (snap) { camera.position.copy(camPos); lookAt.copy(camTarget); camera.lookAt(lookAt); }
}

let hops = 0, flyFound = false, winHold = 0, won = false;
function loadLevel(i) {
  clearLevel();
  levelFx = null;
  levelIdx = i; level = LEVELS[i];
  buildGround(level.theme, level.cam.yaw);
  checkFn = level.build();
  resetFrog();
  hops = 0; flyFound = false; winHold = 0; won = false;
  // golden fly
  if (level.fly) {
    flyMesh = new THREE.Group();
    flyMesh.add(vmesh(G.octa, mat(0xffc533, { emissive: 0xff9900, emissiveIntensity: 0.9, metalness: 0.3, roughness: 0.4 }), 0.16, 0.12, 0.12));
    const wm = new THREE.MeshBasicMaterial({ color: 0xffffff, transparent: true, opacity: 0.75, side: THREE.DoubleSide });
    flyMesh.userData.w = [vmesh(G.box, wm, 0.2, 0.02, 0.12, 0, 0.08, 0.1, false), vmesh(G.box, wm, 0.2, 0.02, 0.12, 0, 0.08, -0.1, false)];
    flyMesh.add(...flyMesh.userData.w);
    flyMesh.position.set(...level.fly);
    levelGroup.add(flyMesh);
  }
  resize();
  frameCamera(true);
  updateHud();
}
function resetFrog() {
  frogBody.position.set(level.start[0], FROG_R + 0.01, level.start[1]);
  frogBody.velocity.set(0, 0, 0);
  frog.yaw = Math.atan2(-(level.cam.c[0] - level.start[0]) * 0, 1) * 0; // face into the scene
  frog.yaw = 0;
  frog.still = 1;
  frog.squashV = 6;
}

/* ---------------- Particles ---------------- */
const particles = [];
const PM = {
  puff: new THREE.MeshBasicMaterial({ color: 0xffffff }),
  gold: new THREE.MeshBasicMaterial({ color: 0xffd34d }),
  confetti: [0xe8574f, 0xffc533, 0x6fa8dc, 0x8fd16a, 0xff8fb8].map((c) => new THREE.MeshBasicMaterial({ color: c, side: THREE.DoubleSide })),
};
for (let i = 0; i < 140; i++) {
  const m = new THREE.Mesh(G.tetra, PM.puff); m.visible = false; scene.add(m);
  particles.push({ m, v: new THREE.Vector3(), life: 0, max: 1, size: 0.1, spin: 0, grav: 1 });
}
let pIdx = 0;
function spawn(x, y, z, material, vx, vy, vz, life, size, grav = 1) {
  const p = particles[pIdx = (pIdx + 1) % particles.length];
  p.m.material = material; p.m.position.set(x, y, z); p.v.set(vx, vy, vz);
  p.life = p.max = life; p.size = size; p.spin = rand(-10, 10); p.grav = grav; p.m.visible = true;
}
function puff(x, y, z, n) { for (let i = 0; i < n; i++) { const a = rand(0, 6.28); spawn(x, y + 0.05, z, PM.puff, Math.cos(a) * 1.5, rand(0.5, 1.5), Math.sin(a) * 1.5, 0.4, 0.08, 0.2); } }
function sparkle(x, y, z, n) { for (let i = 0; i < n; i++) { const a = rand(0, 6.28); spawn(x, y, z, PM.gold, Math.cos(a) * rand(1, 3), rand(1, 4), Math.sin(a) * rand(1, 3), 0.7, 0.1); } }
function confetti(center) {
  for (let i = 0; i < 90; i++) {
    spawn(center.x + rand(-1, 1), center.y + 0.5, center.z + rand(-1, 1), PM.confetti[i % 5], rand(-4, 4), rand(6, 11), rand(-4, 4), rand(1.4, 2.2), 0.14, 0.35);
  }
}
function updateParticles(dt) {
  for (const p of particles) {
    if (p.life <= 0) continue;
    p.life -= dt;
    if (p.life <= 0) { p.m.visible = false; continue; }
    p.v.y -= 14 * p.grav * dt;
    if (p.grav < 1) p.v.multiplyScalar(1 - dt * 1.5);
    p.m.position.addScaledVector(p.v, dt);
    p.m.rotation.x += p.spin * dt; p.m.rotation.y += p.spin * dt;
    p.m.scale.setScalar(p.size * Math.min(1, (p.life / p.max) * 2));
  }
}

/* ---------------- Aiming ---------------- */
const dots = [];
const dotMat = new THREE.MeshBasicMaterial({ color: 0xffffff, transparent: true, opacity: 0.9, depthWrite: false });
for (let i = 0; i < 18; i++) { const d = new THREE.Mesh(G.ico0, dotMat); d.visible = false; scene.add(d); dots.push(d); }
const powerRing = new THREE.Mesh(new THREE.RingGeometry(0.5, 0.62, 24, 1, 0, Math.PI * 2).rotateX(-Math.PI / 2), new THREE.MeshBasicMaterial({ color: 0xffffff, transparent: true, opacity: 0.8, depthWrite: false }));
powerRing.visible = false;
scene.add(powerRing);

const aim = { active: false, sx: 0, sy: 0, power: 0, dir: new THREE.Vector3(0, 0, -1) };
function canLaunch() {
  if (state !== 'play' || won) return false;
  if (frogBody.velocity.length() > 2.2) return false;
  for (const c of world.contacts) {
    if (c.bi === frogBody && -c.ni.y > 0.45) return true;
    if (c.bj === frogBody && c.ni.y > 0.45) return true;
  }
  return frog.still > 0.4;
}
function aimFromDrag(cx, cy) {
  const dx = cx - aim.sx, dy = cy - aim.sy;
  const len = Math.hypot(dx, dy);
  aim.power = clamp(len / (Math.min(window.innerWidth, window.innerHeight) * 0.55), 0, 1);
  if (len < 4) return;
  const right = new THREE.Vector3().setFromMatrixColumn(camera.matrixWorld, 0).setY(0).normalize();
  const fwd = new THREE.Vector3().crossVectors(new THREE.Vector3(0, 1, 0), right).normalize(); // into the screen
  aim.dir.copy(right).multiplyScalar(-dx).addScaledVector(fwd, dy).setY(0).normalize();
}
function launchVelocity(dir, power) {
  const sp = lerp(MIN_SPEED, MAX_SPEED, power);
  return new THREE.Vector3(dir.x * Math.cos(LAUNCH_ELEV) * sp, Math.sin(LAUNCH_ELEV) * sp, dir.z * Math.cos(LAUNCH_ELEV) * sp);
}
function showTrajectory() {
  const v = launchVelocity(aim.dir, aim.power);
  const p0 = frogBody.position;
  const T = 1.3;
  for (let i = 0; i < dots.length; i++) {
    const t = ((i + 1) / dots.length) * T;
    const y = p0.y + v.y * t - 0.5 * GRAVITY * t * t;
    const d = dots[i];
    d.visible = aim.power > 0.05 && y > -0.2;
    d.position.set(p0.x + v.x * t, y, p0.z + v.z * t);
    d.scale.setScalar(0.07 * (1 - i / dots.length * 0.6));
  }
  dotMat.opacity = 0.5 + aim.power * 0.45;
  powerRing.visible = true;
  powerRing.position.set(p0.x, p0.y - FROG_R + 0.03, p0.z);
  powerRing.scale.setScalar(0.8 + aim.power * 0.8);
  powerRing.material.color.setHSL(lerp(0.3, 0.02, aim.power), 0.8, 0.6);
}
function hideAim() { for (const d of dots) d.visible = false; powerRing.visible = false; pullSvg.innerHTML = ''; }
function launch(dir, power) {
  const v = launchVelocity(dir, power);
  // lift off the surface first, so ground friction can't eat the launch
  frogBody.position.y += 0.06;
  frogBody.velocity.set(v.x, v.y, v.z);
  frogBody.wakeUp();
  frog.yaw = Math.atan2(-dir.x, -dir.z);
  frog.squashV = 10;
  frog.still = 0;
  hops++;
  sfx.boing(power);
  puff(frogBody.position.x, frogBody.position.y - FROG_R, frogBody.position.z, 5);
  updateHud();
  if (!save.seenHint) { save.seenHint = true; persist(); }
  $('hint').classList.remove('show');
}

canvas.addEventListener('pointerdown', (e) => {
  e.preventDefault();
  unlockAudio();
  if (!canLaunch()) return;
  aim.active = true; aim.sx = aim.cx = e.clientX; aim.sy = aim.cy = e.clientY; aim.power = 0;
  aim.dir.set(Math.sin(-frog.yaw), 0, -Math.cos(frog.yaw));
  drawPull();
});
window.addEventListener('pointermove', (e) => {
  if (!aim.active) return;
  aimFromDrag(e.clientX, e.clientY);
  aim.cx = e.clientX; aim.cy = e.clientY;
  frog.yaw = Math.atan2(-aim.dir.x, -aim.dir.z);
  drawPull();
});
function endAim() {
  if (!aim.active) return;
  aim.active = false;
  hideAim();
  if (aim.power > 0.06 && canLaunch()) launch(aim.dir, aim.power);
}
window.addEventListener('pointerup', endAim);
window.addEventListener('pointercancel', () => { aim.active = false; hideAim(); });

/* ---------------- Audio ---------------- */
let actx = null, master = null, noiseBuf = null;
function unlockAudio() {
  if (!actx) {
    try {
      actx = new (window.AudioContext || window.webkitAudioContext)();
      master = actx.createGain(); master.gain.value = 0.55; master.connect(actx.destination);
      noiseBuf = actx.createBuffer(1, actx.sampleRate * 0.5, actx.sampleRate);
      const d = noiseBuf.getChannelData(0); for (let i = 0; i < d.length; i++) d[i] = Math.random() * 2 - 1;
    } catch { actx = null; }
  }
  if (actx && actx.state === 'suspended') actx.resume();
}
function tone(freq, dur, type = 'sine', vol = 0.2, slideTo = 0, delay = 0) {
  if (!actx || save.muted) return;
  const t0 = actx.currentTime + delay;
  const o = actx.createOscillator(), g = actx.createGain();
  o.type = type; o.frequency.setValueAtTime(freq, t0);
  if (slideTo) o.frequency.exponentialRampToValueAtTime(slideTo, t0 + dur);
  g.gain.setValueAtTime(0.0001, t0); g.gain.exponentialRampToValueAtTime(vol, t0 + 0.012); g.gain.exponentialRampToValueAtTime(0.0001, t0 + dur);
  o.connect(g); g.connect(master); o.start(t0); o.stop(t0 + dur + 0.03);
}
function noise(dur, vol, from, to, q = 1) {
  if (!actx || save.muted) return;
  const t0 = actx.currentTime;
  const src = actx.createBufferSource(); src.buffer = noiseBuf;
  const f = actx.createBiquadFilter(); f.type = 'bandpass'; f.Q.value = q;
  f.frequency.setValueAtTime(from, t0); f.frequency.exponentialRampToValueAtTime(to, t0 + dur);
  const g = actx.createGain(); g.gain.setValueAtTime(vol, t0); g.gain.exponentialRampToValueAtTime(0.0001, t0 + dur);
  src.connect(f); f.connect(g); g.connect(master); src.start(t0); src.stop(t0 + dur);
}
let lastClack = 0;
const sfx = {
  boing: (p) => tone(lerp(220, 320, p), 0.22, 'sine', 0.22, lerp(500, 820, p)),
  plop: (v) => { tone(clamp(260 - v * 10, 120, 260), 0.09, 'sine', clamp(v * 0.03, 0.06, 0.25), 90); },
  clack: (v, kind) => {
    if (!actx || time - lastClack < 0.045) return; lastClack = time;
    const vol = clamp(v * 0.025, 0.03, 0.18);
    if (kind === 'soft') tone(rand(380, 480), 0.07, 'sine', vol, 200);
    else if (kind === 'glass') tone(rand(1800, 2400), 0.12, 'sine', vol * 0.8);
    else noise(0.07, vol * 1.6, kind === 'wood' ? rand(900, 1400) : rand(2000, 3000), 600, 3);
  },
  ribbit: () => { for (const [d, f] of [[0, 190], [0.13, 170]]) { tone(f, 0.1, 'sawtooth', 0.06, f * 0.8, d); tone(f * 2, 0.1, 'square', 0.03, 0, d); } },
  ding: () => { [1568, 2093, 3136].forEach((f, k) => tone(f, 1.4 - k * 0.3, 'sine', 0.12 / (k + 1))); },
  fly: () => [1175, 1568, 2093].forEach((n, k) => tone(n, 0.14, 'triangle', 0.1, 0, k * 0.06)),
  win: () => [523, 659, 784, 1047, 1319].forEach((n, k) => tone(n, 0.25, 'triangle', 0.13, 0, k * 0.09)),
  whoops: () => tone(500, 0.35, 'triangle', 0.1, 180),
  click: () => tone(620, 0.05, 'square', 0.04),
  deny: () => tone(180, 0.18, 'sawtooth', 0.06, 120),
};

/* ---------------- UI: a frog's day-trip scrapbook ---------------- */
let state = 'title'; // title | levels | play | win
const show = (id, on) => $(id).classList.toggle('hide', !on);
const STOP_TIME = [['9:00', 'am'], ['10:30', 'am'], ['11:45', 'am'], ['1:00', 'pm'], ['2:15', 'pm'], ['3:30', 'pm'], ['4:45', 'pm'], ['6:00', 'pm']];
const hex = (c) => '#' + c.toString(16).padStart(6, '0');
const currentSkin = () => SKINS.find((s) => s.id === save.skin) || SKINS[0];

const ICON = {
  star: '<svg viewBox="0 0 24 24"><path fill="currentColor" d="M12 2.2l2.9 6.2 6.7.8-5 4.6 1.4 6.7L12 17.1l-6 3.4 1.4-6.7-5-4.6 6.7-.8z"/></svg>',
  fly: '<svg viewBox="0 0 24 24"><g fill="none" stroke="currentColor" stroke-width="2"><ellipse cx="7.5" cy="9" rx="5" ry="3.3" transform="rotate(-28 7.5 9)"/><ellipse cx="16.5" cy="9" rx="5" ry="3.3" transform="rotate(28 16.5 9)"/></g><ellipse cx="12" cy="14.5" rx="3.2" ry="5.2" fill="#f2c14e" stroke="currentColor" stroke-width="2"/></svg>',
  back: '<svg viewBox="0 0 24 24"><path d="M15 5l-7 7 7 7" fill="none" stroke="currentColor" stroke-width="3" stroke-linecap="round" stroke-linejoin="round"/></svg>',
  reset: '<svg viewBox="0 0 24 24"><path d="M19 12a7 7 0 1 1-2.1-5" fill="none" stroke="currentColor" stroke-width="3" stroke-linecap="round"/><path d="M18.5 3.5v4.5H14" fill="none" stroke="currentColor" stroke-width="3" stroke-linecap="round" stroke-linejoin="round"/></svg>',
  list: '<svg viewBox="0 0 24 24"><g fill="none" stroke="currentColor" stroke-width="2.8" stroke-linecap="round"><path d="M10 6h10M10 12h10M10 18h7"/><path d="M3.5 6l1.5 1.5L7.5 4.5"/><circle cx="5" cy="12" r=".6"/><circle cx="5" cy="18" r=".6"/></g></svg>',
  hanger: '<svg viewBox="0 0 24 24"><path d="M9.5 6.5a2.5 2.5 0 1 1 3.3 2.4c-.5.2-.8.6-.8 1.1v1L3 17.2c-.9.6-.5 1.8.6 1.8h16.8c1.1 0 1.5-1.2.6-1.8L12 11" fill="none" stroke="currentColor" stroke-width="2.6" stroke-linecap="round" stroke-linejoin="round"/></svg>',
  sound: '<svg viewBox="0 0 24 24"><path d="M4 9.5h3.5L12 5v14l-4.5-4.5H4z" fill="currentColor" stroke="currentColor" stroke-width="2" stroke-linejoin="round"/><path d="M15.5 8.5a5 5 0 0 1 0 7M18 6a8.5 8.5 0 0 1 0 12" fill="none" stroke="currentColor" stroke-width="2.6" stroke-linecap="round"/></svg>',
  mute: '<svg viewBox="0 0 24 24"><path d="M4 9.5h3.5L12 5v14l-4.5-4.5H4z" fill="currentColor" stroke="currentColor" stroke-width="2" stroke-linejoin="round"/><path d="M16 9l5 6M21 9l-5 6" fill="none" stroke="currentColor" stroke-width="2.6" stroke-linecap="round"/></svg>',
  check: '<svg viewBox="0 0 24 24"><path d="M5 12.5l4.5 4.5L19 7" fill="none" stroke="currentColor" stroke-width="3.6" stroke-linecap="round" stroke-linejoin="round"/></svg>',
};
const FOOT = (cls) => `<svg class="${cls}" viewBox="0 0 24 24"><ellipse cx="12" cy="17.5" rx="4.6" ry="3.8" fill="currentColor"/><path d="M12 15V5.8M10.6 16L5.3 8.6M13.4 16l5.3-7.4" stroke="currentColor" stroke-width="2.4" stroke-linecap="round" fill="none"/><circle cx="12" cy="4.4" r="2.3" fill="currentColor"/><circle cx="4.7" cy="7.6" r="2.3" fill="currentColor"/><circle cx="19.3" cy="7.6" r="2.3" fill="currentColor"/></svg>`;
const FOOT_PAR = `<svg class="par" viewBox="0 0 24 24"><g fill="none" stroke="currentColor" stroke-width="1.6" stroke-dasharray="2.2 2"><ellipse cx="12" cy="17.5" rx="4.6" ry="3.8"/><circle cx="12" cy="4.4" r="2.3"/><circle cx="4.7" cy="7.6" r="2.3"/><circle cx="19.3" cy="7.6" r="2.3"/></g><path d="M12 13.4V7M10.4 14.3L6.4 9.4M13.6 14.3l4-4.9" stroke="currentColor" stroke-width="1.6" stroke-linecap="round" stroke-dasharray="2.2 2" fill="none"/></svg>`;

// A die-cut sticker of a frog face for any skin (also used on the stamp and the itinerary).
function frogFace(s, locked = false) {
  const head = (a) => `<ellipse cx="50" cy="56" rx="42" ry="29" ${a}/><circle cx="27" cy="30" r="15" ${a}/><circle cx="73" cy="30" r="15" ${a}/>`;
  const hat = s.hat === 'crown' ? 'crown' : s.hat === 'leaf' ? 'leaf' : '';
  const hatShape = (a) => hat === 'crown' ? `<path d="M36 14 L36 -2 L43 7 L50 -6 L57 7 L64 -2 L64 14 Z" ${a}/>` : hat === 'leaf' ? `<ellipse cx="50" cy="10" rx="20" ry="9" transform="rotate(-12 50 10)" ${a}/>` : '';
  if (locked) {
    return `<svg class="frogface" viewBox="-12 -16 124 116" aria-hidden="true"><g fill="rgba(255,255,255,.5)" stroke="#3a2e26" stroke-opacity=".45" stroke-width="2.5" stroke-dasharray="6 5">${head('')}${hatShape('')}</g><text x="50" y="66" text-anchor="middle" font-family="Caveat, cursive" font-weight="700" font-size="34" fill="#3a2e26" fill-opacity=".4">?</text></svg>`;
  }
  const body = hex(s.body), belly = hex(s.belly), eye = hex(s.eye ?? 0xffffff);
  const hatCol = hat === 'crown' ? '#ffcc33' : '#3f9e3a';
  return `<svg class="frogface" viewBox="-12 -16 124 116" aria-hidden="true">
    <g fill="#fff" stroke="#fff" stroke-width="13" stroke-linejoin="round">${head('')}${hatShape('')}</g>
    <g ${s.ghost ? 'opacity=".82"' : ''}>${head(`fill="${body}"`)}
      <ellipse cx="50" cy="67" rx="27" ry="14" fill="${belly}"/>
      <circle cx="27" cy="29" r="10" fill="${eye}"/><circle cx="73" cy="29" r="10" fill="${eye}"/>
      <circle cx="29" cy="30" r="4.6" fill="#18181f"/><circle cx="71" cy="30" r="4.6" fill="#18181f"/>
      <circle cx="31" cy="27.5" r="1.6" fill="#fff"/><circle cx="73" cy="27.5" r="1.6" fill="#fff"/>
      <path d="M37 53 Q50 63 63 53" fill="none" stroke="#18181f" stroke-width="3" stroke-linecap="round"/>
      <ellipse cx="17" cy="52" rx="6.5" ry="3.6" fill="#ff8fa8" opacity=".85"/><ellipse cx="83" cy="52" rx="6.5" ry="3.6" fill="#ff8fa8" opacity=".85"/>
      ${hatShape(`fill="${hatCol}" stroke="#3a2e26" stroke-opacity=".25" stroke-width="1.5"`)}
    </g></svg>`;
}
function jarSVG(caught) {
  const inside = caught
    ? `<circle class="glow" cx="28" cy="41" r="13" fill="#ffd34d" opacity=".6"/><g transform="translate(28 41)"><ellipse cx="-5" cy="-5" rx="5.5" ry="3.4" transform="rotate(-30 -5 -5)" fill="#fff" opacity=".85" stroke="#3a2e26" stroke-width="1.5"/><ellipse cx="5" cy="-5" rx="5.5" ry="3.4" transform="rotate(30 5 -5)" fill="#fff" opacity=".85" stroke="#3a2e26" stroke-width="1.5"/><ellipse cx="0" cy="1" rx="3.6" ry="6" fill="#ffc533" stroke="#3a2e26" stroke-width="1.8"/></g>`
    : `<text x="28" y="50" text-anchor="middle" font-family="Caveat, cursive" font-weight="700" font-size="24" fill="#3a2e26" fill-opacity=".35">?</text>`;
  return `<svg viewBox="0 0 56 66" aria-hidden="true"><rect x="13" y="3" width="30" height="9" rx="2" fill="#c9a978" stroke="#3a2e26" stroke-width="2.5"/><path d="M15 12 h26 q9 4 9 14 v26 q0 11 -11 11 h-22 q-11 0 -11 -11 v-26 q0 -10 9 -14z" fill="rgba(222,240,248,.7)" stroke="#3a2e26" stroke-width="2.5"/>${inside}<path d="M13 25 v22" stroke="#fff" stroke-width="3.5" stroke-linecap="round" opacity=".85"/></svg>`;
}
function fillIcons(root = document) { for (const el of root.querySelectorAll('[data-icon]')) el.innerHTML = ICON[el.dataset.icon] || ''; }
fillIcons();

function toast(html) { const t = $('toast'); t.innerHTML = `<div class="scrap">${html}</div>`; t.classList.remove('show'); void t.offsetWidth; t.classList.add('show'); }

let shownHops = -1;
function updateHud() {
  const [t, ap] = STOP_TIME[levelIdx];
  $('hudLevel').textContent = `Stop ${levelIdx + 1} · ${t} ${ap} · ${level.name}`;
  $('hudGoal').textContent = level.goal;
  $('note').classList.toggle('done', won);
  // footprints: dashed outlines for par, filled prints for hops taken
  const n = Math.max(hops, level.par), MAX = 7;
  let html = '';
  for (let i = 0; i < Math.min(n, MAX); i++) {
    if (i < hops) html += FOOT('used' + (i >= level.par ? ' over' : '') + (i === hops - 1 && hops !== shownHops ? ' new' : ''));
    else html += FOOT_PAR;
  }
  if (n > MAX) html += `<span class="more">+${n - MAX}</span>`;
  $('hudFeet').innerHTML = html;
  shownHops = hops;
  $('hudHops').textContent = `${hops} ${hops === 1 ? 'hop' : 'hops'} · par ${level.par}`;
  const caught = flyFound || !!save.levels[levelIdx]?.fly;
  $('hudFly').innerHTML = jarSVG(caught);
  $('hudFly').classList.toggle('caught', caught);
}
function refreshTitle() {
  $('titleStars').textContent = totalStars();
  $('titleFlies').textContent = totalFlies();
  $('muteIcon').innerHTML = save.muted ? ICON.mute : ICON.sound;
  $('muteLabel').textContent = save.muted ? 'sound off' : 'sound on';
}
const isUnlocked = (i) => i === 0 || !!save.levels[i - 1]?.done;
function renderLevels() {
  $('lvStars').textContent = `${totalStars()}/24`;
  const list = $('lvGrid'); list.innerHTML = '';
  const firstOpen = LEVELS.findIndex((_, i) => isUnlocked(i) && !save.levels[i]?.done);
  LEVELS.forEach((L, i) => {
    const rec = save.levels[i] || {}, open = isUnlocked(i), done = !!rec.done, next = i === firstOpen;
    const li = document.createElement('li');
    const b = document.createElement('button');
    b.className = 'stop' + (done ? ' done' : '') + (next ? ' next' : '') + (open ? '' : ' locked');
    b.setAttribute('aria-label', `Stop ${i + 1}: ${L.name}${open ? '' : ' (locked)'}`);
    const [t, ap] = STOP_TIME[i];
    const stars = [0, 1, 2].map((k) => `<span class="${k < (rec.stars || 0) ? '' : 'off'}">${ICON.star}</span>`).join('');
    b.innerHTML = `<span class="time">${t}<small>${ap}</small></span>
      <span class="dot">${done ? ICON.check : next ? frogFace(currentSkin()) : ''}</span>
      <span class="what"><span class="nm"></span><span class="gl"></span></span>
      <span class="status">${done ? `<span class="visited">VISITED</span><span class="mini-stars">${stars}</span>` : ''}${rec.fly ? `<span class="jar-mini">${jarSVG(true)}</span>` : ''}</span>`;
    b.querySelector('.nm').textContent = L.name;
    b.querySelector('.gl').textContent = open ? L.goal : 'later…';
    b.addEventListener('click', () => { if (!open) { sfx.deny(); return; } sfx.click(); startLevel(i); });
    li.appendChild(b); list.appendChild(li);
  });
  const nextEl = list.querySelector('.next');
  if (nextEl) requestAnimationFrame(() => nextEl.scrollIntoView({ block: 'center' }));
}
function openLevels() {
  state = 'levels';
  renderLevels();
  show('title', false); show('hud', false); show('win', false); show('levels', true);
  $('hint').classList.remove('show');
}
function startLevel(i) {
  loadLevel(i);
  state = 'play';
  shownHops = -1;
  show('levels', false); show('title', false); show('win', false); show('hud', true);
  const note = $('note'); note.classList.remove('flutter'); void note.offsetWidth; note.classList.add('flutter');
  updateHud();
  $('hint').classList.toggle('show', !save.seenHint);
  setTimeout(() => sfx.ribbit(), 300);
}

/* The win postcard: its photo is a real snapshot of the moment you won */
let wantSnap = false, snapURL = '';
function winLevel() {
  won = true;
  const stars = hops <= level.par ? 3 : hops <= level.par + 2 ? 2 : 1;
  const prev = save.levels[levelIdx] || {};
  const hadFly = !!prev.fly;
  save.levels[levelIdx] = { done: true, stars: Math.max(prev.stars || 0, stars), fly: hadFly || flyFound, best: Math.min(prev.best ?? 99, hops) };
  persist();
  sfx.win(); setTimeout(() => sfx.ribbit(), 500);
  confetti(frogBody.position);
  updateHud();
  setTimeout(() => { wantSnap = true; }, 380);
  setTimeout(() => {
    if (state !== 'play' || !won) return;
    state = 'win';
    $('winPhoto').src = snapURL || '';
    const cap = $('winCaption'); cap.textContent = '';
    cap.append('Greetings from', document.createElement('br'), `${level.name}!`);
    const small = document.createElement('small'); small.textContent = `stop ${levelIdx + 1} · ${STOP_TIME[levelIdx].join(' ')}`; cap.prepend(small);
    $('winStars').innerHTML = [0, 1, 2].map((k) => `<span class="${k < stars ? 'on' : ''}">${ICON.star}</span>`).join('');
    $('stampFace').innerHTML = frogFace(currentSkin());
    $('pmStop').textContent = `STOP ${levelIdx + 1}`;
    const p = level.par, hs = `${hops} hop${hops === 1 ? '' : 's'}`;
    const lines = [
      hops < p ? `Did it in ${hs}. Under par?!` : hops === p ? `Did it in ${hs}. Right on par!` : hops <= p + 2 ? `Took ${hs} (par ${p}). So close!` : `Took ${hs}. Par is ${p}, but who's counting?`,
      flyFound ? 'Caught the golden fly too!' : hadFly ? 'Already got this stop\'s fly.' : 'Heard a golden fly buzzing somewhere…',
    ];
    const msg = $('winMsg'); msg.textContent = '';
    for (const l of lines) { const el = document.createElement('p'); el.textContent = l; msg.appendChild(el); }
    const sign = document.createElement('p'); sign.className = 'sign'; sign.textContent = `love, ${currentSkin().name} x`; msg.appendChild(sign);
    $('nextBtn').textContent = levelIdx === LEVELS.length - 1 ? 'Home time' : 'Next stop';
    show('win', true); show('hud', false);
  }, 1300);
}

/* Wardrobe: a sheet of die-cut stickers */
function openShop() { renderShop(); show('shop', true); }
function renderShop() {
  $('shopStars').textContent = totalStars();
  const grid = $('skinGrid'); grid.innerHTML = '';
  for (const s of SKINS) {
    const open = skinUnlocked(s), on = save.skin === s.id;
    const el = document.createElement('button');
    el.className = 'sticker' + (on ? ' on' : '') + (open ? '' : ' locked');
    el.setAttribute('aria-label', `${s.name}${open ? '' : ' (locked)'}`);
    const req = on ? 'wearing!' : open ? 'tap to wear' : s.flies ? `${ICON.fly} all ${s.flies}` : `${ICON.star} ${s.need}`;
    el.innerHTML = `${frogFace(s, !open)}<span class="sn"></span><span class="sr">${req}</span>`;
    el.querySelector('.sn').textContent = s.name;
    el.addEventListener('click', () => {
      if (!open) { sfx.deny(); el.classList.remove('shake'); void el.offsetWidth; el.classList.add('shake'); return; }
      save.skin = s.id; persist(); equipSkin(s.id); frog.squashV = 8; sfx.ribbit(); renderShop();
    });
    grid.appendChild(el);
  }
}

/* Slingshot overlay while aiming */
const pullSvg = $('pull');
function drawPull() {
  if (!aim.active) { pullSvg.innerHTML = ''; return; }
  const p = aim.power, sx = aim.sx, sy = aim.sy, cx = aim.cx ?? sx, cy = aim.cy ?? sy;
  const label = p < 0.06 ? 'pull back…' : p < 0.35 ? 'little hop' : p < 0.65 ? 'hop!' : p < 0.9 ? 'big hop!' : 'MEGA hop!!';
  const ty = sy - 46 - p * 10;
  pullSvg.innerHTML = `<circle cx="${sx}" cy="${sy}" r="30" fill="rgba(251,244,228,.35)" stroke="#3a2e26" stroke-width="3" stroke-dasharray="7 6"/>
    <line x1="${sx}" y1="${sy}" x2="${cx}" y2="${cy}" stroke="#3a2e26" stroke-width="10" stroke-linecap="round"/>
    <line x1="${sx}" y1="${sy}" x2="${cx}" y2="${cy}" stroke="#d9452b" stroke-width="4.5" stroke-linecap="round"/>
    <circle cx="${cx}" cy="${cy}" r="${15 + p * 5}" fill="#d9452b" stroke="#3a2e26" stroke-width="3"/>
    <text x="${sx}" y="${ty}" text-anchor="middle" transform="rotate(-4 ${sx} ${ty})" font-size="${26 + p * 10}">${label}</text>`;
}

const onBtn = (id, fn) => $(id).addEventListener('click', (e) => { e.stopPropagation(); unlockAudio(); sfx.click(); fn(); });
onBtn('playBtn', () => { if (totalStars() === 0) startLevel(0); else openLevels(); });
onBtn('skinsBtn', openShop);
onBtn('shopClose', () => { show('shop', false); refreshTitle(); });
onBtn('muteBtn', () => { save.muted = !save.muted; persist(); refreshTitle(); });
onBtn('levelsBack', () => { state = 'title'; show('levels', false); show('title', true); refreshTitle(); loadLevel(0); });
onBtn('hudBack', openLevels);
onBtn('hudReset', () => { loadLevel(levelIdx); state = 'play'; shownHops = -1; updateHud(); });
onBtn('replayBtn', () => startLevel(levelIdx));
onBtn('winLevels', openLevels);
onBtn('nextBtn', () => { if (levelIdx < LEVELS.length - 1) startLevel(levelIdx + 1); else openLevels(); });
document.addEventListener('visibilitychange', () => { if (document.hidden && actx) actx.suspend(); else if (actx) actx.resume(); });
document.addEventListener('gesturestart', (e) => e.preventDefault());

function resize() {
  const w = window.innerWidth, h = window.innerHeight;
  renderer.setSize(w, h, false);
  camera.aspect = w / h;
  camera.updateProjectionMatrix();
  if (level) frameCamera(false);
}
window.addEventListener('resize', resize);

/* ---------------- Main loop ---------------- */
let time = 0, last = performance.now();
const tmpQ = new THREE.Quaternion();

function update(dt) {
  time += dt;
  if (state === 'play' || state === 'win' || state === 'title' || state === 'levels') world.step(1 / 60, dt, 4);

  for (const o of objs) { if (o.mesh) { o.mesh.position.copy(o.body.position); o.mesh.quaternion.copy(o.body.quaternion); } }
  if (levelFx) levelFx(dt);

  // frog
  const p = frogBody.position, v = frogBody.velocity;
  frog.still = v.length() < 0.25 ? frog.still + dt : 0;
  if (p.y < -3) {
    resetFrog();
    if (state === 'play') { sfx.whoops(); toast('Whoops!<small>back to the start</small>'); }
  }
  frogRoot.position.set(p.x, p.y - FROG_R, p.z);
  frogRoot.rotation.y = frog.yaw;
  const speed = v.length();
  const airborne = !canLaunchQuick();
  const pitch = airborne && speed > 1 ? clamp(Math.atan2(v.y, Math.hypot(v.x, v.z)) * 0.5, -0.6, 0.6) : 0;
  frogTilt.rotation.x = lerp(frogTilt.rotation.x, pitch, Math.min(1, dt * 10));
  frog.squashV += (-frog.squash * 160 - frog.squashV * 9) * dt;
  frog.squash += frog.squashV * dt;
  let crouch = aim.active ? -aim.power * 0.35 : 0;
  const s = clamp(frog.squash * 0.07 + crouch + (airborne ? 0 : Math.sin(time * 3) * 0.02), -0.45, 0.45);
  frogSquash.scale.set(FROG_SCALE * (1 - s * 0.55), FROG_SCALE * (1 + s), FROG_SCALE * (1 - s * 0.55));
  // blink
  frog.blinkT -= dt;
  const blink = frog.blinkT < 0.12 && frog.blinkT > 0 ? 0.1 : 1;
  for (const e of frogEyes) e.scale.y = blink;
  if (frog.blinkT < 0) frog.blinkT = rand(2, 5);

  if (aim.active) { if (canLaunch()) showTrajectory(); else { aim.active = false; hideAim(); } }

  // golden fly
  if (flyMesh) {
    const [fx, fy, fz] = level.fly;
    flyMesh.position.set(fx + Math.sin(time * 1.3) * 0.25, fy + Math.sin(time * 2.2) * 0.15, fz + Math.cos(time * 1.1) * 0.25);
    flyMesh.rotation.y = time * 2;
    const flap = Math.sin(time * 45) * 0.7;
    flyMesh.userData.w[0].rotation.x = flap; flyMesh.userData.w[1].rotation.x = -flap;
    flyMesh.visible = !flyFound;
    if (!flyFound && state === 'play' && Math.min(flyMesh.position.distanceTo(frogRoot.position), flyMesh.position.distanceTo(tmpV.set(p.x, p.y, p.z))) < 0.8) {
      flyFound = true;
      sfx.fly(); sparkle(flyMesh.position.x, flyMesh.position.y, flyMesh.position.z, 18);
      toast('Golden fly!<small>into the jar it goes</small>');
      if (won || save.levels[levelIdx]?.done) { save.levels[levelIdx].fly = true; persist(); }
      updateHud();
    }
  }

  // goal
  if (state === 'play' && !won && checkFn) {
    if (checkFn()) { winHold += dt; if (winHold > 0.45) winLevel(); } else winHold = 0;
  }

  // camera: gentle drift toward the frog
  if (level) {
    lookAt.lerp(tmpV.copy(camTarget).lerp(frogRoot.position, 0.22), Math.min(1, dt * 2.5));
    camera.position.lerp(tmpV2.copy(camPos).add(tmpV3.copy(frogRoot.position).sub(camTarget).multiplyScalar(0.12)), Math.min(1, dt * 2.5));
    if (state === 'title') {
      // slow orbit behind the title screen
      const a = time * 0.12, d = camPos.distanceTo(camTarget);
      camera.position.set(camTarget.x + Math.sin(a) * d * 0.75, camPos.y, camTarget.z + Math.cos(a) * d * 0.75);
    }
    camera.lookAt(lookAt);
  }
  updateParticles(dt);
}
const tmpV = new THREE.Vector3(), tmpV2 = new THREE.Vector3(), tmpV3 = new THREE.Vector3();
function canLaunchQuick() {
  for (const c of world.contacts) {
    if (c.bi === frogBody && -c.ni.y > 0.45) return true;
    if (c.bj === frogBody && c.ni.y > 0.45) return true;
  }
  return false;
}

function frame(now) {
  const dt = Math.min(0.05, (now - last) / 1000);
  last = now;
  update(dt);
  renderer.render(scene, camera);
  if (wantSnap) { wantSnap = false; try { snapURL = canvas.toDataURL('image/jpeg', 0.82); } catch { snapURL = ''; } }
  requestAnimationFrame(frame);
}

resize();
loadLevel(0);
refreshTitle();
requestAnimationFrame(frame);

// Test hook (only with ?debug): run levels headlessly
if (new URLSearchParams(location.search).has('debug')) {
  window.__fd = {
    LEVELS, save, get state() { return state; }, get objs() { return objs; }, frogBody, world, aim, camera, launch, loadLevel, setState(s) { state = s; }, get won() { return won; }, startLevel,
    trial(i, shots) {
      // shots: [[yawDeg, power], ...]; returns whether the goal is met
      loadLevel(i); state = 'play';
      for (const [yaw, power] of shots) {
        let wait = 0;
        frog.still = 0;
        for (let k = 0; k < 20; k++) world.step(1 / 60); // settle onto the ground, like real play
        while (!canLaunch() && wait < 600) { world.step(1 / 60); wait++; }
        const yr = yaw * DEG;
        launch(new THREE.Vector3(Math.sin(yr), 0, -Math.cos(yr)), power);
        let hold = 0;
        for (let k = 0; k < 360; k++) {
          world.step(1 / 60);
          if (level.fly) { const f = level.fly, q = frogBody.position; window.__flyMin = Math.min(window.__flyMin ?? 99, Math.hypot(q.x - f[0], q.y - FROG_R - f[1], q.z - f[2])); }
          if (frogBody.position.y < -3) return { ok: false, fell: true };
          if (checkFn()) { hold++; if (hold > 25) return { ok: true }; } else hold = 0;
        }
      }
      return { ok: false, frog: [frogBody.position.x, frogBody.position.y, frogBody.position.z] };
    },
  };
}
