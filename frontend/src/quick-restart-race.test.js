/**
 * quick-restart-race.test.js
 *
 * Regression tests for the FEAT-7 "Quick-restart hotkey" feature.
 *
 * Two test areas:
 *   1. computeStartStagePose() — pure helper in race-start.js. Asserts the
 *      staging position behind gate 0, facing gate 0 yaw.
 *   2. handleActions({ quickRestartRace }) — the action dispatch in
 *      flight-actions.js. Asserts delegation to window.fpvQuickRestartRace
 *      and that the arm ordering invariant (sim.arm_drone BEFORE armNow)
 *      is preserved after a restart returns things to Staging.
 *
 * Stuck-arm safety invariant:
 *   The restart installs a fresh RaceStart in STAGING so the pilot's arm
 *   press goes through the existing STAGING→Armed path in flight-actions.js:
 *   sim.arm_drone() fires FIRST, armNow() only if the sim arm succeeded.
 *   This is the BUG-1 fix (pinned by flight-actions.test.js). The tests here
 *   verify the restart leaves things in the correct pre-arm state so that
 *   path executes correctly, not that it bypasses it.
 */

import { describe, it, expect, vi, beforeEach } from 'vitest';
import { computeStartStagePose, STAGING_BACK_M } from './race-start.js';

// ---------------------------------------------------------------------------
// 1. computeStartStagePose — pure helper, no mocks needed
// ---------------------------------------------------------------------------

describe('computeStartStagePose', () => {
  it('returns null when gate0 is null or missing center', () => {
    expect(computeStartStagePose(null)).toBeNull();
    expect(computeStartStagePose({})).toBeNull();
    expect(computeStartStagePose({ center: null })).toBeNull();
  });

  it('places the drone STAGING_BACK_M behind gate 0 along its axis (yaw=0, facing north)', () => {
    // yaw=0 → axis = (sin0, cos0) = (0, 1); back-offset = (0, -STAGING_BACK_M)
    const gate0 = { center: [10, 20, 5], yaw_rad: 0 };
    const pose = computeStartStagePose(gate0);
    expect(pose).not.toBeNull();
    expect(pose.x).toBeCloseTo(10, 5);
    expect(pose.y).toBeCloseTo(20 - STAGING_BACK_M, 5);
    expect(pose.yaw_rad).toBeCloseTo(0, 5);
  });

  it('places the drone behind gate 0 along its axis for a rotated gate (yaw=π/2, facing east)', () => {
    // yaw=π/2 → axis = (sin(π/2), cos(π/2)) = (1, 0); back-offset = (-STAGING_BACK_M, 0)
    const yaw = Math.PI / 2;
    const gate0 = { center: [100, 50, 3], yaw_rad: yaw };
    const pose = computeStartStagePose(gate0);
    expect(pose).not.toBeNull();
    expect(pose.x).toBeCloseTo(100 - STAGING_BACK_M, 5);
    expect(pose.y).toBeCloseTo(50, 5);
    expect(pose.yaw_rad).toBeCloseTo(yaw, 5);
  });

  it('defaults yaw_rad to 0 when the gate has no yaw_rad', () => {
    const gate0 = { center: [5, 10, 2] }; // no yaw_rad
    const pose = computeStartStagePose(gate0);
    expect(pose).not.toBeNull();
    expect(pose.yaw_rad).toBeCloseTo(0, 5);
    expect(pose.y).toBeCloseTo(10 - STAGING_BACK_M, 5);
  });

  it('does not include Z — Z clamping to terrain/water surface is caller-side', () => {
    // computeStartStagePose returns only x, y, yaw_rad; Z is intentionally absent
    const gate0 = { center: [0, 0, 999], yaw_rad: 0 };
    const pose = computeStartStagePose(gate0);
    expect(pose).not.toBeNull();
    expect(Object.keys(pose)).not.toContain('z');
  });

  it('correctly offsets for a gate pointing south (yaw=π)', () => {
    // yaw=π → axis = (sin π, cos π) ≈ (0, -1); back-offset = (0, +STAGING_BACK_M)
    const yaw = Math.PI;
    const gate0 = { center: [0, 0, 0], yaw_rad: yaw };
    const pose = computeStartStagePose(gate0);
    expect(pose).not.toBeNull();
    expect(pose.x).toBeCloseTo(0, 4);
    expect(pose.y).toBeCloseTo(STAGING_BACK_M, 4);
    expect(pose.yaw_rad).toBeCloseTo(yaw, 5);
  });
});

