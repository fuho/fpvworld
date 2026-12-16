import { gradedMap } from './road-terrain.js';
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
import { computeStartStagePose } from '../race-start.js';
import { mapDocToGates } from './send-to-race.js';
import { placeColliders } from '../assets/_kit.js';
import { toTerrainSpec } from './map-doc.js';

// ---------------------------------------------------------------------------
// Module state
// ---------------------------------------------------------------------------

const chaseHeading = new THREE.Vector3();
const STEP = 1 / 1000;   // fixed physics step: 1 ms

let _rafId = null;
let _droneId = null;
let _controllerId = null;
let _verticalSpeed = 0;
let _fpv = null;
const held = new Set();
const flightKeys = new Set(['KeyW', 'KeyS', 'KeyA', 'KeyD', 'ArrowUp', 'ArrowDown', 'ArrowLeft', 'ArrowRight']);
const releaseKeys = () => held.clear();
const keyUp = event => held.delete(event.code);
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
export async function startTestFly(doc, scene, container, onStop, renderer, fpv = null) {
  // Safeguard: stop any running fly session
  if (_rafId !== null) stopTestFly();

  _container = container;
  _fpv = fpv;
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
  window.addEventListener('keydown', _onKeyDown, true);
  window.addEventListener('keyup', keyUp, true);
  window.addEventListener('blur', releaseKeys);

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
  _overlay.textContent = 'W/S climb · A/D yaw · Arrows pitch/roll · Esc exit';
  document.body.appendChild(_overlay);

  if (!_sim) {
    console.error('[test-fly] WASM sim not initialised — call initWasm() first');
    // Still show overlay + ESC works; user can escape.
    _startFallbackLoop();
    return;
  }

  // Reuse the exact local shapes used for the rendered objects. Placement
  // is read at launch so it includes all transforms from the editor gizmo.
  let spawnZ = 2, spawnX = 0, spawnY = 0;
  let spawnOk = false;
  try {
    _sim.set_terrain_from_json(JSON.stringify(toTerrainSpec(gradedMap(doc))));
    if (fpv?.surfaceZones?.length) _sim.set_surface_zones(fpv.surfaceZones);
    const shapes = [...(fpv?.colliders ?? [])];
    scene.traverse(o => {
      if (!o.userData.localColliders?.length) return;
      const { x, y, z } = o.position;
      shapes.push(...placeColliders(o.userData.localColliders, [x, -z, y], o.rotation.y, o.scale.x));
    });
    _sim.set_world_colliders(JSON.stringify(shapes));
    const frames = doc.objects.filter(o => o.generator === 'race_frame');
    const gates = fpv?.gates ?? mapDocToGates({ objects: frames });
    _sim.set_gates(JSON.stringify(gates));
    const stage = fpv?.spawn ?? computeStartStagePose(gates[0]);
    if (stage) {
      spawnX = stage.x;
      spawnY = stage.y;
    }
    _droneId = _sim.add_drone('cinelog35');
    _controllerId = _sim.add_controller();
    if (!_sim.bind_controller(_controllerId, _droneId)) throw new Error('Failed to bind Test Fly controls');
    spawnZ = Math.max(stage?.z ?? _sim.sample_height(spawnX, spawnY), doc.water_level_m) + (fpv ? 1.15 : 2);
    _sim.set_drone_position(_droneId, spawnX, spawnY, spawnZ);
    if (stage) _sim.set_drone_yaw(_droneId, stage.yaw_rad);
    _verticalSpeed = 0;
    _sim.arm_drone(_droneId);
    spawnOk = true;
  } catch (e) {
    _overlay.textContent = 'Could not load flight physics · Esc exit';
    console.error('[test-fly] failed to start:', e);
  }

  // 3b. Drone visual proxy in scene
  if (_scene) {
    _droneMesh = _buildDroneMesh();
    _droneMesh.position.set(spawnX, spawnZ, -spawnY);  // Three.js y = physics z (up)
    _droneMesh.visible = !fpv;
    _scene.add(_droneMesh);
  }

  // 4. Chase camera — positioned 5 m behind and 2 m above the drone
  _flyCamera = new THREE.PerspectiveCamera(70, _aspectFromContainer(container), 0.1, 5000);
  _updateFlyCamera({ x: spawnX, y: spawnY, z: spawnZ });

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
  if (_fpv) {
    _flyCamera.position.copy(_droneMesh.position);
    _flyCamera.quaternion.copy(_droneMesh.quaternion);
    _flyCamera.rotateX(0.08);
    _flyCamera.aspect = _aspectFromContainer(_container);
    _flyCamera.updateProjectionMatrix();
    return;
  }
  // Follow the heading without banking the chase camera.
  const forward = chaseHeading.set(0, 0, -1).applyQuaternion(_droneMesh.quaternion);
  forward.y = 0;
  forward.normalize();
  const tx = dronePos.x;
  const ty = dronePos.z;    // physics z → Three.js y
  const tz = -dronePos.y;   // physics y (north) → Three.js -z
  _flyCamera.position.set(tx, ty + 1.6, tz).addScaledVector(forward, -4);
  _flyCamera.lookAt(tx + forward.x * 2, ty + 0.4, tz + forward.z * 2);
}

