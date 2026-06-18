// Tests for perf-meter.js — the rolling per-second performance counter.
//
// Why these tests matter:
//   - The auto-quality system reads `perf.renderFps` to decide when to
//     downgrade render quality. A stale or incorrectly accumulated FPS value
//     leads to either unnecessary quality drops or failure to recover.
//   - simLoadPct is derived from wall time, not step count; the wrong formula
//     (e.g. forgetting to divide by the window duration) gives nonsensical
//     percentages (>100 % at light load, 0 % at heavy load).
//   - The window accumulation must reset correctly after rollover so counts
//     from the previous window don't bleed into the next measurement.

import { describe, it, expect, beforeEach } from 'vitest';
import { vi } from 'vitest';

// getRcUpdateHz is the only external dependency; mock it so perf-meter is
// fully self-contained and the test controls the returned Hz value.
vi.mock('./input.js', () => ({
  getRcUpdateHz: vi.fn(() => 250),
}));

import { recordFrame, getPerf } from './perf-meter.js';

// The perf object is mutated in place; between tests we reset the module's
// window by feeding a "flush" frame that starts a fresh 1-second window well
// after t=0. We use a large initial timestamp to avoid the very first window
// (which starts at t=0) from overlapping with later calls.
const BASE = 10_000; // ms — far enough from 0 that the initial window has closed

// Helper: flush the module state into a known position.
// Feeds one frame at `now`, which closes any in-progress window and starts a
// new accumulation window anchored at `now`.
function flushAt(now) {
  recordFrame(now, 0, 0);
}

describe('getPerf — initial state', () => {
  it('returns an object with the expected keys', () => {
    const p = getPerf();
    expect(p).toHaveProperty('renderFps');
    expect(p).toHaveProperty('simStepsPerSec');
    expect(p).toHaveProperty('simLoadPct');
    expect(p).toHaveProperty('rcUpdateHz');
  });
});

describe('recordFrame — FPS accumulation over exactly one window', () => {
  it('counts frames per second correctly', () => {
    // Start a fresh window by opening it exactly at BASE.
    flushAt(BASE);

    // Simulate 60 frames spread over the next second.
    // Feed them slightly within the window so no premature flush.
    const n = 60;
    for (let i = 1; i <= n; i++) {
      recordFrame(BASE + i * (999 / n), 0, 0);
    }

    // Trigger the rollover: advance past BASE + 1000.
    recordFrame(BASE + 1001, 0, 0);

    // The window that just closed spanned ≈1000 ms and held n frames.
    // renderFps should be ≈60; allow ±2 fps for non-integer window durations.
    expect(getPerf().renderFps).toBeGreaterThan(58);
    expect(getPerf().renderFps).toBeLessThan(62);
  });
});

describe('recordFrame — sim steps per second', () => {
  it('sums stepsThisFrame and divides by the window duration', () => {
    flushAt(BASE + 5000);

    // 8000 sim steps spread over just under one second.
    const totalSteps = 8000;
    const n = 10;
    for (let i = 1; i <= n; i++) {
      recordFrame(BASE + 5000 + i * (999 / n), totalSteps / n, 0);
    }
    recordFrame(BASE + 6001, 0, 0); // trigger rollover

    // Within 1% of 8000 (floating-point window duration is ≈999 ms, not 1000 ms).
    expect(getPerf().simStepsPerSec).toBeGreaterThan(7900);
    expect(getPerf().simStepsPerSec).toBeLessThan(8100);
  });
});

describe('recordFrame — simLoadPct', () => {
  it('is 0 when sim takes no time', () => {
    flushAt(BASE + 10000);
    for (let i = 1; i <= 10; i++) {
      recordFrame(BASE + 10000 + i * 99, 1, 0); // 0 ms sim time
    }
    recordFrame(BASE + 11001, 0, 0);
    expect(getPerf().simLoadPct).toBeCloseTo(0, 5);
  });

  it('is ~50 % when sim consumes half the wall time', () => {
    flushAt(BASE + 20000);
    // 10 frames, each with 50 ms of sim work, spread over 1000 ms.
    // total simTimeMs = 500 ms, window ≈ 1000 ms → 50 %.
    for (let i = 1; i <= 10; i++) {
      recordFrame(BASE + 20000 + i * 100, 0, 50);
    }
    recordFrame(BASE + 21001, 0, 0);
    expect(getPerf().simLoadPct).toBeCloseTo(50, 0);
  });
});

describe('recordFrame — rcUpdateHz comes from input module', () => {
  it('copies the mocked RC update rate into the perf snapshot', async () => {
    const { getRcUpdateHz } = await import('./input.js');
    getRcUpdateHz.mockReturnValue(500);

    flushAt(BASE + 30000);
    recordFrame(BASE + 30000 + 100, 1, 1);
    recordFrame(BASE + 31001, 0, 0);

    expect(getPerf().rcUpdateHz).toBe(500);
  });
});

describe('recordFrame — window resets accumulator', () => {
  it('previous window counts do not bleed into the next measurement', () => {
    flushAt(BASE + 40000);

    // Window 1: 120 frames.
    for (let i = 1; i <= 120; i++) {
      recordFrame(BASE + 40000 + i * (999 / 120), 0, 0);
    }
    recordFrame(BASE + 41001, 0, 0); // flush window 1 → fps ≈ 120

    // Window 2: only 30 frames.
    for (let i = 1; i <= 30; i++) {
      recordFrame(BASE + 41001 + i * (999 / 30), 0, 0);
    }
    recordFrame(BASE + 42002, 0, 0); // flush window 2 → fps ≈ 30

    // FPS must reflect window 2 only — not an average of 120 + 30.
    // Tolerance: ±2 fps (window durations are slightly non-integer in ms).
    expect(getPerf().renderFps).toBeGreaterThan(28);
    expect(getPerf().renderFps).toBeLessThan(32);
  });
});
