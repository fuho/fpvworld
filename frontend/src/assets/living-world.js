// Living World procedural building, bridge, river, road & plaza generators (Gate B.5).
//
// Consumed by `palette.js`, `custom-world.js`, Map Editor 3D/Test Fly, and `/library`.
// All geometric dimensions and palette entries live explicitly in `LIVING_WORLD_PARAMS`
// and `ROCK_PALETTE` (no hidden constants).

import * as THREE from 'three';
import { makeRng, threeToPhys, mesh } from './_kit.js';

/** Explicit geometry & structural parameters for Living World structures. */
export const LIVING_WORLD_PARAMS = Object.freeze({
  floorHeightM: 3.1,
  foundationEmbedM: 0.8,
  plinthHeightM: 0.55,
  corniceHeightM: 0.28,
  corniceOverhangM: 0.22,
  roofOverhangM: 0.35,
  roofFlatThicknessM: 0.38,
  roofPitchMinM: 1.5,
  roofPitchWidthFrac: 0.24,
  roofPitchMaxM: 4.5,
  ruinWallHeightM: 3.8,
  ruinWallThicknessM: 0.5,
  ruinDoorWidthM: 3.8,
  ruinDoorHeightM: 3.0,
  archMinWidthM: 13.5,
  archMinFloors: 3,
  archSpanM: 4.2,
  archHeightM: 3.4,
  archModulo: 3,
  windowDepthM: 0.08,
  windowBandHeightFrac: 0.42,
  chimneySizeM: 0.85,
  chimneyHeightM: 2.0,
  bridgeDeckWidthM: 10.5,
  bridgeDeckThicknessM: 1.1,
  bridgeParapetHeightM: 1.05,
  bridgeParapetThicknessM: 0.42,
  bridgePierSpacingM: 26.0,
  bridgePierWidthM: 2.4,
  bridgePierEmbedM: 2.5,
  bridgeArchSpandrelHeightM: 1.8,
  bridgeArchSegments: 10,
  bridgeApproachLengthM: 16.0,
  bridgeDefaultSpanM: 48.0,
  bridgeDefaultClearanceM: 6.5,
  riverWaterColorHex: 0x2a7d94,
  riverWaterSpecularHex: 0xd8f0ff,
  riverWaterOpacity: 0.84,
  riverShininess: 90,
  roadElevationOffsetM: 0.16,
  roadCurbWidthM: 0.55,
  roadCurbLiftM: 0.08,
  roadSubdivStepM: 6.0,
  plazaElevationOffsetM: 0.14,
  plazaGridSegments: 12,
  fountainRadiusM: 3.6,
  fountainHeightM: 3.1,
});

/** Rock / material albedo mapping aligned with WorldBuilder `rock(0..5)` + masonry/timber tokens. */
export const ROCK_PALETTE = Object.freeze({
  0: 0x949aa4, // Granite
  1: 0x4a525c, // Basalt
  2: 0xc9ad70, // Sandstone
  3: 0xd4d2c7, // Limestone
  4: 0x736e66, // Shale
  5: 0x8a7a9e, // Metamorphic
  6: 0xb8503c, // FiredBrick
  7: 0xd7c19c, // TimberPlaster
  8: 0xb99a74, // TimberFrame
});

const ROOF_PALETTE = Object.freeze({
  terracotta: 0x984630,
  slate: 0x454e58,
  thatch: 0x9c824e,
  copper: 0x4e7c6d,
  timber: 0x6b4b30,
});

const TRIM_HEX = 0x56524b;
const PLINTH_HEX = 0x6d6a62;
const WINDOW_HEX = 0x222c38;
const BRIDGE_DECK_HEX = 0x8c877c;
const BRIDGE_STONE_HEX = 0xa9a294;
const BRIDGE_TIMBER_DECK_HEX = 0x7a5c3c;
const BRIDGE_TIMBER_PIER_HEX = 0x59422b;
const ROAD_COBBLE_HEX = 0x8e8679;
const ROAD_CURB_HEX = 0xa8a195;
const PLAZA_COBBLE_HEX = 0xa89f8f;

