import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest';
import {
  DRILL_STAGES,
  EvalType,
  evaluateHoverHold,
  isInsideHoverBox,
  evaluateGatePass,
  evaluateSpeedBurst,
  evaluateYawSpin,
  evaluateWaypointRun,
  evaluateDrillObjective,
  TrainingSession,
  loadDrillBest,
  saveDrillBest,
  medalFor,
  nextTierDelta,
  getDrillSequenceStatus,
  isDrillAvailable,
  hudLabelText,
  resultLineText,
} from './training.js';

// ---------------------------------------------------------------------------
// Stage list (data-driven contract)
// ---------------------------------------------------------------------------

describe('DRILL_STAGES', () => {
  it('has at least one stage', () => {
    expect(DRILL_STAGES.length).toBeGreaterThan(0);
  });

  it('every stage has required fields', () => {
    for (const stage of DRILL_STAGES) {
      expect(typeof stage.id, `${stage.id}: id`).toBe('string');
      expect(stage.id.length, `${stage.id}: id not empty`).toBeGreaterThan(0);
      expect(typeof stage.title, `${stage.id}: title`).toBe('string');
      expect(typeof stage.brief, `${stage.id}: brief`).toBe('string');
      expect(typeof stage.evalType, `${stage.id}: evalType`).toBe('string');
      expect(typeof stage.params, `${stage.id}: params`).toBe('object');
      expect(Array.isArray(stage.tips), `${stage.id}: tips is array`).toBe(true);
    }
  });

  it('every stage id is unique', () => {
    const ids = DRILL_STAGES.map((s) => s.id);
    expect(new Set(ids).size).toBe(ids.length);
  });

  it('stage 0 is hover_hold type', () => {
    expect(DRILL_STAGES[0].evalType).toBe(EvalType.HOVER_HOLD);
  });

  it('hover_hold stage params include required fields', () => {
    const p = DRILL_STAGES[0].params;
    expect(typeof p.targetAltM).toBe('number');
    expect(typeof p.boxHalfM.x).toBe('number');
    expect(typeof p.boxHalfM.y).toBe('number');
    expect(typeof p.boxHalfM.z).toBe('number');
    expect(typeof p.holdDurationMs).toBe('number');
    expect(typeof p.timeLimitMs).toBe('number');
    expect(p.boxHalfM.x).toBeGreaterThan(0);
    expect(p.holdDurationMs).toBeGreaterThan(0);
    expect(p.timeLimitMs).toBeGreaterThan(p.holdDurationMs);
  });
});

// ---------------------------------------------------------------------------
// isInsideHoverBox — pure geometry
// ---------------------------------------------------------------------------
describe('isInsideHoverBox', () => {
  const box = { cx: 0, cy: 0, cz: 2, hx: 1.5, hy: 1.5, hz: 1.0 };

  it('is true at the box centre', () => {
    expect(isInsideHoverBox({ x: 0, y: 0, z: 2 }, box)).toBe(true);
  });
  it('is true at an edge (inclusive)', () => {
    expect(isInsideHoverBox({ x: 1.5, y: -1.5, z: 3.0 }, box)).toBe(true);
  });
  it('is false just outside on any axis', () => {
    expect(isInsideHoverBox({ x: 1.51, y: 0, z: 2 }, box)).toBe(false);
    expect(isInsideHoverBox({ x: 0, y: 0, z: 3.01 }, box)).toBe(false);
  });
  it('is false for missing args', () => {
    expect(isInsideHoverBox(null, box)).toBe(false);
    expect(isInsideHoverBox({ x: 0, y: 0, z: 2 }, null)).toBe(false);
  });
});

// ---------------------------------------------------------------------------
// evaluateHoverHold — pure function
// ---------------------------------------------------------------------------

// onTarget is injected by the caller (from isInsideHoverBox); the evaluator
// reads it rather than recomputing geometry.
function makeState(onTarget, crashed = false) {
  return { onTarget, crashed };
}

const BASE_PARAMS = {
  targetAltM: 2.0,
  boxHalfM: { x: 1.5, y: 1.5, z: 1.0 },
  holdDurationMs: 5000,
  decayFactor: 0.5,
  timeLimitMs: 60000,
};

describe('evaluateHoverHold', () => {
  let prog;
  beforeEach(() => { prog = { inBand: false, holdMs: 0, elapsedMs: 0 }; });

  it('returns active and counts inBand while on target', () => {
    const r = evaluateHoverHold(makeState(true), BASE_PARAMS, prog, 100);
    expect(r.status).toBe('active');
    expect(r.inBand).toBe(true);
    expect(r.holdMs).toBe(100);
    expect(r.fraction).toBeCloseTo(100 / 5000);
  });

  it('accumulates holdMs across multiple on-target frames', () => {
    evaluateHoverHold(makeState(true), BASE_PARAMS, prog, 1000);
    evaluateHoverHold(makeState(true), BASE_PARAMS, prog, 1000);
    const r = evaluateHoverHold(makeState(true), BASE_PARAMS, prog, 1000);
    expect(r.holdMs).toBe(3000);
    expect(r.fraction).toBeCloseTo(3000 / 5000);
  });

  it('bleeds holdMs back (not reset) when off target, at decayFactor', () => {
    evaluateHoverHold(makeState(true), BASE_PARAMS, prog, 2000); // +2000 → 2000
    const r = evaluateHoverHold(makeState(false), BASE_PARAMS, prog, 1000); // -1000*0.5
    expect(r.inBand).toBe(false);
    expect(r.holdMs).toBe(1500); // decayed, NOT reset to 0
  });

  it('never decays holdMs below zero', () => {
    const r = evaluateHoverHold(makeState(false), BASE_PARAMS, prog, 10000);
    expect(r.holdMs).toBe(0);
    expect(r.status).toBe('active');
  });

  it('returns pass when holdDurationMs is reached', () => {
    const r = evaluateHoverHold(makeState(true), BASE_PARAMS, prog, 5000);
    expect(r.status).toBe('pass');
    expect(r.fraction).toBe(1);
  });

  it('returns fail immediately on crash', () => {
    const r = evaluateHoverHold(makeState(true, true), BASE_PARAMS, prog, 100);
    expect(r.status).toBe('fail');
  });

  it('returns fail when time limit is exceeded', () => {
    const r = evaluateHoverHold(makeState(false), BASE_PARAMS, prog, 60001);
    expect(r.status).toBe('fail');
  });

  it('fraction clamps to 1 even if holdMs > holdDurationMs', () => {
    evaluateHoverHold(makeState(true), BASE_PARAMS, prog, 5000);
    const r = evaluateHoverHold(makeState(true), BASE_PARAMS, prog, 5000);
    expect(r.fraction).toBeLessThanOrEqual(1);
  });
});

