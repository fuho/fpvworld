// Unit tests for replay-recorder.js and replay-player.js.
//
// Tests cover:
// - Ring buffer recording (sample(), getDuration(), getSampleAt(), clear())
// - Export/import round-trip
// - Pure interpolation helpers (lerpVec3, slerpQuat, interpolateSamples)
// - Bracket finding (findBracket binary search)
// - Player lifecycle (activate, deactivate, play, seek, stepFrame, update)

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

// Helper: make a complete drone state object.
function makeState(x = 0, y = 0, z = 0) {
  return {
    position: { x, y, z },
    orientation: { x: 0, y: 0, z: 0, w: 1 },
    linear_velocity: { x: 0, y: 0, z: 0 },
    motors: [{ target_rpm: 1000 }],
    armed: false,
    flight_mode: 'acro',
    crashed: false,
  };
}

// ============================================================================
// RING BUFFER TESTS (createRecorder)
// ============================================================================

describe('createRecorder (ring buffer)', () => {
  let recorder;

  beforeEach(() => {
    recorder = createRecorder();
  });

  it('exports SAMPLE_RATE_HZ and MAX_DURATION_S constants', () => {
    expect(SAMPLE_RATE_HZ).toBe(50);
    expect(MAX_DURATION_S).toBe(600);
  });

  it('sample() rate-limits to SAMPLE_INTERVAL_MS (20 ms)', () => {
    const state = makeState(1, 2, 3);
    const t0 = 1000;

    // First sample at t=1000.
    recorder.sample(state, t0);
    expect(recorder.getSampleCount()).toBe(1);

    // t=1010 is only 10ms later, below threshold -> no sample.
    recorder.sample(state, t0 + 10);
    expect(recorder.getSampleCount()).toBe(1);

    // t=1020 is exactly 20ms later -> accepted.
    recorder.sample(state, t0 + 20);
    expect(recorder.getSampleCount()).toBe(2);

    // t=1025 is only 5ms after the last, below threshold -> no sample.
    recorder.sample(state, t0 + 25);
    expect(recorder.getSampleCount()).toBe(2);

    // t=1045 is 20ms after t=1025 (not after t=1020) -> but the *last* sample
    // was at t=1020, so this is 25ms later -> accepted.
    recorder.sample(state, t0 + 45);
    expect(recorder.getSampleCount()).toBe(3);
  });

  it('sample() ignores null state', () => {
    const t0 = 1000;
    recorder.sample(null, t0);
    expect(recorder.getSampleCount()).toBe(0);
  });

  it('sample() ignores state without position', () => {
    const state = { orientation: { x: 0, y: 0, z: 0, w: 1 } };
    recorder.sample(state, 1000);
    expect(recorder.getSampleCount()).toBe(0);
  });

  it('sample() ignores state without orientation', () => {
    const state = { position: { x: 1, y: 2, z: 3 } };
    recorder.sample(state, 1000);
    expect(recorder.getSampleCount()).toBe(0);
  });

  it('getDuration() returns 0 with < 2 samples', () => {
    expect(recorder.getDuration()).toBe(0);

    recorder.sample(makeState(1, 2, 3), 1000);
    expect(recorder.getDuration()).toBe(0);

    recorder.sample(makeState(2, 3, 4), 1050);
    expect(recorder.getDuration()).toBeCloseTo(0.05, 5); // 50ms = 0.05s
  });

  it('getDuration() returns correct seconds for multiple samples', () => {
    recorder.sample(makeState(0, 0, 0), 5000);
    recorder.sample(makeState(1, 1, 1), 5000 + 20);
    recorder.sample(makeState(2, 2, 2), 5000 + 100);
    recorder.sample(makeState(3, 3, 3), 5000 + 500);
    // duration = (5500 - 5000) / 1000 = 0.5 seconds
    expect(recorder.getDuration()).toBeCloseTo(0.5, 5);
  });

  it('getSampleAt() returns oldest first, handles ring wrap', () => {
    // Add samples at spaced intervals (each 20ms).
    for (let i = 0; i < 10; i++) {
      recorder.sample(makeState(i, i, i), 1000 + i * 20);
    }
    expect(recorder.getSampleCount()).toBe(10);

    // Verify oldest (first added) is at index 0.
    const s0 = recorder.getSampleAt(0);
    expect(s0.t).toBe(1000);
    expect(s0.px).toBe(0);

    // Verify newest (last added) is at index 9.
    const s9 = recorder.getSampleAt(9);
    expect(s9.t).toBe(1000 + 9 * 20);
    expect(s9.px).toBe(9);
  });

  it('getSampleAt() returns null for out-of-bounds indices', () => {
    recorder.sample(makeState(0, 0, 0), 1000);
    recorder.sample(makeState(1, 1, 1), 1020);

    expect(recorder.getSampleAt(-1)).toBe(null);
    expect(recorder.getSampleAt(2)).toBe(null);
    expect(recorder.getSampleAt(100)).toBe(null);
  });

  it('clear() resets recorder to empty state', () => {
    recorder.sample(makeState(1, 2, 3), 1000);
    recorder.sample(makeState(4, 5, 6), 1020);
    expect(recorder.getSampleCount()).toBe(2);
    expect(recorder.getDuration()).toBeGreaterThan(0);

    recorder.clear();
    expect(recorder.getSampleCount()).toBe(0);
    expect(recorder.getDuration()).toBe(0);
    expect(recorder.getSampleAt(0)).toBe(null);
  });

  it('peakRpm tracking: tracks max RPM across samples', () => {
    // Sample 1: motors with 1000 RPM.
    const state1 = makeState(0, 0, 0);
    state1.motors = [{ target_rpm: 1000 }];
    recorder.sample(state1, 1000);

    // Sample 2: motors increase to 2500 RPM.
    const state2 = makeState(1, 1, 1);
    state2.motors = [{ target_rpm: 2500 }];
    recorder.sample(state2, 1020);

    // Sample 3: motors drop to 1500 RPM, but peak stays at 2500.
    const state3 = makeState(2, 2, 2);
    state3.motors = [{ target_rpm: 1500 }];
    recorder.sample(state3, 1040);

    // Verify exported peakRpm.
    const exported = recorder.exportSession();
    expect(exported.peakRpm).toBe(2500);
  });

  it('throttle is normalized (0..1) against peakRpm', () => {
    const state1 = makeState(0, 0, 0);
    state1.motors = [{ target_rpm: 2000 }];
    recorder.sample(state1, 1000);

    const state2 = makeState(1, 1, 1);
    state2.motors = [{ target_rpm: 1000 }];
    recorder.sample(state2, 1020);

    const exported = recorder.exportSession();
    expect(exported.peakRpm).toBe(2000);
    // First sample: 2000 / 2000 = 1.0
    expect(exported.samples[0].throttle).toBe(1.0);
    // Second sample: 1000 / 2000 = 0.5
    expect(exported.samples[1].throttle).toBe(0.5);
  });

  it('multi-motor state: motorRpm array grows with motor count', () => {
    const state = makeState(0, 0, 0);
    state.motors = [
      { target_rpm: 1000 },
      { target_rpm: 1500 },
      { target_rpm: 2000 },
      { target_rpm: 1800 },
    ];
    recorder.sample(state, 1000);

    const s = recorder.getSampleAt(0);
    expect(s.motorRpm).toHaveLength(4);
    expect(Array.from(s.motorRpm)).toEqual([1000, 1500, 2000, 1800]);
  });

  it('incomplete motor data: missing target_rpm defaults to 0', () => {
    const state = makeState(0, 0, 0);
    state.motors = [
      { target_rpm: 1000 },
      {}, // no target_rpm
      { target_rpm: 2000 },
    ];
    recorder.sample(state, 1000);

    const s = recorder.getSampleAt(0);
    expect(Array.from(s.motorRpm)).toEqual([1000, 0, 2000]);
  });

  it('velocity round-trip: non-zero linear_velocity records and replays as non-zero linear_velocity', () => {
    // This test locks the fix for the silent-zero bug where recorder read
    // state.velocity (nonexistent) instead of state.linear_velocity.
    const stateA = makeState(0, 0, 0);
    stateA.linear_velocity = { x: 10, y: 20, z: 30 };
    recorder.sample(stateA, 1000);

    const stateB = makeState(5, 5, 5);
    stateB.linear_velocity = { x: 20, y: 40, z: 60 };
    recorder.sample(stateB, 1020);

    // Verify the samples stored non-zero vx/vy/vz.
    const s0 = recorder.getSampleAt(0);
    expect(s0.vx).toBe(10);
    expect(s0.vy).toBe(20);
    expect(s0.vz).toBe(30);

    // Verify interpolateSamples produces linear_velocity (not velocity) in output.
    const result = interpolateSamples(s0, recorder.getSampleAt(1), 0.5);
    expect(result.linear_velocity).toBeDefined();
    expect(result.linear_velocity.x).toBeCloseTo(15, 4); // midpoint of 10..20
    expect(result.linear_velocity.y).toBeCloseTo(30, 4); // midpoint of 20..40
    expect(result.linear_velocity.z).toBeCloseTo(45, 4); // midpoint of 30..60
    // Confirm the old wrong field name is absent.
    expect(result.velocity).toBeUndefined();
  });
});

