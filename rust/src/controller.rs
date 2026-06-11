use serde::{Deserialize, Serialize};

#[derive(Debug, Clone, Copy, Serialize, Deserialize)]
pub struct ControllerInput {
    pub throttle: f32,
    pub yaw: f32,
    pub pitch: f32,
    pub roll: f32,
    pub armed: bool,
    pub aux1: f32,
    pub aux2: f32,
}

impl Default for ControllerInput {
    fn default() -> Self {
        Self {
            throttle: 0.0,
            yaw: 0.0,
            pitch: 0.0,
            roll: 0.0,
            armed: false,
            // aux1 high = Acro, aux2 high = airmode on: an unmapped
            // controller flies like before the mode switches existed.
            aux1: 1.0,
            aux2: 1.0,
        }
    }
}
