// Dressing world assets.

import * as THREE from 'three';
import { makeRng, range, threeToPhys, mesh, MAT } from './_kit.js';

// --- 34. barrels (cluster of stacked steel oil drums, rust + blue mix) --------

// Standard 200-litre drum: ~0.57 m diameter, ~0.88 m tall. Drums scatter in a
// loose cluster with occasional second-tier stacking. One vertical capsule per
// drum so every solid barrel deflects; stacked pair shares one taller capsule.
export function createBarrels(seed = 1, { count = 5 } = {}) {
  const rng = makeRng(seed);
  const group = new THREE.Group();
  const colliders = [];

  const DR = 0.285; // drum radius (half of 0.57 m diameter)
  const DH = 0.88;  // drum height

  // Two-tone palette: rusty red and steel blue, alternating with slight variation.
  const COLORS = [0x8b3a2a, 0x9c4030, 0x7a3320, 0x2f5f8a, 0x3a6f9e, 0x264f72];

  // Lid ring: a slightly wider, thin disc caps each drum end.
  const lidGeo = new THREE.CylinderGeometry(DR + 0.02, DR + 0.02, 0.04, 16);
  const bandGeo = new THREE.CylinderGeometry(DR + 0.015, DR + 0.015, 0.06, 16);

  let placed = 0;
  const maxAttempts = count * 12;
  const centers = []; // [x, z] of ground-floor drums for stacking check

  for (let attempt = 0; attempt < maxAttempts && placed < count; attempt++) {
    const spread = Math.max(1.5, count * 0.55);
    const x = range(rng, -spread, spread);
    const z = range(rng, -spread * 0.7, spread * 0.7);

    // Avoid severe overlaps on the ground floor.
    const tooClose = centers.some(([cx, cz]) => Math.hypot(x - cx, z - cz) < DR * 1.85);
    if (tooClose && centers.length > 0) continue;

    // Decide whether to stack on an existing drum (40 % chance if neighbours nearby).
    const nearIdx = centers.findIndex(([cx, cz]) => Math.hypot(x - cx, z - cz) < DR * 2.2);
    const stacked = nearIdx !== -1 && rng() < 0.4;
    const groundY = stacked ? DH : 0; // base of this drum in three.js y

    const color = COLORS[Math.floor(rng() * COLORS.length)];
    const matBody = new THREE.MeshLambertMaterial({ color });
    const matLid  = new THREE.MeshLambertMaterial({ color: 0x5a5a5a });

    // Body.
    const barrel = mesh(new THREE.CylinderGeometry(DR, DR, DH, 16), matBody, x, groundY + DH / 2, z);
    barrel.rotation.y = rng() * Math.PI * 2;
    group.add(barrel);

    // Lid rings (top & bottom).
    group.add(mesh(lidGeo,  matLid, x, groundY + DH - 0.02, z));
    group.add(mesh(lidGeo,  matLid, x, groundY + 0.02,      z));
    // Reinforcing band around mid-body.
    group.add(mesh(bandGeo, matLid, x, groundY + DH / 2,    z));

    // Capsule from bottom centre to top centre of drum.
    colliders.push({
      type: 'capsule',
      a: threeToPhys(x, groundY + DR * 0.15, z),
      b: threeToPhys(x, groundY + DH - DR * 0.15, z),
      radius: DR,
    });

    if (!stacked) centers.push([x, z]);
    placed++;
  }

  return { group, colliders };
}

// --- 35. pallets (stack of wooden shipping pallets) ----------------------------

