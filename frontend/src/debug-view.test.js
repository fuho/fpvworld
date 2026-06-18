/**
 * debug-view.test.js
 *
 * Phase A: characterization tests pinning the debug-view factory behaviour.
 * Phase B: same tests run against the extracted debug-view.js module.
 *
 * All tests are pure-JS / THREE geometry — no WebGL renderer required.
 * The WebGLRenderer is constructed only if a real <canvas> is provided;
 * here we pass a mock canvas so the constructor short-circuits cleanly.
 */

import { describe, it, expect, beforeAll, beforeEach, vi } from 'vitest';
import * as THREE from 'three';
import {
  createDebugView,
  createTextSprite,
  brightenColor,
} from './debug-view.js';

// The vitest Node environment uses a minimal document stub (test-setup.js)
// where createElement('canvas') returns a plain object without getContext.
// Override createElement to return a canvas-like object for 'canvas' elements
// so that createTextSprite works without a real GPU.
beforeAll(() => {
  const ctx2dStub = {
    fillStyle: '',
    font: '',
    textAlign: '',
    textBaseline: '',
    fillText: vi.fn(),
    getImageData: vi.fn(() => ({ data: new Uint8ClampedArray(4) })),
    measureText: vi.fn(() => ({ width: 10 })),
    clearRect: vi.fn(),
    drawImage: vi.fn(),
    createLinearGradient: vi.fn(() => ({ addColorStop: vi.fn() })),
    createPattern: vi.fn(),
    save: vi.fn(),
    restore: vi.fn(),
    translate: vi.fn(),
    scale: vi.fn(),
    rotate: vi.fn(),
    beginPath: vi.fn(),
    moveTo: vi.fn(),
    lineTo: vi.fn(),
    stroke: vi.fn(),
    fill: vi.fn(),
    closePath: vi.fn(),
    arc: vi.fn(),
    rect: vi.fn(),
    fillRect: vi.fn(),
    putImageData: vi.fn(),
  };

  // The global document stub (test-setup.js) mocks createElement generically.
  // Patch it so 'canvas' gets a getContext implementation.
  const originalCreateElement = global.document.createElement;
  global.document.createElement = vi.fn((tag) => {
    if (tag === 'canvas') {
      return {
        tagName: 'CANVAS',
        width: 64,
        height: 64,
        style: {},
        getContext: vi.fn((type) => {
          if (type === '2d') return ctx2dStub;
          return null;
        }),
        addEventListener: vi.fn(),
        toDataURL: vi.fn(() => ''),
      };
    }
    return originalCreateElement(tag);
  });
});

// ---------------------------------------------------------------------------
// Minimal fixture: a 4-motor quad that matches the common nazgul-style layout.
// ---------------------------------------------------------------------------
const QUAD_CONFIG = {
  name: 'TestQuad',
  frame: { wheelbase_m: 0.245 },
  motors: [
    { kv: 1800, position: [0.087, 0.087, 0.0], direction: 1 },
    { kv: 1800, position: [-0.087, 0.087, 0.0], direction: -1 },
    { kv: 1800, position: [-0.087, -0.087, 0.0], direction: 1 },
    { kv: 1800, position: [0.087, -0.087, 0.0], direction: -1 },
  ],
  props: { diameter_m: 0.1295, pitch: 3.5, blade_count: 3 },
  battery: { cell_count: 6, capacity_mah: 1400, c_rating: 150 },
};

// A minimal state that updateDebugView() can consume without throwing.
function makeState(overrides = {}) {
  return {
    motors: [
      { current_rpm: 1000, thrust: 0.5 },
      { current_rpm: 1200, thrust: 0.6 },
      { current_rpm: 900, thrust: 0.4 },
      { current_rpm: 1100, thrust: 0.55 },
    ],
    orientation: { x: 0, y: 0, z: 0, w: 1 },
    linear_velocity: { x: 0, y: 0, z: 0 },
    prop_damage: [0, 0, 0, 0],
    ...overrides,
  };
}

