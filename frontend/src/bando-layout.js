import * as THREE from 'three';
import {
  createContainer, createFence, createBarrels,
  createPallets, createDumpster, createTrafficCones, createBandoWall,
  createFlagPylon, createSmokestack, createCrane, createExcavator,
  createBus, createCar, createPipeTunnel, placeColliders,
} from './world-assets.js';
import {
  createConcreteColumn, createMetalGirder, createWarehouseShell,
  createRustedPipe, createDebrisPile,
} from './assets/bando.js';
import { mesh } from './assets/_kit.js';
import { mergeStaticMeshes } from './world-merge.js';

// Flat industrial bando scene — abandoned warehouse complex on a dead-flat
// concrete slab. No terrain heightmap; everything sits at z = 0.
// Physics frame: x east, y north, z up.
// three.js frame: position.set(px, z, -py).
// Compound footprint: roughly 200 × 200 m, centred on the origin.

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
  const colPYs = [-20, -7, 7, 20];
  const yellow = new THREE.MeshLambertMaterial({ color: 0xffb521 });
  const black = new THREE.MeshLambertMaterial({ color: 0x24262a });
  const lamp = new THREE.MeshBasicMaterial({ color: 0xfff5dc });
  const seam = new THREE.MeshLambertMaterial({ color: 0x686663 });
  // Saw cuts in the concrete and a safety lane through the loading doors
  // (stagger X/Z strips by 2mm in Y so crossings never Z-fight).
  for (let x = -18; x <= 18; x += 6) {
    root.add(mesh(new THREE.BoxGeometry(0.028, 0.005, 60), seam, x, 0.004, 0));
  }
  for (let y = -30; y <= 30; y += 6) {
    root.add(mesh(new THREE.BoxGeometry(40, 0.005, 0.028), seam, 0, 0.007, -y));
  }
  for (const side of [-1, 1]) {
    root.add(mesh(new THREE.BoxGeometry(0.16, 0.006, 64), yellow, side * 6.5, 0.012, 0));
    for (let y = -27; y <= 27; y += 9) {
      root.add(mesh(new THREE.BoxGeometry(12, 0.006, 0.12), yellow, side * 13.5, 0.015, -y));
    }
  }
  for (const [i, y] of colPYs.entries()) {
    // The girders sit on the column heads, spanning the full warehouse.
    put(createMetalGirder(100 + i, { length: 40, height: 0.5, width: 0.46 }), 0, y, 8.5, Math.PI / 2);
    for (const side of [-1, 1]) {
      const col = createConcreteColumn(10 + i + (side > 0 ? 4 : 0), { height: 8.5, radius: 0.35 });
      for (let j = 0; j < 5; j++) {
        col.group.add(mesh(new THREE.CylinderGeometry(0.41, 0.41, 0.23, 16),
          j % 2 ? black : yellow, 0, 0.2 + j * 0.23, 0));
      }
      put(col, side * 10, y);
      root.add(mesh(new THREE.BoxGeometry(3.2, 0.075, 0.25), lamp, side * 5, 8.46, -y));
    }
  }

  // -------------------------------------------------------------------------
  // Race obstacles inside the warehouse
  // -------------------------------------------------------------------------

  // Bando walls as in-building slalom obstacles.
  put(createBandoWall(40), -8,  -8, 0,  0.3);
  put(createBandoWall(41),  8,   8, 0, -0.3);
  put(createBandoWall(42), -12,  5, 0,  1.0);
  put(createBandoWall(43),  14, -12, 0,  0.8);

  // Metal girders — suspended horizontally as course obstacles.
  // Girder origin is at the centre of its bottom flange.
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
  // Industrial freestyle landmarks (east yard & rooftop — clear of Mill Run)
  // -------------------------------------------------------------------------
  // Diveable factory smokestack in NE compound corner
  put(createSmokestack(81, { height: 24, radius: 1.7 }), 38, 28, 0, 0);
  // Tower crane in SE corner for diving & power-looping
  put(createCrane(82, { mastH: 19, jib: 14 }), 38, -28, 0, -2.2);
  // Derelict yard vehicles (excavator, bus, parked car)
  put(createExcavator(83), 30, 4, 0, 1.9);
  put(createBus(84), 34, 15, 0, -1.55);
  put(createCar(85), -40, 34, 0, 0.45);
  // Open fly-through industrial pipe tunnel along the east concrete alley
  put(createPipeTunnel(86, { radius: 1.85, length: 8.5 }), 26, -5, 0, 0);

  // Rooftop industrial HVAC duct frames (z = 9.45) — power-loop & Matty-flip gaps
  // well clear of the central collapse hole.
  const ductMat = new THREE.MeshLambertMaterial({ color: 0x62686e });
  for (const ry of [-22, 22]) {
    // Two raised concrete curbs + overhead steel duct bridge (2.6 m clear gap)
    for (const xs of [-1, 1]) {
      root.add(mesh(new THREE.BoxGeometry(0.9, 2.8, 1.2), ductMat, xs * 3.8, 9.42 + 1.4, -ry));
      colliders.push({ type: 'box', center: [xs * 3.8, ry, 9.42 + 1.4], half: [0.45, 0.6, 1.4], yaw: 0 });
    }
    root.add(mesh(new THREE.BoxGeometry(8.8, 0.85, 1.3), ductMat, 0, 9.42 + 3.22, -ry));
    colliders.push({ type: 'box', center: [0, ry, 9.42 + 3.22], half: [4.4, 0.65, 0.425], yaw: 0 });
  }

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
