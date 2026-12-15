// training-session.js — Pure, headless-testable helpers extracted from training.js.
//
// Contains:
//   TrainingSession — mutable state machine for one drill attempt
//   loadDrillBest / saveDrillBest — localStorage persistence helpers
//   getDrillSequenceStatus / isDrillAvailable — drill progression logic
//
// Guard: no top-level window/document/DOM access — imports cleanly in Vitest.

import { DRILL_STAGES, evaluateDrillObjective, isInsideHoverBox } from './training-eval.js';

// ---------------------------------------------------------------------------
// TrainingSession — mutable state machine for one drill attempt
// ---------------------------------------------------------------------------

// Build a fresh exercise at the venue's launch point. The box and waypoint
// objects here are shared by scoring and drawing, in physics coordinates.
export function placeDrill(stage, origin, groundAt, gateCount) {
  const params = { ...stage.params };
  const { x, y } = origin;
  if (params.boxHalfM) {
    const { x: hx, y: hy, z: hz } = params.boxHalfM;
    const floor = Math.max(origin.z, groundAt(x, y));
    params.box = { cx: x, cy: y, cz: floor + params.targetAltM, hx, hy, hz };
  }
  if (params.waypoints) {
    params.waypoints = params.waypoints.map(point => {
      const px = x + point.x, py = y + point.y;
      return { x: px, y: py, z: groundAt(px, py) + point.z };
    });
  }
  if (params.requiredGates && gateCount > 0) {
    params.requiredGates = Math.min(params.requiredGates, gateCount);
    return { ...stage, params, brief: `Fly through ${params.requiredGates} gates in order within 45 seconds.` };
  }
  return { ...stage, params };
}

export function onHoverTarget(state, box, heightAboveGround) {
  return !!state.armed && !state.on_ground && !state.crashed && heightAboveGround >= 0.45 &&
    isInsideHoverBox(state.position, box);
}

export class TrainingSession {
  /// @param {object} stage — one entry from DRILL_STAGES
  constructor(stage) {
    this.stage = stage;
    this.progress = { inBand: false, holdMs: 0, elapsedMs: 0 };
    this.result = null;       // null | 'pass' | 'fail'
    this.started = false;
    this.evalResult = null;   // last evaluateDrillObjective return value
  }

  /// Call once per rendered frame while the session is active.
  /// @param {object} droneState  — physics drone state
  /// @param {number} dtMs        — frame delta (ms)
  /// @returns {object}           — evaluateDrillObjective result
  tick(droneState, dtMs) {
    if (this.result !== null) return this.evalResult; // already done
    if (droneState.armed === false && !droneState.crashed) {
      if (!this.started) return { status: 'waiting', inBand: false, elapsedMs: 0, fraction: 0 };
      this.result = 'fail';
      this.evalResult = { ...this.evalResult, status: 'fail', reason: 'Disarmed' };
      return this.evalResult;
    }
    this.started = true;
    const r = evaluateDrillObjective(
      this.stage.evalType,
      droneState,
      this.stage.params,
      this.progress,
      dtMs,
    );
    this.evalResult = r;
    if (r.status === 'pass' || r.status === 'fail') {
      this.result = r.status;
    }
    return r;
  }

  get isDone() { return this.result !== null; }
  get passed()  { return this.result === 'pass'; }
}

// ---------------------------------------------------------------------------
// Persistence — best drill times (parallel to course-store.js)
// ---------------------------------------------------------------------------

const TRAINING_STORAGE_PREFIX = 'fpvsim_training_';

/// Load the best completion time (ms) for a drill id, or null.
export function loadDrillBest(drillId, store = globalThis.localStorage) {
  try {
    const raw = store && store.getItem(TRAINING_STORAGE_PREFIX + drillId);
    if (!raw) return null;
    const v = JSON.parse(raw);
    return typeof v.bestMs === 'number' && Number.isFinite(v.bestMs) && v.bestMs > 0
      ? v : null;
  } catch {
    return null;
  }
}

/// Save completion time; only persists if it is a new record.
/// @returns {boolean} true if a new record was set
export function saveDrillBest(drillId, completionMs, store = globalThis.localStorage) {
  if (!drillId || typeof completionMs !== 'number' || !Number.isFinite(completionMs) || completionMs <= 0) {
    return false;
  }
  const current = loadDrillBest(drillId, store);
  if (current && completionMs >= current.bestMs) return false;
  try {
    store.setItem(TRAINING_STORAGE_PREFIX + drillId, JSON.stringify({ bestMs: completionMs, timestamp: Date.now() }));
    return true;
  } catch {
    return false;
  }
}

// ---------------------------------------------------------------------------
// Drill ladder sequence — unlock / progression logic (pure, headless-testable)
// ---------------------------------------------------------------------------

/// Stage status for the progression ladder.
/// Returns an array parallel to DRILL_STAGES:
///   { id, title, index, status: 'completed'|'next'|'locked' }
///
/// `profile` is a player-profile object from loadProfile() (or { records: {} }).
export function getDrillSequenceStatus(profile) {
  const records = (profile && typeof profile.records === 'object') ? profile.records : {};
  const result = [];
  let allPrevCompleted = true;

  for (let i = 0; i < DRILL_STAGES.length; i++) {
    const stage = DRILL_STAGES[i];
    const hasRecord = !!(records[stage.id] && typeof records[stage.id].bestMs === 'number' && records[stage.id].bestMs > 0);

    let status;
    if (hasRecord) {
      status = 'completed';
    } else if (allPrevCompleted) {
      status = 'next';
    } else {
      status = 'locked';
    }

    result.push({ id: stage.id, title: stage.title, index: i, status });

    if (!hasRecord) {
      allPrevCompleted = false;
    }
  }
  return result;
}

/// Convenience: is stage `index` (0-based) available to play?
/// Available = completed or next (i.e. not locked).
export function isDrillAvailable(index, profile) {
  const seq = getDrillSequenceStatus(profile);
  return seq[index] ? seq[index].status !== 'locked' : false;
}
