// Per-motor procedural drone audio for the active drone, adapted from
// cowork/fpv_aeroacoustics_synth.html. Each motor is a voice: a harmonic
// stack at the blade-passing frequency, bandpass turbulence noise AM-chopped
// at the same rate, and an electrical whine at eRPM whose level swells with
// ESC effort (requested vs actual RPM). Rust only feeds telemetry; the max
// RPM reference is pack voltage * kv, so battery sag audibly drops the pitch.
//
// Every tunable lives in AUDIO_PARAMS so the /audiolab page (and MIDI knobs)
// can drive the same engine the sim uses. Values persist to localStorage,
// which is how a tuning made in the lab becomes the sim's sound.

/// Declarative registry of everything tunable. `bank` groups params into
/// rows of 8 to match the MPK Mini's knobs. Defaults are the audiolab
/// tuning of 2026-06-12; the original hardcoded sound was volume 0.4,
/// jitter 0.5, chop 0.75, whine 0.45, drive 0.3, comb 0.4, tonal 0.5,
/// noise 0.6, rolloff 1.8, reso 1, whineHz 800, detune 0, combMs 2,
/// noiseLo 200, bpRatio 2.5, amFloor 0.
export const AUDIO_PARAMS = [
  // Bank A — the original modifier set.
  { id: 'volume',  label: 'Master Volume',   min: 0,    max: 1,    def: 0.4961, bank: 0 },
  { id: 'jitter',  label: 'Pitch Jitter',    min: 0,    max: 1,    def: 0.8189, bank: 0 },
  { id: 'chop',    label: 'Blade Chop (AM)', min: 0,    max: 1,    def: 0.7638, bank: 0 },
  { id: 'whine',   label: 'ESC Whine',       min: 0,    max: 1,    def: 0.9528, bank: 0 },
  { id: 'drive',   label: 'Soft Overdrive',  min: 0,    max: 1,    def: 0.8898, bank: 0 },
  { id: 'comb',    label: 'Comb Filter',     min: 0,    max: 1,    def: 0.748,  bank: 0 },
  { id: 'tonal',   label: 'Tonal Level',     min: 0,    max: 1,    def: 0.8583, bank: 0 },
  { id: 'noise',   label: 'Noise Level',     min: 0,    max: 1.5,  def: 0.626,  bank: 0 },
  // Bank B — formerly buried constants.
  { id: 'rolloff', label: 'Harmonic Rolloff', min: 0.5, max: 3.5,  def: 1.4685,    bank: 1 },
  { id: 'reso',    label: 'Noise Resonance',  min: 0,   max: 4,    def: 2.5197,    bank: 1 },
  { id: 'whineHz', label: 'Whine Highpass',   min: 200, max: 4000, def: 2892.9134, bank: 1 },
  { id: 'detune',  label: 'Motor Detune',     min: 0,   max: 0.06, def: 0.0496,    bank: 1 },
  { id: 'combMs',  label: 'Comb Delay (ms)',  min: 0.3, max: 8,    def: 7.0299,    bank: 1 },
  { id: 'noiseLo', label: 'Noise BP Floor',   min: 50,  max: 1000, def: 543.7008,  bank: 1 },
  { id: 'bpRatio', label: 'Noise BP Ratio',   min: 0.5, max: 6,    def: 2.3189,    bank: 1 },
  { id: 'amFloor', label: 'Chop Floor',       min: 0,   max: 1,    def: 0.9528,    bank: 1 },
];

const STORAGE_KEY = 'fpvsim.audioParams';
// The pilot's per-bus mute intent persists on its own key so a bus silenced in
// the mixer stays silenced across a reload (volumes already persisted; the mute
// state didn't until now).
const MUTE_KEY = 'fpvsim.motorMuted';

// Live values, defaults overlaid with whatever the lab last saved.
const P = {};
for (const p of AUDIO_PARAMS) P[p.id] = p.def;
try {
  const saved = JSON.parse(localStorage.getItem(STORAGE_KEY) || '{}');
  for (const p of AUDIO_PARAMS) {
    if (typeof saved[p.id] === 'number') P[p.id] = clamp(saved[p.id], p.min, p.max);
  }
} catch { /* corrupt storage — keep defaults */ }

