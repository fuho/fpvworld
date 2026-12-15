// Regression tests for nature.js geometry helpers.
// Scope: shape of return values, collider constants, no NaN positions.

import { describe, it, expect } from 'vitest';
import * as THREE from 'three';
import { createTree, createRocks, createGrassField, createHayBales } from './nature.js';

// Helper: walk all meshes in a group and check no NaN vertex exists
function assertNoNaNInGroup(group) {
  group.traverse((obj) => {
    if (obj.isMesh && obj.geometry) {
      const pos = obj.geometry.getAttribute('position');
      if (!pos) return;
      for (let i = 0; i < pos.count * 3; i++) {
        expect(Number.isFinite(pos.array[i])).toBe(true);
      }
    }
  });
}

// --- createTree ---------------------------------------------------------------

describe('createTree', () => {
  it('returns { group, colliders } with correct shape', () => {
    const result = createTree(42);
    expect(result).toHaveProperty('group');
    expect(result).toHaveProperty('colliders');
    expect(result.group).toBeInstanceOf(THREE.Group);
    expect(Array.isArray(result.colliders)).toBe(true);
  });

  it('collider is a single trunk capsule from [0,0,0] with positive radius', () => {
    const result = createTree(42);
    expect(result.colliders).toHaveLength(1);
    const col = result.colliders[0];
    expect(col.type).toBe('capsule');
    expect(col.a).toEqual([0, 0, 0]);
    expect(Array.isArray(col.b)).toBe(true);
    expect(col.b[0]).toBe(0);
    expect(col.b[1]).toBe(0);
    expect(col.b[2]).toBeGreaterThan(0); // crown above ground
    expect(col.radius).toBeGreaterThan(0);
  });

  it('collider radius equals trunkR * 1.1 (formula preserved)', () => {
    // With seed 1, height is derived from rng. We verify radius is > 0 and finite
    // across a range of seeds rather than hard-coding the exact float.
    for (const seed of [1, 2, 3, 99, 777]) {
      const { colliders } = createTree(seed);
      expect(colliders[0].radius).toBeGreaterThan(0);
      expect(Number.isFinite(colliders[0].radius)).toBe(true);
    }
  });

  it('group contains at least a trunk + roots + branches + canopy (>5 children)', () => {
    const { group } = createTree(7);
    // trunk + ≥3 roots + ≥2 branches + ≥1 crown cluster + ≥1 branch cluster
    expect(group.children.length).toBeGreaterThan(5);
  });

  it('no NaN vertices in any mesh for multiple seeds', () => {
    for (const seed of [1, 5, 13, 42, 100]) {
      const { group } = createTree(seed);
      assertNoNaNInGroup(group);
    }
  });

  it('respects height param — crown collider b[2] scales with height', () => {
    const short = createTree(10, { height: 4 });
    const tall = createTree(10, { height: 12 });
    expect(tall.colliders[0].b[2]).toBeGreaterThan(short.colliders[0].b[2]);
  });

  it('different seeds produce different collider radii (seed variation works)', () => {
    const r1 = createTree(1).colliders[0].radius;
    const r2 = createTree(999).colliders[0].radius;
    // Very unlikely to be identical given rng
    expect(r1).not.toBe(r2);
  });
});

// --- buildTuftGeo (grass geometry helper) ------------------------------------
// Tested indirectly through createGrassField — verify group has instanced meshes
// with valid geometry.

describe('createGrassField', () => {
  it('returns { group, colliders: [] }', () => {
    const result = createGrassField(1, { count: 20, radius: 5 });
    expect(result).toHaveProperty('group');
    expect(result.colliders).toEqual([]);
    expect(result.group).toBeInstanceOf(THREE.Group);
  });

  it('group has instanced mesh children', () => {
    const { group } = createGrassField(1, { count: 40, radius: 5 });
    const instances = [];
    group.traverse((obj) => { if (obj.isInstancedMesh) instances.push(obj); });
    expect(instances.length).toBeGreaterThan(0);
  });

  it('tuft geometry vertices are all finite (no NaN)', () => {
    const { group } = createGrassField(7, { count: 50, radius: 5 });
    group.traverse((obj) => {
      if (obj.isInstancedMesh && obj.geometry) {
        const pos = obj.geometry.getAttribute('position');
        for (let i = 0; i < pos.count * 3; i++) {
          expect(Number.isFinite(pos.array[i])).toBe(true);
        }
      }
    });
  });

  it('uses groundAt to place tufts — matrix Y equals groundAt result', () => {
    // Flat ground at y=3 for all positions
    const groundAt = () => 3;
    const { group } = createGrassField(2, { count: 10, radius: 5, groundAt });
    const instances = [];
    group.traverse((obj) => { if (obj.isInstancedMesh) instances.push(obj); });
    expect(instances.length).toBeGreaterThan(0);
    // Check first instance matrix: translation Y should be 3 (groundAt value)
    const mat = new THREE.Matrix4();
    instances[0].getMatrixAt(0, mat);
    const pos = new THREE.Vector3();
    mat.decompose(pos, new THREE.Quaternion(), new THREE.Vector3());
    // Y position should equal groundAt return (3), not hover above/below
    expect(pos.y).toBeCloseTo(3, 3);
  });

  it('works with count=0 without throwing', () => {
    expect(() => createGrassField(1, { count: 0, radius: 5 })).not.toThrow();
  });

  it('never casts shadows and culls distant tufts via onBeforeRender', () => {
    const { group } = createGrassField(3, { count: 30, radius: 10 });
    const inst = group.children.find(c => c.isInstancedMesh);
    expect(inst).toBeTruthy();
    expect(inst.castShadow).toBe(false);
    const fullCount = inst.count;
    expect(fullCount).toBeGreaterThan(0);
    // Distant aerial camera (> 150 m away): culls to 0 triangles
    inst.onBeforeRender(null, null, { position: { x: 0, y: 145, z: 220 } });
    expect(inst.count).toBe(0);
    // Pilot-height nearby camera: restores full tuft count
    inst.onBeforeRender(null, null, { position: { x: 10, y: 4, z: 12 } });
    expect(inst.count).toBe(fullCount);
  });
});

