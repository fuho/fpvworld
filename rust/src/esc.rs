//! ESC (Electronic Speed Controller) layer.
//!
//! Sits between the flight-controller mixer output and the electrical motor
//! model. Per motor, in order:
//!
//!   1. `throttle_curve` applied to collective throttle **before** the mixer
//!      (done in realistic.rs). This file does steps 2-5.
//!   2. `deadband`: duty below it → 0 (beeper territory on a real ESC).
//!   3. PT1 duty slew (tau = `response_time`): extra lag on top of rotor inertia.
//!   4. Active braking: when commanded duty < current slewed duty, apply a
//!      spin-down torque multiplier proportional to `braking`. The effective
//!      "braking duty" fed to the motor is `slewed - braking * (slewed - commanded)`.
//!      (braking=0 → plain coast; braking=1 → full hard-brake extra pull-down).
//!   5. Final duty clamp to [min_throttle, max_throttle].
//!      Zero duty (deadband kill) bypasses the floor so the motor can
//!      actually stop.

use crate::drone::EscConfig;

/// Per-motor slew state for the ESC layer.
#[derive(Debug, Clone)]
pub struct EscState {
    /// Current slewed duty per motor. Tracks the physical RPM trajectory
    /// before any active-braking adjustment. Initialised to 0.
    pub slewed_duty: [f64; 4],
}

impl EscState {
    pub fn new() -> Self {
        Self {
            slewed_duty: [0.0; 4],
        }
    }

    /// Process one physics tick of ESC logic for all four motors.
    ///
    /// `commanded` — mixer output slice (4 values, 0..=1).
    /// `dt`        — physics timestep (seconds).
    ///
    /// Returns per-motor effective duty clamped and filtered, ready to pass
    /// directly to `ElectricalMotor::step`.
    pub fn step(&mut self, esc: &EscConfig, commanded: &[f64], dt: f64) -> [f64; 4] {
        let mut out = [0.0f64; 4];
        let tau = esc.response_time.max(1e-6);
        let alpha = 1.0 - (-dt / tau).exp();

        for i in 0..4 {
            // Clamp the raw commanded duty to [0, 1] so a caller passing > 1.0
            // (e.g. from an unclamped mix or a test) cannot drive the slew state
            // above 1.0 and cause integrator wind-up beyond the physical range.
            let cmd = commanded.get(i).copied().unwrap_or(0.0).clamp(0.0, 1.0);

            // Step 2: deadband — below the threshold the motor is commanded off.
            let target = if cmd < esc.deadband { 0.0 } else { cmd };

            // Step 3: PT1 slew.
            let new_slewed = self.slewed_duty[i] + alpha * (target - self.slewed_duty[i]);

            // Step 4: active braking — only when spinning down.
            let effective = if target < self.slewed_duty[i] {
                // Pull the duty below the slewed trajectory by braking fraction
                // of the remaining gap between slewed and target.
                let extra_pulldown = esc.braking * (new_slewed - target).max(0.0);
                (new_slewed - extra_pulldown).max(0.0)
            } else {
                new_slewed
            };

            // Step 5: final clamp. Zero effective duty (deadband or braking to
            // floor) bypasses min_throttle so the motor can actually stop.
            let duty = if effective == 0.0 || target == 0.0 {
                0.0
            } else {
                effective.clamp(esc.min_throttle, esc.max_throttle)
            };

            // Store slewed (pre-braking) so the slew tracks physical RPM.
            self.slewed_duty[i] = new_slewed;
            out[i] = duty;
        }

        out
    }
}

