//! Headless PID tuner for the FPV physics core.
//!
//! Pipeline:
//!   1. Spawn a drone (from JSON or a preset) in an empty world, optionally
//!      with wind, airborne in Acro + Air Mode.
//!   2. Fly a deterministic scripted step-response program (the maneuver shapes
//!      mirror `frontend/src/autotune-runner.js`: level/punch, then yaw, roll,
//!      pitch step sequences).
//!   3. Measure step-response metrics from the blackbox frames
//!      (`crate::analysis`).
//!   4. Score the metrics against a weighted objective and minimize P/I/D/FF
//!      for all three axes with a deterministic Nelder-Mead simplex, clamped to
//!      the Betaflight ranges (P[10,150], I[0,250], D[0,80], FF[0,1500]).
//!
//! Everything is native (non-WASM): it uses `crate::simulation::Simulation`
//! directly. Determinism comes from a fixed dt, a fixed seed inside the engine,
//! and a piecewise-constant stick program sampled on the physics clock.

use crate::analysis::{analyze_axes, AnalysisOpts, AxisSummary};
use crate::controller::ControllerInput;
use crate::drone::DroneConfig;
use crate::pid::{PidConfig, PidProfile};
use crate::simulation::Simulation;

/// Betaflight clamp ranges, in configurator units.
pub const P_RANGE: (f64, f64) = (10.0, 150.0);
pub const I_RANGE: (f64, f64) = (0.0, 250.0);
pub const D_RANGE: (f64, f64) = (0.0, 80.0);
pub const FF_RANGE: (f64, f64) = (0.0, 1500.0);

/// Fixed physics timestep for the tuner (1 kHz FC loop).
pub const TUNER_DT: f64 = 0.001;

// ── Scripted maneuver (mirrors autotune-runner.js) ──────────────────────────

const PHASE_S: f64 = 0.45;
const SETTLE_S: f64 = 0.5;
const AMPLITUDE: f64 = 0.5;
const HOVER_THROTTLE: f64 = 0.55;
const PUNCH_THROTTLE: f64 = 0.95;
const LOW_THROTTLE: f64 = 0.18;

#[derive(Debug, Clone, Copy)]
struct Phase {
    t_end: f64,
    roll: f64,
    pitch: f64,
    yaw: f64,
    throttle: f64,
}

/// Piecewise-constant stick program. Same order as `buildTestSchedule`:
/// level, punch, cut, punch, yaw steps, level, punch, level, roll steps,
/// pitch steps.
struct Schedule {
    phases: Vec<Phase>,
    total_s: f64,
}

