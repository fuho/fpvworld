// Procedural island soundscape, fully independent of motor-audio.js. Three
import { setRuntime } from './app-runtime.js';
// always-on Web Audio voices synthesized from noise + oscillators, no asset
// files: WIND (filtered noise — a steady island breeze whose level rises with
// altitude only, NOT airspeed; the airspeed rush is wind-audio's job),
// SEA/SURF (a slow LFO-swelled low-passed rumble for distant
// breakers), and occasional BIRDS (short chirp pairs scheduled at random
// intervals). It mixes LOW under the motor audio via its own AudioContext and
// master gain, so the two engines never share a graph or fight for a node.
//
// The per-frame airspeed/altitude → wind-level mapping lives in pure helpers
// (windLevel/altitudeGain/seaLevel) so vitest can pin the curve without a
// browser. Everything audible is driven from those numbers.
//
// Gesture rule: a MIDI message is NOT a user gesture, so the context is built
// lazily and only resumed from enableAmbientAudio(), which the arm/toggle key
// (a real keypress) calls — same idiom motor-audio uses.

// Master ambient volume persists on its own key, separate from the motor
// synth's fpvsim.audioParams, so tuning one never clobbers the other.
const STORAGE_KEY = 'fpvsim.ambientVolume';
// Per-bus mute intent, persisted so a mixer mute survives a reload (the volume
// already did; the mute state didn't until now).
const MUTE_KEY = 'fpvsim.ambientMuted';
const DEFAULT_VOLUME = 0.35;

// Telemetry → loudness shaping constants. Tuned for the island's scale: the
// whoop tops out near 20 m/s, and "high" is a few tens of metres over the pad.
const WIND_SPEED_FULL_MS = 22;   // airspeed (m/s) at which wind reaches its speed-driven max
const WIND_ALT_FULL_M = 60;      // altitude (m above pad) at which the altitude boost saturates
const WIND_ALT_BOOST = 0.5;      // extra wind gain (0..1 fraction) added by full altitude
const WIND_FLOOR = 0.12;         // a faint breeze even at rest on the ground
const SEA_BASE = 0.5;            // surf is steady; airspeed only nudges it (wind masks it in flight)

function clamp(v, lo, hi) {
  return Math.max(lo, Math.min(hi, v));
}

/// Altitude (m above the launch pad) → a 0..1 boost fraction. Linear ramp that
/// saturates at WIND_ALT_FULL_M; negative/NaN altitudes read as ground level.
export function altitudeGain(altitudeM) {
  if (!Number.isFinite(altitudeM) || altitudeM <= 0) return 0;
  return clamp(altitudeM / WIND_ALT_FULL_M, 0, 1);
}

/// Altitude (m) → ambient wind voice level in [WIND_FLOOR, 1]. The island
/// breeze: a faint floor everywhere, lifting with altitude (more exposed up
/// high). Deliberately airspeed-INDEPENDENT — the airspeed-driven "whoosh" is
/// owned by wind-audio's RUSH voice (the dedicated Wind whoosh channel), so the
/// two engines don't double up the rush when you fly fast.
export function windLevel(altitudeM) {
  const altTerm = altitudeGain(altitudeM) * WIND_ALT_BOOST;
  return clamp(WIND_FLOOR + altTerm, WIND_FLOOR, 1);
}

/// Airspeed → sea/surf level. Mostly constant (SEA_BASE); a little extra wash
/// at speed so a fast pass over the water feels alive, but capped low because
/// the wind voice should dominate in flight.
export function seaLevel(airspeedMs) {
  const speed = Number.isFinite(airspeedMs) ? Math.max(0, airspeedMs) : 0;
  return clamp(SEA_BASE + clamp(speed / WIND_SPEED_FULL_MS, 0, 1) * 0.2, 0, 0.8);
}

