// Bando (abandoned warehouse) world assets.
// Generators: concrete column, metal girder, warehouse shell, rusted pipe,
// debris pile. Every structural element a drone could hit carries a collider;
// fly-through openings have none.

import * as THREE from 'three';
import { makeRng, range, threeToPhys, mesh, MAT } from './_kit.js';

// --------------------------------------------------------------------------
// Local materials (not in the shared palette)
// --------------------------------------------------------------------------
const matConcrete = new THREE.MeshLambertMaterial({ color: 0x9a8f85, flatShading: true });
const matConcreteWall = new THREE.MeshLambertMaterial({ color: 0x9a9488, flatShading: true });
const matConcreteRoof = new THREE.MeshLambertMaterial({ color: 0x7a7872, flatShading: true });
const matGirder = new THREE.MeshLambertMaterial({ color: 0x7a8590 });
const matRust = new THREE.MeshLambertMaterial({ color: 0xa0633a, flatShading: true });
const matDebris = [
  new THREE.MeshLambertMaterial({ color: 0x8c8680, flatShading: true }),
  new THREE.MeshLambertMaterial({ color: 0x7a7570, flatShading: true }),
  new THREE.MeshLambertMaterial({ color: 0xa07058, flatShading: true }),
  new THREE.MeshLambertMaterial({ color: 0x6e6560, flatShading: true }),
];

// --------------------------------------------------------------------------
// Frame-conversion box collider helper (same pattern as structures.js).
// three.js (hx along x, hy along y, hz along z) → physics half [hx, hz, hy].
// --------------------------------------------------------------------------
const cap = (x, y, z, hx, hy, hz) => ({
  type: 'box',
  center: threeToPhys(x, y, z),
  half: [hx, hz, hy],
  yaw: 0,
});

// --------------------------------------------------------------------------
// 1. createConcreteColumn
// --------------------------------------------------------------------------
// Industrial concrete column, slightly tapered (wider at base).
// Local origin at ground, column rises along +Y.
//
export function createConcreteColumn(seed, { height = 5, radius = 0.35 } = {}) {
  const rng = makeRng(seed);
  const group = new THREE.Group();
  const colliders = [];

  // Slight taper: base radius 110%, top radius 90%.
  const geo = new THREE.CylinderGeometry(radius * 0.9, radius * 1.1, height, 8);
  const col = mesh(geo, matConcrete, 0, height / 2, 0);
  group.add(col);

  // Base plinth — square, subtly proud of the column face.
  const plinthH = 0.18;
  const plinthR = radius * 1.5;
  group.add(mesh(
    new THREE.BoxGeometry(plinthR * 2, plinthH, plinthR * 2),
    matConcrete, 0, plinthH / 2, 0,
  ));

  // Capital — flat slab at the top.
  const capH = 0.22;
  const capR = radius * 1.4;
  group.add(mesh(
    new THREE.BoxGeometry(capR * 2, capH, capR * 2),
    matConcrete, 0, height - capH / 2, 0,
  ));

  // Single capsule covers the full shaft.
  colliders.push({
    type: 'capsule',
    a: threeToPhys(0, 0, 0),
    b: threeToPhys(0, height, 0),
    radius,
  });

  // Plinth and capital as thin boxes.
  colliders.push(cap(0, plinthH / 2, 0, plinthR, plinthH / 2, plinthR));
  colliders.push(cap(0, height - capH / 2, 0, capR, capH / 2, capR));

  return { group, colliders };
}