fn build_schedule() -> Schedule {
    let mut phases: Vec<Phase> = Vec::new();
    let mut t = 0.0;

    let push = |phases: &mut Vec<Phase>,
                    t: &mut f64,
                    dur: f64,
                    roll: f64,
                    pitch: f64,
                    yaw: f64,
                    throttle: f64| {
        *t += dur;
        phases.push(Phase {
            t_end: *t,
            roll,
            pitch,
            yaw,
            throttle,
        });
    };

    let level = |p: &mut Vec<Phase>, t: &mut f64| {
        push(p, t, SETTLE_S, 0.0, 0.0, 0.0, HOVER_THROTTLE)
    };
    let punch = |p: &mut Vec<Phase>, t: &mut f64| {
        push(p, t, PHASE_S, 0.0, 0.0, 0.0, PUNCH_THROTTLE)
    };
    let cut = |p: &mut Vec<Phase>, t: &mut f64| {
        push(p, t, PHASE_S, 0.0, 0.0, 0.0, LOW_THROTTLE)
    };
    // axis: 0=roll, 1=pitch, 2=yaw — settle, +amp, center, -amp, center.
    let axis_steps = |p: &mut Vec<Phase>, t: &mut f64, axis: usize| {
        let v = |a: usize, amp: f64| -> (f64, f64, f64) {
            match a {
                0 => (amp, 0.0, 0.0),
                1 => (0.0, amp, 0.0),
                _ => (0.0, 0.0, amp),
            }
        };
        push(p, t, SETTLE_S, 0.0, 0.0, 0.0, HOVER_THROTTLE);
        let (r, pi, y) = v(axis, AMPLITUDE);
        push(p, t, PHASE_S, r, pi, y, HOVER_THROTTLE);
        push(p, t, PHASE_S, 0.0, 0.0, 0.0, HOVER_THROTTLE);
        let (r, pi, y) = v(axis, -AMPLITUDE);
        push(p, t, PHASE_S, r, pi, y, HOVER_THROTTLE);
        push(p, t, PHASE_S, 0.0, 0.0, 0.0, HOVER_THROTTLE);
    };

    level(&mut phases, &mut t);
    punch(&mut phases, &mut t);
    cut(&mut phases, &mut t);
    punch(&mut phases, &mut t);
    axis_steps(&mut phases, &mut t, 2); // yaw
    level(&mut phases, &mut t);
    punch(&mut phases, &mut t);
    level(&mut phases, &mut t);
    axis_steps(&mut phases, &mut t, 0); // roll
    axis_steps(&mut phases, &mut t, 1); // pitch

    Schedule {
        phases,
        total_s: t,
    }
}

fn sample(schedule: &Schedule, t: f64) -> (f64, f64, f64, f64) {
    for p in &schedule.phases {
        if t < p.t_end {
            return (p.roll, p.pitch, p.yaw, p.throttle);
        }
    }
    (0.0, 0.0, 0.0, 0.0)
}

// ── Flight harness ──────────────────────────────────────────────────────────

/// Optional steady wind (m/s) along world +x for the `--wind` flag.
#[derive(Debug, Clone, Copy)]
pub struct WindSpec {
    pub steady: [f64; 3],
    pub turbulence_sigma: [f64; 3],
    pub turbulence_tau: [f64; 3],
}

/// A moderate but non-trivial weather: a steady breeze plus light turbulence.
/// Deterministic — the wind field is seeded inside the engine.
pub fn default_wind() -> WindSpec {
    WindSpec {
        steady: [4.0, 0.0, 0.0],
        turbulence_sigma: [1.0, 1.0, 0.5],
        turbulence_tau: [1.0, 1.0, 1.0],
    }
}

/// Fly the scripted program once with the given config and return the
/// per-axis step-response summaries [roll, pitch, yaw].
pub fn fly_and_measure(config: &DroneConfig, wind: Option<WindSpec>) -> [AxisSummary; 3] {
    let mut sim = Simulation::new();
    if let Some(w) = wind {
        sim.set_wind(glam::DVec3::from(w.steady));
        sim.set_wind_turbulence(
            glam::DVec3::from(w.turbulence_sigma),
            glam::DVec3::from(w.turbulence_tau),
        );
    }
    let drone_id = sim.add_drone(config.clone());
    let ctrl = sim.add_controller();
    sim.bind_controller(ctrl, drone_id);

    {
        let drone = sim.get_drone_mut(drone_id).unwrap();
        // Spawn airborne well clear of the terrain so ground contact never
        // perturbs the rate-loop step response, and freeze crashes (god mode).
        drone.set_position(glam::DVec3::new(0.0, 0.0, 50.0));
        drone.set_god_mode(true);
        drone.arm();
        let mut st = drone.get_state().clone();
        st.on_ground = false;
        drone.engine.set_state(st);
    }

    let schedule = build_schedule();
    let steps = (schedule.total_s / TUNER_DT).ceil() as usize;
    for k in 0..steps {
        let t = k as f64 * TUNER_DT;
        let (roll, pitch, yaw, throttle) = sample(&schedule, t);
        sim.set_controller_input(
            ctrl,
            ControllerInput {
                throttle: throttle as f32,
                yaw: yaw as f32,
                pitch: pitch as f32,
                roll: roll as f32,
                armed: true,
                aux1: 1.0, // Acro
                aux2: 1.0, // Air Mode
            },
        );
        sim.step(TUNER_DT);
    }

    let drone = sim.get_drone(drone_id).unwrap();
    let frames = drone.engine.blackbox_frames();
    analyze_axes(frames, &AnalysisOpts::default())
}

