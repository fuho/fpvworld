use glam::DVec3;

use crate::drone::{BatteryConfig, DroneConfig, EscConfig, FcConfig, FrameConfig, MotorConfig, PropConfig};
use crate::pid::{PidConfig, PidProfile};
use crate::rates::{AxisRates, RateConfig};

pub fn create_cinelog35_config() -> DroneConfig {
    let arm_length = 0.071;
    let angle_45 = std::f64::consts::FRAC_PI_4;

    let motors = vec![
        MotorConfig {
            kv: 2650.0,
            position: DVec3::new(angle_45.cos() * arm_length, angle_45.sin() * arm_length, 0.0),
            direction: 1,
            max_thrust: 1.2,
            weight_g: 28.0,
            resistance_ohm: 0.35,
            rotor_inertia_kg_m2: 1.5e-6,
            idle_current_a: 0.3,
        },
        MotorConfig {
            kv: 2650.0,
            position: DVec3::new(-angle_45.cos() * arm_length, angle_45.sin() * arm_length, 0.0),
            direction: -1,
            max_thrust: 1.2,
            weight_g: 28.0,
            resistance_ohm: 0.35,
            rotor_inertia_kg_m2: 1.5e-6,
            idle_current_a: 0.3,
        },
        MotorConfig {
            kv: 2650.0,
            position: DVec3::new(-angle_45.cos() * arm_length, -angle_45.sin() * arm_length, 0.0),
            direction: 1,
            max_thrust: 1.2,
            weight_g: 28.0,
            resistance_ohm: 0.35,
            rotor_inertia_kg_m2: 1.5e-6,
            idle_current_a: 0.3,
        },
        MotorConfig {
            kv: 2650.0,
            position: DVec3::new(angle_45.cos() * arm_length, -angle_45.sin() * arm_length, 0.0),
            direction: -1,
            max_thrust: 1.2,
            weight_g: 28.0,
            resistance_ohm: 0.35,
            rotor_inertia_kg_m2: 1.5e-6,
            idle_current_a: 0.3,
        },
    ];

    DroneConfig {
        name: "GEPRC CineLog35 V2".to_string(),
        frame: FrameConfig {
            wheelbase_m: 0.142,
            arm_length_m: arm_length,
            weight_g: 80.0,
        },
        motors,
        props: PropConfig {
            diameter_m: 0.090,
            pitch: 3.0,
            blade_count: 3,
        },
        battery: BatteryConfig {
            cell_count: 6,
            capacity_mah: 1100.0,
            c_rating: 120.0,
        },
        esc: EscConfig {
            deadband: 0.01,
            min_throttle: 0.05,
            max_throttle: 1.0,
            throttle_curve: 1.5,
            response_time: 0.025,
        },
        total_mass_g: 264.0,
        drag_coefficient: 1.0,
        cross_sectional_area: 0.005,
        // FC stack + digital VTX.
        avionics_power_w: 6.0,
        // Loop gain ~62k deg/s^2 per mix on pitch/roll, ~6k on yaw; cinewhoop
        // tune: smoother rates, more expo for cinematic control.
        fc: FcConfig {
            rates: AxisRates {
                roll: RateConfig { rc_rate: 0.85, super_rate: 0.55, expo: 0.35 },
                pitch: RateConfig { rc_rate: 0.85, super_rate: 0.55, expo: 0.35 },
                yaw: RateConfig { rc_rate: 0.8, super_rate: 0.4, expo: 0.3 },
            },
            pid: PidProfile {
                roll: PidConfig { p: 0.0050, i: 0.075, d: 0.000013, ff: 0.00025 },
                pitch: PidConfig { p: 0.0050, i: 0.075, d: 0.000013, ff: 0.00025 },
                yaw: PidConfig { p: 0.0160, i: 0.200, d: 0.0, ff: 0.0003 },
            },
            airmode: true,
            motor_idle: 0.045,
        },
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn test_cinelog35_config() {
        let config = create_cinelog35_config();
        assert_eq!(config.name, "GEPRC CineLog35 V2");
        assert_eq!(config.frame.wheelbase_m, 0.142);
        assert_eq!(config.motors.len(), 4);
        assert_eq!(config.battery.cell_count, 6);
        assert_eq!(config.total_mass_g, 264.0);
    }
}
