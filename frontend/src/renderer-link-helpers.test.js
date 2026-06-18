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
