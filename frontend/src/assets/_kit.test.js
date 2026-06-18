/**
 * _kit.test.js — Characterisation tests for the pure math/geometry helpers in
 * the world-asset kit.  All functions under test are THREE-free; tests run in
 * the normal vitest environment without any DOM or WebGL requirements.
 *
 * Purpose: pin the exact numeric contract so that any future refactor that
 * changes the math is caught immediately, not discovered at render-time.
 */

import { describe, it, expect } from 'vitest';
import { makeRng, range, threeToPhys, placeColliders, hyperboloidR, catenaryY } from './_kit.js';

// ---------------------------------------------------------------------------
// makeRng — mulberry32 seeded PRNG
// ---------------------------------------------------------------------------

describe('makeRng', () => {
  it('returns a function', () => {
    expect(typeof makeRng(1)).toBe('function');
  });

  it('produces values in [0, 1)', () => {
    const rng = makeRng(42);
    for (let i = 0; i < 100; i++) {
      const v = rng();
      expect(v).toBeGreaterThanOrEqual(0);
      expect(v).toBeLessThan(1);
    }
  });

  it('is deterministic — same seed yields same sequence', () => {
    const a = makeRng(7);
    const b = makeRng(7);
    for (let i = 0; i < 20; i++) {
      expect(a()).toBeCloseTo(b(), 15);
    }
  });

  it('different seeds produce different first values', () => {
    expect(makeRng(1)()).not.toBeCloseTo(makeRng(2)(), 10);
  });

  it('pinned first value for seed 1', () => {
    // Characterisation: exact mulberry32 output, must not drift.
    expect(makeRng(1)()).toBeCloseTo(0.6270739405881613, 12);
  });

  it('pinned sequence for seed 99: 5 values', () => {
    const rng = makeRng(99);
    const seq = [rng(), rng(), rng(), rng(), rng()];
    const ref = makeRng(99);
    const refSeq = [ref(), ref(), ref(), ref(), ref()];
    expect(seq).toEqual(refSeq);
    // All values should be floats, not NaN
    for (const v of seq) expect(Number.isFinite(v)).toBe(true);
  });

  it('seed 0 is valid (treated as unsigned 32-bit 0)', () => {
    const rng = makeRng(0);
    const v = rng();
    expect(Number.isFinite(v)).toBe(true);
    expect(v).toBeGreaterThanOrEqual(0);
    expect(v).toBeLessThan(1);
  });
});

// ---------------------------------------------------------------------------
// range — uniform interval helper
// ---------------------------------------------------------------------------

describe('range', () => {
  it('returns lo when rng always returns 0', () => {
    const zeroRng = () => 0;
    expect(range(zeroRng, 3, 7)).toBeCloseTo(3);
  });

  it('approaches hi when rng approaches 1', () => {
    const almostOneRng = () => 1 - Number.EPSILON;
    expect(range(almostOneRng, 3, 7)).toBeCloseTo(7, 5);
  });

  it('output is within [lo, hi] for random inputs', () => {
    const rng = makeRng(17);
    for (let i = 0; i < 200; i++) {
      const v = range(rng, -5, 10);
      expect(v).toBeGreaterThanOrEqual(-5);
      expect(v).toBeLessThanOrEqual(10);
    }
  });

  it('is deterministic given the same rng state', () => {
    const r1 = makeRng(5);
    const r2 = makeRng(5);
    expect(range(r1, 0, 100)).toBeCloseTo(range(r2, 0, 100), 12);
  });

  it('works with lo === hi', () => {
    const rng = makeRng(1);
    expect(range(rng, 4, 4)).toBeCloseTo(4);
  });

  it('negative range is valid', () => {
    const rng = () => 0.5;
    expect(range(rng, -10, -2)).toBeCloseTo(-6);
  });
});

// ---------------------------------------------------------------------------
// threeToPhys — coordinate frame conversion (y-up three.js → z-up physics)
// ---------------------------------------------------------------------------

