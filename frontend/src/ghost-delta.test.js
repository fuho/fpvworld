// ghost-delta.test.js — regression tests for the P12 live ghost-delta computation.
//
// Tests the pure `computeGhostDeltaMs` function exported from race-hud.js.
// The function takes ghost samples, the pilot's current position, and the
// pilot's current lap elapsed time, and returns a signed delta in milliseconds:
//   positive → pilot is BEHIND ghost (pilot arrived at this position LATER)
//   negative → pilot is AHEAD of ghost (pilot arrived EARLIER)
//
// This is non-trivial: the delta computation finds the closest ghost sample
// to the pilot's current position, extracts its timestamp, and computes
// pilotElapsed − ghostTimestamp. Getting the sign backwards would give pilots
// anti-feedback. These tests pin the correct sign and the correct magnitude
// across a range of inputs.
//
// NO DOM needed — computeGhostDeltaMs is a pure function. No mocks required.

import { describe, it, expect } from 'vitest';

// ---------------------------------------------------------------------------
// Minimal module stubs required by race-hud.js at import time (it imports
// from race.js, race-modes.js, status-banner.js, window-chrome.js, hud-colors.js
// at module scope even though we only use computeGhostDeltaMs).
// ---------------------------------------------------------------------------

import { vi } from 'vitest';

vi.mock('./race.js', () => ({ formatLapTime: vi.fn((ms) => String(ms)) }));
vi.mock('./race-modes.js', () => ({ formatSplitDelta: vi.fn() }));
vi.mock('./status-banner.js', () => ({ flashBanner: vi.fn() }));
vi.mock('./window-chrome.js', () => ({ registerWindow: vi.fn() }));
vi.mock('./hud-colors.js', () => ({
  getHudColors: vi.fn(() => ({
    COLOR_OK: '#00ff88', COLOR_WARN: '#ffaa00', COLOR_CRIT: '#ff3344',
    COLOR_DIM: '#88ccff', COLOR_SPLIT_FASTER: '#00ff88', COLOR_SPLIT_SLOWER: '#cc44ff',
  })),
}));

import { computeGhostDeltaMs } from './race-hud.js';

// ---------------------------------------------------------------------------
// Helper: build a minimal ghost sample array along a straight line.
// Samples are spaced 1 second apart, each 10 m apart along the Y axis.
//   t=0: position (0, 0, 1)
//   t=1: position (0, 10, 1)
//   t=2: position (0, 20, 1)
//   ...
// ---------------------------------------------------------------------------
function makeStraightLine(count = 5) {
  const samples = [];
  for (let i = 0; i < count; i++) {
    samples.push({ t: i, position: { x: 0, y: i * 10, z: 1 } });
  }
  return samples;
}

// ---------------------------------------------------------------------------
// Core sign + magnitude tests
// ---------------------------------------------------------------------------

describe('computeGhostDeltaMs — core sign convention', () => {
  it('returns null for null samples', () => {
    expect(computeGhostDeltaMs(null, { x: 0, y: 0, z: 1 }, 1)).toBeNull();
  });

  it('returns null for empty samples', () => {
    expect(computeGhostDeltaMs([], { x: 0, y: 0, z: 1 }, 1)).toBeNull();
  });

  it('returns null for a single-sample array (too short)', () => {
    expect(computeGhostDeltaMs([{ t: 0, position: { x: 0, y: 0, z: 0 } }], { x: 0, y: 0, z: 0 }, 0)).toBeNull();
  });

  it('returns null when pilotPos is null', () => {
    expect(computeGhostDeltaMs(makeStraightLine(), null, 1)).toBeNull();
  });

  it('returns null when pilotElapsedS is negative', () => {
    expect(computeGhostDeltaMs(makeStraightLine(), { x: 0, y: 0, z: 1 }, -0.5)).toBeNull();
  });

  it('returns null when pilotElapsedS is NaN', () => {
    expect(computeGhostDeltaMs(makeStraightLine(), { x: 0, y: 0, z: 1 }, NaN)).toBeNull();
  });

  it('returns null when pilotElapsedS is Infinity', () => {
    expect(computeGhostDeltaMs(makeStraightLine(), { x: 0, y: 0, z: 1 }, Infinity)).toBeNull();
  });

  it('returns null when pilotPos is missing x coordinate', () => {
    expect(computeGhostDeltaMs(makeStraightLine(), { y: 0, z: 0 }, 1)).toBeNull();
  });
});