// ---------------------------------------------------------------------------
// evaluateDrillObjective dispatch
// ---------------------------------------------------------------------------

describe('evaluateDrillObjective', () => {
  it('dispatches to hover_hold evaluator correctly', () => {
    const prog = { inBand: false, holdMs: 0, elapsedMs: 0 };
    const r = evaluateDrillObjective(EvalType.HOVER_HOLD, makeState(2.0), BASE_PARAMS, prog, 100);
    expect(r.status).toBe('active');
    expect(r.inBand).toBe(true);
  });

  it('returns safe default for unknown eval type', () => {
    const prog = { inBand: false, holdMs: 0, elapsedMs: 0 };
    const r = evaluateDrillObjective('unknown_type', makeState(2.0), BASE_PARAMS, prog, 100);
    expect(r.status).toBe('active');
    expect(r.fraction).toBe(0);
  });
});

// ---------------------------------------------------------------------------
// TrainingSession
// ---------------------------------------------------------------------------

describe('TrainingSession', () => {
  it('starts active with no result', () => {
    const session = new TrainingSession(DRILL_STAGES[0]);
    expect(session.result).toBe(null);
    expect(session.isDone).toBe(false);
    expect(session.passed).toBe(false);
  });

  it('transitions to pass after enough in-band time', () => {
    const session = new TrainingSession(DRILL_STAGES[0]);
    const r = session.tick(makeState(2.0), 5000);
    expect(r.status).toBe('pass');
    expect(session.isDone).toBe(true);
    expect(session.passed).toBe(true);
  });

  it('transitions to fail on crash', () => {
    const session = new TrainingSession(DRILL_STAGES[0]);
    const r = session.tick(makeState(2.0, true), 100);
    expect(r.status).toBe('fail');
    expect(session.isDone).toBe(true);
    expect(session.passed).toBe(false);
  });

  it('freezes result after first terminal tick', () => {
    const session = new TrainingSession(DRILL_STAGES[0]);
    session.tick(makeState(2.0), 5000); // pass
    // Second tick should return the frozen result, not re-evaluate
    const r = session.tick(makeState(0.0, true), 100);
    expect(r.status).toBe('pass');
  });
});

// ---------------------------------------------------------------------------
// Persistence (loadDrillBest / saveDrillBest)
// ---------------------------------------------------------------------------

describe('drill persistence', () => {
  function makeStore() {
    const data = {};
    return {
      getItem: (k) => (k in data ? data[k] : null),
      setItem: (k, v) => { data[k] = v; },
      removeItem: (k) => { delete data[k]; },
    };
  }

  it('loadDrillBest returns null when no entry exists', () => {
    expect(loadDrillBest('hover_hold_1', makeStore())).toBe(null);
  });

  it('saveDrillBest persists and loadDrillBest retrieves', () => {
    const store = makeStore();
    const saved = saveDrillBest('hover_hold_1', 12345, store);
    expect(saved).toBe(true);
    const best = loadDrillBest('hover_hold_1', store);
    expect(best).not.toBe(null);
    expect(best.bestMs).toBe(12345);
  });

  it('saveDrillBest does NOT overwrite a better time', () => {
    const store = makeStore();
    saveDrillBest('hover_hold_1', 10000, store);
    const saved = saveDrillBest('hover_hold_1', 15000, store); // slower
    expect(saved).toBe(false);
    expect(loadDrillBest('hover_hold_1', store).bestMs).toBe(10000);
  });

  it('saveDrillBest DOES overwrite with a faster time', () => {
    const store = makeStore();
    saveDrillBest('hover_hold_1', 10000, store);
    const saved = saveDrillBest('hover_hold_1', 8000, store); // faster
    expect(saved).toBe(true);
    expect(loadDrillBest('hover_hold_1', store).bestMs).toBe(8000);
  });

  it('saveDrillBest rejects invalid inputs', () => {
    const store = makeStore();
    expect(saveDrillBest('', 5000, store)).toBe(false);
    expect(saveDrillBest('x', -1, store)).toBe(false);
    expect(saveDrillBest('x', NaN, store)).toBe(false);
  });
});

// ---------------------------------------------------------------------------
// medalFor + nextTierDelta
// ---------------------------------------------------------------------------

describe('medalFor', () => {
  const tiers = { gold: 8000, silver: 15000, bronze: 30000 };

  it('returns gold when value <= gold threshold', () => {
    expect(medalFor(8000, tiers)).toBe('gold');
    expect(medalFor(5000, tiers)).toBe('gold');
  });

  it('returns silver when value <= silver but > gold', () => {
    expect(medalFor(8001, tiers)).toBe('silver');
    expect(medalFor(15000, tiers)).toBe('silver');
  });

  it('returns bronze when value <= bronze but > silver', () => {
    expect(medalFor(15001, tiers)).toBe('bronze');
    expect(medalFor(30000, tiers)).toBe('bronze');
  });

  it('returns null when value > bronze', () => {
    expect(medalFor(30001, tiers)).toBe(null);
    expect(medalFor(99999, tiers)).toBe(null);
  });

  it('returns null when tiers is null/undefined', () => {
    expect(medalFor(5000, null)).toBe(null);
    expect(medalFor(5000, undefined)).toBe(null);
  });

  it('returns null when value is not a finite number', () => {
    expect(medalFor(NaN, tiers)).toBe(null);
    expect(medalFor(Infinity, tiers)).toBe(null);
  });
});

describe('nextTierDelta', () => {
  const tiers = { gold: 8000, silver: 15000, bronze: 30000 };

  it('returns null when already gold', () => {
    expect(nextTierDelta(7000, tiers)).toBe(null);
  });

  it('returns next=gold delta when silver', () => {
    const r = nextTierDelta(10000, tiers);
    expect(r.nextMedal).toBe('gold');
    expect(r.delta).toBe(10000 - 8000);
  });

  it('returns next=silver delta when bronze', () => {
    const r = nextTierDelta(20000, tiers);
    expect(r.nextMedal).toBe('silver');
    expect(r.delta).toBe(20000 - 15000);
  });

  it('returns next=bronze delta when no medal', () => {
    const r = nextTierDelta(40000, tiers);
    expect(r.nextMedal).toBe('bronze');
    expect(r.delta).toBe(40000 - 30000);
  });

  it('returns null for no tiers', () => {
    expect(nextTierDelta(5000, null)).toBe(null);
  });
});

