import { describe, it, expect, beforeEach } from 'vitest';
import { nextBg, clampRect, serializeState, parseState, wasPersistedOpen, setWindowStorage } from './window-chrome.js';

describe('nextBg', () => {
  it('cycles solid -> dim -> transparent -> solid', () => {
    expect(nextBg('solid')).toBe('dim');
    expect(nextBg('dim')).toBe('transparent');
    expect(nextBg('transparent')).toBe('solid');
  });

  it('treats an unknown state as the start of the cycle', () => {
    expect(nextBg('bogus')).toBe('solid'); // indexOf -1 -> (-1+1)%3 = 0
  });
});

describe('clampRect', () => {
  it('keeps the titlebar below the menu bar and a strip on-screen', () => {
    const r = clampRect({ left: -500, top: -50, width: 200, height: 100 }, 1000, 800, 26);
    expect(r.top).toBe(26); // never tucked under the menu
    expect(r.left).toBe(-160); // keep 40px (200 - 40) grabbable at the left edge
  });

  it('clamps the right/bottom edges to keep a grabbable strip', () => {
    const r = clampRect({ left: 5000, top: 5000, width: 200, height: 100 }, 1000, 800, 26);
    expect(r.left).toBe(1000 - 40);
    expect(r.top).toBe(800 - 40);
  });

  it('leaves an in-bounds rect untouched', () => {
    const r = clampRect({ left: 100, top: 100, width: 200, height: 100 }, 1000, 800, 26);
    expect(r.left).toBe(100);
    expect(r.top).toBe(100);
  });
});

describe('wasPersistedOpen', () => {
  // Use a fresh in-memory Map as localStorage for each test.
  let store;
  beforeEach(() => {
    store = new Map();
    setWindowStorage({ getItem: (k) => store.get(k) ?? null, setItem: (k, v) => store.set(k, v) });
  });

  it('returns true when the saved state has open: true', () => {
    store.set('fpvwin_my-panel', JSON.stringify({ open: true, bg: 'solid' }));
    expect(wasPersistedOpen('my-panel')).toBe(true);
  });

  it('returns false when the saved state has open: false', () => {
    store.set('fpvwin_my-panel', JSON.stringify({ open: false }));
    expect(wasPersistedOpen('my-panel')).toBe(false);
  });

  it('returns false when there is no saved state (panel never opened)', () => {
    expect(wasPersistedOpen('never-opened')).toBe(false);
  });

  it('returns false when the stored value is malformed JSON', () => {
    store.set('fpvwin_bad', 'not-json');
    expect(wasPersistedOpen('bad')).toBe(false);
  });
});

describe('serializeState / parseState', () => {
  it('round-trips a window state object', () => {
    const s = { left: 10, top: 20, width: 300, height: 200, bg: 'dim', open: true };
    expect(parseState(serializeState(s))).toEqual(s);
  });

  it('returns null for empty / invalid / non-object input', () => {
    expect(parseState('')).toBeNull();
    expect(parseState(null)).toBeNull();
    expect(parseState('not json')).toBeNull();
    expect(parseState('123')).toBeNull(); // valid JSON, but not an object
  });
});
