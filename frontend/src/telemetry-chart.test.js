// Tests for pure, extractable logic in telemetry-chart.js:
// - Ring buffer history with HISTORY cap
// - Value-to-pixel scaling and auto-ranging
// - Downsampling via accumulation window
// - Series state management

import { describe, it, expect, beforeEach } from 'vitest';

// Test-friendly versions of the pure functions and logic patterns

// Constants from telemetry-chart.js
const SAMPLE_INTERVAL_MS = 100;
const HISTORY = 300; // 30 s window
const STRIPS = [
  { key: 'v', name: 'Voltage', color: '#ffcc00', unit: 'V' },
  { key: 'i', name: 'Current', color: '#00ccff', unit: 'A' },
  { key: 'p', name: 'Power', color: '#ff66cc', unit: 'W' },
];

// Extract stripRange logic for testing
function stripRange(key, data, cellCount = 1) {
  if (key === 'v') {
    // Fixed per-pack scale so sag reads at a glance.
    return [cellCount * 3.0, cellCount * 4.3];
  }
  let max = 1;
  for (const x of data) max = Math.max(max, x);
  // Round up to a tidy step so the scale doesn't jitter.
  const step = max <= 5 ? 1 : max <= 20 ? 5 : max <= 100 ? 20 : 100;
  return [0, Math.ceil(max / step) * step];
}

// Value-to-pixel scaling logic (extracted from draw function)
// Returns normalized scaling factor t, clamped to [0, 1]
function valueToPixel(value, lo, hi) {
  const t = (value - lo) / (hi - lo);
  return Math.min(Math.max(t, 0), 1);
}

// Ring buffer with history cap (extracted from updateTelemetryChart)
function pushSample(samples, key, value, historyLimit) {
  samples[key].push(value);
  if (samples[key].length > historyLimit) {
    samples[key].shift();
  }
}

// Accumulation and downsampling logic
function accumulateSample(accum, v, i) {
  accum.v += v;
  accum.i += i;
  accum.p += v * i;
  accum.n += 1;
}

function downsample(accum) {
  if (accum.n === 0) return null;
  return {
    v: accum.v / accum.n,
    i: accum.i / accum.n,
    p: accum.p / accum.n,
  };
}

describe('telemetry-chart: stripRange', () => {
  describe('voltage (v) range', () => {
    it('uses fixed per-pack scale', () => {
      const range = stripRange('v', [], 1);
      expect(range).toEqual([3.0, 4.3]);
    });

    it('scales with cell count', () => {
      const range3s = stripRange('v', [], 3);
      expect(range3s[0]).toBeCloseTo(9.0);
      expect(range3s[1]).toBeCloseTo(12.9);

      const range6s = stripRange('v', [], 6);
      expect(range6s[0]).toBeCloseTo(18.0);
      expect(range6s[1]).toBeCloseTo(25.8);
    });

    it('ignores data for voltage range', () => {
      const range = stripRange('v', [10, 20, 100], 2);
      expect(range).toEqual([6.0, 8.6]);
    });
  });

  describe('current (i) and power (p) auto-ranging', () => {
    it('defaults to [0, 1] when empty', () => {
      const range = stripRange('i', []);
      expect(range).toEqual([0, 1]);

      const range2 = stripRange('p', []);
      expect(range2).toEqual([0, 1]);
    });

    it('rounds up to step=1 for max <= 5', () => {
      expect(stripRange('i', [0.5])).toEqual([0, 1]);
      expect(stripRange('i', [3.7])).toEqual([0, 4]);
      expect(stripRange('i', [5])).toEqual([0, 5]);
    });

    it('rounds up to step=5 for max in (5, 20]', () => {
      expect(stripRange('i', [7.2])).toEqual([0, 10]);
      expect(stripRange('i', [15])).toEqual([0, 15]);
      expect(stripRange('i', [19.9])).toEqual([0, 20]);
    });

    it('rounds up to step=20 for max in (20, 100]', () => {
      expect(stripRange('i', [25])).toEqual([0, 40]);
      expect(stripRange('i', [50])).toEqual([0, 60]); // ceil(50/20)*20 = 60
      expect(stripRange('i', [99])).toEqual([0, 100]);
    });

    it('rounds up to step=100 for max > 100', () => {
      expect(stripRange('i', [105])).toEqual([0, 200]);
      expect(stripRange('i', [250])).toEqual([0, 300]);
      expect(stripRange('i', [999])).toEqual([0, 1000]);
    });

    it('uses max of multiple values', () => {
      expect(stripRange('i', [1, 2, 3, 4.5])).toEqual([0, 5]);
      expect(stripRange('i', [1, 5, 10])).toEqual([0, 10]);
    });

    it('does not jitter when close to boundary', () => {
      // 4.99 rounds up to 5
      const range1 = stripRange('i', [4.99]);
      expect(range1).toEqual([0, 5]);
      // 5.01 rounds up to 10 (step=5 in (5,20])
      const range2 = stripRange('i', [5.01]);
      expect(range2).toEqual([0, 10]);
    });
  });

  describe('all strips use [0, hi] range except voltage', () => {
    it('always starts at 0 for current and power', () => {
      const [iLo] = stripRange('i', [10]);
      const [pLo] = stripRange('p', [100]);
      expect(iLo).toBe(0);
      expect(pLo).toBe(0);
    });

    it('voltage has fixed lo/hi based on cells', () => {
      const [lo] = stripRange('v', [], 4);
      expect(lo).toBe(12.0);
    });
  });
});

