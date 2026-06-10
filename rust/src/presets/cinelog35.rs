use glam::DVec3;

use crate::drone::{BatteryConfig, DroneConfig, EscConfig, FcConfig, FrameConfig, MotorConfig, PropConfig};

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
        },
        MotorConfig {
            kv: 2650.0,
            position: DVec3::new(-angle_45.cos() * arm_length, angle_45.sin() * arm_length, 0.0),
            direction: -1,
            max_thrust: 1.2,
            weight_g: 28.0,
        },
        MotorConfig {
            kv: 2650.0,
            position: DVec3::new(-angle_45.cos() * arm_length, -angle_45.sin() * arm_length, 0.0),
            direction: 1,
            max_thrust: 1.2,
            weight_g: 28.0,
        },
        MotorConfig {
            kv: 2650.0,
            position: DVec3::new(angle_45.cos() * arm_length, -angle_45.sin() * arm_length, 0.0),
            direction: -1,
            max_thrust: 1.2,
            weight_g: 28.0,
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
        fc: FcConfig::default(),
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
