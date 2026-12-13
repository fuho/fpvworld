// Asset library / gallery page (route: /assets or /library).
//
// Lists every procedural generator in world-assets.js and shows the selected
// one in a single orbitable 3D viewport with a 1 m axis triad and a 1 m grid
// for scale, a live bounding-box readout, a seed re-roll, and a collider
// wireframe overlay (which doubles as a sanity check on each generator's
// physics shapes). One renderer, one asset at a time — cheap and snappy.

import * as THREE from 'three';
import { OrbitControls } from 'three/addons/controls/OrbitControls.js';
import * as assets from './world-assets.js';

// --- registry: every generator + its category + how to invoke it -------------
// Most generators are createX(seed, params). A couple need bespoke args; those
// carry a `make(seed)` override. Category drives the sidebar grouping.
const REG = [
  // original 16
  ['createTree', 'nature'],
  ['createRocks', 'nature'],
  ['createGrassField', 'nature'],
  ['createHayBales', 'nature'],
  ['createBuilding', 'buildings'],
  ['createContainer', 'buildings'],
  ['createCar', 'vehicles'],
  ['createTractor', 'vehicles'],
  ['createExcavator', 'vehicles'],
  ['createBus', 'vehicles'],
  ['createPowerPole', 'infrastructure'],
  ['createWireSpan', 'infrastructure', (s) => assets.createWireSpan([-5, 6, 0], [5, 6, 0], { sag: 1.0 })],
  ['createFence', 'infrastructure'],
  ['createWaterTower', 'infrastructure'],
  ['createBridge', 'infrastructure'],
  ['createPipeTunnel', 'infrastructure'],
  ['createStreetlight', 'infrastructure'],
  ['createSquareGate', 'race'],
  ['createFlagPylon', 'race'],
  // sprint blitz: race & freestyle
  ['createHoopGate', 'race'],
  ['createLadderGate', 'race'],
  ['createLimboGate', 'race'],
  ['createSlalomFlag', 'race'],
  ['createStartFinishArch', 'race'],
  ['createPylonGate', 'race'],
  ['createCheckpointBanner', 'race'],
  ['createBandoWall', 'freestyle'],
  ['createDiveTube', 'freestyle'],
  // verticality
  ['createChimney', 'verticality'],
  ['createSmokestack', 'verticality'],
  ['createAntennaTower', 'verticality'],
  ['createCrane', 'verticality'],
  ['createWindTurbine', 'verticality'],
  ['createDutchWindmill', 'verticality'],
  ['createGrainSilo', 'verticality'],
  ['createCoolingTower', 'verticality'],
  // dressing
  ['createBarrels', 'dressing'],
  ['createPallets', 'dressing'],
  ['createDumpster', 'dressing'],
  ['createBillboard', 'dressing'],
  ['createRoadSign', 'dressing'],
  ['createBush', 'dressing'],
  ['createPicnicTable', 'dressing'],
  ['createTrafficCones', 'dressing'],
  ['createBollards', 'dressing'],
  // island / water
  ['createPalmTree', 'island'],
  ['createDock', 'island'],
  ['createSmallBoat', 'island'],
  ['createLighthouse', 'island'],
  // bando / warehouse
  ['createConcreteColumn', 'bando'],
  ['createMetalGirder', 'bando'],
  ['createWarehouseShell', 'bando',
    (s) => assets.createWarehouseShell(s, { w: 20, d: 30, wallH: 7 })],
  ['createRustedPipe', 'bando'],
  ['createDebrisPile', 'bando'],
].filter(([fn]) => typeof assets[fn] === 'function')
 .map(([fn, category, make]) => ({
   fn, category, make,
   label: fn.replace(/^create/, '').replace(/([a-z])([A-Z])/g, '$1 $2'),
 }));

const CAT_ORDER = ['race', 'freestyle', 'verticality', 'nature', 'buildings',
  'infrastructure', 'vehicles', 'dressing', 'island', 'bando'];

// --- THREE setup -------------------------------------------------------------
const canvas = document.getElementById('gl');
const renderer = new THREE.WebGLRenderer({ canvas, antialias: true });
renderer.setPixelRatio(window.devicePixelRatio);
renderer.shadowMap.enabled = true;
renderer.shadowMap.type = THREE.PCFSoftShadowMap;

const scene = new THREE.Scene();
scene.background = new THREE.Color(0x0a0c10);

const camera = new THREE.PerspectiveCamera(50, 1, 0.05, 2000);
camera.position.set(6, 4, 8);

