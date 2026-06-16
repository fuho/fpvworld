// Tests for the river geometry helpers exported from world-layout.js.
// All functions under test are pure math — no THREE.js, no DOM, runs in Node.

import { describe, it, expect } from 'vitest';
import {
  riverWidthAt,
  riverTangentAt,
  buildRiverSegmentsFromTrace,
  findWaterfalls,
  WATERFALL_DROP_THRESHOLD_M,
} from './world-layout.js';

// ---------------------------------------------------------------------------
// riverWidthAt
// ---------------------------------------------------------------------------

describe('riverWidthAt', () => {
  it('returns minimum width at the source (i=0)', () => {
    const w = riverWidthAt(0, 10);
    expect(w).toBeCloseTo(4.5); // 4.5 + 6.5 * 0
  });

  it('returns maximum width at the mouth (i=n-1)', () => {
    const w = riverWidthAt(9, 10);
    expect(w).toBeCloseTo(11.0); // 4.5 + 6.5 * 1
  });

  it('is monotonically increasing with i', () => {
    const n = 20;
    let prev = riverWidthAt(0, n);
    for (let i = 1; i < n; i++) {
      const w = riverWidthAt(i, n);
      expect(w).toBeGreaterThanOrEqual(prev - 1e-9);
      prev = w;
    }
  });

  it('does not blow up for a single-point river (n=1)', () => {
    // Math.max(1, n-1) guards the division; must not return NaN.
    expect(Number.isFinite(riverWidthAt(0, 1))).toBe(true);
  });

  it('width at midpoint is between min and max', () => {
    const n = 100;
    const mid = riverWidthAt(Math.floor(n / 2), n);
    expect(mid).toBeGreaterThan(4.5);
    expect(mid).toBeLessThan(11.0);
  });
});

// ---------------------------------------------------------------------------
// riverTangentAt
// ---------------------------------------------------------------------------

describe('riverTangentAt', () => {
  it('returns a unit vector', () => {
    const pts = [[0, 0], [3, 4], [6, 8]]; // straight NE diagonal
    const [tx, ty] = riverTangentAt(pts, 1);
    expect(Math.hypot(tx, ty)).toBeCloseTo(1.0);
  });

  it('points in the correct direction for a northward river', () => {
    const pts = [[0, 0], [0, 10], [0, 20]];
    const [tx, ty] = riverTangentAt(pts, 1);
    expect(tx).toBeCloseTo(0);  // no east component
    expect(ty).toBeCloseTo(1);  // pure north
  });

  it('points in the correct direction for an eastward river', () => {
    const pts = [[0, 0], [10, 0], [20, 0]];
    const [tx, ty] = riverTangentAt(pts, 1);
    expect(tx).toBeCloseTo(1);  // pure east
    expect(ty).toBeCloseTo(0);
  });

  it('clamps to start point at i=0', () => {
    const pts = [[0, 0], [0, 5], [0, 10]];
    // At i=0, prev = pts[0] (same point); only forward difference matters.
    const [tx, ty] = riverTangentAt(pts, 0);
    expect(Math.hypot(tx, ty)).toBeCloseTo(1.0);
    expect(ty).toBeGreaterThan(0); // still points north
  });

  it('clamps to end point at i=length-1', () => {
    const pts = [[0, 0], [0, 5], [0, 10]];
    const [tx, ty] = riverTangentAt(pts, pts.length - 1);
    expect(Math.hypot(tx, ty)).toBeCloseTo(1.0);
  });
});

// ---------------------------------------------------------------------------
// buildRiverSegmentsFromTrace
// ---------------------------------------------------------------------------

describe('buildRiverSegmentsFromTrace', () => {
  // Minimal straight north river: 3 points, flat surface.
  const pts = [[0, 0], [0, 10], [0, 20]];
  const zs  = [2.0, 1.5, 1.0]; // monotone decreasing

  it('produces one segment per point', () => {
    const segs = buildRiverSegmentsFromTrace(pts, zs);
    expect(segs.length).toBe(pts.length);
  });

  it('segment centres match river point positions', () => {
    const segs = buildRiverSegmentsFromTrace(pts, zs);
    for (let i = 0; i < pts.length; i++) {
      expect(segs[i].cx).toBeCloseTo(pts[i][0]);
      expect(segs[i].cy).toBeCloseTo(pts[i][1]);
    }
  });

  it('surface_z matches the river zs array', () => {
    const segs = buildRiverSegmentsFromTrace(pts, zs);
    for (let i = 0; i < pts.length; i++) {
      expect(segs[i].surface_z).toBeCloseTo(zs[i]);
    }
  });

  it('half_across grows with width (wider at mouth)', () => {
    const n = 10;
    const manyPts = Array.from({ length: n }, (_, i) => [0, i * 5]);
    const manyZs  = Array.from({ length: n }, (_, i) => 5.0 - i * 0.1);
    const segs = buildRiverSegmentsFromTrace(manyPts, manyZs);
    // The last segment's half_across should exceed the first's.
    expect(segs[n - 1].half_across).toBeGreaterThan(segs[0].half_across);
  });

  it('half_along is positive for all segments', () => {
    const segs = buildRiverSegmentsFromTrace(pts, zs);
    for (const seg of segs) {
      expect(seg.half_along).toBeGreaterThan(0);
    }
  });

  it('yaw_rad is finite for all segments', () => {
    const segs = buildRiverSegmentsFromTrace(pts, zs);
    for (const seg of segs) {
      expect(Number.isFinite(seg.yaw_rad)).toBe(true);
    }
  });

  it('yaw_rad ≈ 0 for a pure-north river', () => {
    // Flow (0, 1) north → atan2(tx=0, ty=1) = 0.
    const segs = buildRiverSegmentsFromTrace(pts, zs);
    // Mid-river point has a clean north tangent.
    expect(segs[1].yaw_rad).toBeCloseTo(0, 3);
  });

  it('yaw_rad ≈ π/2 for a pure-east river', () => {
    // Flow (1, 0) east → atan2(tx=1, ty=0) = π/2.
    const ePts = [[0, 0], [10, 0], [20, 0]];
    const eZs  = [2.0, 1.5, 1.0];
    const segs = buildRiverSegmentsFromTrace(ePts, eZs);
    expect(segs[1].yaw_rad).toBeCloseTo(Math.PI / 2, 3);
  });

  it('adjacent segments have overlapping half_along (gap-free coverage)', () => {
    // For a river of step-size 10 m, the overlap 1 m filler means consecutive
    // segment ranges should overlap: centre[i+1] - half_along[i+1] < centre[i] + half_along[i].
    const segs = buildRiverSegmentsFromTrace(pts, zs);
    for (let i = 0; i < segs.length - 1; i++) {
      const rightEdge = segs[i].cy + segs[i].half_along;
      const leftEdge  = segs[i + 1].cy - segs[i + 1].half_along;
      expect(rightEdge).toBeGreaterThan(leftEdge - 1e-9);
    }
  });
});