// Slight per-motor desync so the four voices beat against each other.
const OFFSETS = [1.0, 0.985, 1.012, 0.997];

let ctx = null;
let voices = [];
let enabled = false;
// Set when the pilot explicitly silences the motor (the "M" key / Audio menu).
// enableMotorAudio() — which the arm keypress calls on every arm — honours it,
// so arming after a manual mute no longer brings the motor sound back against
// the pilot's wish. Mirrors the userMuted guard in ambient/wind audio.
// Loaded from storage so a mixer mute survives a reload.
let userMuted = false;
try { userMuted = localStorage.getItem(MUTE_KEY) === 'true'; } catch { /* no storage */ }
// Set while the sim is paused. We suspend the context so the frozen-frame RPMs
// don't keep droning, and resume on unpause (unless the tab is hidden or the
// pilot has muted). Mirrors the visibilitychange suspend below.
let paused = false;
// Set by the global "mute all" (M key / audio-master.js). An overlay gate: it
// silences the engine without touching userMuted, so unmuting restores the
// pilot's per-bus mixer state exactly. All four suspend/resume decisions funnel
// through applyContextState() so the conditions can't drift apart.
let masterMuted = false;
// Graph nodes poked by setAudioParam (built lazily in build()).
let masterGain = null;
let waveShaper = null;
let dryGain = null;
let delayMixGain = null;
let delayNode = null;
let limiter = null;
let monitorGain = null;
let persistTimer = null;

function clamp(v, lo, hi) {
  return Math.max(lo, Math.min(hi, v));
}

function makeDistortionCurve(amount) {
  if (amount <= 0) return null; // passthrough, NOT a [0,0] mute curve
  const k = amount * 15, n = 2048, curve = new Float32Array(n), deg = Math.PI / 180;
  for (let i = 0; i < n; i++) {
    const x = i * 2 / n - 1;
    curve[i] = (3 + k) * x * 20 * deg / (Math.PI + k * Math.abs(x));
  }
  return curve;
}

function makeNoise(audioCtx) {
  const size = audioCtx.sampleRate * 2;
  const buf = audioCtx.createBuffer(1, size, audioCtx.sampleRate);
  const d = buf.getChannelData(0);
  for (let i = 0; i < size; i++) d[i] = Math.random() * 2 - 1;
  return buf;
}

class MotorVoice {
  constructor(audioCtx, offset) {
    this.ctx = audioCtx;
    this.offset = offset;
    this.voiceGain = audioCtx.createGain();
    this.voiceGain.gain.value = 0;

    // 1) Tonal harmonic stack at the blade-passing frequency.
    this.osc = [];
    this.oscGain = [];
    this.tonalGain = audioCtx.createGain();
    this.tonalGain.gain.value = P.tonal;
    for (let i = 1; i <= 5; i++) {
      const o = audioCtx.createOscillator();
      const g = audioCtx.createGain();
      g.gain.value = 1 / Math.pow(i, P.rolloff);
      o.connect(g).connect(this.tonalGain);
      this.osc.push(o);
      this.oscGain.push(g);
      o.start();
    }
    this.tonalGain.connect(this.voiceGain);

    // 2) Broadband turbulence, AM-chopped at the blade-passing rate.
    this.noise = audioCtx.createBufferSource();
    this.noise.buffer = makeNoise(audioCtx);
    this.noise.loop = true;
    this.bp = audioCtx.createBiquadFilter();
    this.bp.type = 'bandpass';
    this.amGain = audioCtx.createGain();   // final broadband multiplier
    this.amDepth = audioCtx.createGain();  // modulation depth
    this.amOsc = audioCtx.createOscillator();
    this.noiseLevel = audioCtx.createGain();
    this.noiseLevel.gain.value = P.noise;
    this.noise.connect(this.bp).connect(this.amGain).connect(this.noiseLevel).connect(this.voiceGain);
    // The chop floor is the amGain param's own (intrinsic) value; the depth
    // oscillator sums on top of it. (A GainNode with no input source outputs
    // silence, so the old `amBase` node injected nothing and the floor was
    // stuck at the param default of 1.0 — amFloor/chop had no effect.)
    this.amOsc.connect(this.amDepth).connect(this.amGain.gain);
    this.noise.start();
    this.amOsc.start();

    // 3) ESC / motor electrical whine at eRPM.
    this.whineGain = audioCtx.createGain();
    this.whineGain.gain.value = 0;
    this.whineOsc = audioCtx.createOscillator();
    this.whineOsc.type = 'sawtooth';
    this.whineHP = audioCtx.createBiquadFilter();
    this.whineHP.type = 'highpass';
    this.whineHP.frequency.value = P.whineHz;
    this.whineOsc.connect(this.whineHP).connect(this.whineGain).connect(this.voiceGain);
    this.whineOsc.start();
  }

