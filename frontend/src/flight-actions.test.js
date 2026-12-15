/**
 * flight-actions.test.js — behavior-pinning tests for handleActions
 *
 * handleActions() is the discrete-action dispatch hub: given a merged
 * keyboard+gamepad action map and a ctx { renderer, mapping, loopState, ... },
 * it fires one side effect per truthy action. It guards every sim call, so it
 * is testable without real WASM by mocking drone-state's getSimRef() and the
 * many side-effect modules it imports.
 *
 * These tests pin CURRENT behavior. They do not change flight-actions.js.
 * Each imported module is mocked so the test stays in the Node environment
 * (no three.js / WASM / heavy DOM construction at import time).
 */

import { describe, it, expect, vi, beforeEach } from 'vitest';

// ---------------------------------------------------------------------------
// Module mocks — every import of flight-actions.js is stubbed. We keep handles
// to the ones we assert on via the import-after-mock pattern below.
// ---------------------------------------------------------------------------

// drone-state.js — the central state seam. getSimRef() returns our mock sim.
const droneState = {
  armed: false,
  activeDroneId: 0,
  droneIds: [0, 1, 2],
};
vi.mock('./drone-state.js', () => ({
  getSimRef: vi.fn(() => globalThis.__mockSim),
  getActiveDroneId: vi.fn(() => droneState.activeDroneId),
  isArmed: vi.fn(() => droneState.armed),
  setArmed: vi.fn((v) => { droneState.armed = v; }),
  getBaselineConfig: vi.fn(() => ({})),
  selectDrone: vi.fn((id) => { droneState.activeDroneId = id; }),
  spawnX: vi.fn(() => 10),
  spawnZ: vi.fn(() => 20),
  sortedDroneIds: vi.fn(() => droneState.droneIds),
  applyActiveConfig: vi.fn(),
  droneManagerCtx: { getDroneName: vi.fn(() => 'Quad') },
}));

vi.mock('./input.js', () => ({
  cycleKeyboardFlightMode: vi.fn(),
  toggleKeyboardAirmode: vi.fn(),
}));
vi.mock('./tuning-panel.js', () => ({
  toggleTuningPanel: vi.fn(),
  refreshTuningPanel: vi.fn(),
}));
vi.mock('./tune-store.js', () => ({
  cycleActiveTune: vi.fn(() => null),
  applyTuneToConfig: vi.fn((cfg) => cfg),
}));
vi.mock('./autotune-panel.js', () => ({ toggleAutotunePanel: vi.fn() }));
vi.mock('./autotune-runner.js', () => ({ runActiveTest: vi.fn() }));
vi.mock('./configurator-panel.js', () => ({ toggleConfiguratorPanel: vi.fn() }));
vi.mock('./drone-manager-panel.js', () => ({
  toggleDroneManagerPanel: vi.fn(),
  MAX_DRONES: 9,
}));
vi.mock('./sun-panel.js', () => ({ toggleSunPanel: vi.fn() }));
vi.mock('./telemetry-chart.js', () => ({ resetTelemetryChart: vi.fn() }));
vi.mock('./motor-audio.js', () => ({
  enableMotorAudio: vi.fn(),
  toggleMotorAudio: vi.fn(),
}));
vi.mock('./status-banner.js', () => ({ flashBanner: vi.fn() }));
vi.mock('./osd.js', () => ({
  toggleOsd: vi.fn(() => true),
  toggleHorizon: vi.fn(() => true),
  toggleCrosshair: vi.fn(() => true),
}));
vi.mock('./minimap.js', () => ({ toggleMinimap: vi.fn(() => true) }));
vi.mock('./window-chrome.js', () => ({ toggleWindow: vi.fn() }));
vi.mock('./help-overlay.js', () => ({ toggleHelp: vi.fn() }));
vi.mock('./tutorial.js', () => ({ toggleTutorial: vi.fn() }));
vi.mock('./keymap-view.js', () => ({ toggleKeymapView: vi.fn() }));
vi.mock('./weather.js', () => ({
  toggleWeatherPanel: vi.fn(),
  cycleWeather: vi.fn(() => 'Storm'),
}));
vi.mock('./settings-panel.js', () => ({ toggleSettingsPanel: vi.fn() }));
vi.mock('./capture.js', () => ({
  captureScreenshot: vi.fn(() => true),
  toggleClipRecording: vi.fn(() => true),
}));
vi.mock('./gate-editor.js', () => ({ toggleGateEditor: vi.fn() }));
vi.mock('./blackbox-viewer.js', () => ({ toggleBlackboxViewer: vi.fn() }));
vi.mock('./step-response-view.js', () => ({ toggleStepResponseView: vi.fn() }));
vi.mock('./spectral-view.js', () => ({ toggleSpectralView: vi.fn() }));
vi.mock('./ambient-audio.js', () => ({
  enableAmbientAudio: vi.fn(),
  toggleAmbientAudio: vi.fn(() => true),
}));
vi.mock('./wind-audio.js', () => ({
  enableWindAudio: vi.fn(),
  toggleWindAudio: vi.fn(() => true),
}));
vi.mock('./audio-mixer.js', () => ({ toggleAudioMixerPanel: vi.fn() }));
vi.mock('./audio-master.js', () => ({ toggleAudioMaster: vi.fn(() => true) }));
vi.mock('./ui-bus.js', () => ({ emitUiRefresh: vi.fn() }));
vi.mock('./photo-mode.js', () => ({ togglePhotoMode: vi.fn(() => true) }));
vi.mock('./replay-panel.js', () => ({ toggleReplayPanel: vi.fn() }));
vi.mock('./training.js', () => ({
  startTraining: vi.fn(),
  stopTraining: vi.fn(),
}));
vi.mock('./player-profile.js', () => ({ showPlayerProfile: vi.fn() }));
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

