import {
  worldPanel,
  renderingPanel,
  paintPanel,
  settlementPanel,
  waypoints,
  flightPanel,
  flightChecks,
  waterAudit,
} from './panels.js';
import { library, escapeText } from './library.js';
import { fitGrid, describeGrid, spacingOptions } from './sizing.js';
import { knob as control, impact, tools, siteKeys, readSlider, sliderValue } from './controls.js';
import { spawnIssue, preflight, reference, repair, gateIssue } from './preflight.js';
import {
  stats,
  district,
  lockConflicts,
  profile,
  watershed,
  catchmentMask,
  REJECT_COLORS,
  describe,
  resize,
} from './analysis.js';
import { approach } from './tunnels.js';
import * as T from 'three';
import { TerrainControls, bindings } from './navigation.js';
import { startTestFly, stopTestFly } from '../test-fly.js';
import {
  defaults,
  palette,
  masks,
  surface,
  kinds,
  styles,
  siteDefaults,
  keyForBake,
  contacts,
  surfaceZones,
  layoutKey,
  flightDoc,
  sample,
  readRecipe,
} from './recipe.js';
import { overlays, previewMesh } from './terrain.js';
import { buildScene, fingerprint } from './runtime.js';
import { gateAt, scenic, markers, directions, transitions, optimizeOrder } from './course.js';
import { frameView, fitMap } from './views.js';
import { previewStage, sketch, SHORT_DWELL, FULL_DWELL } from './preview.js';
import { toolbar, workspace, showPanel } from './workspace.js';
import { displayControls, applyVisibility } from './display.js';
import { brushFootprint } from './footprint.js';
import './studio.css';
import './workspace.css';

const $ = (id) => document.getElementById(id);
const svg = (d) =>
  `<svg width="21" height="21" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linecap="round" stroke-linejoin="round"><path d="${d}"/></svg>`;
let visibility = defaults.features;
function cameraButtons(data, selected) {
  const list = ['Aerial', 'Map'];
  if (visibility.roads && data?.plan.roads.some((r) => r.bridges.length)) list.push('Bridge');
  if (data) list.push('Launch');
  if (data?.trees.length && visibility.trees) list.push('Grove');
  if (data?.plan.tunnels.length && visibility.roads) list.push('Tunnel');
  const tips = {
    Aerial: 'Oblique overview of the landscape',
    Map: 'Fit the entire world with north up',
    Bridge: 'Visit the longest bridge',
    Launch: 'Look down the selected launch heading',
    Grove: 'Inspect a stand of trees at eye level',
    Tunnel: 'Look through the first tunnel portal',
  };
  return list
    .map(
      (name) =>
        `<button data-action="${name}" title="${tips[name]}" class="${selected === name ? 'selected' : ''}">${name}</button>`,
    )
    .join('');
}
const stages = ['Terrain', 'Water', 'Flora', 'Towns', 'Paint', 'Rendering', 'Race'];
const RACE = stages.indexOf('Race');
const icons = [
  'M2 19L10 4l5 9 2-4 5 10H2M7 10l3 2 3-2',
  'M12 2C8 8 5 10 5 15a7 7 0 0 0 14 0c0-5-3-7-7-13M9 15q0 3 3 3',
  'M12 2l-6 9h3l-5 7h16l-5-7h3L12 2M12 18v4',
  'M3 11l9-8 9 8M5 10v11h14V10M10 21v-7h4v7',
  'M4 20q0-7 6-5l9-12 3 3-11 11q0 5-9 5zM10 15l2 2',
  'M3 4h18v13H3zM8 21h8M12 17v4M7 12l3-4 3 3 2-2 3 4',
  'M5 22V3l14 3-14 7',
];
const options = (list, current) =>
  list.map((v) => `<option ${v === current ? 'selected' : ''}>${v}</option>`).join('');
const labels = {
  pad: 'Place pad',
  'auto pad': 'Reset pad',
  repair: 'Fix gate heights',
  alternative: 'Use clear pad',
  via: 'Add waypoint',
  'clear via': 'Clear waypoints',
  trace: 'Trace runoff',
  section: 'Cross section',
  suggest: 'Suggest sites',
  physical: 'Traction',
  'clear cover': 'Clear plants',
  reverse: 'Reverse course',
  regenerate: 'Rebuild gate',
  focus: 'Focus',
  lock: 'Lock center',
  unlock: 'Unlock center',
  parcels: 'Parcels',
};
const buttons = (list, current) =>
  list
    .map(
      (v) =>
        `<button data-action="${v}" class="${current === v ? 'selected' : ''}">${palette[v] ? `<i class="swatch" style="background:${palette[v]}"></i>` : ''}${labels[v] ?? v}</button>`,
    )
    .join('');
document.title = 'World Studio · FPV';
document.body.className = 'studio';
document.body.innerHTML = `
${toolbar(svg)}
<main><aside>
<div id="stages" role="group" aria-label="Editing stages">${stages.map((s, i) => `<button aria-label="${s}">${svg(icons[i])}${s}</button>`).join('')}</div>
<div id="failure" hidden><span id="reason"></span><button id="retry-save">Retry save</button> <button id="fork">Fork</button></div>
<div id="worker-error" hidden><span></span><button id="retry">Retry</button> <button id="revert">Revert</button></div>
<div id="scroll"><div id="inspector"></div></div>
<div id="steps"><button id="back"></button><span></span><button id="next"></button></div></aside>
<div id="scene"><div id="start-marker" hidden>Start</div><div id="pins"></div>
<div id="display"><div id="analysis" class="float">${svg('M2 8l10-5 10 5-10 5L2 8M2 12l10 5 10-5M2 16l10 5 10-5')}<select aria-label="Ground texture" title="Ground texture" id="layer">${options(overlays)}</select><div id="scale"></div><button id="clear-layer" aria-label="Return to landscape" title="Return to landscape" hidden>×</button></div>
<div id="visibility" class="float" role="group" aria-label="Included world features">${displayControls(svg)}</div>
<div class="report-tools"><button id="diagnostics" aria-controls="reports">${svg('M3 19V5M3 19h18M6 14l4-4 4 2 6-7')} Diagnostics</button><button id="review" hidden></button></div></div>
<div id="compass" class="float">↑ N</div>
<button id="compare" hidden></button>
<div id="feedback"><div id="readout" class="float" role="status" hidden></div>
<div id="tool" class="float" hidden><span></span><button id="done" title="Return to orbit (Esc)">Done</button></div></div>
<button id="exit-flight">Return to editor</button>
<div id="view" class="float">${cameraButtons(null, 'Aerial')}</div></div></main>
<div id="library"></div>
<div id="reports"><div id="report-body"></div><h3>World & performance</h3><div id="metrics">Preparing world…</div><span id="fps"></span></div>
<dialog id="dialog"></dialog>
<dialog id="guard"><form method="dialog"><h2>Keep your edits?</h2><p>Save a checkpoint in this world or use Branch to keep a separate copy. Discard removes the draft.</p><div class="row"><button value="save">Save</button><button value="branch">Branch</button><button value="discard">Discard</button><button value="cancel">Cancel</button></div></form></dialog>
<footer><span id="status" role="status">Starting worker…</span><div class="space"></div><span id="help"></span><span id="extent"></span></footer>`;
workspace();
const scene = new T.Scene(),
  perspective = new T.PerspectiveCamera(54, 1, 0.15, 9000),
  mapCamera = new T.OrthographicCamera(-1, 1, 1, -1, 0.1, 9000);