// EUR pallet: 1.2 m wide × 1.0 m deep × 0.145 m tall.  The stack leans a
// little on the seed so it reads as hand-placed, not CNC-dropped.
export function createPallets(seed = 1, { count = 4 } = {}) {
  const rng = makeRng(seed);
  const group = new THREE.Group();

  const PW = 1.2;  // pallet width  (local x)
  const PD = 1.0;  // pallet depth  (local z)
  const PH = 0.145; // single pallet height
  const BOARD_T = 0.022; // top/bottom deck board thickness
  const RUN_H = PH - 2 * BOARD_T; // runner block height between decks

  // Shared materials.
  const matDeck = MAT.wood;
  const matRun  = MAT.bark;

  const stackH = count * PH;

  for (let i = 0; i < count; i++) {
    const yBase = i * PH;
    // Slight per-pallet random offset for a hand-stacked feel.
    const dx = range(rng, -0.02, 0.02);
    const dz = range(rng, -0.02, 0.02);

    // Top deck: three boards across the width.
    for (const bz of [-PD * 0.35, 0, PD * 0.35]) {
      group.add(mesh(
        new THREE.BoxGeometry(PW, BOARD_T, PD * 0.22),
        matDeck, dx, yBase + PH - BOARD_T / 2, dz + bz,
      ));
    }

    // Bottom deck: two outer boards flush with pallet edges.
    for (const bz of [-PD * 0.46, PD * 0.46]) {
      group.add(mesh(
        new THREE.BoxGeometry(PW, BOARD_T, PD * 0.12),
        matDeck, dx, yBase + BOARD_T / 2, dz + bz,
      ));
    }

    // Three runner blocks connecting top and bottom decks.
    for (const bx of [-PW * 0.36, 0, PW * 0.36]) {
      group.add(mesh(
        new THREE.BoxGeometry(PW * 0.2, RUN_H, PD),
        matRun, dx + bx, yBase + BOARD_T + RUN_H / 2, dz,
      ));
    }
  }

  // Single tight box collider over the whole stack.
  return {
    group,
    colliders: [
      { type: 'box', center: threeToPhys(0, stackH / 2, 0), half: [PW / 2, PD / 2, stackH / 2], yaw: 0 },
    ],
  };
}

// --- 36. dumpster (industrial steel, sloped lid) --------------------------------

// Typical 4-yard skip: 1.8 m wide × 1.0 m deep × 1.2 m body + sloped lid.
// Single box collider covers the solid shell — open top is intentionally left
// non-colliding so a drone can dive in.
export function createDumpster(seed = 1, _opts = {}) {
  const rng = makeRng(seed);
  const group = new THREE.Group();

  const w = 1.8, d = 1.0, bodyH = 1.2, lidH = 0.14;
  const wallT = 0.05;

  // Body colour — dark green or grey, both common on worksites
  const bodyMat = rng() < 0.5
    ? new THREE.MeshLambertMaterial({ color: 0x3b5e3b })   // skip green
    : MAT.metalDark;                                         // galvanised grey

  // Main box body (four walls + floor, open top)
  group.add(mesh(new THREE.BoxGeometry(w, bodyH, wallT), bodyMat, 0, bodyH / 2, -d / 2));       // front
  group.add(mesh(new THREE.BoxGeometry(w, bodyH, wallT), bodyMat, 0, bodyH / 2,  d / 2));       // back
  group.add(mesh(new THREE.BoxGeometry(wallT, bodyH, d), bodyMat, -w / 2, bodyH / 2, 0));       // left
  group.add(mesh(new THREE.BoxGeometry(wallT, bodyH, d), bodyMat,  w / 2, bodyH / 2, 0));       // right
  group.add(mesh(new THREE.BoxGeometry(w, wallT, d), bodyMat, 0, wallT / 2, 0));                // floor

  // Sloped lid — rotated box sitting proud of the back edge, tilted forward
  const lidGeo = new THREE.BoxGeometry(w - 0.04, lidH, d - 0.04);
  const lid = new THREE.Mesh(lidGeo, MAT.metal);
  lid.castShadow = true;
  lid.receiveShadow = true;
  lid.position.set(0, bodyH + lidH * 0.5, 0);
  lid.rotation.x = range(rng, 0.08, 0.18); // slight forward tilt, looks used
  group.add(lid);

  // Rubber wheel bumpers on each corner (visual only, non-colliding)
  for (const xs of [-1, 1]) {
    for (const zs of [-1, 1]) {
      group.add(mesh(
        new THREE.CylinderGeometry(0.06, 0.07, 0.18, 8),
        MAT.tire, xs * (w / 2 - 0.08), 0.09, zs * (d / 2 - 0.05),
      ));
    }
  }

  // Single box collider — full envelope including lid height
  const totalH = bodyH + lidH;
  const colliders = [
    { type: 'box', center: threeToPhys(0, totalH / 2, 0), half: [w / 2, d / 2, totalH / 2], yaw: 0 },
  ];

  return { group, colliders };
}

// --- 37. billboard (roadside ad panel on two posts) -------------------------

