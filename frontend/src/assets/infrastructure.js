// Infrastructure world assets.

import * as THREE from 'three';
import { makeRng, range, threeToPhys, mesh, MAT } from './_kit.js';

// --- 3. power pole + wire span -----------------------------------------------

export function createPowerPole(seed = 1, { height = 9 } = {}) {
  const rng = makeRng(seed);
  const group = new THREE.Group();
  const r = 0.12;
  group.add(mesh(new THREE.CylinderGeometry(r * 0.8, r, height, 8), MAT.wood, 0, height / 2, 0));
  const armW = range(rng, 1.6, 2.2);
  const armY = height - 0.5;
  group.add(mesh(new THREE.BoxGeometry(armW, 0.12, 0.12), MAT.wood, 0, armY, 0));
  for (const xs of [-1, 0, 1]) {
    group.add(mesh(new THREE.CylinderGeometry(0.04, 0.05, 0.18, 6), MAT.metalDark, xs * armW * 0.45, armY + 0.12, 0));
  }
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
    const y = from[1] + (to[1] - from[1]) * t - sag * 4 * t * (1 - t);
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
// `groundAt(localX, localY)` (physics local frame -> height above the asset
// origin) lets every post stand on the terrain; rails run post-top to
// post-top, so the fence follows the slope instead of floating off it.
export function createFence(seed = 1, { length = 12, height = 1.1, spacing = 2.0, groundAt = null } = {}) {
  const rng = makeRng(seed);
  const gAt = groundAt ?? (() => 0);
  const group = new THREE.Group();
  const colliders = [];
  const posts = Math.max(2, Math.round(length / spacing) + 1);
  const step = length / (posts - 1);
  const base = [];
  for (let i = 0; i < posts; i++) {
    const x = i * step;
    const g = gAt(x, 0);
    base.push(g);
    const lean = range(rng, -0.03, 0.03);
    const post = mesh(new THREE.BoxGeometry(0.09, height, 0.09), MAT.wood, x, g + height / 2, 0);
    post.rotation.z = lean;
    group.add(post);
    colliders.push({ type: 'capsule', a: [x, 0, g], b: [x, 0, g + height], radius: 0.05 });
  }
  for (const fy of [height * 0.55, height * 0.95]) {
    for (let i = 0; i < posts - 1; i++) {
      const x0 = i * step, x1 = (i + 1) * step;
      const y0 = base[i] + fy, y1 = base[i + 1] + fy;
      const len = Math.hypot(x1 - x0, y1 - y0);
      const rail = mesh(new THREE.BoxGeometry(len, 0.07, 0.04), MAT.wood, (x0 + x1) / 2, (y0 + y1) / 2, 0);
      rail.rotation.z = Math.atan2(y1 - y0, x1 - x0);
      group.add(rail);
      colliders.push({
        type: 'capsule', a: [x0, 0, y0], b: [x1, 0, y1], radius: 0.035,
      });
    }
  }
  return { group, colliders };
}

// --- 10. water tower -------------------------------------------------------------

export function createWaterTower(seed = 1, { height = 14, tankR = 3 } = {}) {
  const group = new THREE.Group();
  const legR = 0.1;
  const legSpread = tankR * 0.75;
  const tankH = tankR * 1.1;
  const tankY = height - tankH / 2;
  const colliders = [];
  for (let i = 0; i < 4; i++) {
    const a = (i / 4) * Math.PI * 2 + Math.PI / 4;
    const x = Math.cos(a) * legSpread, z = Math.sin(a) * legSpread;
    const leg = mesh(new THREE.CylinderGeometry(legR, legR, height - tankH, 8), MAT.metalDark, x * 0.9, (height - tankH) / 2, z * 0.9);
    // Lean legs slightly inward toward the tank.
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
  group.add(mesh(new THREE.CylinderGeometry(tankR, tankR, tankH, 16), MAT.metal, 0, tankY, 0));
  group.add(mesh(new THREE.CylinderGeometry(0.01, tankR, tankR * 0.5, 16), MAT.metalDark, 0, height + tankR * 0.25, 0));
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
  const group = new THREE.Group();
  const deckT = 0.4;
  group.add(mesh(new THREE.BoxGeometry(span, deckT, width), MAT.metalDark, 0, deckH + deckT / 2, 0));
  // Side rails.
  for (const zs of [-1, 1]) {
    group.add(mesh(new THREE.BoxGeometry(span, 0.6, 0.08), MAT.metal, 0, deckH + deckT + 0.3, zs * (width / 2 - 0.04)));
  }
  const pillarW = 0.8;
  for (const xs of [-1, 1]) {
    group.add(mesh(new THREE.BoxGeometry(pillarW, deckH, width * 0.8), MAT.wall, xs * (span / 2 - pillarW / 2), deckH / 2, 0));
  }
  const box = (x, y, z, hx, hy, hz) => (
    { type: 'box', center: threeToPhys(x, y, z), half: [hx, hz, hy], yaw: 0 }
  );
  return {
    group,
    colliders: [
      box(0, deckH + deckT / 2, 0, span / 2, deckT / 2, width / 2),
      box(0, deckH + deckT + 0.3, -(width / 2 - 0.04), span / 2, 0.3, 0.06),
      box(0, deckH + deckT + 0.3, width / 2 - 0.04, span / 2, 0.3, 0.06),
      box(-(span / 2 - pillarW / 2), deckH / 2, 0, pillarW / 2, deckH / 2, width * 0.4),
      box(span / 2 - pillarW / 2, deckH / 2, 0, pillarW / 2, deckH / 2, width * 0.4),
    ],
  };
}

// --- 12. pipe tunnel --------------------------------------------------------------

// Open-ended horizontal pipe along local z, big enough to fly through.
// Collider: a ring of capsules around the bore so the inside stays hollow.
export function createPipeTunnel(seed = 1, { radius = 1.6, length = 8 } = {}) {
  const group = new THREE.Group();
  const wallT = 0.12;
  const geo = new THREE.CylinderGeometry(radius + wallT, radius + wallT, length, 20, 1, true);
  const pipe = new THREE.Mesh(geo, new THREE.MeshLambertMaterial({ color: 0x7a7f85, side: THREE.DoubleSide }));
  pipe.rotation.x = Math.PI / 2;
  pipe.position.y = radius + wallT;
  pipe.castShadow = true;
  group.add(pipe);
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
      radius: (Math.PI * radius) / n, // capsules overlap to close the shell
    });
  }
  return { group, colliders, boreCenterHeight: cy };
}

