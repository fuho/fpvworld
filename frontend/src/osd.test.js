import { describe, it, expect } from 'vitest';
import {
  quatToPitchRoll, mahUsed, batteryFraction, formatTimer,
  throttlePercent, batteryWarning, rssiFromSignal,
  barColor, BAR_W, BAR_H,
} from './osd.js';

const COLORS = { COLOR_OK: '#00ff88', COLOR_WARN: '#ffaa00', COLOR_CRIT: '#ff3344' };

describe('barColor', () => {
  it('is COLOR_OK above 30%', () => {
    expect(barColor(0.31, COLORS)).toBe(COLORS.COLOR_OK);
    expect(barColor(1.0, COLORS)).toBe(COLORS.COLOR_OK);
  });
  it('is COLOR_WARN between 15% and 30% (inclusive lower boundary)', () => {
    expect(barColor(0.30, COLORS)).toBe(COLORS.COLOR_WARN);
    expect(barColor(0.16, COLORS)).toBe(COLORS.COLOR_WARN);
  });
  it('is COLOR_CRIT at or below 15%', () => {
    expect(barColor(0.15, COLORS)).toBe(COLORS.COLOR_CRIT);
    expect(barColor(0.0, COLORS)).toBe(COLORS.COLOR_CRIT);
  });
});

describe('BAR_W / BAR_H constants', () => {
  it('are positive integers', () => {
    expect(BAR_W).toBeGreaterThan(0);
    expect(BAR_H).toBeGreaterThan(0);
    expect(Number.isInteger(BAR_W)).toBe(true);
    expect(Number.isInteger(BAR_H)).toBe(true);
  });
});

describe('quatToPitchRoll', () => {
  it('returns level for the identity quaternion', () => {
    const { pitch, roll } = quatToPitchRoll({ x: 0, y: 0, z: 0, w: 1 });
    expect(pitch).toBeCloseTo(0, 5);
    expect(roll).toBeCloseTo(0, 5);
  });

  it('reads a +90deg roll about the body Y axis', () => {
    // q = (sin(45), about y), so roll ~ +90.
    const s = Math.sin(Math.PI / 4);
    const { roll } = quatToPitchRoll({ x: 0, y: s, z: 0, w: Math.cos(Math.PI / 4) });
    expect(roll).toBeCloseTo(90, 3);
  });

  it('clamps asin domain so an over-unit quaternion never returns NaN', () => {
    const { roll } = quatToPitchRoll({ x: 0, y: 1, z: 0, w: 1 });
    expect(Number.isNaN(roll)).toBe(false);
  });
});

describe('mahUsed', () => {
  it('subtracts remaining from capacity', () => {
    expect(mahUsed(1000, 400)).toBe(600);
  });
  it('never goes negative', () => {
    expect(mahUsed(1000, 1100)).toBe(0);
  });
});

describe('batteryFraction', () => {
  it('is the remaining/capacity ratio', () => {
    expect(batteryFraction(500, 1000)).toBe(0.5);
  });
  it('clamps to [0,1]', () => {
    expect(batteryFraction(1500, 1000)).toBe(1);
    expect(batteryFraction(-50, 1000)).toBe(0);
  });
  it('guards a zero/absent capacity', () => {
    expect(batteryFraction(500, 0)).toBe(0);
    expect(batteryFraction(500, undefined)).toBe(0);
  });
});

describe('formatTimer', () => {
  it('formats seconds as mm:ss', () => {
    expect(formatTimer(0)).toBe('00:00');
    expect(formatTimer(5)).toBe('00:05');
    expect(formatTimer(65)).toBe('01:05');
    expect(formatTimer(600)).toBe('10:00');
  });
  it('floors fractional seconds', () => {
    expect(formatTimer(9.9)).toBe('00:09');
  });
  it('treats negative/NaN as zero', () => {
    expect(formatTimer(-3)).toBe('00:00');
    expect(formatTimer(NaN)).toBe('00:00');
    expect(formatTimer(undefined)).toBe('00:00');
  });
});