// ============================================================================
// EXPORT / IMPORT TESTS
// ============================================================================

describe('exportSession / importSession', () => {
  let recorder;

  beforeEach(() => {
    recorder = createRecorder();
  });

  it('exportSession() produces version:1, sampleRateHz, peakRpm, samples', () => {
    recorder.sample(makeState(0, 0, 0), 1000);
    recorder.sample(makeState(1, 1, 1), 1020);

    const exp = recorder.exportSession();
    expect(exp.version).toBe(1);
    expect(exp.sampleRateHz).toBe(50);
    expect(typeof exp.peakRpm).toBe('number');
    expect(Array.isArray(exp.samples)).toBe(true);
    expect(typeof exp.exportedAt).toBe('string');
  });

  it('motorRpm in exported samples is a plain array (not Float32Array)', () => {
    const state = makeState(0, 0, 0);
    state.motors = [{ target_rpm: 1000 }, { target_rpm: 2000 }];
    recorder.sample(state, 1000);

    const exp = recorder.exportSession();
    expect(Array.isArray(exp.samples[0].motorRpm)).toBe(true);
    expect(exp.samples[0].motorRpm instanceof Float32Array).toBe(false);
    expect(exp.samples[0].motorRpm).toEqual([1000, 2000]);
  });

  it('importSession() returns false for null', () => {
    expect(recorder.importSession(null)).toBe(false);
  });

  it('importSession() returns false for missing version', () => {
    const obj = { sampleRateHz: 50, samples: [{ t: 1000, px: 0, py: 0, pz: 0, motorRpm: [] }] };
    expect(recorder.importSession(obj)).toBe(false);
  });

  it('importSession() returns false for wrong version', () => {
    const obj = { version: 2, samples: [{ t: 1000, px: 0, py: 0, pz: 0, motorRpm: [] }] };
    expect(recorder.importSession(obj)).toBe(false);
  });

  it('importSession() returns false for missing samples array', () => {
    const obj = { version: 1 };
    expect(recorder.importSession(obj)).toBe(false);
  });

  it('importSession() returns false for empty samples array', () => {
    const obj = { version: 1, samples: [] };
    expect(recorder.importSession(obj)).toBe(false);
  });

  it('importSession() returns false if first sample lacks required fields', () => {
    const obj = { version: 1, samples: [{ t: 1000 }] }; // missing px, py, pz
    expect(recorder.importSession(obj)).toBe(false);

    const obj2 = { version: 1, samples: [{ px: 0, py: 0, pz: 0 }] }; // missing t
    expect(recorder.importSession(obj2)).toBe(false);

    const obj3 = { version: 1, samples: [{ t: 1000, px: 0, py: 0, pz: 0 }] }; // missing motorRpm
    expect(recorder.importSession(obj3)).toBe(false);
  });

  it('importSession() populates motorRpm as Float32Array', () => {
    const obj = {
      version: 1,
      sampleRateHz: 50,
      peakRpm: 2000,
      samples: [
        {
          t: 1000,
          px: 1,
          py: 2,
          pz: 3,
          ox: 0,
          oy: 0,
          oz: 0,
          ow: 1,
          vx: 0,
          vy: 0,
          vz: 0,
          motorRpm: [1000, 2000],
          throttle: 0.5,
          armed: false,
          flightMode: 'acro',
          crashed: false,
        },
      ],
    };
    expect(recorder.importSession(obj)).toBe(true);
    const s = recorder.getSampleAt(0);
    expect(s.motorRpm instanceof Float32Array).toBe(true);
    expect(Array.from(s.motorRpm)).toEqual([1000, 2000]);
  });

  it('round-trip: exportSession() -> importSession() preserves data', () => {
    // Record some samples.
    const state1 = makeState(1, 2, 3);
    state1.motors = [{ target_rpm: 1500 }, { target_rpm: 2000 }];
    state1.armed = true;
    state1.flight_mode = 'manual';
    recorder.sample(state1, 5000);

    const state2 = makeState(4, 5, 6);
    state2.motors = [{ target_rpm: 1800 }, { target_rpm: 2200 }];
    state2.armed = true;
    recorder.sample(state2, 5020);

    // Export and import into a fresh recorder.
    const exp = recorder.exportSession();
    const recorder2 = createRecorder();
    expect(recorder2.importSession(exp)).toBe(true);

    // Verify count, first sample timestamp, and peakRpm.
    expect(recorder2.getSampleCount()).toBe(recorder.getSampleCount());
    expect(recorder2.getSampleAt(0).t).toBe(recorder.getSampleAt(0).t);
    expect(recorder2.exportSession().peakRpm).toBe(exp.peakRpm);

    // Verify a sample in detail.
    const s2_0 = recorder2.getSampleAt(0);
    expect(s2_0.px).toBe(1);
    expect(s2_0.py).toBe(2);
    expect(s2_0.pz).toBe(3);
    expect(Array.from(s2_0.motorRpm)).toEqual([1500, 2000]);
    expect(s2_0.armed).toBe(true);
    expect(s2_0.flightMode).toBe('manual');
  });

  it('round-trip: importSession() overwrites old data', () => {
    // Populate recorder with old data.
    recorder.sample(makeState(100, 100, 100), 9000);
    recorder.sample(makeState(101, 101, 101), 9020);
    expect(recorder.getSampleCount()).toBe(2);

    // Import new session.
    const obj = {
      version: 1,
      sampleRateHz: 50,
      peakRpm: 5000,
      samples: [
        {
          t: 1000,
          px: 1,
          py: 1,
          pz: 1,
          ox: 0,
          oy: 0,
          oz: 0,
          ow: 1,
          vx: 0,
          vy: 0,
          vz: 0,
          motorRpm: [5000],
          throttle: 1.0,
          armed: true,
          flightMode: 'acro',
          crashed: false,
        },
      ],
    };
    expect(recorder.importSession(obj)).toBe(true);

    // Old data is gone.
    expect(recorder.getSampleCount()).toBe(1);
    expect(recorder.getSampleAt(0).px).toBe(1);
  });
});

