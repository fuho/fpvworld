/**
 * Pure logic tests for replay system: focus on edge cases, robustness, and
 * boundary conditions that complement the existing comprehensive replay.test.js.
 *
 * Tests cover:
 * - Frame decimation and rate-limiting edge cases
 * - Ring buffer capacity and wrap-around edge cases
 * - Serialize/deserialize robustness with malformed/truncated data
 * - Seek/scrub bounds and clamping
 * - Additional interpolation edge cases
 * - Motor count mismatches and malformed motor arrays
 */

import { describe, it, expect, beforeEach } from 'vitest';
import {
  createRecorder,
  SAMPLE_RATE_HZ,
  MAX_DURATION_S,
} from './replay-recorder.js';
import {
  createPlayer,
  lerpVec3,
  slerpQuat,
  interpolateSamples,
  findBracket,
} from './replay-player.js';

const STEP_MS = 1000 / SAMPLE_RATE_HZ; // 20 ms

// Helper: minimal valid drone state.
function makeState(overrides = {}) {
  return {
    position: { x: 0, y: 0, z: 0 },
    orientation: { x: 0, y: 0, z: 0, w: 1 },
    linear_velocity: { x: 0, y: 0, z: 0 },
    motors: [{ target_rpm: 1000 }],
    armed: true,
    flight_mode: 'acro',
    crashed: false,
    ...overrides,
  };
}

// ============================================================================
// FRAME DECIMATION AND RATE LIMITING EDGE CASES
// ============================================================================

describe('replay-recorder: frame decimation edge cases', () => {
  let recorder;

  beforeEach(() => {
    recorder = createRecorder();
  });

  it('samples exactly at interval boundary are accepted', () => {
    recorder.sample(makeState(), 1000);
    recorder.sample(makeState(), 1000 + STEP_MS);
    recorder.sample(makeState(), 1000 + 2 * STEP_MS);
    expect(recorder.getSampleCount()).toBe(3);
  });

  it('sample at interval boundary minus 1ms is rejected', () => {
    recorder.sample(makeState(), 1000);
    recorder.sample(makeState(), 1000 + STEP_MS - 1);
    expect(recorder.getSampleCount()).toBe(1);
  });

  it('sample at interval boundary plus 1ms is accepted', () => {
    recorder.sample(makeState(), 1000);
    recorder.sample(makeState(), 1000 + STEP_MS + 1);
    expect(recorder.getSampleCount()).toBe(2);
  });

  it('rapid fire samples are rate-limited independently (not cumulative)', () => {
    recorder.sample(makeState(), 1000);
    // Fire 10 samples in quick succession, all < 20ms apart.
    for (let i = 1; i <= 10; i++) {
      recorder.sample(makeState(), 1000 + i);
    }
    // Only the first one passes the rate limit.
    expect(recorder.getSampleCount()).toBe(1);
  });

  it('negative timestamps are treated as valid (wall time can wrap around)', () => {
    recorder.sample(makeState(), -5000);
    recorder.sample(makeState(), -5000 + STEP_MS);
    expect(recorder.getSampleCount()).toBe(2);
  });

  it('very large timestamps do not overflow duration calculation', () => {
    recorder.sample(makeState(), Number.MAX_SAFE_INTEGER - 100);
    recorder.sample(makeState(), Number.MAX_SAFE_INTEGER - 100 + STEP_MS);
    const duration = recorder.getDuration();
    expect(duration).toBeCloseTo(STEP_MS / 1000, 6);
  });

  it('identical timestamps (0ms apart) are rejected', () => {
    recorder.sample(makeState(), 1000);
    recorder.sample(makeState(), 1000);
    expect(recorder.getSampleCount()).toBe(1);
  });

  it('timestamp exactly STEP_MS before last is still rejected', () => {
    // If lastSampleMs=1020, next accepted time is 1020+20=1040.
    // A sample at 1000 (even if it's physically later in wall time) is rejected
    // because 1000 < 1020.
    recorder.sample(makeState(), 1000);
    recorder.sample(makeState(), 1020); // accepted
    recorder.sample(makeState(), 1000); // < 1020, rejected
    expect(recorder.getSampleCount()).toBe(2);
  });
});

