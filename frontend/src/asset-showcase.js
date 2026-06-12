import * as THREE from 'three';
import {
  createTree, createBuilding, createPowerPole, createWireSpan, createFence,
  createRocks, createContainer, createCar, createSquareGate, createGrassField,
  createWaterTower, createBridge, createPipeTunnel, createStreetlight,
  createHayBales, createFlagPylon, placeColliders,
} from './world-assets.js';

// Dev showcase: lays every asset out along a flight line so the library can
// be eyeballed (and flown through) in one pass. Returns the colliders in
// physics-frame world coordinates so the caller can feed them to the sim.
//
// Usage from main/renderer setup:
//   import { buildAssetShowcase } from './asset-showcase.js';
//   const { group, colliders } = buildAssetShowcase();
//   renderer.scene.add(group);
export function buildAssetShowcase({ origin = [0, 30, 0] } = {}) {
  const root = new THREE.Group();
  const allColliders = [];

  // Place an asset at physics-frame (px, py) on the ground, yaw radians.
  function put(asset, px, py, yaw = 0, scale = 1) {
    asset.group.position.set(px, 0, -py); // phys (x, y, 0) -> three (x, 0, -y)
    asset.group.rotation.y = yaw;
    asset.group.scale.setScalar(scale);
    root.add(asset.group);
    allColliders.push(...placeColliders(asset.colliders, [px, py, 0], yaw, scale));
    return asset;
  }

  const [ox, oy] = origin;
  // A small grove with seed variety.
  for (let i = 0; i < 6; i++) {
    put(createTree(100 + i), ox - 18 + i * 7, oy + 22, i * 1.1, 0.8 + (i % 3) * 0.25);
  }
  put(createBuilding(7), ox, oy, 0);
  put(createRocks(11), ox - 14, oy + 6);
  put(createContainer(3), ox + 12, oy + 4, 0.4);
  put(createContainer(4), ox + 12, oy + 9, -0.2);
  put(createCar(5), ox - 8, oy - 6, 0.9);
  put(createFence(6, { length: 16 }), ox - 20, oy - 10, 0.15);
  put(createSquareGate(8), ox + 4, oy - 12, 0);
  put(createWaterTower(9), ox + 24, oy + 18);
  put(createGrassField(10, { count: 1200, radius: 35 }), ox, oy);

  // Power line run: three poles with sagging wire spans between anchors.
  const poles = [];
  for (let i = 0; i < 3; i++) {
    poles.push(put(createPowerPole(20 + i), ox - 24 + i * 18, oy + 12, 0));
  }
  for (let i = 0; i < poles.length - 1; i++) {
    const a = poles[i], b = poles[i + 1];
    for (let w = 0; w < a.wireAnchors.length; w++) {
      const pa = a.group.localToWorld(new THREE.Vector3(...a.wireAnchors[w]));
      const pb = b.group.localToWorld(new THREE.Vector3(...b.wireAnchors[w]));
      const span = createWireSpan([pa.x, pa.y, pa.z], [pb.x, pb.y, pb.z]);
      root.add(span.group);
      // Wire colliders are already world-space (built from world points).
      allColliders.push(...span.colliders);
    }
  }

  // --- second wave: freestyle line ------------------------------------------
  // Bridge with a hay-bale slalom running underneath it.
  put(createBridge(30), ox + 30, oy - 8, 0.3);
  put(createHayBales(31, { count: 4 }), ox + 24, oy - 10, 0.3);
  // Pipe tunnel lined up after the bridge for a dive-through combo.
  put(createPipeTunnel(32, { radius: 1.8, length: 10 }), ox + 42, oy - 14, 0.3);
  // Streetlight row along the "road" between car and bridge.
  for (let i = 0; i < 4; i++) {
    put(createStreetlight(40 + i), ox - 4 + i * 9, oy - 16, Math.PI / 2);
  }
  // Flag pylon slalom weaving toward the square gate.
  for (let i = 0; i < 5; i++) {
    put(createFlagPylon(50 + i), ox - 2 + i * 4, oy - 12 + (i % 2 === 0 ? 2 : -2));
  }
  // Denser back forest behind the grove (deterministic golden-ratio scatter).
  for (let i = 0; i < 14; i++) {
    const u = (i * 0.618) % 1;
    const v = (i * 0.382 + 0.21) % 1;
    put(createTree(300 + i), ox - 30 + u * 60, oy + 28 + v * 14, u * 6, 0.7 + v * 0.6);
  }
  // Container canyon: two on the ground, one stacked on top as a bridge.
  put(createContainer(60), ox + 16, oy + 14, 0);
  put(createContainer(61), ox + 20.5, oy + 14, 0);
  const stacked = createContainer(62);
  stacked.group.position.set(ox + 18.2, 2.59, -(oy + 14));
  root.add(stacked.group);
  allColliders.push(...placeColliders(stacked.colliders, [ox + 18.2, oy + 14, 2.59], 0, 1));

  return { group: root, colliders: allColliders };
}
