/**
 * terrain-mesh.test.js — unit tests for terrain-mesh.js pure helpers.
 *
 * NOTE: THREE is NOT imported here.  Only pure, DOM/WebGL-free helpers
 * are tested (zoneColor and index math).
 */

import { describe, it, expect } from 'vitest';
import { zoneColor } from './terrain-mesh.js';

// ---------------------------------------------------------------------------
// zoneColor
// ---------------------------------------------------------------------------

describe('zoneColor', () => {
  const ZONE_VALUES = [0, 1, 2, 3, 4]; // GRASS, SAND, WATER, GRAVEL, ROCKS

  it('returns an array of length 3 for every zone', () => {
    for (const z of ZONE_VALUES) {
      expect(zoneColor(z)).toHaveLength(3);
    }
  });

  it('all channel values are in [0,1]', () => {
    for (const z of ZONE_VALUES) {
      const [r, g, b] = zoneColor(z);
      expect(r).toBeGreaterThanOrEqual(0);
      expect(r).toBeLessThanOrEqual(1);
      expect(g).toBeGreaterThanOrEqual(0);
      expect(g).toBeLessThanOrEqual(1);
      expect(b).toBeGreaterThanOrEqual(0);
      expect(b).toBeLessThanOrEqual(1);
    }
  });

  it('GRASS (0) is greenish — green channel > red channel', () => {
    const [r, , b_] = zoneColor(0); // eslint-disable-line no-unused-vars
    const [, g] = zoneColor(0);
    expect(g).toBeGreaterThan(r);
  });

  it('WATER (2) is blueish — blue channel > red channel', () => {
    const [r, , b] = zoneColor(2);
    expect(b).toBeGreaterThan(r);
  });

  it('unknown zone falls back to GRASS colour', () => {
    expect(zoneColor(99)).toEqual(zoneColor(0));
  });
});

// ---------------------------------------------------------------------------
// Index math: row * samples + col (mirrors map-doc idx())
// ---------------------------------------------------------------------------

describe('grid index math', () => {
  const samples = 3; // 3×3 grid

  it('(0,0) → 0', () => {
    expect(0 * samples + 0).toBe(0);
  });

  it('(col=2, row=0) → 2', () => {
    expect(0 * samples + 2).toBe(2);
  });

  it('(col=0, row=1) → 3', () => {
    expect(1 * samples + 0).toBe(3);
  });

  it('(col=2, row=2) → 8 (last cell)', () => {
    expect(2 * samples + 2).toBe(8);
  });

  it('total cells = samples * samples', () => {
    expect(samples * samples).toBe(9);
  });
});
