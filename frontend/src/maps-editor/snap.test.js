/**
 * snap.test.js — unit tests for the grid-snap helpers in interaction.js.
 *
 * snapAxis: quantises a single axis coordinate to the nearest spacing multiple
 *           relative to the map origin.
 * snapToGrid: applies snapAxis to both X and Z of a world point.
 *
 * All tests are pure-function; no DOM or THREE dependency.
 */
import { describe, it, expect } from 'vitest';
import { snapAxis, snapToGrid } from './interaction.js';

// ---------------------------------------------------------------------------
// snapAxis
// ---------------------------------------------------------------------------

describe('snapAxis', () => {
  it('rounds down to the nearest spacing multiple', () => {
    // spacing_m=2, origin=0 — value 1.3 rounds to 2
    expect(snapAxis(1.3, 0, 2)).toBe(2);
  });

  it('rounds to the nearest spacing multiple (0.9 is closer to 0 than 2)', () => {
    // spacing_m=2, origin=0 — 0.9/2 = 0.45, Math.round(0.45) = 0, so snaps to 0
    expect(snapAxis(0.9, 0, 2)).toBe(0);
  });

  it('lands exactly on a grid node when already aligned', () => {
    expect(snapAxis(4, 0, 2)).toBe(4);
    expect(snapAxis(-6, 0, 2)).toBe(-6);
  });

  it('snaps exactly-halfway value to nearest node (JS Math.round)', () => {
    // 1.0/2 = 0.5 → Math.round(0.5) = 1 → 1*2 = 2
    expect(snapAxis(1.0, 0, 2)).toBe(2);
  });

  it('respects a non-zero origin offset', () => {
    // origin=100, spacing=2 → nearest nodes at 100, 102, 104, …
    expect(snapAxis(101.3, 100, 2)).toBe(102);
    expect(snapAxis(100.4, 100, 2)).toBe(100);
  });

  it('works with negative origins', () => {
    // origin=-10, spacing=5 → nodes at …-15, -10, -5, 0, …
    expect(snapAxis(-7, -10, 5)).toBe(-5);
    expect(snapAxis(-13, -10, 5)).toBe(-15);
  });

  it('returns the value unchanged when spacing_m is 0', () => {
    expect(snapAxis(3.7, 0, 0)).toBe(3.7);
  });

  it('returns the value unchanged when spacing_m is falsy (null)', () => {
    expect(snapAxis(3.7, 0, null)).toBe(3.7);
  });
});

// ---------------------------------------------------------------------------
// snapToGrid
// ---------------------------------------------------------------------------

describe('snapToGrid', () => {
  // Minimal MapDoc stub
  function makeDoc(spacing_m = 2, origin_x = 0, origin_z = 0) {
    return { spacing_m, origin_x, origin_z };
  }

  it('snaps X and Z to grid multiples', () => {
    const doc = makeDoc(2);
    const pt = { x: 1.3, y: 5, z: -0.9 };
    snapToGrid(pt, doc);
    expect(pt.x).toBe(2);   // 1.3 → 2
    expect(pt.z).toBe(0);   // -0.9 → 0 (closer to 0 than -2)
  });

  it('does NOT modify Y (height stays as sampled)', () => {
    const doc = makeDoc(2);
    const pt = { x: 1.1, y: 42.5, z: 1.1 };
    snapToGrid(pt, doc);
    expect(pt.y).toBe(42.5);
  });

  it('returns the same object reference it received', () => {
    const doc = makeDoc(2);
    const pt = { x: 0, y: 0, z: 0 };
    const result = snapToGrid(pt, doc);
    expect(result).toBe(pt);
  });

  it('lands placed coords on grid multiples — varied spacing', () => {
    // spacing_m = 5: placed objects must land on multiples of 5
    const doc = makeDoc(5);
    const inputs = [
      { x: 2.4, z: 12.6 },   // → (0, 15)
      { x: 7.5, z: 7.5 },    // → (10, 10)  (7.5/5=1.5, Math.round(1.5)=2 → 10)
      { x: -3,  z: -8  },    // → (-5, -10)
    ];
    const expected = [
      { x: 0,   z: 15  },
      { x: 10,  z: 10  },
      { x: -5,  z: -10 },
    ];
    for (let i = 0; i < inputs.length; i++) {
      const pt = { x: inputs[i].x, y: 0, z: inputs[i].z };
      snapToGrid(pt, doc);
      // Assert the coordinates land exactly on spacing_m multiples
      expect(pt.x % doc.spacing_m).toBeCloseTo(0, 8);
      expect(pt.z % doc.spacing_m).toBeCloseTo(0, 8);
      expect(pt.x).toBe(expected[i].x);
      expect(pt.z).toBe(expected[i].z);
    }
  });

  it('respects origin offsets on both axes', () => {
    const doc = makeDoc(4, 10, 20);
    // origin_x=10, spacing=4 → nearest nodes at 10, 14, 18, …
    // origin_z=20, spacing=4 → nearest nodes at 20, 24, 28, …
    const pt = { x: 11.9, y: 0, z: 21.5 };
    snapToGrid(pt, doc);
    expect(pt.x).toBe(10);  // 11.9 - 10 = 1.9 → Math.round(0.475)=0 → 10
    expect(pt.z).toBe(20);  // 21.5 - 20 = 1.5 → Math.round(0.375)=0 → 20
  });

  it('works with THREE.Vector3-like objects (clone pattern)', () => {
    const doc = makeDoc(3);
    // Simulate a THREE.Vector3-like object with x/y/z properties
    const pt = { x: 1.6, y: 10, z: -4.5 };
    snapToGrid(pt, doc);
    expect(pt.x % 3).toBeCloseTo(0, 8);
    expect(pt.z % 3).toBeCloseTo(0, 8);
  });
});