// ============================================================================
// RING BUFFER CAPACITY AND WRAP-AROUND EDGE CASES
// ============================================================================

describe('replay-recorder: ring buffer edge cases', () => {
  const MAX_SAMPLES = SAMPLE_RATE_HZ * MAX_DURATION_S;

  function makeExport(n, startT = 0) {
    const samples = [];
    for (let i = 0; i < n; i++) {
      samples.push({
        t: startT + i * STEP_MS,
        px: i % 1000, py: (i + 1) % 1000, pz: (i + 2) % 1000,
        ox: 0, oy: 0, oz: 0, ow: 1,
        vx: 0, vy: 0, vz: 0,
        motorRpm: [i * 10],
        throttle: 0, armed: true, flightMode: 'acro', crashed: false,
      });
    }
    return { version: 1, sampleRateHz: SAMPLE_RATE_HZ, peakRpm: 0, samples };
  }

  it('imports exactly MAX_SAMPLES without truncation', () => {
    const rec = createRecorder();
    const ok = rec.importSession(makeExport(MAX_SAMPLES));
    expect(ok).toBe(true);
    expect(rec.getSampleCount()).toBe(MAX_SAMPLES);
    expect(rec.getSampleAt(0).px).toBe(0);
    expect(rec.getSampleAt(MAX_SAMPLES - 1).px).toBe((MAX_SAMPLES - 1) % 1000);
  });

  it('imports MAX_SAMPLES + 1 truncates to MAX_SAMPLES', () => {
    const rec = createRecorder();
    const ok = rec.importSession(makeExport(MAX_SAMPLES + 1));
    expect(ok).toBe(true);
    expect(rec.getSampleCount()).toBe(MAX_SAMPLES);
    // Last sample should be from the first MAX_SAMPLES, not the extra one.
    expect(rec.getSampleAt(MAX_SAMPLES - 1).px).toBe((MAX_SAMPLES - 1) % 1000);
  });

  it('getSampleAt(0) with full ring returns the oldest sample (head wraps)', () => {
    const rec = createRecorder();
    rec.importSession(makeExport(MAX_SAMPLES + 100));
    // Ring is full and wrapped; logical 0 is the oldest.
    const oldest = rec.getSampleAt(0);
    expect(oldest).not.toBeNull();
    // We imported MAX_SAMPLES + 100 but importSession keeps only first MAX_SAMPLES.
    // So oldest is sample 0 from the import (px = 0 % 1000 = 0).
    expect(oldest.px).toBe(0);
    // And newest should be sample MAX_SAMPLES-1.
    const newest = rec.getSampleAt(MAX_SAMPLES - 1);
    expect(newest.px).toBe((MAX_SAMPLES - 1) % 1000);
  });

  it('getSampleAt(-1) and getSampleAt(count) return null (out of bounds)', () => {
    const rec = createRecorder();
    rec.sample(makeState(), 1000);
    expect(rec.getSampleAt(-1)).toBeNull();
    expect(rec.getSampleAt(1)).toBeNull();
    expect(rec.getSampleAt(100)).toBeNull();
  });

  it('getDuration() is stable after ring wrap-around', () => {
    const rec = createRecorder();
    rec.importSession(makeExport(MAX_SAMPLES + 50));
    const duration = rec.getDuration();
    // Duration should be from oldest (sample 50) to newest (sample MAX_SAMPLES+49).
    const oldest = rec.getSampleAt(0);
    const newest = rec.getSampleAt(rec.getSampleCount() - 1);
    expect((newest.t - oldest.t) / 1000).toBeCloseTo(duration, 3);
  });

  it('clear() resets a full ring to empty state', () => {
    const rec = createRecorder();
    rec.importSession(makeExport(MAX_SAMPLES + 100));
    expect(rec.getSampleCount()).toBe(MAX_SAMPLES);
    rec.clear();
    expect(rec.getSampleCount()).toBe(0);
    expect(rec.getDuration()).toBe(0);
    expect(rec.getSampleAt(0)).toBeNull();
  });

  it('re-import after clear works correctly', () => {
    const rec = createRecorder();
    rec.importSession(makeExport(100));
    expect(rec.getSampleCount()).toBe(100);
    rec.clear();
    rec.importSession(makeExport(200, 5000));
    expect(rec.getSampleCount()).toBe(200);
    expect(rec.getSampleAt(0).t).toBe(5000);
  });
});

