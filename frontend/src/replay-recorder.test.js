import { describe, it, expect } from 'vitest';
import {
  createRecorder,
  SAMPLE_RATE_HZ,
  MAX_DURATION_S,
} from './replay-recorder.js';

// Sample interval the recorder rate-limits to (20 ms at 50 Hz). Stepping nowMs
// by this much per call guarantees each sample() is accepted.
const STEP_MS = 1000 / SAMPLE_RATE_HZ;

// Minimal valid drone state. orientation is the identity quat; one motor.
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

describe('createRecorder — capture and rate limiting', () => {
  it('starts empty: zero samples and zero duration', () => {
    const rec = createRecorder();
    expect(rec.getSampleCount()).toBe(0);
    expect(rec.getDuration()).toBe(0);
    expect(rec.getSampleAt(0)).toBeNull();
  });

  it('rate-limits to the sample interval', () => {
    const rec = createRecorder();
    rec.sample(makeState(), 1000);
    // Too soon (< 20 ms later) — should be ignored.
    rec.sample(makeState(), 1000 + STEP_MS - 1);
    expect(rec.getSampleCount()).toBe(1);
    // Exactly one interval later — accepted.
    rec.sample(makeState(), 1000 + STEP_MS);
    expect(rec.getSampleCount()).toBe(2);
  });

  it('ignores states missing position or orientation', () => {
    const rec = createRecorder();
    rec.sample({ orientation: { x: 0, y: 0, z: 0, w: 1 } }, 1000);
    rec.sample({ position: { x: 0, y: 0, z: 0 } }, 2000);
    rec.sample(null, 3000);
    expect(rec.getSampleCount()).toBe(0);
  });

  it('computes duration in seconds from first to last sample timestamp', () => {
    const rec = createRecorder();
    rec.sample(makeState(), 1000);
    rec.sample(makeState(), 1000 + 5 * STEP_MS); // +100 ms
    rec.sample(makeState(), 1000 + 10 * STEP_MS); // +200 ms total
    // (newest.t - oldest.t)/1000 = 200/1000 = 0.2 s
    expect(rec.getDuration()).toBeCloseTo(0.2, 9);
  });

  it('preserves stored kinematics in the compact sample', () => {
    const rec = createRecorder();
    rec.sample(makeState({ position: { x: 1, y: 2, z: 3 }, linear_velocity: { x: 4, y: 5, z: 6 } }), 1000);
    const s = rec.getSampleAt(0);
    expect(s.px).toBe(1);
    expect(s.py).toBe(2);
    expect(s.pz).toBe(3);
    expect(s.vx).toBe(4);
    expect(s.vy).toBe(5);
    expect(s.vz).toBe(6);
    expect(Array.from(s.motorRpm)).toEqual([1000]);
  });

  it('clear() resets count, duration, and stored samples', () => {
    const rec = createRecorder();
    rec.sample(makeState(), 1000);
    rec.sample(makeState(), 1000 + STEP_MS);
    expect(rec.getSampleCount()).toBe(2);
    rec.clear();
    expect(rec.getSampleCount()).toBe(0);
    expect(rec.getDuration()).toBe(0);
    expect(rec.getSampleAt(0)).toBeNull();
  });
});

describe('createRecorder — ring-buffer wrap-around (importSession)', () => {
  // The ring holds MAX_SAMPLES (SAMPLE_RATE_HZ * MAX_DURATION_S). Driving real
  // sample() calls to overflow would need 30 000+ iterations; importSession
  // exercises the same physical-index / capacity logic deterministically.
  const MAX_SAMPLES = SAMPLE_RATE_HZ * MAX_DURATION_S;

  function makeExport(n, startT = 0) {
    const samples = [];
    for (let i = 0; i < n; i++) {
      samples.push({
        t: startT + i * STEP_MS,
        px: i, py: 0, pz: 0,
        ox: 0, oy: 0, oz: 0, ow: 1,
        vx: 0, vy: 0, vz: 0,
        motorRpm: [i * 10],
        throttle: 0, armed: true, flightMode: 'acro', crashed: false,
      });
    }
    return { version: 1, sampleRateHz: SAMPLE_RATE_HZ, peakRpm: 0, samples };
  }

  it('caps imported samples at MAX_SAMPLES and keeps logical order', () => {
    const rec = createRecorder();
    const ok = rec.importSession(makeExport(MAX_SAMPLES + 25));
    expect(ok).toBe(true);
    expect(rec.getSampleCount()).toBe(MAX_SAMPLES);
    // Only the first MAX_SAMPLES are kept (slice(0, MAX_SAMPLES)); logical 0 is
    // the oldest, last is index MAX_SAMPLES-1.
    expect(rec.getSampleAt(0).px).toBe(0);
    expect(rec.getSampleAt(MAX_SAMPLES - 1).px).toBe(MAX_SAMPLES - 1);
  });

  it('round-trips export → import preserving sample values', () => {
    const rec = createRecorder();
    rec.sample(makeState({ position: { x: 7, y: 8, z: 9 } }), 5000);
    rec.sample(makeState({ position: { x: 1, y: 2, z: 3 } }), 5000 + STEP_MS);
    const exported = rec.exportSession();
    expect(exported.samples).toHaveLength(2);

    const rec2 = createRecorder();
    expect(rec2.importSession(exported)).toBe(true);
    expect(rec2.getSampleCount()).toBe(2);
    expect(rec2.getSampleAt(0).px).toBe(7);
    expect(rec2.getSampleAt(1).px).toBe(1);
    // motorRpm comes back as a Float32Array, not a plain array.
    expect(rec2.getSampleAt(0).motorRpm).toBeInstanceOf(Float32Array);
  });

  it('rejects malformed import objects without mutating state', () => {
    const rec = createRecorder();
    rec.sample(makeState(), 1000);
    expect(rec.importSession(null)).toBe(false);
    expect(rec.importSession({ version: 2, samples: [{ t: 0, px: 0, motorRpm: [0] }] })).toBe(false);
    expect(rec.importSession({ version: 1, samples: [] })).toBe(false);
    // Original single sample is untouched.
    expect(rec.getSampleCount()).toBe(1);
  });

  it('recomputes peakRpm from data when the export reports zero', () => {
    const rec = createRecorder();
    const exp = makeExport(3); // motorRpm values 0,10,20 ; peakRpm:0
    expect(rec.importSession(exp)).toBe(true);
    // peakRpm:0 in the export forces importSession to re-derive it from the
    // sample data (max motorRpm = 20); exportSession then echoes that value.
    const reExported = rec.exportSession();
    expect(reExported.peakRpm).toBe(20);
  });
});
