// Drone-body airflow, microphone buffeting & environmental gust synthesizer.
// Modeled against CC0 field wind recordings (felix.blume 665641 desert gust,
// T_Archer 653425 mic buffeting, FunWithSound 390740 rushing airflow):
//   - Spectral slope: -6 to -12 dB/oct (pink + brown noise beds, not flat white)
//   - BUFFET (20-260 Hz): low-passed brown noise capturing onboard mic capsule
//     buffeting during gusts, fast dives, and vertical propwash descents.
//   - RUSH   (420-1950 Hz): pink noise through a speed-tracked bandpass + gentle
//     3.8 kHz air rolloff so airspeed sounds like rushing air, not TV static.
//   - HOWL   (180-900 Hz): pink/brown blend shaped by an organic multi-octave
//     stochastic turbulence envelope (0.15-1.2 Hz, ~15 dB gust dynamics) instead
//     of a periodic sine wave.
//
// Exposes a WAM-2 / VST-style plugin descriptor (WIND_PLUGIN_DESCRIPTOR) plus
// Audio Lab preview/apply/analyser/monitor hooks mirroring motor-audio.js.

export const WIND_PARAMS = [
  // Bank C — Wind Synth VST rack (first 8 slots map to MIDI K1-K8)
  { id: 'wVolume',     label: 'Wind Master',    unit: '%',   min: 0,    max: 1,    def: 0.60, curve: 'linear', group: 'Master', bank: 2 },
  { id: 'buffetLevel', label: 'Mic Buffet',     unit: '%',   min: 0,    max: 1.5,  def: 0.90, curve: 'linear', group: 'Buffet', bank: 2 },
  { id: 'rushLevel',   label: 'Airspeed Rush',  unit: '%',   min: 0,    max: 1.5,  def: 0.80, curve: 'linear', group: 'Rush',   bank: 2 },
  { id: 'rushLo',      label: 'Rush BP Lo',     unit: 'Hz',  min: 180,  max: 1600, def: 420,  curve: 'log',    group: 'Rush',   bank: 2 },
  { id: 'rushHi',      label: 'Rush BP Hi',     unit: 'Hz',  min: 600,  max: 4500, def: 1350, curve: 'log',    group: 'Rush',   bank: 2 },
  { id: 'rushQ',       label: 'Rush Focus',     unit: 'Q',   min: 0.2,  max: 3.5,  def: 0.95, curve: 'linear', group: 'Rush',   bank: 2 },
  { id: 'howlLevel',   label: 'Gust Body',      unit: '%',   min: 0,    max: 1.5,  def: 0.85, curve: 'linear', group: 'Gust',   bank: 2 },
  { id: 'gustDepth',   label: 'Turbulence',     unit: '%',   min: 0,    max: 1,    def: 0.70, curve: 'linear', group: 'Gust',   bank: 2 },
  { id: 'rushSpeed',   label: 'Rush Speed Ref', unit: 'm/s', min: 5,    max: 40,   def: 22,   curve: 'linear', group: 'Scale',  bank: 2 },
  { id: 'howlRef',     label: 'Gust Wind Ref',  unit: 'm/s', min: 2,    max: 18,   def: 8,    curve: 'linear', group: 'Scale',  bank: 2 },
];

export const WIND_PLUGIN_DESCRIPTOR = Object.freeze({
  id: 'com.fpvsim.wind-synth',
  name: 'FPV Wind & Airflow Synth',
  shortName: 'Wind Synth',
  vendor: 'FPV Sim',
  version: '2.0.0',
  category: 'Synth | Airflow & Mic Buffeting',
  parameters: WIND_PARAMS,
});

const STORAGE_KEY = 'fpvsim.windParams';
const MUTE_KEY = 'fpvsim.windMuted';

function clamp(v, lo, hi) { return Math.max(lo, Math.min(hi, v)); }

function decodeWindMix(saved) {
  const values = {};
  // Migrate untouched pre-v2 defaults smoothly while keeping custom user mixes.
  const legacyUntouched = saved && !saved.v2 && saved.rushLo === 900 && saved.rushHi === 3400 && saved.buffetLevel === undefined;
  for (const p of WIND_PARAMS) {
    const raw = legacyUntouched && p.id !== 'wVolume' ? p.def : saved?.[p.id];
    values[p.id] = typeof raw === 'number' && Number.isFinite(raw) ? clamp(raw, p.min, p.max) : p.def;
  }
  return values;
}