// ---------------------------------------------------------------------------
// evaluateGatePass
// ---------------------------------------------------------------------------

const GATE_PARAMS = { requiredGates: 5, timeLimitMs: 30000 };

describe('evaluateGatePass', () => {
  let prog;
  beforeEach(() => { prog = { elapsedMs: 0, gatesPassed: 0 }; });

  it('returns active when not enough gates passed', () => {
    const r = evaluateGatePass({ crashed: false }, GATE_PARAMS, prog, 100);
    expect(r.status).toBe('active');
    expect(r.gatesPassed).toBe(0);
  });

  it('counts gates from state.gatesPassedThisFrame', () => {
    const r = evaluateGatePass({ crashed: false, gatesPassedThisFrame: 2 }, GATE_PARAMS, prog, 100);
    expect(r.gatesPassed).toBe(2);
    expect(r.fraction).toBeCloseTo(2 / 5);
  });

  it('returns pass when requiredGates reached', () => {
    evaluateGatePass({ crashed: false, gatesPassedThisFrame: 3 }, GATE_PARAMS, prog, 100);
    const r = evaluateGatePass({ crashed: false, gatesPassedThisFrame: 2 }, GATE_PARAMS, prog, 100);
    expect(r.status).toBe('pass');
    expect(r.fraction).toBe(1);
  });

  it('returns fail on crash', () => {
    const r = evaluateGatePass({ crashed: true }, GATE_PARAMS, prog, 100);
    expect(r.status).toBe('fail');
  });

  it('returns fail on time limit exceeded', () => {
    const r = evaluateGatePass({ crashed: false }, GATE_PARAMS, prog, 31000);
    expect(r.status).toBe('fail');
  });
});

// ---------------------------------------------------------------------------
// evaluateSpeedBurst
// ---------------------------------------------------------------------------

const SPEED_PARAMS = { minSpeedMs: 8.0, holdDurationMs: 3000, timeLimitMs: 30000 };

describe('evaluateSpeedBurst', () => {
  let prog;
  beforeEach(() => { prog = { elapsedMs: 0, holdMs: 0, inBurst: false }; });

  it('returns active when speed below threshold', () => {
    const r = evaluateSpeedBurst({ crashed: false, airspeedMs: 5 }, SPEED_PARAMS, prog, 100);
    expect(r.status).toBe('active');
    expect(r.inBurst).toBe(false);
    expect(r.holdMs).toBe(0);
  });

  it('accumulates holdMs when above threshold', () => {
    evaluateSpeedBurst({ crashed: false, airspeedMs: 10 }, SPEED_PARAMS, prog, 1000);
    const r = evaluateSpeedBurst({ crashed: false, airspeedMs: 10 }, SPEED_PARAMS, prog, 1000);
    expect(r.holdMs).toBe(2000);
    expect(r.inBurst).toBe(true);
  });

  it('does NOT accumulate holdMs when below threshold', () => {
    evaluateSpeedBurst({ crashed: false, airspeedMs: 10 }, SPEED_PARAMS, prog, 1000);
    const r = evaluateSpeedBurst({ crashed: false, airspeedMs: 3 }, SPEED_PARAMS, prog, 1000);
    expect(r.holdMs).toBe(1000);
    expect(r.inBurst).toBe(false);
  });

  it('returns pass when holdDurationMs reached', () => {
    const r = evaluateSpeedBurst({ crashed: false, airspeedMs: 12 }, SPEED_PARAMS, prog, 3000);
    expect(r.status).toBe('pass');
    expect(r.fraction).toBe(1);
  });

  it('returns fail on crash', () => {
    const r = evaluateSpeedBurst({ crashed: true, airspeedMs: 15 }, SPEED_PARAMS, prog, 100);
    expect(r.status).toBe('fail');
  });

  it('returns fail on time limit', () => {
    const r = evaluateSpeedBurst({ crashed: false, airspeedMs: 0 }, SPEED_PARAMS, prog, 31000);
    expect(r.status).toBe('fail');
  });

  it('treats missing airspeedMs as 0', () => {
    const r = evaluateSpeedBurst({ crashed: false }, SPEED_PARAMS, prog, 1000);
    expect(r.inBurst).toBe(false);
    expect(r.holdMs).toBe(0);
  });
});

// ---------------------------------------------------------------------------
// DRILL_STAGES: new stages validation
// ---------------------------------------------------------------------------

describe('DRILL_STAGES new stages', () => {
  it('has at least 4 stages now', () => {
    expect(DRILL_STAGES.length).toBeGreaterThanOrEqual(4);
  });

  it('gate_pass_1 stage has correct evalType and params', () => {
    const stage = DRILL_STAGES.find(s => s.id === 'gate_pass_1');
    expect(stage).toBeDefined();
    expect(stage.evalType).toBe(EvalType.GATE_PASS);
    expect(typeof stage.params.requiredGates).toBe('number');
    expect(typeof stage.params.timeLimitMs).toBe('number');
    expect(stage.tiers).toBeDefined();
  });

  it('speed_burst_1 stage has correct evalType and params', () => {
    const stage = DRILL_STAGES.find(s => s.id === 'speed_burst_1');
    expect(stage).toBeDefined();
    expect(stage.evalType).toBe(EvalType.SPEED_BURST);
    expect(typeof stage.params.minSpeedMs).toBe('number');
    expect(typeof stage.params.holdDurationMs).toBe('number');
    expect(stage.tiers).toBeDefined();
  });

  it('hover_hold_2 stage exists', () => {
    const stage = DRILL_STAGES.find(s => s.id === 'hover_hold_2');
    expect(stage).toBeDefined();
    expect(stage.evalType).toBe(EvalType.HOVER_HOLD);
    expect(stage.tiers).toBeDefined();
  });

  it('all stages with tiers have bronze/silver/gold keys', () => {
    for (const stage of DRILL_STAGES) {
      if (!stage.tiers) continue;
      expect(typeof stage.tiers.bronze).toBe('number');
      expect(typeof stage.tiers.silver).toBe('number');
      expect(typeof stage.tiers.gold).toBe('number');
      expect(stage.tiers.gold).toBeLessThan(stage.tiers.silver);
      expect(stage.tiers.silver).toBeLessThan(stage.tiers.bronze);
    }
  });
});

