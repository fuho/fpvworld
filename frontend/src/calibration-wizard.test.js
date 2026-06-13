import { describe, it, expect } from 'vitest';
import { detectPeakAxis } from './calibration-wizard.js';

// detectPeakAxis is the only DOM-free export; the rest is tested via the DOM.

describe('detectPeakAxis', () => {
  it('returns -1 for fewer than 2 samples', () => {
    expect(detectPeakAxis([])).toBe(-1);
    expect(detectPeakAxis([{ axisValues: [0, 0, 0, 0] }])).toBe(-1);
  });

  it('returns -1 when all axes are at rest', () => {
    const samples = Array.from({ length: 10 }, () => ({ axisValues: [0, 0, 0, 0] }));
    expect(detectPeakAxis(samples)).toBe(-1);
  });

  it('detects the axis with the largest movement', () => {
    // Axis 2 swings hard; others barely move
    const samples = Array.from({ length: 20 }, (_, i) => ({
      axisValues: [0.01, -0.01, i % 2 === 0 ? 0.9 : -0.9, 0],
    }));
    expect(detectPeakAxis(samples)).toBe(2);
  });

  it('distinguishes between two active axes, picking the more active one', () => {
    const samples = Array.from({ length: 20 }, (_, i) => ({
      // Axis 0: oscillates ±0.3; axis 1: oscillates ±0.8
      axisValues: [i % 2 === 0 ? 0.3 : -0.3, i % 2 === 0 ? 0.8 : -0.8],
    }));
    expect(detectPeakAxis(samples)).toBe(1);
  });

  it('ignores tiny jitter below the variance threshold', () => {
    // Axis 0: tiny jitter ±0.02; axis 1: at rest
    const samples = Array.from({ length: 10 }, (_, i) => ({
      axisValues: [i % 2 === 0 ? 0.02 : -0.02, 0],
    }));
    // Variance = 0.02^2 = 0.0004, well below MIN_VARIANCE (0.01), so -1
    expect(detectPeakAxis(samples)).toBe(-1);
  });
});
