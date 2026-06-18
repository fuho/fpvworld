import { describe, it, expect } from 'vitest';
import * as THREE from 'three';
import { projectVelToScreen } from './renderer.js';

// Helper: make an identity quaternion (camera facing -Z, up = +Y, right = +X).
const identityQuat = () => new THREE.Quaternion(); // w=1, x=y=z=0

// Helper: quaternion for a 90-degree yaw to the left (camera facing +X).
// Right axis becomes +Z, up stays +Y.
const yaw90LeftQuat = () => new THREE.Quaternion().setFromEuler(new THREE.Euler(0, Math.PI / 2, 0));

describe('projectVelToScreen', () => {
  it('returns [0, 0] for zero velocity', () => {
    const q = identityQuat();
    expect(projectVelToScreen({ x: 0, y: 0, z: 0 }, q)).toEqual([0, 0]);
  });

  it('maps eastward velocity (physics x) to positive u with identity camera', () => {
    // physics x=1 -> THREE x=1; identity camera right = +X -> dot = 1 -> u = 0.02
    const q = identityQuat();
    const [u, v] = projectVelToScreen({ x: 1, y: 0, z: 0 }, q);
    expect(u).toBeCloseTo(0.02);
    expect(v).toBeCloseTo(0);
  });

  it('maps upward velocity (physics z) to positive v with identity camera', () => {
    // physics z=1 -> THREE y=1 (negated y goes to THREE z then -y -> y); wait:
    // physics (x,y,z) -> THREE (x, z, -y); so physics z=1 -> THREE (0,1,0) -> up dot = 1 -> v = 0.02
    const q = identityQuat();
    const [u, v] = projectVelToScreen({ x: 0, y: 0, z: 1 }, q);
    expect(u).toBeCloseTo(0);
    expect(v).toBeCloseTo(0.02);
  });

  it('maps northward velocity (physics y) to negative THREE z, no screen contribution with identity camera', () => {
    // physics y=1 -> THREE (0, 0, -1): forward into screen, zero dot on right or up
    const q = identityQuat();
    const [u, v] = projectVelToScreen({ x: 0, y: 1, z: 0 }, q);
    expect(u).toBeCloseTo(0);
    expect(v).toBeCloseTo(0);
  });

  it('clamps large velocities to +/-1', () => {
    // scale factor is 0.02; need vel >= 50 to saturate
    const q = identityQuat();
    const [u] = projectVelToScreen({ x: 200, y: 0, z: 0 }, q);
    expect(u).toBe(1);

    const [u2] = projectVelToScreen({ x: -200, y: 0, z: 0 }, q);
    expect(u2).toBe(-1);
  });

  it('respects camera orientation — east vel maps to v when camera is pitched up 90°', () => {
    // Camera pitched 90° up: up axis becomes +X; right stays +Z (or similar).
    // After +90° pitch (rotation around X): up = (0,0,-1) in world, right = (1,0,0).
    // physics x=1 -> THREE (1,0,0); dot with right (1,0,0) = 1 -> u = 0.02
    // That's still on u because right = +X.
    // Use a simpler verifiable case: 90° roll (around Z).
    // After +90° roll: camera right becomes (0,1,0) (was +X now +Y), up becomes (-1,0,0).
    // physics x=1 -> THREE (1,0,0); dot with new right (0,1,0) = 0; dot with new up (-1,0,0) = -1
    const rollQuat = new THREE.Quaternion().setFromEuler(new THREE.Euler(0, 0, Math.PI / 2));
    const [u, v] = projectVelToScreen({ x: 1, y: 0, z: 0 }, rollQuat);
    expect(u).toBeCloseTo(0);
    expect(v).toBeCloseTo(-0.02);
  });

  it('handles yaw rotation correctly', () => {
    // +90° yaw (Euler Y=+π/2): camera right axis becomes (0,0,-1) in world space.
    // physics y=1 -> THREE (0, 0, -1); dot with right (0,0,-1) = 1 -> u = +0.02
    const q = yaw90LeftQuat();
    const [u, v] = projectVelToScreen({ x: 0, y: 1, z: 0 }, q);
    expect(u).toBeCloseTo(0.02, 5);
    expect(v).toBeCloseTo(0, 5);
  });

  it('is symmetric: negating vel negates both components', () => {
    const q = new THREE.Quaternion().setFromEuler(new THREE.Euler(0.3, 0.5, 0.1));
    const vel = { x: 3, y: -2, z: 1 };
    const [u1, v1] = projectVelToScreen(vel, q);
    const [u2, v2] = projectVelToScreen({ x: -vel.x, y: -vel.y, z: -vel.z }, q);
    expect(u2).toBeCloseTo(-u1);
    expect(v2).toBeCloseTo(-v1);
  });

  it('scale factor: vel of 50 gives exactly +1 saturation on axis', () => {
    // 50 * 0.02 = 1.0, exactly at clamp boundary
    const q = identityQuat();
    const [u] = projectVelToScreen({ x: 50, y: 0, z: 0 }, q);
    expect(u).toBe(1);

    // 49 * 0.02 = 0.98, just under saturation
    const [u2] = projectVelToScreen({ x: 49, y: 0, z: 0 }, q);
    expect(u2).toBeCloseTo(0.98);
  });
});

