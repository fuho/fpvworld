import { describe, it, expect } from 'vitest';
import {
  RATE_CURVES, targetRateDegS, maxRateDegS, sampleCurve,
} from './rate-curve.js';

// Mirrors the reference values in rust/src/rates.rs's #[cfg(test)] block so the
// JS port stays bit-for-bit faithful to the Rust/Betaflight rc.c math.
function cfg(curve, rc_rate, rc_expo, super_rate, quick_rates_rc_expo = true) {
  return { curve, rc_rate, rc_expo, super_rate, quick_rates_rc_expo };
}

const SETPOINT_RATE_LIMIT = 1998.0;

describe('rate-curve structural properties (all curves)', () => {
  it('zero stick -> zero rate', () => {
    for (const curve of RATE_CURVES) {
      const r = cfg(curve, 100, 30, 70);
      expect(targetRateDegS(r, 0.0)).toBe(0.0);
    }
  });

  it('curves are odd-symmetric', () => {
    for (const curve of RATE_CURVES) {
      const r = cfg(curve, 120, 35, 70);
      for (const s of [0.1, 0.3, 0.6, 0.9, 1.0]) {
        const pos = targetRateDegS(r, s);
        const neg = targetRateDegS(r, -s);
        expect(Math.abs(pos + neg)).toBeLessThan(1e-9);
      }
    }
  });

  it('curves are monotone increasing on [0, 1]', () => {
    for (const curve of RATE_CURVES) {
      const r = cfg(curve, 110, 30, 70);
      let prev = -Infinity;
      for (let s = 0; s <= 1.0 + 1e-9; s += 0.05) {
        const v = targetRateDegS(r, s);
        expect(v + 1e-9).toBeGreaterThanOrEqual(prev);
        prev = v;
      }
    }
  });

  it('max rate equals full-stick value', () => {
    for (const curve of RATE_CURVES) {
      const r = cfg(curve, 120, 30, 70);
      expect(Math.abs(maxRateDegS(r) - targetRateDegS(r, 1.0))).toBeLessThan(1e-9);
    }
  });

  it('clamps stick beyond unit magnitude', () => {
    const r = cfg('actual', 7, 30, 67);
    expect(targetRateDegS(r, 2.0)).toBe(targetRateDegS(r, 1.0));
    expect(targetRateDegS(r, -2.0)).toBe(targetRateDegS(r, -1.0));
  });
});

