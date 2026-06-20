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
const matGirderRust = new THREE.MeshLambertMaterial({ color: 0x8a5a30 });
const matRust = new THREE.MeshLambertMaterial({ color: 0xa0633a, flatShading: true });
const matRustDark = new THREE.MeshLambertMaterial({ color: 0x7a3a18, flatShading: true });
const matDebris = [
  new THREE.MeshLambertMaterial({ color: 0x8c8680, flatShading: true }),
  new THREE.MeshLambertMaterial({ color: 0x7a7570, flatShading: true }),
  new THREE.MeshLambertMaterial({ color: 0xa07058, flatShading: true }),
  new THREE.MeshLambertMaterial({ color: 0x6e6560, flatShading: true }),
  new THREE.MeshLambertMaterial({ color: 0x9a8060, flatShading: true }),
  new THREE.MeshLambertMaterial({ color: 0x5a5550, flatShading: true }),
];
const matChip = new THREE.MeshLambertMaterial({ color: 0x807870, flatShading: true });
const matRebar = new THREE.MeshLambertMaterial({ color: 0x7a4a28 });
const matBolt = new THREE.MeshLambertMaterial({ color: 0x4a5560 });

// --------------------------------------------------------------------------
// Frame-conversion box collider helper (same pattern as structures.js).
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
export function createConcreteColumn(seed, { height = 5, radius = 0.35 } = {}) {
  const rng = makeRng(seed);
  const group = new THREE.Group();
  const colliders = [];

  // Main shaft — more cylinder segments, pronounced taper
  const geo = new THREE.CylinderGeometry(radius * 0.88, radius * 1.12, height, 10);
  const col = mesh(geo, matConcrete, 0, height / 2, 0);
  group.add(col);

  // Base plinth — square, subtly proud of the column face.
  const plinthH = 0.22;
  const plinthR = radius * 1.6;
  group.add(mesh(
    new THREE.BoxGeometry(plinthR * 2, plinthH, plinthR * 2),
    matConcrete, 0, plinthH / 2, 0,
  ));
  // Plinth step — a second thinner riser
  const stepH = 0.1;
  const stepR = radius * 1.25;
  group.add(mesh(
    new THREE.BoxGeometry(stepR * 2, stepH, stepR * 2),
    matConcrete, 0, plinthH + stepH / 2, 0,
  ));

  // Capital — flat slab at the top.
  const capH = 0.26;
  const capR = radius * 1.45;
  group.add(mesh(
    new THREE.BoxGeometry(capR * 2, capH, capR * 2),
    matConcrete, 0, height - capH / 2, 0,
  ));

  // Rebar stubs exposed at top — 3–5 bent steel rods
  const rebarCount = 2 + Math.floor(rng() * 4);
  for (let rb = 0; rb < rebarCount; rb++) {
    const ra = (rb / rebarCount) * Math.PI * 2 + rng() * 0.5;
    const rd = radius * range(rng, 0.3, 0.75);
    const rlen = range(rng, 0.12, 0.35);
    const rebar = mesh(new THREE.CylinderGeometry(0.012, 0.012, rlen, 4), matRebar,
      Math.cos(ra) * rd, height + rlen / 2, Math.sin(ra) * rd);
    rebar.rotation.z = range(rng, -0.3, 0.3);
    rebar.rotation.x = range(rng, -0.2, 0.2);
    group.add(rebar);
  }

  // Concrete spall chips at mid-height
  const chipCount = 2 + Math.floor(rng() * 3);
  for (let ch = 0; ch < chipCount; ch++) {
    const ca = rng() * Math.PI * 2;
    const cy = height * range(rng, 0.15, 0.75);
    const cs = range(rng, 0.05, 0.14);
    const chip = mesh(new THREE.TetrahedronGeometry(cs, 0), matChip,
      Math.cos(ca) * (radius + cs * 0.3), cy, Math.sin(ca) * (radius + cs * 0.3));
    chip.rotation.set(rng() * Math.PI, rng() * Math.PI, rng() * Math.PI);
    group.add(chip);
  }

  // Colliders — unchanged
  colliders.push({
    type: 'capsule',
    a: threeToPhys(0, 0, 0),
    b: threeToPhys(0, height, 0),
    radius,
  });
  colliders.push(cap(0, plinthH / 2, 0, plinthR, plinthH / 2, plinthR));
  colliders.push(cap(0, height - capH / 2, 0, capR, capH / 2, capR));

  return { group, colliders };
}

