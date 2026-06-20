// Structures world assets.

import * as THREE from 'three';
import { makeRng, range, threeToPhys, mesh, MAT } from './_kit.js';

// ---------------------------------------------------------------------------
// Internal geometry helpers
// ---------------------------------------------------------------------------

/**
 * Build a thick hollow wall panel with a rectangular hole cut from a given
 * Z-face center position. Returns an array of THREE.Mesh objects to add to
 * a group. The wall grows inward by `thickness` so the OUTER face stays at
 * the given Z position and the inner face is at zFace ± thickness (inward).
 *
 * holeX, holeY, holeW, holeH: centre and size of the rectangular hole in
 * the plane (use NaN/0 for no hole). wallW and wallH describe the full
 * panel extents. inwardSign is +1 or -1: direction that "inward" means.
 *
 * Returns { meshes: Mesh[], holeX, holeY, holeW, holeH }
 * (geometry only, callers position them).
 */
function thickWallPanel(mat, wallW, wallH, thickness, zFace, inwardSign,
  holeX = NaN, holeY = NaN, holeW = 0, holeH = 0) {
  const meshes = [];
  const zCenter = zFace + inwardSign * thickness / 2;
  const hasHole = !isNaN(holeX) && holeW > 0 && holeH > 0;

  if (!hasHole) {
    meshes.push(mesh(
      new THREE.BoxGeometry(wallW, wallH, thickness),
      mat, 0, wallH / 2, zCenter,
    ));
    return meshes;
  }

  // Left of hole
  const leftW = wallW / 2 - holeW / 2 - holeX;
  if (leftW > 0.001) {
    meshes.push(mesh(
      new THREE.BoxGeometry(leftW, wallH, thickness),
      mat, holeX - holeW / 2 - leftW / 2, wallH / 2, zCenter,
    ));
  }
  // Right of hole
  const rightW = wallW / 2 - holeW / 2 + holeX;
  if (rightW > 0.001) {
    meshes.push(mesh(
      new THREE.BoxGeometry(rightW, wallH, thickness),
      mat, holeX + holeW / 2 + rightW / 2, wallH / 2, zCenter,
    ));
  }
  // Below hole
  if (holeY > 0.001) {
    meshes.push(mesh(
      new THREE.BoxGeometry(holeW, holeY, thickness),
      mat, holeX, holeY / 2, zCenter,
    ));
  }
  // Above hole (lintel)
  const aboveH = wallH - holeY - holeH;
  if (aboveH > 0.001) {
    meshes.push(mesh(
      new THREE.BoxGeometry(holeW, aboveH, thickness),
      mat, holeX, holeY + holeH + aboveH / 2, zCenter,
    ));
  }
  // Sill face (inner reveal strip at base of hole)
  meshes.push(mesh(
    new THREE.BoxGeometry(holeW, thickness, thickness),
    mat, holeX, holeY, zFace + inwardSign * thickness,
  ));
  return meshes;
}

// --- 2. building (shed/barn with doorway) -------------------------------------

