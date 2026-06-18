import { describe, it, expect } from 'vitest';
import { builtinTunes, BUILTIN_PREFIX, isBuiltinValue, builtinIndex } from './builtin-tunes.js';

// Minimal but realistic FC config — values chosen so Sport/Cruise deltas
// don't immediately clamp, making the assertions non-trivial.
function makeFc({ p = 45, i = 80, d = 30, ff = 100,
                  rc_rate = 70, rc_expo = 30, super_rate = 60 } = {}) {
  const axisRates = (sr = super_rate) => ({
    curve: 'actual', rc_rate, rc_expo, super_rate: sr,
  });
  const axisPid = (pv = p) => ({ p: pv, i, d, ff });
  return {
    rates: {
      roll:  axisRates(),
      pitch: axisRates(),
      yaw:   axisRates(50),   // yaw often has a lower rate
    },
    pid: {
      roll:  axisPid(),
      pitch: axisPid(),
      yaw:   axisPid(40),
    },
  };
}

describe('builtinTunes: structure', () => {
  it('returns exactly 3 tunes', () => {
    const tunes = builtinTunes(makeFc());
    expect(tunes).toHaveLength(3);
  });

  it('all tunes have name, rates, pid', () => {
    const tunes = builtinTunes(makeFc());
    for (const t of tunes) {
      expect(typeof t.name).toBe('string');
      expect(t.rates).toBeTruthy();
      expect(t.pid).toBeTruthy();
    }
  });

  it('names are Default, Sport, Cruise (with ★ prefix)', () => {
    const [def, sport, cruise] = builtinTunes(makeFc());
    expect(def.name).toBe('★ Default');
    expect(sport.name).toBe('★ Sport');
    expect(cruise.name).toBe('★ Cruise');
  });

  it('each tune has all five rate fields per axis', () => {
    const tunes = builtinTunes(makeFc());
    const AXES = ['roll', 'pitch', 'yaw'];
    for (const t of tunes) {
      for (const axis of AXES) {
        expect(t.rates[axis]).toHaveProperty('curve');
        expect(t.rates[axis]).toHaveProperty('rc_rate');
        expect(t.rates[axis]).toHaveProperty('rc_expo');
        expect(t.rates[axis]).toHaveProperty('super_rate');
      }
    }
  });

  it('each tune has P, I, D, FF per axis', () => {
    const tunes = builtinTunes(makeFc());
    const AXES = ['roll', 'pitch', 'yaw'];
    for (const t of tunes) {
      for (const axis of AXES) {
        expect(t.pid[axis]).toHaveProperty('p');
        expect(t.pid[axis]).toHaveProperty('i');
        expect(t.pid[axis]).toHaveProperty('d');
        expect(t.pid[axis]).toHaveProperty('ff');
      }
    }
  });
});

describe('builtinTunes: Default equals input', () => {
  it('Default rates are an exact clone of input rates', () => {
    const fc = makeFc();
    const [def] = builtinTunes(fc);
    expect(def.rates).toEqual(fc.rates);
  });

  it('Default pid is an exact clone of input pid', () => {
    const fc = makeFc();
    const [def] = builtinTunes(fc);
    expect(def.pid).toEqual(fc.pid);
  });

  it('Default is a deep clone, not the same object reference', () => {
    const fc = makeFc();
    const [def] = builtinTunes(fc);
    expect(def.rates).not.toBe(fc.rates);
    expect(def.pid).not.toBe(fc.pid);
    // Mutating the returned tune must not affect the original fc.
    def.pid.roll.p = 9999;
    expect(fc.pid.roll.p).toBe(45);
  });
});

describe('builtinTunes: Sport is sharper than Default', () => {
  it('Sport P > Default P on roll', () => {
    const [def, sport] = builtinTunes(makeFc());
    expect(sport.pid.roll.p).toBeGreaterThan(def.pid.roll.p);
  });

  it('Sport I >= Default I on roll', () => {
    const [def, sport] = builtinTunes(makeFc());
    expect(sport.pid.roll.i).toBeGreaterThanOrEqual(def.pid.roll.i);
  });

  it('Sport D >= Default D on roll', () => {
    const [def, sport] = builtinTunes(makeFc());
    expect(sport.pid.roll.d).toBeGreaterThanOrEqual(def.pid.roll.d);
  });

  it('Sport super_rate > Default super_rate on roll', () => {
    const [def, sport] = builtinTunes(makeFc());
    expect(sport.rates.roll.super_rate).toBeGreaterThan(def.rates.roll.super_rate);
  });

  it('Sport rc_expo < Default rc_expo on roll', () => {
    const [def, sport] = builtinTunes(makeFc());
    expect(sport.rates.roll.rc_expo).toBeLessThan(def.rates.roll.rc_expo);
  });
});

describe('builtinTunes: Cruise is softer than Default', () => {
  it('Cruise P < Default P on roll', () => {
    const [def, , cruise] = builtinTunes(makeFc());
    expect(cruise.pid.roll.p).toBeLessThan(def.pid.roll.p);
  });

  it('Cruise I <= Default I on roll', () => {
    const [def, , cruise] = builtinTunes(makeFc());
    expect(cruise.pid.roll.i).toBeLessThanOrEqual(def.pid.roll.i);
  });

  it('Cruise D <= Default D on roll', () => {
    const [def, , cruise] = builtinTunes(makeFc());
    expect(cruise.pid.roll.d).toBeLessThanOrEqual(def.pid.roll.d);
  });

  it('Cruise super_rate < Default super_rate on roll', () => {
    const [def, , cruise] = builtinTunes(makeFc());
    expect(cruise.rates.roll.super_rate).toBeLessThan(def.rates.roll.super_rate);
  });

  it('Cruise rc_expo > Default rc_expo on roll', () => {
    const [def, , cruise] = builtinTunes(makeFc());
    expect(cruise.rates.roll.rc_expo).toBeGreaterThan(def.rates.roll.rc_expo);
  });
});

