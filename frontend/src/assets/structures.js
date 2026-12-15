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
const BUILDING_PALETTES = [
  // Azorean whitewash + dark basalt trim + weathered terracotta
  { wall: 0xe6dfd0, roof: 0x8d422e, ridge: 0x6c2e1f, tile: 0x7b3826, trim: 0x4f4e4b, shutter: 0x3f5e73, plinth: 0x726e66, fascia: 0x5c4734 },
  // Warm ochre plaster + clay tile + timber trim
  { wall: 0xd9c29c, roof: 0x994a30, ridge: 0x74331f, tile: 0x863f28, trim: 0x6b5239, shutter: 0x4c6648, plinth: 0x82786a, fascia: 0x6e5338 },
  // Pale coastal limestone + dark slate roof + slate blue shutters
  { wall: 0xd6d3ca, roof: 0x4b535c, ridge: 0x363d44, tile: 0x3f464e, trim: 0x595d62, shutter: 0x3e566b, plinth: 0x6b6d6b, fascia: 0x494d52 },
  // Sun-bleached stucco + deep terracotta + chestnut trim
  { wall: 0xdfd3be, roof: 0x7d3627, ridge: 0x5e251a, tile: 0x6f2f21, trim: 0x6a4f38, shutter: 0x6d3b2e, plinth: 0x7c7469, fascia: 0x654c36 },
  // Weathered timber boathouse / workshop + galvanized slate roof
  { wall: 0x8c7358, roof: 0x5c666e, ridge: 0x444c52, tile: 0x4f5860, trim: 0x54402d, shutter: 0x3e4d57, plinth: 0x68655e, fascia: 0x4a3929 },
];

