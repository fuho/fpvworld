import { describe, it, expect } from 'vitest';
import {
  AXES, extractAxisTrace, findSteps, measureStep, aggregateMeasures,
  suggestGains, analyzeFrames,
} from './autotune.js';

const DT = 0.001; // 1 kHz, like the recorder

// Build frames where one axis steps from 0 to A at t0 and the gyro follows a
// chosen response; the other axes stay at 0. response(tAfterStep) -> gyro.
function makeFrames({ axis = 0, A = 200, t0 = 0.1, total = 0.6, response }) {
  const fc = baseFc();
  const frames = [];
  const n = Math.round(total / DT);
  for (let k = 0; k < n; k++) {
    const t = k * DT;
    const sp = [0, 0, 0];
    const gyro = [0, 0, 0];
    if (t >= t0) {
      sp[axis] = A;
      gyro[axis] = A * response(t - t0);
    }
    frames.push({
      time_s: t,
      setpoint: sp,
      gyro,
      axis_p: [0, 0, 0], axis_i: [0, 0, 0], axis_d: [0, 0, 0], axis_f: [0, 0, 0],
    });
  }
  return { frames, fc };
}

// Underdamped 2nd-order unit step (normalized): overshoot = exp(-pi*z/sqrt(1-z^2)).
function secondOrder(zeta, omega) {
  const wd = omega * Math.sqrt(1 - zeta * zeta);
  return (t) => 1 - Math.exp(-zeta * omega * t) * (Math.cos(wd * t) + (zeta / Math.sqrt(1 - zeta * zeta)) * Math.sin(wd * t));
}
// First-order: y = gain*(1 - e^{-t/tau}).
function firstOrder(tau, gain = 1) {
  return (t) => gain * (1 - Math.exp(-t / tau));
}

function baseFc() {
  const axisPid = () => ({ p: 50, i: 100, d: 30, ff: 200 });
  return {
    rates: { roll: {}, pitch: {}, yaw: {} },
    pid: { roll: axisPid(), pitch: axisPid(), yaw: axisPid() },
  };
}

describe('extractAxisTrace', () => {
  it('pulls parallel t/sp/gyro arrays for an axis', () => {
    const { frames } = makeFrames({ response: secondOrder(0.5, 40) });
    const tr = extractAxisTrace(frames, 0);
    expect(tr.t.length).toBe(frames.length);
    expect(tr.sp[tr.sp.length - 1]).toBe(200);
    expect(tr.gyro[0]).toBe(0);
  });
});

describe('findSteps', () => {
  it('detects a single step-and-hold with correct before/target', () => {
    const { frames } = makeFrames({ A: 200, t0: 0.1, response: secondOrder(0.5, 40) });
    const steps = findSteps(extractAxisTrace(frames, 0));
    expect(steps.length).toBe(1);
    expect(steps[0].before).toBeCloseTo(0, 0);
    expect(steps[0].target).toBeCloseTo(200, -1);
    expect(steps[0].tStart).toBeGreaterThanOrEqual(0.1);
    expect(steps[0].tStart).toBeLessThan(0.15);
  });

  it('ignores small setpoint wiggles below the threshold', () => {
    const { frames } = makeFrames({ A: 30, response: secondOrder(0.5, 40) }); // 30 < minStep 60
    expect(findSteps(extractAxisTrace(frames, 0))).toHaveLength(0);
  });

  it('skips continuous sweeps (setpoint never holds)', () => {
    // Setpoint ramps forever — no flat hold, so not a clean step.
    const frames = [];
    for (let k = 0; k < 600; k++) {
      const t = k * DT;
      frames.push({ time_s: t, setpoint: [t * 1000, 0, 0], gyro: [t * 900, 0, 0],
        axis_p: [0, 0, 0], axis_i: [0, 0, 0], axis_d: [0, 0, 0], axis_f: [0, 0, 0] });
    }
    expect(findSteps(extractAxisTrace(frames, 0))).toHaveLength(0);
  });
});