// --------------------------------------------------------------------------
// 2. createMetalGirder
// --------------------------------------------------------------------------
export function createMetalGirder(seed, { length = 10, height = 0.4, width = 0.3 } = {}) {
  const rng = makeRng(seed);
  const group = new THREE.Group();
  const colliders = [];

  const flangeT = height * 0.15;
  const webT    = width  * 0.18;
  const flangeW = width;
  const webH    = height - flangeT * 2;

  // Decide on rust coverage — heavy, medium or light
  const rustLevel = rng();
  const bodyMat = rustLevel > 0.6 ? matGirderRust : matGirder;

  // Top flange.
  group.add(mesh(
    new THREE.BoxGeometry(flangeW, flangeT, length),
    bodyMat, 0, height - flangeT / 2, 0,
  ));
  // Bottom flange.
  group.add(mesh(
    new THREE.BoxGeometry(flangeW, flangeT, length),
    bodyMat, 0, flangeT / 2, 0,
  ));
  // Web.
  group.add(mesh(
    new THREE.BoxGeometry(webT, webH, length),
    bodyMat, 0, height / 2, 0,
  ));

  // Bolt rows along the web — pairs of hex bolts at regular intervals
  const boltSpacing = range(rng, 1.2, 1.8);
  const boltCount = Math.floor(length / boltSpacing);
  for (let b = 0; b < boltCount; b++) {
    const bz = -length / 2 + (b + 0.5) * (length / boltCount);
    for (const xs of [-1, 1]) {
      const bx = xs * (flangeW / 2 + 0.01);
      // Top flange bolt
      const topBolt = mesh(new THREE.CylinderGeometry(0.022, 0.022, flangeT + 0.04, 6), matBolt,
        bx, height - flangeT / 2, bz);
      topBolt.rotation.x = Math.PI / 2;
      group.add(topBolt);
      // Bottom flange bolt
      const botBolt = mesh(new THREE.CylinderGeometry(0.022, 0.022, flangeT + 0.04, 6), matBolt,
        bx, flangeT / 2, bz);
      botBolt.rotation.x = Math.PI / 2;
      group.add(botBolt);
    }
  }

  // Rust patches on flanges — splotchy discolouration
  const patchCount = 3 + Math.floor(rng() * 5);
  for (let p = 0; p < patchCount; p++) {
    const pz = range(rng, -length / 2 + 0.2, length / 2 - 0.2);
    const pw = range(rng, 0.12, 0.4);
    const ph = range(rng, 0.02, flangeT * 1.2);
    const rustPat = mesh(new THREE.BoxGeometry(flangeW + 0.01, ph, pw), matGirderRust,
      0, height - flangeT + ph / 2, pz);
    group.add(rustPat);
  }

  // End plates at both z terminations
  const endPlate = new THREE.BoxGeometry(flangeW + 0.04, height + 0.02, 0.04);
  group.add(mesh(endPlate, bodyMat, 0, height / 2, -length / 2));
  group.add(mesh(endPlate, bodyMat, 0, height / 2,  length / 2));

  // One box collider that encloses the whole I-section.
  colliders.push(cap(0, height / 2, 0, width / 2, height / 2, length / 2));

  return { group, colliders };
}

