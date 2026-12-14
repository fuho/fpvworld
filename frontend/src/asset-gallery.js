// Asset library / gallery page (route: /assets or /library).
//
// Lists every procedural generator in world-assets.js and shows the selected
// one in a single orbitable 3D viewport with a 1 m axis triad and a 1 m grid
// for scale, a live bounding-box readout, a seed re-roll, and a collider
// wireframe overlay (which doubles as a sanity check on each generator's
// physics shapes). One renderer, one asset at a time — cheap and snappy.

import * as THREE from 'three';
import { OrbitControls } from 'three/addons/controls/OrbitControls.js';
import { REG, CAT_ORDER } from './asset-catalog.js';
import { registerWindow, isWindowOpen, toggleWindow } from './window-chrome.js';
import { buildColliderGroup, SHAPES, inspectAsset } from './asset-inspection.js';

// --- THREE setup -------------------------------------------------------------
const canvas = document.getElementById('gl');
const renderer = new THREE.WebGLRenderer({ canvas, antialias: true, alpha: true });
renderer.setPixelRatio(Math.min(2, window.devicePixelRatio));
renderer.shadowMap.enabled = true;
renderer.shadowMap.type = THREE.PCFSoftShadowMap;

const scene = new THREE.Scene();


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
  new THREE.ShadowMaterial({ opacity: 0.32 }),
);
ground.receiveShadow = true;
ground.position.y = -0.001;
scene.add(ground);

// 1 m grid (each cell = 1 m) and 1 m axis triad at the origin
const grid = new THREE.GridHelper(80, 80, 0x7c91ae, 0x536379);
grid.material.transparent = true;
grid.material.opacity = 0.43;
grid.material.depthWrite = false;
scene.add(grid);
const axes = new THREE.AxesHelper(1); // each axis is exactly 1 metre long
axes.material.depthTest = false;
axes.renderOrder = 999;
scene.add(axes);

const $ = id => document.getElementById(id);
const button = id => $('btn-' + id);
const seedInput = $('seed');
const list = $('list');
const search = $('search');
const pressed = (el, on) => el.setAttribute('aria-pressed', String(on));
const write = (key, value) => { $('info-' + key).textContent = value.toLocaleString('en-US'); };
let entry, model, overlay, bounds;
let showModel = true, showColliders = false, isolate = null;
const inspector = 'asset-inspector';
const infoState = () => { pressed(button('info'), isWindowOpen(inspector)); resize(); };
registerWindow($('info'), {
  id: inspector, title: 'Asset inspector', defaultSize: { width: 266 },
  defaultPos: { right: 16, top: 95 }, startOpen: window.innerWidth >= 920,
  persistOpen: true, onOpen: infoState, onClose: infoState,
});

function resize() {
  const w = Math.max(1, canvas.clientWidth), h = Math.max(1, canvas.clientHeight);
  renderer.setSize(w, h, false);
  // Leave space for the floating inspector on desktop.
  const inset = isWindowOpen(inspector) && w > 680 ? 275 : 0;
  camera.setViewOffset(w, h, inset / 2, 0, w, h);
}
new ResizeObserver(resize).observe(canvas);
infoState();

function frame(view = 'iso') {
  if (!bounds) return;
  const center = bounds.getCenter(new THREE.Vector3());
  const size = bounds.getSize(new THREE.Vector3());
  const radius = Math.max(0.42, size.length() * 0.5);
  const free = canvas.clientWidth - (isWindowOpen(inspector) && canvas.clientWidth > 680 ? 280 : 0);
  const ratio = Math.min(1, free / Math.max(1, canvas.clientHeight));
  const distance = radius * 2.85 / Math.max(0.16, ratio);
  const dir = { iso: [0.85, 0.52, 1.25], side: [1, 0, 0], top: [0, 1, 0.00001], front: [0, 0, -1] }[view];
  // Flush residual damping before restoring an exact pose.
  controls.enableDamping = false;
  controls.update(0);
  controls.target.copy(center);
  camera.position.copy(center).addScaledVector(new THREE.Vector3(...dir).normalize(), distance);
  camera.near = Math.min(0.05, radius / 100);
  camera.far = Math.max(200, distance * 15);
  camera.updateProjectionMatrix();
  controls.update(0);
  controls.enableDamping = true;
  sun.target.position.copy(center);
  sun.position.copy(center).addScaledVector(new THREE.Vector3(-1, 2, 1), radius * 1.5);
  const extent = radius * 1.6;
  Object.assign(sun.shadow.camera, {
    left: -extent, right: extent, top: extent, bottom: -extent, far: radius * 8,
  });
  sun.shadow.camera.updateProjectionMatrix();
  for (const el of $('views').children) pressed(el, el.id === 'view-' + view);
}
scene.add(sun.target);
controls.addEventListener('start', () => {
  for (const el of $('views').children) pressed(el, false);
});

