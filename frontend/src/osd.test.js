import { describe, it, expect } from 'vitest';
import {
  quatToPitchRoll, mahUsed, batteryFraction, formatTimer,
  throttlePercent, batteryWarning, rssiFromSignal,
} from './osd.js';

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
});