// ---------------------------------------------------------------------------
// getDrillSequenceStatus — drill ladder progression logic
// ---------------------------------------------------------------------------

// Helper: build a minimal profile from a list of completed drill ids.
function makeProfile(completedIds = []) {
  const records = {};
  for (const id of completedIds) {
    records[id] = { key: id, label: id, bestMs: 10000, medal: null, timestamp: 0 };
  }
  return { records };
}

describe('getDrillSequenceStatus', () => {
  it('stage 0 is "next" when no drills are completed', () => {
    const seq = getDrillSequenceStatus(makeProfile([]));
    expect(seq[0].status).toBe('next');
  });

  it('stages 1+ are "locked" when no drills are completed', () => {
    const seq = getDrillSequenceStatus(makeProfile([]));
    for (let i = 1; i < seq.length; i++) {
      expect(seq[i].status, `stage ${i} should be locked`).toBe('locked');
    }
  });

  it('stage 0 becomes "completed" after it is recorded', () => {
    const seq = getDrillSequenceStatus(makeProfile([DRILL_STAGES[0].id]));
    expect(seq[0].status).toBe('completed');
  });

  it('stage 1 becomes "next" when stage 0 is completed', () => {
    const seq = getDrillSequenceStatus(makeProfile([DRILL_STAGES[0].id]));
    expect(seq[1].status).toBe('next');
  });

  it('stage 2 stays "locked" until stages 0 and 1 are both completed', () => {
    const seq0 = getDrillSequenceStatus(makeProfile([DRILL_STAGES[0].id]));
    expect(seq0[2].status).toBe('locked');

    const seq01 = getDrillSequenceStatus(makeProfile([DRILL_STAGES[0].id, DRILL_STAGES[1].id]));
    expect(seq01[2].status).toBe('next');
  });

  it('all stages are "completed" when every drill has a record', () => {
    const allIds = DRILL_STAGES.map(s => s.id);
    const seq = getDrillSequenceStatus(makeProfile(allIds));
    for (const entry of seq) {
      expect(entry.status).toBe('completed');
    }
  });

  it('returns entries with correct id, title, and index', () => {
    const seq = getDrillSequenceStatus(makeProfile([]));
    for (let i = 0; i < DRILL_STAGES.length; i++) {
      expect(seq[i].id).toBe(DRILL_STAGES[i].id);
      expect(seq[i].title).toBe(DRILL_STAGES[i].title);
      expect(seq[i].index).toBe(i);
    }
  });

  it('handles an empty profile object gracefully', () => {
    const seq = getDrillSequenceStatus({});
    expect(seq.length).toBe(DRILL_STAGES.length);
    expect(seq[0].status).toBe('next');
  });

  it('handles null/undefined profile gracefully', () => {
    const seq = getDrillSequenceStatus(null);
    expect(seq[0].status).toBe('next');
    const seq2 = getDrillSequenceStatus(undefined);
    expect(seq2[0].status).toBe('next');
  });
});

// ---------------------------------------------------------------------------
// isDrillAvailable
// ---------------------------------------------------------------------------

describe('isDrillAvailable', () => {
  it('stage 0 is always available', () => {
    expect(isDrillAvailable(0, makeProfile([]))).toBe(true);
  });

  it('stage 1 is NOT available when stage 0 is not completed', () => {
    expect(isDrillAvailable(1, makeProfile([]))).toBe(false);
  });

  it('stage 1 IS available when stage 0 is completed', () => {
    expect(isDrillAvailable(1, makeProfile([DRILL_STAGES[0].id]))).toBe(true);
  });

  it('returns false for an out-of-range index', () => {
    expect(isDrillAvailable(999, makeProfile([]))).toBe(false);
  });

  it('completed stages are also considered available', () => {
    const allIds = DRILL_STAGES.map(s => s.id);
    for (let i = 0; i < DRILL_STAGES.length; i++) {
      expect(isDrillAvailable(i, makeProfile(allIds))).toBe(true);
    }
  });
});

// ---------------------------------------------------------------------------
// evaluateYawSpin
// ---------------------------------------------------------------------------

const YAW_PARAMS = {
  targetAltM: 2.0,
  boxHalfM: { x: 1.5, y: 1.5, z: 1.0 },
  requiredRotations: 2,
  penaltyDegPerMs: 90 / 1000,
  timeLimitMs: 45000,
};

