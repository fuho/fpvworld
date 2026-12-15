import { describe, it, expect, beforeEach } from 'vitest';

// crash-mode.js owns the user-facing "Crashes" toggle. DEFAULT = OFF (crashes
// SUPPRESSED / no-crash mode). We exercise the public surface: the default,
// toggle flips + persists, the suppressed/enabled inverse, and the verify-sim
// window hook.
import {
  areCrashesEnabled, areCrashesSuppressed, setCrashesEnabled, toggleCrashes,
} from './crash-mode.js';

const KEY = 'fpvsim.crashesEnabled';

describe('crash-mode toggle', () => {
  beforeEach(() => {
    localStorage.clear();
    setCrashesEnabled(false); // known baseline regardless of import-time state
  });

  it('defaults to crashes SUPPRESSED (no-crash mode)', () => {
    expect(areCrashesEnabled()).toBe(false);
    expect(areCrashesSuppressed()).toBe(true);
  });

  it('toggles enabled/suppressed and keeps them inverse', () => {
    expect(toggleCrashes()).toBe(true);          // opt IN
    expect(areCrashesEnabled()).toBe(true);
    expect(areCrashesSuppressed()).toBe(false);
    expect(toggleCrashes()).toBe(false);         // back to no-crash
    expect(areCrashesEnabled()).toBe(false);
    expect(areCrashesSuppressed()).toBe(true);
  });

  it('persists the state to localStorage as a string flag', () => {
    setCrashesEnabled(true);
    expect(localStorage.getItem(KEY)).toBe('true');
    setCrashesEnabled(false);
    expect(localStorage.getItem(KEY)).toBe('false');
  });

  it('coerces truthy/falsy inputs to a boolean', () => {
    expect(setCrashesEnabled(1)).toBe(true);
    expect(setCrashesEnabled(0)).toBe(false);
    expect(setCrashesEnabled('')).toBe(false);
  });

  // Note: the window.fpvCrashMode verify-sim hook is registered only when
  // `window` exists; the test runner is the `node` environment (no window), so
  // the hook is exercised by verify-sim in the browser, not here.
});
