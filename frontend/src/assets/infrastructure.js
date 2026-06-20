// Infrastructure world assets.

import * as THREE from 'three';
import { makeRng, range, threeToPhys, mesh, MAT, catenaryY } from './_kit.js';

// --- 3. power pole + wire span -----------------------------------------------

export function createPowerPole(seed = 1, { height = 9 } = {}) {
  const rng = makeRng(seed);
  const group = new THREE.Group();
  const r = 0.12;

  // Pole body — more segments, slight taper
  group.add(mesh(new THREE.CylinderGeometry(r * 0.7, r, height, 10), MAT.wood, 0, height / 2, 0));

  // Cross-arm
  const armW = range(rng, 1.6, 2.2);
  const armY = height - 0.5;
  group.add(mesh(new THREE.BoxGeometry(armW, 0.12, 0.12), MAT.wood, 0, armY, 0));

  // Support braces from pole to cross-arm ends
  const braceMat = new THREE.MeshLambertMaterial({ color: 0x7a5c35 });
  for (const xs of [-1, 1]) {
    const brace = mesh(new THREE.BoxGeometry(0.06, 0.4, 0.06), braceMat,
      xs * armW * 0.25, armY - 0.2, 0);
    brace.rotation.z = xs * 0.45;
    group.add(brace);
  }

  // Insulators — tapered dark cylinders on the arm
  for (const xs of [-1, 0, 1]) {
    // Lower insulator
    group.add(mesh(new THREE.CylinderGeometry(0.04, 0.05, 0.18, 6), MAT.metalDark,
      xs * armW * 0.45, armY + 0.12, 0));
    // Insulator top cap disc
    group.add(mesh(new THREE.CylinderGeometry(0.07, 0.04, 0.04, 6), MAT.metalDark,
      xs * armW * 0.45, armY + 0.22, 0));
  }

  // Staple / U-bolt near base (visual grounding wire detail)
  group.add(mesh(new THREE.BoxGeometry(r * 3, 0.04, 0.03), braceMat, 0, height * 0.12, r + 0.01));

  return {
    group,
    wireAnchors: [-armW * 0.45, 0, armW * 0.45].map((x) => [x, armY + 0.2, 0]),
    colliders: [
      { type: 'capsule', a: [0, 0, 0], b: [0, 0, height], radius: r },
      { type: 'capsule', a: threeToPhys(-armW / 2, armY, 0), b: threeToPhys(armW / 2, armY, 0), radius: 0.08 },
    ],
  };
}

// Sagging wire between two world-space points (three.js frame). Returns a
// Line plus a chain of thin capsule colliders following the catenary.
export function createWireSpan(from, to, { sag = 0.8, segments = 16 } = {}) {
  const pts = [];
  const colliders = [];
  for (let i = 0; i <= segments; i++) {
    const t = i / segments;
    const x = from[0] + (to[0] - from[0]) * t;
    const y = catenaryY(from, to, sag, t);
    const z = from[2] + (to[2] - from[2]) * t;
    pts.push(new THREE.Vector3(x, y, z));
    if (i > 0) {
      const p = pts[i - 1];
      colliders.push({
        type: 'capsule',
        a: threeToPhys(p.x, p.y, p.z),
        b: threeToPhys(x, y, z),
        radius: 0.02,
      });
    }
  }
  const line = new THREE.Line(new THREE.BufferGeometry().setFromPoints(pts), MAT.wire);
  return { group: line, colliders };
}

// --- 4. fence run ------------------------------------------------------------

