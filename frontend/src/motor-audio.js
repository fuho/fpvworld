// Per-motor procedural drone audio for the active drone, adapted from
import { setRuntime } from './app-runtime.js';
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
/// rows of 8 to match the MPK Mini's knobs. Retain the old settings so a
/// user who only adjusted mixer volume also gets the updated factory tone.
export const PREVIOUS_TONE = Object.freeze({
  jitter: 0.8189, chop: 0.7638, whine: 0.9528, drive: 0.8898, comb: 0.748,
  tonal: 0.8583, noise: 0.626, rolloff: 1.4685, reso: 2.5197, whineHz: 2892.9134,
  detune: 0.0496, combMs: 7.0299, noiseLo: 543.7008, bpRatio: 2.3189, amFloor: 0.9528,
});
export const AUDIO_PARAMS = [
  // Bank A — the original modifier set.
  { id: 'volume',  label: 'Master Volume',   unit: '%',  min: 0,    max: 1,    def: 0.4961, curve: 'linear', group: 'Master',   bank: 0 },
  { id: 'jitter',  label: 'Pitch Jitter',    unit: '%',  min: 0,    max: 1,    def: 0.31,   curve: 'linear', group: 'Pitch',    bank: 0 },
  { id: 'chop',    label: 'Blade Chop (AM)', unit: '%',  min: 0,    max: 1,    def: 0.49,   curve: 'linear', group: 'Airflow',  bank: 0 },
  { id: 'whine',   label: 'ESC Whine',       unit: '%',  min: 0,    max: 1,    def: 0.16,   curve: 'linear', group: 'Electric', bank: 0 },
  { id: 'drive',   label: 'Soft Overdrive',  unit: '%',  min: 0,    max: 1,    def: 0.34,   curve: 'linear', group: 'Master',   bank: 0 },
  { id: 'comb',    label: 'Comb Filter',     unit: '%',  min: 0,    max: 1,    def: 0.2,    curve: 'linear', group: 'Space',    bank: 0 },
  { id: 'tonal',   label: 'Tonal Level',     unit: '%',  min: 0,    max: 1,    def: 0.39,   curve: 'linear', group: 'Tonal',    bank: 0 },
  { id: 'noise',   label: 'Noise Level',     unit: '%',  min: 0,    max: 1.5,  def: 1.28,   curve: 'linear', group: 'Airflow',  bank: 0 },
  // Bank B — formerly buried constants.
  { id: 'rolloff', label: 'Harmonic Rolloff', unit: '',   min: 0.5, max: 3.5,  def: 1.74,   curve: 'linear', group: 'Tonal',    bank: 1 },
  { id: 'reso',    label: 'Noise Resonance',  unit: 'Q',  min: 0,   max: 4,    def: 0.65,   curve: 'linear', group: 'Airflow',  bank: 1 },
  { id: 'whineHz', label: 'Whine Highpass',   unit: 'Hz', min: 200, max: 4000, def: 2400,   curve: 'log',    group: 'Electric', bank: 1 },
  { id: 'detune',  label: 'Motor Detune',     unit: '%',  min: 0,   max: 0.06, def: 0.012,  curve: 'linear', group: 'Pitch',    bank: 1 },
  { id: 'combMs',  label: 'Comb Delay',       unit: 'ms', min: 0.3, max: 8,    def: 2.8,    curve: 'linear', group: 'Space',    bank: 1 },
  { id: 'noiseLo', label: 'Noise BP Floor',   unit: 'Hz', min: 50,  max: 1000, def: 310,    curve: 'log',    group: 'Airflow',  bank: 1 },
  { id: 'bpRatio', label: 'Noise BP Ratio',   unit: '',   min: 0.5, max: 6,    def: 2.45,   curve: 'linear', group: 'Airflow',  bank: 1 },
  { id: 'amFloor', label: 'Chop Floor',       unit: '%',  min: 0,   max: 1,    def: 0.87,   curve: 'linear', group: 'Airflow',  bank: 1 },
];

export const MOTOR_PLUGIN_DESCRIPTOR = Object.freeze({
  id: 'com.fpvsim.motor-synth',
  name: 'FPV Aeroacoustics Motor Synth',
  shortName: 'Motor Synth',
  vendor: 'FPV Sim',
  version: '2.0.0',
  category: 'Synth | Quadrotor Aeroacoustics',
  parameters: AUDIO_PARAMS,
});

