import { describe, it, expect, beforeEach } from 'vitest';
import {
  loadCustomBindings,
  saveCustomBindings,
  mergeBindings,
  getActionForCode,
  actionForEvent, keyLabel, canAssign, changeBinding, resetBindings, loadBindings,
} from './keyboard-bindings.js';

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

describe('live keyboard assignments', () => {
  beforeEach(() => resetBindings(makeStorage()));

  it('resolves ? to help, without opening the unshifted Slash panel', () => {
    expect(actionForEvent({ key: '?', code: 'Slash' })).toBe('toggleHelp');
    expect(actionForEvent({ key: '/', code: 'Slash' })).toBe('toggleSpectralView');
    expect(actionForEvent({ key: 'k', code: 'KeyK' })).toBe('toggleKeymapView');
  });

  it('recognises a question mark on a different physical layout', () => {
    expect(actionForEvent({ key: '?', code: 'Comma' })).toBe('toggleHelp');
    expect(actionForEvent({ key: ',', code: 'Comma' })).toBe('screenshot');
  });

  it('moves an action off its old key across reload, including the displayed hint', () => {
    const store = makeStorage();
    changeBinding('toggleArm', 'F2', store);
    expect(actionForEvent({ code: 'F2' })).toBe('toggleArm');
    expect(actionForEvent({ code: 'Space' })).toBeUndefined();
    resetBindings(makeStorage());
    loadBindings({}, store);
    expect(keyLabel('toggleArm')).toBe('F2');
    expect(actionForEvent({ code: 'Space' })).toBeUndefined();
  });

  it('resolves a conflict without leaving a stale key label', () => {
    const store = makeStorage();
    changeBinding('toggleArm', 'KeyJ', store);
    expect(keyLabel('cycleTune')).toBe('');
    expect(keyLabel('toggleArm')).toBe('J');
    changeBinding('toggleArm', 'KeyL', store);
    expect(keyLabel('cycleTune')).toBe('J');
    expect(keyLabel('toggleArm')).toBe('L');
    resetBindings(store);
    expect(keyLabel('toggleArm')).toBe('Space');
    expect(keyLabel('downloadBlackbox')).toBe('L');
  });

  it('includes menu-only commands when assigned', () => {
    const store = makeStorage();
    changeBinding('toggleGateEditor', 'KeyZ', store);
    loadBindings({ gateEditor: 'toggleGateEditor' }, store);
    expect(actionForEvent({ code: 'KeyZ' })).toBe('toggleGateEditor');
  });

  it('ignores malformed and obsolete stored assignments', () => {
    const store = makeStorage();
    saveCustomBindings({ Space: 'bad', KeyW: 'toggleArm', Escape: 'toggleArm', KeyR: 45 }, store);
    loadBindings({}, store);
    expect(keyLabel('toggleArm')).toBe('Space');
    expect(keyLabel('reset')).toBe('R');
  });

  it.each(['Escape', 'KeyW', 'KeyA', 'ArrowUp', 'Tab', 'ShiftRight', 'MetaLeft', 'Unidentified', ''])(
    'reserves %s for flight axes or browser navigation', code => {
      expect(canAssign(code)).toBe(false);
      expect(changeBinding('toggleArm', code, makeStorage())).toBe(false);
    },
  );
});
