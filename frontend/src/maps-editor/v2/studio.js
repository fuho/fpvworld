import { approach } from './tunnels.js';
import * as T from 'three';
import { OrbitControls } from 'three/addons/controls/OrbitControls.js';
import { startTestFly } from '../test-fly.js';
import {
  defaults,
  limits,
  palette,
  masks,
  surface,
  kinds,
  styles,
  siteDefaults,
  keyForBake,
  flightDoc,
  sample,
  readRecipe,
} from './recipe.js';
import { overlays, previewMesh } from './terrain.js';
import { buildScene, fingerprint } from './runtime.js';
import { gateAt, scenic, markers } from './course.js';
import { frameView, street } from './views.js';
import './studio.css';

const $ = (id) => document.getElementById(id);
const svg = (d) =>
  `<svg width="21" height="21" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linecap="round" stroke-linejoin="round"><path d="${d}"/></svg>`;
const stages = ['Terrain', 'Water', 'Flora', 'Towns', 'Paint', 'Race'];
const icons = [
  'M2 19L10 4l5 9 2-4 5 10H2M7 10l3 2 3-2',
  'M12 2C8 8 5 10 5 15a7 7 0 0 0 14 0c0-5-3-7-7-13M9 15q0 3 3 3',
  'M12 2l-6 9h3l-5 7h16l-5-7h3L12 2M12 18v4',
  'M3 11l9-8 9 8M5 10v11h14V10M10 21v-7h4v7',
  'M4 20q0-7 6-5l9-12 3 3-11 11q0 5-9 5zM10 15l2 2',
  'M5 22V3l14 3-14 7',
];
const options = (list, current) =>
  list.map((v) => `<option ${v === current ? 'selected' : ''}>${v}</option>`).join('');
const buttons = (list, current) =>
  list
    .map(
      (v) =>
        `<button data-action="${v}" class="${current === v ? 'selected' : ''}">${palette[v] ? `<i class="swatch" style="background:${palette[v]}"></i>` : ''}${v}</button>`,
    )
    .join('');
document.title = 'World Studio · FPV';
document.body.className = 'studio';
document.body.innerHTML = `
<nav><div class="brand">${svg('M1 18L9 4l8 14M6 18l6-10 3-4 8 14H1')} World Studio <small>V2</small></div>
<a href="/maps/editor">Classic editor</a><div class="space"></div><button id="undo">↶ Undo</button><button id="redo">↷ Redo</button>
<button id="open">Open</button><input id="file" type="file" accept=".json" hidden><button id="save">Save recipe</button><button id="fly" aria-label="Test Fly" disabled>▶ &nbsp; Test Fly</button></nav>
<main><aside><div id="stages">${stages.map((s, i) => `<button>${svg(icons[i])}${s}</button>`).join('')}</div>
<div id="inspector"></div><div id="metrics">Preparing world…</div></aside>
<div id="scene"><div id="pins"></div>
<div id="analysis" class="float">${svg('M2 8l10-5 10 5-10 5L2 8M2 12l10 5 10-5M2 16l10 5 10-5')}<select aria-label="Layer" id="layer">${options(overlays)}</select><div id="scale">Low<i></i>High</div></div>
<div id="fps" class="float">— fps</div>
<div id="view" class="float">${buttons(['Aerial', 'Valley', 'Street', 'Grove'], 'Aerial')}</div></div></main>
<footer><span id="status" role="status">Starting worker…</span><div class="space"></div><span id="help"></span><span>1,024 × 1,024 m</span></footer>`;
const scene = new T.Scene(),
  camera = new T.PerspectiveCamera(54, 1, 0.15, 3000);
