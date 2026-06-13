import * as THREE from 'three';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import {
  createBuilding, createContainer, createFence, createRocks, createBarrels,
  createPallets, createDumpster, createTrafficCones, createBandoWall, createDiveTube,
  createSquareGate, createHoopGate, createFlagPylon, placeColliders, makeRng,
} from './world-assets.js';
import {
  createConcreteColumn, createMetalGirder, createWarehouseShell,
  createRustedPipe, createDebrisPile,
} from './assets/bando.js';

// Flat industrial bando scene — abandoned warehouse complex on a dead-flat
// concrete slab. No terrain heightmap; everything sits at z = 0.
// Physics frame: x east, y north, z up.
// three.js frame: position.set(px, z, -py).
// Compound footprint: roughly 200 × 200 m, centred on the origin.

// ---------------------------------------------------------------------------
// Mesh optimisation — collapse static layout into one mesh per material bucket
// (verbatim copy from world-layout.js).
// ---------------------------------------------------------------------------
function mergeStaticMeshes(root) {
  root.updateMatrixWorld(true);
  const buckets = new Map();
  const keepers = [];
  root.traverse((o) => {
    if (o.isInstancedMesh || o.isLine) {
      keepers.push(o);
      return;
    }
    if (!o.isMesh) return;
    const m = o.material;
    // Bucket by visual properties, not material identity: several
    // generators construct an identical material per call (hay, flags,
    // lamps) and those should still land in one draw call.
    const key = [m.type, m.color?.getHexString(), m.transparent, m.opacity, m.side, m.flatShading].join('|');
    let bucket = buckets.get(key);
    if (!bucket) {
      bucket = { material: m, geos: [] };
      buckets.set(key, bucket);
    }
    // Geometries are shared across meshes (wheels, gate bars), so always
    // work on a copy; non-indexed everywhere makes the merge uniform.
    const g = o.geometry.index ? o.geometry.toNonIndexed() : o.geometry.clone();
    g.applyMatrix4(o.matrixWorld);
    // Only position + normal survive: no layout material uses uv, and the
    // attribute sets must match across a bucket for mergeGeometries.
    for (const name of Object.keys(g.attributes)) {
      if (name !== 'position' && name !== 'normal') g.deleteAttribute(name);
    }
    bucket.geos.push(g);
  });

  const merged = new THREE.Group();
  for (const { material, geos } of buckets.values()) {
    const mesh = new THREE.Mesh(mergeGeometries(geos, false), material);
    mesh.castShadow = true;
    mesh.receiveShadow = true;
    mesh.matrixAutoUpdate = false;
    merged.add(mesh);
  }
  for (const k of keepers) {
    // Re-parenting flattens the (identity-rooted) ancestor chain into the
    // object's own transform.
    k.matrixWorld.decompose(k.position, k.quaternion, k.scale);
    merged.add(k);
  }
  return merged;
}

