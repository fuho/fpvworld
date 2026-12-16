/**
 * truck-audio.js — Physical-modeling WebAudio engine synth calibrated from
 * real-world idle + rev-up WAV recordings (`TRUCK_ENGINE_PROFILES`).
 *
 * Layered mechanical & acoustic model (all glued through a shared master compressor):
 *  1. Phase-locked 16-harmonic `PeriodicWave` dual-pipe exhaust bank (`ford_f350_70s`,
 *     `nissan_hardbody_88`, `gmc_sierra_gmt800`) + measured muffler formants + cam lope.
 *  2. Sample-accurate procedural mechanical valvetrain / lifter / injector impulse-train
 *     buffer tracked 1:1 to engine RPM via `playbackRate` — unmistakable rhythmic valve
 *     ticking at idle with natural per-cylinder lash variation.
 *  3. Physics-integrated compression-modulated starter motor + solenoid clack +
 *     multi-stroke cranking lug + ignition catch & RPM flare into idle.
 *  4. Physics-integrated decelerating crankshaft coast-down shutdown with widening
 *     compression pulses, final TDC rock-back shudder, and fan/belt tail (plus wet
 *     hydro-lock sputter when flooded underwater).
 *  5. Load-gated intake induction roar + grounded tire/gravel/water-wading bed.
 */

import { TRUCK_ENGINE_PROFILES } from './truck-engine-profiles.js';

// Per-truck mechanical valvetrain, starter crank, and shutdown character.
const MECHANICAL_VOICING = Object.freeze({
  ford_f350_70s: {
    // 1978 460 Big-Block V8: pushrod solid/hydraulic lifters, heavy slow high-compression crank
    valveLevelIdle: 0.30,
    valveSeatHz: 860,
    valveRockerHz: 2050,
    valveClickHz: 4100,
    valveLashJitter: 0.32,
    crankDurationS: 1.18,
    crankStartRpm: 165,
    crankEndRpm: 215,
    starterToneHz: 112,
    starterGearHz: 285,
    flareMult: 1.72,
    shutdownDurationS: 0.92,
    shutdownPulses: 5,
  },
  nissan_hardbody_88: {
    // 1988 2.4L KA24/Z24 I4: crisp OHC valvetrain + injector tap, brisk lighter 4-cyl crank
    valveLevelIdle: 0.27,
    valveSeatHz: 1020,
    valveRockerHz: 2480,
    valveClickHz: 4750,
    valveLashJitter: 0.22,
    crankDurationS: 0.88,
    crankStartRpm: 210,
    crankEndRpm: 270,
    starterToneHz: 152,
    starterGearHz: 365,
    flareMult: 1.58,
    shutdownDurationS: 0.74,
    shutdownPulses: 4,
  },
  gmc_sierra_gmt800: {
    // 2003 5.3L Vortec LS V8: hydraulic roller lifters + crisp EFI injectors, gear-reduction starter
    valveLevelIdle: 0.25,
    valveSeatHz: 940,
    valveRockerHz: 2280,
    valveClickHz: 4550,
    valveLashJitter: 0.25,
    crankDurationS: 0.96,
    crankStartRpm: 195,
    crankEndRpm: 250,
    starterToneHz: 136,
    starterGearHz: 340,
    flareMult: 1.65,
    shutdownDurationS: 0.84,
    shutdownPulses: 5,
  },
});

let ctx = null;
let masterGain = null;
let engineBusGain = null;
let oscA = null;
let oscB = null;
let lopeOsc = null;
let lopeDepthGain = null;
let lopeCarrierGain = null;
let shaper = null;
let exhaustLp = null;
let formant1 = null;
let formant2 = null;

// Mechanical valvetrain loop node + cabinet filter
let valveSrc = null;
let valveHp = null;
let valveLp = null;
let valveOutGain = null;

let intakeBp = null;
let intakeGain = null;
let tireBp = null;
let tireGain = null;

// Cab rain-on-roof patter + glass droplets + muffled cab wind gusts
let rainRoofBp = null;
let rainRoofGain = null;
let rainDropHp = null;
let rainDropGain = null;
let cabWindLp = null;
let cabWindGain = null;
let cabGustPhase = 0;

// Cached procedural buffers per AudioContext
const valveBufCache = new Map();
const starterBufCache = new Map();
const shutdownBufCache = new Map();

let currentPresetId = null;
let masterMuted = false;
let paused = false;
let activeAudio = false;
let prevEngineRunning = false;
let prevEngineCranking = false;
let prevFlooded = false;

// Audio-clock state for starter crank ducking, startup catch flare, and shutdown tail
let crankEndsAt = -1;
let flareEndsAt = -1;
let shutdownTailUntil = -1;

function getProfile(presetId) {
  return TRUCK_ENGINE_PROFILES[presetId] || TRUCK_ENGINE_PROFILES.gmc_sierra_gmt800;
}

function getMechVoicing(presetId) {
  return MECHANICAL_VOICING[presetId] || MECHANICAL_VOICING.gmc_sierra_gmt800;
}

function makeSeededRand(seed) {
  let s = seed >>> 0;
  return () => {
    s = (s * 1664525 + 1013904223) >>> 0;
    return s / 0xffffffff;
  };
}

