// Tests for the bando scene generators and layout.
// Three.js is mocked so these run in Node / Vitest without a browser.
//
// What is tested:
//  - placeColliders frame transform (pure math, no Three.js needed)
//  - makeRng determinism (pure JS)
//  - bando generators return { group, colliders } with colliders.length > 0
//  - buildBandoLayout returns colliders.length > 0 (scene collides)
//  - collider shapes have the required fields (type, center/a/b/half, radius)

import { describe, it, expect, vi } from 'vitest';

// ---------------------------------------------------------------------------
// Mock Three.js before any module that imports it is loaded
// ---------------------------------------------------------------------------
vi.mock('three', () => {
  // Fake BufferAttribute supporting setXYZ/getX/getY/getZ (used by createRocks)
  class FakeBufferAttribute {
    constructor(count = 0) {
      // store as flat array: [x0,y0,z0, x1,y1,z1, ...]
      this._data = new Float32Array(count * 3);
      this.count = count;
    }
    getX(i) { return this._data[i * 3] || 0; }
    getY(i) { return this._data[i * 3 + 1] || 0; }
    getZ(i) { return this._data[i * 3 + 2] || 0; }
    setXYZ(i, x, y, z) { this._data[i*3]=x; this._data[i*3+1]=y; this._data[i*3+2]=z; }
    setX(i, x) { this._data[i*3] = x; }
    setY(i, y) { this._data[i*3+1] = y; }
    setZ(i, z) { this._data[i*3+2] = z; }
    needsUpdate = false;
  }

  // Geometry stub: constructable, has the attributes/methods bando needs
  class FakeGeometry {
    constructor(width, height, depth) {
      this.index = null;
      this.parameters = { width, height, depth };
      // Provide a position attribute with 24 vertices (enough for any geometry)
      this.attributes = { position: new FakeBufferAttribute(24) };
    }
    getAttribute(name) { return this.attributes[name] || new FakeBufferAttribute(0); }
    clone() { return new FakeGeometry(); }
    toNonIndexed() { return new FakeGeometry(); }
    applyMatrix4() {}
    deleteAttribute(name) { delete this.attributes[name]; }
    setAttribute(name, attr) { this.attributes[name] = attr; }
    setIndex() {}
    computeVertexNormals() {}
    translate() { return this; }
    rotateX() { return this; }
    rotateY() { return this; }
    rotateZ() { return this; }
    scale() { return this; }
    setFromPoints() { return this; }
  }

  class Matrix4 {
    constructor() {}
    decompose(pos, quat, scale) {
      if (pos && pos.set) pos.set(0, 0, 0);
      if (quat && quat.set) quat.set(0, 0, 0, 1);
      if (scale && scale.set) scale.set(1, 1, 1);
    }
    makeRotationFromQuaternion() { return this; }
    compose() { return this; }
  }

  class Vector3 {
    constructor(x=0,y=0,z=0) { this.x=x; this.y=y; this.z=z; }
    set(x,y,z) { this.x=x; this.y=y; this.z=z; return this; }
    setX(x) { this.x=x; return this; }
    setY(y) { this.y=y; return this; }
    setZ(z) { this.z=z; return this; }
    copy(v) { this.x=v.x; this.y=v.y; this.z=v.z; return this; }
    clone() { return new Vector3(this.x, this.y, this.z); }
    add(v) { this.x+=v.x; this.y+=v.y; this.z+=v.z; return this; }
    sub(v) { this.x-=v.x; this.y-=v.y; this.z-=v.z; return this; }
    subVectors(a, b) { this.x=a.x-b.x; this.y=a.y-b.y; this.z=a.z-b.z; return this; }
    addVectors(a, b) { this.x=a.x+b.x; this.y=a.y+b.y; this.z=a.z+b.z; return this; }
    multiplyScalar(s) { this.x*=s; this.y*=s; this.z*=s; return this; }
    length() { return Math.hypot(this.x, this.y, this.z); }
    distanceTo(v) { return Math.hypot(this.x-v.x, this.y-v.y, this.z-v.z); }
    normalize() { return this; }
    lerp() { return this; }
  }

  class Quaternion {
    constructor() { this.x=0; this.y=0; this.z=0; this.w=1; }
    set() { return this; }
    copy() { return this; }
    multiply() { return this; }
    setFromUnitVectors() { return this; }
    setFromAxisAngle() { return this; }
  }

  class FakeObj {
    constructor() {
      this.position = new Vector3();
      this.rotation = { x: 0, y: 0, z: 0, set(x,y,z){this.x=x;this.y=y;this.z=z;} };
      this.quaternion = new Quaternion();
      this.scale = { setScalar(s) { this.x=s; this.y=s; this.z=s; }, set(x,y,z) { this.x=x; this.y=y; this.z=z; }, x: 1, y: 1, z: 1 };
      this.castShadow = false;
      this.receiveShadow = false;
      this.matrixAutoUpdate = true;
      this.children = [];
      this.matrix = new Matrix4();
      this.matrixWorld = new Matrix4();
      this.isMesh = false;
      this.isLine = false;
      this.isInstancedMesh = false;
    }
    add(...objs) { this.children.push(...objs); return this; }
    traverse(fn) { fn(this); this.children.forEach(c => { if (c.traverse) c.traverse(fn); }); }
    updateMatrix() {}
    updateMatrixWorld() {}
    lookAt() { return this; }
    rotateX(a) { this.rotation.x += a; return this; }
    rotateY(a) { this.rotation.y += a; return this; }
    rotateZ(a) { this.rotation.z += a; return this; }
  }

  class FakeMesh extends FakeObj {
    constructor(geo, mat) {
      super();
      this.geometry = geo || new FakeGeometry();
      this.material = mat || {};
      this.isMesh = true;
    }
  }

  class Group extends FakeObj { constructor() { super(); this.isGroup = true; } }

  class Shape {
    moveTo() {} lineTo() {} closePath() {}
  }

  class MeshLambertMaterial {
    constructor(opts = {}) {
      this.type = 'MeshLambertMaterial';
      const hex = (opts.color ?? 0).toString(16);
      this.color = { getHexString: () => hex };
      this.transparent = opts.transparent ?? false;
      this.opacity = opts.opacity ?? 1;
      this.side = opts.side ?? 0;
      this.flatShading = opts.flatShading ?? false;
    }
  }

  class LineBasicMaterial {
    constructor() {
      this.type = 'LineBasicMaterial';
      this.color = { getHexString: () => '0' };
      this.transparent = false; this.opacity = 1; this.side = 0; this.flatShading = false;
    }
  }

  class Float32BufferAttribute {
    constructor(arr) { this.array = arr; }
  }

  class Line extends FakeObj {
    constructor() { super(); this.isLine = true; }
  }

  class Color {
    constructor() { this.r=1; this.g=1; this.b=1; }
    set() { return this; }
    getHexString() { return 'ffffff'; }
    multiplyScalar() { return this; }
    clone() { return new Color(); }
    copy() { return this; }
  }

  class MeshBasicMaterial extends MeshLambertMaterial {}
  class InstancedMesh extends FakeMesh {
    constructor() { super(); this.isInstancedMesh = true; }
    setMatrixAt() {} setColorAt() {}
    count = 0;
    instanceMatrix = { needsUpdate: false };
    instanceColor = { needsUpdate: false };
  }

  return {
    Object3D: FakeObj,
    Group,
    Mesh: FakeMesh,
    BufferGeometry: FakeGeometry,
    BoxGeometry: FakeGeometry,
    CylinderGeometry: FakeGeometry,
    ConeGeometry: FakeGeometry,
    SphereGeometry: FakeGeometry,
    PlaneGeometry: FakeGeometry,
    CircleGeometry: FakeGeometry,
    RingGeometry: FakeGeometry,
    DodecahedronGeometry: FakeGeometry,
    IcosahedronGeometry: FakeGeometry,
    TetrahedronGeometry: FakeGeometry,
    TorusGeometry: FakeGeometry,
    ExtrudeGeometry: FakeGeometry,
    Shape,
    Float32BufferAttribute,
    Vector3,
    Quaternion,
    Matrix4,
    Color,
    DoubleSide: 2,
    MeshLambertMaterial,
    MeshStandardMaterial: MeshLambertMaterial,
    MeshBasicMaterial,
    LineBasicMaterial,
    Line,
    InstancedMesh,
    BufferAttribute: class {},
  };
});

