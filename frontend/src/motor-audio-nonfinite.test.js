import { describe, it, expect, vi, beforeAll } from 'vitest';

// ---------------------------------------------------------------------------
// Adversarial WebAudio stub: a real AudioParam.setTargetAtTime / .value throws
// a TypeError when handed a non-finite number (NaN / ±Infinity). The stubs in
// motor-audio-state.test.js silently assign instead, so they cannot catch the
// "bad value reaches a WebAudio param" class of bug. This stub mirrors the spec
// by throwing, so these tests fail (red) against the buggy code and pass (green)
// once motor-audio.js guards its inputs.
// ---------------------------------------------------------------------------

function makeAudioParam(initial = 0) {
  let v = initial;
  return {
    get value() { return v; },
    set value(x) {
      if (typeof x === 'number' && !Number.isFinite(x)) {
        throw new TypeError('non-finite value supplied to AudioParam.value');
      }
      v = x;
    },
    setTargetAtTime: vi.fn(function (target) {
      if (typeof target !== 'number' || !Number.isFinite(target)) {
        throw new TypeError('non-finite value supplied to AudioParam.setTargetAtTime');
      }
      v = target;
    }),
  };
}

function makeGainNode() {
  return { gain: makeAudioParam(1), connect: vi.fn(() => makeGainNode()) };
}
function makeOscillator() {
  return {
    type: 'sine', frequency: makeAudioParam(440),
    connect: vi.fn(() => makeGainNode()), start: vi.fn(),
  };
}
function makeBiquadFilter() {
  return {
    type: 'bandpass', frequency: makeAudioParam(1000), Q: makeAudioParam(1),
    connect: vi.fn(() => makeGainNode()),
  };
}
function makeBufferSource() {
  return { buffer: null, loop: false, connect: vi.fn(() => makeBiquadFilter()), start: vi.fn() };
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
  createWaveShaper() { return { curve: null, oversample: '4x', connect: vi.fn(() => makeGainNode()) }; }
  createDelay() { return { delayTime: makeAudioParam(0), connect: vi.fn(() => makeGainNode()) }; }
  createDynamicsCompressor() {
    return {
      threshold: makeAudioParam(-24), knee: makeAudioParam(30), ratio: makeAudioParam(12),
      attack: makeAudioParam(0.003), release: makeAudioParam(0.25),
      connect: vi.fn(() => makeGainNode()),
    };
  }
  createAnalyser() { return { fftSize: 2048, smoothingTimeConstant: 0.8, connect: vi.fn() }; }
  resume() { this.state = 'running'; return Promise.resolve(); }
  suspend() { this.state = 'suspended'; return Promise.resolve(); }
}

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
  setSynthMonitorGain,
  enableMotorAudio,
  updateMotorAudio,
} from './motor-audio.js';

// A config that updateMotorAudio() expects.
const goodConfig = {
  motors: [{ kv: 2500 }],
  props: { blade_count: 3, diameter_m: 0.05 },
};
function goodState(overrides = {}) {
  return {
    battery_voltage: 4.0,
    motors: [
      { current_rpm: 20000, target_rpm: 22000 },
      { current_rpm: 20000, target_rpm: 22000 },
      { current_rpm: 20000, target_rpm: 22000 },
      { current_rpm: 20000, target_rpm: 22000 },
    ],
    ...overrides,
  };
}

describe('setSynthMonitorGain — non-finite guard (Bug A)', () => {
  beforeAll(() => { enableMotorAudio(); });

  it('does not throw or corrupt the param when handed NaN', () => {
    expect(() => setSynthMonitorGain(NaN)).not.toThrow();
  });

  it('does not throw when handed Infinity', () => {
    expect(() => setSynthMonitorGain(Infinity)).not.toThrow();
  });

  it('still accepts a normal finite gain', () => {
    expect(() => setSynthMonitorGain(0.5)).not.toThrow();
  });
});

describe('updateMotorAudio — non-finite telemetry guard (Bug B)', () => {
  beforeAll(() => {
    enableMotorAudio(); // builds ctx + voices
  });

  it('sanity: a healthy frame does not throw', () => {
    expect(() => updateMotorAudio(goodState(), goodConfig, 1.0)).not.toThrow();
  });

  it('does not throw when battery_voltage is NaN (maxRpm becomes NaN)', () => {
    // Math.max(NaN, 0.1) === NaN, so maxRpm = NaN, and the Math.max(maxRpm,1)
    // "guards" inside update() also yield NaN — which flows into bp.Q and the
    // whine gain via setTargetAtTime.
    expect(() => updateMotorAudio(goodState({ battery_voltage: NaN }), goodConfig, 1.0)).not.toThrow();
  });

  it('does not throw when motor kv is NaN', () => {
    const cfg = { motors: [{ kv: NaN }], props: { blade_count: 3, diameter_m: 0.05 } };
    expect(() => updateMotorAudio(goodState(), cfg, 1.0)).not.toThrow();
  });

  it('does not throw when battery_voltage is Infinity', () => {
    expect(() => updateMotorAudio(goodState({ battery_voltage: Infinity }), goodConfig, 1.0)).not.toThrow();
  });
});
