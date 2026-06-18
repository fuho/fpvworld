import { describe, it, expect, beforeEach } from 'vitest';
import * as THREE from 'three';
import {
  computeSpvDroneSize,
  updateSpvForward,
  computeSpvCameraPosition,
  physicsVecToThreeLocal,
  updateSpvCamera,
} from './spv-camera-helpers.js';

// ─── computeSpvDroneSize ──────────────────────────────────────────────────────

describe('computeSpvDroneSize', () => {
  it('returns 0.6 for a very small wheelbase (floor applied)', () => {
    // 0.05 m * 1.0 * 4 = 0.2 < 0.6 → clamped to 0.6
    expect(computeSpvDroneSize(0.05, 1.0)).toBeCloseTo(0.6, 8);
  });

  it('returns the computed value when it exceeds the floor', () => {
    // 0.2 m * 1.0 * 4 = 0.8 > 0.6
    expect(computeSpvDroneSize(0.2, 1.0)).toBeCloseTo(0.8, 8);
  });

  it('scales with renderScale', () => {
    // 0.2 m * 2.0 * 4 = 1.6
    expect(computeSpvDroneSize(0.2, 2.0)).toBeCloseTo(1.6, 8);
  });

  it('applies the 0.6 floor regardless of renderScale being 0', () => {
    expect(computeSpvDroneSize(1.0, 0)).toBeCloseTo(0.6, 8);
  });

  it('returns a finite positive number for typical 5-inch wheelbase (0.22 m)', () => {
    const result = computeSpvDroneSize(0.22, 1.0);
    expect(result).toBeGreaterThan(0);
    expect(Number.isFinite(result)).toBe(true);
    // 0.22 * 4 = 0.88
    expect(result).toBeCloseTo(0.88, 8);
  });
});

// ─── updateSpvForward ─────────────────────────────────────────────────────────

describe('updateSpvForward', () => {
  let spvForward;
  beforeEach(() => {
    spvForward = new THREE.Vector3(0, 1, 0);
  });

  it('returns the same spvForward object (mutates in place)', () => {
    const identity = { x: 0, y: 0, z: 0, w: 1 };
    const result = updateSpvForward(spvForward, identity);
    expect(result).toBe(spvForward);
  });

  it('leaves spvForward unchanged for near-identity quaternion (drone facing +Y)', () => {
    // identity quat → +Y axis stays +Y after projecting z=0
    const identity = { x: 0, y: 0, z: 0, w: 1 };
    updateSpvForward(spvForward, identity);
    expect(spvForward.x).toBeCloseTo(0, 5);
    expect(spvForward.y).toBeCloseTo(1, 5);
    expect(spvForward.z).toBeCloseTo(0, 5);
  });

  it('updates forward when drone is yawed 90° CW (now facing +X in physics)', () => {
    // −90° around physics Z (right-hand: CW when viewed from above) rotates +Y to +X
    const q = new THREE.Quaternion().setFromAxisAngle(new THREE.Vector3(0, 0, 1), -Math.PI / 2);
    updateSpvForward(spvForward, { x: q.x, y: q.y, z: q.z, w: q.w });
    // After −90° yaw: forward becomes +X in physics frame
    expect(spvForward.x).toBeCloseTo(1, 4);
    expect(spvForward.y).toBeCloseTo(0, 4);
    expect(spvForward.z).toBeCloseTo(0, 5);
  });

  it('keeps the z component zero after update (horizontal plane projection)', () => {
    // 45° pitch nose-down: forward tilts away from horizontal but z should stay 0
    const q = new THREE.Quaternion().setFromAxisAngle(new THREE.Vector3(1, 0, 0), Math.PI / 4);
    updateSpvForward(spvForward, { x: q.x, y: q.y, z: q.z, w: q.w });
    expect(spvForward.z).toBeCloseTo(0, 8);
  });

  it('result is a unit vector when forward projection is large enough', () => {
    const q = new THREE.Quaternion().setFromAxisAngle(new THREE.Vector3(0, 0, 1), 1.2);
    updateSpvForward(spvForward, { x: q.x, y: q.y, z: q.z, w: q.w });
    expect(spvForward.length()).toBeCloseTo(1, 5);
  });

  it('does NOT update forward when drone is fully inverted (z-projected length near zero)', () => {
    // 90° rotation around physics X → +Y (forward) maps to +Z (up in physics)
    // Projecting Z=0 removes all of it → fwd.lengthSq ≈ 0 → spvForward unchanged
    const q = new THREE.Quaternion().setFromAxisAngle(new THREE.Vector3(1, 0, 0), -Math.PI / 2);
    const before = spvForward.clone();
    updateSpvForward(spvForward, { x: q.x, y: q.y, z: q.z, w: q.w });
    expect(spvForward.x).toBeCloseTo(before.x, 5);
    expect(spvForward.y).toBeCloseTo(before.y, 5);
  });
});

