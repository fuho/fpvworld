//! Limit-cycle / vibration diagnostic harness (native, non-WASM).
//!
//! Spawns a drone from JSON in empty air (god-mode, airborne), flies a
//! deterministic program (hover -> throttle steps -> a roll step), and dumps
//! quantitative traces from the blackbox frames: gyro RMS at hover, dominant
//! oscillation frequency, D-term magnitude, motor saturation %, mean current,
//! and the roll-step rise/overshoot.
//!
//! Usage:
//!   cargo run --example vibe_trace -- ../frontend/drones/cinelog35_v2.json
//!   cargo run --example vibe_trace -- ../frontend/drones/nazgul5_v3.json

use fpv_physics::blackbox::BbFrame;
use fpv_physics::controller::ControllerInput;
use fpv_physics::drone::DroneConfig;
use fpv_physics::simulation::Simulation;

const DT: f64 = 0.001;

struct Phase {
    t_end: f64,
    roll: f32,
    pitch: f32,
    yaw: f32,
    throttle: f32,
}

fn program() -> Vec<Phase> {
    // hover warmup, then throttle steps, then a roll step train.
    vec![
        Phase { t_end: 1.5, roll: 0.0, pitch: 0.0, yaw: 0.0, throttle: 0.45 }, // settle @ low hover
        Phase { t_end: 3.0, roll: 0.0, pitch: 0.0, yaw: 0.0, throttle: 0.45 }, // HOVER measure window
        Phase { t_end: 3.6, roll: 0.0, pitch: 0.0, yaw: 0.0, throttle: 0.75 }, // throttle step up
        Phase { t_end: 4.2, roll: 0.0, pitch: 0.0, yaw: 0.0, throttle: 0.45 }, // throttle step down
        Phase { t_end: 4.8, roll: 0.0, pitch: 0.0, yaw: 0.0, throttle: 0.45 }, // settle
        Phase { t_end: 5.25, roll: 0.5, pitch: 0.0, yaw: 0.0, throttle: 0.45 }, // ROLL step +
        Phase { t_end: 5.7, roll: 0.0, pitch: 0.0, yaw: 0.0, throttle: 0.45 }, // center
    ]
}

fn sample(prog: &[Phase], t: f64) -> (f32, f32, f32, f32) {
    for p in prog {
        if t < p.t_end {
            return (p.roll, p.pitch, p.yaw, p.throttle);
        }
    }
    (0.0, 0.0, 0.0, 0.45)
}

fn fly(config: &DroneConfig) -> Vec<BbFrame> {
    let mut sim = Simulation::new();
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
    let prog = program();
    let total = prog.last().unwrap().t_end;
    let steps = (total / DT).ceil() as usize;
    for k in 0..steps {
        let t = k as f64 * DT;
        let (roll, pitch, yaw, throttle) = sample(&prog, t);
        sim.set_controller_input(
            ctrl,
            ControllerInput { throttle, yaw, pitch, roll, armed: true, aux1: 1.0, aux2: 1.0 },
        );
        sim.step(DT);
    }
    sim.get_drone(drone_id).unwrap().engine.blackbox_frames().to_vec()
}

/// RMS of a signal after subtracting its mean (AC content).
fn ac_rms(v: &[f64]) -> f64 {
    if v.is_empty() {
        return 0.0;
    }
    let mean = v.iter().sum::<f64>() / v.len() as f64;
    (v.iter().map(|x| (x - mean) * (x - mean)).sum::<f64>() / v.len() as f64).sqrt()
}

/// Dominant oscillation frequency (Hz) via zero-crossing count of the
/// mean-removed signal over the window.
fn dominant_freq(v: &[f64], dt: f64) -> f64 {
    if v.len() < 4 {
        return 0.0;
    }
    let mean = v.iter().sum::<f64>() / v.len() as f64;
    let mut crossings = 0usize;
    for w in v.windows(2) {
        let a = w[0] - mean;
        let b = w[1] - mean;
        if a.signum() != b.signum() && (a.abs() > 1e-6 || b.abs() > 1e-6) {
            crossings += 1;
        }
    }
    let span = (v.len() - 1) as f64 * dt;
    // two zero crossings per cycle.
    (crossings as f64 / 2.0) / span
}

fn window<'a>(frames: &'a [BbFrame], t0: f64, t1: f64) -> Vec<&'a BbFrame> {
    let i0 = (t0 / DT) as usize;
    let i1 = ((t1 / DT) as usize).min(frames.len());
    frames[i0.min(frames.len())..i1].iter().collect()
}

