// Shared, telemetry-only scoring for Free Flight, timed Trickline and line practice.
// Distances use the physics frame (metres, +Z up). Body x is pitch, y is roll.
// Core 7-trick recognition and combo math run in Rust/WASM (`WasmFreestyleScorer`).
import { WasmFreestyleScorer, compute_body_up_z_wasm } from '@wasm/fpv_physics.js';

export const TRICK_DEFS = {
  power_loop:     { label: 'POWER LOOP',     points: 220, accent: '#5eead4',
    hint: 'Pitch through a full loop. Carry speed, climb at least 2 m and pull out below the crest.' },
  roll:           { label: 'ROLL',           points: 120, accent: '#7dd3fc',
    hint: 'Rotate a full turn around the forward axis.' },
  flip:           { label: 'FLIP',           points: 150, accent: '#a78bfa',
    hint: 'Pitch forward or back through a full turn.' },
  split_s:        { label: 'SPLIT-S',        points: 260, accent: '#fbbf24',
    hint: 'Roll inverted, then pull through a descending half loop. Lose at least 2.8 m.' },
  dive_drop:      { label: 'DIVE DROP',      points: 160, accent: '#fb923c',
    hint: 'Descend faster than 7.5 m/s, drop at least 6 m and recover clear of the ground.' },
  inverted_hang:  { label: 'INVERTED HANG',  points: 180, accent: '#f472b6',
    hint: 'Stay upside down for 0.75 s with at least 1.5 m of ground clearance.' },
  proximity_skim: { label: 'PROXIMITY SKIM', points: 140, accent: '#34d399',
    hint: 'Fly a low pass under 3.2 m or within 3.5 m of a solid object for 0.8 s at 7.5 m/s or more.' },
};

export const COMBO_WINDOW_S = 4.0;
export const COMBO_MAX_MULT = 8;

const PROX_MAX_GROUND_M = 3.2;
const PROX_MIN_ALT_M = 0.35;
const PROX_MIN_SPEED = 7.5;

/**
 * Compute world-Z component of the drone's local +Z (up) axis from its
 * physics orientation quaternion { x, y, z, w }. Returns +1 upright, -1 inverted.
 */
export function computeBodyUpZ(orientation) {
  if (!orientation) return 1;
  const { x = 0, y = 0, z = 0, w = 1 } = orientation;
  return compute_body_up_z_wasm(x, y, z, w);
}

/**
 * Create a pure telemetry-driven FPV Freestyle Flow & Trick Detector,
 * backed by compiled Rust/WASM `WasmFreestyleScorer`.
 *
 * @param {object} [opts]
 *   @param {(x:number, y:number)=>number} [opts.groundHeightAt]
 *   @param {(pos:{x:number,y:number,z:number})=>number} [opts.nearestObstacleDist]
 */
export function createFreestyleScorer(opts = {}) {
  const groundHeightAt = typeof opts.groundHeightAt === 'function' ? opts.groundHeightAt : (() => 0);
  const nearestObstacleDist = typeof opts.nearestObstacleDist === 'function' ? opts.nearestObstacleDist : (() => Infinity);
  const wasm = new WasmFreestyleScorer();

  function update(state, dt, nowMs) {
    if (!state || !state.position || !state.angular_velocity || !Number.isFinite(dt) || dt <= 0) {
      return [];
    }
    const pos = state.position;
    const vel = state.linear_velocity || { x: 0, y: 0, z: 0 };
    const av = state.angular_velocity;
    const q = state.orientation;
    const hasQuat = !!q;
    const armed = state.armed !== false;
    const crashed = !!state.crashed;
    const onGround = !!state.on_ground;

    let agl = 0;
    let obstacleDist = Infinity;
    if (!crashed && armed && !onGround) {
      agl = opts.groundAlt ? opts.groundAlt(state) : pos.z - groundHeightAt(pos.x, pos.y);
      const speedXY = Math.hypot(vel.x || 0, vel.y || 0);
      if (speedXY >= PROX_MIN_SPEED && agl >= PROX_MIN_ALT_M && agl > PROX_MAX_GROUND_M) {
        obstacleDist = nearestObstacleDist(pos);
      }
    }

    return wasm.update(
      pos.z,
      vel.x || 0,
      vel.y || 0,
      vel.z || 0,
      av.x || 0,
      av.y || 0,
      av.z || 0,
      hasQuat,
      hasQuat ? (q.x ?? 0) : 0,
      hasQuat ? (q.y ?? 0) : 0,
      hasQuat ? (q.z ?? 0) : 0,
      hasQuat ? (q.w ?? 1) : 1,
      agl,
      obstacleDist,
      crashed,
      armed,
      onGround,
      dt,
      nowMs ?? 0,
    );
  }

  function reset() {
    wasm.reset();
  }

  function getState(nowMs = 0) {
    return wasm.get_state(nowMs);
  }

  function getRunSummary() {
    return wasm.get_run_summary();
  }

  return {
    update,
    reset,
    getState,
    getRunSummary,
    getScore: () => wasm.get_score(),
    getCombo: () => wasm.get_combo(),
    getMultiplier: () => wasm.get_multiplier(),
    getProximityProgress: () => wasm.get_proximity_progress(),
    getTrickCounts: () => ({ ...wasm.get_run_summary().counts }),
  };
}
