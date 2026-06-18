import { describe, it, expect, beforeEach, afterEach } from 'vitest';
import {
  FLAGS_REGISTRY,
  LS_KEY,
  loadFlags,
  saveFlags,
  applyFlagsToOverride,
  hydrateFeelOverridesFromStorage,
} from './feature-flags-panel.js';

// Minimal localStorage stub
function makeStorage() {
  const store = {};
  return {
    getItem: (k) => (k in store ? store[k] : null),
    setItem: (k, v) => { store[k] = String(v); },
    removeItem: (k) => { delete store[k]; },
    clear: () => { for (const k of Object.keys(store)) delete store[k]; },
  };
}

describe('FLAGS_REGISTRY', () => {
  it('contains at least one flag', () => {
    expect(FLAGS_REGISTRY.length).toBeGreaterThan(0);
  });

  it('every entry has required fields (id, label, description, default)', () => {
    for (const flag of FLAGS_REGISTRY) {
      expect(typeof flag.id).toBe('string');
      expect(flag.id.length).toBeGreaterThan(0);
      expect(typeof flag.label).toBe('string');
      expect(flag.label.length).toBeGreaterThan(0);
      expect(typeof flag.description).toBe('string');
      expect(typeof flag.default).toBe('boolean');
    }
  });

  it('includes dramaticRates flag', () => {
    const ids = FLAGS_REGISTRY.map((f) => f.id);
    expect(ids).toContain('dramaticRates');
  });

  it('dramaticRates defaults to false', () => {
    const flag = FLAGS_REGISTRY.find((f) => f.id === 'dramaticRates');
    expect(flag.default).toBe(false);
  });
});

describe('loadFlags', () => {
  it('returns default values when storage is empty', () => {
    const s = makeStorage();
    const values = loadFlags(s);
    for (const flag of FLAGS_REGISTRY) {
      expect(values[flag.id]).toBe(flag.default);
    }
  });

  it('returns saved values from storage', () => {
    const s = makeStorage();
    s.setItem(LS_KEY, JSON.stringify({ dramaticRates: true }));
    const values = loadFlags(s);
    expect(values.dramaticRates).toBe(true);
  });

  it('falls back to default for flags missing from saved data', () => {
    const s = makeStorage();
    s.setItem(LS_KEY, JSON.stringify({})); // saved but key missing
    const values = loadFlags(s);
    expect(values.dramaticRates).toBe(false); // default
  });

  it('handles corrupt JSON gracefully', () => {
    const s = makeStorage();
    s.setItem(LS_KEY, 'not-valid-json');
    expect(() => loadFlags(s)).not.toThrow();
    const values = loadFlags(s);
    for (const flag of FLAGS_REGISTRY) {
      expect(values[flag.id]).toBe(flag.default);
    }
  });

  it('handles null storage gracefully', () => {
    expect(() => loadFlags(null)).not.toThrow();
    const values = loadFlags(null);
    for (const flag of FLAGS_REGISTRY) {
      expect(values[flag.id]).toBe(flag.default);
    }
  });
});

describe('saveFlags', () => {
  it('persists values to storage', () => {
    const s = makeStorage();
    saveFlags({ dramaticRates: true }, s);
    const raw = s.getItem(LS_KEY);
    const parsed = JSON.parse(raw);
    expect(parsed.dramaticRates).toBe(true);
  });

  it('round-trips: save then load recovers the value', () => {
    const s = makeStorage();
    saveFlags({ dramaticRates: true }, s);
    const loaded = loadFlags(s);
    expect(loaded.dramaticRates).toBe(true);
  });

  it('handles null storage gracefully', () => {
    expect(() => saveFlags({ dramaticRates: true }, null)).not.toThrow();
  });
});

describe('applyFlagsToOverride', () => {
  let original;
  beforeEach(() => { original = globalThis.fpvFeelOverride; });
  afterEach(() => {
    if (original === undefined) delete globalThis.fpvFeelOverride;
    else globalThis.fpvFeelOverride = original;
  });

  it('sets fpvFeelOverride keys from values', () => {
    delete globalThis.fpvFeelOverride;
    applyFlagsToOverride({ dramaticRates: true });
    expect(globalThis.fpvFeelOverride.dramaticRates).toBe(true);
  });

  it('creates fpvFeelOverride if it does not exist', () => {
    delete globalThis.fpvFeelOverride;
    applyFlagsToOverride({ dramaticRates: false });
    expect(typeof globalThis.fpvFeelOverride).toBe('object');
  });

  it('merges into existing fpvFeelOverride without clobbering other keys', () => {
    globalThis.fpvFeelOverride = { someOtherKey: 99 };
    applyFlagsToOverride({ dramaticRates: true });
    expect(globalThis.fpvFeelOverride.someOtherKey).toBe(99);
    expect(globalThis.fpvFeelOverride.dramaticRates).toBe(true);
  });

  it('sets dramaticRates=false correctly', () => {
    globalThis.fpvFeelOverride = { dramaticRates: true };
    applyFlagsToOverride({ dramaticRates: false });
    expect(globalThis.fpvFeelOverride.dramaticRates).toBe(false);
  });
});

describe('hydrateFeelOverridesFromStorage', () => {
  let original;
  beforeEach(() => { original = globalThis.fpvFeelOverride; });
  afterEach(() => {
    if (original === undefined) delete globalThis.fpvFeelOverride;
    else globalThis.fpvFeelOverride = original;
  });

  it('applies stored flag values to fpvFeelOverride on hydrate', () => {
    delete globalThis.fpvFeelOverride;
    const s = makeStorage();
    s.setItem(LS_KEY, JSON.stringify({ dramaticRates: true }));
    hydrateFeelOverridesFromStorage(s);
    expect(globalThis.fpvFeelOverride.dramaticRates).toBe(true);
  });

  it('applies default (false) when storage has nothing', () => {
    delete globalThis.fpvFeelOverride;
    const s = makeStorage();
    hydrateFeelOverridesFromStorage(s);
    expect(globalThis.fpvFeelOverride.dramaticRates).toBe(false);
  });
});