  connect(dest) {
    this.voiceGain.connect(dest);
  }

  update(rpm, reqRpm, maxRpm, blades, polePairs, dopplerFactor = 1.0) {
    const now = this.ctx.currentTime;
    const norm = Math.max(0, Math.min(1, rpm / Math.max(maxRpm, 1)));
    if (rpm < 200) {
      this.voiceGain.gain.setTargetAtTime(0, now, 0.06);
      return;
    }
    this.voiceGain.gain.setTargetAtTime(0.25, now, 0.05);

    const jit = (Math.sin(now * 15 * this.offset) + Math.cos(now * 23.3)) * 0.015 * P.jitter;
    // Static per-motor detune (beating) on top of the shared jitter.
    const det = (this.offset - 1) * (P.detune / 0.015);
    const effRpm = Math.max(0, rpm * (1 + jit + det));
    const rotHz = effRpm / 60;
    // Apply Doppler shift at the blade-passing frequency so all derived
    // frequencies (harmonics, noise BP, AM chop, ESC whine) are shifted
    // coherently.  dopplerFactor > 1 = source approaching (pitch up).
    const bpf = rotHz * blades * dopplerFactor;

    this.osc.forEach((o, i) => {
      const f = bpf * (i + 1);
      if (f > 0 && f < this.ctx.sampleRate / 2) o.frequency.setTargetAtTime(f, now, 0.015);
      this.oscGain[i].gain.setTargetAtTime(1 / Math.pow(i + 1, P.rolloff), now, 0.05);
    });
    this.tonalGain.gain.setTargetAtTime(P.tonal, now, 0.05);

    this.bp.frequency.setTargetAtTime(
      Math.max(P.noiseLo, Math.min(bpf * P.bpRatio, this.ctx.sampleRate / 2 - 100)), now, 0.015);
    this.bp.Q.setTargetAtTime((0.5 + norm) * P.reso, now, 0.015);
    this.noiseLevel.gain.setTargetAtTime(P.noise, now, 0.05);

    this.amOsc.frequency.setTargetAtTime(Math.max(1, Math.min(bpf, this.ctx.sampleRate / 2 - 100)), now, 0.015);
    const chopFloor = Math.max(1 - P.chop, P.amFloor);
    this.amGain.gain.setTargetAtTime(chopFloor, now, 0.05);
    this.amDepth.gain.setTargetAtTime(P.chop, now, 0.05);

    const eHz = rotHz * polePairs * dopplerFactor;
    this.whineOsc.frequency.setTargetAtTime(Math.min(eHz, this.ctx.sampleRate / 2 - 100), now, 0.02);
    this.whineHP.frequency.setTargetAtTime(P.whineHz, now, 0.05);
    // Effort: how hard the ESC pushes beyond the current RPM (12.5% of max
    // RPM = full effort, same proportion as the original synth).
    const effort = Math.max(0, Math.min(1, (reqRpm - rpm) / (0.125 * Math.max(maxRpm, 1))));
    const whineLevel = P.whine * (0.05 + 0.12 * norm + 0.18 * effort);
    this.whineGain.gain.setTargetAtTime(whineLevel, now, 0.04);
  }
}