function makeNoiseBuffer(audioCtx, seconds = 2.5) {
  const len = Math.floor(audioCtx.sampleRate * seconds);
  const buf = audioCtx.createBuffer(1, len, audioCtx.sampleRate);
  const ch = buf.getChannelData(0);
  for (let i = 0; i < len; i++) ch[i] = Math.random() * 2 - 1;
  return buf;
}

function makeDriveCurve(amount = 2.0) {
  const n = 256;
  const curve = new Float32Array(n);
  for (let i = 0; i < n; i++) {
    const x = (i / (n - 1)) * 2 - 1;
    curve[i] = Math.tanh(x * amount);
  }
  return curve;
}

function buildPeriodicWave(audioCtx, harmonics) {
  const real = new Float32Array(harmonics.length + 1);
  const imag = new Float32Array(harmonics.length + 1);
  for (let i = 0; i < harmonics.length; i++) {
    const phase = i * 0.42;
    const amp = harmonics[i] || 0;
    real[i + 1] = amp * Math.sin(phase) * 0.35;
    imag[i + 1] = amp * Math.cos(phase);
  }
  return audioCtx.createPeriodicWave(real, imag, { disableNormalization: false });
}

/**
 * Procedurally synthesize a seamless multi-cycle mechanical valvetrain / lifter /
 * injector impulse buffer at the engine's exact idle RPM.
 * Looping with `playbackRate = rpm / idleRpm` locks valve cadence sample-accurately
 * to crankshaft speed with authentic per-cylinder mechanical lash character.
 */
export function buildValvetrainSamples(sampleRate, prof, mech) {
  const cycles = 12; // 12 full 4-stroke cycles (~2.0-2.4 s) for organic non-repetitive loop
  const cycleDurS = 120.0 / prof.idleRpm; // 2 crank revolutions per 4-stroke cycle
  const totalDurS = cycles * cycleDurS;
  const len = Math.max(1024, Math.round(totalDurS * sampleRate));
  const out = new Float32Array(len);

  const cyls = prof.cylinders || 8;
  const rng = makeSeededRand(cyls * 9973 + Math.round(mech.valveRockerHz));

  // Fixed per-cylinder mechanical lash variation (real engines have slightly louder/softer rockers)
  const cylAmp = [];
  const cylPitch = [];
  for (let c = 0; c < cyls; c++) {
    const extra = c === 1 || c === Math.floor(cyls * 0.65) ? 1.28 : 1.0;
    cylAmp.push((0.72 + rng() * 0.56 * (1 + mech.valveLashJitter)) * extra);
    cylPitch.push(0.92 + rng() * 0.16);
  }

  const impactLen = Math.floor(0.011 * sampleRate); // 11 ms damped metallic ring per valve event

  for (let cyc = 0; cyc < cycles; cyc++) {
    for (let c = 0; c < cyls; c++) {
      // Intake + exhaust valve closing pair slightly staggered (~18% of cylinder slot)
      const slotS = (cyc + c / cyls) * cycleDurS;
      const events = [
        { offsetS: 0.0, scale: 1.0, pitch: 1.0 },
        { offsetS: (cycleDurS / cyls) * 0.34, scale: 0.58, pitch: 1.14 },
      ];
      for (const ev of events) {
        const jitterS = (rng() - 0.5) * 0.00045;
        const startIdx = Math.floor(((slotS + ev.offsetS + jitterS + totalDurS) % totalDurS) * sampleRate);
        const amp = cylAmp[c] * ev.scale * (0.9 + rng() * 0.2);
        const pScale = cylPitch[c] * ev.pitch;

        const wSeat = 2 * Math.PI * mech.valveSeatHz * pScale;
        const wRock = 2 * Math.PI * mech.valveRockerHz * pScale;
        const wClick = 2 * Math.PI * mech.valveClickHz * pScale;

        for (let k = 0; k < impactLen; k++) {
          const t = k / sampleRate;
          const envSeat = Math.exp(-t / 0.0032);
          const envRock = Math.exp(-t / 0.0019);
          const envClick = Math.exp(-t / 0.00075);
          // Soft 0.25 ms attack prevents digital aliasing while preserving metallic snap
          const attack = t < 0.00025 ? t / 0.00025 : 1.0;
          const microNoise = (rng() * 2 - 1) * Math.exp(-t / 0.0009) * 0.24;
          const s = attack * amp * (
            0.34 * envSeat * Math.sin(wSeat * t)
            + 0.48 * envRock * Math.sin(wRock * t)
            + 0.32 * envClick * Math.sin(wClick * t)
            + microNoise
          );
          const idx = (startIdx + k) % len;
          out[idx] += s;
        }
      }
    }
  }

  // Normalize gently so peak stays well-behaved (~0.75)
  let peak = 0;
  for (let i = 0; i < len; i++) peak = Math.max(peak, Math.abs(out[i]));
  if (peak > 1e-4) {
    const g = 0.78 / peak;
    for (let i = 0; i < len; i++) out[i] *= g;
  }
  return out;
}

/**
 * Physics-integrated starter motor + solenoid engage + compression-lugging crank +
 * ignition catch & starter pinion spin-down buffer.
 */