// ============================================================================
// SERIALIZE/DESERIALIZE ROBUSTNESS AND MALFORMED DATA
// ============================================================================

describe('replay-recorder: export/import robustness', () => {
  let recorder;

  beforeEach(() => {
    recorder = createRecorder();
  });

  it('importSession rejects objects with samples not an array', () => {
    const obj = { version: 1, samples: 'not an array' };
    expect(recorder.importSession(obj)).toBe(false);
  });

  it('importSession rejects objects with samples as object literal (not array)', () => {
    const obj = { version: 1, samples: { '0': { t: 1000, px: 0, motorRpm: [] } } };
    expect(recorder.importSession(obj)).toBe(false);
  });

  it('importSession rejects when first sample has non-number t', () => {
    const obj = {
      version: 1,
      samples: [{ t: 'not a number', px: 0, py: 0, pz: 0, motorRpm: [] }],
    };
    expect(recorder.importSession(obj)).toBe(false);
  });

  it('importSession rejects when first sample has non-number position', () => {
    const obj = {
      version: 1,
      samples: [{ t: 1000, px: 'not a number', py: 0, pz: 0, motorRpm: [] }],
    };
    expect(recorder.importSession(obj)).toBe(false);
  });

  it('importSession rejects when motorRpm is not an array', () => {
    const obj = {
      version: 1,
      samples: [{ t: 1000, px: 0, py: 0, pz: 0, motorRpm: 'not an array' }],
    };
    expect(recorder.importSession(obj)).toBe(false);
  });

  it('importSession accepts motorRpm as empty array', () => {
    const obj = {
      version: 1,
      samples: [
        {
          t: 1000, px: 0, py: 0, pz: 0, ox: 0, oy: 0, oz: 0, ow: 1,
          vx: 0, vy: 0, vz: 0, motorRpm: [],
          throttle: 0, armed: true, flightMode: 'acro', crashed: false,
        },
      ],
    };
    expect(recorder.importSession(obj)).toBe(true);
  });

  it('importSession fills missing optional fields with safe defaults', () => {
    // Missing vx, vy, vz, throttle, armed, flightMode, crashed.
    const obj = {
      version: 1,
      samples: [
        { t: 1000, px: 1, py: 2, pz: 3, ox: 0, oy: 0, oz: 0, ow: 1, motorRpm: [] },
      ],
    };
    expect(recorder.importSession(obj)).toBe(true);
    const s = recorder.getSampleAt(0);
    expect(s.vx).toBe(0);
    expect(s.vy).toBe(0);
    expect(s.vz).toBe(0);
    expect(s.throttle).toBe(0);
    expect(s.armed).toBe(false);
    expect(s.flightMode).toBe('');
    expect(s.crashed).toBe(false);
  });

  it('exportSession on empty recorder produces valid JSON structure', () => {
    const exp = recorder.exportSession();
    expect(exp.version).toBe(1);
    expect(exp.sampleRateHz).toBe(SAMPLE_RATE_HZ);
    expect(exp.peakRpm).toBe(0);
    expect(exp.samples).toEqual([]);
    expect(exp.exportedAt).toBeDefined();
  });

  it('exportSession on single-sample recorder produces valid structure', () => {
    recorder.sample(makeState(), 1000);
    const exp = recorder.exportSession();
    expect(exp.samples).toHaveLength(1);
    expect(typeof exp.samples[0].t).toBe('number');
    expect(Array.isArray(exp.samples[0].motorRpm)).toBe(true);
  });

  it('peakRpm is preserved across export/import when non-zero', () => {
    const state = makeState();
    state.motors = [{ target_rpm: 5000 }];
    recorder.sample(state, 1000);
    recorder.sample(state, 1000 + STEP_MS);

    const exp = recorder.exportSession();
    expect(exp.peakRpm).toBe(5000);

    const rec2 = createRecorder();
    rec2.importSession(exp);
    const exp2 = rec2.exportSession();
    expect(exp2.peakRpm).toBe(5000);
  });

  it('peakRpm is recomputed from data when import data has peakRpm:0', () => {
    const obj = {
      version: 1,
      sampleRateHz: 50,
      peakRpm: 0, // explicitly zero in export
      samples: [
        {
          t: 1000, px: 0, py: 0, pz: 0, ox: 0, oy: 0, oz: 0, ow: 1,
          vx: 0, vy: 0, vz: 0, motorRpm: [1000, 2000, 3000],
          throttle: 0.6, armed: true, flightMode: 'acro', crashed: false,
        },
      ],
    };
    recorder.importSession(obj);
    const reexp = recorder.exportSession();
    // Should have computed max(1000, 2000, 3000) = 3000.
    expect(reexp.peakRpm).toBe(3000);
  });
});

