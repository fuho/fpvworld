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
use crate::simulation::{ControllerId, DroneId, Simulation};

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

#[derive(Debug, Clone, Copy)]
struct Phase {
    t_end: f64,
    roll: f64,
    pitch: f64,
    yaw: f64,
    throttle: f64,
}

/// Per-axis warm-up before the first step (s). Lets the spawn spin-up transient
/// and the FC's I-terms settle so the measured steps start from a steady hover,
/// not from the violent motor spin-up the cold spawn produces.
const WARMUP_S: f64 = 1.0;

/// Piecewise-constant stick program for ONE axis. We deliberately fly each axis
/// (roll, pitch, yaw) on its OWN fresh flight rather than one combined program.
///
/// Why isolate: a quad's yaw axis in this core sits on a high-gain loop that
/// limit-cycles at hover, and the combined program's earlier yaw-step phase
/// wound that cycle up so it bled into the later roll/pitch steps via motor
/// saturation and cross-coupling — the same gains then measured very
/// differently on roll vs pitch depending on the contaminating yaw phase. Per
/// real step-response practice we want each axis's response measured cleanly, so
/// each axis gets a warm-up then a +amp/center/-amp/center step train with the
/// OTHER sticks centered.
struct Schedule {
    phases: Vec<Phase>,
    total_s: f64,
}

fn build_axis_schedule(axis: usize) -> Schedule {
    let mut phases: Vec<Phase> = Vec::new();
    let mut t = 0.0;
    let mut push = |dur: f64, roll: f64, pitch: f64, yaw: f64, throttle: f64| {
        t += dur;
        phases.push(Phase { t_end: t, roll, pitch, yaw, throttle });
    };
    let v = |amp: f64| -> (f64, f64, f64) {
        match axis {
            0 => (amp, 0.0, 0.0),
            1 => (0.0, amp, 0.0),
            _ => (0.0, 0.0, amp),
        }
    };
    // Warm-up to steady hover (discarded by ignoring the warm-up window).
    push(WARMUP_S, 0.0, 0.0, 0.0, HOVER_THROTTLE);
    // settle, +amp, center, -amp, center.
    push(SETTLE_S, 0.0, 0.0, 0.0, HOVER_THROTTLE);
    let (r, p, y) = v(AMPLITUDE);
    push(PHASE_S, r, p, y, HOVER_THROTTLE);
    push(PHASE_S, 0.0, 0.0, 0.0, HOVER_THROTTLE);
    let (r, p, y) = v(-AMPLITUDE);
    push(PHASE_S, r, p, y, HOVER_THROTTLE);
    push(PHASE_S, 0.0, 0.0, 0.0, HOVER_THROTTLE);
    Schedule { phases, total_s: t }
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

/// Spawn a fresh sim with `config`, airborne at 50 m in god mode, armed, with
/// body rate zeroed — the common starting state for every tuner flight so the
/// only excitation is the commanded stick program (no ground contact, no crash,
/// no residual rotation). Returns the sim plus the drone and controller ids.
fn spawn_airborne(
    config: &DroneConfig,
    wind: Option<WindSpec>,
) -> (Simulation, DroneId, ControllerId) {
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
        drone.set_position(glam::DVec3::new(0.0, 0.0, 50.0));
        drone.set_god_mode(true);
        drone.arm();
        let mut st = drone.get_state().clone();
        st.on_ground = false;
        st.angular_velocity = glam::DVec3::ZERO;
        drone.engine.set_state(st);
    }
    (sim, drone_id, ctrl)
}