// ---------------------------------------------------------------------------
// Import the module under test AND the mocked deps we assert on.
// ---------------------------------------------------------------------------
import { handleActions } from './flight-actions.js';
import {
  getSimRef, isArmed, setArmed, selectDrone, sortedDroneIds,
} from './drone-state.js';
import { enableMotorAudio, toggleMotorAudio } from './motor-audio.js';
import { enableAmbientAudio } from './ambient-audio.js';
import { enableWindAudio } from './wind-audio.js';
import { flashBanner } from './status-banner.js';
import { toggleHorizon } from './osd.js';
import { emitUiRefresh } from './ui-bus.js';
import { resetTelemetryChart } from './telemetry-chart.js';
import { updateFpsBadge, tickAutoQuality } from './render-quality.js';
// race-start.js is NOT mocked — it's pure logic with no DOM/wasm. These tests
// drive the REAL RaceStart through the singleton accessor so they pin the true
// flight-actions ↔ race-start contract (the "stuck arm" desync was an integration
// bug between the two, invisible to either module's own unit tests).
import { RaceStart, StartPhase, setActiveRaceStart } from './race-start.js';

// ---------------------------------------------------------------------------
// Test scaffolding
// ---------------------------------------------------------------------------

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

function makeRenderer() {
  return {
    canvas: {},
    render: vi.fn(),
    switchCamera: vi.fn(),
    cycleFpvFilter: vi.fn(() => 'sharp'),
    cycleCinePreset: vi.fn(() => 'Fly-by'),
  };
}

function makeCtx(over = {}) {
  return {
    renderer: makeRenderer(),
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
  droneState.droneIds = [0, 1, 2];
  globalThis.__mockSim = makeSim();
  // body.classList for toggleHud
  globalThis.document = globalThis.document || {};
  globalThis.document.body = {
    _classes: new Set(),
    classList: {
      toggle(c) {
        if (globalThis.document.body._classes.has(c)) globalThis.document.body._classes.delete(c);
        else globalThis.document.body._classes.add(c);
      },
      contains: (c) => globalThis.document.body._classes.has(c),
    },
  };
  globalThis.window = globalThis.window || {};
  globalThis.performance = globalThis.performance || { now: () => 0 };
  setActiveRaceStart(null); // default: free-fly (no active race start)
});

