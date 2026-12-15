use glam::DVec3;

use crate::drone::{BatteryConfig, CameraConfig, DroneConfig, EscConfig, FcConfig, FrameConfig, MotorConfig, PropConfig};
use crate::pid::{PidConfig, PidProfile};
use crate::rates::{AxisRates, RateConfig};

pub fn create_cinelog35_config() -> DroneConfig {
    let arm_length = 0.071;
    let angle_45 = std::f64::consts::FRAC_PI_4;

    // GEPRC SPEEDX2 2105.5 2650KV: 21 g (official spec sheet via docs/research/drones.md §2).
    // max_thrust 9.081 N / motor from cinelog35_v2.json fit against the GF D76
    // @ 24 V bench row (926 g ≈ 9.081 N; docs/research/drones.md §3 — closest published
    // 6S row for this motor; HQ DT90 stock combo loads slightly more but has no
    // published table, so D76 is the conservative anchor).
    // resistance_ohm 0.1567 Ω: effective value fitted by tools/fit_motor_bench.py
    // from the same bench table; produces ~30 ms rotor time constant and
    // ~21 A hover-throttle current per motor, consistent with spec-sheet
    // 65 mΩ internal + lead/contact drop (docs/research/drones.md §2).
    let motors = vec![
        MotorConfig {
            kv: 2650.0,
            position: DVec3::new(angle_45.cos() * arm_length, angle_45.sin() * arm_length, 0.0),
            direction: 1,
            max_thrust: 9.081,
            weight_g: 21.0,
            resistance_ohm: 0.1567,
            rotor_inertia_kg_m2: 1.5e-6,
            idle_current_a: 0.0,
        },
        MotorConfig {
            kv: 2650.0,
            position: DVec3::new(-angle_45.cos() * arm_length, angle_45.sin() * arm_length, 0.0),
            direction: -1,
            max_thrust: 9.081,
            weight_g: 21.0,
            resistance_ohm: 0.1567,
            rotor_inertia_kg_m2: 1.5e-6,
            idle_current_a: 0.0,
        },
        MotorConfig {
            kv: 2650.0,
            position: DVec3::new(-angle_45.cos() * arm_length, -angle_45.sin() * arm_length, 0.0),
            direction: 1,
            max_thrust: 9.081,
            weight_g: 21.0,
            resistance_ohm: 0.1567,
            rotor_inertia_kg_m2: 1.5e-6,
            idle_current_a: 0.0,
        },
        MotorConfig {
            kv: 2650.0,
            position: DVec3::new(angle_45.cos() * arm_length, -angle_45.sin() * arm_length, 0.0),
            direction: -1,
            max_thrust: 9.081,
            weight_g: 21.0,
            resistance_ohm: 0.1567,
            rotor_inertia_kg_m2: 1.5e-6,
            idle_current_a: 0.0,
        },
    ];

    DroneConfig {
        name: "GEPRC CineLog35 V2".to_string(),
        frame: FrameConfig {
            wheelbase_m: 0.142,
            arm_length_m: arm_length,
            // GEP-CL35 V2 frame kit: 133.7 g (docs/research/drones.md §1).
            weight_g: 133.7,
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
            // Re-pinned after C3 ESC layer: min_throttle must be <= motor_idle (0.045)
            // to avoid ESC floor clamping motor idle UP and breaking airmode behavior.
            min_throttle: 0.045,
            max_throttle: 1.0,
            throttle_curve: 1.5,
            response_time: 0.004,
            braking: 0.0,
        },
        // Analog variant AUW: 263.8 g dry (docs/research/drones.md §1) + 226 g Tattu
        // R-Line 6S 1300 mAh 95C (docs/research/drones.md §1 battery table) ≈ 490 g.
        total_mass_g: 490.0,
        drag_coefficient: 1.0,
        cross_sectional_area: 0.005,
        // Per-axis effective drag areas [edge-on x, edge-on y, axial/vertical z], m².
        // Cd is folded in (model drag_coefficient = 1.0), so these are lumped Cd·A.
        // z (axial/climb) calibrated from the real craft, NOT the old bare scalar:
        //   top-down silhouette ≈ 0.0233 m² — MEASURED from a photogrammetry mesh of
        //   the actual craft (203.55 mm square footprint, four ducts + frame; only 56%
        //   of the box fills, the rest is the inter-duct gaps) — times an effective
        //   axial Cd ≈ 2.6 (a climbing ducted quad adds recirculation + momentum drag
        //   well beyond a simple bluff-body Cd) → ≈ 0.06 m². Full-throttle climb settles at
        //   ~21.6 m/s, matching the sister-craft GPS envelope (6S 3.5" ducted whoops
        //   top out well under their ~120-150 km/h horizontal speed; climb is lower
        //   still). Was 0.005 → an unphysical 43.5 m/s (≈156 km/h) climb. Edge-on x/y
        //   left untouched so horizontal speed/feel is unchanged; drag ∝ v² so hover
        //   and punch-out are unaffected (only the high-speed top end is reined in).
        drag_areas_m2: Some([0.003, 0.003, 0.06]),
        // FC stack + digital VTX.
        avionics_power_w: 6.0,
        // With real docs/research/drones.md motor specs (9.081 N/motor, 0.1567 Ω) the
        // roll/pitch loop gain is ~457k deg/s² per mix unit — ~7.4× higher
        // than the old toy preset (62k) because thrust scales up 7.57× while
        // MOI barely changes (0.331 → 0.340 kg·m²).  Gains rescaled so
        // loopgain·P·P_SCALE ≈ 310 /s (P_SCALE = 3.203e-5): P ≈ 21.
        // Yaw reaction torque grows only ~2.3× (lower resistance, same kv),
        // giving new yaw P ≈ 80.  Cinewhoop tune: smooth rates, cinematic expo.
        fc: FcConfig {
            // Raw BF Actual rates (rcRates*10 = center deg/s, rates*10 = max).
            // Center snapped to the BF grid: roll/pitch 45->50 deg/s (rcRates 5).
            rates: AxisRates {
                roll: RateConfig { rc_rate: 5, super_rate: 42, rc_expo: 45, ..RateConfig::default() },
                pitch: RateConfig { rc_rate: 5, super_rate: 42, rc_expo: 45, ..RateConfig::default() },
                yaw: RateConfig { rc_rate: 4, super_rate: 32, rc_expo: 40, ..RateConfig::default() },
            },
            pid: PidProfile {
                roll: PidConfig { p: 21.0, i: 42.0, d: 4.0, ff: 247.0 },
                pitch: PidConfig { p: 21.0, i: 42.0, d: 4.0, ff: 247.0 },
                // Yaw reaction torque ~2.3× stronger than old preset due to
                // lower winding resistance; gains rescaled proportionally.
                yaw: PidConfig { p: 80.0, i: 131.0, d: 0.0, ff: 349.0 },
            },
            airmode: true,
            rc_link_hz: 150.0,
            motor_idle: 0.045,
            ..FcConfig::default()
        },
        // Cinematic mount: shallow tilt for slow, level cruising shots.
        camera: CameraConfig { angle_deg: 10.0, ..CameraConfig::default() },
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
        // 490 g AUW: Analog 263.8 g dry + 226 g Tattu 95C 6S 1300 mAh (docs/research/drones.md §1).
        assert_eq!(config.total_mass_g, 490.0);
    }
}