// ── Objective ───────────────────────────────────────────────────────────────

/// Objective weights. Larger = the term matters more. Normalization constants
/// keep terms commensurate (a "typical bad" value maps to ~1.0).
#[derive(Debug, Clone, Copy)]
pub struct Weights {
    /// Weight on normalized rise time (tracking speed).
    pub rise: f64,
    /// Weight on overshoot %.
    pub overshoot: f64,
    /// Weight on settle time.
    pub settle: f64,
    /// Weight on steady-state error %.
    pub ss_err: f64,
    /// Weight on high-frequency D-term noise (oscillation count proxy).
    pub noise: f64,
    /// Penalty when an axis yields no clean steps (the gains made the craft
    /// untrackable / it tumbled): per-axis fixed cost.
    pub no_data_penalty: f64,
    // Normalizers (denominators) — a value equal to the normalizer scores 1.0.
    pub rise_norm_ms: f64,
    pub settle_norm_ms: f64,
    pub overshoot_norm_pct: f64,
    pub ss_err_norm_pct: f64,
}

impl Default for Weights {
    fn default() -> Self {
        // "Balanced": fast rise, ~5-10% overshoot tolerated, low noise.
        Self {
            rise: 1.0,
            overshoot: 1.0,
            settle: 1.0,
            ss_err: 1.0,
            noise: 0.5,
            no_data_penalty: 6.0,
            rise_norm_ms: 60.0,
            settle_norm_ms: 150.0,
            overshoot_norm_pct: 15.0,
            ss_err_norm_pct: 10.0,
        }
    }
}

impl Weights {
    /// "Racy / locked-in": weight tracking & stiffness up, tolerate noise.
    pub fn racy() -> Self {
        Self {
            rise: 2.5,
            overshoot: 0.6,
            settle: 1.5,
            ss_err: 1.2,
            noise: 0.15,
            ..Self::default()
        }
    }

    /// "Smooth / floaty": weight overshoot & noise down (penalize them hard),
    /// tolerate a softer/slower response.
    pub fn smooth() -> Self {
        Self {
            rise: 0.5,
            overshoot: 2.5,
            settle: 0.8,
            ss_err: 1.0,
            noise: 1.5,
            ..Self::default()
        }
    }

    pub fn named(name: &str) -> Option<Self> {
        match name {
            "balanced" => Some(Self::default()),
            "racy" => Some(Self::racy()),
            "smooth" => Some(Self::smooth()),
            _ => None,
        }
    }
}

/// Per-axis objective contribution from a step-response summary.
pub fn axis_cost(s: &AxisSummary, w: &Weights) -> f64 {
    if s.step_count == 0 {
        return w.no_data_penalty;
    }
    let norm = |v: f64, d: f64| if v.is_finite() { (v / d).max(0.0) } else { 1.0 };
    // Rise that couldn't be measured (NaN) is treated as a full-penalty miss.
    let rise = if s.rise_ms.is_finite() {
        norm(s.rise_ms, w.rise_norm_ms)
    } else {
        2.0
    };
    let overshoot = norm(s.overshoot_pct, w.overshoot_norm_pct);
    let settle = norm(s.settle_ms, w.settle_norm_ms);
    let ss_err = norm(s.ss_err_pct, w.ss_err_norm_pct);
    let noise = s.oscillations.max(0.0); // oscillation count as a noise proxy
    w.rise * rise
        + w.overshoot * overshoot
        + w.settle * settle
        + w.ss_err * ss_err
        + w.noise * noise
}

