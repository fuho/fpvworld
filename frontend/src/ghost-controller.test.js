// Tests for GhostController — the stateful shell the game loop drives.
//
// Strategy: stub status-banner (DOM side-effect) and inject a minimal renderer
// stub + storage stub so every test is pure and deterministic.
//
// `onActiveState(state, now)` takes `now` as an explicit arg (the caller's
// performance.now() value), so most tests pass a numeric clock directly rather
// than fighting the real performance.now().
//
// `toggleRecording()` internally calls performance.now() to seed newBuffer, so
// we patch globalThis.performance once at the top of the file and restore it
// after each test.

import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';

// Mock status-banner before importing ghost.js — same pattern as cine-director.test.js.
vi.mock('./status-banner.js', () => ({ flashBanner: vi.fn() }));

import { GhostController, newBuffer, appendSample, poseFromState } from './ghost.js';
import { flashBanner } from './status-banner.js';

// ---------------------------------------------------------------------------
// Helpers
// ---------------------------------------------------------------------------

const Q0 = { x: 0, y: 0, z: 0, w: 1 };

function makeState(x = 0, y = 0, z = 0, q = Q0) {
  return { position: { x, y, z }, orientation: q };
}

/** In-memory storage stub — isolated per test to avoid cross-test bleed. */
function memStore(initial = {}) {
  const m = { ...initial };
  return {
    getItem: (k) => (k in m ? m[k] : null),
    setItem: (k, v) => { m[k] = String(v); },
    removeItem: (k) => { delete m[k]; },
    clear: () => { for (const k of Object.keys(m)) delete m[k]; },
  };
}

/**
 * Build a minimal renderer stub. Only the three methods GhostController calls
 * on deps.renderer are present.
 */
function makeRenderer() {
  return {
    addGhostDrone: vi.fn(() => true),
    removeGhostDrone: vi.fn(),
    updateGhostPose: vi.fn(),
  };
}

/**
 * Build a minimal deps object for GhostController.
 * `storage` is injected via a monkey-patched approach: we override
 * globalThis.localStorage temporarily in tests that care about persistence,
 * OR pass a storage arg to loadRuns/saveRuns directly from helpers.
 */
function makeDeps(overrides = {}) {
  return {
    renderer: makeRenderer(),
    getActiveDroneId: vi.fn(() => 'drone-1'),
    getDroneName: vi.fn(() => 'TestDrone'),
    ...overrides,
  };
}

/**
 * Build a straight-line samples array with `n` poses, each `dt` seconds apart.
 * Returns a plain Array (not a newBuffer) so it can be used as `bestRun` data.
 */
function lineRun(n, dt = 0.02, speed = 1) {
  const buf = newBuffer(0);
  for (let k = 0; k < n; k++) {
    const t = k * dt;
    appendSample(buf, poseFromState(makeState(speed * t, 0, 0), t), dt - 1e-9);
  }
  return buf;
}

// ---------------------------------------------------------------------------
// Shared setup — clear mocks and stub performance.now before each test.
// ---------------------------------------------------------------------------

let origPerformance;
beforeEach(() => {
  vi.clearAllMocks();
  // Stub performance.now so toggleRecording() gets a deterministic seed.
  origPerformance = globalThis.performance;
  globalThis.performance = { now: vi.fn(() => 1000) }; // always returns 1 s
  // Reset global localStorage stub (provided by test-setup.js) between tests.
  globalThis.localStorage.clear();
});

afterEach(() => {
  globalThis.performance = origPerformance;
});

// ---------------------------------------------------------------------------
// Constructor
// ---------------------------------------------------------------------------

describe('GhostController constructor', () => {
  it('initialises with recording and playing false', () => {
    const gc = new GhostController(makeDeps());
    expect(gc.recording).toBe(false);
    expect(gc.playing).toBe(false);
  });

  it('initialises buffer to null', () => {
    const gc = new GhostController(makeDeps());
    expect(gc.buffer).toBeNull();
  });

  it('defaults courseName to "default"', () => {
    const gc = new GhostController(makeDeps());
    expect(gc.courseName).toBe('default');
  });

  it('exposes deps on this.deps', () => {
    const deps = makeDeps();
    const gc = new GhostController(deps);
    expect(gc.deps).toBe(deps);
  });

  it('loads runs for the default course on construction (null when store empty)', () => {
    const gc = new GhostController(makeDeps());
    expect(gc.lastSavedRuns).toEqual({ last: null, best: null });
  });
});

