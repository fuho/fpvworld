use glam::DVec3;

use crate::drone::{BatteryConfig, CameraConfig, DroneConfig, EscConfig, FcConfig, FrameConfig, MotorConfig, PropConfig};
use crate::pid::{PidConfig, PidProfile};
use crate::rates::{AxisRates, RateConfig};

pub fn create_mini_freestyle_config() -> DroneConfig {
    let arm_length = 0.110;
    let angle_45 = std::f64::consts::FRAC_PI_4;

    let motors = vec![
        MotorConfig {
            kv: 2450.0,
            position: DVec3::new(angle_45.cos() * arm_length, angle_45.sin() * arm_length, 0.0),
            direction: 1,
            max_thrust: 7.848,
            weight_g: 55.0,
            resistance_ohm: 0.10,
            rotor_inertia_kg_m2: 6e-6,
            idle_current_a: 0.7,
        },
        MotorConfig {
            kv: 2450.0,
            position: DVec3::new(-angle_45.cos() * arm_length, angle_45.sin() * arm_length, 0.0),
            direction: -1,
            max_thrust: 7.848,
            weight_g: 55.0,
            resistance_ohm: 0.10,
            rotor_inertia_kg_m2: 6e-6,
            idle_current_a: 0.7,
        },
        MotorConfig {
            kv: 2450.0,
            position: DVec3::new(-angle_45.cos() * arm_length, -angle_45.sin() * arm_length, 0.0),
            direction: 1,
            max_thrust: 7.848,
            weight_g: 55.0,
            resistance_ohm: 0.10,
            rotor_inertia_kg_m2: 6e-6,
            idle_current_a: 0.7,
        },
        MotorConfig {
            kv: 2450.0,
            position: DVec3::new(angle_45.cos() * arm_length, -angle_45.sin() * arm_length, 0.0),
            direction: -1,
            max_thrust: 7.848,
            weight_g: 55.0,
            resistance_ohm: 0.10,
            rotor_inertia_kg_m2: 6e-6,
            idle_current_a: 0.7,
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
            response_time: 0.003,
            braking: 0.0,
        },
        total_mass_g: 650.0,
        drag_coefficient: 1.2,
        cross_sectional_area: 0.01,
        // Open 5" freestyle silhouette; top-down kept at the old scalar.
        drag_areas_m2: Some([0.0045, 0.0045, 0.01]),
        // FC stack + 1 W analog VTX + RX.
        avionics_power_w: 8.0,
        // Loop gain ~51k deg/s^2 per mix on pitch/roll, ~3k on yaw; freestyle
        // tune: fast rates (800 deg/s), strong yaw gains.
        fc: FcConfig {
            // Raw BF Actual rates (rcRates*10 = center deg/s, rates*10 = max).
            // Center snapped to the BF grid: roll/pitch 75->80, yaw 65->70.
            rates: AxisRates {
                roll: RateConfig { rc_rate: 8, super_rate: 80, rc_expo: 30, ..RateConfig::default() },
                pitch: RateConfig { rc_rate: 8, super_rate: 80, rc_expo: 30, ..RateConfig::default() },
                yaw: RateConfig { rc_rate: 7, super_rate: 50, rc_expo: 25, ..RateConfig::default() },
            },
            pid: PidProfile {
                roll: PidConfig { p: 197.0, i: 389.0, d: 30.0, ff: 2181.0 },
                pitch: PidConfig { p: 197.0, i: 389.0, d: 30.0, ff: 2181.0 },
                // Yaw gains scaled ~0.42x when the fake thrust*0.01 yaw
                // torque was replaced by the real (stronger on a 5") motor
                // reaction torque.
                yaw: PidConfig { p: 395.0, i: 600.0, d: 0.0, ff: 1525.0 },
            },
            airmode: true,
            rc_link_hz: 150.0,
            motor_idle: 0.05,
            ..FcConfig::default()
        },
        camera: CameraConfig::default(),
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

        // After F-03 fix: max_thrust 3.5→7.848 N/motor. TWR = 4×7.848/(0.65×9.81) ≈ 4.92.
        assert!(twr > 3.5, "TWR should be > 3.5 for freestyle (was > 2.0 before F-03 fix)");
    }
}
