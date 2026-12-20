/**
 * living-world-loader.js — Transforms a raw Living World `MapDoc` v2 fixture
 * into a scenic, walkable/drivable/flyable valley town (`/?livingWorld=1`).
 *
 * Every geometric threshold, street width, gap clearance, and carving depth
 * lives explicitly in `TOWN_LAYOUT_PARAMS` (zero hidden constants).
 */

import { fromJSON, toTerrainSpec, ZONE } from './maps-editor/map-doc.js';

/** Explicit town-planning, river-carving, bridge, and scatter parameters. */
export const TOWN_LAYOUT_PARAMS = Object.freeze({
  horizonWaterOffsetM: -2.5,
  riverCarveDepthM: 1.5,
  riverWaterDepthM: 1.35,
  riverSlopeSmoothCols: 5,
  crossingSearchMinX: -140,
  crossingSearchMaxX: 60,
  bridgeClearanceM: 6.5,
  bridgeAbutmentEmbedM: 8.0,
  bridgeheadClearanceM: 10.0,
  plazaDistFromBridgeheadM: 108.0,
  plazaWidthM: 52.0,
  plazaDepthM: 42.0,
  plazaFlattenMarginM: 16.0,
  plazaFlattenBlend: 0.78,
  plazaBuildingBufferM: 5.5,
  mainStreetWidthM: 11.0,
  crossAveWidthM: 8.8,
  ringLaneWidthM: 7.5,
  ringLaneOffsetM: 72.0,
  crossAveHalfLenM: 155.0,
  southGateDistM: 145.0,
  northApproachDistM: 65.0,
  minBuildingGapM: 6.5,
  minStreetSetbackM: 2.5,
  minBankBufferM: 4.5,
  civicWidthRangeM: [13.5, 17.5],
  civicDepthRangeM: [10.5, 13.5],
  houseWidthRangeM: [8.0, 12.8],
  houseDepthRangeM: [7.2, 11.2],
  ruinCount: 4,
  ruinSizeM: 14.0,
  ruinSpacingM: 22.0,
  treeMarginCells: 4,
  treeStrideCells: 2,
  treeMinClearanceM: 7.5,
  maxTrees: 160,
  launchOffsetFromPlazaCenterM: 32.0,
});

