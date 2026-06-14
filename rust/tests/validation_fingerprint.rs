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
//! Produced on 2026-06-14 on branch sprint/validation (commit TBD).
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

// ─── Golden table (2026-06-14, sprint/validation) ─────────────────────────
// drone                        mean_rpm   cur_a    vz_m/s
// micro_whoop.json            37335.2    4.112    2.519
// micro_whoop (preset)        37335.1    4.112    2.519
// cinelog35 (preset)          29752.0  121.450   12.387
// cinelog35_v2.json           23616.6   98.337    5.436
// mini_freestyle.json         17294.1  127.943   -1.867
// mini_freestyle (preset)     17294.1  127.943   -1.867
// nazgul5_v3.json             20566.6  148.230   12.913
// ft5_mkii.json               20752.2  166.268   10.644
// evoque_f6.json              14635.9  212.381    3.110
// helion10.json               13098.5  125.632    3.772

#[test]
fn fingerprint_micro_whoop_json() {
    let fp = fingerprint(json_config!("micro_whoop.json"));
    println!("FINGERPRINT | micro_whoop.json              | mean_rpm {:>10.1} | current {:>8.3} A | vz {:>6.2} m/s",
        fp.mean_rpm, fp.mean_current_a, fp.mean_vz);
    check("micro_whoop.json",    "mean_rpm",    37335.2, fp.mean_rpm,       0.05);
    check("micro_whoop.json",    "mean_current",    4.112, fp.mean_current_a, 0.05);
    check("micro_whoop.json",    "mean_vz",         2.519, fp.mean_vz,        0.05);
}

#[test]
fn fingerprint_micro_whoop_preset() {
    let fp = fingerprint(presets::get_preset("micro_whoop").unwrap());
    println!("FINGERPRINT | micro_whoop (preset)          | mean_rpm {:>10.1} | current {:>8.3} A | vz {:>6.2} m/s",
        fp.mean_rpm, fp.mean_current_a, fp.mean_vz);
    check("micro_whoop preset",  "mean_rpm",    37335.1, fp.mean_rpm,       0.05);
    check("micro_whoop preset",  "mean_current",    4.112, fp.mean_current_a, 0.05);
    check("micro_whoop preset",  "mean_vz",         2.519, fp.mean_vz,        0.05);
}

#[test]
fn fingerprint_cinelog35_preset() {
    let fp = fingerprint(presets::get_preset("cinelog35").unwrap());
    println!("FINGERPRINT | cinelog35 (preset)            | mean_rpm {:>10.1} | current {:>8.3} A | vz {:>6.2} m/s",
        fp.mean_rpm, fp.mean_current_a, fp.mean_vz);
    check("cinelog35 preset",    "mean_rpm",    29752.0, fp.mean_rpm,       0.05);
    check("cinelog35 preset",    "mean_current",  121.450, fp.mean_current_a, 0.05);
    check("cinelog35 preset",    "mean_vz",        12.387, fp.mean_vz,        0.05);
}

#[test]
fn fingerprint_cinelog35_v2_json() {
    let fp = fingerprint(json_config!("cinelog35_v2.json"));
    println!("FINGERPRINT | cinelog35_v2.json             | mean_rpm {:>10.1} | current {:>8.3} A | vz {:>6.2} m/s",
        fp.mean_rpm, fp.mean_current_a, fp.mean_vz);
    check("cinelog35_v2.json",   "mean_rpm",    23616.6, fp.mean_rpm,       0.05);
    check("cinelog35_v2.json",   "mean_current",   98.337, fp.mean_current_a, 0.05);
    check("cinelog35_v2.json",   "mean_vz",         5.436, fp.mean_vz,        0.05);
}

