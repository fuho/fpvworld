// Applied plans and editor previews use identical meshes and collider coordinates.
import * as THREE from 'three';
import { createRoadBuilder } from './road-builder.js';
import { createBuilding, createTree, createCar, createStreetlight, createTractor, createHayBales, createContainer, placeColliders } from './world-assets.js';
import { drapeOffset, LANE_MAT, PLINTH_MAT } from './world-materials.js';
import { mergeStaticMeshes } from './world-merge.js';

import { resamplePolyline } from './road-network.js';

const PATH_MAT = drapeOffset(new THREE.MeshLambertMaterial({ color: 0x948471 }));
const SOIL_MAT = drapeOffset(new THREE.MeshLambertMaterial({ color: 0x725137 }));
const CROP_MAT = drapeOffset(new THREE.MeshLambertMaterial({ color: 0x818f39 }));
const STUBBLE_MAT = drapeOffset(new THREE.MeshLambertMaterial({ color: 0xb89d4d }));
const kinds = new Set(['car', 'lamp', 'house', 'barn', 'tractor', 'tree', 'bales', 'container']);
const finite = n => Number.isFinite(n) && Math.abs(n) < 10000;
const xy = p => Array.isArray(p) && p.length === 2 && p.every(finite);
const path = pts => Array.isArray(pts) && pts.length >= 2 && pts.every(xy);
const crossing = b => b && xy(b.entry) && xy(b.exit) && b.span >= 3 && b.span <= 38 &&
  b.deckH >= 1 && b.deckH < 12 && [b.cx, b.cy, b.span, b.yaw, b.zBase, b.deckH, b.deckTop].every(finite);

// Imported JSON is data only. Reject bad coordinates and malformed runs before
// geometry creation (especially loops that sample by distance).
export function validInfrastructure(p) {
  return p?.version === 1 && Array.isArray(p.hubs) && p.hubs.every(h => xy(h?.point)) &&
    Array.isArray(p.sites) && p.sites.every(s => kinds.has(s?.kind) &&
      [s.x, s.y, s.z, s.yaw, s.r].every(finite) && s.r > 0 && s.r < 10 && Number.isInteger(s.seed) &&
      (s.access == null || (finite(s.access) && s.access > 0 && s.access <= 20))) &&
    (p.fields == null || (Array.isArray(p.fields) && p.fields.every(f => path(f?.row) &&
      f.row.length === 2 && Math.hypot(f.row[0][0] - f.row[1][0], f.row[0][1] - f.row[1][1]) < 125))) &&
    Array.isArray(p.power) && p.power.every(path) &&
    Array.isArray(p.roads) && p.roads.every(r => (r?.width === 4 || r?.width === 3.5) &&
      Array.isArray(r.bridges) && r.bridges.every(crossing) &&
      Array.isArray(r.dryRuns) && r.dryRuns.length === r.bridges.length + 1 && r.dryRuns.every(path));
}

