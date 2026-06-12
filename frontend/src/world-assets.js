import * as THREE from 'three';

// Procedural world-asset library.
//
// Every generator returns { group, colliders }:
//  - group: THREE.Group authored in the three.js frame (y up), local origin
//    at ground level, facing -z by default. Add it to the scene and move it
//    with position/rotation.y/scale like any object.
//  - colliders: array of primitive colliders in the *physics* frame
//    (x east, y north, z up), local to the asset origin. Shapes:
//      { type: 'capsule', a: [x,y,z], b: [x,y,z], radius }
//      { type: 'sphere',  center: [x,y,z], radius }
//      { type: 'box',     center: [x,y,z], half: [hx,hy,hz], yaw }
//    Callers transform these by the instance's world placement before
//    handing them to the Rust world.
//
// All randomness goes through a seeded RNG so an asset is fully described
// by (generator, seed, params) — the "asset file" is just a seed.

// --- seeded RNG (mulberry32) -------------------------------------------------

export function makeRng(seed) {
  let s = seed >>> 0;
  return function rng() {
    s |= 0; s = (s + 0x6d2b79f5) | 0;
    let t = Math.imul(s ^ (s >>> 15), 1 | s);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

function range(rng, lo, hi) { return lo + rng() * (hi - lo); }

// Map a three.js local point (y up, origin at ground) to physics local
// (z up). three (x, y, z) -> physics (x, -z, y).
function threeToPhys(x, y, z) { return [x, -z, y]; }

// --- shared materials (flat-shaded, instancing-friendly) ---------------------

const MAT = {
  bark: new THREE.MeshLambertMaterial({ color: 0x6b4a2f }),
  leaf: new THREE.MeshLambertMaterial({ color: 0x3f7a2e }),
  leafDark: new THREE.MeshLambertMaterial({ color: 0x2e5c22 }),
  wall: new THREE.MeshLambertMaterial({ color: 0xc9b8a0 }),
  roof: new THREE.MeshLambertMaterial({ color: 0x8a3b2b }),
  wood: new THREE.MeshLambertMaterial({ color: 0x8a6f4d }),
  metal: new THREE.MeshLambertMaterial({ color: 0x9aa0a6 }),
  metalDark: new THREE.MeshLambertMaterial({ color: 0x5f666d }),
  rock: new THREE.MeshLambertMaterial({ color: 0x8d8a83, flatShading: true }),
  container: new THREE.MeshLambertMaterial({ color: 0xb3503e }),
  containerAlt: new THREE.MeshLambertMaterial({ color: 0x3e6fb3 }),
  car: new THREE.MeshLambertMaterial({ color: 0x4a6fa5 }),
  glassDark: new THREE.MeshLambertMaterial({ color: 0x222a33 }),
  tire: new THREE.MeshLambertMaterial({ color: 0x1c1c1c }),
  gate: new THREE.MeshLambertMaterial({ color: 0xff6a00 }),
  gateAlt: new THREE.MeshLambertMaterial({ color: 0xffffff }),
  wire: new THREE.LineBasicMaterial({ color: 0x222222 }),
  grass: new THREE.MeshLambertMaterial({ color: 0x4d8a36, side: THREE.DoubleSide }),
};

function mesh(geo, mat, x = 0, y = 0, z = 0) {
  const m = new THREE.Mesh(geo, mat);
  m.position.set(x, y, z);
  m.castShadow = true;
  m.receiveShadow = true;
  return m;
}

// --- 1. tree -----------------------------------------------------------------

// Trunk capsule collider only; canopy is intentionally non-colliding so
// brushing leaves stays free and fun.
export function createTree(seed = 1, { height = null } = {}) {
  const rng = makeRng(seed);
  const h = height ?? range(rng, 5, 11);
  const trunkH = h * range(rng, 0.35, 0.5);
  const trunkR = h * range(rng, 0.022, 0.035);
  const group = new THREE.Group();

  const trunk = mesh(
    new THREE.CylinderGeometry(trunkR * 0.7, trunkR, trunkH, 7),
    MAT.bark, 0, trunkH / 2, 0,
  );
  group.add(trunk);

  // Canopy: 3-6 squashed icosahedra clustered around the crown.
  const blobs = 3 + Math.floor(rng() * 4);
  const crownY = trunkH + (h - trunkH) * 0.45;
  for (let i = 0; i < blobs; i++) {
    const r = (h - trunkH) * range(rng, 0.28, 0.45);
    const blob = mesh(
      new THREE.IcosahedronGeometry(r, 1),
      rng() < 0.5 ? MAT.leaf : MAT.leafDark,
      range(rng, -1, 1) * r * 0.8,
      crownY + range(rng, -0.3, 0.8) * r,
      range(rng, -1, 1) * r * 0.8,
    );
    blob.scale.y = range(rng, 0.7, 0.95);
    group.add(blob);
  }

  return {
    group,
    colliders: [
      { type: 'capsule', a: [0, 0, 0], b: [0, 0, trunkH + trunkR], radius: trunkR * 1.1 },
    ],
  };
}

// --- 2. building (shed/barn with doorway) -------------------------------------

export function createBuilding(seed = 1, { w = 6, d = 8, wallH = 3, roofH = 1.6 } = {}) {
  const rng = makeRng(seed);
  const group = new THREE.Group();
  const t = 0.15; // wall thickness
  const doorW = range(rng, 1.4, 2.2);
  const doorH = Math.min(wallH - 0.3, range(rng, 2.0, 2.6));

  // Front wall (at -z) split into two segments around the doorway, plus a
  // lintel above it — the hole is real so you can fly through.
  const segW = (w - doorW) / 2;
  group.add(mesh(new THREE.BoxGeometry(segW, wallH, t), MAT.wall, -(doorW + segW) / 2, wallH / 2, -d / 2));
  group.add(mesh(new THREE.BoxGeometry(segW, wallH, t), MAT.wall, (doorW + segW) / 2, wallH / 2, -d / 2));
  group.add(mesh(new THREE.BoxGeometry(doorW, wallH - doorH, t), MAT.wall, 0, doorH + (wallH - doorH) / 2, -d / 2));
  // Back and side walls.
  group.add(mesh(new THREE.BoxGeometry(w, wallH, t), MAT.wall, 0, wallH / 2, d / 2));
  group.add(mesh(new THREE.BoxGeometry(t, wallH, d), MAT.wall, -w / 2, wallH / 2, 0));
  group.add(mesh(new THREE.BoxGeometry(t, wallH, d), MAT.wall, w / 2, wallH / 2, 0));

  // Gabled roof: two slabs.
  const slope = Math.hypot(w / 2, roofH);
  const ang = Math.atan2(roofH, w / 2);
  const left = mesh(new THREE.BoxGeometry(slope + 0.3, 0.1, d + 0.6), MAT.roof, -w / 4, wallH + roofH / 2, 0);
  left.rotation.z = ang;
  const right = mesh(new THREE.BoxGeometry(slope + 0.3, 0.1, d + 0.6), MAT.roof, w / 4, wallH + roofH / 2, 0);
  right.rotation.z = -ang;
  group.add(left, right);
  // Gable end triangles (cheap: thin boxes scaled — use prisms via cylinder).
  for (const zs of [-1, 1]) {
    const tri = new THREE.Mesh(
      new THREE.CylinderGeometry(0, w / 2, roofH, 4, 1),
      MAT.wall,
    );
    tri.scale.z = 0.02;
    tri.rotation.y = Math.PI / 4;
    tri.position.set(0, wallH + roofH / 2, zs * (d / 2));
    group.add(tri);
  }

  const cap = (x, y, z, hx, hy, hz) => (
    { type: 'box', center: threeToPhys(x, y, z), half: [hx, hz, hy], yaw: 0 }
  );
  return {
    group,
    colliders: [
      cap(-(doorW + segW) / 2, wallH / 2, -d / 2, segW / 2, wallH / 2, t / 2),
      cap((doorW + segW) / 2, wallH / 2, -d / 2, segW / 2, wallH / 2, t / 2),
      cap(0, doorH + (wallH - doorH) / 2, -d / 2, doorW / 2, (wallH - doorH) / 2, t / 2),
      cap(0, wallH / 2, d / 2, w / 2, wallH / 2, t / 2),
      cap(-w / 2, wallH / 2, 0, t / 2, wallH / 2, d / 2),
      cap(w / 2, wallH / 2, 0, t / 2, wallH / 2, d / 2),
      // Roof approximated by one flat box at the eaves-to-ridge midplane —
      // landing on the roof works; the gable point is forgiving.
      cap(0, wallH + roofH * 0.5, 0, w / 2, roofH * 0.5, d / 2 + 0.3),
    ],
  };
}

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
export function createFence(seed = 1, { length = 12, height = 1.1, spacing = 2.0 } = {}) {
  const rng = makeRng(seed);
  const group = new THREE.Group();
  const colliders = [];
  const posts = Math.max(2, Math.round(length / spacing) + 1);
  const step = length / (posts - 1);
  for (let i = 0; i < posts; i++) {
    const x = i * step;
    const lean = range(rng, -0.03, 0.03);
    const post = mesh(new THREE.BoxGeometry(0.09, height, 0.09), MAT.wood, x, height / 2, 0);
    post.rotation.z = lean;
    group.add(post);
    colliders.push({ type: 'capsule', a: [x, 0, 0], b: [x, 0, height], radius: 0.05 });
  }
  for (const fy of [height * 0.55, height * 0.95]) {
    group.add(mesh(new THREE.BoxGeometry(length, 0.07, 0.04), MAT.wood, length / 2, fy, 0));
    colliders.push({
      type: 'capsule', a: [0, 0, fy], b: [length, 0, fy], radius: 0.035,
    });
  }
  return { group, colliders };
}

// --- 5. rock cluster ---------------------------------------------------------

export function createRocks(seed = 1, { count = 4, maxR = 0.9 } = {}) {
  const rng = makeRng(seed);
  const group = new THREE.Group();
  const colliders = [];
  for (let i = 0; i < count; i++) {
    const r = maxR * range(rng, 0.35, 1.0);
    const geo = new THREE.IcosahedronGeometry(r, 0);
    // Jitter vertices for a craggy look.
    const pos = geo.attributes.position;
    for (let v = 0; v < pos.count; v++) {
      pos.setXYZ(v, pos.getX(v) * range(rng, 0.85, 1.15), pos.getY(v) * range(rng, 0.7, 1.0), pos.getZ(v) * range(rng, 0.85, 1.15));
    }
    geo.computeVertexNormals();
    const x = range(rng, -1, 1) * maxR * 1.6;
    const z = range(rng, -1, 1) * maxR * 1.6;
    const rock = mesh(geo, MAT.rock, x, r * 0.55, z);
    rock.rotation.y = rng() * Math.PI * 2;
    group.add(rock);
    colliders.push({ type: 'sphere', center: threeToPhys(x, r * 0.5, z), radius: r * 0.85 });
  }
  return { group, colliders };
}

// --- 6. shipping container ----------------------------------------------------

export function createContainer(seed = 1, {} = {}) {
  const rng = makeRng(seed);
  // Standard 20ft: 6.06 x 2.44 x 2.59 m.
  const w = 2.44, h = 2.59, len = 6.06;
  const group = new THREE.Group();
  const matBody = rng() < 0.5 ? MAT.container : MAT.containerAlt;
  group.add(mesh(new THREE.BoxGeometry(w, h, len), matBody, 0, h / 2, 0));
  // Corrugation hint: thin ribs along the sides.
  for (let i = 0; i < 7; i++) {
    const z = -len / 2 + (i + 0.5) * (len / 7);
    for (const xs of [-1, 1]) {
      group.add(mesh(new THREE.BoxGeometry(0.04, h * 0.9, 0.18), matBody, xs * (w / 2 + 0.02), h / 2, z));
    }
  }
  return {
    group,
    colliders: [
      { type: 'box', center: [0, 0, h / 2], half: [w / 2, len / 2, h / 2], yaw: 0 },
    ],
  };
}

// --- 7. parked car ------------------------------------------------------------

export function createCar(seed = 1, {} = {}) {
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

// --- 8. race gate (square) ------------------------------------------------------

export function createSquareGate(seed = 1, { inner = 2.5, bar = 0.08 } = {}) {
  const group = new THREE.Group();
  const o = inner / 2 + bar / 2;
  const legH = 0.8; // gate bottom sits this far above ground
  const yC = legH + o; // center height of the opening
  const horiz = new THREE.BoxGeometry(inner + 2 * bar, bar, bar);
  const vert = new THREE.BoxGeometry(bar, inner, bar);
  group.add(mesh(horiz, MAT.gate, 0, legH + inner + bar / 2 + bar / 2, 0));
  group.add(mesh(horiz, MAT.gate, 0, legH - bar / 2 + bar / 2, 0));
  group.add(mesh(vert, MAT.gate, -o, yC, 0));
  group.add(mesh(vert, MAT.gate, o, yC, 0));
  // Legs.
  for (const xs of [-1, 1]) {
    group.add(mesh(new THREE.BoxGeometry(bar, legH, bar), MAT.gateAlt, xs * o, legH / 2, 0));
  }
  const seg = (ax, ay, bx, by) => ({
    type: 'capsule', a: threeToPhys(ax, ay, 0), b: threeToPhys(bx, by, 0), radius: bar * 0.7,
  });
  return {
    group,
    colliders: [
      seg(-o, legH, o, legH),
      seg(-o, legH + inner, o, legH + inner),
      seg(-o, legH, -o, legH + inner),
      seg(o, legH, o, legH + inner),
      seg(-o, 0, -o, legH),
      seg(o, 0, o, legH),
    ],
    centerHeight: yC,
  };
}

// --- 9. grass tufts (instanced, no colliders) -----------------------------------

// Pure speed-perception dressing: `count` cross-quad tufts scattered in a
// radius around the origin. Returns a single InstancedMesh.
export function createGrassField(seed = 1, { count = 800, radius = 40 } = {}) {
  const rng = makeRng(seed);
  const blade = new THREE.PlaneGeometry(0.35, 0.45);
  blade.translate(0, 0.22, 0);
  const inst = new THREE.InstancedMesh(blade, MAT.grass, count);
  const m = new THREE.Matrix4();
  const q = new THREE.Quaternion();
  const up = new THREE.Vector3(0, 1, 0);
  for (let i = 0; i < count; i++) {
    const a = rng() * Math.PI * 2;
    const r = Math.sqrt(rng()) * radius;
    q.setFromAxisAngle(up, rng() * Math.PI);
    const s = range(rng, 0.6, 1.5);
    m.compose(
      new THREE.Vector3(Math.cos(a) * r, 0, Math.sin(a) * r),
      q,
      new THREE.Vector3(s, s, s),
    );
    inst.setMatrixAt(i, m);
  }
  inst.instanceMatrix.needsUpdate = true;
  return { group: inst, colliders: [] };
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

// --- placement helper ---------------------------------------------------------

// Transform an asset's local physics-frame colliders by a world placement
// (physics frame: pos = [x,y,z], yaw about +z, uniform scale).
export function placeColliders(colliders, pos, yaw = 0, scale = 1) {
  const c = Math.cos(yaw), s = Math.sin(yaw);
  const xf = ([x, y, z]) => [
    pos[0] + scale * (x * c - y * s),
    pos[1] + scale * (x * s + y * c),
    pos[2] + scale * z,
  ];
  return colliders.map((col) => {
    switch (col.type) {
      case 'capsule':
        return { ...col, a: xf(col.a), b: xf(col.b), radius: col.radius * scale };
      case 'sphere':
        return { ...col, center: xf(col.center), radius: col.radius * scale };
      case 'box':
        return {
          ...col,
          center: xf(col.center),
          half: col.half.map((h) => h * scale),
          yaw: (col.yaw ?? 0) + yaw,
        };
      default:
        return col;
    }
  });
}
