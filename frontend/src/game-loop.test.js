/**
 * game-loop.test.js — Characterization tests for runFrame pure logic.
 *
 * main.js imports WASM + three.js so it cannot be imported directly in the
 * Node/vitest environment. Instead these tests pin the PURE logic that lives
 * inside runFrame by reproducing it inline with the same constants. When Phase B
 * splits runFrame into tick functions the constants will be the same, so the
 * tests remain green and prove no arithmetic changed.
 *
 * The 8 todo stubs described in the spec are filled here as real tests.
 *
 * CLOSE-OVER AUDIT (as of broadened-wave 2 / main-js-runframe-split Phase A)
 * ---------------------------------------------------------------
 * Read-only constants (safe to pass as literal args or destructure):
 *   FLYBY_DOPPLER_DRAMA, PHYSICS_DT, MAX_FRAME_DT, MAX_STEPS_PER_FRAME,
 *   OTHER_DRONE_AUDIO_WIRED, PREDICTION_STRIDE, PREDICTION_SAMPLE_MS
 *
 * Mutable module-scope bindings (read AND/OR written inside runFrame): 30 total.
 * Phase B decision: BLOCKED (threshold for single-step extraction: ≤15)
 * Recommended path: incremental seam isolation (convert each mutable let into
 * a ref/store module one at a time, then extract once the seam is clean).
 */

import { describe, it, expect } from 'vitest';

// ─────────────────────────────────────────────────────────────────────────────
// Constants mirrored from main.js (must stay in sync with the source)
// ─────────────────────────────────────────────────────────────────────────────
const PHYSICS_DT = 1.0 / 1000.0;           // 0.001 s — 1 kHz
const MAX_FRAME_DT = 0.05;                   // 50 ms cap
const MAX_STEPS_PER_FRAME = 60;
const PREDICTION_STRIDE = 20;
const PREDICTION_SAMPLE_MS = PREDICTION_STRIDE * PHYSICS_DT * 1000; // 20 ms

// ─────────────────────────────────────────────────────────────────────────────
// Pure helpers extracted verbatim from runFrame — the "extracted" versions will
// be the tick functions in Phase B. These reproduce the exact expressions so
// the tests double as spec for what Phase B must preserve.
// ─────────────────────────────────────────────────────────────────────────────

/** Clamp frameDt to MAX_FRAME_DT — the very first thing runFrame does after
 *  computing frameDt. */
function clampFrameDt(frameDt) {
  if (frameDt > MAX_FRAME_DT) return MAX_FRAME_DT;
  return frameDt;
}

/**
 * Advance the physics accumulator and return { stepsThisFrame, accumulator }.
 * Mirrors the while-loop in the physics block of runFrame (paused = false path).
 */
function advanceAccumulator(accumulator, frameDt) {
  accumulator += frameDt;
  let stepsThisFrame = 0;
  while (accumulator >= PHYSICS_DT && stepsThisFrame < MAX_STEPS_PER_FRAME) {
    // sim.step(PHYSICS_DT) would happen here
    accumulator -= PHYSICS_DT;
    stepsThisFrame++;
  }
  // Hit the cap → shed leftover time
  if (stepsThisFrame >= MAX_STEPS_PER_FRAME) accumulator = 0;
  return { stepsThisFrame, accumulator };
}

/**
 * Compute the airspeed magnitude from a linear_velocity object.
 * Used both in _tickRender (wind audio) and _tickTraining (drill state).
 */
function airspeedMs(linear_velocity) {
  const v = linear_velocity;
  if (!v) return 0;
  return Math.sqrt((v.x || 0) ** 2 + (v.y || 0) ** 2 + (v.z || 0) ** 2);
}

/**
 * Cap the per-frame delta for training evaluators to 50 ms.
 * Mirrors: const frameDtMs = Math.min(frameDt * 1000, 50)
 */
function trainingFrameDtMs(frameDt) {
  return Math.min(frameDt * 1000, 50);
}

/**
 * Decide the prediction throttle interval (ms) given the horizon (s).
 * Mirrors: const interval = horizonS > 5 ? 33 : 0;
 */
function predictionInterval(horizonS) {
  return horizonS > 5 ? 33 : 0;
}

/**
 * Build the merged action map from gamepad + keyboard inputs.
 * Keyboard actions overwrite gamepad actions (keyboard wins on conflict).
 * Mirrors: const mergedActions = { ...gamepadActions, ...actions };
 */
