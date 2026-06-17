// Step-response autotune analyzer.
//
// Consumes the recorder's raw frames (sim.get_blackbox_frames) — setpoint vs
// gyro per axis, in deg/s, BF order [roll, pitch, yaw] — finds step-like
// setpoint transitions, measures the gyro response to each (rise / overshoot /
// settling / ringing / steady-state error), and from those metrics SUGGESTS
// PIDF gain adjustments. It does not apply anything and does not run a closed
// loop: output is a report the panel shows and the user can accept (saving it
// as a tune via the tune store).
//
// The same code runs on a passive normal-flight buffer or on the clean steps
// from an active scripted test maneuver (see autotune-runner.js) — it only
// cares about the setpoint/gyro traces, not how they were produced.
//
// The suggestion rules are deliberately transparent heuristics in the spirit of
// the Betaflight blackbox tuning tools (PIDtoolbox / PID-Analyzer), not optimal
// control: nudge toward a fast response with ≤~10% overshoot and little ringing.

export const AXES = ['roll', 'pitch', 'yaw'];

// Tunables for detection/measurement, all SI-ish (deg/s, seconds).
export const DEFAULTS = {
  minStepDegS: 60, // a setpoint jump this large counts as a step
  preWindowS: 0.03, // pre-step baseline window
  edgeWindowS: 0.04, // window over which the jump must occur
  analysisWindowS: 0.35, // how long after the edge we watch the response
  flatToleranceDegS: 40, // post-edge setpoint must stay within this of target
  settleBand: 0.05, // ±5% band for settling time
  maxStepGapS: 0.05, // merge edges closer than this (one event)
};

// Per-axis absolute clamps in BF-configurator units, and the max per-run change.
const PID_CLAMP = {
  p: [10, 150], i: [0, 250], d: [0, 80], ff: [0, 1500],
};
const MAX_REL_CHANGE = 0.25; // never move a gain more than 25% in one analysis

function median(xs) {
  if (xs.length === 0) return NaN;
  const s = [...xs].sort((a, b) => a - b);
  const m = Math.floor(s.length / 2);
  return s.length % 2 ? s[m] : (s[m - 1] + s[m]) / 2;
}

// Pull one axis out of the raw frames as parallel arrays.
export function extractAxisTrace(frames, axis) {
  const t = [], sp = [], gyro = [];
  for (const f of frames) {
    t.push(f.time_s);
    sp.push(f.setpoint[axis]);
    gyro.push(f.gyro[axis]);
  }
  return { t, sp, gyro };
}

// Index of the first sample at or after time `tt`, searching from `from`.
function indexAtTime(t, tt, from = 0) {
  for (let i = from; i < t.length; i++) if (t[i] >= tt) return i;
  return t.length - 1;
}

function meanRange(arr, i0, i1) {
  let s = 0, n = 0;
  for (let i = Math.max(0, i0); i <= Math.min(arr.length - 1, i1); i++) { s += arr[i]; n++; }
  return n ? s / n : NaN;
}

// Find step-like setpoint transitions in a trace. Returns step descriptors.
export function findSteps(trace, opts = {}) {
  const o = { ...DEFAULTS, ...opts };
  const { t, sp, gyro } = trace;
  const steps = [];
  let lastEdgeT = -Infinity;
  for (let i = 1; i < t.length; i++) {
    const jStart = indexAtTime(t, t[i] - o.edgeWindowS); // edge window start
    const jump = sp[i] - sp[jStart];
    if (Math.abs(jump) < o.minStepDegS) continue;
    if (t[i] - lastEdgeT < o.maxStepGapS) continue; // already captured this edge

    // Baseline just before the edge.
    const preStart = indexAtTime(t, t[jStart] - o.preWindowS);
    const before = meanRange(sp, preStart, jStart);
    const gyroBefore = meanRange(gyro, preStart, jStart);

    // Target = mean setpoint over the hold, measured AFTER the rc-smoothing
    // ramp completes (skip the first edgeWindow so a still-rising setpoint
    // doesn't drag the mean or trip the flatness check below).
    const settleStart = indexAtTime(t, t[i] + o.edgeWindowS, i);
    const winEnd = indexAtTime(t, t[i] + o.analysisWindowS, i);
    if (winEnd <= settleStart + 2) continue; // not enough post-ramp samples
    const target = meanRange(sp, settleStart, winEnd);

    // Require the setpoint to actually hold near `target` once it has settled
    // (so we analyze a step-and-hold, not the middle of a continuous sweep).
    let held = true;
    for (let k = settleStart; k <= winEnd; k++) {
      if (Math.abs(sp[k] - target) > o.flatToleranceDegS) { held = false; break; }
    }
    if (!held) continue;
    if (Math.abs(target - before) < o.minStepDegS) continue;

    steps.push({ index: i, tStart: t[i], before, gyroBefore, target, winEnd });
    lastEdgeT = t[i];
  }
  return steps;
}

