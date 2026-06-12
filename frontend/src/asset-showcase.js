import * as THREE from 'three';
import {
  createTree, createBuilding, createPowerPole, createWireSpan, createFence,
  createRocks, createContainer, createCar, createSquareGate, createGrassField,
  createWaterTower, placeColliders,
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

  return { group: root, colliders: allColliders };
}
