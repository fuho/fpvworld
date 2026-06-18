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

describe('decimateMinMax — bucket assignment and correctness', () => {
  it('assigns each sample to exactly one bucket', () => {
    const data = Array.from({ length: 100 }, (_, i) => i);
    const r = decimateMinMax(data, 7);
    expect(r.min.length).toBe(7);
    expect(r.max.length).toBe(7);
    // All min/max values should come from the original data
    for (let i = 0; i < 7; i++) {
      expect(data.includes(r.min[i])).toBe(true);
      expect(data.includes(r.max[i])).toBe(true);
    }
  });

  it('handles very large bucket counts (more than samples)', () => {
    const data = [1, 2, 3];
    const r = decimateMinMax(data, 1000);
    expect(r.min).toEqual([1, 2, 3]);
    expect(r.max).toEqual([1, 2, 3]);
  });

  it('correctly reduces 1000 samples to exactly 25 buckets', () => {
    const data = Array.from({ length: 1000 }, (_, i) => Math.sin(i * 0.1));
    const r = decimateMinMax(data, 25);
    expect(r.min.length).toBe(25);
    expect(r.max.length).toBe(25);
    expect(r.x.length).toBe(25);
  });

  it('min is always less than or equal to max in each bucket', () => {
    const data = Array.from({ length: 500 }, (_, i) => Math.sin(i) * 1000 + Math.cos(i * 0.5) * 500);
    const r = decimateMinMax(data, 30);
    for (let i = 0; i < 30; i++) {
      expect(r.min[i]).toBeLessThanOrEqual(r.max[i]);
    }
  });

  it('x positions are strictly increasing within [0, 1]', () => {
    const data = Array.from({ length: 2000 }, (_, i) => Math.random());
    const r = decimateMinMax(data, 50);
    for (let i = 1; i < r.x.length; i++) {
      expect(r.x[i]).toBeGreaterThan(r.x[i - 1]);
      expect(r.x[i]).toBeLessThanOrEqual(1);
    }
    expect(r.x[0]).toBeGreaterThanOrEqual(0);
  });

  it('extrema cover the full data range', () => {
    const data = Array.from({ length: 100 }, (_, i) => i * 10);
    const r = decimateMinMax(data, 5);
    const minOfMins = Math.min(...r.min);
    const maxOfMaxs = Math.max(...r.max);
    expect(minOfMins).toBe(0);
    expect(maxOfMaxs).toBe(990);
  });
});

describe('seriesRange — padding edge cases', () => {
  it('handles very small padding (near zero)', () => {
    const [lo, hi] = seriesRange([[0, 100]], 0.001);
    const span = hi - lo;
    expect(span).toBeCloseTo(100.1, 0); // span = 100 + 100*0.001 on each side
  });

  it('handles large padding (>50%)', () => {
    const [lo, hi] = seriesRange([[0, 10]], 0.5);
    expect(lo).toBe(-5); // 0 - 10*0.5
    expect(hi).toBe(15); // 10 + 10*0.5
  });

  it('handles multiple series at different scales', () => {
    const [lo, hi] = seriesRange([[1, 2], [100, 200]], 0);
    expect(lo).toBe(1);
    expect(hi).toBe(200);
  });

  it('handles negative ranges', () => {
    const [lo, hi] = seriesRange([[-100, -50]], 0.1);
    const span = (-50 - (-100)) * 0.1; // span = 5
    expect(lo).toBe(-105); // -100 - 5
    expect(hi).toBe(-45); // -50 + 5
  });

  it('handles mixed negative and positive', () => {
    const [lo, hi] = seriesRange([[-50, 50]], 0);
    expect(lo).toBe(-50);
    expect(hi).toBe(50);
  });

  it('spans three empty series returns fallback', () => {
    expect(seriesRange([[], [], []])).toEqual([-1, 1]);
  });

  it('clamped degenerate (all-equal) handles edge value 0', () => {
    const [lo, hi] = seriesRange([[0, 0, 0]], 0);
    expect(lo).toBe(-1);
    expect(hi).toBe(1);
  });

  it('clamped degenerate handles negative values', () => {
    const [lo, hi] = seriesRange([[-5, -5]], 0);
    expect(lo).toBe(-6);
    expect(hi).toBe(-4);
  });
});

describe('valueToY — edge cases and clamping', () => {
  const top = 50, h = 100; // Y from 50 to 150

  it('clamps values far below range', () => {
    expect(valueToY(-1000, 0, 10, top, h)).toBe(top + h);
  });

  it('clamps values far above range', () => {
    expect(valueToY(1000, 0, 10, top, h)).toBe(top);
  });

  it('maps values proportionally in the middle range', () => {
    // Value at 25% of the way from lo(0) to hi(100)
    const y = valueToY(25, 0, 100, top, h);
    expect(y).toBeCloseTo(top + h * 0.75, 1); // 25% from lo -> 75% down from top
  });

  it('handles negative range correctly', () => {
    // Range [-100, 0], value -50 is 50% of the way
    const y = valueToY(-50, -100, 0, top, h);
    expect(y).toBeCloseTo(top + h / 2, 1);
  });

  it('handles very small ranges with precision', () => {
    const y = valueToY(5.5, 5, 6, top, h);
    expect(y).toBeCloseTo(top + h / 2, 0);
  });

  it('degenerate range with value exactly at the point', () => {
    expect(valueToY(42, 42, 42, top, h)).toBe(top + h / 2);
  });

  it('degenerate range with value != the point still centers', () => {
    expect(valueToY(99, 42, 42, top, h)).toBe(top + h / 2); // clamped & centered
  });
});

describe('scrubWindow — edge cases and boundaries', () => {
  it('handles negative center (clamped to 0)', () => {
    const [i0, i1] = scrubWindow(100, -0.5, 0.2);
    expect(i0).toBe(0);
    expect(i1).toBe(20);
  });

  it('handles center > 1 (clamped to 1)', () => {
    const [i0, i1] = scrubWindow(100, 2.0, 0.2);
    expect(i1).toBe(100);
  });

  it('handles width > 1 (clamped to 1, shows full range)', () => {
    const [i0, i1] = scrubWindow(1000, 0.5, 2.0);
    expect(i0).toBe(0);
    expect(i1).toBe(1000);
  });

  it('handles single sample', () => {
    const [i0, i1] = scrubWindow(1, 0.5, 1);
    expect(i0).toBe(0);
    expect(i1).toBe(1);
  });

  it('always returns increasing bounds', () => {
    for (let n = 1; n <= 100; n++) {
      for (const c of [0, 0.25, 0.5, 0.75, 1]) {
        for (const w of [0, 0.1, 0.5, 1]) {
          const [i0, i1] = scrubWindow(n, c, w);
          expect(i1).toBeGreaterThanOrEqual(i0);
        }
      }
    }
  });

  it('respects the window width exactly (when possible)', () => {
    const [i0, i1] = scrubWindow(1000, 0.5, 0.25); // 250 samples
    expect(i1 - i0).toBe(250);
  });
});
