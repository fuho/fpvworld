//! Native port of `frontend/src/autotune.js` step-response measurement.
//!
//! Consumes blackbox frames (`BbFrame`: `setpoint` vs `gyro` per axis, deg/s,
//! BF order [roll, pitch, yaw]), finds step-like setpoint transitions, and
//! measures the gyro response to each: rise time (10%->90%), overshoot %,
//! settle time, steady-state error %, oscillation count.
//!
//! This is a faithful 1:1 port of the JS analyzer's `findSteps` / `measureStep`
//! / `aggregateMeasures` so the headless tuner optimizes against the SAME
//! metric the in-app Step-Response view shows. The thresholds match the JS
//! `DEFAULTS` exactly (see the design doc, §1.2).

use crate::blackbox::BbFrame;

/// Axis indices in BF order.
pub const AXES: [&str; 3] = ["roll", "pitch", "yaw"];

/// Detection/measurement tunables, in deg/s and seconds. Mirrors the JS
/// `DEFAULTS` object byte-for-byte.
#[derive(Debug, Clone, Copy)]
pub struct AnalysisOpts {
    /// A setpoint jump this large (deg/s) counts as a step.
    pub min_step_deg_s: f64,
    /// Pre-step baseline window (s).
    pub pre_window_s: f64,
    /// Window over which the jump must occur (s) — also the rc-smoothing skip.
    pub edge_window_s: f64,
    /// How long after the edge we watch the response (s).
    pub analysis_window_s: f64,
    /// Post-edge setpoint must stay within this of target (deg/s).
    pub flat_tolerance_deg_s: f64,
    /// +/- band (fraction) for settling time.
    pub settle_band: f64,
    /// Merge edges closer than this (s) into one event.
    pub max_step_gap_s: f64,
}

impl Default for AnalysisOpts {
    fn default() -> Self {
        Self {
            min_step_deg_s: 60.0,
            pre_window_s: 0.03,
            edge_window_s: 0.04,
            analysis_window_s: 0.35,
            flat_tolerance_deg_s: 40.0,
            settle_band: 0.05,
            max_step_gap_s: 0.05,
        }
    }
}

/// Parallel arrays for one axis pulled from the frames.
#[derive(Debug, Clone)]
pub struct AxisTrace {
    pub t: Vec<f64>,
    pub sp: Vec<f64>,
    pub gyro: Vec<f64>,
}

/// Pull one axis (0=roll, 1=pitch, 2=yaw) out of the raw frames.
pub fn extract_axis_trace(frames: &[BbFrame], axis: usize) -> AxisTrace {
    let mut t = Vec::with_capacity(frames.len());
    let mut sp = Vec::with_capacity(frames.len());
    let mut gyro = Vec::with_capacity(frames.len());
    for f in frames {
        t.push(f.time_s);
        sp.push(f.setpoint[axis]);
        gyro.push(f.gyro[axis]);
    }
    AxisTrace { t, sp, gyro }
}

/// Index of the first sample at or after time `tt`, searching from `from`.
fn index_at_time(t: &[f64], tt: f64, from: usize) -> usize {
    let mut i = from;
    while i < t.len() {
        if t[i] >= tt {
            return i;
        }
        i += 1;
    }
    t.len().saturating_sub(1)
}

fn mean_range(arr: &[f64], i0: usize, i1: usize) -> f64 {
    let lo = i0.min(arr.len().saturating_sub(1));
    let hi = i1.min(arr.len().saturating_sub(1));
    let mut s = 0.0;
    let mut n = 0usize;
    let mut i = lo;
    while i <= hi {
        s += arr[i];
        n += 1;
        i += 1;
    }
    if n > 0 {
        s / n as f64
    } else {
        f64::NAN
    }
}

fn median(xs: &[f64]) -> f64 {
    let mut v: Vec<f64> = xs.iter().copied().filter(|x| x.is_finite()).collect();
    if v.is_empty() {
        return f64::NAN;
    }
    v.sort_by(|a, b| a.partial_cmp(b).unwrap());
    let m = v.len() / 2;
    if v.len() % 2 == 1 {
        v[m]
    } else {
        (v[m - 1] + v[m]) / 2.0
    }
}

