use glam::{DQuat, DVec3};

use super::PhysicsEngine;
use crate::config;
use crate::controller::ControllerInput;
use crate::drone::{DroneConfig, DroneState, MotorState};
use crate::imu::Imu;
use crate::mixer::{apply_airmode, mix_motors};
use crate::pid::PidController;

/// Realistic engine: a Betaflight-style flight controller in the loop.
/// Sticks command target body rates (rate curves); a simulated gyro feeds
/// per-axis rate PIDs; PID outputs drive the mixer with airmode.
///
/// Body frame: x = right (pitch axis), y = forward (roll axis), z = up (yaw axis).
#[derive(Debug)]
pub struct RealisticPhysics {
    config: DroneConfig,
    state: DroneState,
    imu: Imu,
    pid_pitch: PidController, // body x
    pid_roll: PidController,  // body y
    pid_yaw: PidController,   // body z
}

const RAD_TO_DEG: f64 = 180.0 / std::f64::consts::PI;
// Lighter passive damping than the simple engine: the PID loop does the
// stabilizing; this only represents aerodynamic rotation drag.
const AERO_ANGULAR_DAMPING_TAU: f64 = 0.6;

impl RealisticPhysics {
    pub fn new(config: DroneConfig) -> Self {
        let battery_voltage =
            config.battery.cell_count as f64 * config::BATTERY_NOMINAL_VOLTAGE_PER_CELL;
        let battery_capacity = config.battery.capacity_mah;

        let motors = config
            .motors
            .iter()
            .map(|_| MotorState {
                current_rpm: 0.0,
                target_rpm: 0.0,
                thrust: 0.0,
                current_draw_a: 0.0,
            })
            .collect();

        let fc = config.fc;
        Self {
            state: DroneState {
                position: DVec3::ZERO,
                orientation: DQuat::IDENTITY,
                linear_velocity: DVec3::ZERO,
                angular_velocity: DVec3::ZERO,
                motors,
                battery_voltage,
                battery_remaining_mah: battery_capacity,
                armed: false,
                on_ground: true,
            },
            imu: Imu::new(0xF1EE7),
            pid_pitch: PidController::new(fc.pid.pitch),
            pid_roll: PidController::new(fc.pid.roll),
            pid_yaw: PidController::new(fc.pid.yaw),
            config,
        }
    }

    fn reset_fc(&mut self) {
        self.pid_pitch.reset();
        self.pid_roll.reset();
        self.pid_yaw.reset();
        self.imu.reset();
    }

    fn run_flight_controller(&mut self, input: &ControllerInput, dt: f64) -> Vec<f64> {
        let fc = &self.config.fc;

        // Stick -> target body rates (deg/s). Sign map for our body frame:
        // +pitch input = nose down = -x rate; +roll = roll right = +y rate;
        // +yaw = yaw right = -z rate.
        let target_x = -fc.rates.pitch.target_rate_deg_s(input.pitch as f64);
        let target_y = fc.rates.roll.target_rate_deg_s(input.roll as f64);
        let target_z = -fc.rates.yaw.target_rate_deg_s(input.yaw as f64);

        let gyro = self
            .imu
            .update(self.state.angular_velocity * RAD_TO_DEG, dt);

        let out_x = self.pid_pitch.update(target_x, gyro.x, dt);
        let out_y = self.pid_roll.update(target_y, gyro.y, dt);
        let out_z = self.pid_yaw.update(target_z, gyro.z, dt);

        let throttle = (input.throttle as f64).clamp(0.0, 1.0);
        let mut mix = mix_motors(throttle, out_x, out_y, out_z, &self.config.motors);

        if fc.airmode {
            apply_airmode(&mut mix, fc.motor_idle);
        } else {
            for m in mix.iter_mut() {
                *m = m.clamp(if *m > 0.0 { fc.motor_idle } else { 0.0 }, 1.0);
            }
        }
        mix
    }

