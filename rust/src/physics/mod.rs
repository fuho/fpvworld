pub mod realistic;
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
    fn set_state(&mut self, state: DroneState);
    fn arm(&mut self);
    fn disarm(&mut self);
}

#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum EngineKind {
    Simple,
    Realistic,
}

impl EngineKind {
    pub fn name(&self) -> &'static str {
        match self {
            EngineKind::Simple => "simple",
            EngineKind::Realistic => "realistic",
        }
    }

    pub fn from_name(name: &str) -> Option<Self> {
        match name {
            "simple" => Some(EngineKind::Simple),
            "realistic" => Some(EngineKind::Realistic),
            _ => None,
        }
    }
}

#[derive(Debug)]
pub enum EngineType {
    Simple(simple::SimplePhysics),
    Realistic(realistic::RealisticPhysics),
}

impl EngineType {
    pub fn new(kind: EngineKind, config: DroneConfig) -> Self {
        match kind {
            EngineKind::Simple => EngineType::Simple(simple::SimplePhysics::new(config)),
            EngineKind::Realistic => {
                EngineType::Realistic(realistic::RealisticPhysics::new(config))
            }
        }
    }

    pub fn kind(&self) -> EngineKind {
        match self {
            EngineType::Simple(_) => EngineKind::Simple,
            EngineType::Realistic(_) => EngineKind::Realistic,
        }
    }

    fn inner(&self) -> &dyn PhysicsEngine {
        match self {
            EngineType::Simple(e) => e,
            EngineType::Realistic(e) => e,
        }
    }

    fn inner_mut(&mut self) -> &mut dyn PhysicsEngine {
        match self {
            EngineType::Simple(e) => e,
            EngineType::Realistic(e) => e,
        }
    }

    pub fn step(&mut self, dt: f64, input: &ControllerInput) -> &DroneState {
        self.inner_mut().step(dt, input)
    }

    pub fn reset(&mut self) {
        self.inner_mut().reset()
    }

    pub fn get_state(&self) -> &DroneState {
        self.inner().get_state()
    }

    pub fn get_config(&self) -> &DroneConfig {
        self.inner().get_config()
    }

    pub fn set_config(&mut self, config: DroneConfig) {
        self.inner_mut().set_config(config)
    }

    pub fn set_position(&mut self, position: DVec3) {
        self.inner_mut().set_position(position)
    }

    pub fn set_state(&mut self, state: DroneState) {
        self.inner_mut().set_state(state)
    }

    pub fn arm(&mut self) {
        self.inner_mut().arm()
    }

    pub fn disarm(&mut self) {
        self.inner_mut().disarm()
    }
}