// Shared material cache so `mergeStaticMeshes()` batches cleanly across buildings.
const _matCache = new Map();
function sharedMat(hex) {
  let mat = _matCache.get(hex);
  if (!mat) {
    mat = new THREE.MeshLambertMaterial({ color: hex });
    _matCache.set(hex, mat);
  }
  return mat;
}

function jitterHex(hex, delta) {
  const clamp = (v) => Math.max(0, Math.min(255, v));
  const r = clamp(((hex >> 16) & 0xff) + delta);
  const g = clamp(((hex >> 8) & 0xff) + delta);
  const b = clamp((hex & 0xff) + delta);
  return (r << 16) | (g << 8) | b;
}

function boxCol(x, y, z, hx, hy, hz) {
  return { type: 'box', center: threeToPhys(x, y, z), half: [hx, hz, hy], yaw: 0 };
}

function sampleLocalGround(groundAt, threeX, threeZ) {
  if (typeof groundAt !== 'function') return 0;
  const v = groundAt(threeX, -threeZ);
  return Number.isFinite(v) ? v : 0;
}

function buildRoofGeometry(kind, w, d, roofH) {
  const ov = LIVING_WORLD_PARAMS.roofOverhangM;
  const rw = w + ov * 2;
  const rd = d + ov * 2;

  if (kind === 'Flat') {
    const geo = new THREE.BoxGeometry(rw, LIVING_WORLD_PARAMS.roofFlatThicknessM, rd);
    geo.translate(0, LIVING_WORLD_PARAMS.roofFlatThicknessM * 0.5, 0);
    return geo;
  }

  if (kind === 'Hip') {
    const geo = new THREE.ConeGeometry(Math.SQRT1_2, roofH, 4);
    geo.rotateY(Math.PI / 4);
    geo.scale(rw, 1, rd);
    geo.translate(0, roofH * 0.5, 0);
    return geo;
  }

  if (kind === 'DomeVault') {
    const geo = new THREE.SphereGeometry(1, 14, 8, 0, Math.PI * 2, 0, Math.PI * 0.5);
    geo.scale(w * 0.5, roofH, d * 0.5);
    return geo;
  }

  if (kind === 'Sawtooth') {
    const bays = Math.max(2, Math.round(rd / 9));
    const bayD = rd / bays;
    const shape = new THREE.Shape();
    shape.moveTo(-rd * 0.5, 0);
    for (let i = 0; i < bays; i++) {
      const z0 = -rd * 0.5 + i * bayD;
      shape.lineTo(z0 + bayD * 0.85, roofH * 0.85);
      shape.lineTo(z0 + bayD, 0);
    }
    shape.closePath();
    const geo = new THREE.ExtrudeGeometry(shape, { depth: rw, bevelEnabled: false });
    geo.rotateY(-Math.PI / 2);
    geo.translate(rw * 0.5, 0, 0);
    return geo;
  }

  const shape = new THREE.Shape();
  shape.moveTo(-rw * 0.5, 0);
  shape.lineTo(0, roofH);
  shape.lineTo(rw * 0.5, 0);
  shape.closePath();
  const geo = new THREE.ExtrudeGeometry(shape, { depth: rd, bevelEnabled: false });
  geo.translate(0, 0, -rd * 0.5);
  return geo;
}

function pickRoofKind(system, rng) {
  const r = rng();
  if (system === 5) return r < 0.45 ? 'DomeVault' : 'Flat';
  if (system === 4 || system === 6) return r < 0.5 ? 'Sawtooth' : 'Flat';
  if (system === 1) return r < 0.7 ? 'Gable' : 'Hip';
  if (r < 0.42) return 'Gable';
  if (r < 0.82) return 'Hip';
  return 'Flat';
}

function pickRoofHex(system, rng) {
  if (system === 1) return rng() < 0.55 ? ROOF_PALETTE.timber : ROOF_PALETTE.terracotta;
  if (system === 5) return ROOF_PALETTE.copper;
  if (system === 4 || system === 6) return ROOF_PALETTE.slate;
  return rng() < 0.65 ? ROOF_PALETTE.terracotta : ROOF_PALETTE.slate;
}