/// Magnitude of a {x,y,z} linear-velocity vector (m/s). Returns 0 for missing
/// or malformed vectors so the caller never has to guard.
export function airspeedFromState(state) {
  const v = state && state.linear_velocity;
  if (!v) return 0;
  const { x = 0, y = 0, z = 0 } = v;
  return Math.sqrt(x * x + y * y + z * z);
}

/// Altitude above the launch pad (m). Physics frame is z = up (see renderer.js
/// header), and a drone rests with its CoG slightly above the pad, so position.z
/// is a fine proxy for height. Falls back to 0 for missing state.
export function altitudeFromState(state) {
  const p = state && state.position;
  if (!p || typeof p.z !== 'number') return 0;
  return p.z;
}

let ctx = null;
let enabled = false;
let started = false;        // graph built + sources started (one-shot)
// Set when the pilot explicitly silences the soundscape (the mixer / menu).
// enableAmbientAudio() — which the arm keypress calls on every arm — honours it,
// so re-arming after a manual mute no longer brings the wind/sea/birds back
// against the pilot's wish. Loaded from storage so the mute survives a reload.
let userMuted = false;
try { userMuted = localStorage.getItem(MUTE_KEY) === 'true'; } catch { /* no storage */ }
// Global "mute all" overlay gate (M key / audio-master.js): silences the engine
// without touching userMuted, so unmuting restores the pilot's mixer state.
let masterMuted = false;
let masterGain = null;      // the single ambient bus, set to the persisted volume
// Voice-level gains poked per frame from updateAmbientAudio().
let windLevelGain = null;
let windFilter = null;      // bandpass centre brightens with airspeed
let seaLevelGain = null;
let birdsBus = null;        // birds mix into here; scheduler creates per-chirp nodes
let birdTimer = null;       // setTimeout handle for the next bird

// Live master volume, loaded from storage (clamped) or the default.
let volume = DEFAULT_VOLUME;
try {
  const saved = parseFloat(localStorage.getItem(STORAGE_KEY));
  if (Number.isFinite(saved)) volume = clamp(saved, 0, 1);
} catch { /* corrupt/no storage — keep default */ }

let persistTimer = null;
function schedulePersist() {
  clearTimeout(persistTimer);
  persistTimer = setTimeout(() => {
    try { localStorage.setItem(STORAGE_KEY, String(volume)); } catch { /* quota */ }
  }, 300);
}

function persistMuted() {
  try { localStorage.setItem(MUTE_KEY, String(userMuted)); } catch { /* quota */ }
}

// Single source of truth for the context's running state: audible only when
// enabled, not globally muted, and the tab is visible. Every flag-setter calls
// this. (Ambient has no sim-pause gate — the soundscape plays on while paused.)
function applyContextState() {
  if (!ctx) return;
  const shouldRun = enabled && !masterMuted && !document.hidden;
  if (shouldRun) {
    if (ctx.state === 'suspended') ctx.resume();
  } else if (ctx.state === 'running') {
    ctx.suspend();
  }
}

// Two seconds of white noise, looped — the raw material for wind and surf.
function makeNoiseBuffer(audioCtx) {
  const size = audioCtx.sampleRate * 2;
  const buf = audioCtx.createBuffer(1, size, audioCtx.sampleRate);
  const d = buf.getChannelData(0);
  for (let i = 0; i < size; i++) d[i] = Math.random() * 2 - 1;
  return buf;
}

