/**
 * builder/main.js — 3D Object Builder page bootstrap
 *
 * URL: /builder
 * HTML: frontend/builder.html
 *
 * Architecture:
 *   - Part palette: part-library.js provides part registry + DOM picker
 *   - Assembly: assembly.js tracks placed parts + anchor bindings
 *   - Compile: compile-to-drone.js compiles the assembly to a valid drone JSON
 *   - Camera/gizmo/pick: edit-core.js (FROZEN — do not fork)
 *
 * Extension rule: sub-systems add to this file's exports; they do NOT replace
 * main.js. init() is the single public entry-point called once from the HTML.
 *
 * INTERFACE FROZEN on feature/world-editors — see WORLD-EDITORS-INTERFACE.md.
 */

import * as THREE from 'three';
import {
  createOrbitRig,
  createTransformGizmo,
  pick,
  snapToGrid,
  ndcFromEvent,
} from '../edit-core/edit-core.js';
import { mountPartPicker, listAllParts } from './part-library.js';
import { createAssembly } from './assembly.js';
import { compileToDrone, validateCompiledDrone } from './compile-to-drone.js';

// ---------------------------------------------------------------------------
// Module state (private to this page)
// ---------------------------------------------------------------------------

let scene, camera, renderer, orbitRig, gizmo, raycaster;
let selectedObject = null;
let transformMode = 'translate';
let snapStep = 0.1;

// Assembly state
let assembly = null;

// Pickable objects list (maintained by object management code)
const sceneObjects = [];

// Map from THREE.Group uuid → assembly part id (for selection)
const groupToPartId = new Map();

// ---------------------------------------------------------------------------
// init — single public entry point
// ---------------------------------------------------------------------------

/**
 * Bootstrap the 3D Object Builder page.
 * Called once from the <script type="module"> in builder.html.
 *
 * @param {Object} [opts]
 * @param {string} [opts.viewportId]  id of the container div (default 'viewport')
 */
export function init(opts = {}) {
  const containerId = opts.viewportId ?? 'viewport';
  const container = document.getElementById(containerId);
  if (!container) {
    console.error(`[builder] container #${containerId} not found`);
    return;
  }

  // -- Scene --
  scene = new THREE.Scene();
  scene.background = new THREE.Color(0x050709);

  // -- Camera --
  const w = container.clientWidth || window.innerWidth;
  const h = container.clientHeight || window.innerHeight;
  camera = new THREE.PerspectiveCamera(60, w / h, 0.01, 2000);
  camera.position.set(0.5, 0.5, 0.5);
  camera.lookAt(0, 0, 0);

  // -- Renderer --
  renderer = new THREE.WebGLRenderer({ antialias: true });
  renderer.setPixelRatio(Math.min(window.devicePixelRatio, 2));
  renderer.setSize(w, h);
  renderer.shadowMap.enabled = true;
  container.appendChild(renderer.domElement);

  // -- Orbit rig --
  orbitRig = createOrbitRig(camera, renderer.domElement, {
    target: new THREE.Vector3(0, 0, 0),
    minDistance: 0.05,
    maxDistance: 10,
  });

  // -- Transform gizmo --
  gizmo = createTransformGizmo(scene, { mode: transformMode, size: 0.05 });

  // -- Raycaster --
  raycaster = new THREE.Raycaster();

  // -- Ground grid (reference only — not pickable, drone-scale: 20cm cells) --
  const grid = new THREE.GridHelper(0.5, 10, 0xf0a519, 0x2a2f38);
  scene.add(grid);

  // -- Lights --
  scene.add(new THREE.AmbientLight(0xffffff, 0.6));
  const sun = new THREE.DirectionalLight(0xffffff, 1.0);
  sun.position.set(1, 2, 1);
  sun.castShadow = true;
  scene.add(sun);

  // -- Assembly --
  assembly = createAssembly();

  // -- Input wiring --
  _wireToolbar();
  _wirePartPicker();
  renderer.domElement.addEventListener('click', _onViewportClick);

  // -- Resize --
  window.addEventListener('resize', _onResize);

  // -- Render loop --
  _animate();

  console.info('[builder] initialised');
}

// ---------------------------------------------------------------------------
// Part picker — add a part to the assembly
// ---------------------------------------------------------------------------

function _wirePartPicker() {
  const container = document.getElementById('part-picker');
  if (!container) return;
  mountPartPicker(container, (part) => {
    _addPart(part);
  });
}

function _addPart(part) {
  // Build the THREE.Group from the part's meshFactory
  const group = part.meshFactory(part.params);
  // Place near origin with slight random offset so stacking is visible
  group.position.set(
    (Math.random() - 0.5) * 0.05,
    0.01,
    (Math.random() - 0.5) * 0.05,
  );
  scene.add(group);
  sceneObjects.push(group);

  // Register in assembly
  const partId = assembly.addPart(part, group, [
    group.position.x, group.position.y, group.position.z,
  ]);
  groupToPartId.set(group.uuid, partId);

  _select(group);
  _updateAssemblyList();
  _updateSceneList();
  _updateStatusBar();
  _updateValidationStatus();
}

