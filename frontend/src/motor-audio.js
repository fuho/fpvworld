// Per-motor procedural drone audio for the active drone, adapted from
// cowork/fpv_aeroacoustics_synth.html. Each motor is a voice: a harmonic
// stack at the blade-passing frequency, bandpass turbulence noise AM-chopped
// at the same rate, and an electrical whine at eRPM whose level swells with
// ESC effort (requested vs actual RPM). Rust only feeds telemetry; the max
// RPM reference is pack voltage * kv, so battery sag audibly drops the pitch.

const MODIFIERS = { jitter: 0.5, chop: 0.75, whine: 0.45, drive: 0.3, comb: 0.4 };
// Slight per-motor desync so the four voices beat against each other.
const OFFSETS = [1.0, 0.985, 1.012, 0.997];
const MASTER_VOLUME = 0.4;

let ctx = null;
let voices = [];
let enabled = false;

function makeDistortionCurve(amount) {
  if (amount <= 0) return new Float32Array([0, 0]);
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
    this.tonalGain = audioCtx.createGain();
    this.tonalGain.gain.value = 0.5;
    for (let i = 1; i <= 5; i++) {
      const o = audioCtx.createOscillator();
      const g = audioCtx.createGain();
      g.gain.value = 1 / Math.pow(i, 1.8);
      o.connect(g).connect(this.tonalGain);
      this.osc.push(o);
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
    this.amBase = audioCtx.createGain();   // static floor (unchopped)
    this.amDepth = audioCtx.createGain();  // modulation depth
    this.amOsc = audioCtx.createOscillator();
    this.noiseLevel = audioCtx.createGain();
    this.noiseLevel.gain.value = 0.6;
    this.noise.connect(this.bp).connect(this.amGain).connect(this.noiseLevel).connect(this.voiceGain);
    this.amBase.connect(this.amGain.gain);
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
    this.whineHP.frequency.value = 800;
    this.whineOsc.connect(this.whineHP).connect(this.whineGain).connect(this.voiceGain);
    this.whineOsc.start();
  }

  connect(dest) {
    this.voiceGain.connect(dest);
  }

  update(rpm, reqRpm, maxRpm, blades, polePairs) {
    const now = this.ctx.currentTime;
    const norm = Math.max(0, Math.min(1, rpm / Math.max(maxRpm, 1)));
    if (rpm < 200) {
      this.voiceGain.gain.setTargetAtTime(0, now, 0.06);
      return;
    }
    this.voiceGain.gain.setTargetAtTime(0.25, now, 0.05);

    const jit = (Math.sin(now * 15 * this.offset) + Math.cos(now * 23.3)) * 0.015 * MODIFIERS.jitter;
    const effRpm = Math.max(0, rpm * (1 + jit));
    const rotHz = effRpm / 60;
    const bpf = rotHz * blades;

    this.osc.forEach((o, i) => {
      const f = bpf * (i + 1);
      if (f > 0 && f < this.ctx.sampleRate / 2) o.frequency.setTargetAtTime(f, now, 0.015);
    });

    this.bp.frequency.setTargetAtTime(Math.max(200, Math.min(bpf * 2.5, this.ctx.sampleRate / 2 - 100)), now, 0.015);
    this.bp.Q.setTargetAtTime(0.5 + norm, now, 0.015);

    this.amOsc.frequency.setTargetAtTime(Math.max(1, Math.min(bpf, this.ctx.sampleRate / 2 - 100)), now, 0.015);
    this.amBase.gain.setTargetAtTime(1 - MODIFIERS.chop, now, 0.05);
    this.amDepth.gain.setTargetAtTime(MODIFIERS.chop, now, 0.05);

    const eHz = rotHz * polePairs;
    this.whineOsc.frequency.setTargetAtTime(Math.min(eHz, this.ctx.sampleRate / 2 - 100), now, 0.02);
    // Effort: how hard the ESC pushes beyond the current RPM (12.5% of max
    // RPM = full effort, same proportion as the original synth).
    const effort = Math.max(0, Math.min(1, (reqRpm - rpm) / (0.125 * Math.max(maxRpm, 1))));
    const whineLevel = MODIFIERS.whine * (0.05 + 0.12 * norm + 0.18 * effort);
    this.whineGain.gain.setTargetAtTime(whineLevel, now, 0.04);
  }
}

function build() {
  ctx = new (window.AudioContext || window.webkitAudioContext)();
  const masterGain = ctx.createGain();
  masterGain.gain.value = MASTER_VOLUME;
  const waveShaper = ctx.createWaveShaper();
  waveShaper.curve = makeDistortionCurve(MODIFIERS.drive);
  waveShaper.oversample = '4x';
  const dryGain = ctx.createGain();
  dryGain.gain.value = 1 - MODIFIERS.comb * 0.5;
  const delayMixGain = ctx.createGain();
  delayMixGain.gain.value = MODIFIERS.comb * 0.8;
  const delayNode = ctx.createDelay();
  delayNode.delayTime.value = 0.002; // frame/ground reflections
  const limiter = ctx.createDynamicsCompressor();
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
  limiter.connect(ctx.destination);

  voices = OFFSETS.map((off) => {
    const v = new MotorVoice(ctx, off);
    v.connect(masterGain);
    return v;
  });

  // Don't drone on with stale frequencies while the tab is hidden.
  document.addEventListener('visibilitychange', () => {
    if (!ctx) return;
    if (document.hidden) ctx.suspend();
    else if (enabled) ctx.resume();
  });
}

/// Start the engine sound (needs a user gesture somewhere in the session).
export function enableMotorAudio() {
  if (!ctx) build();
  enabled = true;
  if (ctx.state === 'suspended') ctx.resume();
}

export function toggleMotorAudio() {
  if (enabled) {
    enabled = false;
    if (ctx) ctx.suspend();
  } else {
    enableMotorAudio();
  }
  return enabled;
}

export function isMotorAudioEnabled() {
  return enabled;
}

/// Debug snapshot: context state plus each voice's fundamental (Hz).
/// Also exposed as window.fpvMotorAudio for console poking.
export function getMotorAudioState() {
  return {
    enabled,
    contextState: ctx ? ctx.state : 'none',
    voiceHz: voices.map((v) => v.osc[0].frequency.value),
    voiceGain: voices.map((v) => v.voiceGain.gain.value),
  };
}

window.fpvMotorAudio = { getState: getMotorAudioState, toggle: toggleMotorAudio };

export function updateMotorAudio(state, config) {
  if (!enabled || !ctx || ctx.state !== 'running' || !state || !config) return;
  // Achievable RPM right now: terminal voltage * kv. Sag lowers the ceiling,
  // which both the loudness norm and the ESC effort term feel.
  const maxRpm = Math.max(state.battery_voltage, 0.1) * config.motors[0].kv;
  const blades = config.props.blade_count;
  // Pole pairs aren't in the config; tiny whoop motors are typically 9N12P
  // (6 pairs), bigger quads 12N14P (7 pairs).
  const polePairs = config.props.diameter_m < 0.06 ? 6 : 7;
  for (let i = 0; i < voices.length; i++) {
    const m = state.motors[i];
    if (m) voices[i].update(m.current_rpm, m.target_rpm, maxRpm, blades, polePairs);
  }
}
