// Nature world assets.

import * as THREE from 'three';
import { makeRng, range, threeToPhys, mesh, MAT } from './_kit.js';

// --- 1. tree -----------------------------------------------------------------

// Trunk capsule collider only; canopy is intentionally non-colliding so
// brushing leaves stays free and fun.
export function createTree(seed = 1, { height = null, pine = false } = {}) {
  const rng = makeRng(seed);
  const h = height ?? range(rng, 5, 11);
  const trunkH = h * range(rng, 0.35, 0.5);
  const trunkR = h * range(rng, 0.022, 0.035);

  // Slight lean for character — small random tilt on x/z axes
  const leanX = range(rng, -0.06, 0.06);
  const leanZ = range(rng, -0.06, 0.06);

  const group = new THREE.Group();

  // The trunk runs all the way to the crown base so branches and canopy
  // always connect no matter how they scatter.
  const crownY = trunkH + (h - trunkH) * 0.45;

  // Trunk: tapered cylinder with slight lean applied as rotation on the group
  const trunk = mesh(
    new THREE.CylinderGeometry(trunkR * 0.55, trunkR * 1.12, crownY, 10),
    MAT.bark, 0, crownY / 2, 0,
  );
  trunk.rotation.x = leanX;
  trunk.rotation.z = leanZ;
  group.add(trunk);

  // Organic flared root collar merging the trunk smoothly into the soil
  // (extends slightly below y = 0 so trunks stay grounded on sloped hills).
  const rootMat = new THREE.MeshLambertMaterial({ color: 0x5c3e24 });
  const collarH = Math.max(0.28, trunkR * 2.2);
  const collarGeo = new THREE.CylinderGeometry(trunkR * 0.98, trunkR * 1.72, collarH, 10, 1);
  const cv = collarGeo.getAttribute('position');
  for (let i = 0; i < cv.count; i++) {
    const x = cv.getX(i), y = cv.getY(i), z = cv.getZ(i);
    if (y < 0 && x * x + z * z > 1e-6) {
      const a = Math.atan2(z, x);
      const lobe = 1 + 0.18 * Math.sin(4 * a + seed) + 0.12 * Math.cos(3 * a - seed * 0.7);
      cv.setXYZ(i, x * lobe, y, z * lobe);
    }
  }
  collarGeo.computeVertexNormals();
  group.add(mesh(collarGeo, rootMat, 0, collarH * 0.36, 0));

  // 4–5 smooth, gently arching tapered root spurs curving down into the soil
  // (no blocky rectangular boxes).
  const rootCount = 4 + Math.floor(rng() * 2);
  const spurUp = new THREE.Vector3(0, 1, 0);
  const addTaperedSpur = (p0, p1, r0, r1) => {
    const dx = p1.x - p0.x, dy = p1.y - p0.y, dz = p1.z - p0.z;
    const len = Math.hypot(dx, dy, dz);
    if (len < 1e-4) return;
    const seg = mesh(new THREE.CylinderGeometry(r1, r0, len, 6), rootMat,
      (p0.x + p1.x) * 0.5, (p0.y + p1.y) * 0.5, (p0.z + p1.z) * 0.5);
    const q = new THREE.Quaternion().setFromUnitVectors(spurUp, new THREE.Vector3(dx / len, dy / len, dz / len));
    seg.quaternion.copy(q);
    group.add(seg);
  };
  for (let i = 0; i < rootCount; i++) {
    const a = (i / rootCount) * Math.PI * 2 + range(rng, -0.28, 0.28);
    const ca = Math.cos(a), sa = Math.sin(a);
    const reach = trunkR * range(rng, 2.2, 3.2);
    const rBase = trunkR * range(rng, 0.38, 0.52);
    const p0 = new THREE.Vector3(ca * trunkR * 0.65, trunkR * range(rng, 0.9, 1.35), sa * trunkR * 0.65);
    const p1 = new THREE.Vector3(ca * (trunkR * 1.15 + reach * 0.48), trunkR * range(rng, 0.22, 0.42), sa * (trunkR * 1.15 + reach * 0.48));
    const p2 = new THREE.Vector3(ca * (trunkR + reach), -0.14, sa * (trunkR + reach));
    addTaperedSpur(p0, p1, rBase, rBase * 0.65);
    addTaperedSpur(p1, p2, rBase * 0.65, rBase * 0.18);
  }

  if (pine) {
    // Layer overlapping whorls on the same trunk. Distort by direction so
    // duplicated vertices on the cone seam and cap stay welded.
    const greens = [0x213f36, 0x285044, 0x355d49, 0x426b4c, 0x507754];
    for (let i = 0; i < greens.length; i++) {
      const r = h * (0.21 - 0.027 * i);
      const geo = new THREE.ConeGeometry(r, h * 0.34, 20);
      const v = geo.getAttribute('position');
      for (let j = 0; j < v.count; j++) {
        const x = v.getX(j), z = v.getZ(j);
        if (x * x + z * z < 1e-8) continue;
        const a = Math.atan2(z, x);
        const bough = 1 + 0.16 * Math.cos(10 * a) + 0.12 * Math.sin(3 * a + seed + i);
        v.setXYZ(j, x * bough, v.getY(j) - r * (bough - 1), z * bough);
      }
      geo.computeVertexNormals();
      const crown = mesh(geo, new THREE.MeshLambertMaterial({ color: greens[i] }),
        0, h * (0.35 + i * 0.12), 0);
      crown.rotation.y = rng() * Math.PI;
      group.add(crown);
    }
    return { group, colliders: [{ type: 'capsule', a: [0, 0, 0], b: [0, 0, crownY], radius: trunkR * 1.1 }] };
  }

  // --- Branches: 2-4 real branches growing from upper trunk ------------------
  // Each branch is a tapered cylinder angled outward and upward. We record the
  // world tip position of each branch so canopy clusters can anchor to them.

  const branchCount = 2 + Math.floor(rng() * 3); // 2–4
  const branchTips = []; // { x, y, z } of branch tip in group-local space

  const barkColors = [0x6b4a2f, 0x5d3e25, 0x7a5535, 0x634428];
  for (let i = 0; i < branchCount; i++) {
    const angle = (i / branchCount) * Math.PI * 2 + rng() * 0.9; // azimuth
    const heightFrac = range(rng, 0.55, 0.90);  // fraction of trunk height
    const baseY = trunkH * heightFrac;           // where it sprouts from trunk
    const brLen = trunkR * range(rng, 5, 10);   // branch length
    const elev = range(rng, 0.35, 0.65);         // elevation angle (radians from horizontal)

    // Tip in group-local space
    const tipX = Math.cos(angle) * brLen * Math.cos(elev);
    const tipY = baseY + brLen * Math.sin(elev);
    const tipZ = Math.sin(angle) * brLen * Math.cos(elev);
    branchTips.push({ x: tipX, y: tipY, z: tipZ });

    // Branch cylinder: base at trunk surface, tip outward
    // Centre = midpoint between trunk top-of-base and tip
    const midX = tipX * 0.5;
    const midY = (baseY + tipY) * 0.5;
    const midZ = tipZ * 0.5;

    const bColIdx = Math.floor(rng() * barkColors.length);
    const brMat = new THREE.MeshLambertMaterial({ color: barkColors[bColIdx] });
    const brR = trunkR * range(rng, 0.28, 0.42);
    const branch = mesh(
      new THREE.CylinderGeometry(brR * 0.5, brR, brLen, 6),
      brMat,
      midX, midY, midZ,
    );
    // Rotate the cylinder (default along Y) to point from base to tip
    branch.rotation.order = 'YXZ';
    branch.rotation.y = -angle;                   // azimuth
    branch.rotation.z = -(Math.PI / 2 - elev);   // tilt from vertical

    group.add(branch);
  }

  // Canopy: large core blob anchored to the trunk top (crownY),
  // then additional blobs anchored to each branch tip — NO floating.
  const r0 = (h - trunkH) * range(rng, 0.38, 0.52);
  const leafColors = [0x3f7a2e, 0x2e5c22, 0x4a8a36, 0x355e25, 0x3a7030, 0x276020, 0x518a38];

  function foliage(radius, detail) {
    const geo = new THREE.IcosahedronGeometry(radius, detail);
    const v = geo.getAttribute('position');
    for (let i = 0; i < v.count; i++) {
      const x = v.getX(i), y = v.getY(i), z = v.getZ(i);
      const scale = 1 + 0.14 * Math.sin((x + 2 * z) * 3 / radius + seed)
        + 0.1 * Math.cos((y - z) * 8 / radius);
      v.setXYZ(i, x * scale, y * scale, z * scale);
    }
    geo.computeVertexNormals();
    return geo;
  }

  // Helper: add a canopy cluster (1 core + 2-3 layered satellites) around a point
  // with vertical sun-to-shade tonal shift so crowns read fuller and less spherical.
  const addCluster = (cx, cy, cz, baseR) => {
    const detail = baseR > 1.1 ? 2 : 1;
    const core = mesh(
      foliage(baseR, detail),
      MAT.leaf,
      cx, cy, cz,
    );
    core.scale.set(range(rng, 0.92, 1.12), range(rng, 0.68, 0.88), range(rng, 0.92, 1.12));
    const cIdx = Math.floor(rng() * leafColors.length);
    core.material = new THREE.MeshLambertMaterial({ color: leafColors[cIdx] });
    group.add(core);

    // 2-3 overlapping satellite puffs so canopies read as natural foliage billows
    const satCount = 2 + Math.floor(rng() * 2);
    for (let s = 0; s < satCount; s++) {
      const sr = baseR * range(rng, 0.44, 0.72);
      const sa = (s / satCount) * Math.PI * 2 + rng() * 1.1;
      const sElev = range(rng, -0.35, 0.52);
      const sdist = (baseR + sr) * range(rng, 0.38, 0.72);
      const sx = cx + Math.cos(sa) * sdist * Math.cos(sElev);
      const sy = cy + sdist * Math.sin(sElev);
      const sz = cz + Math.sin(sa) * sdist * Math.cos(sElev);
      const sDetail = sr > 0.75 ? 1 : 0;
      const sat = mesh(
        foliage(sr, sDetail),
        MAT.leaf,
        sx, sy, sz,
      );
      sat.scale.y = range(rng, 0.7, 0.95);
      const sIdx = Math.floor(rng() * leafColors.length);
      sat.material = new THREE.MeshLambertMaterial({ color: leafColors[sIdx] });
      group.add(sat);
    }
  };

  // Crown cluster at top of trunk
  addCluster(0, crownY, 0, r0);

  // One cluster per branch tip — each anchored to the tip, no gap
  for (const tip of branchTips) {
    const br = r0 * range(rng, 0.45, 0.72);
    addCluster(tip.x, tip.y, tip.z, br);
  }

  // Collider: trunk capsule only — numerically identical to original formula
  return {
    group,
    colliders: [
      { type: 'capsule', a: [0, 0, 0], b: [0, 0, crownY], radius: trunkR * 1.1 },
    ],
  };
}

