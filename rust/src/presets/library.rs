//! Factory drone presets compiled directly into the Rust/WASM binary so the
//! calibrated thrust/aero/PID tables are never shipped as raw JSON assets.

use crate::drone::DroneConfig;

pub const LIBRARY_PRESETS: &[(&str, &str)] = &[
    ("air65", include_str!("../../../frontend/drones/air65.json")),
    ("chimera7_pro", include_str!("../../../frontend/drones/chimera7_pro.json")),
    ("cinelog35", include_str!("../../../frontend/drones/cinelog35.json")),
    ("cinelog35_v2", include_str!("../../../frontend/drones/cinelog35_v2.json")),
    ("evoque_f6", include_str!("../../../frontend/drones/evoque_f6.json")),
    ("ft5_mkii", include_str!("../../../frontend/drones/ft5_mkii.json")),
    ("helion10", include_str!("../../../frontend/drones/helion10.json")),
    ("micro_whoop", include_str!("../../../frontend/drones/micro_whoop.json")),
    ("mini_freestyle", include_str!("../../../frontend/drones/mini_freestyle.json")),
    ("nazgul5_v3", include_str!("../../../frontend/drones/nazgul5_v3.json")),
    ("toothpick_3in", include_str!("../../../frontend/drones/toothpick_3in.json")),
];

pub fn list_library_keys() -> Vec<&'static str> {
    LIBRARY_PRESETS.iter().map(|(k, _)| *k).collect()
}

pub fn get_library_json(key: &str) -> Option<&'static str> {
    LIBRARY_PRESETS
        .iter()
        .find(|(k, _)| *k == key)
        .map(|(_, json)| *json)
}

pub fn get_library_config(key: &str) -> Option<DroneConfig> {
    let raw = get_library_json(key)?;
    serde_json::from_str(raw).ok()
}

pub fn get_library_name(key: &str) -> Option<String> {
    let raw = get_library_json(key)?;
    let val: serde_json::Value = serde_json::from_str(raw).ok()?;
    val.get("name").and_then(|v| v.as_str()).map(|s| s.to_string())
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn all_embedded_presets_deserialize_cleanly() {
        assert_eq!(LIBRARY_PRESETS.len(), 11);
        for (key, _) in LIBRARY_PRESETS {
            let cfg = get_library_config(key).unwrap_or_else(|| panic!("preset {} failed", key));
            assert!(!cfg.name.is_empty(), "preset {} missing name", key);
            assert!(cfg.total_mass_g > 10.0, "preset {} invalid mass", key);
        }
    }
}
