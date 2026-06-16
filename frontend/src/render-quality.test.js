import { describe, it, expect, beforeEach } from 'vitest';
import {
  PRESETS, PRESET_DEFAULT, LS_KEY_PRESET,
  loadPresetId, savePresetId, applyPreset,
} from './render-quality.js';

// ---------------------------------------------------------------------------
// Storage stub
// ---------------------------------------------------------------------------
function makeStorage(initial = {}) {
  const map = new Map(Object.entries(initial));
  return {
    getItem: (k) => map.has(k) ? map.get(k) : null,
    setItem: (k, v) => map.set(k, String(v)),
    removeItem: (k) => map.delete(k),
    clear: () => map.clear(),
    get length() { return map.size; },
    key: (i) => Array.from(map.keys())[i] ?? null,
  };
}

// ---------------------------------------------------------------------------
// Presets shape
// ---------------------------------------------------------------------------
describe('PRESETS', () => {
  it('contains low, med, high entries', () => {
    expect(PRESETS).toHaveProperty('low');
    expect(PRESETS).toHaveProperty('med');
    expect(PRESETS).toHaveProperty('high');
  });

  it('every preset has an opts object with pixelRatio and shadows', () => {
    for (const [id, p] of Object.entries(PRESETS)) {
      expect(p.opts, `${id} missing opts`).toBeDefined();
      expect(typeof p.opts.pixelRatio, `${id} pixelRatio`).toBe('number');
      expect(typeof p.opts.shadows, `${id} shadows`).toBe('number');
    }
  });

  it('every preset has a label string', () => {
    for (const [id, p] of Object.entries(PRESETS)) {
      expect(typeof p.label, `${id} label`).toBe('string');
      expect(p.label.length, `${id} label empty`).toBeGreaterThan(0);
    }
  });

  it('low preset disables shadows', () => {
    expect(PRESETS.low.opts.shadows).toBe(0);
  });

  it('high preset enables bloom', () => {
    expect(PRESETS.high.opts.cineBloom).toBe(true);
  });
});

// ---------------------------------------------------------------------------
// Persistence
// ---------------------------------------------------------------------------
describe('loadPresetId', () => {
  it('returns the default when storage is empty', () => {
    const s = makeStorage();
    expect(loadPresetId(s)).toBe(PRESET_DEFAULT);
  });

  it('returns the stored id when valid', () => {
    const s = makeStorage({ [LS_KEY_PRESET]: 'high' });
    expect(loadPresetId(s)).toBe('high');
  });

  it('falls back to default for an unknown stored id', () => {
    const s = makeStorage({ [LS_KEY_PRESET]: 'ultra' });
    expect(loadPresetId(s)).toBe(PRESET_DEFAULT);
  });

  it('falls back to default for null storage', () => {
    expect(loadPresetId(null)).toBe(PRESET_DEFAULT);
  });
});

describe('savePresetId', () => {
  it('writes the id to storage', () => {
    const s = makeStorage();
    savePresetId('high', s);
    expect(s.getItem(LS_KEY_PRESET)).toBe('high');
  });

  it('no-ops when storage is null', () => {
    expect(() => savePresetId('low', null)).not.toThrow();
  });
});

// ---------------------------------------------------------------------------
// applyPreset
// ---------------------------------------------------------------------------
describe('applyPreset', () => {
  let renderer, weatherCalls;

  beforeEach(() => {
    const calls = [];
    renderer = { setRenderQuality: (opts) => calls.push(opts) };
    weatherCalls = calls;
  });

  it('calls renderer.setRenderQuality with the preset opts', () => {
    const weatherLog = [];
    applyPreset('low', renderer, (w) => weatherLog.push(w));
    expect(weatherCalls).toHaveLength(1);
    expect(weatherCalls[0].shadows).toBe(0);
    expect(weatherLog[0].rainScale).toBe(PRESETS.low.rainScale);
  });

  it('calls weatherApply with rainScale and fogFar', () => {
    const weatherLog = [];
    applyPreset('high', renderer, (w) => weatherLog.push(w));
    expect(weatherLog[0]).toMatchObject({
      rainScale: PRESETS.high.rainScale,
      fogFar: PRESETS.high.fogFar,
    });
  });

  it('does not throw when weatherApply is omitted', () => {
    expect(() => applyPreset('med', renderer)).not.toThrow();
  });

  it('no-ops when renderer is missing', () => {
    expect(() => applyPreset('high', null)).not.toThrow();
  });

  it('no-ops for unknown preset id', () => {
    expect(() => applyPreset('ultra', renderer)).not.toThrow();
    expect(weatherCalls).toHaveLength(0);
  });
});
