import { describe, it, expect } from 'vitest';
import {
  lerpVec3,
  slerpQuat,
  interpolateSamples,
  findBracket,
} from './replay-player.js';

// ---------------------------------------------------------------------------
// lerpVec3 — component-wise linear interpolation
// ---------------------------------------------------------------------------
describe('lerpVec3', () => {
  const a = { x: 0, y: 10, z: -4 };
  const b = { x: 10, y: 20, z: 6 };

  it('returns a at t=0', () => {
    expect(lerpVec3(a, b, 0)).toEqual({ x: 0, y: 10, z: -4 });
  });

  it('returns b at t=1', () => {
    expect(lerpVec3(a, b, 1)).toEqual({ x: 10, y: 20, z: 6 });
  });

  it('returns the exact midpoint at t=0.5', () => {
    expect(lerpVec3(a, b, 0.5)).toEqual({ x: 5, y: 15, z: 1 });
  });

  it('interpolates each component independently at t=0.25', () => {
    // x: 0+10*.25=2.5, y: 10+10*.25=12.5, z: -4+10*.25=-1.5
    expect(lerpVec3(a, b, 0.25)).toEqual({ x: 2.5, y: 12.5, z: -1.5 });
  });

  it('extrapolates for t outside [0,1] (no internal clamp)', () => {
    expect(lerpVec3(a, b, 2)).toEqual({ x: 20, y: 30, z: 16 });
  });
});

// ---------------------------------------------------------------------------
// slerpQuat — spherical-linear quaternion interpolation
// ---------------------------------------------------------------------------
const QUAT_TOL = 1e-9;

function expectQuatClose(q, exp, tol = QUAT_TOL) {
  expect(q.x).toBeCloseTo(exp.x, 9);
  expect(q.y).toBeCloseTo(exp.y, 9);
  expect(q.z).toBeCloseTo(exp.z, 9);
  expect(q.w).toBeCloseTo(exp.w, 9);
}

function quatLen(q) {
  return Math.hypot(q.x, q.y, q.z, q.w);
}

describe('slerpQuat', () => {
  // Two unit quats 90° apart about Z: identity and rot(90° about Z).
  const qId = { x: 0, y: 0, z: 0, w: 1 };
  const half = Math.SQRT1_2; // sin(45°) = cos(45°)
  const qZ90 = { x: 0, y: 0, z: half, w: half };

  it('returns a (by value) at t=0', () => {
    const r = slerpQuat(qId, qZ90, 0);
    expect(r).toEqual({ x: 0, y: 0, z: 0, w: 1 });
    expect(r).not.toBe(qId); // fresh object, not the input ref
  });

  it('returns b (by value) at t=1', () => {
    const r = slerpQuat(qId, qZ90, 1);
    expect(r).toEqual({ x: 0, y: 0, z: half, w: half });
    expect(r).not.toBe(qZ90);
  });

  it('produces the 45° rotation at the midpoint of a 90° arc', () => {
    // Halfway along the great-circle arc from 0° to 90° is a 45° rotation
    // about Z: q = (0, 0, sin(22.5°), cos(22.5°)).
    const r = slerpQuat(qId, qZ90, 0.5);
    expectQuatClose(r, {
      x: 0,
      y: 0,
      z: Math.sin(Math.PI / 8), // 22.5°
      w: Math.cos(Math.PI / 8),
    });
  });

  it('returns a unit quaternion for an interpolated point', () => {
    const r = slerpQuat(qId, qZ90, 0.37);
    expect(quatLen(r)).toBeCloseTo(1, 9);
  });

  it('takes the shortest arc when the dot product is negative (double cover)', () => {
    // -qId represents the same rotation as qId. Slerp to qZ90 should land on the
    // SAME 45° rotation as slerp(qId, qZ90, .5), modulo global sign — i.e. the
    // short way, not the 270° long way.
    const negId = { x: 0, y: 0, z: 0, w: -1 };
    const r = slerpQuat(negId, qZ90, 0.5);
    expect(quatLen(r)).toBeCloseTo(1, 9);
    // 45° rotation, but the basepoint was -qId so the result carries -w sign.
    expectQuatClose(r, {
      x: 0,
      y: 0,
      z: -Math.sin(Math.PI / 8),
      w: -Math.cos(Math.PI / 8),
    });
  });

  it('falls back to normalized linear blend for near-parallel quats', () => {
    // Tiny perturbation: dot > 0.9995 triggers the NLERP branch. Result must
    // still be unit-length and lie between the two inputs.
    const q1 = { x: 0, y: 0, z: 0, w: 1 };
    const q2 = { x: 0.001, y: 0, z: 0, w: Math.sqrt(1 - 0.001 * 0.001) };
    const r = slerpQuat(q1, q2, 0.5);
    expect(quatLen(r)).toBeCloseTo(1, 9);
    expect(r.x).toBeGreaterThan(0);
    expect(r.x).toBeLessThan(0.001);
  });
});

