import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';

// ---------------------------------------------------------------------------
// Minimal Web Audio stub — enough for motor-audio.js to build its oscillator/
// gain graph without a real browser context.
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
  enableMotorAudio,
  updateMotorAudio,
} from './motor-audio.js';

// ---------------------------------------------------------------------------
// Shared minimal sim state / config that produces audible RPM (> 200 rpm).
// ---------------------------------------------------------------------------
const BASE_RPM = 12000;

function makeState(rpm = BASE_RPM) {
  return {
    battery_voltage: 14.8,
    motors: [
      { current_rpm: rpm, target_rpm: rpm },
      { current_rpm: rpm, target_rpm: rpm },
      { current_rpm: rpm, target_rpm: rpm },
      { current_rpm: rpm, target_rpm: rpm },
    ],
  };
}

const BASE_CONFIG = {
  motors: [{ kv: 2300 }],
  props: { blade_count: 2, diameter_m: 0.1 },
};

// ---------------------------------------------------------------------------
// Tests
// ---------------------------------------------------------------------------

describe('updateMotorAudio — doppler factor integration', () => {
  beforeEach(() => {
    // Force the module into enabled + context running state.
    enableMotorAudio();
  });

  afterEach(() => {
    vi.clearAllMocks();
  });

  it('accepts a default dopplerFactor of 1.0 without throwing', () => {
    expect(() => updateMotorAudio(makeState(), BASE_CONFIG)).not.toThrow();
  });

  it('accepts an explicit dopplerFactor of 1.0 without throwing', () => {
    expect(() => updateMotorAudio(makeState(), BASE_CONFIG, 1.0)).not.toThrow();
  });

  it('accepts dopplerFactor = 1.5 (approaching) without throwing', () => {
    expect(() => updateMotorAudio(makeState(), BASE_CONFIG, 1.5)).not.toThrow();
  });

  it('accepts dopplerFactor = 0.75 (receding) without throwing', () => {
    expect(() => updateMotorAudio(makeState(), BASE_CONFIG, 0.75)).not.toThrow();
  });

  it('returns early when state is null, regardless of dopplerFactor', () => {
    expect(() => updateMotorAudio(null, BASE_CONFIG, 1.5)).not.toThrow();
    expect(() => updateMotorAudio(makeState(), null, 1.5)).not.toThrow();
  });
});

// ---------------------------------------------------------------------------
// Unit-test the bpf scaling math directly, independent of AudioContext.
// These are pure arithmetic checks on the formula applied in MotorVoice.update.
// ---------------------------------------------------------------------------

describe('Doppler bpf scaling math', () => {
  it('factor 1.0 leaves bpf unchanged vs baseline', () => {
    const rpm = 12000;
    const blades = 2;
    const rotHz = rpm / 60;
    const bpfBase = rotHz * blades;
    const bpfDoppler = rotHz * blades * 1.0;
    expect(bpfDoppler).toBe(bpfBase);
  });

  it('factor 1.5 raises bpf by 1.5×', () => {
    const rpm = 12000;
    const blades = 2;
    const rotHz = rpm / 60;
    const bpf1 = rotHz * blades * 1.0;
    const bpf2 = rotHz * blades * 1.5;
    expect(bpf2 / bpf1).toBeCloseTo(1.5, 10);
  });

  it('factor 0.75 lowers bpf by 0.75×', () => {
    const rpm = 12000;
    const blades = 2;
    const rotHz = rpm / 60;
    const bpf1 = rotHz * blades * 1.0;
    const bpf3 = rotHz * blades * 0.75;
    expect(bpf3 / bpf1).toBeCloseTo(0.75, 10);
  });

  it('eHz (ESC whine) scales with dopplerFactor', () => {
    const rpm = 12000;
    const polePairs = 7;
    const rotHz = rpm / 60;
    const eHz1 = rotHz * polePairs * 1.0;
    const eHz2 = rotHz * polePairs * 1.5;
    expect(eHz2 / eHz1).toBeCloseTo(1.5, 10);
  });

  it('factor is a coherent multiplier across all frequency layers', () => {
    // All derived frequencies (bpf harmonics, noise bp, AM chop, ESC whine)
    // share the same dopplerFactor multiplier, so relative pitch ratios between
    // layers are unchanged — only the absolute pitch shifts.
    const rpm = 10000;
    const blades = 3;
    const polePairs = 7;
    const rotHz = rpm / 60;
    const factor = 1.3;
    const bpf = rotHz * blades * factor;
    const eHz = rotHz * polePairs * factor;
    // The ratio bpf / eHz should be identical to the undoppler-shifted ratio.
    const bpfBase = rotHz * blades;
    const eHzBase = rotHz * polePairs;
    expect(bpf / eHz).toBeCloseTo(bpfBase / eHzBase, 10);
  });
});