// --- 5. rock cluster ---------------------------------------------------------

export function createRocks(seed = 1, {
  count = 4, maxR = 0.9, groundAt = null, moss = true, palette = 'temperate',
} = {}) {
  const rng = makeRng(seed);
  const gAt = groundAt ?? (() => 0);
  const group = new THREE.Group();
  const colliders = [];

  const rockPalette = palette === 'desert'
    ? [
      0xa66341, 0x9c5b3b, 0xb26d48,  // red-ochre sandstone
      0x8e5236, 0xba7c55, 0x966044,  // warm canyon clay
      0x844e34, 0xad704c, 0x9e6748,  // sun-baked terracotta
    ]
    : [
      0x7a8a70, 0x7e8d74, 0x768670,  // mossy green-grey variants
      0x9a9080, 0x9e9482, 0x988c78,  // warm tan variants
      0x8d8a83, 0x8a8880, 0x909088,  // neutral grey variants
    ];

  for (let i = 0; i < count; i++) {
    // Biased toward varied sizes — favour at least one large rock
    const sizeBias = i === 0 ? range(rng, 0.7, 1.0) : range(rng, 0.25, 1.0);
    const r = maxR * sizeBias;

    // Higher detail for larger rocks, faceted low-poly for small ones
    const detail = r > maxR * 0.6 ? 1 : 0;
    const geo = new THREE.IcosahedronGeometry(r, detail);

    // Non-indexed faces share positions. Give all copies of a corner
    // the same distortion so the rock stays watertight.
    const pos = geo.attributes.position;
    const jitter = r > maxR * 0.5 ? 0.18 : 0.12;
    const corners = new Map();
    for (let v = 0; v < pos.count; v++) {
      const x = pos.getX(v), y = pos.getY(v), z = pos.getZ(v);
      const key = x + ',' + y + ',' + z;
      // Keep the seed sequence for subsequent boulders and their colliders.
      const offset = [x * range(rng, 1 - jitter, 1 + jitter),
        y * range(rng, 0.65, 1), z * range(rng, 1 - jitter, 1 + jitter)];
      if (!corners.has(key)) corners.set(key, offset);
      pos.setXYZ(v, ...corners.get(key));
    }
    geo.computeVertexNormals();

    // Tighter cluster for small count, looser for large
    const spread = count > 5 ? 2.0 : 1.6;
    const x = range(rng, -1, 1) * maxR * spread;
    const z = range(rng, -1, 1) * maxR * spread;
    const g = gAt(x, -z);

    // Per-rock colour variation from the selected biome palette
    const rockColor = rockPalette[Math.floor(rng() * rockPalette.length)];
    const rockMat = new THREE.MeshLambertMaterial({
      color: rockColor,
      flatShading: true,
    });

    const rock = mesh(geo, rockMat, x, g + r * 0.55, z);
    rock.rotation.y = rng() * Math.PI * 2;
    rock.rotation.x = range(rng, -0.15, 0.15);
    rock.rotation.z = range(rng, -0.1, 0.1);
    group.add(rock);

    // Moss patches on top of larger rocks — omitted in arid/desert biomes
    if (moss && r > maxR * 0.55 && rng() > 0.45) {
      const mossPalette = [0x4a7030, 0x3d6028, 0x527838, 0x456830];
      const mossColor = mossPalette[Math.floor(rng() * mossPalette.length)];
      const mossMat = new THREE.MeshLambertMaterial({ color: mossColor });
      const mossR = r * range(rng, 0.45, 0.70);
      const mossGeo = new THREE.SphereGeometry(mossR, 6, 4,
        0, Math.PI * 2, 0, Math.PI * 0.45); // upper hemisphere cap only
      const moss = mesh(mossGeo, mossMat, x, g + r * 0.55 + r * range(rng, 0.35, 0.55), z);
      moss.rotation.y = rng() * Math.PI * 2;
      group.add(moss);
    }

    // Small accent pebbles around large rocks
    if (r > maxR * 0.6 && rng() > 0.4) {
      const pebbleCount = 1 + Math.floor(rng() * 3);
      for (let p = 0; p < pebbleCount; p++) {
        const pr = r * range(rng, 0.1, 0.25);
        const pa = rng() * Math.PI * 2;
        const pd = r * range(rng, 1.1, 1.9);
        const px = x + Math.cos(pa) * pd;
        const pz = z + Math.sin(pa) * pd;
        const pg = gAt(px, -pz);
        const pebGeo = new THREE.IcosahedronGeometry(pr, 0);
        const pebPos = pebGeo.attributes.position;
        for (let v = 0; v < pebPos.count; v++) {
          pebPos.setXYZ(v,
            pebPos.getX(v) * range(rng, 0.8, 1.2),
            pebPos.getY(v) * range(rng, 0.55, 0.9),
            pebPos.getZ(v) * range(rng, 0.8, 1.2),
          );
        }
        pebGeo.computeVertexNormals();
        const pebble = mesh(pebGeo, rockMat, px, pg + pr * 0.5, pz);
        pebble.rotation.y = rng() * Math.PI * 2;
        group.add(pebble);
        // No extra collider for tiny pebbles — footprint unchanged
      }
    }

    colliders.push({ type: 'sphere', center: threeToPhys(x, g + r * 0.5, z), radius: r * 0.85 });
  }
  return { group, colliders };
}

