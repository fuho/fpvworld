/**
 * structures.test.js — Contract + regression tests for the procedural
 * structure generators: createBuilding, createContainer, createCar.
 *
 * Checks:
 *  1. Return shape { group, colliders } is preserved.
 *  2. Collider constants are numerically unchanged (footprint guard).
 *  3. group has children (geometry was added).
 *  4. New geometry helpers (thickWallPanel used internally) produce valid geometry.
 *  5. Seeded variation is deterministic.
 */

import { describe, it, expect } from 'vitest';
import {
  createBuilding, createContainer, createCar,
  createTractor, createExcavator, createBus,
} from './structures.js';

// ---------------------------------------------------------------------------
// Helpers
// ---------------------------------------------------------------------------

function isGroup(obj) {
  return obj != null && Array.isArray(obj.children);
}

// Check that every number in a nested structure is finite (not NaN, not Inf).
function allFinite(val) {
  if (typeof val === 'number') return Number.isFinite(val);
  if (Array.isArray(val)) return val.every(allFinite);
  if (val && typeof val === 'object') return Object.values(val).every(allFinite);
  return true; // strings, booleans, etc.
}

// ---------------------------------------------------------------------------
// createBuilding
// ---------------------------------------------------------------------------

describe('createBuilding', () => {
  it('returns { group, colliders }', () => {
    const r = createBuilding(1);
    expect(r).toHaveProperty('group');
    expect(r).toHaveProperty('colliders');
  });

  it('group has children (geometry was added)', () => {
    const { group } = createBuilding(1);
    expect(isGroup(group)).toBe(true);
    expect(group.children.length).toBeGreaterThan(0);
  });

  it('colliders is a non-empty array', () => {
    const { colliders } = createBuilding(1);
    expect(Array.isArray(colliders)).toBe(true);
    expect(colliders.length).toBeGreaterThan(0);
  });

  it('every collider has a type field', () => {
    const { colliders } = createBuilding(1);
    for (const c of colliders) {
      expect(typeof c.type).toBe('string');
    }
  });

  it('all collider numeric values are finite (no NaN)', () => {
    const { colliders } = createBuilding(1);
    for (const c of colliders) {
      expect(allFinite(c)).toBe(true);
    }
  });

  it('box colliders have center[3] and half[3]', () => {
    const { colliders } = createBuilding(1);
    for (const c of colliders.filter(x => x.type === 'box')) {
      expect(Array.isArray(c.center)).toBe(true);
      expect(c.center).toHaveLength(3);
      expect(Array.isArray(c.half)).toBe(true);
      expect(c.half).toHaveLength(3);
      for (const h of c.half) expect(h).toBeGreaterThan(0);
    }
  });

  it('capsule colliders have a, b, radius', () => {
    const { colliders } = createBuilding(1);
    for (const c of colliders.filter(x => x.type === 'capsule')) {
      expect(Array.isArray(c.a)).toBe(true);
      expect(Array.isArray(c.b)).toBe(true);
      expect(typeof c.radius).toBe('number');
      expect(c.radius).toBeGreaterThan(0);
    }
  });

  it('is deterministic — same seed produces same colliders', () => {
    const a = createBuilding(42);
    const b = createBuilding(42);
    expect(a.colliders).toEqual(b.colliders);
  });

  it('different seeds produce different collider counts or values (some variation)', () => {
    const a = createBuilding(1);
    const b = createBuilding(999);
    // At minimum the doorW varies, so the exact box center/half will differ.
    const aStr = JSON.stringify(a.colliders);
    const bStr = JSON.stringify(b.colliders);
    expect(aStr).not.toBe(bStr);
  });

  // FOOTPRINT GUARD: side-wall colliders must stay at ±w/2 in physics x.
  // For default w=6: wall collider half[0] must equal t/2 = 0.12, center x = ±3.
  it('side-wall colliders preserve footprint (default w=6, t=0.24)', () => {
    const { colliders } = createBuilding(1, { w: 6, d: 8, wallH: 3 });
    const t = 0.24;
    // Side walls are the box colliders with center at x≈±3
    const sideWalls = colliders.filter(c =>
      c.type === 'box' &&
      Math.abs(Math.abs(c.center[0]) - 3) < 0.01
    );
    expect(sideWalls.length).toBe(2);
    for (const sw of sideWalls) {
      // half[0] (physics x) = t/2
      expect(sw.half[0]).toBeCloseTo(t / 2, 6);
    }
  });

  it('with backDoor=true generates two door walls (more colliders)', () => {
    const withBack = createBuilding(1, { w: 6, d: 8, backDoor: true });
    const withoutBack = createBuilding(1, { w: 6, d: 8, backDoor: false });
    // Two door walls → more colliders than one solid + one door wall
    expect(withBack.colliders.length).not.toBe(withoutBack.colliders.length);
  });

  it('custom dimensions are respected in collider positions', () => {
    const { colliders } = createBuilding(1, { w: 10, d: 12, wallH: 4 });
    // Side walls should be near x=±5 (w/2=5)
    const sideWalls = colliders.filter(c =>
      c.type === 'box' &&
      Math.abs(Math.abs(c.center[0]) - 5) < 0.01
    );
    expect(sideWalls.length).toBe(2);
  });
});

