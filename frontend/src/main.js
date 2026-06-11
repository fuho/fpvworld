import { initWasm, getSim } from './wasm-bridge.js';
import { initInput, readInput, consumeJustPressed, getControllerMapping, getActiveGamepad, sampleRcTimestamp, getRcUpdateHz, cycleKeyboardFlightMode, toggleKeyboardAirmode } from './input.js';
import { updateControllerPanel } from './controller-mapping.js';
import { Renderer } from './renderer.js';
import { updateUI } from './ui.js';
import { toggleTuningPanel, refreshTuningPanel } from './tuning-panel.js';
import { toggleConfiguratorPanel, refreshConfiguratorPanel } from './configurator-panel.js';
import { toggleDroneManagerPanel, refreshDroneManagerPanel, MAX_DRONES } from './drone-manager-panel.js';
import { initTelemetryChart, updateTelemetryChart, resetTelemetryChart } from './telemetry-chart.js';
import { enableMotorAudio, toggleMotorAudio, isMotorAudioEnabled, updateMotorAudio } from './motor-audio.js';
import { getJsonDrone } from './drone-library.js';

// Single source of truth for the FC/physics loop rate (1 kHz, matching a
// real FC's PID loop). Changing it is a deliberate project, not a tweak:
// the IMU delay is sample-based, gyro noise power is per-sample, preset
// tunes are test-pinned at 1 kHz, and the blackbox looptime header derives
// from the dt passed to step().
const PHYSICS_DT = 1.0 / 1000.0;
const MAX_FRAME_DT = 0.05;
const INPUT_POLL_MS = 4;

let sim = null;
let renderer = null;
let activeDroneId = 0;
let controllerId = 0;
let armed = false;
let accumulator = 0;
let lastTime = 0;
// Drone ids are sparse once drones can be removed, so bookkeeping is keyed
// by droneId (names live on the configs).
let droneConfigs = new Map();
let wasCrashed = false;
let paused = false;
// Predicted-path horizon in seconds; 0 = off. Y cycles through these.
const PREDICTION_HORIZONS = [0, 1, 2, 3, 5, 10, 15, 20];
let lastPredictionMs = 0;
let predictionHorizon = 0;
// Sample the predicted CoG every N physics steps: 1 kHz / 20 = 50 points/s.
const PREDICTION_STRIDE = 20;

function flashCrash() {
  const el = document.getElementById('crash-flash');
  el.classList.add('active');
  // Re-flow with full opacity, then let the CSS transition fade it out.
  requestAnimationFrame(() => requestAnimationFrame(() => el.classList.remove('active')));
}

// Shared apply path for the tuning and configurator panels. Rebuilds the
// drone mesh: physical edits (wheelbase, props) change the visuals too.
function applyActiveConfig(cfg) {
  sim.set_drone_config(activeDroneId, JSON.stringify(cfg));
  const fresh = sim.get_drone_config(activeDroneId);
  droneConfigs.set(activeDroneId, fresh);
  renderer.removeDrone(activeDroneId);
  renderer.addDrone(activeDroneId, fresh);
  refreshDroneManagerPanel(); // the name shown in the list may have changed
}

// Rolling perf counters, folded into `perf` once per second.
const perf = { renderFps: 0, simStepsPerSec: 0, simLoadPct: 0 };
let perfFrames = 0;
let perfSimSteps = 0;
let perfSimTimeMs = 0;
let perfWindowStart = 0;

// Spread the drones out at spawn so they don't overlap at the origin. Keyed
// on the droneId, which stays distinct even after removals leave ids sparse.
function spawnX(droneId) {
  return (droneId - 1) * 1.5;
}

// Slot order for the number row and the manager list. list_drones() is
// HashMap-ordered and reshuffles after add/remove; ascending ids are stable.
function sortedDroneIds() {
  return Array.from(sim.list_drones()).sort((a, b) => a - b);
}

// Shared selection routine for the number-row keys and the manager panel.
function selectDrone(droneId) {
  sim.disarm_drone(activeDroneId); // leave the previous drone disarmed
  activeDroneId = droneId;
  armed = false;
  sim.disarm_drone(activeDroneId);
  // Steer the controller at the newly selected drone.
  sim.bind_controller(controllerId, activeDroneId);
  refreshTuningPanel();
  refreshConfiguratorPanel();
  refreshDroneManagerPanel();
  resetTelemetryChart();
  wasCrashed = false; // re-arm the crash flash for the new drone
}

// Shared bookkeeping once the sim has accepted a new drone: cache its
// canonical config, build the mesh, and park it on its spawn slot.
function registerNewDrone(droneId) {
  const config = sim.get_drone_config(droneId);
  droneConfigs.set(droneId, config);
  renderer.addDrone(droneId, config);
  sim.set_drone_position(droneId, spawnX(droneId), 0, 0);
  refreshDroneManagerPanel();
  return droneId;
}

// Add a drone (disarmed) from a preset. Returns its id, or null when the
// number row is already full.
function addDroneFromPreset(preset) {
  if (sim.drone_count() >= MAX_DRONES) return null;
  return registerNewDrone(sim.add_drone(preset));
}

