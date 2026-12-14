// Verticality world assets.

import * as THREE from 'three';
import { makeRng, range, threeToPhys, mesh, MAT, hyperboloidR } from './_kit.js';

// Helper: build a thin cylindrical strut between two 3-D world points.
function makeDiagonalBar(group, from, to, radius, mat) {
  const dx = to.x - from.x, dy = to.y - from.y, dz = to.z - from.z;
  const len = Math.hypot(dx, dy, dz);
  if (len < 0.01) return;
  const geo = new THREE.CylinderGeometry(radius, radius, len, 5);
  const bar = new THREE.Mesh(geo, mat);
  bar.position.set((from.x + to.x) * 0.5, (from.y + to.y) * 0.5, (from.z + to.z) * 0.5);
  const q = new THREE.Quaternion().setFromUnitVectors(
    new THREE.Vector3(0, 1, 0),
    new THREE.Vector3(dx / len, dy / len, dz / len),
  );
  bar.quaternion.copy(q);
  bar.castShadow = true;
  group.add(bar);
}

// --- 26. chimney (tall tapering brick stack, power-loop target) ---------------

// Real industrial chimneys: ~1.2 m base radius tapering to ~0.65 m crown.
// A single capsule collider tracks the shaft — the open top is deliberately
// non-colliding so daring pilots can drop through it.
export function createChimney(seed = 1, { height = 14 } = {}) {
  const rng = makeRng(seed);
  const group = new THREE.Group();

  const baseR  = range(rng, 1.0, 1.35);       // outer radius at ground
  const topR   = baseR * range(rng, 0.48, 0.58); // crown tapers noticeably
  const wallT  = baseR * 0.18;                 // brick wall thickness
  const segs   = 16;                            // facets — smoother silhouette

  // Outer brick shaft — tapered cylinder, more segments for a rounder read.
  const brickMat = new THREE.MeshLambertMaterial({ color: 0x8b4a30 });
  const brickDarkMat = new THREE.MeshLambertMaterial({ color: 0x6e3020 });
  group.add(mesh(
    new THREE.CylinderGeometry(topR, baseR, height, segs),
    brickMat, 0, height / 2, 0,
  ));

  // Dark hollow core visible from above.
  const coreMat = new THREE.MeshLambertMaterial({ color: 0x1a1008, side: THREE.BackSide });
  const coreR = topR - wallT;
  group.add(mesh(
    new THREE.CylinderGeometry(coreR, baseR - wallT, height * 0.98, segs),
    coreMat, 0, height / 2, 0,
  ));

  // Broad concrete collar at the base (flared footing).
  const collarH = range(rng, 0.55, 0.8);
  group.add(mesh(
    new THREE.CylinderGeometry(baseR + 0.25, baseR + 0.45, collarH, segs),
    MAT.rock, 0, collarH / 2, 0,
  ));

  // Soot/weathering bands — darker rings at irregular heights to simulate grime
  const sootMat = new THREE.MeshLambertMaterial({ color: 0x3a2820, transparent: true, opacity: 0.55 });
  const sootBandCount = 3 + Math.floor(rng() * 3);
  for (let i = 0; i < sootBandCount; i++) {
    const t = range(rng, 0.55, 0.95);
    const bandY = t * height;
    const bandR = baseR + (topR - baseR) * t + 0.02;
    const band = mesh(
      new THREE.CylinderGeometry(bandR + 0.01, bandR + 0.03, range(rng, 0.3, 0.7), segs, 1, true),
      sootMat, 0, bandY, 0,
    );
    group.add(band);
  }

  // Riveted seam bands — horizontal metal reinforcing rings at 1/4 and 3/4 height
  const rivMat = new THREE.MeshLambertMaterial({ color: 0x4a3828 });
  for (const frac of [0.25, 0.5, 0.75]) {
    const bandY = frac * height;
    const bandR = baseR + (topR - baseR) * frac;
    const bandRing = mesh(
      new THREE.TorusGeometry(bandR + 0.05, 0.07, 6, segs),
      rivMat, 0, bandY, 0,
    );
    bandRing.rotation.x = Math.PI / 2;
    group.add(bandRing);
  }

  // Vertical ladder — rungs as an InstancedMesh for efficiency
  const rungGeo = new THREE.CylinderGeometry(0.025, 0.025, 0.28, 5);
  const rungMat = new THREE.MeshLambertMaterial({ color: 0x5a5050 });
  const rungCount = Math.floor(height / 0.38);
  const ladder = new THREE.InstancedMesh(rungGeo, rungMat, rungCount);
  const dummy = new THREE.Object3D();
  for (let r = 0; r < rungCount; r++) {
    const ry = 0.5 + r * 0.38;
    const rfrac = ry / height;
    const shaftR = baseR + (topR - baseR) * rfrac;
    dummy.position.set(0, ry, -(shaftR + 0.04));
    dummy.rotation.set(0, 0, Math.PI / 2);
    dummy.updateMatrix();
    ladder.setMatrixAt(r, dummy.matrix);
  }
  ladder.castShadow = true;
  group.add(ladder);

  // Ladder side rails — two thin vertical bars
  for (const xs of [-0.16, 0.16]) {
    const railGeo = new THREE.CylinderGeometry(0.02, 0.02, height * 0.92, 5);
    const railMesh = mesh(railGeo, rungMat, xs, height * 0.5, -(baseR * 0.8 + topR * 0.2 + 0.06));
    group.add(railMesh);
  }

  // Decorative lip ring at the crown.
  const lipMat = new THREE.MeshLambertMaterial({ color: 0x6e3a22 });
  const lip = mesh(
    new THREE.TorusGeometry(topR + 0.08, 0.14, 7, segs),
    lipMat, 0, height, 0,
  );
  lip.rotation.x = Math.PI / 2;
  group.add(lip);

  // Aviation beacon — glowing red orb at the crown lip
  const beaconMat = new THREE.MeshBasicMaterial({ color: 0xff2200 });
  const beacon = new THREE.Mesh(new THREE.SphereGeometry(0.11, 8, 6), beaconMat);
  beacon.position.set(0, height + 0.15, 0);
  group.add(beacon);

  // Single capsule following the brick shaft; radius split at mid-height so
  // physics sees a slightly tapered pill without needing a cone collider.
  const midR = (baseR + topR) / 2 * 0.88;
  const colliders = [
    { type: 'capsule', a: threeToPhys(0, 0, 0), b: threeToPhys(0, height, 0), radius: midR },
  ];

  return { group, colliders };
}

// --- 27. smokestack (industrial concrete chimney, banding rings) ---------------

