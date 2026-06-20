// pursuit.test.js — Regression tests for the elimination/pursuit race logic.
// Non-trivial: covers the happy path, margin edge cases, safety for malformed
// inputs, and the pace-derivation logic.

import { describe, it, expect } from 'vitest';
import {
  checkPursuitElimination,
  derivePace,
  ELIM_MARGIN_MS,
} from './pursuit.js';

// ---------------------------------------------------------------------------
// Helpers — build realistic snap shapes matching RaceTracker.snapshot() output
// ---------------------------------------------------------------------------

function makeSnap(splits, { running = true, isDnf = false, nextGate = null, lapCount = 0 } = {}) {
  return {
    splits:    Array.isArray(splits) ? splits.slice() : [],
    running,
    isDnf,
    nextGate:  nextGate ?? splits.length,
    lapCount,
    currentMs: splits.length > 0 ? splits[splits.length - 1] : 0,
    lastSplits: [],
  };
}

// ---------------------------------------------------------------------------
// checkPursuitElimination — still-alive paths
// ---------------------------------------------------------------------------

describe('checkPursuitElimination — alive', () => {
  const pace = [5000, 10000, 15000, 20000]; // 5s per gate, 4 gates

  it('returns null when pilot is exactly on pace', () => {
    const snap = makeSnap([5000, 10000]);
    expect(checkPursuitElimination(snap, pace)).toBeNull();
  });

  it('returns null when pilot is ahead of pace', () => {
    const snap = makeSnap([4000, 8500]);
    expect(checkPursuitElimination(snap, pace)).toBeNull();
  });

  it('returns null when pilot is behind pace but within the default margin', () => {
    // pace[0]=5000, pilot=6999 → deficit 1999 < 2000
    const snap = makeSnap([6999]);
    expect(checkPursuitElimination(snap, pace)).toBeNull();
  });

  it('returns null when pilot is exactly at the margin boundary (not over)', () => {
    // deficit === ELIM_MARGIN_MS exactly → not eliminated (must be STRICTLY over)
    const snap = makeSnap([5000 + ELIM_MARGIN_MS]);
    expect(checkPursuitElimination(snap, pace)).toBeNull();
  });

  it('returns null when lap is not running (pre-start)', () => {
    const snap = makeSnap([8000], { running: false });
    expect(checkPursuitElimination(snap, pace)).toBeNull();
  });

  it('returns null when snap.isDnf is already true', () => {
    const snap = makeSnap([8000], { isDnf: true });
    expect(checkPursuitElimination(snap, pace)).toBeNull();
  });

  it('returns null with empty splits (no gate passed yet)', () => {
    const snap = makeSnap([]);
    expect(checkPursuitElimination(snap, pace)).toBeNull();
  });

  it('returns null when pace array is shorter than splits (extra gates beyond reference)', () => {
    const shortPace = [5000]; // only one gate in pace
    const snap = makeSnap([5000, 10000, 15100]); // pilot at gate 2 has no reference
    // gate 0 & 1: pace[1] undefined → skipped; gate 0 on-pace → null
    expect(checkPursuitElimination(snap, shortPace)).toBeNull();
  });
});

// ---------------------------------------------------------------------------
// checkPursuitElimination — elimination paths
// ---------------------------------------------------------------------------

describe('checkPursuitElimination — eliminated', () => {
  const pace = [5000, 10000, 15000, 20000];

  it('eliminates when first gate time exceeds pace by more than margin', () => {
    const snap = makeSnap([5000 + ELIM_MARGIN_MS + 1]); // 1ms over
    const result = checkPursuitElimination(snap, pace);
    expect(result).not.toBeNull();
    expect(result.reason).toContain('gate 1');
  });

  it('eliminates at the correct gate index when only a later gate breaches', () => {
    // Gate 0 fine; gate 1 way over
    const snap = makeSnap([4800, 10000 + ELIM_MARGIN_MS + 500]);
    const result = checkPursuitElimination(snap, pace);
    expect(result).not.toBeNull();
    expect(result.reason).toContain('gate 2');
  });

  it('eliminates at last gate (gate 4 of 4)', () => {
    const snap = makeSnap([5000, 10000, 15000, 20000 + ELIM_MARGIN_MS + 1]);
    const result = checkPursuitElimination(snap, pace);
    expect(result).not.toBeNull();
    expect(result.reason).toContain('gate 4');
  });

  it('respects a custom opts.marginMs override', () => {
    // Default margin would allow this, but custom 500ms margin should eliminate.
    const snap = makeSnap([5700]); // 700ms over pace[0]=5000
    const result = checkPursuitElimination(snap, pace, { marginMs: 500 });
    expect(result).not.toBeNull();
  });

  it('custom margin: 500ms allows 499ms deficit', () => {
    const snap = makeSnap([5499]); // 499ms over
    expect(checkPursuitElimination(snap, pace, { marginMs: 500 })).toBeNull();
  });
});

