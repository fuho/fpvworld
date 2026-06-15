// One-shot crash/impact sound layer.
//
// Synthesizes a short thud + crunch burst every time the drone collides at
// non-trivial speed.  The sound is velocity-scaled so a light graze is barely
// audible and a hard slam is prominent.  A single AudioContext is built lazily
// on the first impact and reused for all subsequent hits (Web Audio best-
// practice: one context per "engine").  Each impact gets its own fresh
// BufferSourceNode, which is the correct Web Audio pattern for one-shot sounds.
//
// Signal chain per impact:
//   noiseBuffer → thudFilter (lowpass ~300Hz)  ──┐
//                                                 ├─→ velocityGain → ctx.destination
//   noiseBuffer → crunchFilter (highshelf 2kHz) ─┘
//
// Both branches share the same noise source; the decay envelope is baked
// into the velocity gain via an exponentialRampToValueAtTime so the burst
// dies away in ~150ms regardless of impact speed.

let ctx = null;
let masterMuted = false;
let enabled = true;

// ---------------------------------------------------------------- context init

function build() {
  if (ctx) return;
  if (typeof window === 'undefined') return;        // SSR / Node test guard
  const AC = window.AudioContext || window.webkitAudioContext;
  if (!AC) return;
  ctx = new AC();
  // Visibility change: suspend when tab is hidden to save resources between
  // crashes (the context idles between impacts anyway, but this is consistent
  // with the other audio engines).
  if (typeof document !== 'undefined' && document.addEventListener) {
    document.addEventListener('visibilitychange', applyContextState);
  }
}

function applyContextState() {
  if (!ctx) return;
  // Collision audio is not a continuous stream, so "running" vs "suspended"
  // only matters for whether the impact burst will play.  We leave the context
  // running whenever the tab is visible and we're not master-muted.
  const shouldRun = enabled && !masterMuted &&
    !(typeof document !== 'undefined' && document.hidden);
  if (shouldRun) {
    if (ctx.state === 'suspended') ctx.resume();
  } else if (ctx.state === 'running') {
    ctx.suspend();
  }
}

// ---------------------------------------------------------------- synthesis

/// Build a short noise buffer (durationS seconds of white noise).
function makeNoiseBuf(audioCtx, durationS) {
  const len = Math.ceil(audioCtx.sampleRate * durationS);
  const buf = audioCtx.createBuffer(1, len, audioCtx.sampleRate);
  const d = buf.getChannelData(0);
  for (let i = 0; i < len; i++) d[i] = Math.random() * 2 - 1;
  return buf;
}

// ---------------------------------------------------------------- public API

/// Velocity magnitude (m/s) → gain scalar [0, 1] with a square curve so the
/// perceptual loudness rise feels natural rather than linear.
export function impactGain(velocityMagnitude) {
  const v = Number.isFinite(velocityMagnitude) ? Math.max(0, velocityMagnitude) : 0;
  const t = Math.min(v / 20, 1);   // 20 m/s → full gain
  return t * t;                     // square for perceptual scaling
}

/// Fire a one-shot impact burst.  Safe to call with 0 velocity (very quiet).
export function triggerImpact(velocityMagnitude) {
  if (!enabled) return;
  build();
  if (!ctx) return;

  // Resume the context if it was suspended (e.g. after a master-mute cycle).
  if (ctx.state === 'suspended') {
    ctx.resume().catch(() => {});
  }

  const gain = impactGain(velocityMagnitude);
  const DURATION = 0.15; // seconds

  const noiseBuf = makeNoiseBuf(ctx, DURATION);

  // Envelope gain — exponential decay from peak to near-silence over DURATION.
  const envGain = ctx.createGain();
  const peakGain = masterMuted ? 0 : gain;
  const now = ctx.currentTime;
  envGain.gain.setValueAtTime(peakGain, now);
  // Must not ramp to 0 exactly (exponential ramp can't reach 0).
  envGain.gain.exponentialRampToValueAtTime(
    Math.max(peakGain * 0.001, 0.0001),
    now + DURATION
  );
  envGain.connect(ctx.destination);

  // Thud branch — low-pass ~300 Hz: the physical body of the impact.
  const thudFilter = ctx.createBiquadFilter();
  thudFilter.type = 'lowpass';
  thudFilter.frequency.value = 300;
  thudFilter.Q.value = 0.7;

  const thudSrc = ctx.createBufferSource();
  thudSrc.buffer = noiseBuf;
  thudSrc.connect(thudFilter).connect(envGain);
  thudSrc.start(now);
  thudSrc.stop(now + DURATION);

  // Crunch branch — high-shelf boost at 2 kHz: the surface scrape transient.
  const crunchFilter = ctx.createBiquadFilter();
  crunchFilter.type = 'highshelf';
  crunchFilter.frequency.value = 2000;
  crunchFilter.gain.value = 12; // dB boost — adds that crunchy top-end bite

  const crunchSrc = ctx.createBufferSource();
  crunchSrc.buffer = noiseBuf;
  crunchSrc.connect(crunchFilter).connect(envGain);
  crunchSrc.start(now);
  crunchSrc.stop(now + DURATION);
}

/// Global master-mute gate (M key / audio-master.js). Mirrors the pattern in
/// wind-audio.js and motor-audio.js.
export function setCollisionMasterMuted(m) {
  masterMuted = !!m;
  applyContextState();
}

export function isCollisionEnabled() { return enabled; }

export function enableCollisionAudio() {
  enabled = true;
  applyContextState();
}

export function disableCollisionAudio() {
  enabled = false;
  applyContextState();
}

// Debug handle — consistent with other audio engines.
if (typeof window !== 'undefined') {
  window.fpvCollisionAudio = {
    triggerImpact,
    isEnabled: isCollisionEnabled,
    enable: enableCollisionAudio,
    disable: disableCollisionAudio,
    impactGain,
  };
}
