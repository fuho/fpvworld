import { describe, it, expect } from 'vitest';
import { resample, footprintOf } from './world-layout-helpers.js';

describe('resample(waypoints, step)', () => {
  it('single point returns that point', () => {
    const result = resample([[0, 0]]);
    expect(result).toEqual([[0, 0]]);
  });

  it('two points distance=3, step=3 returns start and end (n=1)', () => {
    const result = resample([[0, 0], [3, 0]], 3);
    expect(result).toEqual([[0, 0], [3, 0]]);
  });

  it('two points distance=6, step=3 returns 3 points including corners (n=2)', () => {
    const result = resample([[0, 0], [6, 0]], 3);
    expect(result).toEqual([[0, 0], [3, 0], [6, 0]]);
  });

  it('two points distance=9, step=3 returns 4 points (n=3)', () => {
    const result = resample([[0, 0], [9, 0]], 3);
    expect(result).toEqual([[0, 0], [3, 0], [6, 0], [9, 0]]);
  });

  it('step larger than segment distance returns start and end', () => {
    const result = resample([[0, 0], [2, 0]], 10);
    expect(result).toEqual([[0, 0], [2, 0]]);
  });

  it('three points returns all corner points (segments are independent)', () => {
    const result = resample([[0, 0], [3, 0], [3, 3]], 3);
    expect(result).toEqual([[0, 0], [3, 0], [3, 3]]);
  });

  it('step=1 on 3-unit segment returns 4 points including start and end', () => {
    const result = resample([[0, 0], [3, 0]], 1);
    expect(result).toEqual([[0, 0], [1, 0], [2, 0], [3, 0]]);
  });

  it('works with non-axis-aligned segments (diagonal)', () => {
    const result = resample([[0, 0], [4, 3]], 5);
    // Distance = hypot(4, 3) = 5, so n=1
    expect(result).toHaveLength(2);
    expect(result[0]).toEqual([0, 0]);
    expect(result[1]).toEqual([4, 3]);
  });

  it('interpolates intermediate points correctly on diagonal', () => {
    const result = resample([[0, 0], [10, 0]], 5);
    // Distance = 10, step = 5, n = 2
    expect(result).toHaveLength(3);
    expect(result[0]).toEqual([0, 0]);
    expect(result[1]).toEqual([5, 0]);
    expect(result[2]).toEqual([10, 0]);
  });

  it('uses default step=3 when not specified', () => {
    const result1 = resample([[0, 0], [6, 0]]);
    const result2 = resample([[0, 0], [6, 0]], 3);
    expect(result1).toEqual(result2);
  });

  it('div-by-zero guard: coincident consecutive waypoints emit no duplicate or NaN', () => {
    // Two identical waypoints → len=0 → the dead segment is skipped entirely.
    const result = resample([[5, 5], [5, 5]], 3);
    expect(result).toEqual([[5, 5]]);
    for (const [x, y] of result) {
      expect(Number.isFinite(x)).toBe(true);
      expect(Number.isFinite(y)).toBe(true);
    }
  });

  it('div-by-zero guard: coincident waypoint in the middle does not corrupt output', () => {
    // [A, A, B] — the middle duplicate is skipped; the real A→B segment resamples.
    const result = resample([[0, 0], [0, 0], [10, 0]], 5);
    for (const [x, y] of result) {
      expect(Number.isFinite(x)).toBe(true);
      expect(Number.isFinite(y)).toBe(true);
    }
    const last = result[result.length - 1];
    expect(last[0]).toBeCloseTo(10);
    expect(last[1]).toBeCloseTo(0);
  });

  it('div-by-zero guard: all-coincident waypoints collapse to the single start point', () => {
    const result = resample([[2, 2], [2, 2], [2, 2]], 3);
    expect(result).toEqual([[2, 2]]);
  });

  it('handles negative coordinates', () => {
    const result = resample([[-6, -6], [6, 6]], 12);
    // Distance = hypot(12, 12) ≈ 16.97, step = 12, n = 1 (rounds to 1)
    expect(result).toHaveLength(2);
    expect(result[0]).toEqual([-6, -6]);
    expect(result[1]).toEqual([6, 6]);
  });

  it('four segments with varied lengths all keep corner points', () => {
    const waypoints = [[0, 0], [3, 0], [3, 6], [6, 6], [6, 9]];
    const result = resample(waypoints, 3);
    // All corner points must be present
    expect(result[0]).toEqual([0, 0]);
    expect(result).toContainEqual([3, 0]);
    expect(result).toContainEqual([3, 6]);
    expect(result).toContainEqual([6, 6]);
    expect(result).toContainEqual([6, 9]);
  });
});