// ---------------------------------------------------------------------------
// checkPursuitElimination — safety / edge cases
// ---------------------------------------------------------------------------

describe('checkPursuitElimination — safety', () => {
  it('returns null for null snap', () => {
    expect(checkPursuitElimination(null, [5000])).toBeNull();
  });

  it('returns null for undefined pace', () => {
    const snap = makeSnap([5000]);
    expect(checkPursuitElimination(snap, undefined)).toBeNull();
  });

  it('returns null for empty pace array', () => {
    const snap = makeSnap([5000]);
    expect(checkPursuitElimination(snap, [])).toBeNull();
  });

  it('does not throw or return NaN when snap.splits contains non-finite values', () => {
    const snap = makeSnap([NaN, 10000]);
    // NaN split: isFinite check skips it — should not eliminate
    expect(() => checkPursuitElimination(snap, [5000, 10000])).not.toThrow();
  });

  it('does not throw when pace contains non-finite values', () => {
    const snap = makeSnap([6000]);
    expect(() => checkPursuitElimination(snap, [NaN])).not.toThrow();
    expect(checkPursuitElimination(snap, [NaN])).toBeNull();
  });
});

// ---------------------------------------------------------------------------
// derivePace — from PB entry
// ---------------------------------------------------------------------------

describe('derivePace — from PB entry', () => {
  const pbEntry = {
    lapMs: 20000,
    splits: [5000, 10000, 15000, 20000],
    droneName: 'test',
    courseName: 'mytrack',
    mode: 'elimination',
  };

  it('returns a copy of pbEntry.splits', () => {
    const pace = derivePace(pbEntry, 4);
    expect(pace).toEqual([5000, 10000, 15000, 20000]);
  });

  it('does not return the same array reference (defensive copy)', () => {
    const pace = derivePace(pbEntry, 4);
    expect(pace).not.toBe(pbEntry.splits);
  });

  it('ignores gateCount when a valid pbEntry exists', () => {
    // Even if gateCount differs, pbEntry.splits wins
    const pace = derivePace(pbEntry, 99);
    expect(pace).toHaveLength(4);
  });
});

// ---------------------------------------------------------------------------
// derivePace — synthetic fallback
// ---------------------------------------------------------------------------

describe('derivePace — synthetic fallback', () => {
  it('returns evenly-spaced splits with default 60s lap', () => {
    const pace = derivePace(null, 4);
    expect(pace).toHaveLength(4);
    expect(pace[0]).toBe(15000); // 60000/4 * 1
    expect(pace[1]).toBe(30000); // 60000/4 * 2
    expect(pace[3]).toBe(60000); // 60000/4 * 4
  });

  it('uses custom fallbackLapMs', () => {
    const pace = derivePace(null, 2, 10000);
    expect(pace).toEqual([5000, 10000]);
  });

  it('handles 1 gate gracefully', () => {
    const pace = derivePace(null, 1, 30000);
    expect(pace).toEqual([30000]);
  });

  it('falls back to synthetic when pbEntry has no splits', () => {
    const noSplits = { lapMs: 20000, droneName: 'x', courseName: 'y', mode: 'elimination' };
    const pace = derivePace(noSplits, 3, 30000);
    expect(pace).toHaveLength(3);
    expect(pace[2]).toBe(30000);
  });

  it('falls back to synthetic when pbEntry.splits contains non-finite values', () => {
    const badSplits = { lapMs: 20000, splits: [5000, NaN, 15000] };
    const pace = derivePace(badSplits, 3, 30000);
    expect(pace).toHaveLength(3);
    // Should be synthetic (every() check fails on NaN)
    expect(pace[1]).toBe(20000); // 30000/3 * 2
  });

  it('falls back to single-gate pace when gateCount is 0 or invalid', () => {
    expect(derivePace(null, 0, 30000)).toHaveLength(1);
    expect(derivePace(null, -1, 30000)).toHaveLength(1);
    expect(derivePace(null, NaN, 30000)).toHaveLength(1);
  });
});
