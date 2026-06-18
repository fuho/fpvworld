import { describe, it, expect, beforeEach, afterEach } from 'vitest';
import { getFeelOverride, getDramaticRatesOverride } from './feel-overrides.js';

// ── Before / after measurement (Actual curve, stick = 0.5) ──────────────
//
// Actual curve formula (verbatim from rust/src/rates.rs):
//   e  = rc_expo / 100
//   ex = |stick| * (power5(stick) * e + stick * (1 - e))
//   center_sensitivity = rc_rate  * 10
//   stick_movement     = max(0, super_rate * 10 - center_sensitivity)
//   rate               = stick * center_sensitivity + stick_movement * ex
//
// stick = 0.5, power5(0.5) = 0.03125:
//
//  FLAG OFF  rc_rate=7,  rc_expo=30, super_rate=67
//    e  = 0.30
//    ex = 0.5 * (0.03125*0.30 + 0.5*(0.70)) = 0.5 * (0.009375 + 0.35) = 0.5 * 0.359375 = 0.179688
//    center = 70, movement = max(0, 670-70) = 600
//    rate = 0.5*70 + 600*0.179688 = 35 + 107.813 = 142.813 deg/s
//
//  FLAG ON   rc_rate=8,  rc_expo=30, super_rate=77
//    e  = 0.30
//    ex = 0.5 * (0.03125*0.30 + 0.5*(0.70)) = 0.179688 (same expo/stick)
//    center = 80, movement = max(0, 770-80) = 690
//    rate = 0.5*80 + 690*0.179688 = 40 + 123.984 = 163.984 deg/s
//
//  Delta: +21.17 deg/s  (+14.8%) snappier mid-stick response
// ────────────────────────────────────────────────────────────────────────

