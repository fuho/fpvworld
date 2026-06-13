// Verticality world assets.

import * as THREE from 'three';
import { makeRng, range, threeToPhys, mesh, MAT } from './_kit.js';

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
  const segs   = 12;                            // facets (even → crisp silhouette)

  // Outer brick shaft — tapered cylinder.
  const brickMat = new THREE.MeshLambertMaterial({ color: 0x8b4a30 });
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

  // Decorative lip ring at the crown.
  const lipMat = new THREE.MeshLambertMaterial({ color: 0x6e3a22 });
  const lip = mesh(
    new THREE.TorusGeometry(topR + 0.08, 0.12, 6, segs),
    lipMat, 0, height, 0,
  );
  lip.rotation.x = Math.PI / 2;
  group.add(lip);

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

  // Main shaft — slightly tapered cylinder
  group.add(mesh(new THREE.CylinderGeometry(topR, radius, height, 18), wallMat, 0, height / 2, 0));

  // Reinforcement banding rings: 4-7 rings at random heights, skip bottom/top 10 %
  const bandCount = 4 + Math.floor(rng() * 4);
  for (let i = 0; i < bandCount; i++) {
    const t = range(rng, 0.10, 0.90);              // fractional height
    const ringY = t * height;
    const shaftR = radius + (topR - radius) * t;   // interpolated shaft radius at this height
    const bandH = range(rng, 0.18, 0.38);
    const bandR = shaftR + range(rng, 0.12, 0.22); // proud of the shaft surface
    const ring = mesh(
      new THREE.TorusGeometry(bandR, bandH / 2, 8, 24),
      bandMat, 0, ringY, 0,
    );
    ring.rotation.x = Math.PI / 2; // torus flat in XZ, rings the shaft
    group.add(ring);
  }

  // Cap lip at the very top — slightly thicker than the crown
  const capR = topR * 1.18;
  group.add(mesh(new THREE.CylinderGeometry(capR, capR, 0.35, 18), bandMat, 0, height - 0.17, 0));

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
    const points = [];
    const segs = sections;
    for (let s = 0; s <= segs; s++) {
      const t = s / segs;
      points.push(new THREE.Vector3(
        bx + (tx - bx) * t,
        height * t,
        bz + (tz - bz) * t,
      ));
    }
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

  // Horizontal ring beams and X-bracing at each panel boundary
  for (let s = 0; s <= sections; s++) {
    const t = s / sections;
    const h = height * t;
    const hw = baseHalf + (topHalf - baseHalf) * t; // half-width at this level
    const span = hw * 2 * Math.SQRT2;               // diagonal of the square
    const barR = 0.03;
    // Two diagonal cross-members per face pair
    for (let axis = 0; axis < 2; axis++) {
      const bar = mesh(new THREE.BoxGeometry(barR * 2, barR * 2, span), MAT.metal,
        0, h, 0);
      bar.rotation.y = (axis / 2) * Math.PI / 2;
      group.add(bar);
    }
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

  // Aviation beacon: glowing red sphere at the whip tip
  const beacon = new THREE.Mesh(
    new THREE.SphereGeometry(0.12, 8, 6),
    new THREE.MeshBasicMaterial({ color: 0xff1a1a }),
  );
  beacon.position.set(0, height + whipH + 0.14, 0);
  group.add(beacon);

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

  // Mast — full height, yellow lattice stand-in as a solid box.
  group.add(mesh(new THREE.BoxGeometry(mastW, mastH, mastW), yellow, 0, mastH / 2, 0));
  // Slight taper hint: a darker inner core so it doesn't read as solid.
  group.add(mesh(
    new THREE.BoxGeometry(mastW * 0.38, mastH, mastW * 0.38),
    MAT.metalDark, 0, mastH / 2, 0,
  ));

  // Cab / turntable block sitting on top of the mast.
  const cabY = mastH + cabH / 2;
  group.add(mesh(new THREE.BoxGeometry(mastW * 2.2, cabH, mastW * 2.2), yellow, 0, cabY, 0));
  group.add(mesh(new THREE.BoxGeometry(mastW * 1.2, cabH * 0.7, mastW * 1.4), MAT.glassDark,
    mastW * 0.5, cabY + cabH * 0.1, 0));

  // Jib extending in +x from top of cab.
  const jibY = mastH + cabH + jibH / 2;
  group.add(mesh(new THREE.BoxGeometry(jib, jibH, jibH), yellow, jib / 2, jibY, 0));

  // Counter-jib extending in -x, sits at same height.
  const cjibX = -counterJib / 2;
  group.add(mesh(new THREE.BoxGeometry(counterJib, jibH, jibH), yellow, cjibX, jibY, 0));
  // Counter-weight block at tip of counter-jib.
  group.add(mesh(new THREE.BoxGeometry(jibH * 1.5, jibH * 2.0, jibH * 1.5), MAT.metalDark,
    -counterJib + jibH, jibY - jibH * 0.5, 0));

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

  // Tower: tapered cylinder, base ~2 m dia, top ~1.2 m dia.
  const rBase = 1.0, rTop = 0.6;
  group.add(mesh(new THREE.CylinderGeometry(rTop, rBase, towerH, 12), white, 0, towerH / 2, 0));

  // Nacelle: rectangular housing sitting on the tower top.
  const nacW = 3.2, nacH = 2.2, nacD = 5.5;
  const nacY = towerH + nacH / 2;
  group.add(mesh(new THREE.BoxGeometry(nacW, nacH, nacD), grey, 0, nacY, nacD * 0.05));

  // Hub: small cylinder on the nacelle front face.
  const hubR = 0.55, hubZ = towerH + nacH / 2;
  group.add(mesh(new THREE.CylinderGeometry(hubR, hubR, 0.7, 10), grey, 0, hubZ, -nacD / 2));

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
    steps: 1,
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
  }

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

  // Stone tower body.
  group.add(mesh(
    new THREE.CylinderGeometry(topR, baseR, height, 12),
    MAT.rock, 0, height / 2, 0,
  ));
  // Conical cap (thatched / dark wood tone).
  const cap = mesh(
    new THREE.ConeGeometry(topR * 1.1, capH, 12),
    MAT.wood, 0, height + capH / 2, 0,
  );
  group.add(cap);

  // Window slit (decorative box, dark glass).
  group.add(mesh(
    new THREE.BoxGeometry(baseR * 0.22, height * 0.08, baseR * 0.06),
    MAT.glassDark, 0, height * 0.55, -topR,
  ));

  // Sail hub: small cylinder proud of the tower face.
  const hubY   = height + capH * 0.08;   // slightly below cap midpoint
  const hubZ   = -(topR * 1.05);          // flush against the -z face
  const hubR   = topR * 0.18;
  group.add(mesh(
    new THREE.CylinderGeometry(hubR, hubR, 0.25, 8),
    MAT.metalDark, 0, hubY, hubZ,
  ));

  // Four sails at 45-deg intervals. Each sail: a long spar + three crossbars.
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
    // Three evenly spaced crossbars per sail.
    for (let j = 1; j <= 3; j++) {
      const f   = j / 4;
      const bx  = Math.cos(ang) * sailL * (f - 0.5);
      const by  = hubY + Math.sin(ang) * sailL * (f - 0.5);
      const bar = mesh(
        new THREE.BoxGeometry(latticeH, sparW * 0.7, sparD),
        MAT.wood, bx, by, hubZ - 0.07,
      );
      bar.rotation.z = ang;
      group.add(bar);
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

  // Main barrel — CylinderGeometry with enough segments for a round silhouette.
  const barrel = mesh(
    new THREE.CylinderGeometry(radius, radius * 1.02, height, 24),
    siloMat, 0, height / 2, 0,
  );
  group.add(barrel);

  // Corrugation rings: thin tori spaced evenly, purely visual depth cues.
  const ringCount = Math.round(height / 0.9);
  const ringMat = MAT.metalDark;
  for (let i = 0; i < ringCount; i++) {
    const y = 0.5 + i * (height / ringCount);
    const ring = mesh(
      new THREE.TorusGeometry(radius + 0.04, 0.06, 6, 24),
      ringMat, 0, y, 0,
    );
    ring.rotation.x = Math.PI / 2;
    group.add(ring);
  }

  // Domed cap: hemisphere sitting on top of the barrel.
  const domeR = radius * 1.04;
  const dome = mesh(
    new THREE.SphereGeometry(domeR, 20, 10, 0, Math.PI * 2, 0, Math.PI / 2),
    MAT.metalDark, 0, height, 0,
  );
  group.add(dome);

  // Vent nub at apex.
  group.add(mesh(new THREE.CylinderGeometry(0.12, 0.18, 0.4, 8), MAT.metalDark, 0, height + domeR + 0.2, 0));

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

  const rings = 18;           // geometry resolution — more = smoother waist
  const segs = 20;            // radial segments per ring
  const wallT = 0.28;         // shell thickness (concrete)
  // Waist sits at ~35 % of height; top and base flare out.
  const waistFrac = range(rng, 0.30, 0.40);
  const waistR = radius * range(rng, 0.62, 0.72);
  const topR = radius * range(rng, 0.78, 0.90);

  // Hyperboloid radius at normalised height t in [0,1].
  // Blend a 2-point lerp through waist using a smooth quadratic.
  function hyperR(t) {
    // r(t) = lerp based on distance to waist, creating the curved profile.
    const d = (t - waistFrac) / Math.max(waistFrac, 1 - waistFrac);
    return waistR + (d * d) * (t < waistFrac ? radius - waistR : topR - waistR);
  }

  const concreteColor = range(rng, 0, 1) < 0.5 ? 0xb0a898 : 0x9e9488;
  const mat = new THREE.MeshLambertMaterial({ color: concreteColor });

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

  // Subtle weathering stripe — horizontal band ~1/4 up the shaft.
  const stripeY = height * 0.25;
  const stripeR = hyperR(0.25) + 0.01;
  const stripeGeo = new THREE.CylinderGeometry(stripeR, stripeR, 0.45, segs, 1, true);
  group.add(mesh(stripeGeo, new THREE.MeshLambertMaterial({ color: 0x7a7268 }), 0, stripeY, 0));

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
