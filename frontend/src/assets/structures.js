// Structures world assets.

import * as THREE from 'three';
import { makeRng, range, threeToPhys, mesh, MAT } from './_kit.js';

// --- 2. building (shed/barn with doorway) -------------------------------------

// Doorway(s) are real holes; bigger barns get one in the back wall too, so
// the classic in-one-door-out-the-other line works. `backDoor` overrides.
export function createBuilding(seed = 1, { w = 6, d = 8, wallH = 3, roofH = 1.6, backDoor = null } = {}) {
  const rng = makeRng(seed);
  const group = new THREE.Group();
  const t = 0.24; // wall thickness
  const doorW = range(rng, 1.6, 2.3);
  const doorH = Math.min(wallH - 0.3, range(rng, 2.0, 2.6));
  const through = backDoor ?? w >= 7;
  const colliders = [];
  const cap = (x, y, z, hx, hy, hz) => (
    { type: 'box', center: threeToPhys(x, y, z), half: [hx, hz, hy], yaw: 0 }
  );

  // A wall with a doorway: two segments plus a lintel; the hole is real.
  const doorWall = (zSide) => {
    const segW = (w - doorW) / 2;
    group.add(mesh(new THREE.BoxGeometry(segW, wallH, t), MAT.wall, -(doorW + segW) / 2, wallH / 2, zSide));
    group.add(mesh(new THREE.BoxGeometry(segW, wallH, t), MAT.wall, (doorW + segW) / 2, wallH / 2, zSide));
    group.add(mesh(new THREE.BoxGeometry(doorW, wallH - doorH, t), MAT.wall, 0, doorH + (wallH - doorH) / 2, zSide));
    colliders.push(
      cap(-(doorW + segW) / 2, wallH / 2, zSide, segW / 2, wallH / 2, t / 2),
      cap((doorW + segW) / 2, wallH / 2, zSide, segW / 2, wallH / 2, t / 2),
      cap(0, doorH + (wallH - doorH) / 2, zSide, doorW / 2, (wallH - doorH) / 2, t / 2),
    );
  };
  doorWall(-d / 2);
  if (through) {
    doorWall(d / 2);
  } else {
    group.add(mesh(new THREE.BoxGeometry(w, wallH, t), MAT.wall, 0, wallH / 2, d / 2));
    colliders.push(cap(0, wallH / 2, d / 2, w / 2, wallH / 2, t / 2));
  }
  // Side walls.
  group.add(mesh(new THREE.BoxGeometry(t, wallH, d), MAT.wall, -w / 2, wallH / 2, 0));
  group.add(mesh(new THREE.BoxGeometry(t, wallH, d), MAT.wall, w / 2, wallH / 2, 0));
  colliders.push(
    cap(-w / 2, wallH / 2, 0, t / 2, wallH / 2, d / 2),
    cap(w / 2, wallH / 2, 0, t / 2, wallH / 2, d / 2),
  );

  // Gabled roof: two slabs.
  const slope = Math.hypot(w / 2, roofH);
  const ang = Math.atan2(roofH, w / 2);
  const left = mesh(new THREE.BoxGeometry(slope + 0.3, 0.1, d + 0.6), MAT.roof, -w / 4, wallH + roofH / 2, 0);
  left.rotation.z = ang;
  const right = mesh(new THREE.BoxGeometry(slope + 0.3, 0.1, d + 0.6), MAT.roof, w / 4, wallH + roofH / 2, 0);
  right.rotation.z = -ang;
  group.add(left, right);
  // Gable ends: real triangular prisms matching the roof pitch.
  const gable = new THREE.Shape();
  gable.moveTo(-w / 2, 0);
  gable.lineTo(w / 2, 0);
  gable.lineTo(0, roofH);
  gable.closePath();
  const gableGeo = new THREE.ExtrudeGeometry(gable, { depth: t, bevelEnabled: false });
  gableGeo.translate(0, 0, -t / 2);
  for (const zs of [-1, 1]) {
    group.add(mesh(gableGeo, MAT.wall, 0, wallH, zs * (d / 2)));
  }
  // Gable-end colliders: a few stacked boxes shrinking toward the ridge.
  for (const zs of [-1, 1]) {
    for (let i = 0; i < 3; i++) {
      const y0 = (i / 3) * roofH;
      const y1 = ((i + 1) / 3) * roofH;
      const hw = (w / 2) * (1 - (y0 + y1) / (2 * roofH));
      colliders.push(cap(0, wallH + (y0 + y1) / 2, zs * (d / 2), hw, (y1 - y0) / 2, t / 2));
    }
  }
  // Roof colliders: capsule rails laid down each slope, so landing on (and
  // sliding off) the roof follows the actual pitch instead of a flat box.
  const rails = 4;
  const railR = (slope / rails) * 0.55;
  for (let i = 0; i <= rails; i++) {
    const f = i / rails;
    const x = (w / 2 + 0.15) * (1 - f);
    // Axis sunk by the radius so the capsule tops out at the roof plane.
    const y = wallH + roofH * f + 0.08 - railR;
    for (const xs of [-1, 1]) {
      colliders.push({
        type: 'capsule',
        a: threeToPhys(xs * x, y, -(d / 2 + 0.3)),
        b: threeToPhys(xs * x, y, d / 2 + 0.3),
        radius: railR,
      });
      if (x < 0.01) break; // ridge rail once, not twice
    }
  }

  return { group, colliders };
}

// --- 6. shipping container ----------------------------------------------------

// Container color palette: red, blue, green, tan, grey, white, orange, dark-brown.
const CONTAINER_COLORS = [0xb3503e, 0x3e6fb3, 0x4a7c3f, 0xc4a35a, 0x737b82, 0xcfccca, 0xc8621a, 0x5c3d2e];