export function buildInfrastructure(plan, groundH) {
  if (!validInfrastructure(plan)) throw new Error('Invalid infrastructure plan');
  const root = new THREE.Group();
  const colliders = [], roadSamples = [];
  const builder = createRoadBuilder({ root, colliders, groundH, roadSamples });
  const junctions = plan.hubs.map(hub => hub.point);
  for (const road of plan.roads) {
    if (road.lane) builder.ribbonAlong(road.dryRuns[0], road.width, LANE_MAT, 0.045);
    else builder.drawRoad(road, junctions);
  }
  const fieldPostMat = new THREE.MeshLambertMaterial({ color: 0x6f553c });
  const fieldRailMat = new THREE.MeshLambertMaterial({ color: 0xd9d2c3 });
  for (const [fi, { row, stubble }] of (plan.fields ?? []).entries()) {
    const pts = resamplePolyline(row, 1.4);
    builder.ribbonAlong(pts, 1.65, SOIL_MAT, 0.04);
    builder.ribbonAlong(pts, stubble ? 1.32 : 1.02, stubble ? STUBBLE_MAT : CROP_MAT, 0.06);
    for (const [px, py] of pts) roadSamples.push({ px, py, clearance: 1.6 });
    // Place low headland boundary posts on every third row end so cultivated
    // field margins read cleanly as geometric turn references from FPV.
    if (fi % 3 === 0) {
      for (const [ex, ey] of [row[0], row[1]]) {
        const ez = groundH(ex, ey);
        const post = new THREE.Mesh(new THREE.CylinderGeometry(0.06, 0.075, 0.85, 6), fieldPostMat);
        post.position.set(ex, ez + 0.36, -ey);
        post.castShadow = true;
        root.add(post);
        const cap = new THREE.Mesh(new THREE.CylinderGeometry(0.068, 0.068, 0.12, 6), fieldRailMat);
        cap.position.set(ex, ez + 0.72, -ey);
        root.add(cap);
      }
    }
  }
  for (const poles of plan.power) builder.powerRun(poles);

  for (const { kind, x, y, yaw, seed, r, access } of plan.sites) {
    const c = Math.cos(yaw), s = Math.sin(yaw);
    let z = groundH(x, y);
    const groundAt = (a, b) => groundH(x + a * c - b * s, y + a * s + b * c) - z;
    let asset;
    if (kind === 'car') asset = createCar(seed);
    if (kind === 'lamp') asset = createStreetlight(seed);
    if (access) {
      const width = kind === 'house' ? 1.35 : 3;
      const path = resamplePolyline([[x - s * 2.8, y + c * 2.8],
        [x - s * (access - 1.7), y + c * (access - 1.7)]], 1);
      builder.ribbonAlong(path, width, PATH_MAT, 0.055);
      for (const [px, py] of path) roadSamples.push({ px, py, clearance: (width / 2 + 0.5) ** 2 });
    }
    if (kind === 'tree') asset = createTree(seed);
    if (kind === 'tractor') asset = createTractor(seed);
    if (kind === 'bales') asset = createHayBales(seed, { count: 4, groundAt });
    if (kind === 'container') asset = createContainer(seed);
    if (kind === 'house' || kind === 'barn') {
      const barn = kind === 'barn';
      const w = barn ? 7.2 : 4.8 + (seed % 13) * 0.1;
      const d = barn ? 8.8 : 6 + (seed % 11) * 0.13;
      z += Math.max(0, ...[-1, 1].flatMap(a => [-1, 1].map(b => groundAt(a*w/2, b*d/2))));
      const drop = dir => Math.max(0, -groundAt(0, dir * (d / 2 + 0.6)));
      asset = createBuilding(seed, {
        w, d, wallH: barn ? 3.7 : 2.8 + (seed % 5) * 0.17, roofH: barn ? 2 : 1.65,
        backDoor: barn, stoopDrop: drop(1), backStoopDrop: drop(-1),
      });
      const depth = 0.18 - Math.min(0, ...[-1, 1].flatMap(a => [-1, 1].map(b => groundAt(a*w/2, b*d/2))));
      const plinth = new THREE.Mesh(new THREE.BoxGeometry(w, depth, d), PLINTH_MAT);
      plinth.position.y = -depth / 2;
      asset.group.add(plinth);
      asset.colliders.push({ type: 'box', center: [0, 0, -depth / 2], half: [w/2, d/2, depth/2], yaw: 0 });
    }
    asset.group.position.set(x, z, -y);
    asset.group.rotation.y = yaw;
    root.add(asset.group);
    colliders.push(...placeColliders(asset.colliders, [x, y, z], yaw, 1));
    roadSamples.push({ px: x, py: y, clearance: r * r });
  }

  const group = mergeStaticMeshes(root, { cellSize: 64 });
  group.name = 'Generated infrastructure';
  group.userData.localColliders = colliders;
  // Grass tests run per blade cluster. Only check samples in the same cell.
  const cells = new Map();
  const cell = v => Math.floor(v / 12);
  for (const sample of roadSamples) {
    const { px, py, clearance } = sample;
    const radius = Math.sqrt(clearance);
    for (let i = cell(px - radius); i <= cell(px + radius); i++) {
      for (let j = cell(py - radius); j <= cell(py + radius); j++) {
        const key = i * 65536 + j;
        if (!cells.has(key)) cells.set(key, []);
        cells.get(key).push(sample);
      }
    }
  }
  function acceptGrass(x, y) {
    const nearby = cells.get(cell(x) * 65536 + cell(y));
    return !nearby?.some(({ px, py, clearance }) => (px - x) ** 2 + (py - y) ** 2 < clearance);
  }
  return { group, colliders, acceptGrass };
}
