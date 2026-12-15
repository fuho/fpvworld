// training-session.test.js — Characterization tests for training-session.js
//
// Exercises TrainingSession, loadDrillBest, saveDrillBest,
// getDrillSequenceStatus, and isDrillAvailable imported DIRECTLY from the
// new module (not via training.js) to pin the extracted behaviour.

import { describe, it, expect, beforeEach } from 'vitest';
import {
  TrainingSession, placeDrill, onHoverTarget,
  loadDrillBest,
  saveDrillBest,
  getDrillSequenceStatus,
  isDrillAvailable,
} from './training-session.js';
import { DRILL_STAGES, EvalType } from './training-eval.js';

// ---------------------------------------------------------------------------
// Helpers
// ---------------------------------------------------------------------------

function makeStore(data = {}) {
  const store = { ...data };
  return {
    getItem:    (k)    => (k in store ? store[k] : null),
    setItem:    (k, v) => { store[k] = v; },
    removeItem: (k)    => { delete store[k]; },
  };
}

function makeProfile(completedIds = []) {
  const records = {};
  for (const id of completedIds) {
    records[id] = { bestMs: 10000, timestamp: 0 };
  }
  return { records };
}

function makeDroneState(onTarget, crashed = false) {
  return { onTarget, crashed };
}

// ---------------------------------------------------------------------------
// TrainingSession — characterization
// ---------------------------------------------------------------------------

describe('TrainingSession (from training-session.js)', () => {
  it('starts with null result and isDone=false', () => {
    const session = new TrainingSession(DRILL_STAGES[0]);
    expect(session.result).toBeNull();
    expect(session.isDone).toBe(false);
    expect(session.passed).toBe(false);
  });

  it('progress is initialised to zero inBand/holdMs/elapsedMs', () => {
    const session = new TrainingSession(DRILL_STAGES[0]);
    expect(session.progress.inBand).toBe(false);
    expect(session.progress.holdMs).toBe(0);
    expect(session.progress.elapsedMs).toBe(0);
  });

  it('passes after sufficient on-target time', () => {
    const session = new TrainingSession(DRILL_STAGES[0]);
    const r = session.tick(makeDroneState(2.0), 5000);
    expect(r.status).toBe('pass');
    expect(session.isDone).toBe(true);
    expect(session.passed).toBe(true);
  });

  it('fails immediately on crash', () => {
    const session = new TrainingSession(DRILL_STAGES[0]);
    const r = session.tick(makeDroneState(2.0, true), 100);
    expect(r.status).toBe('fail');
    expect(session.isDone).toBe(true);
    expect(session.passed).toBe(false);
  });

  it('freezes evalResult after terminal tick (no re-evaluation)', () => {
    const session = new TrainingSession(DRILL_STAGES[0]);
    session.tick(makeDroneState(2.0), 5000); // pass
    const frozen = session.tick(makeDroneState(0.0, true), 100);
    expect(frozen.status).toBe('pass');
  });

  it('stage reference is preserved', () => {
    const stage = DRILL_STAGES[0];
    const session = new TrainingSession(stage);
    expect(session.stage).toBe(stage);
  });

  it('evalResult is updated on each active tick', () => {
    const session = new TrainingSession(DRILL_STAGES[0]);
    const r1 = session.tick(makeDroneState(2.0), 500);
    expect(r1.holdMs).toBeCloseTo(500);
    const r2 = session.tick(makeDroneState(2.0), 500);
    expect(r2.holdMs).toBeCloseTo(1000);
  });
});

// ---------------------------------------------------------------------------
// loadDrillBest — characterization
// ---------------------------------------------------------------------------

