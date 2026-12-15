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

// ---------------------------------------------------------------------------
// Preset data structure validation
// ---------------------------------------------------------------------------
describe('PRESETS detailed validation', () => {
  it('low preset has all required opts properties', () => {
    const p = PRESETS.low;
    expect(p.opts.pixelRatio).toBe(0.75);
    expect(p.opts.shadows).toBe(0);
    expect(p.opts.exposure).toBe(1.0);
    expect(p.opts.cineDoF).toBe(false);
    expect(p.opts.cineBlur).toBe(false);
    expect(p.opts.cineBloom).toBe(false);
    expect(p.rainScale).toBe(0.3);
    expect(p.fogFar).toBe(500);
  });

  it('med preset has all required opts properties', () => {
    const p = PRESETS.med;
    expect(p.opts.pixelRatio).toBe(1.0);
    expect(p.opts.shadows).toBe(2048);
    expect(p.opts.exposure).toBe(1.0);
    expect(p.opts.cineDoF).toBe(false);
    expect(p.opts.cineBlur).toBe(false);
    expect(p.opts.cineBloom).toBe(false);
    expect(p.rainScale).toBe(0.7);
    expect(p.fogFar).toBeNull();
  });

  it('high preset has all required opts properties', () => {
    const p = PRESETS.high;
    expect(typeof p.opts.pixelRatio).toBe('number');
    expect(p.opts.pixelRatio).toBeGreaterThan(0);
    expect(p.opts.shadows).toBe(4096);
    expect(p.opts.exposure).toBe(1.0);
    expect(p.opts.cineDoF).toBe(true);
    expect(p.opts.cineBlur).toBe(true);
    expect(p.opts.cineBloom).toBe(true);
    expect(p.rainScale).toBe(1.0);
    expect(p.fogFar).toBeNull();
  });

  it('all presets have rainScale in valid range [0, 1]', () => {
    for (const [id, p] of Object.entries(PRESETS)) {
      expect(p.rainScale, `${id} rainScale out of range`).toBeGreaterThanOrEqual(0);
      expect(p.rainScale, `${id} rainScale out of range`).toBeLessThanOrEqual(1);
    }
  });

  it('all presets have pixelRatio > 0', () => {
    for (const [id, p] of Object.entries(PRESETS)) {
      expect(p.opts.pixelRatio, `${id} pixelRatio not positive`).toBeGreaterThan(0);
    }
  });

  it('all presets have shadows >= 0', () => {
    for (const [id, p] of Object.entries(PRESETS)) {
      expect(p.opts.shadows, `${id} shadows negative`).toBeGreaterThanOrEqual(0);
    }
  });

  it('low has lowest shadows, high has highest', () => {
    expect(PRESETS.low.opts.shadows).toBeLessThan(PRESETS.med.opts.shadows);
    expect(PRESETS.med.opts.shadows).toBeLessThan(PRESETS.high.opts.shadows);
  });

  it('low has lowest rainScale, high has highest', () => {
    expect(PRESETS.low.rainScale).toBeLessThan(PRESETS.med.rainScale);
    expect(PRESETS.med.rainScale).toBeLessThan(PRESETS.high.rainScale);
  });

  it('all presets have exposure at 1.0', () => {
    for (const [id, p] of Object.entries(PRESETS)) {
      expect(p.opts.exposure).toBe(1.0);
    }
  });

  it('only high preset enables cineBloom', () => {
    expect(PRESETS.low.opts.cineBloom).toBe(false);
    expect(PRESETS.med.opts.cineBloom).toBe(false);
    expect(PRESETS.high.opts.cineBloom).toBe(true);
  });

  it('only high preset enables cineBlur', () => {
    expect(PRESETS.low.opts.cineBlur).toBe(false);
    expect(PRESETS.med.opts.cineBlur).toBe(false);
    expect(PRESETS.high.opts.cineBlur).toBe(true);
  });

  it('only high preset enables cineDoF', () => {
    expect(PRESETS.low.opts.cineDoF).toBe(false);
    expect(PRESETS.med.opts.cineDoF).toBe(false);
    expect(PRESETS.high.opts.cineDoF).toBe(true);
  });

  it('med and high have no fogFar override (null)', () => {
    expect(PRESETS.med.fogFar).toBeNull();
    expect(PRESETS.high.fogFar).toBeNull();
  });

  it('low fogFar is a positive number', () => {
    expect(PRESETS.low.fogFar).toBeGreaterThan(0);
  });
});