// Add a drone from a bundled frontend/drones/*.json config (drone-library).
// Same bookkeeping as presets; spawns via add_drone_from_json.
function addDroneFromLibrary(key) {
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

function removeDroneById(droneId) {
  const ids = sortedDroneIds();
  if (ids.length <= 1) return false; // never remove the last drone
  if (droneId === activeDroneId) {
    sim.disarm_drone(droneId);
    armed = false;
    selectDrone(ids.find((id) => id !== droneId)); // first remaining drone
  }
  sim.remove_drone(droneId);
  renderer.removeDrone(droneId);
  droneConfigs.delete(droneId);
  refreshDroneManagerPanel();
  return true;
}

// Callbacks handed to the drone manager panel (lazy: sim/renderer exist by
// the time the panel can be opened).
const droneManagerCtx = {
  listDroneIds: () => sortedDroneIds(),
  getActiveDroneId: () => activeDroneId,
  getDroneName: (id) => droneConfigs.get(id)?.name || `Drone ${id}`,
  selectDrone,
  addDrone: addDroneFromPreset,
  addDroneFromLibrary,
  removeDrone: removeDroneById,
};

// Download the active drone's blackbox session (L key). Sessions run
// arm-to-disarm; the file loads in Betaflight Blackbox Explorer.
function downloadBlackbox() {
  let bytes;
  try {
    bytes = sim.export_blackbox(activeDroneId);
  } catch (e) {
    console.error('Blackbox export failed:', e);
    return;
  }
  if (!bytes || bytes.length === 0) {
    console.log('Blackbox: nothing recorded yet (arm and fly first)');
    return;
  }
  const stamp = new Date().toISOString().replace(/[:.]/g, '-').slice(0, 19);
  const a = document.createElement('a');
  a.href = URL.createObjectURL(new Blob([bytes], { type: 'application/octet-stream' }));
  a.download = `fpvsim_${droneConfigs.get(activeDroneId)?.name?.replace(/\s+/g, '_') || 'drone'}_${stamp}.bbl`;
  a.click();
  URL.revokeObjectURL(a.href);
}

async function main() {
  sim = await initWasm();
  initInput();

  const canvas = document.getElementById('canvas');
  renderer = new Renderer(canvas);
  renderer.addTerrain(sim.get_terrain());
  renderer.addGates(sim.get_gates());

  const presets = ['micro_whoop', 'cinelog35', 'mini_freestyle'];
  for (const preset of presets) {
    addDroneFromPreset(preset);
  }

  controllerId = sim.add_controller();
  sim.bind_controller(controllerId, 0);

  // Console/debug handles (HMR-safe, unlike importing the module twice).
  window.fpvSim = sim;
  window.fpvRenderer = renderer;

  // Input polling is decoupled from the render loop: ~250 Hz regardless of
  // monitor refresh. The Rust side latches frames at the configured RC link
  // rate, so feel no longer depends on rAF cadence.
  setInterval(() => {
    sampleRcTimestamp();
    const input = readInput();
    sim.set_controller_input(
      controllerId,
      input.throttle,
      input.yaw,
      input.pitch,
      input.roll,
      armed,
      input.aux1,
      input.aux2,
    );
  }, INPUT_POLL_MS);

  initTelemetryChart();

  document.getElementById('loading').style.display = 'none';

  lastTime = performance.now() / 1000;
  requestAnimationFrame(gameLoop);
}

function gameLoop(now) {
  const currentTime = now / 1000;
  let frameDt = currentTime - lastTime;
  lastTime = currentTime;

  if (frameDt > MAX_FRAME_DT) frameDt = MAX_FRAME_DT;
  accumulator += frameDt;

  const gamepad = getActiveGamepad();
  const mapping = getControllerMapping();

  if (mapping) {
    updateControllerPanel(gamepad, mapping);
  }

  const actions = consumeJustPressed();

  let gamepadActions = {};
  if (gamepad && mapping) {
    gamepadActions = mapping.getButtonActions(gamepad);
  }

  const mergedActions = { ...gamepadActions, ...actions };

  if (mergedActions.toggleArm) {
    armed = !armed;
    if (armed) {
      sim.arm_drone(activeDroneId);
      enableMotorAudio(); // the arm keypress is the user gesture audio needs
    } else {
      sim.disarm_drone(activeDroneId);
    }
  }

  if (mergedActions.toggleAudio) {
    toggleMotorAudio();
  }

  if (mergedActions.cycleFlightMode) {
    cycleKeyboardFlightMode();
  }

  if (mergedActions.toggleAirmode) {
    toggleKeyboardAirmode();
  }

  if (mergedActions.toggleGodMode) {
    const godState = sim.get_drone_state(activeDroneId);
    sim.set_god_mode(activeDroneId, !godState.god_mode);
  }

  if (mergedActions.toggleTurtleMode) {
    const tState = sim.get_drone_state(activeDroneId);
    sim.set_turtle_mode(activeDroneId, !tState.turtle_mode);
  }

  if (mergedActions.downloadBlackbox) {
    downloadBlackbox();
  }

  if (mergedActions.togglePause) {
    paused = !paused;
  }

  if (mergedActions.cyclePrediction) {
    const i = PREDICTION_HORIZONS.indexOf(predictionHorizon);
    predictionHorizon = PREDICTION_HORIZONS[(i + 1) % PREDICTION_HORIZONS.length];
  }

  if (mergedActions.reset) {
    sim.reset_drone(activeDroneId);
    sim.set_drone_position(activeDroneId, spawnX(activeDroneId), 0, 0);
    armed = false;
    resetTelemetryChart(); // fresh pack, fresh trace
  }

  if (mergedActions.switchCamera) {
    renderer.switchCamera();
  }

  if (mergedActions.toggleTuning) {
    toggleTuningPanel(() => sim.get_drone_config(activeDroneId), applyActiveConfig);
  }

  if (mergedActions.toggleConfigurator) {
    toggleConfiguratorPanel(() => sim.get_drone_config(activeDroneId), applyActiveConfig);
  }

  if (mergedActions.toggleDroneManager) {
    toggleDroneManagerPanel(droneManagerCtx);
  }

  if (mergedActions.cameraAnglePresetUp && mapping) {
    mapping.cameraAnglePresetUp();
  }

  if (mergedActions.cameraAnglePresetDown && mapping) {
    mapping.cameraAnglePresetDown();
  }

  // Number key i selects the i-th drone in ascending-id order (ids are
  // sparse after removals, so the slot index is not the drone id; sorting
  // keeps slots stable — list_drones() is HashMap-ordered and reshuffles).
  for (let i = 0; i < MAX_DRONES; i++) {
    if (mergedActions[`selectDrone${i}`]) {
      const droneIds = sortedDroneIds();
      if (i < droneIds.length) selectDrone(droneIds[i]);
    }
  }

  const simStart = performance.now();
  if (paused) {
    // Freeze the sim without banking time: otherwise unpausing would fast-
    // forward through the entire pause in one frame.
    accumulator = 0;
  } else {
    while (accumulator >= PHYSICS_DT) {
      sim.step(PHYSICS_DT);
      accumulator -= PHYSICS_DT;
      perfSimSteps++;
    }
  }
  // Predicted flight under held sticks, recomputed on a detached engine
  // clone (works while paused too — handy for inspecting a frozen moment).
  // Counted into the sim-load perf number on purpose. Long horizons cost
  // real CPU (20 s = 20k physics steps), so past 5 s recompute at ~30 Hz;
  // the FPV ribbon anchor still follows the camera every rendered frame.
  if (predictionHorizon > 0) {
    const interval = predictionHorizon > 5 ? 33 : 0;
    if (now - lastPredictionMs >= interval) {
      lastPredictionMs = now;
      renderer.setTrajectory(
        sim.predict_trajectory(activeDroneId, predictionHorizon, PHYSICS_DT, PREDICTION_STRIDE),
      );
    }
  } else {
    renderer.setTrajectory(null);
  }
  perfSimTimeMs += performance.now() - simStart;

  perfFrames++;
  if (now - perfWindowStart >= 1000) {
    const windowSec = (now - perfWindowStart) / 1000;
    perf.renderFps = perfFrames / windowSec;
    perf.simStepsPerSec = perfSimSteps / windowSec;
    perf.simLoadPct = (perfSimTimeMs / (now - perfWindowStart)) * 100;
    perf.rcUpdateHz = getRcUpdateHz();
    perfFrames = 0;
    perfSimSteps = 0;
    perfSimTimeMs = 0;
    perfWindowStart = now;
  }

  renderer.setActiveDrone(activeDroneId);
  renderer.setFpvCameraConfig(droneConfigs.get(activeDroneId)?.camera);

  const droneIds = sim.list_drones();
  for (const id of droneIds) {
    const state = sim.get_drone_state(id);
    const config = droneConfigs.get(id);
    renderer.updateDrone(id, state, config);
  }

  if (mapping) {
    renderer.setCameraAngle(mapping.getCameraAngle());
  }

  const activeState = sim.get_drone_state(activeDroneId);
  const activeConfig = droneConfigs.get(activeDroneId);
  if (activeState && activeConfig) {
    renderer.updateDebugView(activeState, activeConfig);
  }

  // The FC disarms itself on a crash; keep the UI flag in sync and flash.
  if (activeState) {
    if (armed && !activeState.armed) armed = false;
    if (activeState.crashed && !wasCrashed) flashCrash();
    wasCrashed = activeState.crashed;
  }

  updateUI(
    activeState,
    activeConfig?.name || 'Unknown',
    renderer.getCameraMode(),
    armed,
    mapping ? mapping.getCameraAngle() : 30,
    perf,
    isMotorAudioEnabled(),
    paused,
    predictionHorizon,
  );
  updateTelemetryChart(activeState, activeConfig, now);
  updateMotorAudio(activeState, activeConfig);

  renderer.render();
  renderer.renderDebug();

  requestAnimationFrame(gameLoop);
}

main().catch(console.error);
