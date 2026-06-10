use glam::DVec3;

use crate::drone::{BatteryConfig, DroneConfig, EscConfig, FcConfig, FrameConfig, MotorConfig, PropConfig};

pub fn create_mini_freestyle_config() -> DroneConfig {
    let arm_length = 0.110;
    let angle_45 = std::f64::consts::FRAC_PI_4;

    let motors = vec![
        MotorConfig {
            kv: 2450.0,
            position: DVec3::new(angle_45.cos() * arm_length, angle_45.sin() * arm_length, 0.0),
            direction: 1,
            max_thrust: 3.5,
            weight_g: 55.0,
        },
        MotorConfig {
            kv: 2450.0,
            position: DVec3::new(-angle_45.cos() * arm_length, angle_45.sin() * arm_length, 0.0),
            direction: -1,
            max_thrust: 3.5,
            weight_g: 55.0,
        },
        MotorConfig {
            kv: 2450.0,
            position: DVec3::new(-angle_45.cos() * arm_length, -angle_45.sin() * arm_length, 0.0),
            direction: 1,
            max_thrust: 3.5,
            weight_g: 55.0,
        },
        MotorConfig {
            kv: 2450.0,
            position: DVec3::new(angle_45.cos() * arm_length, -angle_45.sin() * arm_length, 0.0),
            direction: -1,
            max_thrust: 3.5,
            weight_g: 55.0,
        },
    ];

    DroneConfig {
        name: "Mini Freestyle 5 inch".to_string(),
        frame: FrameConfig {
            wheelbase_m: 0.220,
            arm_length_m: arm_length,
            weight_g: 150.0,
        },
        motors,
        props: PropConfig {
            diameter_m: 0.127,
            pitch: 4.5,
            blade_count: 3,
        },
        battery: BatteryConfig {
            cell_count: 4,
            capacity_mah: 1300.0,
            c_rating: 100.0,
        },
        esc: EscConfig {
            deadband: 0.03,
            min_throttle: 0.05,
            max_throttle: 1.0,
            throttle_curve: 2.0,
            response_time: 0.015,
        },
        total_mass_g: 650.0,
        drag_coefficient: 1.2,
        cross_sectional_area: 0.01,
        fc: FcConfig::default(),
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn test_mini_freestyle_config() {
        let config = create_mini_freestyle_config();
        assert_eq!(config.name, "Mini Freestyle 5 inch");
        assert_eq!(config.frame.wheelbase_m, 0.220);
        assert_eq!(config.motors.len(), 4);
        assert_eq!(config.battery.cell_count, 4);
        assert_eq!(config.total_mass_g, 650.0);
    }

    #[test]
    fn test_thrust_to_weight_ratio() {
        let config = create_mini_freestyle_config();
        let total_thrust: f64 = config.motors.iter().map(|m| m.max_thrust).sum();
        let weight = config.total_mass_kg() * 9.81;
        let twr = total_thrust / weight;

        assert!(twr > 2.0, "TWR should be > 2 for freestyle");
    }
}