    fn update_motors(&mut self, mix: &[f64], dt: f64) {
        let voltage = self.state.battery_voltage;
        for (i, motor) in self.state.motors.iter_mut().enumerate() {
            let motor_config = &self.config.motors[i];
            let esc_config = &self.config.esc;
            let max_rpm = voltage * motor_config.kv;

            motor.target_rpm = mix[i].clamp(0.0, 1.0) * max_rpm;

            let response_factor = 1.0 - (-dt / esc_config.response_time).exp();
            motor.current_rpm += (motor.target_rpm - motor.current_rpm) * response_factor;

            let rpm_ratio = if max_rpm > f64::EPSILON {
                motor.current_rpm / max_rpm
            } else {
                0.0
            };
            motor.thrust = rpm_ratio * rpm_ratio * motor_config.max_thrust;
            motor.current_draw_a = motor.thrust * 0.01;
        }
    }

    fn calculate_forces(&self) -> (DVec3, DVec3) {
        let mut total_thrust = 0.0;
        let mut torque = DVec3::ZERO;

        for (i, motor) in self.state.motors.iter().enumerate() {
            total_thrust += motor.thrust;

            let motor_config = &self.config.motors[i];
            let arm_vector = motor_config.position;
            let thrust_vector = DVec3::new(0.0, 0.0, motor.thrust);
            torque += arm_vector.cross(thrust_vector);
            torque += DVec3::new(0.0, 0.0, motor.thrust * 0.01 * motor_config.direction as f64);
        }

        let up = self.state.orientation * DVec3::Z;
        let thrust_force = up * total_thrust;
        let gravity = DVec3::new(0.0, 0.0, -config::GRAVITY * self.config.total_mass_kg());

        // Aerodynamic drag from the preset: F = 1/2 * rho * Cd * A * v^2.
        let velocity = self.state.linear_velocity;
        let speed = velocity.length();
        let drag = if speed > 0.001 {
            let drag_magnitude = 0.5
                * config::AIR_DENSITY
                * self.config.drag_coefficient
                * self.config.cross_sectional_area
                * speed
                * speed;
            -velocity.normalize() * drag_magnitude
        } else {
            DVec3::ZERO
        };

        (thrust_force + gravity + drag, torque)
    }

    fn update_battery(&mut self, dt: f64) {
        let total_current: f64 = self.state.motors.iter().map(|m| m.current_draw_a).sum();

        let internal_resistance =
            self.config.battery.cell_count as f64 * config::BATTERY_INTERNAL_RESISTANCE_PER_CELL;
        let voltage_sag = total_current * internal_resistance;

        let nominal_voltage =
            self.config.battery.cell_count as f64 * config::BATTERY_NOMINAL_VOLTAGE_PER_CELL;
        self.state.battery_voltage = (nominal_voltage - voltage_sag).max(0.0);

        let current_mah = total_current * 1000.0 / 3600.0;
        self.state.battery_remaining_mah =
            (self.state.battery_remaining_mah - current_mah * dt).max(0.0);
    }
}

impl PhysicsEngine for RealisticPhysics {
    fn step(&mut self, dt: f64, input: &ControllerInput) -> &DroneState {
        if self.state.armed {
            let mix = self.run_flight_controller(input, dt);
            self.update_motors(&mix, dt);
        } else {
            for motor in &mut self.state.motors {
                motor.target_rpm = 0.0;
                motor.current_rpm = 0.0;
                motor.thrust = 0.0;
                motor.current_draw_a = 0.0;
            }
            self.reset_fc();
        }

        let (force, torque) = self.calculate_forces();
        let mass = self.config.total_mass_kg();
        let moi = self.config.moment_of_inertia();

        let acceleration = force / mass;
        self.state.linear_velocity += acceleration * dt;
        self.state.position += self.state.linear_velocity * dt;

        // Torque and angular velocity are body-frame quantities.
        let angular_acceleration =
            DVec3::new(torque.x / moi.x, torque.y / moi.y, torque.z / moi.z);
        self.state.angular_velocity += angular_acceleration * dt;
        self.state.angular_velocity *= (-dt / AERO_ANGULAR_DAMPING_TAU).exp();

        let angular_speed = self.state.angular_velocity.length();
        if angular_speed > 1e-9 {
            let delta = DQuat::from_axis_angle(
                self.state.angular_velocity / angular_speed,
                angular_speed * dt,
            );
            self.state.orientation = (self.state.orientation * delta).normalize();
        }

        if self.state.position.z <= 0.0 {
            self.state.position.z = 0.0;
            self.state.linear_velocity.z = self.state.linear_velocity.z.max(0.0);
            self.state.on_ground = true;
        } else {
            self.state.on_ground = false;
        }

        self.update_battery(dt);
        &self.state
    }

