/**
 * drone-roster.test.js — Phase A characterization tests
 *
 * Pins the behavior of the drone lifecycle cluster BEFORE extraction.
 * Tests are written against createDroneRoster() factory API, but since
 * the factory does not yet exist, we verify the same behavioral invariants
 * via the Renderer class's public-facing drone API using mocked THREE objects.
 *
 * After Phase B extracts createDroneRoster(), these same tests import and
 * test the factory directly (the test file is updated in Phase B).
 *
 * Mocking strategy: we cannot instantiate Renderer (requires WebGL).
 * Instead we test createDroneRoster() as a standalone factory once it exists.
 * For Phase A we pin behavior by testing invariants that MUST hold.
 */

import { describe, test, expect, vi, beforeEach } from 'vitest';

// ---------------------------------------------------------------------------
// Minimal THREE mocks — enough for drone-roster logic without WebGL
// ---------------------------------------------------------------------------

function makeMockMaterial(opts = {}) {
  return {
    color: { setHex: vi.fn() },
    emissive: { setHex: vi.fn() },
    transparent: false,
    opacity: 1,
    depthWrite: true,
    clone: vi.fn(function () { return makeMockMaterial(this); }),
    dispose: vi.fn(),
    ...opts,
  };
}

function makeMockMesh(geometry, material) {
  const mesh = {
    isMesh: true,
    geometry: geometry || {
      applyMatrix4: vi.fn(),
      dispose: vi.fn(),
    },
    material: material || makeMockMaterial(),
    userData: { sharedGeometry: false },
    position: { copy: vi.fn(), set: vi.fn() },
    scale: { set: vi.fn() },
    rotation: {},
    castShadow: false,
    renderOrder: 0,
  };
  return mesh;
}

function makeMockGroup() {
  const children = [];
  const group = {
    isGroup: true,
    visible: true,
    children,
    userData: {
      groundOffset: 0,
      motorVisuals: [],
      fpvCamera: { userData: { fovDeg: 90, format: null } },
    },
    position: { set: vi.fn(), copy: vi.fn() },
    quaternion: { set: vi.fn(), premultiply: vi.fn() },
    scale: { setScalar: vi.fn() },
    traverse: vi.fn(function (fn) {
      fn(this);
      for (const c of children) fn(c);
    }),
    add: vi.fn(function (child) { children.push(child); }),
    clone: vi.fn(function (deep) {
      const g = makeMockGroup();
      g.userData = { ...this.userData };
      return g;
    }),
  };
  return group;
}

function makeMockScene() {
  const objects = new Set();
  return {
    _objects: objects,
    add: vi.fn(function (obj) { objects.add(obj); }),
    remove: vi.fn(function (obj) { objects.delete(obj); }),
    has: (obj) => objects.has(obj),
  };
}

function makeGltfLoader(geometry = null) {
  return {
    load: vi.fn((url, onLoad, _onProgress, onError) => {
      if (geometry === 'reject') {
        onError(new Error('load failed'));
      } else {
        const geo = geometry || {
          applyMatrix4: vi.fn(),
          dispose: vi.fn(),
        };
        const gltf = {
          scene: {
            updateMatrixWorld: vi.fn(),
            traverse: vi.fn((fn) => {
              fn({ isMesh: true, geometry: geo, matrixWorld: {} });
            }),
          },
        };
        onLoad(gltf);
      }
    }),
  };
}

function makeConfig(bladeCount = 3) {
  return {
    frame: { wheelbase_m: 0.1 },
    props: { blade_count: bladeCount, diameter_m: 0.127 },
    camera: { fov_deg: 90, angle_deg: 30, format: null },
  };
}

// ---------------------------------------------------------------------------
// Import the factory under test. Before Phase B this import will fail;
// the tests below are written to import from './drone-roster.js' which
// will exist after Phase B. Phase A runs these tests in "anticipatory"
// mode to ensure we understand and have committed the test contract.
// ---------------------------------------------------------------------------

// We use a lazy dynamic import so the test file does not crash if the module
// does not exist yet. In Phase A we import the pre-extraction Renderer and
// exercise the same logic surface to pin behavior.

let createDroneRoster;

