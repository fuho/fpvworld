// Tests for PostFx pure logic. No DOM/WebGL needed here — we test
// the toggleable-flag API, resize state, and setOptions/setFocusDistance/
// setMotionBlur state mutations, all without touching WebGL render paths.

import { describe, it, expect, vi } from 'vitest';

// PostFx relies on WebGLRenderTarget and ShaderMaterial; rather than mock the
// full THREE WebGL stack, we test the public state surface only (the
// constructor, setOptions, setFocusDistance, setMotionBlur, get active, and
// resize never touch WebGL until render() is called).
import * as THREE from 'three';
import { PostFx } from './post-fx.js';

// Minimal stub renderer that satisfies PostFx's constructor calls without
// needing a real WebGL context.
function makeStubRenderer() {
  return {
    setRenderTarget: vi.fn(),
    render: vi.fn(),
    getDrawingBufferSize: vi.fn(() => ({ width: 800, height: 600 })),
    capabilities: { isWebGL2: false },
  };
}

describe('PostFx — toggles and state', () => {
  it('starts with all effects off, active === false', () => {
    const fx = new PostFx(makeStubRenderer());
    expect(fx.active).toBe(false);
    expect(fx._dof).toBe(false);
    expect(fx._motionBlur).toBe(false);
    expect(fx._bloom).toBe(false);
    expect(fx._toneMap).toBe(false);
  });

  it('setOptions enables individual effects', () => {
    const fx = new PostFx(makeStubRenderer());
    fx.setOptions({ bloom: true });
    expect(fx._bloom).toBe(true);
    expect(fx._dof).toBe(false);
    expect(fx.active).toBe(true);
  });

  it('setOptions accepts multiple at once', () => {
    const fx = new PostFx(makeStubRenderer());
    fx.setOptions({ dof: true, toneMap: true });
    expect(fx._dof).toBe(true);
    expect(fx._toneMap).toBe(true);
    expect(fx._bloom).toBe(false);
  });

  it('setOptions can disable effects', () => {
    const fx = new PostFx(makeStubRenderer());
    fx.setOptions({ bloom: true });
    fx.setOptions({ bloom: false });
    expect(fx._bloom).toBe(false);
    expect(fx.active).toBe(false);
  });

  it('setFocusDistance clamps below-zero to a small positive', () => {
    const fx = new PostFx(makeStubRenderer());
    fx.setFocusDistance(-5);
    expect(fx._focusMetres).toBeGreaterThan(0);
  });

  it('setFocusDistance stores valid distances', () => {
    const fx = new PostFx(makeStubRenderer());
    fx.setFocusDistance(25);
    expect(fx._focusMetres).toBe(25);
  });

  it('setMotionBlur clamps to [0,1]', () => {
    const fx = new PostFx(makeStubRenderer());
    fx.setMotionBlur(5);
    expect(fx._mbAmount).toBe(1);
    fx.setMotionBlur(-1);
    expect(fx._mbAmount).toBe(0);
    fx.setMotionBlur(0.6);
    expect(fx._mbAmount).toBeCloseTo(0.6);
  });

  it('enabling motion blur resets the accumulator flag', () => {
    const fx = new PostFx(makeStubRenderer());
    fx._mbFirstFrame = false;
    fx.setOptions({ motionBlur: true });
    expect(fx._mbFirstFrame).toBe(true);
  });

  it('render() returns false when no effect is active (fast path)', () => {
    const r = makeStubRenderer();
    const fx = new PostFx(r);
    // active === false → render returns false without touching the WebGL stub.
    const result = fx.render({}, {}, 800, 600);
    expect(result).toBe(false);
    expect(r.render).not.toHaveBeenCalled();
  });

  it('bloomStrength and bloomThreshold are public', () => {
    const fx = new PostFx(makeStubRenderer());
    fx.bloomStrength = 0.8;
    fx.bloomThreshold = 0.7;
    expect(fx.bloomStrength).toBe(0.8);
    expect(fx.bloomThreshold).toBe(0.7);
  });

  it('dofAperture is public and starts at 0.5', () => {
    const fx = new PostFx(makeStubRenderer());
    expect(fx.dofAperture).toBe(0.5);
    fx.dofAperture = 1.2;
    expect(fx.dofAperture).toBe(1.2);
  });

  it('resize() changes the tracked canvas dimensions', () => {
    const fx = new PostFx(makeStubRenderer());
    fx._w = 800; fx._h = 600;
    fx.resize(1280, 720);
    // After resize, _ensureTargets runs and updates dimensions to the new size.
    expect(fx._w).toBe(1280);
    expect(fx._h).toBe(720);
  });
});

describe('PostFx — NaN guards into uniforms', () => {
  it('setFocusDistance(NaN) does not store NaN', () => {
    const fx = new PostFx(makeStubRenderer());
    fx.setFocusDistance(NaN);
    // A NaN focus distance feeds straight into the DoF `focusDepth` uniform,
    // poisoning the shader (every pixel CoC becomes NaN → black/garbage frame).
    expect(Number.isNaN(fx._focusMetres)).toBe(false);
    expect(fx._focusMetres).toBeGreaterThan(0);
  });

  it('setMotionBlur(NaN) does not store NaN', () => {
    const fx = new PostFx(makeStubRenderer());
    fx.setMotionBlur(NaN);
    // NaN amount feeds the motion-blur `amount` uniform → mix() returns NaN,
    // permanently poisoning the temporal accumulator (rtB) for all future frames.
    expect(Number.isNaN(fx._mbAmount)).toBe(false);
    expect(fx._mbAmount).toBeGreaterThanOrEqual(0);
    expect(fx._mbAmount).toBeLessThanOrEqual(1);
  });
});

describe('PostFx — GPU resource lifecycle', () => {
  // In three r0.170, WebGLRenderTarget.dispose() does NOT dispose an attached
  // DepthTexture, so it must be disposed explicitly or the GPU texture leaks
  // on every resize and on teardown.
  it('resize disposes the old scene depth texture', () => {
    const fx = new PostFx(makeStubRenderer());
    // Allocate the targets at an initial size (resize forces creation).
    fx.resize(800, 600);
    const oldDepth = fx._rtScene.depthTexture;
    expect(oldDepth).toBeTruthy();
    const spy = vi.spyOn(oldDepth, 'dispose');
    // Resize to a new size — old scene RT (and its depth texture) is replaced.
    fx.resize(1280, 720);
    expect(spy).toHaveBeenCalled();
  });

  it('dispose() disposes the scene depth texture', () => {
    const fx = new PostFx(makeStubRenderer());
    fx.resize(800, 600);
    const depth = fx._rtScene.depthTexture;
    const spy = vi.spyOn(depth, 'dispose');
    fx.dispose();
    expect(spy).toHaveBeenCalled();
  });
});

// buildRenderQualityPanel creates DOM elements and cannot run in the node
// environment (no document). Its integration is verified manually. No tests here.