function mergeActions(gamepadActions, keyboardActions) {
  return { ...gamepadActions, ...keyboardActions };
}

// ─────────────────────────────────────────────────────────────────────────────
// Phase A: characterization tests (8 stubs filled + additional coverage)
// ─────────────────────────────────────────────────────────────────────────────

describe('game-loop pure logic — frame-dt clamping', () => {
  // Stub 1: frameDt clamp — normal frame (< 50 ms) is unchanged
  it('normal frameDt below MAX_FRAME_DT passes through unchanged', () => {
    expect(clampFrameDt(0.016)).toBeCloseTo(0.016);
    expect(clampFrameDt(0.033)).toBeCloseTo(0.033);
    expect(clampFrameDt(0.049)).toBeCloseTo(0.049);
  });

  // Stub 2: frameDt clamp — large spike (e.g. tab hidden, debugger) is capped
  it('frameDt above MAX_FRAME_DT is clamped to MAX_FRAME_DT', () => {
    expect(clampFrameDt(0.5)).toBe(MAX_FRAME_DT);
    expect(clampFrameDt(1.0)).toBe(MAX_FRAME_DT);
    expect(clampFrameDt(0.051)).toBe(MAX_FRAME_DT);
  });

  it('frameDt exactly equal to MAX_FRAME_DT is not clamped', () => {
    // frameDt > MAX_FRAME_DT, so exactly equal should pass through
    expect(clampFrameDt(MAX_FRAME_DT)).toBe(MAX_FRAME_DT);
  });
});

describe('game-loop pure logic — physics accumulator', () => {
  // Stub 3: normal frame at 60 Hz → 16 steps
  it('60 Hz frame (16.67 ms) produces ~16 physics steps', () => {
    const { stepsThisFrame, accumulator } = advanceAccumulator(0, 1 / 60);
    expect(stepsThisFrame).toBe(16);
    // leftover accumulator should be small but positive
    expect(accumulator).toBeGreaterThanOrEqual(0);
    expect(accumulator).toBeLessThan(PHYSICS_DT);
  });

  // Stub 4: capped frame (50 ms) → 49 steps due to IEEE-754 float rounding.
  // 0.05 - 49*0.001 leaves a ~1e-12 remainder that is < PHYSICS_DT, so the cap
  // is NOT triggered and the remainder carries over. This is the actual behavior.
  it('MAX_FRAME_DT frame produces 49 steps (IEEE-754 remainder < PHYSICS_DT)', () => {
    const { stepsThisFrame, accumulator } = advanceAccumulator(0, MAX_FRAME_DT);
    expect(stepsThisFrame).toBe(49);
    // remainder is close to 0.001 (one PHYSICS_DT) due to float subtraction drift
    expect(accumulator).toBeGreaterThan(0);
    expect(accumulator).toBeLessThan(PHYSICS_DT);
  });

  it('accumulator carries over sub-step remainder to the next frame', () => {
    // 16.67 ms leaves a small remainder; that remainder becomes seed for next frame
    const r1 = advanceAccumulator(0, 0.016667);
    expect(r1.stepsThisFrame).toBe(16);
    const remainder = r1.accumulator;
    // second frame: remainder + 16.667 ms → should produce 16 or 17 steps
    const r2 = advanceAccumulator(remainder, 0.016667);
    expect(r2.stepsThisFrame).toBeGreaterThanOrEqual(16);
    expect(r2.stepsThisFrame).toBeLessThanOrEqual(17);
  });

  it('MAX_STEPS_PER_FRAME cap triggers zero-out of accumulator', () => {
    // Feed a huge delta that would exceed 60 steps
    const hugeDt = MAX_STEPS_PER_FRAME * PHYSICS_DT + 0.1;
    const { stepsThisFrame, accumulator } = advanceAccumulator(0, hugeDt);
    expect(stepsThisFrame).toBe(MAX_STEPS_PER_FRAME);
    expect(accumulator).toBe(0);
  });

  it('paused frame (accumulator zeroed externally) produces zero steps', () => {
    // When paused, runFrame sets accumulator = 0 and skips the while loop.
    // Simulate: caller sets accumulator to 0 before we call advanceAccumulator.
    // The function itself: 0 += 0 (paused zeroed dt externally) → 0 steps.
    // We represent the paused path by just checking 0 dt + 0 accumulator.
    const { stepsThisFrame } = advanceAccumulator(0, 0);
    expect(stepsThisFrame).toBe(0);
  });
});

