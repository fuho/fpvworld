import { describe, it, expect } from 'vitest';
import { classForPropDiameter, classForDrone, filterBySpecClass, SPEC_CLASSES } from './spec-class.js';

// ── classForPropDiameter ─────────────────────────────────────────────────────

describe('classForPropDiameter', () => {
  // Tiny-Whoop: < 0.050 m (< 50 mm)
  it('classifies air65/micro_whoop (0.031 m) as Tiny-Whoop', () => {
    expect(classForPropDiameter(0.031)).toBe('Tiny-Whoop');
  });
  it('classifies exactly 0.049 m as Tiny-Whoop', () => {
    expect(classForPropDiameter(0.049)).toBe('Tiny-Whoop');
  });

  // Boundary: 0.050 m is Micro (not Tiny-Whoop)
  it('classifies exactly 0.050 m as Micro', () => {
    expect(classForPropDiameter(0.050)).toBe('Micro');
  });

  // Micro: 0.050–0.099 m (toothpick / 3-inch)
  it('classifies toothpick_3in (0.0762 m) as Micro', () => {
    expect(classForPropDiameter(0.0762)).toBe('Micro');
  });
  it('classifies cinelog35 (0.09 m) as Micro', () => {
    expect(classForPropDiameter(0.09)).toBe('Micro');
  });
  it('classifies exactly 0.099 m as Micro', () => {
    expect(classForPropDiameter(0.099)).toBe('Micro');
  });

  // Boundary: 0.100 m is 5-inch (not Micro)
  it('classifies exactly 0.100 m as 5-inch', () => {
    expect(classForPropDiameter(0.100)).toBe('5-inch');
  });

  // 5-inch: 0.100–0.139 m
  it('classifies ft5_mkii (0.1245 m) as 5-inch', () => {
    expect(classForPropDiameter(0.1245)).toBe('5-inch');
  });
  it('classifies mini_freestyle (0.127 m) as 5-inch', () => {
    expect(classForPropDiameter(0.127)).toBe('5-inch');
  });
  it('classifies nazgul5 (0.1295 m) as 5-inch', () => {
    expect(classForPropDiameter(0.1295)).toBe('5-inch');
  });
  it('classifies exactly 0.139 m as 5-inch', () => {
    expect(classForPropDiameter(0.139)).toBe('5-inch');
  });

  // Boundary: 0.140 m is 6-7inch (not 5-inch)
  it('classifies exactly 0.140 m as 6-7inch', () => {
    expect(classForPropDiameter(0.140)).toBe('6-7inch');
  });

  // 6-7inch: 0.140–0.199 m
  it('classifies evoque_f6 (0.1524 m) as 6-7inch', () => {
    expect(classForPropDiameter(0.1524)).toBe('6-7inch');
  });
  it('classifies chimera7_pro (0.1905 m) as 6-7inch', () => {
    expect(classForPropDiameter(0.1905)).toBe('6-7inch');
  });
  it('classifies exactly 0.199 m as 6-7inch', () => {
    expect(classForPropDiameter(0.199)).toBe('6-7inch');
  });

  // Boundary: 0.200 m is Open (not 6-7inch)
  it('classifies exactly 0.200 m as Open', () => {
    expect(classForPropDiameter(0.200)).toBe('Open');
  });

  // Open: ≥ 0.200 m
  it('classifies helion10 (0.254 m) as Open', () => {
    expect(classForPropDiameter(0.254)).toBe('Open');
  });

  // Invalid / edge inputs
  it('returns Open for 0', () => {
    expect(classForPropDiameter(0)).toBe('Open');
  });
  it('returns Open for negative values', () => {
    expect(classForPropDiameter(-0.1)).toBe('Open');
  });
  it('returns Open for NaN', () => {
    expect(classForPropDiameter(NaN)).toBe('Open');
  });
  it('returns Open for Infinity', () => {
    expect(classForPropDiameter(Infinity)).toBe('Open');
  });
  it('returns Open for non-number', () => {
    expect(classForPropDiameter('0.127')).toBe('Open');
    expect(classForPropDiameter(null)).toBe('Open');
    expect(classForPropDiameter(undefined)).toBe('Open');
  });
});