const renderer = new T.WebGLRenderer({ antialias: true, powerPreference: 'high-performance' });
renderer.shadowMap.enabled = true;
renderer.shadowMap.type = T.PCFShadowMap;
renderer.shadowMap.autoUpdate = false;
const canvas = renderer.domElement;
$('scene').prepend(canvas);
const controls = new OrbitControls(camera, canvas);
controls.minDistance = 2;
controls.maxDistance = 1600;
controls.maxPolarAngle = Math.PI * 0.54;
scene.background = new T.Color(0xc9dce1);
scene.fog = new T.FogExp2(0xc9dce1, 0.00059);
const sun = new T.DirectionalLight(0xffebce, 2.4);
sun.position.set(-380, 560, 245);
sun.castShadow = true;
Object.assign(sun.shadow.camera, {
  left: -665,
  right: 665,
  bottom: -665,
  top: 665,
  near: 1,
  far: 1700,
});
sun.shadow.mapSize.set(2048, 2048);
sun.shadow.normalBias = 0.25;
sun.shadow.bias = -0.00015;
scene.add(sun, new T.HemisphereLight(0xe4f2ff, 0xd3beac, 1.49));
const sky = new T.Mesh(
  new T.SphereGeometry(1950, 32, 16),
  new T.ShaderMaterial({
    side: T.BackSide,
    depthWrite: false,
    vertexShader:
      'varying vec3 dir; void main(){dir=position-cameraPosition;gl_Position=projectionMatrix*modelViewMatrix*vec4(position,1.);}',
    fragmentShader: `varying vec3 dir;void main(){
 vec3 n=normalize(dir);float t=smoothstep(-.05,.64,n.y);
 vec3 c=mix(vec3(.64,.77,.82),vec3(.113,.351,.697),t);
 c+=vec3(.86,.65,.41)*pow(max(0.,dot(n,normalize(vec3(-.6,.65,.4)))),24.);
 gl_FragColor=vec4(c,1.);
 #include <colorspace_fragment>
 }`,
  }),
);
scene.add(sky);
new ResizeObserver(() => {
  const w = $('scene').clientWidth,
    h = $('scene').clientHeight;
  if (!w || !h) return;
  renderer.setSize(w, h, false);
  camera.aspect = w / h;
  camera.updateProjectionMatrix();
}).observe($('scene'));

let recipe = structuredClone(defaults),
  bake,
  terrainView,
  objects,
  spawn,
  preview;
let stage = 0,
  mode = 'orbit',
  layer = 'meadow',
  radius = 18,
  selected = 0,
  id = 0,
  flying = false,
  busy = false;
const undo = [],
  redo = [];