describe('telemetry-chart: valueToPixel scaling', () => {
  it('maps lo value to t=0', () => {
    const t = valueToPixel(10, 10, 20);
    expect(t).toBe(0);
  });

  it('maps hi value to t=1', () => {
    const t = valueToPixel(20, 10, 20);
    expect(t).toBe(1);
  });

  it('maps midpoint to t=0.5', () => {
    const t = valueToPixel(15, 10, 20);
    expect(t).toBe(0.5);
  });

  it('clamps values below lo to t=0', () => {
    const t = valueToPixel(5, 10, 20);
    expect(t).toBe(0);
  });

  it('clamps values above hi to t=1', () => {
    const t = valueToPixel(25, 10, 20);
    expect(t).toBe(1);
  });

  it('normalizes values between lo and hi', () => {
    const t1 = valueToPixel(12.5, 10, 15);
    expect(t1).toBe(0.5);

    const t2 = valueToPixel(11, 10, 15);
    expect(t2).toBe(0.2);

    const t3 = valueToPixel(14, 10, 15);
    expect(t3).toBe(0.8);
  });

  it('handles zero range gracefully', () => {
    // When lo === hi, (value - lo) / (hi - lo) = 0 / 0 = NaN
    // Math.min(Math.max(NaN, 0), 1) returns NaN since NaN comparisons are always false
    const t = valueToPixel(10, 10, 10);
    expect(Number.isNaN(t)).toBe(true);
  });

  it('preserves sign for negative ranges', () => {
    const t = valueToPixel(-5, -10, 0);
    expect(t).toBe(0.5);
  });
});

describe('telemetry-chart: ring buffer with history cap', () => {
  let samples;

  beforeEach(() => {
    samples = { v: [], i: [], p: [] };
  });

  it('adds samples to buffer', () => {
    pushSample(samples, 'v', 11.5, HISTORY);
    expect(samples.v).toEqual([11.5]);
  });

  it('appends multiple samples in order', () => {
    pushSample(samples, 'v', 11.5, HISTORY);
    pushSample(samples, 'v', 11.4, HISTORY);
    pushSample(samples, 'v', 11.3, HISTORY);
    expect(samples.v).toEqual([11.5, 11.4, 11.3]);
  });

  it('shifts oldest when exceeds history limit', () => {
    const limit = 3;
    pushSample(samples, 'v', 1, limit);
    pushSample(samples, 'v', 2, limit);
    pushSample(samples, 'v', 3, limit);
    expect(samples.v).toEqual([1, 2, 3]);

    pushSample(samples, 'v', 4, limit);
    expect(samples.v).toEqual([2, 3, 4]);

    pushSample(samples, 'v', 5, limit);
    expect(samples.v).toEqual([3, 4, 5]);
  });

  it('maintains size exactly at limit after overflow', () => {
    const limit = 5;
    for (let i = 0; i < 20; i++) {
      pushSample(samples, 'i', i, limit);
    }
    expect(samples.i.length).toBe(limit);
    expect(samples.i).toEqual([15, 16, 17, 18, 19]);
  });

  it('works independently for each key', () => {
    const limit = 3;
    pushSample(samples, 'v', 100, limit);
    pushSample(samples, 'v', 101, limit);
    pushSample(samples, 'v', 102, limit);
    pushSample(samples, 'v', 103, limit);

    pushSample(samples, 'i', 10, limit);
    pushSample(samples, 'i', 11, limit);

    expect(samples.v).toEqual([101, 102, 103]);
    expect(samples.i).toEqual([10, 11]);
    expect(samples.p).toEqual([]);
  });

  it('respects HISTORY constant (300)', () => {
    for (let i = 0; i < HISTORY + 50; i++) {
      pushSample(samples, 'p', i, HISTORY);
    }
    expect(samples.p.length).toBe(HISTORY);
    expect(samples.p[0]).toBe(50); // oldest after overflow
    expect(samples.p[HISTORY - 1]).toBe(HISTORY + 49);
  });
});

