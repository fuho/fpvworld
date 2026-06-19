// Race world assets.

import * as THREE from 'three';
import { makeRng, range, threeToPhys, mesh, MAT } from './_kit.js';

// --- 8. race gate (square) ------------------------------------------------------

export function createSquareGate(seed = 1, { inner = 2.5, bar = 0.08 } = {}) {
  const group = new THREE.Group();
  const o = inner / 2 + bar / 2;
  const legH = 0.8; // gate bottom sits this far above ground
  const yC = legH + o; // center height of the opening

  // Materials — frame orange + accent white + emissive accent lights
  const matFrame = MAT.gate;
  const matAlt   = MAT.gateAlt;
  const matLight = new THREE.MeshLambertMaterial({ color: 0xffff88, emissive: 0xffcc00, emissiveIntensity: 0.8 });
  const matCap   = new THREE.MeshLambertMaterial({ color: 0xcc5500 }); // darker cap/bevel

  // Main frame bars — slightly thicker for presence
  const horiz = new THREE.BoxGeometry(inner + 2 * bar, bar, bar);
  const vert  = new THREE.BoxGeometry(bar, inner, bar);

  // Top bar with bevelled cap edges (two thin strips top + bottom face of bar)
  const topBarY  = legH + inner + bar / 2 + bar / 2;
  const botBarY  = legH - bar / 2 + bar / 2;
  group.add(mesh(horiz, matFrame, 0, topBarY, 0));
  group.add(mesh(horiz, matFrame, 0, botBarY, 0));
  group.add(mesh(vert, matFrame, -o, yC, 0));
  group.add(mesh(vert, matFrame,  o, yC, 0));

  // Bevel strip on top/bottom of each horizontal bar (reads as chamfered edge)
  const capStrip = new THREE.BoxGeometry(inner + 2 * bar + 0.01, bar * 0.18, bar * 1.1);
  group.add(mesh(capStrip, matCap, 0, topBarY + bar * 0.41, 0));
  group.add(mesh(capStrip, matCap, 0, topBarY - bar * 0.41, 0));
  group.add(mesh(capStrip, matCap, 0, botBarY + bar * 0.41, 0));
  group.add(mesh(capStrip, matCap, 0, botBarY - bar * 0.41, 0));

  // Corner gussets at the four frame corners (square cap blocks)
  const gussetSize = bar * 1.4;
  const gGeo = new THREE.BoxGeometry(gussetSize, gussetSize, gussetSize);
  for (const [gx, gy] of [[-o, legH], [o, legH], [-o, legH + inner + bar], [o, legH + inner + bar]]) {
    group.add(mesh(gGeo, matCap, gx, gy, 0));
  }

  // Accent LED strips on the inner edge of the top bar — small emissive dots
  const dotGeo  = new THREE.SphereGeometry(bar * 0.18, 5, 4);
  const dotCount = 5;
  for (let i = 0; i < dotCount; i++) {
    const dx = -inner / 2 + (i + 0.5) * (inner / dotCount);
    group.add(mesh(dotGeo, matLight, dx, topBarY, -bar * 0.6));
    group.add(mesh(dotGeo, matLight, dx, botBarY,  bar * 0.6));
  }

  // Legs — two-tone with a reflective white band near the top.
  const legGeo = new THREE.BoxGeometry(bar, legH, bar);
  for (const xs of [-1, 1]) {
    group.add(mesh(legGeo, matAlt, xs * o, legH / 2, 0));
    // Reflective chevron band on each leg
    group.add(mesh(
      new THREE.BoxGeometry(bar * 1.05, legH * 0.18, bar * 1.05),
      matCap, xs * o, legH * 0.78, 0,
    ));
    // Ankle bracket (small box at foot)
    group.add(mesh(
      new THREE.BoxGeometry(bar * 2.2, bar * 0.7, bar * 2.2),
      MAT.metalDark, xs * o, bar * 0.35, 0,
    ));
  }

  // Bolt heads along the vertical posts (6 per side, alternating sides)
  const boltGeo = new THREE.CylinderGeometry(bar * 0.16, bar * 0.16, bar * 0.12, 6);
  const boltCount = 4;
  for (const xs of [-1, 1]) {
    for (let b = 0; b < boltCount; b++) {
      const by = legH * 0.18 + b * (legH * 0.6 / boltCount);
      const bz = xs * bar * 0.55;
      const bolt = mesh(boltGeo, MAT.metalDark, xs * o, by, bz);
      bolt.rotation.x = Math.PI / 2;
      group.add(bolt);
    }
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

  // Main pole — tapered carbon-fibre look with metalDark
  group.add(mesh(new THREE.CylinderGeometry(r * 0.75, r * 1.4, height, 10), MAT.metalDark, 0, height / 2, 0));

  // Reflective tape bands: 3 alternating white bands along the pole
  const bandGeo = new THREE.CylinderGeometry(r * 1.5, r * 1.5, height * 0.04, 10);
  const matRefl = new THREE.MeshLambertMaterial({ color: 0xeeeeee, emissive: 0xffffff, emissiveIntensity: 0.15 });
  for (let b = 0; b < 3; b++) {
    const by = height * (0.25 + b * 0.22);
    group.add(mesh(bandGeo, matRefl, 0, by, 0));
  }

  // Weighted base foot — disc at ground level
  group.add(mesh(
    new THREE.CylinderGeometry(r * 4.5, r * 5, r * 1.8, 12),
    MAT.metalDark, 0, r * 0.9, 0,
  ));
  // Base weight rim ring
  group.add(mesh(
    new THREE.TorusGeometry(r * 4, r * 0.8, 5, 14),
    new THREE.MeshLambertMaterial({ color: 0x333333 }),
    0, r * 1.6, 0,
  ));

  // Flag — triangular pennant with a bent fly tip for wind realism
  const flagH = height * 0.32;
  const flagL = flagH * 1.5;
  const tipBend = flagL * 0.12;
  const fGeo = new THREE.BufferGeometry();
  fGeo.setAttribute('position', new THREE.Float32BufferAttribute([
    0, 0, 0,                              // hoist top
    0, -flagH, 0,                         // hoist bottom
    flagL * 0.55, -flagH * 0.45, tipBend * 0.4, // mid-fly crease
    flagL, -flagH * 0.5, tipBend,         // fly tip
  ], 3));
  fGeo.setIndex([0, 1, 2, 0, 2, 3, 1, 3, 2]);
  fGeo.computeVertexNormals();

  const flagColor = rng() < 0.5 ? 0xff6a00 : 0xe6007e;
  const flag = new THREE.Mesh(fGeo, new THREE.MeshLambertMaterial({
    color: flagColor,
    side: THREE.DoubleSide,
  }));
  flag.position.set(0, height - 0.05, 0);
  flag.rotation.y = range(rng, -0.4, 0.4);
  group.add(flag);

  // Fold seam stripe on flag (thin contrasting strip along mid-crease)
  const seamGeo = new THREE.BufferGeometry();
  const seamColor = flagColor === 0xff6a00 ? 0xcc4400 : 0xaa0055;
  seamGeo.setAttribute('position', new THREE.Float32BufferAttribute([
    0, 0, 0,
    flagL * 0.55, -flagH * 0.45, tipBend * 0.4 + 0.005,
    flagL, -flagH * 0.5, tipBend + 0.005,
    0, -flagH * 0.08, 0.005,
  ], 3));
  seamGeo.setIndex([0, 3, 1, 1, 3, 2]);
  seamGeo.computeVertexNormals();
  const seam = new THREE.Mesh(seamGeo, new THREE.MeshLambertMaterial({
    color: seamColor, side: THREE.DoubleSide,
  }));
  seam.position.set(0, height - 0.05, 0);
  seam.rotation.y = flag.rotation.y;
  group.add(seam);

  // Top tip ball
  group.add(mesh(
    new THREE.SphereGeometry(r * 1.4, 7, 5),
    new THREE.MeshLambertMaterial({ color: 0xffffee, emissive: 0xffff88, emissiveIntensity: 0.5 }),
    0, height + r * 1.4, 0,
  ));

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

  // Accent colour cycling — orange or vivid cyan per seed
  const accentColor = seed % 3 === 0 ? 0x00d4ff : seed % 3 === 1 ? 0xff6a00 : 0xe6007e;
  const matRing  = new THREE.MeshLambertMaterial({ color: accentColor });
  const matInner = new THREE.MeshLambertMaterial({
    color: accentColor, emissive: accentColor, emissiveIntensity: 0.25,
  });
  const matLeg   = MAT.gateAlt;

  // Outer torus ring — 24 radial segments for smooth silhouette
  const torusGeo = new THREE.TorusGeometry(radius, tube, 10, 24);
  const ring = mesh(torusGeo, matRing, 0, cy, 0);
  ring.rotation.y = range(rng, -0.15, 0.15);
  group.add(ring);

  // Inner glow ring (slightly thinner torus behind the main one)
  const innerGeo = new THREE.TorusGeometry(radius - tube * 0.15, tube * 0.45, 8, 24);
  const innerRing = mesh(innerGeo, matInner, 0, cy, 0.01);
  innerRing.rotation.y = ring.rotation.y;
  group.add(innerRing);

  // Race number disc — small flat disc at the 12-o'clock position of the ring
  const numDisc = mesh(
    new THREE.CylinderGeometry(tube * 2.5, tube * 2.5, tube * 0.6, 12),
    new THREE.MeshLambertMaterial({ color: 0xffffff }),
    0, cy + radius - tube * 0.3, 0,
  );
  numDisc.rotation.x = Math.PI / 2;
  group.add(numDisc);

  // Two vertical legs from ground to ring bottom — with mounting flanges
  const legR = tube * 1.1;
  const legGeo = new THREE.CylinderGeometry(legR, legR * 1.3, legH, 8);
  const xOff = radius * 0.72;
  for (const xs of [-1, 1]) {
    group.add(mesh(legGeo, matLeg, xs * xOff, legH / 2, 0));
    // Foot flange plate
    group.add(mesh(
      new THREE.CylinderGeometry(legR * 2.8, legR * 3.2, legR * 0.6, 8),
      MAT.metalDark, xs * xOff, legR * 0.3, 0,
    ));
    // Top mounting bracket where leg meets ring
    group.add(mesh(
      new THREE.CylinderGeometry(legR * 2, legR * 2, legR * 0.5, 8),
      MAT.metalDark, xs * xOff, legH, 0,
    ));
    // Bolt detail on bracket
    const boltGeo = new THREE.CylinderGeometry(legR * 0.35, legR * 0.35, legR * 0.7, 6);
    for (let b = 0; b < 4; b++) {
      const ba = (b / 4) * Math.PI * 2;
      const bx = xs * xOff + Math.cos(ba) * legR * 1.4;
      const bz = Math.sin(ba) * legR * 1.4;
      const bolt = mesh(boltGeo, MAT.metalDark, bx, legH, bz);
      bolt.rotation.x = Math.PI / 2;
      group.add(bolt);
    }
  }

  // Reflective stripe band around the ring at quarter-points (4 white arcs)
  const stripeGeo = new THREE.TorusGeometry(radius, tube * 1.08, 6, 4, Math.PI * 0.25);
  const matStripe = new THREE.MeshLambertMaterial({ color: 0xffffff });
  for (let q = 0; q < 4; q++) {
    const stripeRing = mesh(stripeGeo, matStripe, 0, cy, 0);
    stripeRing.rotation.y = ring.rotation.y + (q * Math.PI / 2) + Math.PI / 8;
    group.add(stripeRing);
  }

  // Colliders: N capsules arranged around the torus centre-line.
  const N = 8;
  const colliders = [];
  for (let i = 0; i < N; i++) {
    const a0 = (i / N) * Math.PI * 2;
    const a1 = ((i + 1) / N) * Math.PI * 2;
    const x0 = Math.cos(a0) * radius, y0 = cy + Math.sin(a0) * radius;
    const x1 = Math.cos(a1) * radius, y1 = cy + Math.sin(a1) * radius;
    colliders.push({
      type: 'capsule',
      a: threeToPhys(x0, y0, 0),
      b: threeToPhys(x1, y1, 0),
      radius: tube,
    });
  }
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

  const matGate = MAT.gate;
  const matAlt  = MAT.gateAlt;
  const matCap  = new THREE.MeshLambertMaterial({ color: 0xcc5500 });
  const matLight = new THREE.MeshLambertMaterial({ color: 0xffff88, emissive: 0xffcc00, emissiveIntensity: 0.9 });

  // geometry helper: horizontal bar spanning full width
  const hBar = (y, mat) =>
    mesh(new THREE.BoxGeometry(width + bar * 2, bar, bar), mat, 0, y, 0);

  // Bottom bar — white base
  group.add(hBar(legH, matAlt));
  // Divider bar — orange with chevron dressing
  group.add(hBar(midY, matGate));
  // Top bar — orange
  group.add(hBar(topY, matGate));

  // Bevel strips on divider and top bar (depth shadow lines)
  for (const y of [midY, topY]) {
    group.add(mesh(new THREE.BoxGeometry(width + bar * 2 + 0.01, bar * 0.15, bar * 1.05), matCap, 0, y + bar * 0.43, 0));
    group.add(mesh(new THREE.BoxGeometry(width + bar * 2 + 0.01, bar * 0.15, bar * 1.05), matCap, 0, y - bar * 0.43, 0));
  }

  // End caps on each bar — small square blocks at each corner
  const capGeo = new THREE.BoxGeometry(bar * 1.6, bar * 1.6, bar * 1.6);
  for (const y of [legH, midY, topY]) {
    for (const xs of [-1, 1]) {
      group.add(mesh(capGeo, matCap, xs * hw, y, 0));
    }
  }

  // Left / right uprights (full height from ground) — now with panel grooves
  const postH = topY + bar / 2;
  for (const xs of [-1, 1]) {
    group.add(mesh(
      new THREE.BoxGeometry(bar, postH, bar),
      matAlt, xs * hw, postH / 2, 0,
    ));
    // Groove lines on post face (thin dark recessed bands)
    const grooveGeo = new THREE.BoxGeometry(bar * 0.25, postH * 0.9, bar * 1.02);
    group.add(mesh(grooveGeo, matCap, xs * hw + xs * bar * 0.35, postH / 2, 0));
  }

  // Chevron accent stripe on the divider bar
  const stripes = 4;
  for (let i = 0; i < stripes; i++) {
    const x = -width / 2 + (i + 0.5) * (width / stripes);
    const mat = i % 2 === 0 ? matGate : matAlt;
    group.add(mesh(
      new THREE.BoxGeometry(width / stripes * 0.55, bar * 1.02, bar * 1.02),
      mat, x, midY, 0,
    ));
  }

  // LED light dots on the underside of the divider bar
  const dotGeo = new THREE.SphereGeometry(bar * 0.22, 5, 4);
  const ldCount = 4;
  for (let d = 0; d < ldCount; d++) {
    const dx = -width / 2 + (d + 0.5) * (width / ldCount);
    group.add(mesh(dotGeo, matLight, dx, midY - bar * 0.62, 0));
  }

  // Foot brackets at base of each post
  for (const xs of [-1, 1]) {
    group.add(mesh(
      new THREE.BoxGeometry(bar * 3, bar * 0.7, bar * 3),
      MAT.metalDark, xs * hw, bar * 0.35, 0,
    ));
  }

  // collider helpers
  const hCap = (y) => ({
    type: 'capsule',
    a: threeToPhys(-hw, y, 0),
    b: threeToPhys(hw, y, 0),
    radius: bar * 0.7,
  });
  const vCap = (xs) => ({
    type: 'capsule',
    a: threeToPhys(xs * hw, 0, 0),
    b: threeToPhys(xs * hw, topY + bar / 2, 0),
    radius: bar * 0.7,
  });

  colliders.push(
    hCap(legH),
    hCap(midY),
    hCap(topY),
    vCap(-1),
    vCap(1),
  );

  return {
    group,
    colliders,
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

  const legR    = range(rng, 0.055, 0.075);
  const barR    = legR * 0.9;
  const legW    = barHeight;
  const halfW   = width / 2;

  const matPipe  = MAT.gate;
  const matBand  = MAT.gateAlt;
  const matRefl  = new THREE.MeshLambertMaterial({ color: 0xffffcc, emissive: 0xffff88, emissiveIntensity: 0.4 });
  const matFoot  = MAT.metalDark;

  // Two vertical uprights — with reinforcing collars and foot plates
  for (const xs of [-1, 1]) {
    group.add(mesh(
      new THREE.CylinderGeometry(legR, legR * 1.2, legW, 10),
      matPipe, xs * halfW, legW / 2, 0,
    ));
    // Foot plate
    group.add(mesh(
      new THREE.CylinderGeometry(legR * 3.5, legR * 4, legR * 0.7, 10),
      matFoot, xs * halfW, legR * 0.35, 0,
    ));
    // Reinforcing collar 1/3 up the leg
    group.add(mesh(
      new THREE.CylinderGeometry(legR * 1.6, legR * 1.6, legR * 1.2, 10),
      matFoot, xs * halfW, legW * 0.32, 0,
    ));
    // Warning stripe band on leg
    group.add(mesh(
      new THREE.CylinderGeometry(legR * 1.55, legR * 1.55, legW * 0.12, 10),
      matBand, xs * halfW, legW * 0.65, 0,
    ));
  }

  // Horizontal bar spanning the top of both legs
  const barSpan = width + legR * 4;
  const bar = mesh(
    new THREE.CylinderGeometry(barR, barR, barSpan, 10),
    matPipe, 0, barHeight, 0,
  );
  bar.rotation.z = Math.PI / 2;
  group.add(bar);

  // Three alternating stripe bands on the bar (hazard candy-cane look)
  const stripeW = barSpan * 0.12;
  const stripeOffsets = [-barSpan * 0.28, 0, barSpan * 0.28];
  for (const ox of stripeOffsets) {
    const s = mesh(
      new THREE.CylinderGeometry(barR + 0.006, barR + 0.006, stripeW, 10),
      matBand, ox, barHeight, 0,
    );
    s.rotation.z = Math.PI / 2;
    group.add(s);
  }

  // Reflective end caps on bar
  for (const xs of [-1, 1]) {
    const cap = mesh(
      new THREE.SphereGeometry(barR * 1.1, 8, 6),
      matRefl, xs * barSpan / 2, barHeight, 0,
    );
    group.add(cap);
  }

  // Bolt rings where bar meets uprights
  const boltRingGeo = new THREE.TorusGeometry(legR * 1.8, legR * 0.35, 5, 10);
  for (const xs of [-1, 1]) {
    const br = mesh(boltRingGeo, matFoot, xs * halfW, barHeight, 0);
    br.rotation.x = Math.PI / 2;
    group.add(br);
  }

  return {
    group,
    colliders: [
      { type: 'capsule', a: threeToPhys(-halfW, 0, 0), b: threeToPhys(-halfW, legW, 0), radius: legR * 1.1 },
      { type: 'capsule', a: threeToPhys(halfW, 0, 0),  b: threeToPhys(halfW,  legW, 0), radius: legR * 1.1 },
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

  const poleR = 0.028;

  // Pole — carbon fibre-ish dark, with reflective tape rings every 40 cm
  group.add(mesh(
    new THREE.CylinderGeometry(poleR * 0.75, poleR, height, 10),
    MAT.metalDark, 0, height / 2, 0,
  ));

  // Reflective tape rings (3 white bands)
  const tapeGeo = new THREE.CylinderGeometry(poleR * 1.6, poleR * 1.6, height * 0.04, 10);
  const matTape = new THREE.MeshLambertMaterial({ color: 0xeeeeee, emissive: 0xffffff, emissiveIntensity: 0.2 });
  for (let t = 0; t < 3; t++) {
    group.add(mesh(tapeGeo, matTape, 0, height * (0.22 + t * 0.22), 0));
  }

  // Ground anchor foot disc
  group.add(mesh(
    new THREE.CylinderGeometry(poleR * 5.5, poleR * 6, poleR * 2, 12),
    MAT.metalDark, 0, poleR, 0,
  ));
  // Sandbag (squashed box at the base, reads as weight block)
  const sandbagMat = new THREE.MeshLambertMaterial({ color: 0x9e8e6a });
  group.add(mesh(
    new THREE.BoxGeometry(poleR * 10, poleR * 4, poleR * 14),
    sandbagMat, 0, poleR * 2, poleR * 4,
  ));

  // Pick alternating colour
  const bannerMat = (seed % 2 === 0) ? MAT.gate : MAT.gateAlt;
  const bannerAccentMat = (seed % 2 === 0) ? MAT.gateAlt : MAT.gate;

  // Short horizontal arm at pole tip
  const armLen = 0.22;
  const armY = height - 0.04;
  const arm = mesh(new THREE.CylinderGeometry(0.012, 0.012, armLen, 7), MAT.metalDark,
    armLen / 2, armY, 0);
  arm.rotation.z = Math.PI / 2;
  group.add(arm);

  // Snap clip at arm/pole junction
  group.add(mesh(
    new THREE.SphereGeometry(0.018, 7, 5),
    MAT.metalDark, 0, armY, 0,
  ));

  // Stiff rectangular banner with fabric fold detail
  const bannerW = range(rng, height * 0.22, height * 0.28);
  const bannerH = bannerW * 0.55;
  const bannerThick = 0.018;
  const bx = armLen * 0.5 + bannerW * 0.5;
  const by = armY - bannerH / 2;

  // Main banner body
  group.add(mesh(
    new THREE.BoxGeometry(bannerW, bannerH, bannerThick),
    bannerMat, bx, by, 0,
  ));

  // Fold crease strip (darker accent along top edge of banner)
  group.add(mesh(
    new THREE.BoxGeometry(bannerW, bannerH * 0.12, bannerThick * 1.4),
    bannerAccentMat, bx, by + bannerH / 2 - bannerH * 0.06, bannerThick * 0.2,
  ));

  // Diagonal stripe on banner face for visual punch
  const stripeW = bannerW * 0.28;
  const diag = mesh(
    new THREE.BoxGeometry(stripeW, bannerH * 1.05, bannerThick * 1.6),
    bannerAccentMat, bx - bannerW * 0.12, by, bannerThick * 0.5,
  );
  diag.rotation.z = 0.32;
  group.add(diag);

  // Guy-line anchors: two small eyelet rings at top corners of banner
  const eyeGeo = new THREE.TorusGeometry(0.008, 0.003, 4, 8);
  const matMetal = MAT.metalDark;
  for (const ex of [-1, 1]) {
    const eye = mesh(eyeGeo, matMetal, bx + ex * bannerW * 0.44, by + bannerH * 0.45, 0);
    eye.rotation.x = Math.PI / 2;
    group.add(eye);
  }

  return {
    group,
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

  const legR = height * 0.085;
  const legX = span / 2 - legR;

  const legColor = rng() < 0.6 ? 0xff6a00 : 0xe6007e;
  const matLeg   = new THREE.MeshLambertMaterial({ color: legColor });
  const matBand  = new THREE.MeshLambertMaterial({ color: 0xffffff });
  const matBanner = new THREE.MeshLambertMaterial({ color: 0xffd700, side: THREE.DoubleSide });
  const matDark  = new THREE.MeshLambertMaterial({ color: 0x333333 });
  const matLight = new THREE.MeshLambertMaterial({ color: 0xffffcc, emissive: 0xffff00, emissiveIntensity: 0.6 });

  // Inflatable legs — 5 colour bands with weld seam rings between bands
  const bands = 5;
  const bandH = height / bands;
  for (const xs of [-1, 1]) {
    for (let b = 0; b < bands; b++) {
      const mat = b % 2 === 0 ? matLeg : matBand;
      group.add(mesh(
        new THREE.CylinderGeometry(legR, legR, bandH, 14),
        mat, xs * legX, bandH * b + bandH / 2, 0,
      ));
      // Weld seam ring between bands (slight radius proud)
      if (b < bands - 1) {
        const seamY = bandH * (b + 1);
        const seam = mesh(
          new THREE.TorusGeometry(legR * 1.02, legR * 0.07, 5, 14),
          matDark, xs * legX, seamY, 0,
        );
        seam.rotation.x = Math.PI / 2;
        group.add(seam);
      }
    }
    // Ground anchor foot disc
    group.add(mesh(
      new THREE.CylinderGeometry(legR * 1.35, legR * 1.5, legR * 0.6, 14),
      matDark, xs * legX, legR * 0.3, 0,
    ));
    // Top tie-off nub at crown
    group.add(mesh(
      new THREE.SphereGeometry(legR * 0.5, 8, 6),
      matDark, xs * legX, height, 0,
    ));

    // Leg collider
    colliders.push({
      type: 'capsule',
      a: threeToPhys(xs * legX, legR, 0),
      b: threeToPhys(xs * legX, height, 0),
      radius: legR,
    });
  }

  // Semicircular arch crown — half torus
  const archR = legX;
  const tubeR = legR * 0.9;
  const archGeo = new THREE.TorusGeometry(archR, tubeR, 12, 28, Math.PI);
  const archMesh = new THREE.Mesh(archGeo, matLeg);
  archMesh.rotation.z = Math.PI;
  archMesh.position.set(0, height, 0);
  archMesh.castShadow = true;
  group.add(archMesh);

  // Weld seam on arch (thin contrasting torus around the same arc)
  const archSeamGeo = new THREE.TorusGeometry(archR, tubeR * 1.04, 6, 28, Math.PI * 0.08);
  for (let s = 0; s < 5; s++) {
    const sm = new THREE.Mesh(archSeamGeo, matDark);
    sm.rotation.z = Math.PI - s * Math.PI / 5;
    sm.position.set(0, height, 0);
    group.add(sm);
  }

  // Sponsor logo strip on arch crown top (bright accent)
  const logoStrip = new THREE.TorusGeometry(archR, tubeR * 0.3, 5, 14, Math.PI * 0.3);
  const logo = new THREE.Mesh(logoStrip, matBand);
  logo.rotation.z = Math.PI + Math.PI / 2;
  logo.position.set(0, height, 0);
  group.add(logo);

  // Accent LED lights along the arch underside
  const ledGeo = new THREE.SphereGeometry(tubeR * 0.28, 5, 4);
  const ledCount = 8;
  for (let l = 0; l < ledCount; l++) {
    const angle = Math.PI * (l + 0.5) / ledCount;
    const lx = Math.cos(angle) * archR;
    const ly = Math.sin(angle) * archR;
    group.add(mesh(ledGeo, matLight, -lx, height + ly, 0));
  }

  // Banner: flat ribbon just below arch crown
  const bannerH = height * 0.18;
  group.add(mesh(
    new THREE.BoxGeometry(span - legR * 2, bannerH, 0.04),
    matBanner, 0, height - bannerH / 2 - tubeR * 0.5, 0,
  ));

  // Text-bar sub-strip on banner (contrasting darker band at bottom)
  group.add(mesh(
    new THREE.BoxGeometry(span - legR * 2, bannerH * 0.22, 0.05),
    matDark, 0, height - bannerH - tubeR * 0.5 + bannerH * 0.11, 0,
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

  const legR = 0.055;
  const legSpread = height * 0.28;
  const lean = range(rng, 0.06, 0.12);
  const cx = gap / 2;
  const barR = 0.04;

  const matLeg  = MAT.gate;
  const matBar  = MAT.gateAlt;
  const matFoot = MAT.metalDark;
  const matLight = new THREE.MeshLambertMaterial({ color: 0xffffcc, emissive: 0xffff44, emissiveIntensity: 0.7 });

  const addPylon = (xs) => {
    const apexX = xs * (cx - lean * height);
    const apexY = height;

    // Front leg
    const fx = xs * cx, fz = -legSpread;
    const fl = Math.sqrt((apexX - fx) ** 2 + apexY ** 2 + (0 - fz) ** 2);
    const front = mesh(
      new THREE.CylinderGeometry(legR * 0.9, legR, fl, 8),
      matLeg, (apexX + fx) / 2, apexY / 2, (0 + fz) / 2,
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

    // Back leg
    const bx = xs * cx, bz = legSpread;
    const bl = Math.sqrt((apexX - bx) ** 2 + apexY ** 2 + (0 - bz) ** 2);
    const back = mesh(
      new THREE.CylinderGeometry(legR * 0.9, legR, bl, 8),
      matLeg, (apexX + bx) / 2, apexY / 2, (0 + bz) / 2,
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

    // Foot base plates at each leg ground point
    for (const [fbx, fbz] of [[fx, fz], [bx, bz]]) {
      group.add(mesh(
        new THREE.CylinderGeometry(legR * 3.5, legR * 4, legR * 0.7, 8),
        matFoot, fbx, legR * 0.35, fbz,
      ));
    }

    // Reflective collar stripes at 1/3 and 2/3 height on each leg
    // (approximate mid-point of each leg cylinder)
    const midFront = new THREE.Vector3((apexX + fx) / 2, apexY / 2, (0 + fz) / 2);
    const midBack  = new THREE.Vector3((apexX + bx) / 2, apexY / 2, (0 + bz) / 2);
    for (const mpos of [midFront, midBack]) {
      const col = mesh(
        new THREE.CylinderGeometry(legR * 1.6, legR * 1.6, legR * 1.2, 8),
        new THREE.MeshLambertMaterial({ color: 0xffffff }),
        mpos.x, mpos.y, mpos.z,
      );
      group.add(col);
    }

    // Apex beacon light (emissive sphere at A-frame tip)
    group.add(mesh(
      new THREE.SphereGeometry(legR * 2, 7, 5),
      matLight, apexX, apexY, 0,
    ));

    return apexX;
  };

  const apexL = addPylon(-1);
  const apexR = addPylon(1);

  // Top bar connecting apexes — with reflective stripe bands
  const barLen = apexR - apexL;
  const topBar = mesh(
    new THREE.CylinderGeometry(barR, barR, barLen, 8),
    matBar, (apexL + apexR) / 2, height, 0,
  );
  topBar.rotation.z = Math.PI / 2;
  group.add(topBar);

  // Three accent stripe bands on the top bar
  const barBandGeo = new THREE.CylinderGeometry(barR * 1.35, barR * 1.35, barLen * 0.12, 8);
  const matBarBand = new THREE.MeshLambertMaterial({ color: 0xff6a00 });
  for (const ox of [-barLen * 0.3, 0, barLen * 0.3]) {
    const bb = mesh(barBandGeo, matBarBand, (apexL + apexR) / 2 + ox, height, 0);
    bb.rotation.z = Math.PI / 2;
    group.add(bb);
  }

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
  const matDark   = MAT.metalDark;

  const poleR = 0.05;
  const poleH = height + 0.15;

  // Upright poles — with ground anchor flanges and mounting brackets
  for (const xs of [-1, 1]) {
    const lean = range(rng, -0.02, 0.02);
    const pole = mesh(
      new THREE.CylinderGeometry(poleR * 0.85, poleR, poleH, 10),
      matDark, xs * width / 2, poleH / 2, 0,
    );
    pole.rotation.z = lean * xs;
    group.add(pole);

    // Ground flange (anchor disc)
    group.add(mesh(
      new THREE.CylinderGeometry(poleR * 3.5, poleR * 4, poleR * 0.9, 10),
      matDark, xs * width / 2, poleR * 0.45, 0,
    ));

    // Anchor bolt heads (4 bolts around the flange)
    const boltGeo = new THREE.CylinderGeometry(poleR * 0.4, poleR * 0.4, poleR * 0.6, 6);
    for (let b = 0; b < 4; b++) {
      const ba = b * Math.PI / 2 + Math.PI / 4;
      const bx = xs * width / 2 + Math.cos(ba) * poleR * 2.8;
      const bz = Math.sin(ba) * poleR * 2.8;
      group.add(mesh(boltGeo, matDark, bx, poleR * 0.7, bz));
    }

    // Banner grip bracket near top (small box clamp)
    group.add(mesh(
      new THREE.BoxGeometry(poleR * 3.5, poleR * 2.5, poleR * 2),
      matDark, xs * width / 2, height * 0.92, -poleR * 1.0,
    ));

    colliders.push({
      type: 'capsule',
      a: threeToPhys(xs * width / 2, 0, 0),
      b: threeToPhys(xs * width / 2, poleH, 0),
      radius: poleR,
    });
  }

  // Top cross-bar with end caps
  group.add(mesh(
    new THREE.BoxGeometry(width + poleR * 2, poleR * 1.6, poleR * 1.6),
    matDark, 0, height + 0.1, 0,
  ));
  // Bar end caps
  for (const xs of [-1, 1]) {
    group.add(mesh(
      new THREE.BoxGeometry(poleR * 1.8, poleR * 2.2, poleR * 2.2),
      matDark, xs * (width / 2 + poleR), height + 0.1, 0,
    ));
  }
  colliders.push({
    type: 'box',
    center: threeToPhys(0, height + 0.1, 0),
    half: [width / 2 + poleR, poleR * 0.8, poleR * 0.8],
    yaw: 0,
  });

  // Banner cloth — two-layer for depth: back panel slightly wider
  const panelT = 0.015;
  group.add(mesh(
    new THREE.BoxGeometry(width - poleR * 2, height, panelT),
    bannerMat, 0, height / 2, 0,
  ));

  // Horizontal fold seam stripes on banner (3 bands across the flag)
  const seamH = height * 0.06;
  const seamMat = new THREE.MeshLambertMaterial({ color: bannerCol, emissive: bannerCol, emissiveIntensity: 0.12 });
  for (let s = 0; s < 3; s++) {
    const sy = height * (0.22 + s * 0.28);
    group.add(mesh(
      new THREE.BoxGeometry(width - poleR * 2 + 0.01, seamH, panelT * 1.5),
      accentMat, 0, sy, panelT * 0.8,
    ));
  }

  // Number block: contrasting accent rectangle in the lower third
  const blockH = height * 0.28;
  const blockW = width * 0.45;
  group.add(mesh(
    new THREE.BoxGeometry(blockW, blockH, panelT * 1.5),
    accentMat, 0, blockH / 2 + height * 0.12, panelT,
  ));

  // Border edge rail on accent block (thin dark outline)
  const railT = poleR * 0.6;
  group.add(mesh(
    new THREE.BoxGeometry(blockW + railT, railT, panelT * 2),
    matDark, 0, blockH / 2 + height * 0.12 + blockH / 2, panelT,
  ));
  group.add(mesh(
    new THREE.BoxGeometry(blockW + railT, railT, panelT * 2),
    matDark, 0, blockH / 2 + height * 0.12 - blockH / 2, panelT,
  ));

  // Top accent bar (bright contrasting strip along top of banner)
  group.add(mesh(
    new THREE.BoxGeometry(width - poleR * 2, height * 0.08, panelT * 2),
    accentMat, 0, height - height * 0.04, panelT * 0.5,
  ));

  return { group, colliders };
}