// Build the whole ambient graph once. masterGain → destination; each voice is
// noise (or oscillators) → its own filter → a level gain → masterGain.
function build() {
  ctx = new (window.AudioContext || window.webkitAudioContext)();
  masterGain = ctx.createGain();
  masterGain.gain.value = volume;
  masterGain.connect(ctx.destination);

  const noiseBuf = makeNoiseBuffer(ctx);

  // 1) WIND — broadband noise through a gently resonant bandpass that sweeps
  //    up with level, plus a slow LFO on the cutoff for gusting. The level
  //    gain (windLevelGain) is what updateAmbientAudio() rides per frame.
  const windSrc = ctx.createBufferSource();
  windSrc.buffer = noiseBuf;
  windSrc.loop = true;
  windFilter = ctx.createBiquadFilter();
  windFilter.type = 'bandpass';
  windFilter.frequency.value = 500;
  windFilter.Q.value = 0.6;
  // Gust LFO: a sub-Hz sine wobbling the cutoff so the wind breathes.
  const gustLfo = ctx.createOscillator();
  gustLfo.frequency.value = 0.13;
  const gustDepth = ctx.createGain();
  gustDepth.gain.value = 220; // ±220 Hz around the 500 Hz centre
  gustLfo.connect(gustDepth).connect(windFilter.frequency);
  windLevelGain = ctx.createGain();
  windLevelGain.gain.value = 0;
  windSrc.connect(windFilter).connect(windLevelGain).connect(masterGain);
  windSrc.start();
  gustLfo.start();

  // 2) SEA / SURF — the same noise through a low-pass for a distant rumble,
  //    amplitude-swelled by a very slow LFO so breakers come and go.
  const seaSrc = ctx.createBufferSource();
  seaSrc.buffer = noiseBuf;
  seaSrc.loop = true;
  const seaFilter = ctx.createBiquadFilter();
  seaFilter.type = 'lowpass';
  seaFilter.frequency.value = 420;
  seaFilter.Q.value = 0.4;
  seaLevelGain = ctx.createGain();
  seaLevelGain.gain.value = 0;
  // Surf swell: LFO modulates the level gain around a floor so it never fully
  // mutes (sea is always there, just rising and falling).
  const surfLfo = ctx.createOscillator();
  surfLfo.frequency.value = 0.09;
  const surfDepth = ctx.createGain();
  surfDepth.gain.value = 0.25;
  surfLfo.connect(surfDepth).connect(seaLevelGain.gain);
  seaSrc.connect(seaFilter).connect(seaLevelGain).connect(masterGain);
  seaSrc.start();
  surfLfo.start();

  // 3) BIRDS — quiet by design and only mixed at half level; each chirp is
  //    scheduled on demand by playBird(), connecting into this bus.
  birdsBus = ctx.createGain();
  birdsBus.gain.value = 0.18;
  birdsBus.connect(masterGain);

  // Don't keep synthesizing while the tab is hidden.
  document.addEventListener('visibilitychange', applyContextState);

  started = true;
}

// One short chirp pair: two quick frequency-swept sine blips with a snappy
// envelope. Nodes are one-shot and stop themselves; the next bird reschedules.
function playBird() {
  if (!ctx || !enabled || !birdsBus) return;
  // If the context is momentarily suspended (e.g. tab hidden) we can't schedule
  // audio nodes, but we must still re-arm the timer — otherwise the bird loop
  // dies permanently and never resumes when the tab comes back.
  if (ctx.state !== 'running') {
    scheduleNextBird();
    return;
  }
  const now = ctx.currentTime;
  const base = 2200 + Math.random() * 1600; // songbird register
  const chirps = 1 + Math.floor(Math.random() * 3);
  for (let c = 0; c < chirps; c++) {
    const t0 = now + c * 0.14;
    const osc = ctx.createOscillator();
    osc.type = 'sine';
    const g = ctx.createGain();
    g.gain.value = 0;
    osc.connect(g).connect(birdsBus);
    // A rising-then-falling sweep reads as a "tweet".
    osc.frequency.setValueAtTime(base, t0);
    osc.frequency.exponentialRampToValueAtTime(base * 1.5, t0 + 0.04);
    osc.frequency.exponentialRampToValueAtTime(base * 0.85, t0 + 0.1);
    g.gain.setValueAtTime(0, t0);
    g.gain.linearRampToValueAtTime(0.6, t0 + 0.015);
    g.gain.exponentialRampToValueAtTime(0.001, t0 + 0.12);
    osc.start(t0);
    osc.stop(t0 + 0.13);
  }
  scheduleNextBird();
}