describe('loadDrillBest (from training-session.js)', () => {
  it('returns null for an empty store', () => {
    expect(loadDrillBest('hover_hold_1', makeStore())).toBeNull();
  });

  it('returns null for malformed JSON', () => {
    const store = makeStore({ fpvsim_training_hover_hold_1: 'not{{json' });
    expect(loadDrillBest('hover_hold_1', store)).toBeNull();
  });

  it('returns null when bestMs is Infinity', () => {
    const store = makeStore({ fpvsim_training_x: JSON.stringify({ bestMs: Infinity }) });
    expect(loadDrillBest('x', store)).toBeNull();
  });

  it('returns null when bestMs is zero', () => {
    const store = makeStore({ fpvsim_training_x: JSON.stringify({ bestMs: 0 }) });
    expect(loadDrillBest('x', store)).toBeNull();
  });

  it('returns null when bestMs is negative', () => {
    const store = makeStore({ fpvsim_training_x: JSON.stringify({ bestMs: -1 }) });
    expect(loadDrillBest('x', store)).toBeNull();
  });

  it('returns the record when bestMs is a valid positive finite number', () => {
    const record = { bestMs: 8000, timestamp: 1234 };
    const store = makeStore({ fpvsim_training_hover_hold_1: JSON.stringify(record) });
    const result = loadDrillBest('hover_hold_1', store);
    expect(result).not.toBeNull();
    expect(result.bestMs).toBe(8000);
    expect(result.timestamp).toBe(1234);
  });

  it('uses the fpvsim_training_ prefix as the storage key', () => {
    const store = makeStore();
    saveDrillBest('speed_burst_1', 4000, store);
    // Access via correct prefixed key
    const result = loadDrillBest('speed_burst_1', store);
    expect(result).not.toBeNull();
    expect(result.bestMs).toBe(4000);
  });
});

// ---------------------------------------------------------------------------
// saveDrillBest — characterization
// ---------------------------------------------------------------------------

describe('saveDrillBest (from training-session.js)', () => {
  it('returns false for empty drillId', () => {
    expect(saveDrillBest('', 5000, makeStore())).toBe(false);
  });

  it('returns false for NaN completionMs', () => {
    expect(saveDrillBest('x', NaN, makeStore())).toBe(false);
  });

  it('returns false for Infinity completionMs', () => {
    expect(saveDrillBest('x', Infinity, makeStore())).toBe(false);
  });

  it('returns false for zero completionMs', () => {
    expect(saveDrillBest('x', 0, makeStore())).toBe(false);
  });

  it('returns false for negative completionMs', () => {
    expect(saveDrillBest('x', -100, makeStore())).toBe(false);
  });

  it('returns true and stores record on first save', () => {
    const store = makeStore();
    expect(saveDrillBest('hover_hold_1', 7500, store)).toBe(true);
    expect(loadDrillBest('hover_hold_1', store).bestMs).toBe(7500);
  });

  it('returns true and updates when new time is faster', () => {
    const store = makeStore();
    saveDrillBest('hover_hold_1', 10000, store);
    expect(saveDrillBest('hover_hold_1', 8000, store)).toBe(true);
    expect(loadDrillBest('hover_hold_1', store).bestMs).toBe(8000);
  });

  it('returns false when new time equals existing', () => {
    const store = makeStore();
    saveDrillBest('hover_hold_1', 5000, store);
    expect(saveDrillBest('hover_hold_1', 5000, store)).toBe(false);
  });

  it('returns false when new time is slower', () => {
    const store = makeStore();
    saveDrillBest('hover_hold_1', 5000, store);
    expect(saveDrillBest('hover_hold_1', 9000, store)).toBe(false);
    expect(loadDrillBest('hover_hold_1', store).bestMs).toBe(5000);
  });

  it('saved record includes a numeric timestamp', () => {
    const store = makeStore();
    saveDrillBest('hover_hold_1', 6000, store);
    const result = loadDrillBest('hover_hold_1', store);
    expect(typeof result.timestamp).toBe('number');
  });
});

// ---------------------------------------------------------------------------
// getDrillSequenceStatus — characterization
// ---------------------------------------------------------------------------

describe('getDrillSequenceStatus (from training-session.js)', () => {
  it('returns array of same length as DRILL_STAGES', () => {
    expect(getDrillSequenceStatus(makeProfile()).length).toBe(DRILL_STAGES.length);
  });

  it('first stage is "next" with empty profile', () => {
    expect(getDrillSequenceStatus(makeProfile())[0].status).toBe('next');
  });

  it('all subsequent stages are "locked" with empty profile', () => {
    const seq = getDrillSequenceStatus(makeProfile());
    for (let i = 1; i < seq.length; i++) {
      expect(seq[i].status).toBe('locked');
    }
  });

  it('first stage becomes "completed" when it has a record', () => {
    const seq = getDrillSequenceStatus(makeProfile([DRILL_STAGES[0].id]));
    expect(seq[0].status).toBe('completed');
  });

  it('second stage becomes "next" when first is completed', () => {
    if (DRILL_STAGES.length < 2) return;
    const seq = getDrillSequenceStatus(makeProfile([DRILL_STAGES[0].id]));
    expect(seq[1].status).toBe('next');
  });

  it('all stages "completed" when every drill has a record', () => {
    const allIds = DRILL_STAGES.map((s) => s.id);
    for (const entry of getDrillSequenceStatus(makeProfile(allIds))) {
      expect(entry.status).toBe('completed');
    }
  });

  it('each entry has correct id, title, index', () => {
    const seq = getDrillSequenceStatus(makeProfile());
    for (let i = 0; i < DRILL_STAGES.length; i++) {
      expect(seq[i].id).toBe(DRILL_STAGES[i].id);
      expect(seq[i].title).toBe(DRILL_STAGES[i].title);
      expect(seq[i].index).toBe(i);
    }
  });

  it('handles null profile gracefully', () => {
    const seq = getDrillSequenceStatus(null);
    expect(seq[0].status).toBe('next');
  });

  it('handles profile with no records property', () => {
    const seq = getDrillSequenceStatus({});
    expect(seq[0].status).toBe('next');
  });

  it('record with bestMs=0 is NOT treated as completed', () => {
    const profile = { records: { [DRILL_STAGES[0].id]: { bestMs: 0 } } };
    expect(getDrillSequenceStatus(profile)[0].status).toBe('next');
  });
});

