import { describe, it, expect } from 'vitest';
import {
  clampScale, resolvePalette,
  SCALE_MIN, SCALE_MAX, SCALE_DEFAULT,
  LS_KEY_SCALE, LS_KEY_PALETTE,
  loadScale, loadPalette, setScale, setPalette,
  PALETTE_OPTIONS,
} from './a11y.js';

// ---------------------------------------------------------------------------
// clampScale — pure number clamping
// ---------------------------------------------------------------------------
describe('clampScale', () => {
  it('returns the default for non-finite inputs', () => {
    expect(clampScale(NaN)).toBe(SCALE_DEFAULT);
    expect(clampScale(Infinity)).toBe(SCALE_MAX);   // Infinity clamped to max
    expect(clampScale(-Infinity)).toBe(SCALE_MIN);  // -Infinity clamped to min
    expect(clampScale('abc')).toBe(SCALE_DEFAULT);  // NaN from parseFloat
  });

  it('clamps below the minimum', () => {
    expect(clampScale(0)).toBe(SCALE_MIN);
    expect(clampScale(0.5)).toBe(SCALE_MIN);
    expect(clampScale(SCALE_MIN)).toBe(SCALE_MIN);
  });

  it('clamps above the maximum', () => {
    expect(clampScale(2)).toBe(SCALE_MAX);
    expect(clampScale(SCALE_MAX)).toBe(SCALE_MAX);
  });

  it('passes through in-range values exactly', () => {
    expect(clampScale(1.0)).toBe(1.0);
    expect(clampScale(0.80)).toBe(0.80);
    expect(clampScale(1.25)).toBe(1.25);
  });

  it('accepts numeric strings', () => {
    expect(clampScale('1.25')).toBe(1.25);
    expect(clampScale('0.5')).toBe(SCALE_MIN);
    expect(clampScale('2.0')).toBe(SCALE_MAX);
  });
});

// ---------------------------------------------------------------------------
// resolvePalette — valid option pass-through / unknown → 'off'
// ---------------------------------------------------------------------------
describe('resolvePalette', () => {
  it('accepts all known palette values', () => {
    for (const { value } of PALETTE_OPTIONS) {
      expect(resolvePalette(value)).toBe(value);
    }
  });

  it('falls back to off for unknown values', () => {
    expect(resolvePalette('nope')).toBe('off');
    expect(resolvePalette('')).toBe('off');
    expect(resolvePalette(null)).toBe('off');
    expect(resolvePalette(undefined)).toBe('off');
    expect(resolvePalette(42)).toBe('off');
  });
});

// ---------------------------------------------------------------------------
// Storage helpers — loadScale / loadPalette / setScale / setPalette
// ---------------------------------------------------------------------------
function makeStorage(initial = {}) {
  const map = new Map(Object.entries(initial));
  return {
    getItem: (k) => map.has(k) ? map.get(k) : null,
    setItem: (k, v) => map.set(k, String(v)),
    removeItem: (k) => map.delete(k),
  };
}

describe('loadScale', () => {
  it('returns SCALE_DEFAULT when storage is empty', () => {
    expect(loadScale(makeStorage())).toBe(SCALE_DEFAULT);
  });

  it('returns SCALE_DEFAULT when storage is null', () => {
    expect(loadScale(null)).toBe(SCALE_DEFAULT);
  });

  it('reads and clamps a stored value', () => {
    expect(loadScale(makeStorage({ [LS_KEY_SCALE]: '1.25' }))).toBe(1.25);
    expect(loadScale(makeStorage({ [LS_KEY_SCALE]: '0.1' }))).toBe(SCALE_MIN);
    expect(loadScale(makeStorage({ [LS_KEY_SCALE]: '9.9' }))).toBe(SCALE_MAX);
  });

  it('returns SCALE_DEFAULT for a corrupt value', () => {
    expect(loadScale(makeStorage({ [LS_KEY_SCALE]: 'bad' }))).toBe(SCALE_DEFAULT);
  });
});

describe('loadPalette', () => {
  it('returns off when storage is empty', () => {
    expect(loadPalette(makeStorage())).toBe('off');
  });

  it('returns off when storage is null', () => {
    expect(loadPalette(null)).toBe('off');
  });

  it('reads known palette values', () => {
    expect(loadPalette(makeStorage({ [LS_KEY_PALETTE]: 'deuteranopia' }))).toBe('deuteranopia');
    expect(loadPalette(makeStorage({ [LS_KEY_PALETTE]: 'protanopia' }))).toBe('protanopia');
    expect(loadPalette(makeStorage({ [LS_KEY_PALETTE]: 'off' }))).toBe('off');
  });

  it('returns off for unknown stored value', () => {
    expect(loadPalette(makeStorage({ [LS_KEY_PALETTE]: 'bogus' }))).toBe('off');
  });
});

describe('setScale', () => {
  it('persists a clamped value and returns it', () => {
    const s = makeStorage();
    const result = setScale(1.25, s);
    expect(result).toBe(1.25);
    expect(s.getItem(LS_KEY_SCALE)).toBe('1.25');
  });

  it('clamps out-of-range values before persisting', () => {
    const s = makeStorage();
    setScale(0.1, s);
    expect(s.getItem(LS_KEY_SCALE)).toBe(String(SCALE_MIN));
  });

  it('is a no-op on null storage', () => {
    // Just must not throw.
    expect(() => setScale(1.0, null)).not.toThrow();
  });
});

describe('setPalette', () => {
  it('persists a valid palette and returns it', () => {
    const s = makeStorage();
    const result = setPalette('deuteranopia', s);
    expect(result).toBe('deuteranopia');
    expect(s.getItem(LS_KEY_PALETTE)).toBe('deuteranopia');
  });

  it('resolves unknown value to off before persisting', () => {
    const s = makeStorage();
    const result = setPalette('bogus', s);
    expect(result).toBe('off');
    expect(s.getItem(LS_KEY_PALETTE)).toBe('off');
  });

  it('is a no-op on null storage', () => {
    expect(() => setPalette('off', null)).not.toThrow();
  });
});
