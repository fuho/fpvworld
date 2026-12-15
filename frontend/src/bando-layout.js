import * as THREE from 'three';
import {
  createContainer, createFence, createBarrels,
  createPallets, createDumpster, createTrafficCones, createBandoWall,
  createFlagPylon, createSmokestack, createCrane, createExcavator,
  createBus, createCar, createPipeTunnel, createTree, createRocks,
  createPowerPole, createBush, placeColliders,
} from './world-assets.js';
import {
  createConcreteColumn, createMetalGirder, createWarehouseShell,
  createRustedPipe, createDebrisPile,
} from './assets/bando.js';
import { mesh } from './assets/_kit.js';
import { createMillPaint } from './assets/mill-paint.js';
import { mergeStaticMeshes } from './world-merge.js';
import { makeGroundHSampler } from './world-layout-math.js';

// Flat industrial bando scene — abandoned warehouse complex on a dead-flat
// concrete slab. No terrain heightmap; everything sits at z = 0.
// Physics frame: x east, y north, z up.
// three.js frame: position.set(px, z, -py).
// Compound footprint: roughly 200 × 200 m, centred on the origin.

// ---------------------------------------------------------------------------
// Build the bando world layout.
// ---------------------------------------------------------------------------
export function buildBandoLayout(terrain = null) {
  const root = new THREE.Group();
  const colliders = [];
  const ground = terrain ? makeGroundHSampler(terrain) : () => 0;

  // Helper for flat floor decals/stripes & ceiling strip lamps that shouldn't cast shadows.
  function noShadow(m) {
    m.castShadow = false;
    (m.userData ||= {}).noCastShadow = true;
    return m;
  }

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
  const paint = createMillPaint();
  const warehouse = createWarehouseShell(1, { w: 40, d: 60, wallH: 9, roofH: 0, paint });
  put(warehouse, 0, 0, 0, 0);

  // -------------------------------------------------------------------------
  // Concrete columns inside the warehouse — 2 rows of 4
  // -------------------------------------------------------------------------
  const colPYs = [-20, -7, 7, 20];
  const yellow = new THREE.MeshLambertMaterial({ color: 0xffb521 });
  const black = new THREE.MeshLambertMaterial({ color: 0x24262a });
  const lamp = new THREE.MeshBasicMaterial({ color: 0xfff5dc });
  const seam = new THREE.MeshLambertMaterial({ color: 0x686663 });
  const orange = new THREE.MeshLambertMaterial({ color: 0xfd5426 });
  const chalk = new THREE.MeshLambertMaterial({ color: 0xfff8de });
  const teal = new THREE.MeshLambertMaterial({ color: 0x049eab });
  function mark(parent, mat, x, y, z, w, h, d) {
    parent.add(noShadow(mesh(new THREE.BoxGeometry(w, h, d), mat, x, y, z)));
  }

  // Framing sits on the solid side of each aperture. Both approaches see
  // the same paint, without a second gate or a direction imposed in free flight.
  const gap = warehouse.roofOpening;
  for (const side of [-1, 1]) {
    const x = gap.x + side * (gap.width / 2 + 0.15);
    const z = -gap.y + side * (gap.depth / 2 + 0.15);
    for (const [level, width, material] of [[gap.bottom - 0.012, 0.29, orange], [gap.top + 0.434, 0.28, orange]]) {
      mark(root, material, x, level, -gap.y, width, 0.016, gap.depth);
      mark(root, material, gap.x, level, z, gap.width + 0.58, 0.016, width);
      for (let i = -3; i <= 3; i++) {
        const h = level + (level > 9 ? 0.011 : -0.011);
        mark(root, chalk, x, h, -gap.y + i, width, 0.009, 0.32);
        mark(root, chalk, gap.x + i, h, z, 0.32, 0.009, width);
      }
    }
    for (const [end, half, height, paintColor] of [[-1, 10, 9, teal], [1, 6, 6.3, orange]]) {
      mark(root, paintColor, side * (half + 0.22), height / 2, end * 30, 0.43, height, 0.47);
      for (let y = 0.25; y < height; y++) {
        mark(root, chalk, side * (half + 0.22), y, end * 30, 0.44, 0.32, 0.48);
      }
    }
  }
  // Saw cuts in the concrete and a safety lane through the loading doors
  // (stagger X/Z strips by 2mm in Y so crossings never Z-fight; noCastShadow).
  for (let x = -18; x <= 18; x += 6) {
    root.add(noShadow(mesh(new THREE.BoxGeometry(0.028, 0.005, 60), seam, x, 0.004, 0)));
  }
  for (let y = -30; y <= 30; y += 6) {
    root.add(noShadow(mesh(new THREE.BoxGeometry(40, 0.005, 0.028), seam, 0, 0.007, -y)));
  }
  for (const side of [-1, 1]) {
    root.add(noShadow(mesh(new THREE.BoxGeometry(0.16, 0.006, 64), yellow, side * 6.5, 0.012, 0)));
    for (let y = -27; y <= 27; y += 9) {
      root.add(noShadow(mesh(new THREE.BoxGeometry(12, 0.006, 0.12), yellow, side * 13.5, 0.015, -y)));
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
      // A repeated band at eye height picks out the two aisles through the hall.
      for (const [height, h, material] of [[2.0, 0.12, chalk], [2.4, 0.68, y > 0 ? teal : orange], [2.83, 0.09, chalk]]) {
        col.group.add(mesh(new THREE.CylinderGeometry(0.378, 0.378, h, 16), material, 0, height, 0));
      }
      put(col, side * 10, y);
      root.add(noShadow(mesh(new THREE.BoxGeometry(3.2, 0.075, 0.25), lamp, side * 5, 8.46, -y)));
    }
  }

  // -------------------------------------------------------------------------
  // Race obstacles inside the warehouse
  // -------------------------------------------------------------------------

  // Bando walls as in-building slalom obstacles.
  const walls = [[40, -8, -8, 0.3], [41, 8, 8, -0.3], [42, -12, 5, 1], [43, 14, -12, 0.8]];
  for (const [seed, x, y, yaw] of walls) {
    const wall = createBandoWall(seed, { paint });
    const { width, height, sill, thickness } = wall.opening;
    const colour = y > 0 ? teal : orange;
    for (const side of [-1, 1]) {
      const px = side * (width / 2 + 0.1);
      mark(wall.group, colour, px, sill + height/2, 0, 0.2, height, thickness + 0.055);
      mark(wall.group, colour, 0, sill + height/2 + side*(height/2 + 0.1), 0,
        width + 0.4, 0.2, thickness + 0.055);
      for (const top of [-1, 1]) {
        const py = sill + height/2 + top*(height/2 + 0.1);
        mark(wall.group, chalk, px, py - top*0.32, 0, 0.2, 0.43, thickness + 0.066);
        mark(wall.group, chalk, px - side*0.16, py, 0, 0.52, 0.2, thickness + 0.066);
      }
    }
    put(wall, x, y, 0, yaw);
  }
  paint?.addDetails(root, colPYs, walls);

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
  // Surrounding hills & access driveway outside the perimeter fence
  // (strictly outside |px| <= 55 && |py| <= 45 so interior & Mill Run stay clear)
  // -------------------------------------------------------------------------
  const putHill = (asset, px, py, yaw = 0, scale = 1) => {
    put(asset, px, py, ground(px, py), yaw, scale);
  };

  // South-east access driveway entrance pillars, roadside utility poles, & yard staging
  putHill(createConcreteColumn(410, { height: 2.8, radius: 0.32 }),  5.8, -43.5, 0);
  putHill(createConcreteColumn(411, { height: 2.8, radius: 0.32 }), 15.2, -43.5, 0);
  for (let i = 0; i < 4; i++) {
    const py = -54 - i * 22;
    const px = 17.5 + 3.2 * Math.sin((-py - 42) * 0.035);
    putHill(createPowerPole(420 + i, { height: 9.5 }), px, py, Math.PI / 2);
  }
  // Low scrub bushes softening the fence corners outside the compound
  const scrubSpots = [
    [-55, 42], [-54, -42], [55, 42], [54, -42],
    [-56, 2], [56, -6], [-18, 45], [22, 45], [-26, -45], [34, -45],
  ];
  scrubSpots.forEach(([sx, sy], idx) => putHill(createBush(450 + idx), sx, sy, idx * 0.9, 1.15));
  putHill(createBarrels(430, { count: 4 }), 3.2, -48, 0.4);
  putHill(createCar(431), 19.5, -48, 0.25);
  putHill(createContainer(432), -58, -14, Math.PI / 2);
  putHill(createDumpster(433), -57, 16, 0.3);

  // Perimeter tree groves & scrub framing the rolling hills around the compound
  const hillGroves = [
    { cx: -78, cy:  48, count: 9, radius: 22, seedBase: 500, pine: true },
    { cx:  82, cy:  54, count: 9, radius: 22, seedBase: 540, pine: false },
    { cx: -86, cy: -38, count: 8, radius: 20, seedBase: 580, pine: false },
    { cx:  84, cy: -52, count: 8, radius: 20, seedBase: 620, pine: true },
    { cx:   0, cy:  78, count: 9, radius: 26, seedBase: 660, pine: true },
    { cx: -46, cy: -82, count: 7, radius: 18, seedBase: 700, pine: false },
  ];
  for (const g of hillGroves) {
    for (let i = 0; i < g.count; i++) {
      const a = i * 2.39996;
      const r = Math.sqrt((i + 0.5) / g.count) * g.radius;
      const px = g.cx + Math.cos(a) * r;
      const py = g.cy + Math.sin(a) * r;
      // Keep well outside fence pad and off the south-east driveway corridor
      if (Math.abs(px) < 59 && Math.abs(py) < 49) continue;
      if (py < -40 && Math.abs(px - 11) < 10) continue;
      const isPine = g.pine ? (i % 4 !== 0) : (i % 3 === 0);
      const scale = 0.85 + (i % 3) * 0.16;
      putHill(createTree(g.seedBase + i, { pine: isPine }), px, py, a * 0.5, scale);
    }
  }

  // Scattered hillside boulders outside the fence
  const hillRocks = [
    [-66,  32, 740, 4, 1.8],
    [ 68,  18, 741, 4, 2.0],
    [-68, -28, 742, 3, 1.6],
    [ 66, -24, 743, 4, 1.9],
    [-22,  64, 744, 4, 2.1],
    [ 28,  66, 745, 3, 1.7],
    [-24, -64, 746, 4, 1.8],
    [ 44, -66, 747, 3, 1.6],
  ];
  for (const [px, py, seed, count, maxR] of hillRocks) {
    const z0 = ground(px, py);
    const groundAt = (dx, dy) => ground(px + dx, py + dy) - z0;
    put(createRocks(seed, { count, maxR, groundAt }), px, py, z0, 0);
  }

  // -------------------------------------------------------------------------
  // Return
  // -------------------------------------------------------------------------
  return {
    group: mergeStaticMeshes(root, { cellSize: 80 }),
    colliders,
    debug: { colliderCount: colliders.length, roofOpening: gap },
  };
}