function buildHollowRuin(group, colliders, w, d, wallMat, plinthMat, skirtBottom) {
  const P = LIVING_WORLD_PARAMS;
  const hw = w * 0.5;
  const hd = d * 0.5;
  const t = P.ruinWallThicknessM;
  const wallH = P.ruinWallHeightM;
  const doorW = Math.min(P.ruinDoorWidthM, Math.max(2.2, w - 2.6));
  const doorH = Math.min(P.ruinDoorHeightM, wallH - 0.35);

  if (skirtBottom < -0.05) {
    const skirtH = -skirtBottom;
    group.add(mesh(new THREE.BoxGeometry(w, skirtH, d), plinthMat, 0, skirtBottom + skirtH * 0.5, 0));
  }

  const sideLen = Math.max(0.5, d - t * 2);
  for (const s of [-1, 1]) {
    const wx = s * (hw - t * 0.5);
    group.add(mesh(new THREE.BoxGeometry(t, wallH, sideLen), wallMat, wx, wallH * 0.5, 0));
    colliders.push(boxCol(wx, wallH * 0.5, 0, t * 0.5, wallH * 0.5, sideLen * 0.5));
  }

  const pierW = Math.max(0.4, (w - doorW) * 0.5);
  const lintelH = Math.max(0.2, wallH - doorH);
  for (const s of [-1, 1]) {
    const wz = s * (hd - t * 0.5);
    for (const sx of [-1, 1]) {
      const px = sx * (doorW * 0.5 + pierW * 0.5);
      group.add(mesh(new THREE.BoxGeometry(pierW, wallH, t), wallMat, px, wallH * 0.5, wz));
      colliders.push(boxCol(px, wallH * 0.5, wz, pierW * 0.5, wallH * 0.5, t * 0.5));
    }
    group.add(mesh(new THREE.BoxGeometry(doorW, lintelH, t), wallMat, 0, doorH + lintelH * 0.5, wz));
  }

  // Ruined corner merlons for silhouette contrast.
  for (const sx of [-1, 1]) {
    for (const sz of [-1, 1]) {
      group.add(mesh(
        new THREE.BoxGeometry(1.1, 0.9, 1.1),
        plinthMat,
        sx * (hw - 0.55),
        wallH + 0.45,
        sz * (hd - 0.55),
      ));
    }
  }
}

/**
 * Generate a Living World building or hollow 4-wall ruin from `MapDoc` v2 parameters.
 * @returns {{ group: THREE.Group, colliders: Array<object> }}
 */