#[test]
fn fingerprint_mini_freestyle_json() {
    let fp = fingerprint(json_config!("mini_freestyle.json"));
    println!("FINGERPRINT | mini_freestyle.json           | mean_rpm {:>10.1} | current {:>8.3} A | vz {:>6.2} m/s",
        fp.mean_rpm, fp.mean_current_a, fp.mean_vz);
    check("mini_freestyle.json", "mean_rpm",    17294.1, fp.mean_rpm,       0.05);
    check("mini_freestyle.json", "mean_current",  127.943, fp.mean_current_a, 0.05);
    check("mini_freestyle.json", "mean_vz",        -1.867, fp.mean_vz,        0.05);
}

#[test]
fn fingerprint_mini_freestyle_preset() {
    let fp = fingerprint(presets::get_preset("mini_freestyle").unwrap());
    println!("FINGERPRINT | mini_freestyle (preset)       | mean_rpm {:>10.1} | current {:>8.3} A | vz {:>6.2} m/s",
        fp.mean_rpm, fp.mean_current_a, fp.mean_vz);
    check("mini_freestyle preset","mean_rpm",   17294.1, fp.mean_rpm,       0.05);
    check("mini_freestyle preset","mean_current", 127.943, fp.mean_current_a, 0.05);
    check("mini_freestyle preset","mean_vz",       -1.867, fp.mean_vz,        0.05);
}

#[test]
fn fingerprint_nazgul5_v3_json() {
    let fp = fingerprint(json_config!("nazgul5_v3.json"));
    println!("FINGERPRINT | nazgul5_v3.json               | mean_rpm {:>10.1} | current {:>8.3} A | vz {:>6.2} m/s",
        fp.mean_rpm, fp.mean_current_a, fp.mean_vz);
    check("nazgul5_v3.json",     "mean_rpm",    20566.6, fp.mean_rpm,       0.05);
    check("nazgul5_v3.json",     "mean_current",  148.230, fp.mean_current_a, 0.05);
    check("nazgul5_v3.json",     "mean_vz",        12.913, fp.mean_vz,        0.05);
}

#[test]
fn fingerprint_ft5_mkii_json() {
    let fp = fingerprint(json_config!("ft5_mkii.json"));
    println!("FINGERPRINT | ft5_mkii.json                 | mean_rpm {:>10.1} | current {:>8.3} A | vz {:>6.2} m/s",
        fp.mean_rpm, fp.mean_current_a, fp.mean_vz);
    check("ft5_mkii.json",       "mean_rpm",    20752.2, fp.mean_rpm,       0.05);
    check("ft5_mkii.json",       "mean_current",  166.268, fp.mean_current_a, 0.05);
    check("ft5_mkii.json",       "mean_vz",        10.644, fp.mean_vz,        0.05);
}

#[test]
fn fingerprint_evoque_f6_json() {
    let fp = fingerprint(json_config!("evoque_f6.json"));
    println!("FINGERPRINT | evoque_f6.json                | mean_rpm {:>10.1} | current {:>8.3} A | vz {:>6.2} m/s",
        fp.mean_rpm, fp.mean_current_a, fp.mean_vz);
    check("evoque_f6.json",      "mean_rpm",    14635.9, fp.mean_rpm,       0.05);
    check("evoque_f6.json",      "mean_current",  212.381, fp.mean_current_a, 0.05);
    check("evoque_f6.json",      "mean_vz",         3.110, fp.mean_vz,        0.05);
}

#[test]
fn fingerprint_helion10_json() {
    let fp = fingerprint(json_config!("helion10.json"));
    println!("FINGERPRINT | helion10.json                 | mean_rpm {:>10.1} | current {:>8.3} A | vz {:>6.2} m/s",
        fp.mean_rpm, fp.mean_current_a, fp.mean_vz);
    check("helion10.json",       "mean_rpm",    13098.5, fp.mean_rpm,       0.05);
    check("helion10.json",       "mean_current",  125.632, fp.mean_current_a, 0.05);
    check("helion10.json",       "mean_vz",         3.772, fp.mean_vz,        0.05);
}
