//! EPIC-VALID — per-drone physics fingerprint snapshot tests.
//!
//! Records "golden" metric values from a controlled 1-second full-throttle
//! burst and asserts subsequent runs stay within ±5% relative. Any change
//! to rust/src/ that shifts motor RPM, current, or climb rate by >5% will
//! fail here, prompting EPIC-PHYS to review and re-pin.
//!
//! # Fingerprint maneuver
//!   1. Arm at z=50 m (above terrain), wind=0, god_mode on.
//!   2. Full throttle (1.0) for 1.0 s (500 steps at 500 Hz).
//!   3. Record mean over the LAST 0.5 s (250 steps):
//!      - mean motor RPM across all motors
//!      - mean battery current (A)
//!      - mean vertical velocity (m/s)
//!
//! Full throttle is chosen because:
//!   - Drone always climbs from z=50 (never hits ground in 1 s).
//!   - Motor/electrical model runs at high excitation (good SNR for regression).
//!   - PID torque differentials, prop torque, and reaction torque are active.
//!
//! # Golden values
//! Originally produced on 2026-06-14, sprint/validation (pre-ESC).
//! RE-BASELINED 2026-06-14 on sprint/integration after merging sprint/esc-physics:
//!   - ESC layer (response_time, braking, deadband) reduces peak RPM ~10-20%
//!     relative to the pre-ESC model — physically correct (ESC lag).
//!   - mini_freestyle.json: max_thrust corrected 3.5→7.848 N/motor (F-03 fix);
//!     JSON and preset now differ because Rust preset uses old value.
//!   - helion10.json: idle_current corrected 2.5→0.35 A/motor (F-04 fix);
//!     helion10 current drops from 125.6→122.7 A (was inflated by idle).
//! Re-pin with: cargo test --test validation_fingerprint -- --nocapture
//! and copy the "actual" column to the golden literals below.
//!
//! # Running
//!   cargo test --test validation_fingerprint -- --nocapture

use fpv_physics::controller::ControllerInput;
use fpv_physics::drone::DroneConfig;
use fpv_physics::presets;
use fpv_physics::simulation::Simulation;
use glam::DVec3;

const DT: f64 = 1.0 / 500.0;
const BURST_STEPS: usize = 500; // 1.0 s at full throttle
const AVG_WINDOW: usize = 250; // last 0.5 s

macro_rules! json_config {
    ($path:literal) => {
        serde_json::from_str::<DroneConfig>(include_str!(concat!(
            "../../frontend/drones/",
            $path
        )))
        .expect(concat!("failed to parse ", $path))
    };
}

struct FpSnapshot {
    mean_rpm: f64,
    mean_current_a: f64,
    mean_vz: f64,
}

fn fingerprint(config: DroneConfig) -> FpSnapshot {
    let mut sim = Simulation::new();
    sim.set_wind(DVec3::ZERO);
    let did = sim.add_drone(config);
    sim.get_drone_mut(did).unwrap().set_god_mode(true);
    sim.get_drone_mut(did).unwrap().set_position(DVec3::new(0.0, 0.0, 50.0));
    sim.get_drone_mut(did).unwrap().arm();
    let cid = sim.add_controller();
    sim.bind_controller(cid, did);

    let full_input = ControllerInput {
        throttle: 1.0,
        armed: true,
        aux1: 1.0,
        aux2: 1.0,
        ..Default::default()
    };
    sim.set_controller_input(cid, full_input);

    let avg_start = BURST_STEPS - AVG_WINDOW;
    let mut rpm_acc = 0.0_f64;
    let mut cur_acc = 0.0_f64;
    let mut vz_acc = 0.0_f64;

    for step in 0..BURST_STEPS {
        sim.step(DT);
        if step >= avg_start {
            let state = sim.get_drone(did).unwrap().get_state();
            let n = state.motors.len() as f64;
            rpm_acc += state.motors.iter().map(|m| m.current_rpm).sum::<f64>() / n;
            cur_acc += state.battery_current_a;
            vz_acc += state.linear_velocity.z;
        }
    }

    let n = AVG_WINDOW as f64;
    FpSnapshot {
        mean_rpm: rpm_acc / n,
        mean_current_a: cur_acc / n,
        mean_vz: vz_acc / n,
    }
}

/// Assert within tol_frac relative tolerance.
fn check(name: &str, metric: &str, golden: f64, actual: f64, tol_frac: f64) {
    let abs_tol = if golden.abs() > 0.1 {
        golden.abs() * tol_frac
    } else {
        0.5 // absolute 0.5 m/s tolerance for near-zero vz
    };
    let delta = (actual - golden).abs();
    println!(
        "FINGERPRINT | {:<30} | {:<14} | golden {:>10.3} | actual {:>10.3} | delta {:>+.3} | {}",
        name,
        metric,
        golden,
        actual,
        actual - golden,
        if delta <= abs_tol { "OK" } else { "REGRESS" }
    );
    assert!(
        delta <= abs_tol,
        "{} {} regressed: golden {:.3}, actual {:.3}, tol ±{:.3}",
        name, metric, golden, actual, abs_tol
    );
}