    fn reset(&mut self) {
        let armed = false;
        self.state = DroneState {
            position: DVec3::ZERO,
            orientation: DQuat::IDENTITY,
            linear_velocity: DVec3::ZERO,
            angular_velocity: DVec3::ZERO,
            motors: self
                .config
                .motors
                .iter()
                .map(|_| MotorState {
                    current_rpm: 0.0,
                    target_rpm: 0.0,
                    thrust: 0.0,
                    current_draw_a: 0.0,
                })
                .collect(),
            battery_voltage: self.config.battery.cell_count as f64
                * config::BATTERY_NOMINAL_VOLTAGE_PER_CELL,
            battery_remaining_mah: self.config.battery.capacity_mah,
            armed,
            on_ground: true,
        };
        self.reset_fc();
    }

    fn get_state(&self) -> &DroneState {
        &self.state
    }

    fn get_config(&self) -> &DroneConfig {
        &self.config
    }

    fn set_config(&mut self, config: DroneConfig) {
        self.config = config;
        let fc = self.config.fc;
        self.pid_pitch = PidController::new(fc.pid.pitch);
        self.pid_roll = PidController::new(fc.pid.roll);
        self.pid_yaw = PidController::new(fc.pid.yaw);
        self.reset();
    }

    fn set_position(&mut self, position: DVec3) {
        self.state.position = position;
        self.state.on_ground = position.z <= 0.0;
    }

    fn set_state(&mut self, state: DroneState) {
        self.state = state;
        self.reset_fc();
    }

    fn arm(&mut self) {
        self.state.armed = true;
        self.reset_fc();
    }

