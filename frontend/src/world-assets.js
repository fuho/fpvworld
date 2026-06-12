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

  // The trunk runs all the way to the crown center, so canopy and trunk
  // always connect no matter how the blobs scatter.
  const crownY = trunkH + (h - trunkH) * 0.45;
  const trunk = mesh(
    new THREE.CylinderGeometry(trunkR * 0.55, trunkR, crownY, 7),
    MAT.bark, 0, crownY / 2, 0,
  );
  group.add(trunk);

  // Canopy: a core blob anchored on the crown, satellites kept close
  // enough to always intersect it (no floating leaf balls).
  const r0 = (h - trunkH) * range(rng, 0.4, 0.5);
  const core = mesh(new THREE.IcosahedronGeometry(r0, 1), MAT.leaf, 0, crownY, 0);
  core.scale.y = range(rng, 0.75, 0.9);
  group.add(core);
  const blobs = 2 + Math.floor(rng() * 4);
  for (let i = 0; i < blobs; i++) {
    const r = r0 * range(rng, 0.55, 0.85);
    const d = (r0 + r) * 0.55 * rng(); // < r0 + r, so it overlaps the core
    const a = rng() * Math.PI * 2;
    const lift = range(rng, -0.3, 0.7);
    const blob = mesh(
      new THREE.IcosahedronGeometry(r, 1),
      rng() < 0.5 ? MAT.leaf : MAT.leafDark,
      Math.cos(a) * d,
      crownY + lift * d,
      Math.sin(a) * d,
    );
    blob.scale.y = range(rng, 0.7, 0.95);
    group.add(blob);
  }

  return {
    group,
    colliders: [
      { type: 'capsule', a: [0, 0, 0], b: [0, 0, crownY], radius: trunkR * 1.1 },
    ],
  };
}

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

// --- 5. rock cluster ---------------------------------------------------------

export function createRocks(seed = 1, { count = 4, maxR = 0.9, groundAt = null } = {}) {
  const rng = makeRng(seed);
  const gAt = groundAt ?? (() => 0);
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
    const g = gAt(x, -z);
    const rock = mesh(geo, MAT.rock, x, g + r * 0.55, z);
    rock.rotation.y = rng() * Math.PI * 2;
    group.add(rock);
    colliders.push({ type: 'sphere', center: threeToPhys(x, g + r * 0.5, z), radius: r * 0.85 });
  }
  return { group, colliders };
}

// --- 6. shipping container ----------------------------------------------------

// Container color palette: red, blue, green, tan, grey, white, orange, dark-brown.
const CONTAINER_COLORS = [0xb3503e, 0x3e6fb3, 0x4a7c3f, 0xc4a35a, 0x737b82, 0xcfccca, 0xc8621a, 0x5c3d2e];