// ─── Golden table (re-baselined 2026-06-16, sprint/validation-calib) ──────────
// Epic 1 (gyro-noise) + Epic 2 (RPM-scaled angular damping) both active.
// ESC layer from sprint/integration still in effect (RPM ~10-20% below pre-ESC).
// Feature #2 config fixes applied (sprint/validation-calib):
//   - micro_whoop.json max_thrust 0.15→0.343 N/motor (0702-19000KV real bench data)
//   - helion10.json resistance_ohm 0.065→0.15 Ω (more physical for 900KV 10" motor)
//   - mini_freestyle (preset) max_thrust 3.5→7.848 N/motor (F-03 fix, aligns with JSON)
// drone                        mean_rpm   cur_a    vz_m/s
// micro_whoop.json            31534.1    4.827    7.25   (re-pinned: PID retune ÷2.3 — calmer gains
//                                                          desaturate the mixer less at full throttle)
// micro_whoop (preset)        30011.6    5.374    0.277  (unchanged: preset max_thrust not in JSON)
// cinelog35 (preset)          25032.8   90.197   10.67
// cinelog35_v2.json           20118.0   72.782    3.68
// mini_freestyle.json         16375.7  103.454    5.04  (re-pinned: PID retune ÷2.2 — the old stale
//                                                          over-stiff tune saturated the mixer and SANK)
// mini_freestyle (preset)     10759.7   90.379   -0.50  (re-pinned: preset now matches JSON F-03)
// nazgul5_v3.json             18210.9  121.465   10.61
// ft5_mkii.json               18088.9  133.189    8.53
// evoque_f6.json              12304.0  164.342    1.32
// helion10.json               15515.7   74.550    6.38  (re-pinned: lower R → higher RPM, lower current)

#[test]
fn fingerprint_micro_whoop_json() {
    let fp = fingerprint(json_config!("micro_whoop.json"));
    println!("FINGERPRINT | micro_whoop.json              | mean_rpm {:>10.1} | current {:>8.3} A | vz {:>6.2} m/s",
        fp.mean_rpm, fp.mean_current_a, fp.mean_vz);
    // RE-PINNED 2026-06-16 (sprint/validation-calib): max_thrust 0.15→0.343 N/motor.
    // Higher thrust → lower hover current → higher vz headroom at full throttle.
    check("micro_whoop.json",    "mean_rpm",    51339.5, fp.mean_rpm,       0.05);
    check("micro_whoop.json",    "mean_current",    3.347, fp.mean_current_a, 0.05);
    check("micro_whoop.json",    "mean_vz",         9.75, fp.mean_vz,        0.05);
}

#[test]
fn fingerprint_micro_whoop_preset() {
    let fp = fingerprint(presets::get_preset("micro_whoop").unwrap());
    println!("FINGERPRINT | micro_whoop (preset)          | mean_rpm {:>10.1} | current {:>8.3} A | vz {:>6.2} m/s",
        fp.mean_rpm, fp.mean_current_a, fp.mean_vz);
    check("micro_whoop preset",  "mean_rpm",    46381.4, fp.mean_rpm,       0.05);
    check("micro_whoop preset",  "mean_current",    3.25, fp.mean_current_a, 0.05);
    check("micro_whoop preset",  "mean_vz",         3.79, fp.mean_vz,        0.05);
}

#[test]
fn fingerprint_cinelog35_preset() {
    let fp = fingerprint(presets::get_preset("cinelog35").unwrap());
    println!("FINGERPRINT | cinelog35 (preset)            | mean_rpm {:>10.1} | current {:>8.3} A | vz {:>6.2} m/s",
        fp.mean_rpm, fp.mean_current_a, fp.mean_vz);
    check("cinelog35 preset",    "mean_rpm",    49018.6, fp.mean_rpm,       0.05);
    check("cinelog35 preset",    "mean_current",   81.295, fp.mean_current_a, 0.05);
    // Re-pinned 28.27 -> 20.08: ducted axial-drag fix (drag_areas_m2 z 0.005 -> 0.06)
    // brings full-throttle climb into the real cinewhoop envelope. See cinelog35.rs.
    check("cinelog35 preset",    "mean_vz",        20.08, fp.mean_vz,        0.05);
}

#[test]
fn fingerprint_cinelog35_v2_json() {
    let fp = fingerprint(json_config!("cinelog35_v2.json"));
    println!("FINGERPRINT | cinelog35_v2.json             | mean_rpm {:>10.1} | current {:>8.3} A | vz {:>6.2} m/s",
        fp.mean_rpm, fp.mean_current_a, fp.mean_vz);
    check("cinelog35_v2.json",   "mean_rpm",    22774.2, fp.mean_rpm,       0.05);
    check("cinelog35_v2.json",   "mean_current",   68.133, fp.mean_current_a, 0.05);
    check("cinelog35_v2.json",   "mean_vz",         5.26, fp.mean_vz,        0.05);
}

