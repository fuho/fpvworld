import * as THREE from 'three';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import {
  createTree, createBuilding, createPowerPole, createWireSpan, createFence,
  createRocks, createContainer, createCar, createSquareGate, createGrassField,
  createWaterTower, createBridge, createPipeTunnel, createStreetlight,
  createHayBales, createFlagPylon, placeColliders, makeRng,
  createLakeSurface, createLaunchSignpost,
} from './world-assets.js';

// A logical map: a main settlement, hamlets, a road network connecting them,
// power lines following the main roads, and a river traced downhill through
// the actual terrain valleys with bridges wherever a road crosses it.
// Physics frame for placement: x east, y north, z up.

// ---------------------------------------------------------------------------
// Pure river geometry helpers (exported for testing, no THREE dependency)
// ---------------------------------------------------------------------------

/**
 * Width of the river channel at segment index `i` of `n` total segments.
 * The river widens from its source to its mouth.
 */
export function riverWidthAt(i, n) {
  return 4.5 + 6.5 * (i / Math.max(1, n - 1));
}

/**
 * Unit tangent of the river centerline at index `i` using centered differences.
 * `pts` is an array of [x, y] world-frame points.
 */
export function riverTangentAt(pts, i) {
  const a = pts[Math.max(0, i - 1)], b = pts[Math.min(pts.length - 1, i + 1)];
  const dx = b[0] - a[0], dy = b[1] - a[1];
  const l = Math.hypot(dx, dy) || 1;
  return [dx / l, dy / l];
}

/**
 * Build the river-segment OBB descriptors for the Rust physics splash layer.
 * `pts` is the smoothed centerline [[x,y],...], `zs` is the monotone-decreasing
 * surface elevation at each point.
 *
 * Returns an array of objects matching `RiverSegment` in rust/src/world.rs:
 *   { cx, cy, half_along, half_across, yaw_rad, surface_z }
 */
export function buildRiverSegmentsFromTrace(pts, zs) {
  return pts.map((pt, i) => {
    const [px, py] = pt;
    const [tx, ty] = riverTangentAt(pts, i);
    const w = riverWidthAt(i, pts.length);
    // Heading: atan2(tx, ty) maps flow vector to compass yaw (0 = north/+y).
    const yaw_rad = Math.atan2(tx, ty);
    // half_along: half the arc distance to adjacent points, plus 1 m overlap.
    const prev = pts[Math.max(0, i - 1)];
    const next = pts[Math.min(pts.length - 1, i + 1)];
    const half_along = (
      Math.hypot(px - prev[0], py - prev[1]) +
      Math.hypot(next[0] - px, next[1] - py)
    ) / 2 + 1.0;
    return { cx: px, cy: py, half_along, half_across: w / 2, yaw_rad, surface_z: zs[i] };
  });
}

/**
 * Minimum elevation drop (metres) between adjacent river points to count as a
 * waterfall. Points with a smaller drop are rendered as a smooth slope instead.
 */
export const WATERFALL_DROP_THRESHOLD_M = 0.8;

/**
 * Find waterfall locations in the river trace. Returns an array of
 * { x, y, dropM } objects, one per detected waterfall, in downstream order.
 *
 * `pts` is [[x,y],...], `zs` is the monotone-decreasing surface height array.
 */
export function findWaterfalls(pts, zs) {
  const result = [];
  for (let i = 1; i < pts.length; i++) {
    const drop = zs[i - 1] - zs[i];
    if (drop >= WATERFALL_DROP_THRESHOLD_M) {
      result.push({ x: pts[i][0], y: pts[i][1], dropM: drop });
    }
  }
  return result;
}