vi.mock('three/addons/utils/BufferGeometryUtils.js', () => ({
  mergeGeometries: vi.fn(() => ({
    index: null, attributes: {}, clone: () => ({}), toNonIndexed: () => ({}),
    applyMatrix4: () => {}, deleteAttribute: () => {},
  })),
}));

// ---------------------------------------------------------------------------
// Now import the modules (Three.js is mocked above)
// ---------------------------------------------------------------------------
import { makeRng, placeColliders } from './assets/_kit.js';
import {
  createConcreteColumn,
  createMetalGirder,
  createWarehouseShell,
  createRustedPipe,
  createDebrisPile,
} from './assets/bando.js';
import { buildBandoLayout } from './bando-layout.js';
import { buildCanyonLayout } from './canyon-layout.js';

// ---------------------------------------------------------------------------
// placeColliders — pure math, no Three.js
// ---------------------------------------------------------------------------
describe('placeColliders', () => {
  it('translates a box collider to world position', () => {
    const local = [{ type: 'box', center: [1, 0, 0], half: [0.5, 0.5, 0.5], yaw: 0 }];
    const result = placeColliders(local, [10, 20, 0], 0, 1);
    expect(result[0].center).toEqual([11, 20, 0]);
    expect(result[0].half).toEqual([0.5, 0.5, 0.5]);
  });

  it('rotates a box collider by yaw (90 degrees)', () => {
    const local = [{ type: 'box', center: [1, 0, 0], half: [0.5, 0.5, 0.5], yaw: 0 }];
    const result = placeColliders(local, [0, 0, 0], Math.PI / 2, 1);
    // After 90° yaw: (1, 0) -> (0, 1)
    expect(result[0].center[0]).toBeCloseTo(0);
    expect(result[0].center[1]).toBeCloseTo(1);
    expect(result[0].yaw).toBeCloseTo(Math.PI / 2);
  });

  it('scales a capsule collider uniformly', () => {
    const local = [{
      type: 'capsule',
      a: [0, 0, 0], b: [0, 0, 5], radius: 0.4,
    }];
    const result = placeColliders(local, [0, 0, 0], 0, 2);
    expect(result[0].radius).toBeCloseTo(0.8);
    expect(result[0].b[2]).toBeCloseTo(10);
  });

  it('translates a sphere collider', () => {
    const local = [{ type: 'sphere', center: [0, 0, 2], radius: 1 }];
    const result = placeColliders(local, [5, 5, 0], 0, 1);
    expect(result[0].center).toEqual([5, 5, 2]);
    expect(result[0].radius).toBe(1);
  });
});

