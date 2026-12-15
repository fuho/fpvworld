import { describe, test, expect } from 'vitest';
import * as THREE from 'three';
import { physicsVecToThree, physicsQuatToThree, brightenColor, Renderer, gateChevronFromNdc } from './renderer.js';

// ---------------------------------------------------------------------------
// setRenderQuality — shadow-map lifecycle. Renderer needs WebGL so we can't
// construct it under vitest; instead we call the prototype method against a
// hand-crafted `this` carrying only the fields the method touches.
// ---------------------------------------------------------------------------
describe('Renderer.setRenderQuality shadow lifecycle', () => {
  function makeShadow(size) {
    return {
      mapSize: { width: size, height: size },
      map: { dispose: () => {}, _disposed: false },
    };
  }
  function makeCtx() {
    return {
      renderer: {
        setPixelRatio: () => {},
        shadowMap: { enabled: true },
        toneMappingExposure: 1,
      },
      sunLight: { shadow: makeShadow(4096) },
      wideSunLight: { shadow: makeShadow(2048) },
      exposure: 1,
      postFx: { setOptions: () => {} },
    };
  }

  test('disabling shadows frees the live shadow-map textures (no GPU leak)', () => {
    const ctx = makeCtx();
    let nearDisposed = false;
    let wideDisposed = false;
    ctx.sunLight.shadow.map.dispose = () => { nearDisposed = true; };
    ctx.wideSunLight.shadow.map.dispose = () => { wideDisposed = true; };

    Renderer.prototype.setRenderQuality.call(ctx, { shadows: 0 });

    expect(ctx.renderer.shadowMap.enabled).toBe(false);
    // The previously-allocated shadow maps must be disposed and dropped, not
    // left dangling on the GPU while shadows are turned off.
    expect(nearDisposed).toBe(true);
    expect(wideDisposed).toBe(true);
    expect(ctx.sunLight.shadow.map).toBeNull();
    expect(ctx.wideSunLight.shadow.map).toBeNull();
  });

  test('disabling shadows with no existing maps does not throw', () => {
    const ctx = makeCtx();
    ctx.sunLight.shadow.map = null;
    ctx.wideSunLight.shadow.map = null;
    expect(() => Renderer.prototype.setRenderQuality.call(ctx, { shadows: 0 })).not.toThrow();
    expect(ctx.renderer.shadowMap.enabled).toBe(false);
  });

  test('re-enabling shadows still rebuilds the maps at the new size', () => {
    const ctx = makeCtx();
    Renderer.prototype.setRenderQuality.call(ctx, { shadows: 1024 });
    expect(ctx.renderer.shadowMap.enabled).toBe(true);
    expect(ctx.sunLight.shadow.mapSize.width).toBe(1024);
    expect(ctx.sunLight.shadow.map).toBeNull();   // nulled to force rebuild
    expect(ctx.wideSunLight.shadow.mapSize.width).toBe(512); // max(512, 1024>>1)
  });
});

// The physics frame is x = right/east, y = forward/north, z = up.
// The three.js frame is x = right/east, y = up, z = toward the default camera (south).
// physicsVecToThree maps physics (x, y, z) -> three (x, z, -y), i.e. a -90deg
// rotation about the X axis. physicsQuatToThree applies the same change of basis
// to orientations. These tests pin those conventions with computed expectations.

describe('physicsVecToThree', () => {
  test('physics up (+z) maps to three up (+y)', () => {
    const out = physicsVecToThree({ x: 0, y: 0, z: 1 }, new THREE.Vector3());
    expect(out.x).toBeCloseTo(0, 12);
    expect(out.y).toBeCloseTo(1, 12);
    expect(out.z).toBeCloseTo(0, 12);
  });

  test('physics forward/north (+y) maps to three -z (toward south)', () => {
    const out = physicsVecToThree({ x: 0, y: 1, z: 0 }, new THREE.Vector3());
    expect(out.x).toBeCloseTo(0, 12);
    expect(out.y).toBeCloseTo(0, 12);
    expect(out.z).toBeCloseTo(-1, 12);
  });

  test('physics east (+x) is unchanged in three (+x)', () => {
    const out = physicsVecToThree({ x: 1, y: 0, z: 0 }, new THREE.Vector3());
    expect(out.x).toBeCloseTo(1, 12);
    expect(out.y).toBeCloseTo(0, 12);
    expect(out.z).toBeCloseTo(0, 12);
  });

  test('arbitrary vector follows (x, z, -y) and preserves length', () => {
    const v = { x: 2, y: -3, z: 5 };
    const out = physicsVecToThree(v, new THREE.Vector3());
    expect(out.x).toBe(2);
    expect(out.y).toBe(5);
    expect(out.z).toBe(3);
    expect(out.length()).toBeCloseTo(Math.hypot(2, 3, 5), 12);
  });

  test('writes into and returns the provided target', () => {
    const target = new THREE.Vector3();
    const out = physicsVecToThree({ x: 1, y: 2, z: 3 }, target);
    expect(out).toBe(target);
  });
});

