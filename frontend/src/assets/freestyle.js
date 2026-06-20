// Freestyle world assets.

import * as THREE from 'three';
import { makeRng, range, threeToPhys, mesh, MAT } from './_kit.js';

// --- 24. bando wall (abandoned concrete with a dive-hole) ---------------------

// Five box colliders frame the hole: left slab, right slab, bottom lintel,
// top lintel — the hole itself has NO collider so pilots can fly through.
// A fifth thin box caps the top edge. Hole is centred left-right and sits
// ~1 m off the ground for a low dive-gate feel.
export function createBandoWall(seed = 1, { width = 8, height = 5, holeW = 2, holeH = 2 } = {}) {
  const rng = makeRng(seed);
  const t = range(rng, 0.22, 0.30);          // wall thickness (varies per ruin)
  const holeY = range(rng, 0.9, 1.4);        // hole bottom height above ground
  const group = new THREE.Group();
  const colliders = [];

  // Aged, weathered concrete — pick from a small palette of stained greys
  const concretePalette = [0x9a9488, 0x908880, 0xa09a8e, 0x88857c, 0x9a9282, 0x9c9590];
  const baseColor = concretePalette[Math.floor(rng() * concretePalette.length)];
  const conMat = new THREE.MeshLambertMaterial({ color: baseColor });

  // Darker stain / shadow at the base
  const baseMat = new THREE.MeshLambertMaterial({
    color: new THREE.Color(baseColor).multiplyScalar(0.75),
  });

  const sideW = (width - holeW) / 2;

  // Left slab
  group.add(mesh(new THREE.BoxGeometry(sideW, height, t), conMat,
    -(holeW / 2 + sideW / 2), height / 2, 0));
  colliders.push({ type: 'box',
    center: threeToPhys(-(holeW / 2 + sideW / 2), height / 2, 0),
    half: [sideW / 2, t / 2, height / 2], yaw: 0 });

  // Right slab
  group.add(mesh(new THREE.BoxGeometry(sideW, height, t), conMat,
    holeW / 2 + sideW / 2, height / 2, 0));
  colliders.push({ type: 'box',
    center: threeToPhys(holeW / 2 + sideW / 2, height / 2, 0),
    half: [sideW / 2, t / 2, height / 2], yaw: 0 });

  // Sill (below hole)
  group.add(mesh(new THREE.BoxGeometry(holeW, holeY, t), conMat,
    0, holeY / 2, 0));
  colliders.push({ type: 'box',
    center: threeToPhys(0, holeY / 2, 0),
    half: [holeW / 2, t / 2, holeY / 2], yaw: 0 });

  // Lintel (above hole)
  const lintelH = height - holeY - holeH;
  group.add(mesh(new THREE.BoxGeometry(holeW, lintelH, t), conMat,
    0, holeY + holeH + lintelH / 2, 0));
  colliders.push({ type: 'box',
    center: threeToPhys(0, holeY + holeH + lintelH / 2, 0),
    half: [holeW / 2, t / 2, lintelH / 2], yaw: 0 });

  // Top cap (thin horizontal slab along the full crest for roof-riding)
  const capH = range(rng, 0.08, 0.14);
  group.add(mesh(new THREE.BoxGeometry(width + 0.04, capH, t + 0.06), conMat,
    0, height + capH / 2, 0));
  colliders.push({ type: 'box',
    center: threeToPhys(0, height + capH / 2, 0),
    half: [(width + 0.04) / 2, (t + 0.06) / 2, capH / 2], yaw: 0 });

  // === Visual polish ===

  // Rebar stubs exposed at the top — vertical steel rods poking up from crest
  const rebarMat = new THREE.MeshLambertMaterial({ color: 0x7a4a2a });
  const rebarCount = 3 + Math.floor(rng() * 4);
  for (let rb = 0; rb < rebarCount; rb++) {
    const rx = range(rng, -width / 2 + 0.3, width / 2 - 0.3);
    // Skip the hole zone
    if (Math.abs(rx) < holeW / 2 + 0.1) continue;
    const rlen = range(rng, 0.15, 0.45);
    const rbar = mesh(new THREE.CylinderGeometry(0.015, 0.015, rlen, 4), rebarMat,
      rx, height + capH + rlen / 2, 0);
    rbar.rotation.z = range(rng, -0.2, 0.2); // slight random lean
    group.add(rbar);
  }

  // Crack lines — thin dark strips on the slab faces (visual only)
  const crackMat = new THREE.MeshLambertMaterial({
    color: new THREE.Color(baseColor).multiplyScalar(0.5),
    transparent: true,
    opacity: 0.7,
  });
  const crackCount = 2 + Math.floor(rng() * 4);
  for (let ck = 0; ck < crackCount; ck++) {
    const cx = range(rng, -width / 2 + 0.4, width / 2 - 0.4);
    const cy = range(rng, 0.3, height * 0.85);
    const cl = range(rng, 0.4, 1.8);
    const ca = range(rng, -0.6, 0.6); // angle from vertical
    // Skip if in front of the hole gap
    if (Math.abs(cx) < holeW / 2 && cy > holeY && cy < holeY + holeH) continue;
    const crack = mesh(new THREE.BoxGeometry(0.025, cl, t + 0.01), crackMat,
      cx, cy, 0);
    crack.rotation.z = ca;
    group.add(crack);
  }

  // Stain / water run-off streaks on the bottom section
  const streakMat = new THREE.MeshLambertMaterial({
    color: new THREE.Color(baseColor).multiplyScalar(0.55),
    transparent: true,
    opacity: 0.4,
  });
  const streakCount = 3 + Math.floor(rng() * 4);
  for (let sk = 0; sk < streakCount; sk++) {
    const sx = range(rng, -width / 2 + 0.3, width / 2 - 0.3);
    if (Math.abs(sx) < holeW / 2) continue;
    const sl = range(rng, 0.5, 2.0);
    const sw = range(rng, 0.03, 0.09);
    const sy = range(rng, sl / 2, height - sl / 2);
    group.add(mesh(new THREE.BoxGeometry(sw, sl, t + 0.015), streakMat, sx, sy, 0));
  }

  // Hole-edge reveals — thin lips inside the opening framing the bore
  const holeRevealMat = new THREE.MeshLambertMaterial({
    color: new THREE.Color(baseColor).multiplyScalar(0.6),
  });
  const revealD = t * 0.6;
  // Side reveals
  for (const xs of [-1, 1]) {
    group.add(mesh(new THREE.BoxGeometry(revealD, holeH, 0.06), holeRevealMat,
      xs * (holeW / 2) - xs * revealD / 2, holeY + holeH / 2, -t / 2 - 0.03));
  }
  // Bottom and top reveals
  group.add(mesh(new THREE.BoxGeometry(holeW, revealD, 0.06), holeRevealMat,
    0, holeY + revealD / 2, -t / 2 - 0.03));
  group.add(mesh(new THREE.BoxGeometry(holeW, revealD, 0.06), holeRevealMat,
    0, holeY + holeH - revealD / 2, -t / 2 - 0.03));

  return { group, colliders };
}

