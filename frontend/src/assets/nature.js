// Nature world assets.

import * as THREE from 'three';
import { makeRng, range, threeToPhys, mesh, MAT } from './_kit.js';

// --- 1. tree -----------------------------------------------------------------

// Trunk capsule collider only; canopy is intentionally non-colliding so
// brushing leaves stays free and fun.
export function createTree(seed = 1, { height = null } = {}) {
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
    new THREE.CylinderGeometry(trunkR * 0.55, trunkR, crownY, 10),
    MAT.bark, 0, crownY / 2, 0,
  );
  trunk.rotation.x = leanX;
  trunk.rotation.z = leanZ;
  group.add(trunk);

  // Exposed root flares at the base — 3–4 radial ridges for drama.
  const rootCount = 3 + Math.floor(rng() * 2);
  const rootMat = new THREE.MeshLambertMaterial({ color: 0x5a3a20 });
  for (let i = 0; i < rootCount; i++) {
    const a = (i / rootCount) * Math.PI * 2 + rng() * 0.4;
    const rh = trunkR * range(rng, 1.6, 2.2);
    const rw = trunkR * range(rng, 0.4, 0.6);
    const rl = trunkR * range(rng, 2.2, 3.5);
    const root = mesh(
      new THREE.BoxGeometry(rw, rh, rl),
      rootMat,
      Math.cos(a) * (trunkR + rl * 0.35), rh / 2 - rh * 0.35,
      Math.sin(a) * (trunkR + rl * 0.35),
    );
    root.rotation.y = a;
    root.rotation.x = 0.18;
    group.add(root);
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

  // Helper: add a canopy cluster (1 core + 1-2 satellites) around a point
  const addCluster = (cx, cy, cz, baseR) => {
    const detail = baseR > 1.2 ? 2 : 1;
    const core = mesh(
      new THREE.IcosahedronGeometry(baseR, detail),
      MAT.leaf,
      cx, cy, cz,
    );
    core.scale.y = range(rng, 0.72, 0.92);
    const cIdx = Math.floor(rng() * leafColors.length);
    core.material = new THREE.MeshLambertMaterial({ color: leafColors[cIdx] });
    group.add(core);

    // 1-2 smaller satellite blobs overlapping the core so they always connect
    const satCount = 1 + Math.floor(rng() * 2);
    for (let s = 0; s < satCount; s++) {
      const sr = baseR * range(rng, 0.45, 0.72);
      const sa = rng() * Math.PI * 2;
      const sElev = range(rng, -0.3, 0.5);
      // Place satellite OVERLAPPING the core by keeping distance < baseR + sr
      const sdist = (baseR + sr) * range(rng, 0.4, 0.75);
      const sx = cx + Math.cos(sa) * sdist * Math.cos(sElev);
      const sy = cy + sdist * Math.sin(sElev);
      const sz = cz + Math.sin(sa) * sdist * Math.cos(sElev);
      const sDetail = sr > 0.8 ? 1 : 0;
      const sat = mesh(
        new THREE.IcosahedronGeometry(sr, sDetail),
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

export function createRocks(seed = 1, { count = 4, maxR = 0.9, groundAt = null } = {}) {
  const rng = makeRng(seed);
  const gAt = groundAt ?? (() => 0);
  const group = new THREE.Group();
  const colliders = [];

  // Size variation categories — small pebbles + large boulders for drama
  const sizeCategories = [0.25, 0.45, 0.75, 1.0, 1.4];

  for (let i = 0; i < count; i++) {
    // Biased toward varied sizes — favour at least one large rock
    const sizeBias = i === 0 ? range(rng, 0.7, 1.0) : range(rng, 0.25, 1.0);
    const r = maxR * sizeBias;

    // Higher detail for larger rocks, faceted low-poly for small ones
    const detail = r > maxR * 0.6 ? 1 : 0;
    const geo = new THREE.IcosahedronGeometry(r, detail);

    // Jitter vertices per-axis for craggy look — more aggressive on larger rocks
    const pos = geo.attributes.position;
    const jitter = r > maxR * 0.5 ? 0.18 : 0.12;
    for (let v = 0; v < pos.count; v++) {
      pos.setXYZ(
        v,
        pos.getX(v) * range(rng, 1 - jitter, 1 + jitter),
        pos.getY(v) * range(rng, 0.65, 1.0),  // flatten slightly
        pos.getZ(v) * range(rng, 1 - jitter, 1 + jitter),
      );
    }
    geo.computeVertexNormals();

    // Tighter cluster for small count, looser for large
    const spread = count > 5 ? 2.0 : 1.6;
    const x = range(rng, -1, 1) * maxR * spread;
    const z = range(rng, -1, 1) * maxR * spread;
    const g = gAt(x, -z);

    // Per-rock colour variation — mossy vs bare vs wet — pick from a palette
    const rockPalette = [
      0x7a8a70, 0x7e8d74, 0x768670,  // mossy green-grey variants
      0x9a9080, 0x9e9482, 0x988c78,  // warm tan variants
      0x8d8a83, 0x8a8880, 0x909088,  // neutral grey variants
    ];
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

    // Moss patches on top of larger rocks — thin ellipsoid cap for organic feel
    if (r > maxR * 0.55 && rng() > 0.45) {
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

// Pure speed-perception dressing: `count` crossed-quad tufts scattered in a
// radius around the origin. Returns a single InstancedMesh. `groundAt`
// (physics local frame -> height above the asset origin) drops every tuft
// onto the terrain so none of them hover on slopes.
export function createGrassField(seed = 1, { count = 800, radius = 40, groundAt = null } = {}) {
  const rng = makeRng(seed);
  const gAt = groundAt ?? (() => 0);

  // THREE colour variants for visual richness — pale, mid, deep green
  const grassColors = [
    new THREE.Color(0x4d8a36),
    new THREE.Color(0x3d7028),
    new THREE.Color(0x62a040),
    new THREE.Color(0x587a30),
    new THREE.Color(0x8db054),
  ];

  // Build a set of instanced meshes — one per color variant
  // Each variant handles count/5 blades so total stays the same.
  const variantCount = grassColors.length;
  const perVariant = Math.ceil(count / variantCount);

  // Tuft = three quads at 60° intervals (more coverage than 90°) forming a
  // star cross-section. Shift geometry down by half height so local origin sits
  // at the base of the tuft — tuft bottom is at y=0, top at y=height.
  // This guarantees tufts SIT ON THE GROUND when placed at gAt() with no offset.
  const buildTuftGeo = (tuftH = 0.45, tuftW = 0.35) => {
    // Three planes at 0°, 60°, 120° for denser star silhouette
    const planes = [0, Math.PI / 3, 2 * Math.PI / 3].map((angle) => {
      const p = new THREE.PlaneGeometry(tuftW, tuftH);
      // Shift so bottom edge sits at y=0 (local origin = ground level)
      p.translate(0, tuftH / 2, 0);
      p.rotateY(angle);
      return p;
    });

    const totalVerts = planes.reduce((s, p) => s + p.getAttribute('position').count, 0);
    const merged = new Float32Array(totalVerts * 3);
    let offset = 0;
    const idxArrays = [];
    let idxBase = 0;
    for (const p of planes) {
      const posAttr = p.getAttribute('position');
      merged.set(posAttr.array, offset * 3);
      const rawIdx = p.getIndex().array;
      idxArrays.push(...Array.from(rawIdx).map((i) => i + idxBase));
      idxBase += posAttr.count;
      offset += posAttr.count;
    }

    const geo = new THREE.BufferGeometry();
    geo.setAttribute('position', new THREE.Float32BufferAttribute(merged, 3));
    geo.setIndex(idxArrays);
    geo.computeVertexNormals();
    return geo;
  };

  const bladeGeo = buildTuftGeo(0.45, 0.35);
  const tallBladeGeo = buildTuftGeo(0.63, 0.30);

  const result = new THREE.Group();
  const m = new THREE.Matrix4();
  const q = new THREE.Quaternion();
  const up = new THREE.Vector3(0, 1, 0);

  // Pre-generate all positions so each variant visits different spots
  const positions = [];
  for (let i = 0; i < count; i++) {
    const a = rng() * Math.PI * 2;
    const r = Math.sqrt(rng()) * radius;
    const x = Math.cos(a) * r;
    const z = Math.sin(a) * r;
    const s = range(rng, 0.55, 1.6);
    const isTall = rng() > 0.75; // ~25% taller tufts for silhouette variety
    positions.push({ x, z, s, isTall });
  }

  for (let v = 0; v < variantCount; v++) {
    const matV = new THREE.MeshLambertMaterial({
      color: grassColors[v],
      side: THREE.DoubleSide,
    });
    const startIdx = v * perVariant;
    const endIdx = Math.min(startIdx + perVariant, count);
    const batchSize = endIdx - startIdx;
    if (batchSize <= 0) continue;

    // Roughly 25% of each variant uses tall blades
    const tallCount = Math.floor(batchSize * 0.25);
    const shortCount = batchSize - tallCount;

    if (shortCount > 0) {
      const instShort = new THREE.InstancedMesh(bladeGeo, matV, shortCount);
      instShort.castShadow = false;
      instShort.receiveShadow = true;
      let ci = 0;
      for (let i = startIdx; i < endIdx && ci < shortCount; i++) {
        if (positions[i].isTall) continue;
        const { x, z, s } = positions[i];
        q.setFromAxisAngle(up, rng() * Math.PI);
        // Place at gAt() exactly — tuft origin IS the base, so no vertical offset
        m.compose(
          new THREE.Vector3(x, gAt(x, -z), z),
          q,
          new THREE.Vector3(s, s, s),
        );
        instShort.setMatrixAt(ci++, m);
      }
      // Fill any remaining slots
      while (ci < shortCount) {
        const idx = startIdx + ci;
        const { x, z, s } = positions[Math.min(idx, count - 1)];
        q.setFromAxisAngle(up, rng() * Math.PI);
        m.compose(new THREE.Vector3(x, gAt(x, -z), z), q, new THREE.Vector3(s, s, s));
        instShort.setMatrixAt(ci++, m);
      }
      instShort.instanceMatrix.needsUpdate = true;
      result.add(instShort);
    }

    if (tallCount > 0) {
      // Tall blades slightly deeper green — offset via a parallel darker palette
      const tallGrassColors = [0x3a7028, 0x2d6020, 0x518a30, 0x466a25, 0x729040];
      const tallMat = new THREE.MeshLambertMaterial({
        color: tallGrassColors[v % tallGrassColors.length],
        side: THREE.DoubleSide,
      });
      const instTall = new THREE.InstancedMesh(tallBladeGeo, tallMat, tallCount);
      instTall.castShadow = false;
      instTall.receiveShadow = true;
      let ci = 0;
      for (let i = startIdx; i < endIdx && ci < tallCount; i++) {
        if (!positions[i].isTall) continue;
        const { x, z, s } = positions[i];
        q.setFromAxisAngle(up, rng() * Math.PI);
        m.compose(
          new THREE.Vector3(x, gAt(x, -z), z),
          q,
          new THREE.Vector3(s * 0.85, s, s * 0.85),
        );
        instTall.setMatrixAt(ci++, m);
      }
      while (ci < tallCount) {
        instTall.setMatrixAt(ci++, m);
      }
      instTall.instanceMatrix.needsUpdate = true;
      result.add(instTall);
    }
  }

  return { group: result, colliders: [] };
}

// --- 14. hay bales -------------------------------------------------------------------

// Round bales: chunky, knee-height, perfect low-proximity slalom and soft
// visual language for fields. Lying on their side, axis along local x.
export function createHayBales(seed = 1, { count = 3, groundAt = null } = {}) {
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

    // Bale body — more cylinder segments for rounder silhouette
    const hayColor = hayColors[Math.floor(rng() * hayColors.length)];
    const hayMat = new THREE.MeshLambertMaterial({ color: hayColor });
    const bale = mesh(new THREE.CylinderGeometry(r, r, w, 18), hayMat, x, g + r, z);
    bale.rotation.z = Math.PI / 2;
    bale.rotation.y = range(rng, -0.4, 0.4);
    group.add(bale);

    // Baling twine rings — 3–4 bands around the circumference
    const twineCount = 2 + Math.floor(rng() * 3);
    const twineMat = new THREE.MeshLambertMaterial({
      color: bindColors[Math.floor(rng() * bindColors.length)],
    });
    for (let t = 0; t < twineCount; t++) {
      const tOff = ((t + 0.5) / twineCount - 0.5) * w * 0.85;
      const twine = mesh(
        new THREE.TorusGeometry(r + 0.015, 0.025, 5, 18),
        twineMat,
        x + tOff * Math.cos(bale.rotation.y),  // approximate — laid flat
        g + r,
        z + tOff * Math.sin(bale.rotation.y),
      );
      twine.rotation.z = Math.PI / 2;
      twine.rotation.y = bale.rotation.y;
      group.add(twine);
    }

    // Cap discs on each flat end — slightly darker than the body
    const capMat = new THREE.MeshLambertMaterial({
      color: new THREE.Color(hayColor).multiplyScalar(0.82),
    });
    for (const side of [-1, 1]) {
      const cap = mesh(
        new THREE.CircleGeometry(r * 0.97, 18),
        capMat,
        x + side * (w / 2) * Math.cos(bale.rotation.y),
        g + r,
        z + side * (w / 2) * Math.sin(bale.rotation.y),
      );
      // Align cap face outward — the bale is rotated so the flat ends face along x
      cap.rotation.y = bale.rotation.y + Math.PI / 2;
      group.add(cap);
    }

    colliders.push({
      type: 'capsule',
      a: threeToPhys(x - w / 2, g + r, z),
      b: threeToPhys(x + w / 2, g + r, z),
      radius: r,
    });
  }
  return { group, colliders };
}
