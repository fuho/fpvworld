// Race world assets.

import * as THREE from 'three';
import { makeRng, range, threeToPhys, mesh, MAT } from './_kit.js';

// --- 8. race gate (square) ------------------------------------------------------

// Map objects are based at their feet. Race gates are based at their opening.
export function squareDimensions({ inner = 2.5, bar = 0.08 } = {}) {
  const radius = (inner + bar) / 2;
  return { inner, bar, radius, legH: 0.8, centerHeight: 0.8 + radius };
}

export function hoopDimensions(seed = 1, { radius = 2, tube = 0.12 } = {}) {
  const legH = range(makeRng(seed), 0.3, 0.6);
  return { radius, tube, legH, centerHeight: legH + radius };
}

export function createSquareGate(seed = 1, params = {}) {
  const group = new THREE.Group();
  const { inner, bar, radius: o, legH, centerHeight: yC } = squareDimensions(params);

  // Materials — frame orange + accent white + emissive accent lights
  // Retain the standard orange frame for seed 1. Seed changes livery only.
  const accent = [0x1cb7f0, 0xff6a00, 0xff3189, 0x91d431][seed & 3];
  const matFrame = accent === 0xff6a00 ? MAT.gate : new THREE.MeshLambertMaterial({ color: accent });
  const matAlt   = MAT.gateAlt;
  const matLight = new THREE.MeshLambertMaterial({ color: 0xffff88, emissive: 0xffcc00, emissiveIntensity: 1.2 });
  const matCap   = new THREE.MeshLambertMaterial({ color: matFrame.color.clone().multiplyScalar(0.62) }); // darker cap/bevel
  const matNum   = new THREE.MeshLambertMaterial({ color: 0x111111 }); // number plate face

  // Thicker frame bars — real structural members
  const barDepth = bar * 1.5; // depth (z) gives real 3-D thickness
  const horiz = new THREE.BoxGeometry(inner + 2 * bar, bar, barDepth);
  const vert  = new THREE.BoxGeometry(bar, inner, barDepth);

  // Top bar
  const topBarY  = legH + inner + bar / 2 + bar / 2;
  const botBarY  = legH - bar / 2 + bar / 2;
  group.add(mesh(horiz, matFrame, 0, topBarY, 0));
  group.add(mesh(horiz, matFrame, 0, botBarY, 0));
  group.add(mesh(vert, matFrame, -o, yC, 0));
  group.add(mesh(vert, matFrame,  o, yC, 0));

  // Thick bevel strips — chamfered look on all four sides of each bar
  const bevelH = bar * 0.22, bevelZ = barDepth * 0.5 + bevelH * 0.5;
  const bevelGeo = new THREE.BoxGeometry(inner + 2 * bar + 0.01, bevelH, bevelH);
  for (const y of [topBarY, botBarY]) {
    group.add(mesh(bevelGeo, matCap, 0, y + bar * 0.39 + bevelH * 0.5, 0));
    group.add(mesh(bevelGeo, matCap, 0, y - bar * 0.39 - bevelH * 0.5, 0));
    // Front + back chamfer strips
    const bevelFaceGeo = new THREE.BoxGeometry(inner + 2 * bar + 0.01, bar, bevelH);
    group.add(mesh(bevelFaceGeo, matCap, 0, y,  bevelZ));
    group.add(mesh(bevelFaceGeo, matCap, 0, y, -bevelZ));
  }

  // Corner gussets — chunky corner plates
  const gussetSize = bar * 2.0;
  const gGeo = new THREE.BoxGeometry(gussetSize, gussetSize, barDepth * 1.1);
  for (const [gx, gy] of [[-o, legH], [o, legH], [-o, legH + inner + bar], [o, legH + inner + bar]]) {
    group.add(mesh(gGeo, matCap, gx, gy, 0));
  }

  // Mount the number plate above the top rail, clear of the flight path.
  const plateW = inner * 0.25, plateH = inner * 0.18;
  const plate = mesh(new THREE.BoxGeometry(plateW, plateH, bar * 0.3), matAlt, 0, topBarY + plateH / 2, barDepth * 0.6);
  group.add(plate);
  // Dark numeral block on plate
  const numW = plateW * 0.55, numH = plateH * 0.7;
  group.add(mesh(new THREE.BoxGeometry(numW, numH, bar * 0.15), matNum, 0, topBarY + plateH / 2, barDepth * 0.76));
  // Vertical bar of the numeral (stylised "1" shape)
  group.add(mesh(new THREE.BoxGeometry(numW * 0.22, numH * 0.75, bar * 0.12), matAlt, 0, topBarY + plateH / 2, barDepth * 0.82));

  // LED strip along the INSIDE FACE of all four frame members (16 emissive dots)
  const dotGeo  = new THREE.SphereGeometry(bar * 0.2, 6, 4);
  const dotCount = 6;
  for (let i = 0; i < dotCount; i++) {
    const dx = -inner / 2 + (i + 0.5) * (inner / dotCount);
    group.add(mesh(dotGeo, matLight, dx, topBarY, -barDepth * 0.5));
    group.add(mesh(dotGeo, matLight, dx, botBarY,  barDepth * 0.5));
  }
  const dotCountV = 5;
  for (let j = 0; j < dotCountV; j++) {
    const dy = legH + (j + 0.5) * (inner / dotCountV);
    group.add(mesh(dotGeo, matLight, -o, dy, -barDepth * 0.5));
    group.add(mesh(dotGeo, matLight,  o, dy, -barDepth * 0.5));
  }

  // Legs — hollow-section look with reflective chevron bands
  const legGeo = new THREE.BoxGeometry(bar, legH, barDepth);
  for (const xs of [-1, 1]) {
    group.add(mesh(legGeo, matAlt, xs * o, legH / 2, 0));
    // Chevron safety band near top of each leg
    group.add(mesh(
      new THREE.BoxGeometry(bar * 1.1, legH * 0.18, barDepth * 1.1),
      matCap, xs * o, legH * 0.78, 0,
    ));
    // Wider ankle bracket that connects to ground
    const footW = bar * 3.5, footD = barDepth * 2.2, footH = bar * 0.9;
    group.add(mesh(
      new THREE.BoxGeometry(footW, footH, footD),
      MAT.metalDark, xs * o, footH / 2, 0,
    ));
    // Anchor bolt heads on foot (4 bolts)
    const boltGeo2 = new THREE.CylinderGeometry(bar * 0.18, bar * 0.18, bar * 0.4, 6);
    for (const [fbx, fbz] of [[-1, -1], [1, -1], [-1, 1], [1, 1]]) {
      group.add(mesh(boltGeo2, MAT.metalDark,
        xs * o + fbx * footW * 0.3,
        footH + bar * 0.2,
        fbz * footD * 0.35));
    }
    // Gusset triangle on the leg junction with top frame
    const gussetPlate = mesh(
      new THREE.BoxGeometry(bar * 1.3, bar * 1.3, barDepth * 1.2),
      matCap, xs * o, legH + bar * 0.65, 0,
    );
    group.add(gussetPlate);
  }

  // Bolt heads along the vertical posts
  const boltGeo = new THREE.CylinderGeometry(bar * 0.18, bar * 0.18, bar * 0.16, 6);
  const boltCount = 5;
  for (const xs of [-1, 1]) {
    for (let b = 0; b < boltCount; b++) {
      const by = legH * 0.15 + b * (legH * 0.65 / boltCount);
      const bolt = mesh(boltGeo, MAT.metalDark, xs * o, by, barDepth * 0.52);
      bolt.rotation.x = Math.PI / 2;
      group.add(bolt);
    }
  }

  const seg = (ax, ay, bx, by) => ({
    type: 'box', center: threeToPhys((ax + bx) / 2, (ay + by) / 2, 0),
    half: [(Math.abs(bx - ax) + bar) / 2, barDepth / 2, Math.max(bar, by - ay) / 2], yaw: 0,
  });
  return {
    group,
    colliders: [
      seg(-o, legH, o, legH),
      seg(-o, topBarY, o, topBarY),
      seg(-o, legH, -o, topBarY),
      seg(o, legH, o, topBarY),
      seg(-o, 0, -o, legH),
      seg(o, 0, o, legH),
    ],
    centerHeight: yC,
  };
}