/// Total objective: sum of per-axis costs across roll, pitch, yaw.
pub fn objective(summaries: &[AxisSummary; 3], w: &Weights) -> f64 {
    summaries.iter().map(|s| axis_cost(s, w)).sum()
}

// ── Parameter vector <-> config ─────────────────────────────────────────────

/// 12-D parameter vector: [roll p,i,d,ff, pitch p,i,d,ff, yaw p,i,d,ff].
/// Yaw D is held at 0 (no propwash kickback on yaw — matches the presets and
/// the PID controller, which runs yaw with no D), so the optimizer never
/// touches it: index 11 is clamped to 0.
pub const N_PARAMS: usize = 12;

fn clamp_param(idx: usize, v: f64) -> f64 {
    let axis = idx / 4;
    let kind = idx % 4;
    let (lo, hi) = match kind {
        0 => P_RANGE,
        1 => I_RANGE,
        2 => D_RANGE,
        _ => FF_RANGE,
    };
    // Yaw D forced to zero.
    if axis == 2 && kind == 2 {
        return 0.0;
    }
    v.clamp(lo, hi)
}

pub fn config_to_params(cfg: &DroneConfig) -> [f64; N_PARAMS] {
    let p = &cfg.fc.pid;
    let pack = |c: &PidConfig| [c.p, c.i, c.d, c.ff];
    let mut out = [0.0; N_PARAMS];
    out[0..4].copy_from_slice(&pack(&p.roll));
    out[4..8].copy_from_slice(&pack(&p.pitch));
    out[8..12].copy_from_slice(&pack(&p.yaw));
    out
}

pub fn params_to_profile(params: &[f64; N_PARAMS]) -> PidProfile {
    let mk = |o: usize| PidConfig {
        p: clamp_param(o, params[o]),
        i: clamp_param(o + 1, params[o + 1]),
        d: clamp_param(o + 2, params[o + 2]),
        ff: clamp_param(o + 3, params[o + 3]),
    };
    PidProfile {
        roll: mk(0),
        pitch: mk(4),
        yaw: mk(8),
    }
}

/// Evaluate the objective for a parameter vector against a base config.
pub fn evaluate(
    base: &DroneConfig,
    params: &[f64; N_PARAMS],
    weights: &Weights,
    wind: Option<WindSpec>,
) -> f64 {
    let mut cfg = base.clone();
    cfg.fc.pid = params_to_profile(params);
    let summaries = fly_and_measure(&cfg, wind);
    objective(&summaries, weights)
}

// ── Nelder-Mead simplex (deterministic) ─────────────────────────────────────

/// Tuner result.
#[derive(Debug, Clone)]
pub struct TuneResult {
    pub best_params: [f64; N_PARAMS],
    pub best_objective: f64,
    pub start_objective: f64,
    pub iterations: usize,
    pub start_summaries: [AxisSummary; 3],
    pub best_summaries: [AxisSummary; 3],
}

/// Tuner configuration knobs (the `--iters` / `--tol` CLI surface).
#[derive(Debug, Clone, Copy)]
pub struct TuneOpts {
    pub max_iters: usize,
    pub tol: f64,
    pub wind: Option<WindSpec>,
}

impl Default for TuneOpts {
    fn default() -> Self {
        Self {
            max_iters: 120,
            tol: 1e-3,
            wind: None,
        }
    }
}

