import { describe, it, expect } from 'vitest';
import * as THREE from 'three';
import {
  normalizeCameraConfig,
  formatAspect,
  makeFpvCamera,
  applyFpvProjection,
} from './fpv-camera-helpers.js';

// ─── normalizeCameraConfig ────────────────────────────────────────────────────

describe('normalizeCameraConfig', () => {
  it('returns all defaults when camera is undefined', () => {
    const result = normalizeCameraConfig(undefined);
    expect(result.fovDeg).toBe(120);
    expect(result.format).toBe('screen');
    expect(result.angleDeg).toBe(30);
  });

  it('returns all defaults for an empty object', () => {
    const result = normalizeCameraConfig({});
    expect(result.fovDeg).toBe(120);
    expect(result.format).toBe('screen');
    expect(result.angleDeg).toBe(30);
  });

  it('accepts a partial config and fills the rest with defaults', () => {
    const result = normalizeCameraConfig({ fov_deg: 90 });
    expect(result.fovDeg).toBe(90);
    expect(result.format).toBe('screen');
    expect(result.angleDeg).toBe(30);
  });

  it('accepts a complete config', () => {
    const result = normalizeCameraConfig({ fov_deg: 155, format: '4:3', angle_deg: 20 });
    expect(result.fovDeg).toBe(155);
    expect(result.format).toBe('4:3');
    expect(result.angleDeg).toBe(20);
  });

  it('accepts 16:9 as a valid format', () => {
    const result = normalizeCameraConfig({ format: '16:9' });
    expect(result.format).toBe('16:9');
  });

  it('maps an unknown format string to "screen"', () => {
    const result = normalizeCameraConfig({ format: '21:9' });
    expect(result.format).toBe('screen');
  });

  it('maps a numeric fov_deg=0 to 0 (not the default)', () => {
    const result = normalizeCameraConfig({ fov_deg: 0 });
    expect(result.fovDeg).toBe(0);
  });

  it('maps a non-finite fov_deg (NaN) to the default 120', () => {
    const result = normalizeCameraConfig({ fov_deg: NaN });
    expect(result.fovDeg).toBe(120);
  });
});

// ─── formatAspect ────────────────────────────────────────────────────────────

describe('formatAspect', () => {
  it('returns 4/3 for "4:3"', () => {
    expect(formatAspect('4:3')).toBeCloseTo(4 / 3, 10);
  });

  it('returns 16/9 for "16:9"', () => {
    expect(formatAspect('16:9')).toBeCloseTo(16 / 9, 10);
  });

  it('returns null for "screen"', () => {
    expect(formatAspect('screen')).toBeNull();
  });

  it('returns null for an unknown format', () => {
    expect(formatAspect('21:9')).toBeNull();
  });

  it('returns null for undefined', () => {
    expect(formatAspect(undefined)).toBeNull();
  });
});

// ─── makeFpvCamera ────────────────────────────────────────────────────────────

describe('makeFpvCamera', () => {
  it('returns a THREE.PerspectiveCamera', () => {
    const cam = makeFpvCamera(undefined, 1920, 1080);
    expect(cam).toBeInstanceOf(THREE.PerspectiveCamera);
  });

  it('stores fovDeg in userData', () => {
    const cam = makeFpvCamera({ fov_deg: 140 }, 1920, 1080);
    expect(cam.userData.fovDeg).toBe(140);
  });

  it('stores format in userData', () => {
    const cam = makeFpvCamera({ format: '4:3' }, 1920, 1080);
    expect(cam.userData.format).toBe('4:3');
  });

  it('sets near to 0.003', () => {
    const cam = makeFpvCamera(undefined, 1920, 1080);
    expect(cam.near).toBeCloseTo(0.003, 6);
  });

  it('sets far to 1200', () => {
    const cam = makeFpvCamera(undefined, 1920, 1080);
    expect(cam.far).toBe(1200);
  });

  it('produces a positive, finite fov after construction', () => {
    const cam = makeFpvCamera(undefined, 1920, 1080);
    expect(cam.fov).toBeGreaterThan(0);
    expect(Number.isFinite(cam.fov)).toBe(true);
  });
});

// ─── applyFpvProjection ───────────────────────────────────────────────────────

describe('applyFpvProjection', () => {
  function makeTestCam(fovDeg, format) {
    const cam = new THREE.PerspectiveCamera(60, 1, 0.003, 1200);
    cam.userData.fovDeg = fovDeg;
    cam.userData.format = format;
    return cam;
  }

  it('resulting fov is finite, positive, and less than 180', () => {
    const cam = makeTestCam(120, 'screen');
    applyFpvProjection(cam, 1920, 1080);
    expect(Number.isFinite(cam.fov)).toBe(true);
    expect(cam.fov).toBeGreaterThan(0);
    expect(cam.fov).toBeLessThan(180);
  });

  it('uses fixed 4:3 aspect when format is "4:3"', () => {
    const cam = makeTestCam(120, '4:3');
    applyFpvProjection(cam, 1920, 1080);
    expect(cam.aspect).toBeCloseTo(4 / 3, 6);
  });

  it('uses viewport aspect when format is "screen"', () => {
    const cam = makeTestCam(120, 'screen');
    applyFpvProjection(cam, 1920, 1080);
    expect(cam.aspect).toBeCloseTo(1920 / 1080, 6);
  });

  it('wider diagonal FOV produces wider vertical FOV (same aspect)', () => {
    const camNarrow = makeTestCam(90, '4:3');
    const camWide = makeTestCam(120, '4:3');
    applyFpvProjection(camNarrow, 1920, 1080);
    applyFpvProjection(camWide, 1920, 1080);
    expect(camWide.fov).toBeGreaterThan(camNarrow.fov);
  });

  it('120° diagonal with 4:3 gives a vertical FOV in a reasonable range', () => {
    const cam = makeTestCam(120, '4:3');
    applyFpvProjection(cam, 1920, 1080);
    // Diagonal to vertical conversion — expect something roughly 80–100°
    expect(cam.fov).toBeGreaterThan(60);
    expect(cam.fov).toBeLessThan(120);
  });

  it('calls updateProjectionMatrix so the matrix reflects the new fov', () => {
    const cam = makeTestCam(120, 'screen');
    applyFpvProjection(cam, 1920, 1080);
    // projectionMatrix.elements[5] = 1/tan(fovY/2) in THREE's column-major layout
    const expectedF = 1 / Math.tan(THREE.MathUtils.degToRad(cam.fov) / 2);
    expect(cam.projectionMatrix.elements[5]).toBeCloseTo(expectedF, 4);
  });
});