// ---------------------------------------------------------------------------
// WATERFALL_DROP_THRESHOLD_M
// ---------------------------------------------------------------------------

describe('WATERFALL_DROP_THRESHOLD_M', () => {
  it('is a positive number', () => {
    expect(WATERFALL_DROP_THRESHOLD_M).toBeGreaterThan(0);
  });

  it('is sub-metre-ish (< 2 m) so terrain steps read as waterfalls', () => {
    expect(WATERFALL_DROP_THRESHOLD_M).toBeLessThan(2.0);
  });
});

// ---------------------------------------------------------------------------
// findWaterfalls
// ---------------------------------------------------------------------------

describe('findWaterfalls', () => {
  it('returns empty array when all drops are below threshold', () => {
    const pts = [[0, 0], [0, 10], [0, 20], [0, 30]];
    const zs  = [3.0, 2.8, 2.6, 2.4]; // small 0.2 m drops
    expect(findWaterfalls(pts, zs)).toHaveLength(0);
  });

  it('finds a single waterfall at the correct position', () => {
    const pts = [[0, 0], [0, 10], [0, 20], [0, 30]];
    // Big drop from i=1 to i=2.
    const zs = [3.0, 3.0, 1.5, 1.4];
    const wfs = findWaterfalls(pts, zs);
    expect(wfs).toHaveLength(1);
    expect(wfs[0].x).toBeCloseTo(0);
    expect(wfs[0].y).toBeCloseTo(20); // pts[2]
    expect(wfs[0].dropM).toBeCloseTo(1.5);
  });

  it('finds multiple waterfalls when there are multiple drops', () => {
    const pts = [[0, 0], [0, 10], [0, 20], [0, 30], [0, 40]];
    const zs  = [5.0, 5.0, 3.0, 3.0, 1.0]; // drops at i=2 and i=4
    const wfs = findWaterfalls(pts, zs);
    expect(wfs).toHaveLength(2);
  });

  it('drop must be >= threshold (not just >)', () => {
    const pts = [[0, 0], [0, 10]];
    // Exactly at threshold.
    const zs = [WATERFALL_DROP_THRESHOLD_M, 0.0];
    const wfs = findWaterfalls(pts, zs);
    expect(wfs).toHaveLength(1);
  });

  it('drop just below threshold is not a waterfall', () => {
    const pts = [[0, 0], [0, 10]];
    const zs = [WATERFALL_DROP_THRESHOLD_M - 0.01, 0.0];
    const wfs = findWaterfalls(pts, zs);
    expect(wfs).toHaveLength(0);
  });

  it('returns waterfalls in downstream order (ascending index)', () => {
    const pts = [[0, 0], [0, 10], [0, 20], [0, 30]];
    const zs  = [5.0, 5.0, 3.0, 1.0]; // drops at i=2 and i=3
    const wfs = findWaterfalls(pts, zs);
    // Both should be found, second (y=30) after first (y=20).
    expect(wfs.length).toBeGreaterThanOrEqual(2);
    expect(wfs[0].y).toBeLessThan(wfs[1].y);
  });

  it('returns { x, y, dropM } shape', () => {
    const pts = [[5, 7], [5, 17]];
    const zs  = [4.0, 2.0];
    const wfs = findWaterfalls(pts, zs);
    expect(wfs[0]).toMatchObject({ x: 5, y: 17, dropM: 2.0 });
  });

  it('handles a flat river (no drops) gracefully', () => {
    const pts = [[0, 0], [0, 10], [0, 20]];
    const zs  = [1.0, 1.0, 1.0];
    expect(findWaterfalls(pts, zs)).toHaveLength(0);
  });

  it('handles a single-point river without errors', () => {
    expect(findWaterfalls([[0, 0]], [1.0])).toHaveLength(0);
  });
});