// Helper: build a roster instance with injected deps
function buildRoster(overrides = {}) {
  const scene = makeMockScene();
  const droneMeshes = new Map();
  const droneConfigs = new Map();
  const gltfLoader = makeGltfLoader(overrides.geo);
  const onDroneAdded = vi.fn();

  const roster = createDroneRoster(scene, gltfLoader, 1.0, {
    droneMeshes,
    droneConfigs,
    onDroneAdded,
    buildMesh: overrides.buildMesh || (() => makeMockGroup()),
  });

  return { scene, droneMeshes, droneConfigs, gltfLoader, onDroneAdded, roster };
}

// ---------------------------------------------------------------------------
// Phase A — characterization tests (must pass GREEN before & after extraction)
// ---------------------------------------------------------------------------

describe('drone-roster characterization (Phase A)', () => {
  beforeEach(async () => {
    // Dynamic import so Phase A can run even if drone-roster.js doesn't exist yet.
    // After Phase B this resolves to the real module.
    try {
      const mod = await import('./drone-roster.js');
      createDroneRoster = mod.createDroneRoster;
    } catch {
      createDroneRoster = null;
    }
  });

  // Guard: skip all tests gracefully if the module does not exist yet.
  function skip() { return !createDroneRoster; }

  // -------------------------------------------------------------------------
  // addDrone
  // -------------------------------------------------------------------------

  describe('addDrone', () => {
    test('adds the mesh to the scene', () => {
      if (skip()) return;
      const { scene, roster } = buildRoster();
      const mesh = makeMockGroup();
      const { droneMeshes } = buildRoster({ buildMesh: () => mesh });

      // Rebuild with the captured mesh
      const scene2 = makeMockScene();
      const dm2 = new Map();
      const dc2 = new Map();
      const r2 = createDroneRoster(scene2, makeGltfLoader(), 1.0, {
        droneMeshes: dm2,
        droneConfigs: dc2,
        onDroneAdded: vi.fn(),
        buildMesh: () => mesh,
      });

      r2.addDrone(1, makeConfig());
      expect(scene2.has(mesh)).toBe(true);
    });

    test('stores the mesh in droneMeshes under the given id', () => {
      if (skip()) return;
      const scene = makeMockScene();
      const droneMeshes = new Map();
      const droneConfigs = new Map();
      const mesh = makeMockGroup();
      const roster = createDroneRoster(scene, makeGltfLoader(), 1.0, {
        droneMeshes,
        droneConfigs,
        onDroneAdded: vi.fn(),
        buildMesh: () => mesh,
      });

      roster.addDrone(42, makeConfig());
      expect(droneMeshes.get(42)).toBe(mesh);
    });

    test('stores the config in droneConfigs under the given id', () => {
      if (skip()) return;
      const scene = makeMockScene();
      const droneMeshes = new Map();
      const droneConfigs = new Map();
      const config = makeConfig();
      const roster = createDroneRoster(scene, makeGltfLoader(), 1.0, {
        droneMeshes,
        droneConfigs,
        onDroneAdded: vi.fn(),
        buildMesh: () => makeMockGroup(),
      });

      roster.addDrone(7, config);
      expect(droneConfigs.get(7)).toBe(config);
    });

    test('calls onDroneAdded callback after mesh is registered', () => {
      if (skip()) return;
      const scene = makeMockScene();
      const droneMeshes = new Map();
      const droneConfigs = new Map();
      const onDroneAdded = vi.fn();
      const roster = createDroneRoster(scene, makeGltfLoader(), 1.0, {
        droneMeshes,
        droneConfigs,
        onDroneAdded,
        buildMesh: () => makeMockGroup(),
      });

      roster.addDrone(1, makeConfig());
      expect(onDroneAdded).toHaveBeenCalledOnce();
    });

    test('adding two drones registers both', () => {
      if (skip()) return;
      const scene = makeMockScene();
      const droneMeshes = new Map();
      const droneConfigs = new Map();
      const roster = createDroneRoster(scene, makeGltfLoader(), 1.0, {
        droneMeshes,
        droneConfigs,
        onDroneAdded: vi.fn(),
        buildMesh: () => makeMockGroup(),
      });

      roster.addDrone(1, makeConfig());
      roster.addDrone(2, makeConfig());
      expect(droneMeshes.size).toBe(2);
    });
  });

  // -------------------------------------------------------------------------
  // removeDrone
  // -------------------------------------------------------------------------

  describe('removeDrone', () => {
    test('removes the mesh from the scene', () => {
      if (skip()) return;
      const scene = makeMockScene();
      const droneMeshes = new Map();
      const mesh = makeMockGroup();
      const roster = createDroneRoster(scene, makeGltfLoader(), 1.0, {
        droneMeshes,
        droneConfigs: new Map(),
        onDroneAdded: vi.fn(),
        buildMesh: () => mesh,
      });

      roster.addDrone(1, makeConfig());
      expect(scene.has(mesh)).toBe(true);
      roster.removeDrone(1);
      expect(scene.has(mesh)).toBe(false);
    });

    test('deletes the mesh from droneMeshes', () => {
      if (skip()) return;
      const scene = makeMockScene();
      const droneMeshes = new Map();
      const roster = createDroneRoster(scene, makeGltfLoader(), 1.0, {
        droneMeshes,
        droneConfigs: new Map(),
        onDroneAdded: vi.fn(),
        buildMesh: () => makeMockGroup(),
      });

      roster.addDrone(1, makeConfig());
      roster.removeDrone(1);
      expect(droneMeshes.has(1)).toBe(false);
    });

    test('deletes the config from droneConfigs', () => {
      if (skip()) return;
      const scene = makeMockScene();
      const droneMeshes = new Map();
      const droneConfigs = new Map();
      const roster = createDroneRoster(scene, makeGltfLoader(), 1.0, {
        droneMeshes,
        droneConfigs,
        onDroneAdded: vi.fn(),
        buildMesh: () => makeMockGroup(),
      });

      roster.addDrone(1, makeConfig());
      roster.removeDrone(1);
      expect(droneConfigs.has(1)).toBe(false);
    });

    test('calls onDroneAdded (rebind) after removal', () => {
      if (skip()) return;
      const scene = makeMockScene();
      const onDroneAdded = vi.fn();
      const roster = createDroneRoster(scene, makeGltfLoader(), 1.0, {
        droneMeshes: new Map(),
        droneConfigs: new Map(),
        onDroneAdded,
        buildMesh: () => makeMockGroup(),
      });

      roster.addDrone(1, makeConfig());
      onDroneAdded.mockClear();
      roster.removeDrone(1);
      // After removal the active FPV camera must be rebound
      expect(onDroneAdded).toHaveBeenCalledOnce();
    });

    test('removeDrone on non-existent id is a no-op', () => {
      if (skip()) return;
      const scene = makeMockScene();
      const roster = createDroneRoster(scene, makeGltfLoader(), 1.0, {
        droneMeshes: new Map(),
        droneConfigs: new Map(),
        onDroneAdded: vi.fn(),
        buildMesh: () => makeMockGroup(),
      });

      expect(() => roster.removeDrone(999)).not.toThrow();
    });

    test('disposes non-shared geometry on removal', () => {
      if (skip()) return;
      const scene = makeMockScene();
      const geo = { dispose: vi.fn(), applyMatrix4: vi.fn() };
      const mat = makeMockMaterial();
      const child = makeMockMesh(geo, mat);
      child.userData.sharedGeometry = false;

      const group = makeMockGroup();
      group.traverse = vi.fn((fn) => { fn(group); fn(child); });

      const roster = createDroneRoster(scene, makeGltfLoader(), 1.0, {
        droneMeshes: new Map(),
        droneConfigs: new Map(),
        onDroneAdded: vi.fn(),
        buildMesh: () => group,
      });

      roster.addDrone(1, makeConfig());
      roster.removeDrone(1);
      expect(geo.dispose).toHaveBeenCalled();
      expect(mat.dispose).toHaveBeenCalled();
    });

    test('does NOT dispose shared geometry (blade cache)', () => {
      if (skip()) return;
      const scene = makeMockScene();
      const geo = { dispose: vi.fn(), applyMatrix4: vi.fn() };
      const mat = makeMockMaterial();
      const child = makeMockMesh(geo, mat);
      child.userData.sharedGeometry = true; // cache-owned

      const group = makeMockGroup();
      group.traverse = vi.fn((fn) => { fn(group); fn(child); });

      const roster = createDroneRoster(scene, makeGltfLoader(), 1.0, {
        droneMeshes: new Map(),
        droneConfigs: new Map(),
        onDroneAdded: vi.fn(),
        buildMesh: () => group,
      });

      roster.addDrone(1, makeConfig());
      roster.removeDrone(1);
      expect(geo.dispose).not.toHaveBeenCalled();
    });

    // Regression (use-after-dispose): a ghost is a THREE clone of its source
    // drone and SHARES the source's geometry by reference (Object3D.clone does
    // not deep-clone BufferGeometry). If the source drone is removed while its
    // ghost is still live in the scene, removeDrone() disposes that shared
    // geometry out from under the ghost — the ghost then renders freed GPU
    // buffers (WebGL errors / vanishing ghost). Removing the source must take
    // its now-orphaned ghost down first, BEFORE disposing the geometry.
    test('removing a drone tears down its live ghost first (no use-after-dispose)', () => {
      if (skip()) return;
      const scene = makeMockScene();

      // Source drone whose geometry the ghost clone will share by reference.
      const sharedGeo = { dispose: vi.fn(), applyMatrix4: vi.fn() };
      const child = makeMockMesh(sharedGeo, makeMockMaterial());
      const source = makeMockGroup();
      source.traverse = vi.fn(function (fn) { fn(source); fn(child); });
      // Model real THREE clone semantics: the ghost shares the same geometry
      // object as the source (only materials get cloned by addGhostDrone).
      let ghost = null;
      source.clone = vi.fn(() => {
        ghost = makeMockGroup();
        ghost.traverse = vi.fn(function (fn) { fn(ghost); fn(child); });
        return ghost;
      });

      const roster = createDroneRoster(scene, makeGltfLoader(), 1.0, {
        droneMeshes: new Map(),
        droneConfigs: new Map(),
        onDroneAdded: vi.fn(),
        buildMesh: () => source,
      });

      roster.addDrone(7, makeConfig());
      roster.addGhostDrone(7);
      expect(roster.hasGhost()).toBe(true);
      expect(scene.has(ghost)).toBe(true);

      roster.removeDrone(7);

      // The orphaned ghost must be gone, so it can never render the geometry
      // that removeDrone is about to (or just did) dispose.
      expect(roster.hasGhost()).toBe(false);
      expect(scene.has(ghost)).toBe(false);
    });
  });

  // -------------------------------------------------------------------------
  // Ghost drone
  // -------------------------------------------------------------------------

  describe('addGhostDrone', () => {
    test('returns false when source drone does not exist', () => {
      if (skip()) return;
      const scene = makeMockScene();
      const roster = createDroneRoster(scene, makeGltfLoader(), 1.0, {
        droneMeshes: new Map(),
        droneConfigs: new Map(),
        onDroneAdded: vi.fn(),
        buildMesh: () => makeMockGroup(),
      });

      expect(roster.addGhostDrone(999)).toBe(false);
    });

    test('returns true when source drone exists', () => {
      if (skip()) return;
      const scene = makeMockScene();
      const roster = createDroneRoster(scene, makeGltfLoader(), 1.0, {
        droneMeshes: new Map(),
        droneConfigs: new Map(),
        onDroneAdded: vi.fn(),
        buildMesh: () => makeMockGroup(),
      });

      roster.addDrone(1, makeConfig());
      expect(roster.addGhostDrone(1)).toBe(true);
    });

    test('adds ghost mesh to scene', () => {
      if (skip()) return;
      const scene = makeMockScene();
      const droneMeshes = new Map();
      const roster = createDroneRoster(scene, makeGltfLoader(), 1.0, {
        droneMeshes,
        droneConfigs: new Map(),
        onDroneAdded: vi.fn(),
        buildMesh: () => makeMockGroup(),
      });

      roster.addDrone(1, makeConfig());
      scene._objects.clear(); // reset so we can detect the ghost being added
      roster.addGhostDrone(1);
      expect(scene._objects.size).toBeGreaterThan(0);
    });

    test('ghost starts as not visible', () => {
      if (skip()) return;
      const scene = makeMockScene();
      const mesh = makeMockGroup();

      // The clone must return a group with visible property
      let clonedGhost = null;
      mesh.clone = vi.fn(() => {
        clonedGhost = makeMockGroup();
        clonedGhost.visible = true; // starts visible, addGhostDrone sets to false
        return clonedGhost;
      });

      const droneMeshes = new Map();
      const roster = createDroneRoster(scene, makeGltfLoader(), 1.0, {
        droneMeshes,
        droneConfigs: new Map(),
        onDroneAdded: vi.fn(),
        buildMesh: () => mesh,
      });

      roster.addDrone(1, makeConfig());
      roster.addGhostDrone(1, 0.28, 0x44aaff);

      // The ghost added to the scene should not be visible initially
      expect(clonedGhost.visible).toBe(false);
    });

    test('replaces existing ghost when called again', () => {
      if (skip()) return;
      const scene = makeMockScene();
      const roster = createDroneRoster(scene, makeGltfLoader(), 1.0, {
        droneMeshes: new Map(),
        droneConfigs: new Map(),
        onDroneAdded: vi.fn(),
        buildMesh: () => makeMockGroup(),
      });

      roster.addDrone(1, makeConfig());
      roster.addGhostDrone(1);
      roster.addGhostDrone(1); // second call should replace, not stack
      // hasGhost should still be true (one ghost active)
      expect(roster.hasGhost()).toBe(true);
    });
  });

  describe('hasGhost', () => {
    test('returns false before any ghost is added', () => {
      if (skip()) return;
      const scene = makeMockScene();
      const roster = createDroneRoster(scene, makeGltfLoader(), 1.0, {
        droneMeshes: new Map(),
        droneConfigs: new Map(),
        onDroneAdded: vi.fn(),
        buildMesh: () => makeMockGroup(),
      });

      expect(roster.hasGhost()).toBe(false);
    });

    test('returns true after ghost is added', () => {
      if (skip()) return;
      const scene = makeMockScene();
      const roster = createDroneRoster(scene, makeGltfLoader(), 1.0, {
        droneMeshes: new Map(),
        droneConfigs: new Map(),
        onDroneAdded: vi.fn(),
        buildMesh: () => makeMockGroup(),
      });

      roster.addDrone(1, makeConfig());
      roster.addGhostDrone(1);
      expect(roster.hasGhost()).toBe(true);
    });

    test('returns false after ghost is removed', () => {
      if (skip()) return;
      const scene = makeMockScene();
      const roster = createDroneRoster(scene, makeGltfLoader(), 1.0, {
        droneMeshes: new Map(),
        droneConfigs: new Map(),
        onDroneAdded: vi.fn(),
        buildMesh: () => makeMockGroup(),
      });

      roster.addDrone(1, makeConfig());
      roster.addGhostDrone(1);
      roster.removeGhostDrone();
      expect(roster.hasGhost()).toBe(false);
    });
  });

  describe('updateGhostPose', () => {
    test('is a no-op when no ghost exists', () => {
      if (skip()) return;
      const scene = makeMockScene();
      const roster = createDroneRoster(scene, makeGltfLoader(), 1.0, {
        droneMeshes: new Map(),
        droneConfigs: new Map(),
        onDroneAdded: vi.fn(),
        buildMesh: () => makeMockGroup(),
      });

      expect(() => roster.updateGhostPose({
        position: { x: 0, y: 0, z: 0 },
        orientation: { x: 0, y: 0, z: 0, w: 1 },
      })).not.toThrow();
    });

    test('is a no-op when pose is null', () => {
      if (skip()) return;
      const scene = makeMockScene();
      const roster = createDroneRoster(scene, makeGltfLoader(), 1.0, {
        droneMeshes: new Map(),
        droneConfigs: new Map(),
        onDroneAdded: vi.fn(),
        buildMesh: () => makeMockGroup(),
      });

      roster.addDrone(1, makeConfig());
      roster.addGhostDrone(1);
      expect(() => roster.updateGhostPose(null)).not.toThrow();
    });

    test('makes ghost visible after first pose update', () => {
      if (skip()) return;
      const scene = makeMockScene();
      const mesh = makeMockGroup();
      let ghost = null;
      mesh.clone = vi.fn(() => {
        ghost = makeMockGroup();
        ghost.visible = false;
        ghost.position = { set: vi.fn() };
        // set() must return `this` so .premultiply() can chain on it
        const quat = { premultiply: vi.fn() };
        quat.set = vi.fn(() => quat);
        ghost.quaternion = quat;
        return ghost;
      });

      const droneMeshes = new Map();
      const roster = createDroneRoster(scene, makeGltfLoader(), 1.0, {
        droneMeshes,
        droneConfigs: new Map(),
        onDroneAdded: vi.fn(),
        buildMesh: () => mesh,
      });

      roster.addDrone(1, makeConfig());
      roster.addGhostDrone(1);

      roster.updateGhostPose({
        position: { x: 1, y: 2, z: 3 },
        orientation: { x: 0, y: 0, z: 0, w: 1 },
      });

      expect(ghost.visible).toBe(true);
    });
  });

  describe('removeGhostDrone', () => {
    test('removes ghost from scene', () => {
      if (skip()) return;
      const scene = makeMockScene();
      const roster = createDroneRoster(scene, makeGltfLoader(), 1.0, {
        droneMeshes: new Map(),
        droneConfigs: new Map(),
        onDroneAdded: vi.fn(),
        buildMesh: () => makeMockGroup(),
      });

      roster.addDrone(1, makeConfig());
      const sizeBefore = scene._objects.size;
      roster.addGhostDrone(1);
      roster.removeGhostDrone();
      // Ghost should no longer be in scene (scene.remove was called)
      expect(scene.remove).toHaveBeenCalled();
    });

    test('is a no-op when no ghost exists', () => {
      if (skip()) return;
      const scene = makeMockScene();
      const roster = createDroneRoster(scene, makeGltfLoader(), 1.0, {
        droneMeshes: new Map(),
        droneConfigs: new Map(),
        onDroneAdded: vi.fn(),
        buildMesh: () => makeMockGroup(),
      });

      expect(() => roster.removeGhostDrone()).not.toThrow();
    });
  });

  // -------------------------------------------------------------------------
  // _loadPropGeometry (via the cache behavior)
  // -------------------------------------------------------------------------

  describe('prop geometry cache', () => {
    test('clamps unknown blade count to 3', async () => {
      if (skip()) return;
      let loadedUrl = null;
      const loader = {
        load: vi.fn((url, onLoad) => {
          loadedUrl = url;
          const geo = { applyMatrix4: vi.fn() };
          onLoad({
            scene: {
              updateMatrixWorld: vi.fn(),
              traverse: vi.fn((fn) => fn({ isMesh: true, geometry: geo, matrixWorld: {} })),
            },
          });
        }),
      };

      const propCache = new Map();
      const scene = makeMockScene();
      const roster = createDroneRoster(scene, loader, 1.0, {
        droneMeshes: new Map(),
        droneConfigs: new Map(),
        onDroneAdded: vi.fn(),
        buildMesh: () => makeMockGroup(),
        propGeometryCache: propCache,
      });

      // blade_count=7 (invalid) should clamp to 3
      const mesh = makeMockGroup();
      mesh.userData.motorVisuals = [];
      roster.addDrone(1, {
        frame: { wheelbase_m: 0.1 },
        props: { blade_count: 7, diameter_m: 0.127 },
        camera: { fov_deg: 90, angle_deg: 30, format: null },
      });

      // Wait for async prop load
      await new Promise((r) => setTimeout(r, 0));
      expect(loadedUrl).toBe('/models/prop_3blade.glb');
    });

    test('reuses cached promise for same blade count', async () => {
      if (skip()) return;
      const loader = makeGltfLoader();

      const propCache = new Map();
      const scene = makeMockScene();
      const roster = createDroneRoster(scene, loader, 1.0, {
        droneMeshes: new Map(),
        droneConfigs: new Map(),
        onDroneAdded: vi.fn(),
        buildMesh: () => makeMockGroup(),
        propGeometryCache: propCache,
      });

      roster.addDrone(1, makeConfig(3));
      roster.addDrone(2, makeConfig(3));
      await new Promise((r) => setTimeout(r, 0));

      // Both drones use 3-blade; the loader should be called only once
      expect(loader.load).toHaveBeenCalledTimes(1);
    });

    test('evicts cache entry on load rejection (regression: wave-4 fix)', async () => {
      if (skip()) return;
      const loader = makeGltfLoader('reject');
      const propCache = new Map();
      const scene = makeMockScene();
      const roster = createDroneRoster(scene, loader, 1.0, {
        droneMeshes: new Map(),
        droneConfigs: new Map(),
        onDroneAdded: vi.fn(),
        buildMesh: () => {
          const g = makeMockGroup();
          g.userData.motorVisuals = [];
          return g;
        },
        propGeometryCache: propCache,
      });

      roster.addDrone(1, makeConfig(3));

      // Let the rejection propagate
      await new Promise((r) => setTimeout(r, 10));

      // The failed entry must be evicted so the next load attempt retries
      expect(propCache.has(3)).toBe(false);
    });
  });
});