describe('computeGhostDeltaMs — sign: BEHIND ghost → positive delta', () => {
  // Scenario: ghost ran the straight at 1 s per 10 m. Pilot is at y=10 (t=1 in
  // the ghost). But the pilot's elapsed lap time is 2 s (arrived here 1 second
  // LATER than the ghost). Delta should be +1000 ms (positive = BEHIND).
  it('returns positive delta when pilot arrives at a position later than the ghost', () => {
    const samples = makeStraightLine(5);
    const pilotPos = { x: 0, y: 10, z: 1 }; // closest ghost sample: t=1
    const pilotElapsedS = 2;                 // pilot took 2 s to get here; ghost took 1 s
    const delta = computeGhostDeltaMs(samples, pilotPos, pilotElapsedS);
    expect(delta).toBeCloseTo(1000, 0); // +1000 ms = BEHIND by 1 second
    expect(delta).toBeGreaterThan(0);   // sign: positive = BEHIND
  });

  it('returns +500 ms for a half-second deficit', () => {
    const samples = makeStraightLine(5);
    const pilotPos = { x: 0, y: 20, z: 1 }; // closest: t=2
    const pilotElapsedS = 2.5;               // pilot took 0.5 s longer
    const delta = computeGhostDeltaMs(samples, pilotPos, pilotElapsedS);
    expect(delta).toBeCloseTo(500, 0);
    expect(delta).toBeGreaterThan(0);
  });
});

describe('computeGhostDeltaMs — sign: AHEAD of ghost → negative delta', () => {
  // Pilot at y=10 (ghost was at t=1), but pilot's elapsed is only 0.5 s.
  // Pilot arrived BEFORE the ghost did. Delta = 0.5 − 1 = −0.5 s = −500 ms.
  it('returns negative delta when pilot arrives at a position earlier than the ghost', () => {
    const samples = makeStraightLine(5);
    const pilotPos = { x: 0, y: 10, z: 1 }; // closest: t=1
    const pilotElapsedS = 0.5;               // pilot took 0.5 s; ghost took 1 s
    const delta = computeGhostDeltaMs(samples, pilotPos, pilotElapsedS);
    expect(delta).toBeCloseTo(-500, 0); // −500 ms = AHEAD by 0.5 seconds
    expect(delta).toBeLessThan(0);      // sign: negative = AHEAD
  });

  it('returns −2000 ms for a two-second lead', () => {
    const samples = makeStraightLine(5);
    const pilotPos = { x: 0, y: 30, z: 1 }; // closest: t=3
    const pilotElapsedS = 1;                 // pilot only took 1 s; ghost took 3 s
    const delta = computeGhostDeltaMs(samples, pilotPos, pilotElapsedS);
    expect(delta).toBeCloseTo(-2000, 0);
    expect(delta).toBeLessThan(0);
  });
});

describe('computeGhostDeltaMs — zero delta', () => {
  it('returns 0 when pilot is exactly at the same position and time as a ghost sample', () => {
    const samples = makeStraightLine(5);
    const pilotPos = { x: 0, y: 20, z: 1 }; // closest: t=2
    const pilotElapsedS = 2;                 // same time as ghost
    const delta = computeGhostDeltaMs(samples, pilotPos, pilotElapsedS);
    expect(delta).toBeCloseTo(0, 5);
  });
});

