// Coverage for the pure param-management surface of fpv-filter.js. The FpvFilter
// class needs a live WebGL renderer + THREE render targets, so it is out of scope
// here; these tests exercise only the localStorage-backed registry helpers
// (setFilterParam / setFilterParams / getFilterParamValues / resetFilterParams)
// and the FILTER_PARAMS schema, none of which touch the GPU.
//
// The module reads localStorage at import time (seeding live values) — that path
// is covered by the global test-setup stub. We reset to defaults in beforeEach so
// the shared module-level value store can't leak between cases.

import { beforeEach, describe, expect, it } from 'vitest';
import {
  FILTER_MODES,
  FILTER_PARAMS,
  setFilterParam,
  setFilterParams,
  getFilterParamValues,
  resetFilterParams,
} from './fpv-filter.js';

beforeEach(() => {
  resetFilterParams();
});

describe('FILTER_PARAMS schema', () => {
  it('gives every param the fields the lab + sim rely on', () => {
    expect(FILTER_PARAMS.length).toBeGreaterThan(0);
    for (const p of FILTER_PARAMS) {
      expect(typeof p.id).toBe('string');
      expect(typeof p.label).toBe('string');
      expect(typeof p.min).toBe('number');
      expect(typeof p.max).toBe('number');
      expect(typeof p.def).toBe('number');
      expect(['shared', 'analog', 'digital']).toContain(p.scope);
      expect(typeof p.bank).toBe('number');
    }
  });

  it('keeps min <= def <= max for every param so defaults are in-range', () => {
    for (const p of FILTER_PARAMS) {
      expect(p.min).toBeLessThanOrEqual(p.max);
      expect(p.def).toBeGreaterThanOrEqual(p.min);
      expect(p.def).toBeLessThanOrEqual(p.max);
    }
  });

  it('uses unique param ids (the registry is a keyed lookup)', () => {
    const ids = FILTER_PARAMS.map((p) => p.id);
    expect(new Set(ids).size).toBe(ids.length);
  });

  it('exposes the three filter modes', () => {
    expect(FILTER_MODES).toEqual(['none', 'digital', 'analog']);
  });
});

describe('getFilterParamValues', () => {
  it('returns every param keyed by id at its default after reset', () => {
    const vals = getFilterParamValues();
    expect(Object.keys(vals).sort()).toEqual(
      FILTER_PARAMS.map((p) => p.id).sort(),
    );
    for (const p of FILTER_PARAMS) {
      expect(vals[p.id]).toBe(p.def);
    }
  });

  it('returns a detached snapshot — mutating it does not change live state', () => {
    const snap = getFilterParamValues();
    const id = FILTER_PARAMS[0].id;
    snap[id] = snap[id] + 999;
    expect(getFilterParamValues()[id]).toBe(FILTER_PARAMS[0].def);
  });
});

describe('setFilterParam', () => {
  it('round-trips a valid in-range value through get', () => {
    // 'distortion' range is 0..0.6, def 0.15.
    setFilterParam('distortion', 0.42);
    expect(getFilterParamValues().distortion).toBe(0.42);
  });

  it('clamps above max and below min to the registry range', () => {
    const p = FILTER_PARAMS.find((x) => x.id === 'distortion');
    setFilterParam('distortion', p.max + 100);
    expect(getFilterParamValues().distortion).toBe(p.max);
    setFilterParam('distortion', p.min - 100);
    expect(getFilterParamValues().distortion).toBe(p.min);
  });

  it('ignores unknown ids without mutating state', () => {
    const before = getFilterParamValues();
    setFilterParam('does-not-exist', 1);
    expect(getFilterParamValues()).toEqual(before);
  });

  it('rejects NaN and non-number values, keeping the prior value', () => {
    setFilterParam('distortion', 0.3);
    setFilterParam('distortion', NaN);
    setFilterParam('distortion', '0.5');
    setFilterParam('distortion', undefined);
    expect(getFilterParamValues().distortion).toBe(0.3);
  });
});

describe('setFilterParams (bulk recall)', () => {
  it('applies multiple keys and clamps each independently', () => {
    setFilterParams({
      distortion: 0.5,        // in-range
      chroma: 999,            // above max 6 -> clamp
      bandHi: 0,              // below min 8 -> clamp
    });
    const vals = getFilterParamValues();
    expect(vals.distortion).toBe(0.5);
    expect(vals.chroma).toBe(6);
    expect(vals.bandHi).toBe(8);
  });

  it('leaves unmentioned params at their current value', () => {
    setFilterParam('smear', 0.9);
    setFilterParams({ distortion: 0.2 });
    expect(getFilterParamValues().smear).toBe(0.9);
  });

  it('tolerates null/undefined input without throwing', () => {
    expect(() => setFilterParams(null)).not.toThrow();
    expect(() => setFilterParams(undefined)).not.toThrow();
  });
});

describe('resetFilterParams', () => {
  it('restores every param to its default after edits', () => {
    setFilterParam('distortion', 0.55);
    setFilterParam('chroma', 5);
    resetFilterParams();
    const vals = getFilterParamValues();
    for (const p of FILTER_PARAMS) {
      expect(vals[p.id]).toBe(p.def);
    }
  });
});