// ---------------------------------------------------------------------------
// toggleArm — arm / disarm path
// ---------------------------------------------------------------------------

describe('handleActions — toggleArm', () => {
  it('arms the active drone, enables audio engines, when currently disarmed', () => {
    droneState.armed = false;
    const ctx = makeCtx();
    handleActions({ toggleArm: true }, ctx);

    expect(setArmed).toHaveBeenCalledWith(true);
    expect(getSimRef().arm_drone).toHaveBeenCalledWith(0);
    expect(enableMotorAudio).toHaveBeenCalled();
    expect(enableAmbientAudio).toHaveBeenCalled();
    expect(enableWindAudio).toHaveBeenCalled();
    expect(getSimRef().disarm_drone).not.toHaveBeenCalled();
  });

  it('blocks high throttle on arm but still allows an immediate disarm', () => {
    droneState.armed = false;
    handleActions({ toggleArm: true }, makeCtx({ throttle: 0.8 }));
    expect(getSimRef().arm_drone).not.toHaveBeenCalled();
    expect(flashBanner).toHaveBeenCalledWith('arm-throttle', expect.stringContaining('throttle'));
    handleActions({ toggleArm: true }, makeCtx({ throttle: 0.02 }));
    expect(isArmed()).toBe(true);
    handleActions({ toggleArm: true }, makeCtx({ throttle: 1 }));
    expect(isArmed()).toBe(false);
  });

  it('flashes the aux-sync banner when arming and the mode switch needs syncing', () => {
    droneState.armed = false;
    const ctx = makeCtx({ mapping: { auxNeedsSync: vi.fn(() => true) } });
    handleActions({ toggleArm: true }, ctx);

    expect(flashBanner).toHaveBeenCalledWith('aux-sync', expect.stringContaining('mode switch'));
  });

  it('does NOT flash the aux-sync banner when the switch is already synced', () => {
    droneState.armed = false;
    handleActions({ toggleArm: true }, makeCtx());
    expect(flashBanner).not.toHaveBeenCalledWith('aux-sync', expect.anything());
  });

  it('disarms the active drone and does not re-enable audio when currently armed', () => {
    droneState.armed = true;
    const ctx = makeCtx();
    handleActions({ toggleArm: true }, ctx);

    expect(setArmed).toHaveBeenCalledWith(false);
    expect(getSimRef().disarm_drone).toHaveBeenCalledWith(0);
    expect(getSimRef().arm_drone).not.toHaveBeenCalled();
    expect(enableMotorAudio).not.toHaveBeenCalled();
  });

  // --- JS↔sim desync guard: the sim call must succeed before JS state flips --
  it('does NOT mark armed or enable audio when sim.arm_drone throws', () => {
    droneState.armed = false;
    const sim = getSimRef();
    sim.arm_drone.mockImplementation(() => { throw new Error('Drone not found'); });

    // Must not throw out of the handler (no outer try/catch in the loop).
    expect(() => handleActions({ toggleArm: true }, makeCtx())).not.toThrow();

    // JS state stays disarmed — mirrors the sim, which never armed.
    expect(setArmed).not.toHaveBeenCalledWith(true);
    expect(enableMotorAudio).not.toHaveBeenCalled();
    expect(enableAmbientAudio).not.toHaveBeenCalled();
    expect(enableWindAudio).not.toHaveBeenCalled();
  });

  it('does NOT clear armed when sim.disarm_drone throws', () => {
    droneState.armed = true;
    const sim = getSimRef();
    sim.disarm_drone.mockImplementation(() => { throw new Error('Drone not found'); });

    expect(() => handleActions({ toggleArm: true }, makeCtx())).not.toThrow();

    // JS state stays armed — the sim craft is still armed, so JS must agree.
    expect(setArmed).not.toHaveBeenCalledWith(false);
  });

  it('still continues the per-frame work after a failed arm (no early return)', () => {
    droneState.armed = false;
    const sim = getSimRef();
    sim.arm_drone.mockImplementation(() => { throw new Error('boom'); });

    handleActions({ toggleArm: true }, makeCtx());

    // Per-frame FPS badge / auto-quality tick run regardless of the arm failure.
    expect(updateFpsBadge).toHaveBeenCalled();
    expect(tickAutoQuality).toHaveBeenCalled();
  });
});