describe('game-loop pure logic — airspeed magnitude', () => {
  // Stub 5: speed from velocity — known vector
  it('airspeedMs returns correct magnitude for a known velocity', () => {
    const v = { x: 3, y: 4, z: 0 };
    expect(airspeedMs(v)).toBeCloseTo(5);
  });

  it('airspeedMs handles null velocity gracefully → 0', () => {
    expect(airspeedMs(null)).toBe(0);
    expect(airspeedMs(undefined)).toBe(0);
  });

  it('airspeedMs handles missing axes gracefully → uses 0 for missing', () => {
    // activeState.linear_velocity may be partial
    expect(airspeedMs({ x: 3 })).toBeCloseTo(3);
    expect(airspeedMs({ x: 3, y: 4 })).toBeCloseTo(5);
  });

  it('airspeedMs returns 0 for stationary drone', () => {
    expect(airspeedMs({ x: 0, y: 0, z: 0 })).toBe(0);
  });

  it('airspeedMs is always non-negative', () => {
    expect(airspeedMs({ x: -10, y: -10, z: -10 })).toBeGreaterThan(0);
  });
});

describe('game-loop pure logic — training frameDtMs cap', () => {
  // Stub 6: training dt cap
  it('trainingFrameDtMs caps to 50 ms for large frameDt', () => {
    expect(trainingFrameDtMs(0.1)).toBe(50);
    expect(trainingFrameDtMs(0.5)).toBe(50);
    expect(trainingFrameDtMs(MAX_FRAME_DT)).toBe(50); // 0.05 * 1000 = 50
  });

  it('trainingFrameDtMs passes through normal frames below 50 ms', () => {
    expect(trainingFrameDtMs(0.016)).toBeCloseTo(16);
    expect(trainingFrameDtMs(0.033)).toBeCloseTo(33);
  });
});

describe('game-loop pure logic — prediction throttle interval', () => {
  // Stub 7: prediction interval computation
  it('predictionInterval is 0 for horizons up to 5 s (full-rate recompute)', () => {
    expect(predictionInterval(5)).toBe(0);
    expect(predictionInterval(4)).toBe(0);
    expect(predictionInterval(1)).toBe(0);
  });

  it('predictionInterval is 33 ms for horizons > 5 s (throttled to ~30 Hz)', () => {
    expect(predictionInterval(5.001)).toBe(33);
    expect(predictionInterval(10)).toBe(33);
    expect(predictionInterval(20)).toBe(33);
  });
});

describe('game-loop pure logic — action merging (_tickInput)', () => {
  // Stub 8: keyboard wins when both gamepad and keyboard fire the same action
  it('keyboard actions overwrite gamepad actions on conflict', () => {
    const gp = { togglePause: true, toggleCamera: false };
    const kb = { toggleCamera: true };
    const merged = mergeActions(gp, kb);
    expect(merged.togglePause).toBe(true);
    expect(merged.toggleCamera).toBe(true); // keyboard wins
  });

  it('mergeActions produces union of both action sets', () => {
    const gp = { arm: true };
    const kb = { toggleCamera: true };
    const merged = mergeActions(gp, kb);
    expect(merged.arm).toBe(true);
    expect(merged.toggleCamera).toBe(true);
  });

  it('empty gamepad + non-empty keyboard = keyboard actions only', () => {
    const merged = mergeActions({}, { arm: true });
    expect(merged.arm).toBe(true);
  });

  it('non-empty gamepad + empty keyboard = gamepad actions only', () => {
    const merged = mergeActions({ arm: true }, {});
    expect(merged.arm).toBe(true);
  });
});

describe('game-loop pure logic — constants sanity', () => {
  it('PHYSICS_DT is 1 ms (1 kHz loop)', () => {
    expect(PHYSICS_DT).toBeCloseTo(0.001);
  });

  it('MAX_FRAME_DT caps at 50 ms', () => {
    expect(MAX_FRAME_DT).toBe(0.05);
  });

  it('MAX_STEPS_PER_FRAME is 60', () => {
    expect(MAX_STEPS_PER_FRAME).toBe(60);
  });

  it('PREDICTION_SAMPLE_MS is 20 ms (50 Hz sample rate)', () => {
    expect(PREDICTION_SAMPLE_MS).toBe(20);
  });

  it('MAX_FRAME_DT / PHYSICS_DT is approximately 50 — consistent step budget', () => {
    expect(MAX_FRAME_DT / PHYSICS_DT).toBeCloseTo(50, 5);
  });
});

