use glam::{DQuat, DVec3};

use super::PhysicsEngine;
use crate::config;
use crate::controller::ControllerInput;
use crate::drone::{DroneConfig, DroneState, MotorState};

#[derive(Debug)]
pub struct SimplePhysics {
    config: DroneConfig,
    state: DroneState,
}

impl SimplePhysics {
    pub fn new(config: DroneConfig) -> Self {
        let battery_voltage = config.battery.cell_count as f64
            * config::BATTERY_NOMINAL_VOLTAGE_PER_CELL;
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

        Self {
            state: DroneState {
                position: DVec3::new(0.0, 0.0, 0.0),
                orientation: DQuat::IDENTITY,
                linear_velocity: DVec3::ZERO,
                angular_velocity: DVec3::ZERO,
                motors,
                battery_voltage,
                battery_remaining_mah: battery_capacity,
                armed: false,
                on_ground: true,
            },
            config,
        }
    }

    fn update_motors(&mut self, input: &ControllerInput, dt: f64) {
        if !self.state.armed {
            for motor in &mut self.state.motors {
                motor.target_rpm = 0.0;
                motor.current_rpm = 0.0;
                motor.thrust = 0.0;
                motor.current_draw_a = 0.0;
            }
            return;
        }

        let throttle = (input.throttle.max(0.0).min(1.0)) as f64;
        let pitch = (input.pitch.max(-1.0).min(1.0)) as f64;
        let roll = (input.roll.max(-1.0).min(1.0)) as f64;
        let yaw = (input.yaw.max(-1.0).min(1.0)) as f64;
        let voltage = self.state.battery_voltage;

        // Body frame: x = right, y = forward, z = up.
        // Motor order in presets: 0 = FR (+x,+y), 1 = FL (-x,+y), 2 = BL (-x,-y), 3 = BR (+x,-y).
        // +pitch = nose down (forward): front motors slow, back motors speed up.
        // +roll = roll right: left motors speed up, right motors slow.
        // +yaw = yaw right (CW from above): CCW-spinning motors (direction -1) speed up.
        let num_motors = self.state.motors.len();
        let mix: Vec<f64> = if num_motors == 4 {
            vec![
                throttle - roll - pitch - yaw,
                throttle + roll - pitch + yaw,
                throttle + roll + pitch - yaw,
                throttle - roll + pitch + yaw,
            ]
        } else {
            vec![throttle; num_motors]
        };

        for (i, motor) in self.state.motors.iter_mut().enumerate() {
            let motor_config = &self.config.motors[i];
            let esc_config = &self.config.esc;
            let max_rpm = voltage * motor_config.kv;

            let mut motor_mix = mix[i].max(0.0).min(1.0);

            if motor_mix < esc_config.deadband {
                motor_mix = 0.0;
            } else {
                let normalized = (motor_mix - esc_config.deadband) / (1.0 - esc_config.deadband);
                motor_mix = normalized.powf(esc_config.throttle_curve);
                motor_mix = motor_mix * (esc_config.max_throttle - esc_config.min_throttle)
                    + esc_config.min_throttle;
            }

            motor.target_rpm = motor_mix * max_rpm;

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

        let total_force = thrust_force + gravity + drag;

        (total_force, torque)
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

impl PhysicsEngine for SimplePhysics {
    fn step(&mut self, dt: f64, input: &ControllerInput) -> &DroneState {
        self.update_motors(input, dt);

        let (force, torque) = self.calculate_forces();
        let mass = self.config.total_mass_kg();
        let moi = self.config.moment_of_inertia();

        let acceleration = force / mass;
        self.state.linear_velocity += acceleration * dt;
        self.state.position += self.state.linear_velocity * dt;

        // Torque and angular velocity are both in the body frame.
        let angular_acceleration = DVec3::new(
            torque.x / moi.x,
            torque.y / moi.y,
            torque.z / moi.z,
        );
        self.state.angular_velocity += angular_acceleration * dt;
        self.state.angular_velocity *=
            (-dt / config::ANGULAR_DAMPING_TIME_CONSTANT).exp();

        let angular_velocity_vec = self.state.angular_velocity;
        let angular_speed = angular_velocity_vec.length();
        if angular_speed > 1e-9 {
            let rotation_axis = angular_velocity_vec / angular_speed;
            let rotation_angle = angular_speed * dt;
            let delta_rotation = DQuat::from_axis_angle(rotation_axis, rotation_angle);
            // Body rates: post-multiply so rotation happens about the drone's own axes.
            self.state.orientation = (self.state.orientation * delta_rotation).normalize();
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
        self.state = DroneState {
            position: DVec3::new(0.0, 0.0, 0.0),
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
            armed: false,
            on_ground: true,
        };
    }

    fn get_state(&self) -> &DroneState {
        &self.state
    }

    fn get_config(&self) -> &DroneConfig {
        &self.config
    }

    fn set_config(&mut self, config: DroneConfig) {
        self.config = config;
        self.reset();
    }

    fn set_position(&mut self, position: DVec3) {
        self.state.position = position;
        self.state.on_ground = position.z <= 0.0;
    }

    fn set_state(&mut self, state: DroneState) {
        self.state = state;
    }

    fn arm(&mut self) {
        self.state.armed = true;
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

    #[test]
    fn test_initial_state() {
        let config = create_micro_whoop_config();
        let physics = SimplePhysics::new(config.clone());
        let state = physics.get_state();

        assert_eq!(state.position, DVec3::ZERO);
        assert_eq!(state.orientation, DQuat::IDENTITY);
        assert_eq!(state.linear_velocity, DVec3::ZERO);
        assert_eq!(state.angular_velocity, DVec3::ZERO);
        assert!(!state.armed);
        assert!(state.on_ground);
    }

    #[test]
    fn test_gravity_when_not_armed() {
        let config = create_micro_whoop_config();
        let mut physics = SimplePhysics::new(config);
        physics.arm();

        let input = ControllerInput {
            throttle: 0.0,
            yaw: 0.0,
            pitch: 0.0,
            roll: 0.0,
            armed: true,
            aux1: 0.0,
            aux2: 0.0,
        };

        for _ in 0..100 {
            physics.step(0.001, &input);
        }
        let state = physics.get_state();

        assert!(state.on_ground);
        assert_eq!(state.position.z, 0.0);
    }

    #[test]
    fn test_gravity_in_air() {
        let config = create_micro_whoop_config();
        let mut physics = SimplePhysics::new(config);
        physics.arm();

        {
            let state = &mut physics.state;
            state.position = DVec3::new(0.0, 0.0, 5.0);
        }

        let input = ControllerInput {
            throttle: 0.0,
            yaw: 0.0,
            pitch: 0.0,
            roll: 0.0,
            armed: true,
            aux1: 0.0,
            aux2: 0.0,
        };

        physics.step(0.001, &input);
        let state = physics.get_state();

        assert!(state.linear_velocity.z < 0.0);
    }

    #[test]
    fn test_thrust_counteracts_gravity() {
        let config = create_micro_whoop_config();
        let mut physics = SimplePhysics::new(config);
        physics.arm();

        let input = ControllerInput {
            throttle: 0.5,
            yaw: 0.0,
            pitch: 0.0,
            roll: 0.0,
            armed: true,
            aux1: 0.0,
            aux2: 0.0,
        };

        let initial_z = physics.get_state().position.z;
        physics.step(0.001, &input);
        let state = physics.get_state();

        assert!(state.position.z >= initial_z);
    }

    #[test]
    fn test_arm_disarm() {
        let config = create_micro_whoop_config();
        let mut physics = SimplePhysics::new(config);

        assert!(!physics.get_state().armed);

        physics.arm();
        assert!(physics.get_state().armed);

        physics.disarm();
        assert!(!physics.get_state().armed);
    }

    fn airborne_physics() -> SimplePhysics {
        let config = create_micro_whoop_config();
        let mut physics = SimplePhysics::new(config);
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

    // Convention: body frame x = right, y = forward, z = up.

    #[test]
    fn test_pitch_input_rotates_about_pitch_axis() {
        let mut physics = airborne_physics();
        let input = input_with(0.5, 0.0, 1.0, 0.0);

        for _ in 0..50 {
            physics.step(0.001, &input);
        }

        let w = physics.get_state().angular_velocity;
        // +pitch = nose down = negative rotation about x (right axis).
        assert!(w.x < 0.0, "pitch forward should give -x body rate, got {w:?}");
        assert!(w.x.abs() > 10.0 * w.y.abs(), "pitch should not couple into roll: {w:?}");
        assert!(w.x.abs() > 10.0 * w.z.abs(), "pitch should not couple into yaw: {w:?}");
    }

    #[test]
    fn test_roll_input_rotates_about_roll_axis() {
        let mut physics = airborne_physics();
        let input = input_with(0.5, 0.0, 0.0, 1.0);

        for _ in 0..50 {
            physics.step(0.001, &input);
        }

        let w = physics.get_state().angular_velocity;
        // +roll = roll right = positive rotation about y (forward axis).
        assert!(w.y > 0.0, "roll right should give +y body rate, got {w:?}");
        assert!(w.y.abs() > 10.0 * w.x.abs(), "roll should not couple into pitch: {w:?}");
        assert!(w.y.abs() > 10.0 * w.z.abs(), "roll should not couple into yaw: {w:?}");
    }

    #[test]
    fn test_yaw_input_rotates_about_yaw_axis() {
        let mut physics = airborne_physics();
        let input = input_with(0.5, 1.0, 0.0, 0.0);

        for _ in 0..50 {
            physics.step(0.001, &input);
        }

        let w = physics.get_state().angular_velocity;
        // +yaw = yaw right = negative rotation about z (up axis).
        assert!(w.z < 0.0, "yaw right should give -z body rate, got {w:?}");
        assert!(w.z.abs() > 10.0 * w.x.abs(), "yaw should not couple into pitch: {w:?}");
        assert!(w.z.abs() > 10.0 * w.y.abs(), "yaw should not couple into roll: {w:?}");
    }

    #[test]
    fn test_body_frame_rotation_after_yaw() {
        // Yaw the drone ~90 deg, then pitch: rotation must happen about the
        // drone's own pitch axis, so it should translate along its new forward
        // direction (world -x after a 90 deg right yaw... or +x for left), not world y only.
        let mut physics = airborne_physics();
        physics.state.orientation = DQuat::from_axis_angle(DVec3::Z, -std::f64::consts::FRAC_PI_2);

        let input = input_with(0.6, 0.0, 1.0, 0.0);
        for _ in 0..500 {
            physics.step(0.001, &input);
        }

        let state = physics.get_state();
        // Body forward (+y) now points along world +x (yawed right 90 deg),
        // so pitching forward must accelerate the drone in world +x.
        assert!(
            state.linear_velocity.x.abs() > 5.0 * state.linear_velocity.y.abs(),
            "after yawing 90 deg, pitch should move along world x, got v = {:?}",
            state.linear_velocity
        );
    }

    #[test]
    fn test_esc_response_time_constant() {
        let config = create_micro_whoop_config();
        let response_time = config.esc.response_time;
        let mut physics = SimplePhysics::new(config);
        physics.arm();

        // One step of exactly one time constant: rpm should reach ~63.2% of target.
        let input = input_with(1.0, 0.0, 0.0, 0.0);
        physics.step(response_time, &input);

        let motor = &physics.get_state().motors[0];
        let expected = motor.target_rpm * (1.0 - (-1.0f64).exp());
        assert!(
            (motor.current_rpm - expected).abs() < 1e-6 * motor.target_rpm,
            "expected {expected}, got {}",
            motor.current_rpm
        );
    }

    #[test]
    fn test_dt_invariance() {
        let input = input_with(0.6, 0.0, 0.3, 0.0);

        let mut fast = airborne_physics();
        for _ in 0..500 {
            fast.step(0.001, &input);
        }

        let mut slow = airborne_physics();
        for _ in 0..250 {
            slow.step(0.002, &input);
        }

        let p_fast = fast.get_state().position;
        let p_slow = slow.get_state().position;
        let diff = (p_fast - p_slow).length();
        assert!(
            diff < 0.05 * (1.0 + p_fast.length()),
            "1 kHz vs 500 Hz diverged: {p_fast:?} vs {p_slow:?}"
        );

        let q_fast = fast.get_state().orientation;
        let q_slow = slow.get_state().orientation;
        assert!(
            q_fast.dot(q_slow).abs() > 0.99,
            "orientation diverged: {q_fast:?} vs {q_slow:?}"
        );
    }

    #[test]
    fn test_no_nan_with_dead_battery() {
        let mut config = create_micro_whoop_config();
        config.battery.cell_count = 0; // nominal voltage 0 -> max_rpm 0

        let mut physics = SimplePhysics::new(config);
        physics.arm();
        physics.state.position = DVec3::new(0.0, 0.0, 5.0);

        let input = input_with(1.0, 0.0, 0.0, 0.0);
        for _ in 0..100 {
            physics.step(0.001, &input);
        }

        let state = physics.get_state();
        assert!(state.position.is_finite(), "position: {:?}", state.position);
        assert!(state.orientation.is_finite(), "orientation: {:?}", state.orientation);
        assert!(state.linear_velocity.is_finite());
        assert!(state.angular_velocity.is_finite());
        for motor in &state.motors {
            assert!(motor.thrust.is_finite() && motor.current_rpm.is_finite());
        }
    }

    #[test]
    fn test_ground_collision() {
        let config = create_micro_whoop_config();
        let mut physics = SimplePhysics::new(config);
        physics.arm();

        let input = ControllerInput {
            throttle: 0.0,
            yaw: 0.0,
            pitch: 0.0,
            roll: 0.0,
            armed: true,
            aux1: 0.0,
            aux2: 0.0,
        };

        for _ in 0..1000 {
            physics.step(0.001, &input);
        }

        let state = physics.get_state();
        assert!(state.position.z >= 0.0);
    }
}
