// Drone-body airflow / wind-rush noise layer.  Separate from ambient-audio's
// island soundscape — this is the close-mic air-tearing sound the pilot hears
// as the craft punches through the air, plus a low-frequency howl that swells
// with the weather panel's steady wind speed.
//
// Architecture: its own AudioContext so it never shares a graph with
// motor-audio or ambient-audio.  masterGain → destination; two voices:
//   RUSH  — broadband bandpass noise whose level and brightness rise with the
//            drone's air-relative speed (airspeed = |linear_velocity|).
//   HOWL  — deep LFO-swelled noise driven by weather wind speed (not airspeed),
//            giving the "storm howl" environmental cue.
//
// All tunables in WIND_PARAMS follow the motor-audio pattern: MIDI-knob banks,
// localStorage persist, setWindParam / getWindParamValues / resetWindParams.

export const WIND_PARAMS = [
  // Bank C — airflow (rush) shaping
  { id: 'wVolume',   label: 'Wind Master',     min: 0,    max: 1,    def: 0.55,  bank: 2 },
  { id: 'rushLevel', label: 'Rush Level',      min: 0,    max: 1,    def: 0.75,  bank: 2 },
  { id: 'rushLo',    label: 'Rush BP Lo (Hz)', min: 200,  max: 3000, def: 900,   bank: 2 },
  { id: 'rushHi',    label: 'Rush BP Hi (Hz)', min: 500,  max: 8000, def: 3400,  bank: 2 },
  { id: 'rushQ',     label: 'Rush Resonance',  min: 0.1,  max: 4,    def: 0.8,   bank: 2 },
  { id: 'rushSpeed', label: 'Rush Speed Ref',  min: 5,    max: 40,   def: 22,    bank: 2 },
  { id: 'howlLevel', label: 'Howl Level',      min: 0,    max: 1,    def: 0.45,  bank: 2 },
  { id: 'howlRef',   label: 'Howl Wind Ref',   min: 2,    max: 15,   def: 8,     bank: 2 },
];

const STORAGE_KEY = 'fpvsim.windParams';
// Per-bus mute intent, persisted so a mixer mute survives a reload.
const MUTE_KEY = 'fpvsim.windMuted';

const P = {};
function clamp(v, lo, hi) { return Math.max(lo, Math.min(hi, v)); }
for (const p of WIND_PARAMS) P[p.id] = p.def;
try {
  const saved = JSON.parse(localStorage.getItem(STORAGE_KEY) || '{}');
  for (const p of WIND_PARAMS) {
    if (typeof saved[p.id] === 'number') P[p.id] = clamp(saved[p.id], p.min, p.max);
  }
} catch { /* corrupt storage — keep defaults */ }

// ---------------------------------------------------------------- pure maths
// These are exported so vitest can test the mapping without a browser.

/// Airspeed (m/s) → rush gain [0, 1].  Cubic ease-in so the rush feels
/// dramatic only at real speed; sub-10-m/s flight is nearly silent.
export function rushGain(airspeedMs, speedRef = P.rushSpeed) {
  const s = Number.isFinite(airspeedMs) ? Math.max(0, airspeedMs) : 0;
  const ref = Math.max(speedRef, 1);
  const t = clamp(s / ref, 0, 1);
  return t * t * t;               // cubic: 0 at rest, 1 at speedRef m/s
}

/// Airspeed → bandpass centre (Hz).  Rises from rushLo toward rushHi as speed
/// climbs — faster air = higher-pitched hiss.
export function rushFilterHz(airspeedMs, lo = P.rushLo, hi = P.rushHi, speedRef = P.rushSpeed) {
  const t = rushGain(airspeedMs, speedRef); // reuse the cubic factor
  return lo + (hi - lo) * t;
}

/// Weather wind speed (m/s) → howl gain [0, 1].  Linear ramp; 0 at calm, 1 at
/// howlRef.  The LFO in build() breathes it.
export function howlGain(windSpeedMs, howlRef = P.howlRef) {
  const w = Number.isFinite(windSpeedMs) ? Math.max(0, windSpeedMs) : 0;
  const ref = Math.max(howlRef, 1);
  return clamp(w / ref, 0, 1);
}

