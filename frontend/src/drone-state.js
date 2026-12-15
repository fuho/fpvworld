// Active-drone selection, spawn/remove plumbing, and the droneConfigs cache.
// Extracted from main.js so the game loop and the flight-action handlers can
// share one source of truth for which drone is active, whether it's armed,
// and what each drone's canonical config is.
//
// State keyed by droneId (sparse once drones can be removed). Slot order for
// the number row and the manager list comes from sortedDroneIds(): wasm
// list_drones() is HashMap-ordered and reshuffles after add/remove, so we
// sort ascending for a stable index. That sort allocates and runs ~6x/frame,
// so the result is cached and invalidated on every membership change.

import { resetKeyboardFlight } from './input.js';
import { refreshTuningPanel } from './tuning-panel.js';
import { refreshConfiguratorPanel } from './configurator-panel.js';
import { refreshDroneManagerPanel, MAX_DRONES } from './drone-manager-panel.js';
import { resetTelemetryChart } from './telemetry-chart.js';
import { getJsonDrone } from './drone-library.js';
import { getDramaticRatesOverride } from './feel-overrides.js';

let sim = null;
let renderer = null;
let activeDroneId = 0;
let controllerId = 0;
let armed = false;
// Keyed by droneId; names live on the configs.
const droneConfigs = new Map();
// The config each drone spawned with, frozen at registration: the "factory"
// state the configurator's per-row R and Reset All buttons return to.
const baselineConfigs = new Map();
// Set true after a crash so the UI flash fires once per crash, reset on
// (re)selection. Tracked here because selectDrone re-arms it.
let wasCrashed = false;

// Cached ascending list_drones() result; null = needs recompute.
let sortedIdsCache = null;
let onSelect = null;

export function initDroneState(simInstance, rendererInstance, afterSelect = null) {
  onSelect = afterSelect;
  sim = simInstance;
  renderer = rendererInstance;
}

export function getSimRef() { return sim; }
export function getActiveDroneId() { return activeDroneId; }
export function getControllerId() { return controllerId; }
export function setControllerId(id) { controllerId = id; }
export function isArmed() { return armed; }
export function setArmed(v) {
  armed = v;
  if (!v) resetKeyboardFlight();
}
export function getDroneConfig(id) { return droneConfigs.get(id); }
// Deep copy so panel edits can never mutate the stored baseline.
export function getBaselineConfig(id) {
  const cfg = baselineConfigs.get(id);
  return cfg ? structuredClone(cfg) : undefined;
}
export function getWasCrashed() { return wasCrashed; }
export function setWasCrashed(v) { wasCrashed = v; }

function invalidateSortedIds() {
  sortedIdsCache = null;
}

// Slot order for the number row and the manager list. Cached because it
// allocates+sorts and is called several times per frame.
export function sortedDroneIds() {
  if (sortedIdsCache === null) {
    sortedIdsCache = Array.from(sim.list_drones()).sort((a, b) => a - b);
  }
  return sortedIdsCache;
}

// Spread drones out at spawn so they don't overlap at the origin: one row
// across the 8 m launch slab fits all 9 number-row slots. Keyed on droneId,
// which stays distinct even after removals leave ids sparse (later ids reuse
// slab positions via the modulo).
export function spawnX(droneId) {
  return -3.5 + (droneId % 9) * 0.875;
}

// Drones spawn resting on the concrete launch slab, not at z = 0 (which is
// now inside it). Cached: the pad never changes after world creation.
let padTop = null;
export function spawnZ() {
  if (padTop === null) padTop = sim.get_launch_pad().top_m;
  return padTop;
}