// Two square-section steel posts ~4 m tall carry a wide, flat ad face.
// Only the posts are collided — the face is thin panel dressing, not a wall.
// Real-world ref: ~6 m wide, ~3 m tall face starting 3 m off the ground.
export function createBillboard(seed = 1, { width = 6, height = 3 } = {}) {
  const rng = makeRng(seed);
  const group = new THREE.Group();
  const colliders = [];

  const postR = 0.12;
  const postH = range(rng, 3.6, 4.4);      // ground to underside of face
  const faceThick = 0.12;
  const faceY = postH + height / 2;        // face centre y (three.js)
  const postSpacing = width * 0.36;        // posts inset from edges

  // Posts: square section, slight random lean for character
  for (const sx of [-1, 1]) {
    const px = sx * postSpacing;
    const post = mesh(
      new THREE.CylinderGeometry(postR, postR * 1.15, postH, 6),
      MAT.metalDark, px, postH / 2, 0,
    );
    post.rotation.z = range(rng, -0.015, 0.015);
    group.add(post);
    colliders.push({
      type: 'capsule',
      a: threeToPhys(px, 0, 0),
      b: threeToPhys(px, postH, 0),
      radius: postR * 1.2,
    });
  }

  // Cross-brace between posts at mid-height
  const braceY = postH * 0.55;
  group.add(mesh(
    new THREE.BoxGeometry(postSpacing * 2, postR * 1.6, postR * 1.6),
    MAT.metalDark, 0, braceY, 0,
  ));

  // Ad face panel — bright colour picked from seed for variety
  const faceColors = [0xf5c518, 0xe8173a, 0x1a7fd4, 0xf58a18, 0xffffff];
  const faceCol = faceColors[Math.floor(rng() * faceColors.length)];
  const faceMat = new THREE.MeshLambertMaterial({ color: faceCol });
  group.add(mesh(
    new THREE.BoxGeometry(width, height, faceThick),
    faceMat, 0, faceY, 0,
  ));

  // Trim strip along top edge (metalDark cap rail)
  group.add(mesh(
    new THREE.BoxGeometry(width + 0.1, 0.08, faceThick + 0.08),
    MAT.metalDark, 0, faceY + height / 2, 0,
  ));

  return { group, colliders };
}

// --- 38. road sign (single-post directional) ------------------------------------

// Roadside pointer: steel tube post + painted sign panel with an arrow.
// Panel faces -z by default. Seed picks colour palette and a tiny random lean.
export function createRoadSign(seed = 1, { height = 2.5 } = {}) {
  const rng = makeRng(seed);
  const group = new THREE.Group();

  const postR = 0.04;
  const panW = 0.80, panH = 0.55, panD = 0.04;
  // Panel sits flush at the top of the post; mount arm ~3 cm below top.
  const panY = height - panH / 2 - 0.03;

  // Post — slightly tapered for visual crispness.
  group.add(mesh(new THREE.CylinderGeometry(postR * 0.85, postR, height, 8), MAT.metalDark, 0, height / 2, 0));

  // Sign panel colour: green highway, blue motorway, or white local.
  const palette = [0x2d6a2d, 0x1a4a8a, 0xd4ccbb];
  const panColor = new THREE.MeshLambertMaterial({ color: palette[seed % 3] });
  const panel = mesh(new THREE.BoxGeometry(panW, panH, panD), panColor, 0, panY, 0);
  // Tiny random lean so signs don't all look freshly planted.
  panel.rotation.z = range(rng, -0.04, 0.04);
  group.add(panel);

  // Border strip around panel face (white/light aluminium edge).
  const borderMat = new THREE.MeshLambertMaterial({ color: 0xd8d8d8 });
  group.add(mesh(new THREE.BoxGeometry(panW + 0.02, 0.04, panD + 0.01), borderMat, 0, panY + panH / 2, 0));
  group.add(mesh(new THREE.BoxGeometry(panW + 0.02, 0.04, panD + 0.01), borderMat, 0, panY - panH / 2, 0));
  group.add(mesh(new THREE.BoxGeometry(0.04, panH + 0.04, panD + 0.01), borderMat, -panW / 2, panY, 0));
  group.add(mesh(new THREE.BoxGeometry(0.04, panH + 0.04, panD + 0.01), borderMat, panW / 2, panY, 0));

  // Arrow chevron on panel face: two slim boxes forming a ">" pointing right.
  const arrowMat = new THREE.MeshLambertMaterial({ color: 0xffffff });
  const armL = panW * 0.28, armT = panH * 0.10;
  const az = -(panD / 2 + 0.01); // just proud of the front face
  const topArm = mesh(new THREE.BoxGeometry(armL, armT, 0.01), arrowMat, panW * 0.10, panY + panH * 0.16, az);
  topArm.rotation.z = -Math.PI / 4;
  const botArm = mesh(new THREE.BoxGeometry(armL, armT, 0.01), arrowMat, panW * 0.10, panY - panH * 0.16, az);
  botArm.rotation.z = Math.PI / 4;
  group.add(topArm, botArm);

  return {
    group,
    colliders: [
      // Post: thin capsule ground to top.
      { type: 'capsule', a: [0, 0, 0], b: [0, 0, height], radius: postR },
      // Panel: flat box. three (0, panY, 0) -> phys (0, 0, panY).
      { type: 'box', center: threeToPhys(0, panY, 0), half: [panW / 2, panD / 2, panH / 2], yaw: 0 },
    ],
  };
}

