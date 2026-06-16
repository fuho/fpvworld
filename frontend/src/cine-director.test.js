import { describe, it, expect, vi, beforeEach } from 'vitest';

// Stub DOM-touching side-effect modules before importing the module under test.
vi.mock('./status-banner.js', () => ({ flashBanner: vi.fn() }));
vi.mock('./capture.js', () => ({
  captureScreenshot: vi.fn(() => true),
  pickClipMimeType: vi.fn(() => ''),
  isRecording: vi.fn(() => false),
}));

import { triggerCineCapture } from './cine-director.js';

// ---------------------------------------------------------------------------
// Stub helpers
// ---------------------------------------------------------------------------

function makeRecorder({ sampleCount = 10, duration = 5.0 } = {}) {
  return {
    getSampleCount: () => sampleCount,
    getDuration: () => duration,
  };
}

function makePlayer() {
  const log = [];
  return {
    log,
    activate: () => log.push('activate'),
    deactivate: () => log.push('deactivate'),
    seek: (t) => log.push(`seek:${t}`),
  };
}

function makeRenderer({ cameraMode = 'fpv' } = {}) {
  const calls = [];
  return {
    calls,
    canvas: { toBlob: () => {} },
    getCameraMode: () => cameraMode,
    cycleCinePreset: () => { calls.push('cycleCinePreset'); return 'Fly-by'; },
    setRenderQuality: (opts) => calls.push({ setRenderQuality: opts }),
    render: () => calls.push('render'),
  };
}

// ---------------------------------------------------------------------------
// triggerCineCapture
// ---------------------------------------------------------------------------

describe('triggerCineCapture', () => {
  it('returns false when ctx is missing', () => {
    expect(triggerCineCapture(null)).toBe(false);
    expect(triggerCineCapture({})).toBe(false);
  });

  it('returns false when recording is too short', () => {
    const rec = makeRecorder({ duration: 0.1, sampleCount: 1 });
    const player = makePlayer();
    const renderer = makeRenderer();
    const result = triggerCineCapture({ renderer, replayPlayer: player, replayRecorder: rec, getLabel: () => 'test' });
    expect(result).toBe(false);
    expect(player.log).toHaveLength(0); // never entered replay
  });

  it('switches to cine cam when not already in cine mode', () => {
    const rec = makeRecorder();
    const player = makePlayer();
    const renderer = makeRenderer({ cameraMode: 'fpv' });
    triggerCineCapture({ renderer, replayPlayer: player, replayRecorder: rec, getLabel: () => 'test' });
    expect(renderer.calls).toContain('cycleCinePreset');
  });

  it('does NOT switch cam when already in cine mode', () => {
    const rec = makeRecorder();
    const player = makePlayer();
    const renderer = makeRenderer({ cameraMode: 'cine' });
    triggerCineCapture({ renderer, replayPlayer: player, replayRecorder: rec, getLabel: () => 'test' });
    expect(renderer.calls).not.toContain('cycleCinePreset');
  });

  it('calls renderer.setRenderQuality with bloom enabled', () => {
    const rec = makeRecorder();
    const player = makePlayer();
    const renderer = makeRenderer();
    triggerCineCapture({ renderer, replayPlayer: player, replayRecorder: rec, getLabel: () => 'test' });
    const rqCall = renderer.calls.find(c => c && c.setRenderQuality);
    expect(rqCall).toBeDefined();
    expect(rqCall.setRenderQuality.cineBloom).toBe(true);
  });

  it('activates replay, seeks to hero moment, then deactivates', () => {
    const rec = makeRecorder({ duration: 10.0 });
    const player = makePlayer();
    const renderer = makeRenderer();
    triggerCineCapture({ renderer, replayPlayer: player, replayRecorder: rec, getLabel: () => 'test' });
    // activate → seek(duration * 0.10) → deactivate
    expect(player.log[0]).toBe('activate');
    expect(player.log[1]).toBe('seek:1'); // 10.0 * 0.10 = 1
    expect(player.log[player.log.length - 1]).toBe('deactivate');
  });

  it('restores loopState.paused to false after capture', () => {
    const rec = makeRecorder();
    const player = makePlayer();
    const renderer = makeRenderer();
    const loopState = { paused: false };
    triggerCineCapture({ renderer, replayPlayer: player, replayRecorder: rec, getLabel: () => 'test', loopState });
    expect(loopState.paused).toBe(false);
  });

  it('does not throw when loopState is undefined', () => {
    const rec = makeRecorder();
    const player = makePlayer();
    const renderer = makeRenderer();
    expect(() => triggerCineCapture({ renderer, replayPlayer: player, replayRecorder: rec, getLabel: () => 'test' })).not.toThrow();
  });
});
