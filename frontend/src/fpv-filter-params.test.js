// Tests for the pure param-management layer of fpv-filter.js.
//
// Why these tests matter:
//   - FILTER_PARAMS is the single source of truth driving both the shader
//     uniforms and the /filterlab MIDI knobs. If a registry entry's min/max
//     is wrong, pilots can inadvertently push a uniform out of a safe range
//     (e.g. negative barrel distortion breaks the shader).
//   - setFilterParam must clamp to [min, max] so the shader never receives
//     out-of-range values regardless of what the lab sends.
//   - resetFilterParams is the "factory reset" path; if it fails silently
//     a pilot is stuck with a corrupt look after editing.
//
// The FpvFilter class (WebGL render passes) is out of scope here — it needs a
// real GPU context. Only the param registry and its CRUD surface are tested.

import { describe, it, expect, beforeEach } from 'vitest';
import { vi } from 'vitest';

// Three.js is imported at the top of fpv-filter.js but is only used by the
// FpvFilter class, not by the param functions. Mock it so Node / Vitest can
// load the module without a WebGL context.
vi.mock('three', () => ({
  OrthographicCamera: class {},
  Scene: class {},
  Mesh: class {},
  PlaneGeometry: class {},
  DataTexture: class {},
  ShaderMaterial: class {},
  Vector2: class { constructor() {} },
  WebGLRenderTarget: class {},
  RGBAFormat: 1023,
}));

import {
  FILTER_PARAMS,
  FILTER_MODES,
  setFilterParam,
  setFilterParams,
  getFilterParamValues,
  resetFilterParams,
} from './fpv-filter.js';

// Restore defaults before every test — the FP object is module-level state.
beforeEach(() => resetFilterParams());

describe('FILTER_MODES', () => {
  it('contains exactly none, digital, analog', () => {
    expect(FILTER_MODES).toEqual(['none', 'digital', 'analog']);
  });
});

describe('FILTER_PARAMS registry shape', () => {
  it('every entry has id, label, min, max, def, scope, bank', () => {
    for (const p of FILTER_PARAMS) {
      expect(typeof p.id).toBe('string');
      expect(typeof p.label).toBe('string');
      expect(typeof p.min).toBe('number');
      expect(typeof p.max).toBe('number');
      expect(typeof p.def).toBe('number');
      expect(typeof p.scope).toBe('string');
      expect(typeof p.bank).toBe('number');
    }
  });

  it('every default value lies within [min, max]', () => {
    for (const p of FILTER_PARAMS) {
      expect(p.def).toBeGreaterThanOrEqual(p.min);
      expect(p.def).toBeLessThanOrEqual(p.max);
    }
  });

  it('every id is unique', () => {
    const ids = FILTER_PARAMS.map((p) => p.id);
    expect(new Set(ids).size).toBe(ids.length);
  });

  it('scope is one of shared | analog | digital', () => {
    const valid = new Set(['shared', 'analog', 'digital']);
    for (const p of FILTER_PARAMS) {
      expect(valid.has(p.scope)).toBe(true);
    }
  });
});

describe('getFilterParamValues — defaults after reset', () => {
  it('all params start at their declared defaults', () => {
    const vals = getFilterParamValues();
    for (const p of FILTER_PARAMS) {
      expect(vals[p.id]).toBeCloseTo(p.def, 9);
    }
  });

  it('returns a snapshot object (mutations do not feed back)', () => {
    const snap1 = getFilterParamValues();
    snap1.distortion = 999; // mutate the snapshot
    const snap2 = getFilterParamValues();
    const meta = FILTER_PARAMS.find((p) => p.id === 'distortion');
    expect(snap2.distortion).toBeCloseTo(meta.def, 9);
  });
});

describe('setFilterParam — normal write and clamp', () => {
  it('updates a single param within range', () => {
    setFilterParam('distortion', 0.3);
    expect(getFilterParamValues().distortion).toBeCloseTo(0.3, 9);
  });

  it('clamps a value above max to max', () => {
    const meta = FILTER_PARAMS.find((p) => p.id === 'distortion');
    setFilterParam('distortion', meta.max + 10);
    expect(getFilterParamValues().distortion).toBeCloseTo(meta.max, 9);
  });

  it('clamps a value below min to min', () => {
    const meta = FILTER_PARAMS.find((p) => p.id === 'agcSpeed'); // min=0.2
    setFilterParam('agcSpeed', -5);
    expect(getFilterParamValues().agcSpeed).toBeCloseTo(meta.min, 9);
  });

  it('ignores an unknown param id (does not throw)', () => {
    expect(() => setFilterParam('notAParam', 1)).not.toThrow();
  });

  it('ignores NaN (does not corrupt the stored value)', () => {
    setFilterParam('distortion', 0.2);
    setFilterParam('distortion', NaN);
    expect(getFilterParamValues().distortion).toBeCloseTo(0.2, 9);
  });

  it('does not change other params when one is set', () => {
    setFilterParam('distortion', 0.4);
    const meta = FILTER_PARAMS.find((p) => p.id === 'chroma');
    expect(getFilterParamValues().chroma).toBeCloseTo(meta.def, 9);
  });
});

describe('setFilterParams — bulk update', () => {
  it('updates multiple params at once', () => {
    setFilterParams({ distortion: 0.1, snow: 0.05 });
    const vals = getFilterParamValues();
    expect(vals.distortion).toBeCloseTo(0.1, 9);
    expect(vals.snow).toBeCloseTo(0.05, 9);
  });

  it('skips unknown keys without throwing', () => {
    expect(() => setFilterParams({ notAParam: 99 })).not.toThrow();
  });

  it('accepts null / undefined gracefully', () => {
    expect(() => setFilterParams(null)).not.toThrow();
    expect(() => setFilterParams(undefined)).not.toThrow();
  });
});

describe('resetFilterParams', () => {
  it('restores all values to their defaults after edits', () => {
    // Dirty every param.
    for (const p of FILTER_PARAMS) setFilterParam(p.id, p.max);
    resetFilterParams();
    const vals = getFilterParamValues();
    for (const p of FILTER_PARAMS) {
      expect(vals[p.id]).toBeCloseTo(p.def, 9);
    }
  });
});