function sync() {
  model.visible = showModel;
  overlay.visible = showColliders;
  for (const solid of overlay.children) solid.visible = !isolate || solid.name === isolate;
  for (const el of $('shape-types').children) pressed(el, showColliders && isolate === el.dataset.type);
  const state = { model: showModel, col: showColliders, grid: grid.visible, axes: axes.visible, spin: controls.autoRotate };
  for (const [key, on] of Object.entries(state)) pressed(button(key), on);
  const empty = !showModel && (!showColliders || !overlay.children.length);
  $('notice').hidden = !empty;
  $('notice').textContent = showColliders ? 'This asset has no collision shapes.' : 'Press M for the model or C for colliders.';
}

function updateInfo(stats) {
  const { types, model: data } = stats;
  write('name', entry.label);
  write('cat', entry.category);
  write('mode', entry.seeded ? 'Seeded' : 'Fixed');
  write('lines', entry.fn + '()');
  const values = bounds.getSize(new THREE.Vector3()).toArray();
  $('info-size').innerHTML = values.map((v, i) => '<span class="axis-' + i + '">' + v.toFixed(2) + '</span>').join(' × ') + ' m';
  for (const [key, value] of Object.entries(data)) write(key, value);
  write('col', overlay.children.length + (overlay.children.length === 1 ? ' shape' : ' shapes'));
  write('wire', stats.overlay.triangles);
  write('excess', overlay.children.length ? stats.excess.toFixed(2) + ' m' : '—');
  $('shape-types').replaceChildren();
  for (const [type, color] of Object.entries(SHAPES)) {
    const el = document.createElement('button');
    el.dataset.type = type;
    el.style.setProperty('--swatch', color);
    el.innerHTML = type[0].toUpperCase() + type.slice(1) + '<b>' + (types[type] ?? 0) + '</b>';
    el.disabled = !types[type];
    el.title = 'Isolate ' + type + ' shapes. Click again to show all.';
    el.onclick = () => {
      isolate = isolate === type ? null : type;
      showColliders = true;
      sync();
    };
    $('shape-types').append(el);
  }
}

function discard(root) {
  if (!root) return;
  scene.remove(root);
  const geos = new Set(), materials = new Set();
  root.traverse(o => {
    if (o.geometry) geos.add(o.geometry);
    if (o.material && root === model) for (const m of [o.material].flat()) materials.add(m);
    if (o.isInstancedMesh) o.dispose();
  });
  for (const g of geos) g.dispose();
  // Only one model is live here. Three re-uploads shared materials on reuse.
  for (const m of materials) m.dispose();
}

function loadAsset(next, seed = Number(seedInput.value), reframe = true) {
  seed = Math.max(0, Math.min(2147483647, Math.trunc(seed) || 0));
  const result = next.make(seed);
  const shapes = buildColliderGroup(result.colliders);
  const stats = inspectAsset(result.group, shapes);
  discard(model);
  discard(overlay);
  if (entry !== next || !stats.types[isolate]) isolate = null;
  entry = next;
  model = result.group;
  overlay = shapes;
  scene.add(model, overlay);
  seedInput.value = seed;
  seedInput.disabled = button('reroll').disabled = !entry.seeded;
  bounds = stats.bounds;
  updateInfo(stats);
  if (reframe) frame();
  sync();
}