// --------------------------------------------------------------------------
// 3. createWarehouseShell
// --------------------------------------------------------------------------
export function createWarehouseShell(seed, { w = 40, d = 60, wallH = 8, roofH = 6 } = {}) {
  const rng = makeRng(seed);
  const group = new THREE.Group();
  const colliders = [];
  const t = 0.4; // wall thickness

  // ------ front wall (z = -d/2): big fly-through opening ------------------
  const frontOpenW = w * 0.5;
  const frontOpenH = wallH;
  _doorWall(group, colliders, w, wallH, t, -d / 2, frontOpenW, frontOpenH);

  // ------ back wall (z = +d/2): narrower opening --------------------------
  const backOpenW = w * 0.3;
  const backOpenH = wallH * 0.7;
  _doorWall(group, colliders, w, wallH, t, +d / 2, backOpenW, backOpenH);

  // ------ side walls with broken window holes ------------------------------
  const winW = 1.5;
  const winH = 1.5;
  const winZOffsets = [-d * 0.32, d * 0.02, d * 0.30];
  const winSills    = [2.4, 3.6, 2.0];

  for (const xs of [-1, 1]) {
    const wx = xs * w / 2;
    _sideWallWithWindows(
      group, colliders, d, wallH, t, wx,
      winZOffsets, winSills, winW, winH,
    );
  }

  // ------ roof: mostly intact, one 8×8 collapse section skipped -----------
  const skipX = range(rng, -w * 0.25, w * 0.25);
  const skipZ = range(rng, -d * 0.2, d * 0.2);
  const skipW = 8, skipD = 8;
  _roofWithHole(group, colliders, w, d, wallH, t, skipX, skipZ, skipW, skipD);

  // ------ internal ridge beam running full depth --------------------------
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

  // ------ interior structural columns along the walls ----------------------
  // A row of half-columns visible along each long wall every ~12m
  const colSpacing = 12;
  const colCount = Math.floor(d / colSpacing);
  const halfColMat = new THREE.MeshLambertMaterial({ color: 0x8a8078, flatShading: true });
  for (let ci = 0; ci < colCount; ci++) {
    const cz = -d / 2 + (ci + 0.5) * (d / colCount) + range(rng, -1.5, 1.5);
    for (const xs of [-1, 1]) {
      const cx = xs * (w / 2 - t / 2 - 0.1);
      group.add(mesh(
        new THREE.BoxGeometry(0.3, wallH, 0.3),
        halfColMat, cx, wallH / 2, cz,
      ));
    }
  }

  // ------ wall cladding seam strips — horizontal bands at mid-height ------
  const cladMat = new THREE.MeshLambertMaterial({ color: 0x8a8882, flatShading: true });
  const cladBands = 2;
  for (let cb = 0; cb < cladBands; cb++) {
    const cy = wallH * ((cb + 1) / (cladBands + 1));
    // Front and back walls (simple horizontal stripe)
    for (const zs of [-1, 1]) {
      group.add(mesh(
        new THREE.BoxGeometry(w, 0.12, t + 0.02),
        cladMat, 0, cy, zs * d / 2,
      ));
    }
  }

  return { group, colliders };
}

// --- warehouse helpers -------------------------------------------------------

function _doorWall(group, colliders, w, wallH, t, zPos, openW, openH) {
  const segW = (w - openW) / 2;

  group.add(mesh(
    new THREE.BoxGeometry(segW, wallH, t),
    matConcreteWall,
    -(openW / 2 + segW / 2), wallH / 2, zPos,
  ));
  colliders.push(cap(-(openW / 2 + segW / 2), wallH / 2, zPos, segW / 2, wallH / 2, t / 2));

  group.add(mesh(
    new THREE.BoxGeometry(segW, wallH, t),
    matConcreteWall,
    +(openW / 2 + segW / 2), wallH / 2, zPos,
  ));
  colliders.push(cap(+(openW / 2 + segW / 2), wallH / 2, zPos, segW / 2, wallH / 2, t / 2));

  if (openH < wallH - 0.05) {
    const lintelH = wallH - openH;
    group.add(mesh(
      new THREE.BoxGeometry(openW, lintelH, t),
      matConcreteWall,
      0, openH + lintelH / 2, zPos,
    ));
    colliders.push(cap(0, openH + lintelH / 2, zPos, openW / 2, lintelH / 2, t / 2));
  }

  // Opening-edge trim: thin reveals on the inside face of the door opening
  const revealMat = new THREE.MeshLambertMaterial({ color: 0x7a7470, flatShading: true });
  const revD = 0.08;
  for (const xs of [-1, 1]) {
    group.add(mesh(
      new THREE.BoxGeometry(revD, openH, t + 0.04),
      revealMat,
      xs * (openW / 2 + revD / 2), openH / 2, zPos,
    ));
  }
}

