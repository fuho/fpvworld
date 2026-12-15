import * as THREE from 'three';
import { describe, expect, it } from 'vitest';
import { readFileSync } from 'node:fs';
import { initSync, WasmSimulation } from '../../rust/pkg/fpv_physics.js';
import { REG } from './asset-catalog.js';
import { buildColliderGroup, inspectAsset, meshStats } from './asset-inspection.js';
import * as assets from './world-assets.js';

initSync({ module: readFileSync(new URL('../../rust/pkg/fpv_physics_bg.wasm', import.meta.url)) });

describe('asset library', () => {
  it('covers the generator barrel once and installs every collider in the real simulator', () => {
    expect(REG.map(e => e.fn).sort()).toEqual(Object.keys(assets).filter(k => k.startsWith('create')).sort());
    const sim = new WasmSimulation();
    try {
      for (const e of REG) for (const seed of [1, 2, 255]) {
        const { group, colliders } = e.make(seed);
        expect(sim.set_world_colliders(JSON.stringify(colliders)), e.fn).toBe(colliders.length);
        const preview = buildColliderGroup(colliders);
        const stats = inspectAsset(group, preview);
        expect(stats.overlay.components, e.fn).toBe(colliders.length);
        expect(stats.model.components, e.fn).toBeGreaterThan(0);
        // Coarse regression check for protruding shapes. Does not guarantee
        // an exact match to the internal surfaces of a concave model.
        expect(stats.excess, e.fn + ' seed ' + seed).toBeLessThan(0.25);
      }
    } finally { sim.free(); }
  });

  it('rotates box corners in the same direction as the physics placement', () => {
    const yaw = 0.7;
    const [shape] = assets.placeColliders([
      { type: 'box', center: [1, 2, 3], half: [4, 1, 2], yaw: 0 },
    ], [10, 20, 30], yaw, 2);
    const mesh = buildColliderGroup([shape]).children[0];
    const corner = mesh.localToWorld(new THREE.Vector3(8, 4, -2));
    const expected = new THREE.Vector3(10 + 10 * Math.cos(yaw) - 6 * Math.sin(yaw),
      40, -20 - 10 * Math.sin(yaw) - 6 * Math.cos(yaw));
    expect(corner.distanceTo(expected)).toBeLessThan(1e-6);
  });

  it('scales both pipe radii and leaves the bore empty through the whole preview', () => {
    const shapes = assets.placeColliders(assets.createPipeTunnel().colliders, [0, 0, 0], 0, 2);
    expect(shapes[0].inner_radius).toBeCloseTo(3.2);
    const overlay = buildColliderGroup(shapes);
    const ray = new THREE.Raycaster(new THREE.Vector3(0, 3.44, 10), new THREE.Vector3(0, 0, -1));
    overlay.updateMatrixWorld(true);
    expect(ray.intersectObject(overlay)).toHaveLength(0);
    ray.ray.origin.x = 3.33;
    expect(ray.intersectObject(overlay).length).toBeGreaterThan(0);
  });

  it('counts indexed, unindexed and instanced triangles separately from components', () => {
    const group = new THREE.Group(), mat = new THREE.MeshBasicMaterial();
    group.add(new THREE.Mesh(new THREE.BoxGeometry(), mat));
    group.add(new THREE.Mesh(new THREE.BoxGeometry().toNonIndexed(), mat));
    group.add(new THREE.InstancedMesh(new THREE.BoxGeometry(), mat, 4));
    expect(meshStats(group)).toEqual({
      triangles: 72, components: 3, instances: 6, vertices: 156, materials: 1,
    });
  });
});
