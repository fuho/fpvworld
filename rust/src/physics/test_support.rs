//! Shared test helpers for the physics subsystem modules (realistic / aero /
//! contact). Compiled only under `#[cfg(test)]`.

use super::realistic::RealisticPhysics;
use super::PhysicsEngine;
use crate::controller::ControllerInput;
use crate::presets::micro_whoop::create_micro_whoop_config;
use glam::DVec3;

/// A freshly-armed micro-whoop hovering at 5 m altitude — the default rig for
/// force/contact/aero unit tests.
pub(in crate::physics) fn airborne() -> RealisticPhysics {
    let config = create_micro_whoop_config();
    let mut physics = RealisticPhysics::new(config);
    physics.arm();
    physics.state.position = DVec3::new(0.0, 0.0, 5.0);
    physics
}

/// A ControllerInput with the four sticks set, armed, in Acro + airmode.
pub(in crate::physics) fn input_with(
    throttle: f32,
    yaw: f32,
    pitch: f32,
    roll: f32,
) -> ControllerInput {
    ControllerInput {
        throttle,
        yaw,
        pitch,
        roll,
        armed: true,
        aux1: 1.0, // acro
        aux2: 1.0, // airmode on
    }
}