export function createLivingWorldBuilding(seed = 1, params = {}) {
  const P = LIVING_WORLD_PARAMS;
  const rng = makeRng(seed);
  const group = new THREE.Group();
  const colliders = [];

  const system = Number.isFinite(params.system) ? params.system : 1;
  const floors = Math.max(1, Math.round(Number.isFinite(params.floors) ? params.floors : 2));
  const rockId = Number.isFinite(params.rock_id) ? params.rock_id : 8;
  const w = Math.max(4.0, Number.isFinite(params.width_m) ? params.width_m : 10.0);
  const d = Math.max(4.0, Number.isFinite(params.depth_m) ? params.depth_m : 10.0);
  const wwrPct = Math.max(0, Math.min(80, Number.isFinite(params.wwr_pct) ? params.wwr_pct : 18));
  const ruinStage = Number.isFinite(params.ruin_stage) ? params.ruin_stage : 0;
  const groundAt = params.groundAt;

  const hw = w * 0.5;
  const hd = d * 0.5;
  const c00 = sampleLocalGround(groundAt, -hw, -hd);
  const c10 = sampleLocalGround(groundAt, hw, -hd);
  const c01 = sampleLocalGround(groundAt, -hw, hd);
  const c11 = sampleLocalGround(groundAt, hw, hd);
  const skirtBottom = Math.min(0, c00, c10, c01, c11) - P.foundationEmbedM;

  const baseHex = ROCK_PALETTE[rockId] ?? ROCK_PALETTE[8];
  const weatherStep = (Math.floor(rng() * 3) - 1) * 10;
  const wallMat = sharedMat(jitterHex(baseHex, weatherStep));
  const plinthMat = sharedMat(PLINTH_HEX);

  if (ruinStage >= 2) {
    buildHollowRuin(group, colliders, w, d, wallMat, plinthMat, skirtBottom);
    return { group, colliders };
  }

  const totalH = floors * P.floorHeightM;
  const trimMat = sharedMat(TRIM_HEX);
  const winMat = sharedMat(WINDOW_HEX);
  const roofMat = sharedMat(pickRoofHex(system, rng));

  const plinthTop = Math.min(P.plinthHeightM, totalH * 0.25);
  const plinthH = plinthTop - skirtBottom;
  group.add(mesh(
    new THREE.BoxGeometry(w + 0.18, plinthH, d + 0.18),
    plinthMat,
    0,
    skirtBottom + plinthH * 0.5,
    0,
  ));

  const hasArcade = params.arcade === true || (
    w >= P.archMinWidthM
    && floors >= P.archMinFloors
    && ((Math.abs(Math.trunc(seed)) % P.archModulo) === 0)
  );

  if (hasArcade) {
    const span = Math.min(P.archSpanM, w * 0.36);
    const archH = Math.min(P.archHeightM, totalH - P.floorHeightM * 0.6);
    const pierW = (w - span) * 0.5;
    for (const s of [-1, 1]) {
      const px = s * (span * 0.5 + pierW * 0.5);
      group.add(mesh(new THREE.BoxGeometry(pierW, archH, d), wallMat, px, archH * 0.5, 0));
      colliders.push(boxCol(px, archH * 0.5, 0, pierW * 0.5, archH * 0.5, hd));
    }
    const upperH = totalH - archH;
    group.add(mesh(new THREE.BoxGeometry(w, upperH, d), wallMat, 0, archH + upperH * 0.5, 0));
    colliders.push(boxCol(0, archH + upperH * 0.5, 0, hw, upperH * 0.5, hd));
  } else {
    group.add(mesh(new THREE.BoxGeometry(w, totalH, d), wallMat, 0, totalH * 0.5, 0));
    colliders.push(boxCol(0, totalH * 0.5, 0, hw, totalH * 0.5, hd));
  }

  group.add(mesh(
    new THREE.BoxGeometry(w + P.corniceOverhangM * 2, P.corniceHeightM, d + P.corniceOverhangM * 2),
    trimMat,
    0,
    totalH - P.corniceHeightM * 0.5,
    0,
  ));

  const bandW = w * Math.max(0.22, Math.min(0.84, wwrPct / 28));
  const bandD = d * Math.max(0.22, Math.min(0.84, wwrPct / 28));
  const bandH = P.floorHeightM * P.windowBandHeightFrac;
  const startFloor = hasArcade ? 1 : 0;
  for (let f = startFloor; f < floors; f++) {
    const wy = f * P.floorHeightM + P.floorHeightM * 0.58;
    if (wy + bandH * 0.5 > totalH - P.corniceHeightM) continue;
    for (const s of [-1, 1]) {
      group.add(mesh(
        new THREE.BoxGeometry(bandW, bandH, P.windowDepthM),
        winMat,
        0,
        wy,
        s * (hd + P.windowDepthM * 0.4),
      ));
      group.add(mesh(
        new THREE.BoxGeometry(P.windowDepthM, bandH, bandD),
        winMat,
        s * (hw + P.windowDepthM * 0.4),
        wy,
        0,
      ));
    }
  }

  const roofKind = params.roofKind ?? pickRoofKind(system, rng);
  const roofH = Math.max(P.roofPitchMinM, Math.min(P.roofPitchMaxM, w * P.roofPitchWidthFrac));
  group.add(mesh(buildRoofGeometry(roofKind, w, d, roofH), roofMat, 0, totalH, 0));

  if (roofKind !== 'DomeVault' && rng() < 0.72) {
    const cx = (rng() < 0.5 ? -1 : 1) * w * 0.24;
    const cz = (rng() - 0.5) * d * 0.4;
    group.add(mesh(
      new THREE.BoxGeometry(P.chimneySizeM, P.chimneyHeightM, P.chimneySizeM),
      plinthMat,
      cx,
      totalH + roofH * 0.65 + P.chimneyHeightM * 0.25,
      cz,
    ));
  }

  return { group, colliders };
}