describe('physicsQuatToThree', () => {
  test('identity physics orientation yields the change-of-basis rotation', () => {
    // Premultiplying identity by the -90deg-about-X basis quaternion leaves only
    // the basis rotation; cross-check by rotating physics-up through it and
    // confirming it lands on three-up, exactly as physicsVecToThree maps it.
    const q = physicsQuatToThree({ x: 0, y: 0, z: 0, w: 1 }, new THREE.Quaternion());
    const up = new THREE.Vector3(0, 0, 1).applyQuaternion(q);
    expect(up.x).toBeCloseTo(0, 12);
    expect(up.y).toBeCloseTo(1, 12);
    expect(up.z).toBeCloseTo(0, 12);
  });

  test('orientation convention agrees with the vector convention for identity', () => {
    // For an unrotated body, applying the rendered orientation to any axis must
    // match running that axis through physicsVecToThree directly.
    const q = physicsQuatToThree({ x: 0, y: 0, z: 0, w: 1 }, new THREE.Quaternion());
    for (const axis of [
      { x: 1, y: 0, z: 0 },
      { x: 0, y: 1, z: 0 },
      { x: 0, y: 0, z: 1 },
    ]) {
      const viaQuat = new THREE.Vector3(axis.x, axis.y, axis.z).applyQuaternion(q);
      const viaVec = physicsVecToThree(axis, new THREE.Vector3());
      expect(viaQuat.x).toBeCloseTo(viaVec.x, 12);
      expect(viaQuat.y).toBeCloseTo(viaVec.y, 12);
      expect(viaQuat.z).toBeCloseTo(viaVec.z, 12);
    }
  });

  test('produces a unit quaternion for unit physics input', () => {
    const q = physicsQuatToThree({ x: 0, y: 0, z: 0, w: 1 }, new THREE.Quaternion());
    expect(q.length()).toBeCloseTo(1, 12);
  });

  test('writes into and returns the provided target', () => {
    const target = new THREE.Quaternion();
    const out = physicsQuatToThree({ x: 0, y: 0, z: 0, w: 1 }, target);
    expect(out).toBe(target);
  });
});

describe('brightenColor', () => {
  test('t=0 leaves the color unchanged', () => {
    expect(brightenColor(0x336699, 0)).toBe(0x336699);
  });

  test('t=1 drives any color to white', () => {
    expect(brightenColor(0x000000, 1)).toBe(0xffffff);
    expect(brightenColor(0x123456, 1)).toBe(0xffffff);
  });

  test('halfway lerps each channel toward 255 with rounding', () => {
    // r=0x33=51 -> round(51 + (255-51)*0.5) = round(153) = 153 = 0x99
    // g=0x66=102 -> round(102 + 153*0.5) = round(178.5) = 179 = 0xb3
    // b=0x99=153 -> round(153 + 102*0.5) = round(204) = 204 = 0xcc
    expect(brightenColor(0x336699, 0.5)).toBe((153 << 16) | (179 << 8) | 204);
  });
});

describe('_loadPropGeometry cache eviction', () => {
  // We test the method by binding it to a minimal fake context rather than
  // instantiating the full Renderer class (which requires WebGL + canvas).
  // Import the Renderer class constructor only — we extract the prototype method
  // and call it with a hand-crafted `this` that has only the two dependencies
  // the method touches: _propGeometryCache and _gltfLoader.

  function makeCtx(loadImpl) {
    return {
      _propGeometryCache: new Map(),
      _gltfLoader: { load: loadImpl },
    };
  }

  test('failed load is evicted so the next call retries', async () => {
    // Import the method directly from the module under test.
    const { _loadPropGeometry } = await import('./renderer.js').then(m => {
      // The function is on Renderer.prototype — but since we can't construct
      // Renderer in jsdom, we grab it via a dynamic property lookup.
      // If it's not exported, we skip gracefully.
      if (!m.Renderer) return {};
      return { _loadPropGeometry: m.Renderer.prototype._loadPropGeometry };
    });

    if (!_loadPropGeometry) {
      // Renderer class not exported for direct testing; document and skip.
      // To enable: export Renderer from renderer.js (or export the method separately).
      console.warn('_loadPropGeometry test skipped: Renderer class not exported from renderer.js');
      return;
    }

    let callCount = 0;
    const ctx = makeCtx((_url, onLoad, _onProgress, onError) => {
      callCount++;
      if (callCount === 1) {
        // First call: simulate load error
        setTimeout(() => onError(new Error('network error')), 0);
      } else {
        // Second call: simulate successful load with a fake mesh geometry
        const fakeGeo = { isBufferGeometry: true, applyMatrix4: () => {} };
        const fakeMesh = { isMesh: true, matrixWorld: {}, geometry: fakeGeo };
        const fakeScene = {
          updateMatrixWorld: () => {},
          traverse: (fn) => fn(fakeMesh),
        };
        setTimeout(() => onLoad({ scene: fakeScene }), 0);
      }
    });

    // First call — should reject and evict
    await expect(_loadPropGeometry.call(ctx, 3)).rejects.toThrow();

    // Allow the .catch eviction handler to run
    await new Promise(r => setTimeout(r, 10));

    // Cache should now be empty (evicted)
    expect(ctx._propGeometryCache.size).toBe(0);

    // Second call — should trigger a fresh load and resolve
    const geo = await _loadPropGeometry.call(ctx, 3);
    expect(geo).toBeDefined();
    expect(callCount).toBe(2);
  });
});

