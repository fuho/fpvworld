// Bando (abandoned warehouse) world assets.
// Generators: concrete column, metal girder, warehouse shell, rusted pipe,
// debris pile. Every structural element a drone could hit carries a collider;
// fly-through openings have none.

import * as THREE from 'three';
import { makeRng, range, threeToPhys, mesh } from './_kit.js';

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

// Graffiti spray colours — bright tags pop against grey concrete (drama > subtlety).
const matGraffiti = [
  new THREE.MeshLambertMaterial({ color: 0xe23b5a }), // red
  new THREE.MeshLambertMaterial({ color: 0x2fa8e0 }), // cyan-blue
  new THREE.MeshLambertMaterial({ color: 0xf5c518 }), // yellow
  new THREE.MeshLambertMaterial({ color: 0x3fc46a }), // green
  new THREE.MeshLambertMaterial({ color: 0xe06fd0 }), // magenta
  new THREE.MeshLambertMaterial({ color: 0xff7a1a }), // orange
  new THREE.MeshLambertMaterial({ color: 0x1c1c1c }), // black outline tag
];
// Grime / water-streak / soot wash — dark translucent splotches.
const matGrime = new THREE.MeshLambertMaterial({
  color: 0x3a352e, flatShading: true, transparent: true, opacity: 0.42,
});
const matSoot = new THREE.MeshLambertMaterial({
  color: 0x222018, flatShading: true, transparent: true, opacity: 0.5,
});
const matMoss = new THREE.MeshLambertMaterial({
  color: 0x4a6638, flatShading: true, transparent: true, opacity: 0.55,
});