export function buildStarterSamples(sampleRate, prof, mech) {
  const crankDur = mech.crankDurationS;
  const tailDur = 0.42; // first firing catch bark + pinion disengage zing
  const totalDur = crankDur + tailDur;
  const len = Math.floor(totalDur * sampleRate);
  const out = new Float32Array(len);

  const rng = makeSeededRand(Math.round(mech.starterToneHz * 131 + prof.cylinders * 37));
  const pulsesPerRev = prof.pulsesPerRev || 4;

  let crankTheta = 0.0; // radians of crankshaft rotation
  let motorPhase = 0.0;
  let gearPhase = 0.0;
  let noiseLp1 = 0.0;
  let noiseLp2 = 0.0;
  let lpOut = 0.0;

  for (let i = 0; i < len; i++) {
    const t = i / sampleRate;
    const rawNoise = rng() * 2 - 1;
    // Two warm filtered noise states (low compression chuff + mid brushed gear)
    noiseLp1 += (rawNoise - noiseLp1) * 0.045;
    noiseLp2 += (rawNoise - noiseLp2) * 0.18;

    let sample = 0.0;

    // 1) Heavy mechanical solenoid clack + bendix engagement (0.00 -> 0.055 s)
    if (t < 0.06) {
      const clack = Math.exp(-t / 0.009) * Math.sin(2 * Math.PI * 168 * t) * 0.72
        + Math.exp(-t / 0.0032) * Math.sin(2 * Math.PI * 1450 * t) * 0.34
        + Math.exp(-t / 0.004) * noiseLp2 * 0.45;
      sample += clack * 0.9;
    }

    // 2) Compression-modulated cranking phase (0.03 -> crankDur)
    if (t >= 0.03 && t < crankDur + 0.16) {
      const u = Math.max(0, Math.min(1, (t - 0.03) / Math.max(0.1, crankDur - 0.03)));
      // Base crank speed ramps slightly as oil pressure & momentum build
      const baseRpm = mech.crankStartRpm + (mech.crankEndRpm - mech.crankStartRpm) * u;
      // Compression torque resists the starter right before each cylinder TDC!
      const compPhase = crankTheta * pulsesPerRev;
      const compLoad = 0.5 + 0.5 * Math.cos(compPhase); // 1.0 at peak compression resistance
      // Starter lugs down ~26% in speed/pitch at every compression peak!
      const lugFactor = 1.0 - 0.27 * compLoad;
      const instRpm = baseRpm * lugFactor;
      const omega = (instRpm / 60.0) * 2 * Math.PI;
      crankTheta += omega / sampleRate;

      // Starter DC armature + planetary gear frequencies track instantaneous lugged speed
      const motorHz = mech.starterToneHz * (instRpm / mech.crankStartRpm);
      const gearHz = mech.starterGearHz * (instRpm / mech.crankStartRpm);
      motorPhase += (2 * Math.PI * motorHz) / sampleRate;
      gearPhase += (2 * Math.PI * gearHz) / sampleRate;

      // Smooth fade in after solenoid clack, fade out as starter pinion disengages on catch
      const envIn = Math.min(1, (t - 0.03) / 0.04);
      const envOut = t > crankDur ? Math.exp(-(t - crankDur) / 0.045) : 1.0;
      const env = envIn * envOut;

      // Current surges during compression peak -> thicker grunt on every "chug"!
      const gruntAmp = 0.52 + 0.62 * compLoad;
      // Warm non-whiny starter body (fundamental + 2nd + mild 3rd, heavily rounded)
      const motorBody = (
        0.58 * Math.sin(motorPhase)
        + 0.30 * Math.sin(motorPhase * 2.0 + 0.4)
        + 0.14 * Math.sin(motorPhase * 3.0)
      ) * gruntAmp;

      // Ring-gear pinion mesh (warm mid-low rumble, not piercing!)
      const gearMesh = (
        0.22 * Math.sin(gearPhase)
        + 0.10 * Math.sin(gearPhase * 1.5 + 0.8)
        + 0.18 * noiseLp2
      ) * (0.45 + 0.55 * compLoad);

      // Deep physical cylinder compression thump & intake air chuff on every stroke
      const compPeak = Math.pow(Math.max(0, Math.cos(compPhase - 0.35)), 4.0);
      const chugThump = compPeak * (0.72 * Math.sin(motorPhase * 0.52) + 1.15 * noiseLp1);

      sample += env * (motorBody * 0.38 + gearMesh * 0.24 + chugThump * 0.62);
    }

    // 3) First cylinder catch cough + ignition bark (starts ~0.10 s before crankDur)
    if (t >= crankDur - 0.10) {
      const tc = t - (crankDur - 0.10);
      // Warm roaring catch pulse transitioning into the live PeriodicWave engine flare
      const catchEnv = Math.min(1, tc / 0.055) * Math.exp(-Math.max(0, tc - 0.08) / 0.16);
      const catchHz = (prof.idleRpm * mech.flareMult / 60.0) * pulsesPerRev * (0.55 + 0.45 * Math.min(1, tc / 0.16));
      const bark = (
        0.55 * Math.sin(2 * Math.PI * catchHz * 0.5 * tc)
        + 0.40 * Math.sin(2 * Math.PI * catchHz * tc)
        + 0.25 * Math.sin(2 * Math.PI * catchHz * 1.5 * tc)
        + 0.30 * noiseLp1
      );
      sample += catchEnv * Math.tanh(bark * 1.8) * 0.46;

      // Brief mechanical bendix pinion retract zing right after catch
      if (t >= crankDur && t < crankDur + 0.18) {
        const tz = t - crankDur;
        const zingHz = mech.starterGearHz * (1.25 - 0.55 * (tz / 0.18));
        sample += Math.exp(-tz / 0.045) * Math.sin(2 * Math.PI * zingHz * tz) * 0.07;
      }
    }

    // Gentle warm lowpass (~1.5 kHz) so starter sounds mechanical & under-hood, never papery/whiny
    lpOut += (sample - lpOut) * 0.24;
    out[i] = Math.tanh(lpOut * 1.35) * 0.85;
  }

  return out;
}