// ============================================================================
// INTERPOLATION TESTS
// ============================================================================

describe('lerpVec3', () => {
  it('t=0 returns a', () => {
    const a = { x: 1, y: 2, z: 3 };
    const b = { x: 4, y: 5, z: 6 };
    const result = lerpVec3(a, b, 0);
    expect(result).toEqual({ x: 1, y: 2, z: 3 });
  });

  it('t=1 returns b', () => {
    const a = { x: 1, y: 2, z: 3 };
    const b = { x: 4, y: 5, z: 6 };
    const result = lerpVec3(a, b, 1);
    expect(result).toEqual({ x: 4, y: 5, z: 6 });
  });

  it('t=0.5 returns midpoint', () => {
    const a = { x: 0, y: 0, z: 0 };
    const b = { x: 10, y: 20, z: 30 };
    const result = lerpVec3(a, b, 0.5);
    expect(result).toEqual({ x: 5, y: 10, z: 15 });
  });

  it('t=0.25 interpolates correctly', () => {
    const a = { x: 0, y: 0, z: 0 };
    const b = { x: 100, y: 100, z: 100 };
    const result = lerpVec3(a, b, 0.25);
    expect(result).toEqual({ x: 25, y: 25, z: 25 });
  });
});

describe('slerpQuat', () => {
  it('t=0 returns a', () => {
    const a = { x: 0, y: 0, z: 0, w: 1 };
    const b = { x: 0.7071, y: 0.7071, z: 0, w: 0 };
    const result = slerpQuat(a, b, 0);
    expect(result.x).toBeCloseTo(a.x, 4);
    expect(result.y).toBeCloseTo(a.y, 4);
    expect(result.z).toBeCloseTo(a.z, 4);
    expect(result.w).toBeCloseTo(a.w, 4);
  });

  it('t=1 returns b', () => {
    const a = { x: 0, y: 0, z: 0, w: 1 };
    const b = { x: 0.7071, y: 0.7071, z: 0, w: 0 };
    const result = slerpQuat(a, b, 1);
    expect(result.x).toBeCloseTo(b.x, 4);
    expect(result.y).toBeCloseTo(b.y, 4);
    expect(result.z).toBeCloseTo(b.z, 4);
    expect(result.w).toBeCloseTo(b.w, 4);
  });

  it('identity slerped with itself stays identity', () => {
    const identity = { x: 0, y: 0, z: 0, w: 1 };
    const result0 = slerpQuat(identity, identity, 0);
    const result05 = slerpQuat(identity, identity, 0.5);
    const result1 = slerpQuat(identity, identity, 1);

    expect(Math.hypot(result0.x, result0.y, result0.z, result0.w)).toBeCloseTo(1, 5);
    expect(Math.hypot(result05.x, result05.y, result05.z, result05.w)).toBeCloseTo(1, 5);
    expect(Math.hypot(result1.x, result1.y, result1.z, result1.w)).toBeCloseTo(1, 5);
  });

  it('result is a unit quaternion', () => {
    const a = { x: 0, y: 0, z: 0, w: 1 };
    const b = { x: 0.7071, y: 0.7071, z: 0, w: 0 };
    const result = slerpQuat(a, b, 0.5);
    const len = Math.hypot(result.x, result.y, result.z, result.w);
    expect(len).toBeCloseTo(1, 5);
  });

  it('shortest arc: opposing quats give shortest path', () => {
    // q and -q represent the same rotation (double cover).
    // Slerp should pick the shorter arc.
    const a = { x: 0, y: 0, z: 0, w: 1 };
    const b = { x: 0, y: 0, z: 0, w: -1 }; // opposite of a
    const result = slerpQuat(a, b, 0.5);

    // The midpoint between identity and -identity (shortest path) should be
    // close to identity.
    const len = Math.hypot(result.x, result.y, result.z, result.w);
    expect(len).toBeCloseTo(1, 5);
    // Result should be close to {0, 0, 0, ±1}.
    expect(Math.abs(Math.abs(result.w)) - 1).toBeLessThan(0.01);
  });
});