// --- 9. grass tufts (instanced, no colliders) -----------------------------------

// Build a fuller, plush multi-blade grass tuft geometry with grounded dark root
// AO and softly arching sunlit tips. Shared by static patches and the dynamic
// low-altitude plush turf carpet.
export function buildLushGrassGeometry(seed = 1, { blades = 12, heightScale = 1.0, spread = 0.22 } = {}) {
  const rng = makeRng(seed);
  const pos = [], colors = [], indices = [];
  for (let i = 0; i < blades; i++) {
    const a = i * 2.39996 + range(rng, -0.18, 0.18);
    const x = Math.cos(a), z = Math.sin(a);
    const h = range(rng, 0.15, 0.34) * heightScale;
    const r = range(rng, 0.01, spread);
    const wBase = range(rng, 0.024, 0.036);
    const bend = range(rng, 0.09, 0.19);
    const blade = (d, y, w, light) => {
      pos.push(x * d - z * w, y, z * d + x * w);
      colors.push(light * 0.96, light, light * 0.78);
    };
    for (const sign of [-1, 1]) blade(r, -0.04, sign * wBase, 0.26);
    for (const sign of [-1, 1]) blade(r + bend * 0.38, h * 0.58, sign * (wBase * 0.58), 0.78);
    blade(r + bend, h, 0, 1.32);
    const j = i * 5;
    indices.push(j, j + 1, j + 2, j + 2, j + 1, j + 3, j + 2, j + 3, j + 4);
  }
  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  geo.setAttribute('color', new THREE.Float32BufferAttribute(colors, 3));
  geo.setIndex(indices);
  geo.computeVertexNormals();
  return geo;
}

