import { describe, it, expect } from 'vitest';
import { rushGain, rushFilterHz, howlGain } from './wind-audio.js';

describe('rushGain', () => {
  it('is 0 at rest', () => {
    expect(rushGain(0, 22)).toBe(0);
  });

  it('rises monotonically with airspeed', () => {
    expect(rushGain(5, 22)).toBeLessThan(rushGain(10, 22));
    expect(rushGain(10, 22)).toBeLessThan(rushGain(20, 22));
  });

  it('reaches 1 at the speed reference', () => {
    expect(rushGain(22, 22)).toBeCloseTo(1, 5);
  });

  it('is clamped to 1 above the reference', () => {
    expect(rushGain(100, 22)).toBe(1);
  });

  it('handles negative / NaN as 0', () => {
    expect(rushGain(-5, 22)).toBe(0);
    expect(rushGain(NaN, 22)).toBe(0);
  });

  it('is cubic (t^3) at mid-speed', () => {
    // At half the reference speed, t = 0.5 → t^3 = 0.125.
    expect(rushGain(11, 22)).toBeCloseTo(0.125, 3);
  });
});

describe('rushFilterHz', () => {
  it('is at the lo value at rest', () => {
    expect(rushFilterHz(0, 900, 3400, 22)).toBeCloseTo(900, 5);
  });

  it('is at the hi value at the speed reference', () => {
    expect(rushFilterHz(22, 900, 3400, 22)).toBeCloseTo(3400, 5);
  });

  it('rises monotonically with airspeed', () => {
    expect(rushFilterHz(5, 900, 3400, 22)).toBeLessThan(rushFilterHz(15, 900, 3400, 22));
  });
});

describe('howlGain', () => {
  it('is 0 at calm', () => {
    expect(howlGain(0, 8)).toBe(0);
  });

  it('reaches 1 at the howl reference wind speed', () => {
    expect(howlGain(8, 8)).toBeCloseTo(1, 5);
  });

  it('is clamped to 1 above the reference', () => {
    expect(howlGain(100, 8)).toBe(1);
  });

  it('rises linearly', () => {
    expect(howlGain(4, 8)).toBeCloseTo(0.5, 5);
  });

  it('handles NaN as 0', () => {
    expect(howlGain(NaN, 8)).toBe(0);
  });
});