// Doorway(s) are real holes; bigger barns get one in the back wall too, so
// the classic in-one-door-out-the-other line works. `backDoor` overrides.
export function createBuilding(seed = 1, { w = 6, d = 8, wallH = 3, roofH = 1.6, backDoor = null } = {}) {
  const rng = makeRng(seed);
  const group = new THREE.Group();
  const t = 0.24; // wall thickness (PRESERVED — collider system relies on this)
  const doorW = range(rng, 1.6, 2.3);
  const doorH = Math.min(wallH - 0.3, range(rng, 2.0, 2.6));
  const through = backDoor ?? w >= 7;
  const colliders = [];
  const cap = (x, y, z, hx, hy, hz) => (
    { type: 'box', center: threeToPhys(x, y, z), half: [hx, hz, hy], yaw: 0 }
  );

  // Seeded weathering variation: slight colour tint per building instance.
  const weatherOffset = Math.floor(range(rng, -12, 12));
  const baseWallColor = 0xc9b8a0;
  const r0 = (baseWallColor >> 16 & 0xff) + weatherOffset;
  const g0 = (baseWallColor >> 8  & 0xff) + weatherOffset;
  const b0 = (baseWallColor       & 0xff) + weatherOffset;
  const clamp8 = v => Math.max(0, Math.min(255, v));
  const wallColor = (clamp8(r0) << 16) | (clamp8(g0) << 8) | clamp8(b0);
  const matWall = new THREE.MeshLambertMaterial({ color: wallColor });

  // Door-frame wood trim
  const frameMat = new THREE.MeshLambertMaterial({ color: 0x8a6f4d });
  const frameT = 0.06;
  const frameD = t + 0.04;

  // A wall with a doorway: two segments plus a lintel; the hole is real.
  // Walls now have REAL THICKNESS using thickWallPanel (grows inward).
  const doorWall = (zSide) => {
    const inwardSign = zSide < 0 ? 1 : -1; // inward = away from exterior face
    const segW = (w - doorW) / 2;

    // Left segment (no hole)
    group.add(mesh(new THREE.BoxGeometry(segW, wallH, t), matWall,
      -(doorW + segW) / 2, wallH / 2, zSide));
    group.add(mesh(new THREE.BoxGeometry(segW, wallH, t * 0.7), matWall,
      -(doorW + segW) / 2, wallH / 2, zSide + inwardSign * t * 0.65));

    // Right segment (no hole)
    group.add(mesh(new THREE.BoxGeometry(segW, wallH, t), matWall,
      (doorW + segW) / 2, wallH / 2, zSide));
    group.add(mesh(new THREE.BoxGeometry(segW, wallH, t * 0.7), matWall,
      (doorW + segW) / 2, wallH / 2, zSide + inwardSign * t * 0.65));

    // Lintel above door (outer face)
    group.add(mesh(new THREE.BoxGeometry(doorW, wallH - doorH, t), matWall,
      0, doorH + (wallH - doorH) / 2, zSide));
    // Lintel inner reveal (thicker strip spanning door width)
    group.add(mesh(new THREE.BoxGeometry(doorW, wallH - doorH, t * 0.7), matWall,
      0, doorH + (wallH - doorH) / 2, zSide + inwardSign * t * 0.65));
    // Door sill / threshold plate
    group.add(mesh(new THREE.BoxGeometry(doorW, t * 0.5, t), frameMat,
      0, t * 0.25, zSide));

    // Colliders unchanged (same as original)
    colliders.push(
      cap(-(doorW + segW) / 2, wallH / 2, zSide, segW / 2, wallH / 2, t / 2),
      cap((doorW + segW) / 2, wallH / 2, zSide, segW / 2, wallH / 2, t / 2),
      cap(0, doorH + (wallH - doorH) / 2, zSide, doorW / 2, (wallH - doorH) / 2, t / 2),
    );

    // Door frame reveal — thin strips framing the opening
    // Vertical jambs (outer)
    for (const xs of [-1, 1]) {
      group.add(mesh(new THREE.BoxGeometry(frameT, doorH, frameD), frameMat,
        xs * doorW / 2, doorH / 2, zSide));
    }
    // Horizontal lintel reveal
    group.add(mesh(new THREE.BoxGeometry(doorW + frameT * 2, frameT, frameD), frameMat,
      0, doorH, zSide));

    // Vertical jambs (inner face, offset inward for depth feel)
    for (const xs of [-1, 1]) {
      group.add(mesh(new THREE.BoxGeometry(frameT, doorH, frameT), frameMat,
        xs * doorW / 2, doorH / 2, zSide + inwardSign * (t + 0.01)));
    }
  };

  doorWall(-d / 2);
  if (through) {
    doorWall(d / 2);
  } else {
    // Solid back wall with real thickness (outer face + inner face)
    group.add(mesh(new THREE.BoxGeometry(w, wallH, t), matWall, 0, wallH / 2, d / 2));
    group.add(mesh(new THREE.BoxGeometry(w, wallH, t * 0.7), matWall, 0, wallH / 2, d / 2 - t * 0.65));
    colliders.push(cap(0, wallH / 2, d / 2, w / 2, wallH / 2, t / 2));

    // Windows in the back wall — two narrow openings with sills
    const winW = 0.7, winH = 0.9;
    const winSill = wallH * 0.45;
    const winMat = new THREE.MeshLambertMaterial({ color: 0x1a2530, transparent: true, opacity: 0.55 });
    for (const xs of [-1, 1]) {
      const wx = xs * w * 0.25;
      // glass pane
      group.add(mesh(new THREE.BoxGeometry(winW, winH, 0.05), winMat, wx, winSill + winH / 2, d / 2 - 0.01));
      // window sill ledge (proud of wall — extra wide for drainage drip)
      group.add(mesh(new THREE.BoxGeometry(winW + 0.10, 0.07, 0.14), MAT.wood, wx, winSill, d / 2 + 0.06));
      // window head (lintel strip above glass)
      group.add(mesh(new THREE.BoxGeometry(winW + 0.06, 0.06, 0.10), matWall,
        wx, winSill + winH + 0.03, d / 2 + 0.04));
      // inner sill reveal (depth strip inside jamb)
      group.add(mesh(new THREE.BoxGeometry(winW, 0.05, t * 0.8), MAT.wood,
        wx, winSill, d / 2 - t * 0.4));
    }
  }

  // Side walls with REAL THICKNESS: outer face at ±w/2, inner face ±(w/2 - t).
  for (const xs of [-1, 1]) {
    const xFace = xs * w / 2;
    const xInner = xFace - xs * t; // inner face position (grows inward)
    // Outer face (same as original single plane)
    group.add(mesh(new THREE.BoxGeometry(t, wallH, d), matWall, xFace, wallH / 2, 0));
    // Inner face
    group.add(mesh(new THREE.BoxGeometry(t * 0.7, wallH, d), matWall, xInner + xs * t * 0.35, wallH / 2, 0));
  }
  // Colliders unchanged
  colliders.push(
    cap(-w / 2, wallH / 2, 0, t / 2, wallH / 2, d / 2),
    cap(w / 2, wallH / 2, 0, t / 2, wallH / 2, d / 2),
  );

  // Side-wall windows — 1–2 per side with concrete sills
  const sideWinCount = w > 6 ? 2 : 1;
  const sideWinMat = new THREE.MeshLambertMaterial({ color: 0x1a2530, transparent: true, opacity: 0.55 });
  const sideWinW = 0.9, sideWinH = 0.85;
  const sideWinSill = wallH * 0.42;
  for (const xs of [-1, 1]) {
    const wallX = xs * w / 2;
    for (let sw = 0; sw < sideWinCount; sw++) {
      const offset = sideWinCount === 1 ? 0 : ((sw - 0.5) * d * 0.38);
      // glass
      group.add(mesh(new THREE.BoxGeometry(0.05, sideWinH, sideWinW), sideWinMat,
        wallX - xs * 0.01, sideWinSill + sideWinH / 2, offset));
      // sill ledge (slightly proud for drip edge)
      group.add(mesh(new THREE.BoxGeometry(0.16, 0.07, sideWinW + 0.12), MAT.wood,
        wallX + xs * 0.07, sideWinSill, offset));
      // concrete lintel above window
      group.add(mesh(new THREE.BoxGeometry(0.12, 0.08, sideWinW + 0.16), matWall,
        wallX + xs * 0.05, sideWinSill + sideWinH + 0.04, offset));
      // inner sill (depth strip on inside face)
      group.add(mesh(new THREE.BoxGeometry(0.06, 0.05, sideWinW), MAT.wood,
        wallX - xs * (t * 0.5 + 0.02), sideWinSill, offset));
    }
  }

  // Base plinth: a thin concrete strip at ground level wrapping the perimeter.
  // Purely visual — no collider impact, inset within existing footprint.
  const plinthH = 0.18;
  const plinthT = t * 1.2; // slightly proud of wall face but within footprint
  const plinthMat = new THREE.MeshLambertMaterial({ color: 0xa09080 });
  // Front + back plinth strips
  for (const zs of [-1, 1]) {
    group.add(mesh(new THREE.BoxGeometry(w + plinthT * 0.2, plinthH, plinthT), plinthMat,
      0, plinthH / 2, zs * d / 2));
  }
  // Side plinth strips
  for (const xs of [-1, 1]) {
    group.add(mesh(new THREE.BoxGeometry(plinthT, plinthH, d), plinthMat,
      xs * w / 2, plinthH / 2, 0));
  }

  // Gabled roof: two slabs with more visual trim.
  const slope = Math.hypot(w / 2, roofH);
  const ang = Math.atan2(roofH, w / 2);

  // Roof panels — slightly different material tone (worn terracotta)
  const roofMat = new THREE.MeshLambertMaterial({ color: 0x8a3b2b });
  const roofRidgeMat = new THREE.MeshLambertMaterial({ color: 0x6a2a1a });

  // Eave overhang and fascia: the roof slabs extend past the wall (d + 0.6 already)
  // Add fascia board along the eave edge (bottom of each slope)
  const fasiaMat = new THREE.MeshLambertMaterial({ color: 0x7a5f40 });
  const eaveOverhang = 0.30; // how far eave projects past wall end

  const left = mesh(new THREE.BoxGeometry(slope + 0.3, 0.1, d + 0.6), roofMat, -w / 4, wallH + roofH / 2, 0);
  left.rotation.z = ang;
  const right = mesh(new THREE.BoxGeometry(slope + 0.3, 0.1, d + 0.6), roofMat, w / 4, wallH + roofH / 2, 0);
  right.rotation.z = -ang;
  group.add(left, right);

  // Ridge cap beam
  group.add(mesh(new THREE.BoxGeometry(0.16, 0.18, d + 0.6), roofRidgeMat, 0, wallH + roofH + 0.06, 0));

  // Fascia boards along eave edges (horizontal boards under slope bottom edge)
  // Positioned along the long axis at each eave (left/right slope bottom)
  const eaveFasciaY = wallH + 0.06;
  const eaveFasciaW = 0.12;
  for (const xs of [-1, 1]) {
    const fasciaX = xs * (w / 2 + eaveOverhang * 0.5);
    group.add(mesh(new THREE.BoxGeometry(eaveFasciaW, 0.18, d + 0.6), fasiaMat,
      fasciaX, eaveFasciaY, 0));
  }
  // Fascia at gable ends (short boards across the roof width, perpendicular to ridge)
  const gableFasciaZ = (d / 2) + eaveOverhang * 0.5;
  for (const zs of [-1, 1]) {
    group.add(mesh(new THREE.BoxGeometry(w + eaveOverhang, 0.15, eaveFasciaW), fasiaMat,
      0, eaveFasciaY, zs * gableFasciaZ));
  }

  // Roof tile seams — thin horizontal lines across each slope (visual only)
  const tileRows = Math.round(slope / 0.35);
  const tileMat = new THREE.MeshLambertMaterial({ color: 0x7a3525 });
  for (let tr = 1; tr < tileRows; tr++) {
    const frac = tr / tileRows;
    for (const xs of [-1, 1]) {
      const sW = (w / 2 + 0.15) * (1 - frac);
      const sY = wallH + roofH * frac + 0.08;
      const seam = mesh(new THREE.BoxGeometry(0.05, 0.05, d + 0.6), tileMat, xs * sW, sY + 0.05, 0);
      group.add(seam);
    }
  }

  // Gable ends: real triangular prisms matching the roof pitch.
  // The extrude places the triangle centered on z, then we translate it to ±d/2.
  // The gable face is flush with the wall outer face; the back face is t inward.
  const gable = new THREE.Shape();
  gable.moveTo(-w / 2, 0);
  gable.lineTo(w / 2, 0);
  gable.lineTo(0, roofH);
  gable.closePath();
  const gableGeo = new THREE.ExtrudeGeometry(gable, { depth: t, bevelEnabled: false });
  gableGeo.translate(0, 0, -t / 2);
  for (const zs of [-1, 1]) {
    group.add(mesh(gableGeo, matWall, 0, wallH, zs * (d / 2)));
  }

  // Downpipe (drainpipe) on one corner — purely visual
  const downpipeMat = new THREE.MeshLambertMaterial({ color: 0x6a6a6a });
  const dpX = -w / 2 - 0.04;
  group.add(mesh(new THREE.CylinderGeometry(0.05, 0.05, wallH + roofH * 0.5, 6), downpipeMat,
    dpX, (wallH + roofH * 0.5) / 2, -d / 2 + 0.3));
  // Elbow at base
  group.add(mesh(new THREE.BoxGeometry(0.22, 0.09, 0.09), downpipeMat, dpX + 0.1, 0.22, -d / 2 + 0.3));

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

  // Roof corrugation ribs (horizontal, running along length)
  const roofRibCount = 5;
  const roofRibPitch = (w - 0.12) / roofRibCount;
  const roofRibMat = new THREE.MeshLambertMaterial({
    color: new THREE.Color(bodyColor).multiplyScalar(0.78),
  });
  for (let i = 0; i < roofRibCount; i++) {
    const rx = -w / 2 + 0.06 + (i + 0.5) * roofRibPitch;
    group.add(mesh(new THREE.BoxGeometry(roofRibPitch * 0.6, 0.03, len - 0.1), roofRibMat,
      rx, h + 0.015, 0));
  }

  // Corner castings (ISO corner blocks) — distinctly darker metal.
  for (const xs of [-1, 1]) {
    for (const zs of [-1, 1]) {
      for (const ys of [0.08, h - 0.08]) {
        group.add(mesh(new THREE.BoxGeometry(0.18, 0.18, 0.18), MAT.metalDark,
          xs * (w / 2 - 0.01), ys, zs * (len / 2 - 0.01)));
        // ISO slot hole visual (a tiny inset disc to suggest the oval lifting hole)
        const slotMat = new THREE.MeshLambertMaterial({ color: 0x111111 });
        const slot = mesh(new THREE.CylinderGeometry(0.05, 0.05, 0.04, 8), slotMat,
          xs * (w / 2 - 0.01), ys, zs * (len / 2 - 0.01));
        slot.rotation.z = Math.PI / 2;
        group.add(slot);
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
  // handles visible from outside. Each leaf gets seeded dent/crease lines.
  const dentsPerLeaf = 2 + Math.floor(rng() * 3); // 2–4 dents
  const dentMat = new THREE.MeshLambertMaterial({
    color: new THREE.Color(bodyColor).multiplyScalar(0.72),
  });
  for (const xs of [-1, 1]) {
    group.add(mesh(new THREE.BoxGeometry(w / 2 - 0.08, h * 0.92, 0.07), matBody,
      xs * (w - 0.08) / 4, h / 2, len / 2 + 0.035));
    // Two locking rods per leaf.
    for (const bx of [0.22, 0.72]) {
      group.add(mesh(new THREE.BoxGeometry(0.045, h * 0.88, 0.05), MAT.metalDark,
        xs * (w / 2 - 0.06) * bx, h / 2, len / 2 + 0.08));
    }
    // Cam handle — more realistic lever shape.
    group.add(mesh(new THREE.BoxGeometry(0.14, 0.05, 0.07), MAT.metalDark,
      xs * (w / 2) * 0.48, h * 0.44, len / 2 + 0.1));
    // Handle keeper bar
    group.add(mesh(new THREE.BoxGeometry(0.05, 0.22, 0.05), MAT.metalDark,
      xs * (w / 2) * 0.48, h * 0.44 + 0.08, len / 2 + 0.1));

    // Seeded horizontal dent/crease marks on each door leaf panel
    for (let di = 0; di < dentsPerLeaf; di++) {
      const dy = range(rng, 0.3, h - 0.3);
      const dw = range(rng, 0.18, 0.5);
      group.add(mesh(new THREE.BoxGeometry(dw, 0.03, 0.015), dentMat,
        xs * (w - 0.08) / 4, dy, len / 2 + 0.045));
    }
  }

  // Rust streaks: darker drip marks running down from top rail on long sides
  // Precomputed: blend bodyColor 65% + rust 35% — approximate with a dark rust tint
  const rustStreakColor = Math.floor(
    ((bodyColor >> 16 & 0xff) * 0.65 + 0x7a * 0.35) * 0x10000 +
    ((bodyColor >> 8  & 0xff) * 0.65 + 0x30 * 0.35) * 0x100 +
    ((bodyColor       & 0xff) * 0.65 + 0x10 * 0.35)
  );
  const rustMat = new THREE.MeshLambertMaterial({
    color: rustStreakColor,
    transparent: true,
    opacity: 0.55,
  });
  const rustStreakCount = 4 + Math.floor(rng() * 5);
  for (let rs = 0; rs < rustStreakCount; rs++) {
    const rz = range(rng, -len / 2 + 0.3, len / 2 - 0.3);
    const rh = range(rng, 0.4, 1.4);
    const rw2 = range(rng, 0.04, 0.09);
    for (const xs of [-1, 1]) {
      group.add(mesh(new THREE.BoxGeometry(ribProtrude + 0.005, rh, rw2), rustMat,
        xs * (w / 2 - 0.01 + ribProtrude / 2), h - rh / 2 - 0.05, rz));
    }
  }

  // Identification placard: a small white panel on one long side near the door
  const placardMat = new THREE.MeshLambertMaterial({ color: 0xeeeeee });
  group.add(mesh(new THREE.BoxGeometry(0.02, 0.35, 0.7), placardMat,
    w / 2 + ribProtrude + 0.01, h * 0.38, len / 2 - 0.55));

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

  // Car body colour varies by seed — expanded palette with more variety
  const carColors = [0x4a6fa5, 0xa03030, 0x30803a, 0x8a6020, 0x606060, 0x2a2a6a, 0xc0c0c0,
    0x8b3a3a, 0x1e5c2a, 0xb07d30, 0x2a4a7a, 0x5a3080, 0xc07030, 0x3a3a3a];
  const carColor = carColors[(seed ^ (seed >>> 2)) % carColors.length];

  // Subtle seeded paint darkening (scuffs / fading)
  const paintAge = range(rng, 0.82, 1.0);
  const paintR = Math.floor(((carColor >> 16) & 0xff) * paintAge);
  const paintG = Math.floor(((carColor >> 8)  & 0xff) * paintAge);
  const paintB = Math.floor(((carColor)       & 0xff) * paintAge);
  const paintColor = (paintR << 16) | (paintG << 8) | paintB;
  const carMat = new THREE.MeshLambertMaterial({ color: paintColor });

  // Main body
  const body = mesh(new THREE.BoxGeometry(w, bodyH, len), carMat, 0, clear + bodyH / 2, 0);

  // Cabin with a more tapered windscreen shape
  // Cabin shares the glass material for a coherent dark-glass look
  const cabinGlassMat = new THREE.MeshLambertMaterial({ color: 0x1a2530 });
  const cabin = mesh(new THREE.BoxGeometry(w * 0.88, cabinH, len * 0.5), cabinGlassMat,
    0, clear + bodyH + cabinH / 2, -len * 0.05);
  group.add(body, cabin);

  // Bumpers front and rear — seeded light-dark (new vs. scuffed)
  const bumperLightness = range(rng, 0.12, 0.28);
  const bumperC = Math.floor(bumperLightness * 255);
  const bumperMat = new THREE.MeshLambertMaterial({ color: (bumperC << 16) | (bumperC << 8) | bumperC });
  for (const zs of [-1, 1]) {
    group.add(mesh(new THREE.BoxGeometry(w + 0.04, 0.2, 0.14), bumperMat,
      0, clear + 0.1, zs * (len / 2 + 0.06)));
    // Licence plate recess
    group.add(mesh(new THREE.BoxGeometry(0.52, 0.14, 0.04), new THREE.MeshLambertMaterial({ color: 0xf0f0e8 }),
      0, clear + 0.18, zs * (len / 2 + 0.10)));
  }

  // Side windows — glass strips cut into the cabin
  const glassMat = new THREE.MeshLambertMaterial({ color: 0x2a4060, transparent: true, opacity: 0.7 });
  const winH = cabinH * 0.6;
  const winLen = len * 0.2;
  for (const zOff of [-len * 0.1, len * 0.1]) {
    for (const xs of [-1, 1]) {
      group.add(mesh(new THREE.BoxGeometry(0.04, winH, winLen), glassMat,
        xs * (w * 0.44 + 0.02), clear + bodyH + cabinH * 0.55, zOff));
    }
  }

  // Windscreens (front and rear) — glass material (not body colour)
  for (const zs of [-1, 1]) {
    group.add(mesh(new THREE.BoxGeometry(w * 0.7, cabinH * 0.55, 0.04), glassMat,
      0, clear + bodyH + cabinH * 0.55, zs * (len * 0.25 + 0.02)));
  }

  // A-pillars: narrow strips of body colour framing the windscreen corners
  const pillarMat = new THREE.MeshLambertMaterial({ color: paintColor });
  const pillarW = 0.06;
  for (const xs of [-1, 1]) {
    for (const zs of [-1, 1]) {
      group.add(mesh(new THREE.BoxGeometry(pillarW, cabinH * 0.9, pillarW), pillarMat,
        xs * (w * 0.44 - 0.02), clear + bodyH + cabinH * 0.52, zs * (len * 0.25)));
    }
  }

  // Headlights and taillights
  const headlightMat = new THREE.MeshLambertMaterial({ color: 0xfff8e0 });
  const taillightMat = new THREE.MeshLambertMaterial({ color: 0xff2020 });
  for (const xs of [-1, 1]) {
    // Headlights (front = -z)
    group.add(mesh(new THREE.BoxGeometry(0.3, 0.14, 0.06), headlightMat,
      xs * (w / 2 - 0.18), clear + bodyH * 0.7, -(len / 2 + 0.04)));
    // Taillights (rear = +z)
    group.add(mesh(new THREE.BoxGeometry(0.28, 0.1, 0.06), taillightMat,
      xs * (w / 2 - 0.17), clear + bodyH * 0.65, len / 2 + 0.04));
  }

  // Wheels — distinct material (tire rubber, black)
  const wheelGeo = new THREE.CylinderGeometry(0.32, 0.32, 0.22, 14);
  // Alloy hub: seeded finish (polished silver vs. dark gunmetal)
  const hubFinish = range(rng, 0.55, 0.9);
  const hubColor = Math.floor(hubFinish * 0.72 * 255) * 0x10101;
  const hubMat = new THREE.MeshLambertMaterial({ color: hubColor });
  const hubGeo = new THREE.CylinderGeometry(0.12, 0.12, 0.24, 8);
  for (const zs of [-1, 1]) {
    for (const xs of [-1, 1]) {
      const wheel = mesh(wheelGeo, MAT.tire, xs * (w / 2 - 0.05), 0.32, zs * len * 0.32);
      wheel.rotation.z = Math.PI / 2;
      group.add(wheel);
      // Hub cap (alloy wheel centre)
      const hub = mesh(hubGeo, hubMat, xs * (w / 2 + 0.04), 0.32, zs * len * 0.32);
      hub.rotation.z = Math.PI / 2;
      group.add(hub);
      // 4 lug nuts
      const lugMat = new THREE.MeshLambertMaterial({ color: 0x444444 });
      for (let l = 0; l < 4; l++) {
        const la = (l / 4) * Math.PI * 2;
        const lugX = xs * (w / 2 + 0.055);
        const lugY = 0.32 + Math.sin(la) * 0.09;
        const lugZ = zs * len * 0.32 + Math.cos(la) * 0.09;
        const lug = mesh(new THREE.CylinderGeometry(0.025, 0.025, 0.04, 5), lugMat, lugX, lugY, lugZ);
        lug.rotation.z = Math.PI / 2;
        group.add(lug);
      }
    }
  }

  // Door seams — thin inset lines suggesting body panel gaps
  const seamMat = new THREE.MeshLambertMaterial({
    color: new THREE.Color(paintColor).multiplyScalar(0.65),
  });
  // Vertical door seam on each side
  for (const xs of [-1, 1]) {
    group.add(mesh(new THREE.BoxGeometry(0.03, bodyH * 0.9, 0.035), seamMat,
      xs * (w / 2 + 0.01), clear + bodyH * 0.5, 0));
  }

  // Roof panel (body colour, distinct from cabin glass)
  group.add(mesh(new THREE.BoxGeometry(w * 0.84, 0.04, len * 0.44), carMat,
    0, clear + bodyH + cabinH - 0.02, -len * 0.05));

  // Side mirror housings
  const mirrorMat = new THREE.MeshLambertMaterial({ color: paintColor });
  for (const xs of [-1, 1]) {
    group.add(mesh(new THREE.BoxGeometry(0.08, 0.07, 0.14), mirrorMat,
      xs * (w / 2 + 0.04), clear + bodyH + 0.1, -(len * 0.18)));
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
