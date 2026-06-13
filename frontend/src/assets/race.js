// Race world assets.

import * as THREE from 'three';
import { makeRng, range, threeToPhys, mesh, MAT } from './_kit.js';

// --- 8. race gate (square) ------------------------------------------------------

export function createSquareGate(seed = 1, { inner = 2.5, bar = 0.08 } = {}) {
  const group = new THREE.Group();
  const o = inner / 2 + bar / 2;
  const legH = 0.8; // gate bottom sits this far above ground
  const yC = legH + o; // center height of the opening
  const horiz = new THREE.BoxGeometry(inner + 2 * bar, bar, bar);
  const vert = new THREE.BoxGeometry(bar, inner, bar);
  group.add(mesh(horiz, MAT.gate, 0, legH + inner + bar / 2 + bar / 2, 0));
  group.add(mesh(horiz, MAT.gate, 0, legH - bar / 2 + bar / 2, 0));
  group.add(mesh(vert, MAT.gate, -o, yC, 0));
  group.add(mesh(vert, MAT.gate, o, yC, 0));
  // Legs.
  for (const xs of [-1, 1]) {
    group.add(mesh(new THREE.BoxGeometry(bar, legH, bar), MAT.gateAlt, xs * o, legH / 2, 0));
  }
  const seg = (ax, ay, bx, by) => ({
    type: 'capsule', a: threeToPhys(ax, ay, 0), b: threeToPhys(bx, by, 0), radius: bar * 0.7,
  });
  return {
    group,
    colliders: [
      seg(-o, legH, o, legH),
      seg(-o, legH + inner, o, legH + inner),
      seg(-o, legH, -o, legH + inner),
      seg(o, legH, o, legH + inner),
      seg(-o, 0, -o, legH),
      seg(o, 0, o, legH),
    ],
    centerHeight: yC,
  };
}

// --- 15. flag pylon ------------------------------------------------------------------

// Tall slalom marker with a triangular flag — classic race-course furniture.
export function createFlagPylon(seed = 1, { height = 4 } = {}) {
  const rng = makeRng(seed);
  const group = new THREE.Group();
  const r = 0.05;
  group.add(mesh(new THREE.CylinderGeometry(r, r * 1.4, height, 8), MAT.gateAlt, 0, height / 2, 0));
  // Flat pennant: a vertical triangle off the pole tip with a soft bend (two
  // panels) so it reads as cloth, not a cone.
  const flagH = height * 0.32;
  const flagL = flagH * 1.5;
  const tipBend = flagL * 0.12;
  const fGeo = new THREE.BufferGeometry();
  fGeo.setAttribute('position', new THREE.Float32BufferAttribute([
    0, 0, 0, //          hoist top
    0, -flagH, 0, //     hoist bottom
    flagL * 0.55, -flagH * 0.45, tipBend * 0.4, // mid-fly crease
    flagL, -flagH * 0.5, tipBend, //             fly tip
  ], 3));
  fGeo.setIndex([0, 1, 2, 0, 2, 3, 1, 3, 2]);
  fGeo.computeVertexNormals();
  const flag = new THREE.Mesh(fGeo, new THREE.MeshLambertMaterial({
    color: rng() < 0.5 ? 0xff6a00 : 0xe6007e,
    side: THREE.DoubleSide,
  }));
  flag.position.set(0, height - 0.05, 0);
  flag.rotation.y = range(rng, -0.4, 0.4);
  group.add(flag);
  return {
    group,
    colliders: [
      { type: 'capsule', a: [0, 0, 0], b: [0, 0, height], radius: r * 1.4 },
    ],
  };
}

// ============================================================================
// SPRINT BLITZ ASSETS (17-46): race furniture, freestyle, verticality,
// dressing, and island/water props. Generated to match the conventions above.
// ============================================================================

// --- 17. hoop gate (round FPV air-gate on two legs) -------------------------