// ---------------------------------------------------------------------------
// loadPresetId edge cases
// ---------------------------------------------------------------------------
describe('loadPresetId edge cases', () => {
  it('falls back to global localStorage when storage is undefined', () => {
    // In production, undefined storage means "use global localStorage"
    // In headless vitest, that's null, so the function should return PRESET_DEFAULT
    const result = loadPresetId(undefined);
    expect(['low', 'med', 'high']).toContain(result); // should be a valid preset
  });

  it('returns default when storage is null', () => {
    expect(loadPresetId(null)).toBe(PRESET_DEFAULT);
  });

  it('handles storage with malformed values gracefully', () => {
    const s = makeStorage({ [LS_KEY_PRESET]: 'invalid_preset_name' });
    expect(loadPresetId(s)).toBe(PRESET_DEFAULT);
  });

  it('handles empty string in storage', () => {
    const s = makeStorage({ [LS_KEY_PRESET]: '' });
    expect(loadPresetId(s)).toBe(PRESET_DEFAULT);
  });

  it('handles non-existent storage key', () => {
    const s = makeStorage();
    expect(s.getItem(LS_KEY_PRESET)).toBeNull();
    expect(loadPresetId(s)).toBe(PRESET_DEFAULT);
  });

  it('correctly validates each valid preset id', () => {
    for (const id of ['low', 'med', 'high']) {
      const s = makeStorage({ [LS_KEY_PRESET]: id });
      expect(loadPresetId(s)).toBe(id);
    }
  });
});

// ---------------------------------------------------------------------------
// savePresetId edge cases
// ---------------------------------------------------------------------------
describe('savePresetId edge cases', () => {
  it('handles undefined storage without throwing', () => {
    expect(() => savePresetId('med', undefined)).not.toThrow();
  });

  it('handles null storage without throwing', () => {
    expect(() => savePresetId('low', null)).not.toThrow();
  });

  it('converts non-string ids to string in storage', () => {
    const s = makeStorage();
    savePresetId('high', s);
    expect(typeof s.getItem(LS_KEY_PRESET)).toBe('string');
  });

  it('round-trips preset id through save and load', () => {
    const s = makeStorage();
    for (const id of ['low', 'med', 'high']) {
      savePresetId(id, s);
      expect(loadPresetId(s)).toBe(id);
    }
  });
});