const status = (message) => {
  $('status').textContent = message;
};
const worker = new Worker(new URL('./genesis.worker.js', import.meta.url), { type: 'module' });
function dispose(root) {
  if (!root) return;
  scene.remove(root);
  root.traverse((o) => {
    o.geometry?.dispose();
    o.material?.dispose();
    if (o.isInstancedMesh) o.dispose();
  });
}
function clearPreview() {
  dispose(preview);
  preview = null;
  if (terrainView) terrainView.land.visible = true;
}
function showLayer() {
  if (!terrainView) return;
  const active = $('layer').selectedIndex;
  terrainView.layer.value = active;
  $('scale').style.display = active ? 'block' : 'none';
  objects.group.visible = !active && !preview;
  terrainView.lake.visible = !active && !preview;
  sun.castShadow = !active;
  renderer.shadowMap.needsUpdate = true;
}
$('layer').onchange = showLayer;
function historyButtons() {
  $('undo').disabled = !undo.length;
  $('redo').disabled = !redo.length;
}
function remember() {
  undo.push(structuredClone(recipe));
  if (undo.length > 48) undo.shift();
  redo.length = 0;
  historyButtons();
}
let requested;
function generate() {
  requested = performance.now();
  busy = true;
  $('fly').disabled = true;
  status('Generating landscape…');
  worker.postMessage({ id: ++id, recipe });
}
function fail(message) {
  clearPreview();
  showLayer();
  status(message);
  console.error(message);
}
worker.onerror = (e) => fail(e.message);
worker.onmessage = ({ data }) => {
  if (data.id !== id) return;
  if (data.error) {
    fail(data.error);
    return;
  }
  if (data.preview) {
    clearPreview();
    if (terrainView) {
      terrainView.land.visible = false;
      terrainView.lake.visible = false;
      objects.group.visible = false;
    }
    preview = previewMesh(data.preview);
    scene.add(preview);
    status(`Erosion · ${data.age} / ${recipe.age}`);
    return;
  }
  clearPreview();
  if (terrainView) {
    dispose(terrainView.land);
    dispose(terrainView.lake);
    dispose(objects.group);
    terrainView.dispose();
  }
  if (recipe.suggest) {
    recipe.sites = structuredClone(data.plan.sites);
    delete recipe.suggest;
  }
  bake = data;
  ({ view: terrainView, objects } = buildScene(data, recipe));
  refreshGates();
  spawn = street(bake);
  scene.add(terrainView.land, terrainView.lake, objects.group);
  showLayer();
  // Submit a tiny warmup pass so the driver sees the close vegetation
  // shaders and near instance buffers before the first camera change.
  if (!document.body.dataset.revision && objects.group.visible && camera.position.y > 335) {
    const near = camera.clone();
    near.position.set(0, 180, 110);
    near.lookAt(0, 0, 0);
    renderer.setScissor(0, 0, 1, 1);
    renderer.setScissorTest(true);
    renderer.shadowMap.needsUpdate = false;
    renderer.render(scene, near);
    renderer.setScissorTest(false);
    renderer.shadowMap.needsUpdate = true;
  }
  const view = $('view').querySelector('.selected')?.dataset.action;
  if (view) switchView(view === 'Tunnel' && !data.plan.tunnels.length ? 'Aerial' : view);
  const { houses, roads, tunnels } = data.plan;
  const bridges = roads.flatMap((r) => r.bridges).length;
  const ms = performance.now() - requested;
  $('metrics').innerHTML =
    `<b>${(data.trees.length / 6).toLocaleString('en-US')}</b> trees · <b>${houses.length}</b> ${houses.length === 1 ? 'house' : 'houses'}<br><b>${bridges}</b> ${bridges === 1 ? 'bridge' : 'bridges'} · <b>${tunnels.length}</b> tunnels<br>Worker <b>${data.ms.toFixed(0)} ms</b> · Bake <b>${ms.toFixed(0)} ms</b>`;
  status(data.fresh ? 'Landscape generated' : 'Settlements updated · terrain cached');
  busy = false;
  $('fly').disabled = false;
  if (stage === 3 || stage === 5) inspector();
  document.body.dataset.revision = id;
};
function switchView(name) {
  if (!bake && name !== 'Aerial') return;
  frameView(camera, controls, name, bake, spawn);
  $('view').innerHTML = buttons(
    ['Aerial', 'Valley', 'Street', 'Grove', ...(bake?.plan.tunnels.length ? ['Tunnel'] : [])],
    name,
  );
}
$('view').onclick = (e) => {
  if (e.target.dataset.action) switchView(e.target.dataset.action);
};
switchView('Aerial');
controls.addEventListener('start', () =>
  $('view').querySelector('.selected')?.classList.remove('selected'),
);
function shiftHistory(from, to) {
  if (!from.length || flying) return;
  if (stage === 5) mode = 'orbit';
  const prior = recipe;
  to.push(recipe);
  recipe = from.pop();
  selected = 0;
  historyButtons();
  inspector();
  if (!busy && terrainView && keyForBake(prior) === keyForBake(recipe)) {
    terrainView.repaint(recipe.strokes);
    refreshGates();
    status('Paint history restored');
  } else generate();
}
$('undo').onclick = () => shiftHistory(undo, redo);
$('redo').onclick = () => shiftHistory(redo, undo);
window.addEventListener('keydown', (e) => {
  if (flying || e.target.tagName === 'INPUT') return;
  if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === 'z') {
    e.preventDefault();
    $(e.shiftKey ? 'redo' : 'undo').click();
  }
  if (e.key === 'Escape') {
    mode = 'orbit';
    inspector();
  }
});
$('save').onclick = () => {
  const link = document.createElement('a');
  link.href = URL.createObjectURL(new Blob([JSON.stringify(recipe)], { type: 'application/json' }));
  link.download = `world-${recipe.seed}.json`;
  link.click();
  setTimeout(() => URL.revokeObjectURL(link.href), 1000);
};
$('open').onclick = () => $('file').click();
$('file').onchange = async (e) => {
  try {
    const file = e.target.files[0];
    if (!file) return;
    if (file.size > 4000000) throw Error('Recipe exceeds 4 MB');
    const next = readRecipe(await file.text());
    remember();
    recipe = next;
    selected = 0;
    mode = 'orbit';
    inspector();
    generate();
  } catch (err) {
    status(err.message);
  } finally {
    e.target.value = '';
  }
};
const currentSites = () => (recipe.sites.length ? recipe.sites : (bake?.plan.sites ?? []));
function explicit() {
  if (!recipe.sites.length) recipe.sites = structuredClone(currentSites());
  return recipe.sites[selected];
}
function knob(key, title, value = recipe[key]) {
  const [min, max, step] = key === 'brushSize' ? [3, 96, 1] : limits[key];
  return `<label>${title}<output>${value}</output><input aria-label="${title}" type="range" data-key="${key}" min="${min}" max="${max}" step="${step}" value="${value}"></label>`;
}
function towns() {
  const sites = currentSites();
  selected = Math.min(selected, Math.max(0, sites.length - 1));
  const site = sites[selected];
  $('pins').innerHTML = sites
    .map(
      (s, i) =>
        `<button class="${i === selected ? 'selected' : ''}" data-index="${i}" aria-label="Select site ${i + 1}">${i + 1}</button>`,
    )
    .join('');
  return `<h2>Settlements</h2><p>Choose a pin or add a center on dry ground. Poor sites support fewer houses.</p>
 ${knob('growth', 'Growth timeline')}
 <div class="grid">${buttons(['orbit', 'add', 'move', 'suggest'], mode)}</div>
 ${
   site
     ? `<label>Center<select data-key="selected">${options(
         sites.map((_, i) => 'Site ' + (i + 1)),
         'Site ' + (selected + 1),
       )}</select></label>
 <label>Archetype<select data-key="kind">${options(kinds, site.kind)}</select></label>
 ${knob('population', 'Target population', site.population)}${knob('speed', 'Growth rate', site.speed)}
 <details id="site-advanced"><summary>Architecture & roads</summary>
 <label>Style<select data-key="style">${options(styles, site.style)}</select></label>
 ${knob('radius', 'Town radius · m', site.radius)}${knob('reuse', 'Road reuse', site.reuse)}</details>
 <div class="grid">${buttons([site.locked ? 'unlock' : 'lock', 'remove'])}</div>`
     : ''
 }`;
}
let gateMesh,
  chosenGate = 0;