/// A detected step-and-hold transition.
#[derive(Debug, Clone, Copy)]
pub struct StepDescriptor {
    pub index: usize,
    pub t_start: f64,
    pub before: f64,
    pub gyro_before: f64,
    pub target: f64,
    pub win_end: usize,
}

/// Find step-like setpoint transitions in a trace. Direct port of `findSteps`.
pub fn find_steps(trace: &AxisTrace, o: &AnalysisOpts) -> Vec<StepDescriptor> {
    let AxisTrace { t, sp, gyro } = trace;
    let mut steps = Vec::new();
    let mut last_edge_t = f64::NEG_INFINITY;
    for i in 1..t.len() {
        let j_start = index_at_time(t, t[i] - o.edge_window_s, 0);
        let jump = sp[i] - sp[j_start];
        if jump.abs() < o.min_step_deg_s {
            continue;
        }
        if t[i] - last_edge_t < o.max_step_gap_s {
            continue;
        }

        let pre_start = index_at_time(t, t[j_start] - o.pre_window_s, 0);
        let before = mean_range(sp, pre_start, j_start);
        let gyro_before = mean_range(gyro, pre_start, j_start);

        let settle_start = index_at_time(t, t[i] + o.edge_window_s, i);
        let win_end = index_at_time(t, t[i] + o.analysis_window_s, i);
        if win_end <= settle_start + 2 {
            continue;
        }
        let target = mean_range(sp, settle_start, win_end);

        let mut held = true;
        let mut k = settle_start;
        while k <= win_end {
            if (sp[k] - target).abs() > o.flat_tolerance_deg_s {
                held = false;
                break;
            }
            k += 1;
        }
        if !held {
            continue;
        }
        if (target - before).abs() < o.min_step_deg_s {
            continue;
        }

        steps.push(StepDescriptor {
            index: i,
            t_start: t[i],
            before,
            gyro_before,
            target,
            win_end,
        });
        last_edge_t = t[i];
    }
    steps
}

/// One step's measured response.
#[derive(Debug, Clone, Copy)]
pub struct StepMetrics {
    pub valid: bool,
    pub commanded: f64,
    pub rise_ms: f64,
    pub overshoot_pct: f64,
    pub settle_ms: f64,
    pub ss_err_pct: f64,
    pub oscillations: f64,
}

impl StepMetrics {
    fn invalid() -> Self {
        Self {
            valid: false,
            commanded: f64::NAN,
            rise_ms: f64::NAN,
            overshoot_pct: f64::NAN,
            settle_ms: f64::NAN,
            ss_err_pct: f64::NAN,
            oscillations: f64::NAN,
        }
    }
}

