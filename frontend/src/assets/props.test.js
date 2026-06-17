/**
 * props.test.js — Shape / contract tests for the four new procedural generators.
 *
 * We verify that every generator:
 *  1. Returns { group, colliders }.
 *  2. group is a THREE object (has .add / .isObject3D / .children).
 *  3. colliders is an array of objects with a 'type' field.
 *  4. Specific collider shapes match expectations.
 *
 * THREE is fully available (vitest environment = jsdom, THREE is a real module).
 */

import { describe, it, expect } from 'vitest';
import { createCrate, createFencePanel, createLampPost, createTyreStack } from './props.js';

// ---------------------------------------------------------------------------
// Helpers
// ---------------------------------------------------------------------------

function isGroup(obj) {
  // THREE.Group or THREE.InstancedMesh — has .children array
  return obj != null && Array.isArray(obj.children);
}

function hasColliders(result) {
  return Array.isArray(result.colliders);
}

// ---------------------------------------------------------------------------
// createCrate
// ---------------------------------------------------------------------------

describe('createCrate', () => {
  it('returns { group, colliders }', () => {
    const r = createCrate(1);
    expect(r).toHaveProperty('group');
    expect(r).toHaveProperty('colliders');
  });

  it('group has children', () => {
    const { group } = createCrate(1);
    expect(isGroup(group)).toBe(true);
    expect(group.children.length).toBeGreaterThan(0);
  });

  it('has exactly one box collider', () => {
    const { colliders } = createCrate(1);
    expect(colliders).toHaveLength(1);
    expect(colliders[0].type).toBe('box');
  });

  it('box collider has center and half', () => {
    const { colliders } = createCrate(1);
    const col = colliders[0];
    expect(Array.isArray(col.center)).toBe(true);
    expect(col.center).toHaveLength(3);
    expect(Array.isArray(col.half)).toBe(true);
    expect(col.half).toHaveLength(3);
  });

  it('collider half extents are positive', () => {
    const { colliders } = createCrate(42);
    const [hx, hy, hz] = colliders[0].half;
    expect(hx).toBeGreaterThan(0);
    expect(hy).toBeGreaterThan(0);
    expect(hz).toBeGreaterThan(0);
  });

  it('respects custom size', () => {
    const small = createCrate(1, { size: 0.5 });
    const large = createCrate(1, { size: 3 });
    // Larger size → larger collider half extents
    expect(large.colliders[0].half[0]).toBeGreaterThan(small.colliders[0].half[0]);
  });
});

// ---------------------------------------------------------------------------
// createFencePanel
// ---------------------------------------------------------------------------

describe('createFencePanel', () => {
  it('returns { group, colliders }', () => {
    const r = createFencePanel(1);
    expect(r).toHaveProperty('group');
    expect(r).toHaveProperty('colliders');
  });

  it('group has children', () => {
    const { group } = createFencePanel(1);
    expect(isGroup(group)).toBe(true);
    expect(group.children.length).toBeGreaterThan(0);
  });

  it('has at least as many capsule colliders as posts', () => {
    const panels = 3;
    const { colliders } = createFencePanel(1, { panels });
    const postColliders = colliders.filter(c => c.type === 'capsule');
    expect(postColliders.length).toBe(panels + 1);   // panels + 1 posts
  });

  it('has box colliders for rails', () => {
    const { colliders } = createFencePanel(1, { panels: 2 });
    const boxColliders = colliders.filter(c => c.type === 'box');
    // 2 rails per panel × 2 panels = 4 box colliders
    expect(boxColliders.length).toBe(4);
  });

  it('is deterministic for the same seed', () => {
    const a = createFencePanel(7);
    const b = createFencePanel(7);
    expect(a.colliders).toEqual(b.colliders);
  });
});

// ---------------------------------------------------------------------------
// createLampPost
// ---------------------------------------------------------------------------

describe('createLampPost', () => {
  it('returns { group, colliders }', () => {
    const r = createLampPost(1);
    expect(r).toHaveProperty('group');
    expect(r).toHaveProperty('colliders');
  });

  it('group has children', () => {
    const { group } = createLampPost(1);
    expect(isGroup(group)).toBe(true);
    expect(group.children.length).toBeGreaterThan(0);
  });

  it('has exactly one capsule collider (the pole)', () => {
    const { colliders } = createLampPost(1);
    expect(colliders).toHaveLength(1);
    expect(colliders[0].type).toBe('capsule');
  });

  it('pole collider reaches from ground to near the top', () => {
    const height = 5;
    const { colliders } = createLampPost(1, { height });
    const col = colliders[0];
    // physics frame: a[2] ≈ 0 (ground), b[2] ≈ height
    expect(col.a[2]).toBeCloseTo(0, 0);
    expect(col.b[2]).toBeCloseTo(height, 0);
  });

  it('respects custom height', () => {
    const r = createLampPost(1, { height: 8 });
    expect(r.colliders[0].b[2]).toBeCloseTo(8, 0);
  });
});

// ---------------------------------------------------------------------------
// createTyreStack
// ---------------------------------------------------------------------------

describe('createTyreStack', () => {
  it('returns { group, colliders }', () => {
    const r = createTyreStack(1);
    expect(r).toHaveProperty('group');
    expect(r).toHaveProperty('colliders');
  });

  it('group has as many children as tyres', () => {
    const count = 4;
    const { group } = createTyreStack(1, { count });
    expect(group.children.length).toBe(count);
  });

  it('has one sphere collider per tyre', () => {
    const count = 3;
    const { colliders } = createTyreStack(1, { count });
    expect(colliders).toHaveLength(count);
    for (const col of colliders) {
      expect(col.type).toBe('sphere');
    }
  });

  it('colliders are stacked (increasing z in physics frame = increasing height)', () => {
    const { colliders } = createTyreStack(1, { count: 3 });
    const zVals = colliders.map(c => c.center[2]);
    for (let i = 1; i < zVals.length; i++) {
      expect(zVals[i]).toBeGreaterThan(zVals[i - 1]);
    }
  });

  it('is deterministic for the same seed', () => {
    const a = createTyreStack(5, { count: 3 });
    const b = createTyreStack(5, { count: 3 });
    expect(a.colliders).toEqual(b.colliders);
  });
});