describe('computeGhostDeltaMs — closest-sample selection', () => {
  // With positions at y=0,10,20,30,40 and pilot at y=14, the closest sample
  // is t=1 (y=10, distance 4) not t=2 (y=20, distance 6).
  it('picks the spatially closest ghost sample (not the time-closest)', () => {
    const samples = makeStraightLine(5);
    const pilotPos = { x: 0, y: 14, z: 1 }; // between t=1 (y=10) and t=2 (y=20); closer to t=1
    const pilotElapsedS = 3;                 // pilot at 3 s, ghost was at t=1 = 1 s
    const delta = computeGhostDeltaMs(samples, pilotPos, pilotElapsedS);
    // Expected: pilotElapsedS(3) − ghostT(1) = 2 s = 2000 ms
    expect(delta).toBeCloseTo(2000, 0);
  });

  it('picks t=2 sample when pilot is closer to y=20 than y=10', () => {
    const samples = makeStraightLine(5);
    const pilotPos = { x: 0, y: 16, z: 1 }; // closer to t=2 (y=20, dist=4) than t=1 (y=10, dist=6)
    const pilotElapsedS = 3;
    const delta = computeGhostDeltaMs(samples, pilotPos, pilotElapsedS);
    // Expected: 3 − 2 = 1 s = 1000 ms
    expect(delta).toBeCloseTo(1000, 0);
  });

  it('picks the last sample when pilot is past the ghost run end', () => {
    const samples = makeStraightLine(4); // t=0..3, positions y=0..30
    const pilotPos = { x: 0, y: 9999, z: 1 }; // way past the ghost run end
    const pilotElapsedS = 5;
    const delta = computeGhostDeltaMs(samples, pilotPos, pilotElapsedS);
    // Closest sample is the last one: t=3. delta = 5 − 3 = 2 s = 2000 ms
    expect(delta).toBeCloseTo(2000, 0);
    expect(delta).toBeGreaterThan(0);
  });

  it('handles 3-D distance correctly (uses all three axes)', () => {
    // Place two samples: one 20 m away in X (t=0), one 5 m away in Z (t=1).
    // Pilot is at origin. The Z sample is clearly closer (5 vs 20).
    const samples = [
      { t: 0, position: { x: 20, y: 0, z: 0 } },  // dist: 20 — FARTHER
      { t: 1, position: { x: 0,  y: 0, z: 5  } },  // dist: 5  — CLOSER
    ];
    const pilotPos = { x: 0, y: 0, z: 0 };
    const pilotElapsedS = 1.5;
    const delta = computeGhostDeltaMs(samples, pilotPos, pilotElapsedS);
    // Closest sample is t=1 (in Z direction). delta = 1.5 − 1 = 0.5 s = 500 ms
    expect(delta).toBeCloseTo(500, 0);
  });
});

describe('computeGhostDeltaMs — finish-delta consistency', () => {
  // This test verifies that the sign convention MATCHES what a finish delta
  // would report: if the pilot's lap time is longer than the ghost's, delta > 0.
  //
  // At the finish line (last ghost sample position), pilotElapsedS = lapMs/1000.
  // Ghost was there at t = ghostDuration (last sample).
  // delta = lapMs/1000 − ghostDuration → positive if pilot was slower.
  it('delta at finish position is positive when pilot lap > ghost duration', () => {
    const ghostDuration = 30; // seconds
    const samples = [
      { t: 0,            position: { x: 0,   y: 0,   z: 1 } },
      { t: ghostDuration, position: { x: 0,   y: 100, z: 1 } }, // finish
    ];
    const finishPos = { x: 0, y: 100, z: 1 };
    const pilotLapS  = 32; // pilot was 2 s slower than the ghost
    const delta = computeGhostDeltaMs(samples, finishPos, pilotLapS);
    // Expected: 32 − 30 = 2 s = 2000 ms (BEHIND, positive)
    expect(delta).toBeCloseTo(2000, 0);
    expect(delta).toBeGreaterThan(0);
  });

  it('delta at finish position is negative when pilot lap < ghost duration', () => {
    const ghostDuration = 30;
    const samples = [
      { t: 0,            position: { x: 0, y: 0,   z: 1 } },
      { t: ghostDuration, position: { x: 0, y: 100, z: 1 } },
    ];
    const finishPos = { x: 0, y: 100, z: 1 };
    const pilotLapS  = 28; // pilot was 2 s faster than the ghost
    const delta = computeGhostDeltaMs(samples, finishPos, pilotLapS);
    // Expected: 28 − 30 = −2 s = −2000 ms (AHEAD, negative)
    expect(delta).toBeCloseTo(-2000, 0);
    expect(delta).toBeLessThan(0);
  });
});
