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
 */

import { getSim } from '../wasm-bridge.js';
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
export async function startTestFly(doc, scene, container, onStop) {
  // Safeguard: stop any running fly session
  if (_rafId !== null) stopTestFly();

  _container = container;
  _onStop = onStop;
  _sim = getSim();

  if (!_sim) {
    console.error('[test-fly] WASM sim not initialised — call initWasm() first');
    return;
  }

  // 1. Push terrain
  try {
    _sim.set_terrain_from_json(JSON.stringify(toTerrainSpec(doc)));
  } catch (e) {
    console.warn('[test-fly] set_terrain_from_json failed:', e);
  }

  // 2. Push world colliders (from doc objects — best-effort)
  try {
    const allColliders = [];
    // Objects may not have colliders attached; skip gracefully.
    // Collider extraction from generators is a future enhancement.
    _sim.set_world_colliders(JSON.stringify(allColliders));
  } catch (e) {
    console.warn('[test-fly] set_world_colliders failed (non-fatal):', e);
  }

  // 3. Spawn drone
  try {
    _droneId = _sim.add_drone('cinelog35');
    _sim.set_drone_position(_droneId, 0, 0, 10);   // 10 m above origin
    _sim.arm_drone(_droneId);
  } catch (e) {
    console.error('[test-fly] failed to spawn drone:', e);
    return;
  }

  // 4. ESC overlay
  _overlay = document.createElement('div');
  Object.assign(_overlay.style, {
    position: 'absolute',
    bottom: '32px',
    left: '50%',
    transform: 'translateX(-50%)',
    background: 'rgba(0,0,0,0.65)',
    color: '#19f0a5',
    fontFamily: "'SF Mono','Menlo',monospace",
    fontSize: '13px',
    padding: '6px 16px',
    borderRadius: '4px',
    pointerEvents: 'none',
    zIndex: '20',
  });
  _overlay.textContent = 'PRESS ESC TO RETURN';
  container.appendChild(_overlay);

  // 5. Esc listener
  window.addEventListener('keydown', _onKeyDown, { capture: true });

  // 6. Fixed-step physics loop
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

    // Drone state readback — renderer.updateDrone is intentionally not called
    // here because the Map Editor page doesn't own a Renderer instance.
    // Visual feedback comes from the THREE scene the caller manages.
    // A future pass can wire up renderer.updateDrone once the editor has one.
    if (_droneId !== null) {
      try {
        /* const state = _sim.get_drone_state(_droneId); — available for HUD */
      } catch { /* ignore */ }
    }
  }

  loop();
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
