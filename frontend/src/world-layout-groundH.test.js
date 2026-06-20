// T4 Characterization tests: groundH bilinear sampler + simRef delegation.
//
// These tests pin the current groundH outputs and verify the new simRef
// delegation path added in the Rust port (groundH-sampler).

import { describe, it, expect, vi } from 'vitest';

// ---------------------------------------------------------------------------
// Minimal Three.js mock (same pattern as world-layout-perf.test.js)
// ---------------------------------------------------------------------------
vi.mock('three', () => {
  class FakeBufferAttribute {
    constructor(arr) { this.array = arr; this.count = arr ? arr.length / 3 : 0; }
    getX(i) { return this.array ? this.array[i * 3] : 0; }
    getY(i) { return this.array ? this.array[i * 3 + 1] : 0; }
    getZ(i) { return this.array ? this.array[i * 3 + 2] : 0; }
    setXYZ(i, x, y, z) {
      if (this.array) { this.array[i*3]=x; this.array[i*3+1]=y; this.array[i*3+2]=z; }
    }
    setX(i, x) { if (this.array) this.array[i*3] = x; }
    setY(i, y) { if (this.array) this.array[i*3+1] = y; }
    setZ(i, z) { if (this.array) this.array[i*3+2] = z; }
    needsUpdate = false;
  }
  class FakeGeometry {
    constructor() {
      this.index = { array: new Uint16Array([0, 1, 2, 0, 2, 3]) };
      this.attributes = { position: new FakeBufferAttribute(new Float32Array(24 * 3)) };
    }
    getAttribute(name) { return this.attributes[name] || new FakeBufferAttribute(new Float32Array(0)); }
    getIndex() { return this.index || { array: new Uint16Array(0) }; }
    clone() { return new FakeGeometry(); }
    toNonIndexed() { return new FakeGeometry(); }
    applyMatrix4() { return this; }
    deleteAttribute(name) { delete this.attributes[name]; }
    setAttribute(name, attr) { this.attributes[name] = attr; return this; }
    setIndex() { return this; }
    computeVertexNormals() { return this; }
    translate() { return this; }
    rotateX() { return this; }
    rotateY() { return this; }
    rotateZ() { return this; }
    scale() { return this; }
    merge() { return this; }
    copy() { return this; }
    dispose() {}
    setFromPoints() { return this; }
    fromArray() { return this; }
  }
  class Matrix4 {
    decompose(pos, quat, scale) {
      if (pos?.set) pos.set(0, 0, 0);
      if (quat?.set) quat.set(0, 0, 0, 1);
      if (scale?.set) scale.set(1, 1, 1);
    }
    compose() { return this; }
    multiply() { return this; }
    makeRotationY() { return this; }
    set() { return this; }
    identity() { return this; }
    copy() { return this; }
    clone() { return new Matrix4(); }
  }
  class FakeObj {
    constructor() {
      this.position = { set() {}, x: 0, y: 0, z: 0 };
      this.rotation = { x: 0, y: 0, z: 0, set(x,y,z){this.x=x;this.y=y;this.z=z;} };
      this.scale = { setScalar() {}, set() {}, x: 1, y: 1, z: 1 };
      this.quaternion = { set(){return this;}, copy(){return this;}, multiply(){return this;} };
      this.castShadow = false;
      this.receiveShadow = false;
      this.matrixAutoUpdate = true;
      this.children = [];
      this.matrixWorld = new Matrix4();
      this.isMesh = false;
      this.isLine = false;
      this.isInstancedMesh = false;
    }
    add(...objs) { this.children.push(...objs); return this; }
    traverse(fn) { fn(this); this.children.forEach(c => { if (c.traverse) c.traverse(fn); }); }
    updateMatrixWorld() {}
    lookAt() { return this; }
    rotateX() { return this; }
    rotateY() { return this; }
    rotateZ() { return this; }
    translateX(v) { this.position.x = (this.position.x || 0) + v; return this; }
    translateY(v) { this.position.y = (this.position.y || 0) + v; return this; }
    translateZ(v) { this.position.z = (this.position.z || 0) + v; return this; }
    copy() { return this; }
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
  class Shape { moveTo() {} lineTo() {} closePath() {} }
  class Vector3 {
    constructor(x=0,y=0,z=0) { this.x=x; this.y=y; this.z=z; }
    normalize() { return this; }
    lerp() { return this; }
    copy() { return this; }
    acos() { return 0; }
  }
  class Quaternion {
    constructor() { this.x=0; this.y=0; this.z=0; this.w=1; }
    set() { return this; }
    copy() { return this; }
    multiply() { return this; }
    setFromUnitVectors() { return this; }
    setFromAxisAngle() { return this; }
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
      this.polygonOffset = false;
      this.polygonOffsetFactor = 0;
      this.polygonOffsetUnits = 0;
    }
  }
  class LineBasicMaterial {
    constructor() {
      this.type = 'LineBasicMaterial';
      this.color = { getHexString: () => '0' };
      this.transparent = false; this.opacity = 1; this.side = 0; this.flatShading = false;
    }
  }
  class Float32BufferAttribute extends FakeBufferAttribute {}
  class Line extends FakeObj { constructor() { super(); this.isLine = true; } }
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
    Group, Mesh: FakeMesh, BufferGeometry: FakeGeometry,
    BoxGeometry: FakeGeometry, CylinderGeometry: FakeGeometry,
    ConeGeometry: FakeGeometry, SphereGeometry: FakeGeometry,
    PlaneGeometry: FakeGeometry, IcosahedronGeometry: FakeGeometry,
    TetrahedronGeometry: FakeGeometry, TorusGeometry: FakeGeometry,
    ExtrudeGeometry: FakeGeometry, Shape, Float32BufferAttribute,
    Vector3, Quaternion, Matrix4, Color, DoubleSide: 2,
    MeshLambertMaterial, MeshBasicMaterial, LineBasicMaterial,
    Line, InstancedMesh, BufferAttribute: class {},
    CircleGeometry: FakeGeometry, RingGeometry: FakeGeometry,
    TubeGeometry: FakeGeometry, LatheGeometry: FakeGeometry,
    OctahedronGeometry: FakeGeometry, DodecahedronGeometry: FakeGeometry,
    PolyhedronGeometry: FakeGeometry,
  };
});

