use std::collections::HashMap;

use crate::controller::ControllerInput;
use crate::drone::{DroneConfig, DroneState};
use crate::physics::EngineType;
use crate::world::World;

pub type DroneId = u32;
pub type ControllerId = u32;

#[derive(Debug, Clone)]
pub struct ControllerBinding {
    pub controller_id: ControllerId,
    pub drone_id: DroneId,
}

pub struct Drone {
    pub id: DroneId,
    pub config: DroneConfig,
    pub engine: EngineType,
}

impl Drone {
    pub fn new(id: DroneId, config: DroneConfig) -> Self {
        let engine = EngineType::new(config.clone());
        Self { id, config, engine }
    }

    pub fn step(&mut self, dt: f64, input: &ControllerInput) -> &DroneState {
        self.engine.step(dt, input)
    }

    pub fn get_state(&self) -> &DroneState {
        self.engine.get_state()
    }

    pub fn get_config(&self) -> &DroneConfig {
        &self.config
    }

    /// Apply a new config while keeping the drone where it is, so PID/rates
    /// can be tuned live mid-flight.
    pub fn set_config(&mut self, config: DroneConfig) {
        self.config = config.clone();
        let mut state = self.engine.get_state().clone();
        // A smaller pack can't keep the old pack's remaining charge.
        state.battery_remaining_mah = state.battery_remaining_mah.min(config.battery.capacity_mah);
        self.engine.set_config(config);
        self.engine.set_state(state);
    }

    pub fn reset(&mut self) {
        self.engine.reset();
    }

    pub fn set_position(&mut self, position: glam::DVec3) {
        self.engine.set_position(position);
    }

    pub fn arm(&mut self) {
        self.engine.arm();
    }

    pub fn disarm(&mut self) {
        self.engine.disarm();
    }

    /// God mode: impacts never crash/disarm and the pack's state of charge
    /// is frozen (voltage sag from current draw still applies).
    pub fn set_god_mode(&mut self, enabled: bool) {
        self.engine.state_mut().god_mode = enabled;
    }

    /// Turtle (flip-over-after-crash) mode: while armed, the sticks spin a
    /// motor pair in reverse to lever an upside-down craft back over.
    pub fn set_turtle_mode(&mut self, enabled: bool) {
        self.engine.state_mut().turtle_mode = enabled;
    }
}

pub struct Controller {
    pub id: ControllerId,
    pub input: ControllerInput,
}

impl Controller {
    pub fn new(id: ControllerId) -> Self {
        Self {
            id,
            input: ControllerInput::default(),
        }
    }
}

pub struct Simulation {
    drones: HashMap<DroneId, Drone>,
    controllers: HashMap<ControllerId, Controller>,
    bindings: Vec<ControllerBinding>,
    next_drone_id: DroneId,
    next_controller_id: ControllerId,
    world: World,
}

impl Simulation {
    pub fn new() -> Self {
        Self {
            drones: HashMap::new(),
            controllers: HashMap::new(),
            bindings: Vec::new(),
            next_drone_id: 0,
            next_controller_id: 0,
            world: World::default_track(),
        }
    }

    pub fn world(&self) -> &World {
        &self.world
    }

    pub fn add_drone(&mut self, config: DroneConfig) -> DroneId {
        let id = self.next_drone_id;
        let mut drone = Drone::new(id, config);
        drone.engine.set_terrain(self.world.terrain.clone());
        self.drones.insert(id, drone);
        self.next_drone_id += 1;
        id
    }

    pub fn remove_drone(&mut self, id: DroneId) -> Option<Drone> {
        self.bindings.retain(|b| b.drone_id != id);
        self.drones.remove(&id)
    }

    pub fn get_drone(&self, id: DroneId) -> Option<&Drone> {
        self.drones.get(&id)
    }

    pub fn get_drone_mut(&mut self, id: DroneId) -> Option<&mut Drone> {
        self.drones.get_mut(&id)
    }

    pub fn list_drones(&self) -> Vec<DroneId> {
        self.drones.keys().copied().collect()
    }

    pub fn add_controller(&mut self) -> ControllerId {
        let id = self.next_controller_id;
        self.controllers.insert(id, Controller::new(id));
        self.next_controller_id += 1;
        id
    }

    pub fn remove_controller(&mut self, id: ControllerId) -> Option<Controller> {
        self.bindings.retain(|b| b.controller_id != id);
        self.controllers.remove(&id)
    }

    pub fn get_controller(&self, id: ControllerId) -> Option<&Controller> {
        self.controllers.get(&id)
    }

    pub fn get_controller_mut(&mut self, id: ControllerId) -> Option<&mut Controller> {
        self.controllers.get_mut(&id)
    }