// --- 25. dive tube (vertical concrete pipe, open bore, dive-in target) ------

// Stood on end, open top and bottom — classic FPV dive challenge.
// Ring of 12 capsules approximates the wall shell; bore is fully open.
export function createDiveTube(seed = 1, { radius = 1.4, height = 4 } = {}) {
  const rng = makeRng(seed);
  const group = new THREE.Group();
  const wallT = 0.18;
  const outerR = radius + wallT;

  // Slight colour variation — weathered concrete
  const tint = Math.floor(range(rng, 0, 12));
  const baseColor = new THREE.Color(0xb0ab9f + tint * 0x010101);
  const concreteMat = new THREE.MeshLambertMaterial({
    color: baseColor,
    side: THREE.DoubleSide,
  });
  const innerMat = new THREE.MeshLambertMaterial({
    color: new THREE.Color(baseColor).multiplyScalar(0.75),
    side: THREE.DoubleSide,
  });

  // Main tube wall: open-ended cylinder — more segments for rounder look
  const wallGeo = new THREE.CylinderGeometry(outerR, outerR, height, 28, 1, true);
  const tube = new THREE.Mesh(wallGeo, concreteMat);
  tube.position.y = height / 2;
  tube.castShadow = true;
  tube.receiveShadow = true;
  group.add(tube);

  // Inner bore wall — darker so it reads as thick concrete when looking down
  const boreGeo = new THREE.CylinderGeometry(radius, radius, height, 28, 1, true);
  const bore = new THREE.Mesh(boreGeo, innerMat);
  bore.position.y = height / 2;
  bore.castShadow = false;
  bore.receiveShadow = true;
  group.add(bore);

  // Rim rings (top and bottom lips) — thicker and more prominent
  const rimH = 0.1;
  for (const yOff of [0, height]) {
    // Outer rim
    const outerRim = new THREE.Mesh(
      new THREE.CylinderGeometry(outerR + 0.07, outerR + 0.07, rimH, 28, 1, false),
      concreteMat,
    );
    outerRim.position.y = yOff + rimH / 2 * (yOff === 0 ? -1 : 1);
    outerRim.castShadow = true;
    group.add(outerRim);

    // Top flat annulus cap — very thin open cylinder to show the wall cross-section
    const topCap = new THREE.Mesh(
      new THREE.CylinderGeometry(outerR + 0.06, outerR + 0.06, 0.04, 28, 1, false),
      concreteMat,
    );
    topCap.position.y = yOff + (yOff === 0 ? -rimH : rimH);
    group.add(topCap);
  }

  // Wear lines / horizontal crack bands
  const wearMat = new THREE.MeshLambertMaterial({
    color: new THREE.Color(baseColor).multiplyScalar(0.55),
    transparent: true,
    opacity: 0.5,
    side: THREE.DoubleSide,
  });
  const wearCount = 2 + Math.floor(rng() * 3);
  for (let w = 0; w < wearCount; w++) {
    const wy = range(rng, height * 0.1, height * 0.9);
    const wh = range(rng, 0.04, 0.1);
    const wearRing = new THREE.Mesh(
      new THREE.CylinderGeometry(outerR + 0.01, outerR + 0.01, wh, 24, 1, true),
      wearMat,
    );
    wearRing.position.y = wy;
    group.add(wearRing);
  }

  // Moss patches — darker green blobs on the lower exterior
  if (rng() > 0.3) {
    const mossMat = new THREE.MeshLambertMaterial({
      color: 0x4a6638,
      transparent: true,
      opacity: 0.55,
      side: THREE.DoubleSide,
    });
    const mossH = range(rng, 0.4, 1.2);
    const mossRing = new THREE.Mesh(
      new THREE.CylinderGeometry(outerR + 0.01, outerR + 0.01, mossH, 16, 1, true),
      mossMat,
    );
    mossRing.position.y = mossH / 2;
    // Partial arc (partial rotation scale won't work on cylinder easily — just use it)
    group.add(mossRing);
  }

  // Colliders: 12 capsule staves around the wall mid-radius; open top+bottom
  const colliders = [];
  const n = 12;
  const staveR = (Math.PI * outerR) / n;
  const midR = radius + wallT / 2;
  for (let i = 0; i < n; i++) {
    const a = (i / n) * Math.PI * 2;
    const cx = Math.cos(a) * midR;
    const cz = Math.sin(a) * midR;
    colliders.push({
      type: 'capsule',
      a: threeToPhys(cx, 0,      cz),
      b: threeToPhys(cx, height, cz),
      radius: staveR,
    });
  }

  return { group, colliders };
}