// ---------------------------------------------------------------------------
// toggleArm under an active race start — the "stuck arm" desync (BUG 1)
// ---------------------------------------------------------------------------

describe('handleActions — toggleArm with an active race start', () => {
  it('first arm press during Staging arms the sim AND advances the start to Armed', () => {
    droneState.armed = false;
    const rs = new RaceStart();
    setActiveRaceStart(rs);
    expect(rs.phase).toBe(StartPhase.STAGING);

    handleActions({ toggleArm: true }, makeCtx());

    // The sim actually armed and JS mirrors it…
    expect(getSimRef().arm_drone).toHaveBeenCalledWith(0);
    expect(setArmed).toHaveBeenCalledWith(true);
    // …and the race promoted out of Staging (random hold + tone now scheduled).
    expect(rs.phase).toBe(StartPhase.ARMED);
  });

  it('does NOT advance the race phase when the sim arm fails — no clock-vs-disarmed desync', () => {
    // This is the core of BUG 1: the OLD code called armNow() BEFORE the sim
    // arm, so a failed arm left the start running (Armed→tone→Live) while the
    // craft sat disarmed on the pad, with no recovery. The phase MUST stay in
    // Staging so the next press can retry.
    droneState.armed = false;
    const rs = new RaceStart();
    setActiveRaceStart(rs);
    getSimRef().arm_drone.mockImplementation(() => { throw new Error('Drone not found'); });

    expect(() => handleActions({ toggleArm: true }, makeCtx())).not.toThrow();

    expect(setArmed).not.toHaveBeenCalledWith(true); // JS stayed disarmed
    expect(rs.phase).toBe(StartPhase.STAGING);        // race did NOT start

    // Retry: arm now succeeds → both the sim arms and the race advances.
    getSimRef().arm_drone.mockReset();
    handleActions({ toggleArm: true }, makeCtx());
    expect(getSimRef().arm_drone).toHaveBeenCalledWith(0);
    expect(rs.phase).toBe(StartPhase.ARMED);
  });

  it('blocks arming and flashes a DQ banner when the start is disqualified', () => {
    droneState.armed = false;
    const rs = new RaceStart();
    rs.armNow(0);
    rs.dq = true; // disqualified mid-heat
    setActiveRaceStart(rs);

    handleActions({ toggleArm: true }, makeCtx());

    expect(getSimRef().arm_drone).not.toHaveBeenCalled();
    expect(setArmed).not.toHaveBeenCalledWith(true);
    expect(flashBanner).toHaveBeenCalledWith('race-armlock', expect.stringContaining('DISQUALIFIED'));
  });

  it('re-arm after a sim disarm works while the start is Live (canArm true past Staging)', () => {
    // Past Staging, canArm() is true: a pilot who disarmed can re-arm freely
    // (the only block past Staging is a DQ). armNow() is a no-op here.
    droneState.armed = false;
    const rs = new RaceStart();
    rs.armNow(0);
    rs._phase = StartPhase.LIVE; // track open
    setActiveRaceStart(rs);

    handleActions({ toggleArm: true }, makeCtx());

    expect(getSimRef().arm_drone).toHaveBeenCalledWith(0);
    expect(setArmed).toHaveBeenCalledWith(true);
    expect(rs.phase).toBe(StartPhase.LIVE); // unchanged
  });
});

