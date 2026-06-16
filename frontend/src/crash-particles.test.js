// Tests for crash-particles.js — pure logic, no DOM/WebGL needed.
//
// Three.js IS available as a dep in the test environment, but we need to
// supply a stub "scene" so initCrashParticles doesn't try to call any
// WebGL APIs. The module's guard (`if (typeof window === 'undefined') return`)
// keeps all WebGL-touching paths silent in Node, so the tests exercise the
// state-management logic via the _testOnly_* introspection helpers.

import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest';

// -- Three.js mock: we provide enough of the API that crash-particles.js can
// construct BufferGeometry/PointsMaterial/Points without hitting WebGL.
vi.mock('three', () => {
  class BufferAttribute {
    constructor(array, itemSize) {
      this.array = array;
      this.itemSize = itemSize;
      this.needsUpdate = false;
    }
  }
  class BufferGeometry {
    constructor() { this._attrs = {}; }
    setAttribute(name, attr) { this._attrs[name] = attr; }
    get attributes() { return this._attrs; }
  }
  class PointsMaterial {
    constructor(opts) { Object.assign(this, opts); }
  }
  class Points {
    constructor(geo, mat) {
      this.geometry = geo;
      this.material = mat;
      this.frustumCulled = true;
    }
  }
  class Quaternion {
    setFromEuler() { return this; }
  }
  class Euler {
    constructor(x, y, z) { this.x = x; this.y = y; this.z = z; }
  }
  class Vector3 {
    constructor(x = 0, y = 0, z = 0) { this.x = x; this.y = y; this.z = z; }
    set(x, y, z) { this.x = x; this.y = y; this.z = z; return this; }
    premultiply() { return this; }
  }
  return {
    BufferAttribute,
    BufferGeometry,
    PointsMaterial,
    Points,
    Quaternion,
    Euler,
    Vector3,
  };
});

// After mocking THREE, import the module under test.
import {
  initCrashParticles,
  spawnCrashBurst,
  updateCrashParticles,
  _testOnly_getState,
  _testOnly_reset,
} from './crash-particles.js';

// Minimal stub scene: just needs an add() method.
function makeStubScene() {
  return { add: vi.fn() };
}

// Restore module-level state between each test.
beforeEach(() => {
  _testOnly_reset();
});

describe('crash-particles — module importability and guards', () => {
  it('can be imported without throwing (window guard active in Node)', () => {
    // If we got here the import succeeded. Check that window is indeed absent.
    expect(typeof window).toBe('undefined');
  });

  it('spawnCrashBurst at (0,0,0) with 0 velocity does not throw', () => {
    expect(() => spawnCrashBurst({ x: 0, y: 0, z: 0 }, 0)).not.toThrow();
  });

  it('spawnCrashBurst with 15 m/s impact speed does not throw', () => {
    expect(() => spawnCrashBurst({ x: 1, y: 2, z: 3 }, 15)).not.toThrow();
  });

  it('updateCrashParticles(0.016) does not throw before any burst', () => {
    expect(() => updateCrashParticles(0.016)).not.toThrow();
  });

  it('updateCrashParticles(0.016) does not throw after a burst (no scene)', () => {
    spawnCrashBurst({ x: 0, y: 0, z: 0 }, 5);
    expect(() => updateCrashParticles(0.016)).not.toThrow();
  });
});

describe('crash-particles — with stub scene (window simulated via initCrashParticles)', () => {
  // We simulate having a browser-like environment by manually injecting the
  // scene. Since window is undefined, initCrashParticles returns early.
  // To test the full path we need to temporarily stub window.
  beforeEach(() => {
    // Provide a minimal window stub so the module's guard passes.
    globalThis.window = {};
  });

  afterEach(() => {
    delete globalThis.window;
    _testOnly_reset();
  });

  it('initCrashParticles adds two objects to the scene', () => {
    const scene = makeStubScene();
    initCrashParticles(scene);
    expect(scene.add).toHaveBeenCalledTimes(2);
  });

  it('initCrashParticles is idempotent (second call is a no-op)', () => {
    const scene = makeStubScene();
    initCrashParticles(scene);
    initCrashParticles(scene);
    expect(scene.add).toHaveBeenCalledTimes(2); // not 4
  });

  it('_testOnly_getState reports objects exist after init', () => {
    const scene = makeStubScene();
    initCrashParticles(scene);
    const state = _testOnly_getState();
    expect(state.hasScene).toBe(true);
    expect(state.hasObjects).toBe(true);
  });

  it('spawnCrashBurst activates smoke and spark particles', () => {
    const scene = makeStubScene();
    initCrashParticles(scene);
    spawnCrashBurst({ x: 0, y: 0, z: 0 }, 5);
    const state = _testOnly_getState();
    const anySmoke = Array.from(state.smokeActive).some(v => v === 1);
    const anySpark = Array.from(state.sparkActive).some(v => v === 1);
    expect(anySmoke).toBe(true);
    expect(anySpark).toBe(true);
  });

  it('particles age out after a large dt', () => {
    const scene = makeStubScene();
    initCrashParticles(scene);
    spawnCrashBurst({ x: 0, y: 0, z: 0 }, 5);

    // Advance well past the maximum lifetime (1.5 s for smoke, 0.9 s for sparks)
    updateCrashParticles(2.0);

    const state = _testOnly_getState();
    const anySmoke = Array.from(state.smokeActive).some(v => v === 1);
    const anySpark = Array.from(state.sparkActive).some(v => v === 1);
    expect(anySmoke).toBe(false);
    expect(anySpark).toBe(false);
  });

  it('updateCrashParticles does not throw after a burst with a scene', () => {
    const scene = makeStubScene();
    initCrashParticles(scene);
    spawnCrashBurst({ x: 1, y: 0, z: -2 }, 10);
    expect(() => updateCrashParticles(0.016)).not.toThrow();
  });

  it('parked particles start at -9999', () => {
    const scene = makeStubScene();
    initCrashParticles(scene);
    const state = _testOnly_getState();
    // After init, all positions should be parked
    expect(state.smokePos[0]).toBe(-9999);
    expect(state.sparkPos[0]).toBe(-9999);
  });

  it('spawn sets positions near the given coordinate', () => {
    const scene = makeStubScene();
    initCrashParticles(scene);
    spawnCrashBurst({ x: 5, y: 10, z: -3 }, 0);
    const state = _testOnly_getState();
    // At spawn moment, positions equal the spawn point (before any update)
    expect(state.smokePos[0]).toBeCloseTo(5, 5);
    expect(state.smokePos[1]).toBeCloseTo(10, 5);
    expect(state.smokePos[2]).toBeCloseTo(-3, 5);
  });
});