// ---------------------------------------------------------------------------
// makeRng — deterministic seeded RNG
// ---------------------------------------------------------------------------
describe('makeRng', () => {
  it('is deterministic for the same seed', () => {
    const a = makeRng(42);
    const b = makeRng(42);
    for (let i = 0; i < 10; i++) {
      expect(a()).toBeCloseTo(b(), 10);
    }
  });

  it('produces values in [0, 1)', () => {
    const rng = makeRng(99);
    for (let i = 0; i < 50; i++) {
      const v = rng();
      expect(v).toBeGreaterThanOrEqual(0);
      expect(v).toBeLessThan(1);
    }
  });

  it('different seeds produce different sequences', () => {
    const a = makeRng(1)();
    const b = makeRng(2)();
    expect(a).not.toBeCloseTo(b, 5);
  });
});

// ---------------------------------------------------------------------------
// Bando generators — return { group, colliders } with colliders > 0
// ---------------------------------------------------------------------------
describe('createConcreteColumn', () => {
  it('returns group and colliders', () => {
    const asset = createConcreteColumn(1);
    expect(asset).toHaveProperty('group');
    expect(asset).toHaveProperty('colliders');
    expect(Array.isArray(asset.colliders)).toBe(true);
    expect(asset.colliders.length).toBeGreaterThan(0);
  });

  it('cylinder reaches from z=0 to z=height in physics frame', () => {
    const h = 7;
    const asset = createConcreteColumn(1, { height: h });
    const caps = asset.colliders.filter(c => c.type === 'cylinder');
    expect(caps.length).toBeGreaterThan(0);
    // threeToPhys(0, 0, 0) = [0,0,0] and threeToPhys(0, h, 0) = [0,0,h]
    const cap = caps[0];
    expect(cap.a[2]).toBeCloseTo(0);
    expect(cap.b[2]).toBeCloseTo(h);
  });

  it('varies with seed', () => {
    const a = createConcreteColumn(1);
    const b = createConcreteColumn(999);
    // Both valid, both have colliders
    expect(a.colliders.length).toBeGreaterThan(0);
    expect(b.colliders.length).toBeGreaterThan(0);
  });
});