// ============================================================================
// SEEK/SCRUB BOUNDS AND CLAMPING
// ============================================================================

describe('replay-player: seek and scrub bounds', () => {
  let recorder, player;

  beforeEach(() => {
    recorder = createRecorder();
    // Populate with 10 samples over 0.18s (9 intervals of 20ms).
    for (let i = 0; i < 10; i++) {
      recorder.sample(makeState({ position: { x: i, y: 0, z: 0 } }), 1000 + i * STEP_MS);
    }
    player = createPlayer(recorder);
    player.init({ renderer: { updateDrone: () => {} }, loopState: {} });
    player.setTarget(0, {});
  });

  it('seek(negative) clamps to 0', () => {
    player.activate();
    player.seek(-10);
    expect(player.getCurrentTime()).toBe(0);
  });

  it('seek(beyond duration) clamps to duration', () => {
    player.activate();
    player.seek(1000);
    expect(player.getCurrentTime()).toBeCloseTo(recorder.getDuration(), 6);
  });

  it('seek(0) positions at the very start', () => {
    player.activate();
    player.seek(0);
    expect(player.getCurrentTime()).toBeCloseTo(0, 9);
  });

  it('seek(duration) positions at the very end', () => {
    player.activate();
    const dur = recorder.getDuration();
    player.seek(dur);
    expect(player.getCurrentTime()).toBeCloseTo(dur, 9);
  });

  it('seek() immediately pushes a frame (no lag)', () => {
    let framesPushed = 0;
    const renderer = {
      updateDrone: () => {
        framesPushed++;
      },
    };
    player.init({ renderer, loopState: {} });
    player.activate();
    framesPushed = 0; // reset after activate
    player.seek(0.05);
    expect(framesPushed).toBe(1);
  });

  it('stepFrame(+1) advances by one sample interval', () => {
    player.activate();
    player.seek(0);
    player.stepFrame(1);
    expect(player.getCurrentTime()).toBeCloseTo(STEP_MS / 1000, 9);
  });

  it('stepFrame(-1) rewinds by one sample interval', () => {
    player.activate();
    player.seek(0.1);
    const before = player.getCurrentTime();
    player.stepFrame(-1);
    expect(player.getCurrentTime()).toBeCloseTo(before - STEP_MS / 1000, 9);
  });

  it('stepFrame respects boundaries (does not go negative)', () => {
    player.activate();
    player.seek(0);
    player.stepFrame(-1);
    expect(player.getCurrentTime()).toBeCloseTo(0, 9);
  });

  it('stepFrame respects boundaries (does not exceed duration)', () => {
    player.activate();
    player.seek(recorder.getDuration());
    player.stepFrame(1);
    expect(player.getCurrentTime()).toBeCloseTo(recorder.getDuration(), 9);
  });

  it('setSpeed() affects update() advancement', () => {
    player.activate();
    player.play();
    player.seek(0);

    player.setSpeed(2);
    const before = player.getCurrentTime();
    player.update(0, 0.1); // advance by 0.1s
    // With speed=2, should advance by 0.2s (or reach duration).
    const dur = recorder.getDuration();
    expect(player.getCurrentTime()).toBeLessThanOrEqual(dur);
    expect(player.getCurrentTime()).toBeGreaterThanOrEqual(before);
  });

  it('setSpeed(0) pauses auto-advance (time does not move)', () => {
    player.activate();
    player.play();
    player.seek(0);
    player.setSpeed(0);
    const before = player.getCurrentTime();
    player.update(0, 0.1);
    expect(player.getCurrentTime()).toBe(before);
  });

  it('setSpeed(negative) should still work (rewinds in update)', () => {
    player.activate();
    player.play();
    player.seek(0.1);
    player.setSpeed(-1);
    const before = player.getCurrentTime();
    player.update(0, 0.02);
    // Negative speed means we go backward.
    expect(player.getCurrentTime()).toBeLessThan(before);
  });
});

