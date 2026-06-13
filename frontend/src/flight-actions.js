// Discrete-action handlers (arm/disarm, reset, pause, mode cycling, blackbox
// export, drone selection, panel toggles, camera). Driven by the merged
// keyboard + gamepad action map the loop builds each frame. Extracted from
// main.js so the loop is just orchestration.
//
// State the loop owns (pause flag, prediction horizon) is passed in via a
// small mutable `loopState` object so this module doesn't have to own the
// render cadence; everything drone-related lives in drone-state.js.

import {
  getSimRef, getActiveDroneId, isArmed, setArmed, getBaselineConfig,
  selectDrone, spawnX, spawnZ, sortedDroneIds, applyActiveConfig, droneManagerCtx,
} from './drone-state.js';
import { cycleKeyboardFlightMode, toggleKeyboardAirmode } from './input.js';
import { toggleTuningPanel, refreshTuningPanel } from './tuning-panel.js';
import { cycleActiveTune, applyTuneToConfig } from './tune-store.js';
import { toggleAutotunePanel } from './autotune-panel.js';
import { runActiveTest } from './autotune-runner.js';
import { toggleConfiguratorPanel } from './configurator-panel.js';
import { toggleDroneManagerPanel, MAX_DRONES } from './drone-manager-panel.js';
import { toggleSunPanel } from './sun-panel.js';
import { resetTelemetryChart } from './telemetry-chart.js';
import { enableMotorAudio, toggleMotorAudio } from './motor-audio.js';
import { flashBanner } from './status-banner.js';

// Predicted-path horizon in seconds; 0 = off. cyclePrediction steps through.
export const PREDICTION_HORIZONS = [0, 1, 2, 3, 5, 10, 15, 20];

// Download the active drone's blackbox session (L key). Sessions run
// arm-to-disarm; the file loads in Betaflight Blackbox Explorer.
function downloadBlackbox() {
  const sim = getSimRef();
  const activeDroneId = getActiveDroneId();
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
  const name = droneManagerCtx.getDroneName(activeDroneId).replace(/\s+/g, '_');
  a.download = `fpvsim_${name || 'drone'}_${stamp}.bbl`;
  a.click();
  URL.revokeObjectURL(a.href);
}

// Apply all discrete actions for this frame. `mergedActions` is the gamepad +
// keyboard action map (keyboard wins on overlap, as before). `ctx` carries the
// renderer, the active mapping, and the mutable `loopState` { paused,
// predictionHorizon }.
export function handleActions(mergedActions, ctx) {
  const { renderer, mapping, loopState } = ctx;
  const sim = getSimRef();
  const activeDroneId = getActiveDroneId();

  if (mergedActions.toggleArm) {
    if (!isArmed()) {
      setArmed(true);
      sim.arm_drone(activeDroneId);
      enableMotorAudio(); // the arm keypress is the user gesture audio needs
    } else {
      setArmed(false);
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
    loopState.paused = !loopState.paused;
  }

  // Clean feed: hide everything except the camera view and the hint line
  // (index.html scopes the CSS to #ui-overlay children).
  if (mergedActions.toggleHud) {
    document.body.classList.toggle('hud-hidden');
  }

  if (mergedActions.cycleFpvFilter) {
    flashBanner('fpv-filter', `FPV filter: ${renderer.cycleFpvFilter().toUpperCase()}`);
  }

  if (mergedActions.cyclePrediction) {
    const i = PREDICTION_HORIZONS.indexOf(loopState.predictionHorizon);
    loopState.predictionHorizon = PREDICTION_HORIZONS[(i + 1) % PREDICTION_HORIZONS.length];
  }

  if (mergedActions.reset) {
    sim.reset_drone(activeDroneId);
    sim.set_drone_position(activeDroneId, spawnX(activeDroneId), 0, spawnZ());
    setArmed(false);
    resetTelemetryChart(); // fresh pack, fresh trace
  }

  if (mergedActions.switchCamera) {
    renderer.switchCamera();
  }

  if (mergedActions.toggleTuning) {
    toggleTuningPanel(() => sim.get_drone_config(getActiveDroneId()), applyActiveConfig);
  }

  // Cycle the active drone's saved tunes (J key, or a mapped TX switch).
  // Applies via the same config round-trip the panel uses, so in-flight state
  // is preserved; the tuning panel, if open, re-renders to show the new tune.
  if (mergedActions.cycleTune) {
    const cfg = sim.get_drone_config(activeDroneId);
    const result = cycleActiveTune(cfg.name);
    if (result) {
      try {
        applyActiveConfig(applyTuneToConfig(cfg, result.tune));
        flashBanner('tune', `Tune: ${result.tune.name}`);
        refreshTuningPanel();
      } catch (e) {
        console.error('Failed to cycle tune:', e);
      }
    } else {
      flashBanner('tune', 'No saved tunes (T → Save as…)');
    }
  }

  if (mergedActions.toggleAutotune) {
    toggleAutotunePanel({
      getConfig: () => sim.get_drone_config(getActiveDroneId()),
      applyConfig: applyActiveConfig,
      getFrames: () => sim.get_blackbox_frames(getActiveDroneId()),
      runActiveTest: () => runActiveTest({ sim, droneId: getActiveDroneId(), setArmed }),
      getDroneName: () => droneManagerCtx.getDroneName(getActiveDroneId()),
    });
  }

  if (mergedActions.toggleConfigurator) {
    toggleConfiguratorPanel(
      () => sim.get_drone_config(getActiveDroneId()),
      applyActiveConfig,
      () => getBaselineConfig(getActiveDroneId()),
    );
  }

  if (mergedActions.toggleDroneManager) {
    toggleDroneManagerPanel(droneManagerCtx);
  }

  if (mergedActions.toggleSunPanel) {
    toggleSunPanel(renderer);
  }

  if (mergedActions.cameraAnglePresetUp && mapping) {
    mapping.cameraAnglePresetUp();
  }

  if (mergedActions.cameraAnglePresetDown && mapping) {
    mapping.cameraAnglePresetDown();
  }

  // Number key i selects the i-th drone in ascending-id order (ids are sparse
  // after removals, so the slot index is not the drone id; sorting keeps slots
  // stable — list_drones() is HashMap-ordered and reshuffles).
  for (let i = 0; i < MAX_DRONES; i++) {
    if (mergedActions[`selectDrone${i}`]) {
      const droneIds = sortedDroneIds();
      if (i < droneIds.length) selectDrone(droneIds[i]);
    }
  }
}