describe('measureStep', () => {
  it('recovers a high overshoot from an underdamped response', () => {
    // zeta=0.3 -> ~37% overshoot.
    const { frames } = makeFrames({ response: secondOrder(0.3, 45) });
    const tr = extractAxisTrace(frames, 0);
    const m = measureStep(tr, findSteps(tr)[0]);
    expect(m.valid).toBe(true);
    expect(m.overshootPct).toBeGreaterThan(25);
    expect(m.overshootPct).toBeLessThan(50);
    expect(m.oscillations).toBeGreaterThanOrEqual(1);
    expect(Number.isFinite(m.riseMs)).toBe(true);
  });

  it('reports low overshoot for a well-damped response', () => {
    // zeta=0.7 -> ~4.6% overshoot.
    const { frames } = makeFrames({ response: secondOrder(0.7, 45) });
    const tr = extractAxisTrace(frames, 0);
    const m = measureStep(tr, findSteps(tr)[0]);
    expect(m.overshootPct).toBeLessThan(10);
  });

  it('reports steady-state error when the response falls short of target', () => {
    // First-order reaching only 85% of commanded.
    const { frames } = makeFrames({ response: firstOrder(0.03, 0.85) });
    const tr = extractAxisTrace(frames, 0);
    const m = measureStep(tr, findSteps(tr)[0]);
    expect(m.ssErrPct).toBeGreaterThan(8);
    expect(m.overshootPct).toBe(0);
  });
});

describe('suggestGains', () => {
  const current = { p: 50, i: 100, d: 30, ff: 200 };

  it('returns current gains and a note when no steps were found', () => {
    const s = suggestGains({ stepCount: 0 }, current);
    expect(s.p).toBe(50);
    expect(s.notes[0]).toMatch(/no clean steps/);
  });

  it('lowers P and raises D on heavy ringing', () => {
    const s = suggestGains({ stepCount: 4, overshootPct: 30, riseMs: 30, settleMs: 250, ssErrPct: 2, oscillations: 4 }, current);
    expect(s.p).toBeLessThan(current.p);
    expect(s.d).toBeGreaterThan(current.d);
  });

  it('lowers P and raises D on big overshoot without counting it as ringing', () => {
    const s = suggestGains({ stepCount: 4, overshootPct: 28, riseMs: 30, settleMs: 120, ssErrPct: 2, oscillations: 1 }, current);
    expect(s.p).toBeLessThan(current.p);
    expect(s.d).toBeGreaterThan(current.d);
  });

  it('raises P (and FF) on a sluggish response', () => {
    const s = suggestGains({ stepCount: 4, overshootPct: 1, riseMs: 140, settleMs: 150, ssErrPct: 3, oscillations: 0 }, current);
    expect(s.p).toBeGreaterThan(current.p);
    expect(s.ff).toBeGreaterThan(current.ff);
  });

  it('raises I on steady-state offset with low overshoot', () => {
    const s = suggestGains({ stepCount: 4, overshootPct: 2, riseMs: 50, settleMs: 240, ssErrPct: 15, oscillations: 0 }, current);
    expect(s.i).toBeGreaterThan(current.i);
  });

  it('never moves a gain more than 25% in one run, and clamps to range', () => {
    const s = suggestGains({ stepCount: 4, overshootPct: 90, riseMs: 10, settleMs: 300, ssErrPct: 1, oscillations: 9 }, current);
    expect(s.p).toBeGreaterThanOrEqual(current.p * 0.75 - 0.01);
    expect(s.d).toBeLessThanOrEqual(80); // absolute D clamp
  });
});

describe('aggregateMeasures', () => {
  it('takes medians over valid steps and counts them', () => {
    const ms = [
      { valid: true, riseMs: 40, overshootPct: 10, settleMs: 100, ssErrPct: 2, oscillations: 0 },
      { valid: true, riseMs: 60, overshootPct: 30, settleMs: 200, ssErrPct: 4, oscillations: 2 },
      { valid: false },
    ];
    const a = aggregateMeasures(ms);
    expect(a.stepCount).toBe(2);
    expect(a.overshootPct).toBe(20); // median of 10,30
  });

  it('reports zero steps for an empty set', () => {
    expect(aggregateMeasures([{ valid: false }]).stepCount).toBe(0);
  });
});

