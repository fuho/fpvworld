pub mod micro_whoop;
pub mod cinelog35;
pub mod mini_freestyle;
pub mod library;

use crate::drone::DroneConfig;

pub fn get_preset(name: &str) -> Option<DroneConfig> {
    match name {
        "micro_whoop" => Some(micro_whoop::create_micro_whoop_config()),
        "cinelog35" => Some(cinelog35::create_cinelog35_config()),
        "mini_freestyle" => Some(mini_freestyle::create_mini_freestyle_config()),
        other => library::get_library_config(other),
    }
}

pub fn list_presets() -> Vec<&'static str> {
    vec!["micro_whoop", "cinelog35", "mini_freestyle"]
}
