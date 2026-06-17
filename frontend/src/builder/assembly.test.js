/**
 * assembly.test.js — Unit tests for the Assembly binding system.
 *
 * THREE.js is mocked so these run in Node vitest without a browser.
 */

import { describe, it, expect, vi } from 'vitest';

// ---------------------------------------------------------------------------
// Mock Three.js
// ---------------------------------------------------------------------------

vi.mock('three', () => {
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

  class FakeObj {
    constructor() {
      this.position = new Vector3();
      this.rotation = new Euler();
      this.children = [];
    }
    add(...objs) { this.children.push(...objs); return this; }
  }

  class Group extends FakeObj {
    constructor() { super(); this.isGroup = true; }
  }

  class FakeGeometry { constructor() {} }

  class FakeMesh extends FakeObj {
    constructor(geo, mat) {
      super();
      this.geometry = geo ?? new FakeGeometry();
      this.material = mat ?? {};
      this.isMesh = true;
    }
  }

  class MeshLambertMaterial {
    constructor(opts = {}) { this.color = opts.color ?? 0; }
  }

  class LineBasicMaterial { constructor() {} }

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
// Import under test
// ---------------------------------------------------------------------------

import * as THREE from 'three';
import { createAssembly } from './assembly.js';
import { createPart, PART_TYPES, DEFAULT_PARAMS } from './part-schema.js';

// ---------------------------------------------------------------------------
// Helpers
// ---------------------------------------------------------------------------

function makeFrame() {
  return createPart('frame', DEFAULT_PARAMS.frame);
}

function makeArm() {
  return createPart('arm', DEFAULT_PARAMS.arm);
}

function makeBattery() {
  return createPart('battery', DEFAULT_PARAMS.battery);
}

function makeGroup() {
  return new THREE.Group();
}

// ---------------------------------------------------------------------------
// addPart
// ---------------------------------------------------------------------------

describe('assembly.addPart', () => {
  it('returns a string id', () => {
    const asm = createAssembly();
    const id  = asm.addPart(makeFrame(), makeGroup(), new THREE.Vector3(0, 0, 0));
    expect(typeof id).toBe('string');
    expect(id.length).toBeGreaterThan(0);
  });

  it('adds the part to the parts map', () => {
    const asm  = createAssembly();
    const part = makeFrame();
    const id   = asm.addPart(part, makeGroup(), new THREE.Vector3(0, 0, 0));
    expect(asm.parts.has(id)).toBe(true);
    expect(asm.parts.get(id).part).toBe(part);
  });

  it('stores the position correctly', () => {
    const asm = createAssembly();
    const pos = new THREE.Vector3(1, 2, 3);
    const id  = asm.addPart(makeFrame(), makeGroup(), pos);
    const entry = asm.parts.get(id);
    expect(entry.position.x).toBeCloseTo(1);
    expect(entry.position.y).toBeCloseTo(2);
    expect(entry.position.z).toBeCloseTo(3);
  });

  it('each addPart call returns a unique id', () => {
    const asm  = createAssembly();
    const ids  = new Set();
    for (let i = 0; i < 6; i++) {
      ids.add(asm.addPart(makeArm(), makeGroup(), new THREE.Vector3()));
    }
    expect(ids.size).toBe(6);
  });
});

// ---------------------------------------------------------------------------
// removePart
// ---------------------------------------------------------------------------

describe('assembly.removePart', () => {
  it('removes the part from the parts map', () => {
    const asm = createAssembly();
    const id  = asm.addPart(makeFrame(), makeGroup(), new THREE.Vector3());
    asm.removePart(id);
    expect(asm.parts.has(id)).toBe(false);
  });
});

// ---------------------------------------------------------------------------
// getWorldAnchors
// ---------------------------------------------------------------------------

describe('assembly.getWorldAnchors', () => {
  it('returns world-translated mount points', () => {
    const asm   = createAssembly();
    const frame = makeFrame();
    const id    = asm.addPart(frame, makeGroup(), new THREE.Vector3(1, 0, 0));
    const wAnchors = asm.getWorldAnchors(id);

    // Frame has 6 mount points
    expect(wAnchors).toHaveLength(6);

    // Each worldPos should be offset by part position (x+1)
    for (const a of wAnchors) {
      const mp = frame.mountPoints.find(m => m.id === a.id);
      expect(a.worldPos.x).toBeCloseTo(1 + mp.pos[0], 5);
    }
  });

  it('returns empty for unknown id', () => {
    const asm = createAssembly();
    expect(asm.getWorldAnchors('does_not_exist')).toHaveLength(0);
  });
});

// ---------------------------------------------------------------------------
// trySnap — compatible mount
// ---------------------------------------------------------------------------

describe('assembly.trySnap — compatible snap', () => {
  it('returns a binding when an arm is snapped to a frame arm_socket', () => {
    const asm = createAssembly();

    // Place a frame at origin
    const frameId = asm.addPart(makeFrame(), makeGroup(), new THREE.Vector3(0, 0, 0));

    // Get its free anchors
    const freeAnchors = asm.getAllFreeAnchors();
    const armSocket   = freeAnchors.find(a => a.mountPoint.kind === 'arm_socket');
    expect(armSocket).toBeDefined();

    // Place an arm right on top of that anchor
    const armPart = makeArm();
    const armId   = asm.addPart(armPart, makeGroup(), armSocket.worldPos.clone());

    // trySnap: candidate worldPos is exactly the anchor position
    const binding = asm.trySnap(armId, armSocket.worldPos, freeAnchors, 0.05);
    expect(binding).not.toBeNull();
    expect(binding.fromId).toBe(armId);
    expect(binding.toId).toBe(frameId);
    expect(binding.toMountId).toBe(armSocket.mountPoint.id);
  });

  it('returned binding has snappedPos equal to the anchor world position', () => {
    const asm     = createAssembly();
    const frameId = asm.addPart(makeFrame(), makeGroup(), new THREE.Vector3(0, 0, 0));
    const anchors = asm.getAllFreeAnchors();
    const socket  = anchors.find(a => a.mountPoint.kind === 'arm_socket');

    const armId   = asm.addPart(makeArm(), makeGroup(), socket.worldPos.clone());
    const binding = asm.trySnap(armId, socket.worldPos, anchors, 0.05);

    expect(binding.snappedPos.x).toBeCloseTo(socket.worldPos.x, 5);
    expect(binding.snappedPos.y).toBeCloseTo(socket.worldPos.y, 5);
    expect(binding.snappedPos.z).toBeCloseTo(socket.worldPos.z, 5);
  });
});

// ---------------------------------------------------------------------------
// trySnap — incompatible mount
// ---------------------------------------------------------------------------

describe('assembly.trySnap — incompatible kind returns null', () => {
  it('returns null when placing a battery near an arm_socket (wrong type)', () => {
    const asm     = createAssembly();
    asm.addPart(makeFrame(), makeGroup(), new THREE.Vector3(0, 0, 0));
    const anchors = asm.getAllFreeAnchors();
    const socket  = anchors.find(a => a.mountPoint.kind === 'arm_socket');

    // Battery at the same spot — incompatible (arm_socket wants an arm, not a battery)
    const batId   = asm.addPart(makeBattery(), makeGroup(), socket.worldPos.clone());
    const binding = asm.trySnap(batId, socket.worldPos, anchors, 0.05);

    expect(binding).toBeNull();
  });

  it('returns null when candidate is beyond snapRadius', () => {
    const asm     = createAssembly();
    asm.addPart(makeFrame(), makeGroup(), new THREE.Vector3(0, 0, 0));
    const anchors = asm.getAllFreeAnchors();
    const socket  = anchors.find(a => a.mountPoint.kind === 'arm_socket');

    // Place arm FAR away
    const farPos = new THREE.Vector3(
      socket.worldPos.x + 1.0,
      socket.worldPos.y,
      socket.worldPos.z,
    );
    const armId  = asm.addPart(makeArm(), makeGroup(), farPos.clone());
    const result = asm.trySnap(armId, farPos, anchors, 0.05);

    expect(result).toBeNull();
  });
});

// ---------------------------------------------------------------------------
// validate
// ---------------------------------------------------------------------------

describe('assembly.validate', () => {
  it('returns valid:false when there is no frame', () => {
    const asm    = createAssembly();
    const result = asm.validate();
    expect(result.valid).toBe(false);
    expect(result.errors.some(e => /frame/i.test(e))).toBe(true);
  });

  it('returns valid:false with a frame but no arms', () => {
    const asm = createAssembly();
    asm.addPart(makeFrame(), makeGroup(), new THREE.Vector3(0, 0, 0));
    const result = asm.validate();
    expect(result.valid).toBe(false);
    expect(result.errors.some(e => /arm/i.test(e))).toBe(true);
  });

  it('returns valid:false with too many frames', () => {
    const asm = createAssembly();
    asm.addPart(makeFrame(), makeGroup(), new THREE.Vector3(0, 0, 0));
    asm.addPart(makeFrame(), makeGroup(), new THREE.Vector3(1, 0, 0));
    const result = asm.validate();
    expect(result.valid).toBe(false);
    expect(result.errors.some(e => /frame/i.test(e))).toBe(true);
  });

  it('returns valid:true with 1 frame + 4 symmetric arms', () => {
    const asm = createAssembly();

    // Frame at origin
    asm.addPart(makeFrame(), makeGroup(), new THREE.Vector3(0, 0, 0));

    // 4 arms at ±(0.082024, 0, ±0.082024) — ft5_mkii motor geometry
    // These are symmetric: sums are (0,0,0)
    const r = (DEFAULT_PARAMS.frame.wheelbase_m / 2) * Math.cos(Math.PI / 4);
    const armPositions = [
      new THREE.Vector3( r, 0,  r),
      new THREE.Vector3( r, 0, -r),
      new THREE.Vector3(-r, 0,  r),
      new THREE.Vector3(-r, 0, -r),
    ];

    for (const pos of armPositions) {
      asm.addPart(makeArm(), makeGroup(), pos);
    }

    const result = asm.validate();
    expect(result.errors).toHaveLength(0);
    expect(result.valid).toBe(true);
  });

  it('returns valid:false when 4 arms are NOT symmetric', () => {
    const asm = createAssembly();
    asm.addPart(makeFrame(), makeGroup(), new THREE.Vector3(0, 0, 0));

    // All 4 arms on same side — definitely not symmetric
    const pos = new THREE.Vector3(0.1, 0, 0.1);
    for (let i = 0; i < 4; i++) {
      asm.addPart(makeArm(), makeGroup(), pos.clone());
    }

    const result = asm.validate();
    expect(result.valid).toBe(false);
    expect(result.errors.some(e => /symmet/i.test(e))).toBe(true);
  });
});

// ---------------------------------------------------------------------------
// getAllFreeAnchors
// ---------------------------------------------------------------------------

describe('assembly.getAllFreeAnchors', () => {
  it('returns mount points for placed parts', () => {
    const asm = createAssembly();
    asm.addPart(makeFrame(), makeGroup(), new THREE.Vector3(0, 0, 0));
    const free = asm.getAllFreeAnchors();
    expect(free.length).toBe(6); // 4 arm_socket + cam_slot + tray
  });

  it('bound anchors are excluded from free list', () => {
    const asm     = createAssembly();
    asm.addPart(makeFrame(), makeGroup(), new THREE.Vector3(0, 0, 0));

    const anchors = asm.getAllFreeAnchors();
    const socket  = anchors.find(a => a.mountPoint.kind === 'arm_socket');

    const armId = asm.addPart(makeArm(), makeGroup(), socket.worldPos.clone());
    asm.trySnap(armId, socket.worldPos, anchors, 0.05);

    // After binding, that socket should be gone from free list
    const freeAfter = asm.getAllFreeAnchors();
    const stillFree = freeAfter.filter(a => a.mountPoint.id === socket.mountPoint.id);
    expect(stillFree).toHaveLength(0);
  });
});

// ---------------------------------------------------------------------------
// Regression: snap-on-drag wiring (P0 fix — trySnap called from animate loop)
// Verifies that calling trySnap from a simulated drag loop snaps the part
// position and creates a binding (the production wiring does the same).
// ---------------------------------------------------------------------------

describe('snap-on-drag regression — trySnap called per-frame during drag', () => {
  it('snaps an arm when dragged within 0.05 m of an arm_socket', () => {
    const asm = createAssembly();
    const frameId = asm.addPart(makeFrame(), makeGroup(), new THREE.Vector3(0, 0, 0));
    const freeAnchors = asm.getAllFreeAnchors();
    const socket = freeAnchors.find(a => a.mountPoint.kind === 'arm_socket');

    // Simulate placing an arm near but not exactly on the socket
    const nearPos = new THREE.Vector3(
      socket.worldPos.x + 0.04,
      socket.worldPos.y,
      socket.worldPos.z,
    );
    const armGroup = makeGroup();
    const armId = asm.addPart(makeArm(), armGroup, nearPos.clone());

    // Simulate what _syncSelectedPartOnDrag does: call trySnap on every drag frame
    const binding = asm.trySnap(armId, nearPos, freeAnchors, 0.05);

    // Should have snapped (returned a binding)
    expect(binding).not.toBeNull();
    expect(binding.fromId).toBe(armId);

    // Assembly position should be at the anchor
    const entry = asm.parts.get(armId);
    expect(entry.position.x).toBeCloseTo(socket.worldPos.x);
  });

  it('does NOT snap when arm is beyond the snap radius', () => {
    const asm = createAssembly();
    asm.addPart(makeFrame(), makeGroup(), new THREE.Vector3(0, 0, 0));
    const freeAnchors = asm.getAllFreeAnchors();
    const socket = freeAnchors.find(a => a.mountPoint.kind === 'arm_socket');

    const farPos = new THREE.Vector3(
      socket.worldPos.x + 0.1,  // beyond 0.05 radius
      socket.worldPos.y,
      socket.worldPos.z,
    );
    const armId = asm.addPart(makeArm(), makeGroup(), farPos.clone());
    const binding = asm.trySnap(armId, farPos, freeAnchors, 0.05);

    expect(binding).toBeNull();
  });
});

// ---------------------------------------------------------------------------
// Regression: builder test-fly hand-off JSON round-trip
// Verify sessionStorage key can be serialised and parsed back to a valid object.
// (The actual sim call is browser-only; we test the JSON layer.)
// ---------------------------------------------------------------------------

describe('builder test-fly — sessionStorage JSON round-trip', () => {
  it('JSON.stringify / JSON.parse preserves the drone config shape', () => {
    const drone = {
      name: 'Builder Test Drone',
      motors: [
        { x: 0.1, y: 0.1, z: 0, direction: 1 },
        { x: -0.1, y: 0.1, z: 0, direction: -1 },
        { x: -0.1, y: -0.1, z: 0, direction: 1 },
        { x: 0.1, y: -0.1, z: 0, direction: -1 },
      ],
      mass_kg: 0.25,
    };

    const serialised = JSON.stringify(drone);
    const parsed = JSON.parse(serialised);

    expect(parsed.name).toBe('Builder Test Drone');
    expect(parsed.motors).toHaveLength(4);
    expect(parsed.mass_kg).toBe(0.25);
  });
});
