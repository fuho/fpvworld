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
  const group = new THREE.Group();

  // The trunk runs all the way to the crown center, so canopy and trunk
  // always connect no matter how the blobs scatter.
  const crownY = trunkH + (h - trunkH) * 0.45;

  // Trunk: more cylinder segments + slight taper variation for visual richness.
  const trunk = mesh(
    new THREE.CylinderGeometry(trunkR * 0.55, trunkR, crownY, 10),
    MAT.bark, 0, crownY / 2, 0,
  );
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

  // Mid-trunk bark knot / branch stub for silhouette variety.
  if (rng() > 0.4) {
    const stubY = trunkH * range(rng, 0.5, 0.8);
    const stubA = rng() * Math.PI * 2;
    const stubLen = trunkR * range(rng, 2.5, 4.0);
    const stub = mesh(
      new THREE.CylinderGeometry(trunkR * 0.25, trunkR * 0.35, stubLen, 6),
      MAT.bark,
      Math.cos(stubA) * (trunkR + stubLen * 0.4), stubY,
      Math.sin(stubA) * (trunkR + stubLen * 0.4),
    );
    stub.rotation.z = Math.cos(stubA) * (Math.PI / 4);
    stub.rotation.x = -Math.sin(stubA) * (Math.PI / 4);
    group.add(stub);
  }

  // Canopy: higher-detail icosahedra (detail 2 instead of 1)
  const r0 = (h - trunkH) * range(rng, 0.4, 0.5);
  const core = mesh(new THREE.IcosahedronGeometry(r0, 2), MAT.leaf, 0, crownY, 0);
  core.scale.y = range(rng, 0.75, 0.9);
  group.add(core);

  // More canopy blobs with higher geometry detail
  const blobs = 3 + Math.floor(rng() * 4);
  for (let i = 0; i < blobs; i++) {
    const r = r0 * range(rng, 0.55, 0.85);
    const d = (r0 + r) * 0.55 * rng();
    const a = rng() * Math.PI * 2;
    const lift = range(rng, -0.3, 0.7);
    const detail = rng() > 0.4 ? 2 : 1;
    const blob = mesh(
      new THREE.IcosahedronGeometry(r, detail),
      rng() < 0.5 ? MAT.leaf : MAT.leafDark,
      Math.cos(a) * d,
      crownY + lift * d,
      Math.sin(a) * d,
    );
    blob.scale.y = range(rng, 0.7, 0.95);
    // Per-blob color tint for richer canopy — pick from a small palette
    const blobColors = [0x3f7a2e, 0x2e5c22, 0x4a8a36, 0x355e25, 0x3a7030, 0x276020];
    blob.material = new THREE.MeshLambertMaterial({
      color: blobColors[Math.floor(rng() * blobColors.length)],
    });
    group.add(blob);
  }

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

  // Tuft = two quads crossed at 90 deg, merged into one geometry so a tuft
  // reads as a clump from every angle instead of a lone billboard card.
  // Add a third diagonal quad for extra volume at minimal cost.
  const buildBladeGeo = (heightScale = 1.0) => {
    const p1 = new THREE.PlaneGeometry(0.35, 0.45 * heightScale);
    p1.translate(0, 0.2 * heightScale, 0);
    const p2 = p1.clone();
    p2.rotateY(Math.PI / 2);
    const p3 = p1.clone();
    p3.rotateY(Math.PI / 4);

    const pos1 = p1.getAttribute('position');
    const pos2 = p2.getAttribute('position');
    const pos3 = p3.getAttribute('position');
    const merged = new Float32Array((pos1.count + pos2.count + pos3.count) * 3);
    merged.set(pos1.array, 0);
    merged.set(pos2.array, pos1.count * 3);
    merged.set(pos3.array, (pos1.count + pos2.count) * 3);

    const geo = new THREE.BufferGeometry();
    geo.setAttribute('position', new THREE.Float32BufferAttribute(merged, 3));
    const idx1 = p1.getIndex().array;
    const idx2 = p2.getIndex().array;
    const idx3 = p3.getIndex().array;
    geo.setIndex([
      ...idx1,
      ...idx2.map((i) => i + pos1.count),
      ...idx3.map((i) => i + pos1.count + pos2.count),
    ]);
    geo.computeVertexNormals();
    return geo;
  };

  const bladeGeo = buildBladeGeo(1.0);
  const tallBladeGeo = buildBladeGeo(1.4);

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

    // Roughly half each variant uses tall blades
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
        m.compose(
          new THREE.Vector3(x, gAt(x, -z) - 0.04, z),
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
        m.compose(new THREE.Vector3(x, gAt(x, -z) - 0.04, z), q, new THREE.Vector3(s, s, s));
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
          new THREE.Vector3(x, gAt(x, -z) - 0.04, z),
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
