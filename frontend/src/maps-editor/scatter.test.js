/**
 * scatter.test.js — Unit tests for scatter tool logic.
 *
 * computeScatterPoints and scatterCount are pure functions with no DOM/THREE
 * dependency, so they run fine in jsdom/vitest.
 */

import { describe, it, expect } from 'vitest';
import { computeScatterPoints, scatterCount } from './scatter.js';

// ---------------------------------------------------------------------------
// scatterCount
// ---------------------------------------------------------------------------

describe('scatterCount', () => {
  it('returns at least 1', () => {
    expect(scatterCount(1, 0.001)).toBeGreaterThanOrEqual(1);
  });

  it('caps at 200', () => {
    expect(scatterCount(100, 10)).toBe(200);
  });

  it('grows with radius', () => {
    expect(scatterCount(10, 0.02)).toBeGreaterThan(scatterCount(5, 0.02));
  });

  it('grows with density', () => {
    expect(scatterCount(10, 0.05)).toBeGreaterThan(scatterCount(10, 0.01));
  });
});

// ---------------------------------------------------------------------------
// computeScatterPoints
// ---------------------------------------------------------------------------

describe('computeScatterPoints', () => {
  it('returns the expected count of points', () => {
    const density = 0.02;
    const radius  = 10;
    const expected = scatterCount(radius, density);
    const pts = computeScatterPoints(0, 0, radius, density, 42);
    expect(pts).toHaveLength(expected);
  });

  it('all points lie within the requested radius', () => {
    const cx = 50, cz = -30, radius = 15;
    const pts = computeScatterPoints(cx, cz, radius, 0.02, 7);
    for (const pt of pts) {
      const d = Math.sqrt((pt.x - cx) ** 2 + (pt.z - cz) ** 2);
      expect(d).toBeLessThanOrEqual(radius + 1e-9);
    }
  });

  it('every point has a yaw in [0, 2π)', () => {
    const pts = computeScatterPoints(0, 0, 10, 0.02, 99);
    for (const pt of pts) {
      expect(pt.yaw).toBeGreaterThanOrEqual(0);
      expect(pt.yaw).toBeLessThan(Math.PI * 2 + 1e-9);
    }
  });

  it('every point has scale in [0.8, 1.2]', () => {
    const pts = computeScatterPoints(0, 0, 10, 0.02, 123);
    for (const pt of pts) {
      expect(pt.scale).toBeGreaterThanOrEqual(0.8 - 1e-9);
      expect(pt.scale).toBeLessThanOrEqual(1.2 + 1e-9);
    }
  });

  it('is deterministic for the same seed', () => {
    const a = computeScatterPoints(5, -5, 8, 0.02, 55);
    const b = computeScatterPoints(5, -5, 8, 0.02, 55);
    expect(a).toEqual(b);
  });

  it('differs for different seeds', () => {
    const a = computeScatterPoints(0, 0, 10, 0.02, 1);
    const b = computeScatterPoints(0, 0, 10, 0.02, 2);
    // At least one point should differ in x
    const allSame = a.every((pt, i) => pt.x === b[i]?.x && pt.z === b[i]?.z);
    expect(allSame).toBe(false);
  });

  it('honours the centre offset', () => {
    const cx = 100, cz = 200;
    const pts = computeScatterPoints(cx, cz, 5, 0.05, 1);
    // All points should be near the centre, not near origin
    for (const pt of pts) {
      expect(Math.abs(pt.x - cx)).toBeLessThan(6);
      expect(Math.abs(pt.z - cz)).toBeLessThan(6);
    }
  });
});