// Measure one step's response. Returns metrics or { valid: false }.
export function measureStep(trace, step, opts = {}) {
  const o = { ...DEFAULTS, ...opts };
  const { t, gyro } = trace;
  const commanded = step.target - step.gyroBefore;
  if (Math.abs(commanded) < o.minStepDegS) return { valid: false };

  // Normalized response: 0 at the pre-step gyro, 1 at the commanded target.
  const r = [];
  const tt = [];
  for (let i = step.index; i <= step.winEnd; i++) {
    r.push((gyro[i] - step.gyroBefore) / commanded);
    tt.push(t[i] - step.tStart);
  }

  // Rise time: first crossing of 0.1 to first crossing of 0.9.
  let t10 = NaN, t90 = NaN;
  for (let i = 0; i < r.length; i++) {
    if (Number.isNaN(t10) && r[i] >= 0.1) t10 = tt[i];
    if (Number.isNaN(t90) && r[i] >= 0.9) { t90 = tt[i]; break; }
  }
  const riseMs = (Number.isFinite(t10) && Number.isFinite(t90)) ? (t90 - t10) * 1000 : NaN;

  // Overshoot: peak beyond the target, as a % of the commanded change.
  const peak = Math.max(...r);
  const overshootPct = peak > 1 ? (peak - 1) * 100 : 0;

  // Settling: last time outside the ±band, relative to step start.
  let settleS = 0;
  for (let i = 0; i < r.length; i++) {
    if (Math.abs(r[i] - 1) > o.settleBand) settleS = tt[i];
  }
  const settleMs = settleS * 1000;

  // Steady-state error: how far the tail sits from the target.
  const tailStart = Math.floor(r.length * 0.8);
  const ssErrPct = Math.abs(meanRange(r, tailStart, r.length - 1) - 1) * 100;

  // Ringing: sign changes of the error (r-1) after first reaching 0.9.
  let oscillations = 0;
  let started = false, prevSign = 0;
  for (let i = 0; i < r.length; i++) {
    if (!started) { if (r[i] >= 0.9) started = true; else continue; }
    const sign = Math.sign(r[i] - 1);
    if (sign !== 0 && prevSign !== 0 && sign !== prevSign) oscillations++;
    if (sign !== 0) prevSign = sign;
  }

  return {
    valid: true,
    commanded,
    riseMs,
    overshootPct,
    settleMs,
    ssErrPct,
    oscillations,
  };
}

// Aggregate a set of per-step measurements into one robust per-axis summary.
export function aggregateMeasures(measures) {
  const valid = measures.filter(m => m.valid);
  if (valid.length === 0) return { stepCount: 0 };
  const pick = key => median(valid.map(m => m[key]).filter(Number.isFinite));
  return {
    stepCount: valid.length,
    riseMs: pick('riseMs'),
    overshootPct: pick('overshootPct'),
    settleMs: pick('settleMs'),
    ssErrPct: pick('ssErrPct'),
    oscillations: pick('oscillations'),
  };
}

function clampGain(key, value) {
  const [lo, hi] = PID_CLAMP[key];
  return Math.round(Math.max(lo, Math.min(hi, value)) * 10) / 10;
}

// Limit any single suggestion to ±MAX_REL_CHANGE of the current value, then to
// the absolute BF range.
function nudge(key, current, factor) {
  const f = Math.max(1 - MAX_REL_CHANGE, Math.min(1 + MAX_REL_CHANGE, factor));
  return clampGain(key, current * f);
}