// --------------------------------------------------------------------------
// 2. createMetalGirder
// --------------------------------------------------------------------------
// Horizontal I-beam running along the local Z axis (three.js z = physics -y).
// Local origin at the left end of the girder, at the bottom flange.
//
export function createMetalGirder(seed, { length = 10, height = 0.4, width = 0.3 } = {}) {
  const rng = makeRng(seed);
  const group = new THREE.Group();
  const colliders = [];

  const flangeT = height * 0.15;   // flange thickness
  const webT    = width  * 0.18;   // web thickness
  const flangeW = width;
  const webH    = height - flangeT * 2;

  // Top flange.
  group.add(mesh(
    new THREE.BoxGeometry(flangeW, flangeT, length),
    matGirder, 0, height - flangeT / 2, 0,
  ));
  // Bottom flange.
  group.add(mesh(
    new THREE.BoxGeometry(flangeW, flangeT, length),
    matGirder, 0, flangeT / 2, 0,
  ));
  // Web.
  group.add(mesh(
    new THREE.BoxGeometry(webT, webH, length),
    matGirder, 0, height / 2, 0,
  ));

  // One box collider that encloses the whole I-section.
  // three center: (0, height/2, 0); three half: (width/2, height/2, length/2)
  // physics half reorder: [hx, hz, hy] = [width/2, length/2, height/2]
  colliders.push(cap(0, height / 2, 0, width / 2, height / 2, length / 2));

  return { group, colliders };
}

// --------------------------------------------------------------------------
// 3. createWarehouseShell
// --------------------------------------------------------------------------
// Large abandoned warehouse shell. w = east-west span, d = north-south depth.
// Local origin at floor centre. Interior is open — no floor mesh.
//
// Openings (no colliders):
//   Front (z = -d/2): w*0.5 wide, wallH tall central opening.
//   Back  (z = +d/2): w*0.3 wide, wallH*0.7 tall central opening.
//   Side walls: 3 broken window holes per side (1.5 × 1.5 m).
//
export function createWarehouseShell(seed, { w = 40, d = 60, wallH = 8, roofH = 6 } = {}) {
  const rng = makeRng(seed);
  const group = new THREE.Group();
  const colliders = [];
  const t = 0.4; // wall thickness

  // ------ front wall (z = -d/2): big fly-through opening ------------------
  const frontOpenW = w * 0.5;
  const frontOpenH = wallH;               // full height — true entry
  _doorWall(group, colliders, w, wallH, t, -d / 2, frontOpenW, frontOpenH);

  // ------ back wall (z = +d/2): narrower opening --------------------------
  const backOpenW = w * 0.3;
  const backOpenH = wallH * 0.7;
  _doorWall(group, colliders, w, wallH, t, +d / 2, backOpenW, backOpenH);

  // ------ side walls with broken window holes ------------------------------
  const winW = 1.5;
  const winH = 1.5;
  // 3 windows per side; scatter them along Z with varying sill heights.
  const winZOffsets = [-d * 0.32, d * 0.02, d * 0.30];
  const winSills    = [2.4, 3.6, 2.0];   // sill height above floor

  for (const xs of [-1, 1]) {
    const wx = xs * w / 2;
    _sideWallWithWindows(
      group, colliders, d, wallH, t, wx,
      winZOffsets, winSills, winW, winH,
    );
  }

  // ------ roof: mostly intact, one 8×8 collapse section skipped -----------
  // Full roof slab, then we skip drawing one panel (visual collapse only;
  // the collider is also absent in that zone so drones can poke through).
  const skipX = range(rng, -w * 0.25, w * 0.25);
  const skipZ = range(rng, -d * 0.2, d * 0.2);
  const skipW = 8, skipD = 8;
  _roofWithHole(group, colliders, w, d, wallH, t, skipX, skipZ, skipW, skipD);

  // ------ internal ridge beam running full depth --------------------------
  // A single long girder along Z at roof apex (visual only; pilots fly under it).
  const ridgeY = wallH + roofH * 0.5;
  const ridgeGeo = new THREE.BoxGeometry(t * 0.8, t * 0.8, d);
  group.add(mesh(ridgeGeo, matConcreteRoof, 0, ridgeY, 0));
  colliders.push(cap(0, ridgeY, 0, t * 0.4, t * 0.4, d / 2));

  // ------ fascia beams at wall top (east and west) ------------------------
  const fasciaH = 0.35;
  for (const xs of [-1, 1]) {
    group.add(mesh(
      new THREE.BoxGeometry(t * 0.6, fasciaH, d),
      matConcreteWall, xs * (w / 2 - t / 2), wallH + fasciaH / 2, 0,
    ));
    colliders.push(cap(xs * (w / 2 - t / 2), wallH + fasciaH / 2, 0, t * 0.3, fasciaH / 2, d / 2));
  }

  return { group, colliders };
}