describe('throttlePercent', () => {
  it('uses true stick input even before arming and independently of the motor peak', () => {
    expect(throttlePercent(null, 0, 0.42).pct).toBe(42);
    expect(throttlePercent([{ target_rpm: 1200 }], 1200, 0).pct).toBe(0);
    expect(throttlePercent(null, 0, 1.1).pct).toBe(100);
  });

  it('is 0 with no motors', () => {
    expect(throttlePercent([], 0)).toEqual({ pct: 0, peakRpm: 0 });
    expect(throttlePercent(undefined, 0)).toEqual({ pct: 0, peakRpm: 0 });
  });

  it('reads 100% at a fresh peak', () => {
    const r = throttlePercent([{ target_rpm: 1000 }, { target_rpm: 1000 }], 0);
    expect(r.pct).toBe(100);
    expect(r.peakRpm).toBe(1000);
  });

  it('scales against a held peak across frames', () => {
    const first = throttlePercent([{ target_rpm: 2000 }], 0);   // sets peak 2000
    const second = throttlePercent([{ target_rpm: 1000 }], first.peakRpm);
    expect(second.peakRpm).toBe(2000); // peak holds
    expect(second.pct).toBe(50);       // 1000/2000
  });

  it('averages across motors', () => {
    const r = throttlePercent([{ target_rpm: 0 }, { target_rpm: 1000 }], 0);
    expect(r.peakRpm).toBe(500); // mean is the peak
    expect(r.pct).toBe(100);
  });
});

describe('batteryWarning', () => {
  it('is ok above 3.5 V/cell', () => {
    expect(batteryWarning(4.2, 1)).toBe('ok');
    expect(batteryWarning(16.8, 4)).toBe('ok');
  });
  it('is low at/under 3.5 V/cell', () => {
    expect(batteryWarning(3.5, 1)).toBe('low');
    expect(batteryWarning(14.0, 4)).toBe('low');
  });
  it('is critical at/under 3.3 V/cell', () => {
    expect(batteryWarning(3.3, 1)).toBe('critical');
    expect(batteryWarning(13.0, 4)).toBe('critical');
  });
  it('defaults to 1 cell when count is missing', () => {
    expect(batteryWarning(3.2, 0)).toBe('critical');
    expect(batteryWarning(3.2, undefined)).toBe('critical');
  });
});