// ---------------------------------------------------------------------------
// setCourseName
// ---------------------------------------------------------------------------

describe('setCourseName', () => {
  it('updates courseName', () => {
    const gc = new GhostController(makeDeps());
    gc.setCourseName('Azores Loop');
    expect(gc.courseName).toBe('Azores Loop');
  });

  it('is idempotent — calling with the same name is a no-op', () => {
    const gc = new GhostController(makeDeps());
    gc.setCourseName('default'); // already default
    expect(gc.courseName).toBe('default');
    // lastSavedRuns should not change (still null/null from empty store)
    expect(gc.lastSavedRuns).toEqual({ last: null, best: null });
  });

  it('reloads runs from storage for the new course', () => {
    // Pre-populate storage for a different course.
    const samples = lineRun(5, 0.02, 1);
    const run = { droneName: 'x', duration: 0.08, distance: 0.08, samples };
    globalThis.localStorage.setItem(
      'ghost_runs_v2:Desert Course',
      JSON.stringify({ last: run, best: run }),
    );
    const gc = new GhostController(makeDeps());
    gc.setCourseName('Desert Course');
    expect(gc.lastSavedRuns.last).not.toBeNull();
    expect(gc.lastSavedRuns.best).not.toBeNull();
  });

  it('treats null/undefined name as "default"', () => {
    const gc = new GhostController(makeDeps());
    gc.setCourseName('Other Course');
    gc.setCourseName(null);
    expect(gc.courseName).toBe('default');
  });

  it('stops active playback when switching courses', () => {
    const deps = makeDeps();
    const gc = new GhostController(deps);
    // Manually put controller in playing state.
    gc.playing = true;
    gc.playRun = lineRun(5);
    gc.setCourseName('New Course');
    expect(gc.playing).toBe(false);
    expect(deps.renderer.removeGhostDrone).toHaveBeenCalled();
  });

  it('does NOT stop playback when course name is unchanged', () => {
    const deps = makeDeps();
    const gc = new GhostController(deps);
    gc.playing = true;
    gc.playRun = lineRun(5);
    gc.setCourseName('default'); // same as current
    expect(gc.playing).toBe(true); // still playing
    expect(deps.renderer.removeGhostDrone).not.toHaveBeenCalled();
  });
});

// ---------------------------------------------------------------------------
// bestRun / lastRun
// ---------------------------------------------------------------------------

describe('bestRun / lastRun', () => {
  it('bestRun returns null when no best is stored', () => {
    const gc = new GhostController(makeDeps());
    expect(gc.bestRun()).toBeNull();
  });

  it('lastRun returns null when no last is stored', () => {
    const gc = new GhostController(makeDeps());
    expect(gc.lastRun()).toBeNull();
  });

  it('bestRun returns samples after a best run is set', () => {
    const samples = lineRun(5, 0.02, 1);
    const gc = new GhostController(makeDeps());
    gc.lastSavedRuns.best = { droneName: 'x', samples };
    expect(gc.bestRun()).toBe(samples);
  });

  it('lastRun returns samples after a last run is set', () => {
    const samples = lineRun(5, 0.02, 1);
    const gc = new GhostController(makeDeps());
    gc.lastSavedRuns.last = { droneName: 'x', samples };
    expect(gc.lastRun()).toBe(samples);
  });
});

// ---------------------------------------------------------------------------
// onActiveState — recording path
// ---------------------------------------------------------------------------