// --- 39. bush (low rounded shrub, brush-through dressing) --------------------

// 2-3 overlapping icosahedron blobs; no collider — drones fly through freely.
// Typical footprint 0.6-1.2 m, height 0.3-0.8 m.
export function createBush(seed = 1, _opts = {}) {
  const rng = makeRng(seed);
  const group = new THREE.Group();

  const blobCount = 2 + Math.floor(rng() * 2); // 2 or 3
  const baseR = range(rng, 0.25, 0.55);        // radius of the anchor blob
  const baseY = baseR * range(rng, 0.55, 0.72); // sit it at ground level

  // Anchor blob — always at origin, squashed to look ground-hugging
  const core = mesh(new THREE.IcosahedronGeometry(baseR, 1),
    rng() < 0.6 ? MAT.leaf : MAT.leafDark, 0, baseY, 0);
  core.scale.y = range(rng, 0.55, 0.75);
  group.add(core);

  // Satellite blobs overlapping the core
  for (let i = 1; i < blobCount; i++) {
    const r = baseR * range(rng, 0.55, 0.85);
    const d = (baseR + r) * range(rng, 0.35, 0.65); // guaranteed overlap
    const a = rng() * Math.PI * 2;
    const sat = mesh(new THREE.IcosahedronGeometry(r, 1),
      rng() < 0.5 ? MAT.leaf : MAT.leafDark,
      Math.cos(a) * d, r * range(rng, 0.5, 0.8), Math.sin(a) * d);
    sat.scale.y = range(rng, 0.55, 0.78);
    group.add(sat);
  }

  return { group, colliders: [] };
}

// --- 40. picnic table (wooden, benches attached) --------------------------------

// Real-world ref: standard park picnic table ~1.8 m long × 0.75 m wide,
// tabletop at 0.74 m, bench seats at 0.44 m. Legs splayed outward at ~25°.
export function createPicnicTable(seed = 1, _opts = {}) {
  const rng = makeRng(seed);
  const group = new THREE.Group();
  const colliders = [];

  const tableL = range(rng, 1.7, 1.9);   // length (local z axis)
  const tableW = 0.76;                    // width  (local x)
  const topH   = 0.74;                    // tabletop surface height
  const topT   = 0.05;                    // plank thickness
  const benchH = 0.44;                    // bench seat height
  const benchOff = 0.55;                  // bench offset from table centre-line

  const plankMat = MAT.wood;

  // Tabletop: three planks side-by-side
  const plankW = tableW / 3 - 0.01;
  for (let i = -1; i <= 1; i++) {
    group.add(mesh(
      new THREE.BoxGeometry(plankW, topT, tableL),
      plankMat, i * (plankW + 0.01), topH, 0,
    ));
  }

  // Two bench seats (one each side)
  const benchW = 0.28;
  for (const xs of [-1, 1]) {
    group.add(mesh(
      new THREE.BoxGeometry(benchW, topT, tableL),
      plankMat, xs * benchOff, benchH, 0,
    ));
  }

  // A-frame legs: 4 pairs of crossed diagonal posts
  const legR = 0.04;
  const legGeo = new THREE.CylinderGeometry(legR, legR, topH * 1.12, 7);
  const splay = 0.28; // horizontal spread at ground
  for (const zs of [-1, 1]) {
    const zp = zs * (tableL / 2 - 0.18);
    for (const xs of [-1, 1]) {
      const leg = mesh(legGeo, plankMat, xs * splay, topH * 0.56, zp);
      leg.rotation.z = xs * -0.28; // ~16° splay inward
      group.add(leg);
    }
    // Cross-brace at shin height
    group.add(mesh(
      new THREE.BoxGeometry(tableW * 0.9, topT * 0.8, legR * 2),
      plankMat, 0, benchH * 0.55, zp,
    ));
  }

  // Colliders: tabletop slab, two bench slabs
  const topCenter  = threeToPhys(0, topH + topT / 2, 0);
  colliders.push(
    { type: 'box', center: topCenter,                                half: [tableW / 2, tableL / 2, topT / 2], yaw: 0 },
    { type: 'box', center: threeToPhys(-benchOff, benchH + topT / 2, 0), half: [benchW / 2, tableL / 2, topT / 2], yaw: 0 },
    { type: 'box', center: threeToPhys( benchOff, benchH + topT / 2, 0), half: [benchW / 2, tableL / 2, topT / 2], yaw: 0 },
  );

  return { group, colliders };
}