/// Run a deterministic Nelder-Mead minimization of the objective over the 12
/// PID parameters, starting from the base config's existing tune.
pub fn tune(base: &DroneConfig, weights: &Weights, opts: &TuneOpts) -> TuneResult {
    let start = config_to_params(base);
    let start_summaries = {
        let mut cfg = base.clone();
        cfg.fc.pid = params_to_profile(&start);
        fly_and_measure(&cfg, opts.wind)
    };
    let start_obj = objective(&start_summaries, weights);

    let eval = |p: &[f64; N_PARAMS]| evaluate(base, p, weights, opts.wind);

    // Build the initial simplex: N+1 vertices. Each non-base vertex perturbs
    // one parameter by a class-scaled step so the simplex spans the space.
    let step_for = |idx: usize| -> f64 {
        match idx % 4 {
            0 => 12.0,  // P
            1 => 20.0,  // I
            2 => 6.0,   // D
            _ => 120.0, // FF
        }
    };

    let mut simplex: Vec<[f64; N_PARAMS]> = Vec::with_capacity(N_PARAMS + 1);
    simplex.push(clamp_vec(&start));
    for i in 0..N_PARAMS {
        let mut v = start;
        v[i] += step_for(i);
        simplex.push(clamp_vec(&v));
    }

    let mut fvals: Vec<f64> = simplex.iter().map(&eval).collect();
    let mut iterations = 0usize;

    // Standard Nelder-Mead coefficients.
    let (alpha, gamma, rho, sigma) = (1.0, 2.0, 0.5, 0.5);

    while iterations < opts.max_iters {
        iterations += 1;
        // Order vertices by objective.
        let mut order: Vec<usize> = (0..simplex.len()).collect();
        order.sort_by(|&a, &b| fvals[a].partial_cmp(&fvals[b]).unwrap());
        let best = order[0];
        let worst = *order.last().unwrap();
        let second_worst = order[order.len() - 2];

        // Convergence: spread of objective values across the simplex.
        let spread = (fvals[worst] - fvals[best]).abs();
        if spread < opts.tol {
            break;
        }

        // Centroid of all but the worst.
        let mut centroid = [0.0; N_PARAMS];
        for (vi, vert) in simplex.iter().enumerate() {
            if vi == worst {
                continue;
            }
            for j in 0..N_PARAMS {
                centroid[j] += vert[j];
            }
        }
        for j in 0..N_PARAMS {
            centroid[j] /= (simplex.len() - 1) as f64;
        }

        // Reflection.
        let reflected = clamp_vec(&combine(&centroid, &simplex[worst], alpha));
        let f_ref = eval(&reflected);

        if f_ref < fvals[best] {
            // Expansion.
            let expanded = clamp_vec(&combine(&centroid, &simplex[worst], gamma));
            let f_exp = eval(&expanded);
            if f_exp < f_ref {
                simplex[worst] = expanded;
                fvals[worst] = f_exp;
            } else {
                simplex[worst] = reflected;
                fvals[worst] = f_ref;
            }
        } else if f_ref < fvals[second_worst] {
            simplex[worst] = reflected;
            fvals[worst] = f_ref;
        } else {
            // Contraction.
            let contracted = clamp_vec(&toward(&centroid, &simplex[worst], rho));
            let f_con = eval(&contracted);
            if f_con < fvals[worst] {
                simplex[worst] = contracted;
                fvals[worst] = f_con;
            } else {
                // Shrink toward the best vertex.
                let best_v = simplex[best];
                for vi in 0..simplex.len() {
                    if vi == best {
                        continue;
                    }
                    simplex[vi] = clamp_vec(&toward(&best_v, &simplex[vi], sigma));
                    fvals[vi] = eval(&simplex[vi]);
                }
            }
        }
    }

    // Pick the best vertex.
    let mut best = 0;
    for i in 1..fvals.len() {
        if fvals[i] < fvals[best] {
            best = i;
        }
    }
    let best_params = clamp_vec(&simplex[best]);
    let best_summaries = {
        let mut cfg = base.clone();
        cfg.fc.pid = params_to_profile(&best_params);
        fly_and_measure(&cfg, opts.wind)
    };

    TuneResult {
        best_params,
        best_objective: fvals[best],
        start_objective: start_obj,
        iterations,
        start_summaries,
        best_summaries,
    }
}