let rows = [];
function select(index) {
  const row = rows[index];
  if (!row) return;
  loadAsset(row.entry);
  highlight();
  row.scrollIntoView({ block: 'nearest' });
}

function highlight() {
  list.removeAttribute('aria-activedescendant');
  for (const row of rows) {
    const on = row.entry === entry;
    row.classList.toggle('active', on);
    row.setAttribute('aria-selected', String(on));
    if (on) list.setAttribute('aria-activedescendant', row.id);
  }
}

function buildList() {
  list.replaceChildren();
  rows = [];
  const term = search.value.trim().toLowerCase();
  for (const category of CAT_ORDER) {
    const matches = REG.filter(e => e.category === category &&
      [e.label, e.fn, category].some(s => s.toLowerCase().includes(term)));
    if (!matches.length) continue;
    const title = document.createElement('div');
    title.className = 'group-label';
    title.innerHTML = category + '<span>' + matches.length + '</span>';
    list.append(title);
    for (const e of matches) {
      const row = document.createElement('div');
      row.className = 'item';
      row.entry = e;
      row.dataset.fn = e.fn;
      row.id = 'row-' + e.fn;
      row.setAttribute('role', 'option');
      row.textContent = e.label;
      const index = rows.length;
      row.onclick = () => { list.focus({ preventScroll: true }); select(index); };
      rows.push(row);
      list.append(row);
    }
  }
  $('hdr-count').textContent = term ? rows.length + '/' + REG.length : REG.length;
  if (!rows.length) list.textContent = 'No matches';
  list.scrollTop = 0;
  highlight();
}
search.oninput = buildList;
function move(step) {
  const at = rows.findIndex(row => row.entry === entry);
  select(at < 0 ? (step > 0 ? 0 : rows.length - 1) : Math.max(0, Math.min(rows.length - 1, at + step)));
}

function stopOrbit() { controls.autoRotate = false; }
for (const el of $('views').children) el.onclick = () => { stopOrbit(); frame(el.id.slice(5)); sync(); };
const actions = {
  grid: () => { grid.visible = !grid.visible; },
  axes: () => { axes.visible = !axes.visible; },
  model: () => { showModel = !showModel; },
  col: () => { showColliders = !showColliders; isolate = null; },
  spin: () => {
    controls.autoRotate = !controls.autoRotate;
    if (controls.autoRotate) {
      if (controls.getPolarAngle() < 0.03) frame();
      for (const el of $('views').children) pressed(el, false);
    }
  },
  info: () => toggleWindow(inspector),
  reroll: () => {
    if (!entry.seeded) return;
    let seed = Math.floor(Math.random() * 1000000);
    const old = Number(seedInput.value);
    if (seed === old || (entry.fn === 'createSquareGate' && (seed & 3) === (old & 3))) {
      seed = (seed + 1) % 1000000;
    }
    loadAsset(entry, seed, false);
  },
  reset: () => {
    stopOrbit();
    isolate = null;
    showModel = grid.visible = axes.visible = true;
    showColliders = false;
    loadAsset(entry, 1);
  },
};
for (const [id, fn] of Object.entries(actions)) button(id).onclick = () => { fn(); sync(); };
seedInput.onchange = () => loadAsset(entry, Number(seedInput.value), false);
seedInput.onkeydown = e => { if (e.key === 'Enter') seedInput.blur(); };