// Post-and-rail fence along +x from the origin. length in meters.
export function createFence(seed = 1, { length = 12, height = 1.1, spacing = 2.0, groundAt = null } = {}) {
  const rng = makeRng(seed);
  const gAt = groundAt ?? (() => 0);
  const group = new THREE.Group();
  const colliders = [];
  const posts = Math.max(2, Math.round(length / spacing) + 1);
  const step = length / (posts - 1);
  const base = [];

  // Post cap mat — lighter wood tone
  const capMat = new THREE.MeshLambertMaterial({ color: 0xb0905a });
  const postMat = new THREE.MeshLambertMaterial({ color: 0x9a7a55 });

  for (let i = 0; i < posts; i++) {
    const x = i * step;
    const g = gAt(x, 0);
    base.push(g);
    const lean = range(rng, -0.03, 0.03);

    // Post body
    const post = mesh(new THREE.BoxGeometry(0.09, height, 0.09), postMat,
      x, g + height / 2, 0);
    post.rotation.z = lean;
    group.add(post);

    // Decorative post cap — a small pyramid-ish bevel on top
    const capGeo = new THREE.CylinderGeometry(0.04, 0.06, 0.1, 4);
    const cap = mesh(capGeo, capMat, x, g + height + 0.05, 0);
    cap.rotation.y = Math.PI / 4; // rotate 45° so the square aligns with the post
    group.add(cap);

    colliders.push({ type: 'capsule', a: [x, 0, g], b: [x, 0, g + height], radius: 0.05 });
  }

  // Rails — two per span with weathered knots suggested by colour variation
  for (const fy of [height * 0.55, height * 0.95]) {
    for (let i = 0; i < posts - 1; i++) {
      const x0 = i * step, x1 = (i + 1) * step;
      const y0 = base[i] + fy, y1 = base[i + 1] + fy;
      const len = Math.hypot(x1 - x0, y1 - y0);
      // Slight rail colour variation per span — pick from a tight palette
      const railPalette = [0x9a7a55, 0x907050, 0xa48060, 0x8a6a48, 0x9e7c58];
      const railMat = new THREE.MeshLambertMaterial({
        color: railPalette[i % railPalette.length],
      });
      const rail = mesh(new THREE.BoxGeometry(len, 0.07, 0.04), railMat,
        (x0 + x1) / 2, (y0 + y1) / 2, 0);
      rail.rotation.z = Math.atan2(y1 - y0, x1 - x0);
      group.add(rail);
      colliders.push({
        type: 'capsule', a: [x0, 0, y0], b: [x1, 0, y1], radius: 0.035,
      });
    }
  }

  // Wire tension staples — tiny U shapes halfway up each post (visual only)
  const stapleMat = new THREE.MeshLambertMaterial({ color: 0x888880 });
  for (let i = 0; i < posts; i++) {
    const x = i * step;
    const g = base[i];
    for (const fy of [height * 0.55, height * 0.95]) {
      group.add(mesh(new THREE.BoxGeometry(0.1, 0.03, 0.05), stapleMat,
        x, g + fy, 0.05));
    }
  }

  return { group, colliders };
}

// --- 10. water tower -------------------------------------------------------------

