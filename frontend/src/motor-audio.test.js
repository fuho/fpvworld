import { describe, it, expect, beforeEach } from 'vitest';

// motor-audio.js's pure param API is safe to test without a WebAudio context:
//   - AUDIO_PARAMS: declarative schema
//   - setAudioParam: clamps + validates, only calls applyGraphParam (no-op when
//     ctx is null) and schedulePersist (localStorage.setItem via setTimeout)
//   - getAudioParamValues: returns a shallow copy of the live P object
//   - resetAudioParams: calls setAudioParam(p.id, p.def) for each entry
//   - isMotorAudioEnabled: returns the enabled flag (false until enableMotorAudio)
// The module guards its window.fpvMotorAudio assignment with typeof window check,
// so it is safe to import under Node's test runner.
import {
  AUDIO_PARAMS,
  setAudioParam,
  getAudioParamValues,
  resetAudioParams,
  isMotorAudioEnabled,
  computePropDamageAudioProfile,
} from './motor-audio.js';

describe('AUDIO_PARAMS schema', () => {
  it('is a non-empty array', () => {
    expect(Array.isArray(AUDIO_PARAMS)).toBe(true);
    expect(AUDIO_PARAMS.length).toBeGreaterThan(0);
  });

  it('every entry has the required fields: id, min, max, def, bank', () => {
    for (const p of AUDIO_PARAMS) {
      expect(typeof p.id).toBe('string');
      expect(typeof p.min).toBe('number');
      expect(typeof p.max).toBe('number');
      expect(typeof p.def).toBe('number');
      expect(typeof p.bank).toBe('number');
    }
  });

  it('all def values are within [min, max]', () => {
    for (const p of AUDIO_PARAMS) {
      expect(p.def).toBeGreaterThanOrEqual(p.min);
      expect(p.def).toBeLessThanOrEqual(p.max);
    }
  });

  it('all param ids are unique', () => {
    const ids = AUDIO_PARAMS.map((p) => p.id);
    expect(new Set(ids).size).toBe(ids.length);
  });

  it('contains the expected Bank A params', () => {
    const ids = AUDIO_PARAMS.map((p) => p.id);
    for (const expected of ['volume', 'jitter', 'chop', 'whine', 'drive', 'comb', 'tonal', 'noise']) {
      expect(ids).toContain(expected);
    }
  });

  it('contains the expected Bank B params', () => {
    const ids = AUDIO_PARAMS.map((p) => p.id);
    for (const expected of ['rolloff', 'reso', 'whineHz', 'detune', 'combMs', 'noiseLo', 'bpRatio', 'amFloor']) {
      expect(ids).toContain(expected);
    }
  });
});

describe('setAudioParam / getAudioParamValues', () => {
  beforeEach(() => {
    // Restore defaults before each test so mutations don't bleed between cases.
    resetAudioParams();
  });

  it('sets a param within range and getAudioParamValues reflects the new value', () => {
    const meta = AUDIO_PARAMS.find((p) => p.id === 'volume');
    const midpoint = (meta.min + meta.max) / 2;
    setAudioParam('volume', midpoint);
    expect(getAudioParamValues().volume).toBeCloseTo(midpoint);
  });

  it('clamps a value below min to min', () => {
    const meta = AUDIO_PARAMS.find((p) => p.id === 'volume');
    setAudioParam('volume', meta.min - 99);
    expect(getAudioParamValues().volume).toBe(meta.min);
  });

  it('clamps a value above max to max', () => {
    const meta = AUDIO_PARAMS.find((p) => p.id === 'volume');
    setAudioParam('volume', meta.max + 99);
    expect(getAudioParamValues().volume).toBe(meta.max);
  });

  it('ignores NaN — value stays unchanged', () => {
    const before = getAudioParamValues().volume;
    setAudioParam('volume', NaN);
    expect(getAudioParamValues().volume).toBe(before);
  });

  it('ignores a non-number value (string) — value stays unchanged', () => {
    const before = getAudioParamValues().volume;
    setAudioParam('volume', '0.5');
    expect(getAudioParamValues().volume).toBe(before);
  });

  it('ignores an unknown id — no crash, no side effects on existing params', () => {
    const before = { ...getAudioParamValues() };
    setAudioParam('nonExistentParam', 0.5);
    const after = getAudioParamValues();
    for (const id of Object.keys(before)) {
      expect(after[id]).toBe(before[id]);
    }
  });

  it('clamps correctly for a Bank B param with a non-zero min (whineHz)', () => {
    const meta = AUDIO_PARAMS.find((p) => p.id === 'whineHz');
    setAudioParam('whineHz', meta.min - 1);
    expect(getAudioParamValues().whineHz).toBe(meta.min);
    setAudioParam('whineHz', meta.max + 1);
    expect(getAudioParamValues().whineHz).toBe(meta.max);
  });

  it('sets a value exactly at the boundary (edge = accepted)', () => {
    const meta = AUDIO_PARAMS.find((p) => p.id === 'noise');
    setAudioParam('noise', meta.max); // noise max is 1.5
    expect(getAudioParamValues().noise).toBe(meta.max);
    setAudioParam('noise', meta.min);
    expect(getAudioParamValues().noise).toBe(meta.min);
  });
});