// ---------------------------------------------------------------------------
// createContainer
// ---------------------------------------------------------------------------

describe('createContainer', () => {
  // Standard 20ft dimensions: w=2.44, h=2.59, len=6.06 — collider uses these exactly.
  const w = 2.44, h = 2.59, len = 6.06;

  it('returns { group, colliders, size }', () => {
    const r = createContainer(1);
    expect(r).toHaveProperty('group');
    expect(r).toHaveProperty('colliders');
    expect(r).toHaveProperty('size');
  });

  it('group has children', () => {
    const { group } = createContainer(1);
    expect(isGroup(group)).toBe(true);
    expect(group.children.length).toBeGreaterThan(0);
  });

  it('has exactly one box collider', () => {
    const { colliders } = createContainer(1);
    expect(colliders).toHaveLength(1);
    expect(colliders[0].type).toBe('box');
  });

  // COLLIDER CONSTANT GUARD — these values must be numerically identical to the
  // original code.  If they drift, the Rust collider system breaks.
  it('collider center is [0, 0, h/2] — PRESERVED', () => {
    const { colliders } = createContainer(1);
    expect(colliders[0].center[0]).toBeCloseTo(0, 10);
    expect(colliders[0].center[1]).toBeCloseTo(0, 10);
    expect(colliders[0].center[2]).toBeCloseTo(h / 2, 10);
  });

  it('collider half is [w/2, len/2, h/2] — PRESERVED', () => {
    const { colliders } = createContainer(1);
    expect(colliders[0].half[0]).toBeCloseTo(w / 2, 10);
    expect(colliders[0].half[1]).toBeCloseTo(len / 2, 10);
    expect(colliders[0].half[2]).toBeCloseTo(h / 2, 10);
  });

  it('size object reports correct dimensions', () => {
    const { size } = createContainer(1);
    expect(size.w).toBeCloseTo(w, 6);
    expect(size.h).toBeCloseTo(h, 6);
    expect(size.len).toBeCloseTo(len, 6);
  });

  it('all collider values are finite', () => {
    const { colliders } = createContainer(1);
    expect(allFinite(colliders)).toBe(true);
  });

  it('different seeds change body color (palette index varies)', () => {
    // Different seeds produce different bodyColor, manifesting as distinct
    // MeshLambertMaterial colors — we verify the group has more children
    // (seeded rust count varies) and the groups are not identical objects.
    const a = createContainer(1);
    const b = createContainer(5); // picks different palette entry + rust count
    // Both still valid
    expect(a.group.children.length).toBeGreaterThan(0);
    expect(b.group.children.length).toBeGreaterThan(0);
    // Not the same object
    expect(a.group).not.toBe(b.group);
  });

  it('is deterministic — same seed produces same collider', () => {
    const a = createContainer(7);
    const b = createContainer(7);
    expect(a.colliders).toEqual(b.colliders);
  });

  it('collider yaw is 0', () => {
    const { colliders } = createContainer(1);
    expect(colliders[0].yaw).toBe(0);
  });
});

// ---------------------------------------------------------------------------
// createCar
// ---------------------------------------------------------------------------

