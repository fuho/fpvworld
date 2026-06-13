import { describe, it, expect } from 'vitest';
import * as THREE from 'three';
import {
  dampingAlpha, dampScalar, dampVec3, CINE_PRESETS, CineCam,
} from './cine-cam.js';

describe('dampingAlpha', () => {
  it('returns 0 for a zero delta (no movement this frame)', () => {
    expect(dampingAlpha(5, 0)).toBe(0);
  });

  it('stays in [0, 1) and rises with dt', () => {
    const a = dampingAlpha(5, 0.016);
    const b = dampingAlpha(5, 0.05);
    expect(a).toBeGreaterThan(0);
    expect(a).toBeLessThan(1);
    expect(b).toBeGreaterThan(a);
  });

  it('rises with rate at a fixed dt', () => {
    expect(dampingAlpha(10, 0.016)).toBeGreaterThan(dampingAlpha(2, 0.016));
  });

  it('clamps the delta so a long stall cannot overshoot past 1', () => {
    // dt of 10 s with a huge rate would give ~1 unclamped; clamp caps dt at 0.1.
    const a = dampingAlpha(50, 10);
    expect(a).toBeLessThan(1);
    expect(a).toBeCloseTo(dampingAlpha(50, 0.1), 12);
  });

  it('is framerate-independent: two half-steps ≈ one full step', () => {
    const rate = 6;
    const full = dampingAlpha(rate, 0.04);
    // Compose two 0.02 s damps: 1 - (1-a1)(1-a2) should equal the 0.04 s alpha.
    const half = dampingAlpha(rate, 0.02);
    const composed = 1 - (1 - half) * (1 - half);
    expect(composed).toBeCloseTo(full, 12);
  });
});

describe('dampScalar', () => {
  it('moves toward the target without overshooting in one step', () => {
    const next = dampScalar(0, 10, 5, 0.016);
    expect(next).toBeGreaterThan(0);
    expect(next).toBeLessThan(10);
  });

  it('does not move when dt is 0', () => {
    expect(dampScalar(3, 99, 5, 0)).toBe(3);
  });

  it('converges to the target over many steps', () => {
    let v = 0;
    for (let i = 0; i < 500; i++) v = dampScalar(v, 10, 5, 0.016);
    expect(v).toBeCloseTo(10, 3);
  });
});

describe('dampVec3', () => {
  it('approaches the target vector and returns the mutated current', () => {
    const cur = new THREE.Vector3(0, 0, 0);
    const tgt = new THREE.Vector3(10, 20, -30);
    const ret = dampVec3(cur, tgt, 5, 0.016);
    expect(ret).toBe(cur); // returns the same instance, mutated in place
    expect(cur.length()).toBeGreaterThan(0);
    expect(cur.distanceTo(tgt)).toBeLessThan(tgt.length());
  });

  it('stays put on a zero delta', () => {
    const cur = new THREE.Vector3(1, 2, 3);
    dampVec3(cur, new THREE.Vector3(9, 9, 9), 5, 0);
    expect(cur.x).toBe(1);
    expect(cur.y).toBe(2);
    expect(cur.z).toBe(3);
  });

  it('converges to the target over many steps', () => {
    const cur = new THREE.Vector3(0, 0, 0);
    const tgt = new THREE.Vector3(5, -5, 5);
    for (let i = 0; i < 500; i++) dampVec3(cur, tgt, 5, 0.016);
    expect(cur.distanceTo(tgt)).toBeLessThan(1e-3);
  });
});

describe('CINE_PRESETS', () => {
  it('ships the four documented beauty presets in order', () => {
    expect(CINE_PRESETS.map((p) => p.id)).toEqual(['flyby', 'orbit', 'crane', 'ground']);
    for (const p of CINE_PRESETS) {
      expect(typeof p.fn).toBe('function');
      expect(typeof p.name).toBe('string');
    }
  });
});

describe('CineCam', () => {
  it('primes onto the drone on the first update (no glide-in from origin)', () => {
    const cam = new CineCam(16 / 9);
    const pos = new THREE.Vector3(100, 5, -50);
    cam.update(pos, new THREE.Quaternion(), 0.016);
    // First frame jumps onto the composed shot, which is near the drone, not
    // marooned at the origin where the camera started.
    expect(cam.camera.position.distanceTo(pos)).toBeLessThan(60);
    expect(cam.camera.position.length()).toBeGreaterThan(0);
  });

  it('cyclePreset advances and wraps, returning the new name', () => {
    const cam = new CineCam();
    expect(cam.currentPreset().id).toBe('flyby');
    expect(cam.cyclePreset()).toBe('Slow Orbit');
    cam.cyclePreset(); // crane
    cam.cyclePreset(); // ground
    expect(cam.cyclePreset()).toBe('Fly-by'); // wrapped
  });

  it('reset returns to the first preset and re-primes', () => {
    const cam = new CineCam();
    cam.update(new THREE.Vector3(1, 1, 1), new THREE.Quaternion(), 0.016);
    cam.cyclePreset();
    cam.reset();
    expect(cam.currentPreset().id).toBe('flyby');
    expect(cam._primed).toBe(false);
  });

  it('orbit preset eye stays at the configured radius from the drone, tracking it', () => {
    const cam = new CineCam();
    cam.cyclePreset(); // -> orbit
    const pos = new THREE.Vector3(0, 10, 0);
    cam.update(pos, new THREE.Quaternion(), 0.016); // primes onto the orbit eye
    // Horizontal distance (x/z) from the drone should be the 8 m orbit radius.
    const dx = cam.camera.position.x - pos.x;
    const dz = cam.camera.position.z - pos.z;
    expect(Math.hypot(dx, dz)).toBeCloseTo(8, 5);
  });

  it('does not allocate-throw across many frames with a moving, rotating drone', () => {
    const cam = new CineCam();
    const pos = new THREE.Vector3();
    const q = new THREE.Quaternion();
    expect(() => {
      for (let i = 0; i < 240; i++) {
        pos.set(Math.sin(i * 0.1) * 20, 4 + Math.sin(i * 0.05), i * 0.5);
        q.setFromEuler(new THREE.Euler(0.2, i * 0.03, 0.1));
        cam.update(pos, q, 0.016);
        if (i % 60 === 59) cam.cyclePreset();
      }
    }).not.toThrow();
    // After all that motion the camera is finite and aiming somewhere sane.
    expect(Number.isFinite(cam.camera.position.x)).toBe(true);
    expect(Number.isFinite(cam.camera.position.y)).toBe(true);
    expect(Number.isFinite(cam.camera.position.z)).toBe(true);
  });
});