const controls = new OrbitControls(camera, canvas);
controls.enableDamping = true;
controls.dampingFactor = 0.08;

// lighting — mirrors renderer.js _setupScene() at a fixed noon-ish key light
scene.add(new THREE.AmbientLight(0xffffff, 0.45));
scene.add(new THREE.HemisphereLight(0xbfd8ff, 0x3a4233, 0.7));
const sun = new THREE.DirectionalLight(0xfff4e0, 1.2);
sun.position.set(8, 14, 6);
sun.castShadow = true;
sun.shadow.mapSize.set(2048, 2048);
sun.shadow.camera.near = 0.5;
sun.shadow.camera.far = 80;
Object.assign(sun.shadow.camera, { left: -25, right: 25, top: 25, bottom: -25 });
sun.shadow.normalBias = 0.05;
scene.add(sun);

// ground disc to catch shadows + read scale against the grid
const ground = new THREE.Mesh(
  new THREE.CircleGeometry(60, 64).rotateX(-Math.PI / 2),
  new THREE.MeshLambertMaterial({ color: 0x161b16 }),
);
ground.receiveShadow = true;
ground.position.y = -0.001;
scene.add(ground);

// 1 m grid (each cell = 1 m) and 1 m axis triad at the origin
const grid = new THREE.GridHelper(40, 40, 0x3a4150, 0x222831);
scene.add(grid);
const axes = new THREE.AxesHelper(1); // each axis is exactly 1 metre long
axes.material.depthTest = false;
axes.renderOrder = 999;
scene.add(axes);

// holders we swap per-asset
let current = null;          // THREE.Group for the asset
let colliderGroup = null;    // wireframe overlay
let showColliders = false;
let autoSpin = false;

// --- collider visualisation --------------------------------------------------
// Colliders are authored in physics frame (x east, y north, z up). Inverse of
// threeToPhys: phys [px,py,pz] -> three [px, pz, -py].
const physToThree = (p) => new THREE.Vector3(p[0], p[2], -p[1]);
const COL_MAT = new THREE.MeshBasicMaterial({ color: 0x19f0a5, wireframe: true, transparent: true, opacity: 0.6 });

function buildColliderGroup(colliders) {
  const g = new THREE.Group();
  for (const c of colliders || []) {
    if (c.type === 'sphere') {
      const m = new THREE.Mesh(new THREE.SphereGeometry(c.radius, 10, 8), COL_MAT);
      m.position.copy(physToThree(c.center));
      g.add(m);
    } else if (c.type === 'box') {
      const m = new THREE.Mesh(
        new THREE.BoxGeometry(c.half[0] * 2, c.half[2] * 2, c.half[1] * 2), COL_MAT);
      m.position.copy(physToThree(c.center));
      m.rotation.y = -(c.yaw || 0); // yaw about physics-up -> three-up
      g.add(m);
    } else if (c.type === 'capsule') {
      const a = physToThree(c.a), b = physToThree(c.b);
      const len = a.distanceTo(b);
      const m = new THREE.Mesh(new THREE.CapsuleGeometry(c.radius, Math.max(len, 1e-4), 4, 8), COL_MAT);
      m.position.copy(a.clone().add(b).multiplyScalar(0.5));
      // CapsuleGeometry is y-aligned; rotate to span a->b
      m.quaternion.setFromUnitVectors(new THREE.Vector3(0, 1, 0), b.clone().sub(a).normalize());
      g.add(m);
    }
  }
  return g;
}

// --- load an asset -----------------------------------------------------------
function loadAsset(entry, seed) {
  if (current) { scene.remove(current); disposeTree(current); }
  if (colliderGroup) { scene.remove(colliderGroup); disposeTree(colliderGroup); colliderGroup = null; }

  let result;
  try {
    result = entry.make ? entry.make(seed) : assets[entry.fn](seed);
  } catch (e) {
    console.error('generator failed:', entry.fn, e);
    document.getElementById('info-name').textContent = entry.label + ' (error)';
    return;
  }
  current = result.group;
  scene.add(current);

  colliderGroup = buildColliderGroup(result.colliders);
  colliderGroup.visible = showColliders;
  scene.add(colliderGroup);

  // size readout (three frame: x width, y height, z depth)
  const box = new THREE.Box3().setFromObject(current);
  const size = new THREE.Vector3(); box.getSize(size);
  const center = new THREE.Vector3(); box.getCenter(center);

  document.getElementById('info-name').textContent = entry.label;
  document.getElementById('info-cat').textContent = entry.category;
  document.getElementById('info-size').innerHTML =
    `<span class="dim-x">${size.x.toFixed(2)}</span>×` +
    `<span class="dim-y">${size.y.toFixed(2)}</span>×` +
    `<span class="dim-z">${size.z.toFixed(2)}</span> m`;
  document.getElementById('info-col').textContent =
    (result.colliders ? result.colliders.length : 0) + ' shape(s)';
  document.getElementById('info-lines').textContent = entry.fn + '()';

  frameCamera(box, center);
}

