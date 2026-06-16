import { describe, it, expect, beforeEach } from 'vitest';
import {
  SETTINGS_SCHEMA, EXPORT_FORMAT, EXPORT_VERSION,
  listStorageKeys, collectSettings, collectSafeKeys,
  buildExport, validateImport, applyImport, resetAllSettings, importFromString,
} from './settings-panel.js';

// A self-contained Storage stub that implements the full Storage API
// (length/key/getItem/setItem/removeItem and enumerable own keys) so the
// key-enumeration logic is exercised the same way it runs in a real browser.
function makeStorage(initial = {}) {
  const map = new Map(Object.entries(initial));
  const s = {
    getItem: (k) => (map.has(k) ? map.get(k) : null),
    setItem: (k, v) => { map.set(k, String(v)); sync(); },
    removeItem: (k) => { map.delete(k); sync(); },
    clear: () => { map.clear(); sync(); },
    key: (i) => Array.from(map.keys())[i] ?? null,
    get length() { return map.size; },
  };
  // Mirror keys as own enumerable props so Object.keys(s) sees them, like the
  // real localStorage. (Skip the method names.)
  const reserved = new Set(['getItem', 'setItem', 'removeItem', 'clear', 'key', 'length']);
  function sync() {
    for (const k of Object.keys(s)) {
      if (!reserved.has(k) && !map.has(k)) delete s[k];
    }
    for (const k of map.keys()) {
      if (!reserved.has(k)) s[k] = map.get(k);
    }
  }
  sync();
  return s;
}

// A realistic, full setup across every schema family.
function fullSetup() {
  return makeStorage({
    'fpvsim.audioParams': JSON.stringify({ rpmGain: 0.8 }),
    'fpv_filter_mode': 'crt',
    'controller_mapping_RadioMaster Pocket': JSON.stringify({ axes: [], buttons: [] }),
    'controller_mapping_Xbox': JSON.stringify({ axes: [], buttons: [] }),
    'fpvsim_tunes_Whoop': JSON.stringify([{ name: 'soft' }]),
    'fpvsim_tunes_5inch': JSON.stringify([{ name: 'race' }]),
    'fpvsim.audiolab.presets': JSON.stringify({ a: 1 }),
    // A foreign key the panel must never touch:
    'some-other-app': 'leave-me',
  });
}

describe('listStorageKeys', () => {
  it('enumerates via own keys and the key(i)/length API', () => {
    const s = fullSetup();
    const keys = listStorageKeys(s);
    expect(keys).toContain('fpvsim.audioParams');
    expect(keys).toContain('controller_mapping_Xbox');
    expect(keys).toContain('some-other-app');
  });

  it('returns [] for null storage', () => {
    expect(listStorageKeys(null)).toEqual([]);
  });
});

describe('collectSettings', () => {
  it('groups present keys by schema entry and counts prefix families', () => {
    const groups = collectSettings(fullSetup());
    const byId = Object.fromEntries(groups.map(g => [g.id, g]));
    expect(byId.audioParams.count).toBe(1);
    expect(byId.fpvFilter.count).toBe(1);
    expect(byId.controllerMapping.count).toBe(2);
    expect(byId.tunes.count).toBe(2);
    expect(byId.audiolabPresets.count).toBe(1);
    // Families that aren't present read as zero, not absent.
    expect(byId.audiolabMidi.count).toBe(0);
  });

  it('never surfaces foreign keys', () => {
    const groups = collectSettings(fullSetup());
    const allKeys = groups.flatMap(g => g.keys);
    expect(allKeys).not.toContain('some-other-app');
  });

  it('has one group per schema entry', () => {
    expect(collectSettings(fullSetup())).toHaveLength(SETTINGS_SCHEMA.length);
  });
});

describe('collectSafeKeys', () => {
  it('flattens every concrete safe key, sorted and deduped, excluding foreign', () => {
    const keys = collectSafeKeys(fullSetup());
    expect(keys).toEqual([
      'controller_mapping_RadioMaster Pocket',
      'controller_mapping_Xbox',
      'fpv_filter_mode',
      'fpvsim.audioParams',
      'fpvsim.audiolab.presets',
      'fpvsim_tunes_5inch',
      'fpvsim_tunes_Whoop',
    ]);
    expect(keys).not.toContain('some-other-app');
  });

  it('is empty when storage is empty', () => {
    expect(collectSafeKeys(makeStorage())).toEqual([]);
  });
});

describe('buildExport', () => {
  it('captures raw stored values verbatim with format metadata', () => {
    const payload = buildExport(fullSetup());
    expect(payload.format).toBe(EXPORT_FORMAT);
    expect(payload.version).toBe(EXPORT_VERSION);
    expect(typeof payload.exportedAt).toBe('string');
    expect(payload.data['fpv_filter_mode']).toBe('crt');
    expect(payload.data['fpvsim.audioParams']).toBe(JSON.stringify({ rpmGain: 0.8 }));
    expect(payload.data['some-other-app']).toBeUndefined();
  });
});