// ---------------------------------------------------------------------------
// gateChevronFromNdc — off-screen next-gate direction chevron geometry (P1).
// The HUD parks a chevron on the viewport edge pointing toward the next gate
// when it's off-screen. These assert the REAL contract: on-screen detection,
// the behind-camera bearing flip, screen-frame y-down convention, and that the
// clamped edge point stays inside the inset viewport rectangle.
// ---------------------------------------------------------------------------
describe('gateChevronFromNdc', () => {
  // import lazily to keep the THREE-free pure helper test self-contained
  test('a centered point in front of the camera is on-screen', () => {
    const r = gateChevronFromNdc(0, 0, false);
    expect(r.onScreen).toBe(true);
  });

  test('a point at NDC (0.5,0.5) in front is on-screen', () => {
    expect(gateChevronFromNdc(0.5, 0.5, false).onScreen).toBe(true);
  });

  test('a point with |NDC| > 1 is off-screen', () => {
    expect(gateChevronFromNdc(1.4, 0.2, false).onScreen).toBe(false);
  });

  test('a point BEHIND the camera is always off-screen even with small NDC', () => {
    expect(gateChevronFromNdc(0.1, 0.1, true).onScreen).toBe(false);
  });

  test('NDC +y (up) maps to a chevron pointing UP (screen y-down → negative angle)', () => {
    // gate directly above: ndcY = +1 → screen dy = -1 → angle ~ -pi/2 (up).
    const r = gateChevronFromNdc(0, 1.5, false);
    expect(r.angleRad).toBeCloseTo(-Math.PI / 2, 5);
  });

  test('a gate off to the right points right (angle ~ 0)', () => {
    const r = gateChevronFromNdc(2.0, 0, false);
    expect(r.angleRad).toBeCloseTo(0, 5);
  });

  test('behind-camera flips the bearing 180 degrees', () => {
    // Projected at +x, but behind → true bearing is -x (angle ~ pi).
    const r = gateChevronFromNdc(0.5, 0, true);
    expect(Math.abs(r.angleRad)).toBeCloseTo(Math.PI, 5);
  });

  test('edge point is clamped inside the inset viewport (0.06 default inset)', () => {
    const r = gateChevronFromNdc(5.0, 0.3, false);
    expect(r.edgeX).toBeGreaterThanOrEqual(0.06 - 1e-6);
    expect(r.edgeX).toBeLessThanOrEqual(0.94 + 1e-6);
    expect(r.edgeY).toBeGreaterThanOrEqual(0.06 - 1e-6);
    expect(r.edgeY).toBeLessThanOrEqual(0.94 + 1e-6);
  });

  test('a far-right gate clamps to the right inset edge (edgeX ~ 0.94)', () => {
    const r = gateChevronFromNdc(10.0, 0, false);
    expect(r.edgeX).toBeCloseTo(0.94, 5);
    expect(r.edgeY).toBeCloseTo(0.5, 5);
  });
});

// ---------------------------------------------------------------------------
// Renderer.projectGateToScreen — projects a PHYSICS-frame gate center onto the
// active camera. Called against a hand-built `this` (no WebGL) carrying a real
// THREE.PerspectiveCamera + the _tmpProj scratch the method uses.
// ---------------------------------------------------------------------------
describe('Renderer.projectGateToScreen', () => {
  function makeCtx(cam) {
    return { activeCamera: cam, _tmpProj: new THREE.Vector3() };
  }
  function camLookingDown(negZ = true) {
    // Camera at origin looking down -Z in THREE space (default forward).
    const cam = new THREE.PerspectiveCamera(60, 16 / 9, 0.01, 1200);
    cam.position.set(0, 0, 0);
    cam.lookAt(0, 0, negZ ? -1 : 1);
    cam.updateMatrixWorld(true);
    return cam;
  }

  test('returns null when there is no active camera', () => {
    expect(Renderer.prototype.projectGateToScreen.call(makeCtx(null), [1, 2, 3])).toBe(null);
  });

  test('a gate straight ahead (physics +y north) is on-screen', () => {
    // physics (0,10,0) → three (0,0,-10): straight in front of a -Z camera.
    const cam = camLookingDown();
    const r = Renderer.prototype.projectGateToScreen.call(makeCtx(cam), [0, 10, 0]);
    expect(r).not.toBeNull();
    expect(r.onScreen).toBe(true);
  });

  test('a gate directly BEHIND the pilot (physics -y) is reported off-screen', () => {
    // physics (0,-10,0) → three (0,0,+10): behind a -Z-looking camera.
    const cam = camLookingDown();
    const r = Renderer.prototype.projectGateToScreen.call(makeCtx(cam), [0, -10, 0]);
    expect(r.onScreen).toBe(false);
  });
});