// ── classForDrone ────────────────────────────────────────────────────────────

describe('classForDrone', () => {
  it('classifies a full drone config with props.diameter_m', () => {
    expect(classForDrone({ props: { diameter_m: 0.127 } })).toBe('5-inch');
  });
  it('returns Open for missing props object', () => {
    expect(classForDrone({ name: 'no-props-drone' })).toBe('Open');
  });
  it('returns Open for null config', () => {
    expect(classForDrone(null)).toBe('Open');
  });
  it('returns Open for undefined', () => {
    expect(classForDrone(undefined)).toBe('Open');
  });
});

// ── filterBySpecClass ────────────────────────────────────────────────────────

describe('filterBySpecClass', () => {
  const entries = [
    { lapMs: 60000, specClass: 'Tiny-Whoop', droneName: 'air65' },
    { lapMs: 45000, specClass: '5-inch',     droneName: 'nazgul5' },
    { lapMs: 50000, specClass: '5-inch',     droneName: 'mini_freestyle' },
    { lapMs: 55000,                          droneName: 'old-entry-no-class' }, // legacy entry: no specClass
    { lapMs: 40000, specClass: 'Open',       droneName: 'helion10' },
  ];

  it('returns all entries for specClass="All"', () => {
    expect(filterBySpecClass(entries, 'All')).toHaveLength(5);
  });

  it('returns all entries when specClass is falsy', () => {
    expect(filterBySpecClass(entries, '')).toHaveLength(5);
    expect(filterBySpecClass(entries, null)).toHaveLength(5);
    expect(filterBySpecClass(entries, undefined)).toHaveLength(5);
  });

  it('filters to only 5-inch entries PLUS legacy entries (no specClass)', () => {
    const result = filterBySpecClass(entries, '5-inch');
    // Should include the two 5-inch entries AND the legacy no-class entry.
    expect(result).toHaveLength(3);
    expect(result.some(e => e.droneName === 'nazgul5')).toBe(true);
    expect(result.some(e => e.droneName === 'mini_freestyle')).toBe(true);
    expect(result.some(e => e.droneName === 'old-entry-no-class')).toBe(true);
  });

  it('filters to only Tiny-Whoop entries PLUS legacy entries', () => {
    const result = filterBySpecClass(entries, 'Tiny-Whoop');
    expect(result).toHaveLength(2);
    expect(result.some(e => e.droneName === 'air65')).toBe(true);
    expect(result.some(e => e.droneName === 'old-entry-no-class')).toBe(true);
  });

  it('returns legacy (no-class) entries plus matching Open entries', () => {
    const result = filterBySpecClass(entries, 'Open');
    expect(result).toHaveLength(2);
    expect(result.some(e => e.droneName === 'helion10')).toBe(true);
    expect(result.some(e => e.droneName === 'old-entry-no-class')).toBe(true);
  });

  it('returns only legacy entries when class has no matching stamped entries', () => {
    const result = filterBySpecClass(entries, 'Micro');
    expect(result).toHaveLength(1);
    expect(result[0].droneName).toBe('old-entry-no-class');
  });

  it('handles empty input array', () => {
    expect(filterBySpecClass([], '5-inch')).toEqual([]);
  });

  it('handles non-array input gracefully', () => {
    expect(filterBySpecClass(null, '5-inch')).toEqual([]);
    expect(filterBySpecClass(undefined, '5-inch')).toEqual([]);
  });
});

// ── SPEC_CLASSES export ──────────────────────────────────────────────────────

describe('SPEC_CLASSES', () => {
  it('contains All and the five class buckets', () => {
    expect(SPEC_CLASSES).toContain('All');
    expect(SPEC_CLASSES).toContain('Tiny-Whoop');
    expect(SPEC_CLASSES).toContain('Micro');
    expect(SPEC_CLASSES).toContain('5-inch');
    expect(SPEC_CLASSES).toContain('6-7inch');
    expect(SPEC_CLASSES).toContain('Open');
    expect(SPEC_CLASSES).toHaveLength(6);
  });
});