function savedWindMix() {
  try { return decodeWindMix(JSON.parse(localStorage.getItem(STORAGE_KEY))); }
  catch { return decodeWindMix(null); }
}

const P = savedWindMix();
let preview = false;
let previous = { ...P };

// ---------------------------------------------------------------- pure maths

/// Airspeed (m/s) -> rush gain [0, 1]. Cubic ease-in so sub-10 m/s stays calm.
export function rushGain(airspeedMs, speedRef = P.rushSpeed) {
  const s = Number.isFinite(airspeedMs) ? Math.max(0, airspeedMs) : 0;
  const ref = Math.max(speedRef, 1);
  const t = clamp(s / ref, 0, 1);
  return t * t * t;
}

/// Airspeed -> bandpass centre (Hz). Rises from rushLo toward rushHi.
export function rushFilterHz(airspeedMs, lo = P.rushLo, hi = P.rushHi, speedRef = P.rushSpeed) {
  const t = rushGain(airspeedMs, speedRef);
  return lo + (hi - lo) * t;
}

/// Weather wind speed (m/s) -> gust body gain [0, 1]. Linear ramp to howlRef.
export function howlGain(windSpeedMs, howlRef = P.howlRef) {
  const w = Number.isFinite(windSpeedMs) ? Math.max(0, windSpeedMs) : 0;
  const ref = Math.max(howlRef, 1);
  return clamp(w / ref, 0, 1);
}

/// Combined capsule-buffeting drive [0, 1] from ambient wind, airspeed, and
/// vertical propwash intensity (0..1). Strong gusts and high-speed dives buffet
/// the mic diaphragm most strongly in 20-260 Hz.
export function buffetGain(airspeedMs, weatherWindMs, propwash = 0, speedRef = P.rushSpeed, howlRef = P.howlRef) {
  const s = Number.isFinite(airspeedMs) ? Math.max(0, airspeedMs) : 0;
  const w = Number.isFinite(weatherWindMs) ? Math.max(0, weatherWindMs) : 0;
  const pw = Number.isFinite(propwash) ? clamp(propwash, 0, 1) : 0;
  const speedDrive = Math.pow(clamp(s / Math.max(speedRef, 1), 0, 1), 2.5) * 0.28;
  const windDrive = Math.pow(clamp(w / Math.max(howlRef, 1), 0, 1), 1.8) * 0.85;
  const washDrive = pw * 0.72;
  return clamp(Math.max(windDrive, speedDrive) + 0.25 * Math.min(windDrive, speedDrive) + washDrive, 0, 1);
}

// ---------------------------------------------------------------- noise generators

function makePinkNoise(audioCtx, seconds = 4) {
  const size = Math.round(audioCtx.sampleRate * seconds);
  const buf = audioCtx.createBuffer(1, size, audioCtx.sampleRate);
  const d = buf.getChannelData(0);
  // Paul Kellet 7-pole pink noise approximation (-3 dB/oct), normalized.
  let b0 = 0, b1 = 0, b2 = 0, b3 = 0, b4 = 0, b5 = 0, b6 = 0;
  let peak = 1e-6;
  for (let i = 0; i < size; i++) {
    const white = Math.random() * 2 - 1;
    b0 = 0.99886 * b0 + white * 0.0555179;
    b1 = 0.99332 * b1 + white * 0.0750759;
    b2 = 0.96900 * b2 + white * 0.1538520;
    b3 = 0.86650 * b3 + white * 0.3104856;
    b4 = 0.55000 * b4 + white * 0.5329522;
    b5 = -0.7616 * b5 - white * 0.0168980;
    const out = b0 + b1 + b2 + b3 + b4 + b5 + b6 + white * 0.5362;
    b6 = white * 0.115926;
    d[i] = out;
    if (Math.abs(out) > peak) peak = Math.abs(out);
  }
  const norm = 0.85 / peak;
  for (let i = 0; i < size; i++) d[i] *= norm;
  // Crossfade last 2048 samples into start for clickless looping.
  const xf = Math.min(2048, size >> 3);
  for (let i = 0; i < xf; i++) {
    const a = i / xf;
    d[i] = d[i] * a + d[size - xf + i] * (1 - a);
  }
  return buf;
}

