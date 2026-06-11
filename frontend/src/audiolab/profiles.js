// Scripted sim profiles — synthetic telemetry logs for deterministic sound
// auditioning. Each profile produces the exact log shape that player.js /
// Transport consumes (same as blackboxToLog output), so the existing replay
// pathway drives the synth without any special-casing.
//
// FPV 5" reference values (exposed here so callers can override):
//   idle:  ~4 000 RPM   hover: ~12 000 RPM   max: ~28 000 RPM
//   pack: 4S ~15.6 V nominal; sags toward ~13.8 V under full punch.
// target RPM = duty * vbat * kv  →  we skip duty/kv and set target directly.

const HZ = 500;   // samples per second — enough resolution, light on memory

// ----------------------------------------------------------------- helpers

function allocLog(dur, name) {
  const n = Math.ceil(dur * HZ);
  return {
    name,
    craftName: null,
    time: Float64Array.from({ length: n }, (_, i) => i / HZ),
    rpm:    [0, 1, 2, 3].map(() => new Float64Array(n)),
    target: [0, 1, 2, 3].map(() => new Float64Array(n)),
    vbat:   new Float64Array(n),
    duty:   null, // no duty — retargetLog is a no-op for synthetic logs
  };
}

/// Simple IR (internal-resistance) sag: vbat droops with throttle demand.
/// cells * nominalCellV − IR * normalised_throttle.
function computeVbat(throttle01, cells = 4, nomCellV = 3.9, irDrop = 0.5) {
  return cells * (nomCellV - irDrop * throttle01);
}

/// First-order motor lag: τ ≈ 35 ms for a 5" motor.
function lag(cur, tgt, dt, tau = 0.035) {
  return cur + (tgt - cur) * (dt / tau);
}

// ----------------------------------------------------------------- profiles

/**
 * 1. HOVER — steady ~12 kRPM with small per-motor servo-like dither.
 *    Exposes the tonal/noise floor and AM chop character at steady state.
 */
export function makeHoverProfile(opts = {}) {
  const {
    hoverRpm = 12_000,
    maxRpm   = 28_000,
    cells    = 4,
    dur      = 15,
  } = opts;
  const log = allocLog(dur, 'hover (steady)');
  const phase = [0, 1.7, 3.1, 4.6];
  const cur = [hoverRpm, hoverRpm, hoverRpm, hoverRpm];
  for (let i = 0; i < log.time.length; i++) {
    const t = log.time[i];
    const dt = 1 / HZ;
    // Slow servo-like dither per motor — different frequencies so they beat.
    for (let m = 0; m < 4; m++) {
      const dither = 0.012 * Math.sin(2 * Math.PI * 1.3 * t + phase[m])
                   + 0.006 * Math.sin(2 * Math.PI * 3.7 * t + phase[m] * 1.4);
      const tgt = hoverRpm * (1 + dither);
      cur[m] = lag(cur[m], tgt, dt);
      log.rpm[m][i]    = cur[m];
      log.target[m][i] = tgt;
    }
    const throttle01 = hoverRpm / maxRpm;
    log.vbat[i] = computeVbat(throttle01, cells);
  }
  return log;
}

/**
 * 2. PUNCH-OUT & CHOP — idle → full ramp, hold, chop to idle, repeat.
 *    Tests spool-up, ESC whine sweep, and pitch-ceiling sag under full load.
 */
export function makePunchProfile(opts = {}) {
  const {
    idleRpm  = 4_000,
    maxRpm   = 28_000,
    cells    = 4,
    dur      = 18,
  } = opts;
  const log = allocLog(dur, 'punch-out & chop');
  const CYCLE = 6; // seconds per punch/chop cycle
  const phase = [0, 0.008, -0.006, 0.004]; // slight per-motor spread in target
  const cur = [idleRpm, idleRpm, idleRpm, idleRpm];
  for (let i = 0; i < log.time.length; i++) {
    const t  = log.time[i];
    const dt = 1 / HZ;
    const tc = t % CYCLE;
    // 0-1 s: spool from idle, 1-3 s: full, 3-3.4 s: chop, 3.4-6 s: idle
    let throttle01;
    if (tc < 1.0)       throttle01 = idleRpm / maxRpm + (1 - idleRpm / maxRpm) * (tc / 1.0);
    else if (tc < 3.0)  throttle01 = 1.0;
    else if (tc < 3.4)  throttle01 = idleRpm / maxRpm * (1 - (tc - 3) / 0.4);
    else                throttle01 = idleRpm / maxRpm;

    for (let m = 0; m < 4; m++) {
      const tgt = Math.max(idleRpm, throttle01 * maxRpm * (1 + phase[m]));
      cur[m] = lag(cur[m], tgt, dt);
      log.rpm[m][i]    = cur[m];
      log.target[m][i] = tgt;
    }
    log.vbat[i] = computeVbat(throttle01, cells);
  }
  return log;
}

/**
 * 3. FLIPS / ROLLS — differential RPM bursts across motor pairs at intervals.
 *    Motors 0,2 (diagonals) surge while 1,3 dip, then reverse, simulating
 *    a roll command — tests how the synth handles four diverging tones.
 */