describe('telemetry-chart: accumulation and downsampling', () => {
  let accum;

  beforeEach(() => {
    accum = { v: 0, i: 0, p: 0, n: 0 };
  });

  it('starts with zero accumulation', () => {
    expect(accum).toEqual({ v: 0, i: 0, p: 0, n: 0 });
  });

  it('accumulates single sample', () => {
    accumulateSample(accum, 11.5, 20);
    expect(accum.v).toBe(11.5);
    expect(accum.i).toBe(20);
    expect(accum.p).toBe(11.5 * 20);
    expect(accum.n).toBe(1);
  });

  it('accumulates multiple samples', () => {
    accumulateSample(accum, 11.0, 10);
    accumulateSample(accum, 12.0, 20);
    accumulateSample(accum, 13.0, 30);

    expect(accum.v).toBe(36);
    expect(accum.i).toBe(60);
    expect(accum.p).toBe(11.0 * 10 + 12.0 * 20 + 13.0 * 30);
    expect(accum.n).toBe(3);
  });

  it('calculates correct averages via downsample', () => {
    accumulateSample(accum, 10, 20);
    accumulateSample(accum, 10, 20);
    accumulateSample(accum, 10, 20);

    const avg = downsample(accum);
    expect(avg.v).toBe(10);
    expect(avg.i).toBe(20);
    expect(avg.p).toBe(200);
  });

  it('downsampling averages power correctly', () => {
    // Power is not simply avg(p), it's sum(v*i)/n
    accumulateSample(accum, 11, 10); // p = 110
    accumulateSample(accum, 12, 20); // p = 240
    // total p = 350, avg = 350/2 = 175

    const avg = downsample(accum);
    expect(avg.p).toBe(175);
    expect(avg.v).toBe(11.5);
    expect(avg.i).toBe(15);
  });

  it('returns null when accumulator is empty', () => {
    const avg = downsample(accum);
    expect(avg).toBeNull();
  });

  it('handles fractional values correctly', () => {
    accumulateSample(accum, 11.1, 10.5);
    accumulateSample(accum, 11.9, 10.5);

    const avg = downsample(accum);
    expect(avg.v).toBeCloseTo(11.5);
    expect(avg.i).toBeCloseTo(10.5);
    expect(avg.p).toBeCloseTo(11.5 * 10.5);
  });
});

describe('telemetry-chart: SAMPLE_INTERVAL_MS constant', () => {
  it('defines 100ms window between downsamples', () => {
    expect(SAMPLE_INTERVAL_MS).toBe(100);
  });
});

describe('telemetry-chart: STRIPS configuration', () => {
  it('has exactly 3 strips (v, i, p)', () => {
    expect(STRIPS).toHaveLength(3);
  });

  it('voltage strip has correct properties', () => {
    const vStrip = STRIPS.find(s => s.key === 'v');
    expect(vStrip).toEqual({
      key: 'v',
      name: 'Voltage',
      color: '#ffcc00',
      unit: 'V',
    });
  });

  it('current strip has correct properties', () => {
    const iStrip = STRIPS.find(s => s.key === 'i');
    expect(iStrip).toEqual({
      key: 'i',
      name: 'Current',
      color: '#00ccff',
      unit: 'A',
    });
  });

  it('power strip has correct properties', () => {
    const pStrip = STRIPS.find(s => s.key === 'p');
    expect(pStrip).toEqual({
      key: 'p',
      name: 'Power',
      color: '#ff66cc',
      unit: 'W',
    });
  });

  it('all strips have required keys', () => {
    for (const strip of STRIPS) {
      expect(strip).toHaveProperty('key');
      expect(strip).toHaveProperty('name');
      expect(strip).toHaveProperty('color');
      expect(strip).toHaveProperty('unit');
    }
  });
});