// ─── computeSpvCameraPosition ─────────────────────────────────────────────────

describe('computeSpvCameraPosition', () => {
  it('returns a THREE.Vector3', () => {
    const pos = { x: 0, y: 0, z: 0 };
    const fwd = new THREE.Vector3(0, 1, 0);
    const result = computeSpvCameraPosition(pos, fwd, 1.0);
    expect(result).toBeInstanceOf(THREE.Vector3);
  });

  it('places camera two drone-sizes behind along forward axis', () => {
    const pos = { x: 0, y: 10, z: 0 };
    const fwd = new THREE.Vector3(0, 1, 0); // drone facing +Y
    const droneSize = 1.0;
    const result = computeSpvCameraPosition(pos, fwd, droneSize);
    // x = 0, y = 10 - 1*2 = 8, z = 0 + 1 = 1
    expect(result.x).toBeCloseTo(0, 8);
    expect(result.y).toBeCloseTo(8, 8);
    expect(result.z).toBeCloseTo(1, 8);
  });

  it('places camera one drone-size above in physics Z', () => {
    const pos = { x: 5, y: 5, z: 3 };
    const fwd = new THREE.Vector3(1, 0, 0); // facing +X
    const droneSize = 0.8;
    const result = computeSpvCameraPosition(pos, fwd, droneSize);
    // x = 5 - 1*0.8*2=3.4, y=5-0*0.8*2=5, z=3+0.8=3.8
    expect(result.x).toBeCloseTo(5 - 1.6, 6);
    expect(result.y).toBeCloseTo(5, 8);
    expect(result.z).toBeCloseTo(3.8, 6);
  });
});

// ─── physicsVecToThreeLocal ───────────────────────────────────────────────────

describe('physicsVecToThreeLocal', () => {
  it('maps physics (x,y,z) → three (x, z, -y)', () => {
    const target = new THREE.Vector3();
    physicsVecToThreeLocal({ x: 1, y: 2, z: 3 }, target);
    expect(target.x).toBeCloseTo(1, 8);
    expect(target.y).toBeCloseTo(3, 8);  // physics z → three y
    expect(target.z).toBeCloseTo(-2, 8); // physics y → three -z
  });

  it('returns the target object (mutates and returns)', () => {
    const target = new THREE.Vector3();
    const result = physicsVecToThreeLocal({ x: 0, y: 0, z: 0 }, target);
    expect(result).toBe(target);
  });

  it('handles zero vector', () => {
    const target = new THREE.Vector3();
    physicsVecToThreeLocal({ x: 0, y: 0, z: 0 }, target);
    expect(target.x).toBeCloseTo(0, 8);
    expect(target.y).toBeCloseTo(0, 8);
    expect(target.z).toBeCloseTo(0, 8);
  });
});

// ─── updateSpvCamera ─────────────────────────────────────────────────────────

describe('updateSpvCamera', () => {
  let spvCam, spvForward, meshPos;
  beforeEach(() => {
    spvCam = new THREE.PerspectiveCamera(60, 16 / 9, 0.01, 1200);
    spvCam.position.set(0, 5, 5); // start somewhere
    spvForward = new THREE.Vector3(0, 1, 0);
    meshPos = new THREE.Vector3(0, 0, 0); // drone at origin in three.js coords
  });

  it('mutates spvCam.position (lerps toward computed target)', () => {
    const posBefore = spvCam.position.clone();
    updateSpvCamera(
      spvCam, spvForward,
      { x: 0, y: 0, z: 0 }, // dronePosition
      { x: 0, y: 0, z: 0, w: 1 }, // orientation (identity)
      0.22, 1.0, meshPos,
    );
    // After lerp at 0.15 the position must have moved
    expect(spvCam.position.distanceTo(posBefore)).toBeGreaterThan(0);
  });

  it('sets spvCam.up to (0, 1, 0)', () => {
    updateSpvCamera(
      spvCam, spvForward,
      { x: 0, y: 0, z: 0 },
      { x: 0, y: 0, z: 0, w: 1 },
      0.22, 1.0, meshPos,
    );
    expect(spvCam.up.x).toBeCloseTo(0, 8);
    expect(spvCam.up.y).toBeCloseTo(1, 8);
    expect(spvCam.up.z).toBeCloseTo(0, 8);
  });

  it('mutates spvForward in place', () => {
    const before = spvForward.clone();
    // Rotate 45° yaw so forward changes
    const q = new THREE.Quaternion().setFromAxisAngle(new THREE.Vector3(0, 0, 1), Math.PI / 4);
    updateSpvCamera(
      spvCam, spvForward,
      { x: 0, y: 0, z: 0 },
      { x: q.x, y: q.y, z: q.z, w: q.w },
      0.22, 1.0, meshPos,
    );
    expect(spvForward.distanceTo(before)).toBeGreaterThan(0.01);
  });

  it('larger wheelbase keeps camera further from drone', () => {
    const spvCamSmall = new THREE.PerspectiveCamera(60, 1, 0.01, 1200);
    spvCamSmall.position.set(100, 100, 100);
    const spvCamLarge = spvCamSmall.clone();
    const fwdSmall = new THREE.Vector3(0, 1, 0);
    const fwdLarge = new THREE.Vector3(0, 1, 0);
    const dronePos = { x: 0, y: 0, z: 0 };
    const orientation = { x: 0, y: 0, z: 0, w: 1 };

    // Run many iterations so lerp converges
    for (let i = 0; i < 200; i++) {
      updateSpvCamera(spvCamSmall, fwdSmall, dronePos, orientation, 0.1, 1.0, meshPos);
      updateSpvCamera(spvCamLarge, fwdLarge, dronePos, orientation, 0.5, 1.0, meshPos);
    }
    const distSmall = spvCamSmall.position.distanceTo(meshPos);
    const distLarge = spvCamLarge.position.distanceTo(meshPos);
    expect(distLarge).toBeGreaterThan(distSmall);
  });
});

