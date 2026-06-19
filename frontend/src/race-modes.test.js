import { describe, it, expect } from 'vitest';
import {
  RaceMode,
  CountdownTimer,
  createModeConfig,
  checkRaceFinish,
  checkRaceDnf,
  formatSplitDelta,
  computeSectors,
} from './race-modes.js';
import { RaceTracker } from './race.js';

// ---------------------------------------------------------------------------
// CountdownTimer
// ---------------------------------------------------------------------------

describe('CountdownTimer', () => {
  it('starts in countdown phase at t=0 with full remaining', () => {
    const timer = new CountdownTimer(0);
    const state = timer.tick(0);
    expect(state.phase).toBe('countdown');
    expect(state.remaining).toBe(3000);
  });

  it('is still counting down at t=1500 with half remaining', () => {
    const timer = new CountdownTimer(0);
    const state = timer.tick(1500);
    expect(state.phase).toBe('countdown');
    expect(state.remaining).toBe(1500);
  });

  it('is in countdown phase at t=2999 (last ms before go)', () => {
    const timer = new CountdownTimer(0);
    const state = timer.tick(2999);
    expect(state.phase).toBe('countdown');
    expect(state.remaining).toBe(1);
  });

  it('transitions to go at exactly t=3000', () => {
    const timer = new CountdownTimer(0);
    const state = timer.tick(3000);
    expect(state.phase).toBe('go');
    expect(state.remaining).toBe(0);
  });

  it('is still in go at t=3499 (within the 500 ms window)', () => {
    const timer = new CountdownTimer(0);
    const state = timer.tick(3499);
    expect(state.phase).toBe('go');
  });

  it('transitions to racing at t=3500 (3000 + 500 ms go window)', () => {
    const timer = new CountdownTimer(0);
    const state = timer.tick(3500);
    expect(state.phase).toBe('racing');
    expect(state.remaining).toBe(0);
  });

  it('is still racing at t=3600', () => {
    const timer = new CountdownTimer(0);
    const state = timer.tick(3600);
    expect(state.phase).toBe('racing');
  });

  it('respects a non-zero startMs offset', () => {
    const timer = new CountdownTimer(5000);
    expect(timer.tick(5000).phase).toBe('countdown');
    expect(timer.tick(8000).phase).toBe('go');
    expect(timer.tick(8500).phase).toBe('racing');
  });

  it('exposes phase getter matching the last tick result', () => {
    const timer = new CountdownTimer(0);
    timer.tick(3600);
    expect(timer.phase).toBe('racing');
  });
});

// ---------------------------------------------------------------------------
// createModeConfig
// ---------------------------------------------------------------------------

describe('createModeConfig', () => {
  it('TIME_TRIAL has null laps and null gateRushTarget', () => {
    const cfg = createModeConfig(RaceMode.TIME_TRIAL);
    expect(cfg.mode).toBe(RaceMode.TIME_TRIAL);
    expect(cfg.laps).toBe(null);
    expect(cfg.gateRushTarget).toBe(null);
  });

  it('N_LAPS defaults to 3 laps', () => {
    const cfg = createModeConfig(RaceMode.N_LAPS);
    expect(cfg.mode).toBe(RaceMode.N_LAPS);
    expect(cfg.laps).toBe(3);
    expect(cfg.gateRushTarget).toBe(null);
  });

  it('N_LAPS accepts an explicit lap count', () => {
    const cfg = createModeConfig(RaceMode.N_LAPS, { laps: 5 });
    expect(cfg.laps).toBe(5);
  });

  it('N_LAPS rounds fractional lap values', () => {
    const cfg = createModeConfig(RaceMode.N_LAPS, { laps: 2.7 });
    expect(cfg.laps).toBe(3);
  });

  it('N_LAPS falls back to default when laps is 0 or negative', () => {
    expect(createModeConfig(RaceMode.N_LAPS, { laps: 0 }).laps).toBe(3);
    expect(createModeConfig(RaceMode.N_LAPS, { laps: -1 }).laps).toBe(3);
  });

  it('N_LAPS falls back to default when laps is non-finite', () => {
    expect(createModeConfig(RaceMode.N_LAPS, { laps: NaN }).laps).toBe(3);
    expect(createModeConfig(RaceMode.N_LAPS, { laps: Infinity }).laps).toBe(3);
  });

  it('GATE_RUSH sets gateRushTarget to 1 and laps to null', () => {
    const cfg = createModeConfig(RaceMode.GATE_RUSH);
    expect(cfg.mode).toBe(RaceMode.GATE_RUSH);
    expect(cfg.gateRushTarget).toBe(1);
    expect(cfg.laps).toBe(null);
  });
});