// ---------------------------------------------------------------------------
// 2. handleActions({ quickRestartRace }) + stuck-arm ordering constraint
//    Uses the same mock harness as flight-actions.test.js.
// ---------------------------------------------------------------------------

// ── module mocks (same pattern as flight-actions.test.js) ──────────────────

const droneState = { armed: false, activeDroneId: 0, droneIds: [0] };

vi.mock('./drone-state.js', () => ({
  getSimRef: vi.fn(() => globalThis.__mockSim),
  getActiveDroneId: vi.fn(() => droneState.activeDroneId),
  isArmed: vi.fn(() => droneState.armed),
  setArmed: vi.fn((v) => { droneState.armed = v; }),
  getBaselineConfig: vi.fn(() => ({})),
  selectDrone: vi.fn(),
  spawnX: vi.fn(() => 0),
  spawnZ: vi.fn(() => 0),
  sortedDroneIds: vi.fn(() => droneState.droneIds),
  applyActiveConfig: vi.fn(),
  droneManagerCtx: { getDroneName: vi.fn(() => 'Quad') },
}));
vi.mock('./input.js', () => ({ cycleKeyboardFlightMode: vi.fn(), toggleKeyboardAirmode: vi.fn() }));
vi.mock('./tuning-panel.js', () => ({ toggleTuningPanel: vi.fn(), refreshTuningPanel: vi.fn() }));
vi.mock('./tune-store.js', () => ({ cycleActiveTune: vi.fn(() => null), applyTuneToConfig: vi.fn((c) => c) }));
vi.mock('./autotune-panel.js', () => ({ toggleAutotunePanel: vi.fn() }));
vi.mock('./autotune-runner.js', () => ({ runActiveTest: vi.fn() }));
vi.mock('./configurator-panel.js', () => ({ toggleConfiguratorPanel: vi.fn() }));
vi.mock('./drone-manager-panel.js', () => ({ toggleDroneManagerPanel: vi.fn(), MAX_DRONES: 9 }));
vi.mock('./sun-panel.js', () => ({ toggleSunPanel: vi.fn() }));
vi.mock('./telemetry-chart.js', () => ({ resetTelemetryChart: vi.fn() }));
vi.mock('./motor-audio.js', () => ({ enableMotorAudio: vi.fn(), toggleMotorAudio: vi.fn() }));
vi.mock('./status-banner.js', () => ({ flashBanner: vi.fn() }));
vi.mock('./osd.js', () => ({ toggleOsd: vi.fn(() => true), toggleHorizon: vi.fn(() => true), toggleCrosshair: vi.fn(() => true) }));
vi.mock('./minimap.js', () => ({ toggleMinimap: vi.fn(() => true) }));
vi.mock('./window-chrome.js', () => ({ toggleWindow: vi.fn() }));
vi.mock('./help-overlay.js', () => ({ toggleHelp: vi.fn() }));
vi.mock('./tutorial.js', () => ({ toggleTutorial: vi.fn() }));
vi.mock('./keymap-view.js', () => ({ toggleKeymapView: vi.fn() }));
vi.mock('./weather.js', () => ({ toggleWeatherPanel: vi.fn(), cycleWeather: vi.fn(() => 'Clear') }));
vi.mock('./settings-panel.js', () => ({ toggleSettingsPanel: vi.fn() }));
vi.mock('./capture.js', () => ({ captureScreenshot: vi.fn(() => true), toggleClipRecording: vi.fn(() => true) }));
vi.mock('./gate-editor.js', () => ({ toggleGateEditor: vi.fn() }));
vi.mock('./blackbox-viewer.js', () => ({ toggleBlackboxViewer: vi.fn() }));
vi.mock('./step-response-view.js', () => ({ toggleStepResponseView: vi.fn() }));
vi.mock('./spectral-view.js', () => ({ toggleSpectralView: vi.fn() }));
vi.mock('./ambient-audio.js', () => ({ enableAmbientAudio: vi.fn(), toggleAmbientAudio: vi.fn(() => true) }));
vi.mock('./wind-audio.js', () => ({ enableWindAudio: vi.fn(), toggleWindAudio: vi.fn(() => true) }));
vi.mock('./audio-mixer.js', () => ({ toggleAudioMixerPanel: vi.fn() }));
vi.mock('./audio-master.js', () => ({ toggleAudioMaster: vi.fn(() => true) }));
vi.mock('./ui-bus.js', () => ({ emitUiRefresh: vi.fn() }));
vi.mock('./photo-mode.js', () => ({ togglePhotoMode: vi.fn(() => true) }));
vi.mock('./replay-panel.js', () => ({ toggleReplayPanel: vi.fn() }));
vi.mock('./training.js', () => ({ startTraining: vi.fn(), stopTraining: vi.fn() }));
vi.mock('./player-profile.js', () => ({ showPlayerProfile: vi.fn() }));
vi.mock('./campaign-screen.js', () => ({ showCampaignScreen: vi.fn() }));
vi.mock('./cine-director.js', () => ({ triggerCineCapture: vi.fn() }));
vi.mock('./render-quality.js', () => ({
  toggleRqPresetPanel: vi.fn(),
  updateFpsBadge: vi.fn(),
  cycleRenderPreset: vi.fn(() => 'high'),
  lockAutoQuality: vi.fn(),
  setAutoQualityEnabled: vi.fn(),
  tickAutoQuality: vi.fn(() => null),
}));
vi.mock('./perf-meter.js', () => ({ getPerf: vi.fn(() => ({ renderFps: 60 })) }));
vi.mock('./feature-flags-panel.js', () => ({ toggleFeatureFlagsPanel: vi.fn() }));