// ─── per-frame allocation proof ───────────────────────────────────────────────
//
// The refactored module uses module-level scratch objects instead of allocating
// new THREE.Quaternion / THREE.Vector3 on every call. These tests verify that
// the scratch-reuse approach does not break numerical correctness across
// multiple consecutive calls — the key aliasing risk.

describe('SPV helpers — scratch reuse correctness (no-alloc proof)', () => {
  it('updateSpvForward gives consistent results across multiple calls', () => {
    const fwd = new THREE.Vector3(0, 1, 0);
    // Identity orientation → forward stays (0, 1, 0)
    updateSpvForward(fwd, { x: 0, y: 0, z: 0, w: 1 });
    expect(fwd.x).toBeCloseTo(0, 6);
    expect(fwd.y).toBeCloseTo(1, 6);
    expect(fwd.z).toBeCloseTo(0, 6);

    // 90° yaw (z-axis) → forward becomes (-1, 0, 0) projected onto xy plane
    const q = new THREE.Quaternion().setFromAxisAngle(new THREE.Vector3(0, 0, 1), Math.PI / 2);
    updateSpvForward(fwd, { x: q.x, y: q.y, z: q.z, w: q.w });
    // After 90° yaw: physics +Y maps to -X in the horizontal plane
    expect(fwd.lengthSq()).toBeCloseTo(1, 4); // unit vector
  });

  it('computeSpvCameraPosition: two successive calls produce correct independent results', () => {
    const fwd1 = new THREE.Vector3(0, 1, 0);
    const fwd2 = new THREE.Vector3(1, 0, 0);
    const pos = { x: 0, y: 10, z: 0 };

    const r1 = computeSpvCameraPosition(pos, fwd1, 1.0);
    // r1: x=0, y=10-2=8, z=1
    const r1x = r1.x, r1y = r1.y, r1z = r1.z;

    const r2 = computeSpvCameraPosition(pos, fwd2, 1.0);
    // r2: x=0-2=-2, y=10, z=1 — scratch is now r2's values

    // r2 values are correct
    expect(r2.x).toBeCloseTo(-2, 6);
    expect(r2.y).toBeCloseTo(10, 6);
    expect(r2.z).toBeCloseTo(1, 6);

    // r1 was a live reference to the scratch, now overwritten — this is documented
    // behavior (consume synchronously). The values we captured before r2 were correct.
    expect(r1x).toBeCloseTo(0, 6);
    expect(r1y).toBeCloseTo(8, 6);
    expect(r1z).toBeCloseTo(1, 6);
  });

  it('updateSpvCamera produces correct camera position after 60 consecutive calls', () => {
    const cam = new THREE.PerspectiveCamera(60, 1, 0.01, 1200);
    cam.position.set(0, 0, 100);
    const fwd = new THREE.Vector3(0, 1, 0);
    const dronePos = { x: 0, y: 0, z: 5 };
    const ori = { x: 0, y: 0, z: 0, w: 1 };
    const target = new THREE.Vector3(0, 0, 5);

    // Simulate 60 frames at 60 Hz; camera should converge toward the target position
    for (let i = 0; i < 60; i++) {
      updateSpvCamera(cam, fwd, dronePos, ori, 0.22, 1.0, target);
    }

    // Camera should have moved significantly from start (was 100 units away)
    expect(cam.position.z).toBeLessThan(50); // lerp converged at least halfway
    expect(Number.isFinite(cam.position.x)).toBe(true);
    expect(Number.isFinite(cam.position.y)).toBe(true);
    expect(Number.isFinite(cam.position.z)).toBe(true);
  });
});