// ---------------------------------------------------------------------------
// interpolateSamples — blends two compact recorder samples
// ---------------------------------------------------------------------------
describe('interpolateSamples', () => {
  const sA = {
    px: 0, py: 0, pz: 0,
    ox: 0, oy: 0, oz: 0, ow: 1,
    vx: 0, vy: 0, vz: 0,
    motorRpm: new Float32Array([100, 200]),
    armed: true, flightMode: 'acro', crashed: false,
  };
  const sB = {
    px: 10, py: 20, pz: 30,
    ox: 0, oy: 0, oz: 0, ow: 1,
    vx: 2, vy: 4, vz: 6,
    motorRpm: new Float32Array([300, 400]),
    armed: false, flightMode: 'angle', crashed: true,
  };

  it('linearly interpolates position and velocity at the midpoint', () => {
    const s = interpolateSamples(sA, sB, 0.5);
    expect(s.position).toEqual({ x: 5, y: 10, z: 15 });
    expect(s.linear_velocity).toEqual({ x: 1, y: 2, z: 3 });
  });

  it('interpolates motor target_rpm component-wise', () => {
    const s = interpolateSamples(sA, sB, 0.5);
    expect(s.motors).toEqual([{ target_rpm: 200 }, { target_rpm: 300 }]);
  });

  it('takes discrete fields (armed/flightMode/crashed) from the floor sample', () => {
    // Even at t=0.9 the discrete state must come from sA, never blended.
    const s = interpolateSamples(sA, sB, 0.9);
    expect(s.armed).toBe(true);
    expect(s.flight_mode).toBe('acro');
    expect(s.crashed).toBe(false);
  });

  it('expands motors to match the floor sample motor count', () => {
    const s = interpolateSamples(sA, sB, 0.25);
    expect(s.motors).toHaveLength(2);
    // 100 + (300-100)*0.25 = 150 ; 200 + (400-200)*0.25 = 250
    expect(s.motors[0].target_rpm).toBeCloseTo(150, 9);
    expect(s.motors[1].target_rpm).toBeCloseTo(250, 9);
  });
});

// ---------------------------------------------------------------------------
// findBracket — locates the two samples surrounding a playhead time
// ---------------------------------------------------------------------------

// Minimal recorder-shaped stub: samples carry absolute-ms `.t`.
function makeRecorderStub(times) {
  const samples = times.map((t) => ({ t }));
  return {
    getSampleCount: () => samples.length,
    getSampleAt: (i) => samples[i],
  };
}

describe('findBracket', () => {
  // Samples at 1000, 1020, 1040, 1060 ms → origin 1000, last 1060.
  // timeS is seconds relative to origin: 0s → 1000ms, 0.06s → 1060ms.
  const rec = makeRecorderStub([1000, 1020, 1040, 1060]);

  it('returns null with fewer than 2 samples', () => {
    expect(findBracket(makeRecorderStub([1000]), 0)).toBeNull();
    expect(findBracket(makeRecorderStub([]), 0)).toBeNull();
  });

  it('clamps to the first interval before the start (frac 0)', () => {
    expect(findBracket(rec, -5)).toEqual({ iA: 0, iB: 1, frac: 0 });
  });

  it('clamps to the last interval past the end (frac 1)', () => {
    // 10s well past the 0.06s recording.
    expect(findBracket(rec, 10)).toEqual({ iA: 2, iB: 3, frac: 1 });
  });

  it('returns frac 0 exactly at the origin', () => {
    expect(findBracket(rec, 0)).toEqual({ iA: 0, iB: 1, frac: 0 });
  });

  it('brackets a time that falls exactly on an interior sample', () => {
    // 0.02s → 1020ms, which is sample index 1 exactly. Binary search floors to
    // index 1, so the bracket is [1,2] with frac 0.
    const r = findBracket(rec, 0.02);
    expect(r.iA).toBe(1);
    expect(r.iB).toBe(2);
    expect(r.frac).toBeCloseTo(0, 9);
  });

  it('computes the correct fraction strictly between two samples', () => {
    // 0.03s → 1030ms, between 1020 (idx1) and 1040 (idx2): frac = 10/20 = 0.5.
    const r = findBracket(rec, 0.03);
    expect(r.iA).toBe(1);
    expect(r.iB).toBe(2);
    expect(r.frac).toBeCloseTo(0.5, 9);
  });

  it('handles a quarter-fraction in the first interval', () => {
    // 0.005s → 1005ms, between 1000 and 1020: frac = 5/20 = 0.25.
    const r = findBracket(rec, 0.005);
    expect(r.iA).toBe(0);
    expect(r.iB).toBe(1);
    expect(r.frac).toBeCloseTo(0.25, 9);
  });
});