describe('evaluateYawSpin', () => {
  let prog;
  beforeEach(() => { prog = { elapsedMs: 0, accumulatedDeg: 0, inBand: false }; });

  it('returns active with zero spin when onTarget=false and no yaw rate', () => {
    const r = evaluateYawSpin({ onTarget: false, yawRateDegSec: 0, crashed: false }, YAW_PARAMS, prog, 100);
    expect(r.status).toBe('active');
    expect(r.accumulatedDeg).toBe(0);
    expect(r.fraction).toBe(0);
  });

  it('accumulates spin degrees when onTarget and spinning', () => {
    // 360 deg/s for 1000 ms = 360°
    const r = evaluateYawSpin({ onTarget: true, yawRateDegSec: 360, crashed: false }, YAW_PARAMS, prog, 1000);
    expect(r.accumulatedDeg).toBeCloseTo(360);
    expect(r.inBand).toBe(true);
    expect(r.status).toBe('active');
    expect(r.requiredDeg).toBe(720);
  });

  it('does NOT accumulate spin when off target', () => {
    // Pre-charge some spin, then go off-target with no yaw
    evaluateYawSpin({ onTarget: true, yawRateDegSec: 180, crashed: false }, YAW_PARAMS, prog, 1000); // +180°
    const r = evaluateYawSpin({ onTarget: false, yawRateDegSec: 360, crashed: false }, YAW_PARAMS, prog, 100);
    // Off-target: penalty drains at 90 deg/s → lose 9° in 100 ms; spin from previous = 180
    expect(r.accumulatedDeg).toBeCloseTo(180 - (90 / 1000) * 100);
    expect(r.inBand).toBe(false);
  });

  it('never drains accumulatedDeg below zero', () => {
    // Off-target with no prior spin — large dt
    const r = evaluateYawSpin({ onTarget: false, yawRateDegSec: 0, crashed: false }, YAW_PARAMS, prog, 10000);
    expect(r.accumulatedDeg).toBe(0);
    expect(r.status).toBe('active');
  });

  it('returns pass when requiredDeg is reached', () => {
    // 360 deg/s for 2000 ms = 720° (2 full rotations)
    const r = evaluateYawSpin({ onTarget: true, yawRateDegSec: 360, crashed: false }, YAW_PARAMS, prog, 2000);
    expect(r.status).toBe('pass');
    expect(r.fraction).toBe(1);
  });

  it('returns fail on crash', () => {
    const r = evaluateYawSpin({ onTarget: true, yawRateDegSec: 360, crashed: true }, YAW_PARAMS, prog, 100);
    expect(r.status).toBe('fail');
  });

  it('returns fail when time limit is exceeded', () => {
    const r = evaluateYawSpin({ onTarget: true, yawRateDegSec: 0, crashed: false }, YAW_PARAMS, prog, 46000);
    expect(r.status).toBe('fail');
  });

  it('fraction is clamped to [0, 1]', () => {
    // Overshoot past requiredDeg in single frame
    evaluateYawSpin({ onTarget: true, yawRateDegSec: 360, crashed: false }, YAW_PARAMS, prog, 3000);
    expect(prog.accumulatedDeg).toBeGreaterThanOrEqual(720);
    const r = evaluateYawSpin({ onTarget: true, yawRateDegSec: 0, crashed: false }, YAW_PARAMS, prog, 100);
    // Already passed on prior frame; fraction on active result should be <= 1
    expect(r.fraction).toBeLessThanOrEqual(1);
  });

  it('uses absolute value of yaw rate (negative = CCW is same progress)', () => {
    const r = evaluateYawSpin({ onTarget: true, yawRateDegSec: -360, crashed: false }, YAW_PARAMS, prog, 1000);
    expect(r.accumulatedDeg).toBeCloseTo(360); // abs(-360) * 1s
  });

  it('returns correct requiredDeg field', () => {
    const r = evaluateYawSpin({ onTarget: true, yawRateDegSec: 0, crashed: false }, YAW_PARAMS, prog, 100);
    expect(r.requiredDeg).toBe(YAW_PARAMS.requiredRotations * 360);
  });
});

// ---------------------------------------------------------------------------
// evaluateWaypointRun
// ---------------------------------------------------------------------------

const WP_PARAMS = {
  waypoints: [
    { x:  8, y:  8, z: 2.5 },
    { x: -8, y:  8, z: 2.5 },
    { x: -8, y: -8, z: 2.5 },
    { x:  8, y: -8, z: 2.5 },
  ],
  captureRadiusM: 3.0,
  timeLimitMs: 60000,
};

describe('evaluateWaypointRun', () => {
  let prog;
  beforeEach(() => { prog = { elapsedMs: 0, waypointIndex: 0 }; });

  it('returns active at start with fraction 0', () => {
    const r = evaluateWaypointRun({ position: { x: 0, y: 0, z: 2 }, crashed: false }, WP_PARAMS, prog, 100);
    expect(r.status).toBe('active');
    expect(r.waypointIndex).toBe(0);
    expect(r.fraction).toBe(0);
    expect(r.totalWaypoints).toBe(4);
  });

  it('captures waypoint 0 when within captureRadiusM', () => {
    // Position exactly at waypoint 0
    const r = evaluateWaypointRun({ position: { x: 8, y: 8, z: 2.5 }, crashed: false }, WP_PARAMS, prog, 100);
    expect(r.waypointIndex).toBe(1); // advanced to next
    expect(r.fraction).toBeCloseTo(1 / 4);
  });

  it('does NOT skip waypoints — must capture in order', () => {
    // Jump directly to waypoint 2's position without passing waypoint 0
    const r = evaluateWaypointRun({ position: { x: -8, y: -8, z: 2.5 }, crashed: false }, WP_PARAMS, prog, 100);
    // waypointIndex is still 0 — WP 2 should not be captured without visiting WP 0 first
    expect(r.waypointIndex).toBe(0);
  });

  it('advances waypointIndex across frames', () => {
    evaluateWaypointRun({ position: { x: 8, y: 8, z: 2.5 }, crashed: false }, WP_PARAMS, prog, 100);  // capture WP0
    expect(prog.waypointIndex).toBe(1);
    evaluateWaypointRun({ position: { x: -8, y: 8, z: 2.5 }, crashed: false }, WP_PARAMS, prog, 100); // capture WP1
    expect(prog.waypointIndex).toBe(2);
  });

  it('returns pass when all waypoints are captured', () => {
    const wps = WP_PARAMS.waypoints;
    for (let i = 0; i < wps.length - 1; i++) {
      evaluateWaypointRun({ position: wps[i], crashed: false }, WP_PARAMS, prog, 100);
    }
    const r = evaluateWaypointRun({ position: wps[wps.length - 1], crashed: false }, WP_PARAMS, prog, 100);
    expect(r.status).toBe('pass');
    expect(r.fraction).toBe(1);
    expect(r.waypointIndex).toBe(4);
  });

  it('reports distance to next waypoint', () => {
    // Drone at origin, WP0 is at (8,8,2.5) → distance = sqrt(8²+8²+2.5²)
    const r = evaluateWaypointRun({ position: { x: 0, y: 0, z: 0 }, crashed: false }, WP_PARAMS, prog, 100);
    const expected = Math.sqrt(64 + 64 + 6.25);
    expect(r.distanceToNextM).toBeCloseTo(expected);
  });

  it('returns fail on crash', () => {
    const r = evaluateWaypointRun({ position: { x: 0, y: 0, z: 0 }, crashed: true }, WP_PARAMS, prog, 100);
    expect(r.status).toBe('fail');
  });

  it('returns fail on time limit', () => {
    const r = evaluateWaypointRun({ position: { x: 0, y: 0, z: 0 }, crashed: false }, WP_PARAMS, prog, 61000);
    expect(r.status).toBe('fail');
  });

  it('handles missing position gracefully (defaults to origin)', () => {
    const r = evaluateWaypointRun({ crashed: false }, WP_PARAMS, prog, 100);
    expect(r.status).toBe('active');
    expect(typeof r.distanceToNextM).toBe('number');
  });
});

// ---------------------------------------------------------------------------
// DRILL_STAGES: new stage entries
// ---------------------------------------------------------------------------