    fn disarm(&mut self) {
        self.state.armed = false;
        for motor in &mut self.state.motors {
            motor.target_rpm = 0.0;
            motor.current_rpm = 0.0;
            motor.thrust = 0.0;
            motor.current_draw_a = 0.0;
        }
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::presets::micro_whoop::create_micro_whoop_config;

    fn airborne() -> RealisticPhysics {
        let config = create_micro_whoop_config();
        let mut physics = RealisticPhysics::new(config);
        physics.arm();
        physics.state.position = DVec3::new(0.0, 0.0, 5.0);
        physics
    }

    fn input_with(throttle: f32, yaw: f32, pitch: f32, roll: f32) -> ControllerInput {
        ControllerInput {
            throttle,
            yaw,
            pitch,
            roll,
            armed: true,
            aux1: 0.0,
            aux2: 0.0,
        }
    }

    #[test]
    fn test_initial_state() {
        let physics = RealisticPhysics::new(create_micro_whoop_config());
        let state = physics.get_state();
        assert_eq!(state.position, DVec3::ZERO);
        assert_eq!(state.orientation, DQuat::IDENTITY);
        assert!(!state.armed);
        assert!(state.on_ground);
    }

    #[test]
    fn test_stays_grounded_at_idle() {
        let config = create_micro_whoop_config();
        let mut physics = RealisticPhysics::new(config);
        physics.arm();
        let input = input_with(0.0, 0.0, 0.0, 0.0);
        for _ in 0..1000 {
            physics.step(0.001, &input);
        }
        let state = physics.get_state();
        assert!(state.on_ground, "idle thrust must not lift the drone");
        assert_eq!(state.position.z, 0.0);
    }

    #[test]
    fn test_gravity_in_air() {
        let mut physics = airborne();
        let input = input_with(0.0, 0.0, 0.0, 0.0);
        physics.step(0.001, &input);
        assert!(physics.get_state().linear_velocity.z < 0.0);
    }

    #[test]
    fn test_no_nan_with_dead_battery() {
        let mut config = create_micro_whoop_config();
        config.battery.cell_count = 0; // nominal voltage 0 -> max_rpm 0

        let mut physics = RealisticPhysics::new(config);
        physics.arm();
        physics.state.position = DVec3::new(0.0, 0.0, 5.0);

        let input = input_with(1.0, 0.0, 0.5, 0.0);
        for _ in 0..200 {
            physics.step(0.001, &input);
        }

        let state = physics.get_state();
        assert!(state.position.is_finite());
        assert!(state.orientation.is_finite());
        assert!(state.angular_velocity.is_finite());
        for motor in &state.motors {
            assert!(motor.thrust.is_finite() && motor.current_rpm.is_finite());
        }
    }

    #[test]
    fn test_holds_attitude_hands_off() {
        // Centered sticks: the rate loop should hold near-zero body rates
        // despite gyro noise; the quad stays essentially level.
        let mut physics = airborne();
        let input = input_with(0.65, 0.0, 0.0, 0.0);
        for _ in 0..2000 {
            physics.step(0.001, &input);
        }
        let state = physics.get_state();
        let up = state.orientation * DVec3::Z;
        assert!(
            up.z > 0.98,
            "should stay level after 2 s hands-off, up = {up:?}"
        );
        assert!(state.angular_velocity.length() < 0.5, "rates should be near zero");
    }

    #[test]
    fn test_tracks_commanded_roll_rate() {
        let mut physics = airborne();
        let input = input_with(0.65, 0.0, 0.0, 1.0);
        for _ in 0..400 {
            physics.step(0.001, &input);
        }
        let measured_deg_s = physics.get_state().angular_velocity.y * RAD_TO_DEG;
        let target = physics.config.fc.rates.roll.max_rate_deg_s();
        assert!(
            (measured_deg_s - target).abs() < target * 0.15,
            "roll rate should track ~{target} deg/s, got {measured_deg_s}"
        );
    }

    fn assert_preset_tracks(config: DroneConfig, hover_throttle: f32) {
        let name = config.name.clone();
        let roll_target = config.fc.rates.roll.max_rate_deg_s();
        let yaw_target = -config.fc.rates.yaw.max_rate_deg_s();

        // Roll tracking at full stick.
        let mut physics = RealisticPhysics::new(config.clone());
        physics.arm();
        physics.state.position = DVec3::new(0.0, 0.0, 20.0);
        let input = input_with(hover_throttle, 0.0, 0.0, 1.0);
        for _ in 0..500 {
            physics.step(0.001, &input);
        }
        let roll = physics.get_state().angular_velocity.y * RAD_TO_DEG;
        assert!(
            (roll - roll_target).abs() < roll_target.abs() * 0.20,
            "{name}: roll should track ~{roll_target} deg/s, got {roll}"
        );

        // Yaw tracking at full stick (the weak axis on bigger quads).
        let mut physics = RealisticPhysics::new(config);
        physics.arm();
        physics.state.position = DVec3::new(0.0, 0.0, 20.0);
        let input = input_with(hover_throttle, 1.0, 0.0, 0.0);
        for _ in 0..800 {
            physics.step(0.001, &input);
        }
        let yaw = physics.get_state().angular_velocity.z * RAD_TO_DEG;
        assert!(
            (yaw - yaw_target).abs() < yaw_target.abs() * 0.25,
            "{name}: yaw should track ~{yaw_target} deg/s, got {yaw}"
        );
    }

    #[test]
    fn test_all_presets_track_commanded_rates() {
        assert_preset_tracks(crate::presets::micro_whoop::create_micro_whoop_config(), 0.65);
        assert_preset_tracks(crate::presets::cinelog35::create_cinelog35_config(), 0.72);
        assert_preset_tracks(
            crate::presets::mini_freestyle::create_mini_freestyle_config(),
            0.65,
        );
    }

    #[test]
    fn test_airmode_authority_at_zero_throttle() {
        let mut physics = airborne();
        let input = input_with(0.0, 0.0, 1.0, 0.0);
        for _ in 0..300 {
            physics.step(0.001, &input);
        }
        let pitch_rate = physics.get_state().angular_velocity.x * RAD_TO_DEG;
        assert!(
            pitch_rate < -100.0,
            "airmode should rotate at zero throttle, got {pitch_rate} deg/s"
        );
    }

    #[test]
    fn test_recovers_after_flip_command() {
        // Full roll for half a second (a couple of flips), then center:
        // rates should die out quickly without I-windup bounce.
        let mut physics = airborne();
        let flip = input_with(0.65, 0.0, 0.0, 1.0);
        for _ in 0..500 {
            physics.step(0.001, &flip);
        }
        let neutral = input_with(0.65, 0.0, 0.0, 0.0);
        for _ in 0..600 {
            physics.step(0.001, &neutral);
        }
        let rate = physics.get_state().angular_velocity.length() * RAD_TO_DEG;
        assert!(rate < 20.0, "rates should settle after flip, got {rate} deg/s");
    }
}
