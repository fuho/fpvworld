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

    fn update_motors(&mut self, input: &ControllerInput) {
        if !self.state.armed {
            for motor in &mut self.state.motors {
                motor.target_rpm = 0.0;
                motor.current_rpm = 0.0;
                motor.thrust = 0.0;
                motor.current_draw_a = 0.0;
            }
            return;
        }

        let throttle = input.throttle.max(0.0).min(1.0) as f64;
        let voltage = self.state.battery_voltage;

        for (i, motor) in self.state.motors.iter_mut().enumerate() {
            let motor_config = &self.config.motors[i];
            let max_rpm = voltage * motor_config.kv;
            motor.target_rpm = throttle * max_rpm;

            let response_factor = 1.0 - (-1.0 / config::MOTOR_RESPONSE_TIME).exp();
            motor.current_rpm += (motor.target_rpm - motor.current_rpm) * response_factor;

            let rpm_ratio = motor.current_rpm / max_rpm;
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

        let velocity = self.state.linear_velocity;
        let speed = velocity.length();
        let drag = if speed > 0.001 {
            let drag_magnitude = config::LINEAR_DRAG_COEFF * speed
                + config::QUADRATIC_DRAG_COEFF * speed * speed;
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
        self.update_motors(input);

        let (force, torque) = self.calculate_forces();
        let mass = self.config.total_mass_kg();
        let moi = self.config.moment_of_inertia();

        let acceleration = force / mass;
        self.state.linear_velocity += acceleration * dt;
        self.state.position += self.state.linear_velocity * dt;

        let angular_acceleration = DVec3::new(
            torque.x / moi.x,
            torque.y / moi.y,
            torque.z / moi.z,
        );
        self.state.angular_velocity += angular_acceleration * dt;
        self.state.angular_velocity *= 0.95;

        let angular_velocity_vec = self.state.angular_velocity;
        let angular_speed = angular_velocity_vec.length();
        if angular_speed > 0.001 {
            let rotation_axis = angular_velocity_vec / angular_speed;
            let rotation_angle = angular_speed * dt;
            let delta_rotation = DQuat::from_axis_angle(rotation_axis, rotation_angle);
            self.state.orientation = (delta_rotation * self.state.orientation).normalize();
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