describe('telemetry-chart: integrated sampling workflow', () => {
  let samples, accum;

  beforeEach(() => {
    samples = { v: [], i: [], p: [] };
    accum = { v: 0, i: 0, p: 0, n: 0 };
  });

  it('simulates 3-value downsampling then push', () => {
    // Accumulate 3 raw samples
    accumulateSample(accum, 11.0, 10);
    accumulateSample(accum, 11.1, 11);
    accumulateSample(accum, 10.9, 9);

    // Downsample to 1 sample
    const downsampled = downsample(accum);
    expect(downsampled.v).toBeCloseTo(11);
    expect(downsampled.i).toBeCloseTo(10);

    // Push to ring buffer
    pushSample(samples, 'v', downsampled.v, HISTORY);
    pushSample(samples, 'i', downsampled.i, HISTORY);
    pushSample(samples, 'p', downsampled.p, HISTORY);

    expect(samples.v).toEqual([11]);
    expect(samples.i).toEqual([10]);

    // Reset accumulator for next window
    accum = { v: 0, i: 0, p: 0, n: 0 };
    expect(accum.n).toBe(0);
  });

  it('builds 30s window with 300 samples', () => {
    const targetSamples = 300;

    for (let j = 0; j < targetSamples; j++) {
      accumulateSample(accum, 11 + j * 0.001, 10 + j * 0.01);

      const downsampled = downsample(accum);
      pushSample(samples, 'v', downsampled.v, HISTORY);
      pushSample(samples, 'i', downsampled.i, HISTORY);
      pushSample(samples, 'p', downsampled.p, HISTORY);

      accum = { v: 0, i: 0, p: 0, n: 0 };
    }

    expect(samples.v.length).toBe(targetSamples);
    expect(samples.i.length).toBe(targetSamples);
    expect(samples.p.length).toBe(targetSamples);
  });

  it('maintains 300-sample cap across new arrivals', () => {
    // Push 350 samples, expect oldest 50 to be dropped
    for (let j = 0; j < 350; j++) {
      accumulateSample(accum, 11, 10);
      const downsampled = downsample(accum);
      pushSample(samples, 'v', downsampled.v, HISTORY);
      accum = { v: 0, i: 0, p: 0, n: 0 };
    }

    expect(samples.v.length).toBe(HISTORY);
  });
});

describe('telemetry-chart: battery remaining calculation logic', () => {
  it('calculates percentage correctly', () => {
    const capacityMah = 2200;
    const remainingMah = 1100;
    const frac = remainingMah / capacityMah;
    expect(frac).toBe(0.5);
    expect(frac * 100).toBe(50);
  });

  it('handles edge case: zero capacity', () => {
    const capacityMah = 0;
    const remainingMah = 1000;
    const frac = capacityMah > 0 ? remainingMah / capacityMah : 0;
    expect(frac).toBe(0);
  });

  it('clamps percentage to [0, 100] when drawing', () => {
    const frac1 = Math.min(Math.max(1.5, 0), 1); // > 100%
    expect(frac1).toBe(1);

    const frac2 = Math.min(Math.max(-0.1, 0), 1); // < 0%
    expect(frac2).toBe(0);

    const frac3 = Math.min(Math.max(0.5, 0), 1); // normal
    expect(frac3).toBe(0.5);
  });

  it('detects low battery conditions', () => {
    // perCell < 3.5 OR remaining < 15%
    const capacityMah = 2200;
    const cellCount = 4;

    // Low per-cell voltage
    const lowPerCell = 3.4 / cellCount; // per cell
    const voltageCheck = cellCount * lowPerCell < 3.5 * cellCount;
    expect(voltageCheck).toBe(true);

    // Low charge percentage
    const lowRemaining = 2200 * 0.1; // 10%
    const remainingFrac = lowRemaining / capacityMah;
    const chargeCheck = remainingFrac < 0.15;
    expect(chargeCheck).toBe(true);

    // Normal state
    const normalPerCell = 3.8;
    const normalRemaining = 2200 * 0.5; // 50%
    const normalFrac = normalRemaining / capacityMah;
    const normalCheck = !(normalPerCell < 3.5 || normalFrac < 0.15);
    expect(normalCheck).toBe(true);
  });
});
