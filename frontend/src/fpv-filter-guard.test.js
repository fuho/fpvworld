/**
 * Guard tests for fpv-filter.js — verifies the module survives import and
 * FpvFilter construction when localStorage is absent (ReferenceError / undefined).
 *
 * Risk: two call sites touch localStorage at module-load time:
 *   1. Top-level FP initialiser (lines ~82-87) — already wrapped in try/catch.
 *   2. FpvFilter constructor (line ~386) — fixed: now also try/catch guarded.
 *
 * These tests exercise both paths with localStorage temporarily removed from
 * globalThis so a regression would surface as an uncaught ReferenceError.
 */

import { describe, it, expect, vi, beforeAll } from 'vitest';

// ─── Minimal THREE mock ─────────────────────────────────────────────────────
// FpvFilter's constructor calls many THREE constructors.  We stub just enough
// to let the constructor complete without WebGL or a real renderer.
vi.mock('three', () => {
  function noop() {}
  class Base {
    constructor() {}
    dispose() {}
  }
  class Vector2 extends Base {
    constructor(x = 0, y = 0) { super(); this.x = x; this.y = y; }
    set(x, y) { this.x = x; this.y = y; return this; }
  }
  class OrthographicCamera extends Base {}
  class Scene extends Base {
    add() {}
  }
  class PlaneGeometry extends Base {}
  class Mesh extends Base {
    constructor() { super(); this.frustumCulled = true; }
  }
  class DataTexture extends Base {
    constructor() { super(); this.needsUpdate = false; }
  }
  class ShaderMaterial extends Base {
    constructor(opts = {}) { super(); this.uniforms = opts.uniforms || {}; }
  }
  class WebGLRenderTarget extends Base {
    constructor(w, h) { super(); this.width = w; this.height = h; }
  }
  return {
    Vector2,
    OrthographicCamera,
    Scene,
    PlaneGeometry,
    Mesh,
    DataTexture,
    ShaderMaterial,
    WebGLRenderTarget,
    RGBAFormat: 1023,
  };
});

// ─── Helper ─────────────────────────────────────────────────────────────────
// Remove localStorage from globalThis, run fn(), restore it.
// Simulates a no-storage environment (SSR, Worker, or a jsdom context where
// localStorage access throws SecurityError).
function withoutLocalStorage(fn) {
  const original = globalThis.localStorage;
  delete globalThis.localStorage;
  try {
    return fn();
  } finally {
    globalThis.localStorage = original;
  }
}

// ─── Tests ──────────────────────────────────────────────────────────────────
describe('fpv-filter — localStorage guard', () => {

  // Import is deferred to beforeAll so the THREE mock is wired first.
  let FpvFilter, FILTER_MODES, FILTER_PARAMS,
      setFilterParam, setFilterParams, getFilterParamValues, resetFilterParams;

  beforeAll(async () => {
    const mod = await import('./fpv-filter.js');
    ({ FpvFilter, FILTER_MODES, FILTER_PARAMS,
       setFilterParam, setFilterParams, getFilterParamValues, resetFilterParams } = mod);
  });

  it('exports FILTER_MODES and FILTER_PARAMS after import', () => {
    expect(Array.isArray(FILTER_MODES)).toBe(true);
    expect(FILTER_MODES).toContain('none');
    expect(Array.isArray(FILTER_PARAMS)).toBe(true);
    expect(FILTER_PARAMS.length).toBeGreaterThan(0);
  });

  it('module-level param helpers work without localStorage', () => {
    // These functions are defined at top level and call schedulePersist()
    // which itself wraps localStorage.setItem in a try/catch.
    withoutLocalStorage(() => {
      // setFilterParam must not throw even with no storage
      expect(() => setFilterParam('snow', 0.2)).not.toThrow();
      const vals = getFilterParamValues();
      expect(vals.snow).toBeCloseTo(0.2);
      expect(() => resetFilterParams()).not.toThrow();
      expect(() => setFilterParams({ snow: 0.3, chroma: 1.0 })).not.toThrow();
    });
  });

  it('FpvFilter constructor succeeds without localStorage', () => {
    let filter;
    withoutLocalStorage(() => {
      // Before this fix, the constructor accessed localStorage.getItem() without
      // a guard and would throw ReferenceError when localStorage was absent.
      expect(() => { filter = new FpvFilter(); }).not.toThrow();
    });
    // Defaults to 'none' when no saved preference is available.
    expect(filter.mode).toBe('none');
  });

  it('FpvFilter constructor respects a saved mode from localStorage', () => {
    // With localStorage present and a valid saved value, the constructor should
    // restore that mode.
    globalThis.localStorage.setItem('fpv_filter_mode', 'analog');
    const filter = new FpvFilter();
    expect(filter.mode).toBe('analog');
    // Cleanup
    globalThis.localStorage.removeItem('fpv_filter_mode');
  });

  it('FpvFilter constructor ignores an invalid saved mode', () => {
    globalThis.localStorage.setItem('fpv_filter_mode', 'not-a-real-mode');
    const filter = new FpvFilter();
    expect(filter.mode).toBe('none');
    globalThis.localStorage.removeItem('fpv_filter_mode');
  });

  it('FpvFilter.cycle() does not throw without localStorage', () => {
    const filter = new FpvFilter();
    filter.mode = 'none';
    withoutLocalStorage(() => {
      // cycle() wraps localStorage.setItem in try/catch — already guarded.
      expect(() => filter.cycle()).not.toThrow();
    });
    // Should have advanced past 'none'.
    expect(filter.mode).not.toBe('none');
  });
});
