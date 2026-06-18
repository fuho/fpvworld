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

// ---------------------------------------------------------------------------
// Extended edge-case coverage (added by auto/tuning-ui-tests)
// ---------------------------------------------------------------------------

describe('rate-curve clamping: stick magnitude > 1', () => {
  // The clamp inside targetRateDegS must cap ALL values >= |1| to the |stick|=1
  // result, for every curve.  Existing tests only covered 'actual'.
  for (const curve of ['betaflight', 'raceflight', 'kiss', 'quick']) {
    it(`${curve}: stick > 1 clamps to stick = 1`, () => {
      const r = cfg(curve, 120, 30, 70);
      expect(targetRateDegS(r, 1.5)).toBeCloseTo(targetRateDegS(r, 1.0), 9);
      expect(targetRateDegS(r, 99)).toBeCloseTo(targetRateDegS(r, 1.0), 9);
    });
    it(`${curve}: stick < -1 clamps to stick = -1`, () => {
      const r = cfg(curve, 120, 30, 70);
      expect(targetRateDegS(r, -1.5)).toBeCloseTo(targetRateDegS(r, -1.0), 9);
      expect(targetRateDegS(r, -99)).toBeCloseTo(targetRateDegS(r, -1.0), 9);
    });
  }
});

describe('rate-curve: extreme parameter values', () => {
  it('betaflight rc_rate 0 -> all outputs are zero', () => {
    const r = cfg('betaflight', 0, 0, 0);
    for (const s of [0, 0.5, 1.0]) {
      expect(targetRateDegS(r, s)).toBe(0.0);
    }
  });

  it('betaflight max rc_rate (255) gives a huge but finite rate', () => {
    const r = cfg('betaflight', 255, 0, 0);
    const rate = targetRateDegS(r, 1.0);
    expect(Number.isFinite(rate)).toBe(true);
    expect(rate).toBeGreaterThan(0);
  });

  it('betaflight super_rate 99 clamps denominator to 0.01 (x1 = 100)', () => {
    // superFactor = 1 / clamp(1 - 1*(99/100), 0.01, 1) = 1 / 0.01 = 100
    const r = cfg('betaflight', 100, 0, 99);
    const rate = targetRateDegS(r, 1.0);
    expect(Number.isFinite(rate)).toBe(true);
    expect(rate).toBeCloseTo(200 * 100, 3);
  });

  it('kiss super_rate 99 hits clamp and respects SETPOINT_RATE_LIMIT', () => {
    const r = cfg('kiss', 255, 0, 99);
    expect(Math.abs(targetRateDegS(r, 1.0))).toBeLessThanOrEqual(SETPOINT_RATE_LIMIT + 1e-6);
  });

  it('quick: rc_rate 0 (rc < 1e-9) returns 0', () => {
    const r = cfg('quick', 0, 0, 70);
    expect(targetRateDegS(r, 1.0)).toBe(0.0);
    expect(targetRateDegS(r, 0.5)).toBe(0.0);
  });

  it('quick: super_rate below rc_rate/2 clamps maxDPS to rc', () => {
    // maxDps = max(rates*10, rc) where rc = rc_rate*2. If rates*10 < rc,
    // maxDps = rc and superFactorConfig = 0 -> superFactor = 1.
    // So output = curveV * rc (clamped to SETPOINT_RATE_LIMIT).
    const r = cfg('quick', 50, 0, 0); // rc = 100, rates*10 = 0
    const rate = targetRateDegS(r, 1.0);
    // With expo=0 and quickRcExpo=true: curveV = x*(1-0)=1, superFactor=1/clamp(1-0,0.01,1)=1
    expect(rate).toBeCloseTo(100.0, 6);
  });

  it('raceflight: zero rc_rate gives zero rate regardless of super', () => {
    const r = cfg('raceflight', 0, 0, 99);
    expect(targetRateDegS(r, 1.0)).toBe(0.0);
  });

  it('raceflight: super_rate 99 caps gain factor at 1 + clamp(0.99,0,0.99)=1.99', () => {
    const r = cfg('raceflight', 37, 0, 99);
    // angle = 10*37*1 * (1 + clamp(99*0.01,0,0.99)) = 370 * 1.99
    const expected = 370.0 * 1.99;
    expect(Math.abs(targetRateDegS(r, 1.0) - expected)).toBeLessThan(1e-6);
  });

  it('actual: rates*10 == center sensitivity -> stickMovement = 0, output = centerSensitivity*x', () => {
    // rc_rate * 10 == rates * 10 => centerSensitivity == rates*10, stickMovement = max(0,0) = 0
    // output = x * centerSensitivity
    const r = cfg('actual', 5, 30, 5); // both = 50 deg/s
    expect(targetRateDegS(r, 1.0)).toBeCloseTo(50.0, 9);
    expect(targetRateDegS(r, 0.5)).toBeCloseTo(25.0, 9);
  });

  it('actual: expo 100 max curves (full cubic at full stick)', () => {
    // e=1: ex = xa*(x^5 + 0) = xa * power5(x); at x=1: ex=1
    // output = x*centerSens + stickMove*ex
    const r = cfg('actual', 7, 100, 67);
    const rate = targetRateDegS(r, 1.0);
    // center = 70, move = max(670-70,0)=600; ex = 1; output = 70 + 600 = 670
    expect(rate).toBeCloseTo(670.0, 9);
    // But at half stick with full expo, the curve should be much softer than no expo.
    const noExpo = targetRateDegS(cfg('actual', 7, 0, 67), 0.5);
    const fullExpo = targetRateDegS(r, 0.5);
    expect(fullExpo).toBeLessThan(noExpo);
  });
});