// --- warehouse helpers -------------------------------------------------------

// Front/back wall with a centred fly-through opening.
// openH == wallH means no lintel (full-height gap).
function _doorWall(group, colliders, w, wallH, t, zPos, openW, openH) {
  const segW = (w - openW) / 2;

  // Left panel.
  group.add(mesh(
    new THREE.BoxGeometry(segW, wallH, t),
    matConcreteWall,
    -(openW / 2 + segW / 2), wallH / 2, zPos,
  ));
  colliders.push(cap(-(openW / 2 + segW / 2), wallH / 2, zPos, segW / 2, wallH / 2, t / 2));

  // Right panel.
  group.add(mesh(
    new THREE.BoxGeometry(segW, wallH, t),
    matConcreteWall,
    +(openW / 2 + segW / 2), wallH / 2, zPos,
  ));
  colliders.push(cap(+(openW / 2 + segW / 2), wallH / 2, zPos, segW / 2, wallH / 2, t / 2));

  // Lintel above opening (only if opening doesn't reach the top).
  if (openH < wallH - 0.05) {
    const lintelH = wallH - openH;
    group.add(mesh(
      new THREE.BoxGeometry(openW, lintelH, t),
      matConcreteWall,
      0, openH + lintelH / 2, zPos,
    ));
    colliders.push(cap(0, openH + lintelH / 2, zPos, openW / 2, lintelH / 2, t / 2));
  }
}

// One side wall (running along Z) with three window holes.
// wx = x position of wall centerline.
function _sideWallWithWindows(group, colliders, d, wallH, t, wx, winZOffsets, winSills, winW, winH) {
  // We build the side wall as segments around each window:
  //   [ solid from -d/2 .. win0_left ] [ win0 gap ] [ solid .. win1_left ] ...
  // Plus solid bottom sill and top header strips covering the full wall height
  // at each window x-span are NOT added (we want real holes).
  // Strategy: place full wall first (z span = d), then "cut" by skipping
  // the three window zones and placing segments instead.

  // Sort windows by Z.
  const wins = winZOffsets.map((z, i) => ({
    z,
    sill: winSills[i],
    left:  z - winW / 2,
    right: z + winW / 2,
    top:   winSills[i] + winH,
  })).sort((a, b) => a.z - b.z);

  // Collect Z breakpoints to find horizontal (Z-axis) solid segments.
  // We'll span solid strips BELOW, ABOVE, and BESIDE each window.
  const zBreaks = [-d / 2, ...wins.flatMap(w => [w.left, w.right]), d / 2];

  for (let i = 0; i < zBreaks.length - 1; i++) {
    const z0 = zBreaks[i];
    const z1 = zBreaks[i + 1];
    const segLen = z1 - z0;
    const segCZ  = (z0 + z1) / 2;

    // Is this segment a window gap?
    const win = wins.find(w => Math.abs(w.z - segCZ) < 0.01);
    if (win) {
      // This segment has a window hole. Split vertically:
      // bottom sill strip, window gap (skip), top header strip.
      const sillH = win.sill;
      const headerH = wallH - win.top;

      if (sillH > 0.02) {
        group.add(mesh(
          new THREE.BoxGeometry(t, sillH, segLen),
          matConcreteWall, wx, sillH / 2, segCZ,
        ));
        colliders.push(cap(wx, sillH / 2, segCZ, t / 2, sillH / 2, segLen / 2));
      }
      // Window opening — no mesh, no collider.
      if (headerH > 0.02) {
        group.add(mesh(
          new THREE.BoxGeometry(t, headerH, segLen),
          matConcreteWall, wx, win.top + headerH / 2, segCZ,
        ));
        colliders.push(cap(wx, win.top + headerH / 2, segCZ, t / 2, headerH / 2, segLen / 2));
      }
    } else {
      // Solid wall segment — full height.
      group.add(mesh(
        new THREE.BoxGeometry(t, wallH, segLen),
        matConcreteWall, wx, wallH / 2, segCZ,
      ));
      colliders.push(cap(wx, wallH / 2, segCZ, t / 2, wallH / 2, segLen / 2));
    }
  }

  // Window jamb strips (left and right vertical edges of each window — thin
  // concrete reveals; mainly visual so we skip individual colliders here since
  // the adjacent solid segments already border them).
  for (const win of wins) {
    const jambW = 0.12;
    for (const zj of [win.left, win.right]) {
      group.add(mesh(
        new THREE.BoxGeometry(t + jambW * 2, winH, jambW),
        matConcreteWall, wx, win.sill + winH / 2, zj,
      ));
    }
  }
}

