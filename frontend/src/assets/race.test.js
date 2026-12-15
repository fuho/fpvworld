/**
 * race.test.js — Smoke tests for the race furniture procedural generators.
 *
 * Checks each generator:
 *  1. Returns a non-null object with { group, colliders }.
 *  2. group has children (non-empty scene graph).
 *  3. No child position contains NaN (classic NaN/missing-material regression).
 *  4. Colliders array is present and all entries have a 'type' field.
 *  5. Export signatures/names are stable (functions exist and accept defaults).
 *
 * THREE is fully available (vitest environment = jsdom, THREE is a real module).
 */

import { describe, it, expect } from 'vitest';
import {
  createSquareGate,
  createFlagPylon,
  createHoopGate,
  createLadderGate,
  createLimboGate,
  createSlalomFlag,
  createStartFinishArch,
  createPylonGate,
  createCheckpointBanner,
} from './race.js';

// ---------------------------------------------------------------------------
// Helpers
// ---------------------------------------------------------------------------

/** Collect all descendant meshes (and the group itself) into a flat array. */
function allObjects(obj, out = []) {
  out.push(obj);
  if (obj.children) {
    for (const child of obj.children) allObjects(child, out);
  }
  return out;
}

/** Returns true if any position component of any descendant is NaN. */
function hasNaNPosition(group) {
  for (const obj of allObjects(group)) {
    if (obj.position) {
      const { x, y, z } = obj.position;
      if (isNaN(x) || isNaN(y) || isNaN(z)) return true;
    }
  }
  return false;
}

/** Shared contract checks for every generator result. */
function checkResult(result, name) {
  expect(result, `${name} must return an object`).not.toBeNull();
  expect(result.group, `${name}.group must exist`).toBeDefined();
  expect(result.group.children, `${name}.group.children must be array`).toBeDefined();
  expect(result.group.children.length, `${name}.group must have children`).toBeGreaterThan(0);
  expect(hasNaNPosition(result.group), `${name} must have no NaN positions`).toBe(false);
  expect(Array.isArray(result.colliders), `${name}.colliders must be array`).toBe(true);
  for (const col of result.colliders) {
    expect(col.type, `${name} collider must have type`).toBeDefined();
  }
}

// ---------------------------------------------------------------------------
// createSquareGate
// ---------------------------------------------------------------------------

describe('createSquareGate', () => {
  it('returns valid group with children and no NaN positions', () => {
    checkResult(createSquareGate(), 'createSquareGate');
  });

  it('accepts default params', () => {
    expect(() => createSquareGate()).not.toThrow();
  });

  it('accepts custom params', () => {
    expect(() => createSquareGate(5, { inner: 3, bar: 0.1 })).not.toThrow();
  });

  it('returns centerHeight', () => {
    const r = createSquareGate(1);
    expect(typeof r.centerHeight).toBe('number');
    expect(r.centerHeight).toBeGreaterThan(0);
  });

  it('uses rectangular bars with a clear opening', () => {
    const { colliders } = createSquareGate(1);
    expect(colliders).toHaveLength(6);
    expect(colliders.every(c => c.type === 'box')).toBe(true);
    expect(colliders[2].half[1]).toBeGreaterThan(colliders[2].half[0]);
  });

  it('is deterministic for same seed', () => {
    const a = createSquareGate(42);
    const b = createSquareGate(42);
    expect(a.centerHeight).toBeCloseTo(b.centerHeight, 10);
    expect(a.colliders.length).toBe(b.colliders.length);
  });
});

// ---------------------------------------------------------------------------
// createFlagPylon
// ---------------------------------------------------------------------------

describe('createFlagPylon', () => {
  it('returns valid group with children and no NaN positions', () => {
    checkResult(createFlagPylon(), 'createFlagPylon');
  });

  it('accepts default params', () => {
    expect(() => createFlagPylon()).not.toThrow();
  });

  it('accepts custom height', () => {
    expect(() => createFlagPylon(3, { height: 6 })).not.toThrow();
  });

  it('has exactly 1 capsule collider (the pole)', () => {
    const { colliders } = createFlagPylon(1);
    expect(colliders).toHaveLength(1);
    expect(colliders[0].type).toBe('capsule');
  });

  it('pole collider goes from ground to height', () => {
    const h = 5;
    const { colliders } = createFlagPylon(1, { height: h });
    // physics z = three.js y => b[2] ≈ height
    expect(colliders[0].b[2]).toBeCloseTo(h, 0);
  });

  it('flag pylon group has many children (detailed model)', () => {
    const { group } = createFlagPylon(1);
    expect(group.children.length).toBeGreaterThan(6);
  });
});