// --- 41. traffic cones (course-marker scatter) -----------------------------------

// Standard orange road cones (~0.72 m tall, 0.36 m base) scattered in a
// roughly linear cluster around the origin — use as gate markers, slalom
// poles, or course boundaries. count controls how many are placed.
export function createTrafficCones(seed = 1, { count = 6 } = {}) {
  const rng = makeRng(seed);
  const group = new THREE.Group();
  const colliders = [];

  const coneH = 0.72;   // full height including base
  const baseH = 0.055;  // flat base slab thickness
  const baseR = 0.18;   // base half-width
  const bodyLo = 0.19;  // body bottom radius
  const bodyHi = 0.025; // body top radius
  const stripeY = coneH * 0.55; // white reflective band centre (three.js local)
  const stripeH = 0.07;

  const matOrange = new THREE.MeshLambertMaterial({ color: 0xff6a00 });
  const matStripe = new THREE.MeshLambertMaterial({ color: 0xffffff });
  const matBase  = new THREE.MeshLambertMaterial({ color: 0x222222 });

  for (let i = 0; i < count; i++) {
    // Spread cones along local x with light lateral/fore-aft jitter.
    const spacing = 1.8;
    const cx = (i - (count - 1) / 2) * spacing + range(rng, -0.25, 0.25);
    const cz = range(rng, -0.35, 0.35);
    const yaw = range(rng, 0, Math.PI * 2);

    const cone = new THREE.Group();

    // Flat rubber base.
    cone.add(mesh(new THREE.CylinderGeometry(baseR, baseR * 1.05, baseH, 10), matBase,
      0, baseH / 2, 0));

    // Main orange body (truncated cone).
    const bodyH = coneH - baseH;
    cone.add(mesh(new THREE.CylinderGeometry(bodyHi, bodyLo, bodyH, 10), matOrange,
      0, baseH + bodyH / 2, 0));

    // Single white reflective stripe.
    const stripeR = bodyLo + (bodyHi - bodyLo) * ((stripeY - baseH) / bodyH);
    cone.add(mesh(new THREE.CylinderGeometry(stripeR + 0.005, stripeR + 0.005, stripeH, 10), matStripe,
      0, stripeY, 0));

    cone.rotation.y = yaw;
    cone.position.set(cx, 0, cz);
    group.add(cone);

    // Capsule from ground to tip — small radius, solid enough to deflect a drone.
    colliders.push({
      type: 'capsule',
      a: threeToPhys(cx, 0, cz),
      b: threeToPhys(cx, coneH, cz),
      radius: 0.12,
    });
  }

  return { group, colliders };
}

// --- 42. bollards (row of short metal posts along a path) ----------------------

// Realistic harbour/plaza bollards: ~0.9 m tall, ~0.1 m radius, capped dome.
// Row runs along +x from the origin. count × spacing gives total run length.
export function createBollards(seed = 1, { count = 5, spacing = 1.5 } = {}) {
  const rng = makeRng(seed);
  const group = new THREE.Group();
  const colliders = [];

  const h      = 0.9;   // post height (m)
  const r      = 0.10;  // post radius (m)
  const capR   = r * 1.05; // dome cap radius (slightly proud of shaft)

  const shaftGeo = new THREE.CylinderGeometry(r, r * 1.08, h, 10);
  const capGeo   = new THREE.SphereGeometry(capR, 10, 6, 0, Math.PI * 2, 0, Math.PI * 0.55);

  for (let i = 0; i < count; i++) {
    const x = i * spacing;
    // Subtle per-post tilt for a lived-in look without toppling the row.
    const tiltX = range(rng, -0.025, 0.025);
    const tiltZ = range(rng, -0.025, 0.025);

    const shaft = mesh(shaftGeo, MAT.metalDark, x, h / 2, 0);
    shaft.rotation.x = tiltX;
    shaft.rotation.z = tiltZ;
    group.add(shaft);

    const cap = mesh(capGeo, MAT.metal, x, h, 0);
    cap.rotation.x = tiltX;
    cap.rotation.z = tiltZ;
    group.add(cap);

    // Vertical capsule covers shaft + dome; physics frame (x east, y north, z up).
    colliders.push({
      type: 'capsule',
      a: [x, 0, 0],
      b: [x, 0, h + capR * 0.45],
      radius: r,
    });
  }

  return { group, colliders };
}
