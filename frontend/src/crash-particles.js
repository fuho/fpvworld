// Crash smoke/spark particle burst VFX.
//
// Spawns a short-lived Two.js-independent particle system (Three.js Points)
// at the crash impact position each time the drone hits something. Designed
// to be cheap (~60 particles per burst, pooled) and to drop to zero cost
// between bursts.
//
// Coordinate convention: all positions here are in Three.js world coords
// (x=east, y=up, z=-north). The caller converts from physics coords.
//
// Guard: if window is undefined (Node/vitest), every public function is a
// no-op — Three.js geometry creation is deferred to the first real call.

import * as THREE from 'three';

// ---------------------------------------------------------------- constants

const _PARTICLES_PER_BURST = 60;
const SMOKE_COUNT = 40;    // first SMOKE_COUNT slots are smoke
const SPARK_COUNT = 20;    // remaining slots are sparks

const SMOKE_SIZE   = 0.35;
const SPARK_SIZE   = 0.15;
const SMOKE_LIFE_MIN = 1.0;
const SMOKE_LIFE_MAX = 1.5;
const SPARK_LIFE_MIN = 0.5;
const SPARK_LIFE_MAX = 0.9;
const GRAVITY       = 4.0;  // m/s² downward (light, smoke-like)

// ---------------------------------------------------------------- module state

let _scene     = null;
let _smokeObj  = null;  // THREE.Points for smoke
let _sparkObj  = null;  // THREE.Points for sparks

// Per-particle ring buffers — reused across bursts to avoid GC churn.
// Smoke pool
const _smokePos    = new Float32Array(SMOKE_COUNT * 3);
const _smokeColor  = new Float32Array(SMOKE_COUNT * 3);
const _smokeVel    = new Float32Array(SMOKE_COUNT * 3); // internal, not a Buffer attr
const _smokeLife   = new Float32Array(SMOKE_COUNT);
const _smokeMaxLife= new Float32Array(SMOKE_COUNT);
const _smokeActive = new Uint8Array(SMOKE_COUNT);

// Spark pool
const _sparkPos    = new Float32Array(SPARK_COUNT * 3);
const _sparkColor  = new Float32Array(SPARK_COUNT * 3);
const _sparkVel    = new Float32Array(SPARK_COUNT * 3);
const _sparkLife   = new Float32Array(SPARK_COUNT);
const _sparkMaxLife= new Float32Array(SPARK_COUNT);
const _sparkActive = new Uint8Array(SPARK_COUNT);

// ---------------------------------------------------------------- helpers

function _rand(min, max) {
  return min + Math.random() * (max - min);
}

function _randomSphereSurface(outArray, baseIdx, spread) {
  // Random direction biased upward/outward for a burst
  const theta = _rand(0, Math.PI * 2);
  const phi   = _rand(0, Math.PI * 0.7); // 0 = up, 0.7*PI = mostly sideways
  const sinPhi = Math.sin(phi);
  outArray[baseIdx    ] = sinPhi * Math.cos(theta) * spread;
  outArray[baseIdx + 1] = Math.cos(phi) * spread;
  outArray[baseIdx + 2] = sinPhi * Math.sin(theta) * spread;
}

// ---------------------------------------------------------------- init

export function initCrashParticles(scene) {
  if (typeof window === 'undefined') return;
  if (_scene) return; // already inited
  _scene = scene;

  // ---- smoke geometry ----
  const smokeGeo = new THREE.BufferGeometry();
  smokeGeo.setAttribute('position', new THREE.BufferAttribute(_smokePos,  3));
  smokeGeo.setAttribute('color',    new THREE.BufferAttribute(_smokeColor, 3));

  const smokeMat = new THREE.PointsMaterial({
    size:            SMOKE_SIZE,
    vertexColors:    true,
    transparent:     true,
    opacity:         1.0,
    sizeAttenuation: true,
    depthWrite:      false,
  });

  _smokeObj = new THREE.Points(smokeGeo, smokeMat);
  _smokeObj.frustumCulled = false;
  scene.add(_smokeObj);

  // ---- spark geometry ----
  const sparkGeo = new THREE.BufferGeometry();
  sparkGeo.setAttribute('position', new THREE.BufferAttribute(_sparkPos,  3));
  sparkGeo.setAttribute('color',    new THREE.BufferAttribute(_sparkColor, 3));

  const sparkMat = new THREE.PointsMaterial({
    size:            SPARK_SIZE,
    vertexColors:    true,
    transparent:     true,
    opacity:         1.0,
    sizeAttenuation: true,
    depthWrite:      false,
  });

  _sparkObj = new THREE.Points(sparkGeo, sparkMat);
  _sparkObj.frustumCulled = false;
  scene.add(_sparkObj);

  // Park all particles far away and mark inactive
  _resetAll();
}

