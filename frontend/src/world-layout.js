import * as THREE from 'three';
import {
  createWaterQuery, routeTerrainRoad, smoothRoadSpline, splitRoadAtWater, offsetShoulderPath,
} from './road-network.js';
import {
  createTree, createBuilding, createPowerPole, createWireSpan, createFence,
  createRocks, createContainer, createCar, createTractor, createExcavator, createBus,
  createGrassField,
  createWaterTower, createBridge, createPipeTunnel, createStreetlight, createGantryCrane,
  createHayBales, createFlagPylon, placeColliders, makeRng,
  createLakeSurface, createLaunchSignpost,
  createDock, createSmallBoat, createLighthouse, createPalmTree,
  createBarrels, createCrate, createPallets,
} from './world-assets.js';
import {
  riverWidthAt, riverTangentAt, buildRiverSegmentsFromTrace,
  findWaterfalls, WATERFALL_DROP_THRESHOLD_M,
} from './rivers.js';
import {
  ROAD_MAT, LANE_MAT, ROAD_SHOULDER_MAT, ROAD_MARK_MAT, ROAD_EDGE_MAT, RIVER_MAT, PLINTH_MAT,
} from './world-materials.js';
import { mergeStaticMeshes } from './world-merge.js';
import { resample, footprintOf } from './world-layout-helpers.js';
import { anchorWorld, range, makeGroundHSampler } from './world-layout-math.js';

// A logical map: a main settlement, hamlets, a road network connecting them,
// power lines following the main roads, and a river traced downhill through
// the actual terrain valleys with bridges wherever a road crosses it.
// Physics frame for placement: x east, y north, z up.

// The pure river-geometry helpers (riverWidthAt, riverTangentAt,
// buildRiverSegmentsFromTrace, findWaterfalls, WATERFALL_DROP_THRESHOLD_M) live
// in ./rivers.js. They are re-exported below for back-compat with importers
// (rivers.test.js) that historically imported them from this module.
export {
  riverWidthAt, riverTangentAt, buildRiverSegmentsFromTrace,
  findWaterfalls, WATERFALL_DROP_THRESHOLD_M,
};

// POI registry for the minimap — export so callers don't re-parse the map.
// Positions are physics frame (x east, y north). The launch pad is at origin.
export const WORLD_POIS = [
  { id: 'launch',   label: 'PAD',    x:    0, y:    0 },
  { id: 'settle',   label: 'Town',   x:    0, y:   40 },
  { id: 'hamlet_a', label: 'East',   x:   95, y:  -60 },
  { id: 'hamlet_b', label: 'Farm',   x:  -80, y:  -50 },
  { id: 'lake',     label: 'Lake',   x:  -96, y: -108 },
  { id: 'lake2',    label: 'Lake 2', x:   30, y:  120 },
  { id: 'lake3',    label: 'Lake 3', x:  150, y:  104 },
  { id: 'depot',    label: 'Yard',   x:  110, y:   24 },
];

