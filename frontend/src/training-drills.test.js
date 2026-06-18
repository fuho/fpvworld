// training-drills.test.js — Unit tests for pure drill-storage and progression-logic
// functions in training.js. These functions accept an injectable `store` parameter,
// making them fully testable in Node without DOM or globalThis.localStorage.
//
// Functions under test:
//   loadDrillBest(drillId, store)
//   saveDrillBest(drillId, completionMs, store)
//   getDrillSequenceStatus(profile)
//   isDrillAvailable(index, profile)

import { describe, it, expect, beforeEach } from 'vitest';
import {
  loadDrillBest,
  saveDrillBest,
  getDrillSequenceStatus,
  isDrillAvailable,
  DRILL_STAGES,
} from './training.js';

// ---------------------------------------------------------------------------
// Mock store helper — localStorage-compatible in-memory store
// ---------------------------------------------------------------------------

const mockStore = (data = {}) => ({
  getItem:    k      => data[k] ?? null,
  setItem:    (k, v) => { data[k] = v; },
  removeItem: k      => { delete data[k]; },
});

// The storage key prefix used by training.js (inferred from source):
const PREFIX = 'fpvsim_training_';

// ---------------------------------------------------------------------------
// loadDrillBest
// ---------------------------------------------------------------------------

describe('loadDrillBest', () => {
  it('returns null when store has no entry for drillId', () => {
    const store = mockStore();
    expect(loadDrillBest('hover_hold_1', store)).toBeNull();
  });

  it('returns null for malformed JSON in store', () => {
    const store = mockStore({ [PREFIX + 'hover_hold_1']: 'not-valid-json{{' });
    expect(loadDrillBest('hover_hold_1', store)).toBeNull();
  });

  it('returns null when stored object has non-finite bestMs', () => {
    const store = mockStore({ [PREFIX + 'hover_hold_1']: JSON.stringify({ bestMs: Infinity, timestamp: 1 }) });
    expect(loadDrillBest('hover_hold_1', store)).toBeNull();
  });

  it('returns null when bestMs is not a number', () => {
    const store = mockStore({ [PREFIX + 'hover_hold_1']: JSON.stringify({ bestMs: '5000', timestamp: 1 }) });
    expect(loadDrillBest('hover_hold_1', store)).toBeNull();
  });

  it('returns null when bestMs is zero (not positive)', () => {
    const store = mockStore({ [PREFIX + 'hover_hold_1']: JSON.stringify({ bestMs: 0, timestamp: 1 }) });
    expect(loadDrillBest('hover_hold_1', store)).toBeNull();
  });

  it('returns null when bestMs is negative', () => {
    const store = mockStore({ [PREFIX + 'hover_hold_1']: JSON.stringify({ bestMs: -100, timestamp: 1 }) });
    expect(loadDrillBest('hover_hold_1', store)).toBeNull();
  });

  it('returns the stored object when bestMs is a valid positive finite number', () => {
    const record = { bestMs: 5000, timestamp: 1700000000 };
    const store = mockStore({ [PREFIX + 'hover_hold_1']: JSON.stringify(record) });
    const result = loadDrillBest('hover_hold_1', store);
    expect(result).not.toBeNull();
    expect(result.bestMs).toBe(5000);
    expect(result.timestamp).toBe(1700000000);
  });

  it('uses TRAINING_STORAGE_PREFIX + drillId as the storage key', () => {
    const data = {};
    const store = mockStore(data);
    const record = { bestMs: 3000, timestamp: 1 };
    data[PREFIX + 'gate_pass_1'] = JSON.stringify(record);
    const result = loadDrillBest('gate_pass_1', store);
    expect(result).not.toBeNull();
    expect(result.bestMs).toBe(3000);
  });
});

// ---------------------------------------------------------------------------
// saveDrillBest
// ---------------------------------------------------------------------------

describe('saveDrillBest', () => {
  it('returns false for empty drillId string', () => {
    const store = mockStore();
    expect(saveDrillBest('', 5000, store)).toBe(false);
  });

  it('returns false for non-finite completionMs (Infinity)', () => {
    const store = mockStore();
    expect(saveDrillBest('hover_hold_1', Infinity, store)).toBe(false);
  });

  it('returns false for NaN completionMs', () => {
    const store = mockStore();
    expect(saveDrillBest('hover_hold_1', NaN, store)).toBe(false);
  });

  it('returns false when completionMs is zero (not positive)', () => {
    const store = mockStore();
    expect(saveDrillBest('hover_hold_1', 0, store)).toBe(false);
  });

  it('returns false when completionMs is negative', () => {
    const store = mockStore();
    expect(saveDrillBest('hover_hold_1', -500, store)).toBe(false);
  });

  it('returns true and saves when no existing record', () => {
    const store = mockStore();
    const saved = saveDrillBest('hover_hold_1', 8000, store);
    expect(saved).toBe(true);
    const loaded = loadDrillBest('hover_hold_1', store);
    expect(loaded).not.toBeNull();
    expect(loaded.bestMs).toBe(8000);
  });

  it('saves with correct structure { bestMs, timestamp }', () => {
    const store = mockStore();
    saveDrillBest('hover_hold_1', 7500, store);
    const loaded = loadDrillBest('hover_hold_1', store);
    expect(typeof loaded.bestMs).toBe('number');
    expect(typeof loaded.timestamp).toBe('number');
    expect(loaded.bestMs).toBe(7500);
  });

  it('returns true when new time is better (lower than existing)', () => {
    const store = mockStore();
    saveDrillBest('hover_hold_1', 8000, store);  // initial record
    const improved = saveDrillBest('hover_hold_1', 6000, store);
    expect(improved).toBe(true);
    expect(loadDrillBest('hover_hold_1', store).bestMs).toBe(6000);
  });

  it('returns false when new time is worse (higher than existing)', () => {
    const store = mockStore();
    saveDrillBest('hover_hold_1', 5000, store);  // initial record
    const worse = saveDrillBest('hover_hold_1', 9000, store);
    expect(worse).toBe(false);
    // original record still in place
    expect(loadDrillBest('hover_hold_1', store).bestMs).toBe(5000);
  });

  it('returns false when new time equals existing best', () => {
    const store = mockStore();
    saveDrillBest('hover_hold_1', 5000, store);  // initial record
    const equal = saveDrillBest('hover_hold_1', 5000, store);
    expect(equal).toBe(false);
  });
});