describe('builtinTunes: clamp enforcement', () => {
  it('P is clamped to [10, 150]', () => {
    // Force P near maximum to verify upper clamp.
    const fc = makeFc({ p: 140 }); // sport would be 140 * 1.15 = 161 → clamped to 150
    const [, sport] = builtinTunes(fc);
    expect(sport.pid.roll.p).toBeLessThanOrEqual(150);
    expect(sport.pid.roll.p).toBeGreaterThanOrEqual(10);
  });

  it('D is clamped to [0, 80]', () => {
    const fc = makeFc({ d: 79 }); // sport would be 79 * 1.05 = 82.95 → clamped to 80
    const [, sport] = builtinTunes(fc);
    expect(sport.pid.roll.d).toBeLessThanOrEqual(80);
  });

  it('rc_expo is clamped to [0, 100]', () => {
    // Cruise adds +10 to rc_expo — if it starts at 95 it would go to 105 → 100.
    const fc = makeFc({ rc_expo: 95 });
    const [, , cruise] = builtinTunes(fc);
    expect(cruise.rates.roll.rc_expo).toBeLessThanOrEqual(100);
  });

  it('rc_expo is clamped below 0', () => {
    // Sport subtracts 5 from rc_expo — start at 2 → -3 → clamped to 0.
    const fc = makeFc({ rc_expo: 2 });
    const [, sport] = builtinTunes(fc);
    expect(sport.rates.roll.rc_expo).toBeGreaterThanOrEqual(0);
  });

  it('super_rate is clamped to [0, 255]', () => {
    const fc = makeFc({ super_rate: 252 }); // sport +8 → 260 → 255
    const [, sport] = builtinTunes(fc);
    expect(sport.rates.roll.super_rate).toBeLessThanOrEqual(255);
  });

  it('super_rate lower-clamps at 0', () => {
    const fc = makeFc({ super_rate: 5 }); // cruise -10 → -5 → 0
    const [, , cruise] = builtinTunes(fc);
    expect(cruise.rates.roll.super_rate).toBeGreaterThanOrEqual(0);
  });

  it('I is clamped to [0, 250]', () => {
    const fc = makeFc({ i: 245 }); // sport * 1.10 = 269.5 → 250
    const [, sport] = builtinTunes(fc);
    expect(sport.pid.roll.i).toBeLessThanOrEqual(250);
  });
});

describe('builtinTunes: idempotent shape', () => {
  it('calling twice on the same fc returns equal tunes', () => {
    const fc = makeFc();
    const first  = builtinTunes(fc);
    const second = builtinTunes(fc);
    expect(first).toEqual(second);
  });

  it('mutating output does not affect a second call', () => {
    const fc = makeFc();
    const [def1] = builtinTunes(fc);
    def1.pid.roll.p = 9999;
    const [def2] = builtinTunes(fc);
    expect(def2.pid.roll.p).toBe(45);
  });
});

describe('builtinTunes: edge cases', () => {
  it('returns empty array for null fc', () => {
    expect(builtinTunes(null)).toEqual([]);
  });

  it('returns empty array for fc missing rates', () => {
    expect(builtinTunes({ pid: {} })).toEqual([]);
  });

  it('returns empty array for fc missing pid', () => {
    expect(builtinTunes({ rates: {} })).toEqual([]);
  });

  it('preserves extra rate fields (e.g. quick_rates_rc_expo)', () => {
    const fc = makeFc();
    fc.rates.roll.quick_rates_rc_expo = 0.5;
    const [def, sport, cruise] = builtinTunes(fc);
    expect(def.rates.roll.quick_rates_rc_expo).toBe(0.5);
    expect(sport.rates.roll.quick_rates_rc_expo).toBe(0.5);
    expect(cruise.rates.roll.quick_rates_rc_expo).toBe(0.5);
  });
});

describe('builtinTunes: sentinel helpers', () => {
  it('BUILTIN_PREFIX is a non-empty string', () => {
    expect(typeof BUILTIN_PREFIX).toBe('string');
    expect(BUILTIN_PREFIX.length).toBeGreaterThan(0);
  });

  it('isBuiltinValue returns true for builtin: prefixed strings', () => {
    expect(isBuiltinValue('builtin:0')).toBe(true);
    expect(isBuiltinValue('builtin:2')).toBe(true);
  });

  it('isBuiltinValue returns false for user-tune values and -1', () => {
    expect(isBuiltinValue('-1')).toBe(false);
    expect(isBuiltinValue('0')).toBe(false);
    expect(isBuiltinValue('')).toBe(false);
    expect(isBuiltinValue(null)).toBe(false);
    expect(isBuiltinValue(undefined)).toBe(false);
  });

  it('builtinIndex extracts the integer from a builtin value string', () => {
    expect(builtinIndex('builtin:0')).toBe(0);
    expect(builtinIndex('builtin:1')).toBe(1);
    expect(builtinIndex('builtin:2')).toBe(2);
  });
});
