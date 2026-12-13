// Dressing world assets.

import * as THREE from 'three';
import { makeRng, range, threeToPhys, mesh, MAT } from './_kit.js';

// --- 34. barrels (cluster of stacked steel oil drums, rust + blue mix) --------

// Standard 200-litre drum: ~0.57 m diameter, ~0.88 m tall. Drums scatter in a
// loose cluster with occasional second-tier stacking. One vertical capsule per
// drum so every solid barrel deflects; stacked pair shares one taller capsule.
export function createBarrels(seed = 1, { count = 5 } = {}) {
  const rng = makeRng(seed);
  // Separate stream for cosmetic wear so adding dents never perturbs the
  // primary rng that drives drum placement / colliders (keeps layout stable).
  const wear = makeRng(seed ^ 0x9e3779b9);
  const group = new THREE.Group();
  const colliders = [];

  const DR = 0.285; // drum radius (half of 0.57 m diameter)
  const DH = 0.88;  // drum height

  // Extended palette: rusty reds + steely blues + weathered olive
  const COLORS = [0x8b3a2a, 0x9c4030, 0x7a3320, 0x2f5f8a, 0x3a6f9e, 0x264f72, 0x5a6e2a, 0xb36020];
  // Rust streak overlay: slightly darker version for streaked drums
  const RUST_COLORS = [0x6b2414, 0x7c2e1c, 0x5a2010, 0x1e4570, 0x28527e, 0x163a52, 0x3a4e14, 0x8a4214];

  // Shared geometries reused across all drums
  const lidGeo   = new THREE.CylinderGeometry(DR + 0.02, DR + 0.02, 0.04, 18);
  const bandGeo  = new THREE.CylinderGeometry(DR + 0.018, DR + 0.018, 0.065, 18);
  const bandGeo2 = new THREE.CylinderGeometry(DR + 0.012, DR + 0.012, 0.04, 18);
  const bossGeo  = new THREE.CylinderGeometry(0.032, 0.038, 0.05, 8); // filler boss on lid
  const dent1Geo = new THREE.CylinderGeometry(DR * 0.96, DR * 0.96, DH * 0.08, 16); // dented section

  let placed = 0;
  const maxAttempts = count * 12;
  const centers = [];

  for (let attempt = 0; attempt < maxAttempts && placed < count; attempt++) {
    const spread = Math.max(1.5, count * 0.55);
    const x = range(rng, -spread, spread);
    const z = range(rng, -spread * 0.7, spread * 0.7);

    const tooClose = centers.some(([cx, cz]) => Math.hypot(x - cx, z - cz) < DR * 1.85);
    if (tooClose && centers.length > 0) continue;

    const nearIdx = centers.findIndex(([cx, cz]) => Math.hypot(x - cx, z - cz) < DR * 2.2);
    const stacked = nearIdx !== -1 && rng() < 0.4;
    const groundY = stacked ? DH : 0;

    const colorIdx  = Math.floor(rng() * COLORS.length);
    const color     = COLORS[colorIdx];
    const rustColor = RUST_COLORS[colorIdx];
    const matBody = new THREE.MeshLambertMaterial({ color });
    const matLid  = new THREE.MeshLambertMaterial({ color: 0x5a5a5a });
    const matRust = new THREE.MeshLambertMaterial({ color: rustColor });
    const matBand = new THREE.MeshLambertMaterial({ color: 0x3a3a3a });

    const yaw = rng() * Math.PI * 2;

    // Body — slightly more segments for smoother silhouette
    const barrel = mesh(new THREE.CylinderGeometry(DR, DR, DH, 18), matBody, x, groundY + DH / 2, z);
    barrel.rotation.y = yaw;
    group.add(barrel);

    // Rust streak band (a slightly narrower sub-cylinder with rust colour)
    // Only on red/oxidised drums (first 3 colour indices)
    if (colorIdx < 3 || rng() < 0.35) {
      const rustBand = mesh(
        new THREE.CylinderGeometry(DR + 0.001, DR + 0.001, DH * 0.22, 18),
        matRust, x, groundY + DH * 0.62, z,
      );
      rustBand.rotation.y = yaw + rng() * 0.8;
      group.add(rustBand);
    }

    // Lid rings (top & bottom) — now with a filler/bung boss on the top lid
    group.add(mesh(lidGeo, matLid, x, groundY + DH - 0.02, z));
    group.add(mesh(lidGeo, matLid, x, groundY + 0.02, z));

    // Filler boss (two bungs offset on the lid)
    const bossOff = DR * 0.52;
    for (const ba of [0, Math.PI]) {
      const bossX = x + Math.cos(ba + yaw) * bossOff;
      const bossZ = z + Math.sin(ba + yaw) * bossOff;
      group.add(mesh(bossGeo, matBand, bossX, groundY + DH - 0.015, bossZ));
    }

    // Three reinforcing bands: main mid-body + two quarter-height
    group.add(mesh(bandGeo,  matBand, x, groundY + DH / 2, z));
    group.add(mesh(bandGeo2, matBand, x, groundY + DH * 0.26, z));
    group.add(mesh(bandGeo2, matBand, x, groundY + DH * 0.76, z));

    // Stamped bottom lip (slightly flared lower edge)
    group.add(mesh(
      new THREE.CylinderGeometry(DR + 0.025, DR + 0.035, 0.03, 18),
      matBand, x, groundY + 0.015, z,
    ));

    // Dents — shallow inward-facing facets pressed into the body. Modelled as
    // thin dark patches sitting just below the surface (DR*0.94 stays well
    // inside the DR footprint) so the drum reads as battered, not pristine.
    const dentMat = new THREE.MeshLambertMaterial({ color: rustColor });
    const dentN = 1 + Math.floor(wear() * 3); // 1-3 dents per drum
    for (let dn = 0; dn < dentN; dn++) {
      const da = wear() * Math.PI * 2;
      const dyFrac = range(wear, 0.22, 0.82);
      const dent = mesh(
        dent1Geo,
        dentMat,
        x + Math.cos(da) * DR * 0.18,
        groundY + DH * dyFrac,
        z + Math.sin(da) * DR * 0.18,
      );
      dent.scale.set(range(wear, 0.5, 0.85), range(wear, 0.6, 1.0), range(wear, 0.5, 0.85));
      group.add(dent);
    }

    // Spilled/dribble grime streak running down from a bung on a few drums
    if (wear() < 0.4) {
      const sa = wear() * Math.PI * 2;
      const streak = mesh(
        new THREE.BoxGeometry(DR * 0.10, DH * range(wear, 0.3, 0.55), 0.004),
        new THREE.MeshLambertMaterial({ color: 0x241008 }),
        x + Math.cos(sa) * (DR + 0.002),
        groundY + DH * 0.52,
        z + Math.sin(sa) * (DR + 0.002),
      );
      streak.rotation.y = -sa;
      group.add(streak);
    }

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

  const PW = 1.2;   // pallet width  (local x)
  const PD = 1.0;   // pallet depth  (local z)
  const PH = 0.145; // single pallet height
  const BOARD_T = 0.022; // top/bottom deck board thickness
  const RUN_H = PH - 2 * BOARD_T; // runner block height between decks

  // Material variants — slightly different wood tones per palette for realism
  const matDeck = MAT.wood;
  const matRun  = MAT.bark;
  const matNail = MAT.metalDark;
  const matSap  = new THREE.MeshLambertMaterial({ color: 0x7a6040 }); // sapwood band
  // Weathered greyed-out boards and a dirty scuff tone for worn pallets
  const matGrey = new THREE.MeshLambertMaterial({ color: 0x8c8275 });
  const matScuff = new THREE.MeshLambertMaterial({ color: 0x4a3a22 });

  const nailGeo  = new THREE.CylinderGeometry(0.006, 0.006, BOARD_T * 1.4, 5);
  const stackH   = count * PH;

  for (let i = 0; i < count; i++) {
    const yBase = i * PH;
    const dx = range(rng, -0.02, 0.02);
    const dz = range(rng, -0.02, 0.02);
    // Slight rotation jitter so pallets look hand-stacked, not machine-aligned
    const yawJitter = range(rng, -0.015, 0.015);

    const palletGrp = new THREE.Group();
    palletGrp.position.set(dx, yBase, dz);
    palletGrp.rotation.y = yawJitter;

    // Top deck: five boards across the width (real EUR pallet has 5 top boards)
    const topBoards = 5;
    const topBoardW = (PW - 0.01 * 4) / topBoards;
    for (let b = 0; b < topBoards; b++) {
      const bx = -PW / 2 + topBoardW / 2 + b * (topBoardW + 0.01);
      // Per-board weathering: greyed, sapwood, or fresh deck colour
      const wr = rng();
      const boardMat = wr < 0.22 ? matGrey : wr < 0.45 ? matSap : matDeck;
      palletGrp.add(mesh(
        new THREE.BoxGeometry(topBoardW, BOARD_T, PD),
        boardMat, bx, PH - BOARD_T / 2, 0,
      ));
      // Scuff/dirt scrape across an occasional board (thin recessed strip)
      if (rng() < 0.3) {
        palletGrp.add(mesh(
          new THREE.BoxGeometry(topBoardW * 0.9, 0.003, PD * range(rng, 0.3, 0.7)),
          matScuff, bx, PH + 0.001, range(rng, -PD * 0.2, PD * 0.2),
        ));
      }
      // Nail heads at intersections with runners (6 nails per board)
      for (let r = 0; r < 3; r++) {
        const nz = -PD * 0.36 + r * PD * 0.36;
        const nail = mesh(nailGeo, matNail, bx, PH - 0.002, nz);
        nail.rotation.x = Math.PI / 2;
        palletGrp.add(nail);
      }
    }

    // Bottom deck: two outer boards flush with pallet edges
    for (const bz of [-PD * 0.46, PD * 0.46]) {
      palletGrp.add(mesh(
        new THREE.BoxGeometry(PW, BOARD_T, PD * 0.12),
        matDeck, 0, BOARD_T / 2, bz,
      ));
    }
    // Bottom centre board
    palletGrp.add(mesh(
      new THREE.BoxGeometry(PW, BOARD_T, PD * 0.10),
      matDeck, 0, BOARD_T / 2, 0,
    ));

    // Three runner blocks (with chamfered ends visible on short sides)
    for (const bx of [-PW * 0.36, 0, PW * 0.36]) {
      palletGrp.add(mesh(
        new THREE.BoxGeometry(PW * 0.2, RUN_H, PD),
        matRun, bx, BOARD_T + RUN_H / 2, 0,
      ));
      // End grain detail on runner (narrow face plates)
      for (const ez of [-PD / 2, PD / 2]) {
        palletGrp.add(mesh(
          new THREE.BoxGeometry(PW * 0.2, RUN_H, 0.008),
          matSap, bx, BOARD_T + RUN_H / 2, ez,
        ));
      }
    }

    group.add(palletGrp);
  }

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

  // Body colour — dark green or grey
  const isGreen = rng() < 0.5;
  const bodyColor  = isGreen ? 0x3b5e3b : 0x4a5055;
  const dirtColor  = isGreen ? 0x2a3f2a : 0x333a3f;
  const bodyMat    = new THREE.MeshLambertMaterial({ color: bodyColor });
  const dirtMat    = new THREE.MeshLambertMaterial({ color: dirtColor });
  const matRail    = MAT.metalDark;
  const matStripe  = new THREE.MeshLambertMaterial({ color: 0xd4a800 }); // yellow hazard

  // Main box body (four walls + floor, open top)
  group.add(mesh(new THREE.BoxGeometry(w, bodyH, wallT), bodyMat, 0, bodyH / 2, -d / 2));
  group.add(mesh(new THREE.BoxGeometry(w, bodyH, wallT), bodyMat, 0, bodyH / 2,  d / 2));
  group.add(mesh(new THREE.BoxGeometry(wallT, bodyH, d), bodyMat, -w / 2, bodyH / 2, 0));
  group.add(mesh(new THREE.BoxGeometry(wallT, bodyH, d), bodyMat,  w / 2, bodyH / 2, 0));
  group.add(mesh(new THREE.BoxGeometry(w, wallT, d), bodyMat, 0, wallT / 2, 0));

  // Grime/weathering band along lower third of all walls
  const grimeH = bodyH * 0.28;
  group.add(mesh(new THREE.BoxGeometry(w + 0.001, grimeH, wallT + 0.001), dirtMat, 0, grimeH / 2, -d / 2));
  group.add(mesh(new THREE.BoxGeometry(w + 0.001, grimeH, wallT + 0.001), dirtMat, 0, grimeH / 2,  d / 2));
  group.add(mesh(new THREE.BoxGeometry(wallT + 0.001, grimeH, d + 0.001), dirtMat, -w / 2, grimeH / 2, 0));
  group.add(mesh(new THREE.BoxGeometry(wallT + 0.001, grimeH, d + 0.001), dirtMat,  w / 2, grimeH / 2, 0));

  // Horizontal stiffener rails on front face at 1/3 and 2/3 height
  const railGeo = new THREE.BoxGeometry(w + wallT * 2, 0.035, 0.045);
  for (const ry of [bodyH * 0.33, bodyH * 0.66]) {
    group.add(mesh(railGeo, matRail, 0, ry, -d / 2 - 0.022));
    group.add(mesh(railGeo, matRail, 0, ry,  d / 2 + 0.022));
  }
  const sideRailGeo = new THREE.BoxGeometry(0.045, 0.035, d + wallT * 2);
  for (const ry of [bodyH * 0.33, bodyH * 0.66]) {
    group.add(mesh(sideRailGeo, matRail, -w / 2 - 0.022, ry, 0));
    group.add(mesh(sideRailGeo, matRail,  w / 2 + 0.022, ry, 0));
  }

  // Top rim cap — sturdy angle-iron lip around the opening
  const rimGeo = new THREE.BoxGeometry(w + 0.04, 0.04, 0.06);
  group.add(mesh(rimGeo, matRail, 0, bodyH + 0.02, -d / 2));
  group.add(mesh(rimGeo, matRail, 0, bodyH + 0.02,  d / 2));
  group.add(mesh(new THREE.BoxGeometry(0.06, 0.04, d + 0.04), matRail, -w / 2, bodyH + 0.02, 0));
  group.add(mesh(new THREE.BoxGeometry(0.06, 0.04, d + 0.04), matRail,  w / 2, bodyH + 0.02, 0));

  // Hazard stripe band across front at mid-height
  group.add(mesh(
    new THREE.BoxGeometry(w * 0.6, bodyH * 0.12, wallT + 0.001),
    matStripe, 0, bodyH * 0.5, -d / 2,
  ));

  // Dents — shallow pressed-in panels on the side/front walls. Pushed inward
  // (sit at wall surface, recessed look) so the silhouette never grows.
  const rustMat = new THREE.MeshLambertMaterial({ color: isGreen ? 0x6a4a22 : 0x6a4128 });
  const dentN = 2 + Math.floor(rng() * 3); // 2-4 dents
  for (let dn = 0; dn < dentN; dn++) {
    const face = Math.floor(rng() * 4);
    const dw = w * range(rng, 0.12, 0.22);
    const dh = bodyH * range(rng, 0.12, 0.22);
    const dy = range(rng, bodyH * 0.25, bodyH * 0.8);
    if (face < 2) {
      const sz = face === 0 ? -1 : 1;
      const dx = range(rng, -w * 0.35, w * 0.35);
      group.add(mesh(
        new THREE.BoxGeometry(dw, dh, 0.012),
        rustMat, dx, dy, sz * (d / 2 - 0.012),
      ));
    } else {
      const sx = face === 2 ? -1 : 1;
      const dz = range(rng, -d * 0.3, d * 0.3);
      group.add(mesh(
        new THREE.BoxGeometry(0.012, dh, dw * 0.6),
        rustMat, sx * (w / 2 - 0.012), dy, dz,
      ));
    }
  }

  // Rust bleed streaks weeping down from the top rim on a couple of spots
  for (let s = 0; s < 2 + Math.floor(rng() * 2); s++) {
    const sx = range(rng, -w * 0.4, w * 0.4);
    group.add(mesh(
      new THREE.BoxGeometry(w * 0.025, bodyH * range(rng, 0.25, 0.5), 0.004),
      rustMat, sx, bodyH * 0.6, -(d / 2 + 0.001),
    ));
  }

  // Sloped lid — rotated box with slight forward tilt
  const lidGeo = new THREE.BoxGeometry(w - 0.04, lidH, d - 0.04);
  const lid = new THREE.Mesh(lidGeo, MAT.metal);
  lid.castShadow = true;
  lid.receiveShadow = true;
  lid.position.set(0, bodyH + lidH * 0.5, 0);
  lid.rotation.x = range(rng, 0.08, 0.18);
  group.add(lid);

  // Lid hinge detail on back edge
  const hingeGeo = new THREE.CylinderGeometry(0.025, 0.025, 0.08, 8);
  for (const hx of [-w * 0.3, 0, w * 0.3]) {
    const hinge = mesh(hingeGeo, matRail, hx, bodyH + lidH * 0.1, d / 2 - 0.04);
    hinge.rotation.x = Math.PI / 2;
    group.add(hinge);
  }

  // Rubber wheel bumpers on each corner
  for (const xs of [-1, 1]) {
    for (const zs of [-1, 1]) {
      group.add(mesh(
        new THREE.CylinderGeometry(0.06, 0.07, 0.18, 10),
        MAT.tire, xs * (w / 2 - 0.08), 0.09, zs * (d / 2 - 0.05),
      ));
      // Small vertical bolt detail above each bumper
      group.add(mesh(
        new THREE.CylinderGeometry(0.012, 0.012, 0.06, 6),
        matRail, xs * (w / 2 - 0.05), 0.22, zs * (d / 2 - 0.05),
      ));
    }
  }

  // Waste label stripe (diagonal hazard lines on the front panel)
  const chevronMat = new THREE.MeshLambertMaterial({ color: 0x222222 });
  for (let c = 0; c < 3; c++) {
    const cx = -w * 0.25 + c * w * 0.25;
    const chev = mesh(
      new THREE.BoxGeometry(bodyH * 0.36, bodyH * 0.07, wallT + 0.003),
      c % 2 === 0 ? matStripe : chevronMat, cx, bodyH * 0.5, -d / 2,
    );
    chev.rotation.z = Math.PI / 4;
    group.add(chev);
  }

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
  const postH = range(rng, 3.6, 4.4);
  const faceThick = 0.12;
  const faceY = postH + height / 2;
  const postSpacing = width * 0.36;

  const matPost   = MAT.metalDark;
  const matFlange = new THREE.MeshLambertMaterial({ color: 0x333333 });

  // Posts — hexagonal section for variety (6-sided cylinders)
  for (const sx of [-1, 1]) {
    const px = sx * postSpacing;
    const post = mesh(
      new THREE.CylinderGeometry(postR, postR * 1.15, postH, 6),
      matPost, px, postH / 2, 0,
    );
    post.rotation.z = range(rng, -0.015, 0.015);
    group.add(post);

    // Ground anchor flange
    group.add(mesh(
      new THREE.CylinderGeometry(postR * 3, postR * 3.5, postR * 0.8, 8),
      matFlange, px, postR * 0.4, 0,
    ));
    // Anchor bolts (4 bolts around flange)
    const bGeo = new THREE.CylinderGeometry(postR * 0.28, postR * 0.28, postR * 0.9, 6);
    for (let b = 0; b < 4; b++) {
      const ba = b * Math.PI / 2 + Math.PI / 4;
      group.add(mesh(bGeo, matFlange, px + Math.cos(ba) * postR * 2.3, postR * 0.5, Math.sin(ba) * postR * 2.3));
    }

    // Panel mounting bracket at top of post
    group.add(mesh(
      new THREE.BoxGeometry(postR * 3.5, postR * 2.5, faceThick * 1.2),
      matFlange, px, postH + postR * 1.2, -faceThick * 0.5,
    ));

    // Rust weathering band low on the post (stays within postR footprint)
    group.add(mesh(
      new THREE.CylinderGeometry(postR + 0.004, postR * 1.15 + 0.004, postH * range(rng, 0.18, 0.32), 6),
      new THREE.MeshLambertMaterial({ color: 0x6a4128 }),
      px, postH * range(rng, 0.12, 0.22), 0,
    ));

    colliders.push({
      type: 'capsule',
      a: threeToPhys(px, 0, 0),
      b: threeToPhys(px, postH, 0),
      radius: postR * 1.2,
    });
  }

  // Cross-brace between posts at mid-height — now an I-beam look (3 boxes)
  const braceY = postH * 0.55;
  const braceSpan = postSpacing * 2;
  group.add(mesh(new THREE.BoxGeometry(braceSpan, postR * 0.5, postR * 1.6), matPost, 0, braceY, 0));
  group.add(mesh(new THREE.BoxGeometry(braceSpan, postR * 1.6, postR * 0.3), matPost, 0, braceY + postR * 1.0, 0));
  group.add(mesh(new THREE.BoxGeometry(braceSpan, postR * 1.6, postR * 0.3), matPost, 0, braceY - postR * 1.0, 0));

  // Second brace at 80% of post height
  const brace2Y = postH * 0.82;
  group.add(mesh(new THREE.BoxGeometry(braceSpan, postR * 0.4, postR * 1.2), matPost, 0, brace2Y, 0));

  // Ad face panel — bright colour from seed
  const faceColors = [0xf5c518, 0xe8173a, 0x1a7fd4, 0xf58a18, 0xffffff, 0x33aa44];
  const faceCol = faceColors[Math.floor(rng() * faceColors.length)];
  const faceMat = new THREE.MeshLambertMaterial({ color: faceCol });
  group.add(mesh(
    new THREE.BoxGeometry(width, height, faceThick),
    faceMat, 0, faceY, 0,
  ));

  // Sponsor stripe band in contrasting colour across bottom 1/5 of panel
  const stripeColor = faceColors[(Math.floor(rng() * faceColors.length) + 2) % faceColors.length];
  const stripeMat   = new THREE.MeshLambertMaterial({ color: stripeColor });
  group.add(mesh(
    new THREE.BoxGeometry(width, height * 0.18, faceThick + 0.01),
    stripeMat, 0, faceY - height * 0.41, 0,
  ));

  // Vertical divider line on panel face (design accent)
  group.add(mesh(
    new THREE.BoxGeometry(width * 0.04, height, faceThick + 0.01),
    stripeMat, -width * 0.22, faceY, 0,
  ));

  // Weathering on the ad face: a peeling/faded corner patch + a couple of
  // grime drip streaks down the front so the panel reads as sun-bleached.
  const grimeMat = new THREE.MeshLambertMaterial({ color: 0x6a6258 });
  const fadeMat  = new THREE.MeshLambertMaterial({ color: 0xbfb8a8, transparent: true, opacity: 0.5 });
  const peelX = (rng() < 0.5 ? -1 : 1) * width * 0.34;
  const peelY = (rng() < 0.5 ? -1 : 1) * height * 0.3;
  group.add(mesh(
    new THREE.BoxGeometry(width * range(rng, 0.1, 0.2), height * range(rng, 0.15, 0.28), faceThick + 0.012),
    fadeMat, peelX, faceY + peelY, 0,
  ));
  for (let s = 0; s < 2 + Math.floor(rng() * 2); s++) {
    const sx = range(rng, -width * 0.42, width * 0.42);
    group.add(mesh(
      new THREE.BoxGeometry(width * 0.012, height * range(rng, 0.3, 0.6), faceThick + 0.013),
      grimeMat, sx, faceY - height * 0.1, 0,
    ));
  }

  // Light rig frame: two arms above panel top (visual only)
  const rigGeo  = new THREE.BoxGeometry(width * 0.72, 0.06, 0.06);
  const rigY    = faceY + height / 2 + 0.18;
  group.add(mesh(rigGeo, matPost, 0, rigY, 0));
  // Lamp housings (4 small boxes along the rig)
  const lampGeo = new THREE.BoxGeometry(0.12, 0.10, 0.22);
  const matLamp = new THREE.MeshLambertMaterial({ color: 0xffffcc, emissive: 0xffff88, emissiveIntensity: 0.5 });
  for (let l = 0; l < 4; l++) {
    const lx = -width * 0.27 + l * (width * 0.54 / 3);
    group.add(mesh(lampGeo, matLamp, lx, rigY - 0.08, 0.12));
  }

  // Trim strip along top and bottom edges of panel
  group.add(mesh(
    new THREE.BoxGeometry(width + 0.1, 0.08, faceThick + 0.08),
    matPost, 0, faceY + height / 2, 0,
  ));
  group.add(mesh(
    new THREE.BoxGeometry(width + 0.1, 0.08, faceThick + 0.08),
    matPost, 0, faceY - height / 2, 0,
  ));

  // Side edging strips
  for (const ex of [-1, 1]) {
    group.add(mesh(
      new THREE.BoxGeometry(0.06, height + 0.08, faceThick + 0.08),
      matPost, ex * (width / 2), faceY, 0,
    ));
  }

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
  const panY = height - panH / 2 - 0.03;

  const matPost = MAT.metalDark;

  // Post — tapered, with bolt holes modelled as small indents every 30 cm
  group.add(mesh(
    new THREE.CylinderGeometry(postR * 0.85, postR, height, 10),
    matPost, 0, height / 2, 0,
  ));

  // Ground skirt / base plate
  group.add(mesh(
    new THREE.CylinderGeometry(postR * 3.5, postR * 4.2, postR * 1.2, 10),
    matPost, 0, postR * 0.6, 0,
  ));

  // Post bolt holes (cylindrical cutout impression — small discs)
  const holeGeo = new THREE.CylinderGeometry(postR * 0.45, postR * 0.45, postR * 0.2, 8);
  const matHole = new THREE.MeshLambertMaterial({ color: 0x111111 });
  for (let h = 0; h < 3; h++) {
    const hy = height * (0.25 + h * 0.25);
    const holeMesh = mesh(holeGeo, matHole, 0, hy, postR + 0.001);
    holeMesh.rotation.x = Math.PI / 2;
    group.add(holeMesh);
  }

  // Sign panel colour: green highway, blue motorway, or white local
  const palette = [0x2d6a2d, 0x1a4a8a, 0xd4ccbb];
  const panColor = new THREE.MeshLambertMaterial({ color: palette[seed % 3] });

  // Back face of sign (galvanised steel look)
  const backMat = new THREE.MeshLambertMaterial({ color: 0x8a8a8a });
  group.add(mesh(
    new THREE.BoxGeometry(panW, panH, panD),
    backMat, 0, panY, panD * 0.5,
  ));

  const panel = mesh(new THREE.BoxGeometry(panW, panH, panD), panColor, 0, panY, 0);
  panel.rotation.z = range(rng, -0.04, 0.04);
  group.add(panel);

  // Stiffener ribbing on back of sign (two horizontal box ribs)
  const ribGeo = new THREE.BoxGeometry(panW * 0.9, panH * 0.1, panD * 0.6);
  for (const ry of [panY + panH * 0.28, panY - panH * 0.28]) {
    group.add(mesh(ribGeo, matPost, 0, ry, panD + 0.02));
  }

  // Border strip around panel face
  const borderMat = new THREE.MeshLambertMaterial({ color: 0xd8d8d8 });
  group.add(mesh(new THREE.BoxGeometry(panW + 0.02, 0.04, panD + 0.01), borderMat, 0, panY + panH / 2, 0));
  group.add(mesh(new THREE.BoxGeometry(panW + 0.02, 0.04, panD + 0.01), borderMat, 0, panY - panH / 2, 0));
  group.add(mesh(new THREE.BoxGeometry(0.04, panH + 0.04, panD + 0.01), borderMat, -panW / 2, panY, 0));
  group.add(mesh(new THREE.BoxGeometry(0.04, panH + 0.04, panD + 0.01), borderMat, panW / 2, panY, 0));

  // Mounting bracket clamping post to panel rear
  group.add(mesh(
    new THREE.BoxGeometry(postR * 4, panH * 0.22, panD * 1.8),
    matPost, 0, panY, panD * 0.3,
  ));

  // Arrow chevron — now with a horizontal stem for a full direction arrow
  const arrowMat = new THREE.MeshLambertMaterial({ color: 0xffffff });
  const armL = panW * 0.28, armT = panH * 0.10;
  const az = -(panD / 2 + 0.01);
  const topArm = mesh(new THREE.BoxGeometry(armL, armT, 0.01), arrowMat, panW * 0.10, panY + panH * 0.16, az);
  topArm.rotation.z = -Math.PI / 4;
  const botArm = mesh(new THREE.BoxGeometry(armL, armT, 0.01), arrowMat, panW * 0.10, panY - panH * 0.16, az);
  botArm.rotation.z = Math.PI / 4;
  group.add(topArm, botArm);

  // Horizontal stem of arrow
  group.add(mesh(
    new THREE.BoxGeometry(panW * 0.44, armT, 0.01),
    arrowMat, -panW * 0.08, panY, az,
  ));

  // Weathering: faded rust spots on the panel face + a small dent, plus a
  // grime streak down the post. Dent sits flush on the face (no footprint gain).
  const rustSpot = new THREE.MeshLambertMaterial({ color: 0x7a4a2a });
  for (let s = 0; s < 2 + Math.floor(rng() * 2); s++) {
    const sx = range(rng, -panW * 0.4, panW * 0.4);
    const sy = panY + range(rng, -panH * 0.35, panH * 0.35);
    const sr = range(rng, 0.015, 0.04);
    group.add(mesh(new THREE.SphereGeometry(sr, 5, 4), rustSpot, sx, sy, -(panD / 2 + 0.002)));
  }
  // Dimpled dent on the panel (shallow inset patch)
  group.add(mesh(
    new THREE.BoxGeometry(panW * range(rng, 0.1, 0.2), panH * range(rng, 0.1, 0.2), 0.008),
    new THREE.MeshLambertMaterial({ color: 0x9a8e7a }),
    range(rng, -panW * 0.25, panW * 0.25), panY + range(rng, -panH * 0.2, panH * 0.2), -(panD / 2 - 0.004),
  ));
  // Rust dribble on the post
  group.add(mesh(
    new THREE.CylinderGeometry(postR + 0.002, postR + 0.002, height * range(rng, 0.15, 0.3), 10),
    rustSpot, 0, height * range(rng, 0.25, 0.5), 0,
  ));

  // Reflective retro-dot band along the bottom border strip
  const dotGeo  = new THREE.SphereGeometry(0.012, 5, 4);
  const matRefl = new THREE.MeshLambertMaterial({ color: 0xffffff, emissive: 0xffffcc, emissiveIntensity: 0.3 });
  const dotCount = 5;
  for (let d = 0; d < dotCount; d++) {
    const dx = -panW / 2 + (d + 0.5) * (panW / dotCount);
    group.add(mesh(dotGeo, matRefl, dx, panY - panH / 2 - 0.0, az));
  }

  return {
    group,
    colliders: [
      { type: 'capsule', a: [0, 0, 0], b: [0, 0, height], radius: postR },
      { type: 'box', center: threeToPhys(0, panY, 0), half: [panW / 2, panD / 2, panH / 2], yaw: 0 },
    ],
  };
}

// --- 39. bush (low rounded shrub, brush-through dressing) --------------------

// 3-5 overlapping icosahedron blobs with inner shadow cores; no collider.
// Typical footprint 0.6-1.2 m, height 0.3-0.8 m.
export function createBush(seed = 1, _opts = {}) {
  const rng = makeRng(seed);
  const group = new THREE.Group();

  // Richer palette: 3 leaf tones + subtle interior dark
  const leafTones = [0x3f7a2e, 0x4c8c38, 0x336624, 0x2e5c22, 0x547a30];
  const blobCount = 2 + Math.floor(rng() * 3); // 2-4 blobs
  const baseR  = range(rng, 0.25, 0.55);
  const baseY  = baseR * range(rng, 0.55, 0.72);

  // Anchor blob — always at origin, squashed ground-hugging
  const leafCol = leafTones[Math.floor(rng() * leafTones.length)];
  const matCore = new THREE.MeshLambertMaterial({ color: leafCol });
  const core = mesh(new THREE.IcosahedronGeometry(baseR, 2), matCore, 0, baseY, 0);
  core.scale.y = range(rng, 0.55, 0.75);
  group.add(core);

  // Darker inner shadow sphere (slightly smaller, gives depth)
  const matInner = new THREE.MeshLambertMaterial({ color: 0x1e4418 });
  const inner = mesh(new THREE.IcosahedronGeometry(baseR * 0.72, 1), matInner, 0, baseY * 0.9, 0);
  inner.scale.y = range(rng, 0.45, 0.65);
  group.add(inner);

  // Satellite blobs overlapping the core
  for (let i = 1; i < blobCount; i++) {
    const r   = baseR * range(rng, 0.5, 0.9);
    const d   = (baseR + r) * range(rng, 0.35, 0.65);
    const a   = rng() * Math.PI * 2;
    const satCol = leafTones[Math.floor(rng() * leafTones.length)];
    const matSat = new THREE.MeshLambertMaterial({ color: satCol });
    const sat = mesh(new THREE.IcosahedronGeometry(r, 1),
      matSat,
      Math.cos(a) * d, r * range(rng, 0.5, 0.8), Math.sin(a) * d);
    sat.scale.y = range(rng, 0.55, 0.78);
    group.add(sat);

    // Small highlight top blob on each satellite (lighter tone)
    const matHi = new THREE.MeshLambertMaterial({ color: 0x68a84e });
    const hi = mesh(new THREE.IcosahedronGeometry(r * 0.52, 1),
      matHi,
      Math.cos(a) * d * 0.92, r * range(rng, 0.9, 1.1), Math.sin(a) * d * 0.92);
    hi.scale.y = range(rng, 0.4, 0.65);
    group.add(hi);
  }

  // Dry/dead patches — a few brown clumps tucked among the green for a
  // seasonal, weathered shrub. Kept within the satellite-blob spread.
  const deadTones = [0x6e5a33, 0x7a6438, 0x5c4a2a];
  const deadN = Math.floor(rng() * 3); // 0-2 dead clumps
  for (let i = 0; i < deadN; i++) {
    const a = rng() * Math.PI * 2;
    const dd = baseR * range(rng, 0.3, 0.7);
    const dr = baseR * range(rng, 0.18, 0.34);
    const matDead = new THREE.MeshLambertMaterial({ color: deadTones[Math.floor(rng() * deadTones.length)] });
    const dead = mesh(new THREE.IcosahedronGeometry(dr, 1), matDead,
      Math.cos(a) * dd, baseY * range(rng, 0.85, 1.15), Math.sin(a) * dd);
    dead.scale.y = range(rng, 0.5, 0.7);
    group.add(dead);
  }

  // Ground litter — small dark disc at base reads as shadow/leaf litter
  const litterMat = new THREE.MeshLambertMaterial({ color: 0x2a3a1a });
  group.add(mesh(
    new THREE.CylinderGeometry(baseR * 1.25, baseR * 1.4, 0.01, 12),
    litterMat, 0, 0.005, 0,
  ));

  return { group, colliders: [] };
}

// --- 40. picnic table (wooden, benches attached) --------------------------------

// Real-world ref: standard park picnic table ~1.8 m long × 0.75 m wide,
// tabletop at 0.74 m, bench seats at 0.44 m. Legs splayed outward at ~25°.
export function createPicnicTable(seed = 1, _opts = {}) {
  const rng = makeRng(seed);
  const group = new THREE.Group();
  const colliders = [];

  const tableL  = range(rng, 1.7, 1.9);
  const tableW  = 0.76;
  const topH    = 0.74;
  const topT    = 0.05;
  const benchH  = 0.44;
  const benchOff = 0.55;

  const matDeck  = MAT.wood;
  const matLeg   = MAT.bark;
  const matNail  = MAT.metalDark;
  const matGrain = new THREE.MeshLambertMaterial({ color: 0x7a5e38 }); // darker grain lines
  const matWeathered = new THREE.MeshLambertMaterial({ color: 0x9a8d76 }); // sun-greyed plank
  const matCrack = new THREE.MeshLambertMaterial({ color: 0x3a2c18 });    // crack/split line

  // Tabletop: five planks side-by-side (more realistic plank count)
  const plankCount = 5;
  const plankW = (tableW - 0.01 * (plankCount - 1)) / plankCount;
  for (let i = 0; i < plankCount; i++) {
    const px = -tableW / 2 + plankW / 2 + i * (plankW + 0.01);
    const wr = rng();
    const matP = wr < 0.25 ? matWeathered : wr < 0.5 ? matGrain : matDeck;
    group.add(mesh(new THREE.BoxGeometry(plankW, topT, tableL), matP, px, topH, 0));

    // Weathering crack running along an occasional plank (thin recessed line)
    if (rng() < 0.4) {
      group.add(mesh(
        new THREE.BoxGeometry(0.006, 0.002, tableL * range(rng, 0.4, 0.8)),
        matCrack, px + range(rng, -plankW * 0.2, plankW * 0.2), topH + topT / 2 + 0.001, range(rng, -tableL * 0.15, tableL * 0.15),
      ));
    }

    // Nail heads at each leg crossing (two per plank end)
    const nGeo = new THREE.CylinderGeometry(0.007, 0.007, topT * 1.3, 5);
    for (const nz of [-tableL * 0.35, tableL * 0.35]) {
      const nail = mesh(nGeo, matNail, px, topH + topT * 0.1, nz);
      nail.rotation.x = Math.PI / 2;
      group.add(nail);
    }
  }

  // Bench seats (three planks each)
  const benchPlankCount = 3;
  const benchW = 0.28;
  const bplankW = (benchW - 0.005 * (benchPlankCount - 1)) / benchPlankCount;
  for (const xs of [-1, 1]) {
    for (let b = 0; b < benchPlankCount; b++) {
      const bx = xs * benchOff - bplankW + b * (bplankW + 0.005);
      group.add(mesh(
        new THREE.BoxGeometry(bplankW, topT, tableL),
        matDeck, bx, benchH, 0,
      ));
    }
  }

  // A-frame legs — tapered cylinders, realistic splay
  const legR = 0.04;
  const legGeo = new THREE.CylinderGeometry(legR * 0.8, legR, topH * 1.12, 8);
  const splay = 0.28;
  for (const zs of [-1, 1]) {
    const zp = zs * (tableL / 2 - 0.18);
    for (const xs of [-1, 1]) {
      const leg = mesh(legGeo, matLeg, xs * splay, topH * 0.56, zp);
      leg.rotation.z = xs * -0.28;
      group.add(leg);
      // Foot pad on each leg
      group.add(mesh(
        new THREE.CylinderGeometry(legR * 2.2, legR * 2.8, legR * 0.8, 8),
        matNail, xs * splay * 1.18, legR * 0.4, zp,
      ));
    }
    // Cross-brace at shin height — now a proper rectangular section bar
    group.add(mesh(
      new THREE.BoxGeometry(tableW * 0.9, topT * 0.8, legR * 2.5),
      matLeg, 0, benchH * 0.55, zp,
    ));
  }

  // Longitudinal stretcher beam under table centre (connects both A-frames)
  group.add(mesh(
    new THREE.BoxGeometry(legR * 2.5, topT * 0.8, tableL - 0.36),
    matLeg, 0, topH * 0.32, 0,
  ));

  colliders.push(
    { type: 'box', center: threeToPhys(0, topH + topT / 2, 0),                   half: [tableW / 2, tableL / 2, topT / 2], yaw: 0 },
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
  // Independent wear stream so scuff marks don't shift cone placement/colliders.
  const wear = makeRng(seed ^ 0x9e3779b9);
  const group = new THREE.Group();
  const colliders = [];

  const coneH  = 0.72;
  const baseH  = 0.055;
  const baseR  = 0.18;
  const bodyLo = 0.19;
  const bodyHi = 0.025;

  // Per-cone materials — slight colour variation for realism (aged vs new)
  const ORANGE_SHADES = [0xff6a00, 0xf05800, 0xff7800, 0xe85a00];

  for (let i = 0; i < count; i++) {
    const spacing = 1.8;
    const cx = (i - (count - 1) / 2) * spacing + range(rng, -0.25, 0.25);
    const cz = range(rng, -0.35, 0.35);
    const yaw = range(rng, 0, Math.PI * 2);
    // Slight tilt: toppled cones look realistic
    const tiltFwd = range(rng, -0.04, 0.06);

    const matOrange = new THREE.MeshLambertMaterial({
      color: ORANGE_SHADES[Math.floor(rng() * ORANGE_SHADES.length)],
    });
    const matStripe1 = new THREE.MeshLambertMaterial({ color: 0xffffff });
    const matStripe2 = new THREE.MeshLambertMaterial({
      color: 0xffffff, emissive: 0xffffcc, emissiveIntensity: 0.25, // retro-reflective sheen
    });
    const matBase = new THREE.MeshLambertMaterial({ color: 0x1a1a1a });

    const cone = new THREE.Group();

    // Flat rubber base — with grip tread texture (subtle groove ring)
    cone.add(mesh(
      new THREE.CylinderGeometry(baseR, baseR * 1.05, baseH, 12),
      matBase, 0, baseH / 2, 0,
    ));
    // Tread groove ring (horizontal around the rubber base)
    const baseRing = mesh(
      new THREE.TorusGeometry(baseR * 0.78, baseH * 0.12, 4, 14),
      new THREE.MeshLambertMaterial({ color: 0x111111 }),
      0, baseH * 0.55, 0,
    );
    baseRing.rotation.x = Math.PI / 2;
    cone.add(baseRing);

    // Main orange body — 12-sided for smoother silhouette
    const bodyH = coneH - baseH;
    cone.add(mesh(
      new THREE.CylinderGeometry(bodyHi, bodyLo, bodyH, 12),
      matOrange, 0, baseH + bodyH / 2, 0,
    ));

    // Two reflective white stripe bands (safety standard: 2 stripes)
    const stripe1Y = coneH * 0.62;
    const stripe2Y = coneH * 0.44;
    const stripeH1 = 0.065;
    const stripeH2 = 0.055;

    const stripe1R = bodyLo + (bodyHi - bodyLo) * ((stripe1Y - baseH) / bodyH);
    const stripe2R = bodyLo + (bodyHi - bodyLo) * ((stripe2Y - baseH) / bodyH);

    cone.add(mesh(
      new THREE.CylinderGeometry(stripe1R + 0.006, stripe1R + 0.006, stripeH1, 12),
      matStripe2, 0, stripe1Y, 0,
    ));
    cone.add(mesh(
      new THREE.CylinderGeometry(stripe2R + 0.005, stripe2R + 0.005, stripeH2, 12),
      matStripe1, 0, stripe2Y, 0,
    ));

    // Top nub (rounded tip)
    const tipR = bodyHi * 1.4;
    cone.add(mesh(
      new THREE.SphereGeometry(tipR, 7, 5),
      matOrange, 0, coneH + tipR * 0.3, 0,
    ));

    // Scuff/tyre marks — dark smudge patches on the body where cones get
    // clipped. Sit just outside the body surface but well within baseR.
    const matScuff = new THREE.MeshLambertMaterial({ color: 0x3a2a1a });
    const scuffN = Math.floor(wear() * 3); // 0-2 scuffs
    for (let s = 0; s < scuffN; s++) {
      const sa = wear() * Math.PI * 2;
      const sFrac = range(wear, 0.15, 0.55);
      const sR = bodyLo + (bodyHi - bodyLo) * sFrac;
      const sy = baseH + bodyH * sFrac;
      const scuff = mesh(
        new THREE.BoxGeometry(sR * range(wear, 0.3, 0.6), bodyH * range(wear, 0.05, 0.12), 0.004),
        matScuff,
        Math.cos(sa) * (sR + 0.003), sy, Math.sin(sa) * (sR + 0.003),
      );
      scuff.rotation.y = -sa;
      cone.add(scuff);
    }

    cone.rotation.y = yaw;
    cone.rotation.z = tiltFwd; // slight topple
    cone.position.set(cx, 0, cz);
    group.add(cone);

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
  // Independent wear stream so paint chips don't shift the per-bollard tilt.
  const wear = makeRng(seed ^ 0x9e3779b9);
  const group = new THREE.Group();
  const colliders = [];

  const h    = 0.9;
  const r    = 0.10;
  const capR = r * 1.05;

  // Colour palette for bollards — vary per seed for scene variety
  const BOLLARD_COLORS = [0x2a2a2a, 0xd4c800, 0xe8e8e8, 0x1a5080, 0xaa2222];
  const bodyColor = BOLLARD_COLORS[seed % BOLLARD_COLORS.length];
  const matShaft = new THREE.MeshLambertMaterial({ color: bodyColor });
  const matCap   = MAT.metal;
  const matBand  = new THREE.MeshLambertMaterial({ color: 0xffd700, emissive: 0xffcc00, emissiveIntensity: 0.2 }); // reflective band

  // Shared geometries (instanced per bollard via separate meshes — modest count)
  const shaftGeo = new THREE.CylinderGeometry(r, r * 1.08, h, 12);
  const capGeo   = new THREE.SphereGeometry(capR, 10, 6, 0, Math.PI * 2, 0, Math.PI * 0.55);
  const bandGeo  = new THREE.CylinderGeometry(r * 1.12, r * 1.12, h * 0.07, 12);
  const baseGeo  = new THREE.CylinderGeometry(r * 1.5, r * 1.75, r * 0.6, 12);

  for (let i = 0; i < count; i++) {
    const x = i * spacing;
    const tiltX = range(rng, -0.025, 0.025);
    const tiltZ = range(rng, -0.025, 0.025);

    // Shaft
    const shaft = mesh(shaftGeo, matShaft, x, h / 2, 0);
    shaft.rotation.x = tiltX;
    shaft.rotation.z = tiltZ;
    group.add(shaft);

    // Dome cap
    const cap = mesh(capGeo, matCap, x, h, 0);
    cap.rotation.x = tiltX;
    cap.rotation.z = tiltZ;
    group.add(cap);

    // Reflective yellow band at 75% height
    const band = mesh(bandGeo, matBand, x, h * 0.75, 0);
    band.rotation.x = tiltX;
    band.rotation.z = tiltZ;
    group.add(band);

    // Ground collar / base flange
    group.add(mesh(baseGeo, new THREE.MeshLambertMaterial({ color: 0x222222 }), x, r * 0.3, 0));

    // Recessed panel detail on shaft face: two small rectangular indents
    const panelGeo = new THREE.BoxGeometry(r * 0.9, h * 0.22, r * 0.12);
    const matPanel = new THREE.MeshLambertMaterial({ color: 0x111111 });
    group.add(mesh(panelGeo, matPanel, x + r * 0.96, h * 0.45, 0));
    group.add(mesh(panelGeo, matPanel, x + r * 0.96, h * 0.22, 0));

    // Ring groove line near base of dome cap
    const grooveTorus = mesh(
      new THREE.TorusGeometry(r * 0.82, r * 0.055, 5, 14),
      new THREE.MeshLambertMaterial({ color: 0x111111 }),
      x, h - r * 0.15, 0,
    );
    grooveTorus.rotation.x = Math.PI / 2;
    group.add(grooveTorus);

    // Wear: paint chips/scuff smudges around the shaft + grime at the collar.
    // Patches hug the r-radius surface so the footprint is unchanged.
    const scuffMat = new THREE.MeshLambertMaterial({ color: 0x2a2622 });
    const chipN = 1 + Math.floor(wear() * 3); // 1-3 chips
    for (let c = 0; c < chipN; c++) {
      const ca = wear() * Math.PI * 2;
      const cy = range(wear, h * 0.15, h * 0.7);
      const chip = mesh(
        new THREE.BoxGeometry(r * range(wear, 0.18, 0.36), h * range(wear, 0.04, 0.1), 0.004),
        scuffMat,
        x + Math.cos(ca) * (r + 0.003), cy, Math.sin(ca) * (r + 0.003),
      );
      chip.rotation.x = tiltX;
      chip.rotation.y = -ca;
      group.add(chip);
    }
    // Rust/grime ring just above the base collar
    group.add(mesh(
      new THREE.CylinderGeometry(r * 1.06, r * 1.1, h * 0.06, 12),
      new THREE.MeshLambertMaterial({ color: 0x4a3a28 }),
      x, r * 0.85, 0,
    ));

    colliders.push({
      type: 'capsule',
      a: [x, 0, 0],
      b: [x, 0, h + capR * 0.45],
      radius: r,
    });
  }

  return { group, colliders };
}
