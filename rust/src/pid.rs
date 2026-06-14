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

/// Last computed PID terms, in motor-mix units (for blackbox/telemetry).
#[derive(Debug, Clone, Copy, Default)]
pub struct PidTerms {
    pub p: f64,
    pub i: f64,
    pub d: f64,
    pub ff: f64,
}

/// Single-axis rate PID with D-on-measurement, I-term relax, anti-windup,
/// and setpoint feed-forward.
#[derive(Debug, Clone)]
pub struct PidController {
    last_terms: PidTerms,
    kp: f64,
    ki: f64,
    kd: f64,
    kf: f64,
    i_term: f64,
    prev_measurement: f64,
    prev_setpoint: f64,
    dterm_lowpass: Pt1Filter,
    ff_lowpass: Pt1Filter,
    /// BF iterm_relax: 15 Hz lowpass on the setpoint; the high-pass residue
    /// (how hard the stick is moving) fades I accumulation.
    relax_lowpass: Pt1Filter,
    iterm_relax: bool,
    initialized: bool,
}

const I_TERM_LIMIT: f64 = 0.3;
/// BF ITERM_RELAX_CUTOFF: setpoint lowpass for the relax high-pass, Hz.
const ITERM_RELAX_CUTOFF_HZ: f64 = 15.0;
/// BF ITERM_RELAX_SETPOINT_THRESHOLD: setpoint hpf (deg/s) at which I fully stops.
const ITERM_RELAX_SETPOINT_THRESHOLD: f64 = 40.0;

impl PidController {
    pub fn new(config: PidConfig) -> Self {
        Self {
            last_terms: PidTerms::default(),
            kp: config.p * P_SCALE,
            ki: config.i * I_SCALE,
            kd: config.d * D_SCALE,
            kf: config.ff * FF_SCALE,
            i_term: 0.0,
            prev_measurement: 0.0,
            prev_setpoint: 0.0,
            dterm_lowpass: Pt1Filter::new(100.0),
            ff_lowpass: Pt1Filter::new(50.0),
            relax_lowpass: Pt1Filter::new(ITERM_RELAX_CUTOFF_HZ),
            iterm_relax: true,
            initialized: false,
        }
    }

    /// BF default is ITERM_RELAX_RP: relax on roll/pitch, off on yaw.
    pub fn with_iterm_relax(mut self, enabled: bool) -> Self {
        self.iterm_relax = enabled;
        self
    }

    /// target/measured in deg/s; returns a motor-mix contribution.
    pub fn update(&mut self, target: f64, measured: f64, dt: f64) -> f64 {
        self.update_with_overrides(target, target, measured, dt, 1.0, 1.0)
    }

    /// Like `update`, but feedforward derives from `ff_setpoint` instead of
    /// the tracked target. Matches BF, where FF comes from RC stick deltas:
    /// in Angle/Horizon the level controller's setpoint contains attitude
    /// feedback, and running FF on it acts like negative rotor inertia and
    /// destabilizes the rate loop.
    pub fn update_with_ff(
        &mut self,
        target: f64,
        ff_setpoint: f64,
        measured: f64,
        dt: f64,
    ) -> f64 {
        self.update_with_overrides(target, ff_setpoint, measured, dt, 1.0, 1.0)
    }