let camera = perspective;
const renderer = new T.WebGLRenderer({ antialias: true, powerPreference: 'high-performance' });
renderer.shadowMap.enabled = true;
renderer.shadowMap.type = T.PCFShadowMap;
renderer.shadowMap.autoUpdate = false;
const canvas = renderer.domElement;
$('scene').prepend(canvas);
const controls = new TerrainControls(camera, canvas, () => terrainView?.land, $('navigation'));
controls.addEventListener('preset', updateNavigation);
controls.minZoom = 0.65;
controls.maxZoom = 60;
controls.minDistance = 2;
controls.maxDistance = 6000;
controls.maxPolarAngle = Math.PI * 0.54;
scene.background = new T.Color(0x1e2d32);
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
  new T.SphereGeometry(7200, 32, 16),
  new T.ShaderMaterial({
    side: T.BackSide,
    depthWrite: false,
    vertexShader:
      'varying vec3 dir; void main(){dir=position;gl_Position=projectionMatrix*vec4(mat3(viewMatrix)*position,1.);gl_Position.z=gl_Position.w;}',
    fragmentShader: `varying vec3 dir;void main(){
 vec3 n=normalize(dir);float t=smoothstep(-.05,.64,n.y);
 vec3 c=mix(vec3(.64,.77,.82),vec3(.113,.351,.697),t);
 c+=vec3(.86,.65,.41)*pow(max(0.,dot(n,normalize(vec3(-.6,.65,.4)))),24.);
 gl_FragColor=vec4(c,1.);
 #include <colorspace_fragment>
 }`,
  }),
);
// The sky is camera-relative. Its far edge must never cut through a large overview.
sky.frustumCulled = false;
scene.add(sky);
new ResizeObserver(() => {
  const w = $('scene').clientWidth,
    h = $('scene').clientHeight;
  if (!w || !h) return;
  renderer.setSize(w, h, false);
  perspective.aspect = w / h;
  perspective.updateProjectionMatrix();
  if (bake) fitMap(mapCamera, bake.grid, perspective.aspect);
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
let worker,
  report,
  gesture,
  requestedRecipe,
  displayed,
  failedRecipe,
  lastGood,
  comparison,
  compareMode = false;
let strength = 1,
  falloff = 1,
  subtract = false,
  clearCover = false,
  physical = false,
  firstPoint,
  diagnostic,
  flowMesh,
  rejectMesh,
  showFlowArrows = false,
  showRejects = false,
  chosenVia = 0,
  gridLines = 0,
  chunkGrid = false,
  editBudget = 0;

const knob = (k, value = recipe[k]) => control(k, value, recipe);
const projects = library({
  current: () => recipe,
  ready: (r) => !busy && !gesture && !!bake && JSON.stringify(r) === JSON.stringify(displayed),
  capture: () => {
    renderer.render(scene, camera);
    const c = document.createElement('canvas');
    c.width = 160;
    c.height = 96;
    c.getContext('2d').drawImage(canvas, 0, 0, 160, 96);
    return c.toDataURL('image/jpeg', 0.72);
  },
  replace: (r, isNew) => {
    cancelGesture();
    recipe = r;
    if (isNew) stage = 0;
    if (bake) switchView('Aerial');
    undo.length = redo.length = 0;
    selected = chosenGate = chosenVia = 0;
    showFlowArrows = showRejects = false;
    rebuildFlowArrows();
    rebuildRejects();
    lastGood = null;
    mode = 'orbit';
    $('scroll').scrollTop = 0;
    firstPoint = null;
    drawLine([]);
    terrainView?.setCatchment(null);
    $('layer').selectedIndex = 0;
    readout('');
    comparison = null;
    compareMode = false;
    historyButtons();
    inspector();
    generate();
  },
  compare: (r) => {
    comparison = { recipe: r, base: bake, issues: report?.issues.filter(Boolean).length ?? 0 };
    toggleCompare();
  },
});
function toggleCompare() {
  compareMode = !compareMode;
  if (!compareMode) readout('');
  generate(compareMode ? comparison.recipe : recipe);
}
function available() {
  const locked = busy || !!gesture || !bake || !!failedRecipe || compareMode || !!stroke;
  if (stage === 3)
    for (const el of $('inspector').querySelectorAll('input,select')) {
      const key = el.dataset.key ?? el.dataset.exact;
      if (siteKeys.includes(key) && el !== document.activeElement) el.disabled = locked;
    }
  if (stage === RACE)
    for (const el of $('inspector').querySelectorAll('input,select')) el.disabled = locked;
  const flightWarning = report?.blocked || (report?.gates.length >= 2 && !report.canRace);
  const raceTab = $('stages').lastElementChild;
  raceTab.classList.toggle('alert', !!flightWarning && !busy);
  raceTab.title = flightWarning ? 'Review flight issues in Race' : 'Set up flights and courses';
  const review = $('review');
  review.hidden = !flightWarning || busy || compareMode;
  if (!review.hidden) {
    review.disabled = locked;
    const count = report.issues.filter(Boolean).length;
    review.textContent =
      (report.blocked
        ? 'Launch blocked'
        : count
          ? count + ' gate conflict' + (count === 1 ? '' : 's')
          : 'Race start blocked') + ' · Review →';
  }
  $('play').disabled = $('free-flight').disabled = $('fly').disabled = locked || !!report?.blocked;
  $('play').title = locked
    ? 'Waiting for this world'
    : report?.blocked
      ? 'Check the start pad in Diagnostics'
      : 'Save this version and fly in the full simulator with your normal controls';
  $('reports').inert = locked;
  $('library').inert = compareMode || !!gesture || !!stroke;
  for (const key of ['rename', 'versions', 'browse', 'course'])
    $(key).disabled = compareMode || !!gesture || !!stroke;
  $('fly').title = locked
    ? 'Wait for a completed landscape or return to editing'
    : report?.blocked
      ? report.blocked + ' · Check the start pad in Race'
      : 'Fly here and press Esc to return';
  $('scene').classList.toggle('pending', busy || !!gesture);
  $('stages').inert = $('steps').inert = compareMode;
  $('tool').hidden = mode === 'orbit' || compareMode;
  $('done').disabled = !!stroke;
  $('done').title = camera === mapCamera ? 'Return to pan (Esc)' : 'Return to orbit (Esc)';
  const gate = recipe.gates?.[chosenGate];
  for (const el of $('inspector').querySelectorAll('[data-action]')) {
    const a = el.dataset.action;
    if (
      ['shuffle', 'bore', 'orbit'].includes(a) ||
      overlays.includes(a) ||
      Object.hasOwn(palette, a) ||
      masks.includes(a)
    )
      continue;
    let reason = '';
    if (locked) reason = 'Waiting for the current landscape';
    else if (a === 'race' && !report.canRace) reason = 'Open Diagnostics for flight checks';
    else if (
      stage === RACE &&
      gate?.locked &&
      ['move', 'delete', 'earlier', 'later', 'regenerate'].includes(a)
    )
      reason = 'Unlock this gate first';
    else if (a === 'earlier' && (!chosenGate || recipe.gates?.[chosenGate - 1]?.locked))
      reason = 'No unlocked gate before this one';
    else if (
      a === 'later' &&
      (!recipe.gates?.[chosenGate + 1] || recipe.gates[chosenGate + 1].locked)
    )
      reason = 'No unlocked gate after this one';
    else if (a === 'auto pad' && !recipe.spawn) reason = 'Already using the automatic start';
    el.disabled = !!reason;
    if (a !== 'pin') el.title = reason;
  }
  for (const el of $('inspector').querySelectorAll(
    '[data-reset], [data-conflict], [data-via-action], [data-blocked]',
  ))
    el.disabled = locked;
  if (stage === RACE && gate?.locked)
    for (const el of $('inspector').querySelectorAll('.gate-fields input,[data-key=anchor]'))
      el.disabled = true;
  $('undo').disabled = !undo.length || !!gesture || compareMode;
  $('redo').disabled = !redo.length || !!gesture || compareMode;
  for (const node of $('inspector').querySelectorAll('[data-key=selected], [data-key=placement]'))
    node.disabled = locked;
  $('checkpoint').disabled = !!gesture || compareMode || !!stroke;
  $('project').disabled = !!gesture || compareMode || !!stroke;
  $('new').disabled =
    $('open').disabled =
    $('save').disabled =
      !!gesture || compareMode || !!stroke;
  $('inspector').inert = compareMode;
  $('visibility').inert =
    $('terrain-only').disabled =
    $('reset-display').disabled =
      compareMode || !!gesture || !!stroke || flying;
  $('pins').hidden = !!preview || compareMode || (stage === RACE && !visibility.gates);
  $('compare').hidden = !comparison;
  $('compare').textContent = compareMode ? 'Back to current' : 'Compare again';
}
function readout(text) {
  $('readout').hidden = !text;
  $('readout').textContent = text;
}
function saveEdit() {
  projects.save();
  if (!busy && !gesture && !failedRecipe && bake) {
    lastGood = structuredClone(recipe);
    displayed = lastGood;
  }
}
function connect() {
  worker = new Worker(new URL('./genesis.worker.js', import.meta.url), { type: 'module' });
  worker.onerror = (e) => {
    e.preventDefault();
    fail(e.message);
  };
  worker.onmessage = (e) => {
    try {
      receive(e.data);
    } catch (error) {
      if (gesture && fullId === e.data.id) {
        cancelGesture();
        status('Preview failed · ' + error.message);
        return;
      }
      fail(error.message);
    }
  };
}
// The committed scene stays resident during the entire gesture. A complete
// dwell may be promoted on release, or discarded without rebuilding anything.
let drag, shortTimer, fullTimer, sketchId, fullId, staged;
function stopDwells() {
  clearTimeout(shortTimer);
  clearTimeout(fullTimer);
  if (sketchId === id) worker?.postMessage({ id: ++id, cancel: true });
  sketchId = null;
}
function abandonFull() {
  if (fullId === id && busy) {
    worker.postMessage({ id: ++id, cancel: true });
    busy = false;
    delete document.body.dataset.pending;
  }
  fullId = null;
}
function cancelGesture() {
  if (stroke) {
    stroke = null;
    terrainView?.repaint(recipe.strokes);
  }
  if (!gesture && !drag) return;
  if (drag && drag.key in tools) syncTool(drag.key, drag.initial);
  drag = null;
  stopDwells();
  abandonFull();
  gesture = null;
  if (!busy) {
    clearPreview();
    showLayer();
    status('Change discarded');
  }
  inspector();
}
function schedulePreview(key) {
  stopDwells();
  abandonFull();
  const part = previewStage(key);
  const draft = gesture;
  // Compare recipes only after the pointer rests. A long paint history
  // should not be serialized on every input event.
  shortTimer = setTimeout(() => {
    if (draft !== gesture || busy || failedRecipe || !bake) return;
    if (keyForBake(displayed) === keyForBake(draft)) {
      clearTimeout(fullTimer);
      clearPreview();
      showLayer();
      status('Original landscape · Release outside to cancel');
    } else if (part) {
      sketchId = ++id;
      worker.postMessage({ id, recipe: draft, previewStage: part });
    }
  }, SHORT_DWELL);
  fullTimer = setTimeout(() => {
    if (draft === gesture && !busy && !failedRecipe && bake) generate(draft, true);
  }, FULL_DWELL);
  status('Release here to apply · Release outside to cancel');
}
function showSketch(data) {
  if (!gesture || data.id !== sketchId) return;
  sketchId = null;
  clearPreview();
  preview = sketch(data, gesture, $('layer').value, visibility);
  scene.add(preview);
  document.body.dataset.preview = data.previewStage;
  document.body.dataset.previewId = String(data.id);
  showLayer();
  const type = {
    relief: 'Relief',
    water: 'Water',
    habitat: 'Canopy potential',
    flood: 'Flood risk',
    suitability: 'Settlement suitability',
    towns: 'Roads and buildings',
  }[data.previewStage];
  status(type + ' preview · ' + Math.round(data.ms) + ' ms worker · Release outside to cancel');
}
$('inspector').addEventListener(
  'pointerdown',
  (e) => {
    const el = e.target;
    if (el.type !== 'range' || el.disabled || e.button !== 0 || !e.isPrimary) return;
    drag = { el, key: el.dataset.key, pointer: e.pointerId, initial: readSlider(el) };
    el.setPointerCapture(e.pointerId);
  },
  true,
);
function outsideSlider(e, el) {
  const rect = el.getBoundingClientRect();
  return (
    e.clientX < rect.left ||
    e.clientX > rect.right ||
    e.clientY < rect.top ||
    e.clientY > rect.bottom
  );
}
window.addEventListener('pointermove', (e) => {
  if (drag?.pointer === e.pointerId) {
    drag.el.closest('.knob').classList.toggle('discard', outsideSlider(e, drag.el));
  }
});
window.addEventListener(
  'pointerup',
  (e) => {
    if (!drag || drag.pointer !== e.pointerId) return;
    const { el, key } = drag;
    if (outsideSlider(e, el)) return cancelGesture();
    el.closest('.knob').classList.remove('discard');
    drag = null;
    if (gesture) update(key, readSlider(el), el);
  },
  true,
);
window.addEventListener(
  'pointercancel',
  (e) => {
    if (drag?.pointer === e.pointerId) cancelGesture();
  },
  true,
);
window.addEventListener('blur', () => {
  if (drag) cancelGesture();
});
function rebuildFlowArrows() {
  dispose(flowMesh);
  flowMesh = null;
  if (!visibility.water || !showFlowArrows || !bake) return;
  const { cols, spacing, width, depth } = bake.grid;
  const eligible = [];
  for (let i = 0; i < bake.flow.length; i++) {
    const j = bake.receivers[i];
    if (bake.flow[i] >= 120 && j !== i) eligible.push(i);
  }
  const step = Math.max(1, Math.ceil(eligible.length / 2500));
  const pts = [];
  for (let k = 0; k < eligible.length; k += step) {
    const i = eligible[k],
      j = bake.receivers[i];
    const ax = (i % cols) * spacing - width / 2,
      ay = depth / 2 - Math.floor(i / cols) * spacing;
    const bx = (j % cols) * spacing - width / 2,
      by = depth / 2 - Math.floor(j / cols) * spacing;
    const az = Math.max(bake.ground[i], bake.water[i]) + 0.65;
    const bz = Math.max(bake.ground[j], bake.water[j]) + 0.65;
    const ux = ax + (bx - ax) * 0.72,
      uy = ay + (by - ay) * 0.72,
      uz = az + (bz - az) * 0.72;
    pts.push(new T.Vector3(ax, az, -ay), new T.Vector3(ux, uz, -uy));
    const dx = bx - ax,
      dy = by - ay,
      len = Math.hypot(dx, dy) || 1;
    const nx = (-dy / len) * (spacing * 0.25),
      ny = (dx / len) * (spacing * 0.25);
    const tx = ax + dx * 0.5,
      ty = ay + dy * 0.5,
      tz = (az + uz) * 0.5;
    pts.push(new T.Vector3(ux, uz, -uy), new T.Vector3(tx + nx, tz, -(ty + ny)));
    pts.push(new T.Vector3(ux, uz, -uy), new T.Vector3(tx - nx, tz, -(ty - ny)));
  }
  if (!pts.length) return;
  flowMesh = new T.LineSegments(
    new T.BufferGeometry().setFromPoints(pts),
    new T.LineBasicMaterial({ color: 0x38bdf8, transparent: true, opacity: 0.9, depthTest: false }),
  );
  flowMesh.renderOrder = 9;
  scene.add(flowMesh);
}
function rebuildRejects() {
  dispose(rejectMesh);
  rejectMesh = null;
  const rejects = bake?.plan?.rejects;
  if (!showRejects || !rejects?.length) return;
  const count = Math.floor(rejects.length / 3);
  const mesh = new T.InstancedMesh(
    new T.CylinderGeometry(1.5, 1.5, 0.35, 8),
    new T.MeshBasicMaterial({ color: 0xffffff }),
    count,
  );
  const dummy = new T.Object3D();
  for (let i = 0; i < count; i++) {
    const x = rejects[i * 3],
      y = rejects[i * 3 + 1],
      code = rejects[i * 3 + 2] | 0;
    dummy.position.set(x, sample(bake.ground, x, y) + 0.5, -y);
    dummy.updateMatrix();
    mesh.setMatrixAt(i, dummy.matrix);
    mesh.setColorAt(i, new T.Color(REJECT_COLORS[code] ?? 0xffffff));
  }
  mesh.renderOrder = 9;
  rejectMesh = mesh;
  scene.add(rejectMesh);
}
function drawLine(points) {
  dispose(diagnostic);
  diagnostic = null;
  if (!points.length) return;
  const path = points.map(
    ([x, y]) =>
      new T.Vector3(x, Math.max(sample(bake.ground, x, y), sample(bake.water, x, y)) + 1, -y),
  );
  diagnostic = new T.Line(
    new T.BufferGeometry().setFromPoints(path),
    new T.LineBasicMaterial({ color: 0xffdd66, depthTest: false }),
  );
  diagnostic.renderOrder = 10;
  scene.add(diagnostic);
}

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
  staged?.built.view.dispose();
  staged = null;
  preview = null;
  delete document.body.dataset.preview;
  if (terrainView) terrainView.land.visible = true;
}
function showLayer() {
  if (!terrainView) return;
  const active = $('layer').selectedIndex;
  applyVisibility(terrainView, objects, active, visibility);
  if (staged) applyVisibility(staged.built.view, staged.built.objects, active, visibility);
  const legends = [
    '',
    '0–130 m',
    '0–1',
    '0–8,102 log',
    '0–1',
    '0–1',
    '0–1',
    '1–6+',
    '0–1',
    '0–100%',
    '0–1',
    '0–1',
    '0–10 m',
  ];
  $('clear-layer').hidden = !active;
  for (const b of $('inspector').querySelectorAll('[data-action]')) {
    if (overlays.includes(b.dataset.action))
      b.classList.toggle('selected', b.dataset.action === $('layer').value);
  }
  $('scale').innerHTML = '<i></i>' + legends[active];
  $('scale').style.display = active ? 'block' : 'none';
  terrainView.land.visible = !preview;
  objects.group.visible = !preview;
  terrainView.lake.visible = !preview;
  if (gateMesh) gateMesh.visible = visibility.gates && !preview;
  if (directionMesh)
    directionMesh.visible = visibility.gates && !preview && stage === RACE && !flying;
  for (const mesh of [flowMesh, rejectMesh, diagnostic]) if (mesh) mesh.visible = !preview;
  $('pins').hidden = !!preview || compareMode || (stage === RACE && !visibility.gates);
  sun.castShadow = !active;
  renderer.shadowMap.needsUpdate = true;
}
$('layer').onchange = showLayer;
function syncFeatures(features) {
  visibility = { ...features, buildings: features.roads && features.buildings };
  for (const input of $('visibility').querySelectorAll('[data-show]')) {
    const key = input.dataset.show;
    input.checked = visibility[key];
    input.disabled = key === 'buildings' && !visibility.roads;
    if (key === 'buildings')
      input.parentElement.title = input.disabled
        ? 'Buildings need road frontage. Enable roads to restore them.'
        : 'Include buildings in world generation';
  }
  showLayer();
  const view = $('view').querySelector('.selected')?.dataset.action;
  if (
    (!visibility.roads && ['Bridge', 'Tunnel'].includes(view)) ||
    (!visibility.trees && view === 'Grove')
  )
    switchView('Aerial');
  else $('view').innerHTML = cameraButtons(bake, view);
}
function changeFeatures(changes) {
  if (Object.entries(changes).every(([key, value]) => recipe.features[key] === value)) return;
  remember();
  Object.assign(recipe.features, changes);
  clearTool();
  generate();
  inspector();
  saveEdit();
}
$('visibility').onchange = ({ target }) =>
  changeFeatures({ [target.dataset.show]: target.checked });
for (const key of ['reset-display', 'terrain-only'])
  $(key).onclick = () =>
    changeFeatures(
      Object.fromEntries(
        Object.keys(defaults.features).map((type) => [type, key === 'reset-display']),
      ),
    );
$('clear-layer').onclick = () => {
  $('layer').selectedIndex = 0;
  showLayer();
};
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
function generate(next = recipe, provisional = false) {
  stopDwells();
  if (!provisional) {
    fullId = null;
    syncFeatures(next.features);
  }
  if (!worker) connect();
  document.body.dataset.input = String(1 + Number(document.body.dataset.input || 0));
  const match = (other) => other && keyForBake(other) === keyForBake(next);
  if (!failedRecipe && busy && match(requestedRecipe)) {
    requestedRecipe = structuredClone(next);
    available();
    return;
  }
  failedRecipe = null;
  $('worker-error').hidden = true;
  if (bake && match(displayed)) {
    if (busy) {
      id++;
      worker.postMessage({ id, cancel: true });
    }
    busy = false;
    clearPreview();
    showLayer();
    delete document.body.dataset.pending;
    terrainView.repaint(next.strokes);
    displayed = structuredClone(next);
    refreshGates(next);
    if (!gesture && !compareMode) lastGood = displayed;
    if (!gesture && !compareMode && stage === RACE) inspector();
    available();
    status('Landscape ready · cached');
    return;
  }
  requested = performance.now();
  busy = true;
  requestedRecipe = structuredClone(next);
  document.body.dataset.pending = String(++id);
  if (provisional) fullId = id;
  available();
  if (!provisional && staged && match(staged.recipe)) {
    const { data, built } = staged;
    scene.remove(preview);
    preview = staged = null;
    receive({ ...data, id }, built);
    return;
  }
  status(
    provisional
      ? 'Previewing full landscape…'
      : 'Generating landscape… · editing and launch paused',
  );
  if (bake && layoutKey(next) === layoutKey(displayed)) {
    const result = { ...bake, id, ms: 0, fresh: false, plan: structuredClone(bake.plan) };
    queueMicrotask(() => {
      try {
        receive(result);
      } catch (e) {
        fail(e.message);
      }
    });
  } else worker.postMessage({ id, recipe: next, silent: provisional });
}
function fail(message) {
  clearPreview();
  showLayer();
  busy = false;
  failedRecipe = requestedRecipe;
  delete document.body.dataset.pending;
  worker.terminate();
  worker = null;
  $('worker-error').hidden = false;
  const keys = Object.keys(failedRecipe ?? {}).filter(
    (k) => JSON.stringify(failedRecipe[k]) !== JSON.stringify(lastGood?.[k]),
  );
  $('worker-error').querySelector('span').textContent =
    'Failed · ' + keys.join(', ') + ' · ' + message;
  status('Generation failed · last landscape retained');
  available();
}
$('retry').onclick = () => generate();
$('revert').onclick = () => {
  remember();
  recipe = structuredClone(lastGood ?? defaults);
  inspector();
  generate();
  saveEdit();
};
$('compare').onclick = toggleCompare;
function receive(data, reused) {
  if (data.id !== id) return;
  if (data.previewStage) {
    try {
      showSketch(data);
    } catch (error) {
      cancelGesture();
      status('Preview failed · ' + error.message);
    }
    return;
  }
  if (data.error) {
    if (gesture && (data.id === sketchId || data.id === fullId)) {
      cancelGesture();
      status('Preview failed · ' + data.error);
      return;
    }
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
    preview = previewMesh(data.preview, requestedRecipe);
    scene.add(preview);
    showLayer();
    status(`Erosion · ${data.age} / ${requestedRecipe.age}`);
    return;
  }
  const next = requestedRecipe;
  const built = reused ?? buildScene(data, next);
  if (fullId === data.id && gesture) {
    clearPreview();
    staged = { built, data, recipe: next };
    preview = new T.Group();
    preview.add(built.view.land, built.view.lake, built.objects.group);
    scene.add(preview);
    document.body.dataset.preview = 'full';
    delete document.body.dataset.pending;
    busy = false;
    showLayer();
    available();
    status('Full preview · Release outside to cancel');
    return;
  }
  const inspection = preflight(data, built.objects.colliders, next);
  if (strokeEstimate && strokeEstimate.id === id) {
    let cut = 0,
      fill = 0;
    for (let i = 0; i < data.bed.length; i++) {
      const delta = (data.bed[i] - strokeEstimate.bed[i]) * next.spacing ** 2;
      fill += Math.max(0, delta);
      cut += Math.max(0, -delta);
    }
    readout(
      'Estimated change including channel adjustment · ' +
        Math.round(cut) +
        ' m³ cut · ' +
        Math.round(fill) +
        ' m³ fill',
    );
  }
  clearPreview();
  drawLine([]);
  if (strokeEstimate?.id !== id) readout('');
  strokeEstimate = null;
  if (terrainView) {
    dispose(terrainView.land);
    dispose(terrainView.lake);
    dispose(objects.group);
    terrainView.dispose();
  }
  const previousID = currentSites()[selected]?.id;
  const initial = !bake || bake.grid.width !== next.width || bake.grid.depth !== next.depth;
  bake = data;
  terrainView = built.view;
  objects = built.objects;
  if (chunkGrid) gridLines = next.chunk;
  terrainView.metreGrid.value = gridLines;
  if (next.features.roads && next.suggest && !gesture && !compareMode) {
    recipe.sites = data.plan.sites.map((s) => ({
      ...siteDefaults,
      ...s,
      ...recipe.sites.find((v) => v.id === s.id),
    }));
    recipe.placement = 'manual';
    delete recipe.suggest;
    Object.assign(next, recipe);
    delete next.suggest;
    projects.save();
  }
  if (previousID && stage === 3) {
    const index = currentSites().findIndex((s) => s.id === previousID);
    if (index >= 0) selected = index;
  }
  displayed = structuredClone(next);
  if (!compareMode) lastGood = displayed;
  refreshGates(next, inspection);
  spawn = report.spawn;
  const paintSize = $('paint-size');
  if (paintSize) {
    const c = terrainView.brushTexture.image;
    paintSize.textContent = 'Paint atlas · ' + c.width + ' × ' + c.height + ' px';
  }
  $('extent').textContent = next.width + ' × ' + next.depth + ' m · ' + next.spacing + ' m';
  scene.add(terrainView.land, terrainView.lake, objects.group);
  const span = Math.max(next.width, next.depth);
  controls.maxDistance = Math.max(6000, span * 1.6);
  perspective.far = Math.max(9000, span * 3);
  perspective.updateProjectionMatrix();
  mapCamera.far = Math.max(9000, span * 2);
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
  if (view === 'Map' && initial) switchView('Map');
  else if (
    (initial && !comparison) ||
    (view === 'Tunnel' && !data.plan.tunnels.length) ||
    (view === 'Bridge' && !data.plan.roads.some((r) => r.bridges.length)) ||
    (view === 'Grove' && !data.trees.length)
  )
    switchView('Aerial');
  else if (view && view !== 'Aerial' && view !== 'Map' && !compareMode) switchView(view);
  else $('view').innerHTML = cameraButtons(data, view);
  const { houses, roads, tunnels } = data.plan;
  const bridges = roads.flatMap((r) => r.bridges).length;
  const ms = performance.now() - requested;
  $('metrics').innerHTML =
    `<b>${(data.trees.length / 6).toLocaleString('en-US')}</b> trees · <b>${houses.length}</b> ${houses.length === 1 ? 'house' : 'houses'}<br><b>${bridges}</b> ${bridges === 1 ? 'bridge' : 'bridges'} · <b>${tunnels.length}</b> tunnels<br>Worker <b>${data.ms.toFixed(0)} ms</b> · Bake <b>${ms.toFixed(0)} ms</b>`;
  status(data.fresh ? 'Landscape generated' : 'Settlements updated · terrain cached');
  busy = false;
  const conflicts = next.features.roads
    ? lockConflicts(bake.plan, next.sites, next.features.buildings)
    : [];
  if (conflicts.length) readout(conflicts.join(' '));
  delete document.body.dataset.pending;
  if (!gesture && !compareMode && (stage === 3 || stage === RACE)) inspector();
  if (compareMode && comparison) {
    const old = comparison.base;
    let area = 0;
    for (let i = 0; i < data.ground.length; i++) {
      const x = (i % data.grid.cols) * next.spacing - next.width / 2,
        y = next.depth / 2 - Math.floor(i / data.grid.cols) * next.spacing;
      if (
        Math.abs(x) > old.grid.width / 2 ||
        Math.abs(y) > old.grid.depth / 2 ||
        Math.abs(data.ground[i] - sample(old.ground, x, y)) > 0.1
      )
        area += next.spacing ** 2;
    }
    readout(
      'Comparison · ' +
        area +
        ' m² changed > 0.1 m · houses Δ ' +
        (houses.length - old.plan.houses.length) +
        ' · conflicts Δ ' +
        (report.issues.filter(Boolean).length - comparison.issues),
    );
  }
  if (!gesture && stage !== 3 && stage !== RACE) reports();
  if (gesture && drag) schedulePreview(drag.key);
  rebuildFlowArrows();
  rebuildRejects();
  available();
  document.body.dataset.revision = id;
}
function useCamera(next) {
  camera = next;
  controls.object = camera;
  controls.points.clear();
  $('view').querySelector('.selected')?.classList.remove('selected');
  updateNavigation();
}
function switchView(name) {
  if (!bake && name !== 'Aerial') return;
  useCamera(name === 'Map' ? mapCamera : perspective);
  if (camera === mapCamera) fitMap(mapCamera, bake.grid, perspective.aspect);
  frameView(camera, controls, name, bake, spawn);
  $('view').innerHTML = cameraButtons(bake, name);
}
$('view').onclick = (e) => {
  if (e.target.dataset.action) switchView(e.target.dataset.action);
};
switchView('Aerial');
controls.addEventListener('start', () => {
  if (camera !== mapCamera) $('view').querySelector('.selected')?.classList.remove('selected');
});
function shiftHistory(from, to) {
  if (!from.length || flying || gesture || compareMode) return;
  if (stage === RACE || stage === 3) mode = 'orbit';
  if (stroke) {
    cancelGesture();
    return;
  }
  const prior = recipe;
  to.push(recipe);
  recipe = from.pop();
  selected = 0;
  historyButtons();
  inspector();
  if (!busy && !failedRecipe && terrainView && keyForBake(prior) === keyForBake(recipe)) {
    syncFeatures(recipe.features);
    terrainView.repaint(recipe.strokes);
    refreshGates();
    if (stage === RACE) inspector();
    status('Edit restored');
  } else generate();
  saveEdit();
  available();
}
$('undo').onclick = () => shiftHistory(undo, redo);
$('redo').onclick = () => shiftHistory(redo, undo);
function clearTool() {
  cancelGesture();
  firstPoint = null;
  drawLine([]);
  terrainView?.setCatchment(null);
  readout('');
  mode = 'orbit';
}
function finishTool() {
  clearTool();
  inspector();
  if (!busy && !failedRecipe) status(camera === mapCamera ? 'Pan mode' : 'Orbit mode');
}
$('done').onclick = finishTool;
window.addEventListener('keydown', (e) => {
  if (flying || document.querySelector('dialog[open], :popover-open')) return;
  if (e.key === 'Escape') {
    if (drag || gesture) cancelGesture();
    else if (compareMode) toggleCompare();
    else finishTool();
    return;
  }
  if (!(e.metaKey || e.ctrlKey)) return;
  if (e.key.toLowerCase() === 's') {
    e.preventDefault();
    if (e.target.matches('input')) e.target.blur();
    $('checkpoint').click();
    return;
  }
  if (e.target.matches('input:not([type=range])')) return;
  if (e.key.toLowerCase() === 'z') {
    e.preventDefault();
    $(e.shiftKey ? 'redo' : 'undo').click();
  }
});
function currentSites(r = recipe) {
  if (r.placement === 'wilderness') return [];
  if (r.placement === 'manual') return r.sites;
  return bake?.plan.sites ?? [];
}
function explicit(r = recipe) {
  if (r.placement !== 'manual') {
    r.sites = currentSites(r).map((s) => ({
      ...siteDefaults,
      ...s,
      units: s.units ?? 2,
      prosperity: s.prosperity ?? 0.5,
    }));
    r.placement = 'manual';
  }
  return r.sites[selected];
}
function towns() {
  if (!recipe.features.roads)
    return '<h2>Settlements</h2><p>Enable Roads and bridges in the viewport to generate towns. Buildings need road frontage.</p>';
  const sites = currentSites();
  selected = Math.min(selected, Math.max(0, sites.length - 1));
  const site = sites[selected];
  const viaPins = (site?.via ?? [])
    .map(
      (_, i) =>
        `<button class="via-pin ${i === chosenVia ? 'selected' : ''}" data-via="${i}" aria-label="Via point ${i + 1}">V${i + 1}</button>`,
    )
    .join('');
  $('pins').innerHTML =
    sites
      .map(
        (s, i) =>
          `<button class="${i === selected ? 'selected' : ''}" data-index="${i}" aria-label="Select site ${i + 1}">${i + 1}</button>`,
      )
      .join('') + viaPins;
  return `<h2>Settlements</h2>
 <label>Placement<select data-key="placement">${options(['automatic', 'manual', 'wilderness'], recipe.placement)}</select></label>
 <label>Inter-town roads<select data-key="connection">${options(['highway', 'major', 'minor', 'dirt', 'track'], recipe.connection)}</select></label>
 <details open><summary>Generate settlements</summary>${knob('count')}${knob('settlement_seed')}${knob('site_density')}<p>In manual mode choose Suggest sites to replace unlocked centers.</p></details>
 <p>${recipe.placement === 'automatic' ? 'Editing a site switches to manual placement and keeps the current centers.' : sites.length ? 'Select a pin to edit its town. Suggest sites keeps locked centers.' : 'No settlements. Add a center on dry ground or suggest sites.'}</p>
 <div class="grid">${buttons(['orbit', 'add', ...(site ? ['move'] : []), 'suggest'], mode)}</div>
 ${
   site
     ? `<h3>Selected town</h3>
 <div class="dimensions"><label>Center<select data-key="selected">${sites.map((s, i) => `<option ${i === selected ? 'selected' : ''}>${i + 1} · ${escapeText(s.name || s.kind)}</option>`).join('')}</select></label><button data-action="focus">Focus</button></div>
 <label>Name<input type="text" data-key="name" maxlength="80" value="${escapeText(site.name ?? '')}"></label>
 <label>Archetype<select data-key="kind">${options(kinds, site.kind)}</select></label>
 ${knob('population', site.population)}${knob('speed', site.speed)}
 <div class="grid">${buttons([site.locked ? 'unlock' : 'lock', 'remove'])}</div>
 <details id="site-advanced"><summary>Architecture & roads</summary>
 <label>Style<select data-key="style">${options(styles, site.style)}</select></label>
 ${knob('units', site.units ?? 2)}${knob('priority', site.priority)}${knob('prosperity', site.prosperity ?? 0.5)}
 <div class="grid">${buttons([site.expansion ? 'compact' : 'expand', 'accept shortfall', 'via', 'clear via', 'no-roads', 'corridor'])}</div>
 ${knob('radius', site.radius)}${knob('reuse', site.reuse)}</details>
 <details><summary>District locks & parcels</summary><div class="grid">${buttons([site.planLock ? 'release plan' : 'lock plan', site.buildingLock ? 'release buildings' : 'lock buildings', 'parcels'])}</div></details>`
     : ''
 }
 <h3>All settlements</h3>
 ${knob('growth')}
 <details><summary>Demand & suggestions</summary>${knob('population_total')}${knob('household')}${knob('vacancy')}</details>
 <details><summary>Land use & services</summary>${knob('agriculture')}${knob('service_range')}</details>
 ${site ? waypoints(site) : ''}`;
}
let gateMesh,
  directionMesh,
  chosenGate = 0;
function refreshGates(r = recipe, inspection) {
  if (!bake) return;
  terrainView.surfaceZones = surfaceZones(r.strokes, bake.plan.roads);
  report = inspection ?? preflight(bake, objects.colliders, r);
  spawn = report.spawn;
  dispose(gateMesh);
  dispose(directionMesh);
  directionMesh = directions(report.gates);
  if (directionMesh) {
    directionMesh.visible = visibility.gates && stage === RACE;
    scene.add(directionMesh);
  }
  gateMesh = markers(report.gates, report.issues);
  available();
  if (gateMesh) {
    gateMesh.visible = visibility.gates;
    scene.add(gateMesh);
  }
}
function racePanel() {
  const gates = recipe.features.gates ? (recipe.gates ?? []) : [];
  chosenGate = Math.min(chosenGate, Math.max(0, gates.length - 1));
  const gate = gates.length && (report?.gates[chosenGate] ?? gates[chosenGate]);
  $('pins').innerHTML = gates
    .map(
      (_, i) =>
        `<button aria-label="Select gate ${i + 1}" class="gate-pin ${i === chosenGate ? 'selected' : ''} ${report?.issues[i] ? 'conflict' : ''}" data-index="${i}">${i + 1}</button>`,
    )
    .join('');
  return `<h2>Flight & race</h2>${flightPanel(report, recipe, buttons, options, gate)}`;
}
function waterBalance() {
  if (!bake) return 'Measuring…';
  const [rain, kept, runoff, stored, deficit] = bake.balance.map(Math.round);
  return (
    'Rain ' +
    rain +
    ' · retained ' +
    kept +
    ' · runoff ' +
    runoff +
    ' (relative units). Inland storage ' +
    stored +
    ' m³ · ' +
    deficit +
    ' m³ below spill.'
  );
}
function reports() {
  const panel = $('report-body');
  if (!bake || !report || compareMode) return;
  const open = new Set(
    [...panel.querySelectorAll('details[open]')].map(
      (d) => d.id || d.querySelector('summary').textContent,
    ),
  );
  const { ready, warnings, flags } = flightChecks(report, buttons);
  const sites = currentSites();
  const specific =
    stage === 3 && recipe.features.roads
      ? settlementPanel(recipe, bake, sites, sites[selected], showRejects, buttons)
      : stage === 1 && recipe.features.water
        ? `<p id="balance">${waterBalance()}</p>${waterAudit(bake)}`
        : stage === 2
          ? `<p>${(bake.trees.length / 6).toLocaleString()} trees · ${(bake.cover.length / 4).toLocaleString()} ground cover clusters</p>`
          : stage === 4
            ? `<p>${recipe.strokes.filter((s) => !s.hidden).length} visible strokes · ${surfaceZones(recipe.strokes).length / 4} traction samples</p>`
            : stage === 0
              ? `<p>${stats(bake)}</p>`
              : '';
  panel.innerHTML = `${specific ? '<h3>' + stages[stage] + '</h3>' + specific : ''}
    <h3>Flight checks</h3><div id="ready">${ready}</div>
    <div id="warnings">${warnings}</div><div id="flags">${flags}</div>`;
  for (const d of panel.querySelectorAll('details'))
    if (open.has(d.id || d.querySelector('summary').textContent)) d.open = true;
}
function toolHint() {
  const subject = stage === RACE ? 'gate ' + (chosenGate + 1) : 'site ' + (selected + 1);
  const twoPoints = firstPoint ? 'Pick the end point' : 'Pick the first point';
  $('tool').querySelector('span').textContent =
    {
      measure: 'Measure · ' + twoPoints,
      section: 'Cross section · ' + twoPoints,
      trace: 'Pick a point to trace its watershed',
      inspect: 'Click the map to inspect the ground',
      add:
        stage === RACE
          ? 'Click to place gate ' + ((recipe.gates?.length ?? 0) + 1)
          : 'Click dry land to add a site',
      move: 'Click to move ' + subject,
      insert: 'Click to insert after ' + subject,
      via: 'Click to add a road waypoint',
      'move via': 'Click to move waypoint ' + (chosenVia + 1),
      pad: 'Click to place the start pad',
      brush: `${subtract ? 'Subtract' : 'Brush'} · ${layer} · Drag to apply · ${radius} m`,
    }[mode] ?? '';
}
function inspector() {
  if (directionMesh) directionMesh.visible = visibility.gates && stage === RACE && !flying;
  const panel = $('inspector');
  const sameStage = panel.dataset.stage === String(stage);
  const scroll = sameStage ? $('scroll').scrollTop : 0;
  const priorFocus = panel.contains(document.activeElement) ? document.activeElement : null;
  const sectionKey = (d) => d.id || d.querySelector('summary').textContent;
  const open = new Set([...panel.querySelectorAll('details[open]')].map(sectionKey));
  if (terrainView) terrainView.cursor.z = 0;
  $('pins').replaceChildren();
  for (const [i, b] of [...$('stages').children].entries()) {
    b.classList.toggle('selected', stage === i);
    b.setAttribute('aria-pressed', stage === i);
  }
  $('back').hidden = !stage;
  $('back').textContent = '← ' + stages[stage - 1];
  $('steps').querySelector('span').textContent = stage + 1 + ' / ' + stages.length;
  $('next').textContent = stage === RACE ? 'Flight checks ↗' : 'Next · ' + stages[stage + 1] + ' →';
  let body;
  if (stage === 0) body = worldPanel(recipe, bake, knob, options, buttons);
  if (stage === 1 && recipe.features.water)
    body = `<h2>Water & erosion</h2><p>Rain cuts through exposed strata. Higher flow widens streams and fills basins to their spillways.</p>
 ${knob('age')}${knob('rain')}${knob('flow')}${knob('sea')}
 <label>Outlets<select data-key="outlet">${options(['all', 'north', 'east', 'south', 'west'], recipe.outlet)}</select></label>
 <h3>Map layers</h3><div class="grid trio">${buttons(['Flow', 'Hardness', 'Flood risk'])}</div>
 <div class="grid trio">${buttons(['trace', 'Flow arrows', 'section'], showFlowArrows ? 'Flow arrows' : '')}</div>
 <details><summary>Runoff & storage</summary>${knob('infiltration')}${knob('evaporation')}${knob('shadow')}${knob('flood_bias')}${knob('high_flow')}${knob('meander')}<h3>Local rainfall</h3>${buttons(['rainfall'])}</details>
 `;
  if (stage === 1 && !recipe.features.water)
    body =
      '<h2>Water & erosion</h2><p>Enable Water in the viewport to generate erosion, rivers and lakes.</p>';
  if (stage === 2)
    body = `<h2>Plant ecology</h2><p>Soil, slope, shelter and water access favor different species. Use Paint for local changes.</p>
 ${knob('forest')}${knob('temperature')}${knob('regrowth')}${knob('transition')}
 <h3>Inspect habitat</h3><div class="grid trio">${buttons(['Fertility', 'Moisture', 'inspect'])}</div>
 <h3>Local brushes in Paint</h3><div class="grid trio">${buttons(['forest', 'moisture', 'clearing'])}</div>`;
  if (stage === 3) body = towns();
  if (stage === 4)
    body = paintPanel(recipe, {
      knob,
      buttons,
      mode,
      layer,
      radius,
      strength,
      falloff,
      subtract,
      clearCover,
      physical,
    });
  if (stage === 5) body = renderingPanel(recipe, knob);
  if (stage === RACE) body = racePanel();
  panel.innerHTML = body;
  reports();
  panel.dataset.stage = stage;
  for (const button of panel.querySelectorAll('[data-action]')) {
    const a = button.dataset.action;
    if (a === mode || (overlays.includes(a) && $('layer').value === a))
      button.classList.add('selected');
  }
  if (stage === 0)
    $('inspector').querySelector('[data-key=grid]').value = chunkGrid
      ? 'Chunk seams'
      : gridLines
        ? gridLines + ' m'
        : 'Off';
  if (sameStage)
    for (const d of panel.querySelectorAll('details')) if (open.has(sectionKey(d))) d.open = true;
  $('scroll').scrollTop = scroll;
  toolHint();
  available();
  if (sameStage && priorFocus) {
    for (const key of ['key', 'exact', 'action', 'reset']) {
      const value = priorFocus.dataset[key];
      if (value) {
        panel.querySelector(`[data-${key}="${CSS.escape(value)}"]`)?.focus({ preventScroll: true });
        break;
      }
    }
  }
  updateNavigation();
}
function updateNavigation() {
  const map = camera === mapCamera;
  controls.navigate = mode === 'orbit';
  for (const button of $('inspector').querySelectorAll('[data-action=orbit]'))
    button.textContent = map ? 'Pan' : 'Navigate';
  canvas.style.cursor = mode === 'orbit' ? 'grab' : 'crosshair';
  $('help').textContent =
    mode === 'orbit'
      ? bindings[controls.preset]
      : 'Esc to finish · Alt + drag to orbit · Right drag to pan · ' +
        (controls.preset === 'Trackpad' ? 'Pinch' : 'Scroll') +
        ' to zoom';
}
function switchStage(index) {
  if (compareMode || flying || !stages[index]) return;
  clearTool();
  stage = index;
  $('scroll').scrollTop = 0;
  if (stage !== 1 && showFlowArrows) {
    showFlowArrows = false;
    rebuildFlowArrows();
  }
  if (stage !== 3 && showRejects) {
    showRejects = false;
    rebuildRejects();
  }
  mode = stage === 4 ? 'brush' : 'orbit';
  $('layer').selectedIndex = 0;
  showLayer();
  inspector();
  if (!busy && !failedRecipe) status('Landscape ready');
}
$('stages').onclick = (e) => {
  const b = e.target.closest('button');
  if (b) switchStage([...$('stages').children].indexOf(b));
};
$('review').onclick = () => {
  switchStage(RACE);
  showPanel('reports');
};
$('back').onclick = () => switchStage(stage - 1);
$('next').onclick = () => {
  if (stage === RACE) showPanel('reports');
  else switchStage(stage + 1);
};
$('pins').onclick = (e) => {
  if (gesture || busy || compareMode || failedRecipe) return;
  mode = 'orbit';
  $('scroll').scrollTop = 0;
  if (e.target.dataset.via !== undefined) {
    chosenVia = Number(e.target.dataset.via);
    inspector();
    return;
  }
  if (stage === RACE) chosenGate = Number(e.target.dataset.index);
  else {
    selected = Number(e.target.dataset.index);
    chosenVia = 0;
  }
  inspector();
};
function setValue(r, k, value) {
  if (k === 'relief' && !value && r.relief) r.manualRelief = r.relief;
  if (k === 'aspect') delete r.island_radius;
  if (k === 'placement') {
    if (value === 'manual') explicit(r);
    else r.sites = [];
    r.placement = value;
    selected = 0;
  } else if (siteKeys.includes(k)) {
    const s = explicit(r);
    if (s) s[k] = value;
  } else r[k] = value;
}
function tool(k, v) {
  if (k === 'brushSize') radius = v;
  if (k === 'strength') strength = v;
  if (k === 'falloff') falloff = v;
}
function syncTool(k, value) {
  tool(k, value);
  toolHint();
  if (k === 'strength' && ['raise', 'lower'].includes(layer))
    $('brush-hint').textContent =
      (layer === 'raise' ? '+' : '−') + (strength * 6).toFixed(2) + ' m peak change';
}
function update(k, v, input) {
  // Keep the native focus and pointer sequence intact when an exact field commits on blur.
  if (input?.dataset.exact)
    input.closest('.knob').querySelector('[type=range]').value = sliderValue(k, v);
  if (k in tools) {
    syncTool(k, v);
    if (!input) inspector();
    return;
  }
  stopDwells();
  gesture = null;
  const next = structuredClone(recipe);
  setValue(next, k, v);
  if (JSON.stringify(next) !== JSON.stringify(recipe)) {
    remember();
    recipe = next;
    generate();
    saveEdit();
  } else generate();
  if (stage === 3 && k === 'placement') mode = 'orbit';
  if (stage === 3 ? !busy : !input || k === 'frame') inspector();
}
$('inspector').onfocusin = (e) => {
  const k = e.target.dataset.key ?? e.target.dataset.exact;
  if (k && impact(k)) $('help').textContent = impact(k);
};
$('inspector').onfocusout = updateNavigation;
$('inspector').oninput = (e) => {
  const el = e.target,
    k = el.dataset.key;
  if (el.type !== 'range') return;
  const value = readSlider(el);
  el.parentElement.querySelector('[data-exact]').value = value;
  if (k in tools) return syncTool(k, value);
  if (!gesture) {
    gesture = structuredClone(recipe);
    available();
  }
  setValue(gesture, k, value);
  schedulePreview(k);
};
$('inspector').onchange = (e) => {
  const el = e.target,
    k = el.dataset.exact ?? el.dataset.key;
  if (el.id === 'drop-auto')
    return update(
      'relief',
      el.checked ? 0 : +$('inspector').querySelector('[data-exact=relief]').value,
    );
  if (!k) return;
  if (el.type === 'range' && (drag || !gesture)) return;
  if (!el.checkValidity() || (el.value === '' && k !== 'name')) {
    const reason = el.validationMessage || 'Enter a value';
    cancelGesture();
    inspector();
    status(reason + ' · Previous value restored');
    return;
  }
  if (k === 'grid') {
    chunkGrid = el.value === 'Chunk seams';
    gridLines = chunkGrid ? recipe.chunk : parseInt(el.value) || 0;
    if (terrainView) terrainView.metreGrid.value = gridLines;
    return;
  }
  if (k === 'selected') {
    mode = 'orbit';
    selected = el.selectedIndex;
    inspector();
    return;
  }
  if (stage === RACE) {
    if (k === 'gate') {
      mode = 'orbit';
      chosenGate = el.selectedIndex;
      inspector();
      return;
    }
    if (busy) return;
    const g = recipe.gates?.[chosenGate];
    if (g?.locked && k !== 'padYaw') {
      status('Unlock this gate first');
      inspector();
      return;
    }
    if (k === 'anchor') {
      const h = reference(bake, g.center, el.value);
      if (h === undefined) {
        status('No matching feature at this gate');
        inspector();
        return;
      }
      remember();
      g.anchor = el.value;
      g.center = [...report.gates[chosenGate].center];
      g.offset = g.anchor === 'absolute' ? 0 : g.center[2] - h;
    } else {
      remember();
      if (k === 'padYaw') recipe.spawn.yaw_rad = (+el.value * Math.PI) / 180;
      if (k === 'elevation') {
        g.center[2] = +el.value;
        delete g.anchor;
        delete g.offset;
      }
      if (k === 'heading') g.yaw_rad = (+el.value * Math.PI) / 180;
      if (k === 'size') g.radius_m = +el.value;
    }
    refreshGates();
    saveEdit();
    if (k === 'anchor') inspector();
    else {
      // Refresh diagnostics without replacing the next input or the button under the pointer.
      if (k === 'elevation') $('inspector').querySelector('[data-key=anchor]').value = 'absolute';
      const checks = flightChecks(report, buttons);
      for (const [id, markup] of Object.entries(checks)) {
        const open = $(id).querySelector('details')?.open;
        $(id).innerHTML = markup;
        if (open && $(id).querySelector('details')) $(id).querySelector('details').open = true;
      }
      for (const pin of $('pins').children)
        pin.classList.toggle('conflict', !!report.issues[pin.dataset.index]);
      available();
    }
    return;
  }
  update(
    k,
    el.type === 'range'
      ? readSlider(el)
      : el.tagName === 'SELECT' || k === 'name'
        ? el.value
        : +el.value,
    el,
  );
};
function resizeDialog() {
  const dialog = $('dialog');
  dialog.innerHTML = `<h2>Resize or resample</h2><form><label>Width · m<input name="width" type="number" min="4" required value="${recipe.width}"></label>
 <label>Depth · m<input name="depth" type="number" min="4" required value="${recipe.depth}"></label>
 <label>Spacing · m<select name="spacing">${spacingOptions(recipe.spacing)}</select></label>
 <label>Anchor<select name="anchor">${options(['Center', 'North', 'West', 'South', 'East'])}</select></label>
 <p></p><button>Apply</button> <button type="button" id="branch-size">Branch</button> <button type="button" id="cancel-size">Cancel</button></form>`;
  const form = dialog.querySelector('form'),
    f = form.elements;
  function preview() {
    const width = +f.width.value,
      depth = +f.depth.value;
    const g = fitGrid(width, depth, f.spacing.value, recipe.brushResolution);
    const message = form.querySelector('p');
    message.textContent = describeGrid(g, width, depth, recipe.brushResolution);
    message.classList.toggle('warning', !g.valid || !!g.adjusted);
    $('branch-size').disabled = !g.valid;
    const apply = form.querySelector('button:not([type=button])');
    apply.disabled = true;
    if (!g.valid) return;
    const { next, lost } = resize(
      recipe,
      { width: g.width, depth: g.depth, spacing: g.spacing },
      f.anchor.value,
    );
    message.textContent += lost.length
      ? ' · Branch will remove ' + lost.join(', ')
      : ' · All landmarks fit';
    apply.disabled = !!lost.length;
    return next;
  }
  form.oninput = preview;
  preview();
  form.onsubmit = (e) => {
    e.preventDefault();
    const next = preview();
    if (!next || form.querySelector('button:not([type=button])').disabled) return;
    remember();
    recipe = next;
    dialog.close();
    inspector();
    generate();
    saveEdit();
  };
  $('branch-size').onclick = () => {
    const next = preview();
    if (next) projects.fork(next);
  };
  $('cancel-size').onclick = () => dialog.close();
  dialog.showModal();
}
$('play').onclick = () => launch('main');
async function launch(a) {
  if (
    !report ||
    busy ||
    gesture ||
    compareMode ||
    stroke ||
    flying ||
    failedRecipe ||
    (a === 'race' ? !report.canRace : report.blocked)
  )
    return;
  const tab = window.open('about:blank', '_blank');
  if (!tab) {
    status('Allow popups to open the simulator');
    return;
  }
  try {
    tab.document.title = 'Opening simulator…';
    tab.document.body.textContent = 'Saving world and opening the simulator…';
    status('Saving checkpoint for the simulator…');
    const snapshot = structuredClone(recipe);
    const json = JSON.stringify(snapshot);
    readRecipe(json);
    if (navigator.webdriver)
      document.body.dataset.studio = JSON.stringify(
        fingerprint(bake, terrainView, objects, a === 'race' ? report.raceSpawn : report.spawn),
      );
    const saved = await projects.save('checkpoint', snapshot);
    let url = '/?studio=' + a;
    if (saved) url += '&revision=' + encodeURIComponent(saved.saved);
    else tab.sessionStorage.setItem('fpv.studio.v2', json);
    tab.opener = null;
    tab.location.replace(url);
    status(saved ? 'Simulator opened · Checkpoint saved' : 'Simulator opened · Session copy only');
  } catch (e) {
    tab.close();
    status('Transfer failed · ' + e.message + ' · Export JSON to retry');
  }
}
function focusGate(i) {
  mode = 'orbit';
  useCamera(perspective);
  chosenGate = i;
  const {
    center: [x, y, h],
    yaw_rad: a,
  } = report.gates[i];
  controls.target.set(x, h, -y);
  camera.position.set(x - 12 * Math.sin(a), h + 5, -y + 12 * Math.cos(a));
  controls.update();
  inspector();
}
function editCourse(a) {
  if (a === 'race') return launch(a);
  const gates = recipe.gates ?? [],
    g = gates[chosenGate];
  if (a === 'repair') {
    const fixes = report.gates.map((gate, i) =>
      report.issues[i] ? repair(bake, objects.colliders, gate) : gates[i],
    );
    const changes = fixes
      .map((gate, i) =>
        report.issues[i] && !gateIssue(bake, objects.colliders, gate)
          ? i + 1 + ' → ' + gate.center[2].toFixed(1) + ' m'
          : '',
      )
      .filter(Boolean);
    if (!changes.length)
      return status('No automatic fix · unlock, move or delete the affected gates');
    if (!confirm('Set absolute elevations? ' + changes.join(', '))) return;
    remember();
    recipe.gates = fixes;
  } else if (a === 'optimize order') {
    const clear = (gate) => {
      if (!gateIssue(bake, objects.colliders, gate)) return gate;
      const fixed = repair(bake, objects.colliders, gate);
      if (!gateIssue(bake, objects.colliders, fixed)) return fixed;
    };
    const opt = optimizeOrder(bake, gates, clear);
    if (!confirm(`Optimize gate order? ${Math.round(opt.before)} m → ${Math.round(opt.after)} m`))
      return;
    remember();
    recipe.gates = opt.gates;
    chosenGate = 0;
  } else if (a === 'scenic' || a === 'regenerate') {
    const route = scenic(bake).filter(
      ({ center: [x, y] }) =>
        Math.abs(x) < recipe.width / 2 - 5 && Math.abs(y) < recipe.depth / 2 - 5,
    );
    const valid = route.map((v) =>
      gateIssue(bake, objects.colliders, v) ? repair(bake, objects.colliders, v) : v,
    );
    if (a === 'regenerate' && g?.locked) return status('Unlock this gate first');
    remember();
    if (a === 'regenerate') gates[chosenGate] = valid[chosenGate % valid.length] ?? g;
    else {
      recipe.gates = transitions(bake, valid, (gate) => {
        if (!gateIssue(bake, objects.colliders, gate)) return gate;
        const fixed = repair(bake, objects.colliders, gate);
        if (!gateIssue(bake, objects.colliders, fixed)) return fixed;
      });
      gates.forEach((v, i) => {
        if (v.locked) recipe.gates.splice(i, 1, v);
      });
      chosenGate = 0;
    }
  } else if (a === 'alternative' || a === 'auto pad') {
    remember();
    if (a === 'alternative') recipe.spawn = report.alternative;
    else delete recipe.spawn;
  } else {
    if (!g) return;
    if (g.locked && a !== 'unlock gate' && a !== 'reverse') return status('Unlock this gate first');
    remember();
    if (a === 'delete') gates.splice(chosenGate, 1);
    if (a === 'lock gate' || a === 'unlock gate') g.locked = a === 'lock gate';
    if (a === 'earlier' || a === 'later') {
      const i = chosenGate + (a === 'earlier' ? -1 : 1);
      if (gates[i] && !gates[i].locked) {
        gates[chosenGate] = gates[i];
        gates[i] = g;
        chosenGate = i;
      }
    }
    if (a === 'reverse') {
      const free = gates.filter((v) => !v.locked);
      recipe.gates = gates.map((v) => {
        if (v.locked) return v;
        const next = free.pop();
        next.yaw_rad = Math.atan2(-Math.sin(next.yaw_rad), -Math.cos(next.yaw_rad));
        return next;
      });
    }
  }
  mode = 'orbit';
  refreshGates();
  saveEdit();
  inspector();
}
$('reports').onclick = $('inspector').onclick = async (e) => {
  const button = e.target.closest('button');
  if (!button) return;
  if (button.dataset.reset) return update(button.dataset.reset, +button.dataset.value);
  if (
    button.closest('#reports') &&
    (button.dataset.conflict || ['repair', 'alternative'].includes(button.dataset.action)) &&
    stage !== RACE
  )
    switchStage(RACE);
  if (button.dataset.conflict) return focusGate(+button.dataset.conflict);
  if (button.dataset.blocked) {
    const pt = bake?.plan?.drainage?.blocked?.[+button.dataset.blocked];
    if (pt) {
      const h = sample(bake.ground, pt[0], pt[1]);
      useCamera(perspective);
      controls.target.set(pt[0], h, -pt[1]);
      camera.position.set(pt[0] + 24, h + 18, -pt[1] + 24);
      controls.update();
    }
    return;
  }
  if (button.dataset.viaAction) {
    const i = +button.closest('[data-via-index]').dataset.viaIndex;
    const va = button.dataset.viaAction;
    if (va === 'move') {
      chosenVia = i;
      mode = 'move via';
      inspector();
      status('Click terrain to move Via ' + (i + 1));
      return;
    }
    remember();
    const via = (explicit().via ??= []);
    if (va === 'remove') via.splice(i, 1);
    if (va === 'up' && i > 0) via.splice(i - 1, 0, via.splice(i, 1)[0]);
    if (va === 'down' && i < via.length - 1) via.splice(i + 1, 0, via.splice(i, 1)[0]);
    chosenVia = Math.min(chosenVia, Math.max(0, via.length - 1));
    generate();
    saveEdit();
    inspector();
    return;
  }
  const a = button.dataset.action;
  if (!a) return;
  if (button.closest('.stroke')) {
    const i = +button.closest('.stroke').dataset.index,
      strokes = recipe.strokes;
    remember();
    if (a === '×') strokes.splice(i, 1);
    if (a === 'hide' || a === 'show') strokes[i].hidden = a === 'hide';
    if (a === 'solo') {
      const all = strokes.every((s, j) => j === i || s.hidden);
      strokes.forEach((s, j) => (s.hidden = !all && i !== j));
    }
    if (a === '↑' && i > 0) strokes.splice(i - 1, 0, strokes.splice(i, 1)[0]);
    if (a === '↓' && i < strokes.length - 1) strokes.splice(i + 1, 0, strokes.splice(i, 1)[0]);
    inspector();
    generate();
    saveEdit();
    return;
  }
  if (a === 'focus') {
    mode = 'orbit';
    if (stage === RACE) return focusGate(chosenGate);
    const { x, y } = currentSites()[selected];
    const h = sample(bake.ground, x, y);
    useCamera(perspective);
    controls.target.set(x, h, -y);
    camera.position.set(x + 48, h + 108, -y + 92);
    controls.update();
    return inspector();
  }
  if (a === 'resize') return resizeDialog();
  if (a === 'pin') {
    if (!(await projects.save('pins'))) return;
    return status('Pinned · Open World projects → Pinned to restore');
  }
  if (overlays.includes(a)) {
    $('layer').value = $('layer').value === a ? 'Landscape' : a;
    showLayer();
    return;
  }
  if (
    [
      'orbit',
      'add',
      'move',
      'brush',
      'measure',
      'section',
      'inspect',
      'trace',
      'via',
      'pad',
      'insert',
    ].includes(a)
  ) {
    clearTool();
    mode = a;
    inspector();
    status(
      a === 'orbit'
        ? camera === mapCamera
          ? 'Pan mode'
          : 'Orbit mode'
        : 'Editing · Esc to finish',
    );
    return;
  }
  if (stage === RACE) return editCourse(a);
  if (Object.hasOwn(palette, a) || masks.includes(a)) {
    layer = a;
    subtract = false;
    switchStage(4);
    return;
  }
  if (a === 'parcels') {
    if (diagnostic) {
      drawLine([]);
      button.classList.remove('selected');
      return;
    }
    button.classList.add('selected');
    diagnostic = new T.Group();
    for (const h of bake.plan.houses) {
      const points = [...h.parcel, h.parcel[0], null, ...h.access];
      for (const line of [points.slice(0, 5), points.slice(-2)]) {
        const path = line.map(([x, y]) => new T.Vector3(x, sample(bake.ground, x, y) + 0.4, -y));
        const edge = new T.Line(
          new T.BufferGeometry().setFromPoints(path),
          new T.LineBasicMaterial({
            color: h.owner === currentSites()[selected].id ? 0xffdc64 : 0x82f9d3,
            depthTest: false,
          }),
        );
        edge.renderOrder = 10;
        diagnostic.add(edge);
      }
    }
    scene.add(diagnostic);
    return;
  }
  if (a === 'Flow arrows') {
    showFlowArrows = !showFlowArrows;
    rebuildFlowArrows();
    inspector();
    return;
  }
  if (a === 'rejected lots') {
    showRejects = !showRejects;
    rebuildRejects();
    inspector();
    return;
  }
  if (a === 'clear cover' || a === 'physical') {
    if (a === 'physical') physical = !physical;
    else clearCover = !clearCover;
    inspector();
    return;
  }
  if (a === 'subtract') {
    subtract = !subtract;
    inspector();
    return;
  }
  if (
    a === 'remove' &&
    (currentSites()[selected].planLock || currentSites()[selected].buildingLock)
  )
    return status('Release the district locks first');
  if (a === 'remove' && currentSites()[selected].locked) return status('Unlock this center first');
  if (a === 'bore' && !(await projects.guard())) return;
  if (['remove', 'suggest', 'lock', 'bore'].includes(a)) clearTool();
  remember();
  if (a === 'bore') {
    recipe = { ...structuredClone(defaults), seed: 1, frame: 'island' };
    $('scroll').scrollTop = 0;
    $('layer').selectedIndex = 0;
    switchView('Aerial');
    selected = 0;
  }
  if (a === 'shuffle') {
    projects.save('candidates');
    recipe.seed = crypto.getRandomValues(new Uint32Array(1))[0];
  }
  if (a === 'suggest') {
    recipe.sites = currentSites().filter((s) => s.locked || s.planLock || s.buildingLock);
    recipe.placement = 'manual';
    recipe.suggest = true;
    selected = 0;
  }
  if (a === 'remove') {
    explicit();
    recipe.sites.splice(selected, 1);
    selected = 0;
  }
  if (a === 'lock' || a === 'unlock') explicit().locked = a === 'lock';
  if (a === 'expand' || a === 'compact') explicit().expansion = a === 'expand';
  if (a === 'accept shortfall') explicit().accepted = true;
  if (['lock plan', 'lock buildings', 'release plan', 'release buildings'].includes(a)) {
    const site = explicit(),
      buildings = a.endsWith('buildings'),
      key = buildings ? 'buildingLock' : 'planLock';
    if (a.startsWith('release')) delete site[key];
    else site[key] = district(bake.plan, site, buildings);
  }
  if (a === 'clear via') explicit().via = [];
  generate();
  saveEdit();
  inspector();
};

const ray = new T.Raycaster(),
  ndc = new T.Vector2();
function hit(e) {
  const b = canvas.getBoundingClientRect();
  ndc.set(((e.clientX - b.left) / b.width) * 2 - 1, 1 - ((e.clientY - b.top) / b.height) * 2);
  ray.setFromCamera(ndc, camera);
  const p = ray.intersectObject(terrainView.land, true)[0]?.point;
  return p ? [Math.round(p.x * 10) / 10, Math.round(-p.z * 10) / 10] : null;
}
let stroke, strokeEstimate;
function dab(p) {
  if (stroke.points.length >= editBudget) return;
  const prev = stroke.points.at(-1);
  if (prev && Math.hypot(p[0] - prev[0], p[1] - prev[1]) < radius * 0.18) return;
  if (prev && (!surface(stroke) || stroke.physical || stroke.clearCover)) {
    const n = Math.ceil(Math.hypot(p[0] - prev[0], p[1] - prev[1]) / (radius * 0.35));
    for (let i = 1; i < n && stroke.points.length < editBudget - 1; i++)
      stroke.points.push(p.map((v, j) => prev[j] + ((v - prev[j]) * i) / n));
  }
  stroke.points.push(p);
  terrainView.paint({ ...stroke, points: prev ? [prev, p] : [p] }, renderer);
}
canvas.addEventListener('pointerdown', (e) => {
  if (e.defaultPrevented || e.button !== 0 || mode === 'orbit' || flying) return;
  if (busy || gesture || failedRecipe || !bake || compareMode)
    return status('Wait for a complete landscape before editing');
  const p = hit(e);
  if (!p) return;
  if (mode === 'inspect' || mode === 'trace') {
    const info = describe(bake, ...p);
    if (mode === 'trace') {
      const { area, length, outlet, path, upstream } = watershed(bake, ...p);
      terrainView.setCatchment(catchmentMask(bake.grid, upstream));
      drawLine(path);
      readout(
        info +
          ' · ' +
          Math.round(area) +
          ' m² (' +
          (area / 10000).toFixed(2) +
          ' ha) · ' +
          Math.round(length) +
          ' m → ' +
          outlet,
      );
    } else readout(info);
    return;
  }
  if (mode === 'section' || mode === 'measure') {
    if (!firstPoint) {
      firstPoint = p;
      toolHint();
      status('Pick an end point');
      return;
    }
    drawLine([firstPoint, p]);
    readout(Math.hypot(p[0] - firstPoint[0], p[1] - firstPoint[1]).toFixed(1) + ' m');
    if (mode === 'section') $('readout').innerHTML = profile(bake, firstPoint, p);
    firstPoint = null;
    toolHint();
    status('Measurement complete');
    return;
  }
  if (mode === 'via') {
    if ((currentSites()[selected].via?.length ?? 0) >= 16)
      return status('Maximum of 16 via points');
    remember();
    (explicit().via ??= []).push(p);
    generate();
    saveEdit();
    mode = 'orbit';
    inspector();
    return;
  }
  if (mode === 'move via') {
    remember();
    const via = (explicit().via ??= []);
    via[chosenVia] = p;
    generate();
    saveEdit();
    mode = 'orbit';
    inspector();
    return;
  }
  if (mode === 'pad') {
    remember();
    recipe.spawn = { x: p[0], y: p[1], yaw_rad: spawn.yaw_rad };
    refreshGates();
    saveEdit();
    mode = 'orbit';
    inspector();
    status(report.blocked ? 'Start pad blocked · ' + report.blocked : 'Start pad placed');
    return;
  }
  if (mode === 'brush') {
    if (
      recipe.strokes.length >= 1024 ||
      recipe.strokes.reduce((n, s) => n + s.points.length, 0) >= 50000
    ) {
      status('Recipe stroke limit reached');
      return;
    }
    editBudget = 50000 - recipe.strokes.reduce((n, s) => n + s.points.length, 0);
    stroke = { layer, radius, points: [] };
    if (!surface(stroke)) Object.assign(stroke, { strength, falloff, subtract });
    else if (layer !== 'erase') {
      stroke.physical = physical && Object.hasOwn(contacts, layer);
      stroke.clearCover = clearCover;
    }
    if (['flatten', 'grade'].includes(layer)) stroke.target = sample(bake.bed, ...p);
    available();
    canvas.setPointerCapture(e.pointerId);
    dab(p);
    return;
  }
  const [x, y] = p;
  if (stage === RACE) {
    if (mode !== 'move' && recipe.gates?.length >= 128) return status('Maximum of 128 gates');
    if (mode === 'move' && recipe.gates?.[chosenGate]?.locked)
      return status('Unlock this gate first');
    remember();
    const gates = (recipe.gates ??= []);
    if (mode === 'insert') {
      gates.splice(++chosenGate, 0, gateAt(bake, x, y));
      mode = 'orbit';
    } else if (mode === 'add') {
      const prev = gates.at(-1);
      const yaw = prev ? Math.atan2(x - prev.center[0], y - prev.center[1]) : 0;
      if (gates.length === 1 && !prev.locked) prev.yaw_rad = yaw;
      chosenGate = gates.push(gateAt(bake, x, y, yaw)) - 1;
    } else {
      const g = gates[chosenGate];
      g.center = gateAt(bake, x, y, g.yaw_rad, g.radius_m).center;
      mode = 'orbit';
    }
    refreshGates();
    saveEdit();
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
  if (mode === 'add')
    selected = recipe.sites.push({ x, y, id: crypto.randomUUID(), ...siteDefaults }) - 1;
  else Object.assign(site, { x, y });
  mode = 'orbit';
  inspector();
  generate();
  saveEdit();
});
canvas.addEventListener('pointermove', (e) => {
  if (controls.points.has(e.pointerId) || busy || flying || !terrainView || mode !== 'brush')
    return;
  const p = hit(e);
  if (!p) {
    terrainView.cursor.z = 0;
    return;
  }
  terrainView.cursor.set(p[0], -p[1], radius);
  if (bake?.grid) {
    const fp = brushFootprint(bake.grid, p[0], p[1], radius, {
      layer,
      strength,
      falloff,
      subtract,
      physical: physical && Object.hasOwn(contacts, layer),
      clearCover,
    });
    if ($('status').textContent !== fp.label) status(fp.label);
  }
  if (stroke) dab(p);
});
canvas.addEventListener('pointerleave', () => {
  if (terrainView) terrainView.cursor.z = 0;
  if (mode === 'brush' && !stroke && !busy) status('');
});
function finishStroke() {
  if (!stroke) return;
  const remaining = 50000 - recipe.strokes.reduce((n, s) => n + s.points.length, 0);
  const clipped = stroke.points.length > remaining;
  if (clipped) stroke.points.length = remaining;
  remember();
  if (stroke.layer === 'grade') stroke.end = sample(bake.bed, ...stroke.points.at(-1));
  if (
    ['raise', 'lower', 'grade', 'smooth', 'flatten', 'spine', 'valley axis'].includes(stroke.layer)
  )
    strokeEstimate = { id: id + 1, bed: bake.bed };
  recipe.strokes.push(stroke);
  terrainView.surfaceZones = surfaceZones(recipe.strokes, bake.plan.roads);
  // Replay the committed polyline to avoid accumulating alpha at dab joins.
  if (surface(stroke)) terrainView.repaint(recipe.strokes, clipped ? undefined : stroke, renderer);
  if (!surface(stroke) || stroke.clearCover) generate();
  else status(`Painted ${stroke.layer} · ${recipe.strokes.length} strokes`);
  stroke = null;
  saveEdit();
  inspector();
  available();
}
canvas.addEventListener('pointerup', finishStroke);
canvas.addEventListener('pointercancel', () => {
  cancelGesture();
  available();
});
$('exit-flight').onclick = stopTestFly;
$('fly').onclick = async () => {
  if (!bake || busy || gesture || flying || report.blocked || compareMode || failedRecipe) return;
  const testPad =
    !recipe.spawn &&
    bake.plan.tunnels.length &&
    $('view').querySelector('.selected')?.dataset.action === 'Tunnel'
      ? approach(bake.plan.tunnels[0], 7)
      : spawn;
  const blocked = spawnIssue(bake, objects.colliders, testPad);
  if (blocked) {
    status('Test pad blocked · ' + blocked + ' · choose another view or place a pad');
    return;
  }
  const previousLayer = $('layer').selectedIndex;
  $('layer').selectedIndex = 0;
  showLayer();
  const overlaysToRestore = [flowMesh, rejectMesh, diagnostic].filter(Boolean);
  for (const mesh of overlaysToRestore) mesh.visible = false;
  terrainView.metreGrid.value = 0;
  const catchment = terrainView.showCatchment.value;
  terrainView.showCatchment.value = 0;
  sky.visible = true;
  if (terrainView.horizon) terrainView.horizon.visible = true;
  terrainView.cursor.z = 0;
  $('exit-flight').disabled = true;
  delete $('scene').dataset.flight;
  flying = true;
  applyVisibility(terrainView, objects, 0, visibility);
  if (gateMesh) gateMesh.visible = true;
  scene.fog = new T.FogExp2(0xc9dce1, 0.00059);
  if (directionMesh) directionMesh.visible = false;
  controls.enabled = false;
  document.body.classList.add('fly');
  await startTestFly(
    flightDoc(bake),
    scene,
    $('scene'),
    () => {
      flying = false;
      scene.fog = null;
      $('layer').selectedIndex = previousLayer;
      showLayer();
      terrainView.metreGrid.value = gridLines;
      terrainView.showCatchment.value = catchment;
      for (const mesh of overlaysToRestore) mesh.visible = true;
      if (directionMesh) directionMesh.visible = visibility.gates && stage === RACE;
      controls.enabled = true;
      document.body.classList.remove('fly');
    },
    renderer,
    {
      spawn: testPad,
      gates: report.gates,
      surfaceZones: terrainView.surfaceZones,
      colliders: objects.colliders,
      onFrame: ({ agl, position, crashed }) => {
        $('scene').dataset.flight = JSON.stringify({ agl, position, crashed });
      },
    },
  );
  $('exit-flight').disabled = false;
};
let last = performance.now(),
  frames = 0;
const pin = new T.Vector3();
function animate(now) {
  requestAnimationFrame(animate);
  const liveObjects = staged?.built.objects ?? objects;
  const liveTerrain = staged?.built.view ?? terrainView;
  if (liveObjects) liveObjects.breeze.value.z = now * 0.0019;
  if (liveTerrain) liveTerrain.time.value = now * 0.001;
  if (!flying) {
    // Hide the non-editable horizon when looking straight down at the map.
    const overhead = camera === mapCamera;
    sky.visible = !overhead;
    if (terrainView?.horizon) terrainView.horizon.visible = !overhead;
    if (staged?.built.view.horizon) staged.built.view.horizon.visible = !overhead;
    $('compass').style.transform = 'rotate(' + controls.getAzimuthalAngle() + 'rad)';
    renderer.render(scene, camera);
    const marker = $('start-marker');
    marker.hidden = stage !== RACE || !recipe.spawn || busy || compareMode || !bake;
    if (!marker.hidden) {
      const { x, y } = recipe.spawn;
      pin.set(x, sample(bake.ground, x, y) + 1, -y).project(camera);
      marker.hidden = Math.abs(pin.z) > 1;
      marker.style.left = (pin.x + 1) * 50 + '%';
      marker.style.top = (1 - pin.y) * 50 + '%';
    }
    const labels = [];
    if ((stage === 3 || stage === RACE) && bake)
      for (const button of $('pins').children) {
        const i = button.dataset.index;
        if (stage === RACE) {
          if (!(report?.gates[i] ?? recipe.gates?.[i])) continue;
          const [x, y, z] = (report?.gates[i] ?? recipe.gates[i]).center;
          pin.set(x, z, -y).project(camera);
        } else if (button.dataset.via !== undefined) {
          const v = currentSites()[selected]?.via?.[button.dataset.via];
          if (!v) continue;
          pin.set(v[0], sample(bake.ground, v[0], v[1]) + 3, -v[1]).project(camera);
        } else {
          const site = currentSites()[i];
          if (!site) continue;
          pin.set(site.x, sample(bake.ground, site.x, site.y) + 2, -site.y).project(camera);
        }
        button.hidden = pin.z > 1 || pin.z < -1;
        button.style.left = (pin.x + 1) * 50 + '%';
        let offset = 0;
        if (stage === RACE && !button.hidden) {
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
connect();
historyButtons();
inspector();
generate();
projects.resume();
requestAnimationFrame(animate);