// ---------------------------------------------------------------------------
// checkRaceFinish
// ---------------------------------------------------------------------------

// Minimal RaceTracker snapshot helper.
function snap(lapCount = 0, nextGate = 0) {
  return { lapCount, nextGate };
}

describe('checkRaceFinish — TIME_TRIAL', () => {
  const cfg = createModeConfig(RaceMode.TIME_TRIAL);

  it('always returns null regardless of lap count', () => {
    expect(checkRaceFinish(snap(0), cfg)).toBe(null);
    expect(checkRaceFinish(snap(1), cfg)).toBe(null);
    expect(checkRaceFinish(snap(100), cfg)).toBe(null);
  });
});

describe('checkRaceFinish — N_LAPS', () => {
  const cfg = createModeConfig(RaceMode.N_LAPS, { laps: 3 });

  it('returns null while lapCount < target', () => {
    expect(checkRaceFinish(snap(0), cfg)).toBe(null);
    expect(checkRaceFinish(snap(2), cfg)).toBe(null);
  });

  it('returns a result object when lapCount === target', () => {
    const result = checkRaceFinish(snap(3), cfg);
    expect(result).not.toBe(null);
    expect(typeof result.reason).toBe('string');
  });

  it('returns a result object when lapCount > target (overshoot guard)', () => {
    const result = checkRaceFinish(snap(4), cfg);
    expect(result).not.toBe(null);
  });

  it('reason string contains the lap target', () => {
    const result = checkRaceFinish(snap(3), cfg);
    expect(result.reason).toContain('3');
  });

  it('a single-lap config finishes on lapCount === 1', () => {
    const singleLap = createModeConfig(RaceMode.N_LAPS, { laps: 1 });
    expect(checkRaceFinish(snap(0), singleLap)).toBe(null);
    expect(checkRaceFinish(snap(1), singleLap)).not.toBe(null);
  });
});

describe('checkRaceFinish — GATE_RUSH', () => {
  const cfg = createModeConfig(RaceMode.GATE_RUSH);

  it('returns null before any lap is complete', () => {
    expect(checkRaceFinish(snap(0, 0), cfg)).toBe(null);
    expect(checkRaceFinish(snap(0, 3), cfg)).toBe(null);
  });

  it('returns a result once a full lap is complete (lapCount >= 1)', () => {
    const result = checkRaceFinish(snap(1, 1), cfg);
    expect(result).not.toBe(null);
    expect(typeof result.reason).toBe('string');
  });

  it('reason string identifies gate rush', () => {
    const result = checkRaceFinish(snap(1, 1), cfg);
    expect(result.reason).toContain('gate rush');
  });

  // REGRESSION (P0 "can't finish ANY race"): the previous condition also
  // required `snap.nextGate === 0`, but the REAL RaceTracker rolls nextGate to
  // 1 (not 0) after a finish on any multi-gate course — so GATE_RUSH never
  // finished. Drive a real tracker through a full lap and assert the finish
  // actually fires from the snapshot main.js feeds in. This fails if the
  // nextGate===0 guard (or any condition the live tracker can't satisfy) returns.
  it('a real full lap through a multi-gate course triggers the GATE_RUSH finish', () => {
    const course = [
      { center: [0, 0, 0], yaw_rad: 0, radius_m: 3, tube_radius_m: 0.1 },
      { center: [0, 10, 0], yaw_rad: 0, radius_m: 3, tube_radius_m: 0.1 },
      { center: [0, 20, 0], yaw_rad: 0, radius_m: 3, tube_radius_m: 0.1 },
    ];
    const t = new RaceTracker(course, null);
    const fly = (g, ms) => {
      t.update([g.center[0], g.center[1] - 0.1, g.center[2]], ms - 1);
      return t.update([g.center[0], g.center[1] + 0.1, g.center[2]], ms);
    };
    fly(course[0], 100); // start lap
    expect(checkRaceFinish(t.snapshot(100), cfg)).toBe(null);
    fly(course[1], 200);
    const ev = fly(course[2], 300); // cross the finish gate
    expect(ev.lapCompleted).toBe(true);
    const snapAfter = t.snapshot(300);
    // The real tracker rearms to nextGate 1 here, NOT 0 — the bug's heart.
    expect(snapAfter.nextGate).not.toBe(0);
    expect(snapAfter.lapCount).toBe(1);
    expect(checkRaceFinish(snapAfter, cfg)).not.toBe(null);
  });
});

// ---------------------------------------------------------------------------
// formatSplitDelta
// ---------------------------------------------------------------------------