// Build a mock canvas that satisfies the THREE.WebGLRenderer constructor
// without needing a real GPU context.
function makeMockCanvas() {
  const ctx = {
    fillStyle: '',
    font: '',
    textAlign: '',
    textBaseline: '',
    fillText: vi.fn(),
    getImageData: vi.fn(() => ({ data: new Uint8ClampedArray(4) })),
  };
  const mockCanvas = {
    width: 300,
    height: 300,
    style: {},
    getContext: vi.fn((type) => {
      if (type === '2d') return ctx;
      // WebGL context stub — enough for THREE to not throw during init.
      return {
        canvas: mockCanvas,
        drawingBufferWidth: 300,
        drawingBufferHeight: 300,
        getExtension: vi.fn(() => null),
        getParameter: vi.fn((p) => {
          if (p === 0x1F02) return 'WebGL 1.0'; // VERSION
          if (p === 0x8B8D) return 1;            // MAX_VERTEX_UNIFORM_VECTORS
          if (p === 0x8B4C) return 16;           // MAX_VERTEX_ATTRIBS
          if (p === 0x8073) return 4096;         // MAX_TEXTURE_SIZE
          if (p === 0x0D33) return 4096;         // MAX_TEXTURE_SIZE alias
          return null;
        }),
        getShaderPrecisionFormat: vi.fn(() => ({ precision: 1, rangeMin: 1, rangeMax: 1 })),
        createBuffer: vi.fn(() => ({})),
        createProgram: vi.fn(() => ({})),
        createShader: vi.fn(() => ({})),
        createTexture: vi.fn(() => ({})),
        createFramebuffer: vi.fn(() => ({})),
        createRenderbuffer: vi.fn(() => ({})),
        bindBuffer: vi.fn(),
        bufferData: vi.fn(),
        enable: vi.fn(),
        disable: vi.fn(),
        depthFunc: vi.fn(),
        blendEquation: vi.fn(),
        blendFunc: vi.fn(),
        colorMask: vi.fn(),
        clearColor: vi.fn(),
        clear: vi.fn(),
        viewport: vi.fn(),
        scissor: vi.fn(),
        useProgram: vi.fn(),
        attachShader: vi.fn(),
        bindAttribLocation: vi.fn(),
        linkProgram: vi.fn(),
        getProgramParameter: vi.fn(() => true),
        shaderSource: vi.fn(),
        compileShader: vi.fn(),
        getShaderParameter: vi.fn(() => true),
        getUniformLocation: vi.fn(() => ({})),
        uniform1i: vi.fn(),
        uniform1f: vi.fn(),
        uniformMatrix4fv: vi.fn(),
        pixelStorei: vi.fn(),
        bindFramebuffer: vi.fn(),
        bindRenderbuffer: vi.fn(),
        renderbufferStorage: vi.fn(),
        framebufferRenderbuffer: vi.fn(),
        framebufferTexture2D: vi.fn(),
        deleteShader: vi.fn(),
        deleteProgram: vi.fn(),
        bindTexture: vi.fn(),
        texImage2D: vi.fn(),
        texParameteri: vi.fn(),
        generateMipmap: vi.fn(),
        activeTexture: vi.fn(),
        enableVertexAttribArray: vi.fn(),
        vertexAttribPointer: vi.fn(),
        drawArrays: vi.fn(),
        drawElements: vi.fn(),
        isContextLost: vi.fn(() => false),
        checkFramebufferStatus: vi.fn(() => 0x8CD5), // FRAMEBUFFER_COMPLETE
      };
    }),
    addEventListener: vi.fn(),
    removeEventListener: vi.fn(),
  };
  return mockCanvas;
}

// ---------------------------------------------------------------------------
// brightenColor (pure utility, re-exported from debug-view.js)
// ---------------------------------------------------------------------------

describe('brightenColor', () => {
  it('is exported as a function', () => {
    expect(typeof brightenColor).toBe('function');
  });

  it('t=0 returns the original hex unchanged', () => {
    expect(brightenColor(0xff0000, 0)).toBe(0xff0000);
    expect(brightenColor(0x112233, 0)).toBe(0x112233);
  });

  it('t=1 returns white (0xffffff)', () => {
    expect(brightenColor(0x000000, 1)).toBe(0xffffff);
    expect(brightenColor(0xff4444, 1)).toBe(0xffffff);
  });

  it('t=0.55 brightens a red toward white correctly', () => {
    // propColors[0] = 0xff4444 brightened by 0.55
    const r = 0xff; // 255 → stays 255
    const g = 0x44; // 68 + (255-68)*0.55 = 68 + 102.85 ≈ 171
    const b = 0x44; // same as g
    const expected = (r << 16) | (Math.round(g + (255 - g) * 0.55) << 8) | Math.round(b + (255 - b) * 0.55);
    expect(brightenColor(0xff4444, 0.55)).toBe(expected);
  });

  it('intermediate t produces a value between original and white', () => {
    const orig = 0x204060;
    const bright = brightenColor(orig, 0.5);
    const r = (bright >> 16) & 0xff;
    const g = (bright >> 8) & 0xff;
    const b = bright & 0xff;
    expect(r).toBeGreaterThan((orig >> 16) & 0xff);
    expect(g).toBeGreaterThan((orig >> 8) & 0xff);
    expect(b).toBeGreaterThan(orig & 0xff);
    expect(bright).toBeLessThan(0xffffff);
  });
});