// Map a per-axis metric summary to suggested PIDF gains. Pure heuristics:
//   - high overshoot or ringing  → too much P relative to D: lower P, raise D
//   - sluggish (slow rise, little overshoot) → raise P (and a touch of FF)
//   - steady-state offset / slow settle, low overshoot → raise I
// I also tracks P at a gentler rate (Betaflight keeps a roughly fixed P:I
// ratio), on top of the dedicated steady-state I bump — otherwise a pure step
// test moves P around while I stays flat and the ratio drifts.
// Returns { p, i, d, ff, notes } where notes explain each move.
export function suggestGains(metrics, current) {
  const notes = [];
  let pF = 1, iF = 1, dF = 1, ffF = 1;

  if (metrics.stepCount === 0) {
    return { ...current, notes: ['no clean steps found — fly sharper stick moves or run the active test'] };
  }

  const { overshootPct, riseMs, settleMs, ssErrPct, oscillations } = metrics;

  if (oscillations >= 3) {
    pF *= 0.9; dF *= 1.2; iF *= 0.95;
    notes.push(`ringing (${oscillations} oscillations) → P down, D up, I eased`);
  } else if (overshootPct > 20) {
    pF *= 0.92; dF *= 1.15; iF *= 0.96;
    notes.push(`overshoot ${overshootPct.toFixed(0)}% → P down, D up, I eased`);
  } else if (overshootPct < 4 && Number.isFinite(riseMs) && riseMs > 90) {
    pF *= 1.12; ffF *= 1.08; iF *= 1.08;
    notes.push(`sluggish (rise ${riseMs.toFixed(0)} ms, low overshoot) → P up, FF up, I up`);
  } else {
    notes.push(`response within target (overshoot ${overshootPct.toFixed(0)}%, rise ${Number.isFinite(riseMs) ? riseMs.toFixed(0) : '—'} ms)`);
  }

  // Steady-state / settling, only when overshoot is not already the problem.
  if (overshootPct <= 15 && (ssErrPct > 8 || settleMs > 200)) {
    iF *= 1.12;
    notes.push(`offset ${ssErrPct.toFixed(0)}% / settle ${settleMs.toFixed(0)} ms → I up`);
  }

  return {
    p: nudge('p', current.p, pF),
    i: nudge('i', current.i, iF),
    d: nudge('d', current.d, dF),
    ff: nudge('ff', current.ff, ffF),
    notes,
  };
}

// Overall confidence 0..1 from how much clean evidence we had per axis.
function fitQuality(perAxis) {
  const counts = AXES.map(a => perAxis[a].metrics.stepCount);
  const total = counts.reduce((s, c) => s + c, 0);
  const axesWithData = counts.filter(c => c >= 2).length;
  // Saturating: ~6 clean steps per axis on all three axes ≈ full confidence.
  const evidence = Math.min(1, total / 18);
  return Math.round((0.4 * (axesWithData / 3) + 0.6 * evidence) * 100) / 100;
}

// Top-level entry: analyze raw frames against the current fc, returning a report
// plus a suggested fc (deep clone with fc.pid replaced; rates untouched).
export function analyzeFrames(frames, fc, opts = {}) {
  const perAxis = {};
  for (let axis = 0; axis < AXES.length; axis++) {
    const name = AXES[axis];
    const trace = extractAxisTrace(frames, axis);
    const steps = findSteps(trace, opts);
    const measures = steps.map(s => measureStep(trace, s, opts));
    const metrics = aggregateMeasures(measures);
    const current = fc.pid[name];
    const suggestion = suggestGains(metrics, current);
    perAxis[name] = { metrics, current, suggestion };
  }

  const suggestedFc = structuredClone(fc);
  for (const name of AXES) {
    const s = perAxis[name].suggestion;
    suggestedFc.pid[name] = { p: s.p, i: s.i, d: s.d, ff: s.ff };
  }

  return {
    frameCount: frames.length,
    durationS: frames.length ? frames[frames.length - 1].time_s - frames[0].time_s : 0,
    axes: perAxis,
    fitQuality: fitQuality(perAxis),
    suggestedFc,
  };
}
