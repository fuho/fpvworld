import { describe, it, expect, beforeEach } from 'vitest';

// audio-master.js reads/writes the global localStorage stub (see test-setup.js)
// and pushes its state into the three engine modules at import. We exercise the
// public surface: toggle flips + persists, and the persisted value is the one
// the engines are asked to honour.
import {
  isAudioMasterMuted, setAudioMasterMuted, toggleAudioMaster,
} from './audio-master.js';

const KEY = 'fpvsim.audioMuted';

describe('audio-master mute', () => {
  beforeEach(() => {
    localStorage.clear();
    setAudioMasterMuted(false); // known baseline regardless of import-time state
  });

  it('toggles the muted state', () => {
    expect(isAudioMasterMuted()).toBe(false);
    expect(toggleAudioMaster()).toBe(true);
    expect(isAudioMasterMuted()).toBe(true);
    expect(toggleAudioMaster()).toBe(false);
    expect(isAudioMasterMuted()).toBe(false);
  });

  it('persists the state to localStorage as a string flag', () => {
    setAudioMasterMuted(true);
    expect(localStorage.getItem(KEY)).toBe('true');
    setAudioMasterMuted(false);
    expect(localStorage.getItem(KEY)).toBe('false');
  });

  it('coerces truthy/falsy inputs to a boolean', () => {
    expect(setAudioMasterMuted(1)).toBe(true);
    expect(setAudioMasterMuted(0)).toBe(false);
    expect(setAudioMasterMuted('')).toBe(false);
  });
});