export function buildWorldLayout(terrain = null, simRef = null) {
  const root = new THREE.Group();
  const colliders = [];

  // Bilinear terrain height sampler (physics x, y -> ground z). Without
  // terrain data everything sits at z = 0 as before.
  //
  // When a live WasmSimulation reference (simRef) is provided it already has
  // the terrain loaded into Rust — delegate to sample_height() so the JS
  // closure and the physics engine use exactly the same f64 bilinear code
  // path. Fall back to the JS closure for tests and callers that don't have
  // a sim reference available.
  let groundH = () => 0;
  const waterLevel = terrain?.water_level_m ?? -1.0;
  if (terrain && simRef && typeof simRef.sample_height === 'function') {
    groundH = (x, y) => simRef.sample_height(x, y);
  } else if (terrain) {
    groundH = makeGroundHSampler(terrain);
  }

  // ==== placement =============================================================


  // Ground heights under the asset footprint: center plus 4 yawed corners.
  function footprintHeights(px, py, yaw, scale, { hx, hy }) {
    const c = Math.cos(yaw), s = Math.sin(yaw);
    const pts = [[0, 0], [hx, hy], [-hx, hy], [hx, -hy], [-hx, -hy]];
    return pts.map(([lx, ly]) => groundH(
      px + scale * (lx * c - ly * s),
      py + scale * (lx * s + ly * c),
    ));
  }

  // Place an asset on the terrain. Modes:
  //  - 'sink':  single sample, sunk slightly (poles, trees, gates).
  //  - 'tilt':  footprint average height, leaned onto the local slope
  //             (cars, lone containers — small things that can sit askew).
  //  - 'pad':   sits on the footprint's HIGHEST corner with a concrete
  //             plinth filling down to grade (buildings, towers) — no more
  //             one-edge-in-the-air, other-edge-in-the-hill.
  // Returns the placement ({ asset, px, py, z, yaw, scale }).
  const SINK = 0.08;
  function put(asset, px, py, yaw = 0, scale = 1, mode = 'sink', pz = 0) {
    let z;
    if (mode === 'sink') {
      z = groundH(px, py) - SINK;
    } else {
      const fp = footprintOf(asset);
      const hs = footprintHeights(px, py, yaw, scale, fp);
      if (mode === 'tilt') {
        z = hs.reduce((a, b) => a + b, 0) / hs.length - 0.02;
        // Lean onto the slope (clamped) so no wheel/corner hovers.
        const e = Math.max(fp.hx, fp.hy) * scale;
        const dhdx = (groundH(px + e, py) - groundH(px - e, py)) / (2 * e);
        const dhdy = (groundH(px, py + e) - groundH(px, py - e)) / (2 * e);
        // Terrain normal, physics (-dhdx, -dhdy, 1) mapped to the three frame.
        const n = new THREE.Vector3(-dhdx, 1, dhdy).normalize();
        const tilt = Math.acos(Math.min(1, n.y));
        if (tilt > 0.01) {
          if (tilt > 0.22) n.lerp(new THREE.Vector3(0, 1, 0), 1 - 0.22 / tilt).normalize();
          const qTilt = new THREE.Quaternion().setFromUnitVectors(new THREE.Vector3(0, 1, 0), n);
          const qYaw = new THREE.Quaternion().setFromAxisAngle(new THREE.Vector3(0, 1, 0), yaw);
          asset.group.quaternion.copy(qTilt).multiply(qYaw);
        } else {
          asset.group.rotation.y = yaw;
        }
      } else { // 'pad'
        const top = Math.max(...hs);
        const bottom = Math.min(...hs);
        // Settle the slab cleanly without towering hillside pedestals:
        // on gentle slopes sit at top; on steeper grades terrace slightly into the hill.
        const span = top - bottom;
        z = span > 0.9 ? Math.max(bottom + 0.75, top - Math.min(0.45, (span - 0.9) * 0.45)) : top - 0.02;
        if (z - bottom > 0.12) {
          // Weathered stone/concrete foundation filling tightly from just below coping down past grade.
          const depth = z - bottom + 0.45;
          const bw = 2 * fp.hx * scale + 0.14;
          const bd = 2 * fp.hy * scale + 0.14;
          const plinth = new THREE.Mesh(
            new THREE.BoxGeometry(bw, depth, bd),
            PLINTH_MAT,
          );
          plinth.position.set(px, z - depth / 2 - 0.06, -py);
          plinth.rotation.y = yaw;
          plinth.castShadow = true;
          plinth.receiveShadow = true;
          root.add(plinth);
          // Subtle darker coping sill capping the foundation without coplanar overlap
          const copingMat = new THREE.MeshLambertMaterial({ color: 0x6f6b64 });
          const coping = new THREE.Mesh(
            new THREE.BoxGeometry(bw + 0.10, 0.09, bd + 0.10),
            copingMat,
          );
          coping.position.set(px, z - 0.05, -py);
          coping.rotation.y = yaw;
          coping.receiveShadow = true;
          root.add(coping);
          colliders.push(...placeColliders([{
            type: 'box',
            center: [0, 0, -depth / 2],
            half: [fp.hx * scale + 0.08, fp.hy * scale + 0.08, depth / 2],
            yaw: 0,
          }], [px, py, z], yaw, 1));
        }
      }
    }
    z += pz;
    asset.group.position.set(px, z, -py);
    if (mode !== 'tilt') asset.group.rotation.y = yaw;
    asset.group.scale.setScalar(scale);
    root.add(asset.group);
    colliders.push(...placeColliders(asset.colliders, [px, py, z], yaw, scale));
    return { asset, px, py, z, yaw, scale };
  }

  // Place a building with automatic accessible entrance steps wherever a doorway
  // threshold sits above local grade. Keeps fly-through openings completely clear.
  function putBuilding(seed, opts, px, py, yaw = 0, scale = 1) {
    const w = opts?.w ?? 6;
    const d = opts?.d ?? 8;
    const through = opts?.backDoor ?? w >= 7;
    const hs = footprintHeights(px, py, yaw, scale, { hx: w / 2, hy: d / 2 });
    const top = Math.max(...hs);
    const bottom = Math.min(...hs);
    const span = top - bottom;
    const zPad = span > 0.9 ? Math.max(bottom + 0.75, top - Math.min(0.45, (span - 0.9) * 0.45)) : top - 0.02;
    // Front door is at local Three -Z, which in physics is (-sin yaw, +cos yaw).
    const fx = -Math.sin(yaw), fy = Math.cos(yaw);
    const frontGround = groundH(px + fx * (d / 2 + 0.7) * scale, py + fy * (d / 2 + 0.7) * scale);
    const backGround = through
      ? groundH(px - fx * (d / 2 + 0.7) * scale, py - fy * (d / 2 + 0.7) * scale)
      : zPad;
    const stoopDrop = Math.max(0, (zPad - frontGround) / scale);
    const backStoopDrop = through ? Math.max(0, (zPad - backGround) / scale) : 0;
    return put(createBuilding(seed, { ...opts, stoopDrop, backStoopDrop }), px, py, yaw, scale, 'pad');
  }

  // Local-frame ground sampler for assets that drape themselves (fences,
  // grass, bales, rocks): physics-local (lx, ly) -> height above origin z.
  function groundAtFor(px, py, yaw, z0) {
    const c = Math.cos(yaw), s = Math.sin(yaw);
    return (lx, ly) => groundH(px + lx * c - ly * s, py + lx * s + ly * c) - z0;
  }
  function putDraped(make, px, py, yaw = 0) {
    const z0 = groundH(px, py);
    const asset = make(groundAtFor(px, py, yaw, z0));
    asset.group.position.set(px, z0, -py);
    asset.group.rotation.y = yaw;
    root.add(asset.group);
    colliders.push(...placeColliders(asset.colliders, [px, py, z0], yaw, 1));
    return asset;
  }
  const putFence = (seed, opts, px, py, yaw = 0) =>
    putDraped((groundAt) => createFence(seed, { ...opts, groundAt }), px, py, yaw);
  const patches = [], roadSamples = [];
  const putGrass = (seed, opts, px, py) => patches.push({ seed, ...opts, px, py });
  const putRocks = (seed, opts, px, py) =>
    putDraped((groundAt) => createRocks(seed, { ...opts, groundAt }), px, py, 0);
  const putBales = (seed, opts, px, py, yaw = 0) =>
    putDraped((groundAt) => createHayBales(seed, { ...opts, groundAt }), px, py, yaw);

  // Flattest spot within searchR of (x, y): hamlets and depots snap to it so
  // hand-authored coordinates never straddle a hillside.
  function flatSpot(x, y, searchR = 14, footR = 9, accepts = null) {
    let bx = x, by = y, best = Infinity;
    for (let dx = -searchR; dx <= searchR; dx += 4.5) {
      for (let dy = -searchR; dy <= searchR; dy += 4.5) {
        const cx = x + dx, cy = y + dy;
        let lo = Infinity, hi = -Infinity;
        for (const [ox, oy] of [[0, 0], [footR, 0], [-footR, 0], [0, footR], [0, -footR]]) {
          const h = groundH(cx + ox, cy + oy);
          lo = Math.min(lo, h);
          hi = Math.max(hi, h);
        }
        if (lo < waterLevel + 0.3) continue; // never settle in a lake
        const score = hi - lo + (accepts ? Math.hypot(dx, dy) * 0.06 : 0);
        if (score < best && (!accepts || accepts(cx, cy))) { best = score; bx = cx; by = cy; }
      }
    }
    return accepts && !Number.isFinite(best) ? null : [bx, by];
  }

  // ==== river: traced downhill through the real valleys ======================

  // Greedy descent with momentum from the highest interior hill: the river
  // follows the terrain gradient until it reaches the sea or a lake, so it
  // always runs through valleys (and never over a ridge).
  function traceRiver() {
    if (!terrain) return null;
    let seed = null, seedH = -Infinity;
    for (let a = 0; a < Math.PI * 2; a += Math.PI / 24) {
      for (const r of [95, 115, 135, 155]) {
        const x = Math.cos(a) * r, y = Math.sin(a) * r;
        const h = groundH(x, y);
        if (h > seedH) { seedH = h; seed = [x, y]; }
      }
    }
    if (!seed) return null; // terrain is flat or groundH returned non-finite for all sample points
    const pts = [];
    let [x, y] = seed;
    let dir = null;
    for (let i = 0; i < 200; i++) {
      const e = 4;
      const gx = (groundH(x + e, y) - groundH(x - e, y)) / (2 * e);
      const gy = (groundH(x, y + e) - groundH(x, y - e)) / (2 * e);
      const gLen = Math.hypot(gx, gy);
      if (gLen < 1e-4 && groundH(x, y) > waterLevel + 0.2) break; // basin: stop
      let dx = -gx / (gLen || 1), dy = -gy / (gLen || 1);
      if (dir) {
        dx = dir[0] * 0.6 + dx * 0.4;
        dy = dir[1] * 0.6 + dy * 0.4;
        const l = Math.hypot(dx, dy) || 1;
        dx /= l; dy /= l;
      }
      dir = [dx, dy];
      x += dx * 6; y += dy * 6;
      pts.push([x, y]);
      if (groundH(x, y) < waterLevel || Math.hypot(x, y) > 270) break;
    }
    if (pts.length < 8) return null;
    // Smooth the centerline, then force the water surface monotonic
    // downstream — water never flows uphill.
    const sm = pts.map(([px, py], i) => {
      const a = pts[Math.max(0, i - 1)], b = pts[Math.min(pts.length - 1, i + 1)];
      return [(a[0] + px + b[0]) / 3, (a[1] + py + b[1]) / 3];
    });
    const zs = [];
    for (let i = 0; i < sm.length; i++) {
      const [px, py] = sm[i];
      const w = widthAt(i, sm.length);
      // Water sits at the lowest ground across the channel.
      const [tx, ty] = riverTangent(sm, i);
      const nx = -ty, ny = tx;
      let z = Infinity;
      for (const sShift of [-w / 2, 0, w / 2]) {
        z = Math.min(z, groundH(px + nx * sShift, py + ny * sShift));
      }
      z += 0.12;
      zs.push(i === 0 ? z : Math.min(z, zs[i - 1]));
    }
    return { pts: sm, zs };
  }
  // Single source of truth: the exported riverWidthAt/riverTangentAt also feed
  // the Rust physics OBB splash segments (buildRiverSegmentsFromTrace, above), so
  // the visual mesh below MUST use the same formulas — otherwise the splash hull
  // silently drifts from the rendered water. Alias rather than re-declare.
  const widthAt = riverWidthAt;
  const riverTangent = riverTangentAt;

  function renderRiver(river) {
    const { pts, zs } = river;
    const pos = [], idx = [];
    for (let i = 0; i < pts.length; i++) {
      const [px, py] = pts[i];
      const [tx, ty] = riverTangent(pts, i);
      const nx = -ty, ny = tx;
      const w = widthAt(i, pts.length);
      for (const sShift of [-w / 2, w / 2]) {
        pos.push(px + nx * sShift, zs[i], -(py + ny * sShift));
      }
      if (i > 0) {
        const b = i * 2;
        idx.push(b - 2, b, b - 1, b, b + 1, b - 1);
      }
    }
    const geo = new THREE.BufferGeometry();
    geo.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
    geo.setIndex(idx);
    geo.computeVertexNormals();
    const m = new THREE.Mesh(geo, RIVER_MAT);
    m.receiveShadow = true;
    root.add(m);
  }

  // Render a vertical water quad (waterfall) where the river drops by a large
  // step between pts[i-1] and pts[i]. The face spans the channel width and
  // the full vertical drop, oriented perpendicular to the flow direction.
  //
  // Uses the exported WATERFALL_DROP_THRESHOLD_M constant so tests share the
  // same definition. Returns the world-frame centre points of waterfalls found.
  function renderWaterfalls(river) {
    const { pts, zs } = river;
    // findWaterfalls gives [{x, y, dropM}] at each steep drop.
    const found = findWaterfalls(pts, zs);
    for (const wf of found) {
      // Re-locate the index so we can get tangent and width.
      const i = pts.findIndex(([px, py]) => px === wf.x && py === wf.y);
      if (i < 1) continue;
      const [px, py] = pts[i];
      const [tx, ty] = riverTangent(pts, i);
      const nx = -ty, ny = tx;
      const w = widthAt(i, pts.length);
      const zTop = zs[i - 1]; // upstream surface level
      const zBot = zs[i];     // downstream surface level

      // Upstream cross-section (its own position/tangent/width) so the curtain's
      // top edge meets the upstream river ribbon exactly.
      const [pxU, pyU] = pts[i - 1];
      const [txU, tyU] = riverTangent(pts, i - 1);
      const nxU = -tyU, nyU = txU;
      const wU = widthAt(i - 1, pts.length);

      // Waterfall curtain: TOP edge sits at the UPSTREAM surface (pts[i-1], zTop),
      // BOTTOM edge at the DOWNSTREAM pool (pts[i], zBot). This slants the curtain
      // down the drop and joins both river ribbons. (The old quad put all four
      // corners at pts[i], so it stood straight up out of the lower water as a
      // vertical sheet disconnected from the upstream surface.)
      const pos = [
        pxU - nxU * wU / 2, zTop, -(pyU - nyU * wU / 2),
        pxU + nxU * wU / 2, zTop, -(pyU + nyU * wU / 2),
        px  - nx  * w  / 2, zBot, -(py  - ny  * w  / 2),
        px  + nx  * w  / 2, zBot, -(py  + ny  * w  / 2),
      ];
      const edgeIdx = [0, 1, 2, 1, 3, 2];
      const geo = new THREE.BufferGeometry();
      geo.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
      geo.setIndex(edgeIdx);
      geo.computeVertexNormals();
      // Double-sided so it reads clearly from upstream (looking down) and
      // from downstream (looking up). Slightly more opaque than the river
      // surface so the curtain reads against the background.
      const mat = new THREE.MeshLambertMaterial({
        color: 0x4a9fc8,
        transparent: true,
        opacity: 0.88,
        side: THREE.DoubleSide,
        polygonOffset: true,
        polygonOffsetFactor: -1,
        polygonOffsetUnits: -1,
      });
      const m = new THREE.Mesh(geo, mat);
      m.castShadow = false;
      m.receiveShadow = true;
      root.add(m);
    }
    // Return the pure waterfall data (same shape as findWaterfalls output)
    // so the caller can pass it to the minimap and debug panel.
    return found;
  }

  // Build the river-segment data for the Rust physics splash layer.
  // Delegates to the exported pure helper so the logic is tested in isolation.
  function buildRiverSegments(river) {
    return buildRiverSegmentsFromTrace(river.pts, river.zs);
  }

  const river = traceRiver();
  let riverSegments = [];
  let waterfalls = [];
  if (river) {
    renderRiver(river);
    waterfalls = renderWaterfalls(river);
    riverSegments = buildRiverSegments(river);
    // Bank dressing follows the actual river, not a hardcoded curve.
    for (let i = 4; i < river.pts.length - 2; i += 6) {
      const [px, py] = river.pts[i];
      const [tx, ty] = riverTangent(river.pts, i);
      const nx = -ty, ny = tx;
      const w = widthAt(i, river.pts.length);
      const side = (i % 12 === 4) ? 1 : -1;
      putRocks(1700 + i, { count: 2, maxR: 0.8 }, px + nx * side * (w / 2 + 1.5), py + ny * side * (w / 2 + 1.5));
      if (i % 12 === 4) {
        put(createTree(1800 + i), px - nx * (w / 2 + 3.5), py - ny * (w / 2 + 3.5), i * 0.7, 0.85 + (i % 5) * 0.1);
      }
    }
  }

  // The visible shoreline extends two metres past the physics disk.
  const lakes = (terrain?.lakes ?? []).map(l => ({
    cx: l.cx, cy: l.cy, radius: l.radius_m + 2, surfaceZ: l.surface_z,
  }));
  const water = createWaterQuery({ groundH, waterLevel, lakes, river, riverWidthAt: widthAt });
  const roads = [], bridgesPlaced = [], polesPlaced = [], machines = [], villages = [];
  const nearRoad = (x, y, radius) => roadSamples.some(({ px, py }) =>
    (x - px) ** 2 + (y - py) ** 2 < radius * radius);

  // Sample a rotated footprint including its interior and both edges.
  function drySite(x, y, yaw, hx, hy) {
    const c = Math.cos(yaw), s = Math.sin(yaw);
    const nx = Math.ceil(hx), ny = Math.ceil(hy);
    for (let i = -nx; i <= nx; i++) {
      for (let j = -ny; j <= ny; j++) {
        const a = i * hx / nx, b = j * hy / ny;
        if (!water.isDry(x + a * c - b * s, y + a * s + b * c, 0.18)) return false;
      }
    }
    return true;
  }

  function excavator(seed, x, y, yaw) {
    const hx = 1.4, hy = 5; // include the bucket beyond the last boom collider
    if (!drySite(x, y, yaw, hx, hy)) return;
    put(createExcavator(seed), x, y, yaw, 1, 'tilt');
    machines.push({ x, y, yaw, hx, hy });
  }

  // One continuous terrain-draped ribbon along `pts`; cross-sections every
  // ~3 m, vertex heights sampled per-point so the strip hugs the ground.
  // Asphalt roads sample 3 points across their width (left, center, right) so
  // convex terrain humps never poke through, and emit weathered gravel shoulders.
  function ribbonAlong(pts, width, mat, lift = 0.07, grade = groundH, startDeck, endDeck) {
    if (pts.length < 2) return;
    const asphalt = mat === ROAD_MAT || mat === LANE_MAT;
    if (asphalt) {
      const pos = [], idx = [], uv = [];
      // Square the final cross-section to the deck. A normal computed
      // from the curved approach alone leaves a wedge missing at one edge.
      function tangent(i) {
        const deck = i === 0 ? startDeck : i === pts.length - 1 ? endDeck : null;
        return deck ? [Math.cos(deck.yaw), Math.sin(deck.yaw)] : riverTangent(pts, i);
      }
      const offsets = [-width / 2, 0, width / 2];
      for (let i = 0; i < pts.length; i++) {
        const [px, py] = pts[i];
        roadSamples.push({ px, py, clearance: (width / 2 + 1.0) ** 2 });
        const [tx, ty] = tangent(i);
        const nx = -ty, ny = tx;
        for (const sShift of offsets) {
          const vx = px + nx * sShift, vy = py + ny * sShift;
          uv.push(vx / 4, vy / 4);
          pos.push(vx, grade(vx, vy) + lift, -vy);
        }
        if (i > 0) {
          const b = i * 3;
          idx.push(
            b - 3, b, b - 2, b, b + 1, b - 2,
            b - 2, b + 1, b - 1, b + 1, b + 2, b - 1,
          );
        }
      }
      const geo = new THREE.BufferGeometry();
      geo.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
      geo.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2));
      geo.setIndex(idx);
      geo.computeVertexNormals();
      const m = new THREE.Mesh(geo, mat);
      m.receiveShadow = true;
      root.add(m);

      // Gravel/packed-earth road shoulders softening the asphalt edge into turf/sand.
      const shoulderW = mat === ROAD_MAT ? 0.95 : 0.60;
      for (const side of [-1, 1]) {
        const sPos = [], sIdx = [], sUv = [];
        for (let i = 0; i < pts.length; i++) {
          const [px, py] = pts[i];
          const [tx, ty] = tangent(i);
          const nx = -ty, ny = tx;
          const inner = (width / 2 - 0.08) * side;
          const wobble = 0.18 * Math.sin(px * 0.27 + py * 0.19);
          const outer = (width / 2 + shoulderW + wobble) * side;
          const [aOff, bOff] = side > 0 ? [inner, outer] : [outer, inner];
          const [aLift, bLift] = side > 0 ? [lift - 0.015, 0.02] : [0.02, lift - 0.015];
          for (const [off, lf] of [[aOff, aLift], [bOff, bLift]]) {
            const vx = px + nx * off, vy = py + ny * off;
            sUv.push(vx / 4, vy / 4);
            // The outer verge falls to terrain, forming a solid embankment
            // instead of a floating sheet along a raised bridge approach.
            sPos.push(vx, (off === outer ? groundH : grade)(vx, vy) + lf, -vy);
          }
          if (i > 0) {
            const b = i * 2;
            sIdx.push(b - 2, b, b - 1, b, b + 1, b - 1);
          }
        }
        const sGeo = new THREE.BufferGeometry();
        sGeo.setAttribute('position', new THREE.Float32BufferAttribute(sPos, 3));
        sGeo.setAttribute('uv', new THREE.Float32BufferAttribute(sUv, 2));
        sGeo.setIndex(sIdx);
        sGeo.computeVertexNormals();
        const sm = new THREE.Mesh(sGeo, ROAD_SHOULDER_MAT);
        sm.receiveShadow = true;
        root.add(sm);
      }
      return;
    }

    const pos = [], idx = [];
    for (let i = 0; i < pts.length; i++) {
      const [px, py] = pts[i];
      const [tx, ty] = riverTangent(pts, i); // centered-difference tangent
      const nx = -ty, ny = tx;
      for (const sShift of [-width / 2, width / 2]) {
        const vx = px + nx * sShift, vy = py + ny * sShift;
        pos.push(vx, grade(vx, vy) + lift, -vy);
      }
      if (i > 0) {
        const b = i * 2;
        idx.push(b - 2, b, b - 1, b, b + 1, b - 1);
      }
    }
    const geo = new THREE.BufferGeometry();
    geo.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
    geo.setIndex(idx);
    geo.computeVertexNormals();
    const m = new THREE.Mesh(geo, mat);
    m.receiveShadow = true;
    root.add(m);
  }

  // Road markings: yellow centre-line dashes + white edge stripes along `pts`.
  // Dashes are separate thin quads so they survive the static-mesh merge.
  // `dashLen` and `gapLen` in metres; stripes are continuous thin ribbons.
  function roadMarkings(pts, roadWidth = 4, grade = groundH) {
    if (pts.length < 2) return;
    const markLift = 0.09; // just above the asphalt
    const edgeW = 0.18;    // white edge stripe width
    const dashW = 0.14;    // yellow dash width
    const dashLen = 3.0;   // metres painted
    const gapLen = 4.5;    // metres gap

    // Edge stripes: continuous white ribbons along each shoulder.
    for (const side of [-1, 1]) {
      const edgeOffset = (roadWidth / 2 - edgeW / 2 - 0.1) * side;
      const sidePts = pts.map(([px, py], i) => {
        const [tx, ty] = riverTangent(pts, i);
        const nx = -ty, ny = tx;
        return [px + nx * edgeOffset, py + ny * edgeOffset];
      });
      ribbonAlong(sidePts, edgeW, ROAD_EDGE_MAT, markLift, grade);
    }

    // Centre-line dashes: walk the pts arc-length and emit short quads.
    let inDash = true;
    let dashAcc = 0;
    const dashPos = [], dashIdx = [];
    let baseIdx = 0;
    for (let i = 1; i < pts.length; i++) {
      const [ax, ay] = pts[i - 1], [bx, by] = pts[i];
      const segLen = Math.hypot(bx - ax, by - ay);
      let walked = 0;
      while (walked < segLen) {
        const phase = inDash ? dashLen : gapLen;
        const remaining = phase - dashAcc;
        const step = Math.min(remaining, segLen - walked);
        const t0 = walked / segLen, t1 = (walked + step) / segLen;

        if (inDash) {
          // Emit a quad for this sub-segment.
          const interpPts = [
            [ax + (bx - ax) * t0, ay + (by - ay) * t0],
            [ax + (bx - ax) * t1, ay + (by - ay) * t1],
          ];
          for (const [px, py] of interpPts) {
            // Use the per-segment tangent for the half-normal.
            const [tx, ty] = riverTangent(pts, i);
            const nx = -ty, ny = tx;
            for (const sShift of [-dashW / 2, dashW / 2]) {
              const vx = px + nx * sShift, vy = py + ny * sShift;
              dashPos.push(vx, grade(vx, vy) + markLift + 0.005, -vy);
            }
          }
          dashIdx.push(baseIdx, baseIdx + 2, baseIdx + 1, baseIdx + 2, baseIdx + 3, baseIdx + 1);
          baseIdx += 4;
        }

        dashAcc += step;
        walked += step;
        if (dashAcc >= phase) {
          dashAcc = 0;
          inDash = !inDash;
        }
      }
    }
    if (dashPos.length > 0) {
      const geo = new THREE.BufferGeometry();
      geo.setAttribute('position', new THREE.Float32BufferAttribute(dashPos, 3));
      geo.setIndex(dashIdx);
      geo.computeVertexNormals();
      const m = new THREE.Mesh(geo, ROAD_MARK_MAT);
      m.receiveShadow = true;
      root.add(m);
    }
  }


  // Route between fixed junctions. A* chooses the intermediate controls,
  // then a single spline carries the tangent through each intermediate hub.
  function road(hubs, width = 4) {
    let plan = { blocked: true, dryRuns: [], bridges: [] };
    for (const gridStep of [8, 5]) {
      const controls = [hubs[0]];
      for (let i = 1; i < hubs.length; i++) {
        const path = routeTerrainRoad(hubs[i - 1], hubs[i], {
          groundH, waterQuery: water, style: 0.32, gridStep, clearance: 5,
        });
        if (!path.length) { controls.length = 0; break; }
        controls.push(...path.slice(1));
      }
      if (!controls.length) continue;
      const pts = smoothRoadSpline(controls, { stepM: 1.3 });
      plan = splitRoadAtWater(pts, water, { groundH, halfWidth: width / 2 + 1.2 });
      if (!plan.blocked) break;
    }
    roads.push({ hubs, width, ...plan });
    return plan.dryRuns.flat();
  }

  function drawRoad({ bridges, dryRuns, width }, junctions) {
    for (const bridge of bridges) {
      const { cx, cy, yaw, zBase, span, deckH } = bridge;
      const b = createBridge(50 + bridgesPlaced.length, {
        span, deckH, width: width + 1, groundAt: groundAtFor(cx, cy, yaw, zBase),
      });
      b.group.position.set(cx, zBase, -cy);
      b.group.rotation.y = yaw;
      root.add(b.group);
      colliders.push(...placeColliders(b.colliders, [cx, cy, zBase], yaw, 1));
      bridgesPlaced.push({ ...bridge, x: cx, y: cy });
    }
    for (const [i, run] of dryRuns.entries()) {
      // Bring pavement, paint and verges up to exactly the same deck height.
      const ramps = [bridges[i - 1], bridges[i]].filter(Boolean);
      // A curved approach can swing back beside a bridge. Limit the rise to
      // the near bank, with distance measured out from the deck end.
      const grade = (x, y) => {
        const h = groundH(x, y);
        let z = h;
        for (const bridge of ramps) {
          const { yaw, deckTop } = bridge;
          const [ax, ay] = bridge === bridges[i] ? bridge.entry : bridge.exit;
          if (Math.hypot(x - ax, y - ay) > 14) continue;
          const along = Math.abs((x - ax) * Math.cos(yaw) + (y - ay) * Math.sin(yaw));
          const t = Math.min(1, along / 12);
          z = Math.max(z, h + (deckTop - 0.07 - h) * (1 - t * t * (3 - 2 * t)));
        }
        return z;
      };
      ribbonAlong(run, width, ROAD_MAT, 0.07, grade, bridges[i - 1], bridges[i]);
      // Split paint at each junction. Filtering the points would draw
      // a straight chord across the gap when the markings resume.
      let paint = [];
      for (const point of run) {
        if (junctions.some(hub => {
          const radius = hub === junction ? 7.5 : 4;
          return (point[0] - hub[0]) ** 2 + (point[1] - hub[1]) ** 2 < radius ** 2;
        })) {
          roadMarkings(paint, width, grade);
          paint = [];
        } else {
          paint.push(point);
        }
      }
      roadMarkings(paint, width, grade);
    }
  }

  // ==== power lines: poles face the run, wires hang between real anchors ====

  function powerRun(pts) {
    let prevArmX = null, prevArmY = null;
    polesPlaced.push(...pts);
    const poles = pts.map(([x, y], i) => {
      const pa = pts[Math.max(0, i - 1)];
      const pb = pts[Math.min(pts.length - 1, i + 1)];
      // Crossarm perpendicular to the wire run; keep handedness consistent along the run
      // so outer wires never twist/cross between poles.
      let yaw = Math.atan2(pb[1] - pa[1], pb[0] - pa[0]) + Math.PI / 2;
      const ax = Math.cos(yaw), ay = Math.sin(yaw);
      if (prevArmX !== null && (ax * prevArmX + ay * prevArmY) < 0) {
        yaw += Math.PI;
      }
      prevArmX = Math.cos(yaw);
      prevArmY = Math.sin(yaw);
      return put(createPowerPole(700 + ((x * 7 + y * 13) | 0), { height: 10.5 }), x, y, yaw);
    });
    for (let i = 0; i < poles.length - 1; i++) {
      // Connect all 3 primary top-arm insulators
      for (let w = 0; w < poles[i].asset.wireAnchors.length; w++) {
        const pa = anchorWorld(poles[i], poles[i].asset.wireAnchors[w]);
        const pb = anchorWorld(poles[i + 1], poles[i + 1].asset.wireAnchors[w]);
        const span = createWireSpan(pa, pb, { sag: 0.65 });
        root.add(span.group);
        colliders.push(...span.colliders);
      }
      // Connect both secondary lower-arm neutral/service insulators too
      const lowerA = poles[i].asset.lowerWireAnchors || [];
      const lowerB = poles[i + 1].asset.lowerWireAnchors || [];
      for (let w = 0; w < Math.min(lowerA.length, lowerB.length); w++) {
        const pa = anchorWorld(poles[i], lowerA[w]);
        const pb = anchorWorld(poles[i + 1], lowerB[w]);
        const span = createWireSpan(pa, pb, { sag: 0.50 });
        root.add(span.group);
        colliders.push(...span.colliders);
      }
    }
  }

  // ==== stamps ================================================================

  // Hamlet: a short lane with buildings facing it, per-house yard fences,
  // varied setback spacing, trees behind, parked cars/bales, streetlights.
  // Houses orient their doorway toward the lane on both sides.
  // `heading` should roughly match the road that serves it.
  function hamlet(seed, hx, hy, heading = 0) {
    const rng = makeRng(seed);
    const length = 34 + rng() * 16;
    const fits = (x, y) => drySite(x, y, heading, length / 2, 2.6);
    const hub = flatSpot(hx, hy, 14, 9, fits) ?? flatSpot(hx, hy, 32, 9, fits);
    if (!hub) return [hx, hy];
    villages.push({ seed, hub, heading, length, houses: [], rng });
    return hub;
  }

  function furnishVillage({ seed, hub: [hx, hy], heading, length: laneL, houses, rng }) {
    const c = Math.cos(heading), s = Math.sin(heading);
    // Lane-local -> world coords. t in [-0.5, 0.5], offset = lateral metres.
    const lanePt = (t, offset = 0) => [
      hx + c * laneL * t - s * offset,
      hy + s * laneL * t + c * offset,
    ];

    // Only the through roads constrain plots on this lane. Buildings should
    // face the local street, leaving space at the junction at its centre.
    const approaches = roadSamples.filter(r => Math.hypot(r.px - hx, r.py - hy) < laneL);
    const besideRoad = (x, y, radius) => approaches.every(({ px, py }) =>
      (x - px) ** 2 + (y - py) ** 2 >= (radius + 2.5) ** 2);

    // Lane surface — slightly wider than before so two cars can pass.
    ribbonAlong(resample([lanePt(-0.5), lanePt(0.5)], 3), 3.5, LANE_MAT);

    // Streetlights: one pair near the centre, one pair near the ends (dry ground only).
    const lightPositions = [-0.35, -0.05, 0.05, 0.35];
    for (let li = 0; li < lightPositions.length; li++) {
      const lSide = li % 2 === 0 ? 1 : -1;
      const [lx2, ly2] = lanePt(lightPositions[li], lSide * 2.5);
      if (!besideRoad(lx2, ly2, 0.5) || !water.isDry(lx2, ly2, 0.15)) continue;
      put(createStreetlight(seed + 400 + li), lx2, ly2, heading + Math.PI / 2);
    }

    // Houses: 3-5 per village, alternating sides, varied setback + spacing
    // so the street feels organic while strictly avoiding overlapping footprints.
    const placed = []; // { x, y, r } collision-free placement ledger
    const fitsClear = (x, y, r) => besideRoad(x, y, r) && placed.every((p) => Math.hypot(x - p.x, y - p.y) >= r + p.r);
    const n = 3 + Math.floor(rng() * 3);
    const positions = [];
    // Build t-positions with gentle jitter, guaranteed separated along the lane.
    const tStart = -0.42, tEnd = 0.42;
    for (let i = 0; i < n; i++) {
      const base = tStart + (i / Math.max(1, n - 1)) * (tEnd - tStart);
      positions.push(base + range(rng, -0.04, 0.04));
    }

    for (let i = 0; i < n; i++) {
      const preferred = i % 2 === 0 ? 1 : -1;
      const big = rng() < 0.25;
      const bldW = big ? 7.2 + rng() * 1.4 : 4.5 + rng() * 2.5;
      const bldD = big ? 8.4 + rng() * 1.8 : 5.0 + rng() * 3.0;
      const wallH = big ? 3.5 : 2.8 + rng() * 0.6;
      const roofH = big ? 2.0 : 1.4 + rng() * 0.6;
      // Setback always clears the 3.5m lane + parked-car shoulder (2.8m + 1.2m).
      const setback = Math.max(6.2, bldD / 2 + 4.4) + rng() * 2.4;
      const bldR = Math.hypot(bldW / 2 + 1.25, bldD / 2 + 1.25);
      // Try the opposite frontage and neighbouring plots before giving up
      // on a steep or flooded lot. Keep every driveway off through traffic.
      function chooseLot() {
        for (const t of [positions[i], -0.42, 0.42, -0.22, 0.22, 0]) {
          for (const side of [preferred, -preferred]) {
            const [bx, by] = lanePt(t, side * setback);
            if (!fitsClear(bx, by, bldR)) continue;
            const houseYaw = side > 0 ? heading + Math.PI : heading;
            const heights = footprintHeights(bx, by, houseYaw, 1, { hx: bldW / 2, hy: bldD / 2 });
            if (Math.max(...heights) - Math.min(...heights) > 2 ||
              !drySite(bx, by, houseYaw, bldW / 2, bldD / 2)) continue;
            return { t, side, bx, by, houseYaw };
          }
        }
      }
      const lot = chooseLot();
      if (!lot) continue;
      const { t, side, bx, by, houseYaw } = lot;
      const fenceExtra = rng() * 2;
      const sideExtra = rng() * 2.5;
      const treeCnt = 2 + Math.floor(rng() * 2);
      const treeSpecs = [];
      for (let k = 0; k < treeCnt; k++) {
        treeSpecs.push([
          lanePt(t + range(rng, -0.14, 0.14), side * (setback + bldD / 2 + 3 + rng() * 5)),
          rng() * 6,
          0.8 + rng() * 0.5,
        ]);
      }
      putBuilding(seed + i, { w: bldW, d: bldD, wallH, roofH }, bx, by, houseYaw, 1);
      houses.push([bx, by]);
      placed.push({ x: bx, y: by, r: bldR });

      // Yard fence: front gate posts along the lane side, side fence closing
      // the yard so each property reads as an enclosed plot.
      const fenceBase = side * (setback - bldD / 2 - 0.5);
      const [ffx, ffy] = lanePt(t, fenceBase);
      const fx0 = ffx - c * (bldW / 2 + 1), fy0 = ffy - s * (bldW / 2 + 1);
      if (groundH(fx0, fy0) >= waterLevel + 0.25 && groundH(ffx, ffy) >= waterLevel + 0.25) {
        putFence(seed + 30 + i, { length: bldW + 2 + fenceExtra, height: 1.1 }, fx0, fy0, heading);
      }
      // One side fence (perpendicular to lane).
      const sideLen = setback * 0.55 + sideExtra * 0.5;
      const [sfx, sfy] = lanePt(t - 0.5 * (bldW / laneL + 0.05), side * (setback - bldD / 2));
      if (groundH(sfx, sfy) >= waterLevel + 0.25) {
        putFence(seed + 60 + i, { length: sideLen, height: 1.1 }, sfx, sfy,
          heading + Math.PI / 2 * Math.sign(side));
      }

      // Trees behind the building (away from the lane).
      for (let k = 0; k < treeSpecs.length; k++) {
        const [[tx2, ty2], tyaw, tscale] = treeSpecs[k];
        if (!besideRoad(tx2, ty2, 1) || !water.isDry(tx2, ty2, 0.15)) continue;
        if (lakes.some(l => Math.hypot(tx2 - l.cx, ty2 - l.cy) < l.radius + 3)) continue;
        put(createTree(seed * 7 + i * 3 + k), tx2, ty2, tyaw, tscale);
      }
    }

    // Parked vehicles along the lane shoulder (1-2 vehicles, dry & strictly clear of buildings).
    const carCnt = 1 + (rng() < 0.5 ? 1 : 0);
    for (let ci = 0; ci < carCnt; ci++) {
      const tCar = range(rng, -0.3, 0.3);
      const jitter = range(rng, -0.2, 0.2);
      const [cx2, cy2] = lanePt(tCar, (ci % 2 === 0 ? 1 : -1) * 2.5);
      if (!drySite(cx2, cy2, heading, 2.4, 1) || !fitsClear(cx2, cy2, 3.1)) continue;
      put(createCar(seed + 3 + ci), cx2, cy2, heading + Math.PI / 2 + jitter, 1, 'tilt');
      placed.push({ x: cx2, y: cy2, r: 3.1 });
    }

    // Optional bale cluster for a farm flavour.
    if (rng() < 0.45) {
      const [bx2, by2] = lanePt(0.55, -(positions[0] > 0 ? 1 : -1) * (10 + rng() * 4));
      if (drySite(bx2, by2, heading, 3, 3) && fitsClear(bx2, by2, 4.0)) {
        putBales(seed + 8, { count: 3 + Math.floor(rng() * 3) }, bx2, by2, heading + rng());
        placed.push({ x: bx2, y: by2, r: 4.0 });
      }
    }

    // Optional water tower — sited beyond the last house along the lane.
    if (rng() < 0.4) {
      const twSide = rng() < 0.5 ? 1 : -1;
      const twH = 10 + rng() * 5;
      const tankR = 2 + rng();
      const [wx, wy] = lanePt(0.62, twSide * (11 + rng() * 3));
      const twR = tankR + 2.2;
      if (drySite(wx, wy, 0, twR, twR) && fitsClear(wx, wy, twR)) {
        put(createWaterTower(seed + 4, { height: twH, tankR }), wx, wy, 0, 1, 'pad');
        placed.push({ x: wx, y: wy, r: twR });
      }
    }

    putGrass(seed + 6, { count: 480, radius: 22 }, hx, hy);
    return [hx, hy];
  }

  // Forest patch: dense golden-ratio tree scatter + rocks.
  function forest(seed, x, y, r, n) {
    for (let i = 0; i < n; i++) {
      const u = (i * 0.6180339) % 1;
      const a = i * 2.39996; // golden angle
      const rr = Math.sqrt(u) * r;
      const tx = x + Math.cos(a) * rr, ty = y + Math.sin(a) * rr;
      if (nearRoad(tx, ty, 3.4) || !water.isDry(tx, ty)) continue;
      put(createTree(seed + i), tx, ty, u * 6, 0.7 + ((i * 0.382) % 1) * 0.8);
    }
    putRocks(seed + 500, { count: 3 + (seed % 3) }, x + r * 0.4, y - r * 0.3);
  }

  // Container depot: a proper yard with aligned rows, realistic 1-3-high
  // stacking, varied container colours, perimeter chain-link fence, and a
  // minimal crane-mast accent so the yard reads from altitude.
  function depot(seed, x, y, yaw, n = 4) {
    [x, y] = flatSpot(x, y, 14, 9);
    const rng = makeRng(seed);
    const CON_H = 2.59; // standard 20-ft height
    const CON_L = 6.06; // length (local z on each container)
    const CON_W = 2.44; // width
    // Row/column grid: containers aligned along their length, rows spaced by
    // width + aisle. Local yaw=0 means the container length runs along y-axis,
    // so the long rows go along the depot's y-axis.
    const rowSpacing = CON_L + 1.2; // gap between rows (aisle)
    const colSpacing = CON_W + 0.5; // gap between columns (tight)

    // How many rows and columns to lay out n containers.
    const cols = 3;
    const rows = Math.ceil(n / cols);

    // Centre the grid on (x, y).
    const c = Math.cos(yaw), s = Math.sin(yaw);
    const slot = (row, col) => {
      const lx = (col - (cols - 1) / 2) * colSpacing;
      const ly = (row - (rows - 1) / 2) * rowSpacing;
      return [
        x + c * lx - s * ly,
        y + s * lx + c * ly,
      ];
    };

    const placements = []; // { px, py, z, stackH } per ground slot
    for (let i = 0; i < n; i++) {
      const row = Math.floor(i / cols);
      const col = i % cols;
      const [cx2, cy2] = slot(row, col);
      const p = put(createContainer(seed + i), cx2, cy2, yaw, 1, 'pad');
      placements.push({ px: cx2, py: cy2, z: p.z, stackH: 1 });
    }

    // Stack additional containers on top of some ground slots (1-3 high).
    // Stack on every other slot in the first two rows; keep the last row flat.
    const stackSeeds = [seed + 100, seed + 101, seed + 102, seed + 103];
    let ss = 0;
    for (let i = 0; i < Math.min(placements.length, cols * Math.max(1, rows - 1)); i += 2) {
      const base = placements[i];
      const levels = rng() < 0.4 ? 2 : 1; // 1 or 2 extra layers (2 or 3 total)
      for (let lev = 1; lev <= levels; lev++) {
        const stackZ = base.z + lev * CON_H;
        // Slight offset for realism (top containers are sometimes nudged).
        const offX = (rng() - 0.5) * 0.08;
        const offY = (rng() - 0.5) * 0.08;
        const stackCon = createContainer(stackSeeds[ss++ % stackSeeds.length] + lev);
        stackCon.group.position.set(base.px + offX, stackZ, -(base.py + offY));
        stackCon.group.rotation.y = yaw;
        root.add(stackCon.group);
        colliders.push(...placeColliders(stackCon.colliders, [base.px + offX, base.py + offY, stackZ], yaw, 1));
      }
      base.stackH = 1 + levels;
    }

    // One container dropped at the yard entrance at a slight angle — clearly
    // separated past the last row so it never intersects the stacked grid.
    const entrance = slot(rows + 0.22, 1.0);
    put(createContainer(seed + 50), entrance[0], entrance[1], yaw + range(rng, 0.22, 0.38), 1, 'tilt');

    // Perimeter chain-link fence: four runs around the yard (enclosing entrance container).
    const halfFx = (cols * colSpacing) / 2 + 2.5;
    const halfFy = ((rows + 1) * rowSpacing) / 2 + 3.2;
    // Four corners in local depot frame.
    const corners = [
      [-halfFx, -halfFy], [halfFx, -halfFy],
      [halfFx, halfFy], [-halfFx, halfFy],
    ];
    const toWorld = ([lx, ly]) => [
      x + c * lx - s * ly,
      y + s * lx + c * ly,
    ];
    // Four fence runs.
    for (let side = 0; side < 4; side++) {
      const [ax3, ay3] = toWorld(corners[side]);
      const [bx3, by3] = toWorld(corners[(side + 1) % 4]);
      const fLen = Math.hypot(bx3 - ax3, by3 - ay3);
      const fYaw = Math.atan2(by3 - ay3, bx3 - ax3);
      putFence(seed + 200 + side, { length: fLen, height: 2.2 }, ax3, ay3, fYaw);
    }

    // Rubber-tyred port container gantry crane (RTG) straddling the 3 container
    // columns cleanly inside the fenced yard (wheel lanes at ±5.6 m, clear of
    // containers at ±4.16 m and perimeter fence at ±6.91 m). Use 'sink' so the
    // open container bay stays hollow, and settle both wheel sills onto grade.
    const sillDz = Math.min(
      groundH(x - c * 5.6, y - s * 5.6),
      groundH(x + c * 5.6, y + s * 5.6),
    ) - groundH(x, y);
    put(createGantryCrane(seed + 250, {
      span: 11.2,
      height: 14.0,
      depth: 5.4,
      spreaderY: 9.6,
    }), x, y, yaw, 1, 'sink', Math.min(0, sillDz));
  }

  // ==== the map ==============================================================

  // --- main settlement around (0, 40): a coastal village yard ringed by buildings ---
  // Each building faces the central street with accessible thresholds/steps,
  // varied silhouettes & palettes, and clear circulation paths (no cars or poles on asphalt).
  const S = flatSpot(0, 40, 10);
  // West house (whitewash + terracotta): doorway faces EAST toward the village street.
  putBuilding(8, { w: 6.2, d: 8.0, wallH: 3.1, roofH: 1.7 }, S[0] - 11.5, S[1] + 8.5, -Math.PI / 2);
  // East workshop/cottage (limestone + dark slate): doorway faces WEST toward the yard.
  putBuilding(14, { w: 5.4, d: 6.8, wallH: 2.85, roofH: 1.55 }, S[0] + 12.2, S[1] + 5.5, Math.PI / 2);
  // North fly-through barn (ochre + terracotta): set east of the NW road bend so both doors are clear.
  putBuilding(15, { w: 8.0, d: 9.2, wallH: 3.5, roofH: 1.9, backDoor: true }, S[0] + 6, S[1] + 18.5, Math.PI);
  // Pair of shipping containers sited side-by-side with a clean 1.1m aisle (well clear of boathouse).
  put(createContainer(3), S[0] + 12.0, S[1] - 5.2, 0.08, 1, 'tilt');
  put(createContainer(4), S[0] + 15.6, S[1] - 5.2, -0.04, 1, 'tilt');
  put(createWaterTower(9), S[0] - 16, S[1] + 19, 0, 1, 'pad');
  // Parked vehicles cleanly off the road and clear of power poles & building entrances.
  put(createCar(5), S[0] - 5.5, S[1] + 2.5, 0.04, 1, 'tilt');
  put(createCar(21), S[0] + 8.6, S[1] - 0.5, -1.5, 1, 'tilt');
  // Coastal shuttle bus parked at the village west pullover (clear of lane, yard fence & buildings).
  put(createBus(101), S[0] - 11.5, S[1] - 6.8, -1.52, 1, 'tilt');
  // Tracked digger working beside the yard containers (clear of road, containers & boathouse).
  excavator(301, S[0] + 21, S[1] + 13, 2.35);
  // Small yard props giving scale & speed cues at pilot height.
  put(createBarrels(71, { count: 3 }), S[0] + 8.5, S[1] + 12.0, 0.4);
  put(createPallets(72, { stack: 3 }), S[0] + 11.0, S[1] + 1.5, 0.15);
  // Yard fences bounding properties without crossing doorways or roads.
  putFence(6, { length: 11 }, S[0] - 18, S[1] - 2.5, 0);
  putFence(16, { length: 13 }, S[0] - 18, S[1] - 2.5, Math.PI / 2);
  putFence(17, { length: 10 }, S[0] + 15.5, S[1] + 12.5, Math.PI / 2);
  // Settlement streetlights positioned cleanly on dry road verges (never in the roadway).
  put(createStreetlight(40), S[0] - 4.5, S[1] - 5.5, 0);
  put(createStreetlight(41), S[0] + 4.8, S[1] + 2.0, Math.PI);
  put(createStreetlight(42), S[0] - 5.2, S[1] + 11.5, -Math.PI / 2);
  for (let i = 0; i < 5; i++) {
    const u = (i * 0.618) % 1;
    put(createTree(100 + i), S[0] - 31 + u * 10, S[1] + 26 + u * 8, u * 6, 0.9 + u * 0.4);
  }
  putGrass(10, { count: 900, radius: 30 }, S[0], S[1]);

  // --- eastern cove waterfront (Shoreline Sprint & harbour landmarks) --------
  // Grounded against actual terrain heights and waterLevel so every pile, boat
  // hull, boathouse, and headland lighthouse sits convincingly in the landscape
  // while keeping all course approaches, exits, and sight lines clear.

  // 1. Headland lighthouse on the SE rocky bluff overlooking the cove & Shoreline Sprint.
  // Set seaward of the east road on the rocky point so the road stays clear.
  const lhX = 74.5, lhY = -26.5;
  if (groundH(lhX, lhY) >= waterLevel + 0.5) {
    put(createLighthouse(101, { height: 15 }), lhX, lhY, 0.85, 1, 'sink');
    putRocks(6101, { count: 4, maxR: 1.5 }, 71.5, -22.5);
    putRocks(6102, { count: 4, maxR: 1.6 }, 77.5, -28.0);
    putRocks(6103, { count: 3, maxR: 1.3 }, 74.0, -31.5);
  }

  // 2. Wooden fishing pier extending east from the west cove shore into deep water.
  // Local +Z (seaward end) points east (+X physics) at yaw = +Math.PI/2; piles
  // query actual seabed height via groundAt so every stilt reaches solid ground.
  const dockX = 36.0, dockY = 14.5, dockYaw = Math.PI / 2;
  const dockAsset = createDock(201, {
    length: 11.5,
    width: 2.8,
    pileDepth: 2.2,
    shoreRamp: true,
    lantern: true,
    groundAt: groundAtFor(dockX, dockY, dockYaw, waterLevel),
  });
  dockAsset.group.position.set(dockX, waterLevel, -dockY);
  dockAsset.group.rotation.y = dockYaw;
  root.add(dockAsset.group);
  colliders.push(...placeColliders(dockAsset.colliders, [dockX, dockY, waterLevel], dockYaw, 1));

  // 3. Moored fishing skiffs floating at the waterline beside the pier and cove.
  const moorBoat = (seed, bx, by, yaw) => {
    if (groundH(bx, by) > waterLevel - 0.15) return; // keep boats in water
    const boat = createSmallBoat(seed);
    const boatZ = waterLevel - 0.10;
    boat.group.position.set(bx, boatZ, -by);
    boat.group.rotation.y = yaw;
    root.add(boat.group);
    colliders.push(...placeColliders(boat.colliders, [bx, by, boatZ], yaw, 1));
  };
  moorBoat(301, 38.8, 17.8, 1.42);   // moored along the north side of the pier
  moorBoat(302, 47.8, 2.8, -0.55);   // anchored in the calm cove mouth

  // 4. Timber boathouse / harbour shed on dry shore behind the pier (fly-through doors).
  putBuilding(401, {
    w: 6.2, d: 7.4, wallH: 3.1, roofH: 1.45, backDoor: true, style: 'boathouse',
  }, 24.5, 15.0, -Math.PI / 2);
  // Harbour dressing beside the boathouse & shore ramp (dry land, clear of pier walkway and doors).
  put(createCrate(410, { size: 0.9 }), 27.2, 11.0, 0.25);
  put(createCrate(411, { size: 0.75 }), 28.2, 10.6, -0.15);
  put(createBarrels(412, { count: 3 }), 22.0, 18.5, 0.5);
  put(createPallets(413, { stack: 2 }), 23.8, 19.0, 0.1);

  // 5. Coastal palms & rocky shoreline accents framing the cove & Shoreline Sprint curve.
  // Sightlines through Shoreline Sprint gates & roads stay clear while palms flank the edges.
  const coastalPalms = [
    [69.0, 31.5, 8.8], [56.5, 27.5, 7.6], [46.5, 29.0, 8.4], [32.0, 23.5, 7.2],
    [28.5, 7.5, 8.2], [27.5, 2.5, 7.4], [43.0, -19.5, 8.6], [56.5, -19.5, 7.8],
    [66.5, -23.5, 8.4], [76.5, -23.5, 7.6], [30.0, -29.5, 8.2], [9.5, -25.0, 7.8],
  ];
  coastalPalms.forEach(([px, py, height], i) => {
    if (groundH(px, py) < waterLevel + 0.22) return;
    put(createPalmTree(6200 + i, { height }), px, py, i * 1.15, 1, 'sink');
  });
  const coveRocks = [
    [35.5, 20.5, 1.0], [41.5, -5.8, 1.2], [58.0, -12.5, 1.3],
    [62.5, 23.2, 1.1], [48.5, 23.8, 1.0], [32.5, 4.5, 0.9],
  ];
  coveRocks.forEach(([rx, ry, maxR], i) => {
    putRocks(6300 + i, { count: 3, maxR }, rx, ry);
  });

  // --- hamlets (lane heading roughly matches the serving road) -------------
  const A = hamlet(31, 91, -54, 1.3);          // east, across the river
  const B = hamlet(41, -80, -50, 0.4);         // south-west farmstead
  put(createPipeTunnel(45, { radius: 1.7, length: 9 }), B[0] - 16, B[1] - 8, 1.0);
  const H800 = hamlet(800, -135, 85, 1.35);
  const H820 = hamlet(820, -40, 140, 0.5);
  const H840 = hamlet(840, 30, -120, -0.3);
  const H860 = hamlet(860, 130, 80, 0.8);
  const H880 = hamlet(880, -116, -163, 0.45);
  const H920 = hamlet(920, 145, -105, -0.5);
  const H3000 = hamlet(3000, -170, 30, 0.4);
  const H3020 = hamlet(3020, -90, 170, -0.6);
  const H3040 = hamlet(3040, 40, 170, 0.2);
  const H3060 = hamlet(3060, 170, 150, 0.9);
  const H3080 = hamlet(3080, 170, 20, -0.4);
  const H3100 = hamlet(3100, 100, -160, 0.6);
  const H3120 = hamlet(3120, -10, -170, -0.2);
  const H3140 = hamlet(3140, -170, -55, 0.5);

  // --- road network: connected polylines, bridges appear at river crossings -
  // Junction south of the yard. The east road follows the dry side
  // of the cove before turning towards the depot.
  const junction = [S[0], S[1] - 9];
  const north = [-40, 100], south = [24, -60], southeast = [114, -93];
  const orchard = [-63, -164], depotFork = [137, 35];
  const eastRoad = road([junction, [17, 9], [28, -6], A]);
  road([junction, B, orchard]);
  road([junction, [S[0], S[1] + 8], [0, 49], north, H800]);
  road([north, H820]);
  const southRoad = road([junction, south, H840]);
  road([A, [108, -75], [137, -64], depotFork, H860]);
  road([south, southeast, H920]);
  const northRoad = road([H800, H3020, H3040, H3060]);
  road([depotFork, H3080]);
  road([H840, H3120, orchard, [-90, -166], H880]);
  road([H880, [-145, -147], [-166, -109], H3140, H3000, H800]);
  road([southeast, H3100]);
  road([H3040, H860]);

  const junctions = [junction, north, south, southeast, orchard, depotFork, ...villages.map(v => v.hub)];
  for (const plan of roads) drawRoad(plan, junctions);

  // Reserve through roads before laying out village plots and utility runs.
  for (const village of villages) furnishVillage(village);
  function shoulder(pts, side, spacingM) {
    return offsetShoulderPath(pts, { offsetM: 4.5, spacingM, side, waterQuery: water })
      .filter(([x, y]) => Math.hypot(x, y) > 17 && !nearRoad(x, y, 3) &&
        !villages.some(({ hub }) => Math.hypot(x - hub[0], y - hub[1]) < 15));
  }
  for (const path of [eastRoad, southRoad, northRoad]) {
    powerRun(shoulder(path, path === eastRoad ? 1 : -1, 25));
  }

  // --- distant practice markers (kept clear of active courses & never fake race gates) ---
  for (let i = 0; i < 6; i++) put(createFlagPylon(1900 + i), 14 + i * 2, -64 - i * 8);
  for (let i = 0; i < 8; i++) put(createFlagPylon(4800 + i), -100 + i * 9, 60 + Math.sin(i) * 10);

  // Launch-pad signpost: a small arrow post at the pad perimeter pointing to the
  // pad centre, visible from pilot height as an orientation cue.
  put(createLaunchSignpost(1), 6, 8, Math.atan2(-8, -6)); // faces origin (0,0)

  // --- forests: big patches in the empty quadrants ---------------------------
  forest(1000, -120, 20, 35, 26);
  forest(1100, -60, -140, 30, 20);
  forest(1200, 120, 140, 32, 22);
  forest(1300, 150, -20, 26, 16);
  forest(1400, -160, 150, 28, 18);
  forest(1500, 60, 120, 24, 14);
  forest(3200, -40, 60, 22, 14);
  forest(3300, 20, 80, 20, 12);
  forest(3400, -110, -60, 28, 18);
  forest(3500, 170, -70, 24, 15);
  forest(3600, -20, 110, 20, 12);
  forest(3700, 90, 170, 18, 11);
  forest(3800, -170, 110, 22, 14);
  forest(3900, 60, -120, 20, 12);
  forest(4000, 140, 50, 18, 10);
  forest(4100, -70, 40, 16, 10);

  // --- farmland ---------------------------------------------------------------
  // Hay bales kept cleanly inside the pasture meadows (off the south & SW roads).
  const southBales = [[-22, -32, 0.0], [-4, -39, 0.25], [28, -44, 0.4], [40, -48, 0.6]];
  southBales.forEach(([bx, by, byaw], i) => putBales(1600 + i, { count: 5 }, bx, by, byaw));
  // Agricultural tractors working the pastures and orchard (cleanly inside pasture fences).
  put(createTractor(201), -14, -34.5, 0.55, 1, 'tilt');
  put(createTractor(202), -66, -78, 0.20, 1, 'tilt');
  put(createTractor(203), 86, 108, -0.8, 1, 'tilt');
  putFence(1650, { length: 30 }, -24, -24, -0.2);
  putFence(1651, { length: 26 }, -20, -52, -0.2);
  for (let i = 0; i < 5; i++) {
    putBales(4300 + i, { count: 4 }, 90 + i * 12, 100 - i * 8, 0.3 * i);
    putBales(4350 + i, { count: 4 }, -130 + i * 14, 130 + (i % 2) * 10, 0.2 * i);
  }
  putFence(4390, { length: 34 }, 86, 86, -0.5);

  // Orchard rows: a regular tree grid reads as planted farmland.
  for (let r = 0; r < 4; r++) {
    for (let c = 0; c < 6; c++) {
      put(createTree(4200 + r * 6 + c, { height: 4.5 }), -60 + c * 7, -90 + r * 7, 0, 0.75);
    }
  }
  putFence(4230, { length: 42 }, -62, -94, 0);
  putFence(4231, { length: 42 }, -62, -66, 0);

  // --- industry ----------------------------------------------------------------
  depot(2000, 110, 24, 0.05, 4);
  // Parked excavator on dry apron just east of the container depot fence
  excavator(302, 134, 10, -2.1);
  depot(5000, -150, -150, 0.0, 3);
  put(createWaterTower(5020, { height: 16, tankR: 3.2 }), -138, -156, 0, 1, 'pad');
  put(createPipeTunnel(4410, { radius: 1.5, length: 8 }), 68, 94, 1.2);

  // Streetlights along the dry inland shoulder of the main east road.
  shoulder(eastRoad, -1, 18).forEach(([x, y], i) => {
    put(createStreetlight(2100 + i), x, y, 0);
  });

  // Rock fields in the hills (map corners).
  for (let i = 0; i < 6; i++) {
    const u = (i * 0.618) % 1;
    putRocks(4600 + i, { count: 4, maxR: 1.4 }, -180 + u * 40, -160 + i * 12);
    putRocks(4650 + i, { count: 3, maxR: 1.2 }, 160 + u * 30, 160 - i * 14);
  }

  // Vehicles parked along the ring road (kept clear of hamlet footprints).
  const carSpots = [[-35, 92, 1.3], [60, 159, 1.45], [156, 112, -0.7], [17, -140, 0.85], [-120, -100, 2.2], [90, -40, 1.0]];
  carSpots.forEach(([cx, cy, cyaw], i) => put(createCar(4900 + i), cx, cy, cyaw, 1, 'tilt'));
  put(createBus(102), 52, 173, Math.PI / 2 - 0.18, 1, 'tilt');

  // Grass everywhere there's a hamlet-less gap (cheap: instanced, no colliders).
  for (let i = 0; i < 6; i++) {
    const u = (i * 0.618) % 1;
    putGrass(5100 + i, { count: 600, radius: 28 }, -140 + u * 280, -120 + i * 48);
  }

  // Reserve the whole rendered channel, including reaches between samples.
  const riverBank = river?.pts.map(([x, y], i) => ({
    x, y, radius2: (widthAt(i, river.pts.length) * 0.5 + 1.6) ** 2,
  })) ?? [];
  function onRiver(x, y) {
    return riverBank.some(p => (x - p.x) ** 2 + (y - p.y) ** 2 < p.radius2);
  }

  // Delay instancing until all the roads and lanes are known.
  for (const { seed, count, radius, px, py } of patches) {
    const nearbyRoads = roadSamples.filter(r => Math.hypot(px - r.px, py - r.py) < radius + 6);
    function accept(dx, dy) {
      const x = px + dx, y = py + dy;
      if (Math.max(Math.abs(x), Math.abs(y)) < 6 || groundH(x, y) < waterLevel + 0.15) return false;
      if (onRiver(x, y) || terrain?.lakes?.some(l => (x - l.cx) ** 2 + (y - l.cy) ** 2 < (l.radius_m + 2) ** 2)) return false;
      return !nearbyRoads.some(r => (x - r.px) ** 2 + (y - r.py) ** 2 < r.clearance);
    }
    putDraped(groundAt => createGrassField(seed, { count: count * 2, radius, groundAt, accept }), px, py);
  }

  // Keep transparent lake surfaces separate from the opaque mesh merge.
  const inlandLakes = lakes.map(({ cx, cy, surfaceZ, radius }) => {
    const surface = createLakeSurface({ cx, cy, surfaceZ, radius, segments: 64 });
    surface.group.position.set(cx, surfaceZ, -cy);
    return surface;
  });

  // Fast O(1) spatial grass exclusion predicate shared with the dynamic plush
  // grass carpet in renderer-terrain-sun.js so grass blankets all meadows &
  // verges without ever poking through roads, lanes, buildings, or water.
  const GRASS_CELL = 16;
  const roadGrid = new Map();
  const addRoadCell = (item) => {
    const r = Math.sqrt(item.clearance) + 1.0;
    const x0 = Math.floor((item.px - r) / GRASS_CELL);
    const x1 = Math.floor((item.px + r) / GRASS_CELL);
    const y0 = Math.floor((item.py - r) / GRASS_CELL);
    const y1 = Math.floor((item.py + r) / GRASS_CELL);
    for (let cx = x0; cx <= x1; cx++) {
      for (let cy = y0; cy <= y1; cy++) {
        const k = `${cx},${cy}`;
        let list = roadGrid.get(k);
        if (!list) { list = []; roadGrid.set(k, list); }
        list.push(item);
      }
    }
  };
  for (const rs of roadSamples) addRoadCell(rs);

  const solidGrid = new Map();
  for (const col of colliders) {
    if (col.type !== 'box') continue;
    const [cx, cy] = col.center;
    const [hx, hy] = col.half;
    if (hx < 0.7 && hy < 0.7) continue;
    const yaw = col.yaw || 0;
    const ca = Math.abs(Math.cos(yaw)), sa = Math.abs(Math.sin(yaw));
    const ex = hx * ca + hy * sa + 0.55;
    const ey = hx * sa + hy * ca + 0.55;
    const box = { minX: cx - ex, maxX: cx + ex, minY: cy - ey, maxY: cy + ey };
    const x0 = Math.floor(box.minX / GRASS_CELL);
    const x1 = Math.floor(box.maxX / GRASS_CELL);
    const y0 = Math.floor(box.minY / GRASS_CELL);
    const y1 = Math.floor(box.maxY / GRASS_CELL);
    for (let gx = x0; gx <= x1; gx++) {
      for (let gy = y0; gy <= y1; gy++) {
        const k = `${gx},${gy}`;
        let list = solidGrid.get(k);
        if (!list) { list = []; solidGrid.set(k, list); }
        list.push(box);
      }
    }
  }

  function acceptGrass(x, y) {
    if (Math.max(Math.abs(x), Math.abs(y)) < 6.0) return false;
    const h = groundH(x, y);
    if (h < waterLevel + 0.35 || h > 36) return false;
    if (onRiver(x, y) || terrain?.lakes?.some(l => (x - l.cx) ** 2 + (y - l.cy) ** 2 < (l.radius_m + 2.2) ** 2)) return false;
    const k = `${Math.floor(x / GRASS_CELL)},${Math.floor(y / GRASS_CELL)}`;
    const rList = roadGrid.get(k);
    if (rList) {
      for (let i = 0; i < rList.length; i++) {
        const r = rList[i];
        const dx = x - r.px, dy = y - r.py;
        if (dx * dx + dy * dy < r.clearance) return false;
      }
    }
    const sList = solidGrid.get(k);
    if (sList) {
      for (let i = 0; i < sList.length; i++) {
        const b = sList[i];
        if (x >= b.minX && x <= b.maxX && y >= b.minY && y <= b.maxY) return false;
      }
    }
    return true;
  }

  return {
    group: mergeStaticMeshes(root, { cellSize: 64 }),
    colliders,
    inlandLakes,
    acceptGrass,
    // River geometry for physics registration (WASM add_river_segments) and
    // minimap display. riverSegments is an array of OBB descriptors matching
    // RiverSegment in rust/src/world.rs.
    riverSegments,
    // Waterfall points for minimap display: [{x, y, dropM}].
    waterfalls,
    debug: {
      river: river ? { pts: river.pts, zs: river.zs } : null,
      bridges: bridgesPlaced, roads, poles: polesPlaced, machines,
      villages: villages.map(({ rng: _rng, ...v }) => v),
    },
  };
}