// Tall concrete smokestack with structural banding rings at irregular intervals.
// height ~22 m, base radius ~1.6 m tapering to 0.65 m at the crown.
export function createSmokestack(seed = 1, { height = 22, radius = 1.6 } = {}) {
  const rng = makeRng(seed);
  const group = new THREE.Group();
  const colliders = [];

  const topR = radius * 0.4;       // chimney narrows to 40 % at top
  const wallMat = new THREE.MeshLambertMaterial({ color: 0x8a847a }); // weathered concrete
  const bandMat = new THREE.MeshLambertMaterial({ color: 0x6b645e }); // darker banding ring
  const sootMat = new THREE.MeshLambertMaterial({ color: 0x2e2a26, transparent: true, opacity: 0.45 });

  // Main shaft — more radial segments for a rounder silhouette
  group.add(mesh(new THREE.CylinderGeometry(topR, radius, height, 24), wallMat, 0, height / 2, 0));

  // Soot streaks — dark vertical panels near the top, slightly proud of shaft
  const streakCount = 3 + Math.floor(rng() * 3);
  for (let k = 0; k < streakCount; k++) {
    const ang = range(rng, 0, Math.PI * 2);
    const streakY = height * range(rng, 0.6, 0.9);
    const streakLen = height * range(rng, 0.12, 0.22);
    const sr = topR + (radius - topR) * (1 - streakY / height) + 0.02;
    const strGeo = new THREE.CylinderGeometry(sr + 0.01, sr + 0.01, streakLen, 6, 1, true,
      ang - 0.18, 0.36);
    group.add(mesh(strGeo, sootMat, 0, streakY, 0));
  }

  // Reinforcement banding rings: 5-8 rings at random heights, skip bottom/top 10 %
  const bandCount = 5 + Math.floor(rng() * 4);
  for (let i = 0; i < bandCount; i++) {
    const t = range(rng, 0.10, 0.90);              // fractional height
    const ringY = t * height;
    const shaftR = radius + (topR - radius) * t;   // interpolated shaft radius at this height
    const bandH = range(rng, 0.18, 0.38);
    const bandR = shaftR + range(rng, 0.12, 0.25); // proud of the shaft surface
    const ring = mesh(
      new THREE.TorusGeometry(bandR, bandH / 2, 8, 24),
      bandMat, 0, ringY, 0,
    );
    ring.rotation.x = Math.PI / 2; // torus flat in XZ, rings the shaft
    group.add(ring);
  }

  // Vertical access ladder — instanced rungs
  const rungGeo = new THREE.CylinderGeometry(0.03, 0.03, 0.30, 5);
  const rungMat = new THREE.MeshLambertMaterial({ color: 0x555050 });
  const rungCount = Math.floor(height / 0.40);
  const ladderIM = new THREE.InstancedMesh(rungGeo, rungMat, rungCount);
  const ldummy = new THREE.Object3D();
  for (let r = 0; r < rungCount; r++) {
    const ry = 0.5 + r * 0.40;
    const rfrac = ry / height;
    const shR = radius + (topR - radius) * rfrac + 0.06;
    ldummy.position.set(0, ry, -shR);
    ldummy.rotation.set(0, 0, Math.PI / 2);
    ldummy.updateMatrix();
    ladderIM.setMatrixAt(r, ldummy.matrix);
  }
  ladderIM.castShadow = true;
  group.add(ladderIM);
  // Ladder side rails
  for (const xs of [-0.18, 0.18]) {
    group.add(mesh(new THREE.CylinderGeometry(0.025, 0.025, height * 0.90, 5),
      rungMat, xs, height * 0.50, -(radius * 0.55 + topR * 0.45 + 0.09)));
  }

  // Platform ring near the top (maintenance walkway)
  const platY = height * 0.85;
  const platR = topR + (radius - topR) * (1 - 0.85) + 0.35;
  group.add(mesh(
    new THREE.CylinderGeometry(platR, platR, 0.12, 20),
    bandMat, 0, platY, 0,
  ));
  // Platform railing ring
  const platRail = new THREE.Mesh(
    new THREE.TorusGeometry(platR, 0.04, 6, 20),
    new THREE.MeshLambertMaterial({ color: 0x888888 }),
  );
  platRail.rotation.x = Math.PI / 2;
  platRail.position.set(0, platY + 0.45, 0);
  platRail.castShadow = true;
  group.add(platRail);

  // Aviation warning lights — two red beacons near the top
  const beaconMat = new THREE.MeshBasicMaterial({ color: 0xff1a00 });
  for (const ang of [0, Math.PI]) {
    const bx = Math.cos(ang) * (topR + 0.15);
    const bz = Math.sin(ang) * (topR + 0.15);
    const b = new THREE.Mesh(new THREE.SphereGeometry(0.10, 8, 6), beaconMat);
    b.position.set(bx, height - 0.3, bz);
    group.add(b);
  }

  // Cap lip at the very top — slightly thicker than the crown
  const capR = topR * 1.18;
  group.add(mesh(new THREE.CylinderGeometry(capR, capR, 0.35, 20), bandMat, 0, height - 0.17, 0));

  // One tall capsule covers the full shaft — crown radius is conservative so
  // pilots can fly tight lines along the shaft without phantom hits at the top.
  colliders.push({
    type: 'capsule',
    a: threeToPhys(0, 0, 0),
    b: threeToPhys(0, height, 0),
    radius: radius,
  });

  return { group, colliders };
}

// --- 28. antenna tower (lattice truss with whip + red beacon) ----------------

// Square lattice tower tapers from base to top; four corner legs with cross-
// bracing at each section. A whip antenna and pulsing red aviation light cap
// the top — classic island / hilltop radio mast. height in metres.
export function createAntennaTower(seed = 1, { height = 20 } = {}) {
  const rng = makeRng(seed);
  const group = new THREE.Group();
  const colliders = [];

  const sections = Math.round(height / 4);       // one truss panel every ~4 m
  const baseHalf = height * 0.065;               // half-width at ground (tapers to top)
  const topHalf  = height * 0.018;

  // Corner legs: four capsules, one per leg, full height
  for (let i = 0; i < 4; i++) {
    const a = (i / 4) * Math.PI * 2 + Math.PI / 4;
    const bx = Math.cos(a) * baseHalf, bz = Math.sin(a) * baseHalf;
    const tx = Math.cos(a) * topHalf,  tz = Math.sin(a) * topHalf;
    const legR = range(rng, 0.055, 0.065);
    const geo = new THREE.CylinderGeometry(legR * 0.7, legR, height, 6);
    const leg = mesh(geo, MAT.metalDark,
      (bx + tx) / 2, height / 2, (bz + tz) / 2);
    // Tilt leg inward to follow the taper
    leg.lookAt(new THREE.Vector3(tx, height, tz));
    leg.rotateX(Math.PI / 2);
    group.add(leg);
    colliders.push({
      type: 'capsule',
      a: threeToPhys(bx, 0, bz),
      b: threeToPhys(tx, height, tz),
      radius: legR,
    });
  }

  // Per-face X-bracing between every pair of consecutive section levels,
  // plus a horizontal ring plate at each level boundary.
  // Corner angles: π/4, 3π/4, 5π/4, 7π/4  (indices 0-3)
  const cornerAngles = [Math.PI / 4, 3 * Math.PI / 4, 5 * Math.PI / 4, 7 * Math.PI / 4];
  for (let s = 0; s < sections; s++) {
    const t0 = s / sections;
    const t1 = (s + 1) / sections;
    const h0 = height * t0;
    const h1 = height * t1;
    const hw0 = baseHalf + (topHalf - baseHalf) * t0;
    const hw1 = baseHalf + (topHalf - baseHalf) * t1;

    // Corner world positions at each level
    const corners0 = cornerAngles.map(a => new THREE.Vector3(Math.cos(a) * hw0, h0, Math.sin(a) * hw0));
    const corners1 = cornerAngles.map(a => new THREE.Vector3(Math.cos(a) * hw1, h1, Math.sin(a) * hw1));

    // X-brace each of the 4 faces (face i connects corner i → corner (i+1)%4)
    for (let f = 0; f < 4; f++) {
      const n = (f + 1) % 4;
      // Bar 1: corner[f] at h0 → corner[n] at h1
      makeDiagonalBar(group, corners0[f], corners1[n], 0.025, MAT.metalDark);
      // Bar 2: corner[n] at h0 → corner[f] at h1
      makeDiagonalBar(group, corners0[n], corners1[f], 0.025, MAT.metalDark);
    }

    // Horizontal ring plate at the top of each section (rotate into XZ, align square corners)
    const ringPlate = mesh(
      new THREE.TorusGeometry(hw1 * Math.SQRT2, 0.025, 4, 4),
      MAT.metalDark, 0, h1, 0,
    );
    ringPlate.rotation.x = Math.PI / 2;
    ringPlate.rotation.z = Math.PI / 4;
    group.add(ringPlate);
  }
  // Ring plate at ground level (base)
  {
    const ringPlate = mesh(
      new THREE.TorusGeometry(baseHalf * Math.SQRT2, 0.025, 4, 4),
      MAT.metalDark, 0, 0, 0,
    );
    ringPlate.rotation.x = Math.PI / 2;
    ringPlate.rotation.z = Math.PI / 4;
    group.add(ringPlate);
  }

  // Mid-tower access platform (service walkway at ~40 % height)
  const platFrac = 0.4;
  const platH = height * platFrac;
  const platHW = baseHalf + (topHalf - baseHalf) * platFrac;
  const platFloor = mesh(
    new THREE.BoxGeometry(platHW * 2.4, 0.08, platHW * 2.4),
    MAT.metalDark, 0, platH, 0,
  );
  group.add(platFloor);
  // Platform railing posts — four corner posts
  for (let i = 0; i < 4; i++) {
    const pa = (i / 4) * Math.PI * 2 + Math.PI / 4;
    const px = Math.cos(pa) * platHW * 1.1;
    const pz = Math.sin(pa) * platHW * 1.1;
    group.add(mesh(new THREE.BoxGeometry(0.04, 0.55, 0.04), MAT.metal, px, platH + 0.3, pz));
  }

  // Guy-wires: three catenary lines from 2/3 height to ground anchors
  const wireMat = new THREE.LineBasicMaterial({ color: 0x333333 });
  const guyTop = height * 0.65;
  const guyTopHW = baseHalf + (topHalf - baseHalf) * 0.65;
  for (let w = 0; w < 3; w++) {
    const wAng = (w / 3) * Math.PI * 2;
    const anchorR = height * 0.30;
    const ax = Math.cos(wAng) * anchorR;
    const az = Math.sin(wAng) * anchorR;
    const tx2 = Math.cos(wAng) * guyTopHW;
    const tz2 = Math.sin(wAng) * guyTopHW;
    const pts = [];
    const steps = 8;
    for (let k = 0; k <= steps; k++) {
      const fk = k / steps;
      const wx = tx2 + (ax - tx2) * fk;
      const wz = tz2 + (az - tz2) * fk;
      const sagged = guyTop * (1 - fk) - 1.8 * 4 * fk * (1 - fk);
      pts.push(new THREE.Vector3(wx, Math.max(0, sagged), wz));
    }
    const wireGeo = new THREE.BufferGeometry().setFromPoints(pts);
    group.add(new THREE.Line(wireGeo, wireMat));

    // Anchor plate at ground
    group.add(mesh(
      new THREE.BoxGeometry(0.35, 0.12, 0.35),
      MAT.metalDark, ax, 0.06, az,
    ));
  }

  // Mast / whip on top: thin cylinder
  const whipH = height * 0.18;
  const whipR = 0.025;
  group.add(mesh(new THREE.CylinderGeometry(whipR * 0.4, whipR, whipH, 6),
    MAT.metal, 0, height + whipH / 2, 0));
  colliders.push({
    type: 'capsule',
    a: threeToPhys(0, height, 0),
    b: threeToPhys(0, height + whipH, 0),
    radius: whipR,
  });

  // Aviation beacon: glowing red sphere at the whip tip — emissive for nighttime
  const beaconMat = new THREE.MeshBasicMaterial({ color: 0xff1a1a });
  const beacon = new THREE.Mesh(new THREE.SphereGeometry(0.14, 8, 6), beaconMat);
  beacon.position.set(0, height + whipH + 0.16, 0);
  beacon.castShadow = false;
  group.add(beacon);

  // Secondary small beacon at 2/3 height
  const beacon2Mat = new THREE.MeshBasicMaterial({ color: 0xff4400 });
  const b2 = new THREE.Mesh(new THREE.SphereGeometry(0.09, 7, 5), beacon2Mat);
  b2.position.set(0, height * 0.65, 0);
  group.add(b2);

  return { group, colliders };
}

