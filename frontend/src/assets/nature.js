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