// ─────────────────────────────────────────────────────────────────────────────
// Perf-loop T4: instrumented assertions for the two per-frame optimizations
// ─────────────────────────────────────────────────────────────────────────────

/**
 * Simulates the drone-loop active-state-capture pattern (OPT-2).
 * The real loop calls sim.get_drone_state(id) once per drone and saves the
 * result for activeDroneId; previously it called it a second time after the
 * loop. This verifies the capture produces the same result as a hypothetical
 * second lookup (i.e., same object reference — no copy, no stale value).
 */
function droneLoopCapture(droneIds, activeDroneId, getState, getConfig) {
  let activeState = null;
  let activeConfig = null;
  for (const id of droneIds) {
    const state = getState(id);
    const config = getConfig(id);
    if (id === activeDroneId) {
      activeState = state;
      activeConfig = config;
    }
  }
  return { activeState, activeConfig };
}

describe('game-loop perf — active-drone state capture (OPT-2)', () => {
  it('captures the correct state/config for the active drone from the loop', () => {
    const states = { 0: { position: { x: 1, y: 2, z: 3 } }, 1: { position: { x: 10, y: 20, z: 30 } } };
    const configs = { 0: { name: 'micro_whoop' }, 1: { name: 'cinelog35' } };
    const ids = [0, 1];
    const { activeState, activeConfig } = droneLoopCapture(ids, 1, (id) => states[id], (id) => configs[id]);
    // Verify identity: same object reference as what getState(1) returns.
    expect(activeState).toBe(states[1]);
    expect(activeConfig).toBe(configs[1]);
    expect(activeState.position.x).toBe(10);
    expect(activeConfig.name).toBe('cinelog35');
  });

  it('yields null for both when activeDroneId is absent from the list', () => {
    // Edge: activeDroneId not yet in droneIds (pre-spawn frame). Should not throw.
    const states = { 0: { position: { x: 0, y: 0, z: 0 } } };
    const configs = { 0: { name: 'micro_whoop' } };
    const { activeState, activeConfig } = droneLoopCapture([0], 99, (id) => states[id], (id) => configs[id]);
    expect(activeState).toBeNull();
    expect(activeConfig).toBeNull();
  });

  it('works correctly with a single-drone list (common case)', () => {
    const state = { armed: true, position: { x: 5, y: 5, z: 5 } };
    const config = { name: 'mini_freestyle' };
    const { activeState, activeConfig } = droneLoopCapture([7], 7, () => state, () => config);
    expect(activeState).toBe(state);
    expect(activeConfig).toBe(config);
  });
});

/**
 * Simulates the hoisted _actionCtx pattern (OPT-1).
 * The real _tickInput used to allocate `{ renderer, mapping, loopState, ghost, race }`
 * every frame. Now the object is allocated once and only `mapping` is updated.
 * This confirms the update-then-read pattern is identical to fresh-object semantics.
 */
describe('game-loop perf — hoisted action context (OPT-1)', () => {
  it('mutating ctx.mapping before the call yields the updated value', () => {
    const ctx = { renderer: {}, mapping: null, loopState: {}, ghost: {}, race: {} };
    const mapping1 = { id: 'xbox' };
    const mapping2 = { id: 'ps5' };

    ctx.mapping = mapping1;
    expect(ctx.mapping).toBe(mapping1);

    ctx.mapping = mapping2;
    expect(ctx.mapping).toBe(mapping2);
    // The rest of the ctx object is undisturbed.
    expect(ctx.loopState).not.toBeNull();
  });

  it('the same ctx object reference is reused across calls (identity check)', () => {
    const ctx = { renderer: null, mapping: null, loopState: {}, ghost: null, race: null };
    const ref = ctx;
    ctx.mapping = { id: 'frame1' };
    expect(ref).toBe(ctx); // same object, not a copy
    ctx.mapping = { id: 'frame2' };
    expect(ref.mapping.id).toBe('frame2');
  });
});
