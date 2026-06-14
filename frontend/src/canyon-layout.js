import * as THREE from 'three';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import {
  createTree, createRocks, createFlagPylon, createSquareGate, createHoopGate,
  createDiveTube, placeColliders, makeRng,
} from './world-assets.js';
import {
  createConcreteColumn, createDebrisPile,
} from './assets/bando.js';

function mergeStaticMeshes(root) {
  root.updateMatrixWorld(true);
  const buckets = new Map();
  const keepers = [];
  root.traverse((o) => {
    if (o.isInstancedMesh || o.isLine) { keepers.push(o); return; }
    if (!o.isMesh) return;
    const m = o.material;
    const key = [m.type, m.color?.getHexString(), m.transparent, m.opacity, m.side, m.flatShading].join('|');
    let bucket = buckets.get(key);
    if (!bucket) { bucket = { material: m, geos: [] }; buckets.set(key, bucket); }
    const g = o.geometry.index ? o.geometry.toNonIndexed() : o.geometry.clone();
    g.applyMatrix4(o.matrixWorld);
    for (const name of Object.keys(g.attributes)) {
      if (name !== 'position' && name !== 'normal') g.deleteAttribute(name);
    }
    bucket.geos.push(g);
  });
  const merged = new THREE.Group();
  for (const { material, geos } of buckets.values()) {
    const mesh = new THREE.Mesh(mergeGeometries(geos, false), material);
    mesh.castShadow = true; mesh.receiveShadow = true; mesh.matrixAutoUpdate = false;
    merged.add(mesh);
  }
  for (const k of keepers) {
    k.matrixWorld.decompose(k.position, k.quaternion, k.scale);
    merged.add(k);
  }
  return merged;
}

export function buildCanyonLayout(_terrain = null) {
  const root = new THREE.Group();
  const colliders = [];

  function put(asset, px, py, z = 0, yaw = 0, scale = 1) {
    asset.group.position.set(px, z, -py);
    asset.group.rotation.y = yaw;
    asset.group.scale.setScalar(scale);
    root.add(asset.group);
    colliders.push(...placeColliders(asset.colliders, [px, py, z], yaw, scale));
  }

  // Canyon corridor gates (winding S-shape)
  const gates = [
    { px: 0, py: -80, yaw: 0, type: 'hoop', seed: 1 },
    { px: 15, py: -50, yaw: 0.4, type: 'square', seed: 2 },
    { px: -10, py: -20, yaw: -0.3, type: 'hoop', seed: 3 },
    { px: 5, py: 10, yaw: 0.2, type: 'square', seed: 4 },
    { px: -15, py: 40, yaw: -0.4, type: 'hoop', seed: 5 },
    { px: 0, py: 70, yaw: 0, type: 'square', seed: 6 },
  ];
  gates.forEach((g) => {
    const asset = g.type === 'hoop' ? createHoopGate(g.seed) : createSquareGate(g.seed);
    put(asset, g.px, g.py, 3, g.yaw);
  });

  // Flag pylons marking corridor edges
  const leftEdge = [];
  const rightEdge = [];
  for (let i = 0; i < 12; i++) {
    const py = -90 + i * 15;
    leftEdge.push({ px: -8, py, seed: 10 + i });
    rightEdge.push({ px: 8, py, seed: 26 + i });
  }
  leftEdge.forEach((f) => put(createFlagPylon(f.seed), f.px, f.py));
  rightEdge.forEach((f) => put(createFlagPylon(f.seed), f.px, f.py));

  // Tree groves (golden-ratio scatter)
  const groves = [
    { cx: -30, cy: -60, count: 20, radius: 25, seedBase: 100, scale: 0.8 },
    { cx: 30, cy: -40, count: 20, radius: 22, seedBase: 200, scale: 1.0 },
    { cx: -25, cy: 20, count: 15, radius: 18, seedBase: 300, scale: 0.95 },
    { cx: 25, cy: 50, count: 15, radius: 20, seedBase: 400, scale: 1.0 },
    { cx: 0, cy: 90, count: 18, radius: 22, seedBase: 500, scale: 0.9 },
    { cx: 0, cy: -100, count: 18, radius: 20, seedBase: 600, scale: 0.95 },
    { cx: -60, cy: 10, count: 12, radius: 16, seedBase: 700, scale: 0.85 },
    { cx: 60, cy: -30, count: 12, radius: 14, seedBase: 800, scale: 0.9 },
  ];

  groves.forEach((grove) => {
    for (let i = 0; i < grove.count; i++) {
      const a = i * 2.39996;
      const r = Math.sqrt((i + 0.5) / grove.count) * grove.radius;
      const px = grove.cx + Math.cos(a) * r;
      const py = grove.cy + Math.sin(a) * r;
      const scale = grove.scale + (i % 3) * 0.15;
      put(createTree(grove.seedBase + i), px, py, 0, a * 0.3, scale);
    }
  });

  // Rock formations along corridor
  const rocks = [
    { px: -15, py: -70, seed: 1000, count: 5, maxR: 2.5 },
    { px: 20, py: -55, seed: 1001, count: 4, maxR: 2.0 },
    { px: -20, py: -10, seed: 1002, count: 6, maxR: 3.0 },
    { px: 15, py: 25, seed: 1003, count: 5, maxR: 2.2 },
    { px: -18, py: 60, seed: 1004, count: 4, maxR: 1.8 },
    { px: 22, py: 75, seed: 1005, count: 5, maxR: 2.5 },
    { px: -40, py: 50, seed: 1010, count: 4, maxR: 2.3 },
    { px: 40, py: 50, seed: 1011, count: 4, maxR: 2.3 },
    { px: -40, py: -50, seed: 1012, count: 4, maxR: 2.1 },
    { px: 40, py: -50, seed: 1013, count: 4, maxR: 2.1 },
  ];
  rocks.forEach((r) => put(createRocks(r.seed, { count: r.count, maxR: r.maxR }), r.px, r.py));

  // Dive tube in center clearing
  put(createDiveTube(50), 0, 0, 0, Math.PI / 2);

  // Concrete columns (ruined structure)
  put(createConcreteColumn(6, 2000), -5, -5);
  put(createConcreteColumn(6, 2001), 5, -5);
  put(createConcreteColumn(6, 2002), -5, 5);
  put(createConcreteColumn(6, 2003), 5, 5);

  // Debris scatter
  put(createDebrisPile(3000), -8, 8);
  put(createDebrisPile(3001), 8, -8);

  return { group: mergeStaticMeshes(root), colliders, debug: { colliderCount: colliders.length } };
}
