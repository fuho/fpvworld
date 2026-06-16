import { describe, it, expect, beforeEach } from 'vitest';
import {
  DRILL_STAGES,
  EvalType,
  evaluateHoverHold,
  evaluateDrillObjective,
  TrainingSession,
  loadDrillBest,
  saveDrillBest,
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
    expect(typeof p.bandHalfM).toBe('number');
    expect(typeof p.holdDurationMs).toBe('number');
    expect(typeof p.timeLimitMs).toBe('number');
    expect(p.bandHalfM).toBeGreaterThan(0);
    expect(p.holdDurationMs).toBeGreaterThan(0);
    expect(p.timeLimitMs).toBeGreaterThan(p.holdDurationMs);
  });
});

// ---------------------------------------------------------------------------
// evaluateHoverHold — pure function
// ---------------------------------------------------------------------------

function makeState(z, crashed = false) {
  return { position: { x: 0, y: 0, z }, crashed };
}

const BASE_PARAMS = {
  targetAltM: 2.0,
  bandHalfM: 0.5,
  holdDurationMs: 5000,
  timeLimitMs: 60000,
};

describe('evaluateHoverHold', () => {
  let prog;
  beforeEach(() => { prog = { inBand: false, holdMs: 0, elapsedMs: 0 }; });

  it('returns active when drone is in band but hold not yet met', () => {
    const r = evaluateHoverHold(makeState(2.0), BASE_PARAMS, prog, 100);
    expect(r.status).toBe('active');
    expect(r.inBand).toBe(true);
    expect(r.holdMs).toBe(100);
    expect(r.fraction).toBeCloseTo(100 / 5000);
  });

  it('accumulates holdMs across multiple frames in band', () => {
    evaluateHoverHold(makeState(2.0), BASE_PARAMS, prog, 1000);
    evaluateHoverHold(makeState(2.0), BASE_PARAMS, prog, 1000);
    const r = evaluateHoverHold(makeState(2.0), BASE_PARAMS, prog, 1000);
    expect(r.holdMs).toBe(3000);
    expect(r.fraction).toBeCloseTo(3000 / 5000);
  });

  it('does NOT accumulate holdMs when drone is out of band', () => {
    evaluateHoverHold(makeState(2.0), BASE_PARAMS, prog, 1000);
    evaluateHoverHold(makeState(10.0), BASE_PARAMS, prog, 1000); // way out of band
    const r = evaluateHoverHold(makeState(10.0), BASE_PARAMS, prog, 1000);
    expect(r.holdMs).toBe(1000); // only the first frame counted
    expect(r.inBand).toBe(false);
  });

  it('returns pass when holdDurationMs is reached', () => {
    // Accumulate 5000 ms in-band in one shot
    const r = evaluateHoverHold(makeState(2.0), BASE_PARAMS, prog, 5000);
    expect(r.status).toBe('pass');
    expect(r.fraction).toBe(1);
  });

  it('returns fail immediately on crash', () => {
    const r = evaluateHoverHold(makeState(2.0, true), BASE_PARAMS, prog, 100);
    expect(r.status).toBe('fail');
  });

  it('returns fail when time limit is exceeded', () => {
    const r = evaluateHoverHold(makeState(0.0), BASE_PARAMS, prog, 60001);
    expect(r.status).toBe('fail');
  });

  it('accepts drone at exactly the band edge (inclusive)', () => {
    // 2.0 - 0.5 = 1.5 → still in band
    const r = evaluateHoverHold(makeState(1.5), BASE_PARAMS, prog, 100);
    expect(r.inBand).toBe(true);

    // Slightly outside: 1.499
    const prog2 = { inBand: false, holdMs: 0, elapsedMs: 0 };
    const r2 = evaluateHoverHold(makeState(1.499), BASE_PARAMS, prog2, 100);
    expect(r2.inBand).toBe(false);
  });

  it('fraction clamps to 1 even if holdMs > holdDurationMs', () => {
    evaluateHoverHold(makeState(2.0), BASE_PARAMS, prog, 5000);
    // status is already pass; fraction should be 1
    const r = evaluateHoverHold(makeState(2.0), BASE_PARAMS, prog, 5000);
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