describe('footprintOf(asset)', () => {
  it('no colliders property returns defaults {hx:0.5, hy:0.5}', () => {
    const result = footprintOf({});
    expect(result).toEqual({ hx: 0.5, hy: 0.5 });
  });

  it('empty colliders array returns defaults {hx:0.5, hy:0.5}', () => {
    const result = footprintOf({ colliders: [] });
    expect(result).toEqual({ hx: 0.5, hy: 0.5 });
  });

  it('box collider at center [0,0] with half [2,1] returns {hx:2, hy:1}', () => {
    const asset = {
      colliders: [{ type: 'box', center: [0, 0], half: [2, 1] }],
    };
    const result = footprintOf(asset);
    expect(result).toEqual({ hx: 2, hy: 1 });
  });

  it('sphere collider at center [0,0] radius 3 returns {hx:3, hy:3}', () => {
    const asset = {
      colliders: [{ type: 'sphere', center: [0, 0], radius: 3 }],
    };
    const result = footprintOf(asset);
    expect(result).toEqual({ hx: 3, hy: 3 });
  });

  it('capsule with a=[1,0,0], b=[-1,0,0], radius=0.5 returns {hx:1.5, hy:0.5}', () => {
    const asset = {
      colliders: [
        { type: 'capsule', a: [1, 0, 0], b: [-1, 0, 0], radius: 0.5 },
      ],
    };
    const result = footprintOf(asset);
    // hx = max(0.5, |1| + 0.5, |-1| + 0.5) = max(0.5, 1.5, 1.5) = 1.5
    // hy = max(0.5, |0| + 0.5, |0| + 0.5) = max(0.5, 0.5, 0.5) = 0.5
    expect(result).toEqual({ hx: 1.5, hy: 0.5 });
  });

  it('multiple colliders takes max of all (box + sphere)', () => {
    const asset = {
      colliders: [
        { type: 'box', center: [0, 0], half: [2, 1] },
        { type: 'sphere', center: [0, 0], radius: 3 },
      ],
    };
    const result = footprintOf(asset);
    expect(result).toEqual({ hx: 3, hy: 3 });
  });

  it('box offset from center computes max(center+half) correctly', () => {
    const asset = {
      colliders: [{ type: 'box', center: [1, 2], half: [3, 1] }],
    };
    const result = footprintOf(asset);
    // hx = max(0.5, |1| + 3) = 4
    // hy = max(0.5, |2| + 1) = 3
    expect(result).toEqual({ hx: 4, hy: 3 });
  });

  it('sphere at negative center computes absolute value', () => {
    const asset = {
      colliders: [{ type: 'sphere', center: [-2, 3], radius: 1.5 }],
    };
    const result = footprintOf(asset);
    // hx = max(0.5, |-2| + 1.5) = 3.5
    // hy = max(0.5, |3| + 1.5) = 4.5
    expect(result).toEqual({ hx: 3.5, hy: 4.5 });
  });

  it('capsule with both endpoints on same side contributes once', () => {
    const asset = {
      colliders: [
        { type: 'capsule', a: [2, 1], b: [3, 2], radius: 0.5 },
      ],
    };
    const result = footprintOf(asset);
    // hx = max(0.5, |2| + 0.5, |3| + 0.5) = max(0.5, 2.5, 3.5) = 3.5
    // hy = max(0.5, |1| + 0.5, |2| + 0.5) = max(0.5, 1.5, 2.5) = 2.5
    expect(result).toEqual({ hx: 3.5, hy: 2.5 });
  });

  it('ignores unknown collider types', () => {
    const asset = {
      colliders: [
        { type: 'unknown', data: 'ignored' },
        { type: 'box', center: [0, 0], half: [1, 1] },
      ],
    };
    const result = footprintOf(asset);
    expect(result).toEqual({ hx: 1, hy: 1 });
  });

  it('null colliders treated as missing (falsy)', () => {
    const asset = { colliders: null };
    const result = footprintOf(asset);
    expect(result).toEqual({ hx: 0.5, hy: 0.5 });
  });
});