// --- 29. tower crane (construction site landmark) --------------------------------

// Mast + horizontal jib + counter-jib; collide mast and jib boxes only.
// Real tower crane proportions: counter-jib ~40% of jib, cab at top of mast.
export function createCrane(seed = 1, { mastH = 18, jib = 12 } = {}) {
  const rng = makeRng(seed);
  const group = new THREE.Group();
  const colliders = [];
  const mastW = 0.55;          // square lattice mast cross-section
  const jibH = 0.4;            // jib beam depth
  const counterJib = jib * 0.42;
  const cabH = 1.0;            // operator cab block
  const yellow = new THREE.MeshLambertMaterial({ color: 0xf5c518 });
  const yellowDark = new THREE.MeshLambertMaterial({ color: 0xd4a810 });

  // Mast — true lattice: 4 corner tubes + X-brace on all 4 faces per section
  const mastOffset = mastW * 0.4;
  const mastCornerOffsets = [
    [ mastOffset,  mastOffset],
    [-mastOffset,  mastOffset],
    [-mastOffset, -mastOffset],
    [ mastOffset, -mastOffset],
  ];
  // 4 corner legs (full mast height)
  for (const [cx, cz] of mastCornerOffsets) {
    group.add(mesh(
      new THREE.CylinderGeometry(0.06, 0.07, mastH, 6),
      yellow, cx, mastH / 2, cz,
    ));
  }
  // X-brace on each of the 4 faces, every 1.8 m section
  const mastSections = Math.ceil(mastH / 1.8);
  for (let s = 0; s < mastSections; s++) {
    const y0 = s * (mastH / mastSections);
    const y1 = (s + 1) * (mastH / mastSections);
    // Face 0: corners 0→1  (front, +z)
    // Face 1: corners 1→2  (left,  -x)
    // Face 2: corners 2→3  (back,  -z)
    // Face 3: corners 3→0  (right, +x)
    for (let f = 0; f < 4; f++) {
      const [ax, az] = mastCornerOffsets[f];
      const [bx, bz] = mastCornerOffsets[(f + 1) % 4];
      const A0 = new THREE.Vector3(ax, y0, az);
      const A1 = new THREE.Vector3(ax, y1, az);
      const B0 = new THREE.Vector3(bx, y0, bz);
      const B1 = new THREE.Vector3(bx, y1, bz);
      makeDiagonalBar(group, A0, B1, 0.028, MAT.metalDark);
      makeDiagonalBar(group, B0, A1, 0.028, MAT.metalDark);
    }
    // Horizontal ring at top of each section
    if (s > 0) {
      group.add(mesh(new THREE.BoxGeometry(mastW + 0.06, 0.06, mastW + 0.06), MAT.metalDark, 0, y0, 0));
    }
  }

  // Mast access ladder along one face
  const mastRungGeo = new THREE.CylinderGeometry(0.022, 0.022, mastW * 0.7, 5);
  const mastRungMat = new THREE.MeshLambertMaterial({ color: 0x888828 });
  const mastRungCount = Math.floor(mastH / 0.35);
  const mastLadder = new THREE.InstancedMesh(mastRungGeo, mastRungMat, mastRungCount);
  const mld = new THREE.Object3D();
  for (let r = 0; r < mastRungCount; r++) {
    mld.position.set(0, 0.4 + r * 0.35, -(mastW / 2 + 0.04));
    mld.rotation.set(0, 0, Math.PI / 2);
    mld.updateMatrix();
    mastLadder.setMatrixAt(r, mld.matrix);
  }
  mastLadder.castShadow = true;
  group.add(mastLadder);

  // Horizontal stiffener rings on the mast at 1/4 intervals
  for (const frac of [0.25, 0.50, 0.75]) {
    group.add(mesh(
      new THREE.BoxGeometry(mastW + 0.1, 0.08, mastW + 0.1),
      yellowDark, 0, frac * mastH, 0,
    ));
  }

  // Cab / turntable block sitting on top of the mast.
  const cabY = mastH + cabH / 2;
  group.add(mesh(new THREE.BoxGeometry(mastW * 2.2, cabH, mastW * 2.2), yellow, 0, cabY, 0));
  group.add(mesh(new THREE.BoxGeometry(mastW * 1.2, cabH * 0.7, mastW * 1.4), MAT.glassDark,
    mastW * 0.5, cabY + cabH * 0.1, 0));

  // Cab ladder access from mast top
  group.add(mesh(new THREE.BoxGeometry(0.06, cabH * 1.1, 0.06),
    MAT.metalDark, mastW * 1.0, mastH + cabH * 0.5, -(mastW * 0.9)));

  // Jib extending in +x from top of cab — open truss (top chord + bottom chord + bracing).
  const jibY = mastH + cabH + jibH / 2;
  const jibChordR = 0.05;
  // Top chord
  group.add(mesh(new THREE.BoxGeometry(jib, jibH * 0.25, jibH * 0.25), yellow, jib / 2, jibY + jibH * 0.35, 0));
  // Bottom chord
  group.add(mesh(new THREE.BoxGeometry(jib, jibH * 0.25, jibH * 0.25), yellow, jib / 2, jibY - jibH * 0.35, 0));
  // Side rails (two thin flanges)
  for (const zOff of [-jibH * 0.35, jibH * 0.35]) {
    group.add(mesh(new THREE.BoxGeometry(jib, jibH * 0.25, jibH * 0.25), yellowDark, jib / 2, jibY, zOff));
  }
  // Vertical + diagonal braces every ~1.5 m
  const jibPanels = Math.ceil(jib / 1.5);
  for (let p = 0; p <= jibPanels; p++) {
    const bx = (p / jibPanels) * jib;
    const topPt   = new THREE.Vector3(bx, jibY + jibH * 0.35,  0);
    const botPt   = new THREE.Vector3(bx, jibY - jibH * 0.35,  0);
    makeDiagonalBar(group, topPt, botPt, jibChordR, yellowDark);
    if (p < jibPanels) {
      const bx2 = ((p + 1) / jibPanels) * jib;
      makeDiagonalBar(group, topPt, botPt.clone().setX(bx2), jibChordR * 0.8, yellowDark);
    }
  }

  // Counter-jib extending in -x — open truss
  const cjibX = -counterJib / 2;
  // Top chord
  group.add(mesh(new THREE.BoxGeometry(counterJib, jibH * 0.25, jibH * 0.25), yellow, cjibX, jibY + jibH * 0.35, 0));
  // Bottom chord
  group.add(mesh(new THREE.BoxGeometry(counterJib, jibH * 0.25, jibH * 0.25), yellow, cjibX, jibY - jibH * 0.35, 0));
  // Braces
  const cjibPanels = Math.ceil(counterJib / 1.5);
  for (let p = 0; p <= cjibPanels; p++) {
    const bx = -(p / cjibPanels) * counterJib;
    const topPt = new THREE.Vector3(bx, jibY + jibH * 0.35, 0);
    const botPt = new THREE.Vector3(bx, jibY - jibH * 0.35, 0);
    makeDiagonalBar(group, topPt, botPt, jibChordR, yellowDark);
    if (p < cjibPanels) {
      const bx2 = -((p + 1) / cjibPanels) * counterJib;
      makeDiagonalBar(group, topPt, botPt.clone().setX(bx2), jibChordR * 0.8, yellowDark);
    }
  }
  // Counter-weight block at tip of counter-jib.
  group.add(mesh(new THREE.BoxGeometry(jibH * 1.5, jibH * 2.0, jibH * 1.5), MAT.metalDark,
    -counterJib + jibH, jibY - jibH * 0.5, 0));

  // Jib head peak — triangular apex brace at mast-jib junction
  group.add(mesh(
    new THREE.CylinderGeometry(0.04, 0.04, jibH * 2.8, 4),
    yellowDark, 0, jibY + jibH * 1.0, 0,
  ));

  // Trolley on the jib (visual only — no collider, fly-through gap).
  const trolleyX = range(rng, jib * 0.3, jib * 0.75);
  group.add(mesh(new THREE.BoxGeometry(0.35, 0.25, 0.35), MAT.metalDark, trolleyX, jibY - jibH / 2, 0));
  // Hook cable — thin cylinder hanging below trolley.
  const hookLen = range(rng, mastH * 0.25, mastH * 0.5);
  group.add(mesh(
    new THREE.CylinderGeometry(0.03, 0.03, hookLen, 5),
    MAT.metalDark, trolleyX, jibY - jibH / 2 - hookLen / 2, 0,
  ));
  // Hook block.
  group.add(mesh(new THREE.BoxGeometry(0.25, 0.25, 0.25), MAT.metalDark,
    trolleyX, jibY - jibH / 2 - hookLen - 0.12, 0));

  // Hazard beacon on the jib tip
  const hazMat = new THREE.MeshBasicMaterial({ color: 0xff2200 });
  const haz = new THREE.Mesh(new THREE.SphereGeometry(0.10, 7, 5), hazMat);
  haz.position.set(jib, jibY + jibH * 0.5, 0);
  group.add(haz);

  // Colliders: mast, jib, counter-jib only. Physics frame: threeToPhys(x,y,z)->[x,-z,y].
  colliders.push(
    // Mast box (x east, y north, z up in physics).
    { type: 'box', center: threeToPhys(0, mastH / 2, 0), half: [mastW / 2, mastW / 2, mastH / 2], yaw: 0 },
    // Jib box.
    { type: 'box', center: threeToPhys(jib / 2, jibY, 0), half: [jib / 2, jibH / 2, jibH / 2], yaw: 0 },
    // Counter-jib box.
    { type: 'box', center: threeToPhys(cjibX, jibY, 0), half: [counterJib / 2, jibH / 2, jibH / 2], yaw: 0 },
  );

  return { group, colliders };
}

