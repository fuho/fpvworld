/**
 * test-fly.js — Test-fly mode for the Map Editor.
 *
 * Loads terrain into the Rust WASM sim, spawns a drone, and runs a fixed-step
 * physics loop at 1 kHz.
 *
 * Browser-only integration module: no unit tests.
 *
 * Chosen craft: "cinelog35" — a stable cinewoop-style quad with forgiving rates,
 * easy to hover and unlikely to flip on the first throttle input.
 *
 * PHASE 3a fixes:
 *   - Dedicated fly camera (perspective, chases drone)
 *   - Dedicated render loop (decoupled from editor render loop)
 *   - ESC always restores UI even if sim fails
 *   - "ESC to exit" hint rendered on screen
 */

import * as THREE from 'three';
import { getSim, initWasm } from '../wasm-bridge.js';
import { toTerrainSpec } from './map-doc.js';

// ---------------------------------------------------------------------------
// Module state
// ---------------------------------------------------------------------------

const STEP = 1 / 1000;   // fixed physics step: 1 ms

let _rafId = null;
let _droneId = null;
let _overlay = null;
let _container = null;
let _onStop = null;
let _sim = null;
let _droneMesh = null;   // simple visual proxy: two crossed boards + sphere body
let _scene = null;       // THREE.Scene passed by caller
let _flyCamera = null;   // perspective camera that chases the drone
let _renderer = null;    // WebGLRenderer — passed in or found in container

// ---------------------------------------------------------------------------
// Public: startTestFly
// ---------------------------------------------------------------------------

/**
 * Enter test-fly mode.
 *
 * @param {MapDoc} doc
 * @param {THREE.Scene} scene  (unused here — renderer handles visuals)
 * @param {HTMLElement} container  page container for the ESC overlay
 * @param {Function} onStop  called when the user presses Esc
 */
/**
 * Build a minimal drone visual proxy (frame cross + body sphere).
 * No textures — just coloured MeshBasicMaterial so it works without lights.
 */
function _buildDroneMesh() {
  const group = new THREE.Group();

  // Body sphere
  const body = new THREE.Mesh(
    new THREE.SphereGeometry(0.12, 8, 6),
    new THREE.MeshBasicMaterial({ color: 0x19f0a5 }),
  );
  group.add(body);

  // Two arm bars (X and Z axes)
  const armMat = new THREE.MeshBasicMaterial({ color: 0xffffff });
  const barGeo = new THREE.BoxGeometry(0.5, 0.04, 0.04);
  const barX = new THREE.Mesh(barGeo, armMat);
  const barZ = new THREE.Mesh(barGeo, armMat);
  barZ.rotation.y = Math.PI / 2;
  group.add(barX, barZ);

  // Motor blobs at arm tips
  const motorMat = new THREE.MeshBasicMaterial({ color: 0xff6600 });
  const motorGeo = new THREE.CylinderGeometry(0.06, 0.06, 0.04, 6);
  const offsets = [
    [  0.25, 0.03,  0    ],
    [ -0.25, 0.03,  0    ],
    [  0,    0.03,  0.25 ],
    [  0,    0.03, -0.25 ],
  ];
  for (const [x, y, z] of offsets) {
    const m = new THREE.Mesh(motorGeo, motorMat);
    m.position.set(x, y, z);
    group.add(m);
  }

  return group;
}

/**
 * @param {MapDoc}      doc
 * @param {THREE.Scene} scene
 * @param {HTMLElement} container    page container for the ESC overlay
 * @param {Function}    onStop       called when the user presses Esc
 * @param {THREE.WebGLRenderer} [renderer]  optional — discovered from container canvas if omitted
 */