// race-start.js is NOT mocked — it's pure logic; tests use the real module.
import { handleActions } from './flight-actions.js';
import { setActiveRaceStart, RaceStart, StartPhase } from './race-start.js';
import { emitUiRefresh } from './ui-bus.js';
import { setArmed } from './drone-state.js';

// ── test scaffolding ────────────────────────────────────────────────────────

function makeSim() {
  return {
    arm_drone: vi.fn(),
    disarm_drone: vi.fn(),
    reset_drone: vi.fn(),
    set_drone_position: vi.fn(),
    get_drone_state: vi.fn(() => ({ god_mode: false, turtle_mode: false })),
    set_god_mode: vi.fn(),
    set_turtle_mode: vi.fn(),
    repair_drone: vi.fn(),
    get_drone_config: vi.fn(() => ({ name: 'Quad' })),
    get_blackbox_frames: vi.fn(() => []),
    export_blackbox: vi.fn(() => new Uint8Array()),
  };
}

function makeCtx(over = {}) {
  return {
    renderer: { canvas: {}, render: vi.fn(), switchCamera: vi.fn(), cycleFpvFilter: vi.fn(() => 'sharp'), cycleCinePreset: vi.fn(() => 'Fly-by') },
    mapping: { auxNeedsSync: vi.fn(() => false) },
    loopState: { paused: false, predict: false },
    ghost: null,
    race: null,
    ...over,
  };
}

beforeEach(() => {
  vi.clearAllMocks();
  droneState.armed = false;
  droneState.activeDroneId = 0;
  droneState.droneIds = [0];
  globalThis.__mockSim = makeSim();
  globalThis.document = globalThis.document || {};
  globalThis.document.body = {
    _classes: new Set(),
    classList: {
      toggle(c) { if (globalThis.document.body._classes.has(c)) globalThis.document.body._classes.delete(c); else globalThis.document.body._classes.add(c); },
      contains: (c) => globalThis.document.body._classes.has(c),
    },
  };
  globalThis.window = globalThis.window || {};
  globalThis.performance = globalThis.performance || { now: () => 0 };
  setActiveRaceStart(null);
});

// ── dispatch tests ──────────────────────────────────────────────────────────