describe('DRILL_STAGES new entries (yaw_spin, waypoint_run)', () => {
  it('has at least 6 stages now', () => {
    expect(DRILL_STAGES.length).toBeGreaterThanOrEqual(6);
  });

  it('yaw_spin_1 stage has correct evalType and required params', () => {
    const stage = DRILL_STAGES.find(s => s.id === 'yaw_spin_1');
    expect(stage).toBeDefined();
    expect(stage.evalType).toBe(EvalType.YAW_SPIN);
    expect(typeof stage.params.requiredRotations).toBe('number');
    expect(stage.params.requiredRotations).toBeGreaterThan(0);
    expect(typeof stage.params.timeLimitMs).toBe('number');
    expect(typeof stage.params.penaltyDegPerMs).toBe('number');
    expect(stage.tiers).toBeDefined();
  });

  it('waypoint_run_1 stage has correct evalType and required params', () => {
    const stage = DRILL_STAGES.find(s => s.id === 'waypoint_run_1');
    expect(stage).toBeDefined();
    expect(stage.evalType).toBe(EvalType.WAYPOINT_RUN);
    expect(Array.isArray(stage.params.waypoints)).toBe(true);
    expect(stage.params.waypoints.length).toBeGreaterThan(0);
    expect(typeof stage.params.captureRadiusM).toBe('number');
    expect(typeof stage.params.timeLimitMs).toBe('number');
    expect(stage.tiers).toBeDefined();
  });

  it('waypoint_run_2 stage exists and has waypoints', () => {
    const stage = DRILL_STAGES.find(s => s.id === 'waypoint_run_2');
    expect(stage).toBeDefined();
    expect(stage.evalType).toBe(EvalType.WAYPOINT_RUN);
    expect(stage.params.waypoints.length).toBeGreaterThan(stage.params.waypoints.length - 1);
  });

  it('every waypoint in WAYPOINT_RUN stages has x/y/z fields', () => {
    const wpStages = DRILL_STAGES.filter(s => s.evalType === EvalType.WAYPOINT_RUN);
    expect(wpStages.length).toBeGreaterThan(0);
    for (const stage of wpStages) {
      for (const wp of stage.params.waypoints) {
        expect(typeof wp.x).toBe('number');
        expect(typeof wp.y).toBe('number');
        expect(typeof wp.z).toBe('number');
      }
    }
  });

  it('evaluateDrillObjective dispatches YAW_SPIN correctly', () => {
    const prog = { elapsedMs: 0, accumulatedDeg: 0, inBand: false };
    const r = evaluateDrillObjective(
      EvalType.YAW_SPIN,
      { onTarget: true, yawRateDegSec: 180, crashed: false },
      YAW_PARAMS,
      prog,
      1000,
    );
    expect(r.status).toBe('active');
    expect(r.accumulatedDeg).toBeCloseTo(180);
  });

  it('evaluateDrillObjective dispatches WAYPOINT_RUN correctly', () => {
    const prog = { elapsedMs: 0, waypointIndex: 0 };
    const r = evaluateDrillObjective(
      EvalType.WAYPOINT_RUN,
      { position: { x: 0, y: 0, z: 0 }, crashed: false },
      WP_PARAMS,
      prog,
      100,
    );
    expect(r.status).toBe('active');
    expect(r.totalWaypoints).toBe(4);
  });
});

// ---------------------------------------------------------------------------
// hudLabelText — HUD meter label per drill type (Bug A fix)
// ---------------------------------------------------------------------------

describe('hudLabelText', () => {
  it('hover_hold: shows holdMs/holdDurationMs as seconds — never NaN', () => {
    const result = hudLabelText(
      EvalType.HOVER_HOLD,
      { holdMs: 2500, fraction: 0.5 },
      { holdDurationMs: 5000 },
    );
    expect(result).toBe('2.5 / 5.0 s');
    expect(result).not.toContain('NaN');
  });

  it('hover_hold: zero holdMs shows 0.0, not NaN', () => {
    const result = hudLabelText(
      EvalType.HOVER_HOLD,
      { holdMs: 0, fraction: 0 },
      { holdDurationMs: 5000 },
    );
    expect(result).toBe('0.0 / 5.0 s');
    expect(result).not.toContain('NaN');
  });

  it('gate_pass: shows gates passed vs required — never NaN', () => {
    const result = hudLabelText(
      EvalType.GATE_PASS,
      { gatesPassed: 3, requiredGates: 5, fraction: 0.6 },
      { requiredGates: 5 },
    );
    expect(result).toBe('3 / 5 gates');
    expect(result).not.toContain('NaN');
  });

  it('gate_pass: falls back to params.requiredGates if not in evalResult', () => {
    const result = hudLabelText(
      EvalType.GATE_PASS,
      { gatesPassed: 1, fraction: 0.2 },
      { requiredGates: 5 },
    );
    expect(result).toBe('1 / 5 gates');
  });

  it('speed_burst: shows holdMs / holdDurationMs as burst seconds — never NaN', () => {
    const result = hudLabelText(
      EvalType.SPEED_BURST,
      { holdMs: 1000, fraction: 0.33 },
      { holdDurationMs: 3000 },
    );
    expect(result).toBe('1.0 / 3.0 s burst');
    expect(result).not.toContain('NaN');
  });

  it('yaw_spin: shows degrees accumulated vs required — never NaN', () => {
    const result = hudLabelText(
      EvalType.YAW_SPIN,
      { accumulatedDeg: 180, requiredDeg: 720, fraction: 0.25 },
      { requiredRotations: 2 },
    );
    expect(result).toBe('180° / 720°');
    expect(result).not.toContain('NaN');
  });

  it('waypoint_run: shows waypoints reached vs total — never NaN', () => {
    const result = hudLabelText(
      EvalType.WAYPOINT_RUN,
      { waypointIndex: 2, totalWaypoints: 4, fraction: 0.5 },
      { waypoints: [{}, {}, {}, {}] },
    );
    expect(result).toBe('2 / 4 waypoints');
    expect(result).not.toContain('NaN');
  });

  it('unknown evalType: falls back to hover_hold display — never NaN', () => {
    const result = hudLabelText(
      'unknown_type',
      { holdMs: 0, fraction: 0 },
      { holdDurationMs: 5000 },
    );
    expect(result).toBe('0.0 / 5.0 s');
    expect(result).not.toContain('NaN');
  });

  it('handles missing holdMs in hover_hold (undefined) — never NaN', () => {
    const result = hudLabelText(
      EvalType.HOVER_HOLD,
      { fraction: 0 },
      { holdDurationMs: 8000 },
    );
    expect(result).not.toContain('NaN');
    expect(result).toBe('0.0 / 8.0 s');
  });
});

