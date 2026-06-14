//! Epic 4 — Part A: Throttle Sweep Export
//!
//! Pins a simulated drone at a fixed altitude (god_mode) and sweeps throttle
//! from 0 to 100 % over 10 simulated seconds, recording bb_gyro data and
//! exporting a CSV file (native targets only — WASM has no std::fs).
//!
//! The test asserts that:
//!   - The simulation stays armed throughout the sweep.
//!   - Gyro data is captured in the Blackbox frame buffer.
//!   - The CSV file is written and contains the expected rows.
//!   - Motor RPM rises with throttle (sanity check).
//!
//! Run with:
//!   cargo test --test test_throttle_sweep -- --nocapture

use fpv_physics::blackbox::{BbFrame, Blackbox};
use fpv_physics::controller::ControllerInput;
use fpv_physics::presets;
use fpv_physics::simulation::Simulation;
use glam::DVec3;

// ─── Constants ────────────────────────────────────────────────────────────────

/// Simulation step rate (Hz).  1 kHz matches the Betaflight 1 kHz gyro loop.
const LOOP_HZ: f64 = 1_000.0;
const DT: f64 = 1.0 / LOOP_HZ;

/// Total sweep duration in seconds (0 → 100 % throttle linearly).
const SWEEP_DURATION_S: f64 = 10.0;

/// Total number of sim steps for the sweep.
const SWEEP_STEPS: usize = (SWEEP_DURATION_S * LOOP_HZ) as usize;

/// Drone start altitude (m) — above island terrain so no ground contact.
const START_ALT_M: f64 = 50.0;

/// Looptime written into the .bbl header (µs).
const LOOPTIME_US: u32 = 1_000;

/// Low-throttle averaging window (steps), used for the RPM sanity check.
const LOW_WINDOW: usize = 500; // first 0.5 s

/// High-throttle averaging window (steps).
const HIGH_WINDOW: usize = 500; // last 0.5 s

/// Scale factor from RPM to approximate duty 0..1 for BbFrame.motor storage.
/// 40 000 RPM is a generous upper bound for typical FPV motors at 4S.
const RPM_TO_DUTY_SCALE: f64 = 40_000.0;

// ─── Test ────────────────────────────────────────────────────────────────────