function refreshGates() {
  dispose(gateMesh);
  gateMesh = markers(recipe.gates ?? []);
  if (gateMesh) scene.add(gateMesh);
}
function racePanel() {
  const gates = recipe.gates ?? [];
  chosenGate = Math.min(chosenGate, Math.max(0, gates.length - 1));
  const gate = gates[chosenGate];
  $('pins').innerHTML = gates
    .map(
      (_, i) =>
        `<button class="gate-pin ${i === chosenGate ? 'selected' : ''}" data-index="${i}">${i + 1}</button>`,
    )
    .join('');
  return `<h2>Race / Export</h2><p>Click the landscape to add gates in order. Select a pin to adjust its heading and elevation.</p>
 <button data-action="scenic">Auto-route scenic course</button>
 <div class="grid">${buttons(['orbit', 'add', ...(gate ? ['move', 'delete'] : [])], mode)}</div>
 ${
   gate
     ? `<label>Gate<select data-key="gate">${options(
         gates.map((_, i) => 'Gate ' + (i + 1)),
         'Gate ' + (chosenGate + 1),
       )}</select></label>
 <label>Elevation · m<input type="number" step=".1" min="-500" max="1000" data-key="elevation" value="${gate.center[2].toFixed(1)}"></label>
 <label>Heading · °<input type="number" min="-360" max="360" step="1" data-key="heading" value="${Math.round((gate.yaw_rad * 180) / Math.PI)}"></label>
 <label>Radius · m<input type="number" min=".5" max="6" step=".1" data-key="size" value="${gate.radius_m.toFixed(1)}"></label>`
     : ''
 }
 <p>Opens a new tab with the current recipe. Race timing requires at least two gates.</p>
 <div class="exports"><button data-action="main">Fly in Main Sim</button>
 <button class="primary" data-action="race" ${gates.length < 2 ? 'disabled' : ''}>Send to Race</button></div>`;
}
function inspector() {
  const advanced = $('site-advanced')?.open;
  if (terrainView) terrainView.cursor.z = 0;
  $('pins').replaceChildren();
  for (const [i, b] of [...$('stages').children].entries())
    b.classList.toggle('selected', stage === i);
  let body;
  if (stage === 0)
    body = `<h2>Landform</h2><p>Shape the underlying rock. Ridges and valleys guide the drainage network.</p>
 <label>Seed<div class="row"><input aria-label="Seed" type="number" min="0" max="4294967295" data-key="seed" value="${recipe.seed}"><button data-action="shuffle" title="New seed">⤨</button></div></label>
 <button data-action="bore">Island tunnel preset</button>
 <label>Setting<select data-key="frame">${options(['valley', 'island', 'continental'], recipe.frame)}</select></label>
 ${knob('uplift', 'Uplift')}${knob('scale', 'Feature scale')}${knob('ridge', 'Ridge intensity')}
 <details><summary>Weathering</summary>${knob('resistance', 'Rock resistance')}${knob('wind', 'Wind strength')}${knob('direction', 'Wind direction °')}</details>`;
  if (stage === 1)
    body = `<h2>Water & erosion</h2><p>Rain cuts through exposed strata. Higher flow widens streams and fills basins to their spillways.</p>
 ${knob('age', 'Erosion passes')}${knob('rain', 'Rainfall')}<div class="grid">${buttons(['Flow', 'Hardness'])}</div>`;
  if (stage === 2)
    body = `<h2>Plant ecology</h2><p>Soil, slope, shelter and water access favor different species. Use Paint for local changes.</p>
 ${knob('forest', 'Tree density')}<div class="grid">${buttons(['Fertility', 'Moisture'])}</div>`;
  if (stage === 3) body = towns();
  if (stage === 4)
    body = `<h2>Surface & masks</h2><p>Drag on terrain to paint. Masks and sculpting update when you release.</p>
 <div class="row">${buttons(['orbit', 'brush'], mode)}</div>
 ${knob('brushSize', 'Radius · m', radius)}
 <div class="grid">${buttons(Object.keys(palette), layer)}</div><div class="eyebrow">Sculpt & masks</div><div class="grid">${buttons(masks, layer)}</div>`;
  if (stage === 5) body = racePanel();
  $('inspector').innerHTML =
    `<div class="eyebrow">0${stage + 1} &nbsp; / &nbsp; ${stages[stage]}</div>` + body;
  if (advanced && $('site-advanced')) $('site-advanced').open = true;
  controls.mouseButtons.LEFT = mode === 'orbit' ? T.MOUSE.ROTATE : null;
  canvas.style.cursor = mode === 'orbit' ? 'grab' : 'crosshair';
  $('help').textContent =
    mode === 'orbit'
      ? 'Drag to orbit · Right drag to pan · Scroll to zoom'
      : 'Left click to edit · Esc to orbit · Right drag to pan';
}
$('stages').onclick = (e) => {
  const b = e.target.closest('button');
  if (!b) return;
  stage = [...$('stages').children].indexOf(b);
  mode = stage === 4 ? 'brush' : 'orbit';
  if (stage === 4 || stage === 5) {
    $('layer').selectedIndex = 0;
    showLayer();
  }
  inspector();
};
$('pins').onclick = (e) => {
  if (stage === 5) chosenGate = Number(e.target.dataset.index);
  else selected = Number(e.target.dataset.index);
  inspector();
};
$('inspector').oninput = (e) => {
  const k = e.target.dataset.key;
  if (e.target.type === 'range') {
    e.target.previousElementSibling.value = e.target.value;
    if (k === 'brushSize') radius = +e.target.value;
  }
};
$('inspector').onchange = (e) => {
  const el = e.target,
    k = el.dataset.key;
  if (k === 'brushSize') return;
  if (k === 'selected') {
    selected = el.selectedIndex;
    inspector();
    return;
  }
  if (!el.checkValidity() || el.value === '') {
    inspector();
    return;
  }
  if (stage === 5) {
    if (k === 'gate') chosenGate = el.selectedIndex;
    else {
      remember();
      const g = recipe.gates[chosenGate];
      if (k === 'elevation') g.center[2] = +el.value;
      if (k === 'heading') g.yaw_rad = (+el.value * Math.PI) / 180;
      if (k === 'size') g.radius_m = +el.value;
      refreshGates();
    }
    inspector();
    return;
  }
  remember();
  const obj = ['kind', 'population', 'speed', 'style', 'reuse', 'radius'].includes(k)
    ? explicit()
    : recipe;
  obj[k] = el.tagName === 'SELECT' ? el.value : +el.value;
  if (k === 'frame') {
    recipe.sites = recipe.sites.filter((s) => s.locked);
    recipe.suggest = true;
    selected = 0;
  }
  generate();
};
$('inspector').onclick = (e) => {
  const a = e.target.closest('button')?.dataset.action;
  if (!a) return;
  if (stage === 5) {
    if (busy || !bake) return;
    if (a === 'main' || a === 'race') {
      try {
        const json = JSON.stringify(recipe);
        readRecipe(json);
        sessionStorage.setItem('fpv.studio.v2', json);
        if (navigator.webdriver)
          document.body.dataset.studio = JSON.stringify(fingerprint(bake, terrainView, objects));
        const tab = window.open('/?studio=' + a, '_blank');
        if (!tab) throw Error('Allow popups to open the simulator');
        tab.opener = null;
      } catch (e) {
        status(e.message);
      }
      return;
    }
    if (a === 'scenic' || a === 'delete') {
      remember();
      if (a === 'scenic') {
        recipe.gates = scenic(bake);
        chosenGate = 0;
      } else recipe.gates.splice(chosenGate, 1);
      refreshGates();
      mode = 'orbit';
    } else mode = a;
    inspector();
    return;
  }
  if (overlays.includes(a)) {
    $('layer').value = a;
    showLayer();
    return;
  }
  if (['orbit', 'add', 'move', 'brush'].includes(a)) mode = a;
  else if (Object.hasOwn(palette, a) || masks.includes(a)) {
    mode = 'brush';
    layer = a;
    if (surface({ layer })) {
      $('layer').selectedIndex = 0;
      showLayer();
    }
  } else {
    if (a === 'remove' && currentSites()[selected].locked) {
      status('Unlock this center first');
      return;
    }
    remember();
    if (a === 'bore') {
      recipe = { ...structuredClone(defaults), seed: 1, frame: 'island' };
      selected = 0;
    }
    if (a === 'shuffle') recipe.seed = crypto.getRandomValues(new Uint32Array(1))[0];
    if (a === 'suggest') {
      recipe.sites = currentSites().filter((s) => s.locked);
      if (recipe.sites.length) recipe.suggest = true;
      selected = 0;
    }
    if (a === 'remove') {
      explicit();
      recipe.sites.splice(selected, 1);
      selected = 0;
    }
    if (a === 'lock' || a === 'unlock') explicit().locked = a === 'lock';
    generate();
  }
  inspector();
};
const ray = new T.Raycaster(),
  ndc = new T.Vector2();