/// Measure one step's response. Direct port of `measureStep`.
pub fn measure_step(trace: &AxisTrace, step: &StepDescriptor, o: &AnalysisOpts) -> StepMetrics {
    let AxisTrace { t, gyro, .. } = trace;
    let commanded = step.target - step.gyro_before;
    if commanded.abs() < o.min_step_deg_s {
        return StepMetrics::invalid();
    }

    // Normalized response: 0 at the pre-step gyro, 1 at the commanded target.
    let mut r = Vec::new();
    let mut tt = Vec::new();
    let mut i = step.index;
    while i <= step.win_end {
        r.push((gyro[i] - step.gyro_before) / commanded);
        tt.push(t[i] - step.t_start);
        i += 1;
    }

    // Rise time: first crossing of 0.1 to first crossing of 0.9.
    let mut t10 = f64::NAN;
    let mut t90 = f64::NAN;
    for k in 0..r.len() {
        if t10.is_nan() && r[k] >= 0.1 {
            t10 = tt[k];
        }
        if t90.is_nan() && r[k] >= 0.9 {
            t90 = tt[k];
            break;
        }
    }
    let rise_ms = if t10.is_finite() && t90.is_finite() {
        (t90 - t10) * 1000.0
    } else {
        f64::NAN
    };

    // Overshoot: peak beyond the target, as a % of the commanded change.
    let peak = r.iter().copied().fold(f64::NEG_INFINITY, f64::max);
    let overshoot_pct = if peak > 1.0 { (peak - 1.0) * 100.0 } else { 0.0 };

    // Settling: last time outside the +/- band, relative to step start.
    let mut settle_s = 0.0;
    for k in 0..r.len() {
        if (r[k] - 1.0).abs() > o.settle_band {
            settle_s = tt[k];
        }
    }
    let settle_ms = settle_s * 1000.0;

    // Steady-state error: how far the tail sits from the target.
    let tail_start = ((r.len() as f64) * 0.8).floor() as usize;
    let ss_err_pct = (mean_range(&r, tail_start, r.len().saturating_sub(1)) - 1.0).abs() * 100.0;

    // Ringing: sign changes of the error (r-1) after first reaching 0.9.
    let mut oscillations = 0.0;
    let mut started = false;
    let mut prev_sign = 0.0;
    for k in 0..r.len() {
        if !started {
            if r[k] >= 0.9 {
                started = true;
            } else {
                continue;
            }
        }
        let sign = (r[k] - 1.0).signum() * if (r[k] - 1.0) == 0.0 { 0.0 } else { 1.0 };
        if sign != 0.0 && prev_sign != 0.0 && sign != prev_sign {
            oscillations += 1.0;
        }
        if sign != 0.0 {
            prev_sign = sign;
        }
    }

    StepMetrics {
        valid: true,
        commanded,
        rise_ms,
        overshoot_pct,
        settle_ms,
        ss_err_pct,
        oscillations,
    }
}

/// Robust per-axis summary (medians of the valid steps). Mirrors
/// `aggregateMeasures`.
#[derive(Debug, Clone, Copy, Default)]
pub struct AxisSummary {
    pub step_count: usize,
    pub rise_ms: f64,
    pub overshoot_pct: f64,
    pub settle_ms: f64,
    pub ss_err_pct: f64,
    pub oscillations: f64,
}

pub fn aggregate_measures(measures: &[StepMetrics]) -> AxisSummary {
    let valid: Vec<&StepMetrics> = measures.iter().filter(|m| m.valid).collect();
    if valid.is_empty() {
        return AxisSummary::default();
    }
    let pick = |f: &dyn Fn(&StepMetrics) -> f64| -> f64 {
        let vals: Vec<f64> = valid.iter().map(|m| f(m)).filter(|x| x.is_finite()).collect();
        median(&vals)
    };
    AxisSummary {
        step_count: valid.len(),
        rise_ms: pick(&|m| m.rise_ms),
        overshoot_pct: pick(&|m| m.overshoot_pct),
        settle_ms: pick(&|m| m.settle_ms),
        ss_err_pct: pick(&|m| m.ss_err_pct),
        oscillations: pick(&|m| m.oscillations),
    }
}

/// Full per-axis analysis of a flight: extract -> find steps -> measure ->
/// aggregate. Returns one summary per axis (roll, pitch, yaw).
pub fn analyze_axes(frames: &[BbFrame], o: &AnalysisOpts) -> [AxisSummary; 3] {
    let mut out = [AxisSummary::default(); 3];
    for axis in 0..3 {
        let trace = extract_axis_trace(frames, axis);
        let steps = find_steps(&trace, o);
        let measures: Vec<StepMetrics> = steps.iter().map(|s| measure_step(&trace, s, o)).collect();
        out[axis] = aggregate_measures(&measures);
    }
    out
}

#[cfg(test)]
mod tests {
    use super::*;