function _resetAll() {
  const PARK = -9999;
  for (let i = 0; i < SMOKE_COUNT; i++) {
    _smokePos[i * 3] = PARK; _smokePos[i * 3 + 1] = PARK; _smokePos[i * 3 + 2] = PARK;
    _smokeActive[i] = 0;
    _smokeLife[i] = 0;
  }
  for (let i = 0; i < SPARK_COUNT; i++) {
    _sparkPos[i * 3] = PARK; _sparkPos[i * 3 + 1] = PARK; _sparkPos[i * 3 + 2] = PARK;
    _sparkActive[i] = 0;
    _sparkLife[i] = 0;
  }
}

// ---------------------------------------------------------------- spawn

/**
 * Trigger a smoke/spark burst at a Three.js world position.
 * @param {{ x: number, y: number, z: number }} position  - Three.js coords
 * @param {number} velocityMag - impact speed in m/s (0–20 typical range)
 */
export function spawnCrashBurst(position, velocityMag) {
  if (typeof window === 'undefined') return;
  if (!_smokeObj) return; // initCrashParticles not yet called

  // Scale burst spread by impact speed (clamped)
  const speedScale = Math.min(Math.max(velocityMag / 10, 0.3), 2.0);

  // ---- smoke particles ----
  for (let i = 0; i < SMOKE_COUNT; i++) {
    const bi = i * 3;
    _smokePos[bi    ] = position.x;
    _smokePos[bi + 1] = position.y;
    _smokePos[bi + 2] = position.z;

    _randomSphereSurface(_smokeVel, bi, _rand(1.5, 4.0) * speedScale);

    // Grey smoke — slightly varied
    const grey = _rand(0.35, 0.65);
    _smokeColor[bi    ] = grey;
    _smokeColor[bi + 1] = grey;
    _smokeColor[bi + 2] = grey;

    const life = _rand(SMOKE_LIFE_MIN, SMOKE_LIFE_MAX);
    _smokeLife[i]    = life;
    _smokeMaxLife[i] = life;
    _smokeActive[i]  = 1;
  }

  // ---- spark particles ----
  for (let i = 0; i < SPARK_COUNT; i++) {
    const bi = i * 3;
    _sparkPos[bi    ] = position.x;
    _sparkPos[bi + 1] = position.y;
    _sparkPos[bi + 2] = position.z;

    _randomSphereSurface(_sparkVel, bi, _rand(3.0, 8.0) * speedScale);

    // Orange/yellow sparks
    _sparkColor[bi    ] = _rand(0.9, 1.0);   // R
    _sparkColor[bi + 1] = _rand(0.3, 0.7);   // G
    _sparkColor[bi + 2] = 0.0;               // B

    const life = _rand(SPARK_LIFE_MIN, SPARK_LIFE_MAX);
    _sparkLife[i]    = life;
    _sparkMaxLife[i] = life;
    _sparkActive[i]  = 1;
  }

  _markNeedsUpdate();
}

// ---------------------------------------------------------------- update

/**
 * Advance all active particles. Call every frame from renderer.render().
 * @param {number} dt - seconds since last frame
 */