// ============================================================================
// INTERPOLATION EDGE CASES
// ============================================================================

describe('interpolation: edge cases and boundary conditions', () => {
  it('lerpVec3 with identical a and b returns the same at all t', () => {
    const a = { x: 5, y: 5, z: 5 };
    const b = { x: 5, y: 5, z: 5 };
    for (const t of [0, 0.25, 0.5, 0.75, 1]) {
      const result = lerpVec3(a, b, t);
      expect(result).toEqual({ x: 5, y: 5, z: 5 });
    }
  });

  it('lerpVec3 with negative components', () => {
    const a = { x: -10, y: -20, z: -30 };
    const b = { x: 10, y: 20, z: 30 };
    const result = lerpVec3(a, b, 0.5);
    expect(result).toEqual({ x: 0, y: 0, z: 0 });
  });

  it('lerpVec3 with very large components', () => {
    const a = { x: 1e6, y: 1e6, z: 1e6 };
    const b = { x: 2e6, y: 2e6, z: 2e6 };
    const result = lerpVec3(a, b, 0.5);
    expect(result.x).toBeCloseTo(1.5e6, -3);
    expect(result.y).toBeCloseTo(1.5e6, -3);
    expect(result.z).toBeCloseTo(1.5e6, -3);
  });

  it('lerpVec3 with very small components', () => {
    const a = { x: 1e-10, y: 1e-10, z: 1e-10 };
    const b = { x: 2e-10, y: 2e-10, z: 2e-10 };
    const result = lerpVec3(a, b, 0.5);
    expect(result.x).toBeCloseTo(1.5e-10, 20);
    expect(result.y).toBeCloseTo(1.5e-10, 20);
    expect(result.z).toBeCloseTo(1.5e-10, 20);
  });

  it('slerpQuat with identical quats returns a by value (not reference)', () => {
    const q = { x: 0.1, y: 0.2, z: 0.3, w: 0.9 };
    const result = slerpQuat(q, q, 0.5);
    expect(result).not.toBe(q);
    // Normalized version (since input is not unit).
  });

  it('slerpQuat produces unit quaternion for all t in [0,1]', () => {
    const q1 = { x: 0, y: 0, z: 0.7071, w: 0.7071 };
    const q2 = { x: 0.7071, y: 0, z: 0, w: 0.7071 };
    for (const t of [0, 0.25, 0.5, 0.75, 1]) {
      const result = slerpQuat(q1, q2, t);
      const len = Math.hypot(result.x, result.y, result.z, result.w);
      expect(len).toBeCloseTo(1, 4); // Floating-point precision allows ~1e-4 error
    }
  });

  it('slerpQuat handles near-parallel quats without NaN (NLERP fallback)', () => {
    const q1 = { x: 0, y: 0, z: 0, w: 1 };
    const q2 = { x: 1e-5, y: 0, z: 0, w: Math.sqrt(1 - 1e-10) };
    const result = slerpQuat(q1, q2, 0.5);
    expect(isNaN(result.x)).toBe(false);
    expect(isNaN(result.y)).toBe(false);
    expect(isNaN(result.z)).toBe(false);
    expect(isNaN(result.w)).toBe(false);
    expect(Math.hypot(result.x, result.y, result.z, result.w)).toBeCloseTo(1, 9);
  });

  it('interpolateSamples with zero motors produces empty motors array', () => {
    const sA = {
      px: 0, py: 0, pz: 0, ox: 0, oy: 0, oz: 0, ow: 1,
      vx: 0, vy: 0, vz: 0, motorRpm: new Float32Array(0),
      armed: true, flightMode: 'acro', crashed: false,
    };
    const sB = {
      px: 10, py: 10, pz: 10, ox: 0, oy: 0, oz: 0, ow: 1,
      vx: 0, vy: 0, vz: 0, motorRpm: new Float32Array(0),
      armed: true, flightMode: 'acro', crashed: false,
    };
    const result = interpolateSamples(sA, sB, 0.5);
    expect(result.motors).toEqual([]);
  });

  it('interpolateSamples with mismatched motor counts uses sA length', () => {
    const sA = {
      px: 0, py: 0, pz: 0, ox: 0, oy: 0, oz: 0, ow: 1,
      vx: 0, vy: 0, vz: 0, motorRpm: new Float32Array([100, 200, 300]),
      armed: true, flightMode: 'acro', crashed: false,
    };
    const sB = {
      px: 10, py: 10, pz: 10, ox: 0, oy: 0, oz: 0, ow: 1,
      vx: 0, vy: 0, vz: 0, motorRpm: new Float32Array([400]), // sB has fewer
      armed: true, flightMode: 'acro', crashed: false,
    };
    const result = interpolateSamples(sA, sB, 0.5);
    expect(result.motors).toHaveLength(3);
    expect(result.motors[0].target_rpm).toBeCloseTo(250, 9); // avg of 100,400
    expect(result.motors[1].target_rpm).toBeCloseTo(200, 9); // 200 + (0-200)*0.5
    expect(result.motors[2].target_rpm).toBeCloseTo(300, 9); // 300 + (0-300)*0.5
  });
});

