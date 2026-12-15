// Factory drone presets compiled directly inside the hardened Rust/WASM binary
// (rust/src/presets/library.rs). No raw calibrated preset JSON is bundled in JS.
import {
  list_library_presets,
  get_library_preset_name,
  get_library_preset_json,
} from '@wasm/fpv_physics.js';

const configCache = new Map();

/// Library keys (filenames without .json), sorted for a stable button order.
export function listJsonDrones() {
  return Array.from(list_library_presets()).sort();
}

/// Display name shown in the manager (the config's name field).
export function getJsonDroneName(key) {
  return get_library_preset_name(key) || key;
}

/// Parsed DroneConfig object for a key, or undefined.
export function getJsonDrone(key) {
  if (typeof key !== 'string' || !key) return undefined;
  let cached = configCache.get(key);
  if (!cached) {
    const raw = get_library_preset_json(key);
    if (!raw) return undefined;
    cached = JSON.parse(raw);
    configCache.set(key, cached);
  }
  return structuredClone(cached);
}