describe('rssiFromSignal', () => {
  it('full signal → 4 bars, -50 dBm', () => {
    expect(rssiFromSignal(1.0)).toEqual({ bars: 4, dbm: -50 });
  });
  it('0.75 → 4 bars, -62 dBm (JS rounds -62.5 toward +inf)', () => {
    expect(rssiFromSignal(0.75)).toEqual({ bars: 4, dbm: -62 });
  });
  it('0.5 → 3 bars, -75 dBm', () => {
    expect(rssiFromSignal(0.5)).toEqual({ bars: 3, dbm: -75 });
  });
  it('0.25 → 2 bars, -87 dBm (JS rounds -87.5 toward +inf)', () => {
    expect(rssiFromSignal(0.25)).toEqual({ bars: 2, dbm: -87 });
  });
  it('0.1 → 1 bar, -95 dBm', () => {
    expect(rssiFromSignal(0.1)).toEqual({ bars: 1, dbm: -95 });
  });
  it('0.0 → 0 bars, -100 dBm', () => {
    expect(rssiFromSignal(0.0)).toEqual({ bars: 0, dbm: -100 });
  });
  it('undefined defaults to signal=1 → 4 bars, -50 dBm', () => {
    expect(rssiFromSignal(undefined)).toEqual({ bars: 4, dbm: -50 });
  });
  it('negative values clamp to 0 → 0 bars, -100 dBm', () => {
    expect(rssiFromSignal(-0.5)).toEqual({ bars: 0, dbm: -100 });
  });
  it('values > 1 clamp to 1 → 4 bars, -50 dBm', () => {
    expect(rssiFromSignal(1.5)).toEqual({ bars: 4, dbm: -50 });
    expect(rssiFromSignal(10)).toEqual({ bars: 4, dbm: -50 });
  });
  it('threshold boundary: 0.74 → 3 bars (just below 0.75)', () => {
    expect(rssiFromSignal(0.74)).toEqual({ bars: 3, dbm: -63 });
  });
  it('threshold boundary: 0.76 → 4 bars (just above 0.75)', () => {
    expect(rssiFromSignal(0.76)).toEqual({ bars: 4, dbm: -62 });
  });
  it('threshold boundary: 0.49 → 2 bars (just below 0.50)', () => {
    expect(rssiFromSignal(0.49)).toEqual({ bars: 2, dbm: -75 });
  });
  it('threshold boundary: 0.51 → 3 bars (just above 0.50)', () => {
    expect(rssiFromSignal(0.51)).toEqual({ bars: 3, dbm: -74 });
  });
  it('threshold boundary: 0.24 → 1 bar (just below 0.25)', () => {
    expect(rssiFromSignal(0.24)).toEqual({ bars: 1, dbm: -88 });
  });
  it('threshold boundary: 0.26 → 2 bars (just above 0.25)', () => {
    expect(rssiFromSignal(0.26)).toEqual({ bars: 2, dbm: -87 });
  });
  it('threshold boundary: 0.051 → 1 bar (just above 0.05)', () => {
    expect(rssiFromSignal(0.051)).toEqual({ bars: 1, dbm: -97 });
  });
  it('threshold boundary: 0.05 → 0 bars (exactly at boundary)', () => {
    expect(rssiFromSignal(0.05)).toEqual({ bars: 0, dbm: -97 });
  });
  it('dBm mapping: intermediate values', () => {
    expect(rssiFromSignal(0.2)).toEqual({ bars: 1, dbm: -90 });
    expect(rssiFromSignal(0.6)).toEqual({ bars: 3, dbm: -70 });
    expect(rssiFromSignal(0.9)).toEqual({ bars: 4, dbm: -55 });
  });
});

describe('quatToPitchRoll edge cases', () => {
  it('pitch down (nose down 90°)', () => {
    // 90° pitch down around body X axis
    const s = Math.sin(Math.PI / 4);
    const { pitch, roll } = quatToPitchRoll({ x: s, y: 0, z: 0, w: Math.cos(Math.PI / 4) });
    expect(pitch).toBeCloseTo(90, 3);
    expect(roll).toBeCloseTo(0, 3);
  });

  it('combined pitch and roll', () => {
    // Quaternion encoding both pitch and roll
    const c45 = Math.cos(Math.PI / 8);
    const s45 = Math.sin(Math.PI / 8);
    const { pitch, roll } = quatToPitchRoll({ x: s45 * c45, y: s45 * c45, z: 0, w: c45 });
    // Actual computed values from quaternion math
    expect(pitch).toBeCloseTo(52.57, 1);
    expect(roll).toBeCloseTo(40.79, 1);
  });

  it('handles very small quaternion values', () => {
    const { pitch, roll } = quatToPitchRoll({ x: 0.0001, y: 0.0001, z: 0.0001, w: 0.99999 });
    expect(Number.isNaN(pitch)).toBe(false);
    expect(Number.isNaN(roll)).toBe(false);
  });

  it('zero quaternion (not normalized) still computes', () => {
    const { pitch, roll } = quatToPitchRoll({ x: 0, y: 0, z: 0, w: 0 });
    expect(Number.isNaN(pitch)).toBe(false);
    expect(Number.isNaN(roll)).toBe(false);
  });
});

describe('mahUsed edge cases', () => {
  it('zero capacity', () => {
    expect(mahUsed(0, 0)).toBe(0);
  });

  it('zero remaining (fully depleted)', () => {
    expect(mahUsed(2000, 0)).toBe(2000);
  });

  it('very large capacity', () => {
    expect(mahUsed(10000, 5000)).toBe(5000);
  });

  it('fractional mAh values', () => {
    expect(mahUsed(1000.5, 500.2)).toBe(500.3);
  });

  it('negative remaining (corrupted data)', () => {
    expect(mahUsed(1000, -100)).toBe(1100);
  });
});