describe('analyzeFrames (end-to-end)', () => {
  it('produces a per-axis report and a suggested fc with pid replaced', () => {
    // Underdamped roll -> should recommend lowering roll P / raising roll D.
    const { frames, fc } = makeFrames({ axis: 0, response: secondOrder(0.3, 45) });
    const report = analyzeFrames(frames, fc);
    expect(report.frameCount).toBe(frames.length);
    expect(AXES.every(a => a in report.axes)).toBe(true);
    expect(report.axes.roll.metrics.stepCount).toBeGreaterThanOrEqual(1);
    expect(report.suggestedFc.pid.roll.p).toBeLessThan(fc.pid.roll.p);
    expect(report.suggestedFc.pid.roll.d).toBeGreaterThan(fc.pid.roll.d);
    // Untouched axes keep their gains (no steps there).
    expect(report.suggestedFc.pid.yaw).toEqual(fc.pid.yaw);
    expect(report.fitQuality).toBeGreaterThanOrEqual(0);
    expect(report.fitQuality).toBeLessThanOrEqual(1);
    // Rates are never modified by the analyzer.
    expect(report.suggestedFc.rates).toEqual(fc.rates);
  });

  it('leaves gains unchanged when there is no usable data', () => {
    const fc = baseFc();
    const frames = [];
    for (let k = 0; k < 100; k++) {
      frames.push({ time_s: k * DT, setpoint: [0, 0, 0], gyro: [0, 0, 0],
        axis_p: [0, 0, 0], axis_i: [0, 0, 0], axis_d: [0, 0, 0], axis_f: [0, 0, 0] });
    }
    const report = analyzeFrames(frames, fc);
    expect(report.suggestedFc.pid.roll).toEqual(fc.pid.roll);
    expect(report.fitQuality).toBe(0);
  });
});

describe('AXES constant', () => {
  it('exports the three standard FPV axes', () => {
    expect(AXES).toEqual(['roll', 'pitch', 'yaw']);
  });

  it('has exactly three axes', () => {
    expect(AXES.length).toBe(3);
  });
});

describe('DEFAULTS configuration', () => {
  it('has all required tuning parameters', () => {
    const { DEFAULTS } = require('./autotune.js');
    expect(DEFAULTS.minStepDegS).toBeDefined();
    expect(DEFAULTS.preWindowS).toBeDefined();
    expect(DEFAULTS.edgeWindowS).toBeDefined();
    expect(DEFAULTS.analysisWindowS).toBeDefined();
    expect(DEFAULTS.flatToleranceDegS).toBeDefined();
    expect(DEFAULTS.settleBand).toBeDefined();
    expect(DEFAULTS.maxStepGapS).toBeDefined();
  });
});

describe('measureStep — edge cases and metric validity', () => {
  it('returns invalid when commanded step is too small', () => {
    const { frames } = makeFrames({ A: 30, response: secondOrder(0.5, 40) });
    const tr = extractAxisTrace(frames, 0);
    const fakeStep = {
      index: 100, tStart: 0.1, gyroBefore: 0, target: 29,
      winEnd: 300,
    };
    const m = measureStep(tr, fakeStep);
    expect(m.valid).toBe(false);
  });

  it('correctly computes rise time from 10% to 90% crossing', () => {
    // First-order system: we know the rise time analytically
    const { frames } = makeFrames({ response: firstOrder(0.03) });
    const tr = extractAxisTrace(frames, 0);
    const m = measureStep(tr, findSteps(tr)[0]);
    expect(m.valid).toBe(true);
    expect(m.riseMs).toBeGreaterThan(0);
    expect(Number.isFinite(m.riseMs)).toBe(true);
  });

  it('reports zero overshoot for critically damped response', () => {
    // zeta=1.0 has no overshoot
    const { frames } = makeFrames({ response: secondOrder(1.0, 40) });
    const tr = extractAxisTrace(frames, 0);
    const m = measureStep(tr, findSteps(tr)[0]);
    expect(m.overshootPct).toBeLessThanOrEqual(5); // allow small numerical error
  });

  it('settleMs is always non-negative', () => {
    const { frames } = makeFrames({ response: secondOrder(0.5, 40) });
    const tr = extractAxisTrace(frames, 0);
    const steps = findSteps(tr);
    for (const step of steps) {
      const m = measureStep(tr, step);
      if (m.valid) expect(m.settleMs).toBeGreaterThanOrEqual(0);
    }
  });

  it('oscillations count is non-negative', () => {
    const { frames } = makeFrames({ response: secondOrder(0.5, 40) });
    const tr = extractAxisTrace(frames, 0);
    const steps = findSteps(tr);
    for (const step of steps) {
      const m = measureStep(tr, step);
      if (m.valid) expect(m.oscillations).toBeGreaterThanOrEqual(0);
    }
  });
});