// Ring of capsule colliders approximates the torus tube; the bore is entirely
// open so pilots can fly through without invisible walls. `radius` is the
// ring centre-line radius, `tube` is the cross-section radius (same meaning
// as THREE.TorusGeometry). Two short legs plant the ring above ground.
export function createHoopGate(seed = 1, { radius = 2, tube = 0.12 } = {}) {
  const rng = makeRng(seed);
  const group = new THREE.Group();

  // Centre height: ring sits with its bottom tangent at legH above ground.
  const legH = range(rng, 0.3, 0.6);
  const cy = legH + radius; // three.js y of ring centre

  // Torus ring — 16 segments is enough for a smooth look at FPV distances.
  const torusGeo = new THREE.TorusGeometry(radius, tube, 8, 16);
  const ring = mesh(torusGeo, MAT.gate, 0, cy, 0);
  ring.rotation.y = range(rng, -0.15, 0.15); // slight yaw variety
  group.add(ring);

  // Two vertical legs from ground to ring bottom.
  const legR = tube * 1.1;
  const legGeo = new THREE.CylinderGeometry(legR, legR * 1.3, legH, 6);
  const xOff = radius * 0.72; // legs spread to ~72 % of radius
  group.add(mesh(legGeo, MAT.gateAlt, -xOff, legH / 2, 0));
  group.add(mesh(legGeo, MAT.gateAlt,  xOff, legH / 2, 0));

  // Colliders: N capsules arranged around the torus centre-line.
  // Each spans from one sample point to the next, radius = tube.
  // Using 8 segments keeps shape faithful without over-cluttering physics.
  const N = 8;
  const colliders = [];
  for (let i = 0; i < N; i++) {
    const a0 = (i / N) * Math.PI * 2;
    const a1 = ((i + 1) / N) * Math.PI * 2;
    // Centre-line points in three.js frame (torus lies in XY, ring.rotation.y
    // ignored — colliders stay axis-aligned so gate yaw is applied by caller).
    const x0 = Math.cos(a0) * radius, y0 = cy + Math.sin(a0) * radius;
    const x1 = Math.cos(a1) * radius, y1 = cy + Math.sin(a1) * radius;
    colliders.push({
      type: 'capsule',
      a: threeToPhys(x0, y0, 0),
      b: threeToPhys(x1, y1, 0),
      radius: tube,
    });
  }
  // Leg colliders.
  colliders.push(
    { type: 'capsule', a: threeToPhys(-xOff, 0, 0), b: threeToPhys(-xOff, legH, 0), radius: legR },
    { type: 'capsule', a: threeToPhys( xOff, 0, 0), b: threeToPhys( xOff, legH, 0), radius: legR },
  );

  return { group, colliders, centerHeight: cy };
}

// --- 18. ladder gate (low + high opening, forces altitude change) --------------

// Two fly-through gaps stacked vertically: a low gate (~knee to waist height)
// and a high gate above it, separated by a solid divider bar.  The pilot must
// climb or dive between the two openings.  Only solid structure is collided;
// both gaps are genuinely open.  params: width (m), height (m, total frame).
export function createLadderGate(seed = 1, { width = 3, height = 4 } = {}) {
  const rng = makeRng(seed);
  const group  = new THREE.Group();
  const colliders = [];

  const bar  = 0.10;                    // bar/post cross-section
  const legH = 0.35;                    // bottom of lower opening above ground
  const midY = legH + height * range(rng, 0.38, 0.44); // divider bar centre
  const topY = legH + height;           // top bar centre
  const hw   = width / 2 + bar / 2;    // half-width to post centre

  // geometry helper: horizontal bar spanning full width
  const hBar = (y, mat) =>
    mesh(new THREE.BoxGeometry(width + bar * 2, bar, bar), mat, 0, y, 0);

  // bottom bar (sits at leg base)
  group.add(hBar(legH, MAT.gateAlt));
  // divider bar (separates the two openings)
  group.add(hBar(midY, MAT.gate));
  // top bar
  group.add(hBar(topY, MAT.gate));

  // left / right uprights (full height from ground)
  const postH = topY + bar / 2;
  for (const xs of [-1, 1]) {
    group.add(mesh(
      new THREE.BoxGeometry(bar, postH, bar),
      MAT.gateAlt, xs * hw, postH / 2, 0,
    ));
  }

  // accent stripe on the divider bar (gateAlt chevrons)
  const stripes = 4;
  for (let i = 0; i < stripes; i++) {
    const x = -width / 2 + (i + 0.5) * (width / stripes);
    group.add(mesh(new THREE.BoxGeometry(width / stripes * 0.55, bar * 1.02, bar * 1.02),
      i % 2 === 0 ? MAT.gate : MAT.gateAlt, x, midY, 0));
  }

  // collider helper: horizontal bar capsule (three-frame y axis -> phys z)
  const hCap = (y) => ({
    type: 'capsule',
    a: threeToPhys(-hw, y, 0),
    b: threeToPhys(hw, y, 0),
    radius: bar * 0.7,
  });
  // collider helper: vertical post capsule
  const vCap = (xs) => ({
    type: 'capsule',
    a: threeToPhys(xs * hw, 0, 0),
    b: threeToPhys(xs * hw, topY + bar / 2, 0),
    radius: bar * 0.7,
  });

  colliders.push(
    hCap(legH),          // bottom bar
    hCap(midY),          // divider bar
    hCap(topY),          // top bar
    vCap(-1),            // left post
    vCap(1),             // right post
  );

  return {
    group,
    colliders,
    // Expose both opening centres for gate-tracking logic
    lowCenterHeight:  (legH + midY) / 2,
    highCenterHeight: (midY + topY) / 2,
  };
}