/**
 * Physics-integrated engine shutdown coast-down: fuel/spark cuts immediately,
 * heavy rotating assembly decelerates through widening compression-stroke chugs,
 * hits a final TDC rock-back shudder, and settles with cooling-fan/belt whisper.
 */
export function buildShutdownSamples(sampleRate, prof, mech, flooded = false) {
  const dur = flooded ? mech.shutdownDurationS + 0.35 : mech.shutdownDurationS;
  const len = Math.floor(dur * sampleRate);
  const out = new Float32Array(len);

  const rng = makeSeededRand(Math.round(prof.idleRpm * 17 + (flooded ? 999 : 11)));
  const pulsesPerRev = prof.pulsesPerRev || 4;
  let rpm = prof.idleRpm * 0.92;
  let crankTheta = 0.0;
  let noiseLp1 = 0.0;
  let noiseLp2 = 0.0;
  let lpOut = 0.0;

  // Compression deceleration rate calibrated so engine coasts to 0 right around ~78% of buffer
  const stopT = dur * 0.78;
  const decelK = rpm / Math.max(0.2, stopT);
  let stoppedAt = -1;

  for (let i = 0; i < len; i++) {
    const t = i / sampleRate;
    const rawNoise = rng() * 2 - 1;
    noiseLp1 += (rawNoise - noiseLp1) * 0.04;
    noiseLp2 += (rawNoise - noiseLp2) * 0.16;

    let sample = 0.0;

    if (rpm > 18.0) {
      // Compression torque pulses brake the spinning crank unevenly!
      const compPhase = crankTheta * pulsesPerRev;
      const compPeak = 0.5 + 0.5 * Math.cos(compPhase);
      // Instantaneous compression drag slows RPM harder on each TDC peak
      const drag = decelK * (0.68 + 0.88 * compPeak);
      rpm = Math.max(0, rpm - drag / sampleRate);
      const omega = (rpm / 60.0) * 2 * Math.PI;
      crankTheta += omega / sampleRate;

      const rpmFrac = rpm / Math.max(100, prof.idleRpm);
      // Distinct deepening compression-stroke chug as crank slows down!
      const strokeShape = Math.pow(Math.max(0, Math.cos(compPhase)), 3.0);
      const chugFreq = 26 + 52 * rpmFrac;
      const chug = strokeShape * (
        0.75 * Math.sin(crankTheta * pulsesPerRev * 0.5 + 0.4)
        + 0.45 * Math.sin(2 * Math.PI * chugFreq * t)
        + 0.95 * noiseLp1
      );

      // Fading mechanical valve & belt/fan coast-down whisper
      const mechCoast = (0.12 * noiseLp2 + 0.08 * Math.sin(crankTheta * 6.0)) * rpmFrac;

      // Flooded hydro-lock adds wet sputtering coughs before stopping abruptly
      const wetCough = flooded
        ? Math.pow(Math.max(0, Math.sin(compPhase * 0.5)), 6.0) * (0.45 * noiseLp2 + 0.35 * Math.sin(2 * Math.PI * 115 * t))
        : 0.0;

      sample += chug * (0.55 + 0.35 * rpmFrac) + mechCoast + wetCough;
    } else {
      if (stoppedAt < 0) stoppedAt = t;
      const ts = t - stoppedAt;
      // Final TDC compression bounce / engine-mount rock-back shudder!
      const bounceFreq = flooded ? 32 : 24;
      const shudder = Math.exp(-ts / 0.075) * Math.sin(2 * Math.PI * bounceFreq * ts) * (flooded ? 0.72 : 0.48);
      // Hydro-lock metallic clunk if flooded, else soft mechanical rest + tiny cooling-fan tail
      const clunk = flooded
        ? Math.exp(-ts / 0.018) * Math.sin(2 * Math.PI * 145 * ts) * 0.55
        : Math.exp(-ts / 0.14) * noiseLp2 * 0.07;
      sample += shudder + clunk;
    }

    lpOut += (sample - lpOut) * 0.19;
    out[i] = Math.tanh(lpOut * 1.45) * 0.85;
  }

  return out;
}

function getOrBuildBuffer(cache, key, sampleRate, buildSamplesFn) {
  let buf = cache.get(key);
  if (buf && buf.sampleRate === sampleRate) return buf;
  const samples = buildSamplesFn();
  buf = ctx.createBuffer(1, samples.length, sampleRate);
  buf.getChannelData(0).set(samples);
  cache.set(key, buf);
  return buf;
}

