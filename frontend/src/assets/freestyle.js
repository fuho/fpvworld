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

  // Slightly stained concrete
  const conMat = new THREE.MeshLambertMaterial({ color: 0x9a9488 });

  const sideW = (width - holeW) / 2;         // width of each side slab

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

  return { group, colliders };
}

// --- 25. dive tube (vertical concrete pipe, open bore, dive-in target) ------

// Stood on end, open top and bottom — classic FPV dive challenge.
// Ring of 12 capsules approximates the wall shell; bore is fully open.
// Wall thickness ~0.18 m, slightly rough concrete tint.
export function createDiveTube(seed = 1, { radius = 1.4, height = 4 } = {}) {
  const rng = makeRng(seed);
  const group = new THREE.Group();
  const wallT = 0.18;
  const outerR = radius + wallT;
  // Slight colour variation — weathered concrete
  const tint = Math.floor(range(rng, 0, 12));
  const concreteMat = new THREE.MeshLambertMaterial({
    color: (0xb0ab9f + tint * 0x010101),
    side: THREE.DoubleSide,
  });

  // Main tube wall: open-ended cylinder
  const wallGeo = new THREE.CylinderGeometry(outerR, outerR, height, 24, 1, true);
  const tube = new THREE.Mesh(wallGeo, concreteMat);
  tube.position.y = height / 2;
  tube.castShadow = true;
  tube.receiveShadow = true;
  group.add(tube);

  // Inner bore wall so it reads as thick concrete when looking down
  const boreGeo = new THREE.CylinderGeometry(radius, radius, height, 24, 1, true);
  const bore = new THREE.Mesh(boreGeo, concreteMat);
  bore.position.y = height / 2;
  bore.castShadow = false;
  bore.receiveShadow = true;
  group.add(bore);

  // Rim rings (top and bottom lips add visual mass, ~0.06 m tall)
  const rimH = 0.06;
  for (const yOff of [0, height]) {
    const rim = new THREE.Mesh(
      new THREE.CylinderGeometry(outerR + 0.04, outerR + 0.04, rimH, 24, 1, false),
      concreteMat,
    );
    rim.position.y = yOff + rimH / 2 * (yOff === 0 ? -1 : 1);
    rim.castShadow = true;
    group.add(rim);
  }

  // Colliders: 12 capsule staves around the wall mid-radius; open top+bottom
  const colliders = [];
  const n = 12;
  const staveR = (Math.PI * outerR) / n; // slightly oversized to close shell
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