export function createBuilding(seed = 1, {
  w = 6,
  d = 8,
  wallH = 3,
  roofH = 1.6,
  backDoor = null,
  style = null,
  stoopDrop = 0,
  backStoopDrop = 0,
} = {}) {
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

  // Pick architectural palette deterministically from seed (or explicit style)
  const isBoathouse = style === 'boathouse';
  const palIdx = isBoathouse ? 4 : Math.abs((seed * 7 + (seed >>> 2)) | 0) % 4;
  const pal = BUILDING_PALETTES[palIdx];
  const weatherOffset = Math.floor(range(rng, -10, 10));
  const clamp8 = v => Math.max(0, Math.min(255, v));
  const tintHex = (hex, delta) => {
    const r0 = ((hex >> 16) & 0xff) + delta;
    const g0 = ((hex >> 8) & 0xff) + delta;
    const b0 = (hex & 0xff) + delta;
    return (clamp8(r0) << 16) | (clamp8(g0) << 8) | clamp8(b0);
  };
  const wallColor = tintHex(pal.wall, weatherOffset);
  const matWall = new THREE.MeshLambertMaterial({ color: wallColor });
  const matQuoin = new THREE.MeshLambertMaterial({ color: tintHex(pal.plinth, 8) });
  const matContact = new THREE.MeshLambertMaterial({ color: 0x3c3832 }); // grounded base AO shadow band

  // Door-frame wood/stone trim
  const frameMat = new THREE.MeshLambertMaterial({ color: pal.trim });
  const frameT = 0.065;
  const frameD = t + 0.05;

  // Entrance steps descending outside a doorway when threshold sits above local grade.
  // Strictly below y=0 so the fly-through doorway opening stays 100% clear.
  const addStoop = (zSide, drop) => {
    if (drop <= 0.14) return;
    const outSign = zSide < 0 ? -1 : 1;
    const clampedDrop = Math.min(drop, 1.4);
    const steps = Math.max(2, Math.min(6, Math.ceil(clampedDrop / 0.22)));
    const stepH = clampedDrop / steps;
    const treadD = 0.34;
    const landingD = 0.65;
    const stoopW = doorW + 0.6;
    const stepMat = new THREE.MeshLambertMaterial({ color: pal.plinth });
    const treadMat = new THREE.MeshLambertMaterial({ color: tintHex(pal.plinth, 16) });
    // Top landing flush just below door threshold
    group.add(mesh(
      new THREE.BoxGeometry(stoopW, clampedDrop + 0.18, landingD),
      stepMat, 0, -(clampedDrop + 0.18) / 2 - 0.01, zSide + outSign * (t / 2 + landingD / 2),
    ));
    for (let s = 1; s < steps; s++) {
      const remH = clampedDrop - s * stepH + 0.18;
      const dist = t / 2 + landingD + (s - 0.5) * treadD;
      group.add(mesh(
        new THREE.BoxGeometry(stoopW - s * 0.04, remH, treadD),
        s % 2 === 0 ? stepMat : treadMat,
        0, -s * stepH - remH / 2 - 0.01, zSide + outSign * dist,
      ));
    }
  };

  // A wall with a doorway: two segments plus a lintel; the hole is real.
  // Walls now have REAL THICKNESS using thickWallPanel (grows inward).
  const doorWall = (zSide, isMainEntrance = false) => {
    const inwardSign = zSide < 0 ? 1 : -1; // inward = away from exterior face
    const outSign = -inwardSign;
    const segW = (w - doorW) / 2;

    // Left segment (single clean wall box of thickness t — avoids coplanar inner/outer faces)
    group.add(mesh(new THREE.BoxGeometry(segW, wallH, t), matWall,
      -(doorW + segW) / 2, wallH / 2, zSide));

    // Right segment
    group.add(mesh(new THREE.BoxGeometry(segW, wallH, t), matWall,
      (doorW + segW) / 2, wallH / 2, zSide));

    // Lintel above door
    group.add(mesh(new THREE.BoxGeometry(doorW, wallH - doorH, t), matWall,
      0, doorH + (wallH - doorH) / 2, zSide));
    // Low stone/timber door threshold strip (flush with floor, never obstructs flight)
    group.add(mesh(new THREE.BoxGeometry(doorW + 0.16, 0.08, t + 0.14), matQuoin,
      0, 0.04, zSide));

    // Colliders unchanged (same as original)
    colliders.push(
      cap(-(doorW + segW) / 2, wallH / 2, zSide, segW / 2, wallH / 2, t / 2),
      cap((doorW + segW) / 2, wallH / 2, zSide, segW / 2, wallH / 2, t / 2),
      cap(0, doorH + (wallH - doorH) / 2, zSide, doorW / 2, (wallH - doorH) / 2, t / 2),
    );

    // Door frame reveal — thin strips framing the opening
    for (const xs of [-1, 1]) {
      group.add(mesh(new THREE.BoxGeometry(frameT, doorH, frameD), frameMat,
        xs * doorW / 2, doorH / 2, zSide));
    }
    group.add(mesh(new THREE.BoxGeometry(doorW + frameT * 2, frameT * 1.4, frameD + 0.02), frameMat,
      0, doorH + 0.02, zSide));

    // Vertical jambs (inner face, offset inward for depth feel)
    for (const xs of [-1, 1]) {
      group.add(mesh(new THREE.BoxGeometry(frameT, doorH, frameT), frameMat,
        xs * doorW / 2, doorH / 2, zSide + inwardSign * (t + 0.01)));
    }

    // Cantilevered entrance awning/canopy strictly ABOVE doorH so fly-through clearance is untouched
    if (isMainEntrance && wallH - doorH >= 0.35) {
      const awningY = doorH + 0.16;
      const awningD = 0.68;
      const awningW = doorW + 0.55;
      const awningRoof = new THREE.MeshLambertMaterial({ color: pal.roof });
      const canopy = mesh(new THREE.BoxGeometry(awningW, 0.08, awningD), awningRoof,
        0, awningY + 0.06, zSide + outSign * (t / 2 + awningD / 2 - 0.04));
      canopy.rotation.x = outSign * 0.24;
      group.add(canopy);
      // Timber corbel brackets supporting canopy edges
      for (const xs of [-1, 1]) {
        group.add(mesh(new THREE.BoxGeometry(0.08, 0.22, awningD * 0.65), frameMat,
          xs * (doorW / 2 + 0.16), awningY - 0.04, zSide + outSign * (t / 2 + awningD * 0.3)));
      }
    }
  };

  // Recessed framed windows with painted shutters and header lintels.
  const glass = new THREE.MeshLambertMaterial({ color: 0x243844 });
  const trim = new THREE.MeshLambertMaterial({ color: 0xf0e7d8 });
  const shutterMat = new THREE.MeshLambertMaterial({ color: pal.shutter });
  const useShutters = !isBoathouse && (seed % 3 !== 0);
  function windowAt(x, z, angle) {
    const frame = new THREE.Group();
    frame.position.set(x, wallH * 0.45, z);
    frame.rotation.y = angle;
    // Deep recessed dark glazing
    frame.add(mesh(new THREE.BoxGeometry(1.02, 0.96, 0.04), glass, 0, 0.48, 0.018));
    // Outer surround & mullions
    for (const dx of [-0.51, 0, 0.51]) {
      frame.add(mesh(new THREE.BoxGeometry(0.065, 1.0, 0.10), trim, dx, 0.48, 0.05));
    }
    for (const dy of [0.54, 0.96]) {
      frame.add(mesh(new THREE.BoxGeometry(1.10, 0.06, 0.10), trim, 0, dy, 0.05));
    }
    // Stone lintel & projecting sill
    frame.add(mesh(new THREE.BoxGeometry(1.24, 0.10, 0.22), matQuoin, 0, -0.02, 0.10));
    frame.add(mesh(new THREE.BoxGeometry(1.22, 0.11, 0.14), matQuoin, 0, 1.03, 0.06));
    if (useShutters) {
      for (const sx of [-1, 1]) {
        frame.add(mesh(new THREE.BoxGeometry(0.32, 0.94, 0.045), shutterMat, sx * 0.72, 0.48, 0.045));
      }
    }
    group.add(frame);
  }

  doorWall(-d / 2, true);
  addStoop(-d / 2, stoopDrop);
  if (through) {
    doorWall(d / 2, false);
    addStoop(d / 2, backStoopDrop);
  } else {
    // Solid back wall (single clean wall box, no coplanar overlap)
    group.add(mesh(new THREE.BoxGeometry(w, wallH, t), matWall, 0, wallH / 2, d / 2));
    colliders.push(cap(0, wallH / 2, d / 2, w / 2, wallH / 2, t / 2));

    for (const xs of [-1, 1]) windowAt(xs * w * 0.25, (d + t) / 2, 0);
  }

  // Side walls trimmed cleanly between front & back walls (d - t - 0.004) to prevent corner Z-fighting.
  for (const xs of [-1, 1]) {
    const xFace = xs * w / 2;
    group.add(mesh(new THREE.BoxGeometry(t, wallH, Math.max(0.2, d - t - 0.004)), matWall, xFace, wallH / 2, 0));
  }
  // Colliders unchanged
  colliders.push(
    cap(-w / 2, wallH / 2, 0, t / 2, wallH / 2, d / 2),
    cap(w / 2, wallH / 2, 0, t / 2, wallH / 2, d / 2),
  );

  for (const xs of [-1, 1]) {
    for (const offset of d > 5 ? [-0.23, 0.23] : [0]) {
      windowAt(xs * (w + t) / 2, offset * d, xs * Math.PI / 2);
    }
  }

  // Stone corner quoins on masonry houses (breaks flat box corners)
  if (!isBoathouse) {
    const quoinRows = Math.max(3, Math.floor(wallH / 0.55));
    const qH = (wallH - 0.28) / quoinRows;
    for (const xs of [-1, 1]) {
      for (const zs of [-1, 1]) {
        for (let r = 0; r < quoinRows; r++) {
          const longX = r % 2 === 0;
          const qx = longX ? 0.34 : 0.22;
          const qz = longX ? 0.22 : 0.34;
          group.add(mesh(
            new THREE.BoxGeometry(qx, qH * 0.86, qz),
            matQuoin,
            xs * (w / 2 + t / 2 - qx / 2 + 0.03),
            0.22 + (r + 0.5) * qH,
            zs * (d / 2 + t / 2 - qz / 2 + 0.03),
          ));
        }
      }
    }
  }

  // Base masonry skirt + dark contact shadow band, split cleanly around open doorways
  const plinthH = 0.24;
  const plinthT = t * 1.24;
  const plinthMat = new THREE.MeshLambertMaterial({ color: pal.plinth });
  const segW = (w - doorW) / 2;
  const addBaseEnd = (zSide, hasDoor) => {
    if (hasDoor) {
      for (const xs of [-1, 1]) {
        const cx = xs * (doorW + segW) / 2;
        group.add(mesh(new THREE.BoxGeometry(segW + 0.06, plinthH, plinthT), plinthMat, cx, plinthH / 2, zSide));
        group.add(mesh(new THREE.BoxGeometry(segW + 0.12, 0.08, plinthT + 0.08), matContact, cx, 0.04, zSide));
      }
    } else {
      group.add(mesh(new THREE.BoxGeometry(w + plinthT * 0.25, plinthH, plinthT), plinthMat, 0, plinthH / 2, zSide));
      group.add(mesh(new THREE.BoxGeometry(w + plinthT * 0.4, 0.08, plinthT + 0.08), matContact, 0, 0.04, zSide));
    }
  };
  addBaseEnd(-d / 2, true);
  addBaseEnd(d / 2, through);
  // Trim side plinth & contact shadow strips cleanly between end plinths (no corner Z-fighting).
  const sidePlinthLen = Math.max(0.2, d - plinthT - 0.01);
  const sideContactLen = Math.max(0.2, d - plinthT - 0.09);
  for (const xs of [-1, 1]) {
    group.add(mesh(new THREE.BoxGeometry(plinthT, plinthH, sidePlinthLen), plinthMat, xs * w / 2, plinthH / 2, 0));
    group.add(mesh(new THREE.BoxGeometry(plinthT + 0.08, 0.08, sideContactLen), matContact, xs * w / 2, 0.04, 0));
  }

  // Gabled roof: two slabs with palette-matched materials and deep fascia overhang.
  const slope = Math.hypot(w / 2, roofH);
  const ang = Math.atan2(roofH, w / 2);

  const roofMat = new THREE.MeshLambertMaterial({ color: pal.roof });
  const roofRidgeMat = new THREE.MeshLambertMaterial({ color: pal.ridge });
  const fasiaMat = new THREE.MeshLambertMaterial({ color: pal.fascia });
  const eaveOverhang = 0.34;

  const left = mesh(new THREE.BoxGeometry(slope + 0.36, 0.11, d + 0.68), roofMat, -w / 4, wallH + roofH / 2, 0);
  left.rotation.z = ang;
  const right = mesh(new THREE.BoxGeometry(slope + 0.36, 0.11, d + 0.68), roofMat, w / 4, wallH + roofH / 2, 0);
  right.rotation.z = -ang;
  group.add(left, right);

  // Ridge cap beam
  group.add(mesh(new THREE.BoxGeometry(0.18, 0.20, d + 0.68), roofRidgeMat, 0, wallH + roofH + 0.06, 0));

  // Under-eave shadow soffit strip + fascia boards
  const eaveFasciaY = wallH + 0.04;
  const eaveFasciaW = 0.12;
  for (const xs of [-1, 1]) {
    const fasciaX = xs * (w / 2 + eaveOverhang * 0.5);
    group.add(mesh(new THREE.BoxGeometry(eaveFasciaW, 0.18, d + 0.68), fasiaMat,
      fasciaX, eaveFasciaY, 0));
    // Subtle dark shadow band tucked right under the eave against the wall top
    group.add(mesh(new THREE.BoxGeometry(0.06, 0.14, d + 0.06), matContact,
      xs * (w / 2 + t / 2 + 0.01), wallH - 0.07, 0));
  }
  const gableFasciaZ = (d / 2) + eaveOverhang * 0.5;
  for (const zs of [-1, 1]) {
    group.add(mesh(new THREE.BoxGeometry(w + eaveOverhang, 0.15, eaveFasciaW), fasiaMat,
      0, eaveFasciaY, zs * gableFasciaZ));
  }

  // Roof tile/seam ribs across each slope (visual only)
  const tileRows = Math.round(slope / 0.38);
  const tileMat = new THREE.MeshLambertMaterial({ color: pal.tile });
  for (let tr = 1; tr < tileRows; tr++) {
    const frac = tr / tileRows;
    for (const xs of [-1, 1]) {
      const sW = (w / 2 + 0.15) * (1 - frac);
      const sY = wallH + roofH * frac + 0.08;
      group.add(mesh(new THREE.BoxGeometry(0.05, 0.05, d + 0.66), tileMat, xs * sW, sY + 0.05, 0));
    }
  }

  // Seeded rooftop masonry chimney (breaks repeated gable silhouettes from pilot & aerial views)
  if (!isBoathouse && (seed % 5 !== 0)) {
    const chSide = (seed % 2 === 0) ? 1 : -1;
    const chX = chSide * w * 0.22;
    const chZ = ((seed % 3) - 1) * d * 0.22;
    const roofYAtX = wallH + roofH * (1 - Math.abs(chX) / (w / 2));
    const chH = 1.15 + (seed % 3) * 0.22;
    const chMat = new THREE.MeshLambertMaterial({ color: tintHex(pal.wall, -18) });
    group.add(mesh(new THREE.BoxGeometry(0.56, chH, 0.56), chMat, chX, roofYAtX + chH / 2 - 0.15, chZ));
    group.add(mesh(new THREE.BoxGeometry(0.68, 0.10, 0.68), matQuoin, chX, roofYAtX + chH - 0.12, chZ));
    group.add(mesh(new THREE.CylinderGeometry(0.11, 0.13, 0.26, 8), roofMat, chX, roofYAtX + chH + 0.05, chZ));
  }

  // Gable ends: real triangular prisms recessed slightly below roof slab thickness
  const gable = new THREE.Shape();
  gable.moveTo(-(w / 2 - 0.02), 0);
  gable.lineTo(w / 2 - 0.02, 0);
  gable.lineTo(0, Math.max(0.1, roofH - 0.04));
  gable.closePath();
  const gableGeo = new THREE.ExtrudeGeometry(gable, { depth: t - 0.01, bevelEnabled: false });
  gableGeo.translate(0, 0, -(t - 0.01) / 2);
  for (const zs of [-1, 1]) {
    group.add(mesh(gableGeo, matWall, 0, wallH + 0.004, zs * (d / 2)));
  }
  // Small circular/arched gable vent louvre on front gable for architectural character
  if (roofH >= 1.3) {
    const ventMat = new THREE.MeshLambertMaterial({ color: pal.trim });
    group.add(mesh(new THREE.CylinderGeometry(0.28, 0.28, 0.08, 12), ventMat, 0, wallH + roofH * 0.45, -d / 2 - t / 2 - 0.01));
    group.children.at(-1).rotation.x = Math.PI / 2;
    group.add(mesh(new THREE.CylinderGeometry(0.20, 0.20, 0.09, 12), glass, 0, wallH + roofH * 0.45, -d / 2 - t / 2 - 0.02));
    group.children.at(-1).rotation.x = Math.PI / 2;
  }

  // Downpipe (drainpipe) on one corner — purely visual
  const downpipeMat = new THREE.MeshLambertMaterial({ color: 0x5c6064 });
  const dpX = -w / 2 - 0.04;
  group.add(mesh(new THREE.CylinderGeometry(0.05, 0.05, wallH + roofH * 0.4, 6), downpipeMat,
    dpX, (wallH + roofH * 0.4) / 2, -d / 2 + 0.3));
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
  // Roof colliders: flat-ended rails laid down each slope, so landing on (and
  // sliding off) the roof follows the actual pitch instead of a flat box.
  const rails = 8;
  const railR = (slope / rails) * 0.55;
  for (let i = 0; i <= rails; i++) {
    const f = i / rails;
    const x = (w / 2 + 0.15) * (1 - f);
    // Axis sunk by the radius so the cylinder tops out at the roof plane.
    const y = wallH + roofH * f + 0.08 - railR;
    for (const xs of [-1, 1]) {
      colliders.push({
        type: 'cylinder',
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

  // Main body — recessed inside frame rails & corner castings so zero faces are coplanar.
  group.add(mesh(new THREE.BoxGeometry(w - 0.10, h - 0.12, len - 0.12), matBody, 0, h / 2, 0));

  // Corrugation: 16 crisp ribs per long side, proud of the panel face.
  const ribCount = 16;
  const ribPitch = (len - 0.42) / ribCount;
  const ribW = ribPitch * 0.55;
  const ribProtrude = 0.05;
  const ribMat = new THREE.MeshLambertMaterial({
    color: new THREE.Color(bodyColor).multiplyScalar(0.88),
  });
  for (let i = 0; i < ribCount; i++) {
    const z = -len / 2 + 0.21 + (i + 0.5) * ribPitch;
    for (const xs of [-1, 1]) {
      group.add(mesh(new THREE.BoxGeometry(ribProtrude, h - 0.26, ribW), ribMat,
        xs * (w / 2 - 0.05 + ribProtrude / 2), h / 2, z));
    }
  }

  // Roof corrugation ribs — recessed slightly below top castings (y = h - 0.015) so
  // stacked containers never Z-fight between upper floor and lower roof.
  const roofRibCount = 5;
  const roofRibPitch = (w - 0.28) / roofRibCount;
  const roofRibMat = new THREE.MeshLambertMaterial({
    color: new THREE.Color(bodyColor).multiplyScalar(0.78),
  });
  for (let i = 0; i < roofRibCount; i++) {
    const rx = -w / 2 + 0.14 + (i + 0.5) * roofRibPitch;
    group.add(mesh(new THREE.BoxGeometry(roofRibPitch * 0.58, 0.03, len - 0.36), roofRibMat,
      rx, h - 0.042, 0));
  }

  // Corner castings (ISO corner blocks) — flush at [0, 0.18] and [h-0.18, h].
  for (const xs of [-1, 1]) {
    for (const zs of [-1, 1]) {
      for (const ys of [0.09, h - 0.09]) {
        group.add(mesh(new THREE.BoxGeometry(0.18, 0.18, 0.18), MAT.metalDark,
          xs * (w / 2 - 0.09), ys, zs * (len / 2 - 0.09)));
        // ISO slot hole visual (protrudes slightly outside casting face, no Z-fight)
        const slotMat = new THREE.MeshLambertMaterial({ color: 0x111111 });
        const slot = mesh(new THREE.CylinderGeometry(0.045, 0.045, 0.012, 8), slotMat,
          xs * (w / 2 + 0.004), ys, zs * (len / 2 - 0.09));
        slot.rotation.z = Math.PI / 2;
        group.add(slot);
      }
      // Corner post spans cleanly BETWEEN bottom and top castings (no overlap).
      group.add(mesh(new THREE.BoxGeometry(0.12, h - 0.37, 0.12), MAT.metalDark,
        xs * (w / 2 - 0.06), h / 2, zs * (len / 2 - 0.06)));
    }
    // Top and bottom rails span cleanly BETWEEN corner castings.
    for (const ys of [0.05, h - 0.05]) {
      group.add(mesh(new THREE.BoxGeometry(0.08, 0.08, len - 0.38), MAT.metalDark,
        xs * (w / 2 - 0.04), ys, 0));
    }
  }
  // Top and bottom end headers spanning between corner castings.
  for (const ys of [0.05, h - 0.05]) {
    for (const zs of [-1, 1]) {
      group.add(mesh(new THREE.BoxGeometry(w - 0.38, 0.08, 0.08), MAT.metalDark,
        0, ys, zs * (len / 2 - 0.04)));
    }
  }

  // Door end (+z): two full-panel leaves with vertical locking rods and cam
  // handles visible from outside. Each leaf gets seeded dent/crease lines.
  const dentsPerLeaf = 2 + Math.floor(rng() * 3); // 2–4 dents
  const dentMat = new THREE.MeshLambertMaterial({
    color: new THREE.Color(bodyColor).multiplyScalar(0.72),
  });
  for (const xs of [-1, 1]) {
    group.add(mesh(new THREE.BoxGeometry(w / 2 - 0.12, h - 0.24, 0.06), matBody,
      xs * (w - 0.12) / 4, h / 2, len / 2 - 0.02));
    // Two locking rods per leaf.
    for (const bx of [0.22, 0.72]) {
      group.add(mesh(new THREE.BoxGeometry(0.04, h - 0.30, 0.04), MAT.metalDark,
        xs * (w / 2 - 0.10) * bx, h / 2, len / 2 + 0.03));
    }
    // Cam handle — more realistic lever shape.
    group.add(mesh(new THREE.BoxGeometry(0.14, 0.045, 0.05), MAT.metalDark,
      xs * (w / 2) * 0.48, h * 0.44, len / 2 + 0.055));
    // Handle keeper bar
    group.add(mesh(new THREE.BoxGeometry(0.045, 0.22, 0.04), MAT.metalDark,
      xs * (w / 2) * 0.48, h * 0.44 + 0.08, len / 2 + 0.045));

    // Seeded horizontal dent/crease marks sitting cleanly proud of door leaf face
    for (let di = 0; di < dentsPerLeaf; di++) {
      const dy = range(rng, 0.3, h - 0.3);
      const dw = range(rng, 0.18, 0.48);
      group.add(mesh(new THREE.BoxGeometry(dw, 0.028, 0.01), dentMat,
        xs * (w - 0.12) / 4, dy, len / 2 + 0.016));
    }
  }

  // Rust streaks: darker drip marks sitting cleanly outside the side ribs (no Z-fight)
  const rustStreakColor = Math.floor(
    ((bodyColor >> 16 & 0xff) * 0.65 + 0x7a * 0.35) * 0x10000 +
    ((bodyColor >> 8  & 0xff) * 0.65 + 0x30 * 0.35) * 0x100 +
    ((bodyColor       & 0xff) * 0.65 + 0x10 * 0.35)
  );
  const rustMat = new THREE.MeshLambertMaterial({
    color: rustStreakColor,
    transparent: true,
    opacity: 0.5,
  });
  const rustStreakCount = 4 + Math.floor(rng() * 5);
  for (let rs = 0; rs < rustStreakCount; rs++) {
    const rz = range(rng, -len / 2 + 0.35, len / 2 - 0.35);
    const rh = range(rng, 0.4, 1.3);
    const rw2 = range(rng, 0.04, 0.09);
    for (const xs of [-1, 1]) {
      group.add(mesh(new THREE.BoxGeometry(0.008, rh, rw2), rustMat,
        xs * (w / 2 + 0.008), h - rh / 2 - 0.14, rz));
    }
  }

  // Identification placard: a small white panel on one long side near the door
  const placardMat = new THREE.MeshLambertMaterial({ color: 0xeeeeee });
  group.add(mesh(new THREE.BoxGeometry(0.014, 0.35, 0.7), placardMat,
    w / 2 + 0.012, h * 0.38, len / 2 - 0.55));

  return {
    group,
    colliders: [
      { type: 'box', center: [0, 0, h / 2], half: [w / 2, len / 2, h / 2], yaw: 0 },
    ],
    size: { w, h, len },
  };
}

// --- 7. vehicles (sculpted cars, tractor, excavator, bus) --------------------

// Extrude a 2D (z, y) side-profile polygon cleanly across x ∈ [-width/2, +width/2].
// Front is -z, rear is +z, up is +y.
function extrudeSideProfile(pts, width, bevel = 0.03) {
  const shape = new THREE.Shape();
  shape.moveTo(pts[0][0], pts[0][1]);
  for (let i = 1; i < pts.length; i++) shape.lineTo(pts[i][0], pts[i][1]);
  shape.closePath();
  const depth = Math.max(0.05, width - bevel * 2);
  const geo = new THREE.ExtrudeGeometry(shape, {
    depth,
    bevelEnabled: bevel > 0,
    bevelThickness: bevel,
    bevelSize: bevel,
    bevelSegments: 2,
  });
  geo.translate(0, 0, -depth / 2);
  geo.rotateY(-Math.PI / 2);
  geo.computeVertexNormals();
  return geo;
}

// Shared wheel builder: tire + recessed alloy/steel rim + center hub cap.
function addWheel(group, x, y, z, radius, width, rimColor, lugCount = 5) {
  const wheel = mesh(new THREE.CylinderGeometry(radius, radius, width, 16), MAT.tire, x, y, z);
  wheel.rotation.z = Math.PI / 2;
  group.add(wheel);

  const rimMat = new THREE.MeshLambertMaterial({ color: rimColor });
  const rim = mesh(
    new THREE.CylinderGeometry(radius * 0.56, radius * 0.56, width + 0.016, 12),
    rimMat, x, y, z,
  );
  rim.rotation.z = Math.PI / 2;
  group.add(rim);

  const hubMat = new THREE.MeshLambertMaterial({ color: 0x34383d });
  const hub = mesh(
    new THREE.CylinderGeometry(radius * 0.22, radius * 0.22, width + 0.03, 8),
    hubMat, x, y, z,
  );
  hub.rotation.z = Math.PI / 2;
  group.add(hub);

  if (lugCount > 0 && radius >= 0.45) {
    // Deep agricultural / heavy-equipment tread cleats around the tire circumference
    const cleatMat = new THREE.MeshLambertMaterial({ color: 0x1b1d20 });
    for (let i = 0; i < lugCount; i++) {
      const a = (i / lugCount) * Math.PI * 2;
      const cleat = mesh(
        new THREE.BoxGeometry(width * 0.94, 0.055, 0.09),
        cleatMat,
        x, y + Math.cos(a) * (radius + 0.015), z + Math.sin(a) * (radius + 0.015),
      );
      cleat.rotation.x = a;
      group.add(cleat);
    }
  }
}

export function createCar(seed = 1, _opts = {}) {
  const rng = makeRng(seed);
  const group = new THREE.Group();
  const w = 1.8, len = 4.4, bodyH = 0.7, cabinH = 0.55, clear = 0.25;
  const topH = clear + bodyH + cabinH; // 1.50 m (PRESERVED)

  // Three distinct sculpted body styles chosen deterministically from seed:
  //   0 = sedan / sportback, 1 = hatchback / crossover, 2 = pickup truck
  const variant = Math.abs((seed * 5 + (seed >>> 1)) | 0) % 3;

  const carColors = [
    0x3b6391, 0x9c3232, 0x2f7543, 0xa8762c, 0x5c646d, 0x2d3b66, 0xc2c6cc,
    0x7c3538, 0x265c40, 0xb5682a, 0x305875, 0x523b6e, 0xb88f48, 0x3c4045,
  ];
  const carColor = carColors[(seed ^ (seed >>> 2)) % carColors.length];

  const paintAge = range(rng, 0.86, 1.0);
  const paintR = Math.floor(((carColor >> 16) & 0xff) * paintAge);
  const paintG = Math.floor(((carColor >> 8)  & 0xff) * paintAge);
  const paintB = Math.floor(((carColor)       & 0xff) * paintAge);
  const paintColor = (paintR << 16) | (paintG << 8) | paintB;
  const carMat = new THREE.MeshLambertMaterial({ color: paintColor });
  const trimDark = new THREE.MeshLambertMaterial({ color: 0x24282e });
  const glassMat = new THREE.MeshLambertMaterial({ color: 0x1e2e3d });
  const roofTrimMat = new THREE.MeshLambertMaterial({
    color: new THREE.Color(paintColor).multiplyScalar(0.92),
  });

  // Lower chassis / rocker sill (sits cleanly beneath extruded body)
  const lowerY = clear + 0.04;
  const beltY = clear + bodyH; // 0.95

  // Sculpted side profile for the full lower body + hood + rear deck
  let bodyProfile;
  let cabinProfile;
  let glassBandZ; // [frontZ, rearZ] for side windows
  let windshieldPts; // [topZ, botZ, topY, botY]
  let rearGlassPts;

  if (variant === 0) {
    // Sculpted Sedan: sloped nose, clean hood, raked cabin, tapered trunk
    bodyProfile = [
      [-len * 0.49, lowerY + 0.06],
      [-len * 0.48, beltY - 0.14],
      [-len * 0.42, beltY - 0.02],
      [-len * 0.21, beltY + 0.02],
      [ len * 0.30, beltY + 0.02],
      [ len * 0.47, beltY - 0.04],
      [ len * 0.49, lowerY + 0.08],
      [ len * 0.45, lowerY],
      [-len * 0.45, lowerY],
    ];
    cabinProfile = [
      [-len * 0.24, beltY - 0.04],
      [-len * 0.11, topH - 0.03],
      [ len * 0.16, topH - 0.03],
      [ len * 0.30, beltY - 0.04],
    ];
    glassBandZ = [-len * 0.10, len * 0.14];
    windshieldPts = [-len * 0.11, -len * 0.23, topH - 0.05, beltY + 0.02];
    rearGlassPts = [len * 0.16, len * 0.29, topH - 0.05, beltY + 0.02];
  } else if (variant === 1) {
    // Hatchback / Crossover: fuller cabin greenhouse, steep tailgate hatch
    bodyProfile = [
      [-len * 0.48, lowerY + 0.07],
      [-len * 0.46, beltY - 0.12],
      [-len * 0.39, beltY],
      [-len * 0.18, beltY + 0.03],
      [ len * 0.43, beltY + 0.03],
      [ len * 0.48, beltY - 0.08],
      [ len * 0.47, lowerY + 0.08],
      [ len * 0.43, lowerY],
      [-len * 0.44, lowerY],
    ];
    cabinProfile = [
      [-len * 0.21, beltY - 0.04],
      [-len * 0.08, topH - 0.02],
      [ len * 0.31, topH - 0.02],
      [ len * 0.43, beltY - 0.04],
    ];
    glassBandZ = [-len * 0.06, len * 0.29];
    windshieldPts = [-len * 0.08, -len * 0.20, topH - 0.04, beltY + 0.03];
    rearGlassPts = [len * 0.31, len * 0.42, topH - 0.04, beltY + 0.03];
  } else {
    // Pickup Truck: sculpted hood, upright cab, open recessed cargo bed
    bodyProfile = [
      [-len * 0.49, lowerY + 0.08],
      [-len * 0.47, beltY - 0.10],
      [-len * 0.40, beltY + 0.02],
      [-len * 0.18, beltY + 0.04],
      [ len * 0.48, beltY + 0.04],
      [ len * 0.49, lowerY + 0.08],
      [ len * 0.45, lowerY],
      [-len * 0.45, lowerY],
    ];
    cabinProfile = [
      [-len * 0.21, beltY - 0.04],
      [-len * 0.10, topH - 0.02],
      [ len * 0.08, topH - 0.02],
      [ len * 0.11, beltY - 0.04],
    ];
    glassBandZ = [-len * 0.09, len * 0.06];
    windshieldPts = [-len * 0.10, -len * 0.20, topH - 0.04, beltY + 0.04];
    rearGlassPts = [len * 0.08, len * 0.105, topH - 0.05, beltY + 0.06];
  }

  // Main extruded body & upper cabin (distinct widths so zero faces are coplanar)
  group.add(mesh(extrudeSideProfile(bodyProfile, w - 0.06, 0.04), carMat, 0, 0, 0));
  const cabW = w * 0.84;
  group.add(mesh(extrudeSideProfile(cabinProfile, cabW, 0.03), carMat, 0, 0, 0));

  // Pickup cargo bed liner (recessed dark tray sitting cleanly proud of bed top)
  if (variant === 2) {
    const bedLinerMat = new THREE.MeshLambertMaterial({ color: 0x26292e });
    group.add(mesh(new THREE.BoxGeometry(w - 0.24, 0.05, len * 0.34), bedLinerMat,
      0, beltY + 0.055, len * 0.29));
    // Side bed rails
    for (const xs of [-1, 1]) {
      group.add(mesh(new THREE.BoxGeometry(0.08, 0.07, len * 0.35), trimDark,
        xs * (w / 2 - 0.08), beltY + 0.075, len * 0.29));
    }
  }

  // Raised roof rack rails on hatchback/crossover (adds unmistakable silhouette)
  if (variant === 1) {
    for (const xs of [-1, 1]) {
      group.add(mesh(new THREE.BoxGeometry(0.05, 0.045, len * 0.34), trimDark,
        xs * (cabW * 0.42), topH + 0.025, len * 0.11));
    }
  } else {
    // Subtle raised roof cap plate cleanly above extruded roof bevel (no Z-fighting)
    const roofZ0 = cabinProfile[1][0] + 0.08;
    const roofZ1 = cabinProfile[2][0] - 0.08;
    group.add(mesh(new THREE.BoxGeometry(cabW - 0.12, 0.025, Math.max(0.4, roofZ1 - roofZ0)), roofTrimMat,
      0, topH + 0.008, (roofZ0 + roofZ1) / 2));
  }

  // Sloped front windshield & rear glass panels (flush with the raked cabin pillars)
  const addSlopedGlass = ([zTop, zBot, yTop, yBot], outDir) => {
    const dz = zTop - zBot;
    const dy = yTop - yBot;
    const slantLen = Math.hypot(dz, dy);
    // Rotating local +Y by +angle around X yields (0, cos, +sin); match (dy, dz).
    const angle = Math.atan2(dz, dy);
    const pane = mesh(
      new THREE.BoxGeometry(cabW - 0.14, slantLen * 0.90, 0.024),
      glassMat,
      0, (yTop + yBot) / 2, (zTop + zBot) / 2 + outDir * 0.022,
    );
    pane.rotation.x = angle;
    group.add(pane);
  };
  addSlopedGlass(windshieldPts, -1);
  addSlopedGlass(rearGlassPts, 1);

  // Side windows sitting cleanly outside the cabin side surface (cabW/2 + 0.015)
  const sideWinLen = glassBandZ[1] - glassBandZ[0];
  const sideWinMidZ = (glassBandZ[0] + glassBandZ[1]) / 2;
  for (const xs of [-1, 1]) {
    group.add(mesh(
      new THREE.BoxGeometry(0.02, cabinH * 0.62, sideWinLen),
      glassMat,
      xs * (cabW / 2 + 0.014), beltY + cabinH * 0.46, sideWinMidZ,
    ));
    // Dark B-pillar mullion proud of side glass
    if (sideWinLen > 0.9) {
      group.add(mesh(
        new THREE.BoxGeometry(0.026, cabinH * 0.65, 0.08),
        trimDark,
        xs * (cabW / 2 + 0.018), beltY + cabinH * 0.46, sideWinMidZ - sideWinLen * 0.05,
      ));
    }
  }

  // Front grille, sculpted bumpers & license plates
  const bumperLightness = range(rng, 0.14, 0.24);
  const bumperC = Math.floor(bumperLightness * 255);
  const bumperMat = new THREE.MeshLambertMaterial({ color: (bumperC << 16) | (bumperC << 8) | bumperC });
  for (const zs of [-1, 1]) {
    group.add(mesh(new THREE.BoxGeometry(w - 0.02, 0.19, 0.14), bumperMat,
      0, clear + 0.12, zs * (len * 0.49 + 0.03)));
    group.add(mesh(new THREE.BoxGeometry(0.48, 0.12, 0.02), new THREE.MeshLambertMaterial({ color: 0xeeece4 }),
      0, clear + 0.14, zs * (len * 0.49 + 0.11)));
  }
  // Recessed dark front radiator grille
  group.add(mesh(new THREE.BoxGeometry(w * 0.46, 0.18, 0.04), trimDark,
    0, clear + bodyH * 0.56, -(len * 0.48 + 0.03)));

  // Headlights (warm white + amber corner indicators) and taillights (deep red)
  const headlightMat = new THREE.MeshLambertMaterial({ color: 0xfff6dc });
  const amberMat = new THREE.MeshLambertMaterial({ color: 0xe69524 });
  const taillightMat = new THREE.MeshLambertMaterial({ color: 0xc82222 });
  for (const xs of [-1, 1]) {
    group.add(mesh(new THREE.BoxGeometry(0.28, 0.13, 0.045), headlightMat,
      xs * (w / 2 - 0.24), clear + bodyH * 0.62, -(len * 0.48 + 0.025)));
    group.add(mesh(new THREE.BoxGeometry(0.08, 0.12, 0.048), amberMat,
      xs * (w / 2 - 0.08), clear + bodyH * 0.62, -(len * 0.48 + 0.02)));
    group.add(mesh(new THREE.BoxGeometry(0.32, 0.11, 0.045), taillightMat,
      xs * (w / 2 - 0.22), clear + bodyH * 0.64, len * 0.48 + 0.025));
  }

  // Dark wheel-well flares + 4 sculpted wheels
  const hubFinish = range(rng, 0.58, 0.88);
  const hubColor = Math.floor(hubFinish * 0.78 * 255) * 0x10101;
  for (const zs of [-1, 1]) {
    for (const xs of [-1, 1]) {
      const wz = zs * len * 0.31;
      // Subtle fender arch lip
      group.add(mesh(new THREE.BoxGeometry(0.06, 0.12, 0.76), trimDark,
        xs * (w / 2 - 0.01), 0.64, wz));
      addWheel(group, xs * (w / 2 - 0.06), 0.32, wz, 0.32, 0.22, hubColor, 0);
    }
  }

  // Side mirrors on short dark stalks
  for (const xs of [-1, 1]) {
    group.add(mesh(new THREE.BoxGeometry(0.08, 0.03, 0.04), trimDark,
      xs * (w / 2 + 0.02), beltY + 0.06, -len * 0.14));
    group.add(mesh(new THREE.BoxGeometry(0.10, 0.08, 0.13), carMat,
      xs * (w / 2 + 0.08), beltY + 0.08, -len * 0.14));
  }

  return {
    group,
    colliders: [
      { type: 'box', center: [0, 0, (clear + bodyH) / 2 + clear / 2], half: [w / 2, len / 2, bodyH / 2 + clear / 2], yaw: 0 },
      { type: 'box', center: [0, len * 0.05, clear + bodyH + cabinH / 2], half: [w * 0.44, len * 0.25, cabinH / 2], yaw: 0 },
    ],
    topHeight: topH,
  };
}

// --- 8. agricultural tractor --------------------------------------------------

export function createTractor(seed = 1, _opts = {}) {
  const rng = makeRng(seed);
  const group = new THREE.Group();
  const palettes = [
    { body: 0x9e2b25, rim: 0xd8c894, roof: 0xd8d4c8 }, // classic red
    { body: 0x2d6b34, rim: 0xd9b326, roof: 0x2a6130 }, // farm green & yellow rims
    { body: 0x29568a, rim: 0xd4d6d8, roof: 0xd8dce0 }, // utility blue
    { body: 0xb86820, rim: 0xd4c298, roof: 0x3b3d42 }, // orchard orange
  ];
  const pal = palettes[Math.abs(seed) % palettes.length];
  const bodyMat = new THREE.MeshLambertMaterial({ color: pal.body });
  const roofMat = new THREE.MeshLambertMaterial({ color: pal.roof });
  const chassisMat = new THREE.MeshLambertMaterial({ color: 0x26292e });
  const glassMat = new THREE.MeshLambertMaterial({ color: 0x1e2f3d });
  const metalMat = new THREE.MeshLambertMaterial({ color: 0x565c63 });

  // Central engine chassis spine + axles
  group.add(mesh(new THREE.BoxGeometry(0.68, 0.46, 2.75), chassisMat, 0, 0.72, -0.05));
  group.add(mesh(new THREE.CylinderGeometry(0.08, 0.08, 1.85, 8), chassisMat, 0, 0.72, 0.85));
  group.children.at(-1).rotation.z = Math.PI / 2;
  group.add(mesh(new THREE.CylinderGeometry(0.06, 0.06, 1.56, 8), chassisMat, 0, 0.42, -1.15));
  group.children.at(-1).rotation.z = Math.PI / 2;

  // Front ballast weights + sculpted tapered engine hood
  group.add(mesh(new THREE.BoxGeometry(0.66, 0.34, 0.28), metalMat, 0, 0.66, -1.58));
  const hoodProfile = [
    [-1.45, 0.90],
    [-1.42, 1.50],
    [-1.26, 1.64],
    [ 0.12, 1.72],
    [ 0.14, 0.92],
  ];
  group.add(mesh(extrudeSideProfile(hoodProfile, 0.86, 0.04), bodyMat, 0, 0, 0));

  // Dark front radiator grille & twin round headlights
  group.add(mesh(new THREE.BoxGeometry(0.62, 0.48, 0.05), chassisMat, 0, 1.24, -1.46));
  const lampMat = new THREE.MeshLambertMaterial({ color: 0xfff5d4 });
  for (const xs of [-1, 1]) {
    const lamp = mesh(new THREE.CylinderGeometry(0.09, 0.09, 0.08, 10), lampMat, xs * 0.46, 1.32, -1.42);
    lamp.rotation.x = Math.PI / 2;
    group.add(lamp);
  }

  // Tall vertical exhaust stack with rain-cap tip on the right side of the hood
  group.add(mesh(new THREE.CylinderGeometry(0.045, 0.055, 1.15, 8), chassisMat, 0.50, 2.08, -0.58));
  const tip = mesh(new THREE.CylinderGeometry(0.042, 0.042, 0.18, 6), chassisMat, 0.54, 2.66, -0.58);
  tip.rotation.z = -0.55;
  group.add(tip);

  // Rear mudguards curving over giant rear tires
  for (const xs of [-1, 1]) {
    group.add(mesh(new THREE.BoxGeometry(0.46, 0.09, 1.15), bodyMat, xs * 0.92, 1.56, 0.86));
    const rearFlap = mesh(new THREE.BoxGeometry(0.46, 0.55, 0.08), bodyMat, xs * 0.92, 1.30, 1.48);
    rearFlap.rotation.x = -0.32;
    group.add(rearFlap);
  }

  // ROPS cab: 4 corner pillars, rear-sloped roof canopy, glazed cab panels, driver seat
  const cabFloorY = 1.22, cabTopY = 2.52;
  const cabW = 1.22, cabZ0 = 0.12, cabZ1 = 1.32;
  const cabMidZ = (cabZ0 + cabZ1) / 2;
  group.add(mesh(new THREE.BoxGeometry(cabW, 0.12, cabZ1 - cabZ0), chassisMat, 0, cabFloorY, cabMidZ));
  for (const xs of [-1, 1]) {
    for (const cz of [cabZ0 + 0.05, cabZ1 - 0.05]) {
      group.add(mesh(new THREE.BoxGeometry(0.07, cabTopY - cabFloorY, 0.07), chassisMat,
        xs * (cabW / 2 - 0.04), (cabFloorY + cabTopY) / 2, cz));
    }
  }
  // Cab roof canopy + amber roof work beacon
  group.add(mesh(new THREE.BoxGeometry(cabW + 0.24, 0.14, cabZ1 - cabZ0 + 0.26), roofMat,
    0, cabTopY + 0.07, cabMidZ));
  group.add(mesh(new THREE.CylinderGeometry(0.06, 0.07, 0.14, 8),
    new THREE.MeshLambertMaterial({ color: 0xe69524 }), 0, cabTopY + 0.21, cabZ0 + 0.2));
  // Front & side cab glass (inset cleanly inside pillars)
  group.add(mesh(new THREE.BoxGeometry(cabW - 0.16, 0.92, 0.03), glassMat, 0, cabFloorY + 0.68, cabZ0 + 0.06));
  for (const xs of [-1, 1]) {
    group.add(mesh(new THREE.BoxGeometry(0.03, 0.88, cabZ1 - cabZ0 - 0.22), glassMat,
      xs * (cabW / 2 - 0.06), cabFloorY + 0.68, cabMidZ));
  }
  // Rear three-point hitch arms
  for (const xs of [-1, 1]) {
    group.add(mesh(new THREE.BoxGeometry(0.08, 0.10, 0.65), metalMat, xs * 0.34, 0.62, 1.56));
  }
  group.add(mesh(new THREE.BoxGeometry(0.76, 0.08, 0.08), metalMat, 0, 0.62, 1.86));

  // Huge rear agricultural tires (r = 0.72) & smaller front tires (r = 0.42)
  for (const xs of [-1, 1]) {
    addWheel(group, xs * 0.92, 0.72, 0.85, 0.72, 0.40, pal.rim, 14);
    addWheel(group, xs * 0.76, 0.42, -1.15, 0.42, 0.24, pal.rim, 10);
  }

  // Slight deterministic variance keeps multiple tractors distinct
  void rng();

  return {
    group,
    colliders: [
      { type: 'box', center: [0, 0.10, 0.86], half: [1.12, 1.75, 0.86], yaw: 0 },
      { type: 'box', center: [0, -0.72, 1.92], half: [0.74, 0.72, 0.72], yaw: 0 },
    ],
    topHeight: cabTopY + 0.14,
  };
}

// --- 9. tracked excavator / digger --------------------------------------------

export function createExcavator(seed = 1, _opts = {}) {
  const rng = makeRng(seed);
  const group = new THREE.Group();
  const bodyPalettes = [0xd69b22, 0xc97b1e, 0xd4a428, 0xb86d1f];
  const yellowMat = new THREE.MeshLambertMaterial({ color: bodyPalettes[Math.abs(seed) % bodyPalettes.length] });
  const darkMat = new THREE.MeshLambertMaterial({ color: 0x26292e });
  const steelMat = new THREE.MeshLambertMaterial({ color: 0x4b5158 });
  const chromeMat = new THREE.MeshLambertMaterial({ color: 0xc8ced4 });
  const glassMat = new THREE.MeshLambertMaterial({ color: 0x1d2d3b });
  const stripeMat = new THREE.MeshLambertMaterial({ color: 0x1e2024 });

  // Twin crawler tracks (left/right) with rounded front idler + rear sprocket
  const trackLen = 3.2, trackH = 0.64, trackW = 0.48, trackSpan = 0.94;
  for (const xs of [-1, 1]) {
    const tx = xs * trackSpan;
    group.add(mesh(new THREE.BoxGeometry(trackW, trackH, trackLen - trackH), darkMat, tx, trackH / 2, 0));
    for (const zs of [-1, 1]) {
      const drum = mesh(
        new THREE.CylinderGeometry(trackH / 2, trackH / 2, trackW, 12),
        darkMat, tx, trackH / 2, zs * (trackLen / 2 - trackH / 2),
      );
      drum.rotation.z = Math.PI / 2;
      group.add(drum);
      const hub = mesh(
        new THREE.CylinderGeometry(trackH * 0.26, trackH * 0.26, trackW + 0.04, 8),
        steelMat, tx, trackH / 2, zs * (trackLen / 2 - trackH / 2),
      );
      hub.rotation.z = Math.PI / 2;
      group.add(hub);
    }
    // Track shoe plates along top and bottom
    group.add(mesh(new THREE.BoxGeometry(trackW + 0.04, 0.06, trackLen - 0.55), steelMat, tx, trackH - 0.01, 0));
  }
  // Undercarriage H-frame + slew ring turntable
  group.add(mesh(new THREE.BoxGeometry(trackSpan * 2 - 0.2, 0.26, 1.35), darkMat, 0, 0.52, 0));
  group.add(mesh(new THREE.CylinderGeometry(0.76, 0.80, 0.28, 16), darkMat, 0, 0.78, 0));

  // Upper rotating house (engine bay + counterweight + offset operator cab)
  const deckY = 0.92;
  // Main engine house + sculpted rear counterweight
  group.add(mesh(new THREE.BoxGeometry(2.15, 0.92, 2.55), yellowMat, 0, deckY + 0.46, 0.22));
  const counterwt = mesh(new THREE.CylinderGeometry(1.06, 1.06, 0.88, 16, 1, false, -Math.PI / 2, Math.PI),
    yellowMat, 0, deckY + 0.45, 1.38);
  counterwt.rotation.y = Math.PI / 2;
  group.add(counterwt);
  // Dark rear hazard band + engine louver top deck
  group.add(mesh(new THREE.BoxGeometry(1.80, 0.22, 0.06), stripeMat, 0, deckY + 0.34, 2.42));
  group.add(mesh(new THREE.BoxGeometry(1.42, 0.08, 1.45), darkMat, 0.22, deckY + 0.96, 0.65));
  // Exhaust pipe
  group.add(mesh(new THREE.CylinderGeometry(0.055, 0.06, 0.58, 8), darkMat, 0.65, deckY + 1.22, 0.88));

  // Offset glass operator cab on the left (-X) side
  const cabX = -0.52, cabZ = -0.35, cabW = 0.96, cabH = 1.42, cabL = 1.45;
  group.add(mesh(new THREE.BoxGeometry(cabW, cabH, cabL), yellowMat, cabX, deckY + cabH / 2 + 0.14, cabZ));
  // Panoramic front, side, and rear glazing proud of cab shell (no Z-fighting)
  group.add(mesh(new THREE.BoxGeometry(cabW - 0.14, cabH * 0.72, 0.03), glassMat,
    cabX, deckY + cabH * 0.58 + 0.14, cabZ - cabL / 2 - 0.014));
  group.add(mesh(new THREE.BoxGeometry(0.03, cabH * 0.66, cabL * 0.72), glassMat,
    cabX - cabW / 2 - 0.014, deckY + cabH * 0.58 + 0.14, cabZ));
  group.add(mesh(new THREE.BoxGeometry(0.03, cabH * 0.66, cabL * 0.55), glassMat,
    cabX + cabW / 2 + 0.014, deckY + cabH * 0.58 + 0.14, cabZ - 0.12));
  // Cab roof cap + beacon
  group.add(mesh(new THREE.BoxGeometry(cabW + 0.08, 0.09, cabL + 0.08), darkMat,
    cabX, deckY + cabH + 0.19, cabZ));
  group.add(mesh(new THREE.CylinderGeometry(0.06, 0.07, 0.14, 8),
    new THREE.MeshLambertMaterial({ color: 0xe69524 }), cabX, deckY + cabH + 0.30, cabZ + 0.25));

  // Articulated digging boom + dipper stick + hydraulic cylinders + toothed bucket
  const boomX = 0.28;
  // Boom mount clevis
  group.add(mesh(new THREE.BoxGeometry(0.42, 0.52, 0.55), darkMat, boomX, deckY + 0.68, -0.82));
  // Main bent boom (extruded side profile so it has the real excavator elbow!)
  const boomProfile = [
    [-0.85, deckY + 0.60],
    [-2.45, deckY + 2.55],
    [-3.75, deckY + 2.38],
    [-3.78, deckY + 2.12],
    [-2.52, deckY + 2.14],
    [-1.08, deckY + 0.38],
  ];
  group.add(mesh(extrudeSideProfile(boomProfile, 0.32, 0.02), yellowMat, boomX, 0, 0));

  // Twin main lift hydraulic cylinders with chrome rods
  for (const bx of [-0.14, 0.14]) {
    const cyl = mesh(new THREE.CylinderGeometry(0.065, 0.065, 1.10, 8), darkMat,
      boomX + bx, deckY + 1.08, -1.48);
    cyl.rotation.x = 0.68;
    group.add(cyl);
    const rod = mesh(new THREE.CylinderGeometry(0.036, 0.036, 0.85, 8), chromeMat,
      boomX + bx, deckY + 1.62, -1.92);
    rod.rotation.x = 0.68;
    group.add(rod);
  }

  // Dipper stick angling downward from boom tip toward the ground
  const stickProfile = [
    [-3.55, deckY + 2.68],
    [-3.85, deckY + 2.58],
    [-4.55, deckY + 0.32],
    [-4.32, deckY + 0.26],
  ];
  group.add(mesh(extrudeSideProfile(stickProfile, 0.24, 0.015), yellowMat, boomX, 0, 0));

  // Crowd hydraulic cylinder along top of boom
  const crowdCyl = mesh(new THREE.CylinderGeometry(0.06, 0.06, 1.15, 8), darkMat,
    boomX, deckY + 2.62, -2.75);
  crowdCyl.rotation.x = Math.PI / 2 - 0.14;
  group.add(crowdCyl);
  const crowdRod = mesh(new THREE.CylinderGeometry(0.034, 0.034, 0.55, 8), chromeMat,
    boomX, deckY + 2.69, -3.38);
  crowdRod.rotation.x = Math.PI / 2 - 0.14;
  group.add(crowdRod);

  // Curved steel excavator bucket + 4 digging teeth
  const bucketProfile = [
    [-4.45, deckY + 0.30],
    [-4.85, deckY - 0.22],
    [-4.65, deckY - 0.68],
    [-3.95, deckY - 0.62],
    [-3.92, deckY - 0.48],
    [-4.48, deckY - 0.50],
    [-4.56, deckY - 0.14],
    [-4.26, deckY + 0.22],
  ];
  group.add(mesh(extrudeSideProfile(bucketProfile, 0.82, 0.015), steelMat, boomX, 0, 0));
  for (let ti = 0; ti < 4; ti++) {
    const tx = boomX - 0.30 + ti * 0.20;
    const tooth = mesh(new THREE.BoxGeometry(0.07, 0.07, 0.22), darkMat, tx, deckY - 0.58, -3.86);
    tooth.rotation.x = 0.15;
    group.add(tooth);
  }

  void rng();

  return {
    group,
    colliders: [
      { type: 'box', center: [0, 0, 0.46], half: [1.22, 1.62, 0.46], yaw: 0 },
      { type: 'box', center: [0, -0.25, 1.72], half: [1.14, 1.48, 0.84], yaw: 0 },
      { type: 'box', center: [boomX, 2.75, 1.85], half: [0.46, 1.65, 1.45], yaw: 0 },
    ],
    topHeight: deckY + 2.68,
  };
}

// --- 10. coastal / village shuttle bus ----------------------------------------

export function createBus(seed = 1, _opts = {}) {
  const rng = makeRng(seed);
  const group = new THREE.Group();
  const w = 2.38, len = 8.4, clear = 0.36, topH = 2.92;

  const liveries = [
    { upper: 0xe6e0d2, lower: 0x386685, stripe: 0xc95e3a }, // coastal cream + marine blue
    { upper: 0xe8e4da, lower: 0x9c3d32, stripe: 0xd49c36 }, // island red & cream
    { upper: 0xdce4df, lower: 0x366b56, stripe: 0xe0a840 }, // valley green shuttle
    { upper: 0xe4dfd4, lower: 0xc98a2e, stripe: 0x2f4356 }, // warm ochre coach
  ];
  const liv = liveries[Math.abs(seed) % liveries.length];
  const upperMat = new THREE.MeshLambertMaterial({ color: liv.upper });
  const lowerMat = new THREE.MeshLambertMaterial({ color: liv.lower });
  const stripeMat = new THREE.MeshLambertMaterial({ color: liv.stripe });
  const darkMat = new THREE.MeshLambertMaterial({ color: 0x24282e });
  const glassMat = new THREE.MeshLambertMaterial({ color: 0x1b2b38 });

  // Sculpted bus shell (extruded side profile with subtly raked front fascia)
  const lowerProfile = [
    [-len * 0.49, clear + 0.08],
    [-len * 0.50, 1.44],
    [ len * 0.49, 1.44],
    [ len * 0.49, clear + 0.12],
    [ len * 0.45, clear],
    [-len * 0.46, clear],
  ];
  const upperProfile = [
    [-len * 0.49, 1.44],
    [-len * 0.45, topH - 0.10],
    [-len * 0.38, topH],
    [ len * 0.46, topH],
    [ len * 0.49, topH - 0.12],
    [ len * 0.49, 1.44],
  ];
  group.add(mesh(extrudeSideProfile(lowerProfile, w - 0.04, 0.04), lowerMat, 0, 0, 0));
  group.add(mesh(extrudeSideProfile(upperProfile, w - 0.08, 0.04), upperMat, 0, 0, 0));

  // Crisp accent livery stripe along lower beltline (proud of body, zero Z-fight)
  for (const xs of [-1, 1]) {
    group.add(mesh(new THREE.BoxGeometry(0.024, 0.14, len - 0.36), stripeMat,
      xs * (w / 2 + 0.008), 1.38, 0));
  }

  // Continuous side passenger window band + vertical mullions
  const winY = 2.04, winH = 0.96, winLen = len - 1.15;
  for (const xs of [-1, 1]) {
    group.add(mesh(new THREE.BoxGeometry(0.024, winH, winLen), glassMat,
      xs * (w / 2 - 0.01 + 0.008), winY, 0.08));
    for (let mi = -3; mi <= 3; mi++) {
      group.add(mesh(new THREE.BoxGeometry(0.032, winH + 0.02, 0.08), darkMat,
        xs * (w / 2 - 0.006 + 0.01), winY, 0.08 + mi * (winLen / 7)));
    }
  }
  // Curbside (+X) front passenger entry door
  group.add(mesh(new THREE.BoxGeometry(0.03, 1.98, 0.92), glassMat,
    w / 2 + 0.006, 1.44, -len * 0.36));
  group.add(mesh(new THREE.BoxGeometry(0.04, 2.00, 0.05), darkMat,
    w / 2 + 0.012, 1.44, -len * 0.36));

  // Panoramic sloped front windshield + glowing amber destination board + rear glass
  const fGlass = mesh(new THREE.BoxGeometry(w - 0.24, 1.08, 0.03), glassMat,
    0, 2.02, -len * 0.485);
  fGlass.rotation.x = 0.14;
  group.add(fGlass);
  // Amber LED destination header board
  group.add(mesh(new THREE.BoxGeometry(1.18, 0.22, 0.04), darkMat, 0, topH - 0.22, -len * 0.468));
  group.add(mesh(new THREE.BoxGeometry(0.98, 0.10, 0.045),
    new THREE.MeshLambertMaterial({ color: 0xeba934 }), 0, topH - 0.22, -len * 0.472));
  // Rear window
  group.add(mesh(new THREE.BoxGeometry(w - 0.34, 0.88, 0.03), glassMat, 0, 2.08, len * 0.495));

  // Front & rear bumpers, radiator grille, headlights & taillights
  for (const zs of [-1, 1]) {
    group.add(mesh(new THREE.BoxGeometry(w + 0.04, 0.24, 0.14), darkMat, 0, clear + 0.14, zs * (len * 0.495 + 0.04)));
  }
  group.add(mesh(new THREE.BoxGeometry(1.15, 0.28, 0.04), darkMat, 0, clear + 0.56, -len * 0.495 - 0.015));
  const headMat = new THREE.MeshLambertMaterial({ color: 0xfff6dd });
  const tailMat = new THREE.MeshLambertMaterial({ color: 0xc92626 });
  for (const xs of [-1, 1]) {
    group.add(mesh(new THREE.BoxGeometry(0.32, 0.16, 0.04), headMat, xs * 0.86, clear + 0.54, -len * 0.495 - 0.015));
    group.add(mesh(new THREE.BoxGeometry(0.16, 0.42, 0.04), tailMat, xs * 0.96, clear + 0.72, len * 0.495 + 0.015));
    // Extended bus wing mirror arm + housing
    group.add(mesh(new THREE.BoxGeometry(0.22, 0.04, 0.04), darkMat, xs * (w / 2 + 0.10), 2.15, -len * 0.46));
    group.add(mesh(new THREE.BoxGeometry(0.08, 0.34, 0.14), darkMat, xs * (w / 2 + 0.20), 2.04, -len * 0.48));
  }

  // Twin low-profile roof HVAC pods (cleanly above topH, zero Z-fighting)
  const podMat = new THREE.MeshLambertMaterial({ color: 0xd0d4d8 });
  for (const pz of [-1.25, 1.55]) {
    group.add(mesh(new THREE.BoxGeometry(1.38, 0.24, 1.65), podMat, 0, topH + 0.13, pz));
    group.add(mesh(new THREE.BoxGeometry(1.16, 0.05, 1.38), darkMat, 0, topH + 0.26, pz));
  }

  // 4 bus wheels (r = 0.46) with wheel arch trim
  for (const wz of [-len * 0.30, len * 0.29]) {
    for (const xs of [-1, 1]) {
      group.add(mesh(new THREE.BoxGeometry(0.07, 0.14, 1.05), darkMat, xs * (w / 2 + 0.01), 0.92, wz));
      addWheel(group, xs * (w / 2 - 0.08), 0.46, wz, 0.46, 0.28, 0xb8bec4, 0);
    }
  }

  void rng();

  return {
    group,
    colliders: [
      { type: 'box', center: [0, 0, topH / 2 + 0.04], half: [w / 2, len / 2, topH / 2 + 0.04], yaw: 0 },
    ],
    topHeight: topH + 0.26,
  };
}
