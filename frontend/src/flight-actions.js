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
// --- Sprint feature modules (overlays, cameras, capture, replay, race) ---
import { toggleOsd, toggleHorizon, toggleCrosshair } from './osd.js';
import { toggleMinimap } from './minimap.js';
import { toggleWindow } from './window-chrome.js';
import { toggleHelp } from './help-overlay.js';
import { toggleTutorial } from './tutorial.js';
import { toggleKeymapView } from './keymap-view.js';
import { toggleWeatherPanel, cycleWeather } from './weather.js';
import { toggleSettingsPanel } from './settings-panel.js';
import { captureScreenshot, toggleClipRecording } from './capture.js';
import { toggleGateEditor } from './gate-editor.js';
import { toggleBlackboxViewer } from './blackbox-viewer.js';
import { toggleStepResponseView } from './step-response-view.js';
import { toggleSpectralView } from './spectral-view.js';
import { enableAmbientAudio, toggleAmbientAudio } from './ambient-audio.js';
import { enableWindAudio, toggleWindAudio } from './wind-audio.js';
import { toggleAudioMixerPanel } from './audio-mixer.js';
import { toggleAudioMaster } from './audio-master.js';
import { emitUiRefresh } from './ui-bus.js';
import { togglePhotoMode } from './photo-mode.js';
import { toggleReplayPanel } from './replay-panel.js';
import { startTraining, stopTraining } from './training.js';
import { showPlayerProfile } from './player-profile.js';
import { showCampaignScreen } from './campaign-screen.js';
import { triggerCineCapture } from './cine-director.js';
import { toggleRqPresetPanel, updateFpsBadge, cycleRenderPreset, lockAutoQuality, setAutoQualityEnabled, tickAutoQuality } from './render-quality.js';
import { getPerf } from './perf-meter.js';
import { toggleFeatureFlagsPanel } from './feature-flags-panel.js';
import { getActiveRaceStart } from './race-start.js';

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
  const { renderer, mapping, loopState, ghost, race } = ctx;
  const sim = getSimRef();

  // Drone selection is processed first so that "select drone N + arm/reset" in
  // the same input batch acts on the newly selected drone, not the previous
  // one. Number key i selects the i-th drone in ascending-id order (ids are
  // sparse after removals, so the slot index is not the drone id; sorting keeps
  // slots stable — list_drones() is HashMap-ordered and reshuffles).
  for (let i = 0; i < MAX_DRONES; i++) {
    if (mergedActions[`selectDrone${i}`]) {
      const droneIds = sortedDroneIds();
      if (i < droneIds.length) selectDrone(droneIds[i]);
    }
  }

  const activeDroneId = getActiveDroneId();

  if (mergedActions.toggleArm) {
    if (!isArmed()) {
      // Race start arm-lock: during the Staging phase the race director hasn't
      // called "ARM" yet. The FIRST arm press IS the "ARM" command — it promotes
      // the start to the Armed phase (kicking off the random hold + tone) AND
      // arms the sim, but the throttle stays capped (main.js input poll) until
      // the tone, so the craft can spin props on the pad without lifting off.
      // A DQ'd pilot (canArm() false even past Staging) is blocked from re-arming.
      // Free-fly (no active race start) leaves arming untouched.
      // Race start arm-lock: arming is allowed only when canArm() is true —
      // i.e. past Staging (the race director has called "ARM") AND not DQ'd.
      // The exception is the FIRST arm press, which happens WHILE still Staging:
      // that press IS the "ARM" command, so we let it through and promote the
      // start to Armed below. (canArm() alone returns false during Staging, so
      // a plain canArm() gate would deadlock the start — there'd be no way to
      // ever leave Staging.) A DQ'd pilot is blocked outright.
      const raceStart = getActiveRaceStart();
      const raceArmBlocked = !!raceStart && !raceStart.canArm() && !raceStart.isStaging;
      if (raceArmBlocked) {
        flashBanner('race-armlock', raceStart.dq ? 'DISQUALIFIED — cannot arm' : 'Wait for the ARM command');
      } else {
        // Drive the sim FIRST, then mirror JS state only on success. If
        // arm_drone() throws (e.g. the active drone was removed this frame),
        // the old order left `armed` true and the three audio engines enabled
        // for a craft the sim never armed — a JS↔sim desync that masked the
        // real (disarmed) state and would block the next arm press. The sim
        // failure is swallowed+logged so it can't abort the rest of the frame's
        // actions (this handler has no outer try/catch).
        let armedOk = false;
        try {
          sim.arm_drone(activeDroneId);
          armedOk = true;
        } catch (e) {
          console.error('Arm failed:', e);
        }
        if (armedOk) {
          setArmed(true);
          // Promote the race start STAGING→Armed ONLY now that the sim actually
          // armed. Advancing the phase before the sim-arm succeeded would start
          // the random-hold/tone clock against a craft that never armed — the
          // "stuck arm" desync (phase past Staging + drone disarmed, the race
          // running open while the pilot sits dead on the pad). Doing it here
          // means a failed arm leaves the start in Staging so the next press
          // retries cleanly. No-op past Staging, so a re-press never re-arms it.
          // Promote the race start STAGING→Armed ONLY now that the sim actually
          // armed. Advancing the phase before the sim-arm succeeded would start
          // the random-hold/tone clock against a craft that never armed — the
          // "stuck arm" desync (phase past Staging + drone disarmed, the race
          // running open while the pilot sits dead on the pad). Doing it here
          // means a failed arm leaves the start in Staging so the next press
          // retries cleanly. No-op past Staging, so a re-press never re-arms it.
          if (raceStart && raceStart.isStaging) {
            raceStart.armNow(performance.now()); // "ARM NOW": Armed phase + hold/tone
          }
          enableMotorAudio(); // the arm keypress is the user gesture audio needs
          enableAmbientAudio(); // same gesture brings the island soundscape up
          enableWindAudio();    // and the drone-body airflow rush
          // After an AFK reload the mode switch can read a stale 0; we're holding
          // Acro/airmode-on until it's flipped. Tell the pilot so the held mode
          // isn't a surprise.
          if (mapping?.auxNeedsSync()) {
            flashBanner('aux-sync', 'Flip your mode switch to sync flight mode');
          }
        }
      }
    } else {
      // Same ordering for disarm: only clear JS armed state once the sim has
      // actually disarmed, so a throw can't leave JS "disarmed" over a still-
      // armed sim craft.
      try {
        sim.disarm_drone(activeDroneId);
        setArmed(false);
      } catch (e) {
        console.error('Disarm failed:', e);
      }
    }
  }

  // "M" — complete mute/unmute of every audio engine at once. An overlay over
  // the per-bus mixer state: unmuting restores each bus to where the mixer left
  // it (see audio-master.js).
  if (mergedActions.toggleMasterMute) {
    const muted = toggleAudioMaster();
    flashBanner('audio-master', muted ? 'Audio muted' : 'Audio on');
  }

  // Per-bus motor toggle is still reachable from the mixer / Audio menu / a TX
  // switch (the `audio` role) — it just no longer owns a hotkey.
  if (mergedActions.toggleAudio) {
    toggleMotorAudio();
  }

  if (mergedActions.toggleAmbientAudio) {
    // ";" gates the island soundscape (sea/birds/breeze). The drone-airflow
    // "wind whoosh" layer is now an independent channel — toggled on its own
    // (toggleWindAudio / Audio Mixer) so the two can be balanced separately.
    const on = toggleAmbientAudio();
    flashBanner('ambient-audio', `Environment audio: ${on ? 'ON' : 'off'}`);
  }

  if (mergedActions.toggleWindAudio) {
    const on = toggleWindAudio();
    flashBanner('wind-audio', `Wind whoosh: ${on ? 'ON' : 'off'}`);
  }

  if (mergedActions.toggleAudioMixer) {
    toggleAudioMixerPanel();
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

  // Fullscreen (F) is handled directly in fullscreen.js so the request runs
  // inside the keypress gesture; routing it through here would lose activation.

  // HUD windows (menu-only): show/hide the telemetry, flight-data and debug
  // windows through the same window-chrome the panels use.
  if (mergedActions.toggleTelemetry) toggleWindow('telemetry');
  if (mergedActions.toggleFlightData) toggleWindow('debug-info');
  if (mergedActions.toggleDebugView) toggleWindow('debug-view');
  if (mergedActions.toggleControllerPanel) toggleWindow('controller-panel');
  if (mergedActions.toggleStatusWindow) toggleWindow('right-stack');
  if (mergedActions.togglePowerGraph) toggleWindow('telemetry-chart');
  if (mergedActions.toggleRaceHud) toggleWindow('race-hud');
  if (mergedActions.toggleSticks) toggleWindow('sticks');

  // Goggles overlay: horizon and crosshair toggle independently and only draw
  // in FPV view (osd.js gates on the camera mode).
  if (mergedActions.toggleHorizon) {
    flashBanner('osd-horizon', `Horizon ${toggleHorizon() ? 'ON' : 'OFF'}`);
  }
  if (mergedActions.toggleCrosshair) {
    flashBanner('osd-crosshair', `Crosshair ${toggleCrosshair() ? 'ON' : 'OFF'}`);
  }

  if (mergedActions.cycleFpvFilter) {
    flashBanner('fpv-filter', `FPV filter: ${renderer.cycleFpvFilter().toUpperCase()}`);
  }

  if (mergedActions.cyclePrediction) {
    // Toggle the ribbon on/off; its lead + duration are tuned via loopState
    // (window.fpvLoopState), not cycled here.
    loopState.predict = !loopState.predict;
    flashBanner('trajectory-predict', `Trajectory: ${loopState.predict ? 'ON' : 'OFF'}`);
  }

  if (mergedActions.toggleRacingLine) {
    // Optimal racing-line overlay. The flag flips here; the loop (main.js)
    // owns the actual (re)compute so it can recompute only on drone/course
    // change, not every frame. `_racingLineDirty` forces a rebuild next tick.
    loopState.racingLine = !loopState.racingLine;
    loopState._racingLineDirty = true;
    if (!loopState.racingLine) renderer.setRacingLine(null);
    const hasCourse = race && race.gates && race.gates.length >= 2;
    flashBanner(
      'racing-line',
      loopState.racingLine
        ? (hasCourse ? 'Racing line: ON' : 'Racing line: ON (no course gates)')
        : 'Racing line: OFF',
    );
  }

  if (mergedActions.reset) {
    sim.reset_drone(activeDroneId);
    sim.set_drone_position(activeDroneId, spawnX(activeDroneId), 0, spawnZ());
    setArmed(false);
    resetTelemetryChart(); // fresh pack, fresh trace
  }

  // "Fix" (C): a pit stop without the teleport — top the pack back to full and
  // fit fresh props, but leave the craft exactly where it is and still armed.
  // Lets a pilot recover from a sagging pack or chipped props mid-line.
  if (mergedActions.fix) {
    sim.repair_drone(activeDroneId);
    flashBanner('fix', 'Fixed: full pack + fresh props');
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

  // --- Sprint features (overlays / cameras / capture / replay / race) -------
  if (mergedActions.toggleOsd) {
    flashBanner('osd', `OSD ${toggleOsd() ? 'ON' : 'OFF'}`);
  }

  if (mergedActions.toggleMinimap) {
    flashBanner('minimap', `Radar: ${toggleMinimap() ? 'ON' : 'OFF'}`);
  }

  // Race-course guide overlay (gate numbers / next-gate highlight / arrow).
  // Owned by main.js and exposed on window.fpvCourseViz; toggled here so it
  // flows through the same hotkey/menu/TX path as every other overlay.
  if (mergedActions.toggleCourseViz) {
    const viz = (typeof window !== 'undefined') ? window.fpvCourseViz : null;
    if (viz) flashBanner('course-viz', `Course guide: ${viz.toggle() ? 'ON' : 'OFF'}`);
  }

  // Cinematic/spectator cameras: jump into cine mode if elsewhere, else cycle
  // the beauty presets. The banner names the active shot.
  if (mergedActions.cycleCinePreset) {
    flashBanner('cine-cam', `Cine: ${renderer.cycleCinePreset()}`);
  }

  if (mergedActions.toggleWeatherPanel) {
    toggleWeatherPanel();
  }

  // Render-quality preset panel (Q key). Opens the adaptive-perf preset panel
  // (Low/Med/High + FPS + auto-quality). The separate wave-1 post-FX panel is
  // reachable via its own "Render quality / post-FX" menu item (window.fpvRqPanel),
  // so this action no longer double-toggles both.
  if (mergedActions.toggleRenderQuality) {
    toggleRqPresetPanel();
  }

  // Cycle render preset (Semicolon / cycleRenderPreset role). Cycling by key/TX
  // engages the user-lock so auto-quality doesn't fight the choice.
  if (mergedActions.cycleRenderPreset) {
    const next = cycleRenderPreset();
    lockAutoQuality(true);  // manual override → engage lock
    flashBanner('render-quality', `Render: ${next.charAt(0).toUpperCase() + next.slice(1)}`);
  }

  // Cinematic capture: replay last flight through cine cam + bloom → screenshot.
  if (mergedActions.cineCapture) {
    triggerCineCapture({
      renderer,
      replayPlayer:   ctx.replayPlayer,
      replayRecorder: ctx.replayRecorder,
      getLabel: () => droneManagerCtx.getDroneName(activeDroneId),
      loopState,
    });
  }

  // Keep the FPS badge in the rq-preset panel up-to-date each frame a UI
  // event fires (cheap — just reads the already-computed perf snapshot).
  updateFpsBadge();

  // Tick the auto-quality watcher. perf.renderFps updates ≈ once/second via
  // perf-meter; tickAutoQuality is a no-op until auto is enabled by the user.
  const _aqResult = tickAutoQuality(getPerf().renderFps, performance.now());
  if (_aqResult) flashBanner('auto-quality', `Auto-quality → ${_aqResult}`);

  if (mergedActions.cycleWeather) {
    flashBanner('weather', `Weather: ${cycleWeather()}`);
  }

  // Inline blackbox chart viewer: snapshots the active drone's recorded
  // session and plots it in-app — no .bbl export / Explorer round-trip.
  if (mergedActions.toggleBlackboxViewer) {
    toggleBlackboxViewer({ getFrames: () => sim.get_blackbox_frames(getActiveDroneId()) });
  }

  // Step-response / tracking analysis panel (setpoint vs gyro, error, step curves).
  if (mergedActions.toggleStepResponseView) {
    toggleStepResponseView({ getFrames: () => sim.get_blackbox_frames(getActiveDroneId()) });
  }

  // Spectral / PSD analysis panel (FFT of gyro or D-term, noise floor, peak).
  if (mergedActions.toggleSpectralView) {
    toggleSpectralView({ getFrames: () => sim.get_blackbox_frames(getActiveDroneId()) });
  }

  if (mergedActions.toggleSettings) {
    toggleSettingsPanel();
  }

  if (mergedActions.toggleGateEditor) {
    toggleGateEditor(sim, renderer);
  }

  if (mergedActions.toggleTutorial) {
    toggleTutorial();
  }

  // '?' opens the help overlay via its own keydown listener; this serves a TX
  // switch mapped to the 'help' role.
  if (mergedActions.toggleHelp) {
    toggleHelp();
  }

  // 'K' / 'keymapView' role: searchable + rebindable keymap panel.
  if (mergedActions.toggleKeymapView) {
    toggleKeymapView();
  }

  // Session replay panel (Backquote key): toggle the timeline/scrubber window.
  if (mergedActions.toggleReplayPanel) {
    toggleReplayPanel();
  }

  // Ghost replay: record the live run / race the saved ghost (ctx.ghost).
  if (mergedActions.toggleGhostRecord && ghost) {
    ghost.toggleRecording();
  }
  if (mergedActions.toggleGhostPlay && ghost) {
    ghost.togglePlayback();
  }

  // Restart the lap timer; keeps the standing best lap (ctx.race).
  if (mergedActions.raceReset && race) {
    race.reset();
  }

  // Rewind to just before the last passed gate, facing the next gate.
  // Race progress (nextGate, splits, lapStartMs) is PRESERVED — the pilot
  // simply gets a second attempt at the section they just flew. Delegates
  // the actual teleport to window.fpvRewindToGate which is wired in main.js
  // after sim + race + terrain are all initialised.
  if (mergedActions.rewindToGate) {
    if (typeof window !== 'undefined' && typeof window.fpvRewindToGate === 'function') {
      window.fpvRewindToGate();
    }
  }

  // Quick-restart: re-stage at the start line facing gate 0, zero the timer,
  // disarm (Staging). The pilot must press arm to begin the Armed phase
  // (random hold + tone) exactly as on the initial arm. No menu navigation.
  // Delegates the actual teleport + RaceStart rebuild to window.fpvQuickRestartRace
  // which is wired in main.js after sim + race + terrain are all initialised.
  if (mergedActions.quickRestartRace) {
    if (typeof window !== 'undefined' && typeof window.fpvQuickRestartRace === 'function') {
      window.fpvQuickRestartRace();
    }
  }

  // Open the course picker (E key): delegates to window.fpvOpenCoursePicker
  // which is wired in main.js after race + minimap are initialised.
  if (mergedActions.openCoursePicker && window.fpvOpenCoursePicker) {
    window.fpvOpenCoursePicker();
  }

  // Screenshot / clip recorder. capture forces a fresh draw and reads the
  // WebGL buffer in the same task (the renderer runs without preserveDrawingBuffer).
  // Photo mode: pause + free orbit around the drone + screenshot (O key).
  if (mergedActions.togglePhotoMode) {
    const on = togglePhotoMode(renderer, loopState);
    flashBanner('photo-mode', on ? 'Photo Mode — Orbit: drag · Screenshot: , · Exit: Esc' : 'Photo Mode OFF');
  }

  if (mergedActions.screenshot) {
    const ok = captureScreenshot({
      canvas: renderer.canvas,
      render: () => renderer.render(),
      getLabel: () => droneManagerCtx.getDroneName(activeDroneId),
    });
    if (ok) flashBanner('capture', 'Screenshot saved');
  }
  if (mergedActions.toggleClipRecording) {
    const recording = toggleClipRecording({
      canvas: renderer.canvas,
      getLabel: () => droneManagerCtx.getDroneName(activeDroneId),
    });
    flashBanner('capture', recording ? 'Recording clip…' : 'Clip saved');
  }

  if (mergedActions.cameraAnglePresetUp && mapping) {
    mapping.cameraAnglePresetUp();
  }

  if (mergedActions.cameraAnglePresetDown && mapping) {
    mapping.cameraAnglePresetDown();
  }

  // --- Training mode ---------------------------------------------------------
  // startTraining begins stage 0 (hover-hold). The update tick is handled in
  // main.js's game loop via updateTraining(). stopTraining tears it down.
  if (mergedActions.startTraining) {
    startTraining(0);
    flashBanner('training', 'Training: hover hold — keep the drone in the target zone!');
  }
  if (mergedActions.startTraining0) {
    startTraining(0);
    flashBanner('training', 'Drill: Hover Hold');
  }
  if (mergedActions.startTraining1) {
    startTraining(1);
    flashBanner('training', 'Drill: Hover Hold — Precision');
  }
  if (mergedActions.startTraining2) {
    startTraining(2);
    flashBanner('training', 'Drill: Gate Sprint');
  }
  if (mergedActions.startTraining3) {
    startTraining(3);
    flashBanner('training', 'Drill: Speed Burst');
  }

  if (mergedActions.stopTraining) {
    stopTraining();
    flashBanner('training-stop', 'Training stopped');
  }

  if (mergedActions.togglePlayerProfile) {
    showPlayerProfile();
  }

  if (mergedActions.toggleCampaign) {
    showCampaignScreen();
  }

  if (mergedActions.toggleFeatureFlags) {
    toggleFeatureFlagsPanel();
  }

  // A discrete action this frame may have flipped state that an open menu or
  // panel is displaying (audio on/off, god mode, flight mode, …). Nudge those
  // views to re-read it. Gated on "something actually fired" so this stays a
  // per-event cost, not a per-frame one (the loop calls us every frame).
  if (mergedActions && Object.values(mergedActions).some(Boolean)) emitUiRefresh();
}