// --- 19. limbo gate (dive-under bar on two uprights) ----------------------------

// The challenge: fly through the wide gap UNDER the bar.
// Bar + legs collide; the open passage below the bar is real.
// Dimensions in metres — bar at ~head height, legs anchor at ground.
export function createLimboGate(seed = 1, { width = 4, barHeight = 1.4 } = {}) {
  const rng = makeRng(seed);
  const group = new THREE.Group();

  const legR    = range(rng, 0.055, 0.075); // upright pipe radius
  const barR    = legR * 0.9;               // bar slightly slimmer
  const legW    = barHeight;                // leg height == bar height (sits at ground)
  const halfW   = width / 2;

  // Two vertical uprights.
  for (const xs of [-1, 1]) {
    group.add(mesh(
      new THREE.CylinderGeometry(legR, legR * 1.2, legW, 8),
      MAT.gate, xs * halfW, legW / 2, 0,
    ));
  }

  // Horizontal bar spanning the top of both legs.
  // Extend slightly past the uprights for a chunky, dramatic look.
  const barSpan = width + legR * 4;
  const bar = mesh(
    new THREE.CylinderGeometry(barR, barR, barSpan, 8),
    MAT.gate, 0, barHeight, 0,
  );
  bar.rotation.z = Math.PI / 2; // lay cylinder on its side along X
  group.add(bar);

  // Optional stripe on bar for visibility.
  const stripe = mesh(
    new THREE.CylinderGeometry(barR + 0.005, barR + 0.005, barSpan * 0.18, 8),
    MAT.gateAlt, 0, barHeight, 0,
  );
  stripe.rotation.z = Math.PI / 2;
  group.add(stripe);

  return {
    group,
    colliders: [
      // Left upright (physics: x east, y north, z up)
      { type: 'capsule', a: threeToPhys(-halfW, 0, 0), b: threeToPhys(-halfW, legW, 0), radius: legR * 1.1 },
      // Right upright
      { type: 'capsule', a: threeToPhys(halfW, 0, 0), b: threeToPhys(halfW, legW, 0), radius: legR * 1.1 },
      // Horizontal bar — box is cheaper than a capsule for a wide span
      { type: 'box', center: threeToPhys(0, barHeight, 0), half: [barSpan / 2, barR * 1.2, barR * 1.2], yaw: 0 },
    ],
  };
}

// --- 20. slalom flag (single pole + stiff rectangular banner) ----------------

// Alternates gate (orange) / gateAlt (white) colour so adjacent flags in a
// course read OGOG… when placed with incrementing seeds.
// Banner hangs from a short horizontal arm at the top and is modelled as a
// rigid BoxGeometry — "stiff in the wind" rather than a cloth drape.
export function createSlalomFlag(seed = 1, { height = 3 } = {}) {
  const rng = makeRng(seed);
  const group = new THREE.Group();

  // Pole: thin carbon-like tube tapering slightly toward the tip.
  const poleR = 0.028;
  group.add(mesh(new THREE.CylinderGeometry(poleR * 0.75, poleR, height, 8), MAT.metalDark, 0, height / 2, 0));

  // Pick alternating colour; slight seed jitter consumes the rng slot so
  // range() calls below stay deterministic regardless of colour choice.
  const bannerMat = (seed % 2 === 0) ? MAT.gate : MAT.gateAlt;

  // Short horizontal arm pointing +x from the pole tip.
  const armLen = 0.22;
  const armY = height - 0.04;
  group.add(mesh(new THREE.CylinderGeometry(0.012, 0.012, armLen, 6), MAT.metalDark,
    armLen / 2, armY, 0));
  // Rotate arm to lie horizontal along x.
  group.children[group.children.length - 1].rotation.z = Math.PI / 2;

  // Stiff rectangular banner hanging from the arm.
  const bannerW = range(rng, height * 0.22, height * 0.28); // ~flag width along x
  const bannerH = bannerW * 0.55;                           // height drop
  const bannerThick = 0.018;
  // Banner centre: offset +x from pole so left edge meets the arm base.
  const bx = armLen * 0.5 + bannerW * 0.5;
  const by = armY - bannerH / 2;
  group.add(mesh(
    new THREE.BoxGeometry(bannerW, bannerH, bannerThick),
    bannerMat, bx, by, 0,
  ));

  return {
    group,
    // Only the pole is solid; banner is thin fabric — no collider for it.
    colliders: [
      { type: 'capsule', a: threeToPhys(0, 0, 0), b: threeToPhys(0, height, 0), radius: poleR },
    ],
  };
}