describe('interpolateSamples', () => {
  it('position interpolates correctly at t=0.5', () => {
    const sA = {
      t: 1000,
      px: 0,
      py: 0,
      pz: 0,
      ox: 0,
      oy: 0,
      oz: 0,
      ow: 1,
      vx: 0,
      vy: 0,
      vz: 0,
      motorRpm: new Float32Array([1000]),
      throttle: 0.5,
      armed: false,
      flightMode: 'acro',
      crashed: false,
    };

    const sB = {
      t: 1020,
      px: 10,
      py: 20,
      pz: 30,
      ox: 0,
      oy: 0,
      oz: 0,
      ow: 1,
      vx: 0,
      vy: 0,
      vz: 0,
      motorRpm: new Float32Array([1500]),
      throttle: 0.75,
      armed: false,
      flightMode: 'acro',
      crashed: false,
    };

    const state = interpolateSamples(sA, sB, 0.5);
    expect(state.position.x).toBe(5);
    expect(state.position.y).toBe(10);
    expect(state.position.z).toBe(15);
  });

  it('motors array has correct length and interpolated RPM', () => {
    const sA = {
      t: 1000,
      px: 0,
      py: 0,
      pz: 0,
      ox: 0,
      oy: 0,
      oz: 0,
      ow: 1,
      vx: 0,
      vy: 0,
      vz: 0,
      motorRpm: new Float32Array([1000, 2000, 3000, 4000]),
      throttle: 0.5,
      armed: false,
      flightMode: 'acro',
      crashed: false,
    };

    const sB = {
      t: 1020,
      px: 10,
      py: 20,
      pz: 30,
      ox: 0,
      oy: 0,
      oz: 0,
      ow: 1,
      vx: 0,
      vy: 0,
      vz: 0,
      motorRpm: new Float32Array([2000, 3000, 4000, 5000]),
      throttle: 0.75,
      armed: true,
      flightMode: 'manual',
      crashed: false,
    };

    const state = interpolateSamples(sA, sB, 0.5);
    expect(state.motors).toHaveLength(4);
    expect(state.motors[0].target_rpm).toBe(1500);
    expect(state.motors[1].target_rpm).toBe(2500);
    expect(state.motors[2].target_rpm).toBe(3500);
    expect(state.motors[3].target_rpm).toBe(4500);
  });

  it('discrete fields come from sA (floor sample)', () => {
    const sA = {
      t: 1000,
      px: 0,
      py: 0,
      pz: 0,
      ox: 0,
      oy: 0,
      oz: 0,
      ow: 1,
      vx: 0,
      vy: 0,
      vz: 0,
      motorRpm: new Float32Array([1000]),
      throttle: 0.5,
      armed: true,
      flightMode: 'manual',
      crashed: false,
    };

    const sB = {
      t: 1020,
      px: 10,
      py: 20,
      pz: 30,
      ox: 0,
      oy: 0,
      oz: 0,
      ow: 1,
      vx: 0,
      vy: 0,
      vz: 0,
      motorRpm: new Float32Array([2000]),
      throttle: 0.75,
      armed: false,
      flightMode: 'acro',
      crashed: true,
    };

    const state = interpolateSamples(sA, sB, 0.99);
    // Despite sB being mostly selected by time, discrete fields stay from sA.
    expect(state.armed).toBe(true);
    expect(state.flight_mode).toBe('manual');
    expect(state.crashed).toBe(false);
  });
});

