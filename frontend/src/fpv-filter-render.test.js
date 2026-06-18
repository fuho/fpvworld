/**
 * Render-path adversarial tests for fpv-filter.js (FpvFilter.render).
 *
 * The render path is normally GPU-bound, but every numeric quantity that drives
 * a render-target dimension or a shader uniform is computed in plain JS before
 * it touches WebGL. We mock THREE + a renderer so we can capture exactly what
 * dimensions FpvFilter allocates and what numbers it writes into uniforms, and
 * assert none of them are NaN / Infinity.
 *
 * Bug under test: render() computes `aspect = rect.w / rect.h` with no guard
 * against rect.h === 0 (a zero-height viewport: minimised window, display:none
 * canvas, or a pre-layout first frame). A zero divisor yields Infinity, which
 * then flows into the link render-target width (`Math.round(lines * aspect)`)
 * and into the camera shader's `uAspect` uniform.
 */

import { describe, it, expect, vi, beforeEach } from 'vitest';

// ─── THREE mock: records render-target dimensions ───────────────────────────
const createdRTs = [];
vi.mock('three', () => {
  class Base { constructor() {} dispose() {} }
  class Vector2 extends Base {
    constructor(x = 0, y = 0) { super(); this.x = x; this.y = y; }
    set(x, y) { this.x = x; this.y = y; return this; }
  }
  class OrthographicCamera extends Base {}
  class Scene extends Base { add() {} }
  class PlaneGeometry extends Base {}
  class Mesh extends Base { constructor() { super(); this.frustumCulled = true; } }
  class DataTexture extends Base { constructor() { super(); this.needsUpdate = false; } }
  class ShaderMaterial extends Base {
    constructor(opts = {}) { super(); this.uniforms = opts.uniforms || {}; }
  }
  class WebGLRenderTarget extends Base {
    constructor(w, h) {
      super();
      this.width = w; this.height = h;
      this.texture = { isTexture: true };
      createdRTs.push(this);
    }
  }
  return {
    Vector2, OrthographicCamera, Scene, PlaneGeometry, Mesh,
    DataTexture, ShaderMaterial, WebGLRenderTarget, RGBAFormat: 1023,
  };
});

// Minimal renderer stub that records nothing but answers the calls render() makes.
function makeRenderer() {
  return {
    setRenderTarget() {},
    render() {},
    readRenderTargetPixels() {},
    setScissorTest() {},
    setViewport() {},
    setClearColor() {},
    clear() {},
    setScissor() {},
  };
}

let FpvFilter;
beforeEach(async () => {
  createdRTs.length = 0;
  ({ FpvFilter } = await import('./fpv-filter.js'));
});

function allFinite(...nums) {
  return nums.every((n) => Number.isFinite(n));
}

describe('FpvFilter.render — degenerate viewport', () => {
  it('never feeds Infinity/NaN dims or uAspect from a zero-height rect', () => {
    const f = new FpvFilter();
    f.mode = 'digital';
    const renderer = makeRenderer();
    // Zero-height viewport: canvas laid out at 0px tall (minimised / display:none).
    const rect = { x: 0, y: 0, w: 640, h: 0 };

    expect(() => {
      f.render(renderer, {}, {}, rect, 640, 0, { time: 1, signal: 1 });
    }).not.toThrow();

    // Every render target must have finite, positive integer dimensions —
    // THREE.WebGLRenderTarget(Infinity, h) is a GPU-allocation landmine.
    for (const rt of createdRTs) {
      expect(allFinite(rt.width, rt.height)).toBe(true);
      expect(rt.width).toBeGreaterThan(0);
      expect(rt.height).toBeGreaterThan(0);
    }

    // The camera shader's aspect must be finite — Infinity here NaNs the
    // barrel-distortion + chroma math for the whole frame.
    const uAspect = f._camMaterial.uniforms.uAspect.value;
    expect(Number.isFinite(uAspect)).toBe(true);
  });

  it('clamps a NaN ctx.signal to a finite uSignal uniform', () => {
    // The renderer derives ctx.signal from a physics/occlusion model + smoother;
    // a NaN drone position on an early frame can hand us NaN. clamp(NaN,0,1)
    // returns NaN (NaN<0 and NaN>1 are both false), so the unguarded value
    // flows into the link shader's uSignal AND into the digital freeze/q logic.
    const f = new FpvFilter();
    f.mode = 'analog';
    const renderer = makeRenderer();
    const rect = { x: 0, y: 0, w: 640, h: 360 };

    f.render(renderer, {}, {}, rect, 640, 360, { time: 1, signal: NaN });

    const uSignal = f._materials.analog.uniforms.uSignal.value;
    expect(Number.isFinite(uSignal)).toBe(true);
    expect(uSignal).toBeGreaterThanOrEqual(0);
    expect(uSignal).toBeLessThanOrEqual(1);
  });

  it('does not let a NaN signal freeze the digital decoder forever', () => {
    // _updateFreeze compares q < 0.7; with NaN signal, q is NaN and every
    // comparison is false, so the freeze countdown can wedge. A clamped finite
    // signal keeps the freeze state machine well-defined.
    const f = new FpvFilter();
    f.mode = 'digital';
    const renderer = makeRenderer();
    const rect = { x: 0, y: 0, w: 640, h: 360 };

    f.render(renderer, {}, {}, rect, 640, 360, { time: 1, signal: NaN });
    const uSignal = f._materials.digital.uniforms.uSignal.value;
    expect(Number.isFinite(uSignal)).toBe(true);
  });

  it('also survives a fully zero-size rect (0x0 canvas before first layout)', () => {
    const f = new FpvFilter();
    f.mode = 'analog';
    const renderer = makeRenderer();
    const rect = { x: 0, y: 0, w: 0, h: 0 };

    expect(() => {
      f.render(renderer, {}, {}, rect, 0, 0, { time: 1, signal: 1 });
    }).not.toThrow();

    for (const rt of createdRTs) {
      expect(allFinite(rt.width, rt.height)).toBe(true);
      expect(rt.width).toBeGreaterThan(0);
      expect(rt.height).toBeGreaterThan(0);
    }
    expect(Number.isFinite(f._camMaterial.uniforms.uAspect.value)).toBe(true);
  });
});