// Collapse the static layout into one mesh per distinct material. The raw
// layout is ~5000 individual meshes; submitted twice per frame (shadow pass
// + main pass) that is pure CPU draw-call overhead — measured at ~22 ms a
// frame, the whole 60 fps budget. Everything here is static scenery, so the
// world transforms are baked into one big geometry per material bucket
// (~25 draw calls). Lines (power wires) and InstancedMesh (grass) already
// render as one call each and pass through untouched.
function mergeStaticMeshes(root) {
  root.updateMatrixWorld(true);
  const buckets = new Map();
  const keepers = [];
  root.traverse((o) => {
    if (o.isInstancedMesh || o.isLine) {
      keepers.push(o);
      return;
    }
    if (!o.isMesh) return;
    const m = o.material;
    // Bucket by visual properties, not material identity: several
    // generators construct an identical material per call (hay, flags,
    // lamps) and those should still land in one draw call.
    const key = [m.type, m.color?.getHexString(), m.transparent, m.opacity, m.side, m.flatShading].join('|');
    let bucket = buckets.get(key);
    if (!bucket) {
      bucket = { material: m, geos: [] };
      buckets.set(key, bucket);
    }
    // Geometries are shared across meshes (wheels, gate bars), so always
    // work on a copy; non-indexed everywhere makes the merge uniform.
    const g = o.geometry.index ? o.geometry.toNonIndexed() : o.geometry.clone();
    g.applyMatrix4(o.matrixWorld);
    // Only position + normal survive: no layout material uses uv, and the
    // attribute sets must match across a bucket for mergeGeometries.
    for (const name of Object.keys(g.attributes)) {
      if (name !== 'position' && name !== 'normal') g.deleteAttribute(name);
    }
    bucket.geos.push(g);
  });

  const merged = new THREE.Group();
  for (const { material, geos } of buckets.values()) {
    const mesh = new THREE.Mesh(mergeGeometries(geos, false), material);
    mesh.castShadow = true;
    mesh.receiveShadow = true;
    mesh.matrixAutoUpdate = false;
    merged.add(mesh);
  }
  for (const k of keepers) {
    // Re-parenting flattens the (identity-rooted) ancestor chain into the
    // object's own transform.
    k.matrixWorld.decompose(k.position, k.quaternion, k.scale);
    merged.add(k);
  }
  return merged;
}

// Roads/markings/water are decals draped a few cm over the terrain. Their tiny
// vertical lift falls below the depth buffer's resolution once the drone is high
// and far, so they z-fight the ground and shimmer as the camera moves. A negative
// polygon offset biases them toward the camera in *depth-buffer* units — which
// the GL formula scales by the local depth resolution, so the bias stays
// effective at any distance — pinning them reliably in front of the terrain.
// Markings get a stronger offset so they keep winning over the road beneath them.
function drapeOffset(mat, factor = -1, units = -1) {
  mat.polygonOffset = true;
  mat.polygonOffsetFactor = factor;
  mat.polygonOffsetUnits = units;
  return mat;
}

// Darker asphalt so roads read clearly from 30-100 m altitude.
const ROAD_MAT = drapeOffset(new THREE.MeshLambertMaterial({ color: 0x3a3830 }));
const LANE_MAT = drapeOffset(new THREE.MeshLambertMaterial({ color: 0x4a453c }));
// Centre-line dashes and edge striping: bright enough to see at altitude.
const ROAD_MARK_MAT = drapeOffset(new THREE.MeshLambertMaterial({ color: 0xf0e060 }), -2, -2);
const ROAD_EDGE_MAT = drapeOffset(new THREE.MeshLambertMaterial({ color: 0xe8e8d0 }), -2, -2);
// Matches the renderer's sea plane so river and lakes read as one water body.
const RIVER_MAT = drapeOffset(new THREE.MeshLambertMaterial({ color: 0x2e6f9e, transparent: true, opacity: 0.82 }));
const PLINTH_MAT = new THREE.MeshLambertMaterial({ color: 0x9a958b });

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