function makeBrownNoise(audioCtx, seconds = 4) {
  const size = Math.round(audioCtx.sampleRate * seconds);
  const buf = audioCtx.createBuffer(1, size, audioCtx.sampleRate);
  const d = buf.getChannelData(0);
  // Leaky integrator (-6 dB/oct) + gentle DC-blocker (~16 Hz) so sub-bass stays
  // punchy without drifting off-center.
  let acc = 0, prevIn = 0, prevOut = 0, peak = 1e-6;
  const r = 1 - (2 * Math.PI * 16) / audioCtx.sampleRate;
  for (let i = 0; i < size; i++) {
    const white = Math.random() * 2 - 1;
    acc = 0.985 * acc + white * 0.04;
    const hp = acc - prevIn + r * prevOut;
    prevIn = acc;
    prevOut = hp;
    d[i] = hp;
    if (Math.abs(hp) > peak) peak = Math.abs(hp);
  }
  const norm = 0.9 / peak;
  for (let i = 0; i < size; i++) d[i] *= norm;
  const xf = Math.min(2048, size >> 3);
  for (let i = 0; i < xf; i++) {
    const a = i / xf;
    d[i] = d[i] * a + d[size - xf + i] * (1 - a);
  }
  return buf;
}

/// Multi-timescale seamless gust turbulence curve centered around 0 in [-1, 1],
/// combining slow 0.16-0.45 Hz gusts with faster 0.7-1.4 Hz eddy flutter.
function makeTurbulenceBuffer(audioCtx, seconds = 8) {
  const sr = audioCtx.sampleRate;
  const size = Math.round(sr * seconds);
  const buf = audioCtx.createBuffer(1, size, sr);
  const d = buf.getChannelData(0);
  // Sum incommensurate-ish integer harmonics over the 8 s period so the loop is
  // 100% seamless while sounding completely non-periodic.
  const modes = [
    [1, 0.34], [2, 0.28], [3, 0.22], [5, 0.18],
    [7, 0.14], [11, 0.10], [15, 0.07], [21, 0.05],
  ];
  const phases = modes.map(() => Math.random() * Math.PI * 2);
  let peak = 1e-6;
  for (let i = 0; i < size; i++) {
    const phaseBase = (2 * Math.PI * i) / size;
    let v = 0;
    for (let k = 0; k < modes.length; k++) {
      v += modes[k][1] * Math.sin(modes[k][0] * phaseBase + phases[k]);
    }
    d[i] = v;
    if (Math.abs(v) > peak) peak = Math.abs(v);
  }
  for (let i = 0; i < size; i++) d[i] /= peak;
  return buf;
}

// ---------------------------------------------------------------- audio graph

let ctx = null;
let enabled = false;
let started = false;
let paused = false;
let userMuted = false;
try { userMuted = localStorage.getItem(MUTE_KEY) === 'true'; } catch { /* no storage */ }
let masterMuted = false;

let masterGain = null;
let monitorGain = null;
let limiter = null;
let rushLevelGain = null;
let rushFilter = null;
let howlLevelGain = null;
let howlBodyFilter = null;
let buffetLevelGain = null;
let buffetFilter = null;
let gustModGain = null;
let buffetModGain = null;
let persistTimer = null;