function build() {
  ctx = new (window.AudioContext || window.webkitAudioContext)();
  masterGain = ctx.createGain();
  masterGain.gain.value = P.volume;
  waveShaper = ctx.createWaveShaper();
  waveShaper.curve = makeDistortionCurve(P.drive);
  waveShaper.oversample = '4x';
  dryGain = ctx.createGain();
  dryGain.gain.value = 1 - P.comb * 0.5;
  delayMixGain = ctx.createGain();
  delayMixGain.gain.value = P.comb * 0.8;
  delayNode = ctx.createDelay();
  delayNode.delayTime.value = P.combMs / 1000; // frame/ground reflections
  limiter = ctx.createDynamicsCompressor();
  limiter.threshold.value = -3;
  limiter.knee.value = 6;
  limiter.ratio.value = 12;
  limiter.attack.value = 0.003;
  limiter.release.value = 0.12;

  masterGain.connect(waveShaper);
  waveShaper.connect(dryGain);
  waveShaper.connect(delayNode);
  delayNode.connect(delayMixGain);
  dryGain.connect(limiter);
  delayMixGain.connect(limiter);
  monitorGain = ctx.createGain();
  limiter.connect(monitorGain);
  monitorGain.connect(ctx.destination);

  voices = OFFSETS.map((off) => {
    const v = new MotorVoice(ctx, off);
    v.connect(masterGain);
    return v;
  });

  // Don't drone on with stale frequencies while the tab is hidden.
  document.addEventListener('visibilitychange', applyContextState);
}

// Single source of truth for the AudioContext's running state. The engine
// should make sound only when it's enabled, not paused, not globally muted, and
// the tab is visible — every caller (enable, pause, master-mute, visibility)
// just updates its flag and calls this.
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

/// Poke graph-level nodes when a param changes. Per-frame params (jitter,
/// chop, whine, rolloff, ...) are read from P inside update() instead.
function applyGraphParam(id) {
  if (!ctx) return;
  const now = ctx.currentTime;
  switch (id) {
    case 'volume': masterGain.gain.setTargetAtTime(P.volume, now, 0.03); break;
    case 'drive':  waveShaper.curve = makeDistortionCurve(P.drive); break;
    case 'comb':
      dryGain.gain.setTargetAtTime(1 - P.comb * 0.5, now, 0.03);
      delayMixGain.gain.setTargetAtTime(P.comb * 0.8, now, 0.03);
      break;
    case 'combMs': delayNode.delayTime.setTargetAtTime(P.combMs / 1000, now, 0.03); break;
  }
}

function schedulePersist() {
  clearTimeout(persistTimer);
  persistTimer = setTimeout(() => {
    try { localStorage.setItem(STORAGE_KEY, JSON.stringify(P)); } catch { /* quota */ }
  }, 300);
}

/// Set one parameter (real units, clamped to its registry range).
export function setAudioParam(id, value) {
  const meta = AUDIO_PARAMS.find((p) => p.id === id);
  if (!meta || typeof value !== 'number' || Number.isNaN(value)) return;
  P[id] = clamp(value, meta.min, meta.max);
  applyGraphParam(id);
  schedulePersist();
}

/// Bulk set (snapshot recall). Missing keys keep their current value.
export function setAudioParams(values) {
  for (const [id, v] of Object.entries(values || {})) setAudioParam(id, v);
}

/// Snapshot of current values keyed by param id.
export function getAudioParamValues() {
  return { ...P };
}

export function resetAudioParams() {
  for (const p of AUDIO_PARAMS) setAudioParam(p.id, p.def);
}

/// Analyser tapped after the limiter (what the speakers get). Builds the
/// engine if needed so the lab can show a spectrum before playback starts.
export function createAnalyser(fftSize = 4096) {
  if (!ctx) build();
  const an = ctx.createAnalyser();
  an.fftSize = fftSize;
  an.smoothingTimeConstant = 0.7;
  limiter.connect(an);
  return an;
}