/**
 * Generate a Living World multi-span bridge (masonry arch or timber trestle) with
 * grounded piers, arched spandrel ribs, drive-on sloped approaches, and clear fly-under bays.
 * Deck runs along local `X`; top surface is flush at `y = 0`.
 * @returns {{ group: THREE.Group, colliders: Array<object> }}
 */
export function createLivingWorldBridge(seed = 1, params = {}) {
  const P = LIVING_WORLD_PARAMS;
  void makeRng(seed);
  const group = new THREE.Group();
  const colliders = [];

  const kind = typeof params.kind === 'string' ? params.kind : 'MasonryArch';
  const spanM = Math.max(16.0, Number.isFinite(params.span_m) ? params.span_m : P.bridgeDefaultSpanM);
  const clearanceM = Math.max(2.5, Number.isFinite(params.clearance_m) ? params.clearance_m : P.bridgeDefaultClearanceM);
  const groundAt = params.groundAt;

  const isTimber = /timber|trestle/i.test(kind);
  const deckMat = sharedMat(isTimber ? BRIDGE_TIMBER_DECK_HEX : BRIDGE_DECK_HEX);
  const pierMat = sharedMat(isTimber ? BRIDGE_TIMBER_PIER_HEX : BRIDGE_STONE_HEX);
  const parapetMat = sharedMat(isTimber ? BRIDGE_TIMBER_PIER_HEX : TRIM_HEX);

  const deckW = P.bridgeDeckWidthM;
  const deckT = P.bridgeDeckThicknessM;
  const deckY = -deckT * 0.5;
  group.add(mesh(new THREE.BoxGeometry(spanM, deckT, deckW), deckMat, 0, deckY, 0));
  colliders.push(boxCol(0, deckY, 0, spanM * 0.5, deckT * 0.5, deckW * 0.5));

  // Parapets along +Z and -Z edges leaving the roadway open for driving & flying.
  const pH = P.bridgeParapetHeightM;
  const pT = P.bridgeParapetThicknessM;
  for (const s of [-1, 1]) {
    const pz = s * (deckW * 0.5 - pT * 0.5);
    group.add(mesh(new THREE.BoxGeometry(spanM, pH, pT), parapetMat, 0, pH * 0.5, pz));
    colliders.push(boxCol(0, pH * 0.5, pz, spanM * 0.5, pH * 0.5, pT * 0.5));
  }

  // Piers and masonry arch spandrel haunches between piers.
  const bayCount = Math.max(2, Math.round(spanM / P.bridgePierSpacingM));
  const baySpan = spanM / bayCount;
  const pierW = P.bridgePierWidthM;
  const pierD = deckW * 0.90;
  for (let i = 0; i <= bayCount; i++) {
    const px = -spanM * 0.5 + i * baySpan;
    const gLocal = sampleLocalGround(groundAt, px, 0);
    const pierBottom = Math.min(-clearanceM, gLocal) - P.bridgePierEmbedM;
    const pierTop = -deckT;
    const pierH = Math.max(1.0, pierTop - pierBottom);
    const pierCenterY = pierBottom + pierH * 0.5;
    group.add(mesh(new THREE.BoxGeometry(pierW, pierH, pierD), pierMat, px, pierCenterY, 0));
    colliders.push(boxCol(px, pierCenterY, 0, pierW * 0.5, pierH * 0.5, pierD * 0.5));

    // Add curved masonry arch spandrel shape between adjacent piers (visual depth, clear center fly-under).
    if (!isTimber && i < bayCount) {
      const clearSpan = Math.max(4.0, baySpan - pierW);
      const archRise = Math.min(P.bridgeArchSpandrelHeightM, clearanceM * 0.42);
      const halfClear = clearSpan * 0.5;
      const shape = new THREE.Shape();
      shape.moveTo(-halfClear, 0);
      shape.lineTo(halfClear, 0);
      shape.lineTo(halfClear, -archRise);
      const segs = P.bridgeArchSegments;
      for (let s = 1; s < segs; s++) {
        const u = s / segs;
        const ax = halfClear - u * clearSpan;
        const t = (ax / halfClear);
        const ay = -archRise * t * t;
        shape.lineTo(ax, ay);
      }
      shape.lineTo(-halfClear, -archRise);
      shape.closePath();
      const archGeo = new THREE.ExtrudeGeometry(shape, { depth: pierD, bevelEnabled: false });
      archGeo.translate(px + baySpan * 0.5, -deckT, -pierD * 0.5);
      group.add(mesh(archGeo, pierMat, 0, 0, 0));
    }
  }

  // Sloped stone approach ramps at both ends so the truck drives smoothly up onto the deck.
  const appLen = P.bridgeApproachLengthM;
  for (const s of [-1, 1]) {
    const endX = s * spanM * 0.5;
    const landX = s * (spanM * 0.5 + appLen);
    const landZ = sampleLocalGround(groundAt, landX, 0);
    const drop = -landZ;
    if (drop > 0.25) {
      const shape = new THREE.Shape();
      shape.moveTo(0, 0);
      shape.lineTo(appLen, -drop - 0.5);
      shape.lineTo(appLen, -drop - 1.5);
      shape.lineTo(0, -deckT);
      shape.closePath();
      const geo = new THREE.ExtrudeGeometry(shape, { depth: deckW, bevelEnabled: false });
      if (s < 0) geo.scale(-1, 1, 1);
      geo.translate(endX, 0, -deckW * 0.5);
      group.add(mesh(geo, deckMat, 0, 0, 0));
    }
  }

  return { group, colliders };
}