export function buildWorldLayout(terrain = null) {
  const root = new THREE.Group();
  const colliders = [];

  // Bilinear terrain height sampler (physics x, y -> ground z). Without
  // terrain data everything sits at z = 0 as before.
  let groundH = () => 0;
  const waterLevel = terrain?.water_level_m ?? -1.0;
  if (terrain) {
    const n   = terrain.cols   ?? terrain.samples;   // compat: old builds used samples
    const sp  = terrain.spacing_m;
    const size = terrain.width_m ?? terrain.size_m;   // square terrain: width=height
    const { heights } = terrain;
    const half = size / 2;
    groundH = (x, y) => {
      const fx = Math.min(Math.max((x + half) / sp, 0), n - 1.001);
      const fy = Math.min(Math.max((y + half) / sp, 0), n - 1.001);
      const ix = Math.floor(fx), iy = Math.floor(fy);
      const tx = fx - ix, ty = fy - iy;
      const h00 = heights[iy * n + ix], h10 = heights[iy * n + ix + 1];
      const h01 = heights[(iy + 1) * n + ix], h11 = heights[(iy + 1) * n + ix + 1];
      return (h00 * (1 - tx) + h10 * tx) * (1 - ty) + (h01 * (1 - tx) + h11 * tx) * ty;
    };
  }

  // ==== placement =============================================================

  // XY bounding half-extents of an asset from its own colliders (physics
  // local frame) — the footprint used for terrain sampling.
  function footprintOf(asset) {
    let hx = 0.5, hy = 0.5;
    for (const c of asset.colliders ?? []) {
      if (c.type === 'capsule') {
        hx = Math.max(hx, Math.abs(c.a[0]) + c.radius, Math.abs(c.b[0]) + c.radius);
        hy = Math.max(hy, Math.abs(c.a[1]) + c.radius, Math.abs(c.b[1]) + c.radius);
      } else if (c.type === 'sphere') {
        hx = Math.max(hx, Math.abs(c.center[0]) + c.radius);
        hy = Math.max(hy, Math.abs(c.center[1]) + c.radius);
      } else if (c.type === 'box') {
        hx = Math.max(hx, Math.abs(c.center[0]) + c.half[0]);
        hy = Math.max(hy, Math.abs(c.center[1]) + c.half[1]);
      }
    }
    return { hx, hy };
  }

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
        z = top - 0.02;
        if (top - bottom > 0.1) {
          // Concrete foundation from the slab down past the lowest corner.
          const depth = top - bottom + 0.4;
          const plinth = new THREE.Mesh(
            new THREE.BoxGeometry(2 * fp.hx * scale + 0.3, depth, 2 * fp.hy * scale + 0.3),
            PLINTH_MAT,
          );
          plinth.position.set(px, z - depth / 2 + 0.02, -py);
          plinth.rotation.y = yaw;
          plinth.receiveShadow = true;
          root.add(plinth);
          colliders.push(...placeColliders([{
            type: 'box',
            center: [0, 0, -depth / 2],
            half: [fp.hx * scale + 0.15, fp.hy * scale + 0.15, depth / 2],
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
  const putGrass = (seed, opts, px, py) =>
    putDraped((groundAt) => createGrassField(seed, { ...opts, groundAt }), px, py, 0);
  const putRocks = (seed, opts, px, py) =>
    putDraped((groundAt) => createRocks(seed, { ...opts, groundAt }), px, py, 0);
  const putBales = (seed, opts, px, py, yaw = 0) =>
    putDraped((groundAt) => createHayBales(seed, { ...opts, groundAt }), px, py, yaw);

  // Flattest spot within searchR of (x, y): hamlets and depots snap to it so
  // hand-authored coordinates never straddle a hillside.
  function flatSpot(x, y, searchR = 14, footR = 9) {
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
        const score = hi - lo;
        if (score < best) { best = score; bx = cx; by = cy; }
      }
    }
    return [bx, by];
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

  // ==== roads: polylines with miters and automatic river bridges =============

  // One continuous terrain-draped ribbon along `pts`; cross-sections every
  // ~3 m, vertex heights sampled per-point so the strip hugs the ground.
  function ribbonAlong(pts, width, mat, lift = 0.07) {
    if (pts.length < 2) return;
    const pos = [], idx = [];
    for (let i = 0; i < pts.length; i++) {
      const [px, py] = pts[i];
      const [tx, ty] = riverTangent(pts, i); // centered-difference tangent
      const nx = -ty, ny = tx;
      for (const sShift of [-width / 2, width / 2]) {
        const vx = px + nx * sShift, vy = py + ny * sShift;
        pos.push(vx, groundH(vx, vy) + lift, -vy);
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
  function roadMarkings(pts, roadWidth = 4) {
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
      ribbonAlong(sidePts, edgeW, ROAD_EDGE_MAT, markLift);
    }

    // Centre-line dashes: walk the pts arc-length and emit short quads.
    let acc = 0;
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
              dashPos.push(vx, groundH(vx, vy) + markLift + 0.005, -vy);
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

  // Resample a polyline at ~`step` m spacing (keeps corners, smooths joins).
  function resample(waypoints, step = 3) {
    const out = [waypoints[0]];
    for (let i = 1; i < waypoints.length; i++) {
      const [ax, ay] = waypoints[i - 1], [bx, by] = waypoints[i];
      const len = Math.hypot(bx - ax, by - ay);
      const n = Math.max(1, Math.round(len / step));
      for (let k = 1; k <= n; k++) {
        out.push([ax + (bx - ax) * (k / n), ay + (by - ay) * (k / n)]);
      }
    }
    return out;
  }

  // Index of the river point nearest to (x, y), with its distance.
  function nearestRiverPoint(x, y) {
    if (!river) return { i: -1, d: Infinity };
    let bi = -1, bd = Infinity;
    for (let i = 0; i < river.pts.length; i++) {
      const d = Math.hypot(river.pts[i][0] - x, river.pts[i][1] - y);
      if (d < bd) { bd = d; bi = i; }
    }
    return { i: bi, d: bd };
  }

  let bridgeSeed = 50;
  const bridgesPlaced = [];
  // A road: draped ribbon along the waypoints; wherever it crosses the
  // river, the ribbon is cut and a bridge spans the gap, deck meeting the
  // road grade on both banks.
  function road(waypoints, width = 4) {
    const pts = resample(waypoints, 3);
    const runs = [];
    let run = [];
    let i = 0;
    while (i < pts.length) {
      const [px, py] = pts[i];
      const near = nearestRiverPoint(px, py);
      const rw = near.i >= 0 ? widthAt(near.i, river.pts.length) : 0;
      const gap = rw / 2 + 5;
      if (near.d < gap && groundH(px, py) < river.zs[near.i] + 1.0) {
        // Entering a crossing: finish the current run, find the far side.
        if (run.length > 1) runs.push(run);
        const entry = Math.max(0, run.length ? i - 1 : i);
        let j = i;
        while (j < pts.length) {
          const n2 = nearestRiverPoint(pts[j][0], pts[j][1]);
          const g2 = (n2.i >= 0 ? widthAt(n2.i, river.pts.length) : 0) / 2 + 5;
          if (n2.d >= g2 || groundH(pts[j][0], pts[j][1]) >= river.zs[n2.i] + 1.0) break;
          j++;
        }
        if (j < pts.length) {
          const [ax, ay] = pts[entry], [bx, by] = pts[Math.min(j, pts.length - 1)];
          const cx = (ax + bx) / 2, cy = (ay + by) / 2;
          const span = Math.hypot(bx - ax, by - ay) + 3;
          const yaw = Math.atan2(by - ay, bx - ax);
          const waterZ = river.zs[nearestRiverPoint(cx, cy).i];
          const deckTop = Math.max(groundH(ax, ay), groundH(bx, by), waterZ + 1.4) + 0.15;
          const zBase = waterZ - 0.6;
          const deckH = Math.max(1.2, deckTop - zBase - 0.4);
          const b = createBridge(bridgeSeed++, { span, deckH, width: width + 1 });
          b.group.position.set(cx, zBase, -cy);
          b.group.rotation.y = yaw;
          root.add(b.group);
          colliders.push(...placeColliders(b.colliders, [cx, cy, zBase], yaw, 1));
          bridgesPlaced.push({ x: cx, y: cy, span, deckH, deckTop });
        }
        run = [];
        i = j + 1;
      } else {
        run.push(pts[i]);
        i++;
      }
    }
    if (run.length > 1) runs.push(run);
    for (const r of runs) {
      ribbonAlong(r, width, ROAD_MAT);
      roadMarkings(r, width);
    }
  }

  // ==== power lines: poles face the run, wires hang between real anchors ====

  // World-space (three frame) position of a pole-local anchor, computed by
  // hand: localToWorld needs a matrix-world update the scene hasn't had yet.
  function anchorWorld(placement, [ax, ay, az]) {
    const { px, py, z, yaw } = placement;
    const c = Math.cos(yaw), s = Math.sin(yaw);
    return [px + ax * c + az * s, z + ay, -py + (-ax * s + az * c)];
  }

  function powerRun(pts) {
    const poles = pts.map(([x, y], i) => {
      const pa = pts[Math.max(0, i - 1)];
      const pb = pts[Math.min(pts.length - 1, i + 1)];
      // Crossarm perpendicular to the wire run.
      const heading = Math.atan2(pb[1] - pa[1], pb[0] - pa[0]);
      return put(createPowerPole(700 + ((x * 7 + y * 13) | 0), {}), x, y, heading + Math.PI / 2);
    });
    for (let i = 0; i < poles.length - 1; i++) {
      for (let w = 0; w < 3; w++) {
        const pa = anchorWorld(poles[i], poles[i].asset.wireAnchors[w]);
        const pb = anchorWorld(poles[i + 1], poles[i + 1].asset.wireAnchors[w]);
        const span = createWireSpan(pa, pb);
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
    [hx, hy] = flatSpot(hx, hy);
    const rng = makeRng(seed);
    const laneL = 34 + rng() * 16; // slightly longer so more houses fit
    const c = Math.cos(heading), s = Math.sin(heading);
    // Lane-local -> world coords. t in [-0.5, 0.5], offset = lateral metres.
    const lanePt = (t, offset = 0) => [
      hx + c * laneL * t - s * offset,
      hy + s * laneL * t + c * offset,
    ];

    // Lane surface — slightly wider than before so two cars can pass.
    ribbonAlong(resample([lanePt(-0.5), lanePt(0.5)], 3), 3.5, LANE_MAT);

    // Streetlights: one pair near the centre, one pair near the ends.
    const lightPositions = [-0.35, -0.05, 0.05, 0.35];
    for (let li = 0; li < lightPositions.length; li++) {
      const lSide = li % 2 === 0 ? 1 : -1;
      const [lx2, ly2] = lanePt(lightPositions[li], lSide * 2.5);
      put(createStreetlight(seed + 400 + li), lx2, ly2, heading + Math.PI / 2);
    }

    // Houses: 3-5 per village, alternating sides, varied setback + spacing
    // so the street feels organic rather than grid-stamped.
    const n = 3 + Math.floor(rng() * 3);
    const positions = [];
    // Build t-positions with irregular spacing.
    const tStart = -0.42, tEnd = 0.42;
    for (let i = 0; i < n; i++) {
      const base = tStart + (i / Math.max(1, n - 1)) * (tEnd - tStart);
      positions.push(base + range(rng, -0.06, 0.06));
    }

    for (let i = 0; i < n; i++) {
      const t = positions[i];
      // Alternate sides; last house may break the alternation for drama.
      const side = (i % 2 === 0 ? 1 : -1) * (rng() < 0.15 ? -1 : 1);
      // Varied setback: closer houses feel denser, farther ones more rural.
      const setback = 6.0 + rng() * 4.0;
      const [bx, by] = lanePt(t, side * setback);
      const big = rng() < 0.25;
      // Door faces the lane: heading +π for side>0, heading for side<0.
      const houseYaw = side > 0 ? heading + Math.PI : heading;
      const bldW = big ? 8 + rng() * 2 : 4.5 + rng() * 3.0;
      const bldD = big ? 10 + rng() * 3 : 5 + rng() * 4;
      put(createBuilding(seed + i, { w: bldW, d: bldD,
        wallH: big ? 3.5 : 2.8 + rng() * 0.6,
        roofH: big ? 2.0 : 1.4 + rng() * 0.6,
      }), bx, by, houseYaw, 1, 'pad');

      // Yard fence: front gate posts along the lane side, side fence closing
      // the yard so each property reads as an enclosed plot.
      const fenceBase = side * (setback - bldD / 2 - 0.4);
      const [ffx, ffy] = lanePt(t, fenceBase);
      // Front fence (parallel to lane).
      putFence(seed + 30 + i, { length: bldW + 2 + rng() * 3, height: 1.1 },
        ffx - c * (bldW / 2 + 1), ffy - s * (bldW / 2 + 1), heading);
      // One side fence (perpendicular to lane).
      const sideLen = setback * 0.7 + rng() * 3;
      const [sfx, sfy] = lanePt(t - 0.5 * (bldW / laneL + 0.04), side * (setback - bldD / 2));
      putFence(seed + 60 + i, { length: sideLen, height: 1.1 }, sfx, sfy,
        heading + Math.PI / 2 * Math.sign(side));

      // Trees behind the building (away from the lane).
      const treeCnt = 2 + Math.floor(rng() * 2);
      for (let k = 0; k < treeCnt; k++) {
        const [tx2, ty2] = lanePt(t + range(rng, -0.14, 0.14), side * (setback + bldD / 2 + 3 + rng() * 5));
        put(createTree(seed * 7 + i * 3 + k), tx2, ty2, rng() * 6, 0.8 + rng() * 0.5);
      }
    }

    // Parked cars along the lane shoulder (1-2 cars).
    const carCnt = 1 + (rng() < 0.5 ? 1 : 0);
    for (let ci = 0; ci < carCnt; ci++) {
      const [cx2, cy2] = lanePt(range(rng, -0.3, 0.3), (ci % 2 === 0 ? 1 : -1) * 2.8);
      put(createCar(seed + 3 + ci), cx2, cy2, heading + range(rng, -0.2, 0.2), 1, 'tilt');
    }

    // Optional bale cluster for a farm flavour.
    if (rng() < 0.45) {
      const [bx2, by2] = lanePt(0.35, -(positions[0] > 0 ? 1 : -1) * (8 + rng() * 4));
      putBales(seed + 8, { count: 3 + Math.floor(rng() * 3) }, bx2, by2, heading + rng());
    }

    // Optional water tower.
    if (rng() < 0.4) {
      const twSide = rng() < 0.5 ? 1 : -1;
      const [wx, wy] = lanePt(0.45, twSide * (10 + rng() * 4));
      put(createWaterTower(seed + 4, { height: 10 + rng() * 5, tankR: 2 + rng() }), wx, wy, 0, 1, 'pad');
    }

    putGrass(seed + 6, { count: 480, radius: 22 }, hx, hy);
    return [hx, hy];
  }
  function range(rng, lo, hi) { return lo + rng() * (hi - lo); }

  // Forest patch: dense golden-ratio tree scatter + rocks.
  function forest(seed, x, y, r, n) {
    for (let i = 0; i < n; i++) {
      const u = (i * 0.6180339) % 1;
      const a = i * 2.39996; // golden angle
      const rr = Math.sqrt(u) * r;
      const tx = x + Math.cos(a) * rr, ty = y + Math.sin(a) * rr;
      if (groundH(tx, ty) < waterLevel + 0.2) continue; // no trees in lakes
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

    // Build a flat ground height for all stacked containers (use the depot
    // centre, not each slot, so the stack heights are consistent).
    const baseZ = groundH(x, y);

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

    // One container dropped at the yard entrance at a slight angle (just
    // arrived / waiting to be sorted).
    const entrance = slot(rows - 0.3, cols - 0.5);
    put(createContainer(seed + 50), entrance[0], entrance[1], yaw + range(rng, 0.22, 0.42), 1, 'tilt');

    // Perimeter chain-link fence: four runs around the yard.
    const halfFx = (cols * colSpacing) / 2 + 2.0;
    const halfFy = (rows * rowSpacing) / 2 + 3.5;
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

    // Crane mast: two tall poles with a horizontal beam, no physics needed
    // beyond the capsule colliders — it's the visual landmark.
    const mastX = x + c * halfFx * 0.5 - s * (-halfFy * 0.6);
    const mastY = y + s * halfFx * 0.5 + c * (-halfFy * 0.6);
    const mastZ = groundH(mastX, mastY);
    const mastH = 14;
    const beamLen = 10;
    const mastMat = new THREE.MeshLambertMaterial({ color: 0xe8c830 }); // safety yellow
    // Two mast legs.
    for (const offset of [-1.0, 1.0]) {
      const mx = mastX + c * offset, mz = mastY + s * offset;
      const mast = new THREE.Mesh(new THREE.CylinderGeometry(0.12, 0.16, mastH, 8), mastMat);
      mast.position.set(mx, mastZ + mastH / 2, -mz);
      mast.castShadow = true;
      root.add(mast);
      colliders.push({ type: 'capsule', a: [mx, mz, mastZ], b: [mx, mz, mastZ + mastH], radius: 0.14 });
    }
    // Horizontal beam at the top.
    const beam = new THREE.Mesh(new THREE.BoxGeometry(beamLen, 0.22, 0.22), mastMat);
    beam.position.set(mastX, mastZ + mastH + 0.1, -mastY);
    beam.rotation.y = yaw;
    beam.castShadow = true;
    root.add(beam);
    // Hanging hook cable.
    const hkX = mastX, hkY = mastY;
    const cableMat = new THREE.MeshLambertMaterial({ color: 0x555555 });
    const cable = new THREE.Mesh(new THREE.CylinderGeometry(0.04, 0.04, 5, 6), cableMat);
    cable.position.set(hkX, mastZ + mastH - 2.5, -hkY);
    root.add(cable);
  }

  // ==== the map ==============================================================

  // --- main settlement around (0, 40): a yard ringed by buildings ----------
  const S = flatSpot(0, 40, 10);
  put(createBuilding(7), S[0] - 12, S[1] + 8, Math.PI / 2, 1, 'pad');
  put(createBuilding(12, { w: 5, d: 6 }), S[0] + 12, S[1] + 10, -Math.PI / 2, 1, 'pad');
  put(createBuilding(15, { w: 8, d: 10, wallH: 3.5 }), S[0], S[1] + 18, Math.PI, 1, 'pad');
  put(createContainer(3), S[0] + 14, S[1] - 4, 0.1, 1, 'tilt');
  put(createContainer(4), S[0] + 14, S[1] - 8.5, 0.1, 1, 'tilt');
  put(createWaterTower(9), S[0] - 16, S[1] + 20, 0, 1, 'pad');
  put(createCar(5), S[0] - 3, S[1] + 12, 0.2, 1, 'tilt');
  put(createCar(21), S[0] + 6, S[1] + 2, -1.4, 1, 'tilt');
  putFence(6, { length: 18 }, S[0] - 18, S[1] - 2, 0);
  putFence(16, { length: 14 }, S[0] - 18, S[1] - 2, Math.PI / 2);
  putFence(17, { length: 12 }, S[0] + 8, S[1] + 14, Math.PI / 2);
  for (let i = 0; i < 3; i++) put(createStreetlight(40 + i), S[0] - 6 + i * 7, S[1] - 3, Math.PI);
  for (let i = 0; i < 5; i++) {
    const u = (i * 0.618) % 1;
    put(createTree(100 + i), S[0] - 24 + u * 10, S[1] + 26 + u * 8, u * 6, 0.9 + u * 0.4);
  }
  putGrass(10, { count: 900, radius: 30 }, S[0], S[1]);

  // --- hamlets (lane heading roughly matches the serving road) -------------
  const A = hamlet(31, 95, -60, 0.8);          // east, across the river
  const B = hamlet(41, -80, -50, 0.4);         // south-west farmstead
  put(createPipeTunnel(45, { radius: 1.7, length: 9 }), B[0] - 16, B[1] - 8, 1.0);
  const H800 = hamlet(800, -120, 90, -0.1);
  const H820 = hamlet(820, -40, 140, 0.5);
  const H840 = hamlet(840, 30, -120, -0.3);
  const H860 = hamlet(860, 130, 80, 0.8);
  const H880 = hamlet(880, -150, -130, 0.2);
  const H920 = hamlet(920, 145, -105, -0.5);
  const H3000 = hamlet(3000, -170, 30, 0.4);
  const H3020 = hamlet(3020, -90, 170, -0.6);
  const H3040 = hamlet(3040, 40, 170, 0.2);
  const H3060 = hamlet(3060, 170, 150, 0.9);
  const H3080 = hamlet(3080, 170, 20, -0.4);
  const H3100 = hamlet(3100, 100, -160, 0.6);
  const H3120 = hamlet(3120, -10, -170, -0.2);
  const H3140 = hamlet(3140, -170, -60, 0.3);

  // --- road network: connected polylines, bridges appear at river crossings -
  road([[S[0], S[1] - 4], [30, 10], [60, -10], A]);                       // main east road
  road([[S[0] - 4, S[1] - 6], [-40, -10], B]);                            // south-west road
  road([[S[0] - 4, S[1] + 6], [-40, 100], H800]);                         // to NW hamlet
  road([[-40, 100], H820]);                                               // spur north
  road([[S[0], S[1] - 4], [24, -60], H840]);                              // south road
  road([A, [120, 40], [130, 72]]);                                        // east riverside road
  road([B, [-140, -120], H880]);                                          // far SW
  road([[24, -60], [70, -90], [130, -100], H920]);                        // long south crossing
  road([H800, [-90, 162], H3020, [-40, 168], [36, 168], H3040, [130, 150], H3060]); // north ring
  road([[130, 72], [164, 24], H3080]);                                    // east spur
  road([H840, [-6, -164], H3120, [-90, -150], H880]);                     // south ring
  road([H880, [-164, -64], H3140, [-166, 24], H3000]);                    // west ring
  road([[130, -100], H3100]);                                             // SE spur
  road([[36, 168], [82, 114], [130, 80]]);                                // north river crossing

  // Power lines follow the main east road and the south road.
  powerRun([[8, 32], [26, 14], [44, 0], [62, -8]]);
  powerRun([[6, 20], [12, -20], [18, -55], [24, -85]]);
  powerRun([[-36, 160], [0, 164], [34, 164], [64, 140], [78, 116]]);

  // --- race furniture --------------------------------------------------------
  put(createSquareGate(8), 30, 10, 0.6);
  for (let i = 0; i < 4; i++) put(createFlagPylon(50 + i), 8 + i * 12, 26 - i * 6);
  for (let i = 0; i < 6; i++) put(createFlagPylon(1900 + i), 14 + i * 2, -64 - i * 8);
  put(createSquareGate(1950, { inner: 3 }), 50, -85, Math.PI / 2);
  const gateSpots = [[-40, 100, 1.2], [24, -60, 0.2], [120, 40, -0.8], [-6, -164, 0], [-90, 162, 2.0], [82, 114, 1.57]];
  gateSpots.forEach(([gx, gy, gyaw], i) => put(createSquareGate(4700 + i, { inner: 2.8 }), gx, gy, gyaw));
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
  for (let i = 0; i < 4; i++) {
    putBales(1600 + i, { count: 5 }, -20 + i * 18, -30 - i * 6, 0.2 * i);
  }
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
  depot(5000, -150, -150, 0.0, 3);
  put(createWaterTower(5020, { height: 16, tankR: 3.2 }), -138, -156, 0, 1, 'pad');
  put(createPipeTunnel(4410, { radius: 1.5, length: 8 }), 68, 94, 1.2);

  // Streetlights along the main east road.
  for (let i = 0; i < 5; i++) put(createStreetlight(2100 + i), 10 + i * 12, 14 - i * 5, Math.PI / 2);

  // Rock fields in the hills (map corners).
  for (let i = 0; i < 6; i++) {
    const u = (i * 0.618) % 1;
    putRocks(4600 + i, { count: 4, maxR: 1.4 }, -180 + u * 40, -160 + i * 12);
    putRocks(4650 + i, { count: 3, maxR: 1.2 }, 160 + u * 30, 160 - i * 14);
  }

  // Cars parked along the ring road.
  const carSpots = [[-40, 130, 1.6], [60, 166, 0.1], [148, 100, -0.9], [12, -140, 0.4], [-120, -100, 2.2], [90, -40, 1.0]];
  carSpots.forEach(([cx, cy, cyaw], i) => put(createCar(4900 + i), cx, cy, cyaw, 1, 'tilt'));

  // Grass everywhere there's a hamlet-less gap (cheap: instanced, no colliders).
  for (let i = 0; i < 6; i++) {
    const u = (i * 0.618) % 1;
    putGrass(5100 + i, { count: 600, radius: 28 }, -140 + u * 280, -120 + i * 48);
  }

  // ==== inland lake (phase 1: one mountain lake) ================================
  // A real terrain basin at physics (-96, -108) dips to ~0.08 m, surrounded by
  // ground rising to 0.5–2 m on all sides.  The lake surface sits at 0.33 m —
  // 0.25 m above the basin floor — to give the mesh a clean geometric gap with
  // the terrain and avoid z-fighting.  The visual disk is slightly larger than
  // the physics LakeRegion radius (14 m) so the water laps the shore naturally.
  // Splash / crash detection is handled by the Rust LakeRegion — no colliders
  // are added here.  The lake mesh is NOT merged into the static bucket because
  // its transparent material must render after the opaque terrain.
  // Data-driven so adding a lake is a single array entry. Each lake's visual
  // mesh radius is 2 m wider than its Rust LakeRegion physics disk for a natural
  // shoreline. These meshes are collected separately (not merged into the static
  // bucket): their transparent material must render after the opaque terrain, so
  // the scene assembler attaches them after mergeStaticMeshes.
  // Physics (cx, cy, surfaceZ) -> three (cx, surfaceZ, -cy).
  const LAKE_DEFS = [
    { cx: -96, cy: -108, surfaceZ: 0.33, radius: 16 }, // SW coastal — physics disk 14 m
    { cx: 30,  cy: 120,  surfaceZ: 0.61, radius: 14 }, // north-interior basin — disk 12 m
    { cx: 150, cy: 104,  surfaceZ: 2.86, radius: 12 }, // east highland lake — disk 10 m
  ];
  const inlandLakes = LAKE_DEFS.map(({ cx, cy, surfaceZ, radius }) => {
    const surface = createLakeSurface({ cx, cy, surfaceZ, radius, segments: 64 });
    surface.group.position.set(cx, surfaceZ, -cy);
    return surface;
  });

  return {
    group: mergeStaticMeshes(root),
    colliders,
    inlandLakes,
    // River geometry for physics registration (WASM add_river_segments) and
    // minimap display. riverSegments is an array of OBB descriptors matching
    // RiverSegment in rust/src/world.rs.
    riverSegments,
    // Waterfall points for minimap display: [{x, y, dropM}].
    waterfalls,
    debug: { river: river ? { pts: river.pts, zs: river.zs } : null, bridges: bridgesPlaced },
  };
}