export function getAudioContext() {
  if (!ctx) build();
  return ctx;
}

/// Mute/unmute the synth's speaker feed without touching the volume param
/// (the audiolab's real-vs-synth A/B). The analyser tap sits before this,
/// so the synth spectrum stays visible while muted.
export function setSynthMonitorGain(g) {
  // A non-finite gain (NaN/±Infinity) throws on a real AudioParam, so reject it
  // rather than corrupt the speaker feed. Negatives are valid (phase invert).
  if (typeof g !== 'number' || !Number.isFinite(g)) return;
  if (!ctx) build();
  monitorGain.gain.setTargetAtTime(g, ctx.currentTime, 0.015);
}

/// Start the engine sound (needs a user gesture somewhere in the session).
/// No-ops if the pilot has muted the motor, so an arm keypress won't override
/// an explicit mute.
export function enableMotorAudio() {
  if (userMuted) return;
  if (!ctx) build();
  enabled = true;
  applyContextState();
}

export function toggleMotorAudio() {
  if (enabled) {
    enabled = false;
    userMuted = true;
    applyContextState();
  } else {
    userMuted = false;
    enableMotorAudio();
  }
  persistMuted();
  return enabled;
}

export function isMotorAudioEnabled() {
  return enabled;
}

/// Global "mute all" gate (M key / audio-master.js). Silences the engine while
/// leaving enabled/userMuted untouched, so unmuting restores the pilot's mixer
/// state. Idempotent.
export function setMotorMasterMuted(m) {
  masterMuted = !!m;
  applyContextState();
}

/// Freeze/thaw the motor sound with the sim's pause state. Suspends the audio
/// context so paused frames don't keep emitting the last frame's RPM tone.
/// Idempotent — safe to call every frame from the loop.
export function setMotorAudioPaused(p) {
  paused = !!p;
  applyContextState();
}

/// Debug snapshot: context state plus each voice's fundamental (Hz).
/// Also exposed as window.fpvMotorAudio for console poking.
export function getMotorAudioState() {
  return {
    enabled,
    contextState: ctx ? ctx.state : 'none',
    params: { ...P },
    voiceHz: voices.map((v) => v.osc[0].frequency.value),
    voiceGain: voices.map((v) => v.voiceGain.gain.value),
  };
}

// Console handle, guarded so importing this module under the Node test runner
// (no window) doesn't throw — menu-bar now imports it for the toggle state.
if (typeof window !== 'undefined') {
  window.fpvMotorAudio = {
    getState: getMotorAudioState,
    toggle: toggleMotorAudio,
    setParam: setAudioParam,
    getParams: getAudioParamValues,
    reset: resetAudioParams,
  };
}

export function updateMotorAudio(state, config, dopplerFactor = 1.0) {
  if (!enabled || !ctx || ctx.state !== 'running' || !state || !config) return;
  // Achievable RPM right now: terminal voltage * kv. Sag lowers the ceiling,
  // which both the loudness norm and the ESC effort term feel.
  // Guard against non-finite telemetry: Math.max(NaN, 0.1) === NaN (not 0.1),
  // and a NaN kv likewise yields NaN. That NaN survives the Math.max(maxRpm, 1)
  // "guards" inside update() and reaches bp.Q / the whine gain, which throw on a
  // real AudioParam. Coerce to a finite positive ceiling here.
  const rawMaxRpm = Math.max(state.battery_voltage, 0.1) * config.motors[0].kv;
  const maxRpm = Number.isFinite(rawMaxRpm) && rawMaxRpm > 0 ? rawMaxRpm : 1;
  const blades = config.props.blade_count;
  // Pole pairs aren't in the config; tiny whoop motors are typically 9N12P
  // (6 pairs), bigger quads 12N14P (7 pairs).
  const polePairs = config.props.diameter_m < 0.06 ? 6 : 7;
  for (let i = 0; i < voices.length; i++) {
    const m = state.motors[i];
    if (m) voices[i].update(m.current_rpm, m.target_rpm, maxRpm, blades, polePairs, dopplerFactor);
  }
}