function _startPhysicsLoop() {
  let prev = performance.now();
  let acc = 0;
  let lastReadout = 0;
  let hover = 0.44, targetHeight = 1.15, agl = targetHeight;
  const axis = (plus, minus) => Number(held.has(plus)) - Number(held.has(minus));

  function loop() {
    _rafId = requestAnimationFrame(loop);
    const now = performance.now();
    const delta = Math.min((now - prev) / 1000, 0.1);  // cap at 100 ms
    prev = now;
    acc += delta;

    // Angle-mode preview with a spring-centred climb command. Release
    // both keys to damp vertical motion around the preset's hover point.
    const climb = axis('KeyW', 'KeyS') * 3;
    // FPV preview uses a ground-following altitude assist. Only controller
    // inputs change, leaving rigid-body integration and impacts in the sim.
    let demand = climb;
    if (_fpv) {
      targetHeight = Math.max(0.35, targetHeight + climb * delta);
      demand = Math.max(-4, Math.min(5, climb + (targetHeight - agl) * 2.4));
      hover = Math.max(0.2, Math.min(0.75, hover + (demand - _verticalSpeed) * delta * 0.14));
    }
    const throttle = Math.min(1, Math.max(0, hover + (demand - _verticalSpeed) * (_fpv ? 0.105 : 0.05)));
    _sim.set_controller_input(_controllerId, throttle, axis('KeyD', 'KeyA') * 0.4,
      axis('ArrowUp', 'ArrowDown') * (_fpv ? 0.24 : 0.6), axis('ArrowRight', 'ArrowLeft') * 0.6, true, -1, 1);
    while (acc >= STEP) {
      _sim.step(STEP);
      acc -= STEP;
    }

    const state = _sim.get_drone_state(_droneId);
    const p = state.position, q = state.orientation;
    _verticalSpeed = state.linear_velocity.z;
    if (_fpv) {
      agl = p.z - _sim.sample_support(p.x, p.y, p.z);
      _fpv.onFrame?.({ agl, position: p, crashed: state.crashed });
    }
    _droneMesh.position.set(p.x, p.z, -p.y);
    _droneMesh.quaternion.set(q.x, q.z, -q.y, q.w);
    if (now - lastReadout > 100) {
      lastReadout = now;
      _overlay.textContent = state.crashed ? 'Crashed · Esc exit'
        : (_fpv ? agl.toFixed(1) + ' m AGL' : p.z.toFixed(1) + ' m') + ' · W/S climb · A/D yaw · Arrows pitch/roll · Esc exit';
    }
    _updateFlyCamera(p);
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
  const rdr = _renderer ?? canvas._threeRenderer ?? _findRenderer(canvas);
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

  window.removeEventListener('keydown', _onKeyDown, true);
  window.removeEventListener('keyup', keyUp, true);
  window.removeEventListener('blur', releaseKeys);
  releaseKeys();
  if (_controllerId !== null) {
    _sim.remove_controller(_controllerId);
    _controllerId = null;
  }

  if (_droneId !== null && _sim) {
    try { _sim.remove_drone?.(_droneId); } catch { /* ignore */ }
    _droneId = null;
  }

  // Remove drone visual proxy
  if (_droneMesh && _scene) {
    _scene.remove(_droneMesh);
    _droneMesh.traverse(child => {
      if (!child.isMesh) return;
      child.geometry.dispose();
      child.material.dispose();
    });
    _droneMesh = null;
  }
  _scene = null;
  _fpv = null;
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
  if (flightKeys.has(event.code) || event.key === 'Escape') {
    event.preventDefault();
    event.stopImmediatePropagation();
  }
  if (flightKeys.has(event.code)) held.add(event.code);
  if (event.key === 'Escape') {
    event.preventDefault();
    stopTestFly();
  }
}