function build() {
  ctx = new (window.AudioContext || window.webkitAudioContext)();
  masterGain = ctx.createGain();
  masterGain.gain.value = P.wVolume;

  // Soft-knee bus limiter prevents loud gust/buffet peaks from clipping.
  limiter = ctx.createDynamicsCompressor();
  limiter.threshold.value = -6;
  limiter.knee.value = 12;
  limiter.ratio.value = 8;
  limiter.attack.value = 0.005;
  limiter.release.value = 0.12;

  monitorGain = ctx.createGain();
  monitorGain.gain.value = 1;
  masterGain.connect(limiter).connect(monitorGain).connect(ctx.destination);

  const pinkBuf = makePinkNoise(ctx, 4);
  const brownBuf = makeBrownNoise(ctx, 4);
  const turbBuf = makeTurbulenceBuffer(ctx, 8);

  // Shared organic turbulence modulator source (loops seamlessly over 8 s).
  const turbSrc = ctx.createBufferSource();
  turbSrc.buffer = turbBuf;
  turbSrc.loop = true;

  // 1) BUFFET — deep brown-noise mic capsule buffeting (20-260 Hz).
  const buffetSrc = ctx.createBufferSource();
  buffetSrc.buffer = brownBuf;
  buffetSrc.loop = true;
  buffetFilter = ctx.createBiquadFilter();
  buffetFilter.type = 'lowpass';
  buffetFilter.frequency.value = 175;
  buffetFilter.Q.value = 0.9;
  const buffetSubShelf = ctx.createBiquadFilter();
  buffetSubShelf.type = 'lowshelf';
  buffetSubShelf.frequency.value = 95;
  buffetSubShelf.gain.value = 1.5;
  buffetLevelGain = ctx.createGain();
  buffetLevelGain.gain.value = 0;
  buffetModGain = ctx.createGain();
  buffetModGain.gain.value = 0;
  turbSrc.connect(buffetModGain).connect(buffetLevelGain.gain);
  buffetSrc.connect(buffetFilter).connect(buffetSubShelf).connect(buffetLevelGain).connect(masterGain);
  buffetSrc.start();

  // 2) RUSH — airspeed shear: pink noise through speed-tracked bandpass + air rolloff.
  const rushSrc = ctx.createBufferSource();
  rushSrc.buffer = pinkBuf;
  rushSrc.loop = true;
  rushFilter = ctx.createBiquadFilter();
  rushFilter.type = 'bandpass';
  rushFilter.frequency.value = P.rushLo;
  rushFilter.Q.value = P.rushQ;
  const rushAirCut = ctx.createBiquadFilter();
  rushAirCut.type = 'lowpass';
  rushAirCut.frequency.value = 2400;
  rushAirCut.Q.value = 0.65;
  rushLevelGain = ctx.createGain();
  rushLevelGain.gain.value = 0;
  rushSrc.connect(rushFilter).connect(rushAirCut).connect(rushLevelGain).connect(masterGain);
  rushSrc.start();

  // 3) HOWL / GUST BODY — environmental wind body (180-900 Hz) with stochastic gust dynamics.
  const howlSrc = ctx.createBufferSource();
  howlSrc.buffer = pinkBuf;
  howlSrc.loop = true;
  howlBodyFilter = ctx.createBiquadFilter();
  howlBodyFilter.type = 'lowpass';
  howlBodyFilter.frequency.value = 540;
  howlBodyFilter.Q.value = 0.7;
  const howlHighPass = ctx.createBiquadFilter();
  howlHighPass.type = 'highpass';
  howlHighPass.frequency.value = 75;
  howlHighPass.Q.value = 0.5;
  const howlCutoffMod = ctx.createGain();
  howlCutoffMod.gain.value = 290; // gusts brighten the wind naturally as they swell
  turbSrc.connect(howlCutoffMod).connect(howlBodyFilter.frequency);
  howlLevelGain = ctx.createGain();
  howlLevelGain.gain.value = 0;
  gustModGain = ctx.createGain();
  gustModGain.gain.value = 0;
  turbSrc.connect(gustModGain).connect(howlLevelGain.gain);
  howlSrc.connect(howlHighPass).connect(howlBodyFilter).connect(howlLevelGain).connect(masterGain);
  howlSrc.start();

  turbSrc.start();

  if (typeof document !== 'undefined') {
    document.addEventListener('visibilitychange', applyContextState);
  }
  started = true;
}