function attachValvetrainLoop(presetId) {
  if (!ctx || !valveHp) return;
  const prof = getProfile(presetId);
  const mech = getMechVoicing(presetId);
  const buf = getOrBuildBuffer(
    valveBufCache,
    prof.id,
    ctx.sampleRate,
    () => buildValvetrainSamples(ctx.sampleRate, prof, mech),
  );

  if (valveSrc) {
    try { valveSrc.stop(); } catch { /* ignore */ }
    try { valveSrc.disconnect(); } catch { /* ignore */ }
  }
  valveSrc = ctx.createBufferSource();
  valveSrc.buffer = buf;
  valveSrc.loop = true;
  valveSrc.playbackRate.value = 1.0;
  valveSrc.connect(valveHp);
  valveSrc.start();
}

function applyProfileToGraph(presetId) {
  if (!ctx || !oscA || !oscB) return;
  const prof = getProfile(presetId);
  currentPresetId = prof.id;

  const wave = buildPeriodicWave(ctx, prof.harmonics);
  oscA.setPeriodicWave(wave);
  oscB.setPeriodicWave(wave);

  shaper.curve = makeDriveCurve(prof.drive || 2.0);
  formant1.frequency.setTargetAtTime(prof.formant1Hz, ctx.currentTime, 0.05);
  formant2.frequency.setTargetAtTime(prof.formant2Hz, ctx.currentTime, 0.05);
  intakeBp.frequency.setTargetAtTime(prof.intakeHz, ctx.currentTime, 0.05);

  attachValvetrainLoop(prof.id);
}

function ensureContext(presetId) {
  if (ctx) {
    if (presetId && presetId !== currentPresetId) applyProfileToGraph(presetId);
    return true;
  }
  if (typeof window === 'undefined') return false;
  const AudioCtx = window.AudioContext || window.webkitAudioContext;
  if (!AudioCtx) return false;
  try {
    ctx = new AudioCtx();
  } catch {
    return false;
  }

  valveBufCache.clear();
  starterBufCache.clear();
  shutdownBufCache.clear();

  const prof = getProfile(presetId);
  currentPresetId = prof.id;

  const comp = ctx.createDynamicsCompressor();
  comp.threshold.value = -14;
  comp.knee.value = 18;
  comp.ratio.value = 3.5;
  comp.attack.value = 0.008;
  comp.release.value = 0.12;

  masterGain = ctx.createGain();
  masterGain.gain.value = 0.0;
  masterGain.connect(comp);
  comp.connect(ctx.destination);

  const noiseBuf = makeNoiseBuffer(ctx, 2.5);

  // --- 1) Phase-coherent harmonic exhaust bank ---
  oscA = ctx.createOscillator();
  oscB = ctx.createOscillator();
  const oscBGain = ctx.createGain();
  oscBGain.gain.value = 0.42;

  lopeCarrierGain = ctx.createGain();
  lopeCarrierGain.gain.value = 0.82;

  lopeOsc = ctx.createOscillator();
  lopeOsc.type = 'sine';
  lopeOsc.frequency.value = 11;

  lopeDepthGain = ctx.createGain();
  lopeDepthGain.gain.value = 0.18;
  lopeOsc.connect(lopeDepthGain);
  lopeDepthGain.connect(lopeCarrierGain.gain);

  shaper = ctx.createWaveShaper();
  shaper.curve = makeDriveCurve(prof.drive);

  exhaustLp = ctx.createBiquadFilter();
  exhaustLp.type = 'lowpass';
  exhaustLp.frequency.value = prof.lpIdleHz;
  exhaustLp.Q.value = 1.1;

  formant1 = ctx.createBiquadFilter();
  formant1.type = 'peaking';
  formant1.frequency.value = prof.formant1Hz;
  formant1.Q.value = 1.6;
  formant1.gain.value = 5.5;

  formant2 = ctx.createBiquadFilter();
  formant2.type = 'peaking';
  formant2.frequency.value = prof.formant2Hz;
  formant2.Q.value = 1.8;
  formant2.gain.value = 3.0;

  engineBusGain = ctx.createGain();
  engineBusGain.gain.value = 0.0;

  oscA.connect(lopeCarrierGain);
  oscB.connect(oscBGain);
  oscBGain.connect(lopeCarrierGain);
  lopeCarrierGain.connect(shaper);
  shaper.connect(exhaustLp);
  exhaustLp.connect(formant1);
  formant1.connect(formant2);
  formant2.connect(engineBusGain);
  engineBusGain.connect(masterGain);

  // --- 2) Sample-accurate mechanical valvetrain / lifter / injector loop ---
  valveHp = ctx.createBiquadFilter();
  valveHp.type = 'highpass';
  valveHp.frequency.value = 540;
  valveHp.Q.value = 0.7;

  valveLp = ctx.createBiquadFilter();
  valveLp.type = 'lowpass';
  valveLp.frequency.value = 5200;
  valveLp.Q.value = 0.85;

  valveOutGain = ctx.createGain();
  valveOutGain.gain.value = 0.0;

  valveHp.connect(valveLp);
  valveLp.connect(valveOutGain);
  valveOutGain.connect(masterGain);

  // --- 3) Load-gated throttle-body intake roar ---
  const intakeNoise = ctx.createBufferSource();
  intakeNoise.buffer = noiseBuf;
  intakeNoise.loop = true;

  intakeBp = ctx.createBiquadFilter();
  intakeBp.type = 'bandpass';
  intakeBp.frequency.value = prof.intakeHz;
  intakeBp.Q.value = 1.2;

  intakeGain = ctx.createGain();
  intakeGain.gain.value = 0.0;

  intakeNoise.connect(intakeBp);
  intakeBp.connect(intakeGain);
  intakeGain.connect(masterGain);

  // --- 4) Grounded tire / gravel / wading bed ---
  const tireNoise = ctx.createBufferSource();
  tireNoise.buffer = noiseBuf;
  tireNoise.loop = true;

  tireBp = ctx.createBiquadFilter();
  tireBp.type = 'bandpass';
  tireBp.frequency.value = 280;
  tireBp.Q.value = 0.85;

  tireGain = ctx.createGain();
  tireGain.gain.value = 0.0;

  tireNoise.connect(tireBp);
  tireBp.connect(tireGain);
  tireGain.connect(masterGain);

  // --- 5) Rain-on-cab-roof drum + glass droplet patter + muffled cab wind ---
  const rainNoise = ctx.createBufferSource();
  rainNoise.buffer = noiseBuf;
  rainNoise.loop = true;

  rainRoofBp = ctx.createBiquadFilter();
  rainRoofBp.type = 'bandpass';
  rainRoofBp.frequency.value = 540;
  rainRoofBp.Q.value = 0.7;

  rainRoofGain = ctx.createGain();
  rainRoofGain.gain.value = 0.0;

  rainDropHp = ctx.createBiquadFilter();
  rainDropHp.type = 'bandpass';
  rainDropHp.frequency.value = 2200;
  rainDropHp.Q.value = 1.1;

  rainDropGain = ctx.createGain();
  rainDropGain.gain.value = 0.0;

  cabWindLp = ctx.createBiquadFilter();
  cabWindLp.type = 'lowpass';
  cabWindLp.frequency.value = 260;
  cabWindLp.Q.value = 0.9;

  cabWindGain = ctx.createGain();
  cabWindGain.gain.value = 0.0;

  rainNoise.connect(rainRoofBp);
  rainRoofBp.connect(rainRoofGain);
  rainRoofGain.connect(masterGain);

  rainNoise.connect(rainDropHp);
  rainDropHp.connect(rainDropGain);
  rainDropGain.connect(masterGain);

  rainNoise.connect(cabWindLp);
  cabWindLp.connect(cabWindGain);
  cabWindGain.connect(masterGain);

  applyProfileToGraph(prof.id);

  oscA.start();
  oscB.start();
  lopeOsc.start();
  intakeNoise.start();
  tireNoise.start();
  rainNoise.start();

  applyContextState();
  return true;
}