describe('onActiveState — recording path', () => {
  it('does nothing to buffer when recording is false', () => {
    const gc = new GhostController(makeDeps());
    gc.buffer = newBuffer(0);
    gc.onActiveState(makeState(1, 2, 3), 1000);
    expect(gc.buffer).toHaveLength(0); // no sample appended
  });

  it('records a sample when recording is true and buffer exists', () => {
    const gc = new GhostController(makeDeps());
    gc.recording = true;
    gc.buffer = newBuffer(0.5); // startTime = 0.5 s
    // Pass now = 1000 ms → t = 1.0 s inside ghost.js
    gc.onActiveState(makeState(1, 0, 0), 1000);
    expect(gc.buffer).toHaveLength(1);
  });

  it('skips recording when state is invalid (no position)', () => {
    const gc = new GhostController(makeDeps());
    gc.recording = true;
    gc.buffer = newBuffer(0);
    gc.onActiveState({}, 1000); // missing position + orientation
    expect(gc.buffer).toHaveLength(0);
  });

  it('skips recording when state is null', () => {
    const gc = new GhostController(makeDeps());
    gc.recording = true;
    gc.buffer = newBuffer(0);
    gc.onActiveState(null, 1000);
    expect(gc.buffer).toHaveLength(0);
  });

  it('accumulates multiple samples as the clock advances', () => {
    const gc = new GhostController(makeDeps());
    gc.recording = true;
    gc.buffer = newBuffer(0);
    // Advance time well past the 20 ms min-dt between samples.
    for (let i = 0; i < 5; i++) {
      gc.onActiveState(makeState(i * 0.1, 0, 0), i * 100); // 100 ms apart
    }
    expect(gc.buffer.length).toBeGreaterThanOrEqual(2);
  });
});

// ---------------------------------------------------------------------------
// onActiveState — playback path
// ---------------------------------------------------------------------------

describe('onActiveState — playback path', () => {
  it('calls renderer.updateGhostPose when playing', () => {
    const deps = makeDeps();
    const gc = new GhostController(deps);
    gc.playing = true;
    gc.playRun = lineRun(10, 0.05, 1);
    gc.playStartMs = 0;
    gc.onActiveState(makeState(), 100); // now = 100 ms → t = 0.1 s
    expect(deps.renderer.updateGhostPose).toHaveBeenCalledOnce();
    const pose = deps.renderer.updateGhostPose.mock.calls[0][0];
    expect(pose).not.toBeNull();
    expect(pose).toHaveProperty('position');
    expect(pose).toHaveProperty('orientation');
  });

  it('does not call renderer.updateGhostPose when not playing', () => {
    const deps = makeDeps();
    const gc = new GhostController(deps);
    gc.playing = false;
    gc.onActiveState(makeState(), 100);
    expect(deps.renderer.updateGhostPose).not.toHaveBeenCalled();
  });

  it('loops the ghost replay when time exceeds run duration', () => {
    const deps = makeDeps();
    const gc = new GhostController(deps);
    gc.playing = true;
    gc.playRun = lineRun(5, 0.1, 1); // 0.4 s duration
    gc.playStartMs = 0;
    // now = 1500 ms → t = 1.5 s which mod 0.4 ≈ 0.3 s (still within the run)
    gc.onActiveState(makeState(), 1500);
    expect(deps.renderer.updateGhostPose).toHaveBeenCalled();
    const pose = deps.renderer.updateGhostPose.mock.calls[0][0];
    expect(pose).not.toBeNull();
  });
});

// ---------------------------------------------------------------------------
// toggleRecording
// ---------------------------------------------------------------------------

describe('toggleRecording', () => {
  it('starts recording (recording = true, buffer allocated)', () => {
    const gc = new GhostController(makeDeps());
    gc.toggleRecording();
    expect(gc.recording).toBe(true);
    expect(gc.buffer).not.toBeNull();
    expect(flashBanner).toHaveBeenCalledWith('ghost', expect.stringContaining('recording'));
  });

  it('stops recording and clears buffer on second call', () => {
    const gc = new GhostController(makeDeps());
    gc.toggleRecording(); // start
    gc.toggleRecording(); // stop (too short to save — < 2 samples)
    expect(gc.recording).toBe(false);
    expect(gc.buffer).toBeNull();
  });

  it('flashes "too short" banner when buffer has fewer than 2 samples', () => {
    const gc = new GhostController(makeDeps());
    gc.toggleRecording(); // starts
    gc.toggleRecording(); // stops immediately → 0 samples
    expect(flashBanner).toHaveBeenCalledWith('ghost', expect.stringContaining('too short'));
  });
});

