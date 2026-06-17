/**
 * builder/main.js — 3D Object Builder page bootstrap
 *
 * URL: /builder
 * HTML: frontend/builder.html
 *
 * This module is a STUB that the builder team will flesh out.
 * It establishes the canonical structure so both teams know what to extend:
 *   - init() is the single public entry-point; call it once from the HTML
 *   - All sub-systems extend this file's exports; they do NOT replace main.js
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

// ---------------------------------------------------------------------------
// Module state (private to this page)
// ---------------------------------------------------------------------------

let scene, camera, renderer, orbitRig, gizmo, raycaster;
let selectedObject = null;
let transformMode = 'translate';
let snapStep = 1;

// Pickable objects list (maintained by object management code)
const sceneObjects = [];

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
  camera = new THREE.PerspectiveCamera(60, w / h, 0.1, 2000);
  camera.position.set(10, 10, 10);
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
    minDistance: 0.5,
    maxDistance: 500,
  });

  // -- Transform gizmo --
  gizmo = createTransformGizmo(scene, { mode: transformMode, size: 1 });

  // -- Raycaster --
  raycaster = new THREE.Raycaster();

  // -- Ground grid (reference only — not pickable) --
  const grid = new THREE.GridHelper(20, 20, 0xf0a519, 0x2a2f38);
  scene.add(grid);

  // -- Lights --
  scene.add(new THREE.AmbientLight(0xffffff, 0.5));
  const sun = new THREE.DirectionalLight(0xffffff, 1.0);
  sun.position.set(10, 20, 10);
  sun.castShadow = true;
  scene.add(sun);

  // -- Input wiring --
  _wireToolbar();
  _wirePrimitiveList();
  renderer.domElement.addEventListener('click', _onViewportClick);

  // -- Resize --
  window.addEventListener('resize', _onResize);

  // -- Render loop --
  _animate();

  console.info('[builder] initialised');
}

// ---------------------------------------------------------------------------
// Add a primitive to the scene
// ---------------------------------------------------------------------------

function _addPrimitive(shape) {
  let geo;
  switch (shape) {
    case 'box':      geo = new THREE.BoxGeometry(1, 1, 1); break;
    case 'cylinder': geo = new THREE.CylinderGeometry(0.5, 0.5, 1, 12); break;
    case 'sphere':   geo = new THREE.SphereGeometry(0.5, 16, 12); break;
    case 'cone':     geo = new THREE.ConeGeometry(0.5, 1, 12); break;
    case 'torus':    geo = new THREE.TorusGeometry(0.5, 0.15, 8, 24); break;
    default:         geo = new THREE.BoxGeometry(1, 1, 1); break;
  }
  const mat = new THREE.MeshLambertMaterial({ color: 0x4488cc });
  const mesh = new THREE.Mesh(geo, mat);
  mesh.position.set(
    (Math.random() - 0.5) * 4,
    0.5,
    (Math.random() - 0.5) * 4,
  );
  mesh.castShadow = true;
  mesh.userData.type = shape;
  scene.add(mesh);
  sceneObjects.push(mesh);
  _select(mesh);
  _updateSceneList();
}

// ---------------------------------------------------------------------------
// Selection
// ---------------------------------------------------------------------------

function _select(obj) {
  selectedObject = obj;
  if (obj) {
    gizmo.attach(obj);
    document.getElementById('status-selected').textContent = `selected: ${obj.userData.type ?? 'object'}`;
    _updateTransformProps(obj);
  } else {
    gizmo.detach();
    document.getElementById('status-selected').textContent = 'selected: none';
    document.getElementById('transform-props').textContent = 'Select an object';
  }
}

function _updateTransformProps(obj) {
  const p = obj.position;
  const r = obj.rotation;
  const s = obj.scale;
  document.getElementById('transform-props').innerHTML =
    `pos: ${p.x.toFixed(2)}, ${p.y.toFixed(2)}, ${p.z.toFixed(2)}<br>` +
    `rot Y: ${(r.y * 180 / Math.PI).toFixed(1)}&deg;<br>` +
    `scale: ${s.x.toFixed(3)}`;
}

function _updateSceneList() {
  const el = document.getElementById('scene-list');
  if (!el) return;
  if (sceneObjects.length === 0) {
    el.textContent = 'Empty';
    return;
  }
  el.innerHTML = sceneObjects.map((o, i) =>
    `<div style="padding:3px 0;cursor:pointer;color:var(--text)" data-idx="${i}">${o.userData.type ?? 'object'} #${i}</div>`,
  ).join('');
  el.querySelectorAll('[data-idx]').forEach(el2 => {
    el2.addEventListener('click', () => _select(sceneObjects[parseInt(el2.dataset.idx, 10)]));
  });
}

// ---------------------------------------------------------------------------
// Viewport click → pick
// ---------------------------------------------------------------------------

function _onViewportClick(e) {
  const ndc = ndcFromEvent(e, renderer.domElement);
  const hit = pick(ndc, camera, sceneObjects, raycaster);
  _select(hit ? hit.object : null);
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

  document.getElementById('btn-save')?.addEventListener('click', () => {
    console.log('[builder] save — not yet implemented');
  });

  document.getElementById('btn-export')?.addEventListener('click', () => {
    console.log('[builder] export GLB — not yet implemented');
  });

  document.getElementById('btn-load')?.addEventListener('click', () => {
    console.log('[builder] load — not yet implemented');
  });
}

function _wirePrimitiveList() {
  document.querySelectorAll('[data-shape]').forEach(btn => {
    btn.addEventListener('click', () => _addPrimitive(btn.dataset.shape));
  });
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
  }
  renderer.render(scene, camera);
}

// ---------------------------------------------------------------------------
// Auto-init when loaded as a module directly from HTML
// ---------------------------------------------------------------------------

init();
