use serde::{Deserialize, Serialize};

use crate::filters::Pt1Filter;

/// PID gains for one axis. Units: rates in deg/s, output in motor-mix units
/// (the same [-1, 1] scale the mixer adds to throttle).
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
            p: 0.0020,
            i: 0.0300,
            d: 0.000005,
            ff: 0.0001,
        }
    }
}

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
            p: 0.0030,
            i: 0.0500,
            d: 0.0,
            ff: 0.0001,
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
    config: PidConfig,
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
            config,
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
        let p = self.config.p * error;

        // I-term relax: fade out I accumulation while the setpoint moves fast
        // (during flips) to avoid windup-driven bounce-back.
        let setpoint_velocity = (target - self.prev_setpoint) / dt;
        let relax = self.iterm_relax_threshold
            / (self.iterm_relax_threshold + setpoint_velocity.abs());
        self.i_term = (self.i_term + self.config.i * error * dt * relax)
            .clamp(-I_TERM_LIMIT, I_TERM_LIMIT);

        // D on measurement (not error) so setpoint steps don't spike D.
        let d_raw = -(measured - self.prev_measurement) / dt;
        let d = self.config.d * self.dterm_lowpass.apply(d_raw, dt);

        let ff = self.config.ff * self.ff_lowpass.apply(setpoint_velocity, dt);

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
