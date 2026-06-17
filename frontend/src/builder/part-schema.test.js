/**
 * part-schema.test.js — Unit tests for the parametric part system.
 *
 * THREE.js is mocked so these run in the Node vitest environment without a browser.
 */

import { describe, it, expect, vi } from 'vitest';

// ---------------------------------------------------------------------------
// Mock Three.js (Node environment — no WebGL)
// ---------------------------------------------------------------------------

vi.mock('three', () => {
  class FakeObj {
    constructor() {
      this.position = { set() {}, x: 0, y: 0, z: 0 };
      this.rotation = { x: 0, y: 0, z: 0, set(x, y, z) { this.x = x; this.y = y; this.z = z; } };
      this.scale = { set() {}, setScalar() {}, x: 1, y: 1, z: 1 };
      this.castShadow = false;
      this.receiveShadow = false;
      this.children = [];
    }
    add(...objs) { this.children.push(...objs); return this; }
    traverse(fn) { fn(this); this.children.forEach(c => c.traverse?.(fn)); }
  }

  class FakeGeometry {
    constructor() { this.attributes = {}; }
    clone() { return new FakeGeometry(); }
    computeVertexNormals() {}
  }

  class FakeMesh extends FakeObj {
    constructor(geo, mat) {
      super();
      this.geometry = geo ?? new FakeGeometry();
      this.material = mat ?? {};
      this.isMesh = true;
    }
  }

  class Group extends FakeObj {
    constructor() { super(); this.isGroup = true; }
  }

  class Vector3 {
    constructor(x = 0, y = 0, z = 0) { this.x = x; this.y = y; this.z = z; }
    set(x, y, z) { this.x = x; this.y = y; this.z = z; return this; }
    clone() { return new Vector3(this.x, this.y, this.z); }
    copy(v) { this.x = v.x; this.y = v.y; this.z = v.z; return this; }
    distanceTo(v) {
      return Math.sqrt(
        (this.x - v.x) ** 2 + (this.y - v.y) ** 2 + (this.z - v.z) ** 2,
      );
    }
  }

  class Euler {
    constructor() { this.x = 0; this.y = 0; this.z = 0; }
  }

  class MeshLambertMaterial {
    constructor(opts = {}) {
      this.type = 'MeshLambertMaterial';
      this.color = opts.color ?? 0;
    }
  }

  class LineBasicMaterial {
    constructor() { this.type = 'LineBasicMaterial'; }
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
    Vector3,
    Euler,
    MeshLambertMaterial,
    LineBasicMaterial,
    DoubleSide: 2,
  };
});

// ---------------------------------------------------------------------------
// Import after mock
// ---------------------------------------------------------------------------

import { createPart, PART_TYPES, MOUNT_COMPAT, DEFAULT_PARAMS } from './part-schema.js';

const COS45 = Math.cos(Math.PI / 4);

// ---------------------------------------------------------------------------
// Frame
// ---------------------------------------------------------------------------

describe('createPart frame', () => {
  const defaultFrame = DEFAULT_PARAMS.frame;

  it('returns an object with the right type', () => {
    const part = createPart('frame', defaultFrame);
    expect(part.type).toBe('frame');
  });

  it('produces exactly 6 mountPoints: 4 arm_socket + 1 cam_slot + 1 tray', () => {
    const part = createPart('frame', defaultFrame);
    expect(part.mountPoints).toHaveLength(6);

    const sockets  = part.mountPoints.filter(mp => mp.kind === 'arm_socket');
    const camSlots = part.mountPoints.filter(mp => mp.kind === 'cam_slot');
    const trays    = part.mountPoints.filter(mp => mp.kind === 'tray');

    expect(sockets).toHaveLength(4);
    expect(camSlots).toHaveLength(1);
    expect(trays).toHaveLength(1);
  });

  it('arm_socket positions are at ±(wheelbase/2)*cos45 in x and z', () => {
    const part = createPart('frame', defaultFrame);
    const { wheelbase_m } = defaultFrame;
    const expected = (wheelbase_m / 2) * COS45;

    const sockets = part.mountPoints.filter(mp => mp.kind === 'arm_socket');
    for (const mp of sockets) {
      expect(Math.abs(mp.pos[0])).toBeCloseTo(expected, 5);
      expect(Math.abs(mp.pos[2])).toBeCloseTo(expected, 5);
      expect(mp.pos[1]).toBe(0);
    }
  });

  it('arm_socket x/z signs are symmetric (sum ≈ 0)', () => {
    const part = createPart('frame', defaultFrame);
    const sockets = part.mountPoints.filter(mp => mp.kind === 'arm_socket');
    const sumX = sockets.reduce((s, mp) => s + mp.pos[0], 0);
    const sumZ = sockets.reduce((s, mp) => s + mp.pos[2], 0);
    expect(Math.abs(sumX)).toBeLessThan(1e-10);
    expect(Math.abs(sumZ)).toBeLessThan(1e-10);
  });

  it('meshFactory returns a THREE.Group with children', () => {
    const part = createPart('frame', defaultFrame);
    const g = part.meshFactory(defaultFrame);
    expect(g).toBeDefined();
    expect(g.isGroup).toBe(true);
    expect(g.children.length).toBeGreaterThan(0);
  });

  it('colliders returns a non-empty array', () => {
    const part = createPart('frame', defaultFrame);
    const cols = part.colliders(defaultFrame);
    expect(Array.isArray(cols)).toBe(true);
    expect(cols.length).toBeGreaterThan(0);
  });

  it('massG equals weight_g param', () => {
    const part = createPart('frame', defaultFrame);
    expect(part.massG).toBe(defaultFrame.weight_g);
  });
});