export function createContainer(seed = 1, {} = {}) {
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

// Pure speed-perception dressing: `count` crossed-quad tufts scattered in a
// radius around the origin. Returns a single InstancedMesh. `groundAt`
// (physics local frame -> height above the asset origin) drops every tuft
// onto the terrain so none of them hover on slopes.
export function createGrassField(seed = 1, { count = 800, radius = 40, groundAt = null } = {}) {
  const rng = makeRng(seed);
  const gAt = groundAt ?? (() => 0);
  // Tuft = two quads crossed at 90 deg, merged into one geometry so a tuft
  // reads as a clump from every angle instead of a lone billboard card.
  const p1 = new THREE.PlaneGeometry(0.35, 0.45);
  p1.translate(0, 0.2, 0);
  const p2 = p1.clone();
  p2.rotateY(Math.PI / 2);
  const blade = new THREE.BufferGeometry();
  const pos1 = p1.getAttribute('position'), pos2 = p2.getAttribute('position');
  const merged = new Float32Array((pos1.count + pos2.count) * 3);
  merged.set(pos1.array, 0);
  merged.set(pos2.array, pos1.count * 3);
  blade.setAttribute('position', new THREE.Float32BufferAttribute(merged, 3));
  const idx1 = p1.getIndex().array, idx2 = p2.getIndex().array;
  blade.setIndex([...idx1, ...idx2.map((i) => i + pos1.count)]);
  blade.computeVertexNormals();

  const inst = new THREE.InstancedMesh(blade, MAT.grass, count);
  const m = new THREE.Matrix4();
  const q = new THREE.Quaternion();
  const up = new THREE.Vector3(0, 1, 0);
  for (let i = 0; i < count; i++) {
    const a = rng() * Math.PI * 2;
    const r = Math.sqrt(rng()) * radius;
    const x = Math.cos(a) * r, z = Math.sin(a) * r;
    q.setFromAxisAngle(up, rng() * Math.PI);
    const s = range(rng, 0.6, 1.5);
    m.compose(
      // Sunk a touch so blade roots never float on micro-slopes.
      new THREE.Vector3(x, gAt(x, -z) - 0.04, z),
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

// --- 14. hay bales -------------------------------------------------------------------

// Round bales: chunky, knee-height, perfect low-proximity slalom and soft
// visual language for fields. Lying on their side, axis along local x.
export function createHayBales(seed = 1, { count = 3, groundAt = null } = {}) {
  const rng = makeRng(seed);
  const gAt = groundAt ?? (() => 0);
  const group = new THREE.Group();
  const colliders = [];
  const hay = new THREE.MeshLambertMaterial({ color: 0xc9a84c });
  for (let i = 0; i < count; i++) {
    const r = range(rng, 0.7, 0.85);
    const w = range(rng, 1.2, 1.5);
    const x = i * 3.2 + range(rng, -0.6, 0.6);
    const z = range(rng, -1.5, 1.5);
    const g = gAt(x, -z);
    const bale = mesh(new THREE.CylinderGeometry(r, r, w, 14), hay, x, g + r, z);
    bale.rotation.z = Math.PI / 2;
    bale.rotation.y = range(rng, -0.4, 0.4);
    group.add(bale);
    colliders.push({
      type: 'capsule',
      a: threeToPhys(x - w / 2, g + r, z),
      b: threeToPhys(x + w / 2, g + r, z),
      radius: r,
    });
  }
  return { group, colliders };
}

// --- 15. flag pylon ------------------------------------------------------------------

// Tall slalom marker with a triangular flag — classic race-course furniture.
export function createFlagPylon(seed = 1, { height = 4 } = {}) {
  const rng = makeRng(seed);
  const group = new THREE.Group();
  const r = 0.05;
  group.add(mesh(new THREE.CylinderGeometry(r, r * 1.4, height, 8), MAT.gateAlt, 0, height / 2, 0));
  // Flat pennant: a vertical triangle off the pole tip with a soft bend (two
  // panels) so it reads as cloth, not a cone.
  const flagH = height * 0.32;
  const flagL = flagH * 1.5;
  const tipBend = flagL * 0.12;
  const fGeo = new THREE.BufferGeometry();
  fGeo.setAttribute('position', new THREE.Float32BufferAttribute([
    0, 0, 0, //          hoist top
    0, -flagH, 0, //     hoist bottom
    flagL * 0.55, -flagH * 0.45, tipBend * 0.4, // mid-fly crease
    flagL, -flagH * 0.5, tipBend, //             fly tip
  ], 3));
  fGeo.setIndex([0, 1, 2, 0, 2, 3, 1, 3, 2]);
  fGeo.computeVertexNormals();
  const flag = new THREE.Mesh(fGeo, new THREE.MeshLambertMaterial({
    color: rng() < 0.5 ? 0xff6a00 : 0xe6007e,
    side: THREE.DoubleSide,
  }));
  flag.position.set(0, height - 0.05, 0);
  flag.rotation.y = range(rng, -0.4, 0.4);
  group.add(flag);
  return {
    group,
    colliders: [
      { type: 'capsule', a: [0, 0, 0], b: [0, 0, height], radius: r * 1.4 },
    ],
  };
}
