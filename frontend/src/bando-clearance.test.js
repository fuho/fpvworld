// Check the merged Three geometry independently of the serialized collider list.
import { describe, expect, it } from 'vitest';
import * as THREE from 'three';
import { buildBandoLayout } from './bando-layout.js';
import { createWarehouseShell } from './assets/bando.js';
import { createBandoWall } from './assets/freestyle.js';
import { minDistanceToColliders } from './freestyle.js';

describe('Mill Run clearance', () => {
  const { group, colliders, debug } = buildBandoLayout();
  const gap = debug.roofOpening;
  group.updateMatrixWorld(true);
  function ray(x, y) {
    return new THREE.Raycaster(new THREE.Vector3(x, 11, -y), new THREE.Vector3(0, -1, 0), 0, 3.2)
      .intersectObject(group, true);
  }
  it('keeps the dive clear across the full opening, including the former centre rail', () => {
    expect(gap.width).toBe(8);
    expect(gap.depth).toBe(8);
    for (const x of [0, ...[-3.9, -2, 0, 2, 3.9].map(dx => gap.x + dx)]) {
      for (const dy of [-3.9, -2, 0, 2, 3.9]) {
        const y = gap.y + dy;
        expect(ray(x, y)).toHaveLength(0);
        for (let z = 8; z <= 10; z += 0.1) {
          expect(minDistanceToColliders({ x, y, z }, colliders, 0.09)).toBe(Infinity);
        }
      }
    }
  });

  it('matches collision to the four raised edges and solid slab at launch', () => {
    for (const [dx, dy] of [[4.14, 0], [-4.14, 0], [0, -4.14], [0, 4.14]]) {
      const x = gap.x + dx, y = gap.y + dy;
      expect(ray(x, y)[0].point.y).toBeGreaterThan(9.8);
      expect(minDistanceToColliders({ x, y, z: 9.79 }, colliders)).toBe(0);
    }
    expect(ray(-3.5, 0).length).toBeGreaterThan(0);
    expect(minDistanceToColliders({ x: -3.5, y: 0, z: 9.1 }, colliders)).toBe(0);
  });

  it('does not place a rail or curb through a seeded hole on smaller warehouses', () => {
    for (const seed of [1, 8, 24, 42]) {
      const asset = createWarehouseShell(seed, { w: 10, d: 15, wallH: 8, roofH: 0 });
      const { x, y, width, depth } = asset.roofOpening;
      for (const pos of asset.colliders.filter(c => c.type === 'box' && c.center[2] > 7.5)) {
        const [cx, cy] = pos.center, [hx, hy] = pos.half;
        expect(Math.abs(cx - x) - hx >= width/2 - 1e-6 ||
          Math.abs(cy - y) - hy >= depth/2 - 1e-6).toBe(true);
      }
    }
  });

  it('slalom reveals leave both approaches as wide as the clear collider bore', () => {
    for (const seed of [40, 41, 42, 43]) {
      const wall = createBandoWall(seed);
      wall.group.updateMatrixWorld(true);
      for (const side of [-1, 1]) for (const x of [-0.95, 0, 0.95]) for (const height of [0.05, 1, 1.95]) {
        const start = new THREE.Vector3(x, wall.opening.sill + height, side);
        const sightline = new THREE.Raycaster(start, new THREE.Vector3(0, 0, -side), 0, 2);
        expect(sightline.intersectObject(wall.group, true), 'wall ' + seed).toHaveLength(0);
      }
    }
  });
});