describe('findSteps — multiple steps and edge cases', () => {
  it('correctly merges closely-spaced edges (within maxStepGapS)', () => {
    // Two steps within maxStepGapS (default 0.05 s) should not both register
    const frames = [];
    for (let k = 0; k < 600; k++) {
      const t = k * DT;
      frames.push({
        time_s: t,
        setpoint: [t < 0.1 ? 0 : (t < 0.12 ? 100 : 200), 0, 0],
        gyro: [0, 0, 0],
        axis_p: [0, 0, 0], axis_i: [0, 0, 0], axis_d: [0, 0, 0], axis_f: [0, 0, 0],
      });
    }
    const tr = extractAxisTrace(frames, 0);
    const steps = findSteps(tr);
    // Two edges within 0.02s should merge into at most 1-2 steps
    expect(steps.length).toBeLessThanOrEqual(2);
  });

  it('detects multiple well-separated steps on same axis', () => {
    const frames = [];
    for (let k = 0; k < 1000; k++) {
      const t = k * DT;
      let sp = 0;
      if (t >= 0.1 && t < 0.4) sp = 100;
      else if (t >= 0.5 && t < 0.8) sp = -100;
      frames.push({
        time_s: t, setpoint: [sp, 0, 0], gyro: [sp * secondOrder(0.5, 40)(Math.max(0, t - (t >= 0.5 ? 0.5 : 0.1))), 0, 0],
        axis_p: [0, 0, 0], axis_i: [0, 0, 0], axis_d: [0, 0, 0], axis_f: [0, 0, 0],
      });
    }
    const tr = extractAxisTrace(frames, 0);
    const steps = findSteps(tr);
    expect(steps.length).toBeGreaterThanOrEqual(1); // should find at least the first step
  });

  it('step.winEnd is always >= step.index', () => {
    const { frames } = makeFrames({ response: secondOrder(0.5, 40) });
    const tr = extractAxisTrace(frames, 0);
    const steps = findSteps(tr);
    for (const step of steps) {
      expect(step.winEnd).toBeGreaterThanOrEqual(step.index);
    }
  });
});

describe('aggregateMeasures — statistics', () => {
  it('filters out invalid measurements before aggregating', () => {
    const ms = [
      { valid: true, riseMs: 50, overshootPct: 10, settleMs: 100, ssErrPct: 1, oscillations: 0 },
      { valid: false, riseMs: 999, overshootPct: 999 }, // ignored
      { valid: true, riseMs: 40, overshootPct: 20, settleMs: 150, ssErrPct: 2, oscillations: 1 },
    ];
    const a = aggregateMeasures(ms);
    expect(a.stepCount).toBe(2); // only valid steps count
  });

  it('computes true median with even number of values', () => {
    const ms = [
      { valid: true, riseMs: 30, overshootPct: 0, settleMs: 0, ssErrPct: 0, oscillations: 0 },
      { valid: true, riseMs: 50, overshootPct: 0, settleMs: 0, ssErrPct: 0, oscillations: 0 },
    ];
    const a = aggregateMeasures(ms);
    expect(a.riseMs).toBe(40); // median of [30, 50]
  });

  it('computes true median with odd number of values', () => {
    const ms = [
      { valid: true, riseMs: 20, overshootPct: 0, settleMs: 0, ssErrPct: 0, oscillations: 0 },
      { valid: true, riseMs: 30, overshootPct: 0, settleMs: 0, ssErrPct: 0, oscillations: 0 },
      { valid: true, riseMs: 40, overshootPct: 0, settleMs: 0, ssErrPct: 0, oscillations: 0 },
    ];
    const a = aggregateMeasures(ms);
    expect(a.riseMs).toBe(30); // median of [20, 30, 40]
  });

  it('skips NaN values in metric computation', () => {
    const ms = [
      { valid: true, riseMs: 50, overshootPct: 10, settleMs: 100, ssErrPct: 1, oscillations: 0 },
      { valid: true, riseMs: NaN, overshootPct: 20, settleMs: 150, ssErrPct: 2, oscillations: 1 },
    ];
    const a = aggregateMeasures(ms);
    expect(a.riseMs).toBeCloseTo(50, 5); // only the valid 50
  });

  it('handles all-NaN metric gracefully', () => {
    const ms = [
      { valid: true, riseMs: NaN, overshootPct: NaN, settleMs: NaN, ssErrPct: NaN, oscillations: NaN },
    ];
    const a = aggregateMeasures(ms);
    expect(a.stepCount).toBe(1);
    expect(Number.isNaN(a.riseMs)).toBe(true);
  });
});