// ---------------------------------------------------------------------------
// isDrillAvailable — characterization
// ---------------------------------------------------------------------------

describe('isDrillAvailable (from training-session.js)', () => {
  it('index 0 is available with empty profile', () => {
    expect(isDrillAvailable(0, makeProfile())).toBe(true);
  });

  it('index 1 is NOT available with empty profile', () => {
    if (DRILL_STAGES.length < 2) return;
    expect(isDrillAvailable(1, makeProfile())).toBe(false);
  });

  it('index 1 IS available when stage 0 is completed', () => {
    if (DRILL_STAGES.length < 2) return;
    expect(isDrillAvailable(1, makeProfile([DRILL_STAGES[0].id]))).toBe(true);
  });

  it('returns false for out-of-range index', () => {
    expect(isDrillAvailable(9999, makeProfile())).toBe(false);
  });

  it('all stages available when all are completed', () => {
    const allIds = DRILL_STAGES.map((s) => s.id);
    for (let i = 0; i < DRILL_STAGES.length; i++) {
      expect(isDrillAvailable(i, makeProfile(allIds))).toBe(true);
    }
  });
});

describe('venue-relative drill setup', () => {
  const origin = { x: 25, y: -70, z: 12.5 };
  it('uses the top of the launch surface and leaves the menu templates untouched', () => {
    for (const stage of DRILL_STAGES.filter(s => s.params.boxHalfM)) {
      const exercise = placeDrill(stage, origin, () => 10, 4);
      const box = exercise.params.box;
      expect(box).toMatchObject({ cx: 25, cy: -70, cz: 14.5 });
      expect(stage.params.box).toBeUndefined();
      const state = { armed: true, position: { ...origin, z: box.cz } };
      expect(onHoverTarget(state, box, 2)).toBe(true);
      expect(onHoverTarget(state, box, 0.1)).toBe(false);
      for (const override of [{ armed: false }, { on_ground: true }, { crashed: true }, { position: origin }]) {
        expect(onHoverTarget({ ...state, ...override }, box, 2)).toBe(false);
      }
    }
  });

  it('places markers on local terrain and uses the available gates', () => {
    const run = DRILL_STAGES.find(s => s.params.waypoints);
    const ground = (x, y) => 12 + x / 10 + y / 20;
    const exercise = placeDrill(run, origin, ground, 2);
    exercise.params.waypoints.forEach(({ x, y, z }, i) => {
      const point = run.params.waypoints[i];
      expect(x).toBe(origin.x + point.x);
      expect(y).toBe(origin.y + point.y);
      expect(z).toBe(ground(x, y) + point.z);
    });
    const pass = DRILL_STAGES.find(s => s.params.requiredGates);
    expect(placeDrill(pass, origin, ground, 2).params.requiredGates).toBe(2);
  });

  it('waits indefinitely for arm and ends on disarm after takeoff', () => {
    for (const stage of DRILL_STAGES) {
      const session = new TrainingSession(stage);
      expect(session.tick({ armed: false, onTarget: true }, 200000).status).toBe('waiting');
      expect(session.progress.elapsedMs).toBe(0);
      expect(session.tick({ armed: true, position: origin }, 15).status).toBe('active');
      expect(session.tick({ armed: false }, 15)).toMatchObject({ status: 'fail', reason: 'Disarmed' });
    }
  });
});