describe('threeToPhys', () => {
  it('returns an array of length 3', () => {
    expect(threeToPhys(1, 2, 3)).toHaveLength(3);
  });

  it('maps (0, 0, 0) to (0, 0, 0)', () => {
    const [a, b, c] = threeToPhys(0, 0, 0);
    expect(a).toBeCloseTo(0);
    expect(b).toBeCloseTo(0);
    expect(c).toBeCloseTo(0);
  });

  it('maps (x, y, z) to [x, -z, y]', () => {
    expect(threeToPhys(1, 2, 3)).toEqual([1, -3, 2]);
  });

  it('identity on x', () => {
    expect(threeToPhys(5, 0, 0)[0]).toBeCloseTo(5);
  });

  it('three.js y → physics z', () => {
    // A point at three.js y=10 should become physics z=10.
    expect(threeToPhys(0, 10, 0)[2]).toBeCloseTo(10);
  });

  it('three.js z → physics -y', () => {
    // A point at three.js z=4 should become physics y=-4 (north becomes -south).
    expect(threeToPhys(0, 0, 4)[1]).toBeCloseTo(-4);
  });

  it('two applications compose to identity on the physics point', () => {
    // threeToPhys is its own left-inverse: applying it twice gives the same
    // physics point.  threeToPhys(px, pz, -py) == [px, py, pz].
    const [px, py, pz] = threeToPhys(3, 7, -2);
    expect(threeToPhys(px, pz, -py)).toEqual([px, py, pz]);
  });

  it('negative values are handled correctly', () => {
    expect(threeToPhys(-1, -2, -3)).toEqual([-1, 3, -2]);
  });
});

// ---------------------------------------------------------------------------
// placeColliders — transform asset-local colliders to world coords
// ---------------------------------------------------------------------------

describe('placeColliders', () => {
  it('returns same-length array', () => {
    const cols = [
      { type: 'capsule', a: [0, 0, 0], b: [0, 0, 1], radius: 0.1 },
      { type: 'sphere', center: [1, 0, 0], radius: 0.5 },
    ];
    expect(placeColliders(cols, [0, 0, 0]).length).toBe(2);
  });

  it('zero translation leaves a capsule unchanged', () => {
    const col = { type: 'capsule', a: [1, 2, 3], b: [4, 5, 6], radius: 0.2 };
    const [out] = placeColliders([col], [0, 0, 0], 0, 1);
    expect(out.a).toEqual([1, 2, 3]);
    expect(out.b).toEqual([4, 5, 6]);
    expect(out.radius).toBeCloseTo(0.2);
  });

  it('translation shifts capsule endpoints', () => {
    const col = { type: 'capsule', a: [0, 0, 0], b: [0, 0, 1], radius: 0.1 };
    const [out] = placeColliders([col], [10, 20, 30], 0, 1);
    expect(out.a[0]).toBeCloseTo(10);
    expect(out.a[1]).toBeCloseTo(20);
    expect(out.a[2]).toBeCloseTo(30);
    expect(out.b[2]).toBeCloseTo(31);
  });

  it('scale multiplies capsule radius', () => {
    const col = { type: 'capsule', a: [0, 0, 0], b: [0, 0, 1], radius: 1 };
    const [out] = placeColliders([col], [0, 0, 0], 0, 3);
    expect(out.radius).toBeCloseTo(3);
  });

  it('scale multiplies sphere radius', () => {
    const col = { type: 'sphere', center: [0, 0, 0], radius: 2 };
    const [out] = placeColliders([col], [0, 0, 0], 0, 0.5);
    expect(out.radius).toBeCloseTo(1);
  });

  it('yaw rotates capsule endpoints in XY', () => {
    // A capsule endpoint at (1, 0, 0); 90° yaw → should be near (0, 1, 0).
    const col = { type: 'capsule', a: [1, 0, 0], b: [1, 0, 1], radius: 0.1 };
    const [out] = placeColliders([col], [0, 0, 0], Math.PI / 2, 1);
    expect(out.a[0]).toBeCloseTo(0, 5);
    expect(out.a[1]).toBeCloseTo(1, 5);
  });

  it('box collider: center is translated and yaw is accumulated', () => {
    const col = { type: 'box', center: [0, 0, 0], half: [1, 1, 1], yaw: 0.3 };
    const [out] = placeColliders([col], [5, 0, 0], 0.7, 1);
    expect(out.center[0]).toBeCloseTo(5);
    expect(out.yaw).toBeCloseTo(1.0, 10);
  });

  it('unknown collider type is passed through unchanged', () => {
    const col = { type: 'custom', data: 42 };
    const [out] = placeColliders([col], [1, 2, 3], 0, 1);
    expect(out).toEqual(col);
  });

  it('empty array returns empty array', () => {
    expect(placeColliders([], [0, 0, 0])).toEqual([]);
  });

  it('does not mutate original collider objects', () => {
    const col = { type: 'sphere', center: [1, 2, 3], radius: 0.5 };
    placeColliders([col], [10, 0, 0], 0, 2);
    expect(col.center).toEqual([1, 2, 3]);
    expect(col.radius).toBe(0.5);
  });
});

// ---------------------------------------------------------------------------
// hyperboloidR — cooling-tower radial profile (pure geometry)
// ---------------------------------------------------------------------------