/**
 * Generate a continuous sloped translucent river water mesh filling carved wet cells.
 * Marked `noMerge` and `noCastShadow` so transparency and reflections stay crisp.
 * @returns {{ group: THREE.Group, colliders: Array<object> }}
 */
export function createLivingWorldRiver(_seed = 1, params = {}) {
  const P = LIVING_WORLD_PARAMS;
  const group = new THREE.Group();
  const cols = params.cols ?? 0;
  const rows = params.rows ?? 0;
  const widthM = params.widthM ?? 0;
  const heightM = params.heightM ?? 0;
  const spacingM = params.spacingM ?? 1;
  const waterMask = params.waterMask ?? [];
  const waterElev = params.waterElev ?? [];
  if (cols < 2 || rows < 2 || waterMask.length !== cols * rows || waterElev.length !== cols * rows) {
    return { group, colliders: [] };
  }

  const positions = [];
  const indices = [];
  const vertIdx = new Int32Array(cols * rows).fill(-1);

  const getVert = (r, c) => {
    const i = r * cols + c;
    if (vertIdx[i] >= 0) return vertIdx[i];
    const x = c * spacingM - widthM * 0.5;
    const physY = heightM * 0.5 - r * spacingM;
    const zWater = waterElev[i];
    const id = positions.length / 3;
    vertIdx[i] = id;
    positions.push(x, zWater, -physY);
    return id;
  };

  for (let r = 0; r < rows - 1; r++) {
    for (let c = 0; c < cols - 1; c++) {
      const i00 = r * cols + c;
      const i10 = i00 + 1;
      const i01 = i00 + cols;
      const i11 = i01 + 1;
      if (waterMask[i00] || waterMask[i10] || waterMask[i01] || waterMask[i11]) {
        const a = getVert(r, c);
        const b = getVert(r, c + 1);
        const d = getVert(r + 1, c);
        const e = getVert(r + 1, c + 1);
        indices.push(a, d, b, b, d, e);
      }
    }
  }

  if (indices.length === 0) return { group, colliders: [] };

  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3));
  geo.setIndex(indices);
  geo.computeVertexNormals();

  const mat = new THREE.MeshPhongMaterial({
    color: P.riverWaterColorHex,
    specular: P.riverWaterSpecularHex,
    shininess: P.riverShininess,
    transparent: true,
    opacity: P.riverWaterOpacity,
    side: THREE.DoubleSide,
    depthWrite: false,
  });
  const water = new THREE.Mesh(geo, mat);
  water.userData.noMerge = true;
  water.userData.noCastShadow = true;
  water.renderOrder = 2;
  group.add(water);

  return { group, colliders: [] };
}