function _sideWallWithWindows(group, colliders, d, wallH, t, wx, winZOffsets, winSills, winW, winH) {
  const wins = winZOffsets.map((z, i) => ({
    z,
    sill: winSills[i],
    left:  z - winW / 2,
    right: z + winW / 2,
    top:   winSills[i] + winH,
  })).sort((a, b) => a.z - b.z);

  const zBreaks = [-d / 2, ...wins.flatMap(w => [w.left, w.right]), d / 2];

  for (let i = 0; i < zBreaks.length - 1; i++) {
    const z0 = zBreaks[i];
    const z1 = zBreaks[i + 1];
    const segLen = z1 - z0;
    const segCZ  = (z0 + z1) / 2;

    const win = wins.find(w => Math.abs(w.z - segCZ) < 0.01);
    if (win) {
      const sillH = win.sill;
      const headerH = wallH - win.top;

      if (sillH > 0.02) {
        group.add(mesh(
          new THREE.BoxGeometry(t, sillH, segLen),
          matConcreteWall, wx, sillH / 2, segCZ,
        ));
        colliders.push(cap(wx, sillH / 2, segCZ, t / 2, sillH / 2, segLen / 2));
      }
      if (headerH > 0.02) {
        group.add(mesh(
          new THREE.BoxGeometry(t, headerH, segLen),
          matConcreteWall, wx, win.top + headerH / 2, segCZ,
        ));
        colliders.push(cap(wx, win.top + headerH / 2, segCZ, t / 2, headerH / 2, segLen / 2));
      }

      // Window sill concrete ledge protruding outward
      const sillMat = new THREE.MeshLambertMaterial({ color: 0x8a8280, flatShading: true });
      const sillDir = wx > 0 ? 1 : -1;
      group.add(mesh(
        new THREE.BoxGeometry(0.15, 0.08, winW + 0.1),
        sillMat, wx + sillDir * (t / 2 + 0.07), win.sill + 0.04, segCZ,
      ));
    } else {
      group.add(mesh(
        new THREE.BoxGeometry(t, wallH, segLen),
        matConcreteWall, wx, wallH / 2, segCZ,
      ));
      colliders.push(cap(wx, wallH / 2, segCZ, t / 2, wallH / 2, segLen / 2));
    }
  }

  // Window jamb strips
  for (const win of wins) {
    const jambW = 0.12;
    for (const zj of [win.left, win.right]) {
      group.add(mesh(
        new THREE.BoxGeometry(t + jambW * 2, winH, jambW),
        matConcreteWall, wx, win.sill + winH / 2, zj,
      ));
    }
    // Window lintel reveal strip
    const revealMat = new THREE.MeshLambertMaterial({ color: 0x7a7470, flatShading: true });
    group.add(mesh(
      new THREE.BoxGeometry(t + 0.04, 0.1, winW + jambW * 2),
      revealMat, wx, win.top + 0.05, win.z,
    ));
  }
}