export function createWaterTower(seed = 1, { height = 14, tankR = 3 } = {}) {
  const rng = makeRng(seed);
  const group = new THREE.Group();
  const legR = 0.1;
  const legSpread = tankR * 0.75;
  const tankH = tankR * 1.1;
  const tankY = height - tankH / 2;
  const colliders = [];

  // Legs
  for (let i = 0; i < 4; i++) {
    const a = (i / 4) * Math.PI * 2 + Math.PI / 4;
    const x = Math.cos(a) * legSpread, z = Math.sin(a) * legSpread;
    const leg = mesh(new THREE.CylinderGeometry(legR, legR, height - tankH, 8), MAT.metalDark,
      x * 0.9, (height - tankH) / 2, z * 0.9);
    leg.lookAt(new THREE.Vector3(x * 0.5, height - tankH, z * 0.5));
    leg.rotateX(Math.PI / 2);
    group.add(leg);
    colliders.push({
      type: 'capsule',
      a: threeToPhys(x, 0, z),
      b: threeToPhys(x * 0.6, height - tankH, z * 0.6),
      radius: legR,
    });
  }

  // Cross bracing between legs — X-pattern at two heights
  const braceMat = new THREE.MeshLambertMaterial({ color: 0x5a6570 });
  for (let i = 0; i < 4; i++) {
    const a0 = (i / 4) * Math.PI * 2 + Math.PI / 4;
    const a1 = ((i + 1) / 4) * Math.PI * 2 + Math.PI / 4;
    for (const hf of [0.25, 0.6]) {
      const hy = (height - tankH) * hf;
      const x0 = Math.cos(a0) * legSpread * (1 - hf * 0.4) * 0.9;
      const z0 = Math.sin(a0) * legSpread * (1 - hf * 0.4) * 0.9;
      const x1 = Math.cos(a1) * legSpread * (1 - hf * 0.4) * 0.9;
      const z1 = Math.sin(a1) * legSpread * (1 - hf * 0.4) * 0.9;
      const bLen = Math.hypot(x1 - x0, z1 - z0);
      const brace = mesh(new THREE.BoxGeometry(0.07, 0.07, bLen), braceMat,
        (x0 + x1) / 2, hy, (z0 + z1) / 2);
      brace.rotation.y = Math.atan2(x1 - x0, z1 - z0);
      group.add(brace);
    }
  }

  // Tank body — more cylinder segments for rounder silhouette
  const tankMat = new THREE.MeshLambertMaterial({ color: 0x9aa0a6 });
  group.add(mesh(new THREE.CylinderGeometry(tankR, tankR, tankH, 20), tankMat, 0, tankY, 0));

  // Rivet bands around the tank (3 bands)
  const rivetBandMat = new THREE.MeshLambertMaterial({ color: 0x5a6570 });
  for (let rb = 0; rb < 3; rb++) {
    const rbY = tankY - tankH / 2 + tankH * ((rb + 1) / 4);
    group.add(mesh(new THREE.CylinderGeometry(tankR + 0.04, tankR + 0.04, 0.08, 20), rivetBandMat,
      0, rbY, 0));
  }

  // Conical roof
  group.add(mesh(new THREE.CylinderGeometry(0.01, tankR, tankR * 0.5, 20), MAT.metalDark,
    0, height + tankR * 0.25, 0));

  // Ladder — thin rungs on one side running up the leg to the tank
  const ladderMat = new THREE.MeshLambertMaterial({ color: 0x4a5560 });
  const ladderX = legSpread * 0.9; // on the east leg
  const rungCount = Math.round(height / 0.45);
  // Ladder rails
  for (const off of [-0.12, 0.12]) {
    group.add(mesh(new THREE.BoxGeometry(0.04, height - 0.5, 0.04), ladderMat,
      ladderX + off, (height - 0.5) / 2, 0));
  }
  // Rungs
  for (let rr = 0; rr < rungCount; rr++) {
    const ry = 0.5 + rr * (height / rungCount);
    group.add(mesh(new THREE.BoxGeometry(0.28, 0.03, 0.03), ladderMat,
      ladderX, ry, 0));
  }

  // Handrail ring at tank base
  group.add(mesh(new THREE.TorusGeometry(tankR + 0.12, 0.04, 5, 20), rivetBandMat,
    0, tankY - tankH / 2 - 0.15, 0));

  colliders.push({
    type: 'capsule',
    a: [0, 0, height - tankH],
    b: [0, 0, height],
    radius: tankR,
  });
  return { group, colliders };
}

// --- 11. bridge / overpass ------------------------------------------------------