// A single instanced draw per patch. Tapered blades share a dark root
// and bend away from the centre of the clump toward their sunlit tips.
export function createGrassField(seed = 1, {
  count = 800, radius = 40, groundAt = () => 0, accept = () => true,
} = {}) {
  const rng = makeRng(seed);
  const geo = buildLushGrassGeometry(seed);
  const grass = new THREE.InstancedMesh(geo,
    new THREE.MeshLambertMaterial({ vertexColors: true, side: THREE.DoubleSide }), count);
  const matrix = new THREE.Matrix4(), rotation = new THREE.Quaternion();
  const up = new THREE.Vector3(0, 1, 0);
  const palette = [0x658734, 0x76963d, 0x4b7034, 0x8ea04f, 0x5d8233, 0x7d9842].map(c => new THREE.Color(c));
  let placed = 0;
  for (let i = 0; i < count; i++) {
    const a = rng() * Math.PI * 2, r = Math.sqrt(rng()) * radius;
    const x = Math.cos(a) * r, z = Math.sin(a) * r;
    if (!accept(x, -z)) continue;
    rotation.setFromAxisAngle(up, rng() * Math.PI * 2);
    const scale = range(rng, 0.65, 1.45);
    matrix.compose(new THREE.Vector3(x, groundAt(x, -z), z), rotation, new THREE.Vector3(scale, scale, scale));
    grass.setMatrixAt(placed, matrix);
    grass.setColorAt(placed++, palette[Math.floor(rng() * palette.length)]);
  }
  grass.count = placed;
  grass.castShadow = false;
  grass.receiveShadow = true;
  // Cull distant grass patches cleanly beyond ~85–100 m (pilot-height stays lush,
  // high aerial / far-shoreline views skip hundreds of thousands of sub-pixel tufts).
  const maxDistSq = Math.max(85, radius + 72) ** 2;
  (grass.userData ||= {}).grassCullDistSq = maxDistSq;
  grass.onBeforeRender = (_r, _s, cam) => {
    if (!cam?.position) return;
    const dx = cam.position.x - grass.position.x;
    const dy = cam.position.y - grass.position.y;
    const dz = cam.position.z - grass.position.z;
    grass.count = (dx * dx + dy * dy + dz * dz) > maxDistSq ? 0 : placed;
  };
  const group = new THREE.Group();
  group.add(grass);
  return { group, colliders: [] };
}

