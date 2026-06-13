//! Schema guard for the real-drone JSONs shipped in frontend/drones/.
//!
//! These files are loaded at runtime through `add_drone_from_json`, so a
//! DroneConfig schema change (or a typo in the JSONs) must fail CI here, not
//! in the browser. Note glam's DVec3 serializes as a `[x, y, z]` array.

use fpv_physics::drone::DroneConfig;

const DRONE_JSONS: [(&str, &str); 8] = [
    ("air65", include_str!("../../frontend/drones/air65.json")),
    ("cinelog35_v2", include_str!("../../frontend/drones/cinelog35_v2.json")),
    ("ft5_mkii", include_str!("../../frontend/drones/ft5_mkii.json")),
    ("chimera7_pro", include_str!("../../frontend/drones/chimera7_pro.json")),
    ("nazgul5_v3", include_str!("../../frontend/drones/nazgul5_v3.json")),
    ("toothpick_3in", include_str!("../../frontend/drones/toothpick_3in.json")),
    ("evoque_f6", include_str!("../../frontend/drones/evoque_f6.json")),
    ("helion10", include_str!("../../frontend/drones/helion10.json")),
];

#[test]
fn test_drone_jsons_round_trip_through_drone_config() {
    for (name, json) in DRONE_JSONS {
        let config: DroneConfig =
            serde_json::from_str(json).unwrap_or_else(|e| panic!("{name}.json: {e}"));

        // Round-trip: serialize the parsed config and parse it again; the
        // re-parse must agree (catches asymmetric serde attributes).
        let dumped = serde_json::to_string(&config)
            .unwrap_or_else(|e| panic!("{name}: serialize failed: {e}"));
        let reparsed: DroneConfig = serde_json::from_str(&dumped)
            .unwrap_or_else(|e| panic!("{name}: round-trip parse failed: {e}"));

        assert_eq!(config.name, reparsed.name, "{name}: name mismatch");
        assert_eq!(config.motors.len(), reparsed.motors.len());
        for (a, b) in config.motors.iter().zip(&reparsed.motors) {
            assert_eq!(a.position, b.position, "{name}: motor position drifted");
            assert_eq!(a.max_thrust, b.max_thrust);
            assert_eq!(a.direction, b.direction);
        }
        assert_eq!(config.camera.fov_deg, reparsed.camera.fov_deg);
        assert_eq!(
            config.fc.pid.yaw.ff, reparsed.fc.pid.yaw.ff,
            "{name}: fc tune drifted"
        );
    }
}

#[test]
fn test_drone_jsons_are_sane_quads() {
    for (name, json) in DRONE_JSONS {
        let config: DroneConfig =
            serde_json::from_str(json).unwrap_or_else(|e| panic!("{name}.json: {e}"));

        assert_eq!(config.motors.len(), 4, "{name}: expected a quad");
        let dirs: Vec<i8> = config.motors.iter().map(|m| m.direction).collect();
        assert_eq!(dirs, vec![1, -1, 1, -1], "{name}: motor direction order");

        // X layout: motors at +-45 degrees from wheelbase/2, symmetric.
        let half = config.frame.wheelbase_m / 2.0;
        let expect = half * std::f64::consts::FRAC_PI_4.cos();
        for m in &config.motors {
            assert!(
                (m.position.x.abs() - expect).abs() < 1e-4
                    && (m.position.y.abs() - expect).abs() < 1e-4,
                "{name}: motor not on the +-45 deg X layout"
            );
            assert_eq!(m.position.z, 0.0, "{name}: motors must sit in the disc plane");
        }
        let sum: glam::DVec3 = config.motors.iter().map(|m| m.position).sum();
        assert!(sum.length() < 1e-9, "{name}: motor layout not symmetric");

        // TWR must clear the hover-sanity bar for every real drone.
        let thrust: f64 = config.motors.iter().map(|m| m.max_thrust).sum();
        let twr = thrust / (config.total_mass_kg() * 9.81);
        assert!(twr > 1.5, "{name}: TWR {twr:.2} below 1.5");
    }
}
