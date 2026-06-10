use glam::DVec3;

use crate::drone::{BatteryConfig, DroneConfig, EscConfig, FcConfig, FrameConfig, MotorConfig, PropConfig};

pub fn create_micro_whoop_config() -> DroneConfig {
    let arm_length = 0.0325;
    let angle_45 = std::f64::consts::FRAC_PI_4;

    let motors = vec![
        MotorConfig {
            kv: 19000.0,
            position: DVec3::new(angle_45.cos() * arm_length, angle_45.sin() * arm_length, 0.0),
            direction: 1,
            max_thrust: 0.15,
            weight_g: 2.5,
        },
        MotorConfig {
            kv: 19000.0,
            position: DVec3::new(-angle_45.cos() * arm_length, angle_45.sin() * arm_length, 0.0),
            direction: -1,
            max_thrust: 0.15,
            weight_g: 2.5,
        },
        MotorConfig {
            kv: 19000.0,
            position: DVec3::new(-angle_45.cos() * arm_length, -angle_45.sin() * arm_length, 0.0),
            direction: 1,
            max_thrust: 0.15,
            weight_g: 2.5,
        },
        MotorConfig {
            kv: 19000.0,
            position: DVec3::new(angle_45.cos() * arm_length, -angle_45.sin() * arm_length, 0.0),
            direction: -1,
            max_thrust: 0.15,
            weight_g: 2.5,
        },
    ];

    DroneConfig {
        name: "Micro Whoop 65mm".to_string(),
        frame: FrameConfig {
            wheelbase_m: 0.065,
            arm_length_m: arm_length,
            weight_g: 5.0,
        },
        motors,
        props: PropConfig {
            diameter_m: 0.031,
            pitch: 1.2,
            blade_count: 4,
        },
        battery: BatteryConfig {
            cell_count: 1,
            capacity_mah: 200.0,
            c_rating: 30.0,
        },
        esc: EscConfig {
            deadband: 0.02,
            min_throttle: 0.05,
            max_throttle: 1.0,
            throttle_curve: 1.0,
            response_time: 0.02,
        },
        total_mass_g: 28.0,
        drag_coefficient: 0.8,
        cross_sectional_area: 0.001,
        fc: FcConfig::default(),
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn test_micro_whoop_config() {
        let config = create_micro_whoop_config();
        assert_eq!(config.name, "Micro Whoop 65mm");
        assert_eq!(config.frame.wheelbase_m, 0.065);
        assert_eq!(config.motors.len(), 4);
        assert_eq!(config.battery.cell_count, 1);
        assert_eq!(config.total_mass_g, 28.0);
    }

    #[test]
    fn test_motor_positions_symmetric() {
        let config = create_micro_whoop_config();
        let positions: Vec<DVec3> = config.motors.iter().map(|m| m.position).collect();

        let sum_x: f64 = positions.iter().map(|p| p.x).sum();
        let sum_y: f64 = positions.iter().map(|p| p.y).sum();

        assert!(sum_x.abs() < 0.001);
        assert!(sum_y.abs() < 0.001);
    }

    #[test]
    fn test_motor_directions_alternate() {
        let config = create_micro_whoop_config();
        let directions: Vec<i8> = config.motors.iter().map(|m| m.direction).collect();

        assert_eq!(directions[0], 1);
        assert_eq!(directions[1], -1);
        assert_eq!(directions[2], 1);
        assert_eq!(directions[3], -1);
    }
}