describe('formatSplitDelta', () => {
  it('formats a positive delta with a leading +', () => {
    expect(formatSplitDelta(123)).toBe('+0.123');
  });

  it('formats a negative delta with a leading -', () => {
    expect(formatSplitDelta(-456)).toBe('-0.456');
  });

  it('formats zero as ±0.000', () => {
    expect(formatSplitDelta(0)).toBe('±0.000');
  });

  it('handles large positive values', () => {
    expect(formatSplitDelta(1500)).toBe('+1.500');
  });

  it('handles large negative values', () => {
    expect(formatSplitDelta(-2345)).toBe('-2.345');
  });

  it('rounds to 3 decimal places', () => {
    // 1001 ms = 1.001 s
    expect(formatSplitDelta(1001)).toBe('+1.001');
  });

  it('returns ±0.000 for non-finite input', () => {
    expect(formatSplitDelta(NaN)).toBe('±0.000');
    expect(formatSplitDelta(Infinity)).toBe('±0.000');
  });
});

// ---------------------------------------------------------------------------
// computeSectors
// ---------------------------------------------------------------------------

describe('computeSectors', () => {
  it('computes sector times without bestSplits (deltaMs null)', () => {
    // Splits at 3000 ms and 7000 ms → sectors: 3000, 4000
    const sectors = computeSectors([3000, 7000], null);
    expect(sectors).toHaveLength(2);
    expect(sectors[0]).toEqual({ sectorMs: 3000, deltaMs: null });
    expect(sectors[1]).toEqual({ sectorMs: 4000, deltaMs: null });
  });

  it('computes sector times with an empty bestSplits array (no reference)', () => {
    const sectors = computeSectors([3000, 7000], []);
    expect(sectors[0].deltaMs).toBe(null);
    expect(sectors[1].deltaMs).toBe(null);
  });

  it('computes deltaMs relative to bestSplits sectors', () => {
    // Best: gates at 2500, 6000  → best sectors: 2500, 3500
    // Curr: gates at 3000, 7000  → curr sectors: 3000, 4000
    // deltas: +500, +500
    const sectors = computeSectors([3000, 7000], [2500, 6000]);
    expect(sectors[0]).toEqual({ sectorMs: 3000, deltaMs: 500 });
    expect(sectors[1]).toEqual({ sectorMs: 4000, deltaMs: 500 });
  });

  it('produces negative deltaMs when current sector is faster', () => {
    // Best: [3000, 7000] → best sectors: 3000, 4000
    // Curr: [2000, 5000] → curr sectors: 2000, 3000
    // deltas: -1000, -1000
    const sectors = computeSectors([2000, 5000], [3000, 7000]);
    expect(sectors[0].deltaMs).toBe(-1000);
    expect(sectors[1].deltaMs).toBe(-1000);
  });

  it('handles a single gate (only one split)', () => {
    const sectors = computeSectors([5000], [6000]);
    expect(sectors).toHaveLength(1);
    expect(sectors[0].sectorMs).toBe(5000);
    expect(sectors[0].deltaMs).toBe(-1000);
  });

  it('returns deltaMs null for gates beyond bestSplits length', () => {
    // bestSplits only covers gate 0; gate 1 has no reference.
    const sectors = computeSectors([3000, 7000], [2500]);
    expect(sectors[0].deltaMs).toBe(500);
    expect(sectors[1].deltaMs).toBe(null);
  });

  it('returns empty array for empty currentSplits', () => {
    const sectors = computeSectors([], [1000, 2000]);
    expect(sectors).toHaveLength(0);
  });

  it('sector 0 equals currentSplits[0] (time from start to first gate)', () => {
    const sectors = computeSectors([1234, 2000], null);
    expect(sectors[0].sectorMs).toBe(1234);
  });
});

// ---------------------------------------------------------------------------
// checkRaceDnf
// ---------------------------------------------------------------------------

describe('checkRaceDnf', () => {
  it('returns null when not crashed (running race)', () => {
    expect(checkRaceDnf({ running: true }, false)).toBe(null);
  });

  it('returns null when crashed but race not running (lap not started)', () => {
    expect(checkRaceDnf({ running: false }, true)).toBe(null);
  });

  it('returns { reason } when crashed and running', () => {
    const result = checkRaceDnf({ running: true }, true);
    expect(result).not.toBe(null);
    expect(typeof result.reason).toBe('string');
  });

  it('reason string contains DNF', () => {
    const result = checkRaceDnf({ running: true }, true);
    expect(result.reason).toContain('DNF');
  });

  it('reason string contains crashed', () => {
    const result = checkRaceDnf({ running: true }, true);
    expect(result.reason).toContain('crashed');
  });
});
