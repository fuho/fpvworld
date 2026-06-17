/**
 * maps-editor/main.js — Map Editor page bootstrap
 *
 * URL: /maps/editor
 * HTML: frontend/maps/editor.html
 *
 * This module is a STUB that the map-editor team will flesh out.
 * It establishes the canonical structure so both teams know what to extend:
 *   - init() is the single public entry-point; call it once from the HTML
 *   - All sub-systems extend this file's exports; they do NOT replace main.js
 *
 * INTERFACE FROZEN on feature/world-editors — see WORLD-EDITORS-INTERFACE.md.
 */

import * as THREE from 'three';
import { createOrbitRig, pick, ndcFromEvent } from '../edit-core/edit-core.js';
import { createMap } from './map-doc.js';

// ---------------------------------------------------------------------------
// Module state (private to this page)
// ---------------------------------------------------------------------------

let scene, camera, renderer, orbitRig, raycaster;
let activeDoc = null;
let groundGrid = null;

// ---------------------------------------------------------------------------
// init — single public entry point
// ---------------------------------------------------------------------------

/**
 * Bootstrap the Map Editor page.
 * Called once from the <script type="module"> in maps/editor.html.
 *
 * @param {Object} [opts]
 * @param {string} [opts.viewportId]  id of the container div (default 'viewport')
 */
export function init(opts = {}) {
  const containerId = opts.viewportId ?? 'viewport';
  const container = document.getElementById(containerId);
  if (!container) {
    console.error(`[maps-editor] container #${containerId} not found`);
    return;
  }

  // -- Scene --
  scene = new THREE.Scene();
  scene.background = new THREE.Color(0x050709);
  scene.fog = new THREE.Fog(0x050709, 800, 2000);

  // -- Camera --
  const w = container.clientWidth || window.innerWidth;
  const h = container.clientHeight || window.innerHeight;
  camera = new THREE.PerspectiveCamera(60, w / h, 0.5, 5000);
  camera.position.set(0, 120, 200);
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
    maxDistance: 2000,
  });

  // -- Raycaster (reused each pick) --
  raycaster = new THREE.Raycaster();

  // -- Default map document --
  activeDoc = createMap({ name: 'New Map', size_m: 512, spacing_m: 2 });

  // -- Ground grid --
  groundGrid = buildGroundGrid(activeDoc.size_m);
  scene.add(groundGrid);

  // -- Ambient + directional light --
  scene.add(new THREE.AmbientLight(0xffffff, 0.4));
  const sun = new THREE.DirectionalLight(0xffffff, 1.2);
  sun.position.set(200, 400, 200);
  sun.castShadow = true;
  scene.add(sun);

  // -- Toolbar placeholder wiring --
  _wireToolbar();

  // -- Resize handler --
  window.addEventListener('resize', _onResize);

  // -- Render loop --
  _animate();

  console.info('[maps-editor] initialised — doc:', activeDoc.name);
}

// ---------------------------------------------------------------------------
// Ground grid
// ---------------------------------------------------------------------------

function buildGroundGrid(size_m) {
  const divisions = Math.min(64, Math.round(size_m / 8));
  const grid = new THREE.GridHelper(size_m, divisions, 0x19f0a5, 0x2a2f38);
  grid.position.y = 0;
  return grid;
}

// ---------------------------------------------------------------------------
// Toolbar wiring (placeholder)
// ---------------------------------------------------------------------------

function _wireToolbar() {
  document.querySelectorAll('[data-tool]').forEach(btn => {
    btn.addEventListener('click', () => {
      document.querySelectorAll('[data-tool]').forEach(b => b.classList.remove('active'));
      btn.classList.add('active');
    });
  });

  document.getElementById('btn-save')?.addEventListener('click', () => {
    console.log('[maps-editor] save — not yet implemented');
  });

  document.getElementById('btn-export')?.addEventListener('click', () => {
    console.log('[maps-editor] export — not yet implemented');
  });

  document.getElementById('btn-load')?.addEventListener('click', () => {
    console.log('[maps-editor] load — not yet implemented');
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
  renderer.render(scene, camera);
}

// ---------------------------------------------------------------------------
// Auto-init when loaded as a module directly from HTML
// ---------------------------------------------------------------------------

init();