// --- 30. wind turbine (landmark verticality, Azores island feel) ---------------

// Tapered white tower with nacelle on top; three long blades rotate slightly
// per seed for visual variety. Blades intentionally non-colliding so FPV pilots
// can thread through — only the solid tower + nacelle block.
export function createWindTurbine(seed = 1, { towerH = 24, blade = 10 } = {}) {
  const rng = makeRng(seed);
  const group = new THREE.Group();
  const white = new THREE.MeshLambertMaterial({ color: 0xf0f0ee });
  const grey  = new THREE.MeshLambertMaterial({ color: 0xd0ceca });
  const greyDark = new THREE.MeshLambertMaterial({ color: 0xa8a4a0 });

  // Tower: tapered cylinder, more segments for a smooth silhouette.
  const rBase = 1.0, rTop = 0.6;
  group.add(mesh(new THREE.CylinderGeometry(rTop, rBase, towerH, 18), white, 0, towerH / 2, 0));

  // Service door at tower base
  group.add(mesh(
    new THREE.BoxGeometry(0.7, 1.3, 0.12),
    greyDark, 0, 0.65, -(rBase + 0.01),
  ));
  // Access ladder rungs up the tower
  const turbRungGeo = new THREE.CylinderGeometry(0.022, 0.022, 0.32, 5);
  const turbRungMat = new THREE.MeshLambertMaterial({ color: 0xa0a0a0 });
  const turbRungCount = Math.floor(towerH * 0.85 / 0.38);
  const turbLadder = new THREE.InstancedMesh(turbRungGeo, turbRungMat, turbRungCount);
  const tld = new THREE.Object3D();
  for (let r = 0; r < turbRungCount; r++) {
    const ry = 1.5 + r * 0.38;
    const rfrac = ry / towerH;
    const shR = rBase + (rTop - rBase) * rfrac + 0.06;
    tld.position.set(0, ry, -shR);
    tld.rotation.set(0, 0, Math.PI / 2);
    tld.updateMatrix();
    turbLadder.setMatrixAt(r, tld.matrix);
  }
  turbLadder.castShadow = true;
  group.add(turbLadder);

  // Nacelle: rectangular housing sitting on the tower top.
  const nacW = 3.2, nacH = 2.2, nacD = 5.5;
  const nacY = towerH + nacH / 2;
  group.add(mesh(new THREE.BoxGeometry(nacW, nacH, nacD), grey, 0, nacY, nacD * 0.05));

  // Nacelle vents — small raised panels on the nacelle top
  for (let v = 0; v < 3; v++) {
    const vz = (v - 1) * nacD * 0.28;
    group.add(mesh(
      new THREE.BoxGeometry(nacW * 0.4, 0.14, nacD * 0.10),
      greyDark, 0, nacY + nacH / 2 + 0.07, nacD * 0.05 + vz,
    ));
  }

  // Nacelle anemometer (small cup assembly at nacelle back)
  group.add(mesh(new THREE.CylinderGeometry(0.04, 0.04, 0.5, 6),
    MAT.metalDark, 0, nacY + nacH / 2 + 0.25, nacD * 0.47));
  // Three anemometer cups
  for (let ac = 0; ac < 3; ac++) {
    const aang = (ac / 3) * Math.PI * 2;
    const acx = Math.cos(aang) * 0.18;
    const acz = Math.sin(aang) * 0.18;
    group.add(mesh(new THREE.SphereGeometry(0.07, 5, 4),
      MAT.metal, acx, nacY + nacH / 2 + 0.55, nacD * 0.47 + acz));
  }

  // Hub: slightly larger, flatter cylinder on the nacelle front face.
  const hubR = 0.55, hubZ = towerH + nacH / 2;
  group.add(mesh(new THREE.CylinderGeometry(hubR, hubR, 0.7, 12), grey, 0, hubZ, -nacD / 2));
  // Hub nose cone — small tapered cap forward of hub
  group.add(mesh(new THREE.ConeGeometry(hubR * 0.55, 0.60, 10),
    greyDark, 0, hubZ, -nacD / 2 - 0.65));

  // Three blades: long tapered extrusions, evenly spaced 120 °.
  // Blade cross-section: a thin lens shape extruded along blade length.
  const bladeShape = new THREE.Shape();
  const bW = 0.9; // root chord width
  bladeShape.moveTo(-bW / 2, 0);
  bladeShape.quadraticCurveTo(0, 0.22, bW / 2, 0);
  bladeShape.quadraticCurveTo(0, -0.10, -bW / 2, 0);
  const bladeGeo = new THREE.ExtrudeGeometry(bladeShape, {
    depth: blade,
    bevelEnabled: false,
    steps: 4,  // more steps for smoother twist
  });
  // Taper: scale tip to ~20 % chord via vertex manipulation.
  const pos = bladeGeo.attributes.position;
  for (let i = 0; i < pos.count; i++) {
    const t = Math.max(0, pos.getZ(i)) / blade; // 0 at root, 1 at tip
    const sc = 1 - t * 0.8;
    pos.setX(i, pos.getX(i) * sc);
    pos.setY(i, pos.getY(i) * sc);
  }
  bladeGeo.computeVertexNormals();

  // Blade tip striping material (red tip safety marking)
  const bladeTipMat = new THREE.MeshLambertMaterial({ color: 0xee2222 });

  const hubOffset = new THREE.Vector3(0, hubZ, -nacD / 2);
  const rotBase = range(rng, 0, Math.PI * 2 / 3); // random start angle
  for (let i = 0; i < 3; i++) {
    const ang = rotBase + (i / 3) * Math.PI * 2;
    const blade3 = new THREE.Mesh(bladeGeo, white);
    blade3.castShadow = true;
    // Pivot point is the hub centre; blade extrudes along +Z (local), so rotate
    // the mesh so Z becomes the radial direction.
    blade3.rotation.z = ang;       // spin around hub axis
    blade3.rotation.x = Math.PI / 2; // stand blades upright (hub axis = world -Z)
    blade3.position.copy(hubOffset);
    group.add(blade3);

    // Blade root fairing — small cylinder where blade meets hub
    const rootFairing = mesh(
      new THREE.CylinderGeometry(0.14, 0.18, 0.45, 8),
      greyDark,
      Math.sin(ang) * hubR * 0.6,
      hubZ + Math.cos(ang) * hubR * 0.6,
      -nacD / 2,
    );
    rootFairing.rotation.z = ang;
    group.add(rootFairing);
  }

  // Aviation beacon on top of nacelle
  const beaconMat = new THREE.MeshBasicMaterial({ color: 0xff1a00 });
  const beacon = new THREE.Mesh(new THREE.SphereGeometry(0.10, 8, 6), beaconMat);
  beacon.position.set(0, nacY + nacH / 2 + 0.15, nacD * 0.05);
  group.add(beacon);

  return {
    group,
    colliders: [
      // Tower: capsule from ground to top.
      { type: 'capsule', a: threeToPhys(0, 0, 0), b: threeToPhys(0, towerH, 0), radius: rBase },
      // Nacelle box: solid housing only, blades left open.
      { type: 'box', center: threeToPhys(0, nacY, nacD * 0.05), half: [nacW / 2, nacD / 2, nacH / 2], yaw: 0 },
    ],
  };
}