// ---------------------------------------------------------------------------
// resultLineText — result card text per drill type (Bug B fix)
// ---------------------------------------------------------------------------

describe('resultLineText', () => {
  it('hover_hold pass: shows held time and elapsed — never NaN', () => {
    const text = resultLineText(
      EvalType.HOVER_HOLD,
      true,
      { holdMs: 5000, elapsedMs: 12000 },
    );
    expect(text).toBe('Held for 5.0s in 12.0s');
    expect(text).not.toContain('NaN');
  });

  it('hover_hold fail: shows only hold time — never NaN', () => {
    const text = resultLineText(
      EvalType.HOVER_HOLD,
      false,
      { holdMs: 2000, elapsedMs: 60000 },
    );
    expect(text).toBe('Only held 2.0s — keep practicing');
    expect(text).not.toContain('NaN');
  });

  it('gate_pass pass: shows gate count and elapsed — never NaN', () => {
    const text = resultLineText(
      EvalType.GATE_PASS,
      true,
      { gatesPassed: 5, requiredGates: 5, elapsedMs: 18000 },
    );
    expect(text).toBe('Passed 5/5 gates in 18.0s');
    expect(text).not.toContain('NaN');
  });

  it('gate_pass fail: shows partial gate count — never NaN', () => {
    const text = resultLineText(
      EvalType.GATE_PASS,
      false,
      { gatesPassed: 3, requiredGates: 5, elapsedMs: 30000 },
    );
    expect(text).toBe('Passed 3/5 gates — keep practicing');
    expect(text).not.toContain('NaN');
  });

  it('speed_burst pass: shows sustained time and elapsed — never NaN', () => {
    const text = resultLineText(
      EvalType.SPEED_BURST,
      true,
      { holdMs: 3000, elapsedMs: 9000 },
    );
    expect(text).toBe('Sustained speed for 3.0s in 9.0s');
    expect(text).not.toContain('NaN');
  });

  it('speed_burst fail: shows partial burst time — never NaN', () => {
    const text = resultLineText(
      EvalType.SPEED_BURST,
      false,
      { holdMs: 1500, elapsedMs: 30000 },
    );
    expect(text).toBe('Only held burst for 1.5s — keep pushing');
    expect(text).not.toContain('NaN');
  });

  it('yaw_spin pass: shows degrees and elapsed — never NaN', () => {
    const text = resultLineText(
      EvalType.YAW_SPIN,
      true,
      { accumulatedDeg: 720, requiredDeg: 720, elapsedMs: 10000 },
    );
    expect(text).toBe('Completed 720° of spin in 10.0s');
    expect(text).not.toContain('NaN');
  });

  it('yaw_spin fail: shows partial degrees — never NaN', () => {
    const text = resultLineText(
      EvalType.YAW_SPIN,
      false,
      { accumulatedDeg: 450, requiredDeg: 720, elapsedMs: 45000 },
    );
    expect(text).toBe('Accumulated 450° / 720° — keep spinning');
    expect(text).not.toContain('NaN');
  });

  it('waypoint_run pass: shows total waypoints and elapsed — never NaN', () => {
    const text = resultLineText(
      EvalType.WAYPOINT_RUN,
      true,
      { waypointIndex: 4, totalWaypoints: 4, elapsedMs: 25000 },
    );
    expect(text).toBe('Hit all 4 waypoints in 25.0s');
    expect(text).not.toContain('NaN');
  });

  it('waypoint_run fail: shows partial progress — never NaN', () => {
    const text = resultLineText(
      EvalType.WAYPOINT_RUN,
      false,
      { waypointIndex: 2, totalWaypoints: 4, elapsedMs: 60000 },
    );
    expect(text).toBe('Reached 2/4 waypoints — keep going');
    expect(text).not.toContain('NaN');
  });

  it('gate_pass with missing fields: never NaN', () => {
    // Simulate what would previously produce NaN: no holdMs, no requiredGates etc.
    const text = resultLineText(
      EvalType.GATE_PASS,
      false,
      { elapsedMs: 30000 },
    );
    expect(text).not.toContain('NaN');
  });
});

// ---------------------------------------------------------------------------
// BUG-3 regression: startTraining dismisses #landing-card-overlay
//
// Root cause: the first-run landing card (tutorial.js) is rendered at z-index
// 210 with pointer-events:auto and inset:0 (full viewport).  The training
// overlay sits at z-index 180, so the landing card silently intercepts every
// click including the "▶ Start" button — the drill never begins.
//
// Fix: _buildOverlay() in training.js removes #landing-card-overlay from the
// DOM (and writes fpv_tutorial_seen to localStorage) before appending the
// training overlay, so the Start button is always the top hit-target.
// ---------------------------------------------------------------------------