export async function startTestFly(doc, scene, container, onStop, renderer) {
  // Safeguard: stop any running fly session
  if (_rafId !== null) stopTestFly();

  _container = container;
  _onStop = onStop;
  _sim = getSim();
  // The editor page does not boot the physics core, so lazily initialise the
  // WASM sim the first time the pilot hits Test Fly. Without this the sim is
  // always null and Test Fly can only ever show the empty fallback scene.
  if (!_sim) {
    try {
      _sim = await initWasm();
    } catch (e) {
      console.error('[test-fly] initWasm() failed:', e);
    }
  }
  _scene = scene;

  // Locate the renderer: caller may pass it, or we find the canvas in the container.
  if (renderer) {
    _renderer = renderer;
  } else {
    const canvas = container.querySelector('canvas');
    if (canvas && canvas.__threeRenderer) {
      _renderer = canvas.__threeRenderer;
    } else {
      // Build a minimal renderer that shares the same canvas
      _renderer = null;  // will render using scene + flyCamera via _renderFly()
    }
  }

  // Always install ESC handler so the user can ALWAYS exit.
  window.addEventListener('keydown', _onKeyDown, { capture: true });

  // ESC overlay — shown immediately so user always knows how to exit.
  _overlay = document.createElement('div');
  Object.assign(_overlay.style, {
    position: 'fixed',
    bottom: '32px',
    left: '50%',
    transform: 'translateX(-50%)',
    background: 'rgba(0,0,0,0.72)',
    color: '#19f0a5',
    fontFamily: "'SF Mono','Menlo',monospace",
    fontSize: '13px',
    padding: '6px 16px',
    borderRadius: '4px',
    pointerEvents: 'none',
    zIndex: '9999',
  });
  _overlay.textContent = 'ESC — EXIT TEST FLY';
  document.body.appendChild(_overlay);

  if (!_sim) {
    console.error('[test-fly] WASM sim not initialised — call initWasm() first');
    // Still show overlay + ESC works; user can escape.
    _startFallbackLoop();
    return;
  }

  // 1. Push terrain
  try {
    _sim.set_terrain_from_json(JSON.stringify(toTerrainSpec(doc)));
  } catch (e) {
    console.warn('[test-fly] set_terrain_from_json failed:', e);
  }

  // 2. Push world colliders (best-effort; no generators produce collider JSON yet)
  try {
    _sim.set_world_colliders(JSON.stringify([]));
  } catch (e) {
    console.warn('[test-fly] set_world_colliders failed (non-fatal):', e);
  }

  // 3. Spawn drone — cinelog35 is a forgiving cinewoop; easy to hover.
  let spawnOk = false;
  try {
    _droneId = _sim.add_drone('cinelog35');
    _sim.set_drone_position(_droneId, 0, 0, 10);   // 10 m above origin
    _sim.arm_drone(_droneId);
    spawnOk = true;
  } catch (e) {
    console.error('[test-fly] failed to spawn drone:', e);
  }

  // 3b. Drone visual proxy in scene
  if (_scene) {
    _droneMesh = _buildDroneMesh();
    _droneMesh.position.set(0, 10, 0);  // Three.js y = physics z (up)
    _scene.add(_droneMesh);
  }

  // 4. Chase camera — positioned 5 m behind and 2 m above the drone
  _flyCamera = new THREE.PerspectiveCamera(70, _aspectFromContainer(container), 0.1, 5000);
  _flyCamera.position.set(0, 12, 5);
  _flyCamera.lookAt(0, 10, 0);

  if (!spawnOk) {
    _startFallbackLoop();
    return;
  }

  // 5. Fixed-step physics + render loop
  _startPhysicsLoop();
}

// ---------------------------------------------------------------------------
// Internal: physics + render loop
// ---------------------------------------------------------------------------

function _aspectFromContainer(container) {
  const w = container.clientWidth  || window.innerWidth;
  const h = container.clientHeight || window.innerHeight;
  return h > 0 ? w / h : 16 / 9;
}

