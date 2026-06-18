// Characterization tests for world-layout-math.js
// Pure geometry/math helpers extracted from world-layout.js.
// These tests pin the current outputs BEFORE extraction so any accidental
// logic change is caught immediately.

import { describe, it, expect } from 'vitest';
import { anchorWorld, range, makeGroundHSampler } from './world-layout-math.js';

// ---------------------------------------------------------------------------
// anchorWorld
// ---------------------------------------------------------------------------
// Converts a pole-local anchor point [ax, ay, az] to world-space three-frame
// coordinates, given the pole placement { px, py, z, yaw }.
//
// Physics frame: x east, y north, z up.
// Three frame:   x east, z south (=-py), y up (=z).
//
// Formula (from world-layout.js line 565-568):
//   worldX = px + ax*cos(yaw) + az*sin(yaw)
//   worldY = z + ay
//   worldZ = -py + (-ax*sin(yaw) + az*cos(yaw))
// ---------------------------------------------------------------------------
describe('anchorWorld', () => {
  it('yaw=0: local x stays x, local z maps to world -z (y=forward in physics)', () => {
    const placement = { px: 0, py: 0, z: 0, yaw: 0 };
    const result = anchorWorld(placement, [1, 0, 0]);
    // ax=1 → worldX += 1*cos(0)=1, worldZ += -1*sin(0)=0
    expect(result[0]).toBeCloseTo(1, 6);
    expect(result[1]).toBeCloseTo(0, 6);
    expect(result[2]).toBeCloseTo(0, 6);
  });

  it('yaw=0: ay maps directly to world Y (up)', () => {
    const placement = { px: 0, py: 0, z: 5, yaw: 0 };
    const result = anchorWorld(placement, [0, 3, 0]);
    expect(result[0]).toBeCloseTo(0, 6);
    expect(result[1]).toBeCloseTo(8, 6); // z + ay = 5 + 3
    expect(result[2]).toBeCloseTo(0, 6);
  });

  it('yaw=0: az maps to world -Z (south in three frame)', () => {
    const placement = { px: 0, py: 0, z: 0, yaw: 0 };
    const result = anchorWorld(placement, [0, 0, 2]);
    // az=2 → worldX += 2*sin(0)=0, worldZ += 2*cos(0)=2
    expect(result[0]).toBeCloseTo(0, 6);
    expect(result[1]).toBeCloseTo(0, 6);
    expect(result[2]).toBeCloseTo(2, 6);
  });

  it('yaw=PI/2: local x maps to world -Z', () => {
    const placement = { px: 0, py: 0, z: 0, yaw: Math.PI / 2 };
    const result = anchorWorld(placement, [1, 0, 0]);
    // cos(PI/2)≈0, sin(PI/2)≈1
    // worldX = 0 + 1*0 + 0*1 = 0
    // worldZ = 0 + (-1*1 + 0*0) = -1
    expect(result[0]).toBeCloseTo(0, 5);
    expect(result[1]).toBeCloseTo(0, 5);
    expect(result[2]).toBeCloseTo(-1, 5);
  });

  it('yaw=PI/2: local az maps to world X', () => {
    const placement = { px: 0, py: 0, z: 0, yaw: Math.PI / 2 };
    const result = anchorWorld(placement, [0, 0, 2]);
    // worldX = 0 + 0*cos(PI/2) + 2*sin(PI/2) = 0 + 0 + 2 = 2
    // worldZ = 0 + (-0*sin(PI/2) + 2*cos(PI/2)) = 0 + 0 = 0
    expect(result[0]).toBeCloseTo(2, 5);
    expect(result[1]).toBeCloseTo(0, 5);
    expect(result[2]).toBeCloseTo(0, 5);
  });

  it('placement offset: px/py/z translate the result', () => {
    const placement = { px: 10, py: 20, z: 5, yaw: 0 };
    const result = anchorWorld(placement, [0, 0, 0]);
    // anchor at local origin → world = (px, z, -py)
    expect(result[0]).toBeCloseTo(10, 6);
    expect(result[1]).toBeCloseTo(5, 6);
    expect(result[2]).toBeCloseTo(-20, 6);
  });

  it('combines all components: non-trivial placement + anchor', () => {
    const placement = { px: 5, py: 3, z: 2, yaw: Math.PI / 4 };
    const [ax, ay, az] = [1, 1, 1];
    const c = Math.cos(Math.PI / 4), s = Math.sin(Math.PI / 4);
    const expected = [
      5 + ax * c + az * s,
      2 + ay,
      -3 + (-ax * s + az * c),
    ];
    const result = anchorWorld(placement, [ax, ay, az]);
    expect(result[0]).toBeCloseTo(expected[0], 5);
    expect(result[1]).toBeCloseTo(expected[1], 5);
    expect(result[2]).toBeCloseTo(expected[2], 5);
  });

  it('yaw=PI: local x points west', () => {
    const placement = { px: 0, py: 0, z: 0, yaw: Math.PI };
    const result = anchorWorld(placement, [1, 0, 0]);
    // cos(PI)=-1, sin(PI)≈0
    expect(result[0]).toBeCloseTo(-1, 5);
    expect(result[2]).toBeCloseTo(0, 5);
  });

  it('zero anchor at zero placement returns three-frame origin (0, z, -py)', () => {
    const placement = { px: 0, py: 0, z: 0, yaw: 0 };
    const result = anchorWorld(placement, [0, 0, 0]);
    expect(result).toEqual([0, 0, 0]);
  });
});