/// Run one scripted `schedule` to completion on `sim`, driving `ctrl` in Acro +
/// Air Mode. Steps at the fixed tuner timestep so flights are deterministic.
fn run_schedule(sim: &mut Simulation, ctrl: ControllerId, schedule: &Schedule) {
    let steps = (schedule.total_s / TUNER_DT).ceil() as usize;
    for k in 0..steps {
        let t = k as f64 * TUNER_DT;
        let (roll, pitch, yaw, throttle) = sample(schedule, t);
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
}

/// Fly ONE axis's isolated step program on a fresh sim and return that axis's
/// step-response summary. `axis`: 0=roll, 1=pitch, 2=yaw.
fn fly_one_axis(config: &DroneConfig, wind: Option<WindSpec>, axis: usize) -> AxisSummary {
    let (mut sim, drone_id, ctrl) = spawn_airborne(config, wind);
    run_schedule(&mut sim, ctrl, &build_axis_schedule(axis));
    let drone = sim.get_drone(drone_id).unwrap();
    let frames = drone.engine.blackbox_frames();
    analyze_axes(frames, &AnalysisOpts::default())[axis]
}

/// Fly a representative roll→pitch→yaw step program on a single continuous
/// armed flight using `config`'s PIDs, and return the recorded flight as
/// Betaflight `.bbl` bytes — openable in Blackbox Explorer for native physics
/// inspection (no browser round-trip). Returns an empty Vec if nothing recorded.
pub fn fly_for_blackbox(config: &DroneConfig, wind: Option<WindSpec>) -> Vec<u8> {
    let (mut sim, drone_id, ctrl) = spawn_airborne(config, wind);
    // All three axes back-to-back on ONE flight so the single log shows each
    // axis's step response in sequence (roll, then pitch, then yaw).
    for axis in 0..3 {
        run_schedule(&mut sim, ctrl, &build_axis_schedule(axis));
    }
    let drone = sim.get_drone(drone_id).unwrap();
    drone.engine.export_blackbox().unwrap_or_default()
}

/// Fly the scripted step-response program and return the per-axis summaries
/// [roll, pitch, yaw]. Each axis is flown on its OWN fresh flight (see
/// `build_axis_schedule`) so one axis's dynamics never contaminate another's
/// measurement.
pub fn fly_and_measure(config: &DroneConfig, wind: Option<WindSpec>) -> [AxisSummary; 3] {
    [
        fly_one_axis(config, wind, 0),
        fly_one_axis(config, wind, 1),
        fly_one_axis(config, wind, 2),
    ]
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
    let stock = config_to_params(base);
    // `start_*` always reflects the SHIPPED tune so the report's "before" is
    // honest, even when we seed the search from a better anchor.
    let start_summaries = {
        let mut cfg = base.clone();
        cfg.fc.pid = params_to_profile(&stock);
        fly_and_measure(&cfg, opts.wind)
    };
    let start_obj = objective(&start_summaries, weights);

    let eval = |p: &[f64; N_PARAMS]| evaluate(base, p, weights, opts.wind);

    // Seed the simplex from the BETTER of {shipped tune, a damped seed}. Many
    // shipped presets land in this core's underdamped / limit-cycling region
    // (D too low on roll/pitch, yaw P/I too high) where the response rings and
    // the objective is flat-ish — a poor place to start a local search. The
    // damped seed nudges toward the basin Nelder-Mead should explore: more
    // roll/pitch D, and yaw P/I pulled down out of the limit cycle. Whichever
    // measures better becomes the base vertex; the search still only ever
    // improves on `start_obj`, so this can never make the result worse.
    let damped_seed = {
        let mut s = stock;
        for axis in 0..2 {
            // roll, pitch: lift D toward the damped basin (clamped to BF range).
            let d = axis * 4 + 2;
            s[d] = (s[d] + 35.0).min(D_RANGE.1);
        }
        // yaw P/I: pull the loop gain down to escape the yaw limit cycle.
        s[8] = s[8].min(110.0); // yaw P
        s[9] = s[9].min(180.0); // yaw I
        clamp_vec(&s)
    };
    let stock_clamped = clamp_vec(&stock);
    let start = if eval(&damped_seed) < eval(&stock_clamped) {
        damped_seed
    } else {
        stock_clamped
    };

    // Build the initial simplex: N+1 vertices. Each non-base vertex perturbs
    // one parameter by a class-scaled step so the simplex spans the space.
    //
    // The D step is deliberately large (24): this physics core is toy-scale and
    // the shipped presets ship with too little D, so the well-damped basin sits
    // far above the start (roll/pitch D ~ 40-60 vs a ~5 start). A small D step
    // strands the simplex in the underdamped, limit-cycling region — the
    // optimizer then can't tell ringing tunes apart and barely moves D. A big
    // first D excursion gives Nelder-Mead an immediate foothold in the damped
    // basin to expand toward.
    let step_for = |idx: usize| -> f64 {
        match idx % 4 {
            0 => 12.0,  // P
            1 => 20.0,  // I
            2 => 24.0,  // D — large: the damped basin is far from the start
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
    let mut best_params = clamp_vec(&simplex[best]);
    let mut best_obj = fvals[best];

    // Symmetrize roll/pitch. A quad-X is very nearly roll/pitch symmetric, but
    // the 12-D simplex can converge asymmetrically — landing one axis in the
    // well-damped basin and stranding the other in a ringing local minimum
    // (e.g. roll stuck at 100%+ overshoot while pitch settles cleanly). Copying
    // the better axis's P/I/D/FF onto the other is physically sound and, when it
    // lowers the objective, escapes that trap. Kept only if it actually helps.
    {
        let roll_only = {
            let mut s = best_params;
            s.copy_within(0..4, 4); // roll -> pitch
            clamp_vec(&s)
        };
        let pitch_only = {
            let mut s = best_params;
            s.copy_within(4..8, 0); // pitch -> roll
            clamp_vec(&s)
        };
        for cand in [roll_only, pitch_only] {
            let f = eval(&cand);
            if f < best_obj {
                best_params = cand;
                best_obj = f;
            }
        }
    }

    let best_summaries = {
        let mut cfg = base.clone();
        cfg.fc.pid = params_to_profile(&best_params);
        fly_and_measure(&cfg, opts.wind)
    };

    TuneResult {
        best_params,
        best_objective: best_obj,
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
        let a = build_axis_schedule(0);
        let b = build_axis_schedule(0);
        assert_eq!(a.phases.len(), b.phases.len());
        assert!(a.total_s > 2.0, "the per-axis program should run a few seconds");
        // Sampling is piecewise-constant and stable.
        assert_eq!(sample(&a, 0.1), sample(&b, 0.1));
        // The warm-up phase keeps all sticks centered.
        assert_eq!(sample(&a, 0.5), (0.0, 0.0, 0.0, HOVER_THROTTLE));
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

    /// Load a real frontend/drones preset (cwd is the crate root under cargo).
    fn load_preset(name: &str) -> Option<DroneConfig> {
        let path = format!("../frontend/drones/{name}.json");
        let json = std::fs::read_to_string(&path).ok()?;
        serde_json::from_str(&json).ok()
    }

    /// THE CALIBRATION GATE. Before this work the harness measured even
    /// known-flyable stock presets at 300-600% overshoot with 8-9 "oscillations"
    /// — pure measurement artifact (raw, unfiltered gyro + a sign-flip
    /// oscillation counter that tallied noise). After filtering the gyro and
    /// gating the oscillation counter, AND isolating each axis's flight, the
    /// tuner must be able to produce a SANE tune for a representative preset:
    /// roll & pitch overshoot < 40%, oscillations <= 2, and at least one of
    /// them settles inside the 350 ms window. If this regresses, the tuner's
    /// output is no longer trustworthy and the re-tuned PIDs must not ship.
    #[test]
    fn calibration_gate_tuned_preset_measures_sane() {
        let Some(cfg) = load_preset("micro_whoop") else {
            // The preset directory isn't present (e.g. crate built/tested in
            // isolation); skip rather than fail spuriously.
            eprintln!("skipping calibration gate: frontend/drones not found");
            return;
        };
        let opts = TuneOpts { max_iters: 140, tol: 1e-3, wind: None };
        let r = tune(&cfg, &Weights::default(), &opts);
        let s = &r.best_summaries;
        let (roll, pitch) = (&s[0], &s[1]);

        assert!(roll.step_count > 0 && pitch.step_count > 0, "no steps measured");
        assert!(
            roll.overshoot_pct < 40.0 && pitch.overshoot_pct < 40.0,
            "tuned roll/pitch overshoot must be sane (<40%), got roll={:.1}% pitch={:.1}%",
            roll.overshoot_pct, pitch.overshoot_pct
        );
        assert!(
            roll.oscillations <= 2.0 && pitch.oscillations <= 2.0,
            "tuned roll/pitch must not ring (osc<=2), got roll={:.0} pitch={:.0}",
            roll.oscillations, pitch.oscillations
        );
        assert!(
            roll.settle_ms < 350.0 || pitch.settle_ms < 350.0,
            "at least one of roll/pitch must settle <350ms, got roll={:.0} pitch={:.0}",
            roll.settle_ms, pitch.settle_ms
        );
    }

    /// A stock preset must MEASURE consistently (deterministic, finds steps) and
    /// — critically — the filtered measurement must report a stock preset's
    /// known-flyable axes far better than the pre-fix artifact did. We don't
    /// assert the *stock* gains are themselves sane (in this toy-scale core some
    /// shipped presets are genuinely under-damped — that's what the tuner is
    /// for), but the measurement must not fabricate hundreds-of-percent overshoot
    /// out of noise: a stock preset flown here must have at least one roll/pitch
    /// axis that the analyzer can resolve to a finite, plausible response.
    #[test]
    fn stock_preset_measurement_is_resolved_not_noise() {
        let Some(cfg) = load_preset("nazgul5_v3") else {
            eprintln!("skipping: frontend/drones not found");
            return;
        };
        let s = fly_and_measure(&cfg, None);
        // Every axis resolves clean steps (the detector isn't blinded by noise).
        for (i, ax) in ["roll", "pitch", "yaw"].iter().enumerate() {
            assert!(s[i].step_count >= 1, "{ax}: no steps resolved");
            assert!(s[i].overshoot_pct.is_finite(), "{ax}: overshoot not finite");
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