describe('feel-overrides', () => {
  let originalOverride;

  beforeEach(() => {
    originalOverride = globalThis.fpvFeelOverride;
    delete globalThis.fpvFeelOverride;
  });

  afterEach(() => {
    if (originalOverride === undefined) {
      delete globalThis.fpvFeelOverride;
    } else {
      globalThis.fpvFeelOverride = originalOverride;
    }
  });

  // ── getFeelOverride ──────────────────────────────────────────────────

  describe('getFeelOverride', () => {
    it('returns undefined when fpvFeelOverride is not set', () => {
      expect(getFeelOverride('dramaticRates')).toBeUndefined();
    });

    it('returns undefined when fpvFeelOverride is null', () => {
      globalThis.fpvFeelOverride = null;
      expect(getFeelOverride('dramaticRates')).toBeUndefined();
    });

    it('returns undefined when fpvFeelOverride is a non-object string', () => {
      globalThis.fpvFeelOverride = 'bad';
      expect(getFeelOverride('dramaticRates')).toBeUndefined();
    });

    it('returns undefined when fpvFeelOverride is a number', () => {
      globalThis.fpvFeelOverride = 42;
      expect(getFeelOverride('dramaticRates')).toBeUndefined();
    });

    it('returns undefined when the key is absent from the override object', () => {
      globalThis.fpvFeelOverride = { someOtherFlag: true };
      expect(getFeelOverride('dramaticRates')).toBeUndefined();
    });

    it('returns true when fpvFeelOverride = { dramaticRates: true }', () => {
      globalThis.fpvFeelOverride = { dramaticRates: true };
      expect(getFeelOverride('dramaticRates')).toBe(true);
    });

    it('returns false when fpvFeelOverride = { dramaticRates: false }', () => {
      globalThis.fpvFeelOverride = { dramaticRates: false };
      expect(getFeelOverride('dramaticRates')).toBe(false);
    });

    it('returns the value for an arbitrary key when set', () => {
      globalThis.fpvFeelOverride = { dramaticRates: true, someOtherFlag: 42 };
      expect(getFeelOverride('someOtherFlag')).toBe(42);
    });
  });

  // ── getDramaticRatesOverride ─────────────────────────────────────────

  describe('getDramaticRatesOverride', () => {
    it('returns null when fpvFeelOverride is not set (default OFF)', () => {
      expect(getDramaticRatesOverride()).toBeNull();
    });

    it('returns null when dramaticRates is explicitly false', () => {
      globalThis.fpvFeelOverride = { dramaticRates: false };
      expect(getDramaticRatesOverride()).toBeNull();
    });

    it('returns null when dramaticRates is 0 (falsy)', () => {
      globalThis.fpvFeelOverride = { dramaticRates: 0 };
      expect(getDramaticRatesOverride()).toBeNull();
    });

    it('returns null when dramaticRates is an empty string (falsy)', () => {
      globalThis.fpvFeelOverride = { dramaticRates: '' };
      expect(getDramaticRatesOverride()).toBeNull();
    });

    it('returns an object when dramaticRates is true', () => {
      globalThis.fpvFeelOverride = { dramaticRates: true };
      const result = getDramaticRatesOverride();
      expect(result).not.toBeNull();
      expect(typeof result).toBe('object');
    });

    it('drama object has rc_rate, rc_expo, super_rate fields', () => {
      globalThis.fpvFeelOverride = { dramaticRates: true };
      const result = getDramaticRatesOverride();
      expect(result).toHaveProperty('rc_rate');
      expect(result).toHaveProperty('rc_expo');
      expect(result).toHaveProperty('super_rate');
    });

    it('drama rc_rate (8) is strictly greater than Actual default (7)', () => {
      globalThis.fpvFeelOverride = { dramaticRates: true };
      const result = getDramaticRatesOverride();
      // Actual default rc_rate = 7 (center sensitivity 70 deg/s)
      expect(result.rc_rate).toBeGreaterThan(7);
    });

    it('drama super_rate (77) is strictly greater than Actual default (67)', () => {
      globalThis.fpvFeelOverride = { dramaticRates: true };
      const result = getDramaticRatesOverride();
      // Actual default super_rate = 67 (max rate 670 deg/s)
      expect(result.super_rate).toBeGreaterThan(67);
    });

    it('returns a fresh object each call (no mutation risk)', () => {
      globalThis.fpvFeelOverride = { dramaticRates: true };
      const a = getDramaticRatesOverride();
      const b = getDramaticRatesOverride();
      expect(a).not.toBe(b); // different object references
      expect(a).toEqual(b);  // same values
    });
  });

  // ── Default-path proof (§6 gate) ────────────────────────────────────
  // Verify that when the flag is OFF, a simulated applyActiveConfig wiring
  // leaves the stored rates completely unchanged.

  describe('default path — flag off leaves rates unchanged', () => {
    // Mirror the wiring logic from drone-state.js applyActiveConfig
    function simulateApplyConfig(cfg) {
      const drama = getDramaticRatesOverride();
      if (drama && cfg.fc && cfg.fc.rates) {
        for (const axis of ['roll', 'pitch', 'yaw']) {
          if (cfg.fc.rates[axis]) {
            cfg.fc.rates[axis].rc_rate    = drama.rc_rate;
            cfg.fc.rates[axis].rc_expo    = drama.rc_expo;
            cfg.fc.rates[axis].super_rate = drama.super_rate;
          }
        }
      }
      return cfg;
    }

    function makeConfig(rc_rate, rc_expo, super_rate) {
      return {
        fc: {
          rates: {
            roll:  { curve: 'actual', rc_rate, rc_expo, super_rate },
            pitch: { curve: 'actual', rc_rate, rc_expo, super_rate },
            yaw:   { curve: 'actual', rc_rate, rc_expo, super_rate },
          },
        },
      };
    }

    it('flag OFF — stored defaults pass through unchanged', () => {
      // flag is off (no globalThis.fpvFeelOverride)
      const cfg = makeConfig(7, 30, 67);
      simulateApplyConfig(cfg);
      for (const axis of ['roll', 'pitch', 'yaw']) {
        expect(cfg.fc.rates[axis].rc_rate).toBe(7);
        expect(cfg.fc.rates[axis].rc_expo).toBe(30);
        expect(cfg.fc.rates[axis].super_rate).toBe(67);
      }
    });

    it('flag OFF — user custom rates pass through unchanged', () => {
      // flag is off; user had custom rates
      const cfg = makeConfig(12, 20, 80);
      simulateApplyConfig(cfg);
      for (const axis of ['roll', 'pitch', 'yaw']) {
        expect(cfg.fc.rates[axis].rc_rate).toBe(12);
        expect(cfg.fc.rates[axis].rc_expo).toBe(20);
        expect(cfg.fc.rates[axis].super_rate).toBe(80);
      }
    });

    it('flag ON — stored defaults are replaced with drama values', () => {
      globalThis.fpvFeelOverride = { dramaticRates: true };
      const cfg = makeConfig(7, 30, 67);
      simulateApplyConfig(cfg);
      for (const axis of ['roll', 'pitch', 'yaw']) {
        expect(cfg.fc.rates[axis].rc_rate).toBe(8);
        expect(cfg.fc.rates[axis].rc_expo).toBe(30);
        expect(cfg.fc.rates[axis].super_rate).toBe(77);
      }
    });

    it('flag ON — applies to all three axes equally', () => {
      globalThis.fpvFeelOverride = { dramaticRates: true };
      // Different values per axis to confirm all are overwritten
      const cfg = {
        fc: {
          rates: {
            roll:  { curve: 'actual', rc_rate: 5,  rc_expo: 25, super_rate: 60 },
            pitch: { curve: 'actual', rc_rate: 6,  rc_expo: 28, super_rate: 65 },
            yaw:   { curve: 'actual', rc_rate: 10, rc_expo: 15, super_rate: 55 },
          },
        },
      };
      simulateApplyConfig(cfg);
      for (const axis of ['roll', 'pitch', 'yaw']) {
        expect(cfg.fc.rates[axis].rc_rate).toBe(8);
        expect(cfg.fc.rates[axis].rc_expo).toBe(30);
        expect(cfg.fc.rates[axis].super_rate).toBe(77);
      }
    });

    it('flag OFF with dramaticRates=false — rates unchanged', () => {
      globalThis.fpvFeelOverride = { dramaticRates: false };
      const cfg = makeConfig(7, 30, 67);
      simulateApplyConfig(cfg);
      for (const axis of ['roll', 'pitch', 'yaw']) {
        expect(cfg.fc.rates[axis].rc_rate).toBe(7);
        expect(cfg.fc.rates[axis].rc_expo).toBe(30);
        expect(cfg.fc.rates[axis].super_rate).toBe(67);
      }
    });

    it('flag missing from object — rates unchanged', () => {
      globalThis.fpvFeelOverride = { someOtherFlag: true };
      const cfg = makeConfig(7, 30, 67);
      simulateApplyConfig(cfg);
      for (const axis of ['roll', 'pitch', 'yaw']) {
        expect(cfg.fc.rates[axis].rc_rate).toBe(7);
        expect(cfg.fc.rates[axis].rc_expo).toBe(30);
        expect(cfg.fc.rates[axis].super_rate).toBe(67);
      }
    });
  });

  // ── Before / after rate calculation verification ─────────────────────
  // Verify the math from the measurement block at the top of this file.

  describe('before/after rate calculation', () => {
    function power5(x) { return x * x * x * x * x; }

    function actualRateDegS(stick, rc_rate, rc_expo, super_rate) {
      const xa = Math.abs(stick);
      const e = rc_expo / 100.0;
      const ex = xa * (power5(stick) * e + stick * (1.0 - e));
      const center_sensitivity = rc_rate * 10.0;
      const stick_movement = Math.max(0.0, super_rate * 10.0 - center_sensitivity);
      return stick * center_sensitivity + stick_movement * ex;
    }

    it('default rates produce ≈142.8 deg/s at stick=0.5', () => {
      const rate = actualRateDegS(0.5, 7, 30, 67);
      expect(rate).toBeCloseTo(142.8125, 3);
    });

    it('drama rates produce ≈164.0 deg/s at stick=0.5', () => {
      const rate = actualRateDegS(0.5, 8, 30, 77);
      expect(rate).toBeCloseTo(163.984, 2);
    });

    it('drama mid-stick rate is higher than default mid-stick rate', () => {
      const defaultRate = actualRateDegS(0.5, 7, 30, 67);
      const dramaRate   = actualRateDegS(0.5, 8, 30, 77);
      expect(dramaRate).toBeGreaterThan(defaultRate);
    });

    it('drama max rate (770 deg/s) is higher than default max rate (670 deg/s)', () => {
      const defaultMax = actualRateDegS(1.0, 7, 30, 67);
      const dramaMax   = actualRateDegS(1.0, 8, 30, 77);
      expect(defaultMax).toBeCloseTo(670.0, 3);
      expect(dramaMax).toBeCloseTo(770.0, 3);
    });
  });
});