// --- 14. hay bales -------------------------------------------------------------------

// Round bales: chunky, knee-height, perfect low-proximity slalom and soft
// visual language for fields. Lying on their side, axis along local x.
export function createHayBales(seed = 1, { count = 3, groundAt = null, accept = null } = {}) {
  const rng = makeRng(seed);
  const gAt = groundAt ?? (() => 0);
  const group = new THREE.Group();
  const colliders = [];

  // More hay colour variety — golden, darker straw, bleached
  const hayColors = [0xc9a84c, 0xb8942a, 0xd4bc6a, 0xa89040, 0xc0b050];
  const bindColors = [0x6e5a2a, 0x554822, 0x7a6030]; // baling twine

  for (let i = 0; i < count; i++) {
    const r = range(rng, 0.7, 0.9);
    const w = range(rng, 1.2, 1.6);
    const x = i * 3.2 + range(rng, -0.6, 0.6);
    const z = range(rng, -1.5, 1.5);
    const g = gAt(x, -z);
    const yaw = range(rng, -0.4, 0.4);
    const cy = Math.cos(yaw), sy = Math.sin(yaw);

    // Bale body — cylinder laid on its side along local X, then rotated by yaw around Y.
    // Note: in Three.js, rotating local (dx, 0, 0) by +yaw around Y moves it to (dx*cos(yaw), 0, -dx*sin(yaw)).
    const hayColor = hayColors[Math.floor(rng() * hayColors.length)];
    const twineCount = 2 + Math.floor(rng() * 3);
    const bindColor = bindColors[Math.floor(rng() * bindColors.length)];
    // Consume every seed draw even if the site fails, keeping later bales stable.
    if (accept && !accept(x, -z)) continue;
    const hayMat = new THREE.MeshLambertMaterial({ color: hayColor });
    const bale = mesh(new THREE.CylinderGeometry(r, r, w, 18), hayMat, x, g + r, z);
    bale.rotation.order = 'YXZ';
    bale.rotation.y = yaw;
    bale.rotation.z = Math.PI / 2;
    group.add(bale);

    // Baling twine rings — TorusGeometry lies in XY (normal along Z); rotating around Y
    // by (yaw + PI/2) wraps each ring cleanly around the bale's rotated cylinder axis.
    const twineMat = new THREE.MeshLambertMaterial({ color: bindColor });
    for (let t = 0; t < twineCount; t++) {
      const tOff = ((t + 0.5) / twineCount - 0.5) * w * 0.82;
      const twine = mesh(
        new THREE.TorusGeometry(r + 0.012, 0.022, 6, 18),
        twineMat,
        x + tOff * cy,
        g + r,
        z - tOff * sy,
      );
      twine.rotation.y = yaw + Math.PI / 2;
      group.add(twine);
    }

    // Cap discs on each flat end — offset slightly proud (w/2 + 0.008) to prevent Z-fighting
    // and facing outward along ±local X.
    const capMat = new THREE.MeshLambertMaterial({
      color: new THREE.Color(hayColor).multiplyScalar(0.82),
    });
    for (const side of [-1, 1]) {
      const dist = side * (w / 2 + 0.008);
      const cap = mesh(
        new THREE.CircleGeometry(r * 0.95, 18),
        capMat,
        x + dist * cy,
        g + r,
        z - dist * sy,
      );
      cap.rotation.y = yaw + side * (Math.PI / 2);
      group.add(cap);
    }

    colliders.push({
      type: 'cylinder',
      a: threeToPhys(x - (w / 2) * cy, g + r, z + (w / 2) * sy),
      b: threeToPhys(x + (w / 2) * cy, g + r, z - (w / 2) * sy),
      radius: r,
    });
  }
  return { group, colliders };
}

