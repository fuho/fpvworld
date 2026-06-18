// training-medals.test.js
// Unit tests for the pure medal tier helpers in training-medals.js.
// No DOM, no window — fully headless.

import { describe, it, expect } from 'vitest';
import { MEDAL_GLYPH, MEDAL_COLOR, medalFor, nextTierDelta } from './training-medals.js';

// ---------------------------------------------------------------------------
// Constant shape tests
// ---------------------------------------------------------------------------
describe('MEDAL_GLYPH', () => {
  it('has gold, silver, and bronze keys', () => {
    expect(MEDAL_GLYPH).toHaveProperty('gold');
    expect(MEDAL_GLYPH).toHaveProperty('silver');
    expect(MEDAL_GLYPH).toHaveProperty('bronze');
  });

  it('values are non-empty strings', () => {
    expect(typeof MEDAL_GLYPH.gold).toBe('string');
    expect(MEDAL_GLYPH.gold.length).toBeGreaterThan(0);
    expect(typeof MEDAL_GLYPH.silver).toBe('string');
    expect(MEDAL_GLYPH.silver.length).toBeGreaterThan(0);
    expect(typeof MEDAL_GLYPH.bronze).toBe('string');
    expect(MEDAL_GLYPH.bronze.length).toBeGreaterThan(0);
  });
});

describe('MEDAL_COLOR', () => {
  it('has gold, silver, and bronze keys', () => {
    expect(MEDAL_COLOR).toHaveProperty('gold');
    expect(MEDAL_COLOR).toHaveProperty('silver');
    expect(MEDAL_COLOR).toHaveProperty('bronze');
  });

  it('values are CSS hex colour strings', () => {
    expect(MEDAL_COLOR.gold).toMatch(/^#[0-9a-fA-F]{6}$/);
    expect(MEDAL_COLOR.silver).toMatch(/^#[0-9a-fA-F]{6}$/);
    expect(MEDAL_COLOR.bronze).toMatch(/^#[0-9a-fA-F]{6}$/);
  });
});

// ---------------------------------------------------------------------------
// medalFor — lower value = better medal (time-based: lower time wins)
// tiers example: { gold: 10_000, silver: 15_000, bronze: 20_000 }
// ---------------------------------------------------------------------------
const TIERS = { gold: 10_000, silver: 15_000, bronze: 20_000 };

describe('medalFor', () => {
  it('returns gold when value is below the gold threshold', () => {
    expect(medalFor(9_000, TIERS)).toBe('gold');
  });

  it('returns gold at exactly the gold threshold (inclusive boundary)', () => {
    expect(medalFor(10_000, TIERS)).toBe('gold');
  });

  it('returns silver when value is between gold and silver thresholds', () => {
    expect(medalFor(12_000, TIERS)).toBe('silver');
  });

  it('returns silver at exactly the silver threshold (inclusive boundary)', () => {
    expect(medalFor(15_000, TIERS)).toBe('silver');
  });

  it('returns bronze when value is between silver and bronze thresholds', () => {
    expect(medalFor(18_000, TIERS)).toBe('bronze');
  });

  it('returns bronze at exactly the bronze threshold (inclusive boundary)', () => {
    expect(medalFor(20_000, TIERS)).toBe('bronze');
  });

  it('returns null when value is above the bronze threshold', () => {
    expect(medalFor(20_001, TIERS)).toBeNull();
  });

  it('returns null when tiers is null', () => {
    expect(medalFor(5_000, null)).toBeNull();
  });

  it('returns null when value is not a number', () => {
    expect(medalFor('fast', TIERS)).toBeNull();
  });

  it('returns null when value is Infinity', () => {
    expect(medalFor(Infinity, TIERS)).toBeNull();
  });

  it('returns null when value is NaN', () => {
    expect(medalFor(NaN, TIERS)).toBeNull();
  });
});

// ---------------------------------------------------------------------------
// nextTierDelta
// Returns { nextMedal, delta } or null.
// delta = value - nextTierThreshold  (positive means how much to improve)
// ---------------------------------------------------------------------------
describe('nextTierDelta', () => {
  it('returns null when already gold', () => {
    expect(nextTierDelta(8_000, TIERS)).toBeNull();
  });

  it('returns null when tiers is null', () => {
    expect(nextTierDelta(5_000, null)).toBeNull();
  });

  it('returns null when value is not a finite number', () => {
    expect(nextTierDelta(NaN, TIERS)).toBeNull();
  });

  it('returns nextMedal=gold and correct delta when on silver', () => {
    // value = 12_000, gold threshold = 10_000 → delta = 12_000 - 10_000 = 2_000
    const result = nextTierDelta(12_000, TIERS);
    expect(result).not.toBeNull();
    expect(result.nextMedal).toBe('gold');
    expect(result.delta).toBe(2_000);
  });

  it('returns nextMedal=silver and correct delta when on bronze', () => {
    // value = 18_000, silver threshold = 15_000 → delta = 18_000 - 15_000 = 3_000
    const result = nextTierDelta(18_000, TIERS);
    expect(result).not.toBeNull();
    expect(result.nextMedal).toBe('silver');
    expect(result.delta).toBe(3_000);
  });

  it('returns nextMedal=bronze and correct delta when no medal yet', () => {
    // value = 25_000, bronze threshold = 20_000 → delta = 25_000 - 20_000 = 5_000
    const result = nextTierDelta(25_000, TIERS);
    expect(result).not.toBeNull();
    expect(result.nextMedal).toBe('bronze');
    expect(result.delta).toBe(5_000);
  });

  it('returns null when no medal and no bronze tier defined', () => {
    const tiersNoBronze = { gold: 10_000, silver: 15_000 };
    expect(nextTierDelta(25_000, tiersNoBronze)).toBeNull();
  });
});