function applyContextState() {
  if (!ctx) return;
  const shouldRun = activeAudio && !masterMuted && !paused;
  if (shouldRun && ctx.state === 'suspended') {
    ctx.resume().catch(() => {});
  } else if (!shouldRun && ctx.state === 'running') {
    ctx.suspend().catch(() => {});
  }
}

export function setTruckAudioMasterMuted(muted) {
  masterMuted = Boolean(muted);
  applyContextState();
}

export function setTruckAudioPaused(isPaused) {
  paused = Boolean(isPaused);
  applyContextState();
}

export function playTruckStarter(presetId) {
  if (masterMuted || paused) return;
  activeAudio = true;
  if (!ensureContext(presetId) || !ctx || !masterGain) return;
  applyContextState();

  const prof = getProfile(presetId);
  const mech = getMechVoicing(prof.id);
  const buf = getOrBuildBuffer(
    starterBufCache,
    prof.id,
    ctx.sampleRate,
    () => buildStarterSamples(ctx.sampleRate, prof, mech),
  );

  const now = ctx.currentTime;
  crankEndsAt = now + mech.crankDurationS;
  flareEndsAt = crankEndsAt + 0.72;
  shutdownTailUntil = -1;

  masterGain.gain.setTargetAtTime(0.46, now, 0.02);

  const src = ctx.createBufferSource();
  src.buffer = buf;
  const g = ctx.createGain();
  g.gain.value = 0.92;
  src.connect(g);
  g.connect(masterGain);
  src.start(now);
}