export function makeFlipsProfile(opts = {}) {
  const {
    hoverRpm = 12_000,
    maxRpm   = 28_000,
    cells    = 4,
    dur      = 20,
  } = opts;
  const log = allocLog(dur, 'flips & rolls');
  const CYCLE = 5; // seconds between flips
  const cur = [hoverRpm, hoverRpm, hoverRpm, hoverRpm];
  for (let i = 0; i < log.time.length; i++) {
    const t  = log.time[i];
    const dt = 1 / HZ;
    const tc = t % CYCLE;
    const hov = hoverRpm / maxRpm;

    // Flip envelope: 0-0.15 s ramp up, 0.15-0.6 s hold, 0.6-0.8 s ramp back
    let flip = 0;
    if (tc < 0.8) {
      if (tc < 0.15)       flip = tc / 0.15;
      else if (tc < 0.6)   flip = 1.0;
      else                 flip = 1 - (tc - 0.6) / 0.2;
    }

    // Motors 0 & 2 surge; 1 & 3 dip (roll axis).
    const delta = flip * 0.55 * hov;
    const targets = [
      hov + delta,
      hov - delta * 0.9,
      hov + delta,
      hov - delta * 0.9,
    ];

    for (let m = 0; m < 4; m++) {
      const tgt = Math.max(0, Math.min(1, targets[m])) * maxRpm;
      cur[m] = lag(cur[m], tgt, dt);
      log.rpm[m][i]    = cur[m];
      log.target[m][i] = tgt;
    }
    const meanThr = targets.reduce((a, b) => a + b, 0) / 4;
    log.vbat[i] = computeVbat(meanThr, cells);
  }
  return log;
}

/**
 * 4. DESCENT / PROPWASH — mid throttle with low-frequency (5-15 Hz) per-motor
 *    RPM flutter bursts. Tests the turbulence / AM path in motor-audio.js.
 */
export function makePropwashProfile(opts = {}) {
  const {
    hoverRpm = 12_000,
    maxRpm   = 28_000,
    cells    = 4,
    dur      = 16,
  } = opts;
  const log = allocLog(dur, 'descent / propwash');
  const BASE = hoverRpm * 0.72; // mid-throttle descent
  const cur  = [BASE, BASE, BASE, BASE];
  // Each motor gets its own propwash frequency for realism.
  const flutterHz = [7.2, 9.8, 6.1, 11.4];
  const flutterAmp = [0.28, 0.22, 0.31, 0.19]; // fraction of hoverRpm

  for (let i = 0; i < log.time.length; i++) {
    const t  = log.time[i];
    const dt = 1 / HZ;
    // Propwash bursts: on for 1.2 s, off for 0.8 s, cycling.
    const burst = (t % 2.0) < 1.2 ? 1.0 : 0.0;
    for (let m = 0; m < 4; m++) {
      const flutter = burst * flutterAmp[m] * hoverRpm
                      * Math.abs(Math.sin(2 * Math.PI * flutterHz[m] * t));
      const tgt = BASE + flutter;
      cur[m] = lag(cur[m], tgt, dt);
      log.rpm[m][i]    = cur[m];
      log.target[m][i] = tgt;
    }
    log.vbat[i] = computeVbat(BASE / maxRpm, cells);
  }
  return log;
}

/**
 * 5. SLOW SWEEP — triangle wave from idle to max over ~20 s.
 *    Tests resonances across the full RPM range; great for finding peaks.
 */
export function makeSweepProfile(opts = {}) {
  const {
    idleRpm = 4_000,
    maxRpm  = 28_000,
    cells   = 4,
    dur     = 20,
  } = opts;
  const log = allocLog(dur, 'slow sweep (idle→max)');
  const spread = [1.000, 0.994, 1.007, 0.998]; // slight detune per motor
  const cur = [idleRpm, idleRpm, idleRpm, idleRpm];
  for (let i = 0; i < log.time.length; i++) {
    const t  = log.time[i];
    const dt = 1 / HZ;
    // Triangle: ramp up over half the duration, ramp down over the other half.
    const phase01 = t / dur;
    const tri = phase01 < 0.5 ? phase01 * 2 : 2 - phase01 * 2;
    const baseTgt = idleRpm + tri * (maxRpm - idleRpm);
    const throttle01 = baseTgt / maxRpm;
    for (let m = 0; m < 4; m++) {
      const tgt = baseTgt * spread[m];
      cur[m] = lag(cur[m], tgt, dt);
      log.rpm[m][i]    = cur[m];
      log.target[m][i] = tgt;
    }
    log.vbat[i] = computeVbat(throttle01, cells);
  }
  return log;
}

// ----------------------------------------------------------------- registry

export const PROFILES = [
  {
    id: 'hover',
    label: 'Hover (steady dither)',
    make: makeHoverProfile,
  },
  {
    id: 'punch',
    label: 'Punch-out & chop',
    make: makePunchProfile,
  },
  {
    id: 'flips',
    label: 'Flips / rolls (diff RPM)',
    make: makeFlipsProfile,
  },
  {
    id: 'propwash',
    label: 'Descent / propwash flutter',
    make: makePropwashProfile,
  },
  {
    id: 'sweep',
    label: 'Slow sweep (idle → max)',
    make: makeSweepProfile,
  },
];

/**
 * Generate a profile log using the current craft parameters.
 * @param {string} profileId  - one of the PROFILES[*].id values
 * @param {number} maxRpm     - craft's nominalV * kv
 * @param {number} cells      - battery cell count
 */
export function makeProfileLog(profileId, maxRpm, cells) {
  const profile = PROFILES.find((p) => p.id === profileId);
  if (!profile) throw new Error(`Unknown profile: ${profileId}`);
  // Derive idle / hover from maxRpm with typical 5" ratios if not given.
  const idleRpm  = maxRpm * 0.143; // ~4k / 28k
  const hoverRpm = maxRpm * 0.429; // ~12k / 28k
  return profile.make({ idleRpm, hoverRpm, maxRpm, cells });
}