describe('validateImport', () => {
  it('accepts the wrapped format and keeps only safe schema keys', () => {
    const r = validateImport({
      format: EXPORT_FORMAT, version: 1,
      data: { 'fpv_filter_mode': 'vhs', 'some-other-app': 'nope' },
    });
    expect(r.ok).toBe(true);
    expect(r.data).toEqual({ 'fpv_filter_mode': 'vhs' });
    expect(r.count).toBe(1);
  });

  it('accepts a bare key/value object', () => {
    const r = validateImport({ 'fpvsim_tunes_Whoop': '[]' });
    expect(r.ok).toBe(true);
    expect(r.data).toEqual({ 'fpvsim_tunes_Whoop': '[]' });
  });

  it('rejects a wrong format marker', () => {
    const r = validateImport({ format: 'something-else', data: { 'fpv_filter_mode': 'x' } });
    expect(r.ok).toBe(false);
    expect(r.error).toMatch(/format/i);
  });

  it('rejects non-objects', () => {
    expect(validateImport(null).ok).toBe(false);
    expect(validateImport('nope').ok).toBe(false);
    expect(validateImport(42).ok).toBe(false);
  });

  it('rejects a file with no recognised keys', () => {
    const r = validateImport({ foo: 'bar', baz: 'qux' });
    expect(r.ok).toBe(false);
    expect(r.error).toMatch(/no recognised/i);
  });

  it('ignores non-string values', () => {
    const r = validateImport({ 'fpv_filter_mode': 'ok', 'fpvsim.audioParams': { not: 'a string' } });
    expect(r.ok).toBe(true);
    expect(r.data).toEqual({ 'fpv_filter_mode': 'ok' });
  });
});

describe('applyImport + resetAllSettings', () => {
  it('writes validated data verbatim to storage', () => {
    const s = makeStorage();
    const parsed = validateImport({ 'fpv_filter_mode': 'vhs', 'fpvsim_tunes_X': '[1,2]' });
    const n = applyImport(parsed, s);
    expect(n).toBe(2);
    expect(s.getItem('fpv_filter_mode')).toBe('vhs');
    expect(s.getItem('fpvsim_tunes_X')).toBe('[1,2]');
  });

  it('reset removes every safe key but leaves foreign keys alone', () => {
    const s = fullSetup();
    const removed = resetAllSettings(s);
    expect(removed).toBe(7);
    expect(collectSafeKeys(s)).toEqual([]);
    expect(s.getItem('some-other-app')).toBe('leave-me');
  });
});

describe('export -> import round-trip', () => {
  it('restores an identical safe-key set after a wipe', () => {
    const src = fullSetup();
    const exported = buildExport(src);
    const text = JSON.stringify(exported);

    // Wipe and restore into a fresh store.
    const dest = makeStorage({ 'some-other-app': 'pre-existing' });
    const result = importFromString(text, dest);

    expect(result.ok).toBe(true);
    expect(result.applied).toBe(Object.keys(exported.data).length);

    // Every safe key/value matches the source exactly.
    for (const key of collectSafeKeys(src)) {
      expect(dest.getItem(key)).toBe(src.getItem(key));
    }
    // The destination's own foreign key is untouched by the import.
    expect(dest.getItem('some-other-app')).toBe('pre-existing');
    // And the imported safe-key set equals the source's.
    expect(collectSafeKeys(dest)).toEqual(collectSafeKeys(src));
  });

  it('importFromString rejects invalid JSON', () => {
    const r = importFromString('{not valid json', makeStorage());
    expect(r.ok).toBe(false);
    expect(r.error).toMatch(/json/i);
  });
});

describe('keybindings round-trip', () => {
  const KB_KEY = 'fpvsim.keybindings';
  const KB_VALUE = '{"KeyA":"toggleArm"}';

  it('buildExport captures fpvsim.keybindings', () => {
    const s = makeStorage({ [KB_KEY]: KB_VALUE });
    const payload = buildExport(s);
    expect(payload.data[KB_KEY]).toBe(KB_VALUE);
  });

  it('applyImport restores fpvsim.keybindings into a fresh store', () => {
    const src = makeStorage({ [KB_KEY]: KB_VALUE });
    const exported = buildExport(src);
    const dest = makeStorage();
    const parsed = validateImport(exported);
    expect(parsed.ok).toBe(true);
    applyImport(parsed, dest);
    expect(dest.getItem(KB_KEY)).toBe(KB_VALUE);
  });

  it('resetAllSettings removes fpvsim.keybindings', () => {
    const s = makeStorage({ [KB_KEY]: KB_VALUE });
    resetAllSettings(s);
    expect(s.getItem(KB_KEY)).toBeNull();
  });

  it('collectSettings includes a group with id "keybindings" when the key is present', () => {
    const s = makeStorage({ [KB_KEY]: KB_VALUE });
    const groups = collectSettings(s);
    const kbGroup = groups.find(g => g.id === 'keybindings');
    expect(kbGroup).toBeDefined();
    expect(kbGroup.count).toBe(1);
    expect(kbGroup.keys).toContain(KB_KEY);
  });
});