// --- signpost: "LAUNCH PAD ↑" arrow post at the pad edge ------------------
// A simple T-post with a painted arrow board pointing toward the launch pad
// (which is at the world origin). Placed by world-layout near the pad at
// ~(6, 8) — the post itself is a visual cue, not a collider landmark.
// Callers place it at the pad perimeter; the arrow always faces pad-centre.
export function createLaunchSignpost(seed = 1, { postH = 2.2 } = {}) {
  const group = new THREE.Group();
  const postMat = new THREE.MeshLambertMaterial({ color: 0x888880 });
  const boardMat = new THREE.MeshLambertMaterial({ color: 0x22aa44 });
  const arrowMat = new THREE.MeshLambertMaterial({ color: 0xf0f0e8 });

  // Post (vertical cylinder)
  group.add(new THREE.Mesh(
    new THREE.CylinderGeometry(0.06, 0.08, postH, 8),
    postMat,
  ).translateY(postH / 2));

  // Sign board (flat box at the top of the post)
  const board = new THREE.Mesh(new THREE.BoxGeometry(0.6, 0.28, 0.06), boardMat);
  board.position.set(0, postH - 0.05, 0);
  group.add(board);

  // Arrow (thin vertical triangle pointing up in local space — caller rotates
  // the group to face pad centre).
  const arrowGeo = new THREE.ConeGeometry(0.1, 0.22, 4);
  const arrow = new THREE.Mesh(arrowGeo, arrowMat);
  arrow.position.set(0, postH - 0.05, 0.065);
  arrow.rotation.x = Math.PI / 2; // point outward (along local +z / -z)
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
  const group = new THREE.Group();
  const r = 0.07;
  group.add(mesh(new THREE.CylinderGeometry(r * 0.8, r, height, 8), MAT.metalDark, 0, height / 2, 0));
  // Curved arm approximated by two segments reaching 1.2 m out.
  const arm1 = mesh(new THREE.CylinderGeometry(0.05, 0.05, 0.9, 6), MAT.metalDark, 0.3, height + 0.25, 0);
  arm1.rotation.z = -1.0;
  group.add(arm1);
  const head = mesh(new THREE.BoxGeometry(0.6, 0.12, 0.25), MAT.metal, 0.95, height + 0.55, 0);
  group.add(head);
  const lamp = new THREE.Mesh(new THREE.BoxGeometry(0.4, 0.04, 0.18), new THREE.MeshBasicMaterial({ color: 0xfff2c0 }));
  lamp.position.set(0.95, height + 0.48, 0);
  group.add(lamp);
  return {
    group,
    colliders: [
      { type: 'capsule', a: [0, 0, 0], b: [0, 0, height], radius: r },
      { type: 'capsule', a: threeToPhys(0, height, 0), b: threeToPhys(1.1, height + 0.55, 0), radius: 0.08 },
    ],
  };
}