// --- 15. layered desert rock strata / mesa spire (Canyon silhouettes) --------

// Stepped horizontal sedimentary sandstone bands with faceted ledges, caprock
// overhangs, and grounded talus skirt so canyon bends read as distinct landmarks
// instead of uniform bare slopes and repeated pines.
export function createRockStrata(seed = 1, {
  height = 10,
  radius = 3.2,
  style = 'butte', // 'butte' | 'spire' | 'ledge'
  groundAt = null,
} = {}) {
  const rng = makeRng(seed);
  const gAt = groundAt ?? (() => 0);
  const group = new THREE.Group();

  const strataColors = [
    0x7c3e2a, // deep ironstone rust
    0xb5643e, // warm Navajo terracotta
    0xd4a474, // sunlit buff sandstone
    0x945034, // weathered canyon ochre
    0xc48b60, // pale banded siltstone
    0x6e3a28, // dark mineral vein
    0xcba178, // caprock cream-tan
  ];

  // Sink base skirt below lowest local corner so sloped cliff ledges stay grounded.
  const baseDrop = Math.min(
    0,
    gAt(radius * 0.7, 0),
    gAt(-radius * 0.7, 0),
    gAt(0, radius * 0.7),
    gAt(0, -radius * 0.7),
  ) - 1.2;

  const tiers = style === 'spire' ? 6 : style === 'ledge' ? 4 : 5;
  const totalH = height - baseDrop;
  let yCursor = baseDrop;
  const stretchX = style === 'ledge' ? range(rng, 1.45, 1.95) : range(rng, 0.9, 1.25);
  const stretchZ = style === 'ledge' ? range(rng, 0.65, 0.9) : range(rng, 0.85, 1.2);
  const baseYaw = rng() * Math.PI * 2;

  for (let t = 0; t < tiers; t++) {
    const f = t / Math.max(1, tiers - 1);
    const tierH = (totalH / tiers) * (t === 0 ? 1.25 : t === tiers - 1 ? 0.72 : range(rng, 0.82, 1.15));
    // Taper upward, with a crisp harder caprock lip near the top for silhouette punch
    let taper = style === 'spire'
      ? 1.18 - f * 0.72
      : style === 'ledge'
        ? 1.12 - f * 0.36
        : 1.15 - f * 0.52;
    if (t === tiers - 1 && style !== 'ledge') taper *= 1.14;
    if (t === tiers - 2 && style === 'spire') taper *= 0.76;

    const rBot = Math.max(0.45, radius * taper * (t === 0 ? 1.25 : 1.04));
    const rTop = Math.max(0.38, radius * taper * (t === tiers - 1 ? 0.92 : 0.96));
    const segs = 7 + (seed + t) % 3;
    const geo = new THREE.CylinderGeometry(rTop, rBot, tierH * 1.08, segs, 1);
    const pos = geo.attributes.position;
    const corners = new Map();
    for (let v = 0; v < pos.count; v++) {
      const vx = pos.getX(v), vy = pos.getY(v), vz = pos.getZ(v);
      const a = Math.atan2(vz, vx);
      const key = `${Math.round(a * 100)},${vy > 0 ? 1 : -1}`;
      if (!corners.has(key)) {
        const jagged = 1 + 0.16 * Math.sin(3 * a + seed + t * 1.7) + 0.11 * Math.cos(5 * a - t);
        corners.set(key, jagged);
      }
      const j = corners.get(key);
      pos.setXYZ(v, vx * j * stretchX, vy, vz * j * stretchZ);
    }
    geo.computeVertexNormals();

    const mat = new THREE.MeshLambertMaterial({
      color: strataColors[(seed + t * 2) % strataColors.length],
      flatShading: true,
    });
    const shiftX = (t > 0 ? range(rng, -0.22, 0.22) : 0) * radius * 0.4;
    const shiftZ = (t > 0 ? range(rng, -0.22, 0.22) : 0) * radius * 0.4;
    const slab = mesh(geo, mat, shiftX, yCursor + tierH * 0.5, shiftZ);
    slab.rotation.y = baseYaw + t * 0.18;
    group.add(slab);
    yCursor += tierH * 0.94;
  }

  // 2–3 weathered talus boulders anchoring the strata foot
  const talusCount = 2 + (seed % 2);
  for (let i = 0; i < talusCount; i++) {
    const a = baseYaw + (i / talusCount) * Math.PI * 2 + range(rng, -0.4, 0.4);
    const dist = radius * range(rng, 0.85, 1.35);
    const bx = Math.cos(a) * dist * stretchX;
    const bz = Math.sin(a) * dist * stretchZ;
    const br = radius * range(rng, 0.22, 0.36);
    const bg = gAt(bx, -bz);
    const bMat = new THREE.MeshLambertMaterial({
      color: strataColors[(seed + i + 1) % strataColors.length],
      flatShading: true,
    });
    const boulder = mesh(new THREE.IcosahedronGeometry(br, 0), bMat, bx, bg + br * 0.45, bz);
    boulder.scale.set(1.2, 0.65, 0.95);
    boulder.rotation.y = a;
    group.add(boulder);
  }

  const coreR = radius * Math.min(stretchX, stretchZ) * 0.65;
  return {
    group,
    colliders: [
      { type: 'cylinder', a: [0, 0, Math.max(baseDrop, -1.1)], b: [0, 0, yCursor - 0.1], radius: coreR },
    ],
  };
}