// Shared apply path for the tuning and configurator panels. Rebuilds the
// drone mesh: physical edits (wheelbase, props) change the visuals too.
export function applyActiveConfig(cfg) {
  // owner-gated feel experiment: dramaticRates flag (default OFF, behavior-neutral).
  // When on, overrides per-axis rc_rate/rc_expo/super_rate before the wasm round-trip.
  const drama = getDramaticRatesOverride();
  if (drama && cfg.fc && cfg.fc.rates) {
    for (const axis of ['roll', 'pitch', 'yaw']) {
      if (cfg.fc.rates[axis]) {
        cfg.fc.rates[axis].rc_rate    = drama.rc_rate;
        cfg.fc.rates[axis].rc_expo    = drama.rc_expo;
        cfg.fc.rates[axis].super_rate = drama.super_rate;
      }
    }
  }
  sim.set_drone_config(activeDroneId, JSON.stringify(cfg));
  const fresh = sim.get_drone_config(activeDroneId);
  droneConfigs.set(activeDroneId, fresh);
  renderer.removeDrone(activeDroneId);
  renderer.addDrone(activeDroneId, fresh);
  refreshDroneManagerPanel(); // the name shown in the list may have changed
}

// Shared selection routine for the number-row keys and the manager panel.
export function selectDrone(droneId) {
  sim.disarm_drone(activeDroneId); // leave the previous drone disarmed
  activeDroneId = droneId;
  setArmed(false);
  sim.disarm_drone(activeDroneId);
  // Steer the controller at the newly selected drone.
  sim.bind_controller(controllerId, activeDroneId);
  refreshTuningPanel();
  refreshConfiguratorPanel();
  refreshDroneManagerPanel();
  resetTelemetryChart();
  wasCrashed = false; // re-arm the crash flash for the new drone
  onSelect?.(droneId);
}

// Shared bookkeeping once the sim has accepted a new drone: cache its
// canonical config, build the mesh, and park it on its spawn slot.
function registerNewDrone(droneId) {
  invalidateSortedIds(); // list_drones() membership changed
  const config = sim.get_drone_config(droneId);
  droneConfigs.set(droneId, config);
  baselineConfigs.set(droneId, structuredClone(config));
  renderer.addDrone(droneId, config);
  sim.set_drone_position(droneId, spawnX(droneId), 0, spawnZ());
  refreshDroneManagerPanel();
  return droneId;
}

// Add a drone (disarmed) from a bundled frontend/drones/*.json config
// (drone-library); returns its id, or null when the number row is full.
// Every drone — including the former wasm presets — spawns this way now.
export function addDroneFromLibrary(key) {
  if (sim.drone_count() >= MAX_DRONES) return null;
  const config = getJsonDrone(key);
  if (!config) return null;
  try {
    return registerNewDrone(sim.add_drone_from_json(JSON.stringify(config)));
  } catch (e) {
    console.error(`Failed to add drone from ${key}.json:`, e);
    return null;
  }
}

/**
 * Add a drone from a raw config object (e.g. produced by the Object Builder).
 * Returns the new droneId on success, or null on failure.
 *
 * @param {Object} config  validated drone JSON (see compile-to-drone.js schema)
 * @returns {number|null}
 */
export function addDroneFromJson(config) {
  if (sim.drone_count() >= MAX_DRONES) return null;
  try {
    return registerNewDrone(sim.add_drone_from_json(JSON.stringify(config)));
  } catch (e) {
    console.error('[drone-state] addDroneFromJson failed:', e);
    return null;
  }
}

export function removeDroneById(droneId) {
  const ids = sortedDroneIds();
  if (ids.length <= 1) return false; // never remove the last drone
  if (droneId === activeDroneId) {
    sim.disarm_drone(droneId);
    armed = false;
    selectDrone(ids.find((id) => id !== droneId)); // first remaining drone
  }
  sim.remove_drone(droneId);
  invalidateSortedIds(); // list_drones() membership changed
  renderer.removeDrone(droneId);
  droneConfigs.delete(droneId);
  baselineConfigs.delete(droneId);
  refreshDroneManagerPanel();
  return true;
}

// Callbacks handed to the drone manager panel. All sim/renderer/bookkeeping
// mutations route through here so the panel and the number-row keys share one
// code path.
export const droneManagerCtx = {
  listDroneIds: () => sortedDroneIds(),
  getActiveDroneId: () => activeDroneId,
  getDroneName: (id) => droneConfigs.get(id)?.name || `Drone ${id}`,
  selectDrone,
  addDroneFromLibrary,
  removeDrone: removeDroneById,
};