// --- 21. start/finish arch (inflatable-style race gate) ----------------------

// Two plump vertical legs joined by a semicircular inflatable arch tube with
// a flat banner across the opening. Span and height are outer dimensions.
// Only the solid legs get colliders — the arch crown and banner are clear.
export function createStartFinishArch(seed = 1, { span = 6, height = 4 } = {}) {
  const rng = makeRng(seed);
  const group = new THREE.Group();
  const colliders = [];

  const legR = height * 0.085; // fat inflatable tube radius
  const legX = span / 2 - legR; // leg centre x, inset so outer edge = span/2

  // Leg colour: orange or vivid magenta per seed
  const legColor = rng() < 0.6 ? 0xff6a00 : 0xe6007e;
  const matLeg = new THREE.MeshLambertMaterial({ color: legColor });
  const matBand = new THREE.MeshLambertMaterial({ color: 0xffffff });
  const matBanner = new THREE.MeshLambertMaterial({ color: 0xffd700, side: THREE.DoubleSide });

  // Inflatable legs: alternating colour bands (3 orange + 2 white stripes)
  const bands = 5;
  const bandH = height / bands;
  for (const xs of [-1, 1]) {
    for (let b = 0; b < bands; b++) {
      const mat = b % 2 === 0 ? matLeg : matBand;
      group.add(mesh(
        new THREE.CylinderGeometry(legR, legR, bandH, 12),
        mat,
        xs * legX,
        bandH * b + bandH / 2,
        0,
      ));
    }
    // Leg collider runs full height
    colliders.push({
      type: 'capsule',
      a: threeToPhys(xs * legX, legR, 0),
      b: threeToPhys(xs * legX, height, 0),
      radius: legR,
    });
  }

  // Semicircular arch crown: torus half-ring bridging the two leg tops.
  // Torus lives in xz-plane by default; rotate to sit in xy-plane.
  const archR = legX; // major radius matches leg centre distance
  const tubeR = legR * 0.9;
  const archGeo = new THREE.TorusGeometry(archR, tubeR, 10, 24, Math.PI);
  const archMesh = new THREE.Mesh(archGeo, matLeg);
  archMesh.rotation.z = Math.PI; // open end faces down, crown faces up
  archMesh.position.set(0, height, 0);
  archMesh.castShadow = true;
  group.add(archMesh);

  // Banner: flat ribbon stretched between leg tops just below the arch crown
  const bannerH = height * 0.18;
  group.add(mesh(
    new THREE.BoxGeometry(span - legR * 2, bannerH, 0.04),
    matBanner,
    0,
    height - bannerH / 2 - tubeR * 0.5,
    0,
  ));

  return { group, colliders };
}

// --- 22. pylon gate (A-frame race gate) ------------------------------------------

