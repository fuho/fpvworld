pub mod simple;

use glam::DVec3;

use crate::controller::ControllerInput;
use crate::drone::{DroneConfig, DroneState};

pub trait PhysicsEngine {
    fn step(&mut self, dt: f64, input: &ControllerInput) -> &DroneState;
    fn reset(&mut self);
    fn get_state(&self) -> &DroneState;
    fn get_config(&self) -> &DroneConfig;
    fn set_config(&mut self, config: DroneConfig);
    fn set_position(&mut self, position: DVec3);
    fn arm(&mut self);
    fn disarm(&mut self);
}

#[derive(Debug)]
pub enum EngineType {
    Simple(simple::SimplePhysics),
}

impl EngineType {
    pub fn step(&mut self, dt: f64, input: &ControllerInput) -> &DroneState {
        match self {
            EngineType::Simple(e) => e.step(dt, input),
        }
    }

    pub fn reset(&mut self) {
        match self {
            EngineType::Simple(e) => e.reset(),
        }
    }

    pub fn get_state(&self) -> &DroneState {
        match self {
            EngineType::Simple(e) => e.get_state(),
        }
    }

    pub fn get_config(&self) -> &DroneConfig {
        match self {
            EngineType::Simple(e) => e.get_config(),
        }
    }

    pub fn set_config(&mut self, config: DroneConfig) {
        match self {
            EngineType::Simple(e) => e.set_config(config),
        }
    }

    pub fn set_position(&mut self, position: DVec3) {
        match self {
            EngineType::Simple(e) => e.set_position(position),
        }
    }

    pub fn arm(&mut self) {
        match self {
            EngineType::Simple(e) => e.arm(),
        }
    }

    pub fn disarm(&mut self) {
        match self {
            EngineType::Simple(e) => e.disarm(),
        }
    }
}