describe('getAudioParamValues isolation', () => {
  it('returns a copy — mutating the result does not affect internal state', () => {
    const snap1 = getAudioParamValues();
    const original = snap1.volume;
    snap1.volume = -999;
    const snap2 = getAudioParamValues();
    expect(snap2.volume).toBe(original);
  });

  it('returns all 16 param ids', () => {
    const vals = getAudioParamValues();
    for (const p of AUDIO_PARAMS) {
      expect(Object.prototype.hasOwnProperty.call(vals, p.id)).toBe(true);
    }
  });
});

describe('resetAudioParams', () => {
  it('restores all params to their schema defaults after mutation', () => {
    // Mutate every param to its min value.
    for (const p of AUDIO_PARAMS) setAudioParam(p.id, p.min);
    resetAudioParams();
    const vals = getAudioParamValues();
    for (const p of AUDIO_PARAMS) {
      expect(vals[p.id]).toBeCloseTo(p.def, 10);
    }
  });

  it('is idempotent — calling twice is the same as calling once', () => {
    resetAudioParams();
    const after1 = getAudioParamValues();
    resetAudioParams();
    const after2 = getAudioParamValues();
    for (const p of AUDIO_PARAMS) {
      expect(after2[p.id]).toBe(after1[p.id]);
    }
  });
});

describe('isMotorAudioEnabled', () => {
  it('returns false before enableMotorAudio is ever called', () => {
    // We deliberately never call enableMotorAudio (it creates an AudioContext
    // via window.AudioContext which is not available in the Node test runner).
    expect(isMotorAudioEnabled()).toBe(false);
  });
});

describe('computePropDamageAudioProfile', () => {
  it('is completely transparent for pristine props (damage === 0)', () => {
    const p = computePropDamageAudioProfile(0, 0.7, 3);
    expect(p.buzzGain).toBe(0);
    expect(p.shaftBoost).toBe(0);
    expect(p.noiseMult).toBe(1);
    expect(p.tonalMult).toBe(1);
    expect(p.chopRateMult).toBe(1);
    expect(p.jitterBoost).toBe(0);
  });

  it('adds 1P shaft buzz, turbulent rasp, asymmetric chop, and wobble as damage climbs', () => {
    const light = computePropDamageAudioProfile(0.25, 0.7, 3);
    const heavy = computePropDamageAudioProfile(0.85, 0.7, 3);
    expect(light.buzzGain).toBeGreaterThan(0);
    expect(heavy.buzzGain).toBeGreaterThan(light.buzzGain);
    expect(heavy.shaftBoost).toBeGreaterThan(light.shaftBoost);
    expect(heavy.noiseMult).toBeGreaterThan(light.noiseMult);
    expect(heavy.chopRateMult).toBeLessThan(light.chopRateMult);
    expect(heavy.jitterBoost).toBeGreaterThan(light.jitterBoost);
    expect(heavy.airShelfBoostDb).toBeGreaterThan(light.airShelfBoostDb);
  });
});