function applyContextState() {
  if (!ctx) return;
  const shouldRun = enabled && !paused && !masterMuted && !(typeof document !== 'undefined' && document.hidden);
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

export function beginWindPreview() {
  preview = true;
  previous = savedWindMix();
  Object.assign(P, previous);
  return { ...previous };
}

export function applyWindPreview() {
  const payload = { ...P, v2: true };
  localStorage.setItem(STORAGE_KEY, JSON.stringify(payload));
  previous = { ...P };
  return { ...previous };
}

export function followWindMix(onChange) {
  if (typeof window === 'undefined') return () => {};
  const sync = (event) => {
    if (event.key !== STORAGE_KEY) return;
    Object.assign(P, savedWindMix());
    for (const p of WIND_PARAMS) applyGraphParam(p.id);
    onChange?.({ ...P });
  };
  window.addEventListener('storage', sync);
  return () => window.removeEventListener('storage', sync);
}

export function createWindAnalyser(fftSize = 4096) {
  if (!started) build();
  const node = ctx.createAnalyser();
  node.fftSize = fftSize;
  node.smoothingTimeConstant = 0.72;
  limiter.connect(node);
  return node;
}

export function getWindAudioContext() { return ctx; }

export function setWindMonitorGain(g) {
  if (!started) build();
  if (!monitorGain || !ctx) return;
  monitorGain.gain.setTargetAtTime(clamp(g, 0, 1), ctx.currentTime, 0.02);
}

export function enableWindAudio() {
  if (userMuted) return;
  if (!started) build();
  enabled = true;
  applyContextState();
}

export function setWindMasterMuted(m) {
  masterMuted = !!m;
  applyContextState();
}

export function setWindAudioPaused(p) {
  paused = !!p;
  applyContextState();
}

export function toggleWindAudio() {
  setWindAudioEnabled(!enabled);
  return enabled;
}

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

/// Per-frame update.
///   airspeedMs    = |linear_velocity| (m/s)
///   weatherWindMs = steady ambient wind speed (m/s)
///   propwash      = optional vertical propwash intensity [0, 1]
export function updateWindAudio(airspeedMs, weatherWindMs, propwash = 0) {
  if (!enabled || !ctx || ctx.state !== 'running') return;
  const now = ctx.currentTime;

  const rg = rushGain(airspeedMs) * P.rushLevel * 1.95;
  rushLevelGain.gain.setTargetAtTime(rg, now, 0.08);
  rushFilter.frequency.setTargetAtTime(rushFilterHz(airspeedMs), now, 0.1);
  rushFilter.Q.setTargetAtTime(P.rushQ, now, 0.05);

  const hg = howlGain(weatherWindMs) * P.howlLevel * 0.78;
  howlLevelGain.gain.setTargetAtTime(hg, now, 0.25);
  gustModGain.gain.setTargetAtTime(hg * 0.82 * P.gustDepth, now, 0.25);
  howlBodyFilter.frequency.setTargetAtTime(380 + howlGain(weatherWindMs) * 440, now, 0.25);

  const bg = buffetGain(airspeedMs, weatherWindMs, propwash) * P.buffetLevel * 0.36;
  buffetLevelGain.gain.setTargetAtTime(bg, now, 0.10);
  buffetModGain.gain.setTargetAtTime(bg * 0.78 * P.gustDepth, now, 0.15);
  buffetFilter.frequency.setTargetAtTime(115 + bg * 125, now, 0.12);

  masterGain.gain.setTargetAtTime(P.wVolume, now, 0.05);
}

function applyGraphParam(id) {
  if (!ctx) return;
  const now = ctx.currentTime;
  if (id === 'wVolume') masterGain.gain.setTargetAtTime(P.wVolume, now, 0.03);
  if (id === 'rushQ' && rushFilter) rushFilter.Q.setTargetAtTime(P.rushQ, now, 0.03);
}

function schedulePersist() {
  if (preview) return;
  clearTimeout(persistTimer);
  persistTimer = setTimeout(() => {
    try { localStorage.setItem(STORAGE_KEY, JSON.stringify({ ...P, v2: true })); } catch { /* quota */ }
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
    buffetGainNow: buffetLevelGain ? buffetLevelGain.gain.value : 0,
    params: { ...P },
  };
}

if (typeof window !== 'undefined') {
  window.fpvWindAudio = {
    descriptor: WIND_PLUGIN_DESCRIPTOR,
    getState: getWindAudioState,
    toggle: toggleWindAudio,
    setParam: setWindParam,
    getParams: getWindParamValues,
    reset: resetWindParams,
  };
}