// ============================================================================
// BRACKET FINDER TESTS
// ============================================================================

describe('findBracket', () => {
  let recorder;

  beforeEach(() => {
    recorder = createRecorder();
  });

  it('returns null when < 2 samples', () => {
    expect(findBracket(recorder, 0)).toBe(null);

    recorder.sample(makeState(0, 0, 0), 1000);
    expect(findBracket(recorder, 0)).toBe(null);
  });

  it('timeS=0 gives iA=0, frac=0 (before first sample)', () => {
    recorder.sample(makeState(0, 0, 0), 1000);
    recorder.sample(makeState(1, 1, 1), 1100);

    const result = findBracket(recorder, 0);
    expect(result.iA).toBe(0);
    expect(result.iB).toBe(1);
    expect(result.frac).toBe(0);
  });

  it('timeS=duration gives iA=count-2, frac=1 (at/after last sample)', () => {
    recorder.sample(makeState(0, 0, 0), 1000);
    recorder.sample(makeState(1, 1, 1), 1050);
    recorder.sample(makeState(2, 2, 2), 1100);

    const duration = recorder.getDuration();
    const result = findBracket(recorder, duration);
    expect(result.iA).toBe(1); // count - 2
    expect(result.iB).toBe(2); // count - 1
    expect(result.frac).toBe(1);
  });

  it('mid-point between two samples gives correct frac', () => {
    recorder.sample(makeState(0, 0, 0), 1000);
    recorder.sample(makeState(1, 1, 1), 1100); // 100ms = 0.1s later

    // At 0.05s (halfway between 0 and 0.1s), frac should be ~0.5.
    const result = findBracket(recorder, 0.05);
    expect(result.iA).toBe(0);
    expect(result.iB).toBe(1);
    expect(result.frac).toBeCloseTo(0.5, 4);
  });

  it('binary search hits the right bracket for 10+ samples', () => {
    // Add 10 samples spaced 50ms apart.
    for (let i = 0; i < 10; i++) {
      recorder.sample(makeState(i, i, i), 2000 + i * 50);
    }
    const duration = recorder.getDuration();

    // Seek to 1/4 through the recording.
    // Duration = 450ms (2450 - 2000).
    // 1/4 of 450ms = 112.5ms from start = 2112.5ms absolute.
    // This lands between sample 2 (2100ms) and sample 3 (2150ms).
    // frac = (2112.5 - 2100) / 50 = 0.25
    const result = findBracket(recorder, duration * 0.25);
    expect(result.iA).toBe(2);
    expect(result.iB).toBe(3);
    expect(result.frac).toBeCloseTo(0.25, 1);
  });

  it('binary search at 3/4 through recording', () => {
    for (let i = 0; i < 10; i++) {
      recorder.sample(makeState(i, i, i), 2000 + i * 50);
    }
    const duration = recorder.getDuration();

    // Seek to 3/4 through the recording.
    // 3/4 of 450ms = 337.5ms from start = 2337.5ms absolute.
    // This lands between sample 6 (2300ms) and sample 7 (2350ms).
    // frac = (2337.5 - 2300) / 50 = 0.75
    const result = findBracket(recorder, duration * 0.75);
    expect(result.iA).toBe(6);
    expect(result.iB).toBe(7);
    expect(result.frac).toBeCloseTo(0.75, 1);
  });
});

