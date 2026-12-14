/**
 * custom-world.js — Runtime builder for Map Editor custom worlds sent to race.
 *
 * Takes the `world` payload embedded by send-to-race.js ({ terrain, objects })
 * and instantiates every placed 3D asset with matching physics colliders via
 * placeColliders(), merging static meshes for single-batch rendering.
 */

import * as THREE from 'three';
import { validInfrastructure, buildInfrastructure } from './infrastructure-layout.js';
import { placeColliders } from './assets/_kit.js';
import { generatorFn } from './maps-editor/palette.js';
import { mergeStaticMeshes } from './world-merge.js';
import { gradeRoads } from './road-grade.js';
import { ZONE } from './maps-editor/map-doc.js';
import { makeGroundHSampler } from './world-layout-math.js';

// Older My Courses payloads contain the unmodified sculpt. Grade those
// once on load without rewriting saved data or grading modern exports twice.
export function raceTerrain({ terrain, infrastructure, surfaces, roadBed }) {
  if (roadBed || !validInfrastructure(infrastructure)) return terrain;
  return gradeRoads(terrain, infrastructure.roads, {
    protectedAt: (_x, _y, i) => {
      const row = terrain.rows - 1 - Math.floor(i / terrain.cols);
      return Number(surfaces?.[row * terrain.cols + i % terrain.cols]) === ZONE.WATER;
    },
  });
}

/**
 * Instantiate all placed non-gate objects from a Map Editor world payload.
 *
 * @param {{ objects?: Array<object>, terrain?: object }} worldPayload
 * @param {object|null} [terrain]  Optional terrain descriptor for draped assets
 * @returns {{ group: THREE.Group, colliders: Array<object>, placedCount: number }}
 */
export function buildCustomWorldLayout(worldPayload, terrain = null) {
  const root = new THREE.Group();
  const colliders = [];
  let placedCount = 0;

  const objects = Array.isArray(worldPayload?.objects) ? worldPayload.objects : [];
  terrain ??= worldPayload?.terrain;
  const ground = terrain ? makeGroundHSampler(terrain) : () => 0;

  for (const obj of objects) {
    if (!obj || typeof obj.generator !== 'string') continue;
    const fn = generatorFn(obj.generator);
    if (typeof fn !== 'function') continue;

    const x = Number.isFinite(obj.x) ? obj.x : 0;
    const y = Number.isFinite(obj.y) ? obj.y : 0;
    const z = Number.isFinite(obj.z) ? obj.z : ground(x, y);
    const yaw = Number.isFinite(obj.yaw) ? obj.yaw : 0;
    const scale = Number.isFinite(obj.scale) && obj.scale > 0 ? obj.scale : 1;
    const seed = Number.isFinite(obj.seed) ? obj.seed : 1;
    const params = (obj.params && typeof obj.params === 'object') ? obj.params : {};

    const c = Math.cos(yaw), s = Math.sin(yaw);
    const groundAt = (lx, ly) => ground(x + lx * c - ly * s, y + lx * s + ly * c) - z;

    let asset;
    try {
      asset = fn(seed, { ...params, groundAt });
    } catch {
      continue;
    }
    if (!asset?.group) continue;

    // Physics (x east, y north, z up) -> Three.js (x east, y up, z south = -y)
    asset.group.position.set(x, z, -y);
    asset.group.rotation.y = yaw;
    asset.group.scale.setScalar(scale);
    root.add(asset.group);

    if (Array.isArray(asset.colliders) && asset.colliders.length > 0) {
      colliders.push(...placeColliders(asset.colliders, [x, y, z], yaw, scale));
    }
    placedCount++;
  }

  const group = mergeStaticMeshes(root, { cellSize: 80 });
  let acceptGrass;
  if (validInfrastructure(worldPayload?.infrastructure)) {
    const generated = buildInfrastructure(worldPayload.infrastructure, ground);
    group.add(generated.group);
    colliders.push(...generated.colliders);
    placedCount += worldPayload.infrastructure.sites.length;
    acceptGrass = generated.acceptGrass;
  }
  if (terrain && typeof worldPayload?.surfaces === 'string' &&
      worldPayload.surfaces.length === terrain.cols * terrain.rows) {
    const mask = acceptGrass;
    acceptGrass = (x, y) => {
      const col = Math.round((x + terrain.width_m / 2) / terrain.spacing_m);
      const row = Math.round((terrain.height_m / 2 - y) / terrain.spacing_m);
      return worldPayload.surfaces[row * terrain.cols + col] === '0' && (!mask || mask(x, y));
    };
  }
  return {
    group, acceptGrass,
    colliders,
    placedCount,
  };
}