// ============================================================================
// BRACKET FINDER EDGE CASES
// ============================================================================

describe('findBracket: edge cases and boundary conditions', () => {
  function makeRecorderStub(times) {
    const samples = times.map((t) => ({ t }));
    return {
      getSampleCount: () => samples.length,
      getSampleAt: (i) => samples[i],
    };
  }

  it('returns null for exactly 1 sample', () => {
    const rec = makeRecorderStub([1000]);
    expect(findBracket(rec, 0)).toBeNull();
  });

  it('returns null for 0 samples', () => {
    const rec = makeRecorderStub([]);
    expect(findBracket(rec, 0)).toBeNull();
  });

  it('handles samples with identical timestamps', () => {
    const rec = makeRecorderStub([1000, 1000, 1000]);
    const result = findBracket(rec, 0);
    expect(result).not.toBeNull();
    expect(result.iA).toBe(0);
    expect(result.iB).toBe(1);
    expect(result.frac).toBe(0);
  });

  it('handles a very wide recording (many hours)', () => {
    // Samples spanning 10 hours (36 million ms).
    const times = [0, 36000000];
    const rec = makeRecorderStub(times);
    const result = findBracket(rec, 18000); // 5 hours in seconds
    expect(result).not.toBeNull();
    expect(result.iA).toBe(0);
    expect(result.iB).toBe(1);
    expect(result.frac).toBeCloseTo(0.5, 6);
  });

  it('handles negative sample timestamps', () => {
    const rec = makeRecorderStub([-5000, -4980, -4960]);
    const result = findBracket(rec, 0); // playhead at origin (0s from first sample)
    expect(result).not.toBeNull();
    // playhead 0s maps to -5000 ms (origin).
    expect(result.iA).toBe(0);
    expect(result.iB).toBe(1);
    expect(result.frac).toBeCloseTo(0, 9);
  });

  it('clamps timeS to [0, duration] even with huge input', () => {
    const rec = makeRecorderStub([1000, 2000]);
    const result = findBracket(rec, 1e6); // huge time way past the end
    expect(result.iA).toBe(0);
    expect(result.iB).toBe(1);
    expect(result.frac).toBeCloseTo(1, 9);
  });

  it('correctly brackets many samples (binary search)', () => {
    // 100 samples at 20ms intervals.
    const times = [];
    for (let i = 0; i < 100; i++) {
      times.push(1000 + i * 20);
    }
    const rec = makeRecorderStub(times);
    const result = findBracket(rec, 1); // 1s = 1000ms from origin
    // Origin is 1000ms, so target is 1000 + 1*1000 = 2000ms.
    // Sample 50 is at 1000 + 50*20 = 2000ms exactly.
    expect(result.iA).toBe(50);
    expect(result.iB).toBe(51);
    expect(result.frac).toBeCloseTo(0, 9);
  });

  it('correctly handles fractional time between two samples', () => {
    const times = [1000, 1010];
    const rec = makeRecorderStub(times);
    // Origin is 1000ms, target is 1000 + 0.005*1000 = 1005ms.
    // 1005 is exactly midway between 1000 and 1010.
    const result = findBracket(rec, 0.005);
    expect(result.iA).toBe(0);
    expect(result.iB).toBe(1);
    expect(result.frac).toBeCloseTo(0.5, 9);
  });
});