describe('handleActions — quickRestartRace dispatch', () => {
  it('calls window.fpvQuickRestartRace when the action fires and the function is registered', () => {
    const restart = vi.fn();
    globalThis.window.fpvQuickRestartRace = restart;

    handleActions({ quickRestartRace: true }, makeCtx());

    expect(restart).toHaveBeenCalledTimes(1);
  });

  it('does NOT throw when window.fpvQuickRestartRace is absent (guard present)', () => {
    globalThis.window.fpvQuickRestartRace = undefined;
    expect(() => handleActions({ quickRestartRace: true }, makeCtx())).not.toThrow();
  });

  it('does NOT call window.fpvQuickRestartRace when the action is falsy', () => {
    const restart = vi.fn();
    globalThis.window.fpvQuickRestartRace = restart;

    handleActions({ quickRestartRace: false }, makeCtx());

    expect(restart).not.toHaveBeenCalled();
  });

  it('emits a UI refresh when quickRestartRace fires (any truthy action triggers refresh)', () => {
    globalThis.window.fpvQuickRestartRace = vi.fn();

    handleActions({ quickRestartRace: true }, makeCtx());

    expect(emitUiRefresh).toHaveBeenCalled();
  });

  it('does NOT call window.fpvQuickRestartRace when only other actions fire', () => {
    const restart = vi.fn();
    globalThis.window.fpvQuickRestartRace = restart;

    handleActions({ togglePause: true }, makeCtx());

    expect(restart).not.toHaveBeenCalled();
  });
});

// ── stuck-arm ordering constraint after restart ─────────────────────────────
//
// The restart installs a fresh RaceStart in STAGING. The arm press that follows
// goes through flight-actions.js's toggleArm path: sim.arm_drone() FIRST,
// armNow() only on success. This is BUG-1 prevention (pinned by
// flight-actions.test.js). Here we verify the restart leaves things in the
// correct pre-arm state so that path runs correctly.

describe('quickRestartRace — stuck-arm ordering constraint', () => {
  it('a fresh RaceStart installed after restart begins in Staging — arm is locked until arm press', () => {
    // Simulate what window.fpvQuickRestartRace does: installs a fresh RaceStart.
    const freshStart = new RaceStart();
    setActiveRaceStart(freshStart);

    expect(freshStart.phase).toBe(StartPhase.STAGING);
    expect(freshStart.isStaging).toBe(true);
    expect(freshStart.canArm()).toBe(false); // locked until armNow() fires
  });

  it('arm press after restart: sim.arm_drone fires first, then phase advances to Armed (correct ordering)', () => {
    // Install a fresh Staging RaceStart (mirrors what the restart does).
    const freshStart = new RaceStart();
    setActiveRaceStart(freshStart);
    droneState.armed = false;

    // Pilot presses arm — flight-actions toggleArm path handles this.
    handleActions({ toggleArm: true }, makeCtx());

    // 1. sim.arm_drone() must have been called (first, before armNow).
    expect(globalThis.__mockSim.arm_drone).toHaveBeenCalledWith(0);
    // 2. Phase advanced to Armed (armNow fired AFTER the successful sim arm).
    expect(freshStart.phase).toBe(StartPhase.ARMED);
  });

  it('if sim.arm_drone throws after restart, phase stays Staging — no stuck-arm', () => {
    // Install fresh Staging state (restart).
    const freshStart = new RaceStart();
    setActiveRaceStart(freshStart);
    droneState.armed = false;
    globalThis.__mockSim.arm_drone.mockImplementation(() => { throw new Error('sim fail'); });

    // Arm press — must not throw to caller.
    expect(() => handleActions({ toggleArm: true }, makeCtx())).not.toThrow();

    // Phase MUST NOT have advanced — armNow only fires when sim succeeds.
    expect(freshStart.phase).toBe(StartPhase.STAGING);
    // JS armed state must stay false — no desync.
    expect(setArmed).not.toHaveBeenCalledWith(true);
  });

  it('a second restart after DQ clears the DQ flag (fresh RaceStart has no carry-over)', () => {
    // First heat: pilot gets DQ'd.
    const firstStart = new RaceStart();
    firstStart.armNow(0);
    firstStart.dq = true;
    setActiveRaceStart(firstStart);
    expect(firstStart.canArm()).toBe(false);

    // Quick-restart installs a FRESH RaceStart — no DQ carry-over.
    const freshStart = new RaceStart();
    setActiveRaceStart(freshStart);

    expect(freshStart.dq).toBe(false);
    // Back in Staging: canArm is false because we haven't called armNow yet,
    // but NOT because of DQ.
    expect(freshStart.dq).toBe(false);
    expect(freshStart.phase).toBe(StartPhase.STAGING);
  });
});
