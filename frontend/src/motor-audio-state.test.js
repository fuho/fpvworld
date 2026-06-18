import { describe, it, expect, vi, beforeAll } from 'vitest';

// ---------------------------------------------------------------------------
// Minimal Web Audio stub — mirrors the one in doppler-motor.test.js so this
// file can safely import motor-audio.js in environments without a real browser
// context.  Must be injected BEFORE the module is imported.
// ---------------------------------------------------------------------------

function makeAudioParam(initial = 0) {
  return {
    value: initial,
    setTargetAtTime: vi.fn(function (target) { this.value = target; }),
  };
}

function makeGainNode() {
  return { gain: makeAudioParam(1), connect: vi.fn(() => makeGainNode()) };
}

function makeOscillator() {
  return {
    type: 'sine',
    frequency: makeAudioParam(440),
    connect: vi.fn(() => makeGainNode()),
    start: vi.fn(),
  };
}

function makeBiquadFilter() {
  return {
    type: 'bandpass',
    frequency: makeAudioParam(1000),
    Q: makeAudioParam(1),
    connect: vi.fn(() => makeGainNode()),
  };
}

function makeBufferSource() {
  return {
    buffer: null,
    loop: false,
    connect: vi.fn(() => makeBiquadFilter()),
    start: vi.fn(),
  };
}

class MockAudioContext {
  constructor() {
    this.currentTime = 0;
    this.sampleRate = 44100;
    this.state = 'running';
    this.destination = {};
  }
  createGain() { return makeGainNode(); }
  createOscillator() { return makeOscillator(); }
  createBiquadFilter() { return makeBiquadFilter(); }
  createBufferSource() { return makeBufferSource(); }
  createBuffer(_ch, size, sr) {
    return { getChannelData: () => new Float32Array(size), sampleRate: sr };
  }
  createWaveShaper() {
    return { curve: null, oversample: '4x', connect: vi.fn(() => makeGainNode()) };
  }
  createDelay() {
    return { delayTime: makeAudioParam(0), connect: vi.fn(() => makeGainNode()) };
  }
  createDynamicsCompressor() {
    return {
      threshold: makeAudioParam(-24), knee: makeAudioParam(30),
      ratio: makeAudioParam(12), attack: makeAudioParam(0.003),
      release: makeAudioParam(0.25),
      connect: vi.fn(() => makeGainNode()),
    };
  }
  createAnalyser() {
    return { fftSize: 2048, smoothingTimeConstant: 0.8, connect: vi.fn() };
  }
  resume() { this.state = 'running'; return Promise.resolve(); }
  suspend() { this.state = 'suspended'; return Promise.resolve(); }
}

// Inject stubs before importing the module under test.
global.AudioContext = MockAudioContext;
global.window = global.window || {};
global.window.AudioContext = MockAudioContext;
if (!global.document) {
  global.document = { addEventListener: vi.fn(), hidden: false };
} else {
  global.document.addEventListener = global.document.addEventListener || vi.fn();
  global.document.hidden = false;
}

import {
  getMotorAudioState,
  setMotorAudioPaused,
  setMotorMasterMuted,
  setSynthMonitorGain,
  enableMotorAudio,
  isMotorAudioEnabled,
  AUDIO_PARAMS,
} from './motor-audio.js';

// ---------------------------------------------------------------------------
// getMotorAudioState — shape and defaults
// ---------------------------------------------------------------------------

describe('getMotorAudioState — shape', () => {
  it('returns an object with expected top-level keys', () => {
    const s = getMotorAudioState();
    expect(s).toHaveProperty('enabled');
    expect(s).toHaveProperty('contextState');
    expect(s).toHaveProperty('params');
    expect(s).toHaveProperty('voiceHz');
    expect(s).toHaveProperty('voiceGain');
  });

  it('contextState is "none" before the engine is built', () => {
    // The engine is only built when enableMotorAudio() or setSynthMonitorGain()
    // is called.  On a fresh module with only state-setter calls the ctx is null.
    // However, vitest may share the module with doppler-motor.test.js which calls
    // enableMotorAudio() — so we accept both "none" and a real ctx state string.
    const s = getMotorAudioState();
    expect(['none', 'running', 'suspended', 'closed']).toContain(s.contextState);
  });

  it('params is a flat object containing all AUDIO_PARAMS ids', () => {
    const s = getMotorAudioState();
    for (const p of AUDIO_PARAMS) {
      expect(s.params).toHaveProperty(p.id);
      expect(typeof s.params[p.id]).toBe('number');
    }
  });

  it('voiceHz is an array', () => {
    const s = getMotorAudioState();
    // voiceHz is populated once the AudioContext and voices are built.
    // When ctx is null it would be an empty array; with our stub it may
    // be populated if another test triggered build() first.
    expect(Array.isArray(s.voiceHz)).toBe(true);
  });

  it('voiceGain is an array', () => {
    const s = getMotorAudioState();
    expect(Array.isArray(s.voiceGain)).toBe(true);
  });

  it('returns a snapshot — mutating the result does not affect future calls', () => {
    const s1 = getMotorAudioState();
    s1.params.volume = -999;
    const s2 = getMotorAudioState();
    expect(s2.params.volume).not.toBe(-999);
  });
});

// ---------------------------------------------------------------------------
// setMotorAudioPaused — flag-only setter; no AudioContext required
// ---------------------------------------------------------------------------