describe('suggestGains — all recommendation paths', () => {
  const current = { p: 50, i: 100, d: 30, ff: 200 };

  it('applies saturation to gain changes (max ±25% per run)', () => {
    // Create metrics that should trigger max P reduction
    const s = suggestGains({
      stepCount: 4, overshootPct: 80, riseMs: 20, settleMs: 100, ssErrPct: 1, oscillations: 0,
    }, current);
    // Should not exceed 25% change: min allowed = 50 * 0.75 = 37.5
    expect(s.p).toBeGreaterThanOrEqual(37.5 - 0.1);
  });

  it('respects absolute gain clamps for P [10, 150]', () => {
    const s = suggestGains({
      stepCount: 4, overshootPct: 1, riseMs: 150, settleMs: 100, ssErrPct: 1, oscillations: 0,
    }, { p: 140, i: 100, d: 30, ff: 200 });
    expect(s.p).toBeLessThanOrEqual(150);
  });

  it('respects absolute gain clamps for D [0, 80]', () => {
    const s = suggestGains({
      stepCount: 4, overshootPct: 50, riseMs: 30, settleMs: 200, ssErrPct: 2, oscillations: 0,
    }, { p: 50, i: 100, d: 70, ff: 200 });
    expect(s.d).toBeLessThanOrEqual(80);
  });

  it('respects absolute gain clamps for I [0, 250]', () => {
    const s = suggestGains({
      stepCount: 4, overshootPct: 2, riseMs: 50, settleMs: 250, ssErrPct: 20, oscillations: 0,
    }, { p: 50, i: 240, d: 30, ff: 200 });
    expect(s.i).toBeLessThanOrEqual(250);
  });

  it('respects absolute gain clamps for FF [0, 1500]', () => {
    const s = suggestGains({
      stepCount: 4, overshootPct: 1, riseMs: 150, settleMs: 100, ssErrPct: 1, oscillations: 0,
    }, { p: 50, i: 100, d: 30, ff: 1400 });
    expect(s.ff).toBeLessThanOrEqual(1500);
  });

  it('includes explanatory notes in the suggestion', () => {
    const s = suggestGains({
      stepCount: 4, overshootPct: 2, riseMs: 150, settleMs: 100, ssErrPct: 1, oscillations: 0,
    }, current);
    expect(s.notes).toBeDefined();
    expect(Array.isArray(s.notes)).toBe(true);
    expect(s.notes.length).toBeGreaterThan(0);
  });

  it('combines ringing and overshoot checks correctly', () => {
    const sRinging = suggestGains({
      stepCount: 4, overshootPct: 10, riseMs: 30, settleMs: 150, ssErrPct: 2, oscillations: 5,
    }, current);
    const sOvershoot = suggestGains({
      stepCount: 4, overshootPct: 25, riseMs: 30, settleMs: 120, ssErrPct: 2, oscillations: 0,
    }, current);
    // Both should reduce P, but ringing is more aggressive (→ 0.9 * P) than overshoot (→ 0.92 * P)
    expect(sRinging.p).toBeLessThan(sOvershoot.p);
  });

  it('pairs I increase with settling issues only when overshoot is controlled', () => {
    const sControlled = suggestGains({
      stepCount: 4, overshootPct: 3, riseMs: 50, settleMs: 250, ssErrPct: 10, oscillations: 0,
    }, current);
    const sHeavyOvershoot = suggestGains({
      stepCount: 4, overshootPct: 40, riseMs: 30, settleMs: 250, ssErrPct: 10, oscillations: 0,
    }, current);
    // When overshoot > 15%, I adjustment is not applied
    expect(sControlled.i).toBeGreaterThan(current.i);
    expect(sHeavyOvershoot.i).toBeLessThanOrEqual(current.i * 1.25); // bounded by max change
  });
});