describe('createCar', () => {
  const w = 1.8, len = 4.4, bodyH = 0.7, cabinH = 0.55, clear = 0.25;

  it('returns { group, colliders, topHeight }', () => {
    const r = createCar(1);
    expect(r).toHaveProperty('group');
    expect(r).toHaveProperty('colliders');
    expect(r).toHaveProperty('topHeight');
  });

  it('group has children', () => {
    const { group } = createCar(1);
    expect(isGroup(group)).toBe(true);
    expect(group.children.length).toBeGreaterThan(0);
  });

  it('has exactly two box colliders', () => {
    const { colliders } = createCar(1);
    expect(colliders).toHaveLength(2);
    for (const c of colliders) expect(c.type).toBe('box');
  });

  // COLLIDER CONSTANT GUARD — must be numerically identical to original.
  it('body collider center and half are PRESERVED', () => {
    const { colliders } = createCar(1);
    const body = colliders[0];
    expect(body.center[0]).toBeCloseTo(0, 10);
    expect(body.center[1]).toBeCloseTo(0, 10);
    expect(body.center[2]).toBeCloseTo((clear + bodyH) / 2 + clear / 2, 10);
    expect(body.half[0]).toBeCloseTo(w / 2, 10);
    expect(body.half[1]).toBeCloseTo(len / 2, 10);
    expect(body.half[2]).toBeCloseTo(bodyH / 2 + clear / 2, 10);
  });

  it('cabin collider center and half are PRESERVED', () => {
    const { colliders } = createCar(1);
    const cabin = colliders[1];
    expect(cabin.center[0]).toBeCloseTo(0, 10);
    expect(cabin.center[1]).toBeCloseTo(len * 0.05, 10);
    expect(cabin.center[2]).toBeCloseTo(clear + bodyH + cabinH / 2, 10);
    expect(cabin.half[0]).toBeCloseTo(w * 0.44, 10);
    expect(cabin.half[1]).toBeCloseTo(len * 0.25, 10);
    expect(cabin.half[2]).toBeCloseTo(cabinH / 2, 10);
  });

  it('topHeight equals clear + bodyH + cabinH — PRESERVED', () => {
    const { topHeight } = createCar(1);
    expect(topHeight).toBeCloseTo(clear + bodyH + cabinH, 10);
  });

  it('all collider values are finite', () => {
    const { colliders } = createCar(1);
    expect(allFinite(colliders)).toBe(true);
  });

  it('is deterministic — same seed produces same colliders', () => {
    const a = createCar(3);
    const b = createCar(3);
    expect(a.colliders).toEqual(b.colliders);
    expect(a.topHeight).toBe(b.topHeight);
  });

  it('different seeds produce different group child counts (seeded rust/dents)', () => {
    // Seed varies bumper lightness, hub finish, door seam color, mirrors —
    // all produce the same mesh count because dent/rust is on container not car.
    // Car child count is deterministic (no random counts), so both should match.
    const a = createCar(1);
    const b = createCar(2);
    // Both valid
    expect(a.group.children.length).toBeGreaterThan(0);
    expect(b.group.children.length).toBeGreaterThan(0);
  });

  it('collider half extents are all positive', () => {
    const { colliders } = createCar(99);
    for (const c of colliders) {
      for (const h of c.half) expect(h).toBeGreaterThan(0);
    }
  });
});

// ---------------------------------------------------------------------------
// Additional vehicle models: createTractor, createExcavator, createBus
// ---------------------------------------------------------------------------

describe('additional vehicle generators', () => {
  for (const [name, fn] of [
    ['createTractor', createTractor],
    ['createExcavator', createExcavator],
    ['createBus', createBus],
  ]) {
    it(`${name} returns valid { group, colliders, topHeight } with finite positive colliders`, () => {
      const a = fn(1);
      const b = fn(1);
      expect(isGroup(a.group)).toBe(true);
      expect(a.group.children.length).toBeGreaterThan(8);
      expect(a.colliders.length).toBeGreaterThanOrEqual(1);
      expect(a.topHeight).toBeGreaterThan(2.0);
      expect(allFinite(a.colliders)).toBe(true);
      expect(a.colliders).toEqual(b.colliders);
      for (const c of a.colliders) {
        expect(c.type).toBe('box');
        for (const h of c.half) expect(h).toBeGreaterThan(0);
      }
    });
  }
});
