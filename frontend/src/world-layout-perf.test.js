// T4 Performance test: groundH and buildWorldLayout startup time.
//
// groundH is a bilinear height sampler closure created inside buildWorldLayout.
// We benchmark two things:
//   1. groundH in isolation: 1 million lookups on a representative terrain
//   2. buildWorldLayout end-to-end startup time (with THREE.js mocked)
//
// Budget: 200 ms for a full buildWorldLayout call.

import { describe, it, expect, vi } from 'vitest';

// ---------------------------------------------------------------------------
// Mock Three.js (same pattern as bando-layout.test.js)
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
    Group,
    Mesh: FakeMesh,
    BufferGeometry: FakeGeometry,
    BoxGeometry: FakeGeometry,
    CylinderGeometry: FakeGeometry,
    ConeGeometry: FakeGeometry,
    SphereGeometry: FakeGeometry,
    PlaneGeometry: FakeGeometry,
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
    MeshBasicMaterial,
    LineBasicMaterial,
    Line,
    InstancedMesh,
    BufferAttribute: class {},
    CircleGeometry: FakeGeometry,
    RingGeometry: FakeGeometry,
    TubeGeometry: FakeGeometry,
    LatheGeometry: FakeGeometry,
    OctahedronGeometry: FakeGeometry,
    DodecahedronGeometry: FakeGeometry,
    PolyhedronGeometry: FakeGeometry,
  };
});

vi.mock('three/addons/utils/BufferGeometryUtils.js', () => ({
  mergeGeometries: vi.fn((geos) => {
    // Return a minimal fake geometry so mergeStaticMeshes doesn't crash.
    return {
      index: null,
      attributes: { position: { array: new Float32Array(0), count: 0 } },
      clone: () => ({}),
      toNonIndexed: () => ({}),
      applyMatrix4: () => {},
      deleteAttribute: () => {},
    };
  }),
}));

// ---------------------------------------------------------------------------
// Build a representative synthetic terrain (matches what the app uses)
// 512×512 grid, spacing_m = 0.7 -> covers ~358 m, slightly larger than the
// 340 m diameter of the world layout. Using Float32Array (same type the
// Rust/WASM build produces).
// ---------------------------------------------------------------------------
function makeSyntheticTerrain(n = 512, spacing_m = 0.7) {
  const size_m = (n - 1) * spacing_m;
  const heights = new Float32Array(n * n);
  // Rolling hills: sum of a few sine waves — non-trivial but deterministic.
  for (let iy = 0; iy < n; iy++) {
    for (let ix = 0; ix < n; ix++) {
      const x = ix * spacing_m - size_m / 2;
      const y = iy * spacing_m - size_m / 2;
      heights[iy * n + ix] =
        Math.sin(x * 0.04) * Math.cos(y * 0.03) * 8 +
        Math.sin(x * 0.10 + 1.2) * Math.sin(y * 0.10) * 3 +
        Math.cos(x * 0.02 + y * 0.015) * 4;
    }
  }
  return {
    cols: n,
    spacing_m,
    width_m: size_m,
    heights,
    water_level_m: -1.0,
  };
}

// ---------------------------------------------------------------------------
// Benchmark 1: groundH in isolation — 1 000 000 bilinear lookups
// ---------------------------------------------------------------------------
describe('groundH isolated micro-benchmark', () => {
  it('1 000 000 bilinear lookups complete well under 200 ms', () => {
    const n = 512;
    const sp = 0.7;
    const size = (n - 1) * sp;
    const half = size / 2;
    const heights = makeSyntheticTerrain(n, sp).heights;

    // Inline the exact groundH closure from world-layout.js
    const groundH = (x, y) => {
      const fx = Math.min(Math.max((x + half) / sp, 0), n - 1.001);
      const fy = Math.min(Math.max((y + half) / sp, 0), n - 1.001);
      const ix = Math.floor(fx), iy = Math.floor(fy);
      const tx = fx - ix, ty = fy - iy;
      const h00 = heights[iy * n + ix], h10 = heights[iy * n + ix + 1];
      const h01 = heights[(iy + 1) * n + ix], h11 = heights[(iy + 1) * n + ix + 1];
      return (h00 * (1 - tx) + h10 * tx) * (1 - ty) + (h01 * (1 - tx) + h11 * tx) * ty;
    };

    // Warm-up pass to ensure JIT compilation
    for (let i = 0; i < 1000; i++) groundH(i * 0.1 - 50, i * 0.07 - 40);

    // Timed runs
    const ITERATIONS = 1_000_000;
    const runs = [];
    for (let r = 0; r < 3; r++) {
      let acc = 0;
      const t0 = performance.now();
      for (let i = 0; i < ITERATIONS; i++) {
        // Varied coords across the terrain to defeat branch prediction / cache
        const x = ((i * 0.00031623) % 1) * 300 - 150;
        const y = ((i * 0.00019073) % 1) * 300 - 150;
        acc += groundH(x, y);
      }
      const elapsed = performance.now() - t0;
      runs.push(elapsed);
      // Use acc to prevent dead-code elimination
      expect(Number.isFinite(acc)).toBe(true);
    }

    runs.sort((a, b) => a - b);
    const median = runs[1];
    const throughput = ITERATIONS / (median / 1000); // lookups/sec

    console.log(`groundH 1M lookups: ${runs.map(r => r.toFixed(1)).join(' / ')} ms (median ${median.toFixed(1)} ms)`);
    console.log(`groundH throughput: ${(throughput / 1e6).toFixed(1)} M lookups/sec`);
    console.log(`Extrapolated: 10 000 lookups = ${(median / 1_000_000 * 10_000).toFixed(2)} ms`);

    // 1M lookups must be well under 200ms (budget is per full layout, not 1M lookups).
    // If 1M lookups < 200ms, individual-call cost is negligible.
    expect(median).toBeLessThan(200);
  });
});

// ---------------------------------------------------------------------------
// Benchmark 2: buildWorldLayout end-to-end (THREE mocked, terrain provided)
// ---------------------------------------------------------------------------
describe('buildWorldLayout startup benchmark', () => {
  it('full layout build stays within 200 ms budget', async () => {
    const { buildWorldLayout } = await import('./world-layout.js');
    const terrain = makeSyntheticTerrain(512, 0.7);

    // Warm-up: build once (JIT + module init)
    buildWorldLayout(terrain);

    // 3 timed runs
    const runs = [];
    for (let r = 0; r < 3; r++) {
      const t0 = performance.now();
      buildWorldLayout(terrain);
      const elapsed = performance.now() - t0;
      runs.push(elapsed);
    }

    runs.sort((a, b) => a - b);
    const median = runs[1];
    const min = runs[0];
    const max = runs[2];

    console.log(`buildWorldLayout: ${runs.map(r => r.toFixed(1)).join(' / ')} ms`);
    console.log(`  min=${min.toFixed(1)} ms  median=${median.toFixed(1)} ms  max=${max.toFixed(1)} ms`);
    console.log(`  Budget: 200 ms — ${median < 200 ? 'WITHIN BUDGET ✓' : 'OVER BUDGET ✗'}`);

    // T4 proof bar: must stay within the 200 ms budget.
    expect(median).toBeLessThan(200);
  });
});