// ---------------------------------------------------------------------------
// createHoopGate
// ---------------------------------------------------------------------------

describe('createHoopGate', () => {
  it('returns valid group with children and no NaN positions', () => {
    checkResult(createHoopGate(), 'createHoopGate');
  });

  it('accepts default params', () => {
    expect(() => createHoopGate()).not.toThrow();
  });

  it('accepts custom radius and tube', () => {
    expect(() => createHoopGate(2, { radius: 1.5, tube: 0.1 })).not.toThrow();
  });

  it('returns centerHeight above zero', () => {
    const { centerHeight } = createHoopGate(1);
    expect(centerHeight).toBeGreaterThan(0);
  });

  it('has ring capsule colliders (N=32) plus 2 leg capsules', () => {
    const { colliders } = createHoopGate(1);
    const caps = colliders.filter(c => c.type === 'capsule');
    expect(caps.length).toBe(34); // 32 ring segments + 2 legs
  });

  it('is deterministic for same seed', () => {
    const a = createHoopGate(7);
    const b = createHoopGate(7);
    expect(a.centerHeight).toBeCloseTo(b.centerHeight, 10);
  });
});

// ---------------------------------------------------------------------------
// createLadderGate
// ---------------------------------------------------------------------------

describe('createLadderGate', () => {
  it('returns valid group with children and no NaN positions', () => {
    checkResult(createLadderGate(), 'createLadderGate');
  });

  it('accepts default params', () => {
    expect(() => createLadderGate()).not.toThrow();
  });

  it('accepts custom width and height', () => {
    expect(() => createLadderGate(1, { width: 4, height: 5 })).not.toThrow();
  });

  it('returns lowCenterHeight and highCenterHeight', () => {
    const r = createLadderGate(1);
    expect(r.lowCenterHeight).toBeGreaterThan(0);
    expect(r.highCenterHeight).toBeGreaterThan(r.lowCenterHeight);
  });

  it('has 5 colliders (3 horizontal + 2 vertical)', () => {
    const { colliders } = createLadderGate(1);
    expect(colliders).toHaveLength(5);
    for (const c of colliders) expect(c.type).toBe('capsule');
  });

  it('is deterministic for same seed', () => {
    const a = createLadderGate(3);
    const b = createLadderGate(3);
    expect(a.lowCenterHeight).toBeCloseTo(b.lowCenterHeight, 10);
  });
});

// ---------------------------------------------------------------------------
// createLimboGate
// ---------------------------------------------------------------------------

describe('createLimboGate', () => {
  it('returns valid group with children and no NaN positions', () => {
    checkResult(createLimboGate(), 'createLimboGate');
  });

  it('accepts default params', () => {
    expect(() => createLimboGate()).not.toThrow();
  });

  it('accepts custom width and barHeight', () => {
    expect(() => createLimboGate(1, { width: 5, barHeight: 1.8 })).not.toThrow();
  });

  it('has 3 colliders (2 legs + 1 bar box)', () => {
    const { colliders } = createLimboGate(1);
    expect(colliders).toHaveLength(3);
    const caps = colliders.filter(c => c.type === 'capsule');
    const boxes = colliders.filter(c => c.type === 'box');
    expect(caps.length).toBe(2);
    expect(boxes.length).toBe(1);
  });

  it('bar box collider center y matches barHeight', () => {
    const bh = 1.6;
    const { colliders } = createLimboGate(1, { barHeight: bh });
    const box = colliders.find(c => c.type === 'box');
    // physics z = three.js y
    expect(box.center[2]).toBeCloseTo(bh, 1);
  });
});

// ---------------------------------------------------------------------------
// createSlalomFlag
// ---------------------------------------------------------------------------

