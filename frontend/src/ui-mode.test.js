import { describe, it, expect, beforeEach } from 'vitest';
import {
  UI_MODE_KEY,
  UI_MODES,
  normalizeUiMode,
  resolveUiMode,
  setUiMode,
  getUiMode,
  toggleUiMode,
  onUiModeChange,
} from './ui-mode.js';

function makeStorage(initial = {}) {
  const map = { ...initial };
  return {
    getItem: (k) => (k in map ? map[k] : null),
    setItem: (k, v) => { map[k] = String(v); },
    removeItem: (k) => { delete map[k]; },
  };
}

describe('ui-mode', () => {
  beforeEach(() => {
    setUiMode(UI_MODES.GAME, { persist: false });
  });

  it('defaults to Game Mode when no query param or storage value exists', () => {
    expect(resolveUiMode('', makeStorage())).toBe('game');
  });

  it('reads persisted mode from localStorage', () => {
    expect(resolveUiMode('', makeStorage({ [UI_MODE_KEY]: 'advanced' }))).toBe('advanced');
    expect(resolveUiMode('', makeStorage({ [UI_MODE_KEY]: 'game' }))).toBe('game');
  });

  it('allows URL ?mode= to override persisted storage', () => {
    expect(resolveUiMode('?mode=advanced', makeStorage({ [UI_MODE_KEY]: 'game' }))).toBe('advanced');
    expect(resolveUiMode('?mode=game', makeStorage({ [UI_MODE_KEY]: 'advanced' }))).toBe('game');
  });

  it('normalizes aliases and ignores invalid values', () => {
    expect(normalizeUiMode('ADV')).toBe('advanced');
    expect(normalizeUiMode('pro')).toBe('advanced');
    expect(normalizeUiMode('simple')).toBe('game');
    expect(normalizeUiMode('nonsense')).toBeNull();
  });

  it('notifies listeners when toggling between game and advanced modes', () => {
    const storage = makeStorage();
    const seen = [];
    const unsub = onUiModeChange((m) => seen.push(m));
    expect(getUiMode()).toBe('game');
    toggleUiMode({ storage });
    expect(getUiMode()).toBe('advanced');
    expect(storage.getItem(UI_MODE_KEY)).toBe('advanced');
    toggleUiMode({ storage });
    expect(getUiMode()).toBe('game');
    expect(seen).toEqual(['advanced', 'game']);
    unsub();
  });
});