/// centroid + coeff * (centroid - worst): reflection/expansion direction.
fn combine(centroid: &[f64; N_PARAMS], worst: &[f64; N_PARAMS], coeff: f64) -> [f64; N_PARAMS] {
    let mut out = [0.0; N_PARAMS];
    for j in 0..N_PARAMS {
        out[j] = centroid[j] + coeff * (centroid[j] - worst[j]);
    }
    out
}

/// Move `point` toward `anchor` by `coeff`: contraction/shrink.
fn toward(anchor: &[f64; N_PARAMS], point: &[f64; N_PARAMS], coeff: f64) -> [f64; N_PARAMS] {
    let mut out = [0.0; N_PARAMS];
    for j in 0..N_PARAMS {
        out[j] = anchor[j] + coeff * (point[j] - anchor[j]);
    }
    out
}

fn clamp_vec(v: &[f64; N_PARAMS]) -> [f64; N_PARAMS] {
    let mut out = [0.0; N_PARAMS];
    for j in 0..N_PARAMS {
        out[j] = clamp_param(j, v[j]);
    }
    out
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::presets::micro_whoop::create_micro_whoop_config;

    #[test]
    fn schedule_is_deterministic_and_nonempty() {
        let a = build_schedule();
        let b = build_schedule();
        assert_eq!(a.phases.len(), b.phases.len());
        assert!(a.total_s > 5.0, "the program should run several seconds");
        // Sampling is piecewise-constant and stable.
        assert_eq!(sample(&a, 0.1), sample(&b, 0.1));
    }

    #[test]
    fn flight_produces_clean_steps() {
        // The scripted flight on a real preset must yield measurable steps on
        // at least the roll/pitch axes — otherwise the whole tuner is blind.
        let cfg = create_micro_whoop_config();
        let summaries = fly_and_measure(&cfg, None);
        let total_steps: usize = summaries.iter().map(|s| s.step_count).sum();
        assert!(
            total_steps >= 2,
            "scripted flight should find clean steps, got {total_steps}"
        );
    }

    #[test]
    fn flight_is_deterministic() {
        let cfg = create_micro_whoop_config();
        let a = fly_and_measure(&cfg, None);
        let b = fly_and_measure(&cfg, None);
        for axis in 0..3 {
            assert_eq!(a[axis].step_count, b[axis].step_count);
            // Bit-identical metrics across runs (fixed seed, fixed dt).
            assert_eq!(a[axis].rise_ms.to_bits(), b[axis].rise_ms.to_bits());
        }
    }

    #[test]
    fn clamps_keep_params_in_bf_range() {
        let mut v = [0.0; N_PARAMS];
        for i in 0..N_PARAMS {
            v[i] = 99999.0;
        }
        let clamped = clamp_vec(&v);
        assert_eq!(clamped[0], P_RANGE.1);
        assert_eq!(clamped[1], I_RANGE.1);
        assert_eq!(clamped[2], D_RANGE.1);
        assert_eq!(clamped[3], FF_RANGE.1);
        assert_eq!(clamped[10], 0.0, "yaw D must be forced to 0");
    }

    #[test]
    fn smoke_tuning_reduces_objective_on_micro_whoop() {
        // The headline guarantee: tuning must not make a drone worse, and on a
        // mistuned preset it should measurably improve the objective.
        let cfg = create_micro_whoop_config();
        let weights = Weights::default();
        let opts = TuneOpts {
            max_iters: 25,
            tol: 1e-3,
            wind: None,
        };
        let result = tune(&cfg, &weights, &opts);
        assert!(
            result.best_objective <= result.start_objective + 1e-9,
            "tuning must never increase the objective: {} -> {}",
            result.start_objective,
            result.best_objective
        );
        // The starting tune isn't optimal, so we expect a real reduction.
        assert!(
            result.best_objective < result.start_objective,
            "expected the objective to drop, {} -> {}",
            result.start_objective,
            result.best_objective
        );
    }
}