// ---------------------------------------------------------------------------
// togglePause — loopState flip
// ---------------------------------------------------------------------------

describe('handleActions — togglePause', () => {
  it('flips loopState.paused from false to true', () => {
    const ctx = makeCtx({ loopState: { paused: false, predict: false } });
    handleActions({ togglePause: true }, ctx);
    expect(ctx.loopState.paused).toBe(true);
  });

  it('flips loopState.paused from true to false', () => {
    const ctx = makeCtx({ loopState: { paused: true, predict: false } });
    handleActions({ togglePause: true }, ctx);
    expect(ctx.loopState.paused).toBe(false);
  });

  it('leaves loopState.paused untouched when the action is absent', () => {
    const ctx = makeCtx({ loopState: { paused: false, predict: false } });
    handleActions({ togglePause: false }, ctx);
    expect(ctx.loopState.paused).toBe(false);
  });
});

// ---------------------------------------------------------------------------
// toggleHud — body class toggle
// ---------------------------------------------------------------------------

describe('handleActions — toggleHud', () => {
  it('toggles the hud-hidden body class on', () => {
    handleActions({ toggleHud: true }, makeCtx());
    expect(globalThis.document.body.classList.contains('hud-hidden')).toBe(true);
  });

  it('toggles the hud-hidden body class back off on a second call', () => {
    globalThis.document.body.classList.toggle('hud-hidden'); // start hidden
    handleActions({ toggleHud: true }, makeCtx());
    expect(globalThis.document.body.classList.contains('hud-hidden')).toBe(false);
  });
});

// ---------------------------------------------------------------------------
// cycleFpvFilter — renderer cycle + banner
// ---------------------------------------------------------------------------

describe('handleActions — cycleFpvFilter', () => {
  it('cycles the renderer FPV filter and flashes the uppercased name', () => {
    const ctx = makeCtx();
    handleActions({ cycleFpvFilter: true }, ctx);
    expect(ctx.renderer.cycleFpvFilter).toHaveBeenCalled();
    expect(flashBanner).toHaveBeenCalledWith('fpv-filter', 'FPV filter: SHARP');
  });
});

// ---------------------------------------------------------------------------
// toggleHorizon — OSD toggle + banner reflecting returned state
// ---------------------------------------------------------------------------

describe('handleActions — toggleHorizon', () => {
  it('flashes ON when toggleHorizon returns true', () => {
    toggleHorizon.mockReturnValueOnce(true);
    handleActions({ toggleHorizon: true }, makeCtx());
    expect(flashBanner).toHaveBeenCalledWith('osd-horizon', 'Horizon ON');
  });

  it('flashes OFF when toggleHorizon returns false', () => {
    toggleHorizon.mockReturnValueOnce(false);
    handleActions({ toggleHorizon: true }, makeCtx());
    expect(flashBanner).toHaveBeenCalledWith('osd-horizon', 'Horizon OFF');
  });
});

// ---------------------------------------------------------------------------
// reset — reset_drone + reposition + disarm + chart reset
// ---------------------------------------------------------------------------

describe('handleActions — reset', () => {
  it('resets the drone, repositions it to spawn, disarms, and resets the chart', () => {
    droneState.activeDroneId = 0;
    const ctx = makeCtx();
    handleActions({ reset: true }, ctx);

    const sim = getSimRef();
    expect(sim.reset_drone).toHaveBeenCalledWith(0);
    expect(sim.set_drone_position).toHaveBeenCalledWith(0, 10, 0, 20); // spawnX, 0, spawnZ
    expect(setArmed).toHaveBeenCalledWith(false);
    expect(resetTelemetryChart).toHaveBeenCalled();
  });
});