function frameCamera(box, center) {
  const size = new THREE.Vector3(); box.getSize(size);
  const radius = Math.max(size.length() * 0.6, 1.2);
  // keep orbit target at the object's centre, pull camera back to fit
  controls.target.copy(center);
  const dir = new THREE.Vector3(1, 0.7, 1).normalize();
  camera.position.copy(center.clone().add(dir.multiplyScalar(radius * 2.4)));
  camera.near = Math.max(radius / 100, 0.02);
  camera.far = radius * 100;
  camera.updateProjectionMatrix();
  controls.update();
}

function disposeTree(obj) {
  obj.traverse((o) => {
    if (o.geometry) o.geometry.dispose();
    // keep shared MAT materials alive; only dispose throwaway collider mats here
  });
}

// --- sidebar -----------------------------------------------------------------
const listEl = document.getElementById('list');
let activeEl = null;

function buildList(filter = '') {
  listEl.innerHTML = '';
  const f = filter.trim().toLowerCase();
  const byCat = new Map();
  for (const e of REG) {
    if (f && !e.label.toLowerCase().includes(f) && !e.fn.toLowerCase().includes(f)) continue;
    if (!byCat.has(e.category)) byCat.set(e.category, []);
    byCat.get(e.category).push(e);
  }
  const cats = [...byCat.keys()].sort((a, b) => CAT_ORDER.indexOf(a) - CAT_ORDER.indexOf(b));
  for (const cat of cats) {
    const lbl = document.createElement('div');
    lbl.className = 'group-label';
    lbl.textContent = `${cat} · ${byCat.get(cat).length}`;
    listEl.appendChild(lbl);
    for (const e of byCat.get(cat)) {
      const row = document.createElement('div');
      row.className = 'item';
      row.dataset.fn = e.fn;
      row.innerHTML = `<span>${e.label}</span>`;
      row.addEventListener('click', () => select(e, row));
      listEl.appendChild(row);
    }
  }
}

function select(entry, rowEl) {
  if (activeEl) activeEl.classList.remove('active');
  activeEl = rowEl; rowEl.classList.add('active');
  loadAsset(entry, currentSeed());
}

const currentSeed = () => parseInt(document.getElementById('seed').value, 10) || 0;
const activeEntry = () => (activeEl ? REG.find((e) => e.fn === activeEl.dataset.fn) : null);

// --- controls wiring ---------------------------------------------------------
document.getElementById('search').addEventListener('input', (e) => buildList(e.target.value));
const toggle = (btn, fn) => document.getElementById(btn).addEventListener('click', (ev) => {
  const on = ev.currentTarget.classList.toggle('on'); fn(on);
});
toggle('btn-grid', (on) => { grid.visible = on; });
toggle('btn-axes', (on) => { axes.visible = on; });
document.getElementById('btn-col').addEventListener('click', (ev) => {
  showColliders = ev.currentTarget.classList.toggle('on');
  if (colliderGroup) colliderGroup.visible = showColliders;
});
document.getElementById('btn-spin').addEventListener('click', (ev) => {
  autoSpin = ev.currentTarget.classList.toggle('on');
});
const reroll = () => { const e = activeEntry(); if (e) loadAsset(e, currentSeed()); };
document.getElementById('btn-reroll').addEventListener('click', reroll);
document.getElementById('seed').addEventListener('change', reroll);

document.getElementById('hdr-count').textContent = `${REG.length} generators`;

// --- resize + render loop ----------------------------------------------------
function resize() {
  const w = canvas.clientWidth, h = canvas.clientHeight;
  if (canvas.width !== w || canvas.height !== h) {
    renderer.setSize(w, h, false);
    camera.aspect = w / h;
    camera.updateProjectionMatrix();
  }
}
new ResizeObserver(resize).observe(canvas);

function animate() {
  requestAnimationFrame(animate);
  resize();
  if (autoSpin && current) current.rotation.y += 0.005;
  controls.update();
  renderer.render(scene, camera);
}

// boot: build list, select first entry
buildList();
const first = listEl.querySelector('.item');
if (first) select(REG.find((e) => e.fn === first.dataset.fn), first);
animate();