// Flat deck on two pillars, spanning along local x. The under-then-over move.
export function createBridge(seed = 1, { span = 14, deckH = 4, width = 4 } = {}) {
  const rng = makeRng(seed);
  const group = new THREE.Group();
  const deckT = 0.4;

  // Deck slab
  group.add(mesh(new THREE.BoxGeometry(span, deckT, width), MAT.metalDark,
    0, deckH + deckT / 2, 0));

  // Side guard rails — more visual detail: top bar + bottom bar + verticals
  const railMat = new THREE.MeshLambertMaterial({ color: 0x888890 });
  for (const zs of [-1, 1]) {
    const rz = zs * (width / 2 - 0.04);
    // Top rail
    group.add(mesh(new THREE.BoxGeometry(span, 0.08, 0.08), railMat,
      0, deckH + deckT + 0.6, rz));
    // Mid rail
    group.add(mesh(new THREE.BoxGeometry(span, 0.06, 0.06), railMat,
      0, deckH + deckT + 0.35, rz));
    // Bottom kick rail
    group.add(mesh(new THREE.BoxGeometry(span, 0.05, 0.05), MAT.metalDark,
      0, deckH + deckT + 0.08, rz));

    // Vertical balusters every 1.5 m
    const balCount = Math.round(span / 1.5);
    for (let b = 0; b <= balCount; b++) {
      const bx = -span / 2 + b * (span / balCount);
      group.add(mesh(new THREE.BoxGeometry(0.06, 0.65, 0.06), railMat,
        bx, deckH + deckT + 0.33, rz));
    }
  }

  // Truss diagonals on each side — visual only
  const trussCount = Math.round(span / 2.5);
  const trussMat = new THREE.MeshLambertMaterial({ color: 0x70787f });
  for (let t = 0; t < trussCount; t++) {
    const tx = -span / 2 + (t + 0.5) * (span / trussCount);
    const trussLen = Math.hypot(span / trussCount, deckH * 0.5);
    for (const zs of [-1, 1]) {
      const rz = zs * (width / 2 - 0.15);
      const diag = mesh(new THREE.BoxGeometry(0.1, trussLen * 0.55, 0.1), trussMat, tx, deckH * 0.75, rz);
      diag.rotation.z = t % 2 === 0 ? 0.5 : -0.5;
      group.add(diag);
    }
  }

  // Pillars — wider at base, concrete texture colour
  const pillarW = 0.8;
  const pillarMat = new THREE.MeshLambertMaterial({ color: 0xb0a898 });
  for (const xs of [-1, 1]) {
    group.add(mesh(new THREE.BoxGeometry(pillarW, deckH, width * 0.8), pillarMat,
      xs * (span / 2 - pillarW / 2), deckH / 2, 0));
    // Pillar base plinth
    group.add(mesh(new THREE.BoxGeometry(pillarW + 0.3, 0.25, width * 0.8 + 0.2), pillarMat,
      xs * (span / 2 - pillarW / 2), 0.125, 0));
    // Pillar cap beam
    group.add(mesh(new THREE.BoxGeometry(pillarW + 0.2, 0.2, width + 0.1), pillarMat,
      xs * (span / 2 - pillarW / 2), deckH - 0.1, 0));
  }

  const box = (x, y, z, hx, hy, hz) => (
    { type: 'box', center: threeToPhys(x, y, z), half: [hx, hz, hy], yaw: 0 }
  );
  return {
    group,
    colliders: [
      box(0, deckH + deckT / 2, 0, span / 2, deckT / 2, width / 2),
      box(0, deckH + deckT + 0.6, -(width / 2 - 0.04), span / 2, 0.04, 0.04),
      box(0, deckH + deckT + 0.6, width / 2 - 0.04, span / 2, 0.04, 0.04),
      box(-(span / 2 - pillarW / 2), deckH / 2, 0, pillarW / 2, deckH / 2, width * 0.4),
      box(span / 2 - pillarW / 2, deckH / 2, 0, pillarW / 2, deckH / 2, width * 0.4),
    ],
  };
}

// --- 12. pipe tunnel --------------------------------------------------------------