fn report_window(label: &str, frames: &[BbFrame], t0: f64, t1: f64) {
    let w = window(frames, t0, t1);
    if w.is_empty() {
        println!("  {label}: (no frames)");
        return;
    }
    // axis 0 = roll, 1 = pitch.
    let gyro_roll: Vec<f64> = w.iter().map(|f| f.gyro[0]).collect();
    let gyro_pitch: Vec<f64> = w.iter().map(|f| f.gyro[1]).collect();
    let gyro_yaw: Vec<f64> = w.iter().map(|f| f.gyro[2]).collect();
    let d_roll: Vec<f64> = w.iter().map(|f| f.axis_d[0].abs()).collect();
    let amps: Vec<f64> = w.iter().map(|f| f.amperage_a).collect();
    // motor saturation: fraction of motor samples pinned >= 0.98.
    let mut motor_samples = 0usize;
    let mut sat_samples = 0usize;
    let mut motor_sum = 0.0;
    for f in &w {
        for m in f.motor.iter() {
            motor_samples += 1;
            motor_sum += m;
            if *m >= 0.98 {
                sat_samples += 1;
            }
        }
    }
    let sat_pct = 100.0 * sat_samples as f64 / motor_samples.max(1) as f64;
    let mean_motor = motor_sum / motor_samples.max(1) as f64;
    // motor AC RMS (mean over 4 motors): how much the duties chatter cycle-to-cycle.
    let motor0: Vec<f64> = w.iter().map(|f| f.motor[0]).collect();
    let motor_ac = ac_rms(&motor0);
    let mean_amp = amps.iter().sum::<f64>() / amps.len() as f64;
    let d_mean = d_roll.iter().sum::<f64>() / d_roll.len() as f64;

    println!(
        "  {label:<16} gyroRoll_rms={:6.2} gyroPitch_rms={:6.2} gyroYaw_rms={:6.2} domFreqYaw={:5.1}Hz  Dmag(mix)={:.4}  motorAC={:.3}  motorSat={:5.1}%  meanMotor={:.3}  meanCurrent={:6.1}A",
        ac_rms(&gyro_roll),
        ac_rms(&gyro_pitch),
        ac_rms(&gyro_yaw),
        dominant_freq(&gyro_yaw, DT),
        d_mean,
        motor_ac,
        sat_pct,
        mean_motor,
        mean_amp,
    );
}

/// Roll-step rise time (10->90% of commanded) and overshoot %, measured on the
/// +roll step starting at t=4.8s.
fn report_roll_step(frames: &[BbFrame], t_step: f64, t_end: f64) {
    let w = window(frames, t_step, t_end);
    if w.is_empty() {
        println!("  roll-step: (no frames)");
        return;
    }
    let target = w.iter().map(|f| f.setpoint[0]).fold(0.0_f64, |a, b| a.max(b));
    if target.abs() < 1.0 {
        println!("  roll-step: setpoint never commanded (target={target:.1})");
        return;
    }
    let gyro: Vec<f64> = w.iter().map(|f| f.gyro[0]).collect();
    let peak = gyro.iter().cloned().fold(f64::NEG_INFINITY, f64::max);
    let overshoot = ((peak - target) / target * 100.0).max(0.0);
    // rise 10->90.
    let lo = 0.1 * target;
    let hi = 0.9 * target;
    let t_lo = gyro.iter().position(|&g| g >= lo);
    let t_hi = gyro.iter().position(|&g| g >= hi);
    let rise_ms = match (t_lo, t_hi) {
        (Some(a), Some(b)) if b >= a => (b - a) as f64 * DT * 1000.0,
        _ => f64::NAN,
    };
    println!(
        "  roll-step       target={target:6.1}deg/s  peak={peak:6.1}  rise={rise_ms:5.1}ms  overshoot={overshoot:5.1}%"
    );
}

fn main() {
    let path = std::env::args().nth(1).expect("usage: vibe_trace <drone.json>");
    let json = std::fs::read_to_string(&path).expect("read json");
    let config: DroneConfig = serde_json::from_str(&json).expect("parse json");
    println!("=== {} ({}) ===", config.name, path);
    let frames = fly(&config);
    report_window("HOVER(2.0-3.0s)", &frames, 2.0, 3.0);
    report_window("THR-UP(3.0-3.6s)", &frames, 3.0, 3.6);
    report_window("THR-DN(3.6-4.2s)", &frames, 3.6, 4.2);
    report_roll_step(&frames, 4.8, 5.7);

    // Pitch-axis hover detail: RMS + dominant freq + D-term magnitude.
    let w = window(&frames, 2.0, 3.0);
    let gyro_pitch: Vec<f64> = w.iter().map(|f| f.gyro[1]).collect();
    let d_pitch: Vec<f64> = w.iter().map(|f| f.axis_d[1].abs()).collect();
    let d_pitch_mean = if d_pitch.is_empty() { 0.0 } else { d_pitch.iter().sum::<f64>() / d_pitch.len() as f64 };
    println!(
        "  PITCH detail     gyroPitch_rms={:.2} domFreq={:.1}Hz  Dmag_pitch(mix)={:.4}",
        ac_rms(&gyro_pitch), dominant_freq(&gyro_pitch, DT), d_pitch_mean
    );
    if std::env::args().any(|a| a == "--csv") {
        println!("# t_s,gyroYaw,P_yaw,I_yaw,FF_yaw,motor0,motor1,motor2,motor3");
        for (i, f) in window(&frames, 2.0, 2.2).iter().enumerate() {
            println!(
                "{:.3},{:.3},{:.4},{:.4},{:.4},{:.3},{:.3},{:.3},{:.3}",
                2.0 + i as f64 * DT, f.gyro[2], f.axis_p[2], f.axis_i[2], f.axis_f[2],
                f.motor[0], f.motor[1], f.motor[2], f.motor[3]
            );
        }
    }
}