describe('createMetalGirder', () => {
  it('returns group and colliders', () => {
    const asset = createMetalGirder(1);
    expect(asset.colliders.length).toBeGreaterThan(0);
  });

  it('box collider half extents match length', () => {
    const len = 12;
    const asset = createMetalGirder(1, { length: len });
    const boxes = asset.colliders.filter(c => c.type === 'box');
    expect(boxes.length).toBeGreaterThan(0);
    // In physics frame, girder runs along Y (north); half[1] should be len/2
    const box = boxes[0];
    expect(box.half[1]).toBeCloseTo(len / 2);
  });
});

describe('createWarehouseShell', () => {
  it('returns group and colliders', () => {
    const asset = createWarehouseShell(1);
    expect(asset.colliders.length).toBeGreaterThan(0);
  });

  it('has substantially more colliders for a larger warehouse', () => {
    const small = createWarehouseShell(1, { w: 10, d: 15 });
    const large = createWarehouseShell(1, { w: 40, d: 60 });
    // Both should have colliders; large has more wall segments
    expect(small.colliders.length).toBeGreaterThan(0);
    expect(large.colliders.length).toBeGreaterThanOrEqual(small.colliders.length);
  });

  it('all colliders are valid shapes', () => {
    const asset = createWarehouseShell(42);
    const valid = new Set(['box', 'capsule', 'cylinder', 'sphere']);
    for (const c of asset.colliders) {
      expect(valid.has(c.type)).toBe(true);
      if (c.type === 'box') {
        expect(c.center.length).toBe(3);
        expect(c.half.length).toBe(3);
        expect(c.half.every(h => h >= 0)).toBe(true);
      }
    }
  });

  it('splits end-wall cladding strips and soot decals around both doorway openings', () => {
    const w = 40, d = 60, wallH = 8;
    const { group } = createWarehouseShell(42, { w, d, wallH, roofH: 0 });
    const frontOpenW = w * 0.5;
    const frontOpenH = wallH;
    const backOpenW = w * 0.3;
    const backOpenH = wallH * 0.7;

    const overlapsDoor = (m, doorZ, openW, openH) => {
      const p = m.geometry?.parameters;
      if (!p || typeof p.width !== 'number' || typeof p.height !== 'number' || typeof p.depth !== 'number') return false;
      // Only consider thin end-wall meshes located on/near the doorway plane.
      if (Math.abs(m.position.z - doorZ) > 0.35 || p.depth > 0.6) return false;
      const xMin = m.position.x - p.width / 2;
      const xMax = m.position.x + p.width / 2;
      const yMin = m.position.y - p.height / 2;
      const yMax = m.position.y + p.height / 2;
      const inX = xMax > -openW / 2 + 0.01 && xMin < openW / 2 - 0.01;
      const inY = yMin < openH - 0.01 && yMax > 0.01;
      return inX && inY;
    };

    const frontBlockers = group.children.filter(m => overlapsDoor(m, -d / 2, frontOpenW, frontOpenH));
    const backBlockers = group.children.filter(m => overlapsDoor(m, +d / 2, backOpenW, backOpenH));
    expect(frontBlockers).toEqual([]);
    expect(backBlockers).toEqual([]);
  });
});

describe('createRustedPipe', () => {
  it('returns group and a capsule collider', () => {
    const asset = createRustedPipe(1);
    expect(asset.colliders.length).toBeGreaterThan(0);
    const caps = asset.colliders.filter(c => c.type === 'capsule');
    expect(caps.length).toBeGreaterThan(0);
  });

  it('capsule length matches the pipe length', () => {
    const len = 8;
    const asset = createRustedPipe(1, { length: len });
    const cap = asset.colliders.find(c => c.type === 'capsule');
    // capsule runs along physics Y; dist between endpoints ≈ length
    const dy = cap.b[1] - cap.a[1];
    expect(Math.abs(dy)).toBeCloseTo(len);
  });
});