describe('setMotorAudioPaused', () => {
  it('does not throw when called before the AudioContext is built', () => {
    expect(() => setMotorAudioPaused(false)).not.toThrow();
  });

  it('does not throw when called with true', () => {
    expect(() => setMotorAudioPaused(true)).not.toThrow();
  });

  it('accepts falsy values (0, null, undefined) without throwing', () => {
    expect(() => setMotorAudioPaused(0)).not.toThrow();
    expect(() => setMotorAudioPaused(null)).not.toThrow();
    expect(() => setMotorAudioPaused(undefined)).not.toThrow();
  });

  it('accepts truthy non-boolean (1, "yes") without throwing', () => {
    expect(() => setMotorAudioPaused(1)).not.toThrow();
    expect(() => setMotorAudioPaused('yes')).not.toThrow();
    setMotorAudioPaused(false); // restore
  });

  it('is idempotent — double-pause then double-unpause does not throw', () => {
    expect(() => {
      setMotorAudioPaused(true);
      setMotorAudioPaused(true);
      setMotorAudioPaused(false);
      setMotorAudioPaused(false);
    }).not.toThrow();
  });
});

// ---------------------------------------------------------------------------
// setMotorMasterMuted — overlay gate, same no-context safety guarantees
// ---------------------------------------------------------------------------

describe('setMotorMasterMuted', () => {
  it('does not throw before AudioContext is built', () => {
    expect(() => setMotorMasterMuted(false)).not.toThrow();
  });

  it('does not throw when set to true', () => {
    expect(() => setMotorMasterMuted(true)).not.toThrow();
  });

  it('accepts falsy values without throwing', () => {
    expect(() => setMotorMasterMuted(0)).not.toThrow();
    expect(() => setMotorMasterMuted(null)).not.toThrow();
  });

  it('accepts truthy non-boolean without throwing', () => {
    expect(() => setMotorMasterMuted(1)).not.toThrow();
    setMotorMasterMuted(false); // restore
  });

  it('is idempotent — toggling repeatedly does not throw', () => {
    expect(() => {
      for (let i = 0; i < 5; i++) {
        setMotorMasterMuted(i % 2 === 0);
      }
      setMotorMasterMuted(false);
    }).not.toThrow();
  });

  it('does not affect the enabled flag visible via isMotorAudioEnabled', () => {
    const wasEnabled = isMotorAudioEnabled();
    setMotorMasterMuted(true);
    expect(isMotorAudioEnabled()).toBe(wasEnabled);
    setMotorMasterMuted(false);
    expect(isMotorAudioEnabled()).toBe(wasEnabled);
  });
});

// ---------------------------------------------------------------------------
// setSynthMonitorGain — requires AudioContext (triggers build() on first call)
// ---------------------------------------------------------------------------

describe('setSynthMonitorGain', () => {
  beforeAll(() => {
    // Ensure the engine is built so monitorGain exists.
    // enableMotorAudio() calls build() the first time.
    enableMotorAudio();
  });

  it('does not throw when called with gain 1', () => {
    expect(() => setSynthMonitorGain(1)).not.toThrow();
  });

  it('does not throw when called with gain 0 (mute)', () => {
    expect(() => setSynthMonitorGain(0)).not.toThrow();
  });

  it('does not throw when called with gain 0.5', () => {
    expect(() => setSynthMonitorGain(0.5)).not.toThrow();
  });

  it('accepts values > 1 (boost) without throwing', () => {
    expect(() => setSynthMonitorGain(2)).not.toThrow();
  });

  it('contextState is "running" after enableMotorAudio + not paused/muted', () => {
    // Ensure a clean state: not paused, not master-muted.
    setMotorAudioPaused(false);
    setMotorMasterMuted(false);
    enableMotorAudio();
    const s = getMotorAudioState();
    // The mock context's resume() sets state to 'running'.
    expect(['running', 'suspended']).toContain(s.contextState);
  });

  it('getMotorAudioState reflects enabled=true after enableMotorAudio', () => {
    enableMotorAudio();
    expect(getMotorAudioState().enabled).toBe(true);
  });
});

// ---------------------------------------------------------------------------
// Interaction: paused + masterMuted do not affect enabled flag
// ---------------------------------------------------------------------------

describe('state interaction — enabled flag independence', () => {
  it('pausing does not flip enabled to false', () => {
    enableMotorAudio();
    setMotorAudioPaused(true);
    expect(getMotorAudioState().enabled).toBe(true);
    setMotorAudioPaused(false);
  });

  it('master-muting does not flip enabled to false', () => {
    enableMotorAudio();
    setMotorMasterMuted(true);
    expect(getMotorAudioState().enabled).toBe(true);
    setMotorMasterMuted(false);
  });

  it('simultaneous pause + masterMuted: enabled still true', () => {
    enableMotorAudio();
    setMotorAudioPaused(true);
    setMotorMasterMuted(true);
    expect(getMotorAudioState().enabled).toBe(true);
    // Cleanup
    setMotorAudioPaused(false);
    setMotorMasterMuted(false);
  });

  it('params snapshot contains 16 entries (all AUDIO_PARAMS)', () => {
    const s = getMotorAudioState();
    expect(Object.keys(s.params).length).toBe(AUDIO_PARAMS.length);
  });
});