// Open-ended horizontal pipe along local z, big enough to fly through.
// Collider: a ring of capsules around the bore so the inside stays hollow.
export function createPipeTunnel(seed = 1, { radius = 1.6, length = 8 } = {}) {
  const rng = makeRng(seed);
  const group = new THREE.Group();
  const wallT = 0.12;

  // Pipe colour varies slightly — old steel tones
  const pipeColors = [0x7a7f85, 0x6f787e, 0x858a8f, 0x7a8070];
  const pipeColor = pipeColors[(seed ^ (seed >>> 4)) % pipeColors.length];
  const pipeMat = new THREE.MeshLambertMaterial({
    color: pipeColor,
    side: THREE.DoubleSide,
  });

  const geo = new THREE.CylinderGeometry(radius + wallT, radius + wallT, length, 24, 1, true);
  const pipe = new THREE.Mesh(geo, pipeMat);
  pipe.rotation.x = Math.PI / 2;
  pipe.position.y = radius + wallT;
  pipe.castShadow = true;
  group.add(pipe);

  // Reinforcing ribs — flat rings around the outside every ~2m
  const ribCount = Math.max(2, Math.floor(length / 2.2));
  const ribMat = new THREE.MeshLambertMaterial({
    color: new THREE.Color(pipeColor).multiplyScalar(0.75),
  });
  for (let ri = 0; ri <= ribCount; ri++) {
    const rz = -length / 2 + ri * (length / ribCount);
    const rib = mesh(
      new THREE.TorusGeometry(radius + wallT + 0.04, 0.055, 6, 24),
      ribMat, 0, radius + wallT, rz,
    );
    rib.rotation.x = Math.PI / 2;
    group.add(rib);
  }

  // Grime / rust streaks — darker rings near the ribs
  // Grime: blend ~65% pipe colour + 35% rust brown (precomputed mix)
  const pc = pipeColor;
  const grimeColor = Math.floor(
    ((pc >> 16 & 0xff) * 0.65 + 0x5a * 0.35) * 0x10000 +
    ((pc >> 8  & 0xff) * 0.65 + 0x40 * 0.35) * 0x100 +
    ((pc       & 0xff) * 0.65 + 0x30 * 0.35)
  );
  const grimeMat = new THREE.MeshLambertMaterial({
    color: grimeColor,
    transparent: true,
    opacity: 0.4,
    side: THREE.DoubleSide,
  });
  const grimeCount = 2 + Math.floor(rng() * 3);
  for (let g = 0; g < grimeCount; g++) {
    const gz = range(rng, -length / 2 + 0.3, length / 2 - 0.3);
    const gh = range(rng, 0.3, 0.8);
    const grimeGeo = new THREE.CylinderGeometry(radius + wallT + 0.01, radius + wallT + 0.01, gh, 18, 1, true);
    const grimeM = new THREE.Mesh(grimeGeo, grimeMat);
    grimeM.rotation.x = Math.PI / 2;
    grimeM.position.set(0, radius + wallT, gz);
    group.add(grimeM);
  }

  const colliders = [];
  const n = 12;
  const cy = radius + wallT;
  for (let i = 0; i < n; i++) {
    const a = (i / n) * Math.PI * 2;
    const x = Math.cos(a) * (radius + wallT / 2);
    const y = cy + Math.sin(a) * (radius + wallT / 2);
    colliders.push({
      type: 'capsule',
      a: threeToPhys(x, y, -length / 2),
      b: threeToPhys(x, y, length / 2),
      radius: (Math.PI * radius) / n,
    });
  }
  return { group, colliders, boreCenterHeight: cy };
}

// --- signpost: "LAUNCH PAD ↑" arrow post at the pad edge ------------------
export function createLaunchSignpost(seed = 1, { postH = 2.2 } = {}) {
  const group = new THREE.Group();
  const postMat = new THREE.MeshLambertMaterial({ color: 0x888880 });
  const boardMat = new THREE.MeshLambertMaterial({ color: 0x22aa44 });
  const arrowMat = new THREE.MeshLambertMaterial({ color: 0xf0f0e8 });
  const boltMat = new THREE.MeshLambertMaterial({ color: 0x555550 });

  // Post (vertical cylinder) — more segments + slight taper
  group.add(new THREE.Mesh(
    new THREE.CylinderGeometry(0.05, 0.08, postH, 8),
    postMat,
  ).translateY(postH / 2));

  // Post base flange
  group.add(new THREE.Mesh(
    new THREE.CylinderGeometry(0.14, 0.14, 0.06, 8),
    postMat,
  ).translateY(0.03));

  // Sign board (flat box at the top of the post)
  const board = new THREE.Mesh(new THREE.BoxGeometry(0.6, 0.28, 0.06), boardMat);
  board.position.set(0, postH - 0.05, 0);
  group.add(board);

  // Board border (slightly darker frame)
  const borderMat = new THREE.MeshLambertMaterial({ color: 0x186830 });
  const border = new THREE.Mesh(new THREE.BoxGeometry(0.64, 0.32, 0.04), borderMat);
  border.position.set(0, postH - 0.05, -0.01);
  group.add(border);

  // Bolts at board corners
  for (const xs of [-1, 1]) for (const ys of [-1, 1]) {
    const bolt = new THREE.Mesh(new THREE.CylinderGeometry(0.018, 0.018, 0.06, 5), boltMat);
    bolt.rotation.x = Math.PI / 2;
    bolt.position.set(xs * 0.26, postH - 0.05 + ys * 0.1, 0.06);
    group.add(bolt);
  }

  // Arrow (thin vertical triangle pointing up in local space)
  const arrowGeo = new THREE.ConeGeometry(0.1, 0.22, 4);
  const arrow = new THREE.Mesh(arrowGeo, arrowMat);
  arrow.position.set(0, postH - 0.05, 0.065);
  arrow.rotation.x = Math.PI / 2;
  group.add(arrow);

  return {
    group,
    colliders: [
      { type: 'capsule', a: [0, 0, 0], b: [0, 0, postH], radius: 0.08 },
    ],
  };
}

