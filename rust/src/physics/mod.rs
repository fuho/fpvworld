pub mod aero;
pub mod contact;
pub mod realistic;
#[cfg(test)]
mod test_support;

use std::rc::Rc;

use glam::DVec3;

use crate::blackbox::BbFrame;
use crate::controller::ControllerInput;
use crate::drone::{DroneConfig, DroneState};
use crate::world::Terrain;

pub trait PhysicsEngine {
    fn step(&mut self, dt: f64, input: &ControllerInput) -> &DroneState;
    fn reset(&mut self);
    fn get_state(&self) -> &DroneState;
    /// Direct state access for external collision passes (world geometry is
    /// resolved by the simulation, not the per-drone engine).
    fn state_mut(&mut self) -> &mut DroneState;
    /// Terrain the engine grounds against. Engines start with flat terrain;
    /// the simulation hands its world's terrain to every drone it adds.
    fn set_terrain(&mut self, terrain: Rc<Terrain>);
    /// Static world colliders (procedural assets) the engine's contact hull
    /// resolves against alongside the terrain. Default: ignore them.
    fn set_static_colliders(&mut self, _colliders: Rc<crate::colliders::ColliderSet>) {}
    fn get_config(&self) -> &DroneConfig;
    fn set_config(&mut self, config: DroneConfig);
    fn set_position(&mut self, position: DVec3);
    fn set_state(&mut self, state: DroneState);
    fn arm(&mut self);
    fn disarm(&mut self);
    /// Field repair: a full LiPo and fresh props with the craft left exactly
    /// where it is — position, orientation, velocity and armed state are all
    /// untouched. This is the pilot's "fix" mid-session, not the teleport-to-
    /// spawn of a reset. The state-of-charge lives in the state (the battery
    /// model is stateless), so recharging is just resetting those fields.
    fn repair(&mut self) {
        let capacity = self.get_config().battery.capacity_mah;
        let ocv = crate::battery::BatteryModel::new(&self.get_config().battery)
            .open_circuit_voltage(capacity);
        let state = self.state_mut();
        state.battery_remaining_mah = capacity;
        state.battery_voltage = ocv;
        state.prop_damage = [0.0; 4];
    }
    /// Betaflight .bbl bytes of the last (or in-progress) blackbox session,
    /// None for engines without a recorder or when nothing was recorded.
    fn export_blackbox(&self) -> Option<Vec<u8>> {
        None
    }
    /// Raw recorded blackbox frames (engine-native units) for the autotune
    /// analyzer. Default: no recorder, so no frames.
    fn blackbox_frames(&self) -> &[BbFrame] {
        &[]
    }
}

/// Engine dispatch. Single variant today; future engines (e.g. a blade-element
/// model) slot in as new variants without touching call sites.
#[derive(Debug)]
pub enum EngineType {
    Realistic(realistic::RealisticPhysics),
}

impl EngineType {
    pub fn new(config: DroneConfig) -> Self {
        EngineType::Realistic(realistic::RealisticPhysics::new(config))
    }

    fn inner(&self) -> &dyn PhysicsEngine {
        match self {
            EngineType::Realistic(e) => e,
        }
    }

    fn inner_mut(&mut self) -> &mut dyn PhysicsEngine {
        match self {
            EngineType::Realistic(e) => e,
        }
    }

    /// Detached copy for forward prediction (fresh idle blackbox; everything
    /// else — rigid body, FC, motors, battery — matches the live engine).
    pub fn clone_for_prediction(&self) -> Self {
        match self {
            EngineType::Realistic(e) => EngineType::Realistic(e.clone_for_prediction()),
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

    pub fn state_mut(&mut self) -> &mut DroneState {
        self.inner_mut().state_mut()
    }

    pub fn set_terrain(&mut self, terrain: Rc<Terrain>) {
        self.inner_mut().set_terrain(terrain)
    }

    pub fn set_static_colliders(&mut self, colliders: Rc<crate::colliders::ColliderSet>) {
        self.inner_mut().set_static_colliders(colliders)
    }

    /// Steady prevailing wind (world frame, m/s). Wind is realistic-engine
    /// specific, so dispatch directly on the variant rather than via the trait.
    pub fn set_wind(&mut self, steady: DVec3) {
        match self {
            EngineType::Realistic(e) => e.set_wind(steady),
        }
    }

    /// Per-axis turbulence stddev (m/s) and correlation time (s).
    pub fn set_wind_turbulence(&mut self, sigma: DVec3, tau: DVec3) {
        match self {
            EngineType::Realistic(e) => e.set_wind_turbulence(sigma, tau),
        }
    }

    /// Arm a one-cosine gust (peak m/s, rise s, hold s).
    pub fn trigger_wind_gust(&mut self, peak: DVec3, rise: f64, hold: f64) {
        match self {
            EngineType::Realistic(e) => e.trigger_wind_gust(peak, rise, hold),
        }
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

    pub fn repair(&mut self) {
        self.inner_mut().repair()
    }

    pub fn export_blackbox(&self) -> Option<Vec<u8>> {
        self.inner().export_blackbox()
    }

    pub fn blackbox_frames(&self) -> &[BbFrame] {
        self.inner().blackbox_frames()
    }
}