/**
 * Generate a subdivided draped cobblestone road ribbon with stone curbs following terrain height.
 * Object should be placed at `(0, 0, 0)` with `yaw: 0` so `groundAt(x, y)` samples world coordinates.
 * @returns {{ group: THREE.Group, colliders: Array<object> }}
 */
export function createLivingWorldRoad(_seed = 1, params = {}) {
  const P = LIVING_WORLD_PARAMS;
  const group = new THREE.Group();
  const pts = Array.isArray(params.points) ? params.points : [];
  if (pts.length < 2) return { group, colliders: [] };

  const widthM = Math.max(3.0, Number.isFinite(params.widthM) ? params.widthM : 8.5);
  const hw = widthM * 0.5;
  const curbW = P.roadCurbWidthM;
  const lift = P.roadElevationOffsetM;
  const curbLift = lift + P.roadCurbLiftM;
  const groundAt = params.groundAt;

  // Resample polyline into short segments so ribbon drapes smoothly over slopes.
  const sampled = [];
  for (let i = 0; i < pts.length - 1; i++) {
    const [x0, y0] = pts[i];
    const [x1, y1] = pts[i + 1];
    const segLen = Math.hypot(x1 - x0, y1 - y0);
    const steps = Math.max(1, Math.ceil(segLen / P.roadSubdivStepM));
    for (let s = 0; s < steps; s++) {
      const u = s / steps;
      sampled.push([x0 + (x1 - x0) * u, y0 + (y1 - y0) * u]);
    }
  }
  sampled.push(pts[pts.length - 1]);

  const roadPos = [];
  const roadIdx = [];
  const curbPos = [];
  const curbIdx = [];

  for (let i = 0; i < sampled.length; i++) {
    const [px, py] = sampled[i];
    const [prevX, prevY] = sampled[Math.max(0, i - 1)];
    const [nextX, nextY] = sampled[Math.min(sampled.length - 1, i + 1)];
    const tx = nextX - prevX;
    const ty = nextY - prevY;
    const len = Math.hypot(tx, ty) || 1;
    const nx = -ty / len;
    const ny = tx / len;

    const zL = sampleLocalGround(groundAt, px + nx * hw, -(py + ny * hw));
    const zR = sampleLocalGround(groundAt, px - nx * hw, -(py - ny * hw));
    roadPos.push(px + nx * hw, zL + lift, -(py + ny * hw));
    roadPos.push(px - nx * hw, zR + lift, -(py - ny * hw));

    const zLO = sampleLocalGround(groundAt, px + nx * (hw + curbW), -(py + ny * (hw + curbW)));
    const zRO = sampleLocalGround(groundAt, px - nx * (hw + curbW), -(py - ny * (hw + curbW)));
    curbPos.push(px + nx * (hw + curbW), zLO + curbLift, -(py + ny * (hw + curbW)));
    curbPos.push(px + nx * hw, zL + curbLift, -(py + ny * hw));
    curbPos.push(px - nx * hw, zR + curbLift, -(py - ny * hw));
    curbPos.push(px - nx * (hw + curbW), zRO + curbLift, -(py - ny * (hw + curbW)));

    if (i > 0) {
      const b = (i - 1) * 2;
      roadIdx.push(b, b + 1, b + 2, b + 1, b + 3, b + 2);
      const cb = (i - 1) * 4;
      curbIdx.push(cb, cb + 1, cb + 4, cb + 1, cb + 5, cb + 4);
      curbIdx.push(cb + 2, cb + 3, cb + 6, cb + 3, cb + 7, cb + 6);
    }
  }

  const roadGeo = new THREE.BufferGeometry();
  roadGeo.setAttribute('position', new THREE.Float32BufferAttribute(roadPos, 3));
  roadGeo.setIndex(roadIdx);
  roadGeo.computeVertexNormals();
  const roadMat = new THREE.MeshLambertMaterial({
    color: ROAD_COBBLE_HEX,
    polygonOffset: true,
    polygonOffsetFactor: -2,
    polygonOffsetUnits: -2,
    side: THREE.DoubleSide,
  });
  const roadMesh = new THREE.Mesh(roadGeo, roadMat);
  roadMesh.receiveShadow = true;
  roadMesh.userData.noCastShadow = true;
  roadMesh.userData.noMerge = true;
  group.add(roadMesh);

  const curbGeo = new THREE.BufferGeometry();
  curbGeo.setAttribute('position', new THREE.Float32BufferAttribute(curbPos, 3));
  curbGeo.setIndex(curbIdx);
  curbGeo.computeVertexNormals();
  const curbMesh = new THREE.Mesh(curbGeo, sharedMat(ROAD_CURB_HEX));
  curbMesh.receiveShadow = true;
  curbMesh.userData.noCastShadow = true;
  curbMesh.userData.noMerge = true;
  group.add(curbMesh);

  return { group, colliders: [] };
}