export function updateCrashParticles(dt) {
  if (typeof window === 'undefined') return;
  if (!_smokeObj) return;

  const PARK = -9999;

  // ---- smoke ----
  let smokeAny = false;
  for (let i = 0; i < SMOKE_COUNT; i++) {
    if (!_smokeActive[i]) continue;
    smokeAny = true;
    _smokeLife[i] -= dt;
    if (_smokeLife[i] <= 0) {
      _smokeActive[i] = 0;
      _smokePos[i * 3] = PARK; _smokePos[i * 3 + 1] = PARK; _smokePos[i * 3 + 2] = PARK;
      continue;
    }
    const bi = i * 3;
    _smokePos[bi    ] += _smokeVel[bi    ] * dt;
    _smokePos[bi + 1] += _smokeVel[bi + 1] * dt;
    _smokePos[bi + 2] += _smokeVel[bi + 2] * dt;
    _smokeVel[bi + 1] -= GRAVITY * dt;  // gravity on Y (up axis in Three)

    // Fade alpha via material opacity would affect all particles; instead fade
    // color toward black so each particle dims independently.
    const t = _smokeLife[i] / _smokeMaxLife[i]; // 1→0 as it dies
    const fade = t * t; // ease-in fade
    const grey = _rand(0.35, 0.65) * fade;
    _smokeColor[bi    ] = grey;
    _smokeColor[bi + 1] = grey;
    _smokeColor[bi + 2] = grey;
  }

  // ---- sparks ----
  let sparkAny = false;
  for (let i = 0; i < SPARK_COUNT; i++) {
    if (!_sparkActive[i]) continue;
    sparkAny = true;
    _sparkLife[i] -= dt;
    if (_sparkLife[i] <= 0) {
      _sparkActive[i] = 0;
      _sparkPos[i * 3] = PARK; _sparkPos[i * 3 + 1] = PARK; _sparkPos[i * 3 + 2] = PARK;
      continue;
    }
    const bi = i * 3;
    _sparkPos[bi    ] += _sparkVel[bi    ] * dt;
    _sparkPos[bi + 1] += _sparkVel[bi + 1] * dt;
    _sparkPos[bi + 2] += _sparkVel[bi + 2] * dt;
    _sparkVel[bi + 1] -= GRAVITY * 2.5 * dt; // sparks fall faster

    const t = _sparkLife[i] / _sparkMaxLife[i];
    const fade = t;
    _sparkColor[bi    ] = _rand(0.8, 1.0) * fade;
    _sparkColor[bi + 1] = _rand(0.2, 0.6) * fade;
    _sparkColor[bi + 2] = 0.0;
  }

  // Only re-upload the position/color buffers to the GPU when something actually
  // moved this frame. The vast majority of frames have no active particles (no
  // recent crash); skipping the upload then avoids four needless bufferData
  // transfers every frame. The frame a particle dies still uploads (smokeAny/
  // sparkAny is set before the death check), so its parked position persists.
  if (smokeAny || sparkAny) _markNeedsUpdate();
}

function _markNeedsUpdate() {
  if (!_smokeObj || !_sparkObj) return;
  _smokeObj.geometry.attributes.position.needsUpdate = true;
  _smokeObj.geometry.attributes.color.needsUpdate    = true;
  _sparkObj.geometry.attributes.position.needsUpdate = true;
  _sparkObj.geometry.attributes.color.needsUpdate    = true;
}

// ---------------------------------------------------------------- test introspection

/** Exposed only for unit tests — do not use in production code. */
export function _testOnly_getState() {
  return {
    smokeActive: _smokeActive,
    sparkActive: _sparkActive,
    smokeLife:   _smokeLife,
    sparkLife:   _sparkLife,
    smokePos:    _smokePos,
    sparkPos:    _sparkPos,
    hasScene:    _scene !== null,
    hasObjects:  _smokeObj !== null && _sparkObj !== null,
  };
}

/** Reset all state — used by tests to get a clean slate. */
export function _testOnly_reset() {
  _scene    = null;
  _smokeObj = null;
  _sparkObj = null;
  _smokeActive.fill(0);
  _sparkActive.fill(0);
  _smokeLife.fill(0);
  _sparkLife.fill(0);
  _smokePos.fill(-9999);
  _sparkPos.fill(-9999);
}