export function createContainer(seed = 1, _opts = {}) {
  const rng = makeRng(seed);
  // Standard 20ft: 6.06 x 2.44 x 2.59 m.
  const w = 2.44, h = 2.59, len = 6.06;
  const group = new THREE.Group();
  // Pick from the wider palette so a depot reads as a real yard, not two tones.
  const bodyColor = CONTAINER_COLORS[(seed ^ (seed >>> 3)) % CONTAINER_COLORS.length];
  const matBody = new THREE.MeshLambertMaterial({ color: bodyColor });

  // Main body — slightly inset from the rails so corrugation pops.
  group.add(mesh(new THREE.BoxGeometry(w - 0.06, h - 0.08, len - 0.04), matBody, 0, h / 2, 0));

  // Corrugation: 16 crisp ribs per long side, proud of the panel face.
  // Ribs are slightly narrower than the rib pitch so the shadow gap reads.
  const ribCount = 16;
  const ribPitch = (len - 0.2) / ribCount;
  const ribW = ribPitch * 0.55;
  const ribProtrude = 0.06;
  const ribMat = new THREE.MeshLambertMaterial({
    color: new THREE.Color(bodyColor).multiplyScalar(0.88),
  });
  for (let i = 0; i < ribCount; i++) {
    const z = -len / 2 + 0.1 + (i + 0.5) * ribPitch;
    for (const xs of [-1, 1]) {
      group.add(mesh(new THREE.BoxGeometry(ribProtrude, h * 0.94, ribW), ribMat,
        xs * (w / 2 - 0.01 + ribProtrude / 2), h / 2, z));
    }
  }

  // Corner castings (ISO corner blocks) — distinctly darker metal.
  for (const xs of [-1, 1]) {
    for (const zs of [-1, 1]) {
      for (const ys of [0.08, h - 0.08]) {
        group.add(mesh(new THREE.BoxGeometry(0.18, 0.18, 0.18), MAT.metalDark,
          xs * (w / 2 - 0.01), ys, zs * (len / 2 - 0.01)));
      }
      // Full-height corner post connecting top and bottom castings.
      group.add(mesh(new THREE.BoxGeometry(0.12, h, 0.12), MAT.metalDark,
        xs * (w / 2 - 0.02), h / 2, zs * (len / 2 - 0.02)));
    }
    // Top and bottom rails.
    for (const ys of [0.04, h - 0.04]) {
      group.add(mesh(new THREE.BoxGeometry(0.08, 0.08, len - 0.16), MAT.metalDark,
        xs * (w / 2 - 0.02), ys, 0));
    }
  }
  // Top and bottom cross-members (centre sill).
  for (const ys of [0.04, h - 0.04]) {
    group.add(mesh(new THREE.BoxGeometry(w - 0.12, 0.08, 0.08), MAT.metalDark, 0, ys, 0));
  }

  // Door end (+z): two full-panel leaves with vertical locking rods and cam
  // handles visible from outside.
  for (const xs of [-1, 1]) {
    group.add(mesh(new THREE.BoxGeometry(w / 2 - 0.08, h * 0.92, 0.07), matBody,
      xs * (w - 0.08) / 4, h / 2, len / 2 + 0.035));
    // Two locking rods per leaf.
    for (const bx of [0.22, 0.72]) {
      group.add(mesh(new THREE.BoxGeometry(0.045, h * 0.88, 0.05), MAT.metalDark,
        xs * (w / 2 - 0.06) * bx, h / 2, len / 2 + 0.08));
    }
    // Cam handle.
    group.add(mesh(new THREE.BoxGeometry(0.14, 0.05, 0.07), MAT.metalDark,
      xs * (w / 2) * 0.48, h * 0.44, len / 2 + 0.1));
  }

  return {
    group,
    colliders: [
      { type: 'box', center: [0, 0, h / 2], half: [w / 2, len / 2, h / 2], yaw: 0 },
    ],
    size: { w, h, len },
  };
}

// --- 7. parked car ------------------------------------------------------------

export function createCar(seed = 1, _opts = {}) {
  const rng = makeRng(seed);
  const group = new THREE.Group();
  const w = 1.8, len = 4.4, bodyH = 0.7, cabinH = 0.55, clear = 0.25;
  const body = mesh(new THREE.BoxGeometry(w, bodyH, len), MAT.car, 0, clear + bodyH / 2, 0);
  const cabin = mesh(new THREE.BoxGeometry(w * 0.88, cabinH, len * 0.5), MAT.glassDark, 0, clear + bodyH + cabinH / 2, -len * 0.05);
  group.add(body, cabin);
  const wheelGeo = new THREE.CylinderGeometry(0.32, 0.32, 0.22, 12);
  for (const zs of [-1, 1]) for (const xs of [-1, 1]) {
    const wheel = mesh(wheelGeo, MAT.tire, xs * (w / 2 - 0.05), 0.32, zs * len * 0.32);
    wheel.rotation.z = Math.PI / 2;
    group.add(wheel);
  }
  group.rotation.y = rng() * 0; // placement decides heading; seed reserved for color variants
  const topH = clear + bodyH + cabinH;
  return {
    group,
    colliders: [
      { type: 'box', center: [0, 0, (clear + bodyH) / 2 + clear / 2], half: [w / 2, len / 2, bodyH / 2 + clear / 2], yaw: 0 },
      { type: 'box', center: [0, len * 0.05, clear + bodyH + cabinH / 2], half: [w * 0.44, len * 0.25, cabinH / 2], yaw: 0 },
    ],
    topHeight: topH,
  };
}
