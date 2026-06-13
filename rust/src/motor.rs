use crate::drone::MotorConfig;

/// Fraction of the no-load speed (kv * V) a loaded motor reaches at full
/// throttle on a nominal-voltage pack. Together with the winding resistance
/// this pins the prop's torque coefficient, so full-throttle current is
/// V * (1 - fraction) / R.
pub const LOADED_SPEED_FRACTION: f64 = 0.85;

const RPM_TO_RAD_S: f64 = std::f64::consts::PI / 30.0;

/// Average-value brushless motor + prop model.
///
/// Electrical: I = (duty * V_pack - omega / kv) / R. The ESC is treated as a
/// synchronous buck converter, so the battery sees duty * I, not I.
/// Mechanical: J * domega/dt = Kt * I - Kt * I0 - k_q * omega^2, where the
/// quadratic term is the prop's aerodynamic drag torque.
///
/// k_q and the thrust coefficient are calibrated at the nominal pack voltage:
/// full duty settles at LOADED_SPEED_FRACTION of no-load speed, where the
/// prop produces the preset's max_thrust.
#[derive(Debug, Clone)]
pub struct ElectricalMotor {
    /// Speed constant in rad/s per volt (kv_rpm * pi / 30).
    kv_rad: f64,
    /// Torque constant N*m/A; equals 1/kv_rad in SI units.
    kt: f64,
    resistance: f64,
    inertia: f64,
    /// No-load (friction-equivalent) current in amps.
    idle_current: f64,
    /// Prop drag torque coefficient: tau = k_q * omega^2.
    k_q: f64,
    /// Thrust coefficient: T = k_thrust * omega^2.
    k_thrust: f64,
    /// Rotor speed in rad/s.
    omega: f64,
}

#[derive(Debug, Clone, Copy)]
pub struct MotorStepOutput {
    /// Current in the motor windings (can be negative while braking).
    pub phase_current_a: f64,
    /// Current seen by the battery (duty-scaled phase current).
    pub battery_current_a: f64,
    pub thrust_n: f64,
    pub rpm: f64,
    /// Reaction torque on the airframe about the motor axis, N·m, positive
    /// with the EM drive torque (kt·(I − I0)): steady state equals the prop
    /// drag torque k_q·ω², spin-up transients add the rotor-acceleration
    /// kick, braking goes negative. This is the real source of yaw
    /// authority.
    pub reaction_torque_nm: f64,
}

impl ElectricalMotor {
    pub fn new(config: &MotorConfig, nominal_pack_voltage: f64) -> Self {
        let kv_rad = config.kv * RPM_TO_RAD_S;
        let kt = if kv_rad > f64::EPSILON { 1.0 / kv_rad } else { 0.0 };
        let resistance = config.resistance_ohm.max(1e-6);
        let omega_loaded = LOADED_SPEED_FRACTION * kv_rad * nominal_pack_voltage;

        let (k_q, k_thrust) = if omega_loaded > 1.0 {
            let full_throttle_current =
                nominal_pack_voltage * (1.0 - LOADED_SPEED_FRACTION) / resistance;
            let load_current = (full_throttle_current - config.idle_current_a).max(0.0);
            (
                kt * load_current / (omega_loaded * omega_loaded),
                config.max_thrust / (omega_loaded * omega_loaded),
            )
        } else {
            (0.0, 0.0)
        };

        Self {
            kv_rad,
            kt,
            resistance,
            inertia: config.rotor_inertia_kg_m2.max(1e-12),
            idle_current: config.idle_current_a.max(0.0),
            k_q,
            k_thrust,
            omega: 0.0,
        }
    }

    pub fn back_emf(&self) -> f64 {
        if self.kv_rad > f64::EPSILON {
            self.omega / self.kv_rad
        } else {
            0.0
        }
    }

    pub fn resistance(&self) -> f64 {
        self.resistance
    }

    pub fn rpm(&self) -> f64 {
        self.omega / RPM_TO_RAD_S
    }

    pub fn set_rpm(&mut self, rpm: f64) {
        self.omega = (rpm * RPM_TO_RAD_S).max(0.0);
    }