    /// Build a synthetic axis trace from a function gyro(t), with a setpoint
    /// that steps from 0 to `target` at t=0.5 s. Sampled at 1 kHz over 1.0 s.
    fn synth_frames(target: f64, gyro_fn: impl Fn(f64) -> f64) -> Vec<BbFrame> {
        let dt = 0.001;
        let n = 1000;
        let step_t = 0.5;
        let mut frames = Vec::with_capacity(n);
        for i in 0..n {
            let t = i as f64 * dt;
            let sp = if t >= step_t { target } else { 0.0 };
            // Put the step on the ROLL axis (index 0); leave others at 0.
            let mut f = BbFrame::default();
            f.time_s = t;
            f.setpoint = [sp, 0.0, 0.0];
            f.gyro = [if t >= step_t { gyro_fn(t - step_t) } else { 0.0 }, 0.0, 0.0];
            frames.push(f);
        }
        frames
    }

    #[test]
    fn measures_rise_time_of_a_clean_first_order_step() {
        // A first-order rise to `target` with time constant tau. The 10%->90%
        // rise of a first-order system is tau * ln(9) ~= 2.197*tau.
        let target = 300.0;
        let tau = 0.020; // 20 ms
        let frames = synth_frames(target, |dt| target * (1.0 - (-dt / tau).exp()));
        let opts = AnalysisOpts::default();
        let summary = analyze_axes(&frames, &opts)[0];
        assert!(summary.step_count >= 1, "must detect the step");
        let expected_rise_ms = tau * 9.0_f64.ln() * 1000.0; // ~43.9 ms
        assert!(
            (summary.rise_ms - expected_rise_ms).abs() < 5.0,
            "rise {} ms should be ~{:.1} ms",
            summary.rise_ms,
            expected_rise_ms
        );
        // A pure first-order rise never overshoots.
        assert!(summary.overshoot_pct < 1.0, "no overshoot expected, got {}", summary.overshoot_pct);
        // And it settles cleanly with ~0 steady-state error.
        assert!(summary.ss_err_pct < 2.0, "tail should sit on target, got {}", summary.ss_err_pct);
    }

    #[test]
    fn measures_overshoot_of_an_underdamped_step() {
        // A damped sinusoid that overshoots ~16% (zeta ~= 0.5).
        let target = 200.0;
        let zeta = 0.5_f64;
        let wn = 2.0 * std::f64::consts::PI * 25.0; // 25 Hz natural freq
        let wd = wn * (1.0 - zeta * zeta).sqrt();
        let frames = synth_frames(target, |dt| {
            let env = (-zeta * wn * dt).exp();
            target * (1.0 - env * ((wd * dt).cos() + (zeta * wn / wd) * (wd * dt).sin()))
        });
        let opts = AnalysisOpts::default();
        let summary = analyze_axes(&frames, &opts)[0];
        assert!(summary.step_count >= 1, "must detect the step");
        // Theoretical overshoot for zeta=0.5 is exp(-pi*zeta/sqrt(1-zeta^2)) ~= 16.3%.
        let theoretical = (-std::f64::consts::PI * zeta / (1.0 - zeta * zeta).sqrt()).exp() * 100.0;
        assert!(
            (summary.overshoot_pct - theoretical).abs() < 4.0,
            "overshoot {} should be ~{:.1}%",
            summary.overshoot_pct,
            theoretical
        );
    }

    #[test]
    fn measures_steady_state_error_when_gyro_undershoots_target() {
        // Gyro rises but only reaches 80% of target (I-term too low style).
        let target = 300.0;
        let tau = 0.015;
        let frames = synth_frames(target, |dt| 0.8 * target * (1.0 - (-dt / tau).exp()));
        let opts = AnalysisOpts::default();
        let summary = analyze_axes(&frames, &opts)[0];
        assert!(summary.step_count >= 1, "must detect the step");
        // Tail sits at 80% of target -> ~20% steady-state error.
        assert!(
            (summary.ss_err_pct - 20.0).abs() < 3.0,
            "ss error {} should be ~20%",
            summary.ss_err_pct
        );
    }

    #[test]
    fn ignores_sub_threshold_jumps() {
        // A 40 deg/s step is below the 60 deg/s detection threshold.
        let frames = synth_frames(40.0, |_dt| 40.0);
        let summary = analyze_axes(&frames, &AnalysisOpts::default())[0];
        assert_eq!(summary.step_count, 0, "40 deg/s step must be ignored");
    }
}