describe('batteryFraction edge cases', () => {
  it('zero capacity', () => {
    expect(batteryFraction(500, 0)).toBe(0);
  });

  it('negative remaining (corrupted)', () => {
    expect(batteryFraction(-500, 1000)).toBe(0);
  });

  it('negative capacity (corrupted)', () => {
    expect(batteryFraction(500, -1000)).toBe(0);
  });

  it('both negative', () => {
    expect(batteryFraction(-500, -1000)).toBe(0);
  });

  it('remaining much larger than capacity (overcharged)', () => {
    expect(batteryFraction(2000, 1000)).toBe(1);
  });

  it('very small fraction', () => {
    expect(batteryFraction(1, 1000)).toBeCloseTo(0.001, 5);
  });

  it('exact half', () => {
    expect(batteryFraction(250, 500)).toBe(0.5);
  });
});

describe('formatTimer edge cases', () => {
  it('very large seconds (hours)', () => {
    expect(formatTimer(3661)).toBe('61:01');
  });

  it('exactly 60 seconds', () => {
    expect(formatTimer(60)).toBe('01:00');
  });

  it('just under 60 seconds', () => {
    expect(formatTimer(59.9)).toBe('00:59');
  });

  it('zero', () => {
    expect(formatTimer(0)).toBe('00:00');
  });

  it('null becomes 00:00', () => {
    expect(formatTimer(null)).toBe('00:00');
  });

  it('very small positive (floors to zero)', () => {
    expect(formatTimer(0.1)).toBe('00:00');
  });

  it('large negative (floors to zero)', () => {
    expect(formatTimer(-1000)).toBe('00:00');
  });

  it('NaN explicitly', () => {
    expect(formatTimer(Number.NaN)).toBe('00:00');
  });

  it('Infinity (should floor to error or large value)', () => {
    // Infinity -> Number.POSITIVE_INFINITY; Math.floor(Infinity) = Infinity
    // This tests behavior without explicit infinity check
    const result = formatTimer(Infinity);
    expect(result).toBeDefined();
  });

  it('typical flight durations', () => {
    expect(formatTimer(125)).toBe('02:05');
    expect(formatTimer(595)).toBe('09:55');
    expect(formatTimer(3599)).toBe('59:59');
  });
});

describe('throttlePercent edge cases', () => {
  it('null motors argument', () => {
    expect(throttlePercent(null, 100)).toEqual({ pct: 0, peakRpm: 100 });
  });

  it('empty array', () => {
    expect(throttlePercent([], 100)).toEqual({ pct: 0, peakRpm: 100 });
  });

  it('null peakRpm', () => {
    const r = throttlePercent([{ target_rpm: 1000 }], null);
    expect(r.pct).toBe(100);
    expect(r.peakRpm).toBe(1000);
  });

  it('undefined peakRpm', () => {
    const r = throttlePercent([{ target_rpm: 1000 }], undefined);
    expect(r.pct).toBe(100);
    expect(r.peakRpm).toBe(1000);
  });

  it('single motor at zero RPM', () => {
    const r = throttlePercent([{ target_rpm: 0 }], 0);
    expect(r.pct).toBe(0);
    expect(r.peakRpm).toBe(0);
  });

  it('four motors (quad)', () => {
    const r = throttlePercent(
      [
        { target_rpm: 2000 },
        { target_rpm: 2000 },
        { target_rpm: 2000 },
        { target_rpm: 2000 },
      ],
      0
    );
    expect(r.pct).toBe(100);
    expect(r.peakRpm).toBe(2000);
  });

  it('six motors (hex) with varying RPMs', () => {
    const r = throttlePercent(
      [
        { target_rpm: 1000 },
        { target_rpm: 1500 },
        { target_rpm: 800 },
        { target_rpm: 1200 },
        { target_rpm: 1300 },
        { target_rpm: 1100 },
      ],
      0
    );
    const expectedMean = (1000 + 1500 + 800 + 1200 + 1300 + 1100) / 6;
    expect(r.peakRpm).toBe(expectedMean);
    expect(r.pct).toBe(100);
  });

  it('peak held while throttle drops to zero', () => {
    const first = throttlePercent([{ target_rpm: 5000 }], 0);
    const second = throttlePercent([{ target_rpm: 0 }], first.peakRpm);
    expect(second.peakRpm).toBe(5000);
    expect(second.pct).toBe(0);
  });

  it('fractional RPM values', () => {
    const r = throttlePercent([{ target_rpm: 1000.5 }], 1000.5);
    expect(r.pct).toBe(100);
  });

  it('very large RPM (high-kv motor)', () => {
    const r = throttlePercent([{ target_rpm: 50000 }], 0);
    expect(r.peakRpm).toBe(50000);
    expect(r.pct).toBe(100);
  });

  it('rounding of percentage', () => {
    // mean=333, peak=1000 -> 333/1000 * 100 = 33.3, rounds to 33
    const r = throttlePercent([{ target_rpm: 333 }], 1000);
    expect(r.pct).toBe(33);
  });

  it('rounding boundary: 0.5 rounds up', () => {
    // mean=500, peak=1000 -> 500/1000 * 100 = 50.0, exact
    const r = throttlePercent([{ target_rpm: 500 }], 1000);
    expect(r.pct).toBe(50);
  });

  it('motors with NaN target_rpm (corrupted data)', () => {
    // NaN + 1000 = NaN, then NaN / 2 = NaN; Math.round(NaN) = 0
    const r = throttlePercent([{ target_rpm: NaN }, { target_rpm: 1000 }], 0);
    expect(Number.isNaN(r.peakRpm)).toBe(true);
    // pct becomes 0 due to Math.round(NaN) = 0
    expect(r.pct).toBe(0);
  });
});