// ---------------------------------------------------------------------------
// selectDrone — number-key drone switching (processed before arm/reset)
// ---------------------------------------------------------------------------

describe('handleActions — selectDrone', () => {
  it('selects the i-th drone in sorted order when selectDrone{i} fires', () => {
    droneState.droneIds = [5, 7, 9];
    handleActions({ selectDrone1: true }, makeCtx());
    expect(sortedDroneIds).toHaveBeenCalled();
    expect(selectDrone).toHaveBeenCalledWith(7); // index 1 → id 7
  });

  it('ignores a selection index beyond the live drone count', () => {
    droneState.droneIds = [5]; // only one drone
    handleActions({ selectDrone3: true }, makeCtx());
    expect(selectDrone).not.toHaveBeenCalled();
  });

  it('selects the newly chosen drone BEFORE arming, so arm acts on it', () => {
    // selectDrone updates the mocked activeDroneId; arm should target the new id.
    droneState.droneIds = [5, 7, 9];
    droneState.armed = false;
    handleActions({ selectDrone2: true, toggleArm: true }, makeCtx());
    expect(selectDrone).toHaveBeenCalledWith(9);
    expect(getSimRef().arm_drone).toHaveBeenCalledWith(9);
  });
});

// ---------------------------------------------------------------------------
// god / turtle mode — read-then-invert via sim
// ---------------------------------------------------------------------------

describe('handleActions — toggleGodMode / toggleTurtleMode', () => {
  it('inverts god_mode read from sim state', () => {
    const sim = getSimRef();
    sim.get_drone_state.mockReturnValueOnce({ god_mode: false, turtle_mode: false });
    handleActions({ toggleGodMode: true }, makeCtx());
    expect(sim.set_god_mode).toHaveBeenCalledWith(0, true);
  });

  it('inverts turtle_mode read from sim state', () => {
    const sim = getSimRef();
    sim.get_drone_state.mockReturnValueOnce({ god_mode: false, turtle_mode: true });
    handleActions({ toggleTurtleMode: true }, makeCtx());
    expect(sim.set_turtle_mode).toHaveBeenCalledWith(0, false);
  });
});

// ---------------------------------------------------------------------------
// audio toggles — motor bus + master mute banner
// ---------------------------------------------------------------------------

describe('handleActions — audio toggles', () => {
  it('toggles the motor audio bus on toggleAudio', () => {
    handleActions({ toggleAudio: true }, makeCtx());
    expect(toggleMotorAudio).toHaveBeenCalled();
  });
});

// ---------------------------------------------------------------------------
// per-frame unconditional work + emitUiRefresh gating
// ---------------------------------------------------------------------------

describe('handleActions — per-frame work and ui refresh gating', () => {
  it('always updates the FPS badge and ticks auto-quality, even with no actions', () => {
    handleActions({}, makeCtx());
    expect(updateFpsBadge).toHaveBeenCalled();
    expect(tickAutoQuality).toHaveBeenCalled();
  });

  it('does NOT emit a ui refresh when no action fired', () => {
    handleActions({}, makeCtx());
    expect(emitUiRefresh).not.toHaveBeenCalled();
  });

  it('does NOT emit a ui refresh when all actions are falsy', () => {
    handleActions({ togglePause: false, toggleHud: false }, makeCtx());
    expect(emitUiRefresh).not.toHaveBeenCalled();
  });

  it('emits a ui refresh when at least one action fired', () => {
    handleActions({ togglePause: true }, makeCtx());
    expect(emitUiRefresh).toHaveBeenCalled();
  });

  it('flashes the auto-quality banner only when tickAutoQuality returns a level', () => {
    tickAutoQuality.mockReturnValueOnce('Low');
    handleActions({}, makeCtx());
    expect(flashBanner).toHaveBeenCalledWith('auto-quality', 'Auto-quality → Low');
  });
});