// ---------------------------------------------------------------------------
// getDrillSequenceStatus
// ---------------------------------------------------------------------------

describe('getDrillSequenceStatus', () => {
  it('returns an array of the same length as DRILL_STAGES', () => {
    const result = getDrillSequenceStatus({ records: {} });
    expect(result.length).toBe(DRILL_STAGES.length);
  });

  it('each entry has id, title, index, status fields', () => {
    const result = getDrillSequenceStatus({ records: {} });
    for (const entry of result) {
      expect(typeof entry.id).toBe('string');
      expect(typeof entry.title).toBe('string');
      expect(typeof entry.index).toBe('number');
      expect(['completed', 'next', 'locked']).toContain(entry.status);
    }
  });

  it('first stage is "next" when no completions', () => {
    const result = getDrillSequenceStatus({ records: {} });
    expect(result[0].status).toBe('next');
  });

  it('remaining stages after first are "locked" when no completions', () => {
    const result = getDrillSequenceStatus({ records: {} });
    for (let i = 1; i < result.length; i++) {
      expect(result[i].status).toBe('locked');
    }
  });

  it('first stage becomes "completed" and second becomes "next" after first completion', () => {
    const firstId = DRILL_STAGES[0].id;
    const profile = { records: { [firstId]: { bestMs: 5000 } } };
    const result = getDrillSequenceStatus(profile);
    expect(result[0].status).toBe('completed');
    if (result.length > 1) {
      expect(result[1].status).toBe('next');
    }
  });

  it('all stages are "completed" when all have records', () => {
    const records = {};
    for (const stage of DRILL_STAGES) {
      records[stage.id] = { bestMs: 10000 };
    }
    const result = getDrillSequenceStatus({ records });
    for (const entry of result) {
      expect(entry.status).toBe('completed');
    }
  });

  it('handles missing profile gracefully (treats as empty records)', () => {
    const result = getDrillSequenceStatus(null);
    expect(result.length).toBe(DRILL_STAGES.length);
    expect(result[0].status).toBe('next');
  });

  it('handles profile without records property', () => {
    const result = getDrillSequenceStatus({});
    expect(result[0].status).toBe('next');
  });

  it('entry index matches position in DRILL_STAGES', () => {
    const result = getDrillSequenceStatus({ records: {} });
    for (let i = 0; i < result.length; i++) {
      expect(result[i].index).toBe(i);
      expect(result[i].id).toBe(DRILL_STAGES[i].id);
    }
  });

  it('stage with invalid bestMs (zero) is NOT treated as completed', () => {
    const firstId = DRILL_STAGES[0].id;
    const profile = { records: { [firstId]: { bestMs: 0 } } };
    const result = getDrillSequenceStatus(profile);
    // bestMs of 0 is not > 0, so not completed
    expect(result[0].status).toBe('next');
  });
});

// ---------------------------------------------------------------------------
// isDrillAvailable
// ---------------------------------------------------------------------------

describe('isDrillAvailable', () => {
  it('index 0 is available ("next") with empty profile', () => {
    expect(isDrillAvailable(0, { records: {} })).toBe(true);
  });

  it('returns false for a locked index', () => {
    // With no completions, all stages after 0 are locked
    if (DRILL_STAGES.length > 1) {
      expect(isDrillAvailable(1, { records: {} })).toBe(false);
    }
  });

  it('returns true for a completed index', () => {
    const firstId = DRILL_STAGES[0].id;
    const profile = { records: { [firstId]: { bestMs: 5000 } } };
    expect(isDrillAvailable(0, profile)).toBe(true);
  });

  it('returns false for an out-of-range index', () => {
    expect(isDrillAvailable(9999, { records: {} })).toBe(false);
  });

  it('second stage becomes available after first is completed', () => {
    if (DRILL_STAGES.length > 1) {
      const firstId = DRILL_STAGES[0].id;
      const profile = { records: { [firstId]: { bestMs: 5000 } } };
      expect(isDrillAvailable(1, profile)).toBe(true);
    }
  });
});