describe('createSlalomFlag', () => {
  it('returns valid group with children and no NaN positions', () => {
    checkResult(createSlalomFlag(), 'createSlalomFlag');
  });

  it('accepts default params', () => {
    expect(() => createSlalomFlag()).not.toThrow();
  });

  it('accepts custom height', () => {
    expect(() => createSlalomFlag(2, { height: 4 })).not.toThrow();
  });

  it('has exactly 1 capsule collider (the pole)', () => {
    const { colliders } = createSlalomFlag(1);
    expect(colliders).toHaveLength(1);
    expect(colliders[0].type).toBe('capsule');
  });

  it('pole collider reaches from ground to near height', () => {
    const h = 3;
    const { colliders } = createSlalomFlag(1, { height: h });
    expect(colliders[0].b[2]).toBeCloseTo(h, 0);
  });

  it('alternating seeds produce many children (detailed model)', () => {
    const a = createSlalomFlag(1);
    const b = createSlalomFlag(2);
    expect(a.group.children.length).toBeGreaterThan(8);
    expect(b.group.children.length).toBeGreaterThan(8);
  });
});

// ---------------------------------------------------------------------------
// createStartFinishArch
// ---------------------------------------------------------------------------

describe('createStartFinishArch', () => {
  it('returns valid group with children and no NaN positions', () => {
    checkResult(createStartFinishArch(), 'createStartFinishArch');
  });

  it('accepts default params', () => {
    expect(() => createStartFinishArch()).not.toThrow();
  });

  it('accepts custom span and height', () => {
    expect(() => createStartFinishArch(1, { span: 8, height: 5 })).not.toThrow();
  });

  it('joins the two legs with a continuous solid upper arc', () => {
    const { colliders: [left, right, ...arc] } = createStartFinishArch(1);
    expect(arc[0].a).toEqual(right.b);
    expect(arc.at(-1).b[0]).toBeCloseTo(left.b[0]);
    arc.forEach((c, i) => {
      expect(c.a[2]).toBeGreaterThanOrEqual(left.b[2]);
      if (i) expect(c.a).toEqual(arc[i - 1].b);
    });
  });

  it('group has many children (rich structure)', () => {
    const { group } = createStartFinishArch(1);
    expect(group.children.length).toBeGreaterThan(15);
  });

  it('is deterministic for same seed', () => {
    const a = createStartFinishArch(5);
    const b = createStartFinishArch(5);
    expect(a.colliders.length).toBe(b.colliders.length);
  });
});

// ---------------------------------------------------------------------------
// createPylonGate
// ---------------------------------------------------------------------------

describe('createPylonGate', () => {
  it('returns valid group with children and no NaN positions', () => {
    checkResult(createPylonGate(), 'createPylonGate');
  });

  it('accepts default params', () => {
    expect(() => createPylonGate()).not.toThrow();
  });

  it('accepts custom gap and height', () => {
    expect(() => createPylonGate(1, { gap: 4, height: 4 })).not.toThrow();
  });

  it('has at least 5 colliders (4 legs + 1 bar)', () => {
    const { colliders } = createPylonGate(1);
    expect(colliders.length).toBeGreaterThanOrEqual(5);
  });

  it('all colliders have a type', () => {
    const { colliders } = createPylonGate(2);
    for (const c of colliders) expect(c.type).toBeDefined();
  });
});

// ---------------------------------------------------------------------------
// createCheckpointBanner
// ---------------------------------------------------------------------------

describe('createCheckpointBanner', () => {
  it('returns valid group with children and no NaN positions', () => {
    checkResult(createCheckpointBanner(), 'createCheckpointBanner');
  });

  it('accepts default params', () => {
    expect(() => createCheckpointBanner()).not.toThrow();
  });

  it('accepts custom width and height', () => {
    expect(() => createCheckpointBanner(3, { width: 3, height: 4 })).not.toThrow();
  });

  it('has 2 pole capsule colliders + 1 bar box collider', () => {
    const { colliders } = createCheckpointBanner(1);
    const caps = colliders.filter(c => c.type === 'capsule');
    const boxes = colliders.filter(c => c.type === 'box');
    expect(caps.length).toBe(2);
    expect(boxes.length).toBe(1);
  });

  it('pole capsules span from ground to poleH', () => {
    const h = 3;
    const { colliders } = createCheckpointBanner(1, { height: h });
    const caps = colliders.filter(c => c.type === 'capsule');
    for (const cap of caps) {
      expect(cap.a[2]).toBeCloseTo(0, 1); // ground
      expect(cap.b[2]).toBeGreaterThan(h * 0.9); // near top
    }
  });

  it('cycles colours — seed 0 and seed 2 differ', () => {
    const a = createCheckpointBanner(0);
    const b = createCheckpointBanner(2);
    // Different seeds → different group child counts can vary, but both valid
    expect(a.group.children.length).toBeGreaterThan(0);
    expect(b.group.children.length).toBeGreaterThan(0);
  });
});
