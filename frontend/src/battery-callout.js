// One-shot low-voltage voice callouts for the OSD.
//
// Fires a spoken alert ("20 percent", "10 percent", "Land now!") once per
// threshold crossing, resetting when the pilot arms a fresh pack. Falls back
// to a synthesized beep tone if the Web Speech API is unavailable (partial on
// Safari/Firefox with some system configs).
//
// Threshold sequence (descending capacity %, checked on each OSD frame):
//   20% → "20 percent"
//   10% → "10 percent"
//    5% → "Land now!"  (extra urgency gate — matches real OSD LAND NOW banner)
//
// Thresholds are one-shot per arm cycle: once spoken they are silenced until
// the pilot re-arms (calls resetCallouts()). This prevents infinite repeating
// alerts mid-flight.
//
// Master-mute integration: setBatteryCalloutMasterMuted(true) (called by
// audio-master.js) silences all speech and beeps without resetting the
// one-shot state — muting mid-flight, then unmuting, does NOT re-trigger
// already-fired alerts.

// Sorted descending so we can iterate and fire the first hit.
export const CALLOUT_THRESHOLDS = [
  { pct: 20, text: '20 percent' },
  { pct: 10, text: '10 percent' },
  { pct: 5,  text: 'Land now!' },
];

let masterMuted = false;

// Set of threshold pct values that have already fired this arm cycle.
let firedThresholds = new Set();

// ---------------------------------------------------------------- beep fallback

// Build a short descending two-tone beep using Web Audio API. Called only when
// speechSynthesis is unavailable or errors. Each call creates a fresh, short-
// lived AudioContext (like collision-audio.js one-shot pattern — not kept alive
// between events). Three beeps for 20%, four for 10%, five rapid for LAND NOW.
function beep(urgency) {
  if (typeof window === 'undefined') return;
  const AC = window.AudioContext || window.webkitAudioContext;
  if (!AC) return;

  const beepCtx = new AC();
  const count = urgency >= 3 ? 5 : urgency >= 2 ? 4 : 3;
  const baseFreq = urgency >= 3 ? 880 : urgency >= 2 ? 660 : 440;
  const gapS = urgency >= 3 ? 0.07 : 0.12;
  const duration = 0.08;

  for (let i = 0; i < count; i++) {
    const osc = beepCtx.createOscillator();
    const gainNode = beepCtx.createGain();
    osc.type = 'square';
    osc.frequency.value = baseFreq + i * 30;
    gainNode.gain.value = 0.18;
    osc.connect(gainNode).connect(beepCtx.destination);
    const t = beepCtx.currentTime + i * (duration + gapS);
    osc.start(t);
    osc.stop(t + duration);
  }

  // Let the context auto-close once the tones have played; no need to keep it.
  const totalMs = (count * (duration + gapS) + 0.2) * 1000;
  setTimeout(() => beepCtx.close().catch(() => {}), totalMs);
}

// ---------------------------------------------------------------- speech

function speak(text, urgency) {
  if (masterMuted) return;

  // Prefer Web Speech API when available.
  if (typeof window !== 'undefined' && window.speechSynthesis) {
    try {
      // Cancel any in-flight utterance so fast threshold crossings don't queue.
      window.speechSynthesis.cancel();
      const u = new window.SpeechSynthesisUtterance(text);
      u.rate  = urgency >= 3 ? 1.3 : 1.1;
      u.pitch = urgency >= 3 ? 1.5 : 1.0;
      u.volume = 1.0;
      u.onerror = () => beep(urgency); // fallback on speech error
      window.speechSynthesis.speak(u);
      return;
    } catch {
      // fall through to beep
    }
  }

  beep(urgency);
}

// ---------------------------------------------------------------- public API

/// Called every OSD frame with the current 0..1 battery fraction.
/// Fires a one-shot callout when a threshold is crossed for the first time.
/// No-op when muted or when capacity data is absent (fraction === 0 with no pack).
export function checkBatteryCallout(fraction) {
  if (masterMuted) return;
  // Guard: don't fire if we have no capacity data (fraction = 0 from 0/0).
  // A genuine fully-depleted pack (0%) would have been caught at 5% already.
  if (!Number.isFinite(fraction)) return;

  const pct = fraction * 100;

  for (let i = 0; i < CALLOUT_THRESHOLDS.length; i++) {
    const { pct: threshold, text } = CALLOUT_THRESHOLDS[i];
    if (pct <= threshold && !firedThresholds.has(threshold)) {
      firedThresholds.add(threshold);
      // urgency = 1 for 20%, 2 for 10%, 3 for LAND NOW
      const urgency = i + 1;
      speak(text, urgency);
      // Only fire one threshold per frame — they can cascade next frame if needed.
      break;
    }
  }
}

/// Reset one-shot state for a new arm cycle (called on arm transition in osd.js).
export function resetCallouts() {
  firedThresholds = new Set();
  // Cancel any still-speaking utterance from the previous pack.
  if (typeof window !== 'undefined' && window.speechSynthesis) {
    try { window.speechSynthesis.cancel(); } catch { /* noop */ }
  }
}

/// Global master-mute gate — mirrors setCollisionMasterMuted / setWindMasterMuted.
export function setBatteryCalloutMasterMuted(m) {
  masterMuted = !!m;
}

export function isBatteryCalloutMasterMuted() {
  return masterMuted;
}