export function playTruckShutdown(presetId = currentPresetId, flooded = false) {
  if (masterMuted || paused) return;
  if (!ctx || !masterGain) return;

  const prof = getProfile(presetId);
  const mech = getMechVoicing(prof.id);
  const key = `${prof.id}:${flooded ? 'flood' : 'norm'}`;
  const buf = getOrBuildBuffer(
    shutdownBufCache,
    key,
    ctx.sampleRate,
    () => buildShutdownSamples(ctx.sampleRate, prof, mech, flooded),
  );

  const now = ctx.currentTime;
  crankEndsAt = -1;
  flareEndsAt = -1;
  // Keep AudioContext running through the entire coast-down shudder tail!
  shutdownTailUntil = now + buf.duration + 0.15;
  activeAudio = true;
  applyContextState();

  // Cut live exhaust & valves rapidly when ignition switches off
  if (engineBusGain) engineBusGain.gain.setTargetAtTime(0.0, now, 0.025);
  if (valveOutGain) valveOutGain.gain.setTargetAtTime(0.0, now, 0.045);
  masterGain.gain.setTargetAtTime(0.46, now, 0.02);

  const src = ctx.createBufferSource();
  src.buffer = buf;
  const g = ctx.createGain();
  g.gain.value = 0.90;
  src.connect(g);
  g.connect(masterGain);
  src.start(now);
}

