// Master "mute all" — the single M-key kill switch over every audio engine the
// sim runs (motor, environment, wind whoosh). It's an overlay gate, NOT another
// per-bus toggle: muting silences everything at once, and unmuting restores each
// bus to exactly the on/off state it had in the Audio Mixer. The per-bus mutes
// stay where you set them; this just gates the lot on top.
//
// Each engine owns its own AudioContext, so "mute" here means each engine
// suspends its context (see setXMasterMuted in the three engine modules) while
// keeping its enabled/userMuted intact for the restore. State persists so the
// sim comes back muted (or not) exactly as you left it.

import { setMotorMasterMuted } from './motor-audio.js';
import { setAmbientMasterMuted } from './ambient-audio.js';
import { setWindMasterMuted } from './wind-audio.js';
import { setCollisionMasterMuted } from './collision-audio.js';
import { setBatteryCalloutMasterMuted } from './battery-callout.js';
import { setTruckAudioMasterMuted } from './truck-audio.js';

const STORAGE_KEY = 'fpvsim.audioMuted';

let muted = false;
try { muted = localStorage.getItem(STORAGE_KEY) === 'true'; } catch { /* no storage */ }

// Push the current master-mute state into all four engines. Safe before any
// context is built — the setters just record a flag until the engine starts.
function apply() {
  setMotorMasterMuted(muted);
  setAmbientMasterMuted(muted);
  setWindMasterMuted(muted);
  setCollisionMasterMuted(muted);
  setBatteryCalloutMasterMuted(muted);
  setTruckAudioMasterMuted(muted);
}

// Reflect the persisted state into the engines at startup so a saved mute is in
// force the moment the first arm builds a context.
apply();

function persist() {
  try { localStorage.setItem(STORAGE_KEY, String(muted)); } catch { /* quota */ }
}

export function isAudioMasterMuted() {
  return muted;
}

export function setAudioMasterMuted(on) {
  muted = !!on;
  persist();
  apply();
  return muted;
}

export function toggleAudioMaster() {
  return setAudioMasterMuted(!muted);
}

// Console handle, guarded for the Node test runner (no window there).
if (typeof window !== 'undefined') {
  window.fpvAudioMaster = {
    isMuted: isAudioMasterMuted,
    toggle: toggleAudioMaster,
    set: setAudioMasterMuted,
  };
}