/** Called each frame when fly camera tracks the drone. */
function _updateFlyCamera(dronePos) {
  if (!_flyCamera || !dronePos) return;
  // Chase camera: 5 m behind (Z+) and 2 m above the drone.
  // "Behind" in world space — simple chase, no yaw tracking.
  const tx = dronePos.x;
  const ty = dronePos.z;    // physics z → Three.js y
  const tz = -dronePos.y;   // physics y (north) → Three.js -z
  _flyCamera.position.set(tx, ty + 3.5, tz + 6);
  _flyCamera.lookAt(tx, ty, tz);
}

function _startPhysicsLoop() {
  let prev = performance.now();
  let acc = 0;

  function loop() {
    _rafId = requestAnimationFrame(loop);
    const now = performance.now();
    const delta = Math.min((now - prev) / 1000, 0.1);  // cap at 100 ms
    prev = now;
    acc += delta;

    while (acc >= STEP) {
      try { _sim.step(STEP); } catch { /* sim may be mid-reset */ }
      acc -= STEP;
    }

    // Drone state readback
    let dronePos = null;
    if (_droneId !== null && _droneMesh) {
      try {
        const state = _sim.get_drone_state(_droneId);
        if (state && state.position) {
          const p = state.position;
          dronePos = p;
          // Physics: x east, y north, z up → Three.js: x, y=z, z=-y
          _droneMesh.position.set(p.x, p.z, -p.y);
        }
        if (state && state.attitude_euler) {
          const a = state.attitude_euler;
          _droneMesh.rotation.set(a.x, a.z, a.y, 'YXZ');
        }
      } catch { /* sim mid-reset */ }
    }

    _updateFlyCamera(dronePos);
    _renderFly();
  }

  loop();
}

/** Fallback loop: no sim — just render scene with fly camera so UI shows something. */
function _startFallbackLoop() {
  function loop() {
    _rafId = requestAnimationFrame(loop);
    _renderFly();
  }
  loop();
}

/** Render the scene using the fly camera and the container's canvas. */
function _renderFly() {
  if (!_scene || !_flyCamera || !_container) return;
  // Find the THREE renderer from the canvas in the container.
  // The editor's main.js owns the renderer; we grab it from the canvas element.
  const canvas = _container.querySelector('canvas');
  if (!canvas) return;
  const rdr = canvas._threeRenderer ?? _findRenderer(canvas);
  if (!rdr) return;
  rdr.render(_scene, _flyCamera);
}

const _rendererCache = new WeakMap();
function _findRenderer(canvas) {
  // Three.js doesn't expose a public way to retrieve a renderer from its canvas.
  // We stash it on the canvas element when mountTestFly is called.
  return _rendererCache.get(canvas) ?? null;
}

/**
 * Called by main.js to register the renderer so test-fly can borrow it.
 * @param {THREE.WebGLRenderer} rdr
 */
export function registerRenderer(rdr) {
  if (rdr && rdr.domElement) {
    rdr.domElement._threeRenderer = rdr;
  }
}

// ---------------------------------------------------------------------------
// Public: stopTestFly
// ---------------------------------------------------------------------------

export function stopTestFly() {
  if (_rafId !== null) {
    cancelAnimationFrame(_rafId);
    _rafId = null;
  }

  window.removeEventListener('keydown', _onKeyDown, { capture: true });

  if (_droneId !== null && _sim) {
    try { _sim.remove_drone?.(_droneId); } catch { /* ignore */ }
    _droneId = null;
  }

  // Remove drone visual proxy
  if (_droneMesh && _scene) {
    _scene.remove(_droneMesh);
    _droneMesh = null;
  }
  _scene = null;
  _flyCamera = null;
  _renderer = null;

  if (_overlay && _overlay.parentElement) {
    _overlay.parentElement.removeChild(_overlay);
    _overlay = null;
  }

  const cb = _onStop;
  _onStop = null;
  _container = null;
  _sim = null;

  if (cb) cb();
}

// ---------------------------------------------------------------------------
// Private
// ---------------------------------------------------------------------------

function _onKeyDown(event) {
  if (event.key === 'Escape') {
    event.preventDefault();
    stopTestFly();
  }
}