// ---------------------------------------------------------------------------
// Selection
// ---------------------------------------------------------------------------

function _select(obj) {
  selectedObject = obj;
  if (obj) {
    gizmo.attach(obj);
    const partId = groupToPartId.get(obj.uuid);
    const entry = partId ? assembly.parts.get(partId) : null;
    document.getElementById('status-selected').textContent =
      `selected: ${entry ? entry.part.type : (obj.userData.type ?? 'object')}`;
    _updateTransformProps(obj);
    _updatePartInfo(entry);
  } else {
    gizmo.detach();
    document.getElementById('status-selected').textContent = 'selected: none';
    document.getElementById('transform-props').textContent = 'Select a part';
    document.getElementById('part-info').textContent = '—';
  }
}

function _updateTransformProps(obj) {
  const p = obj.position;
  const r = obj.rotation;
  document.getElementById('transform-props').innerHTML =
    `pos: ${p.x.toFixed(4)}, ${p.y.toFixed(4)}, ${p.z.toFixed(4)}<br>` +
    `rot Y: ${(r.y * 180 / Math.PI).toFixed(1)}&deg;`;
}

function _updatePartInfo(entry) {
  const el = document.getElementById('part-info');
  if (!el) return;
  if (!entry) { el.textContent = '—'; return; }
  const { part } = entry;
  const lines = [
    `type: ${part.type}`,
    `mass: ${part.massG}g`,
    ...Object.entries(part.params).map(([k, v]) => `${k}: ${v}`),
  ];
  el.innerHTML = lines.join('<br>');
}

function _updateAssemblyList() {
  const el = document.getElementById('assembly-list');
  if (!el) return;
  if (assembly.parts.size === 0) {
    el.innerHTML = '<span style="color:var(--dim);font-size:11px">No parts placed</span>';
    return;
  }
  el.innerHTML = [...assembly.parts.entries()].map(([id, entry]) =>
    `<div style="padding:2px 0;font-size:11px;cursor:pointer;color:var(--text)" data-aid="${id}">` +
    `${entry.part.type} (${entry.part.massG}g)</div>`,
  ).join('');
  el.querySelectorAll('[data-aid]').forEach(el2 => {
    el2.addEventListener('click', () => {
      const aid = el2.dataset.aid;
      const entry = assembly.parts.get(aid);
      if (entry) _select(entry.group);
    });
  });
}

function _updateSceneList() {
  const el = document.getElementById('scene-list');
  if (!el) return;
  if (sceneObjects.length === 0) { el.textContent = 'Empty'; return; }
  el.innerHTML = sceneObjects.map((o, i) =>
    `<div style="padding:2px 0;font-size:11px;cursor:pointer;color:var(--dim)" data-idx="${i}">` +
    `${o.userData.type ?? 'group'} #${i}</div>`,
  ).join('');
  el.querySelectorAll('[data-idx]').forEach(el2 => {
    el2.addEventListener('click', () => _select(sceneObjects[parseInt(el2.dataset.idx, 10)]));
  });
}

function _updateStatusBar() {
  const el = document.getElementById('status-assembly');
  if (el) el.textContent = `assembly: ${assembly.parts.size} parts`;
}

// ---------------------------------------------------------------------------
// Live validation status — run on every assembly change, update the validate
// result element so users see errors as they build without pressing the button.
// ---------------------------------------------------------------------------

function _updateValidationStatus() {
  const el = document.getElementById('validate-result');
  if (!el) return;

  const frameCount = [...assembly.parts.values()].filter(e => e.part.type === 'frame').length;
  const armCount   = [...assembly.parts.values()].filter(e => e.part.type === 'arm').length;

  if (assembly.parts.size === 0) {
    el.textContent = 'Add a frame and 4 arms to build a drone';
    el.className = '';
    return;
  }

  const result = assembly.validate();
  if (result.valid) {
    el.textContent = `Ready — ${frameCount} frame, ${armCount} arms, symmetric`;
    el.className = 'ok';
  } else {
    // Concise one-line status: lead with arm count so it updates as you add arms
    const summary = `${frameCount} frame / ${armCount} of 4 arms — ${result.errors[0]}`;
    el.textContent = summary;
    el.className = 'err';
  }
}

// ---------------------------------------------------------------------------
// Viewport click → pick
// ---------------------------------------------------------------------------

function _onViewportClick(e) {
  const ndc = ndcFromEvent(e, renderer.domElement);
  const hit = pick(ndc, camera, sceneObjects, raycaster);
  _select(hit ? hit.object.parent ?? hit.object : null);
}

// ---------------------------------------------------------------------------
// Toolbar wiring
// ---------------------------------------------------------------------------