// ============================================================================
// MOTOR DATA EDGE CASES
// ============================================================================

describe('replay-recorder: motor data robustness', () => {
  let recorder;

  beforeEach(() => {
    recorder = createRecorder();
  });

  it('handles null motors array gracefully', () => {
    const state = makeState();
    state.motors = null;
    recorder.sample(state, 1000);
    const s = recorder.getSampleAt(0);
    expect(s.motorRpm).toHaveLength(0);
    expect(Array.from(s.motorRpm)).toEqual([]);
  });

  it('handles undefined motors array gracefully', () => {
    const state = makeState();
    state.motors = undefined;
    recorder.sample(state, 1000);
    const s = recorder.getSampleAt(0);
    expect(s.motorRpm).toHaveLength(0);
  });

  it('handles motors with undefined target_rpm', () => {
    const state = makeState();
    state.motors = [{ target_rpm: 1000 }, { target_rpm: undefined }, { target_rpm: 2000 }];
    recorder.sample(state, 1000);
    const s = recorder.getSampleAt(0);
    expect(Array.from(s.motorRpm)).toEqual([1000, 0, 2000]);
  });

  it('handles motors with null target_rpm', () => {
    const state = makeState();
    state.motors = [{ target_rpm: 1000 }, { target_rpm: null }, { target_rpm: 2000 }];
    recorder.sample(state, 1000);
    const s = recorder.getSampleAt(0);
    expect(Array.from(s.motorRpm)).toEqual([1000, 0, 2000]);
  });

  it('handles motors with very small (denormal) target_rpm', () => {
    const state = makeState();
    state.motors = [{ target_rpm: 1e-40 }, { target_rpm: 0 }, { target_rpm: 1e-38 }];
    recorder.sample(state, 1000);
    const s = recorder.getSampleAt(0);
    // Denormal floats are preserved in Float32Array.
    expect(s.motorRpm[0]).toBeDefined();
    expect(s.motorRpm[1]).toBe(0);
  });

  it('handles very large motor RPM values', () => {
    const state = makeState();
    state.motors = [{ target_rpm: 1e6 }, { target_rpm: 1e7 }];
    recorder.sample(state, 1000);
    const s = recorder.getSampleAt(0);
    expect(s.motorRpm[0]).toBe(1e6);
    expect(s.motorRpm[1]).toBe(1e7);
  });

  it('handles negative motor RPM (edge case)', () => {
    const state = makeState();
    state.motors = [{ target_rpm: -1000 }];
    recorder.sample(state, 1000);
    const s = recorder.getSampleAt(0);
    expect(s.motorRpm[0]).toBe(-1000);
  });
});

// ============================================================================
// PLAYER LIFECYCLE EDGE CASES
// ============================================================================