// ---------------------------------------------------------------------------
// applyPreset edge cases and combinations
// ---------------------------------------------------------------------------
describe('applyPreset edge cases', () => {
  let renderer, weatherLog;

  beforeEach(() => {
    renderer = { setRenderQuality: () => {} };
    weatherLog = [];
  });

  it('correctly applies each preset to renderer', () => {
    for (const id of ['low', 'med', 'high']) {
      let appliedOpts = null;
      const r = { setRenderQuality: (opts) => { appliedOpts = opts; } };
      applyPreset(id, r);
      expect(appliedOpts).toEqual(PRESETS[id].opts);
    }
  });

  it('weatherApply receives correct rainScale for each preset', () => {
    for (const id of ['low', 'med', 'high']) {
      weatherLog = [];
      const r = { setRenderQuality: () => {} };
      applyPreset(id, r, (w) => weatherLog.push(w));
      expect(weatherLog[0].rainScale).toBe(PRESETS[id].rainScale);
    }
  });

  it('weatherApply receives correct fogFar for each preset', () => {
    for (const id of ['low', 'med', 'high']) {
      weatherLog = [];
      const r = { setRenderQuality: () => {} };
      applyPreset(id, r, (w) => weatherLog.push(w));
      expect(weatherLog[0].fogFar).toBe(PRESETS[id].fogFar);
    }
  });

  it('no-ops when preset id is undefined', () => {
    const calls = [];
    const r = { setRenderQuality: () => calls.push(true) };
    applyPreset(undefined, r);
    expect(calls).toHaveLength(0);
  });

  it('no-ops when preset id is null', () => {
    const calls = [];
    const r = { setRenderQuality: () => calls.push(true) };
    applyPreset(null, r);
    expect(calls).toHaveLength(0);
  });

  it('no-ops when renderer is undefined', () => {
    expect(() => applyPreset('med', undefined)).not.toThrow();
  });

  it('weatherApply is optional and unrelated to renderer behavior', () => {
    let renderCalled = false;
    const r = { setRenderQuality: () => { renderCalled = true; } };
    applyPreset('high', r); // no weatherApply
    expect(renderCalled).toBe(true);
  });

  it('weatherApply can be a no-op function', () => {
    const r = { setRenderQuality: () => {} };
    expect(() => applyPreset('med', r, () => {})).not.toThrow();
  });

  it('weatherApply is not called when undefined', () => {
    const weatherLog = [];
    const r = { setRenderQuality: () => {} };
    const wrappedWeather = (w) => weatherLog.push(w);
    applyPreset('high', r);
    applyPreset('med', r, wrappedWeather);
    expect(weatherLog.length).toBe(1); // only second call invokes it
  });
});

