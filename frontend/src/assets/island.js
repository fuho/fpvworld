// Island world assets.

import * as THREE from 'three';
import { makeRng, range, threeToPhys, mesh, MAT } from './_kit.js';

// Shared water material: matches renderer's sea plane + world-layout river so
// the lake reads as one water body.  Exported so world-layout can reuse it
// without importing a separate colour literal.
export const LAKE_MAT = new THREE.MeshLambertMaterial({
  color: 0x2e6f9e,
  transparent: true,
  opacity: 0.82,
  polygonOffset: true,
  polygonOffsetFactor: -1,
  polygonOffsetUnits: -1,
});

// --- 43. palm tree (island, curved trunk + drooping frond fan) ---------------

// Trunk capsule only — fronds are intentionally non-colliding so buzzing
// through the canopy is always possible. Realistic Azores coconut palm scale.
export function createPalmTree(seed = 1, { height = 8 } = {}) {
  const rng = makeRng(seed);
  const h = height;
  const trunkR = h * range(rng, 0.028, 0.038);
  const group = new THREE.Group();

  // Trunk: 5 tapered segments with a slight random lean to fake a curved trunk.
  const segs = 5;
  const leanX = range(rng, -0.18, 0.18); // total lean at crown (m per m of height)
  const leanZ = range(rng, -0.12, 0.12);
  let pY = 0;
  for (let i = 0; i < segs; i++) {
    const f0 = i / segs;
    const f1 = (i + 1) / segs;
    const segH = h * (f1 - f0);
    const r0 = trunkR * (1 - f0 * 0.4);
    const r1 = trunkR * (1 - f1 * 0.4);
    const cxBot = h * f0 * leanX;
    const czBot = h * f0 * leanZ;
    const cxTop = h * f1 * leanX;
    const czTop = h * f1 * leanZ;
    const seg = mesh(new THREE.CylinderGeometry(r1, r0, segH, 7), MAT.bark,
      (cxBot + cxTop) / 2, pY + segH / 2, (czBot + czTop) / 2);
    // Tilt each segment to align with the lean direction.
    seg.rotation.x = Math.atan2((czTop - czBot), segH);
    seg.rotation.z = -Math.atan2((cxTop - cxBot), segH);
    group.add(seg);
    pY += segH;
  }

  // Crown position (tip of lean).
  const crownX = h * leanX;
  const crownY = h;
  const crownZ = h * leanZ;

  // Frond fan: flat elongated cones drooping outward from the crown.
  const frondCount = 7 + Math.floor(rng() * 5); // 7–11
  const frondLen = h * range(rng, 0.45, 0.6);
  const frondR = frondLen * 0.065;
  for (let i = 0; i < frondCount; i++) {
    const angle = (i / frondCount) * Math.PI * 2 + rng() * 0.4;
    const droop = range(rng, 0.28, 0.52); // downward tilt as fraction of horizontal
    const frond = mesh(
      new THREE.ConeGeometry(frondR, frondLen, 5, 1),
      rng() < 0.7 ? MAT.leaf : MAT.leafDark,
      crownX + Math.cos(angle) * frondLen * 0.5,
      crownY - droop * frondLen * 0.5,
      crownZ + Math.sin(angle) * frondLen * 0.5,
    );
    // Point outward and droop down.
    frond.rotation.z = -(Math.PI / 2 - Math.atan(droop));
    frond.rotation.y = -angle;
    group.add(frond);
  }

  // Trunk capsule only — fronds fly-through by design.
  const physBase = threeToPhys(0, 0, 0);
  const physCrown = threeToPhys(crownX, crownY, crownZ);
  return {
    group,
    colliders: [
      { type: 'capsule', a: physBase, b: physCrown, radius: trunkR * 1.15 },
    ],
  };
}

// --- 44. dock (wooden pier on stilts over water) --------------------------------