// Use the simulator menu styles without booting its flight input handlers.
const menus = {
  File: [['Simulator', '/'], ['Map editor', '/maps/editor.html'], ['Drone builder', '/builder.html']],
  Asset: [['Search', () => search.select(), '/'], ['Previous asset', () => move(-1), '↑'],
    ['Next asset', () => move(1), '↓'], ['Re-roll seed', 'reroll', 'R'], ['Reset asset', 'reset', '0']],
  View: [['Model', 'model', 'M'], ['Colliders', 'col', 'C'], ['Grid', 'grid', 'G'], ['Axes', 'axes', 'A'],
    ['Auto-spin', 'spin', 'Space'], ['Asset inspector', 'info', 'I']],
  Camera: [['Fit perspective', () => $('view-iso').click(), 'F'], ['Front', () => $('view-front').click()],
    ['Side', () => $('view-side').click()], ['Top', () => $('view-top').click()]],
};
let openMenu;
function closeMenu() {
  if (!openMenu) return;
  openMenu.btn.setAttribute('aria-expanded', 'false');
  openMenu.drop.classList.remove('open');
  openMenu = null;
}
for (const [label, items] of Object.entries(menus)) {
  const btn = document.createElement('button'), drop = document.createElement('div');
  btn.textContent = label;
  btn.className = 'menu-group';
  btn.setAttribute('aria-expanded', 'false');
  drop.className = 'menu-dropdown';
  $('menu-bar-inner').append(btn, drop);
  btn.onclick = () => {
    const closing = openMenu?.btn === btn;
    closeMenu();
    if (closing) return;
    openMenu = { btn, drop };
    btn.setAttribute('aria-expanded', 'true');
    drop.replaceChildren();
    for (const [text, handler, shortcut] of items) {
      const link = typeof handler === 'string' && handler.startsWith('/');
      const el = document.createElement(link ? 'a' : 'button');
      const target = typeof handler === 'string' && !link ? button(handler) : null;
      el.className = 'menu-item';
      const check = target?.getAttribute('aria-pressed') === 'true' ? '✓' : '';
      el.innerHTML = '<span class="mi-check">' + check + '</span>' + text + '<span class="mi-key">' + (shortcut ?? '') + '</span>';
      if (link) el.href = handler;
      else {
        el.disabled = !!target?.disabled;
        el.onclick = () => { closeMenu(); if (target) target.click(); else handler(); };
      }
      drop.append(el);
    }
    drop.style.left = Math.min(window.innerWidth - 216, btn.getBoundingClientRect().left) + 'px';
    drop.classList.add('open');
  };
}
document.addEventListener('pointerdown', e => { if (!e.target.closest('#menu-bar')) closeMenu(); });
document.addEventListener('keydown', e => {
  if (e.ctrlKey || e.altKey || e.metaKey) return;
  if (openMenu) {
    if (e.key === 'Escape') { openMenu.btn.focus(); closeMenu(); }
    if (['ArrowUp', 'ArrowDown'].includes(e.key)) {
      e.preventDefault();
      const options = [...openMenu.drop.querySelectorAll('a,button:enabled')];
      const index = options.indexOf(document.activeElement);
      options.at(index < 0 ? (e.key === 'ArrowDown' ? 0 : -1) :
        (index + (e.key === 'ArrowDown' ? 1 : -1)) % options.length).focus();
    }
    return;
  }
  if (e.target === seedInput) return;
  if (['ArrowDown', 'ArrowUp'].includes(e.key)) {
    e.preventDefault();
    move(e.key === 'ArrowDown' ? 1 : -1);
    return;
  }
  if (e.target === search) {
    if (e.key === 'Enter' && rows.length) {
      if (!rows.some(row => row.entry === entry)) select(0);
      list.focus();
    }
    return;
  }
  if (e.key === ' ' && e.target.tagName === 'BUTTON') return;
  const shortcut = { m: 'model', c: 'col', g: 'grid', a: 'axes', i: 'info', ' ': 'spin', r: 'reroll', 0: 'reset' };
  const key = e.key.toLowerCase();
  if (key === '/') search.select();
  else if (key === 'f') $('view-iso').click();
  else if (key === 'Home') select(0);
  else if (key === 'End') select(rows.length - 1);
  else if (shortcut[key]) button(shortcut[key]).click();
  else return;
  e.preventDefault();
});

buildList();
select(0);
let last = performance.now();
function animate(now) {
  controls.update(Math.min(0.1, (now - last) / 1000));
  last = now;
  renderer.render(scene, camera);
  requestAnimationFrame(animate);
}
requestAnimationFrame(animate);