// ---------------------------------------------------------------------------
// Build the bando world layout.
// ---------------------------------------------------------------------------
export function buildBandoLayout(_terrain = null) {
  const root = new THREE.Group();
  const colliders = [];

  // Place an asset at physics position (px east, py north, z up).
  // three.js frame: Y-up, x east, z = -py (south).
  function put(asset, px, py, z = 0, yaw = 0, scale = 1) {
    asset.group.position.set(px, z, -py);
    asset.group.rotation.y = yaw;
    asset.group.scale.setScalar(scale);
    root.add(asset.group);
    colliders.push(...placeColliders(asset.colliders, [px, py, z], yaw, scale));
  }

  // -------------------------------------------------------------------------
  // Main warehouse shell
  // -------------------------------------------------------------------------
  // 40 m east-west, 60 m north-south, 9 m wall height.
  // Long axis runs north-south (along py/depth), yaw = 0.
  // roofH = 0 because the shell manages its own roof geometry internally.
  const warehouse = createWarehouseShell(1, { w: 40, d: 60, wallH: 9, roofH: 0 });
  put(warehouse, 0, 0, 0, 0);

  // -------------------------------------------------------------------------
  // Concrete columns inside the warehouse — 2 rows of 4
  // -------------------------------------------------------------------------
  // Row at px = -10 (west colonnade).
  const colPYs = [-20, -7, 7, 20];
  for (let i = 0; i < colPYs.length; i++) {
    const col = createConcreteColumn(10 + i, { height: 8.5, radius: 0.35 });
    put(col, -10, colPYs[i], 0);
  }
  // Row at px = +10 (east colonnade).
  for (let i = 0; i < colPYs.length; i++) {
    const col = createConcreteColumn(14 + i, { height: 8.5, radius: 0.35 });
    put(col, 10, colPYs[i], 0);
  }

  // -------------------------------------------------------------------------
  // Race obstacles inside the warehouse
  // -------------------------------------------------------------------------

  // Hoop gates — fly through at 4 m altitude.
  put(createHoopGate(20, { radius: 2 }), 0, -15, 4, 0);
  put(createHoopGate(21, { radius: 2 }), 0,  15, 4, 0);

  // Low square gate in the dead centre.
  put(createSquareGate(30), 0, 0, 0, 0);

  // Bando walls as in-building slalom obstacles.
  put(createBandoWall(40), -8,  -8, 0,  0.3);
  put(createBandoWall(41),  8,   8, 0, -0.3);
  put(createBandoWall(42), -12,  5, 0,  1.0);
  put(createBandoWall(43),  14, -12, 0,  0.8);

  // Metal girders — suspended horizontally as course obstacles.
  // Girder local origin is at the left end / bottom flange; we lift them via z.
  // Girder 1: spans east-west (yaw = PI/2 rotates local Z → physics X), length 12.
  const girder1 = createMetalGirder(50, { length: 12, height: 0.4, width: 0.3 });
  girder1.group.position.set(-5, 2.5, 25);   // three.js: px=-5, z=2.5, -py=-25→py=25
  girder1.group.rotation.y = Math.PI / 2;
  root.add(girder1.group);
  colliders.push(...placeColliders(girder1.colliders, [-5, -25, 2.5], Math.PI / 2, 1));

  // Girder 2: parallel, opposite side of warehouse.
  const girder2 = createMetalGirder(51, { length: 12, height: 0.4, width: 0.3 });
  girder2.group.position.set(5, 2.5, -25);   // py=25 → -py=-25
  girder2.group.rotation.y = Math.PI / 2;
  root.add(girder2.group);
  colliders.push(...placeColliders(girder2.colliders, [5, 25, 2.5], Math.PI / 2, 1));

  // Girder 3: shorter, higher, crosswise in the centre — makes a nice limbo bar.
  const girder3 = createMetalGirder(52, { length: 8, height: 0.4, width: 0.3 });
  girder3.group.position.set(0, 4, 0);
  girder3.group.rotation.y = 0;
  root.add(girder3.group);
  colliders.push(...placeColliders(girder3.colliders, [0, 0, 4], 0, 1));

  // -------------------------------------------------------------------------
  // Exterior compound — chain-link perimeter fence (100 × 80 m rectangle)
  // -------------------------------------------------------------------------
  // Fence runs are placed at their west/south corner in physics frame.
  // createFence local origin is at one end of the fence line.

  // North side (py = 40): runs east, length 100 m.
  put(createFence(1, { length: 100, height: 2.2 }), -50, 40, 0, 0);
  // South side (py = -40): runs east, length 100 m.
  put(createFence(2, { length: 100, height: 2.2 }), -50, -40, 0, 0);
  // East side (px = 50): runs north, length 80 m — yaw PI/2 rotates fence along py.
  put(createFence(3, { length: 80, height: 2.2 }), 50, -40, 0, Math.PI / 2);
  // West side (px = -50): runs north, length 80 m.
  put(createFence(4, { length: 80, height: 2.2 }), -50, -40, 0, Math.PI / 2);

  // -------------------------------------------------------------------------
  // Containers near east wall
  // -------------------------------------------------------------------------
  // Ground-level containers.
  put(createContainer(5),  35, -10, 0, 0);
  put(createContainer(6),  35, -17, 0, 0);
  // Stacked container (ISO height ≈ 2.59 m).
  put(createContainer(7),  35, -10, 2.59, 0);

  // -------------------------------------------------------------------------
  // Debris piles
  // -------------------------------------------------------------------------
  put(createDebrisPile(20, { count: 10, spread: 2.5 }), -30,  10, 0, 0);
  put(createDebrisPile(21, { count: 8,  spread: 2.0 }),  25,  20, 0, 0);

  // -------------------------------------------------------------------------
  // Dumpsters
  // -------------------------------------------------------------------------
  put(createDumpster(60), -25, -15, 0, 0.4);
  put(createDumpster(61),  25, -20, 0, -0.2);
  put(createDumpster(62), -22,  25, 0, 1.1);

  // -------------------------------------------------------------------------
  // Scattered barrels
  // -------------------------------------------------------------------------
  put(createBarrels(70, { count: 4 }),  18, -25, 0, 0);
  put(createBarrels(71, { count: 3 }), -18,  30, 0, 0.6);
  put(createBarrels(72, { count: 5 }),  30,  15, 0, -0.3);
  put(createBarrels(73, { count: 3 }), -28, -28, 0, 0.9);

  // -------------------------------------------------------------------------
  // Pallets
  // -------------------------------------------------------------------------
  put(createPallets(80, { count: 6 }),  20,  10, 0, 0.2);
  put(createPallets(81, { count: 5 }), -20, -10, 0, -0.5);

  // -------------------------------------------------------------------------
  // Traffic cones — marking an imaginary runway approach from the south
  // -------------------------------------------------------------------------
  put(createTrafficCones(90, { count: 3 }), -3, -35, 0, 0);
  put(createTrafficCones(91, { count: 3 }),  0, -35, 0, 0);
  put(createTrafficCones(92, { count: 3 }),  3, -35, 0, 0);

  // -------------------------------------------------------------------------
  // Rusted pipes lying on the ground — scattered around the compound
  // -------------------------------------------------------------------------
  put(createRustedPipe(110, { length: 5, radius: 0.08 }),  15,  30, 0, 0.3);
  put(createRustedPipe(111, { length: 6, radius: 0.10 }), -15,  30, 0, -0.5);
  put(createRustedPipe(112, { length: 4, radius: 0.08 }),  15, -30, 0, 1.2);
  put(createRustedPipe(113, { length: 7, radius: 0.09 }), -15, -30, 0, -0.8);

  // -------------------------------------------------------------------------
  // Flag pylons at compound corners — beacon / visual landmarks
  // -------------------------------------------------------------------------
  put(createFlagPylon(100, { height: 5 }), -45,  35, 0, 0);
  put(createFlagPylon(101, { height: 5 }),  45,  35, 0, 0);
  put(createFlagPylon(102, { height: 5 }), -45, -35, 0, 0);
  put(createFlagPylon(103, { height: 5 }),  45, -35, 0, 0);

  // -------------------------------------------------------------------------
  // Return
  // -------------------------------------------------------------------------
  return {
    group: mergeStaticMeshes(root),
    colliders,
    debug: { colliderCount: colliders.length },
  };
}