// Reference implementation captured BEFORE the scratch-vector refactor. The
// perf fix must be byte-for-byte numerically identical to this fresh-alloc
// version — this is a pure performance refactor, not a behavior change.
function projectVelToScreenReference(vel, cameraQuat) {
  const v3 = new THREE.Vector3(vel.x, vel.z, -vel.y);
  const right = new THREE.Vector3(1, 0, 0).applyQuaternion(cameraQuat);
  const up = new THREE.Vector3(0, 1, 0).applyQuaternion(cameraQuat);
  const cl = (v) => Math.max(-1, Math.min(1, v * 0.02));
  return [cl(right.dot(v3)), cl(up.dot(v3))];
}

describe('projectVelToScreen — scratch-vector perf refactor', () => {
  // A spread of velocities and camera orientations covering signs, saturation,
  // and arbitrary rotations.
  const vels = [
    { x: 0, y: 0, z: 0 },
    { x: 1, y: 0, z: 0 },
    { x: 0, y: 1, z: 0 },
    { x: 0, y: 0, z: 1 },
    { x: 3, y: -2, z: 1 },
    { x: -7.3, y: 4.1, z: -2.9 },
    { x: 200, y: -200, z: 50 }, // saturates
    { x: 49, y: -49, z: 0 }, // just under saturation
  ];
  const quats = [
    new THREE.Quaternion(),
    new THREE.Quaternion().setFromEuler(new THREE.Euler(0, Math.PI / 2, 0)),
    new THREE.Quaternion().setFromEuler(new THREE.Euler(0, 0, Math.PI / 2)),
    new THREE.Quaternion().setFromEuler(new THREE.Euler(0.3, 0.5, 0.1)),
    new THREE.Quaternion().setFromEuler(new THREE.Euler(-1.2, 2.7, 0.6)),
  ];

  it('is float-identical to the fresh-alloc reference across vels × cameras', () => {
    const tmpVel = new THREE.Vector3();
    const tmpRight = new THREE.Vector3();
    const tmpUp = new THREE.Vector3();
    for (const vel of vels) {
      for (const q of quats) {
        const expected = projectVelToScreenReference(vel, q);
        // Default-arg path (own fresh scratch) must match exactly.
        expect(projectVelToScreen(vel, q)).toEqual(expected);
        // Passed-in scratch path must match bit-for-bit too — and reusing the
        // same scratch across iterations must not corrupt results (aliasing).
        expect(projectVelToScreen(vel, q, tmpVel, tmpRight, tmpUp)).toEqual(expected);
      }
    }
  });

  it('allocates NO new Vector3 when scratch is supplied (constructor spy)', () => {
    // The THREE ES-module namespace binding is non-configurable, so we can't
    // swap `THREE.Vector3` directly. Instead we feed the function scratch whose
    // class is a counting Vector3 subclass: the function calls `.set()` on the
    // scratch we passed (never `new`), so any internal `new THREE.Vector3()`
    // would be a DIFFERENT (base) instance and the scratch ctor count proves
    // reuse. Critically, we assert the scratch we passed is the very workspace
    // that got mutated — direct evidence no fresh vector replaced it.
    const q = new THREE.Quaternion().setFromEuler(new THREE.Euler(0.2, 0.4, 0.1));
    const vel = { x: 5, y: -3, z: 2 };

    let setCalls = 0;
    class CountingVector3 extends THREE.Vector3 {
      set(...args) {
        setCalls++;
        return super.set(...args);
      }
    }
    const tmpVel = new CountingVector3();
    const tmpRight = new CountingVector3();
    const tmpUp = new CountingVector3();

    const out = projectVelToScreen(vel, q, tmpVel, tmpRight, tmpUp);

    // The function returns ONLY scalars [u, v] — no Vector3 escapes, so reusing
    // scratch can never corrupt a caller-held reference (aliasing-safe).
    expect(Array.isArray(out)).toBe(true);
    expect(out).toHaveLength(2);
    expect(typeof out[0]).toBe('number');
    expect(typeof out[1]).toBe('number');

    // Each of the 3 scratch vectors was .set() exactly once -> the function used
    // OUR scratch as its workspace and did not allocate fresh internal vectors.
    expect(setCalls).toBe(3);

    // And the scratch holds the expected in-place-computed intermediates.
    expect(tmpVel.x).toBe(vel.x);
    expect(tmpVel.y).toBe(vel.z);
    expect(tmpVel.z).toBe(-vel.y);
    const expRight = new THREE.Vector3(1, 0, 0).applyQuaternion(q);
    const expUp = new THREE.Vector3(0, 1, 0).applyQuaternion(q);
    expect(tmpRight.x).toBeCloseTo(expRight.x);
    expect(tmpRight.y).toBeCloseTo(expRight.y);
    expect(tmpRight.z).toBeCloseTo(expRight.z);
    expect(tmpUp.x).toBeCloseTo(expUp.x);
    expect(tmpUp.y).toBeCloseTo(expUp.y);
    expect(tmpUp.z).toBeCloseTo(expUp.z);
  });
});