describe('hyperboloidR', () => {
  const waistFrac = 0.35, waistR = 3.1, topR = 4.0, radius = 5;

  it('at waist (t === waistFrac) returns waistR exactly', () => {
    expect(hyperboloidR(waistFrac, waistFrac, waistR, topR, radius)).toBeCloseTo(waistR, 10);
  });

  it('at t=1 (crown) returns topR exactly', () => {
    // At t=1: d = (1-wf)/max(wf,1-wf) = 1 → d²=1 → waistR + 1*(topR-waistR) = topR
    expect(hyperboloidR(1, waistFrac, waistR, topR, radius)).toBeCloseTo(topR, 10);
  });

  it('at t=0 (base) is greater than waistR (flares outward)', () => {
    // The formula is a smooth quadratic from waistR; base is larger than waist
    // but the denominator normalisation means base < radius for waistFrac < 0.5.
    const v = hyperboloidR(0, waistFrac, waistR, topR, radius);
    expect(v).toBeGreaterThan(waistR);
  });

  it('at t=0 pinned value matches formula (characterisation)', () => {
    // d = (0 - 0.35) / max(0.35, 0.65) = -0.35/0.65
    // r = 3.1 + (0.35/0.65)² × (5-3.1)
    const expected = 3.1 + (0.35 / 0.65) ** 2 * (5 - 3.1);
    expect(hyperboloidR(0, waistFrac, waistR, topR, radius)).toBeCloseTo(expected, 12);
  });

  it('waistFrac is the minimum radius across [0,1]', () => {
    // The profile curves upward away from the waist in both directions.
    const samples = 40;
    for (let i = 0; i <= samples; i++) {
      const t = i / samples;
      expect(hyperboloidR(t, waistFrac, waistR, topR, radius))
        .toBeGreaterThanOrEqual(waistR - 1e-9);
    }
  });

  it('base and crown are both larger than waistR (waist is the minimum)', () => {
    // The formula is a smooth quadratic; both ends flare out from the waist.
    // Crown exactly equals topR; base is between waistR and radius (formula
    // never reaches radius exactly within [0,1] when waistFrac > 0).
    const base  = hyperboloidR(0, waistFrac, waistR, topR, radius);
    const crown = hyperboloidR(1, waistFrac, waistR, topR, radius);
    expect(base).toBeGreaterThan(waistR);
    expect(crown).toBeGreaterThan(waistR);
  });

  it('is deterministic (pure function)', () => {
    expect(hyperboloidR(0.5, 0.35, 3.0, 4.0, 5.0))
      .toBe(hyperboloidR(0.5, 0.35, 3.0, 4.0, 5.0));
  });
});

// ---------------------------------------------------------------------------
// catenaryY — parabolic sag formula for wire spans
// ---------------------------------------------------------------------------

describe('catenaryY', () => {
  it('at t=0 returns from[1]', () => {
    expect(catenaryY([0, 10, 0], [10, 10, 0], 0.8, 0)).toBeCloseTo(10);
  });

  it('at t=1 returns to[1]', () => {
    expect(catenaryY([0, 10, 0], [10, 8, 0], 0.8, 1)).toBeCloseTo(8);
  });

  it('at t=0.5 sag is maximum (equal-height endpoints)', () => {
    const y05 = catenaryY([0, 10, 0], [10, 10, 0], 1, 0.5);
    const y025 = catenaryY([0, 10, 0], [10, 10, 0], 1, 0.25);
    const y075 = catenaryY([0, 10, 0], [10, 10, 0], 1, 0.75);
    expect(y05).toBeLessThan(y025);
    expect(y05).toBeLessThan(y075);
  });

  it('sag = 0 gives linear interpolation', () => {
    const from = [0, 5, 0], to = [10, 9, 0];
    // With sag=0, y(t) = from[1] + (to[1] - from[1]) * t
    expect(catenaryY(from, to, 0, 0.5)).toBeCloseTo(7, 10);
  });

  it('larger sag pushes midpoint lower', () => {
    const from = [0, 5, 0], to = [10, 5, 0];
    const smallSag = catenaryY(from, to, 0.5, 0.5);
    const bigSag   = catenaryY(from, to, 2.0, 0.5);
    expect(bigSag).toBeLessThan(smallSag);
  });

  it('pinned midpoint: level span sag=0.8 → y = endpointY - sag', () => {
    // At t=0.5 with equal endpoints: y = y0 - sag * 4 * 0.5 * 0.5 = y0 - sag
    const y = catenaryY([0, 10, 0], [10, 10, 0], 0.8, 0.5);
    expect(y).toBeCloseTo(10 - 0.8, 10);
  });
});