function _roofWithHole(group, colliders, w, d, wallH, t, skipX, skipZ, skipW, skipD) {
  const roofY = wallH + t / 2;
  const rx = skipX, rz = skipZ;

  const z1 = -d / 2, z2 = rz - skipD / 2, z3 = rz + skipD / 2, z4 = d / 2;
  const x1 = -w / 2, x2 = rx - skipW / 2, x3 = rx + skipW / 2, x4 = w / 2;

  if (z2 > z1 + 0.1) {
    const sLen = z2 - z1;
    group.add(mesh(new THREE.BoxGeometry(w, t, sLen), matConcreteRoof, 0, roofY, (z1 + z2) / 2));
    colliders.push(cap(0, roofY, (z1 + z2) / 2, w / 2, t / 2, sLen / 2));
  }
  if (z4 > z3 + 0.1) {
    const sLen = z4 - z3;
    group.add(mesh(new THREE.BoxGeometry(w, t, sLen), matConcreteRoof, 0, roofY, (z3 + z4) / 2));
    colliders.push(cap(0, roofY, (z3 + z4) / 2, w / 2, t / 2, sLen / 2));
  }
  if (x2 > x1 + 0.1) {
    const sW = x2 - x1;
    const sLen = z3 - z2;
    group.add(mesh(new THREE.BoxGeometry(sW, t, sLen), matConcreteRoof, (x1 + x2) / 2, roofY, (z2 + z3) / 2));
    colliders.push(cap((x1 + x2) / 2, roofY, (z2 + z3) / 2, sW / 2, t / 2, sLen / 2));
  }
  if (x4 > x3 + 0.1) {
    const sW = x4 - x3;
    const sLen = z3 - z2;
    group.add(mesh(new THREE.BoxGeometry(sW, t, sLen), matConcreteRoof, (x3 + x4) / 2, roofY, (z2 + z3) / 2));
    colliders.push(cap((x3 + x4) / 2, roofY, (z2 + z3) / 2, sW / 2, t / 2, sLen / 2));
  }

  // Corrugation ribs — wider and more prominent
  const ribCount = Math.floor(d / 1.8);
  const ribStep  = d / ribCount;
  const ribH     = 0.08;
  for (let i = 0; i <= ribCount; i++) {
    const rz2 = -d / 2 + i * ribStep;
    if (rz2 > rz - skipD / 2 - 0.2 && rz2 < rz + skipD / 2 + 0.2) continue;
    group.add(mesh(
      new THREE.BoxGeometry(w, ribH, 0.14),
      matConcreteRoof, 0, wallH + t + ribH / 2, rz2,
    ));
  }

  // Exposed rebar at the collapse hole edges — short bent stubs
  const rebarMat = new THREE.MeshLambertMaterial({ color: 0x7a4a28 });
  const holeEdgeStubs = 5 + Math.floor(skipW / 0.8);
  for (let s = 0; s < holeEdgeStubs; s++) {
    const sx = range_local(-skipW / 2, skipW / 2, s, holeEdgeStubs);
    const slen = range_local(0.12, 0.4, s * 3, 20);
    // North edge of hole
    group.add(mesh(new THREE.CylinderGeometry(0.012, 0.012, slen, 4), rebarMat,
      rx + sx, wallH + t + slen / 2, rz + skipD / 2));
    // South edge
    group.add(mesh(new THREE.CylinderGeometry(0.012, 0.012, slen * 0.8, 4), rebarMat,
      rx + sx * 0.7, wallH + t + slen * 0.4, rz - skipD / 2));
  }
}

// Simple deterministic lerp helper for _roofWithHole (avoids rng state mutation)
function range_local(lo, hi, idx, count) {
  const t = (idx / Math.max(count - 1, 1));
  const pseudo = Math.sin(idx * 7.123) * 0.5 + 0.5;
  return lo + pseudo * (hi - lo);
}

