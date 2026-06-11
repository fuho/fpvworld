use glam::DVec3;

use crate::drone::{BatteryConfig, CameraConfig, DroneConfig, EscConfig, FcConfig, FrameConfig, MotorConfig, PropConfig};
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
                roll: RateConfig { center_sensitivity: 45.0, max_rate: 420.0, expo: 0.45, ..RateConfig::default() },
                pitch: RateConfig { center_sensitivity: 45.0, max_rate: 420.0, expo: 0.45, ..RateConfig::default() },
                yaw: RateConfig { center_sensitivity: 40.0, max_rate: 320.0, expo: 0.4, ..RateConfig::default() },
            },
            pid: PidProfile {
                roll: PidConfig { p: 156.0, i: 307.0, d: 25.0, ff: 1818.0 },
                pitch: PidConfig { p: 156.0, i: 307.0, d: 25.0, ff: 1818.0 },
                // Yaw gains scaled ~0.36x when the fake thrust*0.01 yaw
                // torque was replaced by the real (stronger here) motor
                // reaction torque.
                yaw: PidConfig { p: 180.0, i: 295.0, d: 0.0, ff: 785.0 },
            },
            airmode: true,
            rc_link_hz: 150.0,
            motor_idle: 0.045,
            ..FcConfig::default()
        },
        camera: CameraConfig::default(),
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
