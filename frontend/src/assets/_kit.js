// Shared kit for the procedural world-asset library: seeded RNG, frame helper,
// flat-shaded material palette, mesh factory, and the collider placement util.
// Generator functions live in the sibling category modules and import from here.

import * as THREE from 'three';

// Procedural world-asset library.
//
// Every generator returns { group, colliders }:
//  - group: THREE.Group authored in the three.js frame (y up), local origin
//    at ground level, facing -z by default. Add it to the scene and move it
//    with position/rotation.y/scale like any object.
//  - colliders: array of primitive colliders in the *physics* frame
//    (x east, y north, z up), local to the asset origin. Shapes:
//      { type: 'cylinder', a: [x,y,z], b: [x,y,z], radius }  // flat ends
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

export function range(rng, lo, hi) { return lo + rng() * (hi - lo); }

// Map a three.js local point (y up, origin at ground) to physics local
// (z up). three (x, y, z) -> physics (x, -z, y).
export function threeToPhys(x, y, z) { return [x, -z, y]; }

// --- shared materials (flat-shaded, instancing-friendly) ---------------------

export const MAT = {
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

export function mesh(geo, mat, x = 0, y = 0, z = 0) {
  const m = new THREE.Mesh(geo, mat);
  m.position.set(x, y, z);
  m.castShadow = true;
  m.receiveShadow = true;
  return m;
}

// --- pure geometry helpers ---------------------------------------------------

// Hyperboloid radius profile used by cooling towers.
// t in [0,1]: 0 = base, 1 = top.  Returns the outer radius at height t.
// The profile curves smoothly from `radius` (base) through `waistR` (minimum,
// at fractional height `waistFrac`) up to `topR` (crown).
export function hyperboloidR(t, waistFrac, waistR, topR, radius) {
  const d = (t - waistFrac) / Math.max(waistFrac, 1 - waistFrac);
  return waistR + (d * d) * (t < waistFrac ? radius - waistR : topR - waistR);
}

// Catenary (parabolic sag) interpolation for wire / cable spans.
// `from` and `to` are [x, y, z] world points (three.js frame).
// `sag` is the midpoint drop in metres (positive = droops down).
// `t` in [0, 1] parameterises the span.
// Returns the y-coordinate (height) at parameter t.
export function catenaryY(from, to, sag, t) {
  return from[1] + (to[1] - from[1]) * t - sag * 4 * t * (1 - t);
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
      case 'cylinder':
        return { ...col, a: xf(col.a), b: xf(col.b), radius: col.radius * scale,
          ...(col.inner_radius && { inner_radius: col.inner_radius * scale }) };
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