// --- 15. flag pylon ------------------------------------------------------------------

// Tall slalom marker with a cloth-plane flag (NOT a cone) — classic race-course furniture.
export function createFlagPylon(seed = 1, { height = 4 } = {}) {
  const rng = makeRng(seed);
  const group = new THREE.Group();
  const r = 0.055;

  // Main pole — tapered, with segmented rings to hint at jointed sections
  group.add(mesh(new THREE.CylinderGeometry(r * 0.7, r * 1.5, height, 12), MAT.metalDark, 0, height / 2, 0));

  // Segmented joint rings along the pole (reads as multi-piece carbon pole)
  const jointGeo = new THREE.CylinderGeometry(r * 1.9, r * 1.9, r * 0.55, 12);
  for (let j = 0; j < 3; j++) {
    group.add(mesh(jointGeo, MAT.metalDark, 0, height * (0.28 + j * 0.22), 0));
  }

  // Reflective tape bands — alternating white/orange for high visibility
  const tapeGeo = new THREE.CylinderGeometry(r * 2.1, r * 2.1, height * 0.045, 12);
  const matReflW = new THREE.MeshLambertMaterial({ color: 0xeeeeee, emissive: 0xffffff, emissiveIntensity: 0.2 });
  const matReflO = new THREE.MeshLambertMaterial({ color: 0xff6a00, emissive: 0xff8800, emissiveIntensity: 0.15 });
  for (let b = 0; b < 4; b++) {
    const by = height * (0.18 + b * 0.18);
    group.add(mesh(tapeGeo, b % 2 === 0 ? matReflW : matReflO, 0, by, 0));
  }

  // Base weight system — heavy cast foot + ground anchor spikes
  group.add(mesh(
    new THREE.CylinderGeometry(r * 5, r * 6, r * 2.0, 12),
    MAT.metalDark, 0, r, 0,
  ));
  // Rubber base rim (soft ring around foot for safety)
  const rimGeo = new THREE.TorusGeometry(r * 5.2, r * 1.1, 6, 16);
  const matRubber = new THREE.MeshLambertMaterial({ color: 0x1c1c1c });
  const rim = mesh(rimGeo, matRubber, 0, r * 2.0, 0);
  rim.rotation.x = Math.PI / 2;
  group.add(rim);
  // Four radial anchor tabs on base
  const tabGeo = new THREE.BoxGeometry(r * 2, r * 0.7, r * 7);
  for (let t = 0; t < 4; t++) {
    const ta = t * Math.PI / 2;
    const tab = mesh(tabGeo, MAT.metalDark, Math.cos(ta) * r * 4, r * 0.35, Math.sin(ta) * r * 4);
    tab.rotation.y = ta;
    group.add(tab);
  }

  // Flag — cloth PLANE with subtle ripple (NOT a cone).
  // A subdivided plane mesh with vertex displacement gives the fabric look.
  const flagH = height * 0.34;
  const flagW = flagH * 1.65;
  const flagSegsW = 6, flagSegsH = 4;
  const fGeo = new THREE.PlaneGeometry(flagW, flagH, flagSegsW, flagSegsH);

  // Ripple the vertices to simulate fabric billowing
  const fPos = fGeo.attributes.position;
  for (let vi = 0; vi < fPos.count; vi++) {
    const u = (fPos.getX(vi) + flagW / 2) / flagW; // 0 at hoist, 1 at fly
    const v = (fPos.getY(vi) + flagH / 2) / flagH;
    // Amplitude increases toward the fly (free) edge — anchored at hoist
    const wave = Math.sin(u * Math.PI * 1.8) * 0.06 * flagH * u;
    const billow = Math.sin(v * Math.PI) * 0.04 * flagH * u;
    fPos.setZ(vi, wave + billow);
  }
  fGeo.computeVertexNormals();

  const flagColor = rng() < 0.5 ? 0xff6a00 : 0xe6007e;
  const flagMat = new THREE.MeshLambertMaterial({ color: flagColor, side: THREE.DoubleSide });
  const flag = new THREE.Mesh(fGeo, flagMat);
  // Pivot at hoist (left edge) — shift so origin is at pole attachment
  flag.position.set(flagW / 2, height - flagH / 2 - 0.05, 0);
  flag.rotation.y = range(rng, -0.25, 0.25);
  group.add(flag);

  // Contrasting stripe across middle of flag face (sponsor stripe / visibility band)
  const stripeGeo = new THREE.PlaneGeometry(flagW * 0.9, flagH * 0.18);
  const stripeMat = new THREE.MeshLambertMaterial({
    color: flagColor === 0xff6a00 ? 0xffffff : 0xffcc00,
    side: THREE.DoubleSide,
  });
  const stripe = new THREE.Mesh(stripeGeo, stripeMat);
  stripe.position.set(flagW / 2, height - flagH / 2 - 0.05, 0.008);
  stripe.rotation.y = flag.rotation.y;
  group.add(stripe);

  // Top tip beacon
  group.add(mesh(
    new THREE.SphereGeometry(r * 1.6, 8, 6),
    new THREE.MeshLambertMaterial({ color: 0xffffee, emissive: 0xffff88, emissiveIntensity: 0.8 }),
    0, height + r * 1.6, 0,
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
export function createHoopGate(seed = 1, params = {}) {
  const group = new THREE.Group();
  const { radius, tube, legH, centerHeight: cy } = hoopDimensions(seed, params);

  // Accent colour cycling — orange or vivid cyan per seed
  const accentColor = seed % 3 === 0 ? 0x00d4ff : seed % 3 === 1 ? 0xff6a00 : 0xe6007e;
  const matRing    = new THREE.MeshLambertMaterial({ color: accentColor });
  const matInner   = new THREE.MeshLambertMaterial({
    color: accentColor, emissive: accentColor, emissiveIntensity: 0.45,
  });
  const matLed     = new THREE.MeshLambertMaterial({ color: 0xffffff, emissive: 0xffffff, emissiveIntensity: 0.9 });
  const matLeg     = MAT.gateAlt;

  // Outer torus ring — 16 radial segments for smooth silhouette; real tube depth
  const torusGeo = new THREE.TorusGeometry(radius, tube, 14, 32);
  const ring = mesh(torusGeo, matRing, 0, cy, 0);
  group.add(ring);

  // Inner emissive glow ring (thinner, rides behind the main ring)
  const innerGeo = new THREE.TorusGeometry(radius - tube * 0.05, tube * 0.5, 10, 28);
  const innerRing = mesh(innerGeo, matInner, 0, cy, tube * 0.5);
  innerRing.rotation.y = ring.rotation.y;
  group.add(innerRing);

  // Number plate at 12-o'clock — thick disc with dark numeral inset
  const numDisc = mesh(
    new THREE.CylinderGeometry(tube * 3.5, tube * 3.5, tube * 0.8, 14),
    new THREE.MeshLambertMaterial({ color: 0xffffff }),
    0, cy + radius, 0,
  );
  numDisc.rotation.x = Math.PI / 2;
  group.add(numDisc);
  // Numeral cutout (dark disc inset)
  const numFace = mesh(
    new THREE.CylinderGeometry(tube * 2.2, tube * 2.2, tube * 0.25, 12),
    new THREE.MeshLambertMaterial({ color: 0x111111 }),
    0, cy + radius, tube * 0.45,
  );
  numFace.rotation.x = Math.PI / 2;
  group.add(numFace);

  // LED bead ring — 12 small emissive spheres evenly around the torus
  const ledCount = 12;
  for (let l = 0; l < ledCount; l++) {
    const angle = (l / ledCount) * Math.PI * 2;
    const lx = Math.cos(angle) * radius;
    const ly = cy + Math.sin(angle) * radius;
    const lz = tube * 1.4;
    group.add(mesh(new THREE.SphereGeometry(tube * 0.28, 6, 4), matLed, lx, ly, lz));
  }

  // Two vertical legs — with foot flanges and top mounting brackets
  const legR = tube * 1.4;
  const legGeo = new THREE.CylinderGeometry(legR * 0.85, legR * 1.3, legH, 10);
  const xOff = radius * 0.72;
  for (const xs of [-1, 1]) {
    group.add(mesh(legGeo, matLeg, xs * xOff, legH / 2, 0));
    // Wide foot flange plate connects leg to ground
    group.add(mesh(
      new THREE.CylinderGeometry(legR * 3.5, legR * 4, legR * 0.8, 10),
      MAT.metalDark, xs * xOff, legR * 0.4, 0,
    ));
    // Foot anchor bolts (3 around flange)
    const fboltGeo = new THREE.CylinderGeometry(legR * 0.28, legR * 0.28, legR * 0.55, 6);
    for (let b = 0; b < 3; b++) {
      const ba = b * Math.PI * 2 / 3;
      group.add(mesh(fboltGeo, MAT.metalDark,
        xs * xOff + Math.cos(ba) * legR * 2.8,
        legR * 0.6,
        Math.sin(ba) * legR * 2.8,
      ));
    }
    // Top mounting bracket where leg meets ring
    group.add(mesh(
      new THREE.CylinderGeometry(legR * 2.5, legR * 2.5, legR * 0.7, 10),
      MAT.metalDark, xs * xOff, legH, 0,
    ));
    // Bolt detail on bracket (4 bolts)
    const boltGeo = new THREE.CylinderGeometry(legR * 0.32, legR * 0.32, legR * 0.65, 6);
    for (let b = 0; b < 4; b++) {
      const ba = (b / 4) * Math.PI * 2;
      const bx = xs * xOff + Math.cos(ba) * legR * 1.6;
      const bz = Math.sin(ba) * legR * 1.6;
      const bolt = mesh(boltGeo, MAT.metalDark, bx, legH, bz);
      bolt.rotation.x = Math.PI / 2;
      group.add(bolt);
    }
    // Reinforcing diagonal brace from leg to ring (visual only)
    const braceY = legH + radius * 0.3;
    const braceH = braceY - legH * 0.7;
    group.add(mesh(
      new THREE.CylinderGeometry(legR * 0.4, legR * 0.4, braceH, 6),
      MAT.metalDark, xs * xOff * 0.9, legH * 0.7 + braceH / 2, 0,
    ));
  }

  // Quarter-point reflective stripe arcs on the ring
  const stripeGeo = new THREE.TorusGeometry(radius * 1.005, tube * 0.4, 6, 6, Math.PI * 0.22);
  const matStripe = new THREE.MeshLambertMaterial({ color: 0xffffff });
  for (let q = 0; q < 4; q++) {
    const stripeRing = mesh(stripeGeo, matStripe, 0, cy, 0);
    stripeRing.rotation.z = (q * Math.PI / 2) + Math.PI / 8;
    group.add(stripeRing);
  }

  // Colliders: N capsules arranged around the torus centre-line.
  const N = 32;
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
  const barD = bar * 1.6;              // depth (real 3-D thickness)
  const legH = 0.35;                    // bottom of lower opening above ground
  const midY = legH + height * range(rng, 0.38, 0.44); // divider bar centre
  const topY = legH + height;           // top bar centre
  const hw   = width / 2 + bar / 2;    // half-width to post centre

  const matGate = MAT.gate;
  const matAlt  = MAT.gateAlt;
  const matCap  = new THREE.MeshLambertMaterial({ color: 0xcc5500 });
  const matLight = new THREE.MeshLambertMaterial({ color: 0xffff88, emissive: 0xffcc00, emissiveIntensity: 1.1 });

  // geometry helper: horizontal bar spanning full width with real depth
  const hBar = (y, mat) =>
    mesh(new THREE.BoxGeometry(width + bar * 2, bar, barD), mat, 0, y, 0);

  // Bottom bar — white base
  group.add(hBar(legH, matAlt));
  // Divider bar — orange with chevron dressing
  group.add(hBar(midY, matGate));
  // Top bar — orange
  group.add(hBar(topY, matGate));

  // Chamfer bevel strips on all bars (top and bottom edges)
  const bevelW = width + bar * 2 + 0.01;
  const bevelH = bar * 0.18;
  for (const y of [legH, midY, topY]) {
    group.add(mesh(new THREE.BoxGeometry(bevelW, bevelH, barD * 1.05), matCap, 0, y + bar * 0.41 + bevelH * 0.5, 0));
    group.add(mesh(new THREE.BoxGeometry(bevelW, bevelH, barD * 1.05), matCap, 0, y - bar * 0.41 - bevelH * 0.5, 0));
    // Front + back faces of bars (depth direction)
    group.add(mesh(new THREE.BoxGeometry(bevelW, bar, bevelH), matCap, 0, y,  barD * 0.52));
    group.add(mesh(new THREE.BoxGeometry(bevelW, bar, bevelH), matCap, 0, y, -barD * 0.52));
  }

  // End caps on each bar — substantial square blocks
  const capGeo = new THREE.BoxGeometry(bar * 2.0, bar * 2.0, barD * 1.2);
  for (const y of [legH, midY, topY]) {
    for (const xs of [-1, 1]) {
      group.add(mesh(capGeo, matCap, xs * hw, y, 0));
    }
  }

  // Left / right uprights (full height from ground) — hollow-section box profile
  const postH = topY + bar / 2;
  for (const xs of [-1, 1]) {
    group.add(mesh(
      new THREE.BoxGeometry(bar, postH, barD),
      matAlt, xs * hw, postH / 2, 0,
    ));
    // Panel groove lines on post face
    const grooveGeo = new THREE.BoxGeometry(bar * 0.28, postH * 0.92, barD * 1.04);
    group.add(mesh(grooveGeo, matCap, xs * hw + xs * bar * 0.38, postH / 2, 0));
    // Weld stitch marks along grooves
    for (let s = 0; s < 5; s++) {
      const sy = postH * (0.12 + s * 0.16);
      group.add(mesh(
        new THREE.BoxGeometry(bar * 0.15, bar * 0.3, barD * 1.06),
        MAT.metalDark, xs * hw + xs * bar * 0.38, sy, 0,
      ));
    }

    // Ground foot bracket — wide plate connecting post to ground
    const footW = bar * 4, footD = barD * 2;
    group.add(mesh(
      new THREE.BoxGeometry(footW, bar * 0.9, footD),
      MAT.metalDark, xs * hw, bar * 0.45, 0,
    ));
    // Anchor bolt heads on foot
    const boltGeo2 = new THREE.CylinderGeometry(bar * 0.22, bar * 0.22, bar * 0.5, 6);
    for (const [sbx, sbz] of [[-1, -1], [1, -1], [-1, 1], [1, 1]]) {
      group.add(mesh(boltGeo2, MAT.metalDark,
        xs * hw + sbx * footW * 0.3,
        bar * 0.82,
        sbz * footD * 0.35));
    }
  }

  // Chevron accent stripes on the divider bar
  const stripes = 5;
  for (let i = 0; i < stripes; i++) {
    const x = -width / 2 + (i + 0.5) * (width / stripes);
    const mat = i % 2 === 0 ? matGate : matAlt;
    group.add(mesh(
      new THREE.BoxGeometry(width / stripes * 0.6, bar * 1.04, barD * 1.04),
      mat, x, midY, 0,
    ));
  }

  // LED light dots on the underside of the divider bar and top bar
  const dotGeo = new THREE.SphereGeometry(bar * 0.24, 6, 4);
  const ldCount = 5;
  for (let d = 0; d < ldCount; d++) {
    const dx = -width / 2 + (d + 0.5) * (width / ldCount);
    group.add(mesh(dotGeo, matLight, dx, midY - bar * 0.62, -barD * 0.5));
    group.add(mesh(dotGeo, matLight, dx, topY - bar * 0.62, -barD * 0.5));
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

  const legR    = range(rng, 0.065, 0.085);
  const barR    = legR * 0.95;
  const legW    = barHeight;
  const halfW   = width / 2;

  const matPipe  = MAT.gate;
  const matBand  = MAT.gateAlt;
  const matRefl  = new THREE.MeshLambertMaterial({ color: 0xffffcc, emissive: 0xffff88, emissiveIntensity: 0.6 });
  const matFoot  = MAT.metalDark;

  // Two vertical uprights — chunky with reinforcing ribs and ground flanges
  for (const xs of [-1, 1]) {
    // Main upright pipe
    group.add(mesh(
      new THREE.CylinderGeometry(legR, legR * 1.25, legW, 12),
      matPipe, xs * halfW, legW / 2, 0,
    ));

    // Three reinforcing rib collars along the leg height
    const ribGeo = new THREE.CylinderGeometry(legR * 1.7, legR * 1.7, legR * 0.85, 12);
    for (let rb = 0; rb < 3; rb++) {
      group.add(mesh(ribGeo, matFoot, xs * halfW, legW * (0.2 + rb * 0.28), 0));
    }

    // Warning stripe band near top of leg
    group.add(mesh(
      new THREE.CylinderGeometry(legR * 1.65, legR * 1.65, legW * 0.14, 12),
      matBand, xs * halfW, legW * 0.72, 0,
    ));

    // Large foot plate that sits ON the ground (no floating)
    group.add(mesh(
      new THREE.CylinderGeometry(legR * 5, legR * 5.5, legR * 1.0, 12),
      matFoot, xs * halfW, legR * 0.5, 0,
    ));
    // Foot anchor bolt pattern
    const fbGeo = new THREE.CylinderGeometry(legR * 0.35, legR * 0.35, legR * 0.7, 6);
    for (let b = 0; b < 4; b++) {
      const ba = b * Math.PI / 2 + Math.PI / 4;
      group.add(mesh(fbGeo, matFoot,
        xs * halfW + Math.cos(ba) * legR * 3.5,
        legR * 0.85,
        Math.sin(ba) * legR * 3.5,
      ));
    }

    // Gusset plate connecting leg to bar
    const gussetGeo = new THREE.BoxGeometry(legR * 2.5, legR * 2, legR * 4);
    group.add(mesh(gussetGeo, matFoot, xs * halfW, barHeight - legR, 0));
  }

  // Horizontal bar spanning the top of both legs — wider/thicker than before
  const barSpan = width + legR * 5;
  const bar = mesh(
    new THREE.CylinderGeometry(barR * 1.1, barR * 1.1, barSpan, 12),
    matPipe, 0, barHeight, 0,
  );
  bar.rotation.z = Math.PI / 2;
  group.add(bar);

  // Candy-cane hazard stripes on the bar (alternating orange/white bands)
  const stripeCount = 5;
  const stripeW = barSpan * 0.1;
  for (let si = 0; si < stripeCount; si++) {
    const ox = -barSpan * 0.38 + si * barSpan * 0.19;
    const sm = mesh(
      new THREE.CylinderGeometry(barR * 1.22, barR * 1.22, stripeW, 12),
      si % 2 === 0 ? matBand : matPipe, ox, barHeight, 0,
    );
    sm.rotation.z = Math.PI / 2;
    group.add(sm);
  }

  // Large emissive end caps on bar — high visibility
  for (const xs of [-1, 1]) {
    group.add(mesh(
      new THREE.SphereGeometry(barR * 1.55, 10, 8),
      matRefl, xs * barSpan / 2, barHeight, 0,
    ));
    // LED ring just inside the end cap
    const ledRingGeo = new THREE.TorusGeometry(barR * 1.1, barR * 0.25, 5, 10);
    const ledRing = mesh(ledRingGeo, matRefl, xs * barSpan / 2 - xs * barR * 1.8, barHeight, 0);
    ledRing.rotation.y = Math.PI / 2;
    group.add(ledRing);
  }

  // Bolt flange rings where bar meets uprights
  const boltRingGeo = new THREE.TorusGeometry(legR * 2.1, legR * 0.45, 6, 12);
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

// --- 20. slalom flag (single pole + cloth-plane rectangular banner) ----------------

// Alternates gate (orange) / gateAlt (white) colour so adjacent flags in a
// course read OGOG… when placed with incrementing seeds.
// Banner is a CLOTH PLANE with subtle ripple geometry — NOT a box, NOT a cone.
export function createSlalomFlag(seed = 1, { height = 3 } = {}) {
  const rng = makeRng(seed);
  const group = new THREE.Group();

  const poleR = 0.032;

  // Pole — carbon fibre-ish dark, with segmented joint rings
  group.add(mesh(
    new THREE.CylinderGeometry(poleR * 0.7, poleR * 1.05, height, 12),
    MAT.metalDark, 0, height / 2, 0,
  ));

  // Joint rings along pole (three sections visible)
  const jRingGeo = new THREE.CylinderGeometry(poleR * 2.0, poleR * 2.0, poleR * 0.6, 12);
  for (let j = 0; j < 2; j++) {
    group.add(mesh(jRingGeo, MAT.metalDark, 0, height * (0.3 + j * 0.3), 0));
  }

  // Reflective tape rings — alternating white/accent
  const tapeGeo = new THREE.CylinderGeometry(poleR * 2.2, poleR * 2.2, height * 0.04, 12);
  const matTapeW = new THREE.MeshLambertMaterial({ color: 0xeeeeee, emissive: 0xffffff, emissiveIntensity: 0.2 });
  const matTapeC = (seed % 2 === 0) ? MAT.gate : MAT.gateAlt;
  for (let t = 0; t < 4; t++) {
    group.add(mesh(tapeGeo, t % 2 === 0 ? matTapeW : matTapeC, 0, height * (0.15 + t * 0.17), 0));
  }

  // Ground anchor foot disc + sandbag weight block
  group.add(mesh(
    new THREE.CylinderGeometry(poleR * 6, poleR * 7, poleR * 2.2, 12),
    MAT.metalDark, 0, poleR * 1.1, 0,
  ));
  const sandbagMat = new THREE.MeshLambertMaterial({ color: 0x9e8e6a });
  group.add(mesh(
    new THREE.BoxGeometry(poleR * 12, poleR * 5, poleR * 16),
    sandbagMat, 0, poleR * 2.5, poleR * 5,
  ));
  // Sandbag tie string detail
  group.add(mesh(
    new THREE.BoxGeometry(poleR * 12.5, poleR * 1.2, poleR * 1.2),
    MAT.metalDark, 0, poleR * 4.5, poleR * 5,
  ));

  // Colour pick — alternating per seed
  const bannerColor = (seed % 2 === 0) ? 0xff6a00 : 0xffffff;
  const accentColor = (seed % 2 === 0) ? 0xffffff : 0xff6a00;
  const bannerMat = new THREE.MeshLambertMaterial({ color: bannerColor, side: THREE.DoubleSide });
  const accentMat = new THREE.MeshLambertMaterial({ color: accentColor, side: THREE.DoubleSide });

  // Short horizontal arm at pole tip
  const armLen = 0.26;
  const armY = height - 0.06;
  const arm = mesh(new THREE.CylinderGeometry(0.014, 0.014, armLen, 8), MAT.metalDark,
    armLen / 2, armY, 0);
  arm.rotation.z = Math.PI / 2;
  group.add(arm);

  // Snap clip
  group.add(mesh(
    new THREE.SphereGeometry(0.02, 7, 5),
    MAT.metalDark, 0, armY, 0,
  ));

  // CLOTH PLANE banner with fabric ripple vertices
  const bannerW = range(rng, height * 0.24, height * 0.30);
  const bannerH = bannerW * 0.58;
  const bx = armLen * 0.5 + bannerW * 0.5;
  const by = armY - bannerH / 2;

  const segsW = 8, segsH = 5;
  const bGeo = new THREE.PlaneGeometry(bannerW, bannerH, segsW, segsH);
  const bPos = bGeo.attributes.position;
  for (let vi = 0; vi < bPos.count; vi++) {
    const u = (bPos.getX(vi) + bannerW / 2) / bannerW; // 0 at hoist, 1 at fly
    const v = (bPos.getY(vi) + bannerH / 2) / bannerH;
    // Anchor at hoist (u≈0), billow increases toward fly edge
    const ripple = Math.sin(u * Math.PI * 2.2 + 0.5) * 0.022 * bannerW * u;
    const vertWave = Math.sin(v * Math.PI) * 0.012 * bannerH * u;
    bPos.setZ(vi, ripple + vertWave);
  }
  bGeo.computeVertexNormals();

  const banner = new THREE.Mesh(bGeo, bannerMat);
  banner.position.set(bx, by, 0);
  group.add(banner);

  // Contrasting accent stripe across upper portion of banner face
  const stripeH = bannerH * 0.22;
  const sGeo = new THREE.PlaneGeometry(bannerW * 0.9, stripeH, 4, 2);
  const sPos = sGeo.attributes.position;
  for (let vi = 0; vi < sPos.count; vi++) {
    const u = (sPos.getX(vi) + bannerW * 0.45) / (bannerW * 0.9);
    sPos.setZ(vi, Math.sin(u * Math.PI * 2.2 + 0.5) * 0.022 * bannerW * u + 0.006);
  }
  sGeo.computeVertexNormals();
  const stripe = new THREE.Mesh(sGeo, accentMat);
  stripe.position.set(bx, by + bannerH * 0.35, 0);
  group.add(stripe);

  // Bottom hem roll (cylindrical rod sewn into flag hem — keeps flag taut)
  const hemGeo = new THREE.CylinderGeometry(0.009, 0.009, bannerW, 8);
  const hemRod = mesh(hemGeo, MAT.metalDark, bx, by - bannerH / 2, 0);
  hemRod.rotation.z = Math.PI / 2;
  group.add(hemRod);

  // Guy-line eyelet rings at top corners of banner
  const eyeGeo = new THREE.TorusGeometry(0.009, 0.004, 4, 8);
  for (const ex of [-1, 1]) {
    const eye = mesh(eyeGeo, MAT.metalDark, bx + ex * bannerW * 0.44, by + bannerH * 0.46, 0);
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
// Legs and crown are solid. Fabric is passable.
export function createStartFinishArch(seed = 1, { span = 6, height = 4 } = {}) {
  const rng = makeRng(seed);
  const group = new THREE.Group();
  const colliders = [];

  const legR = height * 0.088;
  const legX = span / 2 - legR;

  const legColor = rng() < 0.6 ? 0xff6a00 : 0xe6007e;
  const matLeg    = new THREE.MeshLambertMaterial({ color: legColor });
  const matBand   = new THREE.MeshLambertMaterial({ color: 0xffffff });
  const matBanner = new THREE.MeshLambertMaterial({ color: 0xffd700, side: THREE.DoubleSide });
  const matDark   = new THREE.MeshLambertMaterial({ color: 0x333333 });
  const matLight  = new THREE.MeshLambertMaterial({ color: 0xffffcc, emissive: 0xffff00, emissiveIntensity: 0.9 });

  // Inflatable legs — plump segmented tubes with visible weld seam rings
  const bands = 6;
  const bandH = height / bands;
  for (const xs of [-1, 1]) {
    for (let b = 0; b < bands; b++) {
      const mat = b % 2 === 0 ? matLeg : matBand;
      // Slightly bulging mid-section on each band (inflatable look)
      const bulge = b % 2 === 0 ? legR * 1.06 : legR;
      group.add(mesh(
        new THREE.CylinderGeometry(bulge, legR, bandH, 16),
        mat, xs * legX, bandH * b + bandH / 2, 0,
      ));
      // Weld seam ring at each junction
      if (b < bands - 1) {
        const seamY = bandH * (b + 1);
        const seam = mesh(
          new THREE.TorusGeometry(legR * 1.04, legR * 0.09, 6, 16),
          matDark, xs * legX, seamY, 0,
        );
        seam.rotation.x = Math.PI / 2;
        group.add(seam);
      }
    }

    // Heavy ground base disc + anchor chain eyes
    group.add(mesh(
      new THREE.CylinderGeometry(legR * 1.6, legR * 1.8, legR * 0.8, 16),
      matDark, xs * legX, legR * 0.4, 0,
    ));
    // Ground anchor bolts (3 bolts in triangular pattern)
    const anchorGeo = new THREE.CylinderGeometry(legR * 0.3, legR * 0.3, legR * 0.8, 6);
    for (let ab = 0; ab < 3; ab++) {
      const aa = ab * Math.PI * 2 / 3;
      group.add(mesh(anchorGeo, matDark,
        xs * legX + Math.cos(aa) * legR * 1.3,
        legR * 0.4,
        Math.sin(aa) * legR * 1.3,
      ));
    }

    // Top tie-off nub and lanyard ring
    group.add(mesh(
      new THREE.SphereGeometry(legR * 0.52, 10, 7),
      matDark, xs * legX, height, 0,
    ));
    const lanyardGeo = new THREE.TorusGeometry(legR * 0.38, legR * 0.1, 4, 8);
    const lanyard = mesh(lanyardGeo, matDark, xs * legX, height + legR * 0.4, 0);
    lanyard.rotation.x = Math.PI / 2;
    group.add(lanyard);

    // Leg collider
    colliders.push({
      type: 'capsule',
      a: threeToPhys(xs * legX, legR, 0),
      b: threeToPhys(xs * legX, height, 0),
      radius: legR,
    });
  }

  // Semicircular arch crown — half torus, plump and dramatic
  const archR = legX;
  const tubeR = legR * 1.05;
  const archGeo = new THREE.TorusGeometry(archR, tubeR, 14, 32, Math.PI);
  const archMesh = new THREE.Mesh(archGeo, matLeg);
  // Follow the upper half of the opening with short chords.
  const at = i => threeToPhys(archR * Math.cos(Math.PI * i / 20),
    height + archR * Math.sin(Math.PI * i / 20), 0);
  for (let i = 0; i < 20; i++) {
    colliders.push({ type: 'capsule', a: at(i), b: at(i + 1), radius: tubeR });
  }
  archMesh.position.set(0, height, 0);
  archMesh.castShadow = true;
  group.add(archMesh);

  // Weld seam segments on arch
  const archSeamGeo = new THREE.TorusGeometry(archR, tubeR * 1.05, 6, 8, Math.PI * 0.1);
  for (let s = 0; s < 6; s++) {
    const sm = new THREE.Mesh(archSeamGeo, matDark);
    sm.rotation.z = (s + 0.2) * Math.PI / 6;
    sm.position.set(0, height, 0);
    group.add(sm);
  }

  // Sponsor logo strip on arch crown top (bright arc)
  const logoStrip = new THREE.TorusGeometry(archR * 1.0, tubeR * 0.35, 6, 16, Math.PI * 0.32);
  const logo = new THREE.Mesh(logoStrip, matBand);
  logo.rotation.z = Math.PI * 0.34;
  logo.position.set(0, height, 0);
  group.add(logo);

  // Dense LED strip along arch underside (12 LEDs)
  const ledGeo = new THREE.SphereGeometry(tubeR * 0.32, 6, 4);
  const ledCount = 12;
  for (let l = 0; l < ledCount; l++) {
    const angle = Math.PI * (l + 0.5) / ledCount;
    const lx = Math.cos(angle) * archR;
    const ly = Math.sin(angle) * archR;
    group.add(mesh(ledGeo, matLight, -lx, height + ly, -tubeR * 0.6));
  }

  // Fabric banner — cloth PLANE with ripple, spans full opening
  // NOT just a flat box — subdivided plane with vertex displacement
  const bannerH = height * 0.20;
  const bannerW = span - legR * 2.5;
  const bGeoSegsW = 10, bGeoSegsH = 4;
  const bannerGeo = new THREE.PlaneGeometry(bannerW, bannerH, bGeoSegsW, bGeoSegsH);
  const bPos = bannerGeo.attributes.position;
  for (let vi = 0; vi < bPos.count; vi++) {
    const u = (bPos.getX(vi) + bannerW / 2) / bannerW;
    const v = (bPos.getY(vi) + bannerH / 2) / bannerH;
    const bulge = Math.sin(u * Math.PI) * 0.035 * bannerH;
    const ripple = Math.sin(u * Math.PI * 3.5) * 0.012 * bannerH;
    const sag = (1 - Math.sin(v * Math.PI)) * 0.02 * bannerH;
    bPos.setZ(vi, bulge + ripple + sag);
  }
  bannerGeo.computeVertexNormals();
  const bannerMesh = new THREE.Mesh(bannerGeo, matBanner);
  bannerMesh.position.set(0, height - bannerH / 2 - tubeR * 0.55, 0);
  group.add(bannerMesh);

  // Text bar sub-strip on banner (contrasting darker band at bottom of banner)
  const subStripGeo = new THREE.PlaneGeometry(bannerW, bannerH * 0.24, 6, 1);
  const subStrip = new THREE.Mesh(subStripGeo, matDark);
  subStrip.position.set(0, height - bannerH - tubeR * 0.55 + bannerH * 0.12, 0.01);
  group.add(subStrip);

  // Banner top hem rod (keeps banner taut — reads as a rigid top rail)
  const hemGeo = new THREE.CylinderGeometry(tubeR * 0.15, tubeR * 0.15, bannerW, 10);
  const hem = mesh(hemGeo, matDark, 0, height - tubeR * 0.55, 0);
  hem.rotation.z = Math.PI / 2;
  group.add(hem);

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

  const legR = 0.065;
  const legSpread = height * 0.30;
  const lean = range(rng, 0.06, 0.12);
  const cx = gap / 2;
  const barR = 0.048;

  const matLeg  = MAT.gate;
  const matBar  = MAT.gateAlt;
  const matFoot = MAT.metalDark;
  const matLight = new THREE.MeshLambertMaterial({ color: 0xffffcc, emissive: 0xffff44, emissiveIntensity: 0.9 });

  const addPylon = (xs) => {
    const apexX = xs * (cx - lean * height);
    const apexY = height;

    // Front leg
    const fx = xs * cx, fz = -legSpread;
    const fl = Math.sqrt((apexX - fx) ** 2 + apexY ** 2 + (0 - fz) ** 2);
    const front = mesh(
      new THREE.CylinderGeometry(legR * 0.85, legR * 1.1, fl, 10),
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
      new THREE.CylinderGeometry(legR * 0.85, legR * 1.1, bl, 10),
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

    // Foot base plates at each leg ground point (large — connects firmly to ground)
    for (const [fbx, fbz] of [[fx, fz], [bx, bz]]) {
      group.add(mesh(
        new THREE.CylinderGeometry(legR * 4.5, legR * 5, legR * 0.9, 10),
        matFoot, fbx, legR * 0.45, fbz,
      ));
      // Three anchor bolts on each foot
      const abGeo = new THREE.CylinderGeometry(legR * 0.32, legR * 0.32, legR * 0.55, 6);
      for (let ab = 0; ab < 3; ab++) {
        const aa = ab * Math.PI * 2 / 3;
        group.add(mesh(abGeo, matFoot,
          fbx + Math.cos(aa) * legR * 3.2,
          legR * 0.55,
          fbz + Math.sin(aa) * legR * 3.2,
        ));
      }
    }

    // Reinforcing collar stripes at 1/3 and 2/3 of each leg
    const midFront = new THREE.Vector3((apexX + fx) / 2, apexY / 2, (0 + fz) / 2);
    const midBack  = new THREE.Vector3((apexX + bx) / 2, apexY / 2, (0 + bz) / 2);
    const collarGeo = new THREE.CylinderGeometry(legR * 1.8, legR * 1.8, legR * 1.6, 10);
    for (const mpos of [midFront, midBack]) {
      const col = mesh(collarGeo,
        new THREE.MeshLambertMaterial({ color: 0xffffff }),
        mpos.x, mpos.y, mpos.z,
      );
      group.add(col);
    }

    // Diagonal cross-brace between front and back legs (X-brace for rigidity)
    const braceLen = Math.sqrt((fz - bz) ** 2) * 0.6;
    const brace1 = mesh(
      new THREE.CylinderGeometry(legR * 0.45, legR * 0.45, braceLen, 8),
      matFoot, xs * cx, height * 0.3, 0,
    );
    brace1.rotation.x = Math.PI / 4;
    group.add(brace1);
    const brace2 = mesh(
      new THREE.CylinderGeometry(legR * 0.45, legR * 0.45, braceLen, 8),
      matFoot, xs * cx, height * 0.3, 0,
    );
    brace2.rotation.x = -Math.PI / 4;
    group.add(brace2);

    // Apex beacon light — chunky emissive orb
    group.add(mesh(
      new THREE.SphereGeometry(legR * 2.5, 8, 6),
      matLight, apexX, apexY, 0,
    ));
    // Beacon ring
    const beaconRingGeo = new THREE.TorusGeometry(legR * 2.0, legR * 0.4, 5, 10);
    const beaconRing = mesh(beaconRingGeo, matFoot, apexX, apexY, 0);
    beaconRing.rotation.x = Math.PI / 2;
    group.add(beaconRing);

    return apexX;
  };

  const apexL = addPylon(-1);
  const apexR = addPylon(1);

  // Top bar connecting apexes — prominent with alternating bands
  const barLen = apexR - apexL;
  const topBar = mesh(
    new THREE.CylinderGeometry(barR * 1.1, barR * 1.1, barLen, 10),
    matBar, (apexL + apexR) / 2, height, 0,
  );
  topBar.rotation.z = Math.PI / 2;
  group.add(topBar);

  // Accent stripe bands on the top bar
  const barBandGeo = new THREE.CylinderGeometry(barR * 1.5, barR * 1.5, barLen * 0.14, 10);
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
// Banner is a CLOTH PLANE with fabric ripple — not a flat box.
export function createCheckpointBanner(seed = 1, { width = 2, height = 3 } = {}) {
  const rng = makeRng(seed);
  const group = new THREE.Group();
  const colliders = [];

  // Colour palette: vivid race colours cycling by seed.
  const COLOURS = [0xff6a00, 0xe6007e, 0x00c3ff, 0x39d353, 0xffd600, 0xaa00ff];
  const bannerCol = COLOURS[seed % COLOURS.length];
  const accentCol = COLOURS[(seed + 2) % COLOURS.length];
  const bannerMat = new THREE.MeshLambertMaterial({ color: bannerCol, side: THREE.DoubleSide });
  const accentMat = new THREE.MeshLambertMaterial({ color: accentCol, side: THREE.DoubleSide });
  const matDark   = MAT.metalDark;

  const poleR = 0.055;
  const poleH = height + 0.2;
  // Collider footprint is pinned to the original dev values so the visual
  // detail pass does NOT shift physics (the Rust collider system keys off
  // these). Decoupled from the slightly thicker/taller visual pole above.
  const colPoleR = 0.05;
  const colPoleH = height + 0.15;
  const colBarY = height + 0.1;

  // Upright poles — structural tube with visible stiffening ribs
  for (const xs of [-1, 1]) {
    const lean = range(rng, -0.018, 0.018);
    const pole = mesh(
      new THREE.CylinderGeometry(poleR * 0.85, poleR * 1.05, poleH, 12),
      matDark, xs * width / 2, poleH / 2, 0,
    );
    pole.rotation.z = lean * xs;
    group.add(pole);

    // Stiffening rings along the pole (3 collars)
    const stiffGeo = new THREE.CylinderGeometry(poleR * 1.75, poleR * 1.75, poleR * 0.7, 12);
    for (let sr = 0; sr < 3; sr++) {
      group.add(mesh(stiffGeo, matDark, xs * width / 2, poleH * (0.22 + sr * 0.25), 0));
    }

    // Ground flange — wide disc that sits flush with ground
    group.add(mesh(
      new THREE.CylinderGeometry(poleR * 4.5, poleR * 5, poleR * 1.1, 12),
      matDark, xs * width / 2, poleR * 0.55, 0,
    ));

    // Anchor bolt heads (4 bolts around the flange)
    const boltGeo = new THREE.CylinderGeometry(poleR * 0.42, poleR * 0.42, poleR * 0.7, 6);
    for (let b = 0; b < 4; b++) {
      const ba = b * Math.PI / 2 + Math.PI / 4;
      const bx = xs * width / 2 + Math.cos(ba) * poleR * 3.3;
      const bz = Math.sin(ba) * poleR * 3.3;
      group.add(mesh(boltGeo, matDark, bx, poleR * 0.85, bz));
    }

    // Banner grip bracket at top — L-bracket clamp
    group.add(mesh(
      new THREE.BoxGeometry(poleR * 4, poleR * 2.8, poleR * 2.2),
      matDark, xs * width / 2, height * 0.93, -poleR * 1.1,
    ));

    colliders.push({
      type: 'capsule',
      a: threeToPhys(xs * width / 2, 0, 0),
      b: threeToPhys(xs * width / 2, colPoleH, 0),
      radius: colPoleR,
    });
  }

  // Top cross-bar — heavy rectangular section
  group.add(mesh(
    new THREE.BoxGeometry(width + poleR * 2.5, poleR * 2.0, poleR * 2.0),
    matDark, 0, height + 0.12, 0,
  ));
  // Bar end caps — square block stops
  for (const xs of [-1, 1]) {
    group.add(mesh(
      new THREE.BoxGeometry(poleR * 2.2, poleR * 2.8, poleR * 2.8),
      matDark, xs * (width / 2 + poleR * 1.1), height + 0.12, 0,
    ));
  }
  colliders.push({
    type: 'box',
    center: threeToPhys(0, colBarY, 0),
    half: [width / 2 + colPoleR, colPoleR * 0.8, colPoleR * 0.8],
    yaw: 0,
  });

  // FABRIC banner — cloth plane with gentle ripple and sag
  // NOT a flat box. Subdivided PlaneGeometry with vertex displacement.
  const panelW = width - poleR * 1.8;
  const panelH = height;
  const pSegsW = 8, pSegsH = 6;
  const panelGeo = new THREE.PlaneGeometry(panelW, panelH, pSegsW, pSegsH);
  const pPos = panelGeo.attributes.position;
  for (let vi = 0; vi < pPos.count; vi++) {
    const u = (pPos.getX(vi) + panelW / 2) / panelW;
    const v = (pPos.getY(vi) + panelH / 2) / panelH;
    // Billow — more pronounced in the middle
    const billow = Math.sin(u * Math.PI) * Math.sin(v * Math.PI) * 0.04 * panelH;
    // Horizontal ripple (fabric stretched across a frame sags slightly)
    const hRipple = Math.sin(u * Math.PI * 4.5) * 0.008 * panelH;
    // Vertical drape sag (top taut, bottom hangs slightly forward)
    const vSag = (1 - v) * (1 - v) * 0.025 * panelH;
    pPos.setZ(vi, billow + hRipple + vSag);
  }
  panelGeo.computeVertexNormals();

  const bannerMesh = new THREE.Mesh(panelGeo, bannerMat);
  bannerMesh.position.set(0, height / 2, 0);
  group.add(bannerMesh);

  // Horizontal fold seam stripes (accent colour bands across flag — sewn panels)
  const seamH = height * 0.065;
  for (let s = 0; s < 3; s++) {
    const sy = height * (0.2 + s * 0.28);
    const seamGeo = new THREE.PlaneGeometry(panelW, seamH, 6, 1);
    const sSP = seamGeo.attributes.position;
    for (let vi = 0; vi < sSP.count; vi++) {
      const u = (sSP.getX(vi) + panelW / 2) / panelW;
      sSP.setZ(vi, Math.sin(u * Math.PI) * Math.sin((sy / panelH) * Math.PI) * 0.04 * panelH + 0.008);
    }
    seamGeo.computeVertexNormals();
    const seam = new THREE.Mesh(seamGeo, accentMat);
    seam.position.set(0, sy, 0);
    group.add(seam);
  }

  // Number block: contrasting accent rectangle in lower third (number "frame")
  const blockH = height * 0.30;
  const blockW = width * 0.48;
  const numGeo = new THREE.PlaneGeometry(blockW, blockH, 4, 3);
  const nPos = numGeo.attributes.position;
  const nY = blockH / 2 + height * 0.1;
  for (let vi = 0; vi < nPos.count; vi++) {
    const u = (nPos.getX(vi) + blockW / 2) / blockW;
    const v = (nPos.getY(vi) + blockH / 2) / blockH;
    const globalV = (nY - blockH / 2 + nPos.getY(vi) + blockH / 2) / panelH;
    nPos.setZ(vi, Math.sin(u * Math.PI) * Math.sin(globalV * Math.PI) * 0.04 * panelH + 0.012);
  }
  numGeo.computeVertexNormals();
  const numBlock = new THREE.Mesh(numGeo, accentMat);
  numBlock.position.set(0, nY, 0);
  group.add(numBlock);

  // Border edge rail on accent block (thin dark outline box)
  const railT = poleR * 0.65;
  group.add(mesh(
    new THREE.BoxGeometry(blockW + railT, railT * 1.2, 0.015),
    matDark, 0, nY + blockH / 2, 0.014,
  ));
  group.add(mesh(
    new THREE.BoxGeometry(blockW + railT, railT * 1.2, 0.015),
    matDark, 0, nY - blockH / 2, 0.014,
  ));
  group.add(mesh(
    new THREE.BoxGeometry(railT * 1.2, blockH + railT, 0.015),
    matDark, -blockW / 2 - railT * 0.5, nY, 0.014,
  ));
  group.add(mesh(
    new THREE.BoxGeometry(railT * 1.2, blockH + railT, 0.015),
    matDark, blockW / 2 + railT * 0.5, nY, 0.014,
  ));

  // Top accent bar (bright strip along top of banner)
  group.add(mesh(
    new THREE.BoxGeometry(panelW, height * 0.085, 0.02),
    accentMat, 0, height - height * 0.0425, 0.01,
  ));

  // Banner top hem rod (rod through sewn sleeve at top of banner)
  const hemRodGeo = new THREE.CylinderGeometry(poleR * 0.4, poleR * 0.4, panelW, 8);
  const hemRod = mesh(hemRodGeo, matDark, 0, height, 0);
  hemRod.rotation.z = Math.PI / 2;
  group.add(hemRod);

  return { group, colliders };
}