// Roof with one rectangular collapse hole (missing section, no mesh/collider).
// Implemented as up to 4 slabs around the hole.
function _roofWithHole(group, colliders, w, d, wallH, t, skipX, skipZ, skipW, skipD) {
  const roofY = wallH + t / 2;
  const rx = skipX, rz = skipZ;

  // Full slab is (w × d). We subtract the skip zone by placing 4 surrounding slabs:
  //   North slab  (z > rz + skipD/2)
  //   South slab  (z < rz - skipD/2)
  //   West slab   (between north/south z-bounds, x < rx - skipW/2)
  //   East slab   (between north/south z-bounds, x > rx + skipW/2)

  const z1 = -d / 2, z2 = rz - skipD / 2, z3 = rz + skipD / 2, z4 = d / 2;
  const x1 = -w / 2, x2 = rx - skipW / 2, x3 = rx + skipW / 2, x4 = w / 2;

  // South slab: full width, z from z1 to z2.
  if (z2 > z1 + 0.1) {
    const sLen = z2 - z1;
    group.add(mesh(new THREE.BoxGeometry(w, t, sLen), matConcreteRoof, 0, roofY, (z1 + z2) / 2));
    colliders.push(cap(0, roofY, (z1 + z2) / 2, w / 2, t / 2, sLen / 2));
  }
  // North slab.
  if (z4 > z3 + 0.1) {
    const sLen = z4 - z3;
    group.add(mesh(new THREE.BoxGeometry(w, t, sLen), matConcreteRoof, 0, roofY, (z3 + z4) / 2));
    colliders.push(cap(0, roofY, (z3 + z4) / 2, w / 2, t / 2, sLen / 2));
  }
  // Middle band — west of hole.
  if (x2 > x1 + 0.1) {
    const sW = x2 - x1;
    const sLen = z3 - z2;
    group.add(mesh(new THREE.BoxGeometry(sW, t, sLen), matConcreteRoof, (x1 + x2) / 2, roofY, (z2 + z3) / 2));
    colliders.push(cap((x1 + x2) / 2, roofY, (z2 + z3) / 2, sW / 2, t / 2, sLen / 2));
  }
  // Middle band — east of hole.
  if (x4 > x3 + 0.1) {
    const sW = x4 - x3;
    const sLen = z3 - z2;
    group.add(mesh(new THREE.BoxGeometry(sW, t, sLen), matConcreteRoof, (x3 + x4) / 2, roofY, (z2 + z3) / 2));
    colliders.push(cap((x3 + x4) / 2, roofY, (z2 + z3) / 2, sW / 2, t / 2, sLen / 2));
  }
  // Hole itself — no mesh, no collider (drones can exit through it).

  // Corrugation ribs: thin ridges running east-west across the roof.
  // Only placed on solid sections, and only visually — no extra colliders.
  const ribCount = Math.floor(d / 1.8);
  const ribStep  = d / ribCount;
  const ribH     = 0.06;
  const ribMat   = matConcreteRoof;   // slightly raised, same colour
  for (let i = 0; i <= ribCount; i++) {
    const rz2 = -d / 2 + i * ribStep;
    // Skip ribs inside the collapse hole.
    if (rz2 > rz - skipD / 2 - 0.2 && rz2 < rz + skipD / 2 + 0.2) continue;
    group.add(mesh(
      new THREE.BoxGeometry(w, ribH, 0.1),
      ribMat, 0, wallH + t + ribH / 2, rz2,
    ));
  }
}