// --- 31. Dutch windmill (stone tower + conical cap + four lattice sails) ------
// Tower tapers slightly from base to cap. Sails are wooden lattice crosses
// mounted on a hub at cap level; each sail arm gets a box collider so a
// tight approach has real consequences. Tower capsule is the primary hazard.
export function createDutchWindmill(seed = 1, { height = 10 } = {}) {
  const rng = makeRng(seed);
  const group = new THREE.Group();
  const colliders = [];

  const baseR = height * 0.13;     // base outer radius ~1.3 m on a 10 m tower
  const topR  = baseR * 0.72;      // tower narrows toward the cap
  const capH  = height * 0.22;     // conical cap height

  // Stone tower body — more radial segments for a less blocky read.
  group.add(mesh(
    new THREE.CylinderGeometry(topR, baseR, height, 18),
    MAT.rock, 0, height / 2, 0,
  ));

  // Brick course detail: alternating darker/lighter horizontal bands
  const brickCourseMat = new THREE.MeshLambertMaterial({ color: 0x7a7068 });
  const courseCount = Math.floor(height / 0.55);
  const courseGeo = new THREE.CylinderGeometry(0, 0, 0.05, 18, 1, true);
  // Use a single torus per course for the mortar joint look
  for (let c = 1; c < courseCount; c++) {
    const cy = c * (height / courseCount);
    const cr = baseR + (topR - baseR) * (cy / height) + 0.01;
    const course = mesh(
      new THREE.TorusGeometry(cr, 0.028, 4, 18),
      brickCourseMat, 0, cy, 0,
    );
    course.rotation.x = Math.PI / 2;
    group.add(course);
  }

  // Arched entrance — door surround at base (a slightly proud box)
  const doorW = baseR * 0.55, doorH2 = height * 0.1;
  group.add(mesh(
    new THREE.BoxGeometry(doorW + 0.12, doorH2 + 0.1, 0.12),
    brickCourseMat, 0, doorH2 / 2, -(baseR - 0.04),
  ));
  // Dark door fill
  group.add(mesh(new THREE.BoxGeometry(doorW, doorH2, 0.10), MAT.glassDark,
    0, doorH2 / 2, -(baseR + 0.01)));

  // Multiple window slits at different heights
  for (const frac of [0.35, 0.55, 0.72]) {
    group.add(mesh(
      new THREE.BoxGeometry(baseR * 0.20, height * 0.07, baseR * 0.06),
      MAT.glassDark, 0, height * frac, -topR,
    ));
  }

  // Conical cap (thatched / dark wood tone) with more faces
  const cap = mesh(
    new THREE.ConeGeometry(topR * 1.1, capH, 18),
    MAT.wood, 0, height + capH / 2, 0,
  );
  group.add(cap);

  // Cap finial — small ball at the apex
  group.add(mesh(new THREE.SphereGeometry(0.10, 7, 5), MAT.metalDark,
    0, height + capH + 0.10, 0));

  // Gallery ledge at cap base (the balcony)
  const galR = topR * 1.25;
  group.add(mesh(
    new THREE.CylinderGeometry(galR, galR, 0.10, 18),
    MAT.metalDark, 0, height + 0.05, 0,
  ));
  // Gallery railing — torus ring + corner posts
  const galRail = new THREE.Mesh(
    new THREE.TorusGeometry(galR, 0.04, 6, 18),
    MAT.metal,
  );
  galRail.rotation.x = Math.PI / 2;
  galRail.position.set(0, height + 0.55, 0);
  galRail.castShadow = true;
  group.add(galRail);
  // Railing posts
  const postGeo = new THREE.BoxGeometry(0.05, 0.5, 0.05);
  for (let p = 0; p < 8; p++) {
    const pa = (p / 8) * Math.PI * 2;
    group.add(mesh(postGeo, MAT.metal, Math.cos(pa) * galR, height + 0.30, Math.sin(pa) * galR));
  }

  // Sail hub: cylinder proud of the tower face.
  const hubY   = height + capH * 0.08;   // slightly below cap midpoint
  const hubZ   = -(topR * 1.05);          // flush against the -z face
  const hubR   = topR * 0.20;
  group.add(mesh(
    new THREE.CylinderGeometry(hubR, hubR, 0.30, 10),
    MAT.metalDark, 0, hubY, hubZ,
  ));

  // Four sails at 45-deg intervals. Each sail: a long spar + multiple crossbars
  // with lattice slats for a more detailed look.
  const sailL   = height * range(rng, 0.58, 0.68); // half-length (spoke to tip)
  const sparW   = 0.12;
  const sparD   = 0.06;
  const latticeH = sailL * 0.18; // crossbar strip height
  for (let i = 0; i < 4; i++) {
    const ang = (i / 4) * Math.PI * 2 + range(rng, -0.12, 0.12);
    const sx  = Math.cos(ang) * sailL * 0.5;
    const sy  = hubY + Math.sin(ang) * sailL * 0.5;
    // Main spar.
    const spar = mesh(
      new THREE.BoxGeometry(sparW, sailL, sparD),
      MAT.wood, sx, sy, hubZ - 0.05,
    );
    spar.rotation.z = ang;
    group.add(spar);
    // Five crossbars per sail (more than before).
    for (let j = 1; j <= 5; j++) {
      const f   = j / 6;
      const bx  = Math.cos(ang) * sailL * (f - 0.5);
      const by  = hubY + Math.sin(ang) * sailL * (f - 0.5);
      const bar = mesh(
        new THREE.BoxGeometry(latticeH * (1 - f * 0.3), sparW * 0.7, sparD * 0.8),
        MAT.wood, bx, by, hubZ - 0.07,
      );
      bar.rotation.z = ang;
      group.add(bar);
    }
    // Sail canvas panels — thin flat planes between the crossbars
    for (let j = 0; j < 4; j++) {
      const f0 = (j + 1) / 6;
      const f1 = (j + 2) / 6;
      const fm = (f0 + f1) / 2;
      const pbx = Math.cos(ang) * sailL * (fm - 0.5);
      const pby = hubY + Math.sin(ang) * sailL * (fm - 0.5);
      const panelW = latticeH * (1 - fm * 0.25) * 0.9;
      const panelH2 = sailL / 6 * 0.85;
      const panel = mesh(
        new THREE.BoxGeometry(panelW, panelH2, 0.015),
        MAT.wall, pbx, pby, hubZ - 0.07,
      );
      panel.rotation.z = ang;
      group.add(panel);
    }
    // Collider per sail arm (thin capsule from hub to tip).
    const tx = Math.cos(ang) * sailL, ty = Math.sin(ang) * sailL;
    colliders.push({
      type: 'capsule',
      a: threeToPhys(0, hubY, hubZ),
      b: threeToPhys(tx, hubY + ty, hubZ),
      radius: 0.09,
    });
  }

  // Tower capsule — the main solid you must clear.
  colliders.push({
    type: 'capsule',
    a: [0, 0, 0],
    b: [0, 0, height + capH],
    radius: baseR,
  });

  return { group, colliders };
}