// Deck sits ~1 m above waterline; stilts reach down ~2 m below origin.
// Only the deck and a few representative piles are collided — no invisible
// floor under the gaps, so low passes between stilts stay open.
export function createDock(seed = 1, { length = 10, width = 2.5 } = {}) {
  const rng = makeRng(seed);
  const group = new THREE.Group();
  const colliders = [];
  const deckT  = 0.12; // plank layer thickness
  const deckY  = 1.0;  // deck top surface height above origin (waterline)
  const pileR  = 0.10;
  const pileTop    = deckY;
  const pileBottom = -2.0; // reach into the water/seabed
  const pileH  = pileTop - pileBottom;

  // Deck planks — one wide slab tinted weathered wood.
  const deckMat = new THREE.MeshLambertMaterial({ color: 0x7a5c3a });
  group.add(mesh(
    new THREE.BoxGeometry(width, deckT, length),
    deckMat, 0, deckY - deckT / 2, 0,
  ));

  // Longitudinal stringers underneath the deck.
  for (const xs of [-1, 1]) {
    group.add(mesh(
      new THREE.BoxGeometry(0.12, 0.18, length),
      MAT.wood, xs * (width / 2 - 0.1), deckY - deckT - 0.09, 0,
    ));
  }

  // Stilts: pairs at each end + one pair mid-span.
  const pileZs = [-length / 2 + 0.4, 0, length / 2 - 0.4];
  for (const pz of pileZs) {
    for (const px of [-width / 2 + 0.15, width / 2 - 0.15]) {
      // Slight random lean for character.
      const lean = range(rng, -0.04, 0.04);
      const p = mesh(
        new THREE.CylinderGeometry(pileR * 0.8, pileR, pileH, 8),
        MAT.bark, px, pileBottom + pileH / 2, pz,
      );
      p.rotation.z = lean;
      group.add(p);
    }
  }

  // Deck collider (solid walking/landing surface).
  colliders.push({
    type: 'box',
    center: threeToPhys(0, deckY - deckT / 2, 0),
    half: [width / 2, length / 2, deckT / 2],
    yaw: 0,
  });

  // Collide three pile pairs (one per row) as capsules.
  for (const pz of pileZs) {
    colliders.push({
      type: 'capsule',
      a: threeToPhys(-width / 2 + 0.15, pileBottom, pz),
      b: threeToPhys(-width / 2 + 0.15, pileTop,    pz),
      radius: pileR,
    });
    colliders.push({
      type: 'capsule',
      a: threeToPhys(width / 2 - 0.15, pileBottom, pz),
      b: threeToPhys(width / 2 - 0.15, pileTop,    pz),
      radius: pileR,
    });
  }

  return { group, colliders };
}

// --- 45. small boat (moored rowing/fishing hull) --------------------------------

// Typical Azores/harbour skiff: ~3.6 m long, fibreglass or wood.
// Hull is a tapered box stack; gunwales read as a rim. Single box collider
// covers the solid hull — open interior is intentionally fly-through.
export function createSmallBoat(seed = 1, _opts = {}) {
  const rng = makeRng(seed);
  const group = new THREE.Group();

  const len  = range(rng, 3.2, 4.0);   // overall length
  const bm   = range(rng, 1.1, 1.4);   // beam (max width at mid-ship)
  const hullH = range(rng, 0.45, 0.60); // freeboard

  // Hull body colour: faded white, cream or pale blue (weathered paint)
  const hullColors = [0xe8e4d8, 0xd6cfc0, 0xb8c8d4, 0xc9d4bb];
  const hullMat = new THREE.MeshLambertMaterial({
    color: hullColors[(seed ^ (seed >>> 2)) % hullColors.length],
  });

  // Bottom slab — narrower than max beam, simulates rounded bilge
  const botW = bm * 0.55;
  group.add(mesh(new THREE.BoxGeometry(botW, hullH * 0.45, len * 0.82), hullMat,
    0, hullH * 0.22, 0));

  // Mid hull strake widens to full beam
  group.add(mesh(new THREE.BoxGeometry(bm, hullH * 0.5, len * 0.90), hullMat,
    0, hullH * 0.62, 0));

  // Gunwale cap — thin flat rim proud of the top
  const gunwaleMat = new THREE.MeshLambertMaterial({ color: 0x6b4a2f }); // dark wood trim
  group.add(mesh(new THREE.BoxGeometry(bm + 0.06, 0.06, len * 0.92), gunwaleMat,
    0, hullH + 0.03, 0));

  // Interior floor (visible if viewed from above)
  const floorMat = MAT.wood;
  group.add(mesh(new THREE.BoxGeometry(botW - 0.1, 0.04, len * 0.78), floorMat,
    0, 0.06, 0));

  // Thwarts (2–3 rowing seats spanning the beam)
  const thwartCount = 2 + Math.floor(rng() * 2);
  const thwartSpan = len * 0.55;
  for (let i = 0; i < thwartCount; i++) {
    const tz = -thwartSpan / 2 + (i + 0.5) * (thwartSpan / thwartCount);
    group.add(mesh(new THREE.BoxGeometry(bm * 0.82, 0.05, 0.18), floorMat,
      0, hullH * 0.72, tz));
  }

  // Bow post and stern post (small upright stubs)
  for (const zs of [-1, 1]) {
    group.add(mesh(new THREE.CylinderGeometry(0.04, 0.06, hullH * 0.35, 6), gunwaleMat,
      0, hullH + 0.04, zs * (len * 0.46)));
  }

  // Single box collider for the solid hull mass
  const physCenter = threeToPhys(0, hullH / 2, 0);
  const colliders = [
    { type: 'box', center: physCenter, half: [bm / 2, len / 2, hullH / 2], yaw: 0 },
  ];

  return { group, colliders };
}

// --- 46. lighthouse (red-white banded tower with lantern room) -------------------

