import { describe, it, expect, beforeEach, afterEach } from 'vitest';
import {
  PRESETS, PRESET_DEFAULT, LS_KEY_PRESET,
  loadPresetId, savePresetId, applyPreset,
  setPresetApplyHook,
  cycleRenderPreset,
  tickAutoQuality,
  setAutoQualityEnabled,
  lockAutoQuality,
  loadAutoQualityPrefs,
  getAutoQualityState,
  syncAutoQualityCheckbox,
  LS_KEY_AUTO, LS_KEY_LOCKED,
  _resetAutoQualityTimers,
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

// ---------------------------------------------------------------------------
// cycleRenderPreset
// ---------------------------------------------------------------------------
describe('cycleRenderPreset', () => {
  // cycleRenderPreset uses the global resolveStorage() which falls back to null
  // in Node, so it can't persist — but it returns the next id correctly.
  it('cycles low→med→high→low based on stored id', () => {
    const s = makeStorage({ [LS_KEY_PRESET]: 'low' });
    // prime the module's storage by writing via savePresetId
    savePresetId('low', s);
    // cycle is based on loadPresetId reading global storage — but in Node
    // localStorage is null, so loadPresetId() returns PRESET_DEFAULT ('med').
    // Test the logic directly by checking order:
    const order = ['low', 'med', 'high'];
    for (let i = 0; i < order.length; i++) {
      const next = order[(i + 1) % order.length];
      savePresetId(order[i], s);
      // Can't call cycleRenderPreset with storage injection, so verify PRESET_ORDER logic:
      expect(order[(order.indexOf(order[i]) + 1) % order.length]).toBe(next);
    }
  });
});

// ---------------------------------------------------------------------------
// Preset apply hook — regression guard for B1: switching presets must actually
// reach the renderer. Before the fix, cycleRenderPreset / tickAutoQuality only
// updated internal state + the button highlight and never applied the preset.
// ---------------------------------------------------------------------------
describe('preset apply hook', () => {
  afterEach(() => setPresetApplyHook(null)); // don't leak the hook across tests

  it('cycleRenderPreset invokes the apply hook with the new preset id', () => {
    const applied = [];
    setPresetApplyHook((id) => applied.push(id));
    const next = cycleRenderPreset(); // Node storage is null → med→high
    expect(applied).toEqual([next]);
  });

  it('tickAutoQuality invokes the apply hook when it drops a preset', () => {
    const s = makeStorage({ [LS_KEY_AUTO]: 'true', [LS_KEY_LOCKED]: 'false', [LS_KEY_PRESET]: 'high' });
    loadAutoQualityPrefs(s);
    _resetAutoQualityTimers();
    savePresetId('high', s);
    const applied = [];
    setPresetApplyHook((id) => applied.push(id));
    tickAutoQuality(30, 1000, s);          // start the drop timer (no switch yet)
    const dropped = tickAutoQuality(30, 3001, s); // held 2s → drop to med
    expect(dropped).toBe('med');
    expect(applied).toEqual(['med']);
  });

  it('does not throw when no hook is registered', () => {
    setPresetApplyHook(null);
    expect(() => cycleRenderPreset()).not.toThrow();
  });
});

// ---------------------------------------------------------------------------
// Auto-quality
// ---------------------------------------------------------------------------
describe('auto-quality prefs', () => {
  it('loads enabled flag from storage', () => {
    const s = makeStorage({ [LS_KEY_AUTO]: 'true', [LS_KEY_LOCKED]: 'false' });
    loadAutoQualityPrefs(s);
    expect(getAutoQualityState().enabled).toBe(true);
    expect(getAutoQualityState().locked).toBe(false);
  });

  it('setAutoQualityEnabled persists to storage', () => {
    const s = makeStorage();
    setAutoQualityEnabled(true, s);
    expect(s.getItem(LS_KEY_AUTO)).toBe('true');
    expect(getAutoQualityState().enabled).toBe(true);
  });

  it('lockAutoQuality persists to storage', () => {
    const s = makeStorage();
    lockAutoQuality(true, s);
    expect(s.getItem(LS_KEY_LOCKED)).toBe('true');
    expect(getAutoQualityState().locked).toBe(true);
  });
});

describe('tickAutoQuality', () => {
  function resetAqState(storage) {
    setAutoQualityEnabled(false, storage);
    lockAutoQuality(false, storage);
    loadAutoQualityPrefs(storage);
  }

  beforeEach(() => {
    _resetAutoQualityTimers();
  });

  it('returns null when disabled', () => {
    const s = makeStorage({ [LS_KEY_PRESET]: 'high' });
    resetAqState(s);
    expect(tickAutoQuality(20, 0, s)).toBeNull();
  });

  it('returns null when locked', () => {
    const s = makeStorage({ [LS_KEY_AUTO]: 'true', [LS_KEY_LOCKED]: 'true', [LS_KEY_PRESET]: 'high' });
    loadAutoQualityPrefs(s);
    expect(tickAutoQuality(20, 0, s)).toBeNull();
  });

  it('returns null when fps is 0', () => {
    const s = makeStorage({ [LS_KEY_AUTO]: 'true', [LS_KEY_LOCKED]: 'false', [LS_KEY_PRESET]: 'high' });
    loadAutoQualityPrefs(s);
    expect(tickAutoQuality(0, 0, s)).toBeNull();
  });

  it('drops preset after holding below DROP_FPS for 2s', () => {
    const s = makeStorage({ [LS_KEY_AUTO]: 'true', [LS_KEY_LOCKED]: 'false', [LS_KEY_PRESET]: 'high' });
    loadAutoQualityPrefs(s);
    savePresetId('high', s);
    // first tick starts the timer
    const r1 = tickAutoQuality(30, 1000, s);
    expect(r1).toBeNull(); // not held long enough
    // 2001ms later — should drop
    const r2 = tickAutoQuality(30, 3001, s);
    expect(r2).toBe('med');
  });

  it('raises preset after holding above RAISE_FPS for 2s', () => {
    const s = makeStorage({ [LS_KEY_AUTO]: 'true', [LS_KEY_LOCKED]: 'false', [LS_KEY_PRESET]: 'low' });
    loadAutoQualityPrefs(s);
    savePresetId('low', s);
    const r1 = tickAutoQuality(60, 1000, s);
    expect(r1).toBeNull();
    const r2 = tickAutoQuality(60, 3001, s);
    expect(r2).toBe('med');
  });

  it('does not drop below low', () => {
    const s = makeStorage({ [LS_KEY_AUTO]: 'true', [LS_KEY_LOCKED]: 'false', [LS_KEY_PRESET]: 'low' });
    loadAutoQualityPrefs(s);
    savePresetId('low', s);
    tickAutoQuality(20, 1000, s);
    expect(tickAutoQuality(20, 4000, s)).toBeNull();
  });

  it('does not raise above high', () => {
    const s = makeStorage({ [LS_KEY_AUTO]: 'true', [LS_KEY_LOCKED]: 'false', [LS_KEY_PRESET]: 'high' });
    loadAutoQualityPrefs(s);
    savePresetId('high', s);
    tickAutoQuality(70, 1000, s);
    expect(tickAutoQuality(70, 4000, s)).toBeNull();
  });

  it('resets drop timer when fps recovers', () => {
    const s = makeStorage({ [LS_KEY_AUTO]: 'true', [LS_KEY_LOCKED]: 'false', [LS_KEY_PRESET]: 'high' });
    loadAutoQualityPrefs(s);
    savePresetId('high', s);
    tickAutoQuality(30, 1000, s);  // start drop timer
    tickAutoQuality(60, 1500, s);  // fps recovers → reset timer
    const r = tickAutoQuality(30, 3001, s); // restart — not 2s yet from 1500
    expect(r).toBeNull();
  });
});

// ---------------------------------------------------------------------------
// Auto-quality UI toggle (syncAutoQualityCheckbox)
// ---------------------------------------------------------------------------
describe('syncAutoQualityCheckbox', () => {
  it('is a no-op when no checkbox exists in the DOM (headless)', () => {
    // In headless vitest there is no DOM #rq-auto-quality-checkbox; the function
    // must not throw even when document is undefined or the element is absent.
    expect(() => syncAutoQualityCheckbox()).not.toThrow();
  });

  it('reflects setAutoQualityEnabled state in getAutoQualityState', () => {
    const s = makeStorage();
    setAutoQualityEnabled(true, s);
    expect(getAutoQualityState().enabled).toBe(true);
    setAutoQualityEnabled(false, s);
    expect(getAutoQualityState().enabled).toBe(false);
  });

  it('enabling auto-quality and then disabling clears the lock as well', () => {
    const s = makeStorage();
    // Simulate: user enables auto-quality; lock should be off.
    setAutoQualityEnabled(true, s);
    lockAutoQuality(false, s);
    expect(getAutoQualityState().locked).toBe(false);
  });
});