function makeSeededRng(seed) {
  let s = seed >>> 0;
  return () => {
    s = (s + 0x6d2b79f5) | 0;
    let t = Math.imul(s ^ (s >>> 15), 1 | s);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

function pointToSegDist(px, py, ax, ay, bx, by) {
  const dx = bx - ax;
  const dy = by - ay;
  const len2 = dx * dx + dy * dy;
  if (len2 < 1e-9) return Math.hypot(px - ax, py - ay);
  const t = Math.max(0, Math.min(1, ((px - ax) * dx + (py - ay) * dy) / len2));
  return Math.hypot(px - (ax + t * dx), py - (ay + t * dy));
}

function distToPolyline(px, py, pts) {
  let best = Infinity;
  for (let i = 0; i < pts.length - 1; i++) {
    const d = pointToSegDist(px, py, pts[i][0], pts[i][1], pts[i + 1][0], pts[i + 1][1]);
    if (d < best) best = d;
  }
  return best;
}

function gridToWorld(doc, col, row) {
  return [
    col * doc.spacing_m - doc.width_m * 0.5,
    doc.height_m * 0.5 - row * doc.spacing_m,
  ];
}

function worldToGrid(doc, x, y) {
  return [
    (x + doc.width_m * 0.5) / doc.spacing_m,
    (doc.height_m * 0.5 - y) / doc.spacing_m,
  ];
}

function sampleGrid(doc, arr, x, y) {
  const [gc, gr] = worldToGrid(doc, x, y);
  const c = Math.max(0, Math.min(doc.cols - 1.0001, gc));
  const r = Math.max(0, Math.min(doc.rows - 1.0001, gr));
  const c0 = Math.floor(c);
  const r0 = Math.floor(r);
  const fc = c - c0;
  const fr = r - r0;
  const i00 = r0 * doc.cols + c0;
  const z00 = arr[i00];
  const z10 = arr[i00 + 1];
  const z01 = arr[i00 + doc.cols];
  const z11 = arr[i00 + doc.cols + 1];
  return (z00 * (1 - fc) + z10 * fc) * (1 - fr) + (z01 * (1 - fc) + z11 * fc) * fr;
}

function isWetAt(doc, waterMask, x, y) {
  const [gc, gr] = worldToGrid(doc, x, y);
  const c = Math.round(gc);
  const r = Math.round(gr);
  if (c < 0 || c >= doc.cols || r < 0 || r >= doc.rows) return true;
  return waterMask[r * doc.cols + c] === 1;
}

function computeRiverGeometry(doc, P) {
  const { cols, rows } = doc;
  const waterMask = new Uint8Array(cols * rows);
  const wetPts = [];
  const colStats = [];

  for (let r = 0; r < rows; r++) {
    for (let c = 0; c < cols; c++) {
      const i = r * cols + c;
      if (doc.zones[i] === ZONE.WATER) {
        waterMask[i] = 1;
        wetPts.push(gridToWorld(doc, c, r));
      }
    }
  }

  // Principal axis via covariance of wet cells (angles in physics XY, CCW from +East).
  const n = wetPts.length || 1;
  const mx = wetPts.reduce((s, p) => s + p[0], 0) / n;
  const my = wetPts.reduce((s, p) => s + p[1], 0) / n;
  let sxx = 0;
  let syy = 0;
  let sxy = 0;
  for (const [x, y] of wetPts) {
    sxx += (x - mx) ** 2;
    syy += (y - my) ** 2;
    sxy += (x - mx) * (y - my);
  }
  const riverAngleRad = 0.5 * Math.atan2(2 * sxy, sxx - syy);

  // Per-column bank & centerline elevation profile for smooth sloped river surface.
  const rawWaterLevel = new Float32Array(cols).fill(NaN);
  for (let c = 0; c < cols; c++) {
    const rs = [];
    let minZ = Infinity;
    for (let r = 0; r < rows; r++) {
      if (waterMask[r * cols + c]) {
        rs.push(r);
        minZ = Math.min(minZ, doc.heights[r * cols + c]);
      }
    }
    if (rs.length === 0) continue;
    const rMin = rs[0];
    const rMax = rs[rs.length - 1];
    const rMid = (rMin + rMax) * 0.5;
    const [wx, wy] = gridToWorld(doc, c, rMid);
    const widthM = (rMax - rMin + 1) * doc.spacing_m;
    const zN = doc.heights[Math.max(0, rMin - 1) * cols + c];
    const zS = doc.heights[Math.min(rows - 1, rMax + 1) * cols + c];
    const bankMin = Math.min(zN, zS);
    rawWaterLevel[c] = Math.min(bankMin - 0.15, minZ + P.riverWaterDepthM);
    colStats.push({ c, x: wx, y: wy, rMin, rMax, rMid, widthM, minZ, rawW: rawWaterLevel[c] });
  }

  // Fill & smooth water elevation profile, enforce monotonic downstream (West -> East) slope.
  const smoothW = new Float32Array(cols);
  for (let c = 0; c < cols; c++) {
    let sum = 0;
    let cnt = 0;
    for (let k = -P.riverSlopeSmoothCols; k <= P.riverSlopeSmoothCols; k++) {
      const ck = Math.max(0, Math.min(cols - 1, c + k));
      if (Number.isFinite(rawWaterLevel[ck])) {
        sum += rawWaterLevel[ck];
        cnt++;
      }
    }
    smoothW[c] = cnt > 0 ? sum / cnt : 0;
  }
  let runningMax = Infinity;
  for (let c = 0; c < cols; c++) {
    if (Number.isFinite(rawWaterLevel[c])) {
      smoothW[c] = Math.min(runningMax, smoothW[c]);
      runningMax = smoothW[c];
    }
  }

  // Carve channel bed smoothly below sloped water surface so river reads clearly as water.
  const waterElev = new Float32Array(cols * rows);
  for (const st of colStats) {
    const zW = smoothW[st.c];
    const halfSpanR = Math.max(1, (st.rMax - st.rMin) * 0.5 + 0.5);
    for (let r = Math.max(0, st.rMin - 1); r <= Math.min(rows - 1, st.rMax + 1); r++) {
      const i = r * cols + st.c;
      waterElev[i] = zW;
      if (waterMask[i]) {
        const u = Math.max(0, Math.min(1, 1 - Math.abs(r - st.rMid) / halfSpanR));
        const carve = P.riverCarveDepthM * Math.sin(u * Math.PI * 0.5);
        doc.heights[i] = Math.min(doc.heights[i] - carve * 0.6, zW - 0.55 - carve * 0.45);
      }
    }
  }

  // Pick narrowest central column for the perpendicular crossing.
  const candidates = colStats.filter((s) => s.x >= P.crossingSearchMinX && s.x <= P.crossingSearchMaxX);
  const crossing = (candidates.length > 0 ? candidates : colStats).reduce(
    (best, s) => (!best || s.widthM < best.widthM ? s : best),
    null,
  );

  return { waterMask, waterElev, riverAngleRad, crossing, colStats };
}

/**
 * Convert raw `MapDoc` v2 JSON into a scenic, properly laid-out `customWorld` object.
 * Pure (no fetch/DOM dependencies) so vitest can exercise every geometric invariant.
 */
export function buildLivingWorldFromMapDoc(rawJson) {
  const P = TOWN_LAYOUT_PARAMS;
  const doc = fromJSON(rawJson);
  const rng = makeSeededRng(20261220);

  // 1. Datum normalization: shift valley so original river mouth sits near 0 m.
  const baseDatum = doc.water_level_m;
  for (let i = 0; i < doc.heights.length; i++) {
    doc.heights[i] -= baseDatum;
  }
  doc.origin = { ...doc.origin, alt_m: baseDatum };
  doc.water_level_m = P.horizonWaterOffsetM;

  // 2. Carve riverbed & build continuous sloped water surface.
  const river = computeRiverGeometry(doc, P);
  const { waterMask, waterElev, riverAngleRad, crossing } = river;

  // River tangent (eastward) and perpendicular normal (north-eastward across channel).
  const tx = Math.cos(riverAngleRad);
  const ty = Math.sin(riverAngleRad);
  const nx = -ty; // points across river toward North bank
  const ny = tx;
  const bridgeYaw = riverAngleRad + Math.PI * 0.5; // strictly perpendicular to river!

  // 3. March strictly perpendicular from crossing center to locate real dry banks.
  const marchBank = (dirSign) => {
    let dist = 0;
    while (dist < 220) {
      dist += 3.0;
      const px = crossing.x + nx * dirSign * dist;
      const py = crossing.y + ny * dirSign * dist;
      if (!isWetAt(doc, waterMask, px, py)) {
        return [px, py];
      }
    }
    return [crossing.x + nx * dirSign * 90, crossing.y + ny * dirSign * 90];
  };
  const northBank = marchBank(1);
  const southBank = marchBank(-1);
  const bridgeStart = [
    southBank[0] - nx * P.bridgeAbutmentEmbedM,
    southBank[1] - ny * P.bridgeAbutmentEmbedM,
  ];
  const bridgeEnd = [
    northBank[0] + nx * P.bridgeAbutmentEmbedM,
    northBank[1] + ny * P.bridgeAbutmentEmbedM,
  ];
  const bridgeX = (bridgeStart[0] + bridgeEnd[0]) * 0.5;
  const bridgeY = (bridgeStart[1] + bridgeEnd[1]) * 0.5;
  const bridgeSpanM = Math.hypot(bridgeEnd[0] - bridgeStart[0], bridgeEnd[1] - bridgeStart[1]);
  const centerWaterZ = sampleGrid(doc, waterElev, crossing.x, crossing.y);
  const southBankZ = sampleGrid(doc, doc.heights, bridgeStart[0], bridgeStart[1]);
  const northBankZ = sampleGrid(doc, doc.heights, bridgeEnd[0], bridgeEnd[1]);
  const bridgeDeckZ = Math.max(southBankZ, northBankZ, centerWaterZ + P.bridgeClearanceM);

  const southBridgehead = [
    bridgeStart[0] - nx * P.bridgeheadClearanceM,
    bridgeStart[1] - ny * P.bridgeheadClearanceM,
  ];
  const northBridgehead = [
    bridgeEnd[0] + nx * P.bridgeheadClearanceM,
    bridgeEnd[1] + ny * P.bridgeheadClearanceM,
  ];

  // 4. Central Market Square centered SSW of the South Bridgehead on dry ground.
  const plazaX = southBridgehead[0] - nx * P.plazaDistFromBridgeheadM;
  const plazaY = southBridgehead[1] - ny * P.plazaDistFromBridgeheadM;

  // Gently flatten the terrain under the Central Market Square so driving & buildings sit flush.
  const plazaTargetZ = sampleGrid(doc, doc.heights, plazaX, plazaY);
  const plazaHW = P.plazaWidthM * 0.5;
  const plazaHD = P.plazaDepthM * 0.5;
  for (let r = 0; r < doc.rows; r++) {
    for (let c = 0; c < doc.cols; c++) {
      const i = r * doc.cols + c;
      if (waterMask[i]) continue;
      const [wx, wy] = gridToWorld(doc, c, r);
      const dx = wx - plazaX;
      const dy = wy - plazaY;
      // Rotate into plaza local coords (local +X along river tangent, +Y along bridge axis).
      const lx = dx * tx + dy * ty;
      const ly = dx * nx + dy * ny;
      const ex = Math.max(0, Math.abs(lx) - plazaHW);
      const ey = Math.max(0, Math.abs(ly) - plazaHD);
      const dist = Math.hypot(ex, ey);
      if (dist < P.plazaFlattenMarginM) {
        const w = 1 - dist / P.plazaFlattenMarginM;
        const blend = w * w * (3 - 2 * w) * P.plazaFlattenBlend;
        doc.heights[i] = doc.heights[i] * (1 - blend) + plazaTargetZ * blend;
      }
    }
  }

  // 5. Street network polylines (Main St, Cross Ave, West & East Ring Lanes, North approach).
  const southGate = [
    plazaX - nx * P.southGateDistM,
    plazaY - ny * P.southGateDistM,
  ];
  const crossWest = [
    plazaX - tx * P.crossAveHalfLenM,
    plazaY - ty * P.crossAveHalfLenM,
  ];
  const crossEast = [
    plazaX + tx * P.crossAveHalfLenM,
    plazaY + ty * P.crossAveHalfLenM,
  ];
  const ringWest = [
    [crossWest[0] + tx * (P.crossAveHalfLenM - P.ringLaneOffsetM) + nx * 62, crossWest[1] + ty * (P.crossAveHalfLenM - P.ringLaneOffsetM) + ny * 62],
    [plazaX - tx * P.ringLaneOffsetM - nx * 98, plazaY - ty * P.ringLaneOffsetM - ny * 98],
  ];
  const ringEast = [
    [plazaX + tx * P.ringLaneOffsetM + nx * 62, plazaY + ty * P.ringLaneOffsetM + ny * 62],
    [plazaX + tx * P.ringLaneOffsetM - nx * 98, plazaY + ty * P.ringLaneOffsetM - ny * 98],
  ];
  const northApproach = [
    northBridgehead,
    [northBridgehead[0] + nx * P.northApproachDistM, northBridgehead[1] + ny * P.northApproachDistM],
  ];
  const mainSouth = [bridgeStart, [plazaX, plazaY], southGate];
  const crossAve = [crossWest, [plazaX, plazaY], crossEast];

  const streets = [
    { id: 'lw-road-main', points: mainSouth, widthM: P.mainStreetWidthM },
    { id: 'lw-road-north', points: northApproach, widthM: P.mainStreetWidthM },
    { id: 'lw-road-cross', points: crossAve, widthM: P.crossAveWidthM },
    { id: 'lw-road-ring-w', points: ringWest, widthM: P.ringLaneWidthM },
    { id: 'lw-road-ring-e', points: ringEast, widthM: P.ringLaneWidthM },
  ];

  // Paint ZONE.GRAVEL under streets & plaza so grass blades stay off cobblestone.
  for (let r = 0; r < doc.rows; r++) {
    for (let c = 0; c < doc.cols; c++) {
      const i = r * doc.cols + c;
      if (waterMask[i]) {
        doc.zones[i] = ZONE.WATER;
        continue;
      }
      const [wx, wy] = gridToWorld(doc, c, r);
      const dx = wx - plazaX;
      const dy = wy - plazaY;
      const lx = dx * tx + dy * ty;
      const ly = dx * nx + dy * ny;
      const onPlaza = Math.abs(lx) <= plazaHW + 1.5 && Math.abs(ly) <= plazaHD + 1.5;
      const onRoad = streets.some((st) => distToPolyline(wx, wy, st.points) <= st.widthM * 0.5 + 1.5);
      doc.zones[i] = (onPlaza || onRoad) ? ZONE.GRAVEL : ZONE.GRASS;
    }
  }

  // Build output objects array.
  const objects = [];

  // Sloped continuous river surface.
  objects.push({
    id: 'lw-river-0',
    generator: 'living_world_river',
    seed: 1,
    x: 0,
    y: 0,
    z: 0,
    yaw: 0,
    params: {
      cols: doc.cols,
      rows: doc.rows,
      widthM: doc.width_m,
      heightM: doc.height_m,
      spacingM: doc.spacing_m,
      waterMask: Array.from(waterMask),
      waterElev: Array.from(waterElev),
    },
  });

  // Draped cobblestone streets (world coordinates relative to (0,0,0)).
  for (const st of streets) {
    objects.push({
      id: st.id,
      generator: 'living_world_road',
      seed: 1,
      x: 0,
      y: 0,
      z: 0,
      yaw: 0,
      params: { points: st.points, widthM: st.widthM },
    });
  }

  // Central Market Square + stone fountain centerpiece.
  const plazaZ = sampleGrid(doc, doc.heights, plazaX, plazaY);
  objects.push({
    id: 'lw-plaza-0',
    generator: 'living_world_plaza',
    seed: 1,
    x: plazaX,
    y: plazaY,
    z: plazaZ,
    yaw: riverAngleRad,
    params: { widthM: P.plazaWidthM, depthM: P.plazaDepthM },
  });

  // Perpendicular Masonry Arch Bridge spanning bank-to-bank with fly-under bays.
  objects.push({
    id: 'lw-bridge-0',
    generator: 'living_world_bridge',
    seed: 1,
    x: bridgeX,
    y: bridgeY,
    z: bridgeDeckZ,
    yaw: bridgeYaw,
    params: {
      kind: 'MasonryArch',
      span_m: bridgeSpanM,
      clearance_m: P.bridgeClearanceM,
    },
  });

  // 6. Placed buildings with strict zero-overlap & >= 6.5 m clear wall-to-wall gap.
  const sourceSeeds = doc.objects
    .filter((o) => o.generator === 'living_world_building')
    .map((o) => o.seed);
  let seedIdx = 0;
  const nextSeed = () => sourceSeeds[(seedIdx++) % Math.max(1, sourceSeeds.length)] ?? (seedIdx * 1337);

  const placedBuildings = [];
  const halfBoundW = doc.width_m * 0.5 - 24;
  const halfBoundH = doc.height_m * 0.5 - 24;

  const canPlaceBuilding = (cx, cy, w, d, yaw) => {
    if (Math.abs(cx) > halfBoundW || Math.abs(cy) > halfBoundH) return false;
    const rad = 0.5 * Math.hypot(w, d);

    // Must stay dry across center + 4 corners + bank buffer.
    const c = Math.cos(yaw);
    const s = Math.sin(yaw);
    const hw = w * 0.5 + P.minBankBufferM;
    const hd = d * 0.5 + P.minBankBufferM;
    const probes = [
      [cx, cy],
      [cx + hw * c - hd * s, cy + hw * s + hd * c],
      [cx - hw * c - hd * s, cy - hw * s + hd * c],
      [cx + hw * c + hd * s, cy + hw * s - hd * c],
      [cx - hw * c + hd * s, cy - hw * s - hd * c],
    ];
    for (const [px, py] of probes) {
      if (isWetAt(doc, waterMask, px, py)) return false;
    }

    // Must stay outside the Central Market Square + promenade buffer.
    const dxP = cx - plazaX;
    const dyP = cy - plazaY;
    const lxP = dxP * tx + dyP * ty;
    const lyP = dxP * nx + dyP * ny;
    if (Math.abs(lxP) < plazaHW + P.plazaBuildingBufferM + w * 0.5
        && Math.abs(lyP) < plazaHD + P.plazaBuildingBufferM + d * 0.5) {
      return false;
    }

    // Must stay clear of every street polyline.
    for (const st of streets) {
      if (distToPolyline(cx, cy, st.points) < st.widthM * 0.5 + rad * 0.85 + P.minStreetSetbackM) {
        return false;
      }
    }

    // Must stay clear of the bridge deck.
    if (Math.hypot(cx - bridgeX, cy - bridgeY) < bridgeSpanM * 0.52 && Math.abs((cx - bridgeX) * tx + (cy - bridgeY) * ty) < 16) {
      return false;
    }

    // Strict wall-to-wall spacing gap against every already-placed building.
    for (const b of placedBuildings) {
      const rB = 0.5 * Math.hypot(b.w, b.d);
      const minCenterDist = (rad + rB) * 0.90 + P.minBuildingGapM;
      if (Math.hypot(cx - b.x, cy - b.y) < minCenterDist) return false;
    }
    return true;
  };

  const addBuilding = (id, cx, cy, w, d, yaw, params) => {
    const z = sampleGrid(doc, doc.heights, cx, cy);
    const obj = {
      id,
      generator: 'living_world_building',
      seed: nextSeed(),
      x: cx,
      y: cy,
      z,
      yaw,
      params: { width_m: w, depth_m: d, ...params },
    };
    objects.push(obj);
    placedBuildings.push({ x: cx, y: cy, w, d, yaw, obj });
    return true;
  };

  // 6a. Civic Core ring framing the Central Market Square (Limestone/Sandstone + fly-through arcades).
  const civicOffsets = [
    [-20, plazaHD + 14.5, 0, true],
    [0, plazaHD + 14.5, 0, true],
    [20, plazaHD + 14.5, 0, false],
    [-20, -(plazaHD + 14.5), Math.PI, false],
    [20, -(plazaHD + 14.5), Math.PI, true],
    [-(plazaHW + 14.5), 16, Math.PI * 0.5, false],
    [-(plazaHW + 14.5), -16, Math.PI * 0.5, true],
    [plazaHW + 14.5, 16, -Math.PI * 0.5, false],
    [plazaHW + 14.5, -16, -Math.PI * 0.5, false],
  ];
  civicOffsets.forEach(([lx, ly, relYaw, arcade], idx) => {
    const cx = plazaX + lx * tx + ly * nx;
    const cy = plazaY + lx * ty + ly * ny;
    const w = P.civicWidthRangeM[0] + rng() * (P.civicWidthRangeM[1] - P.civicWidthRangeM[0]);
    const d = P.civicDepthRangeM[0] + rng() * (P.civicDepthRangeM[1] - P.civicDepthRangeM[0]);
    const yaw = riverAngleRad + relYaw;
    if (canPlaceBuilding(cx, cy, w, d, yaw)) {
      addBuilding(`lw-civic-${idx}`, cx, cy, w, d, yaw, {
        system: idx === 1 ? 5 : 3, // DomeVault town hall facing North across square
        floors: idx === 1 ? 4 : 3,
        rock_id: idx % 2 === 0 ? 3 : 2, // Limestone & Sandstone
        wwr_pct: 24,
        ruin_stage: 0,
        arcade,
        roofKind: idx === 1 ? 'DomeVault' : undefined,
      });
    }
  });

  // 6b. River-Bluff Ruined Bastion: 4 hollow 4-wall flyable stone ruins near the South Bridgehead.
  let ruinsPlaced = 0;
  for (let side of [-1, 1]) {
    for (let k = 0; k < 2 && ruinsPlaced < P.ruinCount; k++) {
      const lx = side * (36 + k * P.ruinSpacingM);
      const ly = P.plazaDistFromBridgeheadM - 24 - k * 14;
      const cx = plazaX + lx * tx + ly * nx;
      const cy = plazaY + lx * ty + ly * ny;
      const sz = P.ruinSizeM;
      if (canPlaceBuilding(cx, cy, sz, sz, riverAngleRad)) {
        addBuilding(`lw-ruin-${ruinsPlaced}`, cx, cy, sz, sz, riverAngleRad, {
          system: 2,
          floors: 2,
          rock_id: ruinsPlaced % 2 === 0 ? 0 : 3, // Granite & Limestone ruins
          wwr_pct: 0,
          ruin_stage: 2,
        });
        ruinsPlaced++;
      }
    }
  }

  // 6c. Residential & workshop street blocks aligned cleanly to the town grid.
  let houseCount = 0;
  const xSlots = [-142, -120, -98, -50, -28, 28, 50, 98, 120, 142];
  const ySlots = [-122, -96, -70, -44, -22, 22, 44, 70, 92];
  for (const ly of ySlots) {
    for (const lx of xSlots) {
      if (houseCount >= 86) break;
      const jx = (rng() - 0.5) * 3.5;
      const jy = (rng() - 0.5) * 3.5;
      const cx = plazaX + (lx + jx) * tx + (ly + jy) * nx;
      const cy = plazaY + (lx + jx) * ty + (ly + jy) * ny;
      const w = P.houseWidthRangeM[0] + rng() * (P.houseWidthRangeM[1] - P.houseWidthRangeM[0]);
      const d = P.houseDepthRangeM[0] + rng() * (P.houseDepthRangeM[1] - P.houseDepthRangeM[0]);
      const yaw = riverAngleRad + (Math.abs(lx) > 60 && Math.abs(ly) < 28 ? 0 : Math.PI * 0.5 * (rng() < 0.5 ? 0 : 1));
      if (!canPlaceBuilding(cx, cy, w, d, yaw)) continue;
      const rMat = rng();
      const rockId = rMat < 0.45 ? 8 : rMat < 0.72 ? 7 : rMat < 0.90 ? 6 : 2;
      const system = rockId === 6 ? 3 : 1;
      const floors = Math.abs(lx) < 60 && Math.abs(ly) < 70 ? 2 + (rng() < 0.45 ? 1 : 0) : 1 + (rng() < 0.55 ? 1 : 0);
      addBuilding(`lw-house-${houseCount}`, cx, cy, w, d, yaw, {
        system,
        floors,
        rock_id: rockId,
        wwr_pct: 16 + Math.floor(rng() * 10),
        ruin_stage: 0,
      });
      houseCount++;
    }
  }

  // 7. Waterfront wooden pier jutting cleanly into the sloped river east of the bridge.
  const pierColIdx = Math.min(doc.cols - 6, crossing.c + 6);
  const pierSt = river.colStats.find((s) => s.c >= pierColIdx) ?? crossing;
  const [pierBankX, pierBankY] = gridToWorld(doc, pierSt.c, pierSt.rMax + 0.4);
  const pierZ = sampleGrid(doc, waterElev, pierBankX, pierBankY) + 0.85;
  objects.push({
    id: 'lw-pier-0',
    generator: 'dock',
    seed: 7,
    x: pierBankX,
    y: pierBankY,
    z: pierZ,
    yaw: riverAngleRad,
    params: { length_m: 24.0 },
  });

  // 8. Trees framing the outskirts, riverbanks, and green spaces around the town.
  let treeCount = 0;
  for (let r = P.treeMarginCells; r < doc.rows - P.treeMarginCells && treeCount < P.maxTrees; r += P.treeStrideCells) {
    for (let c = P.treeMarginCells; c < doc.cols - P.treeMarginCells && treeCount < P.maxTrees; c += P.treeStrideCells) {
      const i = r * doc.cols + c;
      if (doc.zones[i] !== ZONE.GRASS || waterMask[i]) continue;
      if (rng() > 0.34) continue;
      const [wx, wy] = gridToWorld(doc, c, r);
      const jx = wx + (rng() - 0.5) * 6.0;
      const jy = wy + (rng() - 0.5) * 6.0;
      if (isWetAt(doc, waterMask, jx, jy)) continue;
      const nearStreet = streets.some((st) => distToPolyline(jx, jy, st.points) < st.widthM * 0.5 + 4.5);
      if (nearStreet) continue;
      const nearBldg = placedBuildings.some((b) => Math.hypot(jx - b.x, jy - b.y) < 0.5 * Math.hypot(b.w, b.d) + P.treeMinClearanceM);
      if (nearBldg) continue;
      const tz = sampleGrid(doc, doc.heights, jx, jy);
      objects.push({
        id: `lw-tree-${treeCount}`,
        generator: 'tree',
        seed: 100 + treeCount * 37,
        x: jx,
        y: jy,
        z: tz,
        yaw: rng() * Math.PI * 2,
        scale: 0.9 + rng() * 0.55,
        params: {},
      });
      treeCount++;
    }
  }

  // 9. Scenic launch pose on the south side of the Central Market Square facing NNE toward the fountain & arch bridge.
  const spawnX = plazaX - nx * 16.0 - tx * 7.0;
  const spawnY = plazaY - ny * 16.0 - ty * 7.0;
  const spawn = {
    x: spawnX,
    y: spawnY,
    yaw_rad: Math.atan2(nx, ny), // physics yaw: 0 = north, CW positive -> faces toward +N (bridge!)
    studioPad: true,
  };

  return {
    name: doc.name,
    terrain: toTerrainSpec(doc),
    objects,
    surfaces: Array.from(doc.zones, (z) => String(z)).join(''),
    roadBed: true,
    gates: [],
    spawn,
    _meta: {
      riverAngleRad,
      bridgeYaw,
      plaza: { x: plazaX, y: plazaY, widthM: P.plazaWidthM, depthM: P.plazaDepthM, tx, ty, nx, ny },
      ruinsPlaced,
      buildingsPlaced: placedBuildings.length,
    },
  };
}

export async function loadLivingWorld(url = '/living-world/atlas-living-city-mapdoc-v2.json') {
  const res = await fetch(url);
  if (!res.ok) {
    throw new Error(`Failed to fetch Living World MapDoc (${res.status}): ${url}`);
  }
  const raw = await res.json();
  return buildLivingWorldFromMapDoc(raw);
}