// Classic Azores-feel lighthouse: ~12 m tower banded red/white, gallery
// walkway, glazed lantern room capped with a dark metal roof cone.
// Single capsule collider for the full tower — lantern room is solid.
export function createLighthouse(seed = 1, { height = 12 } = {}) {
  const rng = makeRng(seed);
  const group = new THREE.Group();

  const baseR  = height * 0.075;        // base radius scales with height
  const topR   = baseR * 0.72;          // tower tapers slightly
  const bands  = 5;                     // number of colour bands
  const bandH  = (height * 0.82) / bands;

  // Alternating red/white bands up the shaft.
  const matRed   = new THREE.MeshLambertMaterial({ color: 0xcc2222 });
  const matWhite = new THREE.MeshLambertMaterial({ color: 0xf0ede6 });
  for (let i = 0; i < bands; i++) {
    const y0 = i * bandH;
    const r0 = baseR - (baseR - topR) * (y0 / (height * 0.82));
    const r1 = baseR - (baseR - topR) * ((y0 + bandH) / (height * 0.82));
    const bandMat = i % 2 === 0 ? matWhite : matRed;
    group.add(mesh(new THREE.CylinderGeometry(r1, r0, bandH, 16), bandMat, 0, y0 + bandH / 2, 0));
  }

  // Small door cutout visual (a dark inset, no real hole needed at this scale).
  const doorH = height * 0.1, doorW = baseR * 0.55;
  group.add(mesh(new THREE.BoxGeometry(doorW, doorH, 0.12), MAT.metalDark, 0, doorH / 2 + 0.02, -baseR - 0.01));

  // Gallery deck (flat ring ledge).
  const galleryY = height * 0.82;
  const galleryR = topR + 0.45;
  group.add(mesh(new THREE.CylinderGeometry(galleryR, galleryR, 0.14, 20), MAT.metalDark, 0, galleryY + 0.07, 0));

  // Gallery railing — a thin torus ring standing on edge.
  const rail = new THREE.Mesh(
    new THREE.TorusGeometry(galleryR, 0.035, 6, 24),
    MAT.metal,
  );
  rail.rotation.x = Math.PI / 2;
  rail.position.set(0, galleryY + 0.55, 0);
  rail.castShadow = true;
  group.add(rail);

  // Lantern room: glazed cylinder + dark cone roof.
  const lanternH  = height * 0.12;
  const lanternR  = topR * 0.9;
  const lanternY  = galleryY + 0.14;
  group.add(mesh(new THREE.CylinderGeometry(lanternR, lanternR, lanternH, 16), MAT.glassDark, 0, lanternY + lanternH / 2, 0));
  group.add(mesh(new THREE.CylinderGeometry(0.04, lanternR + 0.08, lanternH * 0.6, 16), MAT.metalDark, 0, lanternY + lanternH + lanternH * 0.3, 0));
  // Tip finial.
  group.add(mesh(new THREE.CylinderGeometry(0.02, 0.06, 0.3, 8), MAT.metal, 0, lanternY + lanternH + lanternH * 0.62, 0));

  return {
    group,
    colliders: [
      // Full-tower capsule — base at ground, top at apex of lantern roof.
      { type: 'capsule', a: [0, 0, 0], b: [0, 0, height], radius: (baseR + topR) / 2 },
      // Gallery ledge ring approximated as a wide flat capsule at deck level.
      { type: 'capsule', a: threeToPhys(-galleryR, galleryY + 0.07, 0), b: threeToPhys(galleryR, galleryY + 0.07, 0), radius: 0.12 },
    ],
  };
}

// --- 47. inland lake surface (flat water disk at a local elevation) -----------
//
// Generates a circular lake mesh sitting at a fixed height above the terrain
// basin floor.  The disk is slightly larger than the collision radius so the
// water visually laps against the shore without a hard geometric edge.
// No physics colliders — the lake's splash region is handled by the Rust
// LakeRegion in Terrain, not by a world-collider shape.
//
// Params:
//   cx, cy     — lake centre in physics frame (x east, y north), metres
//   surfaceZ   — water surface elevation, metres (above the basin floor)
//   radius     — visual radius of the disk, metres; typically slightly larger
//                than the physics LakeRegion radius for a natural shoreline
//   segments   — triangle segments around the circle (default 64)
//
// The returned group is in three.js frame: origin at the lake centre projected
// to the water surface (y = surfaceZ).  Caller positions it accordingly.
export function createLakeSurface({ cx = 0, cy = 0, surfaceZ = 0.33, radius = 16, segments = 64 } = {}) {
  const geo = new THREE.CircleGeometry(radius, segments);
  // CircleGeometry is in the x-z plane by default; rotate to be horizontal (y up).
  geo.rotateX(-Math.PI / 2);
  const m = new THREE.Mesh(geo, LAKE_MAT);
  // Position: three.js frame has y up, so physics (cx, cy, surfaceZ) maps to
  // three (cx, surfaceZ, -cy).  The caller places the group via position.set,
  // so keep the local origin at (0, 0, 0) and let world-layout position it.
  m.receiveShadow = true;
  const group = new THREE.Group();
  group.add(m);
  return {
    group,
    // No colliders — crash/splash is handled by LakeRegion in the Rust physics.
    colliders: [],
    // Metadata the caller can surface to the scene / debug panel.
    meta: { cx, cy, surfaceZ, radius },
  };
}