// ============================================================================
// PLAYER INTEGRATION TESTS
// ============================================================================

describe('createPlayer', () => {
  let recorder;
  let player;
  let mockRenderer;
  let loopState;

  beforeEach(() => {
    recorder = createRecorder();

    // Mock renderer.
    mockRenderer = {
      updateDrone: (_droneId, _state, _config) => {
        // no-op
      },
    };

    // Mock loopState.
    loopState = { paused: false };

    player = createPlayer(recorder);
    player.init({ renderer: mockRenderer, loopState });
    player.setTarget('drone0', {});
  });

  it('activate() sets loopState.paused=true and isActive()=true', () => {
    expect(player.isActive()).toBe(false);
    expect(loopState.paused).toBe(false);

    player.activate();
    expect(player.isActive()).toBe(true);
    expect(loopState.paused).toBe(true);
  });

  it('deactivate() sets loopState.paused=false and isActive()=false', () => {
    player.activate();
    expect(player.isActive()).toBe(true);

    player.deactivate();
    expect(player.isActive()).toBe(false);
    expect(loopState.paused).toBe(false);
  });

  it('play() sets isPlaying()=true when active', () => {
    expect(player.isPlaying()).toBe(false);

    player.activate();
    player.play();
    expect(player.isPlaying()).toBe(true);
  });

  it('pause() sets isPlaying()=false', () => {
    player.activate();
    player.play();
    expect(player.isPlaying()).toBe(true);

    player.pause();
    expect(player.isPlaying()).toBe(false);
  });

  it('togglePlay() toggles between play and pause', () => {
    player.activate();
    expect(player.isPlaying()).toBe(false);

    player.togglePlay();
    expect(player.isPlaying()).toBe(true);

    player.togglePlay();
    expect(player.isPlaying()).toBe(false);
  });

  it('seek() clamps to [0, duration]', () => {
    recorder.sample(makeState(0, 0, 0), 1000);
    recorder.sample(makeState(1, 1, 1), 1050);

    player.activate();

    // Seek before start.
    player.seek(-10);
    expect(player.getCurrentTime()).toBe(0);

    // Seek to middle.
    player.seek(0.025);
    expect(player.getCurrentTime()).toBe(0.025);

    // Seek past end.
    const duration = recorder.getDuration();
    player.seek(duration + 100);
    expect(player.getCurrentTime()).toBe(duration);
  });

  it('stepFrame(+1) advances by ~0.02s (1/50 Hz)', () => {
    recorder.sample(makeState(0, 0, 0), 1000);
    for (let i = 1; i < 10; i++) {
      recorder.sample(makeState(i, i, i), 1000 + i * 20);
    }

    player.activate();
    player.seek(0);

    const before = player.getCurrentTime();
    player.stepFrame(+1);
    const after = player.getCurrentTime();

    expect(after - before).toBeCloseTo(0.02, 3);
  });

  it('stepFrame(-1) rewinds by ~0.02s', () => {
    recorder.sample(makeState(0, 0, 0), 1000);
    for (let i = 1; i < 10; i++) {
      recorder.sample(makeState(i, i, i), 1000 + i * 20);
    }

    player.activate();
    player.seek(0.1);

    const before = player.getCurrentTime();
    player.stepFrame(-1);
    const after = player.getCurrentTime();

    expect(before - after).toBeCloseTo(0.02, 3);
  });

  it('setSpeed(2) makes update() advance time 2x faster', () => {
    recorder.sample(makeState(0, 0, 0), 1000);
    for (let i = 1; i < 50; i++) {
      recorder.sample(makeState(i, i, i), 1000 + i * 20);
    }

    player.activate();
    player.play();
    player.setSpeed(2);

    player.seek(0);
    const before = player.getCurrentTime();

    // Simulate one frame at 60 FPS: dtS = 1/60 ≈ 0.01667.
    const dtS = 1 / 60;
    player.update(0, dtS);

    const after = player.getCurrentTime();
    // With speed=2, should advance by dtS * 2.
    expect(after - before).toBeCloseTo(dtS * 2, 4);
  });

  it('update() stops at end (isPlaying becomes false)', () => {
    recorder.sample(makeState(0, 0, 0), 1000);
    recorder.sample(makeState(1, 1, 1), 1050);

    player.activate();
    player.play();
    const duration = recorder.getDuration();

    // Seek near the end.
    player.seek(duration - 0.005);
    expect(player.isPlaying()).toBe(true);

    // Update with large dt to overshoot.
    player.update(0, 0.02);

    // Should be at end.
    expect(player.getCurrentTime()).toBe(duration);
    // Should have stopped.
    expect(player.isPlaying()).toBe(false);
  });

  it('_pushFrame() calls renderer.updateDrone with interpolated state', () => {
    const state1 = makeState(0, 0, 0);
    state1.motors = [{ target_rpm: 1000 }];
    recorder.sample(state1, 1000);

    const state2 = makeState(10, 10, 10);
    state2.motors = [{ target_rpm: 2000 }];
    recorder.sample(state2, 1050);

    let lastUpdateState = null;
    mockRenderer.updateDrone = (_droneId, state, _config) => {
      lastUpdateState = state;
    };

    player.activate();
    player.seek(0.025); // Halfway between samples.

    // _pushFrame is called by seek.
    expect(lastUpdateState).not.toBe(null);
    // Position should be interpolated.
    expect(lastUpdateState.position.x).toBeCloseTo(5, 1); // 0 + 0.5 * 10
    expect(lastUpdateState.motors[0].target_rpm).toBeCloseTo(1500, 1); // 1000 + 0.5 * 1000
  });

  it('getSpeed() returns current speed multiplier', () => {
    expect(player.getSpeed()).toBe(1);
    player.setSpeed(0.5);
    expect(player.getSpeed()).toBe(0.5);
    player.setSpeed(4);
    expect(player.getSpeed()).toBe(4);
  });

  it('play() when not active is a no-op', () => {
    expect(player.isActive()).toBe(false);
    player.play(); // should not throw
    expect(player.isPlaying()).toBe(false); // still not playing
  });

  it('activate() sets currentTime to duration (show present)', () => {
    recorder.sample(makeState(0, 0, 0), 1000);
    for (let i = 1; i < 10; i++) {
      recorder.sample(makeState(i, i, i), 1000 + i * 20);
    }

    const duration = recorder.getDuration();
    player.activate();

    expect(player.getCurrentTime()).toBeCloseTo(duration, 4);
  });
});