// --------------------------------------------------------------------------
// 4. createRustedPipe
// --------------------------------------------------------------------------
// Horizontal pipe running along the local Z axis. Local origin at the centre.
//
export function createRustedPipe(seed, { length = 6, radius = 0.08 } = {}) {
  const rng = makeRng(seed);
  const group = new THREE.Group();
  const colliders = [];

  // CylinderGeometry stands upright; rotate 90° around X to lay it along Z.
  const geo = new THREE.CylinderGeometry(radius, radius, length, 9);
  const p = mesh(geo, matRust, 0, 0, 0);
  p.rotation.x = Math.PI / 2;
  group.add(p);

  // Optional flange rings at both ends — adds visual interest.
  const flangeR = radius * 2.2;
  const flangeT = 0.04;
  for (const zs of [-1, 1]) {
    const f = mesh(
      new THREE.CylinderGeometry(flangeR, flangeR, flangeT, 9),
      matRust, 0, 0, zs * (length / 2 - flangeT / 2),
    );
    f.rotation.x = Math.PI / 2;
    group.add(f);
  }

  // Capsule collider: pipe axis runs along three.js Z, which maps to physics Y.
  // threeToPhys(0, 0, -length/2) = [0, length/2, 0]
  // threeToPhys(0, 0,  length/2) = [0, -length/2, 0]
  colliders.push({
    type: 'capsule',
    a: threeToPhys(0, 0, -length / 2),
    b: threeToPhys(0, 0,  length / 2),
    radius,
  });

  return { group, colliders };
}

// --------------------------------------------------------------------------
// 5. createDebrisPile
// --------------------------------------------------------------------------
// Scattered debris: broken concrete chunks and metal scraps.
// count pieces spread within `spread` metres of the origin, lying on the ground.
//
export function createDebrisPile(seed, { count = 8, spread = 2 } = {}) {
  const rng = makeRng(seed);
  const group  = new THREE.Group();
  const colliders = [];

  for (let i = 0; i < count; i++) {
    const px = range(rng, -spread, spread);
    const pz = range(rng, -spread, spread);
    const ry = rng() * Math.PI;           // random yaw
    const rx = range(rng, -0.3, 0.3);     // slight tilt
    const rz = range(rng, -0.3, 0.3);

    // Alternate between chunky concrete slabs and pointier rock-like pieces.
    const type = rng() < 0.55 ? 'box' : 'tet';

    let geo, hx, hy, hz;
    if (type === 'box') {
      hx = range(rng, 0.2, 0.7);
      hy = range(rng, 0.05, 0.25);
      hz = range(rng, 0.2, 0.6);
      geo = new THREE.BoxGeometry(hx * 2, hy * 2, hz * 2);
    } else {
      const r = range(rng, 0.15, 0.45);
      hx = r; hy = r * 0.7; hz = r;
      geo = new THREE.TetrahedronGeometry(r, 0);
    }

    const mat = matDebris[Math.floor(rng() * matDebris.length)];
    const m   = mesh(geo, mat, px, hy, pz);
    m.rotation.set(rx, ry, rz);
    group.add(m);

    // Box collider per piece. Since the piece is tilted we approximate it as
    // axis-aligned at its resting position (physics doesn't know about mesh
    // rotation, and these are ground-scatter props).
    // Physics center via threeToPhys(px, hy, pz) = [px, -pz, hy].
    colliders.push({
      type: 'box',
      center: threeToPhys(px, hy, pz),
      half: [hx, hz, hy],   // half reorder: [hx, hz(=phys-y half), hy(=phys-z half)]
      yaw: ry,              // carry the yaw; tilt is ignored (acceptable for scatter)
    });
  }

  return { group, colliders };
}