function hit(e) {
  const b = canvas.getBoundingClientRect();
  ndc.set(((e.clientX - b.left) / b.width) * 2 - 1, 1 - ((e.clientY - b.top) / b.height) * 2);
  ray.setFromCamera(ndc, camera);
  const p = ray.intersectObject(terrainView.land, false)[0]?.point;
  return p ? [Math.round(p.x * 10) / 10, Math.round(-p.z * 10) / 10] : null;
}
let stroke;
function dab(p) {
  const prev = stroke.points.at(-1);
  if (prev && Math.hypot(p[0] - prev[0], p[1] - prev[1]) < radius * 0.18) return;
  if (prev && !surface(stroke)) {
    const n = Math.ceil(Math.hypot(p[0] - prev[0], p[1] - prev[1]) / (radius * 0.35));
    for (let i = 1; i < n; i++)
      stroke.points.push(p.map((v, j) => prev[j] + ((v - prev[j]) * i) / n));
  }
  stroke.points.push(p);
  terrainView.paint({ ...stroke, points: prev ? [prev, p] : [p] });
}
canvas.addEventListener('pointerdown', (e) => {
  if (e.button !== 0 || mode === 'orbit' || busy || flying || !bake) return;
  const p = hit(e);
  if (!p) return;
  if (mode === 'brush') {
    if (
      recipe.strokes.length >= 1024 ||
      recipe.strokes.reduce((n, s) => n + s.points.length, 0) >= 50000
    ) {
      status('Recipe stroke limit reached');
      return;
    }
    remember();
    stroke = { layer, radius, points: [] };
    canvas.setPointerCapture(e.pointerId);
    dab(p);
    return;
  }
  const [x, y] = p;
  if (stage === 5) {
    if (mode === 'add' && recipe.gates?.length >= 128) return status('Maximum of 128 gates');
    remember();
    const gates = (recipe.gates ??= []);
    if (mode === 'add') {
      const prev = gates.at(-1);
      const yaw = prev ? Math.atan2(x - prev.center[0], y - prev.center[1]) : 0;
      if (gates.length === 1) prev.yaw_rad = yaw;
      chosenGate = gates.push(gateAt(bake, x, y, yaw)) - 1;
    } else {
      const g = gates[chosenGate];
      g.center = gateAt(bake, x, y, g.yaw_rad, g.radius_m).center;
      mode = 'orbit';
    }
    refreshGates();
    inspector();
    return;
  }
  if (sample(bake.water, x, y) > sample(bake.ground, x, y)) {
    status('Place the center on dry ground');
    return;
  }
  if (mode === 'add' && currentSites().length >= 12) {
    status('Maximum of 12 centers');
    return;
  }
  if (mode === 'move' && (!currentSites()[selected] || currentSites()[selected].locked)) {
    status('Select an unlocked center');
    return;
  }
  remember();
  const site = explicit();
  if (mode === 'add') selected = recipe.sites.push({ x, y, ...siteDefaults }) - 1;
  else Object.assign(site, { x, y });
  mode = 'orbit';
  inspector();
  generate();
});
canvas.addEventListener('pointermove', (e) => {
  if (busy || flying || !terrainView || mode !== 'brush') return;
  const p = hit(e);
  if (!p) {
    terrainView.cursor.z = 0;
    return;
  }
  terrainView.cursor.set(p[0], -p[1], radius);
  if (stroke) dab(p);
});
canvas.addEventListener('pointerleave', () => {
  if (terrainView) terrainView.cursor.z = 0;
});
function finishStroke() {
  if (!stroke) return;
  const remaining = 50000 - recipe.strokes.reduce((n, s) => n + s.points.length, 0);
  const clipped = stroke.points.length > remaining;
  if (clipped) stroke.points.length = remaining;
  recipe.strokes.push(stroke);
  if (clipped) terrainView.repaint(recipe.strokes);
  if (!surface(stroke)) generate();
  else status(`Painted ${stroke.layer} · ${recipe.strokes.length} strokes`);
  stroke = null;
}
canvas.addEventListener('pointerup', finishStroke);
canvas.addEventListener('pointercancel', finishStroke);
$('fly').onclick = async () => {
  if (!bake || busy || flying) return;
  $('layer').selectedIndex = 0;
  showLayer();
  terrainView.cursor.z = 0;
  delete $('scene').dataset.flight;
  flying = true;
  controls.enabled = false;
  document.body.classList.add('fly');
  await startTestFly(
    flightDoc(bake),
    scene,
    $('scene'),
    () => {
      flying = false;
      controls.enabled = true;
      document.body.classList.remove('fly');
    },
    renderer,
    {
      spawn:
        $('view').querySelector('.selected')?.dataset.action === 'Tunnel'
          ? approach(bake.plan.tunnels[0], 7)
          : spawn,
      gates: recipe.gates,
      colliders: objects.colliders,
      onFrame: ({ agl, position, crashed }) => {
        $('scene').dataset.flight = JSON.stringify({ agl, position, crashed });
      },
    },
  );
};
let last = performance.now(),
  frames = 0;
