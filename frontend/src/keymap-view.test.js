import { describe, it, expect, beforeEach } from 'vitest';
import {
  loadCustomBindings,
  saveCustomBindings,
  mergeBindings,
  getActionForCode,
  shouldToggleKeymap,
  shouldCloseKeymap,
} from './keymap-view.js';

// Stub storage compatible with the Web Storage API
function makeStorage(initial = {}) {
  const data = { ...initial };
  return {
    getItem: (k) => (k in data ? data[k] : null),
    setItem: (k, v) => { data[k] = v; },
    removeItem: (k) => { delete data[k]; },
    clear: () => { for (const k of Object.keys(data)) delete data[k]; },
    get length() { return Object.keys(data).length; },
    key: (i) => Object.keys(data)[i] ?? null,
    _data: data,
  };
}

const DEFAULT_MAP = {
  'Space': 'toggleArm',
  'KeyR': 'reset',
  'KeyV': 'switchCamera',
  'KeyN': 'cycleFlightMode',
};

describe('loadCustomBindings', () => {
  it('returns {} when storage is empty', () => {
    const s = makeStorage();
    expect(loadCustomBindings(s)).toEqual({});
  });

  it('parses a stored JSON object', () => {
    const s = makeStorage({ 'fpvsim.keybindings': '{"KeyQ":"toggleArm"}' });
    expect(loadCustomBindings(s)).toEqual({ KeyQ: 'toggleArm' });
  });

  it('returns {} when storage returns null (missing key)', () => {
    const s = makeStorage();
    expect(loadCustomBindings(s)).toEqual({});
  });

  it('returns {} on malformed JSON', () => {
    const s = makeStorage({ 'fpvsim.keybindings': 'not-json' });
    expect(loadCustomBindings(s)).toEqual({});
  });

  it('returns {} when the parsed value is not an object', () => {
    const s = makeStorage({ 'fpvsim.keybindings': '"string"' });
    expect(loadCustomBindings(s)).toEqual({});
    const s2 = makeStorage({ 'fpvsim.keybindings': '[1,2]' });
    expect(loadCustomBindings(s2)).toEqual({});
  });
});

describe('saveCustomBindings', () => {
  it('writes JSON under the correct key', () => {
    const s = makeStorage();
    saveCustomBindings({ KeyQ: 'toggleArm' }, s);
    expect(s._data['fpvsim.keybindings']).toBe('{"KeyQ":"toggleArm"}');
  });

  it('overwrites a previous value', () => {
    const s = makeStorage({ 'fpvsim.keybindings': '{"KeyQ":"reset"}' });
    saveCustomBindings({ KeyE: 'reset' }, s);
    expect(loadCustomBindings(s)).toEqual({ KeyE: 'reset' });
  });
});

describe('mergeBindings', () => {
  it('returns default map when custom is empty', () => {
    expect(mergeBindings(DEFAULT_MAP, {})).toEqual(DEFAULT_MAP);
  });

  it('custom override wins on conflict', () => {
    const custom = { Space: 'switchCamera' };
    const merged = mergeBindings(DEFAULT_MAP, custom);
    expect(merged.Space).toBe('switchCamera');
    // Others unchanged
    expect(merged.KeyR).toBe('reset');
  });

  it('custom-only binding is preserved', () => {
    const merged = mergeBindings(DEFAULT_MAP, { KeyQ: 'toggleAirmode' });
    expect(merged.KeyQ).toBe('toggleAirmode');
  });

  it('does not mutate the inputs', () => {
    const def = { Space: 'toggleArm' };
    const cus = { Space: 'reset' };
    mergeBindings(def, cus);
    expect(def.Space).toBe('toggleArm');
    expect(cus.Space).toBe('reset');
  });

  it('handles null/undefined customMap gracefully', () => {
    expect(mergeBindings(DEFAULT_MAP, null)).toEqual(DEFAULT_MAP);
    expect(mergeBindings(DEFAULT_MAP, undefined)).toEqual(DEFAULT_MAP);
  });
});

describe('getActionForCode', () => {
  const custom = { KeyQ: 'switchCamera', Space: 'toggleAirmode' };

  it('returns custom binding when present', () => {
    expect(getActionForCode('KeyQ', DEFAULT_MAP, custom)).toBe('switchCamera');
  });

  it('custom overrides default for the same code', () => {
    // Space is in both; custom wins
    expect(getActionForCode('Space', DEFAULT_MAP, custom)).toBe('toggleAirmode');
  });

  it('falls back to default when no custom binding', () => {
    expect(getActionForCode('KeyR', DEFAULT_MAP, custom)).toBe('reset');
  });

  it('returns null when neither map has the code', () => {
    expect(getActionForCode('KeyZ', DEFAULT_MAP, custom)).toBeNull();
  });

  it('returns null for empty maps', () => {
    expect(getActionForCode('Space', {}, {})).toBeNull();
  });
});

// Helper: make a minimal KeyboardEvent-like object.
function makeKeyEvent({ key, code = '', tagName = null, target = null }) {
  const t = target ?? (tagName ? { tagName } : { tagName: 'BODY' });
  return { key, code, target: t };
}

describe('shouldToggleKeymap', () => {
  it('returns true for "?" key on a non-input element', () => {
    expect(shouldToggleKeymap(makeKeyEvent({ key: '?' }))).toBe(true);
  });

  it('returns true for Slash key (unshifted "/")', () => {
    expect(shouldToggleKeymap(makeKeyEvent({ key: '/', code: 'Slash' }))).toBe(true);
  });

  it('returns false when typing in a foreign INPUT element', () => {
    const inputEl = { tagName: 'INPUT' };
    expect(shouldToggleKeymap(makeKeyEvent({ key: '?', target: inputEl }))).toBe(false);
  });

  it('returns true for "?" when target is the keymap search box itself', () => {
    const searchEl = { tagName: 'INPUT' };
    expect(shouldToggleKeymap(makeKeyEvent({ key: '?', target: searchEl }), searchEl)).toBe(true);
  });

  it('returns false for unrelated keys', () => {
    expect(shouldToggleKeymap(makeKeyEvent({ key: 'a' }))).toBe(false);
    expect(shouldToggleKeymap(makeKeyEvent({ key: 'Escape' }))).toBe(false);
    expect(shouldToggleKeymap(makeKeyEvent({ key: 'k' }))).toBe(false);
  });

  it('returns false for "/" with a non-Slash code (numpad or macro)', () => {
    expect(shouldToggleKeymap(makeKeyEvent({ key: '/', code: 'NumpadDivide' }))).toBe(false);
  });
});

describe('shouldCloseKeymap', () => {
  it('returns true for Escape key', () => {
    expect(shouldCloseKeymap(makeKeyEvent({ key: 'Escape' }))).toBe(true);
  });

  it('returns false for other keys', () => {
    expect(shouldCloseKeymap(makeKeyEvent({ key: '?' }))).toBe(false);
    expect(shouldCloseKeymap(makeKeyEvent({ key: 'Enter' }))).toBe(false);
    expect(shouldCloseKeymap(makeKeyEvent({ key: 'k' }))).toBe(false);
  });
});