/**
 * Generate a draped cobblestone Central Market Square with a stone octagonal fountain centerpiece.
 * @returns {{ group: THREE.Group, colliders: Array<object> }}
 */
export function createLivingWorldPlaza(_seed = 1, params = {}) {
  const P = LIVING_WORLD_PARAMS;
  const group = new THREE.Group();
  const colliders = [];

  const w = Math.max(18.0, Number.isFinite(params.widthM) ? params.widthM : 52.0);
  const d = Math.max(18.0, Number.isFinite(params.depthM) ? params.depthM : 42.0);
  const segs = P.plazaGridSegments;
  const groundAt = params.groundAt;

  const positions = [];
  const indices = [];
  for (let iy = 0; iy <= segs; iy++) {
    const vz = -d * 0.5 + (iy / segs) * d;
    for (let ix = 0; ix <= segs; ix++) {
      const vx = -w * 0.5 + (ix / segs) * w;
      const gz = sampleLocalGround(groundAt, vx, vz);
      positions.push(vx, gz + P.plazaElevationOffsetM, vz);
    }
  }
  const stride = segs + 1;
  for (let iy = 0; iy < segs; iy++) {
    for (let ix = 0; ix < segs; ix++) {
      const a = iy * stride + ix;
      indices.push(a, a + stride, a + 1, a + 1, a + stride, a + stride + 1);
    }
  }
  const slabGeo = new THREE.BufferGeometry();
  slabGeo.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3));
  slabGeo.setIndex(indices);
  slabGeo.computeVertexNormals();
  const slabMat = new THREE.MeshLambertMaterial({
    color: PLAZA_COBBLE_HEX,
    polygonOffset: true,
    polygonOffsetFactor: -1,
    polygonOffsetUnits: -1,
    side: THREE.DoubleSide,
  });
  const slabMesh = new THREE.Mesh(slabGeo, slabMat);
  slabMesh.receiveShadow = true;
  slabMesh.userData.noCastShadow = true;
  slabMesh.userData.noMerge = true;
  group.add(slabMesh);

  // Central octagonal stone market fountain + water basin.
  const fR = P.fountainRadiusM;
  const fH = P.fountainHeightM;
  const stoneMat = sharedMat(BRIDGE_STONE_HEX);
  const waterMat = sharedMat(P.riverWaterColorHex);
  group.add(mesh(new THREE.CylinderGeometry(fR, fR * 1.06, 0.85, 8), stoneMat, 0, 0.425, 0));
  group.add(mesh(new THREE.CylinderGeometry(fR * 0.82, fR * 0.82, 0.14, 8), waterMat, 0, 0.86, 0));
  group.add(mesh(new THREE.CylinderGeometry(0.45, 0.68, fH, 8), stoneMat, 0, fH * 0.5, 0));
  group.add(mesh(new THREE.CylinderGeometry(1.35, 0.5, 0.35, 8), stoneMat, 0, fH * 0.72, 0));
  colliders.push({
    type: 'cylinder',
    inner_radius: 0,
    a: [0, 0, 0],
    b: [0, 0, fH],
    radius: fR,
  });

  return { group, colliders };
}