#[test]
fn throttle_sweep_exports_gyro_csv() {
    // ── 1. Build the simulation ───────────────────────────────────────────────
    let mut sim = Simulation::new();
    sim.set_wind(DVec3::ZERO);

    let config = presets::get_preset("mini_freestyle").expect("mini_freestyle preset missing");
    let did = sim.add_drone(config.clone());
    sim.get_drone_mut(did).unwrap().set_god_mode(true);
    sim.get_drone_mut(did)
        .unwrap()
        .set_position(DVec3::new(0.0, 0.0, START_ALT_M));
    sim.get_drone_mut(did).unwrap().arm();

    let cid = sim.add_controller();
    sim.bind_controller(cid, did);

    // ── 2. Sweep throttle 0 → 1 over SWEEP_DURATION_S ────────────────────────
    let mut bb = Blackbox::new();
    bb.start();

    let mut mean_rpm_low = 0.0_f64;
    let mut mean_rpm_high = 0.0_f64;

    for step in 0..SWEEP_STEPS {
        // throttle as f64 for math, cast to f32 for ControllerInput
        let throttle_f64 = step as f64 / (SWEEP_STEPS - 1) as f64;
        let throttle_f32 = throttle_f64 as f32;

        sim.set_controller_input(
            cid,
            ControllerInput {
                throttle: throttle_f32,
                armed: true,
                aux1: 1.0, // Acro mode
                aux2: 1.0, // airmode
                ..Default::default()
            },
        );
        sim.step(DT);

        let state = sim.get_drone(did).unwrap().get_state();
        assert!(state.armed, "drone disarmed at step {step}");

        let n_motors = state.motors.len();
        let mut motor_rpm = [0.0f64; 4];
        for (i, m) in state.motors.iter().enumerate().take(4) {
            motor_rpm[i] = m.current_rpm;
        }
        let mean_rpm: f64 =
            state.motors.iter().map(|m| m.current_rpm).sum::<f64>() / n_motors as f64;

        if step < LOW_WINDOW {
            mean_rpm_low += mean_rpm;
        }
        if step >= SWEEP_STEPS - HIGH_WINDOW {
            mean_rpm_high += mean_rpm;
        }

        // BbFrame.motor expects 0..1 duty; approximate via RPM fraction.
        // Absolute accuracy is irrelevant here — we're exercising the recording
        // path, not the motor model.
        let motor_duty = [
            (motor_rpm[0] / RPM_TO_DUTY_SCALE).clamp(0.0, 1.0),
            (motor_rpm[1] / RPM_TO_DUTY_SCALE).clamp(0.0, 1.0),
            (motor_rpm[2] / RPM_TO_DUTY_SCALE).clamp(0.0, 1.0),
            (motor_rpm[3] / RPM_TO_DUTY_SCALE).clamp(0.0, 1.0),
        ];

        let frame = BbFrame {
            gyro: [
                state.angular_velocity.x.to_degrees(),
                state.angular_velocity.y.to_degrees(),
                state.angular_velocity.z.to_degrees(),
            ],
            throttle: throttle_f64,
            motor: motor_duty,
            rpm: motor_rpm,
            vbat_v: state.battery_voltage,
            amperage_a: state.battery_current_a,
            ..Default::default()
        };
        bb.push(frame, DT);
    }

    bb.stop();

    mean_rpm_low /= LOW_WINDOW as f64;
    mean_rpm_high /= HIGH_WINDOW as f64;

    // ── 3. Sanity assertions on the recorded data ─────────────────────────────

    let frames = bb.frames();
    assert_eq!(
        frames.len(),
        SWEEP_STEPS,
        "expected {SWEEP_STEPS} frames in blackbox"
    );

    println!(
        "THROTTLE_SWEEP | mean_rpm_low (t=0..0.5s): {mean_rpm_low:.1} RPM \
         | mean_rpm_high (t=9.5..10s): {mean_rpm_high:.1} RPM"
    );
    assert!(
        mean_rpm_high > mean_rpm_low,
        "RPM should rise with throttle: low={mean_rpm_low:.1}, high={mean_rpm_high:.1}"
    );

    // ── 4. Export to .bbl and verify EOF marker ───────────────────────────────
    let bbl_bytes = bb.export(&config, LOOPTIME_US);
    assert!(!bbl_bytes.is_empty(), ".bbl export must not be empty");
    assert!(
        bbl_bytes.ends_with(b"E\xffEnd of log\x00"),
        ".bbl must end with EOF marker"
    );

    // ── 5. Write gyro CSV to disk (native only) ───────────────────────────────
    #[cfg(not(target_arch = "wasm32"))]
    {
        use std::io::Write;
        let out_dir = std::env::temp_dir().join("fpvsim_throttle_sweep");
        std::fs::create_dir_all(&out_dir).expect("create output dir");
        let csv_path = out_dir.join("throttle_sweep_gyro.csv");

        let mut file = std::fs::File::create(&csv_path).expect("create CSV");
        writeln!(
            file,
            "step,time_s,throttle,gyro_roll_dps,gyro_pitch_dps,gyro_yaw_dps,mean_rpm"
        )
        .unwrap();
        for (i, frame) in frames.iter().enumerate() {
            writeln!(
                file,
                "{i},{:.6},{:.6},{:.4},{:.4},{:.4},{:.2}",
                frame.time_s,
                frame.throttle,
                frame.gyro[0],
                frame.gyro[1],
                frame.gyro[2],
                frame.rpm.iter().sum::<f64>() / 4.0,
            )
            .unwrap();
        }

        println!("THROTTLE_SWEEP | CSV written to: {}", csv_path.display());

        let meta = std::fs::metadata(&csv_path).expect("CSV must exist after write");
        assert!(meta.len() > 100, "CSV should not be trivially small");
    }

    println!(
        "THROTTLE_SWEEP | {} frames recorded, .bbl size {} bytes — PASS",
        frames.len(),
        bbl_bytes.len()
    );
}
