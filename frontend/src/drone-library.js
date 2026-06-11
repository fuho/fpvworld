// Real-drone DroneConfig JSONs shipped with the app (frontend/drones/*.json),
// bundled eagerly at build time. Distinct from the wasm presets: presets are
// baked into the Rust module, these spawn through add_drone_from_json.

const modules = import.meta.glob('../drones/*.json', { eager: true, import: 'default' });

const library = new Map();
for (const [path, config] of Object.entries(modules)) {
  const key = path.split('/').pop().replace(/\.json$/, '');
  library.set(key, config);
}

/// Library keys (filenames without .json), sorted for a stable button order.
export function listJsonDrones() {
  return Array.from(library.keys()).sort();
}

/// Display name shown in the manager (the config's name field).
export function getJsonDroneName(key) {
  return library.get(key)?.name || key;
}

/// The parsed DroneConfig object for a key, or undefined.
export function getJsonDrone(key) {
  return library.get(key);
}