function _wireToolbar() {
  document.querySelectorAll('[data-mode]').forEach(btn => {
    btn.addEventListener('click', () => {
      transformMode = btn.dataset.mode;
      document.querySelectorAll('[data-mode]').forEach(b => b.classList.remove('active'));
      btn.classList.add('active');
      gizmo.setMode(transformMode);
      document.getElementById('status-mode').textContent = `mode: ${transformMode}`;
    });
  });

  document.getElementById('snap-select')?.addEventListener('change', e => {
    snapStep = parseFloat(e.target.value);
  });

  document.getElementById('btn-validate')?.addEventListener('click', () => {
    // Full validation with all error lines (vs the live one-line summary)
    const result = assembly.validate();
    const el = document.getElementById('validate-result');
    if (!el) return;
    if (result.valid) {
      el.textContent = 'Valid assembly';
      el.className = 'ok';
    } else {
      el.textContent = result.errors.join(' | ');
      el.className = 'err';
    }
  });

  document.getElementById('btn-export')?.addEventListener('click', () => {
    try {
      const drone = compileToDrone(assembly, { name: 'Custom Builder Drone' });
      const validation = validateCompiledDrone(drone);
      if (!validation.valid) {
        console.warn('[builder] compiled drone has errors:', validation.errors);
      }
      const json = JSON.stringify(drone, null, 2);
      const blob = new Blob([json], { type: 'application/json' });
      const url = URL.createObjectURL(blob);
      const a = document.createElement('a');
      a.href = url;
      a.download = 'custom-drone.json';
      a.click();
      URL.revokeObjectURL(url);
      console.info('[builder] exported drone JSON');
    } catch (err) {
      console.error('[builder] export failed:', err.message);
    }
  });

  document.getElementById('btn-test-fly')?.addEventListener('click', () => {
    _testFly();
  });
}

// ---------------------------------------------------------------------------
// Test Fly — compile and open in the sim
// ---------------------------------------------------------------------------

function _testFly() {
  try {
    const drone = compileToDrone(assembly, { name: 'Builder Test Drone' });
    const validation = validateCompiledDrone(drone);
    if (!validation.valid) {
      console.warn('[builder] test-fly: compiled drone has validation errors:', validation.errors);
      // Still attempt to fly — the sim may accept it
    }
    // Store in sessionStorage so the main sim can pick it up on navigate
    try {
      sessionStorage.setItem('builder_test_drone', JSON.stringify(drone));
    } catch { /* quota or sandboxed */ }
    console.info('[builder] test-fly: compiled drone stored, navigating to sim...');
    window.location.href = '/?builder_test=1';
  } catch (err) {
    console.error('[builder] test-fly failed:', err.message);
  }
}

// ---------------------------------------------------------------------------
// Resize
// ---------------------------------------------------------------------------

function _onResize() {
  const container = renderer.domElement.parentElement;
  if (!container) return;
  const w = container.clientWidth;
  const h = container.clientHeight;
  camera.aspect = w / h;
  camera.updateProjectionMatrix();
  renderer.setSize(w, h);
}

// ---------------------------------------------------------------------------
// Render loop
// ---------------------------------------------------------------------------

function _animate() {
  requestAnimationFrame(_animate);
  orbitRig.update();
  if (selectedObject) {
    gizmo.update();
    _updateTransformProps(selectedObject);
    // Sync snap on drag: snap selected object position to grid
    if (snapStep > 0) snapToGrid(selectedObject.position, snapStep);
    // Try anchor snap + validation sync on every drag frame
    _syncSelectedPartOnDrag();
  }
  renderer.render(scene, camera);
}

// ---------------------------------------------------------------------------
// Per-frame snap + validation sync (runs in _animate while an object is selected)
// ---------------------------------------------------------------------------

// Track the last seen position of the selected object to detect drags.
const _lastPos = new THREE.Vector3();
let _snapCooldown = 0; // frames: prevent re-snap thrash after a snap fires

function _syncSelectedPartOnDrag() {
  if (!selectedObject) return;
  const partId = groupToPartId.get(selectedObject.uuid);
  if (!partId) return;
  const entry = assembly.parts.get(partId);
  if (!entry) return;

  const pos = selectedObject.position;
  const moved = !pos.equals(_lastPos);
  _lastPos.copy(pos);

  if (!moved) return; // nothing changed this frame

  // Sync assembly position bookkeeping
  entry.position.copy(pos);

  // Snap attempt (skip for a few frames after a snap to avoid flicker)
  if (_snapCooldown > 0) { _snapCooldown--; return; }

  const freeAnchors = assembly.getAllFreeAnchors();
  const binding = assembly.trySnap(partId, pos, freeAnchors, 0.05);
  if (binding) {
    const snapped = binding.snappedPos;
    selectedObject.position.set(snapped.x, snapped.y, snapped.z);
    entry.position.copy(selectedObject.position);
    _lastPos.copy(selectedObject.position);
    _snapCooldown = 10; // skip 10 frames after snap
  }

  _updateValidationStatus();
}

// ---------------------------------------------------------------------------
// Auto-init when loaded as a module directly from HTML
// ---------------------------------------------------------------------------

init();