// --------------------------------------------------------------------------
// 4. createRustedPipe
// --------------------------------------------------------------------------
export function createRustedPipe(seed, { length = 6, radius = 0.08 } = {}) {
  const rng = makeRng(seed);
  const group = new THREE.Group();
  const colliders = [];

  // Pipe body — more segments for a rounder look
  const geo = new THREE.CylinderGeometry(radius, radius, length, 12);
  const p = mesh(geo, matRust, 0, 0, 0);
  p.rotation.x = Math.PI / 2;
  group.add(p);

  // Flange rings at both ends — beefier and more detailed
  const flangeR = radius * 2.4;
  const flangeT = 0.06;
  for (const zs of [-1, 1]) {
    const f = mesh(
      new THREE.CylinderGeometry(flangeR, flangeR, flangeT, 12),
      matRustDark, 0, 0, zs * (length / 2 - flangeT / 2),
    );
    f.rotation.x = Math.PI / 2;
    group.add(f);

    // Flange bolt holes — 6 bolts around the flange
    const boltCount = 6;
    for (let b = 0; b < boltCount; b++) {
      const ba = (b / boltCount) * Math.PI * 2;
      const br = flangeR * 0.75;
      const bx = Math.cos(ba) * br;
      const by = Math.sin(ba) * br;
      const bolt = mesh(
        new THREE.CylinderGeometry(0.025, 0.025, flangeT + 0.02, 6),
        matBolt, bx, by, zs * (length / 2 - flangeT / 2),
      );
      bolt.rotation.x = Math.PI / 2;
      group.add(bolt);
    }
  }

  // Mid-pipe support collar — a narrower ring
  if (length > 4) {
    const collar = mesh(
      new THREE.CylinderGeometry(flangeR * 0.7, flangeR * 0.7, 0.08, 10),
      matRustDark, 0, 0, 0,
    );
    collar.rotation.x = Math.PI / 2;
    group.add(collar);
  }

  // Drip stain blobs below the pipe (rust coloured)
  const dripCount = 2 + Math.floor(rng() * 4);
  const dripMat = new THREE.MeshLambertMaterial({
    color: 0x7a3a18,
    transparent: true,
    opacity: 0.55,
  });
  for (let dr = 0; dr < dripCount; dr++) {
    const dz = range(rng, -length / 2 + 0.3, length / 2 - 0.3);
    const dh = range(rng, 0.1, 0.4);
    const drip = mesh(
      new THREE.ConeGeometry(0.025, dh, 4),
      dripMat, 0, -radius - dh / 2, dz,
    );
    group.add(drip);
  }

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
export function createDebrisPile(seed, { count = 8, spread = 2 } = {}) {
  const rng = makeRng(seed);
  const group  = new THREE.Group();
  const colliders = [];

  // Extra debris types beyond just box/tet
  const types = ['box', 'tet', 'slab', 'rod', 'chunk'];

  for (let i = 0; i < count; i++) {
    const px = range(rng, -spread, spread);
    const pz = range(rng, -spread, spread);
    const ry = rng() * Math.PI;
    const rx = range(rng, -0.4, 0.4);
    const rz = range(rng, -0.4, 0.4);

    // Weighted type distribution
    const typeRand = rng();
    const type = typeRand < 0.35 ? 'box'
               : typeRand < 0.55 ? 'tet'
               : typeRand < 0.7  ? 'slab'
               : typeRand < 0.85 ? 'chunk'
               : 'rod';

    let geo, hx, hy, hz;
    if (type === 'box') {
      hx = range(rng, 0.2, 0.7);
      hy = range(rng, 0.07, 0.28);
      hz = range(rng, 0.2, 0.65);
      geo = new THREE.BoxGeometry(hx * 2, hy * 2, hz * 2);
    } else if (type === 'tet') {
      const r = range(rng, 0.15, 0.45);
      hx = r; hy = r * 0.7; hz = r;
      geo = new THREE.TetrahedronGeometry(r, 0);
    } else if (type === 'slab') {
      // Thin flat slab — broken concrete panel
      hx = range(rng, 0.4, 1.0);
      hy = range(rng, 0.03, 0.09);
      hz = range(rng, 0.3, 0.8);
      geo = new THREE.BoxGeometry(hx * 2, hy * 2, hz * 2);
    } else if (type === 'chunk') {
      // Irregular icosahedron lump
      const r = range(rng, 0.1, 0.35);
      hx = r * range(rng, 0.7, 1.3);
      hy = r * range(rng, 0.4, 0.8);
      hz = r * range(rng, 0.7, 1.3);
      geo = new THREE.IcosahedronGeometry(r, 0);
      const pos = geo.attributes.position;
      for (let v = 0; v < pos.count; v++) {
        pos.setXYZ(v,
          pos.getX(v) * range(rng, 0.75, 1.25),
          pos.getY(v) * range(rng, 0.5, 0.9),
          pos.getZ(v) * range(rng, 0.75, 1.25),
        );
      }
      geo.computeVertexNormals();
    } else {
      // Rod — metal bar or rebar fragment (lie along Z axis by rotating the mesh)
      hx = 0.03; hy = 0.03; hz = range(rng, 0.3, 0.9);
      geo = new THREE.CylinderGeometry(0.03, 0.025, hz * 2, 6);
      // NOTE: mesh rotation is applied after creation below
    }

    const mat = matDebris[Math.floor(rng() * matDebris.length)];
    const m   = mesh(geo, mat, px, hy, pz);
    // Rods: lay cylinder along Z by adding PI/2 rotation on X
    m.rotation.set(type === 'rod' ? rx + Math.PI / 2 : rx, ry, rz);
    group.add(m);

    colliders.push({
      type: 'box',
      center: threeToPhys(px, hy, pz),
      half: [hx, hz, hy],
      yaw: ry,
    });
  }

  return { group, colliders };
}