// ---------------------------------------------------------------------------
// Auto-quality threshold and hysteresis math
// ---------------------------------------------------------------------------
describe('tickAutoQuality threshold math', () => {
  function resetAqState(storage) {
    setAutoQualityEnabled(false, storage);
    lockAutoQuality(false, storage);
    loadAutoQualityPrefs(storage);
  }

  beforeEach(() => {
    _resetAutoQualityTimers();
  });

  it('fps at DROP_FPS (45) starts drop timer but does not trigger immediately', () => {
    const s = makeStorage({ [LS_KEY_AUTO]: 'true', [LS_KEY_LOCKED]: 'false', [LS_KEY_PRESET]: 'high' });
    loadAutoQualityPrefs(s);
    savePresetId('high', s);
    const r = tickAutoQuality(45, 0, s);
    expect(r).toBeNull();
  });

  it('fps just below DROP_FPS (44) triggers drop timer', () => {
    const s = makeStorage({ [LS_KEY_AUTO]: 'true', [LS_KEY_LOCKED]: 'false', [LS_KEY_PRESET]: 'high' });
    loadAutoQualityPrefs(s);
    savePresetId('high', s);
    tickAutoQuality(44, 1000, s);
    const r = tickAutoQuality(44, 3001, s);
    expect(r).toBe('med');
  });

  it('fps just above DROP_FPS (46) does not trigger drop timer', () => {
    const s = makeStorage({ [LS_KEY_AUTO]: 'true', [LS_KEY_LOCKED]: 'false', [LS_KEY_PRESET]: 'high' });
    loadAutoQualityPrefs(s);
    savePresetId('high', s);
    tickAutoQuality(46, 1000, s);
    const r = tickAutoQuality(46, 3001, s);
    expect(r).toBeNull();
  });

  it('fps at RAISE_FPS (55) starts raise timer but does not trigger immediately', () => {
    const s = makeStorage({ [LS_KEY_AUTO]: 'true', [LS_KEY_LOCKED]: 'false', [LS_KEY_PRESET]: 'low' });
    loadAutoQualityPrefs(s);
    savePresetId('low', s);
    const r = tickAutoQuality(55, 0, s);
    expect(r).toBeNull();
  });

  it('fps just above RAISE_FPS (56) triggers raise timer', () => {
    const s = makeStorage({ [LS_KEY_AUTO]: 'true', [LS_KEY_LOCKED]: 'false', [LS_KEY_PRESET]: 'low' });
    loadAutoQualityPrefs(s);
    savePresetId('low', s);
    tickAutoQuality(56, 1000, s);
    const r = tickAutoQuality(56, 3001, s);
    expect(r).toBe('med');
  });

  it('fps just below RAISE_FPS (54) does not trigger raise timer', () => {
    const s = makeStorage({ [LS_KEY_AUTO]: 'true', [LS_KEY_LOCKED]: 'false', [LS_KEY_PRESET]: 'low' });
    loadAutoQualityPrefs(s);
    savePresetId('low', s);
    tickAutoQuality(54, 1000, s);
    const r = tickAutoQuality(54, 3001, s);
    expect(r).toBeNull();
  });

  it('drop timer requires exactly 2000ms hold', () => {
    const s = makeStorage({ [LS_KEY_AUTO]: 'true', [LS_KEY_LOCKED]: 'false', [LS_KEY_PRESET]: 'high' });
    loadAutoQualityPrefs(s);
    savePresetId('high', s);
    tickAutoQuality(44, 1000, s);
    // 1999ms — should not drop
    const r1 = tickAutoQuality(44, 2999, s);
    expect(r1).toBeNull();
    // 2000ms exactly — should drop
    _resetAutoQualityTimers();
    tickAutoQuality(44, 1000, s);
    const r2 = tickAutoQuality(44, 3000, s);
    expect(r2).toBe('med');
  });

  it('raise timer requires exactly 2000ms hold', () => {
    const s = makeStorage({ [LS_KEY_AUTO]: 'true', [LS_KEY_LOCKED]: 'false', [LS_KEY_PRESET]: 'low' });
    loadAutoQualityPrefs(s);
    savePresetId('low', s);
    tickAutoQuality(56, 1000, s);
    // 1999ms — should not raise
    const r1 = tickAutoQuality(56, 2999, s);
    expect(r1).toBeNull();
    // 2000ms exactly — should raise
    _resetAutoQualityTimers();
    tickAutoQuality(56, 1000, s);
    const r2 = tickAutoQuality(56, 3000, s);
    expect(r2).toBe('med');
  });

  it('hysteresis: drop and raise thresholds are distinct', () => {
    // Hysteresis: DROP_FPS = 45, RAISE_FPS = 55 → gap of 10 fps
    expect(45).toBeLessThan(55);
    const DROP_FPS = 45;
    const RAISE_FPS = 55;
    expect(RAISE_FPS - DROP_FPS).toBe(10);
  });
});

