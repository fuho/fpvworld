import { initWasm, getSim } from './wasm-bridge.js';
import { initInput, readInput, consumeJustPressed, getControllerMapping, getActiveGamepad, sampleRcTimestamp, getRcUpdateHz, cycleKeyboardFlightMode, toggleKeyboardAirmode } from './input.js';
import { updateControllerPanel } from './controller-mapping.js';
import { Renderer } from './renderer.js';
import { updateUI } from './ui.js';
import { toggleTuningPanel, refreshTuningPanel } from './tuning-panel.js';
import { toggleConfiguratorPanel, refreshConfiguratorPanel } from './configurator-panel.js';
import { initTelemetryChart, updateTelemetryChart, resetTelemetryChart } from './telemetry-chart.js';
import { enableMotorAudio, toggleMotorAudio, isMotorAudioEnabled, updateMotorAudio } from './motor-audio.js';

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
let droneConfigs = [];
let droneNames = [];
let wasCrashed = false;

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
  droneConfigs[activeDroneId] = fresh;
  droneNames[activeDroneId] = fresh.name;
  renderer.removeDrone(activeDroneId);
  renderer.addDrone(activeDroneId, fresh);
}

// Rolling perf counters, folded into `perf` once per second.
const perf = { renderFps: 0, simStepsPerSec: 0, simLoadPct: 0 };
let perfFrames = 0;
let perfSimSteps = 0;
let perfSimTimeMs = 0;
let perfWindowStart = 0;

// Spread the drones out at spawn so they don't overlap at the origin.
function spawnX(droneId) {
  return (droneId - 1) * 1.5;
}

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
  a.download = `fpvsim_${droneNames[activeDroneId]?.replace(/\s+/g, '_') || 'drone'}_${stamp}.bbl`;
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
  for (let i = 0; i < presets.length; i++) {
    const droneId = sim.add_drone(presets[i]);
    const config = sim.get_drone_config(droneId);
    droneConfigs.push(config);
    droneNames.push(config.name);
    renderer.addDrone(droneId, config);
    sim.set_drone_position(droneId, spawnX(i), 0, 0);
  }

  controllerId = sim.add_controller();
  sim.bind_controller(controllerId, 0);

  // Console/debug handle (HMR-safe, unlike importing the module twice).
  window.fpvSim = sim;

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

  if (mergedActions.downloadBlackbox) {
    downloadBlackbox();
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

  if (mergedActions.cameraAnglePresetUp && mapping) {
    mapping.cameraAnglePresetUp();
  }

  if (mergedActions.cameraAnglePresetDown && mapping) {
    mapping.cameraAnglePresetDown();
  }

  for (let i = 0; i < 3; i++) {
    const actionKey = `selectDrone${i}`;
    if (mergedActions[actionKey] && i < droneConfigs.length) {
      sim.disarm_drone(activeDroneId); // leave the previous drone disarmed
      activeDroneId = i;
      armed = false;
      sim.disarm_drone(activeDroneId);
      // Steer the controller at the newly selected drone.
      sim.bind_controller(controllerId, activeDroneId);
      refreshTuningPanel();
      refreshConfiguratorPanel();
      resetTelemetryChart();
    }
  }

  const simStart = performance.now();
  while (accumulator >= PHYSICS_DT) {
    sim.step(PHYSICS_DT);
    accumulator -= PHYSICS_DT;
    perfSimSteps++;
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

  const droneIds = sim.list_drones();
  for (const id of droneIds) {
    const state = sim.get_drone_state(id);
    const config = droneConfigs[id];
    renderer.updateDrone(id, state, config);
  }

  if (mapping) {
    renderer.setCameraAngle(mapping.getCameraAngle());
  }

  const activeState = sim.get_drone_state(activeDroneId);
  const activeConfig = droneConfigs[activeDroneId];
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
    droneNames[activeDroneId] || 'Unknown',
    renderer.getCameraMode(),
    armed,
    mapping ? mapping.getCameraAngle() : 30,
    perf,
    isMotorAudioEnabled(),
  );
  updateTelemetryChart(activeState, activeConfig, now);
  updateMotorAudio(activeState, activeConfig);

  renderer.render();
  renderer.renderDebug();

  requestAnimationFrame(gameLoop);
}

main().catch(console.error);