const STORAGE_KEY = 'fpvsim.audioParams';
// The pilot's per-bus mute intent persists on its own key so a bus silenced in
// the mixer stays silenced across a reload (volumes already persisted; the mute
// state didn't until now).
const MUTE_KEY = 'fpvsim.motorMuted';

// Live values, defaults overlaid with whatever the lab last saved.
function decodeMix(saved) {
  const values = {};
  const oldDefault = !saved?.tuned && Object.entries(PREVIOUS_TONE).every(([k, v]) => saved?.[k] === v);
  for (const p of AUDIO_PARAMS) {
    const v = oldDefault && p.id !== 'volume' ? p.def : saved?.[p.id];
    values[p.id] = Number.isFinite(v) ? clamp(v, p.min, p.max) : p.def;
  }
  return values;
}

function savedMix() {
  try { return decodeMix(JSON.parse(localStorage.getItem(STORAGE_KEY))); }
  catch { return decodeMix(null); }
}
const P = savedMix();
let preview = false;
let previous = { ...P };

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

function makeWashNoise(audioCtx) {
  const size = audioCtx.sampleRate * 2;
  const buf = audioCtx.createBuffer(1, size, audioCtx.sampleRate);
  const d = buf.getChannelData(0);
  // Pink-tilted turbulence buffer for low-mid propwash air displacement (80-500 Hz).
  let b0 = 0, b1 = 0, b2 = 0, peak = 1e-6;
  for (let i = 0; i < size; i++) {
    const w = Math.random() * 2 - 1;
    b0 = 0.997 * b0 + w * 0.029;
    b1 = 0.985 * b1 + w * 0.032;
    b2 = 0.950 * b2 + w * 0.048;
    const out = b0 + b1 + b2 + w * 0.12;
    d[i] = out;
    if (Math.abs(out) > peak) peak = Math.abs(out);
  }
  const s = 0.9 / peak;
  for (let i = 0; i < size; i++) d[i] *= s;
  return buf;
}