// ---------------------------------------------------------------------------
// Arm
// ---------------------------------------------------------------------------

describe('createPart arm', () => {
  const armParams = { length_m: 0.116, weight_g: 15 };

  it('has exactly 1 mountPoint of kind arm_tip', () => {
    const part = createPart('arm', armParams);
    expect(part.mountPoints).toHaveLength(1);
    expect(part.mountPoints[0].kind).toBe('arm_tip');
  });

  it('arm_tip is at [length_m, 0, 0]', () => {
    const part = createPart('arm', armParams);
    const tip = part.mountPoints[0];
    expect(tip.pos[0]).toBeCloseTo(armParams.length_m);
    expect(tip.pos[1]).toBe(0);
    expect(tip.pos[2]).toBe(0);
  });

  it('meshFactory returns a THREE.Group', () => {
    const part = createPart('arm', armParams);
    const g = part.meshFactory(armParams);
    expect(g.isGroup).toBe(true);
    expect(g.children.length).toBeGreaterThan(0);
  });

  it('colliders returns a non-empty array', () => {
    const part = createPart('arm', armParams);
    const cols = part.colliders(armParams);
    expect(cols.length).toBeGreaterThan(0);
  });
});

// ---------------------------------------------------------------------------
// Camera hood
// ---------------------------------------------------------------------------

describe('createPart camera_hood', () => {
  const camParams = { angle_deg: 30, weight_g: 8 };

  it('has no mountPoints (leaf part)', () => {
    const part = createPart('camera_hood', camParams);
    expect(part.mountPoints).toHaveLength(0);
  });

  it('meshFactory returns a THREE.Group', () => {
    const part = createPart('camera_hood', camParams);
    const g = part.meshFactory(camParams);
    expect(g.isGroup).toBe(true);
    expect(g.children.length).toBeGreaterThan(0);
  });

  it('colliders returns a non-empty array', () => {
    const part = createPart('camera_hood', camParams);
    const cols = part.colliders(camParams);
    expect(cols.length).toBeGreaterThan(0);
  });
});

// ---------------------------------------------------------------------------
// Battery
// ---------------------------------------------------------------------------

describe('createPart battery', () => {
  const batParams = { cell_count: 6, capacity_mah: 1300, c_rating: 120, weight_g: 200 };

  it('has no mountPoints (leaf part)', () => {
    const part = createPart('battery', batParams);
    expect(part.mountPoints).toHaveLength(0);
  });

  it('meshFactory returns a THREE.Group', () => {
    const part = createPart('battery', batParams);
    const g = part.meshFactory(batParams);
    expect(g.isGroup).toBe(true);
    expect(g.children.length).toBeGreaterThan(0);
  });

  it('colliders returns a non-empty array', () => {
    const part = createPart('battery', batParams);
    const cols = part.colliders(batParams);
    expect(cols.length).toBeGreaterThan(0);
  });

  it('massG reflects weight_g', () => {
    const part = createPart('battery', batParams);
    expect(part.massG).toBe(200);
  });
});

// ---------------------------------------------------------------------------
// Foot
// ---------------------------------------------------------------------------

describe('createPart foot', () => {
  const footParams = { height_m: 0.01, weight_g: 2 };

  it('has no mountPoints (leaf part)', () => {
    const part = createPart('foot', footParams);
    expect(part.mountPoints).toHaveLength(0);
  });

  it('meshFactory returns a THREE.Group', () => {
    const part = createPart('foot', footParams);
    const g = part.meshFactory(footParams);
    expect(g.isGroup).toBe(true);
  });

  it('colliders returns a sphere', () => {
    const part = createPart('foot', footParams);
    const cols = part.colliders(footParams);
    expect(cols.length).toBeGreaterThan(0);
    expect(cols[0].type).toBe('sphere');
  });
});

// ---------------------------------------------------------------------------
// Unknown type
// ---------------------------------------------------------------------------

describe('createPart unknown type', () => {
  it('throws for an unknown type', () => {
    expect(() => createPart('propeller', {})).toThrow(/Unknown part type/);
  });
});

// ---------------------------------------------------------------------------
// MOUNT_COMPAT and PART_TYPES exports
// ---------------------------------------------------------------------------

describe('MOUNT_COMPAT', () => {
  it('arm_socket maps to arm', () => {
    expect(MOUNT_COMPAT.arm_socket).toBe('arm');
  });
  it('tray maps to battery', () => {
    expect(MOUNT_COMPAT.tray).toBe('battery');
  });
  it('arm_tip maps to foot', () => {
    expect(MOUNT_COMPAT.arm_tip).toBe('foot');
  });
});

describe('PART_TYPES', () => {
  it('exports all 5 part type constants', () => {
    expect(Object.keys(PART_TYPES)).toHaveLength(5);
    expect(PART_TYPES.FRAME).toBe('frame');
    expect(PART_TYPES.ARM).toBe('arm');
    expect(PART_TYPES.CAMERA_HOOD).toBe('camera_hood');
    expect(PART_TYPES.BATTERY).toBe('battery');
    expect(PART_TYPES.FOOT).toBe('foot');
  });
});