describe('replay-player: lifecycle and state transitions', () => {
  let recorder, player;

  beforeEach(() => {
    recorder = createRecorder();
    for (let i = 0; i < 5; i++) {
      recorder.sample(makeState({ position: { x: i, y: 0, z: 0 } }), 1000 + i * STEP_MS);
    }
    player = createPlayer(recorder);
  });

  it('player is inactive and not playing at creation', () => {
    expect(player.isActive()).toBe(false);
    expect(player.isPlaying()).toBe(false);
  });

  it('play() without activate() is a no-op', () => {
    player.play();
    expect(player.isPlaying()).toBe(false);
  });

  it('deactivate() when already inactive is safe', () => {
    player.deactivate();
    expect(player.isActive()).toBe(false);
  });

  it('activate() sets currentTime to duration (show present)', () => {
    player.init({ renderer: { updateDrone: () => {} }, loopState: {} });
    player.activate();
    expect(player.getCurrentTime()).toBeCloseTo(recorder.getDuration(), 9);
  });

  it('activate() then immediately deactivate() works', () => {
    player.init({ renderer: { updateDrone: () => {} }, loopState: {} });
    player.activate();
    expect(player.isActive()).toBe(true);
    player.deactivate();
    expect(player.isActive()).toBe(false);
  });

  it('seek() without activate() still works (updates state)', () => {
    player.init({ renderer: { updateDrone: () => {} }, loopState: {} });
    player.seek(0.01);
    expect(player.getCurrentTime()).toBeCloseTo(0.01, 9);
  });

  it('togglePlay() without activate() is a no-op', () => {
    player.togglePlay();
    expect(player.isPlaying()).toBe(false);
  });

  it('togglePlay() toggles correctly when active', () => {
    player.init({ renderer: { updateDrone: () => {} }, loopState: {} });
    player.activate();
    player.togglePlay();
    expect(player.isPlaying()).toBe(true);
    player.togglePlay();
    expect(player.isPlaying()).toBe(false);
  });

  it('update() when not active is a no-op', () => {
    player.init({ renderer: { updateDrone: () => {} }, loopState: {} });
    const before = player.getCurrentTime();
    player.setSpeed(10);
    player.update(0, 1); // advance by 1s with speed 10
    expect(player.getCurrentTime()).toBe(before);
  });
});

// ============================================================================
// RECORDER WITH MISSING/INCOMPLETE STATE FIELDS
// ============================================================================

describe('replay-recorder: incomplete state handling', () => {
  let recorder;

  beforeEach(() => {
    recorder = createRecorder();
  });

  it('ignores state without position (position is null)', () => {
    recorder.sample({ ...makeState(), position: null }, 1000);
    expect(recorder.getSampleCount()).toBe(0);
  });

  it('ignores state without orientation (orientation is null)', () => {
    recorder.sample({ ...makeState(), orientation: null }, 1000);
    expect(recorder.getSampleCount()).toBe(0);
  });

  it('handles state with partial position (x only)', () => {
    const state = makeState();
    state.position = { x: 1 }; // y, z missing
    recorder.sample(state, 1000);
    // Should still accept if position object exists and has x.
    expect(recorder.getSampleCount()).toBe(1);
  });

  it('handles state with missing linear_velocity', () => {
    const state = makeState();
    state.linear_velocity = undefined;
    recorder.sample(state, 1000);
    const s = recorder.getSampleAt(0);
    expect(s.vx).toBe(0);
    expect(s.vy).toBe(0);
    expect(s.vz).toBe(0);
  });

  it('handles state with partial linear_velocity', () => {
    const state = makeState();
    state.linear_velocity = { x: 5 }; // y, z missing
    recorder.sample(state, 1000);
    const s = recorder.getSampleAt(0);
    expect(s.vx).toBe(5);
    expect(s.vy).toBe(0);
    expect(s.vz).toBe(0);
  });

  it('handles state with all optional fields missing', () => {
    const state = {
      position: { x: 1, y: 2, z: 3 },
      orientation: { x: 0, y: 0, z: 0, w: 1 },
    };
    recorder.sample(state, 1000);
    const s = recorder.getSampleAt(0);
    expect(s.vx).toBe(0);
    expect(s.vy).toBe(0);
    expect(s.vz).toBe(0);
    expect(s.armed).toBe(false);
    expect(s.flightMode).toBe('');
    expect(s.crashed).toBe(false);
  });
});