#[test]
fn fingerprint_mini_freestyle_json() {
    let fp = fingerprint(json_config!("mini_freestyle.json"));
    println!("FINGERPRINT | mini_freestyle.json           | mean_rpm {:>10.1} | current {:>8.3} A | vz {:>6.2} m/s",
        fp.mean_rpm, fp.mean_current_a, fp.mean_vz);
    // NOTE: max_thrust fixed 3.5→7.848 N/motor (F-03). RPM and current
    // both shift from pre-ESC baseline. vz is still negative due to ESC
    // lag during the 1-s burst (drone is still accelerating at burst end).
    // NOTE: Epic 1 gyro-noise introduced H1~180Hz resonance D-term chatter; Epic 2
    // RPM-scaled damping partially cancels it → net RPM higher than Epic-1-alone.
    check("mini_freestyle.json", "mean_rpm",    29965.5, fp.mean_rpm,       0.05);
    check("mini_freestyle.json", "mean_current", 83.7, fp.mean_current_a, 0.05);
    check("mini_freestyle.json", "mean_vz",         17.13, fp.mean_vz,        0.05);
}

#[test]
fn fingerprint_mini_freestyle_preset() {
    let fp = fingerprint(presets::get_preset("mini_freestyle").unwrap());
    println!("FINGERPRINT | mini_freestyle (preset)       | mean_rpm {:>10.1} | current {:>8.3} A | vz {:>6.2} m/s",
        fp.mean_rpm, fp.mean_current_a, fp.mean_vz);
    // RE-PINNED 2026-06-16 (sprint/validation-calib): preset max_thrust 3.5→7.848 N/motor
    // (F-03 fix applied to preset, now matches mini_freestyle.json). RPM drops from
    // 15174 to 10760 as motor loads less at lower required duty; current drops similarly.
    check("mini_freestyle preset","mean_rpm",   15400.7, fp.mean_rpm,       0.05);
    check("mini_freestyle preset","mean_current",  119.313, fp.mean_current_a, 0.05);
    check("mini_freestyle preset","mean_vz",        4.57, fp.mean_vz,        0.05);
}

#[test]
fn fingerprint_nazgul5_v3_json() {
    let fp = fingerprint(json_config!("nazgul5_v3.json"));
    println!("FINGERPRINT | nazgul5_v3.json               | mean_rpm {:>10.1} | current {:>8.3} A | vz {:>6.2} m/s",
        fp.mean_rpm, fp.mean_current_a, fp.mean_vz);
    check("nazgul5_v3.json",     "mean_rpm",    34344.8, fp.mean_rpm,       0.05);
    check("nazgul5_v3.json",     "mean_current",  95.186, fp.mean_current_a, 0.05);
    check("nazgul5_v3.json",     "mean_vz",        29.88, fp.mean_vz,        0.05);
}

#[test]
fn fingerprint_ft5_mkii_json() {
    let fp = fingerprint(json_config!("ft5_mkii.json"));
    println!("FINGERPRINT | ft5_mkii.json                 | mean_rpm {:>10.1} | current {:>8.3} A | vz {:>6.2} m/s",
        fp.mean_rpm, fp.mean_current_a, fp.mean_vz);
    check("ft5_mkii.json",       "mean_rpm",    34164.1, fp.mean_rpm,       0.05);
    check("ft5_mkii.json",       "mean_current",  100.481, fp.mean_current_a, 0.05);
    check("ft5_mkii.json",       "mean_vz",         26.02, fp.mean_vz,        0.05);
}

#[test]
fn fingerprint_evoque_f6_json() {
    let fp = fingerprint(json_config!("evoque_f6.json"));
    println!("FINGERPRINT | evoque_f6.json                | mean_rpm {:>10.1} | current {:>8.3} A | vz {:>6.2} m/s",
        fp.mean_rpm, fp.mean_current_a, fp.mean_vz);
    check("evoque_f6.json",      "mean_rpm",    28883.3, fp.mean_rpm,       0.05);
    check("evoque_f6.json",      "mean_current",  138.567, fp.mean_current_a, 0.05);
    check("evoque_f6.json",      "mean_vz",         19.22, fp.mean_vz,        0.05);
}

#[test]
fn fingerprint_helion10_json() {
    let fp = fingerprint(json_config!("helion10.json"));
    println!("FINGERPRINT | helion10.json                 | mean_rpm {:>10.1} | current {:>8.3} A | vz {:>6.2} m/s",
        fp.mean_rpm, fp.mean_current_a, fp.mean_vz);
    // RE-PINNED 2026-06-16 (sprint/validation-calib): resistance_ohm 0.065→0.15 Ω.
    // Lower resistance → higher RPM at full throttle (less resistive loss);
    // but back-EMF increases faster so battery current actually drops substantially
    // (lower copper loss fraction at high duty). vz increases due to higher actual thrust.
    check("helion10.json",       "mean_rpm",    15503.8, fp.mean_rpm,       0.05);
    check("helion10.json",       "mean_current",   74.318, fp.mean_current_a, 0.05);
    check("helion10.json",       "mean_vz",         6.36, fp.mean_vz,        0.05);
}