describe('rate-curve reference values', () => {
  it('actual: stick 1 -> ~max (670), near-center slope = center sensitivity', () => {
    // center = rcRates*10 = 70, max = rates*10 = 670, expo 0.3.
    const r = cfg('actual', 7, 30, 67);
    expect(Math.abs(targetRateDegS(r, 1.0) - 670.0)).toBeLessThan(1e-9);
    expect(Math.abs(targetRateDegS(r, 0.001) - 0.07)).toBeLessThan(1e-3);
  });

  it('betaflight reference', () => {
    // rc_rate 1.00, super 0.70, expo 0: 200 / (1 - 0.7) = 666.67 deg/s.
    const r = cfg('betaflight', 100, 0, 70);
    expect(Math.abs(targetRateDegS(r, 1.0) - 200.0 / 0.3)).toBeLessThan(1e-6);
    // No super, no expo -> linear 200 at full, 100 at half.
    const lin = cfg('betaflight', 100, 0, 0);
    expect(Math.abs(targetRateDegS(lin, 1.0) - 200.0)).toBeLessThan(1e-9);
    expect(Math.abs(targetRateDegS(lin, 0.5) - 100.0)).toBeLessThan(1e-9);
  });

  it('betaflight rc_rate incremental above 2.0', () => {
    // rc_rate 2.5, no super/expo: 2.5 + 14.54*0.5 = 9.77 -> 200*9.77 = 1954.
    const r = cfg('betaflight', 250, 0, 0);
    expect(Math.abs(targetRateDegS(r, 1.0) - 200.0 * 9.77)).toBeLessThan(1e-6);
  });

  it('kiss reference', () => {
    // use_rates = 1/(1-0.7) = 3.3333; cmd = 0.1; angle = 2000*3.3333*0.1 = 666.67.
    const r = cfg('kiss', 100, 0, 70);
    expect(Math.abs(targetRateDegS(r, 1.0) - 2000.0 / 3.0)).toBeLessThan(1e-6);
  });

  it('kiss clamps to the setpoint limit', () => {
    const r = cfg('kiss', 255, 0, 99);
    expect(Math.abs(targetRateDegS(r, 1.0) - SETPOINT_RATE_LIMIT)).toBeLessThan(1e-9);
  });

  it('quick reference', () => {
    // maxDPS = max(700,200)=700; superCfg = 1 - 200/700; angle = 700.
    const r = cfg('quick', 100, 0, 70);
    expect(Math.abs(targetRateDegS(r, 1.0) - 700.0)).toBeLessThan(1e-6);
  });

  it('quick expo flag reshapes mid-stick only', () => {
    const on = cfg('quick', 100, 40, 70, true);
    const off = cfg('quick', 100, 40, 70, false);
    expect(Math.abs(targetRateDegS(on, 1.0) - targetRateDegS(off, 1.0))).toBeLessThan(1e-6);
    expect(Math.abs(targetRateDegS(on, 0.5) - targetRateDegS(off, 0.5))).toBeGreaterThan(1.0);
  });

  it('quick defaults quick_rates_rc_expo to true when omitted', () => {
    const explicitOn = cfg('quick', 100, 40, 70, true);
    const omitted = { curve: 'quick', rc_rate: 100, rc_expo: 40, super_rate: 70 };
    expect(targetRateDegS(omitted, 0.5)).toBeCloseTo(targetRateDegS(explicitOn, 0.5), 9);
  });

  it('raceflight reference', () => {
    const r = cfg('raceflight', 37, 0, 0);
    expect(Math.abs(targetRateDegS(r, 1.0) - 370.0)).toBeLessThan(1e-9);
    const s = cfg('raceflight', 37, 0, 50);
    expect(Math.abs(targetRateDegS(s, 1.0) - 370.0 * 1.5)).toBeLessThan(1e-6);
  });

  it('expo softens mid-stick for every curve', () => {
    const params = [
      ['betaflight', 120, 70],
      ['raceflight', 50, 50],
      ['kiss', 100, 70],
      ['actual', 7, 67],
      ['quick', 100, 70],
    ];
    for (const [curve, rc_rate, super_rate] of params) {
      const lo = targetRateDegS(cfg(curve, rc_rate, 0, super_rate), 0.5);
      const hi = targetRateDegS(cfg(curve, rc_rate, 80, super_rate), 0.5);
      expect(hi).toBeLessThan(lo);
      expect(hi).toBeGreaterThan(0.0);
    }
  });

  it('unknown curve falls back to actual', () => {
    const fallback = cfg('bogus', 7, 30, 67);
    const actual = cfg('actual', 7, 30, 67);
    expect(targetRateDegS(fallback, 0.5)).toBeCloseTo(targetRateDegS(actual, 0.5), 9);
  });
});

describe('sampleCurve', () => {
  it('returns n points spanning [-1, 1] inclusive', () => {
    const pts = sampleCurve(cfg('actual', 7, 30, 67), 81);
    expect(pts).toHaveLength(81);
    expect(pts[0].x).toBeCloseTo(-1.0, 9);
    expect(pts[80].x).toBeCloseTo(1.0, 9);
    expect(pts[40].x).toBeCloseTo(0.0, 9);
    expect(pts[40].y).toBe(0.0);
  });

  it('handles string-typed numeric fields (as DOM inputs supply)', () => {
    const r = { curve: 'actual', rc_rate: '7', rc_expo: '30', super_rate: '67' };
    expect(Math.abs(targetRateDegS(r, 1.0) - 670.0)).toBeLessThan(1e-9);
  });
});