export function computePropDamageAudioProfile(damage, norm = 0.5, blades = 3) {
  const d = clamp(Number.isFinite(damage) ? damage : 0, 0, 1);
  const n = clamp(Number.isFinite(norm) ? norm : 0, 0, 1);
  if (d <= 0.005) {
    return {
      damage: 0,
      shaftBoost: 0,
      buzzGain: 0,
      noiseMult: 1,
      tonalMult: 1,
      chopRateMult: 1,
      chopDepthBoost: 0,
      jitterBoost: 0,
      airShelfBoostDb: 0,
      bpQMult: 1,
    };
  }
  const bladeScale = Math.max(2, blades || 3);
  return {
    damage: d,
    // Broken blade symmetry drives strong 1P shaft-rate thump
    shaftBoost: 0.65 * d * (0.35 + 0.65 * n),
    // Raspy polycarbonate blade-flutter buzz (strongest on moderate-to-heavy damage)
    buzzGain: 0.42 * Math.pow(d, 0.85) * (0.30 + 0.70 * n),
    // Jagged chipped tip sheds louder broadband turbulent rasp
    noiseMult: 1 + 0.60 * d,
    // Smooth blade-pass tonal purity degrades slightly as buzz/rasp dominate
    tonalMult: 1 - 0.25 * d,
    // Asymmetric AM chop pulls down from clean N*rotHz toward ragged 1P/2P flutter
    chopRateMult: Math.max(1 / bladeScale, 1 - 0.42 * d),
    chopDepthBoost: 0.35 * d,
    // Eccentric rotor imbalance vibrates the bell/frame
    jitterBoost: 0.036 * d,
    // Harsh high-frequency vortex hiss off splintered/bent edges
    airShelfBoostDb: 4.5 * d,
    // Wider, less clean bandpass resonance
    bpQMult: 1 - 0.32 * d,
  };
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
    // Shaft rotation sits below blade pass, particularly on larger props.
    this.shaft = audioCtx.createOscillator();
    this.shaftLevel = audioCtx.createGain();
    this.shaftLevel.gain.value = 0;
    this.shaft.connect(this.shaftLevel).connect(this.tonalGain);
    this.shaft.start();
    this.tonalGain.connect(this.voiceGain);

    // 2) Broadband turbulence, AM-chopped at the blade-passing rate.
    this.noise = audioCtx.createBufferSource();
    this.noise.buffer = makeNoise(audioCtx);
    this.noise.loop = true;
    this.bp = audioCtx.createBiquadFilter();
    this.bp.type = 'bandpass';
    // Tip-vortex air shimmer + subtle 3.2 kHz harshness scoop on larger props.
    this.midDip = audioCtx.createBiquadFilter();
    this.midDip.type = 'peaking';
    this.midDip.frequency.value = 3200;
    this.midDip.Q.value = 0.75;
    if (this.midDip.gain) this.midDip.gain.value = -3.5;
    this.airShelf = audioCtx.createBiquadFilter();
    this.airShelf.type = 'highshelf';
    this.airShelf.frequency.value = 5800;
    if (this.airShelf.gain) this.airShelf.gain.value = 5.0;
    this.amGain = audioCtx.createGain();   // final broadband multiplier
    this.amDepth = audioCtx.createGain();  // modulation depth
    this.amOsc = audioCtx.createOscillator();
    this.noiseLevel = audioCtx.createGain();
    this.noiseLevel.gain.value = P.noise;
    this.noise.connect(this.bp).connect(this.midDip).connect(this.airShelf).connect(this.amGain).connect(this.noiseLevel).connect(this.voiceGain);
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

    // 4) Low-mid propwash / air-displacement rumble (80-500 Hz), strongest on
    //    larger props during throttle ramps and vertical descent propwash.
    this.wash = audioCtx.createBufferSource();
    this.wash.buffer = makeWashNoise(audioCtx);
    this.wash.loop = true;
    this.washLP = audioCtx.createBiquadFilter();
    this.washLP.type = 'lowpass';
    this.washLP.frequency.value = 340;
    this.washLP.Q.value = 0.85;
    this.washHP = audioCtx.createBiquadFilter();
    this.washHP.type = 'highpass';
    this.washHP.frequency.value = 85;
    this.washGain = audioCtx.createGain();
    this.washGain.gain.value = 0;
    this.wash.connect(this.washHP).connect(this.washLP).connect(this.washGain).connect(this.voiceGain);
    this.wash.start();

    // 5) Damaged-prop asymmetric 1P buzz & blade-flutter rattle (silent when pristine).
    this.dmgOsc = audioCtx.createOscillator();
    this.dmgOsc.type = 'sawtooth';
    this.dmgBP = audioCtx.createBiquadFilter();
    this.dmgBP.type = 'bandpass';
    this.dmgBP.frequency.value = 650;
    this.dmgBP.Q.value = 1.6;
    this.dmgGain = audioCtx.createGain();
    this.dmgGain.gain.value = 0;
    this.dmgOsc.connect(this.dmgBP).connect(this.dmgGain).connect(this.voiceGain);
    this.dmgOsc.start();
  }

  connect(dest) {
    this.voiceGain.connect(dest);
  }

  update(rpm, reqRpm, maxRpm, blades, polePairs, size, dopplerFactor = 1.0, propwash = 0, propDamage = 0) {
    const now = this.ctx.currentTime;
    const norm = Math.max(0, Math.min(1, rpm / Math.max(maxRpm, 1)));
    if (rpm < 200) {
      this.voiceGain.gain.setTargetAtTime(0, now, 0.06);
      return;
    }
    const dmg = computePropDamageAudioProfile(propDamage, norm, blades);
    // Keep idle quiet. Load and tip speed raise the broadband component.
    const effort = clamp((reqRpm - rpm) / (0.125 * Math.max(maxRpm, 1)), 0, 1);
    this.voiceGain.gain.setTargetAtTime(0.32 * Math.min(1.3, 0.15 + 1.65 * norm), now, 0.035);

    const baseJit = (Math.sin(now * 15 * this.offset) + Math.cos(now * 23.3)) * 0.015 * P.jitter;
    const dmgWobble = dmg.jitterBoost > 0
      ? (Math.sin(now * 37 * this.offset) * 0.65 + Math.cos(now * 61 * this.offset) * 0.35) * dmg.jitterBoost
      : 0;
    const jit = baseJit + dmgWobble;
    // Static per-motor detune (beating) on top of the shared jitter.
    const det = (this.offset - 1) * (P.detune / 0.015);
    const effRpm = Math.max(0, rpm * (1 + jit + det));
    const rotHz = effRpm / 60;
    // Apply Doppler shift at the blade-passing frequency so all derived
    // frequencies (harmonics, noise BP, AM chop, ESC whine) are shifted
    // coherently.  dopplerFactor > 1 = source approaching (pitch up).
    const bpf = rotHz * blades * dopplerFactor;
    const shaftHz = rotHz * dopplerFactor;

    this.shaft.frequency.setTargetAtTime(shaftHz, now, 0.015);
    this.shaftLevel.gain.setTargetAtTime(0.11 + size * (0.24 + 0.58 * (1 - norm) ** 2) + dmg.shaftBoost, now, 0.035);
    this.osc.forEach((o, i) => {
      const f = bpf * (i + 1);
      const nyquist = this.ctx.sampleRate / 2;
      // Fade partials before Nyquist instead of leaving a stale note ringing.
      o.frequency.setTargetAtTime(Math.min(f, nyquist - 1), now, 0.015);
      const fade = clamp((nyquist - f) / (nyquist * 0.15), 0, 1);
      this.oscGain[i].gain.setTargetAtTime(fade / Math.pow(i + 1, P.rolloff), now, 0.025);
    });
    this.tonalGain.gain.setTargetAtTime(P.tonal * (1.09 - 0.31 * size) * dmg.tonalMult, now, 0.05);

    // Broadband airflow bandpass + size-scaled high-tip-speed vortex air shelf.
    const bpTarget = bpf * P.bpRatio * (1 + 0.28 * size);
    this.bp.frequency.setTargetAtTime(
      Math.max(P.noiseLo, Math.min(bpTarget, this.ctx.sampleRate / 2 - 100)), now, 0.015);
    this.bp.Q.setTargetAtTime((0.45 + 0.85 * norm) * P.reso * dmg.bpQMult, now, 0.015);
    if (this.midDip.gain) this.midDip.gain.setTargetAtTime(-4.0 * size, now, 0.05);
    if (this.airShelf.gain) this.airShelf.gain.setTargetAtTime(1.0 + 3.0 * norm * size + dmg.airShelfBoostDb, now, 0.05);
    this.noiseLevel.gain.setTargetAtTime(P.noise * (0.56 + 0.70 * norm + 0.24 * size + 0.12 * effort) * dmg.noiseMult, now, 0.05);

    const chopHz = bpf * dmg.chopRateMult;
    this.amOsc.frequency.setTargetAtTime(Math.max(1, Math.min(chopHz, this.ctx.sampleRate / 2 - 100)), now, 0.015);
    const chopDepth = clamp(P.chop + dmg.chopDepthBoost, 0, 1.25);
    const chopFloor = Math.max(1 - chopDepth, P.amFloor * (1 - 0.45 * dmg.damage));
    this.amGain.gain.setTargetAtTime(chopFloor, now, 0.05);
    this.amDepth.gain.setTargetAtTime(chopDepth, now, 0.05);

    const eHz = rotHz * polePairs * dopplerFactor;
    this.whineOsc.frequency.setTargetAtTime(Math.min(eHz, this.ctx.sampleRate / 2 - 100), now, 0.02);
    this.whineHP.frequency.setTargetAtTime(P.whineHz, now, 0.05);
    const whineLevel = P.whine * (0.04 + 0.10 * norm + 0.14 * effort);
    this.whineGain.gain.setTargetAtTime(whineLevel, now, 0.04);

    // Low-mid propwash / air-displacement body (80-500 Hz): strongest during
    // mid-RPM ramps, load transients, and vertical propwash descents.
    const pw = clamp(Number.isFinite(propwash) ? propwash : 0, 0, 1);
    const washCutoff = Math.min(460, 185 + 225 * norm + 80 * pw);
    this.washLP.frequency.setTargetAtTime(washCutoff, now, 0.04);
    const washDrive = P.noise * size * (0.24 + 0.85 * (1 - norm) ** 2 + 0.50 * effort + 0.95 * pw);
    this.washGain.gain.setTargetAtTime(washDrive, now, 0.04);

    // Damaged-prop 1P asymmetric blade buzz / rattle
    const nyquist = this.ctx.sampleRate / 2;
    this.dmgOsc.frequency.setTargetAtTime(Math.max(15, Math.min(shaftHz, nyquist - 100)), now, 0.015);
    const dmgCenter = clamp(shaftHz * (2.2 + 1.4 * norm), 180, nyquist - 200);
    this.dmgBP.frequency.setTargetAtTime(dmgCenter, now, 0.02);
    this.dmgGain.gain.setTargetAtTime(dmg.buzzGain * (0.55 + 0.45 * P.tonal), now, 0.03);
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
  if (preview) return;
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

// The lab owns a separate monitor and draft. A/B and presets never write
// through until Apply, and auditioning cannot mute a flight in another tab.
export function beginMotorPreview() {
  preview = true;
  userMuted = false;
  return { ...P };
}

function saveMix() {
  try {
    localStorage.setItem(STORAGE_KEY, JSON.stringify({ ...P, tuned: true }));
    previous = { ...P };
    return true;
  } catch { return false; }
}

export function applyMotorPreview() {
  return preview && saveMix();
}

// Follow another tab without reflecting the same change back to storage.
// A lab draft retains edits and accepts incoming changes to untouched fields.
export function followMotorMix(onChange) {
  window.addEventListener('storage', e => {
    if (e.key !== STORAGE_KEY) return;
    const next = savedMix();
    clearTimeout(persistTimer);
    for (const p of AUDIO_PARAMS) {
      if (preview && P[p.id] !== previous[p.id]) continue;
      P[p.id] = next[p.id];
      applyGraphParam(p.id);
    }
    previous = next;
    onChange?.(next);
  });
}

function schedulePersist() {
  if (preview) return;
  clearTimeout(persistTimer);
  persistTimer = setTimeout(saveMix, 300);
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

// Reuse the unlocked flight bus. Never start or resume audio just for a cue.
export function playRaceTone() {
  if (!ctx || ctx.state !== 'running' || !enabled || paused || masterMuted) return;
  const beep = ctx.createOscillator();
  const level = ctx.createGain();
  const t = ctx.currentTime;
  beep.frequency.value = 880;
  level.gain.setValueAtTime(0, t);
  level.gain.linearRampToValueAtTime(0.08, t + 0.008);
  level.gain.exponentialRampToValueAtTime(0.0001, t + 0.32);
  beep.connect(level);
  level.connect(ctx.destination);
  beep.onended = () => { beep.disconnect(); level.disconnect(); };
  beep.start(t);
  beep.stop(t + 0.33);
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
setRuntime('fpvMotorAudio', {
  descriptor: MOTOR_PLUGIN_DESCRIPTOR,
  getState: getMotorAudioState,
  toggle: toggleMotorAudio,
  setParam: setAudioParam,
  getParams: getAudioParamValues,
  reset: resetAudioParams,
});

export function updateMotorAudio(state, config, dopplerFactor = 1.0) {
  if (!enabled || !ctx || ctx.state !== 'running' || !state || !config) return;
  const rawMaxRpm = Math.max(state.battery_voltage, 0.1) * config.motors[0].kv;
  const maxRpm = Number.isFinite(rawMaxRpm) && rawMaxRpm > 0 ? rawMaxRpm : 1;
  const blades = config.props.blade_count;
  const size = clamp(((config.props.diameter_m ?? 0.127) - 0.04) / 0.087, 0, 1);
  const polePairs = config.props.diameter_m < 0.06 ? 6 : 7;
  // Estimate propwash rumble intensity from vertical descent when present.
  let propwash = typeof state.propwash === 'number' ? state.propwash : 0;
  if (!propwash && state.linear_velocity) {
    const vz = state.linear_velocity.z ?? 0;
    const vh = Math.hypot(state.linear_velocity.x ?? 0, state.linear_velocity.y ?? 0);
    if (vz < -3.0 && vh < 1.5 * Math.abs(vz)) {
      propwash = clamp((-vz - 3.0) / 5.0, 0, 1);
    }
  }
  const propDamage = Array.isArray(state.prop_damage) ? state.prop_damage : null;
  for (let i = 0; i < voices.length; i++) {
    const m = state.motors[i];
    const d = propDamage ? (propDamage[i] ?? 0) : 0;
    if (m) voices[i].update(m.current_rpm, m.target_rpm, maxRpm, blades, polePairs, size, dopplerFactor, propwash, d);
  }
}