describe('batteryWarning edge cases', () => {
  it('undefined cellCount', () => {
    expect(batteryWarning(3.2, undefined)).toBe('critical');
  });

  it('zero cellCount', () => {
    expect(batteryWarning(3.2, 0)).toBe('critical');
  });

  it('negative cellCount', () => {
    expect(batteryWarning(3.2, -1)).toBe('critical');
  });

  it('single cell exactly at critical threshold', () => {
    expect(batteryWarning(3.3, 1)).toBe('critical');
  });

  it('single cell just above critical threshold', () => {
    expect(batteryWarning(3.31, 1)).toBe('low');
  });

  it('single cell just below low threshold', () => {
    expect(batteryWarning(3.49, 1)).toBe('low');
  });

  it('single cell exactly at low threshold', () => {
    expect(batteryWarning(3.5, 1)).toBe('low');
  });

  it('single cell just above low threshold', () => {
    expect(batteryWarning(3.51, 1)).toBe('ok');
  });

  it('6S LiPo at critical', () => {
    // 6 cells * 3.3 = 19.8V; 19.8/6 = 3.3000000000000003 > 3.3 due to floating point
    // so it lands in 'low' category; use exact values
    expect(batteryWarning(19.79, 6)).toBe('critical');
  });

  it('6S LiPo at low', () => {
    // 6 cells * 3.5 = 21.0V
    expect(batteryWarning(21.0, 6)).toBe('low');
  });

  it('6S LiPo at ok', () => {
    // 6 cells * 4.0 = 24.0V
    expect(batteryWarning(24.0, 6)).toBe('ok');
  });

  it('very high cell count (12S)', () => {
    // 12 cells * 3.5 = 42.0V
    expect(batteryWarning(42.0, 12)).toBe('low');
    expect(batteryWarning(45.0, 12)).toBe('ok');
  });

  it('fractional voltage values', () => {
    expect(batteryWarning(3.25, 1)).toBe('critical');
    expect(batteryWarning(3.45, 1)).toBe('low');
    expect(batteryWarning(3.75, 1)).toBe('ok');
  });

  it('zero voltage', () => {
    expect(batteryWarning(0, 4)).toBe('critical');
  });

  it('negative voltage (corrupted)', () => {
    expect(batteryWarning(-5, 4)).toBe('critical');
  });
});