// --- 32. grain silo (tall corrugated metal cylinder + domed cap) ---------------

// One capsule covers the full height; corrugation rings are purely visual.
// Real silos: 10–15 m tall, 2–4 m radius — classic vertical challenge.
export function createGrainSilo(seed = 1, { height = 12, radius = 2.5 } = {}) {
  const rng = makeRng(seed);
  const group = new THREE.Group();

  // Slight colour variation between silos.
  const tint = range(rng, 0.88, 1.0);
  const siloMat = new THREE.MeshLambertMaterial({
    color: new THREE.Color(0x9aa0a6).multiplyScalar(tint),
  });
  const siloAccent = new THREE.MeshLambertMaterial({
    color: new THREE.Color(0x7a8086).multiplyScalar(tint),
  });

  // Main barrel — more radial segments for a rounder silhouette.
  const barrel = mesh(
    new THREE.CylinderGeometry(radius, radius * 1.02, height, 32),
    siloMat, 0, height / 2, 0,
  );
  group.add(barrel);

  // Wide concrete footing at the base
  group.add(mesh(
    new THREE.CylinderGeometry(radius * 1.08, radius * 1.12, 0.5, 24),
    MAT.rock, 0, 0.25, 0,
  ));

  // Corrugation rings: thin tori spaced evenly, double density for realism.
  const ringCount = Math.round(height / 0.55);
  const ringMat = MAT.metalDark;
  for (let i = 0; i < ringCount; i++) {
    const y = 0.5 + i * (height / ringCount);
    const ring = mesh(
      new THREE.TorusGeometry(radius + 0.05, 0.055, 6, 28),
      ringMat, 0, y, 0,
    );
    ring.rotation.x = Math.PI / 2;
    group.add(ring);
  }

  // Vertical seam weld lines — two metal strips running the full height
  for (const ang of [0, Math.PI]) {
    const seamX = Math.cos(ang) * (radius + 0.02);
    const seamZ = Math.sin(ang) * (radius + 0.02);
    group.add(mesh(
      new THREE.BoxGeometry(0.06, height * 0.95, 0.06),
      siloAccent, seamX, height * 0.5, seamZ,
    ));
  }

  // Access ladder on the silo face — instanced rungs
  const siloRungGeo = new THREE.CylinderGeometry(0.025, 0.025, 0.30, 5);
  const siloRungMat = new THREE.MeshLambertMaterial({ color: 0x666a70 });
  const siloRungCount = Math.floor(height / 0.42);
  const siloLadder = new THREE.InstancedMesh(siloRungGeo, siloRungMat, siloRungCount);
  const sld = new THREE.Object3D();
  for (let r = 0; r < siloRungCount; r++) {
    sld.position.set(0, 0.6 + r * 0.42, -(radius + 0.06));
    sld.rotation.set(0, 0, Math.PI / 2);
    sld.updateMatrix();
    siloLadder.setMatrixAt(r, sld.matrix);
  }
  siloLadder.castShadow = true;
  group.add(siloLadder);
  // Ladder rails
  for (const xs of [-0.18, 0.18]) {
    group.add(mesh(new THREE.CylinderGeometry(0.022, 0.022, height * 0.92, 5),
      siloRungMat, xs, height * 0.5, -(radius + 0.08)));
  }

  // Top service platform ring (annular ledge at barrel top)
  const platR = radius * 1.06;
  group.add(mesh(
    new THREE.CylinderGeometry(platR, platR, 0.10, 24),
    siloAccent, 0, height + 0.05, 0,
  ));
  // Platform railing
  const siloRail = new THREE.Mesh(
    new THREE.TorusGeometry(platR, 0.045, 6, 24),
    new THREE.MeshLambertMaterial({ color: 0x888888 }),
  );
  siloRail.rotation.x = Math.PI / 2;
  siloRail.position.set(0, height + 0.52, 0);
  siloRail.castShadow = true;
  group.add(siloRail);

  // Domed cap: hemisphere sitting on top of the barrel.
  const domeR = radius * 1.04;
  const dome = mesh(
    new THREE.SphereGeometry(domeR, 24, 12, 0, Math.PI * 2, 0, Math.PI / 2),
    MAT.metalDark, 0, height, 0,
  );
  group.add(dome);

  // Vent nub at apex.
  group.add(mesh(new THREE.CylinderGeometry(0.12, 0.18, 0.4, 8), MAT.metalDark, 0, height + domeR + 0.2, 0));
  // Vent cap umbrella — small flat disk over the vent nub
  group.add(mesh(new THREE.CylinderGeometry(0.30, 0.26, 0.07, 10), siloAccent, 0, height + domeR + 0.45, 0));

  // One capsule: axis runs from ground centre to dome apex.
  const colliders = [
    { type: 'capsule', a: threeToPhys(0, 0, 0), b: threeToPhys(0, height + domeR, 0), radius },
  ];
  return { group, colliders };
}

// --- 33. cooling tower (hyperboloid concrete, waisted silhouette) ----------------

