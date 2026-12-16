import { describe, it, expect, beforeEach } from 'vitest';
import * as THREE from 'three';
import {
  CameraTransition,
  quinticEase,
  loadSmoothCameraPref,
  saveSmoothCameraPref,
  DEFAULT_TRANSITION_DURATION_S,
} from './camera-transition.js';

function makeCam(pos, lookAt, fov = 60, aspect = 16 / 9) {
  const cam = new THREE.PerspectiveCamera(fov, aspect, 0.05, 1500);
  cam.position.set(...pos);
  cam.lookAt(...lookAt);
  cam.updateMatrixWorld(true);
  return cam;
}

describe('quinticEase', () => {
  it('returns exact endpoints and midpoint and increases monotonically', () => {
    expect(quinticEase(-0.5)).toBe(0);
    expect(quinticEase(0)).toBe(0);
    expect(quinticEase(0.5)).toBeCloseTo(0.5, 6);
    expect(quinticEase(1)).toBe(1);
    expect(quinticEase(1.5)).toBe(1);

    let prev = -1;
    for (let i = 0; i <= 20; i++) {
      const v = quinticEase(i / 20);
      expect(v).toBeGreaterThanOrEqual(prev);
      prev = v;
    }
  });
});

describe('CameraTransition', () => {
  beforeEach(() => {
    if (typeof localStorage !== 'undefined') localStorage.clear();
  });

  it('smoothly blends position, quaternion, and FOV from camA to a live moving camB', () => {
    const ct = new CameraTransition({ enabled: true, defaultDurationS: 0.4 });
    const camA = makeCam([0, 2, 0], [0, 2, -10], 110);
    const camB = makeCam([10, 6, 10], [0, 2, 0], 60);

    expect(ct.begin(camA)).toBe(true);
    expect(ct.active).toBe(true);

    // Halfway through the 0.4s blend (quinticEase(0.5) === 0.5).
    // Also move camB live to verify the blend tracks moving targets!
    camB.position.set(20, 10, 10);
    camB.updateMatrixWorld(true);

    // Step in 4 x 0.05s increments (step clamps dt <= 0.1s).
    let out = null;
    for (let i = 0; i < 4; i++) out = ct.step(0.05, camB);
    expect(out).toBe(ct.camera);
    expect(out.position.x).toBeCloseTo(10, 4);
    expect(out.position.y).toBeCloseTo(6, 4);
    expect(out.position.z).toBeCloseTo(5, 4);
    expect(out.fov).toBeCloseTo(85, 4);

    // Finish the blend — hands control back to target camera (returns null).
    for (let i = 0; i < 4; i++) out = ct.step(0.05, camB);
    expect(out).toBeNull();
    expect(ct.active).toBe(false);
  });

  it('chains smoothly without popping when re-triggered mid-transition', () => {
    const ct = new CameraTransition({ enabled: true, defaultDurationS: 0.4 });
    const camA = makeCam([0, 0, 0], [0, 0, -1], 100);
    const camB = makeCam([10, 0, 0], [0, 0, -1], 60);
    const camC = makeCam([10, 10, 0], [0, 0, -1], 50);

    ct.begin(camA);
    // Advance halfway (t = 0.2s -> x = 5, fov = 80)
    for (let i = 0; i < 4; i++) ct.step(0.05, camB);
    expect(ct.camera.position.x).toBeCloseTo(5, 4);

    // Trigger a new switch mid-flight! Should start from (5, 0, 0), NOT camB (10, 0, 0).
    expect(ct.begin(camB)).toBe(true);
    const firstFrame = ct.step(0.001, camC);
    expect(firstFrame).toBe(ct.camera);
    expect(firstFrame.position.x).toBeCloseTo(5, 2);
    expect(firstFrame.position.y).toBeCloseTo(0, 2);
  });

  it('respects toggle disable/enable and cancels active blend immediately when disabled', () => {
    const ct = new CameraTransition({ enabled: true, defaultDurationS: DEFAULT_TRANSITION_DURATION_S });
    const camA = makeCam([0, 1, 0], [0, 1, -1], 90);
    const camB = makeCam([5, 3, 5], [0, 1, 0], 60);

    ct.begin(camA);
    expect(ct.active).toBe(true);

    expect(ct.toggle()).toBe(false);
    expect(ct.isEnabled()).toBe(false);
    expect(ct.active).toBe(false);
    expect(ct.step(0.05, camB)).toBeNull();
    expect(ct.begin(camA)).toBe(false);

    expect(ct.toggle()).toBe(true);
    expect(ct.begin(camA)).toBe(true);
  });

  it('persists preference via loadSmoothCameraPref / saveSmoothCameraPref when localStorage exists', () => {
    const store = new Map();
    const orig = globalThis.localStorage;
    globalThis.localStorage = {
      getItem: (k) => (store.has(k) ? store.get(k) : null),
      setItem: (k, v) => { store.set(k, String(v)); },
      removeItem: (k) => { store.delete(k); },
      clear: () => { store.clear(); },
    };
    try {
      expect(loadSmoothCameraPref()).toBe(true);
      saveSmoothCameraPref(false);
      expect(loadSmoothCameraPref()).toBe(false);
      saveSmoothCameraPref(true);
      expect(loadSmoothCameraPref()).toBe(true);
    } finally {
      if (orig === undefined) delete globalThis.localStorage;
      else globalThis.localStorage = orig;
    }
  });
});