// --- 13. streetlight ---------------------------------------------------------------

export function createStreetlight(seed = 1, { height = 6 } = {}) {
  const rng = makeRng(seed);
  const group = new THREE.Group();
  const r = 0.07;

  // Fluted pole base — slightly tapered cone at the bottom
  const baseMat = new THREE.MeshLambertMaterial({ color: 0x505055 });
  group.add(mesh(new THREE.CylinderGeometry(r * 1.8, r * 2.5, 0.6, 8), baseMat, 0, 0.3, 0));
  group.add(mesh(new THREE.CylinderGeometry(r, r * 1.8, 0.4, 8), baseMat, 0, 0.8, 0));

  // Main pole — more segments for rounder silhouette
  group.add(mesh(new THREE.CylinderGeometry(r * 0.75, r, height - 1.0, 10), MAT.metalDark,
    0, 1.0 + (height - 1.0) / 2, 0));

  // Curved arm — two angled segments for a swept look
  const arm1 = mesh(new THREE.CylinderGeometry(0.045, 0.05, 0.9, 6), MAT.metalDark,
    0.3, height + 0.25, 0);
  arm1.rotation.z = -1.0;
  group.add(arm1);
  const arm2 = mesh(new THREE.CylinderGeometry(0.035, 0.045, 0.5, 6), MAT.metalDark,
    0.75, height + 0.55, 0);
  arm2.rotation.z = -0.3;
  group.add(arm2);

  // Lamp housing — more detailed elongated box with visor
  const lampHousingMat = new THREE.MeshLambertMaterial({ color: 0x808080 });
  const head = mesh(new THREE.BoxGeometry(0.65, 0.15, 0.28), lampHousingMat,
    0.95, height + 0.6, 0);
  group.add(head);

  // Lamp visor / shade (slightly darker overhang)
  const visorMat = new THREE.MeshLambertMaterial({ color: 0x606060 });
  group.add(mesh(new THREE.BoxGeometry(0.72, 0.04, 0.32), visorMat,
    0.95, height + 0.69, 0));

  // Emissive lamp face — glowing warm sodium yellow
  const lampGlowMat = new THREE.MeshBasicMaterial({ color: 0xffe680 });
  const lamp = new THREE.Mesh(new THREE.BoxGeometry(0.45, 0.05, 0.2), lampGlowMat);
  lamp.position.set(0.95, height + 0.54, 0);
  group.add(lamp);

  // Lamp end cap (small cylinder)
  group.add(mesh(new THREE.CylinderGeometry(0.07, 0.07, 0.1, 6), lampHousingMat,
    0.62, height + 0.6, 0));

  return {
    group,
    colliders: [
      { type: 'capsule', a: [0, 0, 0], b: [0, 0, height], radius: r },
      { type: 'capsule', a: threeToPhys(0, height, 0), b: threeToPhys(1.1, height + 0.55, 0), radius: 0.08 },
    ],
  };
}
