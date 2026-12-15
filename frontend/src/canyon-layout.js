import * as THREE from 'three';
import {
  createTree, createRocks, createRockStrata, createFlagPylon,
  createDiveTube, createBridge, createAntennaTower, createWaterTower,
  createExcavator, createCar, placeColliders,
} from './world-assets.js';
import {
  createConcreteColumn, createDebrisPile,
} from './assets/bando.js';
import { mergeStaticMeshes } from './world-merge.js';

import { makeGroundHSampler } from './world-layout-math.js';
import { canyonObjects } from './canyon-objects.js';

const generators = {
  tree: createTree, flag_pylon: createFlagPylon, rocks: createRocks, rock_strata: createRockStrata,
  dive_tube: createDiveTube, concrete_column: createConcreteColumn, debris_pile: createDebrisPile,
  bridge: createBridge, antenna_tower: createAntennaTower, water_tower: createWaterTower,
  excavator: createExcavator, car: createCar,
};

export function buildCanyonLayout(terrain = null) {
  const ground = terrain ? makeGroundHSampler(terrain) : () => 0;
  const root = new THREE.Group();
  const colliders = [];
  for (const { generator, seed, params, x, y, z, yaw, scale } of canyonObjects(terrain)) {
    const groundAt = (dx, dy) => ground(x + dx, y + dy) - z;
    const asset = generators[generator](seed, { ...params, groundAt });
    asset.group.position.set(x, z, -y);
    asset.group.rotation.y = yaw;
    asset.group.scale.setScalar(scale);
    root.add(asset.group);
    colliders.push(...placeColliders(asset.colliders, [x, y, z], yaw, scale));
  }
  return {
    group: mergeStaticMeshes(root, { cellSize: 80 }),
    colliders,
    debug: { colliderCount: colliders.length },
  };
}