    pub fn stop(&mut self) {
        self.omega = 0.0;
    }

    pub fn step(&mut self, duty: f64, pack_voltage: f64, damage: f64, dt: f64) -> MotorStepOutput {
        let duty = duty.clamp(0.0, 1.0);
        let damage = damage.clamp(0.0, 1.0);
        let survival = 1.0 - damage;
        // Damage drops the prop's effective coefficients: thrust scales with the
        // surviving blade radius cubed, drag-torque with the fourth power (it dies
        // faster), so a chipped prop makes less thrust yet free-runs.
        let k_thrust_eff = self.k_thrust * survival * survival * survival;
        let k_q_eff = self.k_q * survival * survival * survival * survival;
        let applied_voltage = duty * pack_voltage.max(0.0);
        let phase_current = (applied_voltage - self.back_emf()) / self.resistance;

        let drive_torque = self.kt * phase_current;
        let friction_torque = self.kt * self.idle_current;
        let prop_torque = k_q_eff * self.omega * self.omega;
        let net_torque = drive_torque - prop_torque - friction_torque;

        self.omega = (self.omega + net_torque / self.inertia * dt).max(0.0);
        // A near-destroyed prop carries almost no aero drag, so guard the rotor at
        // the pack's back-EMF-limited no-load speed (it cannot physically exceed it)
        // — prevents a near-zero-drag stub from integrating to infinity / NaN.
        let ceiling = self.kv_rad * pack_voltage.max(0.0);
        if self.omega > ceiling {
            self.omega = ceiling;
        }

        MotorStepOutput {
            phase_current_a: phase_current,
            battery_current_a: duty * phase_current,
            thrust_n: k_thrust_eff * self.omega * self.omega,
            rpm: self.rpm(),
            reaction_torque_nm: drive_torque - friction_torque,
        }
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::drone::MotorConfig;
    use glam::DVec3;

    fn freestyle_motor() -> MotorConfig {
        MotorConfig {
            kv: 2450.0,
            position: DVec3::ZERO,
            direction: 1,
            max_thrust: 3.5,
            weight_g: 55.0,
            resistance_ohm: 0.10,
            rotor_inertia_kg_m2: 6e-6,
            idle_current_a: 0.7,
        }
    }

    #[test]
    fn test_full_throttle_settles_at_loaded_speed() {
        let v_nom = 4.0 * 3.7;
        let mut motor = ElectricalMotor::new(&freestyle_motor(), v_nom);
        let mut out = motor.step(1.0, v_nom, 0.0, 0.001);
        for _ in 0..2000 {
            out = motor.step(1.0, v_nom, 0.0, 0.001);
        }
        let expected_rpm = LOADED_SPEED_FRACTION * 2450.0 * v_nom;
        assert!(
            (out.rpm - expected_rpm).abs() < expected_rpm * 0.02,
            "expected ~{expected_rpm} rpm, got {}",
            out.rpm
        );
        assert!(
            (out.thrust_n - 3.5).abs() < 3.5 * 0.04,
            "expected ~max_thrust at full throttle on nominal pack, got {}",
            out.thrust_n
        );
    }

    #[test]
    fn test_spin_up_has_inertia() {
        let v_nom = 4.0 * 3.7;
        let mut motor = ElectricalMotor::new(&freestyle_motor(), v_nom);
        let steady_rpm = LOADED_SPEED_FRACTION * 2450.0 * v_nom;

        // After 2 ms it must NOT be at speed (the old first-order ESC filter
        // with tau=20ms would already be at ~10%; a real rotor is slower from
        // standstill is fine, the point is it isn't instant)...
        for _ in 0..2 {
            motor.step(1.0, v_nom, 0.0, 0.001);
        }
        assert!(motor.rpm() < steady_rpm * 0.5, "spin-up must not be instant");

        // ...but it must reach 90% within 150 ms.
        for _ in 0..148 {
            motor.step(1.0, v_nom, 0.0, 0.001);
        }
        assert!(
            motor.rpm() > steady_rpm * 0.9,
            "spin-up too slow: {} of {steady_rpm}",
            motor.rpm()
        );
    }

    #[test]
    fn test_full_throttle_current_matches_resistance() {
        let v_nom = 4.0 * 3.7;
        let mut motor = ElectricalMotor::new(&freestyle_motor(), v_nom);
        let mut out = motor.step(1.0, v_nom, 0.0, 0.001);
        for _ in 0..3000 {
            out = motor.step(1.0, v_nom, 0.0, 0.001);
        }
        let expected = v_nom * (1.0 - LOADED_SPEED_FRACTION) / 0.10;
        assert!(
            (out.phase_current_a - expected).abs() < expected * 0.05,
            "expected ~{expected} A, got {}",
            out.phase_current_a
        );
    }

    #[test]
    fn test_zero_duty_brakes_motor() {
        let v_nom = 4.0 * 3.7;
        let mut motor = ElectricalMotor::new(&freestyle_motor(), v_nom);
        for _ in 0..2000 {
            motor.step(1.0, v_nom, 0.0, 0.001);
        }
        let spinning = motor.rpm();
        for _ in 0..500 {
            motor.step(0.0, v_nom, 0.0, 0.001);
        }
        assert!(motor.rpm() < spinning * 0.2, "motor should spin down quickly");
        assert!(motor.rpm() >= 0.0);
    }

    #[test]
    fn test_dead_pack_no_nan() {
        let mut motor = ElectricalMotor::new(&freestyle_motor(), 0.0);
        for _ in 0..100 {
            let out = motor.step(1.0, 0.0, 0.0, 0.001);
            assert!(out.rpm.is_finite() && out.thrust_n.is_finite());
            assert!(out.phase_current_a.is_finite());
        }
        assert_eq!(motor.rpm(), 0.0);
    }

    #[test]
    fn test_destroyed_prop_makes_no_thrust() {
        let v_nom = 4.0 * 3.7;
        let mut motor = ElectricalMotor::new(&freestyle_motor(), v_nom);
        let mut out = motor.step(1.0, v_nom, 1.0, 0.001);
        for _ in 0..3000 {
            out = motor.step(1.0, v_nom, 1.0, 0.001);
        }
        assert!(
            out.thrust_n < 0.01,
            "a destroyed prop must make essentially no thrust, got {}",
            out.thrust_n
        );
        // The rotor still spins (and finitely so — the free-run ceiling holds).
        assert!(out.rpm.is_finite(), "rpm must stay finite, got {}", out.rpm);
        assert!(out.rpm > 0.0, "a powered destroyed prop still spins, got {}", out.rpm);
    }

    #[test]
    fn test_damage_frees_rotor_and_cuts_current() {
        let v_nom = 4.0 * 3.7;
        let mut healthy = ElectricalMotor::new(&freestyle_motor(), v_nom);
        let mut damaged = ElectricalMotor::new(&freestyle_motor(), v_nom);
        let mut out_healthy = healthy.step(1.0, v_nom, 0.0, 0.001);
        let mut out_damaged = damaged.step(1.0, v_nom, 0.5, 0.001);
        for _ in 0..3000 {
            out_healthy = healthy.step(1.0, v_nom, 0.0, 0.001);
            out_damaged = damaged.step(1.0, v_nom, 0.5, 0.001);
        }
        // Less drag torque ⇒ the damaged rotor free-runs faster...
        assert!(
            out_damaged.rpm > out_healthy.rpm,
            "a damaged prop should free-run faster: damaged {} vs healthy {}",
            out_damaged.rpm,
            out_healthy.rpm
        );
        // ...drawing less battery current (higher back-EMF, lower torque load)...
        assert!(
            out_damaged.battery_current_a < out_healthy.battery_current_a,
            "a damaged prop should pull less current: damaged {} vs healthy {}",
            out_damaged.battery_current_a,
            out_healthy.battery_current_a
        );
        // ...and still making less thrust than a healthy prop.
        assert!(
            out_damaged.thrust_n < out_healthy.thrust_n,
            "a damaged prop should make less thrust: damaged {} vs healthy {}",
            out_damaged.thrust_n,
            out_healthy.thrust_n
        );
    }
}