// Two leaning A-frame pylons on either side of `gap`; a thin top bar bridges
// the apex so the silhouette reads unmistakably as a gate from the approach.
// Legs splay ±legSpread along z at ground; colliders on all solid structure.
// The fly-through window is centred on the local origin at ground level.
export function createPylonGate(seed = 1, { gap = 3, height = 3.5 } = {}) {
  const rng = makeRng(seed);
  const group = new THREE.Group();
  const colliders = [];

  const legR = 0.055;                        // leg tube radius
  const legSpread = height * 0.28;           // half-spread at base (z-axis)
  const lean = range(rng, 0.06, 0.12);       // slight inward lean of each apex
  const cx = gap / 2;                        // pylon centre x (mirrored)
  const barR = 0.04;

  // Build one A-frame pylon; xs = ±1 mirrors it left/right.
  const addPylon = (xs) => {
    const apexX = xs * (cx - lean * height); // apex leans slightly inward
    const apexY = height;

    // Front leg: ground-foot at (xs*cx, 0, -legSpread) -> apex.
    const fx = xs * cx, fz = -legSpread;
    const frontLen = Math.hypot(apexX - fx, apexY, apexY - 0 + 0, fz - 0);
    const fl = Math.sqrt((apexX - fx) ** 2 + apexY ** 2 + (0 - fz) ** 2);
    const front = mesh(
      new THREE.CylinderGeometry(legR * 0.9, legR, fl, 7),
      xs < 0 ? MAT.gate : MAT.gate,
      (apexX + fx) / 2, apexY / 2, (0 + fz) / 2,
    );
    front.lookAt(new THREE.Vector3(apexX, apexY, 0));
    front.rotateX(Math.PI / 2);
    group.add(front);
    colliders.push({
      type: 'capsule',
      a: threeToPhys(fx, 0, fz),
      b: threeToPhys(apexX, apexY, 0),
      radius: legR,
    });

    // Back leg: ground-foot at (xs*cx, 0, +legSpread) -> apex.
    const bx = xs * cx, bz = legSpread;
    const bl = Math.sqrt((apexX - bx) ** 2 + apexY ** 2 + (0 - bz) ** 2);
    const back = mesh(
      new THREE.CylinderGeometry(legR * 0.9, legR, bl, 7),
      MAT.gate,
      (apexX + bx) / 2, apexY / 2, (0 + bz) / 2,
    );
    back.lookAt(new THREE.Vector3(apexX, apexY, 0));
    back.rotateX(Math.PI / 2);
    group.add(back);
    colliders.push({
      type: 'capsule',
      a: threeToPhys(bx, 0, bz),
      b: threeToPhys(apexX, apexY, 0),
      radius: legR,
    });

    return apexX;
  };

  const apexL = addPylon(-1);
  const apexR = addPylon(1);

  // Horizontal top bar connecting the two apexes.
  const barLen = apexR - apexL;
  group.add(mesh(new THREE.CylinderGeometry(barR, barR, barLen, 7), MAT.gateAlt,
    (apexL + apexR) / 2, height, 0));
  const barMesh = group.children[group.children.length - 1];
  barMesh.rotation.z = Math.PI / 2;
  colliders.push({
    type: 'capsule',
    a: threeToPhys(apexL, height, 0),
    b: threeToPhys(apexR, height, 0),
    radius: barR,
  });

  return { group, colliders };
}

// --- 23. checkpoint banner (free-standing frame + numbered colour block) ------
//
// Two upright poles with a top cross-bar hold a full-height fabric panel.
// A number block at eye-level gives pilots a visual count tag.
// Only the poles collide — the banner cloth is visual only (let drones punch
// through fabric, never invisible walls).
export function createCheckpointBanner(seed = 1, { width = 2, height = 3 } = {}) {
  const rng = makeRng(seed);
  const group = new THREE.Group();
  const colliders = [];

  // Colour palette: vivid race colours cycling by seed.
  const COLOURS = [0xff6a00, 0xe6007e, 0x00c3ff, 0x39d353, 0xffd600, 0xaa00ff];
  const bannerCol = COLOURS[seed % COLOURS.length];
  const accentCol = COLOURS[(seed + 2) % COLOURS.length];
  const bannerMat = new THREE.MeshLambertMaterial({ color: bannerCol, side: THREE.DoubleSide });
  const accentMat = new THREE.MeshLambertMaterial({ color: accentCol });

  const poleR = 0.05;
  const poleH = height + 0.15; // poles stand slightly above the top bar

  // Upright poles — slight random lean for organic feel.
  for (const xs of [-1, 1]) {
    const lean = range(rng, -0.02, 0.02);
    const pole = mesh(
      new THREE.CylinderGeometry(poleR * 0.85, poleR, poleH, 8),
      MAT.metalDark, xs * width / 2, poleH / 2, 0,
    );
    pole.rotation.z = lean * xs;
    group.add(pole);
    // Collide each pole as a vertical capsule.
    colliders.push({
      type: 'capsule',
      a: threeToPhys(xs * width / 2, 0, 0),
      b: threeToPhys(xs * width / 2, poleH, 0),
      radius: poleR,
    });
  }

  // Top cross-bar.
  group.add(mesh(
    new THREE.BoxGeometry(width + poleR * 2, poleR * 1.6, poleR * 1.6),
    MAT.metalDark, 0, height + 0.1, 0,
  ));
  colliders.push({
    type: 'box',
    center: threeToPhys(0, height + 0.1, 0),
    half: [width / 2 + poleR, poleR * 0.8, poleR * 0.8],
    yaw: 0,
  });

  // Banner cloth — thin box spanning the full width and height.
  const panelT = 0.015;
  group.add(mesh(
    new THREE.BoxGeometry(width - poleR * 2, height, panelT),
    bannerMat, 0, height / 2, 0,
  ));

  // Number block: a contrasting accent rectangle in the lower third.
  const blockH = height * 0.28;
  const blockW = width * 0.45;
  group.add(mesh(
    new THREE.BoxGeometry(blockW, blockH, panelT * 1.5),
    accentMat, 0, blockH / 2 + height * 0.12, panelT,
  ));

  // No fabric colliders — pilots should be able to graze the banner.
  return { group, colliders };
}