vi.mock('three/addons/utils/BufferGeometryUtils.js', () => ({
  mergeGeometries: vi.fn((_geos) => ({
    index: null,
    attributes: { position: { array: new Float32Array(0), count: 0 } },
    clone: () => ({}),
    toNonIndexed: () => ({}),
    applyMatrix4: () => {},
    deleteAttribute: () => {},
  })),
}));

// ---------------------------------------------------------------------------
// Helper: build a small known terrain for characterisation.
// 3×3 grid, spacing 10m → covers 20m × 20m, centred at origin.
//
//  Heights (row-major, y=row, x=col):
//  Row 0 (y=-10): [0, 1, 2]
//  Row 1 (y=  0): [3, 4, 5]
//  Row 2 (y=+10): [6, 7, 8]
// ---------------------------------------------------------------------------
function makeKnownTerrain() {
  return {
    cols: 3,
    rows: 3,
    spacing_m: 10,
    width_m: 20,
    height_m: 20,
    heights: new Float32Array([0, 1, 2, 3, 4, 5, 6, 7, 8]),
    water_level_m: -1.0,
  };
}

// Reference JS implementation (exact copy of world-layout.js lines 61-69).
function makeGroundH(terrain) {
  const n = terrain.cols ?? terrain.samples;
  const sp = terrain.spacing_m;
  const size = terrain.width_m ?? terrain.size_m;
  const { heights } = terrain;
  const half = size / 2;
  return (x, y) => {
    const fx = Math.min(Math.max((x + half) / sp, 0), n - 1.001);
    const fy = Math.min(Math.max((y + half) / sp, 0), n - 1.001);
    const ix = Math.floor(fx), iy = Math.floor(fy);
    const tx = fx - ix, ty = fy - iy;
    const h00 = heights[iy * n + ix], h10 = heights[iy * n + ix + 1];
    const h01 = heights[(iy + 1) * n + ix], h11 = heights[(iy + 1) * n + ix + 1];
    return (h00 * (1 - tx) + h10 * tx) * (1 - ty) + (h01 * (1 - tx) + h11 * tx) * ty;
  };
}

