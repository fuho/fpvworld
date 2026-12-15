// Crash mode — the user-facing "Crashes" toggle.
import { setRuntime } from './app-runtime.js';
//
// DEFAULT = OFF = "no-crash mode": a hard terrain/water contact does NOT pop the
// "*** CRASH ***" overlay, does NOT DNF a race, does NOT fail a training drill,
// and does NOT leave the craft dead — flight just continues. When the pilot opts
// IN (toggle ON), crashes behave exactly as before.
//
// Mechanism (see report): we DON'T blanket-enable Rust god_mode for suppression,
// because god_mode also FREEZES battery state-of-charge (lib.rs:286) and the
// battery OSD is a feature we want live in normal flight. Instead this module
// just exposes the boolean; main.js gates the JS crash-consequence sites on it
// (zeroing the per-frame `crashed` snapshot flag) and re-arms the FC if it
// self-disarmed on impact, so the physics — including battery drain — keep
// running untouched. When the user opts in, none of that gating fires and the
// existing crash system behaves as today.

const STORAGE_KEY = 'fpvsim.crashesEnabled';

// DEFAULT OFF: crashes are suppressed unless the user has explicitly opted in.
let enabled = false;
try {
  // Only an explicit stored 'true' enables crashes; anything else (missing,
  // 'false', garbage) keeps the safe no-crash default.
  enabled = localStorage.getItem(STORAGE_KEY) === 'true';
} catch { /* no storage (Node test runner) — stay at default OFF */ }

function persist() {
  try { localStorage.setItem(STORAGE_KEY, String(enabled)); } catch { /* quota */ }
}

/// True when crashes are ENABLED (the opt-in state). When false we're in
/// no-crash mode and callers must suppress the crash consequences.
export function areCrashesEnabled() {
  return enabled;
}

/// Convenience inverse used by the consequence sites.
export function areCrashesSuppressed() {
  return !enabled;
}

export function setCrashesEnabled(on) {
  enabled = !!on;
  persist();
  return enabled;
}

export function toggleCrashes() {
  return setCrashesEnabled(!enabled);
}

// Console / verify-sim handle, guarded for the Node test runner (no window).
// Flip at runtime with e.g. `window.fpvCrashMode.set(true)` /
// `window.fpvCrashMode.toggle()`; read with `window.fpvCrashMode.isEnabled()`.
setRuntime('fpvCrashMode', {
  isEnabled: areCrashesEnabled,
  isSuppressed: areCrashesSuppressed,
  set: setCrashesEnabled,
  toggle: toggleCrashes,
});