// ---------------------------------------------------------------------------
// range
// ---------------------------------------------------------------------------
// Scales a [0,1) RNG output to [lo, hi).
// Formula: lo + rng() * (hi - lo)
// ---------------------------------------------------------------------------
describe('range', () => {
  it('rng()=0 returns lo', () => {
    const mockRng = () => 0;
    expect(range(mockRng, 5, 10)).toBe(5);
  });

  it('rng()=1 returns hi (edge of range)', () => {
    const mockRng = () => 1;
    expect(range(mockRng, 5, 10)).toBe(10);
  });

  it('rng()=0.5 returns midpoint', () => {
    const mockRng = () => 0.5;
    expect(range(mockRng, 0, 10)).toBe(5);
  });

  it('negative range: lo=-1, hi=1, rng=0.5 returns 0', () => {
    const mockRng = () => 0.5;
    expect(range(mockRng, -1, 1)).toBeCloseTo(0, 6);
  });

  it('lo=hi returns lo regardless of rng', () => {
    const mockRng = () => 0.7;
    expect(range(mockRng, 3, 3)).toBe(3);
  });

  it('fractional bounds: lo=0.1, hi=0.9, rng=0.5 returns 0.5', () => {
    const mockRng = () => 0.5;
    expect(range(mockRng, 0.1, 0.9)).toBeCloseTo(0.5, 6);
  });

  it('is called exactly once per invocation', () => {
    let calls = 0;
    const mockRng = () => { calls++; return 0.5; };
    range(mockRng, 0, 1);
    expect(calls).toBe(1);
  });

  it('range(-0.2, 0.2): rng=0 returns -0.2 (used in hamlet for heading variation)', () => {
    const mockRng = () => 0;
    expect(range(mockRng, -0.2, 0.2)).toBeCloseTo(-0.2, 6);
  });
});

// ---------------------------------------------------------------------------
// makeGroundHSampler
// ---------------------------------------------------------------------------
// Factory that creates a bilinear height-lookup closure from a terrain object.
// Pure: same terrain → same outputs; no external state.
// ---------------------------------------------------------------------------
describe('makeGroundHSampler', () => {
  // 3×3 grid, spacing=10m → covers 20m×20m centred at origin.
  // Heights (row-major):
  //   Row 0 (y=-10): [0, 1, 2]
  //   Row 1 (y=  0): [3, 4, 5]
  //   Row 2 (y=+10): [6, 7, 8]
  function makeTerrain() {
    return {
      cols: 3,
      spacing_m: 10,
      width_m: 20,
      heights: new Float32Array([0, 1, 2, 3, 4, 5, 6, 7, 8]),
      water_level_m: -1.0,
    };
  }

  it('centre (0,0) → bilinear h=4', () => {
    const gh = makeGroundHSampler(makeTerrain());
    expect(gh(0, 0)).toBeCloseTo(4, 5);
  });

  it('corner (-10,-10) → h=0', () => {
    const gh = makeGroundHSampler(makeTerrain());
    expect(gh(-10, -10)).toBeCloseTo(0, 5);
  });

  it('corner (10,10) → clamped near h=8', () => {
    const gh = makeGroundHSampler(makeTerrain());
    expect(gh(10, 10)).toBeGreaterThan(7.99);
    expect(gh(10, 10)).toBeLessThan(8.01);
  });

  it('midpoint along x at y=0 → linear interpolation h=4.5', () => {
    const gh = makeGroundHSampler(makeTerrain());
    expect(gh(5, 0)).toBeCloseTo(4.5, 4);
  });

  it('midpoint along y at x=0 → linear interpolation h=5.5', () => {
    const gh = makeGroundHSampler(makeTerrain());
    expect(gh(0, 5)).toBeCloseTo(5.5, 4);
  });

  it('bilinear centre of 4-node cell is average of corners (0,1,3,4 → 2)', () => {
    const gh = makeGroundHSampler(makeTerrain());
    expect(gh(-5, -5)).toBeCloseTo(2, 4);
  });

  it('clamps out-of-bounds to nearest edge', () => {
    const gh = makeGroundHSampler(makeTerrain());
    const edgePos = gh(10, 10);
    expect(gh(9999, 9999)).toBeCloseTo(edgePos, 3);
    const edgeNeg = gh(-10, -10);
    expect(gh(-9999, -9999)).toBeCloseTo(edgeNeg, 3);
  });

  it('supports legacy terrain.samples instead of cols', () => {
    const t = {
      samples: 3, // legacy field name
      spacing_m: 10,
      size_m: 20, // legacy field name
      heights: new Float32Array([0, 1, 2, 3, 4, 5, 6, 7, 8]),
    };
    const gh = makeGroundHSampler(t);
    expect(gh(0, 0)).toBeCloseTo(4, 5);
  });
});