// ---------------------------------------------------------------------------
// togglePlayback
// ---------------------------------------------------------------------------

describe('togglePlayback', () => {
  it('shows "no saved run" banner when no runs exist', () => {
    const gc = new GhostController(makeDeps());
    gc.togglePlayback();
    expect(flashBanner).toHaveBeenCalledWith('ghost', expect.stringContaining('no saved run'));
    expect(gc.playing).toBe(false);
  });

  it('starts playback when a best run is available', () => {
    const deps = makeDeps();
    const gc = new GhostController(deps);
    gc.lastSavedRuns.best = { droneName: 'x', samples: lineRun(10, 0.05, 1) };
    gc.togglePlayback();
    expect(gc.playing).toBe(true);
    expect(deps.renderer.addGhostDrone).toHaveBeenCalled();
  });

  it('stops playback when already playing', () => {
    const deps = makeDeps();
    const gc = new GhostController(deps);
    gc.lastSavedRuns.best = { droneName: 'x', samples: lineRun(10, 0.05, 1) };
    gc.togglePlayback(); // start
    gc.togglePlayback(); // stop
    expect(gc.playing).toBe(false);
    expect(deps.renderer.removeGhostDrone).toHaveBeenCalled();
  });

  it('shows banner if renderer cannot spawn ghost drone', () => {
    const deps = makeDeps({ renderer: { ...makeRenderer(), addGhostDrone: vi.fn(() => false) } });
    const gc = new GhostController(deps);
    gc.lastSavedRuns.best = { droneName: 'x', samples: lineRun(10, 0.05, 1) };
    gc.togglePlayback();
    expect(gc.playing).toBe(false);
    expect(flashBanner).toHaveBeenCalledWith('ghost', expect.stringContaining('could not spawn'));
  });
});

// ---------------------------------------------------------------------------
// loadGhost
// ---------------------------------------------------------------------------

describe('loadGhost', () => {
  it('returns false and shows banner for null samples', () => {
    const gc = new GhostController(makeDeps());
    expect(gc.loadGhost(null)).toBe(false);
    expect(flashBanner).toHaveBeenCalledWith('ghost', expect.stringContaining('no replay data'));
  });

  it('returns false for samples fewer than 2 entries', () => {
    const gc = new GhostController(makeDeps());
    expect(gc.loadGhost([lineRun(1)[0]])).toBe(false);
  });

  it('starts playback from external samples', () => {
    const deps = makeDeps();
    const gc = new GhostController(deps);
    const samples = lineRun(10, 0.05, 1);
    const ok = gc.loadGhost(samples);
    expect(ok).toBe(true);
    expect(gc.playing).toBe(true);
    expect(gc.playRun).toBe(samples);
    expect(deps.renderer.addGhostDrone).toHaveBeenCalled();
  });

  it('stops existing playback before loading a new ghost', () => {
    const deps = makeDeps();
    const gc = new GhostController(deps);
    gc.playing = true;
    gc.playRun = lineRun(5);
    gc.loadGhost(lineRun(10, 0.05, 1));
    // removeGhostDrone called once to stop the old ghost, addGhostDrone once
    // to start the new one.
    expect(deps.renderer.removeGhostDrone).toHaveBeenCalledOnce();
    expect(deps.renderer.addGhostDrone).toHaveBeenCalledOnce();
  });

  it('returns false when renderer cannot spawn the ghost drone', () => {
    const deps = makeDeps({ renderer: { ...makeRenderer(), addGhostDrone: vi.fn(() => false) } });
    const gc = new GhostController(deps);
    expect(gc.loadGhost(lineRun(10, 0.05, 1))).toBe(false);
    expect(gc.playing).toBe(false);
  });
});
