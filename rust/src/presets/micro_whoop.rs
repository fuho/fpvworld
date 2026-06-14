use glam::DVec3;

use crate::drone::{BatteryConfig, CameraConfig, DroneConfig, EscConfig, FcConfig, FrameConfig, MotorConfig, PropConfig};
use crate::pid::{PidConfig, PidProfile};
use crate::rates::{AxisRates, RateConfig};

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
            resistance_ohm: 0.6,
            rotor_inertia_kg_m2: 1.5e-8,
            idle_current_a: 0.2,
        },
        MotorConfig {
            kv: 19000.0,
            position: DVec3::new(-angle_45.cos() * arm_length, angle_45.sin() * arm_length, 0.0),
            direction: -1,
            max_thrust: 0.15,
            weight_g: 2.5,
            resistance_ohm: 0.6,
            rotor_inertia_kg_m2: 1.5e-8,
            idle_current_a: 0.2,
        },
        MotorConfig {
            kv: 19000.0,
            position: DVec3::new(-angle_45.cos() * arm_length, -angle_45.sin() * arm_length, 0.0),
            direction: 1,
            max_thrust: 0.15,
            weight_g: 2.5,
            resistance_ohm: 0.6,
            rotor_inertia_kg_m2: 1.5e-8,
            idle_current_a: 0.2,
        },
        MotorConfig {
            kv: 19000.0,
            position: DVec3::new(angle_45.cos() * arm_length, -angle_45.sin() * arm_length, 0.0),
            direction: -1,
            max_thrust: 0.15,
            weight_g: 2.5,
            resistance_ohm: 0.6,
            rotor_inertia_kg_m2: 1.5e-8,
            idle_current_a: 0.2,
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
            // Re-pinned after C3 ESC layer: min_throttle must be <= motor_idle (0.04)
            // to avoid ESC floor clamping motor idle UP and breaking airmode behavior.
            min_throttle: 0.04,
            max_throttle: 1.0,
            throttle_curve: 1.0,
            response_time: 0.003,
            braking: 0.0,
        },
        total_mass_g: 28.0,
        // Ducted whoop frames are draggy: terminal speed ~15 m/s.
        drag_coefficient: 1.1,
        cross_sectional_area: 0.003,
        // Ducted whoop: draggy edge-on; top-down kept at the old scalar area.
        drag_areas_m2: Some([0.0018, 0.0018, 0.003]),
        // AIO board with 25 mW VTX.
        avionics_power_w: 2.0,
        // Loop gain ~165k deg/s^2 per mix unit on pitch/roll, ~36k on yaw.
        fc: FcConfig {
            // Raw BF Actual rates (rcRates*10 = center deg/s, rates*10 = max).
            // Center snapped to the BF grid: yaw 65->70 deg/s (rcRates 7).
            rates: AxisRates {
                roll: RateConfig { rc_rate: 7, super_rate: 67, rc_expo: 30, ..RateConfig::default() },
                pitch: RateConfig { rc_rate: 7, super_rate: 67, rc_expo: 30, ..RateConfig::default() },
                yaw: RateConfig { rc_rate: 7, super_rate: 56, rc_expo: 25, ..RateConfig::default() },
            },
            pid: PidProfile {
                roll: PidConfig { p: 62.0, i: 123.0, d: 9.0, ff: 727.0 },
                pitch: PidConfig { p: 62.0, i: 123.0, d: 9.0, ff: 727.0 },
                // Real motor reaction torque (A1) left these unchanged: the
                // whoop's steady-state yaw torque dropped ~4x, but the
                // instantaneous authority (kt*V/R per duty) carries the loop;
                // scaled-up gains saturate the mix on gyro noise.
                yaw: PidConfig { p: 125.0, i: 246.0, d: 0.0, ff: 727.0 },
            },
            airmode: true,
            rc_link_hz: 150.0,
            motor_idle: 0.04,
            ..FcConfig::default()
        },
        camera: CameraConfig::default(),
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