impl Default for EscState {
    fn default() -> Self {
        Self::new()
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::drone::EscConfig;

    /// Below-deadband command should converge to zero output.
    #[test]
    fn test_deadband_kills_low_duty() {
        let esc = EscConfig {
            deadband: 0.02,
            min_throttle: 0.05,
            max_throttle: 1.0,
            throttle_curve: 1.0,
            response_time: 0.001, // very fast slew so it converges quickly
            braking: 0.0,
        };
        let mut state = EscState::new();
        let commanded = [0.01, 0.01, 0.01, 0.01];
        // Run many steps to converge
        let mut last = [1.0f64; 4];
        for _ in 0..500 {
            last = state.step(&esc, &commanded, 0.001);
        }
        for &d in &last {
            assert_eq!(d, 0.0, "deadband should drive output to 0, got {}", d);
        }
    }

    /// After one very small dt step the slew should have barely moved.
    #[test]
    fn test_slew_lags_step() {
        let esc = EscConfig {
            deadband: 0.001, // below commanded 1.0 so deadband doesn't fire
            min_throttle: 0.05,
            max_throttle: 1.0,
            throttle_curve: 1.0,
            response_time: 0.02,
            braking: 0.0,
        };
        let mut state = EscState::new();
        let commanded = [1.0; 4];
        let out = state.step(&esc, &commanded, 0.001);
        // After one 1ms step with tau=20ms, alpha=1-exp(-0.05)≈0.0488
        // new_slewed ≈ 0 + 0.0488 * (1-0) = 0.0488, clamped to min_throttle=0.05
        for &d in &out {
            assert!(d < 0.1, "slew should lag: expected < 0.1 after 1ms, got {}", d);
        }
    }

    /// With braking=1, dropping from 0.8 to 0.1 should go lower than braking=0.
    #[test]
    fn test_braking_pulls_down_faster() {
        let esc_coast = EscConfig {
            deadband: 0.001,
            min_throttle: 0.05,
            max_throttle: 1.0,
            throttle_curve: 1.0,
            response_time: 0.02,
            braking: 0.0,
        };
        let esc_brake = EscConfig {
            braking: 1.0,
            ..esc_coast.clone()
        };

        // Pre-warm both states to 0.8
        let mut state_coast = EscState::new();
        let mut state_brake = EscState::new();
        let warmup = [0.8; 4];
        for _ in 0..500 {
            state_coast.step(&esc_coast, &warmup, 0.001);
            state_brake.step(&esc_brake, &warmup, 0.001);
        }

        // Now command a drop to 0.1 for one step
        let commanded = [0.1; 4];
        let out_coast = state_coast.step(&esc_coast, &commanded, 0.001);
        let out_brake = state_brake.step(&esc_brake, &commanded, 0.001);

        for i in 0..4 {
            assert!(
                out_brake[i] < out_coast[i],
                "braking ESC should output lower duty than coast on spin-down: brake={} coast={}",
                out_brake[i],
                out_coast[i]
            );
        }
    }

    /// Commanded 0.5 with min_throttle=0.1 should eventually output >= 0.1.
    #[test]
    fn test_min_throttle_floor_applied() {
        let esc = EscConfig {
            deadband: 0.01,
            min_throttle: 0.1,
            max_throttle: 1.0,
            throttle_curve: 1.0,
            response_time: 0.005,
            braking: 0.0,
        };
        let mut state = EscState::new();
        let commanded = [0.5; 4];
        let mut last = [0.0f64; 4];
        for _ in 0..500 {
            last = state.step(&esc, &commanded, 0.001);
        }
        for &d in &last {
            assert!(
                d >= esc.min_throttle,
                "min_throttle floor not applied: got {}",
                d
            );
        }
    }

    /// Commanded 1.0 with max_throttle=0.9 should eventually output <= 0.9.
    #[test]
    fn test_max_throttle_ceiling_applied() {
        let esc = EscConfig {
            deadband: 0.01,
            min_throttle: 0.05,
            max_throttle: 0.9,
            throttle_curve: 1.0,
            response_time: 0.005,
            braking: 0.0,
        };
        let mut state = EscState::new();
        let commanded = [1.0; 4];
        let mut last = [0.0f64; 4];
        for _ in 0..500 {
            last = state.step(&esc, &commanded, 0.001);
        }
        for &d in &last {
            assert!(
                d <= esc.max_throttle,
                "max_throttle ceiling not applied: got {}",
                d
            );
        }
    }

    /// Per-motor desync: if motor 0 and motor 2 have independently different
    /// commanded duties (as happens during a roll manoeuvre), their slew states
    /// must evolve independently. After diverging commands, both motors must
    /// converge toward their own targets without cross-contaminating each other.
    #[test]
    fn test_per_motor_slew_state_is_independent() {
        let esc = EscConfig {
            deadband: 0.005,
            min_throttle: 0.04,
            max_throttle: 1.0,
            throttle_curve: 1.0,
            response_time: 0.02,
            braking: 0.0,
        };
        let mut state = EscState::new();
        // Warm all motors to 0.5.
        for _ in 0..1000 {
            state.step(&esc, &[0.5; 4], 0.001);
        }
        // Now command motor 0 to 0.9 and motor 2 to 0.1 (roll mix).
        // Motor 1 and 3 stay at 0.5.
        let diverged = [0.9, 0.5, 0.1, 0.5];
        let mut last = [0.0f64; 4];
        for _ in 0..1000 {
            last = state.step(&esc, &diverged, 0.001);
        }
        // Motor 0 should have slewed up to ~0.9; motor 2 down to ~0.1.
        assert!(last[0] > 0.85, "motor 0 should converge toward 0.9, got {}", last[0]);
        assert!(last[2] < 0.15, "motor 2 should converge toward 0.1, got {}", last[2]);
        // Motors 1 and 3 should stay near 0.5 (unaffected by motors 0 and 2).
        assert!(
            (last[1] - 0.5).abs() < 0.05,
            "motor 1 should stay near 0.5, got {}",
            last[1]
        );
        assert!(
            (last[3] - 0.5).abs() < 0.05,
            "motor 3 should stay near 0.5, got {}",
            last[3]
        );
    }

    /// Over-current edge: even if commanded duty is above max_throttle, the
    /// output must be clamped; the slew state must also track within [0, 1]
    /// so the next step doesn't suffer from integrator wind-up beyond range.
    #[test]
    fn test_overcurrent_clamp_and_no_windup() {
        let esc = EscConfig {
            deadband: 0.01,
            min_throttle: 0.05,
            max_throttle: 0.8,
            throttle_curve: 1.0,
            response_time: 0.005,
            braking: 0.0,
        };
        let mut state = EscState::new();
        // Command 1.2 (beyond physical range and beyond max_throttle).
        // The step() impl clamps commanded to 0..=1 before processing, so
        // slewed_duty must stay ≤ 1.0 and output ≤ max_throttle.
        let commanded = [1.2f64; 4]; // caller may pass > 1
        let mut last = [0.0f64; 4];
        for _ in 0..500 {
            last = state.step(&esc, &commanded, 0.001);
        }
        for (i, &d) in last.iter().enumerate() {
            assert!(
                d <= esc.max_throttle,
                "motor {i} output must not exceed max_throttle: got {d}"
            );
            assert!(
                d >= 0.0,
                "motor {i} output must not go negative: got {d}"
            );
            assert!(
                state.slewed_duty[i] <= 1.0,
                "motor {i} slew state must not wind up beyond 1.0: got {}",
                state.slewed_duty[i]
            );
        }
    }

    /// Zero response_time (tau clamped to 1e-6): the ESC should converge
    /// essentially instantly (within floating-point tolerance over 10 steps).
    #[test]
    fn test_zero_response_time_converges_instantly() {
        let esc = EscConfig {
            deadband: 0.005,
            min_throttle: 0.04,
            max_throttle: 1.0,
            throttle_curve: 1.0,
            response_time: 0.0, // tau clamped to 1e-6 inside step()
            braking: 0.0,
        };
        let mut state = EscState::new();
        let commanded = [0.7; 4];
        let mut last = [0.0f64; 4];
        for _ in 0..10 {
            last = state.step(&esc, &commanded, 0.001);
        }
        for &d in &last {
            assert!(
                (d - 0.7).abs() < 0.001,
                "zero response_time should converge in ~1 step, got {d}"
            );
        }
    }
}
