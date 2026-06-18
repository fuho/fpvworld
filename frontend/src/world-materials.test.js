// Characterization tests for world material constants and mergeStaticMeshes.
// Phase A: tests are written against world-layout.js (current home of the code).
// Phase B: after extraction, imports are updated to world-materials.js / world-merge.js.
//
// Three.js is mocked so these run in Node / Vitest without a browser or GPU.
//
// What is pinned:
//  - drapeOffset sets polygonOffset/Factor/Units correctly
//  - ROAD_MAT, LANE_MAT: dark asphalt, drape factor -1/-1
//  - ROAD_MARK_MAT, ROAD_EDGE_MAT: bright colours, drape factor -2/-2
//  - RIVER_MAT: blue-ish, transparent opacity 0.82, drape factor -1/-1
//  - PLINTH_MAT: no drape, solid colour
//  - mergeStaticMeshes: buckets by visual key, keeps InstancedMesh/Lines,
//    returns a Group whose children are merged Meshes + kept objects.

import { describe, it, expect, vi } from 'vitest';

// ---------------------------------------------------------------------------
// Mock Three.js before importing any module that uses it
// ---------------------------------------------------------------------------
vi.mock('three', () => {
  class FakeBufferAttribute {
    constructor(count = 0) {
      this._data = new Float32Array(count * 3);
      this.count = count;
    }
    getX(i) { return this._data[i * 3] || 0; }
    getY(i) { return this._data[i * 3 + 1] || 0; }
    getZ(i) { return this._data[i * 3 + 2] || 0; }
    setXYZ(i, x, y, z) { this._data[i*3]=x; this._data[i*3+1]=y; this._data[i*3+2]=z; }
    needsUpdate = false;
  }

  class FakeGeometry {
    constructor() {
      this.index = null;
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
    translate() {}
  }

  class Matrix4 {
    constructor() {}
    decompose(pos, quat, scale) {
      if (pos && pos.set) pos.set(0, 0, 0);
      if (quat && quat.set) quat.set(0, 0, 0, 1);
      if (scale && scale.set) scale.set(1, 1, 1);
    }
  }

  class FakeObj {
    constructor() {
      this.position = { set() {}, x: 0, y: 0, z: 0 };
      this.rotation = { x: 0, y: 0, z: 0, set(x,y,z){this.x=x;this.y=y;this.z=z;} };
      this.scale = { setScalar() {}, set() {}, x: 1, y: 1, z: 1 };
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
      // Store the raw hex number for color checks
      this._colorHex = opts.color ?? 0;
      const hex = (opts.color ?? 0).toString(16).padStart(6, '0');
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

  class MeshStandardMaterial extends MeshLambertMaterial {
    constructor(opts = {}) {
      super(opts);
      this.type = 'MeshStandardMaterial';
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
    TubeGeometry: FakeGeometry,
    LatheGeometry: FakeGeometry,
    Shape,
    Float32BufferAttribute,
    Vector3,
    Quaternion,
    Matrix4,
    Color,
    DoubleSide: 2,
    MeshLambertMaterial,
    MeshStandardMaterial,
    MeshBasicMaterial,
    LineBasicMaterial,
    Line,
    InstancedMesh,
    BufferAttribute: class {},
  };
});

vi.mock('three/addons/utils/BufferGeometryUtils.js', () => ({
  mergeGeometries: vi.fn((_geos, _morph) => ({
    index: null,
    attributes: {},
    clone: () => ({}),
    toNonIndexed: () => ({}),
    applyMatrix4: () => {},
    deleteAttribute: () => {},
  })),
}));

// ---------------------------------------------------------------------------
// Import extracted modules (Phase B target — updated from world-layout.js)
// ---------------------------------------------------------------------------
import {
  drapeOffset,
  ROAD_MAT,
  LANE_MAT,
  ROAD_MARK_MAT,
  ROAD_EDGE_MAT,
  RIVER_MAT,
  PLINTH_MAT,
} from './world-materials.js';

import { mergeStaticMeshes } from './world-merge.js';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';

// ---------------------------------------------------------------------------
// drapeOffset — pure utility function
// ---------------------------------------------------------------------------
describe('drapeOffset', () => {
  it('sets polygonOffset=true on the material', () => {
    const mat = { polygonOffset: false, polygonOffsetFactor: 0, polygonOffsetUnits: 0 };
    drapeOffset(mat);
    expect(mat.polygonOffset).toBe(true);
  });

  it('uses default factor=-1 units=-1', () => {
    const mat = { polygonOffset: false, polygonOffsetFactor: 0, polygonOffsetUnits: 0 };
    drapeOffset(mat);
    expect(mat.polygonOffsetFactor).toBe(-1);
    expect(mat.polygonOffsetUnits).toBe(-1);
  });

  it('accepts custom factor and units', () => {
    const mat = { polygonOffset: false, polygonOffsetFactor: 0, polygonOffsetUnits: 0 };
    drapeOffset(mat, -2, -2);
    expect(mat.polygonOffsetFactor).toBe(-2);
    expect(mat.polygonOffsetUnits).toBe(-2);
  });

  it('returns the same material object (mutates in place)', () => {
    const mat = { polygonOffset: false, polygonOffsetFactor: 0, polygonOffsetUnits: 0 };
    const result = drapeOffset(mat);
    expect(result).toBe(mat);
  });
});

// ---------------------------------------------------------------------------
// Material constants — visual identity
// ---------------------------------------------------------------------------
describe('ROAD_MAT', () => {
  it('is a MeshLambertMaterial', () => {
    expect(ROAD_MAT.type).toBe('MeshLambertMaterial');
  });

  it('has dark asphalt colour (0x3a3830)', () => {
    expect(ROAD_MAT.color.getHexString()).toBe('3a3830');
  });

  it('has polygon offset enabled (drape)', () => {
    expect(ROAD_MAT.polygonOffset).toBe(true);
    expect(ROAD_MAT.polygonOffsetFactor).toBe(-1);
    expect(ROAD_MAT.polygonOffsetUnits).toBe(-1);
  });

  it('is not transparent', () => {
    expect(ROAD_MAT.transparent).toBe(false);
  });
});

describe('LANE_MAT', () => {
  it('is a MeshLambertMaterial', () => {
    expect(LANE_MAT.type).toBe('MeshLambertMaterial');
  });

  it('has slightly lighter asphalt colour (0x4a453c)', () => {
    expect(LANE_MAT.color.getHexString()).toBe('4a453c');
  });

  it('has polygon offset enabled (drape, factor -1/-1)', () => {
    expect(LANE_MAT.polygonOffset).toBe(true);
    expect(LANE_MAT.polygonOffsetFactor).toBe(-1);
    expect(LANE_MAT.polygonOffsetUnits).toBe(-1);
  });
});

describe('ROAD_MARK_MAT', () => {
  it('is a MeshLambertMaterial', () => {
    expect(ROAD_MARK_MAT.type).toBe('MeshLambertMaterial');
  });

  it('has bright yellow colour (0xf0e060)', () => {
    expect(ROAD_MARK_MAT.color.getHexString()).toBe('f0e060');
  });

  it('has stronger polygon offset (-2/-2) to win over road', () => {
    expect(ROAD_MARK_MAT.polygonOffset).toBe(true);
    expect(ROAD_MARK_MAT.polygonOffsetFactor).toBe(-2);
    expect(ROAD_MARK_MAT.polygonOffsetUnits).toBe(-2);
  });
});

describe('ROAD_EDGE_MAT', () => {
  it('is a MeshLambertMaterial', () => {
    expect(ROAD_EDGE_MAT.type).toBe('MeshLambertMaterial');
  });

  it('has light edge-stripe colour (0xe8e8d0)', () => {
    expect(ROAD_EDGE_MAT.color.getHexString()).toBe('e8e8d0');
  });

  it('has stronger polygon offset (-2/-2)', () => {
    expect(ROAD_EDGE_MAT.polygonOffset).toBe(true);
    expect(ROAD_EDGE_MAT.polygonOffsetFactor).toBe(-2);
    expect(ROAD_EDGE_MAT.polygonOffsetUnits).toBe(-2);
  });
});

describe('RIVER_MAT', () => {
  it('is a MeshLambertMaterial', () => {
    expect(RIVER_MAT.type).toBe('MeshLambertMaterial');
  });

  it('has blue-ish water colour (0x2e6f9e)', () => {
    expect(RIVER_MAT.color.getHexString()).toBe('2e6f9e');
  });

  it('is transparent with opacity 0.82', () => {
    expect(RIVER_MAT.transparent).toBe(true);
    expect(RIVER_MAT.opacity).toBeCloseTo(0.82);
  });

  it('has polygon offset enabled (drape, factor -1/-1)', () => {
    expect(RIVER_MAT.polygonOffset).toBe(true);
    expect(RIVER_MAT.polygonOffsetFactor).toBe(-1);
    expect(RIVER_MAT.polygonOffsetUnits).toBe(-1);
  });
});

describe('PLINTH_MAT', () => {
  it('is a MeshLambertMaterial', () => {
    expect(PLINTH_MAT.type).toBe('MeshLambertMaterial');
  });

  it('has concrete colour (0x9a958b)', () => {
    expect(PLINTH_MAT.color.getHexString()).toBe('9a958b');
  });

  it('has NO polygon offset (sits on terrain, not a decal)', () => {
    expect(PLINTH_MAT.polygonOffset).toBe(false);
  });

  it('is not transparent', () => {
    expect(PLINTH_MAT.transparent).toBe(false);
  });
});

// ---------------------------------------------------------------------------
// mergeStaticMeshes — behaviour characterization
// ---------------------------------------------------------------------------
describe('mergeStaticMeshes', () => {
  // Helper to make a minimal fake Group that mergeStaticMeshes can traverse
  function makeGroup(...children) {
    const THREE = { Group: class {
      constructor() {
        this.children = [];
        this.isMesh = false;
        this.isLine = false;
        this.isInstancedMesh = false;
        this.matrixWorld = { decompose(p, q, s) {} };
      }
      add(...objs) { this.children.push(...objs); return this; }
      traverse(fn) { fn(this); this.children.forEach(c => c.traverse ? c.traverse(fn) : fn(c)); }
      updateMatrixWorld() {}
    }};
    const g = new THREE.Group();
    children.forEach(c => g.children.push(c));
    return g;
  }

  function makeMesh(color = '3a3830') {
    return {
      isMesh: true,
      isLine: false,
      isInstancedMesh: false,
      material: {
        type: 'MeshLambertMaterial',
        color: { getHexString: () => color },
        transparent: false,
        opacity: 1,
        side: 0,
        flatShading: false,
      },
      geometry: {
        index: null,
        attributes: { position: {}, normal: {}, uv: {} },
        clone() { return { ...this, applyMatrix4() {}, deleteAttribute(n) { delete this.attributes[n]; }, attributes: { position: {}, normal: {} } }; },
        toNonIndexed() { return this.clone(); },
        applyMatrix4() {},
        deleteAttribute(name) { delete this.attributes[name]; },
      },
      matrixWorld: { decompose(p, q, s) {} },
      traverse(fn) { fn(this); },
      updateMatrixWorld() {},
    };
  }

  function makeLine() {
    return {
      isMesh: false,
      isLine: true,
      isInstancedMesh: false,
      position: { set() {} },
      quaternion: { set() {} },
      scale: { set() {} },
      matrixWorld: { decompose(p, q, s) {
        if (p && p.set) p.set(0, 0, 0);
        if (q && q.set) q.set(0, 0, 0, 1);
        if (s && s.set) s.set(1, 1, 1);
      }},
      traverse(fn) { fn(this); },
      updateMatrixWorld() {},
    };
  }

  function makeInstancedMesh() {
    return {
      isMesh: true,
      isLine: false,
      isInstancedMesh: true,
      position: { set() {} },
      quaternion: { set() {} },
      scale: { set() {} },
      matrixWorld: { decompose(p, q, s) {
        if (p && p.set) p.set(0, 0, 0);
        if (q && q.set) q.set(0, 0, 0, 1);
        if (s && s.set) s.set(1, 1, 1);
      }},
      traverse(fn) { fn(this); },
      updateMatrixWorld() {},
    };
  }

  it('returns a Group', () => {
    const root = makeGroup();
    // root itself is not a mesh
    root.isMesh = false;
    root.isLine = false;
    root.isInstancedMesh = false;
    const result = mergeStaticMeshes(root);
    // Must have an .add method (Group-like)
    expect(typeof result.add).toBe('function');
  });

  it('passes Lines through to the result without merging', () => {
    const line = makeLine();
    const root = makeGroup(line);
    root.isMesh = false; root.isLine = false; root.isInstancedMesh = false;

    const result = mergeStaticMeshes(root);
    // The line should appear in result.children
    expect(result.children).toContain(line);
  });

  it('passes InstancedMesh through without merging', () => {
    const inst = makeInstancedMesh();
    const root = makeGroup(inst);
    root.isMesh = false; root.isLine = false; root.isInstancedMesh = false;

    const result = mergeStaticMeshes(root);
    expect(result.children).toContain(inst);
  });

  it('groups regular meshes with the same material into one merged call', () => {
    mergeGeometries.mockClear();
    const m1 = makeMesh('3a3830');
    const m2 = makeMesh('3a3830');
    const root = makeGroup(m1, m2);
    root.isMesh = false; root.isLine = false; root.isInstancedMesh = false;

    mergeStaticMeshes(root);
    // mergeGeometries should be called once for the single bucket
    expect(mergeGeometries).toHaveBeenCalled();
  });

  it('does not include the root group itself as a bucket entry', () => {
    const root = makeGroup();
    root.isMesh = false;
    root.isLine = false;
    root.isInstancedMesh = false;

    const result = mergeStaticMeshes(root);
    // With no meshes, no merge calls needed — result children should be empty
    expect(result.children.length).toBe(0);
  });

  it('separates meshes of different materials into different buckets', () => {
    mergeGeometries.mockClear();

    const m1 = makeMesh('3a3830');
    const m2 = makeMesh('ffffff'); // different colour = different bucket
    const root = makeGroup(m1, m2);
    root.isMesh = false; root.isLine = false; root.isInstancedMesh = false;

    mergeStaticMeshes(root);
    // Two distinct material buckets → mergeGeometries called twice
    expect(mergeGeometries).toHaveBeenCalledTimes(2);
  });

  it('result meshes have castShadow=true and receiveShadow=true', () => {
    mergeGeometries.mockClear();

    const m = makeMesh('aabbcc');
    const root = makeGroup(m);
    root.isMesh = false; root.isLine = false; root.isInstancedMesh = false;

    const result = mergeStaticMeshes(root);
    const meshChildren = result.children.filter(c => c !== m);
    // At least one merged mesh child
    expect(meshChildren.length).toBeGreaterThan(0);
    for (const child of meshChildren) {
      expect(child.castShadow).toBe(true);
      expect(child.receiveShadow).toBe(true);
    }
  });
});
