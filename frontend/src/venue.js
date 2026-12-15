// Alternate venues replace the island BEFORE installing scenery, gates or drones.
// Terrain heightfield generation runs in compiled Rust/WASM (rust/src/terrain_gen.rs).
import { canyon_axis_wasm, venue_terrain_wasm } from '@wasm/fpv_physics.js';
import { isWasmReady } from './wasm-bridge.js';

export function sceneFromQuery(query) {
  const name = new URLSearchParams(query).get('scene');
  return ['canyon', 'bando', 'alder'].includes(name) ? name : 'island';
}

export function canyonAxis(y) {
  if (isWasmReady()) return canyon_axis_wasm(y);
  return 11 * Math.sin(y / 19) + 3 * Math.sin(y / 8);
}

export function venueTerrain(scene, size = scene === 'canyon' ? 300 : 400) {
  return venue_terrain_wasm(scene, size);
}