describe('rate-curve: symmetry and monotonicity at boundary params', () => {
  it('all curves maintain odd-symmetry at extreme params', () => {
    const extremes = [
      cfg('betaflight', 255, 100, 99),
      cfg('raceflight', 255, 100, 99),
      cfg('kiss', 255, 100, 99),
      cfg('actual', 25, 100, 99),
      cfg('quick', 100, 100, 99),
    ];
    for (const r of extremes) {
      for (const s of [0.1, 0.5, 0.9, 1.0]) {
        const pos = targetRateDegS(r, s);
        const neg = targetRateDegS(r, -s);
        expect(Math.abs(pos + neg)).toBeLessThan(1e-6);
      }
    }
  });

  it('all curves are monotone at extreme parameters', () => {
    const extremes = [
      cfg('betaflight', 250, 80, 90),
      cfg('raceflight', 200, 80, 90),
      cfg('kiss', 200, 80, 90),
      cfg('actual', 20, 80, 90),
      cfg('quick', 120, 80, 90),
    ];
    for (const r of extremes) {
      let prev = -Infinity;
      for (let s = 0; s <= 1.0 + 1e-9; s += 0.05) {
        const v = targetRateDegS(r, s);
        expect(v + 1e-9).toBeGreaterThanOrEqual(prev);
        prev = v;
      }
    }
  });
});

describe('rate-curve: quick curve expo-flag branch coverage', () => {
  it('quick expo=0: both branches give same output (power3(x)*0 term vanishes)', () => {
    const on = cfg('quick', 100, 0, 70, true);
    const off = cfg('quick', 100, 0, 70, false);
    // With expo=0 both branches have the same shape; diff should be very small
    // (not exactly 0 due to curveV vs x*superFactor paths, but near 0 at x=1)
    expect(Math.abs(targetRateDegS(on, 1.0) - targetRateDegS(off, 1.0))).toBeLessThan(1e-6);
  });

  it('quick expo=100: quickRcExpo=false path returns SETPOINT_RATE_LIMIT at high rates', () => {
    const r = cfg('quick', 100, 100, 200, false);
    const rate = Math.abs(targetRateDegS(r, 1.0));
    expect(rate).toBeLessThanOrEqual(SETPOINT_RATE_LIMIT + 1e-6);
  });
});

describe('sampleCurve: additional coverage', () => {
  it('default n=81 produces 81 points', () => {
    const pts = sampleCurve(cfg('betaflight', 100, 30, 70));
    expect(pts).toHaveLength(81);
  });

  it('n=3 produces exactly 3 points at -1, 0, 1', () => {
    const pts = sampleCurve(cfg('actual', 7, 0, 67), 3);
    expect(pts).toHaveLength(3);
    expect(pts[0].x).toBeCloseTo(-1.0, 9);
    expect(pts[1].x).toBeCloseTo(0.0, 9);
    expect(pts[2].x).toBeCloseTo(1.0, 9);
    expect(pts[0].y).toBeCloseTo(-670.0, 9);
    expect(pts[1].y).toBe(0.0);
    expect(pts[2].y).toBeCloseTo(670.0, 9);
  });

  it('all five curve types produce finite y values across full stick range', () => {
    for (const curve of RATE_CURVES) {
      const pts = sampleCurve(cfg(curve, 100, 40, 70), 21);
      for (const p of pts) {
        expect(Number.isFinite(p.y)).toBe(true);
        expect(Number.isFinite(p.x)).toBe(true);
      }
    }
  });

  it('y values match targetRateDegS at every sampled x', () => {
    const r = cfg('kiss', 100, 30, 70);
    const pts = sampleCurve(r, 11);
    for (const p of pts) {
      expect(p.y).toBeCloseTo(targetRateDegS(r, p.x), 9);
    }
  });

  it('string-typed fields work for all curve types', () => {
    for (const curve of RATE_CURVES) {
      const r = { curve, rc_rate: '100', rc_expo: '30', super_rate: '70', quick_rates_rc_expo: true };
      const ref = cfg(curve, 100, 30, 70);
      expect(targetRateDegS(r, 0.5)).toBeCloseTo(targetRateDegS(ref, 0.5), 9);
      expect(targetRateDegS(r, 1.0)).toBeCloseTo(targetRateDegS(ref, 1.0), 9);
    }
  });
});

describe('maxRateDegS', () => {
  it('returns the absolute full-stick rate for all curves', () => {
    for (const curve of RATE_CURVES) {
      const r = cfg(curve, 100, 40, 70);
      expect(maxRateDegS(r)).toBeCloseTo(Math.abs(targetRateDegS(r, 1.0)), 9);
    }
  });

  it('returns 0 for zero rc_rate configs', () => {
    expect(maxRateDegS(cfg('betaflight', 0, 0, 0))).toBe(0.0);
    expect(maxRateDegS(cfg('raceflight', 0, 0, 0))).toBe(0.0);
    expect(maxRateDegS(cfg('quick', 0, 0, 0))).toBe(0.0);
  });

  it('never exceeds SETPOINT_RATE_LIMIT for clamped curves (kiss, quick)', () => {
    const extremeKiss = cfg('kiss', 255, 100, 99);
    const extremeQuick = cfg('quick', 255, 100, 255);
    expect(maxRateDegS(extremeKiss)).toBeLessThanOrEqual(SETPOINT_RATE_LIMIT + 1e-6);
    expect(maxRateDegS(extremeQuick)).toBeLessThanOrEqual(SETPOINT_RATE_LIMIT + 1e-6);
  });
});
