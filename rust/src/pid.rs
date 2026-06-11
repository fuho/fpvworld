use serde::{Deserialize, Serialize};

use crate::filters::Pt1Filter;

/// PID gains for one axis, in Betaflight-configurator units (P~45, I~80,
/// D~40, F~120 on a real quad). Converted to motor-mix units internally with
/// Betaflight's exact scales, so values compare 1:1 with real tunes and
/// blackbox logs. Note the sim presets run much higher numbers than a real
/// quad: preset thrust/inertia are toy-scale (TWR ~2), so the plant has less
/// authority and honest BF units come out large.
#[derive(Debug, Clone, Copy, Serialize, Deserialize)]
pub struct PidConfig {
    pub p: f64,
    pub i: f64,
    pub d: f64,
    pub ff: f64,
}

impl Default for PidConfig {
    fn default() -> Self {
        Self {
            p: 62.0,
            i: 123.0,
            d: 9.0,
            ff: 727.0,
        }
    }
}

// Betaflight gain scales (flight/pid.h), with PID_MIXER_SCALING (1000)
// folded in: our PID output is already in motor-mix units.
const P_SCALE: f64 = 0.032029 / 1000.0;
const I_SCALE: f64 = 0.244381 / 1000.0;
const D_SCALE: f64 = 0.000529 / 1000.0;
// BF: Kf = FEEDFORWARD_SCALE * (F * 0.01), applied to setpoint deg/s per s.
const FF_SCALE: f64 = 0.013754 * 0.01 / 1000.0;

/// Gains for all three axes.
#[derive(Debug, Clone, Copy, Serialize, Deserialize)]
pub struct PidProfile {
    pub roll: PidConfig,
    pub pitch: PidConfig,
    pub yaw: PidConfig,
}

impl Default for PidProfile {
    fn default() -> Self {
        // Yaw needs no D (no propwash kickback on yaw) and a bit more I.
        let yaw = PidConfig {
            p: 94.0,
            i: 205.0,
            d: 0.0,
            ff: 727.0,
        };
        Self {
            roll: PidConfig::default(),
            pitch: PidConfig::default(),
            yaw,
        }
    }
}

/// Single-axis rate PID with D-on-measurement, I-term relax, anti-windup,
/// and setpoint feed-forward.
#[derive(Debug)]
pub struct PidController {
    kp: f64,
    ki: f64,
    kd: f64,
    kf: f64,
    i_term: f64,
    prev_measurement: f64,
    prev_setpoint: f64,
    dterm_lowpass: Pt1Filter,
    ff_lowpass: Pt1Filter,
    /// Setpoint speed (deg/s per second) above which I stops accumulating.
    iterm_relax_threshold: f64,
    initialized: bool,
}

const I_TERM_LIMIT: f64 = 0.3;

impl PidController {
    pub fn new(config: PidConfig) -> Self {
        Self {
            kp: config.p * P_SCALE,
            ki: config.i * I_SCALE,
            kd: config.d * D_SCALE,
            kf: config.ff * FF_SCALE,
            i_term: 0.0,
            prev_measurement: 0.0,
            prev_setpoint: 0.0,
            dterm_lowpass: Pt1Filter::new(100.0),
            ff_lowpass: Pt1Filter::new(50.0),
            iterm_relax_threshold: 2000.0,
            initialized: false,
        }
    }

    /// target/measured in deg/s; returns a motor-mix contribution.
    pub fn update(&mut self, target: f64, measured: f64, dt: f64) -> f64 {
        if !self.initialized {
            self.prev_measurement = measured;
            self.prev_setpoint = target;
            self.initialized = true;
        }

        let error = target - measured;
        let p = self.kp * error;

        // I-term relax: fade out I accumulation while the setpoint moves fast
        // (during flips) to avoid windup-driven bounce-back.
        let setpoint_velocity = (target - self.prev_setpoint) / dt;
        let relax = self.iterm_relax_threshold
            / (self.iterm_relax_threshold + setpoint_velocity.abs());
        self.i_term = (self.i_term + self.ki * error * dt * relax)
            .clamp(-I_TERM_LIMIT, I_TERM_LIMIT);

        // D on measurement (not error) so setpoint steps don't spike D.
        let d_raw = -(measured - self.prev_measurement) / dt;
        let d = self.kd * self.dterm_lowpass.apply(d_raw, dt);

        let ff = self.kf * self.ff_lowpass.apply(setpoint_velocity, dt);

        self.prev_measurement = measured;
        self.prev_setpoint = target;

        p + self.i_term + d + ff
    }

    pub fn reset(&mut self) {
        self.i_term = 0.0;
        self.prev_measurement = 0.0;
        self.prev_setpoint = 0.0;
        self.dterm_lowpass.reset();
        self.ff_lowpass.reset();
        self.initialized = false;
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    /// First-order plant: rate follows command with some gain and lag,
    /// roughly like a quad axis (mix -> angular acceleration).
    fn simulate_plant(pid: &mut PidController, target: f64, steps: usize, dt: f64) -> f64 {
        let plant_gain = 160_000.0; // deg/s^2 per unit of mix (whoop-ish)
        let damping = 12.0; // 1/s aero damping
        let mut rate = 0.0;
        for _ in 0..steps {
            let out = pid.update(target, rate, dt).clamp(-1.0, 1.0);
            let accel = plant_gain * out - damping * rate;
            rate += accel * dt;
        }
        rate
    }

    #[test]
    fn test_pid_tracks_step_setpoint() {
        let mut pid = PidController::new(PidConfig::default());
        let rate = simulate_plant(&mut pid, 300.0, 500, 0.001);
        assert!(
            (rate - 300.0).abs() < 15.0,
            "should track 300 deg/s within 5%, got {rate}"
        );
    }

    #[test]
    fn test_pid_settles_to_zero() {
        let mut pid = PidController::new(PidConfig::default());
        simulate_plant(&mut pid, 300.0, 300, 0.001);
        let rate = simulate_plant(&mut pid, 0.0, 500, 0.001);
        assert!(rate.abs() < 5.0, "should settle near zero, got {rate}");
    }

    #[test]
    fn test_i_term_clamped() {
        let mut pid = PidController::new(PidConfig::default());
        // Saturate: huge persistent error, plant pinned at zero.
        for _ in 0..10_000 {
            pid.update(1000.0, 0.0, 0.001);
        }
        assert!(pid.i_term <= I_TERM_LIMIT + 1e-12);
    }
}