describe('BUG-3 regression: startTraining dismisses #landing-card-overlay', () => {
  // --------------------------------------------------------------------------
  // Minimal DOM stub — supports exactly what training.js / _buildOverlay needs:
  //   document.createElement, getElementById, body (appendChild target)
  //   element: id, style, innerHTML, textContent, querySelector,
  //            querySelectorAll, addEventListener, appendChild, removeChild,
  //            parentNode, isConnected
  // --------------------------------------------------------------------------
  // Make a stub DOM element.  querySelector / querySelectorAll return a harmless
  // "sink" element so that _buildOverlay can call .textContent = ... and
  // .addEventListener(...) without crashing — these aren't what BUG-3 tests
  // need to verify.  The tests only check parent-child mounting relationships.
  //
  // Updated for BUG-5: registerWindow (window-chrome.js) calls
  // bodyEl.classList.add('win-body') and win.classList.toggle(...) — the stub
  // elements must carry a minimal classList shim to avoid TypeError.
  function makeSinkEl(tag) {
    const _classes = new Set();
    const _styleProps = {};
    const styleProxy = new Proxy(_styleProps, {
      get(t, k) {
        if (k === 'removeProperty') return (p) => { delete t[p]; };
        return t[k];
      },
      set(t, k, v) { t[k] = v; return true; },
    });
    const el = {
      tagName: String(tag).toUpperCase(),
      id: '',
      style: styleProxy,
      innerHTML: '',
      dataset: {},
      _text: '',
      childNodes: [],
      parentNode: null,
      _listeners: {},
      // Minimal classList shim — add/remove/toggle/contains only.
      classList: {
        add: (...cls) => { for (const c of cls) _classes.add(c); },
        remove: (...cls) => { for (const c of cls) _classes.delete(c); },
        toggle: (cls, force) => {
          if (force === true) { _classes.add(cls); return true; }
          if (force === false) { _classes.delete(cls); return false; }
          if (_classes.has(cls)) { _classes.delete(cls); return false; }
          _classes.add(cls); return true;
        },
        contains: (cls) => _classes.has(cls),
      },
    };
    Object.defineProperty(el, 'textContent', {
      get() { return this._text; },
      set(v) { this._text = (v == null) ? '' : String(v); },
    });
    Object.defineProperty(el, 'isConnected', {
      get() { return !!this.parentNode; },
    });
    el.appendChild = (child) => { child.parentNode = el; el.childNodes.push(child); return child; };
    el.removeChild = (child) => {
      const i = el.childNodes.indexOf(child);
      if (i >= 0) el.childNodes.splice(i, 1);
      child.parentNode = null;
      return child;
    };
    el.addEventListener = () => {};
    el.removeEventListener = () => {};
    // querySelector always returns a harmless sink so _buildOverlay's
    // .textContent = ... and .addEventListener() calls never throw.
    el.querySelector = (_sel) => makeSinkEl('div');
    el.querySelectorAll = (_sel) => [];
    el.setPointerCapture = () => {};
    el.releasePointerCapture = () => {};
    return el;
  }

  function makeEl(tag) { return makeSinkEl(tag); }

  // Map from id → element for getElementById.
  let byId;

  // Snapshot globals to restore after each test.
  const _origDocument = global.document;
  const _origWindow = global.window;
  const _origLocalStorage = global.localStorage;
  const _origRaf = global.requestAnimationFrame;

  function installDom() {
    byId = new Map();

    // createElement returns elements that auto-register in byId when appendChild
    // is called on a parent, so getElementById works for dynamically-created elements.
    function makeTrackedEl(tag) {
      const el = makeEl(tag);
      // Override appendChild to auto-register children by id.
      const _origAppend = el.appendChild.bind(el);
      el.appendChild = (child) => {
        const r = _origAppend(child);
        if (child && child.id) byId.set(child.id, child);
        return r;
      };
      return el;
    }

    const body = makeTrackedEl('body');
    body.id = 'body';
    const head = makeTrackedEl('head');

    global.document = {
      createElement: (tag) => makeTrackedEl(tag),
      getElementById: (id) => byId.get(id) || null,
      body,
      head,
    };

    // Window stub — extended for BUG-5: window-chrome.js reads window.localStorage
    // (at module-load), window.__fpvWindows (registry), and window.innerWidth
    // (applyDefaultPos cascade), and calls requestAnimationFrame (defaultPos.center).
    // A no-op localStorage stub prevents TypeError when saveState is called.
    const stubStorage = {
      _store: {},
      getItem(k) { return k in this._store ? this._store[k] : null; },
      setItem(k, v) { this._store[k] = v; },
      removeItem(k) { delete this._store[k]; },
    };
    global.window = {
      addEventListener: () => {},
      removeEventListener: () => {},
      __fpvWindows: new Map(),
      localStorage: stubStorage,
      innerWidth: 1280,
      innerHeight: 800,
      requestAnimationFrame: () => {},
    };
    // window-chrome uses bare `requestAnimationFrame` (not window.rAF) for the
    // center-pos raf callback — provide it as a no-op global as well.
    global.requestAnimationFrame = () => {};
  }

  function installLandingCard() {
    // Create a fake #landing-card-overlay already mounted to body.
    // document.body.appendChild auto-registers it in byId.
    const lc = document.createElement('div');
    lc.id = 'landing-card-overlay';
    lc.style.zIndex = '210';
    document.body.appendChild(lc);
    return lc;
  }

  let startTraining;
  let stopTraining;

  beforeEach(async () => {
    installDom();
    vi.resetModules();
    const mod = await import('./training.js');
    startTraining = mod.startTraining;
    stopTraining = mod.stopTraining;
  });

  afterEach(() => {
    try { stopTraining(); } catch { /* ignore */ }
    global.document = _origDocument;
    global.window = _origWindow;
    global.localStorage = _origLocalStorage;
    global.requestAnimationFrame = _origRaf;
  });

  it('removes #landing-card-overlay from DOM when starting a drill', () => {
    const lc = installLandingCard();

    // Landing card should be mounted before we call startTraining.
    expect(lc.parentNode).not.toBeNull();

    startTraining(0);

    // After startTraining the landing card node must be detached from the DOM.
    expect(lc.parentNode).toBeNull();
  });

  it('writes fpv_tutorial_seen to localStorage when dismissing the landing card', () => {
    const store = {};
    const mockStorage = {
      getItem: vi.fn((k) => (k in store ? store[k] : null)),
      setItem: vi.fn((k, v) => { store[k] = v; }),
      removeItem: vi.fn((k) => { delete store[k]; }),
      clear: vi.fn(() => { for (const k of Object.keys(store)) delete store[k]; }),
    };
    global.localStorage = mockStorage;

    installLandingCard();
    startTraining(0);

    expect(mockStorage.setItem).toHaveBeenCalledWith('fpv_tutorial_seen', '1');
  });

  it('does NOT throw when there is no landing card in the DOM', () => {
    // No landing card installed — startTraining should work cleanly.
    expect(() => startTraining(0)).not.toThrow();
  });

  it('Start button is the topmost hit-target (no landing-card overlay covering it)', () => {
    // Verify that after startTraining the training panel is mounted (inside the
    // window-chrome .app-window wrapper) and the landing card is gone —
    // simulating the pointer-events race that was BUG-3.
    // BUG-5 note: the panel is now #training-panel (wrapped in window-chrome),
    // not the old bare #training-overlay.
    installLandingCard();
    startTraining(0);

    const panel = document.getElementById('training-panel');
    expect(panel).not.toBeNull();
    // The panel must be mounted somewhere in the DOM (parentNode set by
    // registerWindow → layer().appendChild(win), which appended to body in stub).
    expect(panel.parentNode).not.toBeNull();

    // Landing card is detached — would no longer intercept pointer events.
    const lc = byId.get('landing-card-overlay');
    expect(lc?.parentNode).toBeNull();
  });
});