// Classic nuclear/industrial hyperbolic tower. Shell is a stack of thin
// CylinderGeometry rings whose radii follow a hyperboloid profile, giving
// the characteristic waist. One capsule collider covers the full height —
// keep the interior open so pilots can thread the top.
export function createCoolingTower(seed = 1, { height = 18, radius = 5 } = {}) {
  const rng = makeRng(seed);
  const group = new THREE.Group();
  const colliders = [];

  const rings = 26;           // more rings = smoother waist curve
  const segs = 24;            // more radial segments for roundness
  const wallT = 0.28;         // shell thickness (concrete)
  // Waist sits at ~35 % of height; top and base flare out.
  const waistFrac = range(rng, 0.30, 0.40);
  const waistR = radius * range(rng, 0.62, 0.72);
  const topR = radius * range(rng, 0.78, 0.90);

  // Bind the per-instance parameters into a local alias for brevity.
  const hyperR = (t) => hyperboloidR(t, waistFrac, waistR, topR, radius);

  const concreteColor = range(rng, 0, 1) < 0.5 ? 0xb0a898 : 0x9e9488;
  const mat = new THREE.MeshLambertMaterial({ color: concreteColor });
  const concreteDark = new THREE.MeshLambertMaterial({ color: 0x7a7268 });

  for (let i = 0; i < rings; i++) {
    const t0 = i / rings;
    const t1 = (i + 1) / rings;
    const y0 = t0 * height;
    const y1 = t1 * height;
    const r0 = hyperR(t0);
    const r1 = hyperR(t1);
    const ringH = y1 - y0;
    const geo = new THREE.CylinderGeometry(r1, r0, ringH, segs, 1, true);
    group.add(mesh(geo, mat, 0, y0 + ringH / 2, 0));
  }

  // Flat toroidal lip at the top for visual read.
  const lipGeo = new THREE.CylinderGeometry(topR, topR - wallT * 2, wallT * 2, segs);
  group.add(mesh(lipGeo, mat, 0, height - wallT, 0));

  // Crown rim — a wider flat ring giving the classic thick-lipped crown
  group.add(mesh(
    new THREE.CylinderGeometry(topR + 0.25, topR, 0.35, segs),
    concreteDark, 0, height - 0.10, 0,
  ));

  // Base flare — widened concrete foot ring
  const baseR2 = hyperR(0);
  group.add(mesh(
    new THREE.CylinderGeometry(baseR2, baseR2 + 0.5, 1.2, segs),
    concreteDark, 0, 0.6, 0,
  ));

  // Support columns at the base: angled "A-frame" stilts around the perimeter
  const colCount = 12;
  const colMat = new THREE.MeshLambertMaterial({ color: concreteColor });
  const colH = height * 0.12;
  const colR = 0.18;
  for (let c = 0; c < colCount; c++) {
    const ca = (c / colCount) * Math.PI * 2;
    const cr = baseR2 + 0.1;
    const cx = Math.cos(ca) * cr;
    const cz = Math.sin(ca) * cr;
    const col = mesh(
      new THREE.CylinderGeometry(colR * 0.7, colR, colH, 7),
      colMat, cx, colH / 2, cz,
    );
    // Angle each column outward slightly
    col.rotation.z = Math.cos(ca) * 0.12;
    col.rotation.x = -Math.sin(ca) * 0.12;
    group.add(col);
  }

  // Weathering stripes — horizontal bands at 1/4 and 1/2 height
  const stripeColor1 = range(rng, 0, 1) < 0.5 ? 0x8a8078 : 0x6e6860;
  const stripeMat1 = new THREE.MeshLambertMaterial({ color: stripeColor1 });
  for (const frac of [0.15, 0.30, 0.50]) {
    const stripeY = height * frac;
    const stripeR = hyperR(frac) + 0.01;
    const stripeGeo = new THREE.CylinderGeometry(stripeR, stripeR, 0.35, segs, 1, true);
    group.add(mesh(stripeGeo, stripeMat1, 0, stripeY, 0));
  }

  // Aviation beacon at the crown rim
  const beaconMat = new THREE.MeshBasicMaterial({ color: 0xff1a00 });
  for (const bang of [0, Math.PI * 0.66, Math.PI * 1.33]) {
    const bx = Math.cos(bang) * (topR + 0.1);
    const bz = Math.sin(bang) * (topR + 0.1);
    const b = new THREE.Mesh(new THREE.SphereGeometry(0.12, 7, 5), beaconMat);
    b.position.set(bx, height + 0.2, bz);
    group.add(b);
  }

  // Single capsule: spine runs ground to top, radius = waist for minimal
  // invisible wall while still blocking the concrete shell.
  colliders.push({
    type: 'capsule',
    a: threeToPhys(0, 0, 0),
    b: threeToPhys(0, height, 0),
    radius: waistR,
  });

  return { group, colliders };
}

// --- 34. RTG container gantry crane (port / container depot landmark) --------

