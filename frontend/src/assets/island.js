// Island world assets.

import * as THREE from 'three';
import { makeRng, range, threeToPhys, mesh, MAT } from './_kit.js';

// Shared water material: matches renderer's sea plane + world-layout river so
// the lake reads as one water body.  Exported so world-layout can reuse it
// without importing a separate colour literal.
export const LAKE_MAT = new THREE.MeshLambertMaterial({
  color: 0x2e6f9e,
  transparent: true,
  opacity: 0.85,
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

  // Flared root collar anchoring the palm cleanly into sandy / sloped ground.
  const barkDark = new THREE.MeshLambertMaterial({ color: 0x67472d });
  const barkLight = new THREE.MeshLambertMaterial({ color: 0x7b583a });
  const ringMat = new THREE.MeshLambertMaterial({ color: 0x563922 });
  group.add(mesh(
    new THREE.CylinderGeometry(trunkR * 0.98, trunkR * 1.55, trunkR * 1.9, 9),
    barkDark, 0, trunkR * 0.6, 0,
  ));

  // Trunk: 8 tapered segments following a graceful quadratic bow curve rather
  // than a straight stick, with subtle leaf-scar rings at each segment joint.
  const segs = 8;
  const leanX = range(rng, -0.18, 0.18); // total lean at crown (m per m of height)
  const leanZ = range(rng, -0.12, 0.12);
  const upAxis = new THREE.Vector3(0, 1, 0);
  const curveAt = (f) => {
    const bow = Math.pow(f, 1.55);
    return new THREE.Vector3(h * bow * leanX, h * f, h * bow * leanZ);
  };
  for (let i = 0; i < segs; i++) {
    const f0 = i / segs;
    const f1 = (i + 1) / segs;
    const p0 = curveAt(f0);
    const p1 = curveAt(f1);
    const dx = p1.x - p0.x, dy = p1.y - p0.y, dz = p1.z - p0.z;
    const segLen = Math.hypot(dx, dy, dz);
    const r0 = trunkR * (1 - f0 * 0.44);
    const r1 = trunkR * (1 - f1 * 0.44);
    const seg = mesh(
      new THREE.CylinderGeometry(r1, r0, segLen * 1.03, 8),
      i % 2 === 0 ? barkDark : barkLight,
      (p0.x + p1.x) * 0.5, (p0.y + p1.y) * 0.5, (p0.z + p1.z) * 0.5,
    );
    const qSeg = new THREE.Quaternion().setFromUnitVectors(
      upAxis,
      new THREE.Vector3(dx / segLen, dy / segLen, dz / segLen),
    );
    seg.quaternion.copy(qSeg);
    group.add(seg);
    // Subtle raised leaf-scar collar every other joint
    if (i > 0 && i < segs - 1) {
      const collar = mesh(
        new THREE.CylinderGeometry(r0 * 1.06, r0 * 1.02, 0.06, 8),
        ringMat, p0.x, p0.y, p0.z,
      );
      collar.quaternion.copy(qSeg);
      group.add(collar);
    }
  }

  // Crown position (tip of curved trunk).
  const crownPt = curveAt(1);
  const crownX = crownPt.x;
  const crownY = crownPt.y;
  const crownZ = crownPt.z;

  // Fibrous green-brown crownshaft hub right where the frond tiers emerge.
  const shaftMat = new THREE.MeshLambertMaterial({ color: 0x4f6028 });
  group.add(mesh(
    new THREE.CylinderGeometry(trunkR * 0.85, trunkR * 0.62, 0.42, 8),
    shaftMat, crownX, crownY - 0.08, crownZ,
  ));

  // Multi-tier naturally arched palm crown (3 botanical tiers):
  //   - Lower tier: older olive-green fronds arching heavily downward
  //   - Mid tier: main sweeping canopy fronds rising then cascading gracefully
  //   - Upper tier: younger bright fronds reaching upward and arching outward
  const baseFrondLen = h * range(rng, 0.44, 0.56);
  const midribMat = new THREE.MeshLambertMaterial({ color: 0x356422 });
  const tierMats = [
    new THREE.MeshLambertMaterial({ color: 0x466d26 }), // lower older olive
    new THREE.MeshLambertMaterial({ color: 0x327428 }), // mid rich palm
    new THREE.MeshLambertMaterial({ color: 0x4b9132 }), // upper fresh bright
  ];
  const tierMatsAlt = [
    new THREE.MeshLambertMaterial({ color: 0x3a6121 }),
    new THREE.MeshLambertMaterial({ color: 0x2b6622 }),
    new THREE.MeshLambertMaterial({ color: 0x579c39 }),
  ];

  // Shared leaflet blade geometry (tapered flat ribbon, scaled per blade along the arch).
  const bladeGeo = new THREE.BoxGeometry(0.11, 0.016, 0.72);
  const tiers = [
    { count: 5, yOff: -0.10, lenMul: 0.92, launch: 0.08, arch: 0.64, matIdx: 0, phase: 0.25 },
    { count: 7, yOff:  0.02, lenMul: 1.04, launch: 0.42, arch: 0.74, matIdx: 1, phase: 0.00 },
    { count: 5, yOff:  0.14, lenMul: 0.78, launch: 0.92, arch: 0.66, matIdx: 2, phase: 0.55 },
  ];

  const ribSegs = 4;
  for (const tier of tiers) {
    for (let i = 0; i < tier.count; i++) {
      const az = ((i + tier.phase) / tier.count) * Math.PI * 2 + range(rng, -0.22, 0.22);
      const len = baseFrondLen * tier.lenMul * range(rng, 0.88, 1.12);
      const launch = tier.launch + range(rng, -0.08, 0.08);
      const arch = tier.arch * range(rng, 0.88, 1.14);
      const frondGroup = new THREE.Group();
      frondGroup.position.set(crownX, crownY + tier.yOff, crownZ);
      frondGroup.rotation.y = -az;

      // Parabolic arch profile in the frond's local (y, z) plane:
      //   z(t) = L * t (horizontal outward reach with slight foreshortening as tip bends down)
      //   y(t) = L * (sin(launch) * t - arch * t * t)
      const ptAt = (t) => new THREE.Vector3(
        0,
        len * (Math.sin(launch) * t - arch * t * t),
        len * (t * (1 - 0.14 * t * t)),
      );

      // Curved midrib spine (4 connected tapered segments following the arch)
      for (let s = 0; s < ribSegs; s++) {
        const a = ptAt(s / ribSegs);
        const b = ptAt((s + 1) / ribSegs);
        const dx = b.x - a.x, dy = b.y - a.y, dz = b.z - a.z;
        const segL = Math.hypot(dx, dy, dz);
        const rStart = 0.042 * (1 - (s / ribSegs) * 0.65);
        const rEnd = 0.042 * (1 - ((s + 1) / ribSegs) * 0.65);
        const rib = mesh(
          new THREE.CylinderGeometry(rEnd, rStart, segL * 1.04, 4),
          midribMat,
          (a.x + b.x) * 0.5, (a.y + b.y) * 0.5, (a.z + b.z) * 0.5,
        );
        const qRib = new THREE.Quaternion().setFromUnitVectors(
          upAxis,
          new THREE.Vector3(dx / segL, dy / segL, dz / segL),
        );
        rib.quaternion.copy(qRib);
        frondGroup.add(rib);
      }

      // Pinnate leaflets feathering along the arched spine, following the local
      // curve tangent and drooping in a natural V-fold on both sides.
      const leaflets = 7;
      const matA = tierMats[tier.matIdx];
      const matB = tierMatsAlt[tier.matIdx];
      for (let l = 1; l <= leaflets; l++) {
        const t = l / (leaflets + 0.6);
        const p = ptAt(t);
        const pNext = ptAt(Math.min(1, t + 0.05));
        const tangentPitch = Math.atan2(pNext.y - p.y, Math.max(1e-4, pNext.z - p.z));
        // Leaflets are widest around t = 0.35..0.55 and taper smoothly to the tip
        const envelope = Math.sin(Math.pow(t, 0.78) * Math.PI);
        const bladeLen = len * 0.25 * (0.45 + 0.75 * envelope);
        const bladeW = 0.09 + 0.07 * envelope;
        const sweep = 0.42 + t * 0.48;

        for (const side of [-1, 1]) {
          const blade = mesh(bladeGeo, l % 2 === 0 ? matA : matB, 0, 0, 0);
          blade.scale.set(bladeW / 0.11, 1, bladeLen / 0.72);
          // Offset outward along the leaflet direction so its base touches the curved rib
          const outX = side * Math.sin(sweep) * bladeLen * 0.46;
          const outZ = Math.cos(sweep) * bladeLen * 0.30;
          const droopY = -bladeLen * (0.14 + 0.22 * t);
          blade.position.set(p.x + outX, p.y + droopY, p.z + outZ);
          blade.rotation.order = 'YXZ';
          blade.rotation.y = side * (Math.PI / 2 - sweep);
          blade.rotation.x = -tangentPitch + 0.22 + 0.25 * t;
          blade.rotation.z = -side * (0.34 + 0.22 * t);
          frondGroup.add(blade);
        }
      }

      // Narrow pointed tip blade extending smoothly along the drooping tip tangent
      const tipP = ptAt(0.96);
      const tipEnd = ptAt(1.0);
      const tipPitch = Math.atan2(tipEnd.y - tipP.y, Math.max(1e-4, tipEnd.z - tipP.z));
      const tipBlade = mesh(bladeGeo, matA, tipEnd.x, tipEnd.y - 0.04, tipEnd.z + 0.08);
      tipBlade.scale.set(0.75, 1, (len * 0.16) / 0.72);
      tipBlade.rotation.x = -tipPitch;
      frondGroup.add(tipBlade);

      group.add(frondGroup);
    }
  }

  // Coconut cluster at the crown base — 3–4 spheres nestled under the crownshaft
  const coconutCount = 3 + Math.floor(rng() * 2);
  const coconutMat = new THREE.MeshLambertMaterial({ color: 0x4a3018 });
  for (let c = 0; c < coconutCount; c++) {
    const ca = (c / coconutCount) * Math.PI * 2 + rng() * 0.5;
    const cd = trunkR * range(rng, 0.75, 1.25);
    const coconut = new THREE.Mesh(new THREE.SphereGeometry(0.14, 7, 6), coconutMat);
    coconut.position.set(
      crownX + Math.cos(ca) * cd,
      crownY - 0.22,
      crownZ + Math.sin(ca) * cd,
    );
    coconut.castShadow = true;
    group.add(coconut);
  }

  // Trunk capsule only — fronds fly-through by design.
  const trunk = f => {
    const { x, y, z } = curveAt(f);
    return threeToPhys(x, y, z);
  };
  const colliders = Array.from({ length: 4 }, (_, i) => ({
    type: 'capsule', a: trunk(i / 4), b: trunk((i + 1) / 4), radius: trunkR * (1 - (i + 0.5) * 0.11),
  }));
  return { group, colliders };
}

// --- 44. dock (wooden pier on stilts over water) --------------------------------

// Deck sits ~1 m above waterline; stilts reach down ~2 m below origin.
// Only the deck and a few representative piles are collided — no invisible
// floor under the gaps, so low passes between stilts stay open.
export function createDock(seed = 1, {
  length = 10,
  width = 2.5,
  pileDepth = 2.0,
  groundAt = null,
  shoreRamp = false,
  lantern = false,
} = {}) {
  const rng = makeRng(seed);
  const group = new THREE.Group();
  const colliders = [];
  const deckT  = 0.12; // plank layer thickness
  const deckY  = 1.0;  // deck top surface height above origin (waterline)
  const pileR  = 0.11;
  const pileTop    = deckY;
  const defaultBottom = -Math.max(2.0, pileDepth);

  // Deck planks — weathered timber tones with visible seams for low-altitude speed cues
  const deckTones = [0x7c6144, 0x6c5338, 0x866c4f, 0x5f4a34];
  const deckMats = deckTones.map((c) => new THREE.MeshLambertMaterial({ color: c }));
  const plankDarkMat = deckMats[1];
  const plankCount = Math.round(length / 0.28);
  const plankW = length / plankCount;
  for (let p = 0; p < plankCount; p++) {
    const pz = -length / 2 + (p + 0.5) * plankW;
    const pm = deckMats[(p + Math.floor(rng() * 4)) % deckMats.length];
    group.add(mesh(
      new THREE.BoxGeometry(width - 0.04, deckT, plankW - 0.025),
      pm, 0, deckY - deckT / 2, pz,
    ));
  }

  // Longitudinal stringers underneath the deck.
  for (const xs of [-1, 1]) {
    group.add(mesh(
      new THREE.BoxGeometry(0.14, 0.20, length),
      MAT.wood, xs * (width / 2 - 0.12), deckY - deckT - 0.10, 0,
    ));
  }

  // Deck edge cap boards — long thin strips along the sides for a finished look
  for (const xs of [-1, 1]) {
    group.add(mesh(
      new THREE.BoxGeometry(0.08, deckT + 0.05, length),
      plankDarkMat, xs * width / 2, deckY - deckT / 2, 0,
    ));
  }

  // Stilts: spaced every ~3.5–4.5 m so long piers stay well supported into seabed.
  const bayCount = Math.max(2, Math.round(length / 4.2));
  const pileZs = [];
  for (let i = 0; i <= bayCount; i++) {
    pileZs.push(-length / 2 + 0.45 + (i / bayCount) * (length - 0.9));
  }
  const wetPileMat = new THREE.MeshLambertMaterial({ color: 0x3f3326 }); // dark tide-stained lower piling
  const pileBottoms = [];
  for (const pz of pileZs) {
    let rowBottom = defaultBottom;
    for (const px of [-width / 2 + 0.15, width / 2 - 0.15]) {
      const seabed = groundAt ? groundAt(px, -pz) : null;
      const pBot = Number.isFinite(seabed) ? Math.min(defaultBottom, seabed - 0.7) : defaultBottom;
      rowBottom = Math.min(rowBottom, pBot);
      const pH = pileTop - pBot;
      const lean = range(rng, -0.04, 0.04);
      const p = mesh(
        new THREE.CylinderGeometry(pileR * 0.78, pileR, pH, 8),
        MAT.bark, px, pBot + pH / 2, pz,
      );
      p.rotation.z = lean;
      group.add(p);
      // Tide-line dark moss/water stain sleeve near y=0
      group.add(mesh(
        new THREE.CylinderGeometry(pileR * 0.94, pileR * 0.98, 0.55, 8),
        wetPileMat, px, 0.05, pz,
      ));
    }
    pileBottoms.push(rowBottom);
    // Horizontal cross-beam just under deck stringers + lower brace
    const braceLen = width - 0.24;
    group.add(mesh(new THREE.BoxGeometry(braceLen, 0.14, 0.12), MAT.wood, 0, deckY - deckT - 0.20, pz));
    group.add(mesh(new THREE.BoxGeometry(braceLen, 0.09, 0.08), wetPileMat, 0, 0.18, pz));
  }

  // Optional shore ramp at landward (-Z) end descending smoothly to dry ground
  if (shoreRamp) {
    const rampLen = 3.2;
    const endZ = -length / 2 - rampLen;
    const endGround = groundAt ? groundAt(0, -endZ) : 0.05;
    const targetY = Math.max(-0.2, Math.min(deckY - 0.1, endGround + 0.04));
    const dy = deckY - targetY;
    const slopeLen = Math.hypot(rampLen, dy);
    const tilt = Math.atan2(dy, rampLen);
    const rampGroup = new THREE.Group();
    rampGroup.position.set(0, (deckY + targetY) / 2, -length / 2 - rampLen / 2);
    rampGroup.rotation.x = -tilt;
    const rampPlanks = Math.max(6, Math.round(slopeLen / 0.28));
    const rpw = slopeLen / rampPlanks;
    for (let rp = 0; rp < rampPlanks; rp++) {
      const rz = -slopeLen / 2 + (rp + 0.5) * rpw;
      rampGroup.add(mesh(
        new THREE.BoxGeometry(width - 0.12, 0.09, rpw - 0.025),
        deckMats[rp % deckMats.length], 0, 0, rz,
      ));
    }
    for (const xs of [-1, 1]) {
      rampGroup.add(mesh(
        new THREE.BoxGeometry(0.11, 0.16, slopeLen),
        plankDarkMat, xs * (width / 2 - 0.10), -0.05, 0,
      ));
    }
    group.add(rampGroup);
    // Concrete/stone shore abutment anchoring the ramp to dry beach
    const abutMat = new THREE.MeshLambertMaterial({ color: 0x7d776d });
    group.add(mesh(
      new THREE.BoxGeometry(width + 0.4, 0.8, 0.9),
      abutMat, 0, targetY - 0.36, endZ - 0.25,
    ));
  }

  // Optional harbor lamp post on the seaward end (+Z) — strong visual landmark
  if (lantern) {
    const postH = 2.6;
    const lx = width / 2 - 0.18;
    const lz = length / 2 - 0.35;
    group.add(mesh(new THREE.CylinderGeometry(0.055, 0.075, postH, 8), MAT.metalDark, lx, deckY + postH / 2, lz));
    group.add(mesh(new THREE.BoxGeometry(0.32, 0.07, 0.32), MAT.metalDark, lx, deckY + postH + 0.03, lz));
    group.add(mesh(new THREE.CylinderGeometry(0.11, 0.09, 0.26, 8), new THREE.MeshBasicMaterial({ color: 0xffdf88 }), lx, deckY + postH + 0.19, lz));
    group.add(mesh(new THREE.ConeGeometry(0.22, 0.16, 8), MAT.metalDark, lx, deckY + postH + 0.39, lz));
    colliders.push({
      type: 'capsule',
      a: threeToPhys(lx, deckY, lz),
      b: threeToPhys(lx, deckY + postH + 0.4, lz),
      radius: 0.12,
    });
  }

  // Safety handrail down one side — posts + a top rail, so the deck reads as a
  // walkable pier rather than a bare raft. Kept on the +x edge and within the
  // existing width footprint (posts sit on the deck, no overhang). Not collided
  // (the deck box collider already covers landings; the rail is fly-over).
  const railMat = new THREE.MeshLambertMaterial({ color: 0x6a4f30 });
  const railX = width / 2 - 0.10;
  const railTopY = deckY + 0.62;
  const railPosts = Math.max(3, Math.round(length / 1.8));
  for (let r = 0; r < railPosts; r++) {
    const rz = -length / 2 + 0.3 + (r / (railPosts - 1)) * (length - 0.6);
    group.add(mesh(new THREE.BoxGeometry(0.06, 0.62, 0.06), railMat, railX, deckY + 0.31, rz));
  }
  // Continuous top rail spanning the posts.
  group.add(mesh(new THREE.BoxGeometry(0.06, 0.06, length - 0.5), railMat, railX, railTopY, 0));
  // Mid rail for a finished look.
  group.add(mesh(new THREE.BoxGeometry(0.045, 0.045, length - 0.5), railMat, railX, deckY + 0.32, 0));

  // Deck cleats — small stubby bollards near the end and sides
  const cleatMat = new THREE.MeshLambertMaterial({ color: 0x4a4040 });
  const cleatPositions = [
    [-width / 2 + 0.25, length / 2 - 0.5],
    [ width / 2 - 0.25, length / 2 - 0.5],
    [-width / 2 + 0.25, -length / 2 + 0.5],
    [ width / 2 - 0.25, -length / 2 + 0.5],
  ];
  for (const [cx, cz] of cleatPositions) {
    group.add(mesh(new THREE.CylinderGeometry(0.055, 0.07, 0.18, 6), cleatMat,
      cx, deckY + 0.09, cz));
    // T-bar cap on each cleat
    group.add(mesh(new THREE.BoxGeometry(0.20, 0.055, 0.06), cleatMat,
      cx, deckY + 0.20, cz));
  }

  // Fender tyres — dark rubber discs hanging off the side edge
  const tyreMat = new THREE.MeshLambertMaterial({ color: 0x1a1a1a });
  for (let f = 0; f < 3; f++) {
    const fz = -length / 2 + (f + 0.5) * (length / 3);
    const tyre = new THREE.Mesh(new THREE.TorusGeometry(0.18, 0.06, 6, 10), tyreMat);
    tyre.rotation.y = Math.PI / 2;
    tyre.position.set(-width / 2 - 0.10, deckY - 0.30, fz);
    tyre.castShadow = true;
    group.add(tyre);
  }

  // Mooring buoy floating alongside
  const buoyMat = new THREE.MeshLambertMaterial({ color: 0xdd3322 });
  const buoyWhite = new THREE.MeshLambertMaterial({ color: 0xeeeeee });
  const buoy = new THREE.Mesh(new THREE.SphereGeometry(0.22, 8, 7), buoyMat);
  buoy.position.set(width / 2 + 0.6, 0.08, -length * 0.3);
  buoy.castShadow = true;
  group.add(buoy);
  // White stripe on the buoy
  const buoyBand = new THREE.Mesh(new THREE.TorusGeometry(0.22, 0.045, 6, 10), buoyWhite);
  buoyBand.position.set(width / 2 + 0.6, 0.08, -length * 0.3);
  buoyBand.rotation.x = Math.PI / 2;
  group.add(buoyBand);

  // Deck collider (solid walking/landing surface).
  colliders.push({
    type: 'box',
    center: threeToPhys(0, deckY - deckT / 2, 0),
    half: [width / 2, length / 2, deckT / 2],
    yaw: 0,
  });

  // Collide every pile pair as capsules reaching down to its seabed depth.
  pileZs.forEach((pz, i) => {
    const pBot = pileBottoms[i];
    colliders.push({
      type: 'capsule',
      a: threeToPhys(-width / 2 + 0.15, pBot, pz),
      b: threeToPhys(-width / 2 + 0.15, pileTop, pz),
      radius: pileR,
    });
    colliders.push({
      type: 'capsule',
      a: threeToPhys(width / 2 - 0.15, pBot, pz),
      b: threeToPhys(width / 2 - 0.15, pileTop, pz),
      radius: pileR,
    });
  });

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
  const bootTopColors = [0x3a6090, 0x884422, 0x336644, 0x554422];
  const bootMat = new THREE.MeshLambertMaterial({
    color: bootTopColors[(seed ^ (seed >>> 3)) % bootTopColors.length],
  });

  // Tapered hull profile — extruded planform with pointed bow (-Z) and flat transom (+Z)
  const hullPlan = (halfW, halfL, bowSharp = 0.25, wall = 0) => {
    const s = new THREE.Shape();
    s.moveTo(-halfW * 0.82, halfL);
    s.lineTo(halfW * 0.82, halfL);
    s.quadraticCurveTo(halfW * 1.06, halfL * 0.15, halfW * 0.86, -halfL * bowSharp);
    s.quadraticCurveTo(halfW * 0.42, -halfL * 0.82, 0, -halfL);
    s.quadraticCurveTo(-halfW * 0.42, -halfL * 0.82, -halfW * 0.86, -halfL * bowSharp);
    s.quadraticCurveTo(-halfW * 1.06, halfL * 0.15, -halfW * 0.82, halfL);
    s.closePath();
    if (wall > 0 && halfW > wall * 1.5 && halfL > wall * 2) {
      const iw = halfW - wall, il = halfL - wall * 1.3;
      const hole = new THREE.Path();
      hole.moveTo(-iw * 0.80, il);
      hole.lineTo(iw * 0.80, il);
      hole.quadraticCurveTo(iw * 1.02, il * 0.15, iw * 0.82, -il * bowSharp);
      hole.quadraticCurveTo(iw * 0.40, -il * 0.80, 0, -il);
      hole.quadraticCurveTo(-iw * 0.40, -il * 0.80, -iw * 0.82, -il * bowSharp);
      hole.quadraticCurveTo(-iw * 1.02, il * 0.15, -iw * 0.80, il);
      hole.closePath();
      s.holes.push(hole);
    }
    return s;
  };
  const extrudeLayer = (halfW, halfL, h, yBot, mat, wall = 0) => {
    const geo = new THREE.ExtrudeGeometry(hullPlan(halfW, halfL, 0.25, wall), {
      depth: h,
      bevelEnabled: false,
      curveSegments: 8,
    });
    // Extrude is in XY with +Z depth; rotate so XY lies in XZ and depth goes +Y
    geo.rotateX(Math.PI / 2);
    const m = mesh(geo, mat, 0, yBot + h, 0);
    group.add(m);
  };

  // Bottom bilge (solid), boot-top waterline band, hollow upper hull strakes, and hollow gunwale rim
  const botW = bm * 0.62;
  extrudeLayer(botW / 2, len * 0.44, hullH * 0.34, 0, hullMat);
  extrudeLayer(bm * 0.48, len * 0.47, hullH * 0.16, hullH * 0.32, bootMat);
  extrudeLayer(bm * 0.50, len * 0.50, hullH * 0.54, hullH * 0.46, hullMat, 0.08);

  // Gunwale cap — varnished teak rim framing the open cockpit
  const gunwaleMat = new THREE.MeshLambertMaterial({ color: 0x7a5030 });
  extrudeLayer(bm * 0.525, len * 0.515, 0.065, hullH, gunwaleMat, 0.10);

  // Interior floor recessed cleanly inside the hollow upper strake
  const floorMat = MAT.wood;
  extrudeLayer(botW * 0.44, len * 0.39, 0.05, hullH * 0.45, floorMat);

  // Floorboards — individual plank detail visible from above
  const plankCount2 = 5;
  const plankMat2 = new THREE.MeshLambertMaterial({ color: 0x6a4828 });
  for (let p = 0; p < plankCount2; p++) {
    const px = (p / plankCount2 - 0.4) * (botW - 0.18);
    group.add(mesh(
      new THREE.BoxGeometry((botW - 0.20) / plankCount2 * 0.88, 0.05, len * 0.58),
      plankMat2, px, hullH * 0.50, len * 0.04,
    ));
  }

  // Thwarts (2–3 rowing seats spanning the beam)
  const thwartCount = 2 + Math.floor(rng() * 2);
  const thwartSpan = len * 0.55;
  for (let i = 0; i < thwartCount; i++) {
    const tz = -thwartSpan / 2 + (i + 0.5) * (thwartSpan / thwartCount);
    group.add(mesh(new THREE.BoxGeometry(bm * 0.82, 0.06, 0.20), floorMat,
      0, hullH * 0.72, tz));
    // Thwart support knees — small vertical brackets at the gunwale
    for (const xs of [-1, 1]) {
      group.add(mesh(new THREE.BoxGeometry(0.06, hullH * 0.22, 0.06), gunwaleMat,
        xs * bm * 0.38, hullH * 0.60, tz));
    }
  }

  // Bow stem post and stern transom — more pronounced uprights
  const stemH = hullH * 0.45;
  for (const [zs, sx] of [[-1, 0], [1, 0]]) {
    group.add(mesh(new THREE.CylinderGeometry(0.045, 0.065, stemH, 6), gunwaleMat,
      sx, hullH + stemH / 2 - 0.02, zs * (len * 0.46)));
  }

  // Bow eye — small metal ring at the front stem
  const bowEyeMat = new THREE.MeshLambertMaterial({ color: 0x888888 });
  const bowEye = new THREE.Mesh(new THREE.TorusGeometry(0.06, 0.018, 5, 8), bowEyeMat);
  bowEye.rotation.y = Math.PI / 2;
  bowEye.position.set(0, hullH * 0.55, -(len * 0.47));
  bowEye.castShadow = true;
  group.add(bowEye);

  // Mooring rope coiled flat at bow
  const ropeMat = new THREE.MeshLambertMaterial({ color: 0xc8b880 });
  const rope = new THREE.Mesh(new THREE.TorusGeometry(0.12, 0.025, 6, 10), ropeMat);
  rope.rotation.x = Math.PI / 2;
  rope.position.set(bm * 0.3, hullH * 0.74, -(len * 0.30));
  rope.castShadow = true;
  group.add(rope);

  // Oar (single, resting horizontally inside the boat)
  const oarMat = new THREE.MeshLambertMaterial({ color: 0x8a6a42 });
  const oarShaft = mesh(new THREE.CylinderGeometry(0.025, 0.020, len * 0.85, 6), oarMat,
    bm * 0.20, hullH * 0.73, 0);
  oarShaft.rotation.x = Math.PI / 2;
  group.add(oarShaft);
  // Oar blade at one end
  group.add(mesh(new THREE.BoxGeometry(0.10, 0.025, 0.28), oarMat,
    bm * 0.20, hullH * 0.73, len * 0.40));

  // Rowlocks — small U-shaped oar pivots on the gunwale at the mid thwart.
  const rowlockMat = new THREE.MeshLambertMaterial({ color: 0x777777 });
  for (const xs of [-1, 1]) {
    const rl = new THREE.Mesh(new THREE.TorusGeometry(0.05, 0.012, 5, 8), rowlockMat);
    rl.rotation.x = Math.PI / 2;
    rl.position.set(xs * bm * 0.45, hullH + 0.07, 0);
    rl.castShadow = true;
    group.add(rl);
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

  // Stepped weathered stone/concrete footing extending deep into sloped headland rock
  const footingMat = new THREE.MeshLambertMaterial({ color: 0x7e7970 });
  const apronMat = new THREE.MeshLambertMaterial({ color: 0x68635b });
  group.add(mesh(
    new THREE.CylinderGeometry(baseR + 0.48, baseR + 0.62, 0.65, 20),
    footingMat, 0, 0.30, 0,
  ));
  group.add(mesh(
    new THREE.CylinderGeometry(baseR + 0.62, baseR + 1.05, 1.5, 20),
    apronMat, 0, -0.75, 0,
  ));

  // Stone entry stoop + two steps in front of the base doorway (-Z)
  group.add(mesh(new THREE.BoxGeometry(baseR * 0.95, 0.38, 0.75), footingMat, 0, 0.16, -(baseR + 0.35)));
  group.add(mesh(new THREE.BoxGeometry(baseR * 0.85, 0.20, 0.38), apronMat, 0, 0.06, -(baseR + 0.88)));

  // Alternating red/white bands up the shaft, more radial segments.
  const matRed   = new THREE.MeshLambertMaterial({ color: 0xcc2222 });
  const matWhite = new THREE.MeshLambertMaterial({ color: 0xf0ede6 });
  for (let i = 0; i < bands; i++) {
    const y0 = i * bandH;
    const r0 = baseR - (baseR - topR) * (y0 / (height * 0.82));
    const r1 = baseR - (baseR - topR) * ((y0 + bandH) / (height * 0.82));
    const bandMat = i % 2 === 0 ? matWhite : matRed;
    group.add(mesh(new THREE.CylinderGeometry(r1, r0, bandH, 20), bandMat, 0, y0 + bandH / 2, 0));

    // Mortar / paint seam ring between bands
    if (i < bands - 1) {
      const seamY = y0 + bandH;
      const seamR = baseR - (baseR - topR) * (seamY / (height * 0.82));
      const seamRing = mesh(
        new THREE.TorusGeometry(seamR + 0.01, 0.025, 5, 20),
        MAT.metalDark, 0, seamY, 0,
      );
      seamRing.rotation.x = Math.PI / 2;
      group.add(seamRing);
    }
  }

  // Arched door surround at base — decorative frame
  const doorH = height * 0.1, doorW = baseR * 0.55;
  const doorSurroundMat = new THREE.MeshLambertMaterial({ color: 0xd0c8b8 });
  group.add(mesh(new THREE.BoxGeometry(doorW + 0.14, doorH + 0.16, 0.14),
    doorSurroundMat, 0, doorH / 2 + 0.02, -baseR - 0.02));
  // Door fill
  group.add(mesh(new THREE.BoxGeometry(doorW, doorH, 0.12), MAT.metalDark, 0, doorH / 2 + 0.02, -baseR - 0.01));
  // Door knocker / handle nub
  group.add(mesh(new THREE.SphereGeometry(0.04, 5, 4), MAT.metalDark,
    doorW * 0.3, doorH * 0.55, -baseR - 0.07));

  // Windows at regular intervals up the shaft
  const windowMat = new THREE.MeshLambertMaterial({ color: 0xd4c880, transparent: true, opacity: 0.85 });
  const windowSegs = 3;
  for (let w = 0; w < windowSegs; w++) {
    const wFrac = 0.28 + w * 0.20;
    const wy = wFrac * height * 0.82;
    const wr = baseR - (baseR - topR) * wFrac;
    // Window recess (dark inner)
    group.add(mesh(new THREE.BoxGeometry(baseR * 0.19, height * 0.068, 0.08),
      MAT.glassDark, 0, wy, -(wr + 0.01)));
    // Window frame (white)
    group.add(mesh(new THREE.BoxGeometry(baseR * 0.24, height * 0.080, 0.07),
      matWhite, 0, wy, -(wr)));
    // Lit window glow (warm amber — emissive patch)
    const glowMat = new THREE.MeshBasicMaterial({ color: 0xffe060 });
    const glow = new THREE.Mesh(new THREE.BoxGeometry(baseR * 0.16, height * 0.055, 0.02), glowMat);
    glow.position.set(0, wy, -(wr + 0.03));
    group.add(glow);
  }

  // Gallery deck (flat ring ledge) — slightly wider overhang.
  const galleryY = height * 0.82;
  const galleryR = topR + 0.50;
  group.add(mesh(new THREE.CylinderGeometry(galleryR, galleryR, 0.16, 24), MAT.metalDark, 0, galleryY + 0.08, 0));

  // Gallery railing — posts + top rail torus
  const railPost = new THREE.BoxGeometry(0.05, 0.52, 0.05);
  const postCount = 14;
  for (let p = 0; p < postCount; p++) {
    const pa = (p / postCount) * Math.PI * 2;
    group.add(mesh(railPost, MAT.metal,
      Math.cos(pa) * galleryR, galleryY + 0.34, Math.sin(pa) * galleryR));
  }
  const rail = new THREE.Mesh(
    new THREE.TorusGeometry(galleryR, 0.040, 6, 28),
    MAT.metal,
  );
  rail.rotation.x = Math.PI / 2;
  rail.position.set(0, galleryY + 0.60, 0);
  rail.castShadow = true;
  group.add(rail);
  // Mid-rail
  const midRail = new THREE.Mesh(
    new THREE.TorusGeometry(galleryR, 0.025, 5, 24),
    MAT.metal,
  );
  midRail.rotation.x = Math.PI / 2;
  midRail.position.set(0, galleryY + 0.32, 0);
  group.add(midRail);

  // Lantern room: glazed cylinder + dark cone roof, emissive lantern.
  const lanternH  = height * 0.12;
  const lanternR  = topR * 0.9;
  const lanternY  = galleryY + 0.14;

  // Glazing panels — slightly warm tint to hint at the light source
  const glassMat = new THREE.MeshLambertMaterial({ color: 0x3a4050, transparent: true, opacity: 0.70 });
  group.add(mesh(new THREE.CylinderGeometry(lanternR, lanternR, lanternH, 20), glassMat, 0, lanternY + lanternH / 2, 0));

  // Lantern glow source — emissive warm sphere inside the glass
  const lanternGlowMat = new THREE.MeshBasicMaterial({ color: 0xffe880 });
  const lanternGlow = new THREE.Mesh(new THREE.SphereGeometry(lanternR * 0.45, 8, 6), lanternGlowMat);
  lanternGlow.position.set(0, lanternY + lanternH / 2, 0);
  group.add(lanternGlow);

  // --- Rotating beacon -------------------------------------------------------
  // A drum lens + twin emissive light "beams" that sweep around the lantern,
  // the way a real Fresnel optic rotates. Animated self-contained via
  // onBeforeRender (the WebGLRenderer fires it per-frame during render()),
  // so no external tick wiring or new imports are needed. Kept entirely inside
  // the lantern room footprint, so the collider/silhouette are unchanged.
  const beaconPivot = new THREE.Group();
  beaconPivot.userData = { ...(beaconPivot.userData || {}), noMerge: true };
  beaconPivot.position.set(0, lanternY + lanternH / 2, 0);
  // Brass/dark optic drum the beams emit from.
  const optic = mesh(
    new THREE.CylinderGeometry(lanternR * 0.32, lanternR * 0.32, lanternH * 0.55, 10),
    MAT.metalDark, 0, 0, 0,
  );
  beaconPivot.add(optic);
  // Two opposed light panels (the rotating "flash"), emissive so they read as
  // a glowing beam against the glass even without a real spotlight.
  const beamMat = new THREE.MeshBasicMaterial({
    color: 0xfff2b0, transparent: true, opacity: 0.9,
  });
  for (const s of [-1, 1]) {
    const beam = new THREE.Mesh(
      new THREE.BoxGeometry(lanternR * 0.10, lanternH * 0.5, lanternR * 0.62),
      beamMat,
    );
    beam.position.set(s * lanternR * 0.30, 0, 0);
    beaconPivot.add(beam);
  }
  // Deterministic per-lighthouse rotation rate + phase from the seed so a
  // given lighthouse always sweeps the same way.
  const beaconRate = range(rng, 0.5, 0.9); // rev/s analogue (rad scaled below)
  const beaconPhase = rng() * Math.PI * 2;
  beaconPivot.rotation.y = beaconPhase;
  // Self-animating: spin about y based on wall-clock time. Idempotent w.r.t.
  // frame timing — uses absolute time, not accumulated dt. The callback is
  // hung on the optic *mesh* (not the Group) because THREE.js only fires
  // onBeforeRender for renderable objects pushed to the render list; a bare
  // Group has no geometry and would never be ticked.
  optic.onBeforeRender = () => {
    const t = (typeof performance !== 'undefined' ? performance.now() : Date.now()) / 1000;
    beaconPivot.rotation.y = beaconPhase + t * beaconRate * Math.PI;
  };
  group.add(beaconPivot);

  // Lantern glazing frame — vertical mullion strips
  const mullionMat = new THREE.MeshLambertMaterial({ color: 0x2a2a2a });
  const mullionCount = 8;
  for (let m = 0; m < mullionCount; m++) {
    const ma = (m / mullionCount) * Math.PI * 2;
    const mx = Math.cos(ma) * (lanternR + 0.01);
    const mz = Math.sin(ma) * (lanternR + 0.01);
    group.add(mesh(new THREE.BoxGeometry(0.04, lanternH, 0.04),
      mullionMat, mx, lanternY + lanternH / 2, mz));
  }

  // Dark metal roof cone.
  group.add(mesh(new THREE.CylinderGeometry(0.04, lanternR + 0.10, lanternH * 0.65, 20),
    MAT.metalDark, 0, lanternY + lanternH + lanternH * 0.32, 0));
  // Tip finial.
  group.add(mesh(new THREE.CylinderGeometry(0.02, 0.07, 0.32, 8), MAT.metal,
    0, lanternY + lanternH + lanternH * 0.65, 0));
  // Finial ball
  group.add(mesh(new THREE.SphereGeometry(0.05, 6, 5), MAT.metal,
    0, lanternY + lanternH + lanternH * 0.70 + 0.20, 0));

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
//   segments   — triangle segments around the circle (default 80)
//
// The returned group is in three.js frame: origin at the lake centre projected
// to the water surface (y = surfaceZ).  Caller positions it accordingly.
export function createLakeSurface({ cx = 0, cy = 0, surfaceZ = 0.33, radius = 16, segments = 80 } = {}) {
  // Use more segments for a rounder, smoother shore silhouette.
  const geo = new THREE.CircleGeometry(radius, segments);
  // CircleGeometry is in the x-z plane by default; rotate to be horizontal (y up).
  geo.rotateX(-Math.PI / 2);
  const m = new THREE.Mesh(geo, LAKE_MAT);
  // Position: three.js frame has y up, so physics (cx, cy, surfaceZ) maps to
  // three (cx, surfaceZ, -cy).  The caller places the group via position.set,
  // so keep the local origin at (0, 0, 0) and let world-layout position it.
  m.receiveShadow = true;

  // --- Rippling water -------------------------------------------------------
  // Animate the disk's vertices into a gentle cross-wave swell so the lake
  // reads as living water instead of a flat plate. The displacement is a few
  // centimetres of vertical bob only — well inside the existing surfaceZ /
  // radius envelope, so no collider or silhouette change. Self-contained via
  // onBeforeRender (fired per-frame by the WebGLRenderer for this mesh), so no
  // external animation wiring or new import is needed. The shared LAKE_MAT
  // export is untouched — only the per-instance geometry breathes.
  const pos = geo.attributes.position;
  const baseY = new Float32Array(pos.count);
  const baseX = new Float32Array(pos.count);
  const baseZ = new Float32Array(pos.count);
  for (let i = 0; i < pos.count; i++) {
    baseX[i] = pos.getX(i);
    baseY[i] = pos.getY(i);
    baseZ[i] = pos.getZ(i);
  }
  const rippleAmp = 0.06;          // metres of vertical swell (kept tiny)
  m.onBeforeRender = () => {
    const t = (typeof performance !== 'undefined' ? performance.now() : Date.now()) / 1000;
    for (let i = 0; i < pos.count; i++) {
      const x = baseX[i];
      const z = baseZ[i];
      // Two crossing sine swells of different wavelength/heading.
      const wave =
        Math.sin(x * 0.45 + t * 0.9) * 0.6 +
        Math.sin(z * 0.37 - t * 0.7) * 0.4 +
        Math.sin((x + z) * 0.22 + t * 0.5) * 0.3;
      pos.setY(i, baseY[i] + wave * rippleAmp);
    }
    pos.needsUpdate = true;
  };

  // Shoreline ring — a slightly larger, slightly opaque ring around the lake edge
  // to simulate the shallow/lighter water at the bank without a hard geometric clip.
  const shoreGeo = new THREE.RingGeometry(radius * 0.90, radius * 1.04, segments);
  shoreGeo.rotateX(-Math.PI / 2);
  const shoreMat = new THREE.MeshLambertMaterial({
    color: 0x4a9ac4,
    transparent: true,
    opacity: 0.45,
    side: THREE.DoubleSide,
    polygonOffset: true,
    polygonOffsetFactor: -2,
    polygonOffsetUnits: -2,
  });
  const shore = new THREE.Mesh(shoreGeo, shoreMat);
  shore.receiveShadow = true;

  const group = new THREE.Group();
  group.add(m);
  group.add(shore);
  return {
    group,
    // No colliders — crash/splash is handled by LakeRegion in the Rust physics.
    colliders: [],
    // Metadata the caller can surface to the scene / debug panel.
    meta: { cx, cy, surfaceZ, radius },
  };
}

// --- 48. harbour channel buoy (nautical shoreline turn cue) ------------------

// High-contrast striped channel marker floating at the waterline to lead the
// pilot's eye from the cove fishing pier around the shoreline toward the lighthouse.
export function createChannelBuoy(seed = 1, { color = 'red', height = 2.1 } = {}) {
  const rng = makeRng(seed);
  const group = new THREE.Group();
  const primary = new THREE.MeshLambertMaterial({
    color: color === 'green' ? 0x1f8a5b : 0xd63229,
  });
  const white = new THREE.MeshLambertMaterial({ color: 0xf4f1e8 });
  const dark = new THREE.MeshLambertMaterial({ color: 0x262b30 });

  // Wide buoyant steel hull collar at waterline
  group.add(mesh(new THREE.CylinderGeometry(0.46, 0.54, 0.34, 12), primary, 0, 0.14, 0));
  group.add(mesh(new THREE.CylinderGeometry(0.48, 0.48, 0.08, 12), dark, 0, -0.02, 0));

  // Tapered striped tower mast
  const mastH = height * 0.68;
  const bands = 3;
  const bH = mastH / bands;
  for (let i = 0; i < bands; i++) {
    const r0 = 0.24 - i * 0.045;
    const r1 = 0.24 - (i + 1) * 0.045;
    group.add(mesh(
      new THREE.CylinderGeometry(r1, r0, bH, 10),
      i % 2 === 0 ? white : primary,
      0, 0.30 + (i + 0.5) * bH, 0,
    ));
  }

  // Daymark top shape (nun cone for red starboard, can cylinder for green port)
  const topY = 0.30 + mastH;
  if (color === 'green') {
    group.add(mesh(new THREE.CylinderGeometry(0.16, 0.16, 0.28, 10), primary, 0, topY + 0.14, 0));
  } else {
    group.add(mesh(new THREE.ConeGeometry(0.18, 0.34, 10), primary, 0, topY + 0.17, 0));
  }

  // Warm solar navigation beacon cap
  const lamp = new THREE.Mesh(
    new THREE.SphereGeometry(0.08, 8, 6),
    new THREE.MeshBasicMaterial({ color: color === 'green' ? 0x6dffb3 : 0xffdf7a }),
  );
  lamp.position.set(0, topY + 0.38, 0);
  group.add(lamp);

  // Subtle nautical heel for realism
  group.rotation.z = range(rng, -0.06, 0.06);
  group.rotation.x = range(rng, -0.05, 0.05);

  return {
    group,
    colliders: [
      { type: 'cylinder', a: [0, 0, 0], b: [0, 0, topY + 0.36], radius: 0.42 },
    ],
  };
}