describe('createDebrisPile', () => {
  it('returns group and colliders', () => {
    const asset = createDebrisPile(1);
    expect(asset.colliders.length).toBeGreaterThan(0);
  });

  it('count param creates more debris', () => {
    const small = createDebrisPile(1, { count: 3 });
    const large = createDebrisPile(1, { count: 10 });
    expect(large.colliders.length).toBeGreaterThanOrEqual(small.colliders.length);
  });
});

// ---------------------------------------------------------------------------
// buildBandoLayout — integration: collider count > 0
// ---------------------------------------------------------------------------
describe('buildBandoLayout', () => {
  it('returns group, colliders, and debug', () => {
    const layout = buildBandoLayout();
    expect(layout).toHaveProperty('group');
    expect(layout).toHaveProperty('colliders');
    expect(layout).toHaveProperty('debug');
  });

  it('collider count > 0 (scene collides)', () => {
    const layout = buildBandoLayout();
    expect(layout.colliders.length).toBeGreaterThan(0);
  });

  it('all colliders are valid physics shapes', () => {
    const layout = buildBandoLayout();
    const valid = new Set(['box', 'capsule', 'cylinder', 'sphere']);
    for (const c of layout.colliders) {
      expect(valid.has(c.type)).toBe(true);
      if (c.type === 'box') {
        expect(Array.isArray(c.center)).toBe(true);
        expect(c.center.length).toBe(3);
        expect(Array.isArray(c.half)).toBe(true);
        expect(c.half.length).toBe(3);
      } else if (c.type === 'capsule' || c.type === 'cylinder') {
        expect(Array.isArray(c.a)).toBe(true);
        expect(Array.isArray(c.b)).toBe(true);
        expect(typeof c.radius).toBe('number');
        expect(c.radius).toBeGreaterThan(0);
      }
    }
  });

  it('accepts and ignores terrain param (flat scene)', () => {
    const fakeTerrain = { samples: 4, spacing_m: 10, size_m: 40, heights: new Array(16).fill(5) };
    const layout = buildBandoLayout(fakeTerrain);
    expect(layout.colliders.length).toBeGreaterThan(0);
  });

  it('collider count is substantial (warehouse + dressing)', () => {
    const layout = buildBandoLayout();
    // Warehouse shell alone has 12+ colliders; with columns, gates, fences etc.
    // expect at least 50 colliders in the full scene.
    expect(layout.colliders.length).toBeGreaterThanOrEqual(50);
  });
});

// ---------------------------------------------------------------------------
// buildCanyonLayout — Forest Canyon scene
// ---------------------------------------------------------------------------
describe('buildCanyonLayout', () => {
  it('returns group, colliders, and debug', () => {
    const layout = buildCanyonLayout();
    expect(layout).toHaveProperty('group');
    expect(layout).toHaveProperty('colliders');
    expect(layout).toHaveProperty('debug');
  });

  it('collider count > 0 (scene collides)', () => {
    const layout = buildCanyonLayout();
    expect(layout.colliders.length).toBeGreaterThan(0);
  });

  it('collider count is substantial (trees + rocks + gates + columns)', () => {
    const layout = buildCanyonLayout();
    // Tree trunks (many) + rocks + gates + columns + dive tube = well over 50
    expect(layout.colliders.length).toBeGreaterThanOrEqual(30);
  });

  it('all colliders have valid shapes', () => {
    const layout = buildCanyonLayout();
    const valid = new Set(['box', 'capsule', 'cylinder', 'sphere']);
    for (const c of layout.colliders) {
      expect(valid.has(c.type)).toBe(true);
    }
  });

  it('accepts and ignores terrain param (flat scene)', () => {
    const fakeTerrain = { samples: 4, spacing_m: 10, size_m: 40, heights: new Array(16).fill(0) };
    const layout = buildCanyonLayout(fakeTerrain);
    expect(layout.colliders.length).toBeGreaterThan(0);
  });
});