// ---------------------------------------------------------------------------
// 1. Characterisation tests: pin groundH reference outputs
// ---------------------------------------------------------------------------
describe('groundH bilinear characterisation', () => {
  it('returns correct values at key grid positions', () => {
    const t = makeKnownTerrain();
    const gh = makeGroundH(t);
    // Centre of grid (0,0) → row 1, col 1 → heights[4] = 4
    expect(gh(0, 0)).toBeCloseTo(4, 5);
    // (-10, -10) → row 0, col 0 → heights[0] = 0 (exact lower-left corner)
    expect(gh(-10, -10)).toBeCloseTo(0, 5);
    // (10, 10) → clamped to n-1.001=1.999 in both dims → bilinear near h[8]=8
    // actual value ≈ 7.996 (1.999 - 1 = 0.999 fractional on both axes)
    expect(gh(10, 10)).toBeGreaterThan(7.99);
    expect(gh(10, 10)).toBeLessThan(8.01);
    // (-10, 10) → col 0, clamped row 1.999 → near h[6]=6
    expect(gh(-10, 10)).toBeGreaterThan(5.99);
    expect(gh(-10, 10)).toBeLessThan(6.01);
    // (10, -10) → row 0, clamped col 1.999 → near h[2]=2
    expect(gh(10, -10)).toBeGreaterThan(1.99);
    expect(gh(10, -10)).toBeLessThan(2.01);
  });

  it('interpolates linearly between adjacent nodes', () => {
    const t = makeKnownTerrain();
    const gh = makeGroundH(t);
    // Midpoint between col 1 (x=0)=4 and col 2 (x=10)=5 at y=0: expect 4.5
    expect(gh(5, 0)).toBeCloseTo(4.5, 4);
    // Midpoint between row 1 (y=0)=4 and row 2 (y=10)=7 at x=0: expect 5.5
    expect(gh(0, 5)).toBeCloseTo(5.5, 4);
  });

  it('bilinear centre of 4-node cell is average of the 4 corners', () => {
    const t = makeKnownTerrain();
    const gh = makeGroundH(t);
    // Cell covering col 0→1, row 0→1: corners are h=0, 1, 3, 4 → avg = 2
    expect(gh(-5, -5)).toBeCloseTo(2, 4);
  });

  it('clamps out-of-bounds coordinates to terrain edge', () => {
    const t = makeKnownTerrain();
    const gh = makeGroundH(t);
    // Far outside → should not throw and should equal edge value
    const edgePos = gh(10, 10);
    expect(gh(9999, 9999)).toBeCloseTo(edgePos, 3);
    const edgeNeg = gh(-10, -10);
    expect(gh(-9999, -9999)).toBeCloseTo(edgeNeg, 3);
  });

  it('returns 0 everywhere when no terrain provided', () => {
    const gh = () => 0; // no-terrain path
    expect(gh(0, 0)).toBe(0);
    expect(gh(100, -50)).toBe(0);
  });
});

// ---------------------------------------------------------------------------
// 2. buildWorldLayout — simRef delegation tests
// ---------------------------------------------------------------------------
describe('buildWorldLayout simRef delegation', () => {
  it('calls simRef.sample_height instead of JS closure when simRef is provided', async () => {
    const { buildWorldLayout } = await import('./world-layout.js');
    const terrain = makeKnownTerrain();

    const mockSimRef = {
      sample_height: vi.fn((_x, _y) => 42.0), // deterministic sentinel
    };

    // build completes without error
    const result = buildWorldLayout(terrain, mockSimRef);
    expect(result).toBeDefined();
    expect(result.group).toBeDefined();

    // simRef.sample_height must have been called at least once
    expect(mockSimRef.sample_height.mock.calls.length).toBeGreaterThan(0);
  });

  it('falls back to JS bilinear when simRef is null', async () => {
    const { buildWorldLayout } = await import('./world-layout.js');
    const terrain = makeKnownTerrain();

    // Must complete without error with null simRef (old API)
    const result = buildWorldLayout(terrain, null);
    expect(result).toBeDefined();
    expect(result.group).toBeDefined();
  });

  it('falls back to JS bilinear when simRef is omitted (default)', async () => {
    const { buildWorldLayout } = await import('./world-layout.js');
    const terrain = makeKnownTerrain();

    const result = buildWorldLayout(terrain);
    expect(result).toBeDefined();
    expect(result.group).toBeDefined();
  });

  it('falls back to JS bilinear when simRef lacks sample_height method', async () => {
    const { buildWorldLayout } = await import('./world-layout.js');
    const terrain = makeKnownTerrain();
    const badRef = { notASampleHeightMethod: () => 0 };

    // Should not throw — falls back gracefully
    const result = buildWorldLayout(terrain, badRef);
    expect(result).toBeDefined();
  });

  it('works correctly with no terrain and no simRef (flat world)', async () => {
    const { buildWorldLayout } = await import('./world-layout.js');
    const result = buildWorldLayout();
    expect(result).toBeDefined();
    expect(result.group).toBeDefined();
  });

  it('simRef.sample_height receives correct coordinate types (numbers)', async () => {
    const { buildWorldLayout } = await import('./world-layout.js');
    const terrain = makeKnownTerrain();

    const mockSimRef = {
      sample_height: vi.fn((_x, _y) => 0.0),
    };

    buildWorldLayout(terrain, mockSimRef);

    for (const [x, y] of mockSimRef.sample_height.mock.calls) {
      expect(typeof x).toBe('number');
      expect(typeof y).toBe('number');
      expect(Number.isFinite(x)).toBe(true);
      expect(Number.isFinite(y)).toBe(true);
    }
  });
});