// ---------------------------------------------------------------- audio graph

let ctx = null;
let enabled = false;
let started = false;
// Set while the sim is paused. Like motor-audio, we suspend the context so a
// frozen frame doesn't keep emitting the last frame's airspeed rush.
let paused = false;
// Set when the pilot explicitly silences the environment audio. enableWindAudio()
// — called on every arm — honours it, so re-arming won't bring the airflow rush /
// weather howl back after a manual mute. Loaded from storage so the mute survives
// a reload.
let userMuted = false;
try { userMuted = localStorage.getItem(MUTE_KEY) === 'true'; } catch { /* no storage */ }
// Global "mute all" overlay gate (M key / audio-master.js): silences the engine
// without touching userMuted, so unmuting restores the pilot's mixer state.
let masterMuted = false;
let masterGain = null;
let rushLevelGain = null;
let rushFilter = null;
let howlLevelGain = null;
let persistTimer = null;

function makeNoise(audioCtx) {
  const size = audioCtx.sampleRate * 2;
  const buf = audioCtx.createBuffer(1, size, audioCtx.sampleRate);
  const d = buf.getChannelData(0);
  for (let i = 0; i < size; i++) d[i] = Math.random() * 2 - 1;
  return buf;
}

function build() {
  ctx = new (window.AudioContext || window.webkitAudioContext)();
  masterGain = ctx.createGain();
  masterGain.gain.value = P.wVolume;
  masterGain.connect(ctx.destination);

  const noiseBuf = makeNoise(ctx);

  // 1) RUSH — high-bandpass noise whose level + centre track airspeed.
  const rushSrc = ctx.createBufferSource();
  rushSrc.buffer = noiseBuf;
  rushSrc.loop = true;
  rushFilter = ctx.createBiquadFilter();
  rushFilter.type = 'bandpass';
  rushFilter.frequency.value = P.rushLo;
  rushFilter.Q.value = P.rushQ;
  rushLevelGain = ctx.createGain();
  rushLevelGain.gain.value = 0;
  rushSrc.connect(rushFilter).connect(rushLevelGain).connect(masterGain);
  rushSrc.start();

  // 2) HOWL — deep broadband noise (low-passed) swell driven by weather wind.
  //    A very slow LFO (0.07 Hz) makes it gust-breathe.
  const howlSrc = ctx.createBufferSource();
  howlSrc.buffer = noiseBuf;
  howlSrc.loop = true;
  const howlFilter = ctx.createBiquadFilter();
  howlFilter.type = 'lowpass';
  howlFilter.frequency.value = 300;
  howlFilter.Q.value = 0.5;
  howlLevelGain = ctx.createGain();
  howlLevelGain.gain.value = 0;
  // Gust LFO: breathes the howl level ±20% around whatever we set.
  const gustLfo = ctx.createOscillator();
  gustLfo.frequency.value = 0.07;
  const gustDepth = ctx.createGain();
  gustDepth.gain.value = 0.2;
  gustLfo.connect(gustDepth).connect(howlLevelGain.gain);
  howlSrc.connect(howlFilter).connect(howlLevelGain).connect(masterGain);
  howlSrc.start();
  gustLfo.start();

  document.addEventListener('visibilitychange', applyContextState);

  started = true;
}

// Single source of truth for the context's running state: audible only when
// enabled, not paused, not globally muted, and the tab is visible. Every
// flag-setter (enable, pause, master-mute, visibility) funnels through here.
function applyContextState() {
  if (!ctx) return;
  const shouldRun = enabled && !paused && !masterMuted && !document.hidden;
  if (shouldRun) {
    if (ctx.state === 'suspended') ctx.resume();
  } else if (ctx.state === 'running') {
    ctx.suspend();
  }
}