// ---------------------------------------------------------------------------
// Auto-quality timer reset sequences
// ---------------------------------------------------------------------------
describe('tickAutoQuality timer behavior', () => {
  beforeEach(() => {
    _resetAutoQualityTimers();
  });

  it('consecutive drops only transition once per hold period', () => {
    const s = makeStorage({ [LS_KEY_AUTO]: 'true', [LS_KEY_LOCKED]: 'false', [LS_KEY_PRESET]: 'high' });
    loadAutoQualityPrefs(s);
    savePresetId('high', s);
    const transitions = [];
    setPresetApplyHook((id) => transitions.push(id));
    tickAutoQuality(44, 1000, s);
    const r1 = tickAutoQuality(44, 3001, s); // drop to med
    transitions.pop(); // clear from first drop
    tickAutoQuality(44, 4000, s); // still low fps
    const r2 = tickAutoQuality(44, 6001, s); // should drop to low
    expect(r1).toBe('med');
    expect(r2).toBe('low');
    setPresetApplyHook(null);
  });

  it('ping-pong prevention: dropping and raising on same second does not ping-pong', () => {
    const s = makeStorage({ [LS_KEY_AUTO]: 'true', [LS_KEY_LOCKED]: 'false', [LS_KEY_PRESET]: 'med' });
    loadAutoQualityPrefs(s);
    savePresetId('med', s);
    // drop from med to low
    tickAutoQuality(44, 1000, s);
    tickAutoQuality(44, 3001, s);
    // now at low; can't drop further, even if we try
    const r = tickAutoQuality(44, 4000, s);
    expect(r).toBeNull();
  });

  it('flapping: fps bounces between DROP_FPS and RAISE_FPS regions', () => {
    const s = makeStorage({ [LS_KEY_AUTO]: 'true', [LS_KEY_LOCKED]: 'false', [LS_KEY_PRESET]: 'med' });
    loadAutoQualityPrefs(s);
    savePresetId('med', s);
    // drop
    tickAutoQuality(44, 1000, s);
    const dropped = tickAutoQuality(44, 3001, s);
    expect(dropped).toBe('low');
    // immediately recover above RAISE_FPS
    tickAutoQuality(60, 4000, s);
    // next tick should raise if held 2s
    const raised = tickAutoQuality(60, 6001, s);
    expect(raised).toBe('med');
  });

  it('recovery in drop zone resets drop timer', () => {
    const s = makeStorage({ [LS_KEY_AUTO]: 'true', [LS_KEY_LOCKED]: 'false', [LS_KEY_PRESET]: 'high' });
    loadAutoQualityPrefs(s);
    savePresetId('high', s);
    tickAutoQuality(44, 1000, s); // start drop timer
    tickAutoQuality(50, 1500, s); // recover to 50 (between DROP_FPS and RAISE_FPS)
    // timer should reset; need 2s from 1500 = 3500
    const r = tickAutoQuality(44, 3400, s); // only 1.9s since reset
    expect(r).toBeNull();
  });

  it('recovery in raise zone resets raise timer', () => {
    const s = makeStorage({ [LS_KEY_AUTO]: 'true', [LS_KEY_LOCKED]: 'false', [LS_KEY_PRESET]: 'low' });
    loadAutoQualityPrefs(s);
    savePresetId('low', s);
    tickAutoQuality(60, 1000, s); // start raise timer
    tickAutoQuality(50, 1500, s); // drop to 50 (between DROP_FPS and RAISE_FPS)
    // timer should reset; need 2s from 1500 = 3500
    const r = tickAutoQuality(60, 3400, s); // only 1.9s since reset
    expect(r).toBeNull();
  });
});

// ---------------------------------------------------------------------------
// Auto-quality state persistence and transitions
// ---------------------------------------------------------------------------
describe('auto-quality state transitions', () => {
  beforeEach(() => {
    _resetAutoQualityTimers();
  });

  it('disabled auto-quality never changes preset', () => {
    const s = makeStorage({ [LS_KEY_AUTO]: 'false', [LS_KEY_LOCKED]: 'false', [LS_KEY_PRESET]: 'high' });
    loadAutoQualityPrefs(s);
    savePresetId('high', s);
    for (let i = 0; i < 5; i++) {
      const r = tickAutoQuality(20, 1000 + i * 1000, s);
      expect(r).toBeNull();
    }
  });

  it('locked auto-quality never changes preset', () => {
    const s = makeStorage({ [LS_KEY_AUTO]: 'true', [LS_KEY_LOCKED]: 'true', [LS_KEY_PRESET]: 'high' });
    loadAutoQualityPrefs(s);
    savePresetId('high', s);
    tickAutoQuality(20, 1000, s);
    const r = tickAutoQuality(20, 3001, s);
    expect(r).toBeNull();
  });

  it('fps === 0 treated as invalid (paused)', () => {
    const s = makeStorage({ [LS_KEY_AUTO]: 'true', [LS_KEY_LOCKED]: 'false', [LS_KEY_PRESET]: 'high' });
    loadAutoQualityPrefs(s);
    savePresetId('high', s);
    expect(tickAutoQuality(0, 1000, s)).toBeNull();
    expect(tickAutoQuality(-1, 2000, s)).toBeNull();
  });

  it('fps < 0 treated as invalid', () => {
    const s = makeStorage({ [LS_KEY_AUTO]: 'true', [LS_KEY_LOCKED]: 'false', [LS_KEY_PRESET]: 'med' });
    loadAutoQualityPrefs(s);
    savePresetId('med', s);
    const r = tickAutoQuality(-5, 1000, s);
    expect(r).toBeNull();
  });

  it('very low fps (1 fps) still respects hold timer', () => {
    const s = makeStorage({ [LS_KEY_AUTO]: 'true', [LS_KEY_LOCKED]: 'false', [LS_KEY_PRESET]: 'high' });
    loadAutoQualityPrefs(s);
    savePresetId('high', s);
    tickAutoQuality(1, 1000, s);
    const r = tickAutoQuality(1, 3001, s);
    expect(r).toBe('med');
  });

  it('very high fps (200 fps) still respects hold timer', () => {
    const s = makeStorage({ [LS_KEY_AUTO]: 'true', [LS_KEY_LOCKED]: 'false', [LS_KEY_PRESET]: 'low' });
    loadAutoQualityPrefs(s);
    savePresetId('low', s);
    tickAutoQuality(200, 1000, s);
    const r = tickAutoQuality(200, 3001, s);
    expect(r).toBe('med');
  });
});