// ---------------------------------------------------------------------------
// createTextSprite (pure helper, exported so Renderer can reuse)
// ---------------------------------------------------------------------------

describe('createTextSprite', () => {
  it('is exported as a function', () => {
    expect(typeof createTextSprite).toBe('function');
  });

  it('returns a THREE.Sprite', () => {
    const sprite = createTextSprite('X', 0xff4444, 0.04);
    expect(sprite).toBeInstanceOf(THREE.Sprite);
  });

  it('sprite has the requested scale', () => {
    const sprite = createTextSprite('Y', 0x44ff44, 0.08);
    expect(sprite.scale.x).toBeCloseTo(0.08, 8);
    expect(sprite.scale.y).toBeCloseTo(0.08, 8);
  });

  it('sprite has a SpriteMaterial with a map', () => {
    const sprite = createTextSprite('Z', 0x0000ff, 0.04);
    expect(sprite.material).toBeInstanceOf(THREE.SpriteMaterial);
    expect(sprite.material.map).not.toBeNull();
  });
});

// ---------------------------------------------------------------------------
// createDebugView factory — structural smoke tests (no WebGL renderer)
// ---------------------------------------------------------------------------

describe('createDebugView', () => {
  it('is exported as a function', () => {
    expect(typeof createDebugView).toBe('function');
  });

  it('returns an object with expected methods', () => {
    const dv = createDebugView(null);
    expect(typeof dv.resize).toBe('function');
    expect(typeof dv.initDrone).toBe('function');
    expect(typeof dv.update).toBe('function');
    expect(typeof dv.render).toBe('function');
  });

  describe('when canvas is null (headless — no WebGLRenderer)', () => {
    let dv;
    beforeEach(() => {
      dv = createDebugView(null);
    });

    it('render() is a no-op (no throw)', () => {
      expect(() => dv.render()).not.toThrow();
    });

    it('resize() is a no-op (no throw)', () => {
      expect(() => dv.resize(400, 400)).not.toThrow();
    });

    it('initDrone() builds internal mesh lists without throwing', () => {
      expect(() => dv.initDrone(QUAD_CONFIG)).not.toThrow();
    });

    it('update() does not throw when called after initDrone()', () => {
      dv.initDrone(QUAD_CONFIG);
      expect(() => dv.update(makeState(), QUAD_CONFIG)).not.toThrow();
    });

    it('update() implicitly calls initDrone when cylinders are empty', () => {
      // Should not throw — lazy init path
      expect(() => dv.update(makeState(), QUAD_CONFIG)).not.toThrow();
    });
  });

  // ---------------------------------------------------------------------------
  // initDrone — structural characterization (no renderer needed)
  // ---------------------------------------------------------------------------

  describe('initDrone', () => {
    let dv;
    beforeEach(() => {
      dv = createDebugView(null);
      dv.initDrone(QUAD_CONFIG);
    });

    it('creates one motorCylinder per motor', () => {
      expect(dv._motorCylinders).toHaveLength(QUAD_CONFIG.motors.length);
    });

    it('creates one propDisc per motor', () => {
      expect(dv._propDiscs).toHaveLength(QUAD_CONFIG.motors.length);
    });

    it('creates one propRim per motor', () => {
      expect(dv._propRims).toHaveLength(QUAD_CONFIG.motors.length);
    });

    it('creates one motorPosition per motor', () => {
      expect(dv._motorPositions).toHaveLength(QUAD_CONFIG.motors.length);
    });

    it('motor cylinders are THREE.Mesh instances', () => {
      for (const c of dv._motorCylinders) {
        expect(c).toBeInstanceOf(THREE.Mesh);
      }
    });

    it('prop discs are THREE.Mesh instances', () => {
      for (const d of dv._propDiscs) {
        expect(d).toBeInstanceOf(THREE.Mesh);
      }
    });

    it('prop rims are THREE.Mesh instances', () => {
      for (const r of dv._propRims) {
        expect(r).toBeInstanceOf(THREE.Mesh);
      }
    });

    it('motor positions are THREE.Vector3 instances', () => {
      for (const p of dv._motorPositions) {
        expect(p).toBeInstanceOf(THREE.Vector3);
      }
    });

    it('motor positions match the scaled config positions', () => {
      const SCALE = 3.0;
      for (let i = 0; i < QUAD_CONFIG.motors.length; i++) {
        const motor = QUAD_CONFIG.motors[i];
        const pos = dv._motorPositions[i];
        expect(pos.x).toBeCloseTo(motor.position[0] * SCALE, 5);
        expect(pos.y).toBeCloseTo(motor.position[1] * SCALE, 5);
      }
    });

    it('calling initDrone again resets all arrays (re-entrant)', () => {
      dv.initDrone(QUAD_CONFIG);
      expect(dv._motorCylinders).toHaveLength(QUAD_CONFIG.motors.length);
    });

    it('disposes old meshes geometry+material on rebuild (no GPU leak)', () => {
      // Capture the meshes from the first build and spy on their disposal.
      const oldMeshes = [...dv._droneGroup.children];
      expect(oldMeshes.length).toBeGreaterThan(0);
      const geoSpies = [];
      const matSpies = [];
      for (const m of oldMeshes) {
        if (m.geometry) geoSpies.push(vi.spyOn(m.geometry, 'dispose'));
        if (m.material) matSpies.push(vi.spyOn(m.material, 'dispose'));
      }
      expect(geoSpies.length).toBeGreaterThan(0);
      expect(matSpies.length).toBeGreaterThan(0);

      // Rebuild for a different config — old GPU resources must be released.
      dv.initDrone({ ...QUAD_CONFIG, name: 'Other' });

      for (const s of geoSpies) expect(s).toHaveBeenCalled();
      for (const s of matSpies) expect(s).toHaveBeenCalled();
    });

    it('droneGroup is a THREE.Group with children', () => {
      expect(dv._droneGroup).toBeInstanceOf(THREE.Group);
      expect(dv._droneGroup.children.length).toBeGreaterThan(0);
    });

    it('axesGroup is a THREE.Group with children (axes + labels)', () => {
      expect(dv._axesGroup).toBeInstanceOf(THREE.Group);
      expect(dv._axesGroup.children.length).toBeGreaterThan(0);
    });

    it('velocityArrow is an ArrowHelper', () => {
      expect(dv._velocityArrow).toBeInstanceOf(THREE.ArrowHelper);
    });

    it('thrustArrow is an ArrowHelper', () => {
      expect(dv._thrustArrow).toBeInstanceOf(THREE.ArrowHelper);
    });

    it('arrows start hidden', () => {
      expect(dv._velocityArrow.visible).toBe(false);
      expect(dv._thrustArrow.visible).toBe(false);
    });
  });

  // ---------------------------------------------------------------------------
  // update — behavioral characterization
  // ---------------------------------------------------------------------------

  describe('update', () => {
    let dv;
    beforeEach(() => {
      dv = createDebugView(null);
      dv.initDrone(QUAD_CONFIG);
    });

    it('sets drone group quaternion from state.orientation', () => {
      // 90deg rotation about Z axis
      const q = { x: 0, y: 0, z: 0.7071, w: 0.7071 };
      dv.update(makeState({ orientation: q }), QUAD_CONFIG);
      expect(dv._droneGroup.quaternion.x).toBeCloseTo(q.x, 5);
      expect(dv._droneGroup.quaternion.y).toBeCloseTo(q.y, 5);
      expect(dv._droneGroup.quaternion.z).toBeCloseTo(q.z, 5);
      expect(dv._droneGroup.quaternion.w).toBeCloseTo(q.w, 5);
    });

    it('hides velocity arrow when speed is near zero', () => {
      dv.update(makeState({ linear_velocity: { x: 0, y: 0, z: 0 } }), QUAD_CONFIG);
      expect(dv._velocityArrow.visible).toBe(false);
    });

    it('shows velocity arrow when speed exceeds threshold', () => {
      dv.update(makeState({ linear_velocity: { x: 5, y: 5, z: 0 } }), QUAD_CONFIG);
      expect(dv._velocityArrow.visible).toBe(true);
    });

    it('hides velocity arrow when horizontal component is near zero (pure vertical)', () => {
      // Pure vertical velocity: velHorizontal ≈ 0
      dv.update(makeState({ linear_velocity: { x: 0, y: 0, z: 10 } }), QUAD_CONFIG);
      expect(dv._velocityArrow.visible).toBe(false);
    });

    it('hides thrust arrow when total thrust is near zero', () => {
      const state = makeState();
      state.motors = state.motors.map(m => ({ ...m, thrust: 0 }));
      dv.update(state, QUAD_CONFIG);
      expect(dv._thrustArrow.visible).toBe(false);
    });

    it('shows thrust arrow when total thrust exceeds threshold', () => {
      dv.update(makeState(), QUAD_CONFIG);
      // Default state has 0.5+0.6+0.4+0.55 = 2.05 total thrust > 0.01
      expect(dv._thrustArrow.visible).toBe(true);
    });

    it('prop disc scale grows with RPM (higher RPM = larger scale)', () => {
      const lowRpm = makeState();
      lowRpm.motors = lowRpm.motors.map(m => ({ ...m, current_rpm: 100, thrust: 1 }));
      dv.update(lowRpm, QUAD_CONFIG);
      const scaleAtLow = dv._propDiscs[0].scale.x;

      const highRpm = makeState();
      const maxRpm = QUAD_CONFIG.battery.cell_count * QUAD_CONFIG.motors[0].kv * 3.7;
      highRpm.motors = highRpm.motors.map(m => ({ ...m, current_rpm: maxRpm * 0.9, thrust: 1 }));
      dv.update(highRpm, QUAD_CONFIG);
      const scaleAtHigh = dv._propDiscs[0].scale.x;

      expect(scaleAtHigh).toBeGreaterThan(scaleAtLow);
    });

    it('damage reduces disc scale relative to undamaged', () => {
      const undamaged = makeState({ prop_damage: [0, 0, 0, 0] });
      undamaged.motors = undamaged.motors.map(m => ({ ...m, current_rpm: 5000, thrust: 1 }));
      dv.update(undamaged, QUAD_CONFIG);
      const scaleClean = dv._propDiscs[0].scale.x;

      const damaged = makeState({ prop_damage: [0.5, 0, 0, 0] });
      damaged.motors = damaged.motors.map(m => ({ ...m, current_rpm: 5000, thrust: 1 }));
      dv.update(damaged, QUAD_CONFIG);
      const scaleDamaged = dv._propDiscs[0].scale.x;

      expect(scaleDamaged).toBeLessThan(scaleClean);
    });

    it('motor color is green at 0 RPM (rpmRatio=0)', () => {
      const state = makeState();
      state.motors = state.motors.map(m => ({ ...m, current_rpm: 0, thrust: 0 }));
      dv.update(state, QUAD_CONFIG);
      const col = dv._motorCylinders[0].material.color;
      // rpmRatio=0 → setRGB(0, 1, 0) = green
      expect(col.r).toBeCloseTo(0, 3);
      expect(col.g).toBeCloseTo(1, 3);
      expect(col.b).toBeCloseTo(0, 3);
    });

    it('motor color has r=1 at high RPM (rpmRatio near 1)', () => {
      const maxRpm = QUAD_CONFIG.battery.cell_count * QUAD_CONFIG.motors[0].kv * 3.7;
      const state = makeState();
      state.motors = state.motors.map(m => ({ ...m, current_rpm: maxRpm, thrust: 1 }));
      dv.update(state, QUAD_CONFIG);
      const col = dv._motorCylinders[0].material.color;
      // rpmRatio=1 → setRGB(1, 0, 0) = red
      expect(col.r).toBeCloseTo(1, 2);
      expect(col.g).toBeCloseTo(0, 2);
    });

    it('triggers drone rebuild when config name changes (cylinder array resets)', () => {
      // First init with QUAD_CONFIG (name = 'TestQuad'), 4 motors
      dv.update(makeState(), QUAD_CONFIG);
      expect(dv._motorCylinders).toHaveLength(4);

      // Now update with a 2-motor config: if rebuild fires the array length changes.
      const twoMotorConfig = {
        ...QUAD_CONFIG,
        name: 'TwoMotor',
        motors: [
          { kv: 1800, position: [0.087, 0.087, 0.0], direction: 1 },
          { kv: 1800, position: [-0.087, 0.087, 0.0], direction: -1 },
        ],
      };
      const twoMotorState = {
        ...makeState(),
        motors: [
          { current_rpm: 1000, thrust: 0.5 },
          { current_rpm: 1200, thrust: 0.6 },
        ],
      };
      dv.update(twoMotorState, twoMotorConfig);
      // Rebuild should have happened: 2 cylinders now
      expect(dv._motorCylinders).toHaveLength(2);
    });

    it('does NOT rebuild when config name is unchanged', () => {
      dv.update(makeState(), QUAD_CONFIG);
      const initSpy = vi.spyOn(dv, 'initDrone');
      dv.update(makeState(), QUAD_CONFIG);
      expect(initSpy).not.toHaveBeenCalled();
    });

    it('handles absent prop_damage (defaults to zeros)', () => {
      const state = makeState();
      delete state.prop_damage;
      expect(() => dv.update(state, QUAD_CONFIG)).not.toThrow();
    });

    it('does not emit NaN scale when motor kv is missing/NaN (maxRpm guard)', () => {
      // The code comment promises Math.max(1, ...) keeps a kv:0/cell_count:0
      // config from producing NaN. But Math.max(1, NaN) === NaN, so a missing
      // or NaN kv slips a NaN maxRpm through -> NaN rpmRatio -> NaN disc scale.
      const badConfig = {
        ...QUAD_CONFIG,
        name: 'BadKv',
        motors: QUAD_CONFIG.motors.map((m) => ({ ...m, kv: undefined })),
      };
      const state = makeState();
      state.motors = state.motors.map((m) => ({ ...m, current_rpm: 1000 }));
      dv.update(state, badConfig);

      const disc = dv._propDiscs[0];
      expect(Number.isNaN(disc.scale.x)).toBe(false);
      expect(Number.isNaN(disc.scale.y)).toBe(false);
      const col = dv._motorCylinders[0].material.color;
      expect(Number.isNaN(col.r)).toBe(false);
      expect(Number.isNaN(col.g)).toBe(false);
    });

    it('clamps rpmRatio to 1 (over-speed guard)', () => {
      const maxRpm = QUAD_CONFIG.battery.cell_count * QUAD_CONFIG.motors[0].kv * 3.7;
      const state = makeState();
      state.motors = state.motors.map(m => ({ ...m, current_rpm: maxRpm * 2, thrust: 1 }));
      expect(() => dv.update(state, QUAD_CONFIG)).not.toThrow();
    });
  });

  // ---------------------------------------------------------------------------
  // resize — camera frustum characterization
  // ---------------------------------------------------------------------------

  describe('resize', () => {
    let dv;
    beforeEach(() => {
      dv = createDebugView(null);
    });

    it('does not throw for any positive size', () => {
      expect(() => dv.resize(400, 300)).not.toThrow();
      expect(() => dv.resize(1, 1)).not.toThrow();
      expect(() => dv.resize(1920, 1080)).not.toThrow();
    });

    it('ignores sub-pixel sizes (w < 1 or h < 1)', () => {
      expect(() => dv.resize(0, 300)).not.toThrow();
      expect(() => dv.resize(300, 0)).not.toThrow();
    });

    it('preserves a square frustum for 1:1 aspect', () => {
      dv.resize(300, 300);
      const cam = dv._camera;
      expect(Math.abs(cam.left)).toBeCloseTo(Math.abs(cam.right), 6);
      expect(Math.abs(cam.top)).toBeCloseTo(Math.abs(cam.bottom), 6);
      expect(Math.abs(cam.left)).toBeCloseTo(Math.abs(cam.top), 6);
    });

    it('wider frustum for landscape (w > h)', () => {
      dv.resize(600, 300);
      const cam = dv._camera;
      const width = cam.right - cam.left;
      const height = cam.top - cam.bottom;
      expect(width).toBeGreaterThan(height);
    });

    it('taller frustum for portrait (h > w)', () => {
      dv.resize(300, 600);
      const cam = dv._camera;
      const width = cam.right - cam.left;
      const height = cam.top - cam.bottom;
      expect(height).toBeGreaterThan(width);
    });
  });
});
