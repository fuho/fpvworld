import { describe, it, expect } from 'vitest';
import {
  decimateMinMax, seriesRange, valueToY, scrubWindow,
} from './blackbox-decimate.js';

describe('decimateMinMax', () => {
  it('handles empty input', () => {
    expect(decimateMinMax([], 10)).toEqual({ min: [], max: [], x: [] });
    expect(decimateMinMax([1, 2, 3], 0)).toEqual({ min: [], max: [], x: [] });
  });

  it('passes through when samples fit under the bucket cap', () => {
    const r = decimateMinMax([5, 7, 3], 10);
    expect(r.min).toEqual([5, 7, 3]);
    expect(r.max).toEqual([5, 7, 3]);
    expect(r.x).toEqual([0, 0.5, 1]); // spread across 0..1
  });

  it('single sample maps to x=0', () => {
    expect(decimateMinMax([42], 10)).toEqual({ min: [42], max: [42], x: [0] });
  });

  it('reduces to the requested bucket count', () => {
    const data = Array.from({ length: 1000 }, (_, i) => i);
    const r = decimateMinMax(data, 50);
    expect(r.min.length).toBe(50);
    expect(r.max.length).toBe(50);
    expect(r.x.length).toBe(50);
  });

  it('preserves a lone spike inside a bucket (min/max envelope)', () => {
    // 100 zeros with one +9000 spike at index 50; 10 buckets => spike lives in
    // bucket 5. A stride-pick could miss it; the envelope must keep it.
    const data = new Array(100).fill(0);
    data[50] = 9000;
    const r = decimateMinMax(data, 10);
    expect(Math.max(...r.max)).toBe(9000);
    expect(r.max[5]).toBe(9000); // bucket [50,60) holds the spike
    expect(r.min[5]).toBe(0);
  });

  it('keeps both a negative and positive extreme in one bucket', () => {
    const data = [-5, 0, 5, -3, 8, 1, -9, 2];
    const r = decimateMinMax(data, 1);
    expect(r.min[0]).toBe(-9);
    expect(r.max[0]).toBe(8);
  });

  it('produces monotonically increasing x positions', () => {
    const data = Array.from({ length: 500 }, (_, i) => Math.sin(i));
    const r = decimateMinMax(data, 40);
    for (let i = 1; i < r.x.length; i++) {
      expect(r.x[i]).toBeGreaterThan(r.x[i - 1]);
      expect(r.x[i]).toBeLessThanOrEqual(1);
    }
    expect(r.x[0]).toBeGreaterThanOrEqual(0);
  });
});

describe('seriesRange', () => {
  it('spans multiple series with padding', () => {
    const [lo, hi] = seriesRange([[0, 10], [-5, 5]], 0); // no padding
    expect(lo).toBe(-5);
    expect(hi).toBe(10);
  });

  it('applies fractional padding to the span', () => {
    const [lo, hi] = seriesRange([[0, 100]], 0.1);
    expect(lo).toBeCloseTo(-10);
    expect(hi).toBeCloseTo(110);
  });

  it('returns a centered fallback for an all-equal series', () => {
    expect(seriesRange([[7, 7, 7]], 0)).toEqual([6, 8]); // ±1 around the value
  });

  it('falls back to [-1,1] with no finite data', () => {
    expect(seriesRange([[]])).toEqual([-1, 1]);
    expect(seriesRange([[NaN, Infinity]])).toEqual([-1, 1]);
  });

  it('ignores non-finite samples mixed with finite ones', () => {
    const [lo, hi] = seriesRange([[1, NaN, 3, Infinity, -2]], 0);
    expect(lo).toBe(-2);
    expect(hi).toBe(3);
  });
});

describe('valueToY', () => {
  const top = 100, h = 200; // strip from y=100 (top) to y=300 (bottom)

  it('maps hi to the top edge and lo to the bottom edge', () => {
    expect(valueToY(10, 0, 10, top, h)).toBe(top);      // hi -> top
    expect(valueToY(0, 0, 10, top, h)).toBe(top + h);   // lo -> bottom
  });

  it('maps the midpoint to strip center', () => {
    expect(valueToY(5, 0, 10, top, h)).toBe(top + h / 2);
  });

  it('clamps out-of-range values to the strip edges', () => {
    expect(valueToY(99, 0, 10, top, h)).toBe(top);       // above hi
    expect(valueToY(-99, 0, 10, top, h)).toBe(top + h);  // below lo
  });

  it('centers when lo == hi (degenerate range)', () => {
    expect(valueToY(5, 5, 5, top, h)).toBe(top + h / 2);
  });
});

describe('scrubWindow', () => {
  it('returns the full range at width 1', () => {
    expect(scrubWindow(1000, 0.5, 1)).toEqual([0, 1000]);
  });

  it('returns empty for an empty series', () => {
    expect(scrubWindow(0, 0.5, 0.5)).toEqual([0, 0]);
  });

  it('zooms to a centered window', () => {
    const [i0, i1] = scrubWindow(1000, 0.5, 0.1); // 10% = 100 samples, centered
    expect(i1 - i0).toBe(100);
    expect(i0).toBe(450);
    expect(i1).toBe(550);
  });

  it('clamps the window to the left edge', () => {
    const [i0, i1] = scrubWindow(1000, 0, 0.2); // center at start
    expect(i0).toBe(0);
    expect(i1).toBe(200);
  });

  it('clamps the window to the right edge', () => {
    const [i0, i1] = scrubWindow(1000, 1, 0.2); // center at end
    expect(i1).toBe(1000);
    expect(i0).toBe(800);
  });

  it('never produces a zero-width window for a non-empty series', () => {
    const [i0, i1] = scrubWindow(10, 0.5, 0); // width 0 -> defaults to full
    expect(i1).toBeGreaterThan(i0);
  });
});