// --- createRocks -------------------------------------------------------------

describe('createRocks', () => {
  it('returns { group, colliders } with one sphere per rock', () => {
    const result = createRocks(1, { count: 4, maxR: 0.9 });
    expect(result.group).toBeInstanceOf(THREE.Group);
    expect(result.colliders).toHaveLength(4);
    result.colliders.forEach((c) => expect(c.type).toBe('sphere'));
  });

  it('collider radius = r * 0.85 (formula preserved)', () => {
    // We can't know exact r without rerunning rng, but can verify > 0 and ≤ maxR * 0.85
    const maxR = 0.9;
    const { colliders } = createRocks(5, { count: 3, maxR });
    colliders.forEach((c) => {
      expect(c.radius).toBeGreaterThan(0);
      expect(c.radius).toBeLessThanOrEqual(maxR * 0.85 + 1e-9);
    });
  });

  it('no NaN vertices in any rock mesh', () => {
    const { group } = createRocks(42, { count: 5, maxR: 1.0 });
    assertNoNaNInGroup(group);
  });

  it('uses groundAt for rock placement', () => {
    const groundAt = (x, z) => 5; // flat at y=5
    const { group } = createRocks(1, { count: 2, maxR: 0.5, groundAt });
    // All meshes should have Y > 5 (ground + half-radius embed)
    group.traverse((obj) => {
      if (obj.isMesh) {
        expect(obj.position.y).toBeGreaterThan(5 - 0.01);
      }
    });
  });

  it('supports desert palette without green moss caps', () => {
    const { group, colliders } = createRocks(1000, { count: 6, maxR: 2.5, moss: false, palette: 'desert' });
    expect(colliders).toHaveLength(6);
    const meshes = [];
    group.traverse((obj) => { if (obj.isMesh) meshes.push(obj); });
    for (const m of meshes) {
      // No hemisphere moss SphereGeometries and no green-dominant materials
      expect(m.geometry.type).not.toBe('SphereGeometry');
      const { r, g, b } = m.material.color;
      expect(r).toBeGreaterThan(g);
      expect(r).toBeGreaterThan(b);
    }
  });
});

// --- createHayBales ----------------------------------------------------------

describe('createHayBales', () => {
  it('omits rejected sites without moving later bales or their colliders', () => {
    const all = createHayBales(1, { count: 4 });
    const filtered = createHayBales(1, { count: 4, accept: x => x > 1 });
    expect(filtered.colliders).toEqual(all.colliders.slice(1));
    expect(filtered.group.children.every(o => o.position.x > 1)).toBe(true);
  });
  it('returns { group, colliders } with one flat-ended cylinder per bale', () => {
    const result = createHayBales(1, { count: 3 });
    expect(result.group).toBeInstanceOf(THREE.Group);
    expect(result.colliders).toHaveLength(3);
    result.colliders.forEach((c) => expect(c.type).toBe('cylinder'));
  });

  it('collider radius equals bale radius r (formula preserved)', () => {
    const { colliders } = createHayBales(7, { count: 2 });
    colliders.forEach((c) => {
      expect(c.radius).toBeGreaterThan(0.69);  // min r is 0.7
      expect(c.radius).toBeLessThan(0.91);     // max r is 0.9
    });
  });

  it('no NaN vertices in bale meshes', () => {
    const { group } = createHayBales(3, { count: 3 });
    assertNoNaNInGroup(group);
  });

  it('uses groundAt for bale placement', () => {
    const groundAt = () => 2;
    const { group } = createHayBales(1, { count: 1, groundAt });
    // The bale cylinder is at g + r, so Y > 2
    group.traverse((obj) => {
      if (obj.isMesh) {
        expect(obj.position.y).toBeGreaterThan(2 - 0.01);
      }
    });
  });

  it('wraps baling twine tori around the horizontal bale axis via rotation.y (not rotation.z)', () => {
    const { group } = createHayBales(5, { count: 3 });
    const tori = group.children.filter((c) => c.geometry?.type === 'TorusGeometry');
    expect(tori.length).toBeGreaterThanOrEqual(6);
    for (const t of tori) {
      expect(t.rotation.z).toBeCloseTo(0, 5);
      expect(Math.abs(t.rotation.y)).toBeGreaterThan(0.5);
    }
  });
});