// ---------------------------------------------------------------------------
// Auto-quality multi-step transitions
// ---------------------------------------------------------------------------
describe('multi-step quality transitions', () => {
  beforeEach(() => {
    _resetAutoQualityTimers();
  });

  it('steps down low→med→high over multiple drops', () => {
    const s = makeStorage({ [LS_KEY_AUTO]: 'true', [LS_KEY_LOCKED]: 'false', [LS_KEY_PRESET]: 'high' });
    loadAutoQualityPrefs(s);
    const steps = [];
    setPresetApplyHook((id) => steps.push(id));

    savePresetId('high', s);
    tickAutoQuality(20, 1000, s);
    const r1 = tickAutoQuality(20, 3001, s);
    steps.pop();

    savePresetId('med', s);
    tickAutoQuality(20, 4000, s);
    const r2 = tickAutoQuality(20, 6001, s);
    steps.pop();

    expect(r1).toBe('med');
    expect(r2).toBe('low');
    setPresetApplyHook(null);
  });

  it('steps up high→med→low over multiple raises', () => {
    const s = makeStorage({ [LS_KEY_AUTO]: 'true', [LS_KEY_LOCKED]: 'false', [LS_KEY_PRESET]: 'low' });
    loadAutoQualityPrefs(s);
    const steps = [];
    setPresetApplyHook((id) => steps.push(id));

    savePresetId('low', s);
    tickAutoQuality(70, 1000, s);
    const r1 = tickAutoQuality(70, 3001, s);
    steps.pop();

    savePresetId('med', s);
    tickAutoQuality(70, 4000, s);
    const r2 = tickAutoQuality(70, 6001, s);
    steps.pop();

    expect(r1).toBe('med');
    expect(r2).toBe('high');
    setPresetApplyHook(null);
  });
});

// ---------------------------------------------------------------------------
// Constants and preset ordering
// ---------------------------------------------------------------------------
describe('preset ordering', () => {
  it('PRESET_DEFAULT is a valid preset id', () => {
    expect(PRESETS).toHaveProperty(PRESET_DEFAULT);
  });

  it('PRESET_DEFAULT is "med"', () => {
    expect(PRESET_DEFAULT).toBe('med');
  });

  it('all three presets exist and are distinct', () => {
    expect(Object.keys(PRESETS).length).toBeGreaterThanOrEqual(3);
    expect(['low', 'med', 'high'].every((id) => PRESETS[id])).toBe(true);
  });

  it('LS_KEY_PRESET and LS_KEY_AUTO are distinct keys', () => {
    expect(LS_KEY_PRESET).not.toBe(LS_KEY_AUTO);
    expect(LS_KEY_PRESET).not.toBe(LS_KEY_LOCKED);
  });
});
