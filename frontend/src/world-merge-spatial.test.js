import { expect, it } from 'vitest';
import * as THREE from 'three';
import { mergeStaticMeshes } from './world-merge.js';

it('batches compatible colours locally and preserves indexed and unindexed faces', () => {
  const root = new THREE.Group();
  const box = new THREE.BoxGeometry();
  const dark = new THREE.MeshLambertMaterial({ color: 0x121727 });
  const light = new THREE.MeshLambertMaterial({ color: 0xc7b390 });
  const parent = new THREE.Group();
  parent.position.x = 10;
  root.add(parent);
  parent.add(new THREE.Mesh(box, dark), new THREE.Mesh(box.toNonIndexed(), light));
  const distant = new THREE.Mesh(box, dark);
  distant.position.x = -90;
  root.add(distant);
  const result = mergeStaticMeshes(root, { cellSize: 64 });
  expect(result.children).toHaveLength(2);
  const [near, far] = result.children;
  expect(near.geometry.index.count).toBe(box.index.count * 2);
  expect(near.geometry.attributes.position.count).toBe(24 + 36);
  expect(new THREE.Box3().setFromObject(near).min.x).toBeCloseTo(9.5);
  expect(new THREE.Box3().setFromObject(far).max.x).toBeCloseTo(-89.5);
  expect(near.material.vertexColors).toBe(true);
  expect(near.material.color.getHex()).toBe(0xffffff);
  const colors = near.geometry.attributes.color;
  for (const [index, source] of [[0, dark], [24, light]]) {
    const tint = new THREE.Color().fromBufferAttribute(colors, index);
    expect(tint.getHex()).toBe(source.color.getHex());
  }
  expect(dark.vertexColors).toBe(false);
  expect(box.attributes.color).toBeUndefined();
});

it('keeps lit signs, decals and transparent surfaces out of opaque colour batches', () => {
  const root = new THREE.Group();
  for (const props of [{}, { emissive: 0xff8800 }, { polygonOffset: true }, { transparent: true }]) {
    root.add(new THREE.Mesh(new THREE.BoxGeometry(), new THREE.MeshLambertMaterial(props)));
  }
  const result = mergeStaticMeshes(root, { cellSize: 64 });
  expect(result.children).toHaveLength(4);
  expect(result.children.filter(o => o.material.vertexColors)).toHaveLength(1);
});

it('preserves userData.noMerge animated subtrees and multi-material meshes', () => {
  const root = new THREE.Group();
  const staticMesh = new THREE.Mesh(new THREE.BoxGeometry(), new THREE.MeshLambertMaterial({ color: 0x888888 }));
  const pivot = new THREE.Group();
  pivot.userData.noMerge = true;
  pivot.position.set(12, 8, -4);
  pivot.add(new THREE.Mesh(new THREE.BoxGeometry(), new THREE.MeshLambertMaterial({ color: 0xffee88 })));
  const multi = new THREE.Mesh(new THREE.BoxGeometry(), [
    new THREE.MeshLambertMaterial({ color: 0xff0000 }),
    new THREE.MeshLambertMaterial({ color: 0x00ff00 }),
  ]);
  root.add(staticMesh, pivot, multi);
  const result = mergeStaticMeshes(root, { cellSize: 64 });
  expect(result.children).toContain(pivot);
  expect(result.children).toContain(multi);
  expect(pivot.children).toHaveLength(1);
  expect(pivot.position.x).toBeCloseTo(12);
});

it('batches opaque flatShading Lambert meshes by cell while keeping flatShading intact', () => {
  const root = new THREE.Group();
  const rockA = new THREE.Mesh(
    new THREE.IcosahedronGeometry(1, 0),
    new THREE.MeshLambertMaterial({ color: 0xa66341, flatShading: true }),
  );
  const rockB = new THREE.Mesh(
    new THREE.IcosahedronGeometry(1, 1),
    new THREE.MeshLambertMaterial({ color: 0x8e5236, flatShading: true }),
  );
  const smooth = new THREE.Mesh(
    new THREE.BoxGeometry(),
    new THREE.MeshLambertMaterial({ color: 0x3f7a2e, flatShading: false }),
  );
  root.add(rockA, rockB, smooth);

  const result = mergeStaticMeshes(root, { cellSize: 64 });
  // Two batches in the same cell: one flatShading=true (rockA + rockB), one flatShading=false (smooth).
  expect(result.children).toHaveLength(2);
  const flatBatch = result.children.find(m => m.material.flatShading === true);
  const smoothBatch = result.children.find(m => m.material.flatShading === false);
  expect(flatBatch).toBeTruthy();
  expect(smoothBatch).toBeTruthy();
  expect(flatBatch.material.vertexColors).toBe(true);
  expect(flatBatch.material.color.getHex()).toBe(0xffffff);
  expect(flatBatch.geometry.attributes.position.count).toBe(
    rockA.geometry.attributes.position.count + rockB.geometry.attributes.position.count,
  );
});

it('separates userData.noCastShadow meshes into non-shadow-casting batches', () => {
  const root = new THREE.Group();
  const wall = new THREE.Mesh(new THREE.BoxGeometry(), new THREE.MeshLambertMaterial({ color: 0x999999 }));
  const paint = new THREE.Mesh(new THREE.BoxGeometry(), new THREE.MeshLambertMaterial({ color: 0xffb521 }));
  paint.userData.noCastShadow = true;
  root.add(wall, paint);

  const result = mergeStaticMeshes(root, { cellSize: 64 });
  expect(result.children).toHaveLength(2);
  expect(result.children.filter(m => m.castShadow)).toHaveLength(1);
  expect(result.children.filter(m => !m.castShadow)).toHaveLength(1);
});