export function updateTruckAudio(state, inDriveMode, env = null) {
  if (!state) {
    activeAudio = false;
    applyContextState();
    return;
  }

  const presetId = state.preset_id || 'gmc_sierra_gmt800';
  const prof = getProfile(presetId);
  const mech = getMechVoicing(prof.id);
  const running = Boolean(state.engine_running);
  const cranking = Boolean(state.engine_cranking);
  const flooded = Boolean(state.engine_flooded);
  const rain = Math.max(0, Math.min(1, env?.rain ?? 0));
  const windSpeed = Math.max(0, env?.windSpeed ?? 0);
  const inCab = Boolean(env?.inCab);

  if (inDriveMode && ((cranking && !prevEngineCranking) || (running && !prevEngineRunning && !prevEngineCranking))) {
    playTruckStarter(presetId);
  } else if (prevEngineRunning && !running && !cranking && ctx) {
    playTruckShutdown(presetId, flooded && !prevFlooded);
  }
  prevEngineRunning = running;
  prevEngineCranking = cranking;
  prevFlooded = flooded;

  const now = ctx ? ctx.currentTime : 0;
  const inShutdownTail = ctx !== null && now < shutdownTailUntil;
  const rpm = state.engine_rpm || 0;
  const speed = state.speed_m_s || 0;
  const weatherAudible = inDriveMode && (rain > 0.02 || windSpeed > 1.5);
  const shouldPlay = inShutdownTail || weatherAudible || (inDriveMode && (running || cranking || rpm > 90 || speed > 0.4));
  activeAudio = shouldPlay;

  if (!shouldPlay) {
    if (ctx && masterGain) {
      masterGain.gain.setTargetAtTime(0.0, ctx.currentTime, 0.06);
    }
    applyContextState();
    return;
  }

  if (!ensureContext(presetId) || !ctx) return;
  applyContextState();

  const tNow = ctx.currentTime;
  const tau = 0.035;

  masterGain.gain.setTargetAtTime(0.46, tNow, 0.04);

  // During starter cranking, duck continuous exhaust & valves cleanly until catch!
  const isCranking = running && tNow < crankEndsAt;
  let catchGate = running ? 1.0 : 0.0;
  let flareMult = 1.0;

  if (isCranking) {
    const preCatch = Math.max(0, (tNow - (crankEndsAt - 0.14)) / 0.14);
    catchGate = preCatch * preCatch * 0.45;
    flareMult = 0.72 + 0.55 * preCatch;
  } else if (running && tNow < flareEndsAt && crankEndsAt > 0) {
    // Authentic startup RPM flare settling smoothly down into steady idle
    const u = Math.max(0, Math.min(1, (tNow - crankEndsAt) / Math.max(0.1, flareEndsAt - crankEndsAt)));
    const settle = Math.pow(1.0 - u, 1.85);
    flareMult = 1.0 + (mech.flareMult - 1.0) * settle;
    catchGate = 1.0;
  }

  // While ignition is off (coasting down in shutdown tail), keep continuous engine muted
  // so the procedural multi-pulse compression coast-down owns the shutdown cleanly.
  if (!running) {
    engineBusGain.gain.setTargetAtTime(0.0, tNow, 0.025);
    valveOutGain.gain.setTargetAtTime(0.0, tNow, 0.04);
    intakeGain.gain.setTargetAtTime(0.0, tNow, 0.03);
  } else {
    const effRpm = Math.max(prof.idleRpm * 0.5, rpm * flareMult);
    const fireHz = Math.max(16, (effRpm / 60) * prof.pulsesPerRev);
    const baseHz = fireHz * 0.5;
    const rpmNorm = Math.max(0, Math.min(1, (effRpm - prof.idleRpm) / Math.max(100, prof.redlineRpm - prof.idleRpm)));
    const load = Math.max(0, Math.min(1, state.engine_load || 0));
    const engineLevel = Math.max(0, Math.min(1, (effRpm - 120) / 480)) * catchGate;

    // Dual bank phase-coherent frequencies
    oscA.frequency.setTargetAtTime(baseHz, tNow, tau);
    oscB.frequency.setTargetAtTime(baseHz * 1.006, tNow, tau);

    // Idle cam lope is richest at idle and smooths out cleanly at higher RPM
    const lopeHz = Math.max(4.0, fireHz * prof.lopeOrder);
    const activeLope = prof.lopeDepth * (1.0 - 0.68 * rpmNorm);
    lopeOsc.frequency.setTargetAtTime(lopeHz, tNow, tau);
    lopeDepthGain.gain.setTargetAtTime(activeLope * 0.55, tNow, tau);

    // Exhaust filter opens smoothly from warm idle rumble to full throttle bark/roar
    const flareOpen = (flareMult - 1.0) * 0.45;
    const targetLp = prof.lpIdleHz + (prof.lpLoadHz - prof.lpIdleHz) * Math.min(1, 0.45 * rpmNorm + 0.55 * load + flareOpen);
    exhaustLp.frequency.setTargetAtTime(targetLp, tNow, tau);
    engineBusGain.gain.setTargetAtTime(engineLevel * (0.34 + load * 0.26 + rpmNorm * 0.14 + flareOpen * 0.25), tNow, tau);

    // Mechanical valvetrain / lifter ticking — prominent and crisp at idle, gently tucked under exhaust at WOT
    if (valveSrc) {
      const rate = Math.max(0.35, Math.min(6.0, effRpm / Math.max(200, prof.idleRpm)));
      valveSrc.playbackRate.setTargetAtTime(rate, tNow, 0.03);
    }
    const idleProminence = 1.0 - 0.52 * rpmNorm - 0.28 * load;
    const valveGainTarget = engineLevel * mech.valveLevelIdle * Math.max(0.22, idleProminence);
    valveOutGain.gain.setTargetAtTime(valveGainTarget, tNow, 0.04);

    // Intake air roar opens under throttle load
    const intakeActive = Math.max(0, load - 0.22) * (0.35 + 0.65 * rpmNorm);
    intakeBp.frequency.setTargetAtTime(prof.intakeHz * (0.85 + 0.75 * rpmNorm), tNow, tau);
    intakeGain.gain.setTargetAtTime(engineLevel * prof.intakeLevel * intakeActive, tNow, tau);
  }

  // Grounded per-surface tire wash (asphalt hum, gravel crunch, sand hiss, mud squelch, water wading)
  const grounded = (state.grounded_wheels || 0) > 0;
  const slip = Math.max(0, Math.min(1, state.wheel_slip || 0));
  const surf = state.surface || 'grass';
  let surfGain = 0.085;
  let surfBaseHz = 260;
  let surfSlipHz = 460;
  if (state.in_water) {
    surfGain = 0.16; surfBaseHz = 520; surfSlipHz = 240;
  } else if (surf === 'gravel') {
    surfGain = 0.14; surfBaseHz = 560; surfSlipHz = 620;
  } else if (surf === 'mud') {
    surfGain = 0.15; surfBaseHz = 330; surfSlipHz = 340;
  } else if (surf === 'sand') {
    surfGain = 0.12; surfBaseHz = 680; surfSlipHz = 440;
  } else if (surf === 'asphalt') {
    surfGain = 0.065; surfBaseHz = 210; surfSlipHz = 820;
  }
  const baseRoll = (speed / 22.0) * surfGain;
  const spinScrub = slip * (surf === 'gravel' || surf === 'mud' ? 0.21 : 0.15);
  const tireLvl = (inDriveMode && grounded)
    ? Math.min(0.26, baseRoll + spinScrub)
    : 0;
  const tireFreq = surfBaseHz + speed * 12 + slip * surfSlipHz;
  tireBp.frequency.setTargetAtTime(tireFreq, tNow, 0.05);
  tireGain.gain.setTargetAtTime(tireLvl, tNow, 0.04);

  // Rain drumming on cab roof/windshield + cab-muffled wind gusts
  if (rainRoofGain && rainDropGain && cabWindGain) {
    const cabFactor = inCab ? 1.0 : 0.72; // Roof drumming is richer inside the steel cab!
    rainRoofBp.frequency.setTargetAtTime(inCab ? 460 + rain * 160 : 720 + rain * 220, tNow, 0.08);
    rainRoofGain.gain.setTargetAtTime(inDriveMode ? rain * 0.24 * cabFactor : 0, tNow, 0.08);

    rainDropHp.frequency.setTargetAtTime(inCab ? 1950 + speed * 14 : 2600 + speed * 12, tNow, 0.08);
    rainDropGain.gain.setTargetAtTime(inDriveMode ? rain * (inCab ? 0.085 : 0.055) : 0, tNow, 0.08);

    cabGustPhase += 0.025;
    const gustMod = 0.65 + 0.35 * Math.sin(cabGustPhase * 1.1) * Math.cos(cabGustPhase * 0.43 + 1.2);
    const windEff = Math.min(1, (windSpeed + speed * 0.35) / 16.0);
    cabWindLp.frequency.setTargetAtTime(inCab ? 190 + windEff * 180 : 340 + windEff * 320, tNow, 0.08);
    cabWindGain.gain.setTargetAtTime(inDriveMode ? windEff * windEff * 0.22 * gustMod * (inCab ? 0.72 : 1.0) : 0, tNow, 0.08);
  }
}

export function disposeTruckAudio() {
  activeAudio = false;
  crankEndsAt = -1;
  flareEndsAt = -1;
  shutdownTailUntil = -1;
  valveBufCache.clear();
  starterBufCache.clear();
  shutdownBufCache.clear();
  if (ctx) {
    ctx.close().catch(() => {});
    ctx = null;
  }
}