function persistMuted() {
  try { localStorage.setItem(MUTE_KEY, String(userMuted)); } catch { /* quota */ }
}

// ---------------------------------------------------------------- public API

export function enableWindAudio() {
  if (userMuted) return; // pilot silenced it on purpose — don't override that on arm
  if (!started) build();
  enabled = true;
  applyContextState();
}

/// Global "mute all" gate (M key / audio-master.js). Suspends the layer without
/// recording mute intent, so unmuting restores the pilot's mixer state.
export function setWindMasterMuted(m) {
  masterMuted = !!m;
  applyContextState();
}

/// Freeze/thaw the airflow rush with the sim's pause state, mirroring
/// motor-audio. Suspends the context so paused frames stay silent instead of
/// holding the last airspeed's whoosh. Idempotent — safe to call every frame.
export function setWindAudioPaused(p) {
  paused = !!p;
  applyContextState();
}

export function toggleWindAudio() {
  setWindAudioEnabled(!enabled);
  return enabled;
}

/// Drive the layer to an explicit on/off state, recording the pilot's intent so a
/// later arm respects it. Used to keep the airflow/howl in lockstep with the
/// ambient soundscape under the single ";" environment-audio toggle.
export function setWindAudioEnabled(on) {
  if (on) {
    userMuted = false;
    enableWindAudio();
  } else {
    enabled = false;
    userMuted = true;
    applyContextState();
  }
  persistMuted();
  return enabled;
}

export function isWindAudioEnabled() { return enabled; }

/// Per-frame update.  airspeedMs = |linear_velocity|; weatherWindMs = the
/// weather panel's steady wind speed (passed from main.js).
export function updateWindAudio(airspeedMs, weatherWindMs) {
  if (!enabled || !ctx || ctx.state !== 'running') return;
  const now = ctx.currentTime;
  const rg = rushGain(airspeedMs) * P.rushLevel;
  rushLevelGain.gain.setTargetAtTime(rg, now, 0.08);
  rushFilter.frequency.setTargetAtTime(rushFilterHz(airspeedMs), now, 0.1);
  rushFilter.Q.setTargetAtTime(P.rushQ, now, 0.05);
  const hg = howlGain(weatherWindMs) * P.howlLevel;
  howlLevelGain.gain.setTargetAtTime(hg, now, 0.3);
  masterGain.gain.setTargetAtTime(P.wVolume, now, 0.05);
}

function applyGraphParam(id) {
  if (!ctx) return;
  const now = ctx.currentTime;
  if (id === 'wVolume') masterGain.gain.setTargetAtTime(P.wVolume, now, 0.03);
}

function schedulePersist() {
  clearTimeout(persistTimer);
  persistTimer = setTimeout(() => {
    try { localStorage.setItem(STORAGE_KEY, JSON.stringify(P)); } catch { /* quota */ }
  }, 300);
}

export function setWindParam(id, value) {
  const meta = WIND_PARAMS.find((p) => p.id === id);
  if (!meta || typeof value !== 'number' || Number.isNaN(value)) return;
  P[id] = clamp(value, meta.min, meta.max);
  applyGraphParam(id);
  schedulePersist();
}

export function setWindParams(values) {
  for (const [id, v] of Object.entries(values || {})) setWindParam(id, v);
}

export function getWindParamValues() { return { ...P }; }

export function resetWindParams() {
  for (const p of WIND_PARAMS) setWindParam(p.id, p.def);
}

export function getWindAudioState() {
  return {
    enabled,
    contextState: ctx ? ctx.state : 'none',
    rushGainNow: rushLevelGain ? rushLevelGain.gain.value : 0,
    howlGainNow: howlLevelGain ? howlLevelGain.gain.value : 0,
    params: { ...P },
  };
}

if (typeof window !== 'undefined') {
  window.fpvWindAudio = {
    getState: getWindAudioState,
    toggle: toggleWindAudio,
    setParam: setWindParam,
    getParams: getWindParamValues,
    reset: resetWindParams,
  };
}