// Rubber-tyred gantry (RTG) container crane straddling a container stack along
// local X (`span` = center-to-center wheel sill spacing). Leaves the central
// container bay completely open below the overhead bridge girder so pilots can
// fly through the portal or power-loop the girder and suspended spreader bar.
export function createGantryCrane(seed = 1, {
  span = 11.2,
  height = 14.0,
  depth = 5.4,
  spreaderY = 9.4,
} = {}) {
  const rng = makeRng(seed);
  const group = new THREE.Group();
  const colliders = [];

  // Authentic port RTG livery — terracotta-orange or crane safety yellow
  const mainHex = rng() < 0.55 ? 0xd96b27 : 0xe0aa24;
  const trimHex = mainHex === 0xd96b27 ? 0xb5531a : 0xbd8c1a;
  const mainMat = new THREE.MeshLambertMaterial({ color: mainHex });
  const trimMat = new THREE.MeshLambertMaterial({ color: trimHex });
  const darkSteel = new THREE.MeshLambertMaterial({ color: 0x353b42 });
  const rubberMat = new THREE.MeshLambertMaterial({ color: 0x1e2024 });
  const hubMat = new THREE.MeshLambertMaterial({ color: 0x9aa2aa });
  const whiteMat = new THREE.MeshLambertMaterial({ color: 0xe6e8eb });
  const hazardMat = new THREE.MeshLambertMaterial({ color: 0xf2c12e });
  const cableMat = new THREE.MeshLambertMaterial({ color: 0x2a2e33 });

  const halfS = span / 2;
  const halfD = depth / 2;
  const wheelR = 0.62;
  const sillY = wheelR * 2 + 0.25;
  const girderH = 1.05;
  const girderY = height - girderH * 0.5;
  const overhang = 1.4;
  const girderLen = span + overhang * 2;
  const legTopZ = halfD * 0.42;
  const legBotZ = halfD * 0.84;

  // 1. Twin heavy wheel-bogie sills + 4 dual rubber tyres per side
  for (const xs of [-1, 1]) {
    const sx = xs * halfS;
    // Lower bogie sill beam
    group.add(mesh(new THREE.BoxGeometry(0.95, 0.68, depth + 0.9), mainMat, sx, sillY, 0));
    // Yellow/black end bumpers
    for (const zs of [-1, 1]) {
      group.add(mesh(new THREE.BoxGeometry(1.02, 0.34, 0.28), hazardMat,
        sx, sillY - 0.14, zs * (halfD + 0.52)));
    }
    // Two wheel bogie pairs per sill (front + rear, dual tyres each)
    for (const wz of [-halfD * 0.72, halfD * 0.72]) {
      // Fork housing connecting sill to axle
      group.add(mesh(new THREE.BoxGeometry(0.82, 0.72, 0.65), darkSteel, sx, wheelR + 0.36, wz));
      for (const tx of [-0.26, 0.26]) {
        const tyre = mesh(new THREE.CylinderGeometry(wheelR, wheelR, 0.28, 12), rubberMat,
          sx + tx, wheelR, wz);
        tyre.rotation.z = Math.PI / 2;
        group.add(tyre);
        const hub = mesh(new THREE.CylinderGeometry(wheelR * 0.44, wheelR * 0.44, 0.30, 8), hubMat,
          sx + tx, wheelR, wz);
        hub.rotation.z = Math.PI / 2;
        group.add(hub);
      }
    }
    // Collider for each bogie sill (full wheel + sill envelope)
    colliders.push({
      type: 'box',
      center: threeToPhys(sx, sillY * 0.55, 0),
      half: [0.55, (depth + 1.0) / 2, sillY * 0.55],
      yaw: 0,
    });
  }

  // Diesel generator power-pack mounted on the +X bogie sill
  group.add(mesh(new THREE.BoxGeometry(1.15, 1.35, 2.3), whiteMat, halfS, sillY + 0.98, 0));
  group.add(mesh(new THREE.BoxGeometry(1.19, 0.55, 0.85), darkSteel, halfS, sillY + 1.15, 0.5));
  group.add(mesh(new THREE.CylinderGeometry(0.08, 0.09, 1.1, 7), darkSteel,
    halfS + 0.35, sillY + 2.1, -0.75));

  // 2. Four A-frame box-girder portal legs + horizontal portal tie beams + braces
  const legBotY = sillY + 0.34;
  const legTopY = girderY - girderH * 0.45;
  for (const xs of [-1, 1]) {
    const sx = xs * halfS;
    for (const zs of [-1, 1]) {
      const p0 = new THREE.Vector3(sx, legBotY, zs * legBotZ);
      const p1 = new THREE.Vector3(sx, legTopY, zs * legTopZ);
      makeDiagonalBar(group, p0, p1, 0.28, mainMat);
      colliders.push({
        type: 'capsule',
        a: threeToPhys(p0.x, p0.y, p0.z),
        b: threeToPhys(p1.x, p1.y, p1.z),
        radius: 0.30,
      });
    }
    // Mid-height & upper horizontal portal tie beams connecting front/back legs
    for (const frac of [0.36, 0.72]) {
      const ty = legBotY + (legTopY - legBotY) * frac;
      const tzHalf = legBotZ + (legTopZ - legBotZ) * frac;
      group.add(mesh(new THREE.BoxGeometry(0.32, 0.34, tzHalf * 2), trimMat, sx, ty, 0));
    }
    // Diagonal K-brace in the upper A-frame bay
    const midY = legBotY + (legTopY - legBotY) * 0.72;
    const midZ = legBotZ + (legTopZ - legBotZ) * 0.72;
    makeDiagonalBar(group,
      new THREE.Vector3(sx, midY, -midZ),
      new THREE.Vector3(sx, legTopY, 0),
      0.11, darkSteel);
    makeDiagonalBar(group,
      new THREE.Vector3(sx, midY, midZ),
      new THREE.Vector3(sx, legTopY, 0),
      0.11, darkSteel);
  }

  // Access ladder + safety cage climbing the -X / +Z leg
  const ladX = -halfS - 0.36;
  const ladSteps = Math.floor((legTopY - legBotY) / 0.45);
  for (let i = 0; i < ladSteps; i++) {
    const f = i / Math.max(1, ladSteps - 1);
    const ly = legBotY + (legTopY - legBotY) * f;
    const lz = legBotZ + (legTopZ - legBotZ) * f;
    group.add(mesh(new THREE.BoxGeometry(0.05, 0.04, 0.42), darkSteel, ladX, ly, lz));
  }

  // 3. Twin overhead box girders spanning the container yard + top catwalk rails
  const girderZOff = legTopZ;
  for (const zs of [-1, 1]) {
    const gz = zs * girderZOff;
    group.add(mesh(new THREE.BoxGeometry(girderLen, girderH, 0.56), mainMat, 0, girderY, gz));
    // Contrast stripe along outer girder web
    group.add(mesh(new THREE.BoxGeometry(girderLen - 0.1, 0.24, 0.58), whiteMat, 0, girderY + 0.06, gz));
    // Top steel trolley rail
    group.add(mesh(new THREE.BoxGeometry(girderLen - 0.4, 0.12, 0.14), darkSteel,
      0, girderY + girderH * 0.56, gz));
    // Top walkway safety handrail (posts + top bar)
    const railZ = gz + zs * 0.30;
    const railY = girderY + girderH * 0.5 + 0.95;
    group.add(mesh(new THREE.BoxGeometry(girderLen - 0.4, 0.05, 0.05), darkSteel, 0, railY, railZ));
    group.add(mesh(new THREE.BoxGeometry(girderLen - 0.4, 0.04, 0.04), darkSteel, 0, railY - 0.45, railZ));
    for (let p = -3; p <= 3; p++) {
      group.add(mesh(new THREE.BoxGeometry(0.05, 0.95, 0.05), darkSteel,
        (p / 3) * (girderLen * 0.46), railY - 0.47, railZ));
    }
  }
  // End tie beams capping the overhanging girders
  for (const xs of [-1, 1]) {
    group.add(mesh(new THREE.BoxGeometry(0.45, girderH * 0.92, girderZOff * 2 + 0.6), trimMat,
      xs * (girderLen * 0.5 - 0.22), girderY, 0));
  }
  // Girder collider (single box across the twin top beams)
  colliders.push({
    type: 'box',
    center: threeToPhys(0, girderY, 0),
    half: [girderLen / 2, girderZOff + 0.35, girderH / 2],
    yaw: 0,
  });

  // Top hoist machinery house + twin red warning beacons
  group.add(mesh(new THREE.BoxGeometry(3.2, 1.35, girderZOff * 2.1), whiteMat,
    -halfS * 0.45, girderY + girderH * 0.5 + 0.68, 0));
  const beaconMat = new THREE.MeshBasicMaterial({ color: 0xff2211 });
  for (const xs of [-1, 1]) {
    const b = new THREE.Mesh(new THREE.SphereGeometry(0.12, 7, 5), beaconMat);
    b.position.set(xs * (girderLen * 0.48), girderY + girderH * 0.5 + 1.05, 0);
    group.add(b);
  }

  // 4. Travelling trolley + underslung glass operator cab + suspended ISO spreader
  const trolleyX = range(rng, -span * 0.22, span * 0.22);
  // Trolley frame riding atop the girders
  group.add(mesh(new THREE.BoxGeometry(2.4, 0.52, girderZOff * 2 + 0.3), darkSteel,
    trolleyX, girderY + girderH * 0.5 + 0.28, 0));

  // Slung operator control cab hanging under the trolley
  const cabY = girderY - girderH * 0.5 - 1.15;
  const cabZ = girderZOff + 0.65;
  group.add(mesh(new THREE.BoxGeometry(1.65, 1.55, 1.45), whiteMat, trolleyX, cabY, cabZ));
  // Dark wrap-around angled observation glass
  group.add(mesh(new THREE.BoxGeometry(1.70, 0.85, 1.22), MAT.glassDark,
    trolleyX, cabY - 0.12, cabZ - 0.15));
  colliders.push({
    type: 'box',
    center: threeToPhys(trolleyX, cabY, cabZ),
    half: [0.85, 0.75, 0.80],
    yaw: 0,
  });

  // Suspended telescopic container spreader bar (visually clear high above stacks)
  const spY = Math.min(girderY - 2.6, Math.max(5.5, spreaderY));
  const spW = 2.35;
  const spL = 5.4;
  // Four hoist wire ropes from trolley drums down to spreader corners
  const ropeTopY = girderY - girderH * 0.35;
  const ropeLen = Math.max(0.8, ropeTopY - spY);
  for (const rx of [-spW * 0.42, spW * 0.42]) {
    for (const rz of [-spL * 0.38, spL * 0.38]) {
      group.add(mesh(new THREE.CylinderGeometry(0.028, 0.028, ropeLen, 5), cableMat,
        trolleyX + rx, spY + ropeLen * 0.5, rz));
    }
  }
  // Spreader main telescopic beam + end twist-lock crossbars
  group.add(mesh(new THREE.BoxGeometry(0.58, 0.36, spL), hazardMat, trolleyX, spY, 0));
  for (const zs of [-1, 1]) {
    group.add(mesh(new THREE.BoxGeometry(spW, 0.34, 0.48), hazardMat,
      trolleyX, spY, zs * (spL * 0.5 - 0.24)));
    // Black corner twist-lock flipper guides
    for (const xs of [-1, 1]) {
      group.add(mesh(new THREE.BoxGeometry(0.24, 0.42, 0.24), darkSteel,
        trolleyX + xs * (spW * 0.5 - 0.12), spY - 0.18, zs * (spL * 0.5 - 0.14)));
    }
  }

  return { group, colliders };
}