const pin = new T.Vector3();
function animate(now) {
  requestAnimationFrame(animate);
  if (objects) objects.breeze.value.z = now * 0.0019;
  if (terrainView) terrainView.time.value = now * 0.001;
  if (!flying) {
    renderer.render(scene, camera);
    const labels = [];
    if ((stage === 3 || stage === 5) && bake)
      for (const button of $('pins').children) {
        const i = button.dataset.index;
        if (stage === 5) {
          const [x, y, z] = recipe.gates[i].center;
          pin.set(x, z, -y).project(camera);
        } else {
          const site = currentSites()[i];
          if (!site) continue;
          pin.set(site.x, sample(bake.ground, site.x, site.y) + 2, -site.y).project(camera);
        }
        button.hidden = pin.z > 1 || pin.z < -1;
        button.style.left = (pin.x + 1) * 50 + '%';
        let offset = 0;
        if (stage === 5 && !button.hidden) {
          const x = pin.x * canvas.width * 0.5,
            y = -pin.y * canvas.height * 0.5;
          while (labels.some(([a, b]) => Math.abs(a - x) < 24 && Math.abs(b - y + offset) < 24))
            offset += 25;
          labels.push([x, y - offset]);
          button.style.setProperty('--stem', offset + 'px');
        }
        button.style.top = 'calc(' + (1 - pin.y) * 50 + '% - ' + offset + 'px)';
      }
  }
  frames++;
  if (now - last > 650) {
    $('fps').textContent = Math.round((1000 * frames) / (now - last)) + ' fps';
    $('fps').title =
      `${renderer.info.render.calls} calls · ${renderer.info.render.triangles} triangles`;
    frames = 0;
    last = now;
  }
}
historyButtons();
inspector();
generate();
requestAnimationFrame(animate);