    pub fn bind_controller(&mut self, controller_id: ControllerId, drone_id: DroneId) -> bool {
        if !self.controllers.contains_key(&controller_id) || !self.drones.contains_key(&drone_id) {
            return false;
        }
        self.bindings.retain(|b| b.controller_id != controller_id);
        self.bindings.push(ControllerBinding {
            controller_id,
            drone_id,
        });
        true
    }

    pub fn unbind_controller(&mut self, controller_id: ControllerId) {
        self.bindings.retain(|b| b.controller_id != controller_id);
    }

    pub fn get_binding(&self, controller_id: ControllerId) -> Option<DroneId> {
        self.bindings
            .iter()
            .find(|b| b.controller_id == controller_id)
            .map(|b| b.drone_id)
    }

    pub fn set_controller_input(&mut self, controller_id: ControllerId, input: ControllerInput) {
        if let Some(controller) = self.controllers.get_mut(&controller_id) {
            controller.input = input;
        }
    }

    pub fn step(&mut self, dt: f64) {
        let bindings = self.bindings.clone();
        for binding in &bindings {
            let input = match self.controllers.get(&binding.controller_id) {
                Some(c) => c.input,
                None => continue,
            };
            if let Some(drone) = self.drones.get_mut(&binding.drone_id) {
                drone.step(dt, &input);
                // World geometry is shared, so collisions resolve out here
                // rather than inside the per-drone engine.
                let radius = drone.config.frame.wheelbase_m * 0.5;
                if self.world.resolve_collisions(drone.engine.state_mut(), radius) {
                    drone.disarm();
                }
            }
        }
    }

    pub fn drone_count(&self) -> usize {
        self.drones.len()
    }

    pub fn controller_count(&self) -> usize {
        self.controllers.len()
    }
}

impl Default for Simulation {
    fn default() -> Self {
        Self::new()
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::presets::micro_whoop::create_micro_whoop_config;

    #[test]
    fn test_set_config_preserves_state() {
        let mut sim = Simulation::new();
        let id = sim.add_drone(create_micro_whoop_config());
        let drone = sim.get_drone_mut(id).unwrap();

        drone.engine.set_position(glam::DVec3::new(1.0, 2.0, 3.0));
        drone.arm();

        let mut config = create_micro_whoop_config();
        config.fc.pid.roll.p *= 2.0;
        drone.set_config(config);

        let state = drone.get_state();
        assert_eq!(state.position, glam::DVec3::new(1.0, 2.0, 3.0));
        assert!(state.armed, "armed flag must survive a config change");
    }

    #[test]
    fn test_add_remove_drone() {
        let mut sim = Simulation::new();
        let config = create_micro_whoop_config();

        let id = sim.add_drone(config);
        assert_eq!(sim.drone_count(), 1);
        assert!(sim.get_drone(id).is_some());

        sim.remove_drone(id);
        assert_eq!(sim.drone_count(), 0);
        assert!(sim.get_drone(id).is_none());
    }

    #[test]
    fn test_add_remove_controller() {
        let mut sim = Simulation::new();

        let id = sim.add_controller();
        assert_eq!(sim.controller_count(), 1);
        assert!(sim.get_controller(id).is_some());

        sim.remove_controller(id);
        assert_eq!(sim.controller_count(), 0);
    }

    #[test]
    fn test_bind_controller() {
        let mut sim = Simulation::new();
        let config = create_micro_whoop_config();

        let drone_id = sim.add_drone(config);
        let controller_id = sim.add_controller();

        assert!(sim.bind_controller(controller_id, drone_id));
        assert_eq!(sim.get_binding(controller_id), Some(drone_id));
    }

    #[test]
    fn test_bind_invalid() {
        let mut sim = Simulation::new();

        assert!(!sim.bind_controller(999, 999));
    }

    #[test]
    fn test_multiple_drones() {
        let mut sim = Simulation::new();
        let config1 = create_micro_whoop_config();
        let config2 = create_micro_whoop_config();

        let id1 = sim.add_drone(config1);
        let id2 = sim.add_drone(config2);

        assert_ne!(id1, id2);
        assert_eq!(sim.drone_count(), 2);
    }

    #[test]
    fn test_rebind_controller() {
        let mut sim = Simulation::new();
        let config = create_micro_whoop_config();

        let drone1 = sim.add_drone(config.clone());
        let drone2 = sim.add_drone(config);
        let controller = sim.add_controller();

        sim.bind_controller(controller, drone1);
        assert_eq!(sim.get_binding(controller), Some(drone1));

        sim.bind_controller(controller, drone2);
        assert_eq!(sim.get_binding(controller), Some(drone2));
    }
}