// Random 6–16 s gap between bird calls — sparse enough to feel incidental.
function scheduleNextBird() {
  clearTimeout(birdTimer);
  birdTimer = setTimeout(playBird, 6000 + Math.random() * 10000);
}

/// Enable the soundscape. Needs a real user gesture earlier in the session for
/// the AudioContext to actually produce sound (browser autoplay policy); the
/// arm/toggle keypress is that gesture.
export function enableAmbientAudio() {
  if (userMuted) return; // pilot silenced it on purpose — don't override that on arm
  if (!started) build();
  enabled = true;
  applyContextState();
  if (!masterMuted) scheduleNextBird();
}

/// Global "mute all" gate (M key / audio-master.js). Suspends the soundscape
/// without recording mute intent, so unmuting restores the pilot's mixer state.
/// Birds reschedule on unmute (playBird only re-arms itself while running).
export function setAmbientMasterMuted(m) {
  masterMuted = !!m;
  applyContextState();
  if (!masterMuted && enabled && ctx && ctx.state === 'running') scheduleNextBird();
  else if (masterMuted) clearTimeout(birdTimer);
}

/// Toggle key handler — returns the new enabled state. Toggling off records the
/// pilot's intent (userMuted) so the next arm won't silently re-enable it;
/// toggling on clears that intent (the keypress is itself the gesture).
export function toggleAmbientAudio() {
  if (enabled) {
    enabled = false;
    userMuted = true;
    clearTimeout(birdTimer);
    applyContextState();
  } else {
    userMuted = false;
    enableAmbientAudio();
  }
  persistMuted();
  return enabled;
}

export function isAmbientAudioEnabled() {
  return enabled;
}

/// Master ambient volume in [0, 1], persisted to localStorage.
export function setAmbientVolume(v) {
  if (typeof v !== 'number' || Number.isNaN(v)) return;
  volume = clamp(v, 0, 1);
  if (masterGain) masterGain.gain.setTargetAtTime(volume, ctx.currentTime, 0.05);
  schedulePersist();
}

export function getAmbientVolume() {
  return volume;
}

/// Ride the wind/sea voices from the active drone's state each frame. Mirrors
/// motor-audio's updateMotorAudio(state, config) signature so main.js wires it
/// the same way. Reads airspeed (|linear_velocity|) and altitude (position.z).
export function updateAmbientAudio(state) {
  if (!enabled || !ctx || ctx.state !== 'running') return;
  const airspeed = airspeedFromState(state);
  const altitude = altitudeFromState(state);
  const now = ctx.currentTime;
  // Ambient breeze tracks altitude only (exposure up high), never airspeed —
  // the airspeed rush belongs to wind-audio's Wind whoosh channel.
  windLevelGain.gain.setTargetAtTime(windLevel(altitude), now, 0.15);
  // Sea sits under the surf LFO's swell, so we set the floor and let the LFO
  // (wired to the same gain param) ride on top.
  seaLevelGain.gain.setTargetAtTime(seaLevel(airspeed), now, 0.3);
  // Altitude gently brightens the breeze (more exposed, hissier up high); the
  // gust LFO keeps wobbling ±220 Hz around whatever we set here.
  const center = 380 + altitudeGain(altitude) * 300;
  windFilter.frequency.setTargetAtTime(center, now, 0.2);
}

/// Debug snapshot, also exposed as window.fpvAmbientAudio for console poking.
export function getAmbientAudioState() {
  return {
    enabled,
    contextState: ctx ? ctx.state : 'none',
    volume,
    windGain: windLevelGain ? windLevelGain.gain.value : 0,
    seaGain: seaLevelGain ? seaLevelGain.gain.value : 0,
  };
}

// Console handle for poking the soundscape live. Guarded so the pure helpers
// stay importable under the Node test runner (no window there).
setRuntime('fpvAmbientAudio', {
  getState: getAmbientAudioState,
  toggle: toggleAmbientAudio,
  setVolume: setAmbientVolume,
  getVolume: getAmbientVolume,
});