    /// Full-featured update: like `update_with_ff` but with runtime gain
    /// overrides for BF features computed outside the PID (TPA, anti-gravity,
    /// D-min). `i_boost` multiplies Ki before accumulation (anti-gravity:
    /// values > 1 boost I during throttle transients). `d_scale` multiplies
    /// the D output (TPA attenuation and D-min interpolation; values 0..1
    /// reduce D, > 1 would increase it). When both are 1.0 the output is
    /// bit-identical to update_with_ff.
    pub fn update_with_overrides(
        &mut self,
        target: f64,
        ff_setpoint: f64,
        measured: f64,
        dt: f64,
        i_boost: f64,
        d_scale: f64,
    ) -> f64 {
        if !self.initialized {
            self.prev_measurement = measured;
            self.prev_setpoint = ff_setpoint;
            self.initialized = true;
        }

        let error = target - measured;
        let p = self.kp * error;

        // I-term relax (BF setpoint mode): fade I accumulation by how far the
        // setpoint sits above its own 15 Hz lowpass, i.e. during fast stick
        // moves, to avoid windup-driven bounce-back. Always let I unwind.
        // Driven by `target` (the rate setpoint fed to this PID), matching BF
        // applyItermRelax, which runs on currentPidSetpoint — in Angle/Horizon
        // that is the angle controller's output, and relaxing off it actually
        // damps the angle-mode limit cycle. (Feedforward, separately, uses the
        // raw stick via `ff_setpoint` — that is the signal that must NOT carry
        // attitude feedback.)
        let mut iterm_error = error;
        let setpoint_lpf = self.relax_lowpass.apply(target, dt);
        if self.iterm_relax {
            let setpoint_hpf = (target - setpoint_lpf).abs();
            let relax_factor =
                (1.0 - setpoint_hpf / ITERM_RELAX_SETPOINT_THRESHOLD).max(0.0);
            let is_decreasing_i =
                (self.i_term > 0.0 && error < 0.0) || (self.i_term < 0.0 && error > 0.0);
            if !is_decreasing_i {
                iterm_error *= relax_factor;
            }
        }
        // Anti-gravity: i_boost > 1 during fast throttle transients, per BF.
        self.i_term = (self.i_term + self.ki * i_boost * iterm_error * dt)
            .clamp(-I_TERM_LIMIT, I_TERM_LIMIT);

        // D on measurement (not error) so setpoint steps don't spike D.
        let d_raw = -(measured - self.prev_measurement) / dt;
        // TPA / D-min: d_scale reduces D toward zero (TPA) or d_min value.
        let d = self.kd * d_scale * self.dterm_lowpass.apply(d_raw, dt);

        let setpoint_velocity = (ff_setpoint - self.prev_setpoint) / dt;
        let ff = self.kf * self.ff_lowpass.apply(setpoint_velocity, dt);

        self.prev_measurement = measured;
        self.prev_setpoint = ff_setpoint;

        self.last_terms = PidTerms {
            p,
            i: self.i_term,
            d,
            ff,
        };
        p + self.i_term + d + ff
    }

    pub fn last_terms(&self) -> PidTerms {
        self.last_terms
    }

    pub fn reset(&mut self) {
        self.last_terms = PidTerms::default();
        self.i_term = 0.0;
        self.prev_measurement = 0.0;
        self.prev_setpoint = 0.0;
        self.dterm_lowpass.reset();
        self.ff_lowpass.reset();
        self.relax_lowpass.reset();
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
    fn test_iterm_relax_gates_i_during_stick_moves() {
        // Right after a setpoint step the 15 Hz lowpass lags far behind, the
        // hpf exceeds 40 deg/s, and I must not accumulate. Warm up at center
        // stick first (the lowpass seeds itself with its first sample).
        let mut pid = PidController::new(PidConfig::default());
        for _ in 0..50 {
            pid.update(0.0, 0.0, 0.001);
        }
        for _ in 0..5 {
            pid.update(300.0, 0.0, 0.001);
        }
        let early_i = pid.i_term;
        // Once the lowpass converges (hpf < 40), I accumulates normally.
        for _ in 0..500 {
            pid.update(300.0, 0.0, 0.001);
        }
        assert!(
            early_i.abs() < 1e-4,
            "I must stay frozen during the step, got {early_i}"
        );
        assert!(pid.i_term > early_i + 0.01, "I should grow once the stick settles");
    }

    #[test]
    fn test_iterm_relax_still_lets_i_unwind() {
        // Accumulated +I with a sudden negative error during a fast stick
        // move: BF always lets I decrease (anti-windup is never relaxed).
        let mut pid = PidController::new(PidConfig::default());
        for _ in 0..500 {
            pid.update(100.0, 0.0, 0.001);
        }
        let wound = pid.i_term;
        assert!(wound > 0.0);
        // Hard reversal: setpoint slams negative (hpf > threshold) while the
        // error is negative; I must shrink immediately despite the relax.
        pid.update(-300.0, 50.0, 0.001);
        assert!(pid.i_term < wound, "I must unwind during reversal");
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