// Paint a flat graffiti tag on a vertical face. Quad of jagged spray boxes
// laid just proud of the surface; deterministic from the supplied rng.
function _graffitiTag(group, rng, cx, cy, cz, faceNormal, maxW, maxH) {
  const gm = matGraffiti[Math.floor(rng() * matGraffiti.length)];
  const strokes = 3 + Math.floor(rng() * 4);
  const proud = 0.012;
  const nz = faceNormal; // +1 or -1 along Z (panel faces are X/Z thin)
  for (let s = 0; s < strokes; s++) {
    const sw = range(rng, maxW * 0.18, maxW * 0.55);
    const sh = range(rng, maxH * 0.12, maxH * 0.4);
    const ox = range(rng, -maxW / 2 + sw / 2, maxW / 2 - sw / 2);
    const oy = range(rng, -maxH / 2 + sh / 2, maxH / 2 - sh / 2);
    const stroke = mesh(new THREE.BoxGeometry(sw, sh, 0.01),
      gm, cx + ox, cy + oy, cz + nz * proud);
    stroke.rotation.z = range(rng, -0.35, 0.35);
    group.add(stroke);
  }
}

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

  // Main shaft — more cylinder segments, pronounced taper. Jitter the surface
  // vertices a touch so the concrete reads as cast-and-chipped, not machined.
  const geo = new THREE.CylinderGeometry(radius * 0.88, radius * 1.12, height, 10, 4);
  {
    const pos = geo.attributes.position;
    for (let v = 0; v < pos.count; v++) {
      const vx = pos.getX(v), vy = pos.getY(v), vz = pos.getZ(v);
      const r = Math.hypot(vx, vz);
      if (r > 1e-4) {
        const j = range(rng, -0.018, 0.012); // mostly inward = pitted
        pos.setXYZ(v, vx * (1 + j / r), vy, vz * (1 + j / r));
      }
    }
    geo.computeVertexNormals();
  }
  const col = mesh(geo, matConcrete, 0, height / 2, 0);
  group.add(col);

  // Graffiti tag at a comfortable tagging height on one face.
  _graffitiTag(group, rng,
    0, height * range(rng, 0.25, 0.5), radius * 0.9, 1,
    radius * 1.4, height * 0.3);

  // Vertical grime / water run-off streaks down two sides.
  const colStreaks = 2 + Math.floor(rng() * 3);
  for (let st = 0; st < colStreaks; st++) {
    const sa = rng() * Math.PI * 2;
    const sl = range(rng, height * 0.3, height * 0.7);
    const sy = range(rng, sl / 2, height - sl / 2);
    const sw = range(rng, 0.02, 0.05);
    const streak = mesh(new THREE.BoxGeometry(sw, sl, 0.012), matGrime,
      Math.cos(sa) * (radius + 0.01), sy, Math.sin(sa) * (radius + 0.01));
    streak.lookAt(Math.cos(sa) * (radius + 2), sy, Math.sin(sa) * (radius + 2));
    group.add(streak);
  }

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

  // Flat cap and plinth leave no rounded overhang.
  colliders.push({
    type: 'cylinder',
    a: threeToPhys(0, 0, 0),
    b: threeToPhys(0, height, 0),
    radius,
  });
  colliders.push(cap(0, plinthH / 2, 0, plinthR, plinthH / 2, plinthR));
  colliders.push(cap(0, plinthH + stepH / 2, 0, stepR, stepH / 2, stepR));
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

  // Rust pitting along the web — small dark scabs that climb with rust level.
  const pitCount = 4 + Math.floor(rng() * 6 + rustLevel * 5);
  for (let pp = 0; pp < pitCount; pp++) {
    const pz = range(rng, -length / 2 + 0.1, length / 2 - 0.1);
    const py = range(rng, flangeT, height - flangeT);
    const ps = range(rng, 0.02, 0.06);
    const scab = mesh(new THREE.TetrahedronGeometry(ps, 0), matRustDark,
      webT / 2 + ps * 0.3, py, pz);
    scab.rotation.set(rng() * Math.PI, rng() * Math.PI, rng() * Math.PI);
    group.add(scab);
  }

  // Vertical rust drip streaks bleeding down from bolt rows.
  const dripStreaks = 2 + Math.floor(rng() * 4);
  for (let ds = 0; ds < dripStreaks; ds++) {
    const dz = range(rng, -length / 2 + 0.2, length / 2 - 0.2);
    const dl = range(rng, height * 0.4, height * 0.9);
    const drip = mesh(new THREE.BoxGeometry(0.02, dl, 0.008),
      new THREE.MeshLambertMaterial({ color: 0x7a3a18, transparent: true, opacity: 0.5 }),
      flangeW / 2 - 0.005, height - flangeT - dl / 2, dz);
    group.add(drip);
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
export function createWarehouseShell(seed, { w = 40, d = 60, wallH = 8, roofH = 6, paint = null } = {}) {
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
  const skipW = Math.min(8, w * 0.75), skipD = Math.min(8, d * 0.75);
  const xRoom = Math.min(w * 0.25, (w - skipW) / 2 - t);
  const zRoom = Math.min(d * 0.2, (d - skipD) / 2 - t);
  const skipX = range(rng, -xRoom, xRoom);
  const skipZ = range(rng, -zRoom, zRoom);
  const roofOpening = { x: skipX, y: -skipZ, bottom: wallH, top: wallH + t, width: skipW, depth: skipD };
  _roofWithHole(group, colliders, w, d, wallH, t, roofOpening);

  // Cut the ridge to the same opening as the slab. The seeded collapse in
  // Mill Run straddles x=0, so a continuous beam used to divide the dive line.
  const ridgeY = roofH > 0 ? wallH + roofH * 0.5 : wallH - t * 0.42;
  const end = (d - t - 0.04) / 2;
  for (const [a, b] of roofSpans(0, end, roofOpening, t * 0.4)) {
    const geo = new THREE.BoxGeometry(t * 0.8, t * 0.8, b - a);
    group.add(mesh(geo, matConcreteRoof, 0, ridgeY, (a + b) / 2));
    colliders.push(cap(0, ridgeY, (a + b) / 2, t * 0.4, t * 0.4, (b - a) / 2));
  }

  // ------ parapet fascia beams on roof perimeter (sit ON TOP of roof slab, no Z-fighting)
  const fasciaH = 0.35;
  for (const xs of [-1, 1]) {
    group.add(mesh(
      new THREE.BoxGeometry(t * 0.6, fasciaH, d - 0.04),
      matConcreteWall, xs * (w / 2 - t * 0.32), wallH + t + fasciaH / 2 + 0.004, 0,
    ));
    colliders.push(cap(xs * (w / 2 - t * 0.32), wallH + t + fasciaH / 2 + 0.004,
      0, t * 0.3, fasciaH / 2, (d - 0.04) / 2));
  }

  // ------ interior structural columns along the walls ----------------------
  // A row of half-columns visible along each long wall every ~12m
  const colSpacing = 12;
  const colCount = Math.floor(d / colSpacing);
  const halfColMat = new THREE.MeshLambertMaterial({ color: 0x8a8078, flatShading: true });
  for (let ci = 0; ci < colCount; ci++) {
    let cz = -d / 2 + (ci + 0.5) * (d / colCount) + range(rng, -1.5, 1.5);
    for (const windowZ of winZOffsets) {
      if (Math.abs(cz - windowZ) < winW / 2 + 0.2) {
        cz = windowZ + (cz < windowZ ? -1 : 1) * (winW / 2 + 0.2);
      }
    }
    for (const xs of [-1, 1]) {
      const cx = xs * (w / 2 - t / 2 - 0.1);
      group.add(mesh(
        new THREE.BoxGeometry(0.3, wallH, 0.3),
        halfColMat, cx, wallH / 2, cz,
      ));
      colliders.push(cap(cx, wallH / 2, cz, 0.15, wallH / 2, 0.15));
    }
  }

  // ------ wall cladding seam strips — proud exterior bands (no Z-fighting) ------
  // Split around the front/back doorway openings so strips never cut across a
  // fly-through aperture; bands above the back lintel span the full width.
  const cladMat = new THREE.MeshLambertMaterial({ color: 0x8a8882, flatShading: true });
  const cladBands = 2;
  const bandH = 0.12;
  const endDoors = [
    { zs: -1, openW: frontOpenW, openH: frontOpenH },
    { zs:  1, openW: backOpenW,  openH: backOpenH },
  ];
  const noShadow = (m) => { m.castShadow = false; (m.userData ||= {}).noCastShadow = true; return m; };
  for (let cb = 0; cb < cladBands; cb++) {
    const cy = wallH * ((cb + 1) / (cladBands + 1));
    for (const { zs, openW, openH } of endDoors) {
      const zPos = zs * (d / 2 + t / 2 + 0.015);
      if (cy - bandH / 2 >= openH) {
        group.add(noShadow(mesh(
          new THREE.BoxGeometry(w - 0.04, bandH, 0.03),
          cladMat, 0, cy, zPos,
        )));
      } else {
        const segW = (w - openW) / 2 - 0.02;
        if (segW > 0.05) {
          const cx = openW / 2 + segW / 2;
          group.add(noShadow(mesh(
            new THREE.BoxGeometry(segW, bandH, 0.03),
            cladMat, -cx, cy, zPos,
          )));
          group.add(noShadow(mesh(
            new THREE.BoxGeometry(segW, bandH, 0.03),
            cladMat, +cx, cy, zPos,
          )));
        }
      }
    }
  }

  // ------ graffiti murals on the long (side) walls -----------------------
  // Big bold tags at pilot height — drama over subtlety. Decals hug the
  // interior face (just inside x = ±w/2) so they never grow the footprint.
  const tagCount = 3 + Math.floor(rng() * 4);
  for (let tg = 0; tg < tagCount; tg++) {
    const xs = rng() < 0.5 ? -1 : 1;
    const tx = xs * (w / 2 - t / 2 - 0.012);
    const tz = range(rng, -d / 2 + 2, d / 2 - 2);
    const ty = range(rng, 1.5, wallH * 0.7);
    const gm = matGraffiti[Math.floor(rng() * matGraffiti.length)];
    const strokes = 3 + Math.floor(rng() * 4);
    for (let s = 0; s < strokes; s++) {
      const sw = range(rng, 0.6, 2.2);
      const sh = range(rng, 0.4, 1.4);
      const decal = noShadow(mesh(new THREE.BoxGeometry(0.02, sh, sw), gm,
        tx,
        ty + range(rng, -0.6, 0.6),
        tz + range(rng, -0.8, 0.8)));
      decal.rotation.x = range(rng, -0.25, 0.25);
      // Keep marks flush and off the side window bores.
      if (!winZOffsets.some(z => Math.abs(z - decal.position.z) < winW/2 + sw/2 + 0.15)) group.add(decal);
    }
  }

  // ------ soot scorch & grime washes near the door openings --------------
  // Smoke staining on solid piers / lintel around the front/back fly-throughs.
  for (const { zs, openW, openH } of endDoors) {
    const grimeBlobs = 2 + Math.floor(rng() * 3);
    for (let gb = 0; gb < grimeBlobs; gb++) {
      let gx = range(rng, -w * 0.4, w * 0.4);
      const gy = range(rng, wallH * 0.4, wallH * 0.95);
      const gw = range(rng, 1.0, 3.0);
      const gh = range(rng, 0.8, 2.2);
      // Keep soot decals off the open doorway void so none float in mid-air.
      if (gy - gh / 2 < openH && Math.abs(gx) - gw / 2 < openW / 2) {
        const side = gx < 0 ? -1 : 1;
        const maxPier = w / 2 - gw / 2 - 0.1;
        const minPier = openW / 2 + gw / 2 + 0.1;
        if (minPier <= maxPier) {
          gx = side * Math.min(maxPier, Math.max(minPier, Math.abs(gx)));
        } else {
          continue;
        }
      }
      if (!paint) group.add(noShadow(mesh(new THREE.BoxGeometry(gw, gh, 0.02),
        gb % 2 === 0 ? matSoot : matGrime,
        gx, gy, zs * (d / 2 - t / 2 - 0.012))));
    }
  }

  // ------ moss creep along the wall bases (north & south long walls) -----
  const mossPatches = 4 + Math.floor(rng() * 5);
  for (let mp = 0; mp < mossPatches; mp++) {
    const xs = rng() < 0.5 ? -1 : 1;
    const mx = xs * (w / 2 - t / 2 - 0.012);
    const mz = range(rng, -d / 2 + 1, d / 2 - 1);
    const mw = range(rng, 0.8, 2.5);
    const mh = range(rng, 0.4, 1.2);
    group.add(noShadow(mesh(new THREE.BoxGeometry(0.02, mh, mw), matMoss,
      mx, range(rng, mh / 2, 1.6), mz)));
  }

  paint?.wall(group, matConcreteWall);
  paint?.roof(group, matConcreteRoof);
  return { group, colliders, roofOpening };
}

// Local Z runs south. Any beam intersecting the skylight stops at its edge.
function roofSpans(x, end, opening, halfWidth) {
  if (Math.abs(x - opening.x) >= opening.width / 2 + halfWidth) return [[-end, end]];
  return [
    [-end, -opening.y - opening.depth / 2],
    [-opening.y + opening.depth / 2, end],
  ].filter(([a, b]) => b - a > 0.01);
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

function _roofWithHole(group, colliders, w, d, wallH, t, opening) {
  const roofY = wallH + t / 2;
  const { x: rx, width: skipW, depth: skipD } = opening;
  const rz = -opening.y;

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
    colliders.push(cap((x1 + x2) / 2, roofY, (z2 + z3) / 2, sW / 2, t / 2, (z3 - z2) / 2));
  }
  if (x4 > x3 + 0.1) {
    const sW = x4 - x3;
    const sLen = z3 - z2;
    group.add(mesh(new THREE.BoxGeometry(sW, t, sLen), matConcreteRoof, (x3 + x4) / 2, roofY, (z2 + z3) / 2));
    colliders.push(cap((x3 + x4) / 2, roofY, (z2 + z3) / 2, sW / 2, t / 2, (z3 - z2) / 2));
  }

  // Corrugation ribs — tucked cleanly between east/west parapets and above roof top
  const ribCount = Math.floor(d / 1.8);
  const ribStep  = d / ribCount;
  const ribH     = 0.08;
  for (let i = 1; i < ribCount; i++) {
    const rz2 = -d / 2 + i * ribStep;
    if (rz2 > rz - skipD / 2 - 0.2 && rz2 < rz + skipD / 2 + 0.2) continue;
    const rib = mesh(
      new THREE.BoxGeometry(w - t * 1.4, ribH, 0.14),
      matConcreteRoof, 0, wallH + t + ribH / 2 + 0.004, rz2,
    );
    rib.castShadow = false;
    (rib.userData ||= {}).noCastShadow = true;
    group.add(rib);
    colliders.push(cap(0, rib.position.y, rz2, (w - t * 1.4) / 2, ribH / 2, 0.07));
  }

  // Raised skylight curb framing the 8×8 roof collapse hole (sits strictly outside
  // the opening so the dive shaft remains 100% clear) + longitudinal ceiling purlins.
  const curbT = 0.28, curbH = 0.42;
  const curbY = wallH + t + curbH / 2 + 0.004;
  for (const [x, z, width, depth] of [
    [rx, z2 - curbT / 2, skipW + curbT * 2, curbT],
    [rx, z3 + curbT / 2, skipW + curbT * 2, curbT],
    [x2 - curbT / 2, rz, curbT, skipD],
    [x3 + curbT / 2, rz, curbT, skipD],
  ]) {
    group.add(mesh(new THREE.BoxGeometry(width, curbH, depth), matConcreteWall, x, curbY, z));
    colliders.push(cap(x, curbY, z, width / 2, curbH / 2, depth / 2));
  }

  // Longitudinal steel roof purlins tucked beneath the roof slab.
  const purlinH = 0.22, purlinW = 0.16;
  const purlinY = wallH - purlinH / 2 - 0.02;
  for (const frac of [-0.34, -0.17, 0.17, 0.34]) {
    const px = w * frac;
    for (const [start, end] of roofSpans(px, d / 2 - t * 0.6, opening, purlinW / 2)) {
      const length = end - start, z = (start + end) / 2;
      group.add(mesh(new THREE.BoxGeometry(purlinW, purlinH, length), matGirder, px, purlinY, z));
      colliders.push(cap(px, purlinY, z, purlinW / 2, purlinH / 2, length / 2));
    }
  }

  // Exposed rebar at the collapse hole edges — short bent stubs
  const rebarMat = new THREE.MeshLambertMaterial({ color: 0x7a4a28 });
  const holeEdgeStubs = 5 + Math.floor(skipW / 0.8);
  for (let s = 0; s < holeEdgeStubs; s++) {
    const sx = range_local(-skipW / 2, skipW / 2, s);
    const slen = range_local(0.12, 0.4, s * 3);
    // North edge of hole
    group.add(mesh(new THREE.CylinderGeometry(0.012, 0.012, slen, 4), rebarMat,
      rx + sx, wallH + t + slen / 2, rz + skipD / 2 + curbT / 2));
    // South edge
    group.add(mesh(new THREE.CylinderGeometry(0.012, 0.012, slen * 0.8, 4), rebarMat,
      rx + sx * 0.7, wallH + t + slen * 0.4, rz - skipD / 2 - curbT / 2));
  }
}

// Simple deterministic lerp helper for _roofWithHole (avoids rng state mutation)
function range_local(lo, hi, idx) {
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

  // Pipe body — more segments for a rounder look, with a pitted rusted skin.
  const geo = new THREE.CylinderGeometry(radius, radius, length, 12, 8);
  {
    const pos = geo.attributes.position;
    for (let v = 0; v < pos.count; v++) {
      const vx = pos.getX(v), vy = pos.getY(v), vz = pos.getZ(v);
      const r = Math.hypot(vx, vz);
      if (r > 1e-4) {
        const j = range(rng, -radius * 0.18, radius * 0.06); // pitted/flaking
        pos.setXYZ(v, vx * (1 + j / r), vy, vz * (1 + j / r));
      }
    }
    geo.computeVertexNormals();
  }
  const p = mesh(geo, matRust, 0, 0, 0);
  p.rotation.x = Math.PI / 2;
  group.add(p);

  // Crusty rust scabs flaking off the barrel.
  const scabCount = 3 + Math.floor(rng() * 5);
  for (let sc = 0; sc < scabCount; sc++) {
    const sa = rng() * Math.PI * 2;
    const sz = range(rng, -length / 2 + 0.2, length / 2 - 0.2);
    const ss = range(rng, radius * 0.4, radius * 0.9);
    const scab = mesh(new THREE.TetrahedronGeometry(ss, 0), matRustDark,
      Math.cos(sa) * (radius + ss * 0.2), Math.sin(sa) * (radius + ss * 0.2), sz);
    scab.rotation.set(rng() * Math.PI, rng() * Math.PI, rng() * Math.PI);
    group.add(scab);
  }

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

  // Remember each piece so decorative wear can be added in a SECOND pass after
  // all colliders are placed — keeps the rng sequence the colliders depend on
  // byte-identical (decoration must never perturb collider placement).
  const pieces = [];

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

    pieces.push({ type, px, pz, hx, hy, hz, rx, ry, rz });

    colliders.push({
      type: 'box',
      center: threeToPhys(px, hy, pz),
      half: [hx, hz, hy],
      yaw: ry,
    });
  }

  // --- second pass: decorative wear (rng draws here cannot shift colliders) --
  for (const pc of pieces) {
    const { type, px, pz, hx, hy, hz, rx, ry, rz } = pc;
    // Spray-paint fleck on the bigger flat fragments — a fly-by hit of colour.
    if ((type === 'slab' || type === 'box') && rng() < 0.4) {
      const gm = matGraffiti[Math.floor(rng() * matGraffiti.length)];
      const fleck = mesh(new THREE.BoxGeometry(hx * range(rng, 0.4, 0.9), 0.006, hz * range(rng, 0.4, 0.9)),
        gm, px, hy * 2 + 0.004, pz);
      fleck.rotation.set(rx, ry, rz);
      group.add(fleck);
    }
    // Moss/grime crust on a few low chunks.
    if (rng() < 0.3) {
      const crust = mesh(new THREE.TetrahedronGeometry(hx * range(rng, 0.2, 0.4), 0),
        rng() < 0.5 ? matMoss : matGrime, px, hy * 0.6, pz);
      crust.rotation.set(rng() * Math.PI, rng() * Math.PI, rng() * Math.PI);
      group.add(crust);
    }
  }

  // A couple of tangled rebar loops snaking across the pile — bando signature.
  const tangleCount = 1 + Math.floor(rng() * 2);
  for (let tn = 0; tn < tangleCount; tn++) {
    const tx = range(rng, -spread, spread);
    const tz = range(rng, -spread, spread);
    const tr = range(rng, 0.15, 0.4);
    const tor = mesh(new THREE.TorusGeometry(tr, 0.012, 4, 8, Math.PI * range(rng, 0.8, 1.6)),
      matRebar, tx, range(rng, 0.05, 0.2), tz);
    tor.rotation.set(range(rng, -1.2, -0.4), rng() * Math.PI, range(rng, -0.4, 0.4));
    group.add(tor);
  }

  return { group, colliders };
}
