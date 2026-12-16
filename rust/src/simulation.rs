use std::collections::HashMap;

use crate::controller::ControllerInput;
use crate::drone::{DroneConfig, DroneState};
use crate::physics::EngineType;
use crate::vehicle::{PickupTruck, TruckInput, TruckStateRepr};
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

    /// Field repair: recharge the pack to full and fit fresh props without
    /// moving the craft — the pilot's "fix" key. Unlike reset(), the
    /// position/attitude/velocity and armed state are all preserved.
    pub fn repair(&mut self) {
        self.engine.repair();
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
    /// World weather, stored so drones spawned after the wind was set inherit
    /// it. Steady defaults to calm; turbulence None means "use the engine's
    /// default light turbulence".
    wind_steady: glam::DVec3,
    wind_turbulence: Option<(glam::DVec3, glam::DVec3)>,
    truck: Option<PickupTruck>,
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
            wind_steady: glam::DVec3::ZERO,
            wind_turbulence: None,
            truck: None,
        }
    }

    pub fn spawn_truck(&mut self, x: f64, y: f64, yaw_rad: f64) -> TruckStateRepr {
        self.spawn_truck_preset("gmc_sierra_gmt800", x, y, yaw_rad)
    }

    pub fn spawn_truck_preset(&mut self, preset_id: &str, x: f64, y: f64, yaw_rad: f64) -> TruckStateRepr {
        let prev = self
            .truck
            .as_ref()
            .map(|t| (t.parked, t.tailgate_open, t.engine_running, t.arcade_factor));
        let mut truck = PickupTruck::spawn_preset(&self.world, preset_id, x, y, yaw_rad);
        if let Some((was_parked, was_open, was_running, prev_arcade)) = prev {
            truck.parked = was_parked;
            truck.tailgate_open = was_open;
            truck.set_arcade_factor(prev_arcade);
            if was_running && !was_parked {
                truck.set_engine_running_immediate(true);
            }
        }
        let repr = truck.to_repr();
        self.truck = Some(truck);
        repr
    }

    pub fn set_road_mask(&mut self, flat_xyr: &[f32]) {
        let mut terrain = (*self.world.terrain).clone();
        terrain.set_road_mask_samples(flat_xyr);
        let terrain = std::rc::Rc::new(terrain);
        self.world.terrain = terrain.clone();
        for drone in self.drones.values_mut() {
            drone.engine.set_terrain(terrain.clone());
        }
    }

    pub fn set_surface_zones(&mut self, flat_xyrk: &[f32]) {
        let mut terrain = (*self.world.terrain).clone();
        terrain.paint_surface_zones(flat_xyrk);
        let terrain = std::rc::Rc::new(terrain);
        self.world.terrain = terrain.clone();
        for drone in self.drones.values_mut() {
            drone.engine.set_terrain(terrain.clone());
        }
    }

    pub fn sample_surface_type(&self, x: f64, y: f64) -> u8 {
        self.world.terrain.surface_at(x, y)
    }

    pub fn set_truck_arcade(&mut self, arcade: f64) {
        if let Some(truck) = self.truck.as_mut() {
            truck.set_arcade_factor(arcade);
        }
    }

    pub fn set_truck_input(&mut self, input: TruckInput) {
        if let Some(truck) = self.truck.as_mut() {
            truck.set_input(input);
        }
    }

    pub fn set_truck_parked(&mut self, parked: bool) {
        if let Some(truck) = self.truck.as_mut() {
            truck.set_parked(parked);
        }
    }

    pub fn set_truck_engine(&mut self, running: bool) {
        if let Some(truck) = self.truck.as_mut() {
            truck.set_engine_running(running);
        }
    }

    pub fn set_truck_low_range(&mut self, locked: bool) {
        if let Some(truck) = self.truck.as_mut() {
            truck.set_low_range_locked(locked);
        }
    }

    pub fn step_truck(&mut self, dt: f64) {
        if let Some(truck) = self.truck.as_mut() {
            truck.step(&self.world, dt);
        }
    }

    pub fn get_truck_state(&self) -> Option<TruckStateRepr> {
        self.truck.as_ref().map(|t| t.to_repr())
    }

    pub fn world(&self) -> &World {
        &self.world
    }

    pub fn add_drone(&mut self, config: DroneConfig) -> DroneId {
        let id = self.next_drone_id;
        let mut drone = Drone::new(id, config);
        drone.engine.set_terrain(self.world.terrain.clone());
        drone.engine.set_static_colliders(self.world.colliders.clone());
        // Inherit the world's wind so a drone spawned after the weather was set
        // feels it immediately.
        drone.engine.set_wind(self.wind_steady);
        if let Some((sigma, tau)) = self.wind_turbulence {
            drone.engine.set_wind_turbulence(sigma, tau);
        }
        self.drones.insert(id, drone);
        self.next_drone_id += 1;
        id
    }

    /// Set the steady prevailing wind (world frame, m/s) for the whole world:
    /// stored for future spawns and pushed to every live drone.
    pub fn set_wind(&mut self, steady: glam::DVec3) {
        self.wind_steady = steady;
        for drone in self.drones.values_mut() {
            drone.engine.set_wind(steady);
        }
    }

    /// Set per-axis turbulence stddev (m/s) and correlation time (s) world-wide.
    pub fn set_wind_turbulence(&mut self, sigma: glam::DVec3, tau: glam::DVec3) {
        self.wind_turbulence = Some((sigma, tau));
        for drone in self.drones.values_mut() {
            drone.engine.set_wind_turbulence(sigma, tau);
        }
    }

    /// Arm a one-cosine gust on every live drone (peak m/s, rise s, hold s).
    /// Transient, so it is not stored for future spawns.
    pub fn trigger_wind_gust(&mut self, peak: glam::DVec3, rise: f64, hold: f64) {
        for drone in self.drones.values_mut() {
            drone.engine.trigger_wind_gust(peak, rise, hold);
        }
    }

    /// Replace the world's collidable gates (the armed race course). The gates
    /// live on `self.world` and are read by `World::resolve_collisions` each
    /// step — which the per-drone step already calls — so no per-drone fan-out
    /// is needed. Pass an empty Vec to clear gate physics when a race ends.
    pub fn set_gates(&mut self, gates: Vec<crate::world::Gate>) {
        self.world.set_gates(gates);
    }

    /// Install the static world colliders (procedural assets from the
    /// frontend layout) and hand them to every live drone engine.
    pub fn set_world_colliders(&mut self, shapes: Vec<crate::colliders::ColliderShape>) {
        self.world.colliders = std::rc::Rc::new(crate::colliders::ColliderSet::new(shapes));
        for drone in self.drones.values_mut() {
            drone.engine.set_static_colliders(self.world.colliders.clone());
        }
    }

    /// Register river segments with the terrain so `splash_level_at` triggers
    /// a splash (crash) when a drone contacts the river surface. Existing river
    /// segments are replaced. Drones already in flight inherit the new terrain
    /// via the shared `Rc<Terrain>` clone held by each engine.
    pub fn set_river_segments(&mut self, segs: Vec<crate::world::RiverSegment>) {
        // The Terrain is stored behind an Rc; we need to get a mutable copy,
        // update it, and re-share it so all engine references see the new data.
        let mut terrain = (*self.world.terrain).clone();
        terrain.set_river_segments(segs);
        let terrain = std::rc::Rc::new(terrain);
        self.world.terrain = terrain.clone();
        for drone in self.drones.values_mut() {
            drone.engine.set_terrain(terrain.clone());
        }
    }

    /// Replace the world terrain and fan it out to every live drone engine.
    pub fn set_terrain(&mut self, terrain: std::rc::Rc<crate::world::Terrain>) {
        self.world.terrain = terrain.clone();
        for drone in self.drones.values_mut() {
            drone.engine.set_terrain(terrain.clone());
        }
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
                if let Some(truck) = &self.truck {
                    if truck.resolve_drone_contact(drone.engine.state_mut(), radius) {
                        drone.disarm();
                    }
                }
            }
        }
    }

    /// Forward-simulate one drone for `horizon_s`, holding its controller
    /// input exactly as it is now, and sample the state every `stride`
    /// physics steps. The detached engine runs through the same ground
    /// contact and world-geometry collisions as the live loop, so a
    /// predicted crash disarms it and the path continues through the tumble
    /// and slide. Each sample is 8 numbers in the physics frame:
    /// [x, y, z, qx, qy, qz, qw, event] where event is 1.0 when the drone
    /// hit something during that sample's window (terrain touchdown or world
    /// geometry), else 0.0. Starts at the current state; None for an
    /// unknown drone.
    pub fn predict_trajectory(
        &self,
        drone_id: DroneId,
        horizon_s: f64,
        dt: f64,
        stride: usize,
    ) -> Option<Vec<f64>> {
        let drone = self.drones.get(&drone_id)?;
        let input = self
            .bindings
            .iter()
            .find(|b| b.drone_id == drone_id)
            .and_then(|b| self.controllers.get(&b.controller_id))
            .map(|c| c.input)
            .unwrap_or_default();

        let mut engine = drone.engine.clone_for_prediction();
        let radius = drone.config.frame.wheelbase_m * 0.5;
        let steps = (horizon_s / dt).round().max(1.0) as usize;
        let stride = stride.max(1);

        let mut path = Vec::with_capacity((steps / stride + 2) * 8);
        let push_sample = |path: &mut Vec<f64>, s: &DroneState, event: bool| {
            let p = s.position;
            let q = s.orientation;
            path.extend_from_slice(&[
                p.x,
                p.y,
                p.z,
                q.x,
                q.y,
                q.z,
                q.w,
                if event { 1.0 } else { 0.0 },
            ]);
        };
        push_sample(&mut path, engine.get_state(), false);

        let mut was_on_ground = engine.get_state().on_ground;
        let mut window_hit = false;
        for k in 1..=steps {
            engine.step(dt, &input);
            let collided = self.world.resolve_collisions(engine.state_mut(), radius);
            if collided {
                engine.disarm();
            }
            // Mark touchdown edges, not continuous ground contact: a slide
            // is one path segment on the terrain, not a wall of markers.
            let on_ground = engine.get_state().on_ground;
            window_hit |= collided || (on_ground && !was_on_ground);
            was_on_ground = on_ground;
            if k % stride == 0 {
                push_sample(&mut path, engine.get_state(), window_hit);
                window_hit = false;
            }
        }
        Some(path)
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
    fn test_predict_trajectory_matches_live_sim_and_does_not_mutate() {
        // Same held input: the predicted path must equal what the live sim
        // then actually flies, and predicting must not touch the live state.
        let build = || {
            let mut sim = Simulation::new();
            let id = sim.add_drone(create_micro_whoop_config());
            let ctrl = sim.add_controller();
            sim.bind_controller(ctrl, id);
            sim.get_drone_mut(id).unwrap().arm();
            sim.get_drone_mut(id)
                .unwrap()
                .set_position(glam::DVec3::new(0.0, 0.0, 10.0));
            let input = ControllerInput {
                throttle: 0.8,
                yaw: 0.0,
                pitch: 0.3,
                roll: 0.0,
                armed: true,
                aux1: 1.0,
                aux2: 1.0,
            };
            sim.set_controller_input(ctrl, input);
            (sim, id)
        };

        let (sim, id) = build();
        let before = sim.get_drone(id).unwrap().get_state().clone();
        let path = sim.predict_trajectory(id, 1.0, 0.001, 100).unwrap();
        assert_eq!(path.len(), 8 * 11, "start point + 10 samples, 8 numbers each");
        let after = sim.get_drone(id).unwrap().get_state();
        assert_eq!(before.position, after.position, "prediction must not move the live drone");
        assert_eq!(before.linear_velocity, after.linear_velocity);

        // Re-run the same scenario live and compare the 1 s endpoint.
        let (mut live, live_id) = build();
        for _ in 0..1000 {
            live.step(0.001);
        }
        let live_pos = live.get_drone(live_id).unwrap().get_state().position;
        let n = path.len();
        let predicted = glam::DVec3::new(path[n - 8], path[n - 7], path[n - 6]);
        assert!(
            (predicted - live_pos).length() < 1e-9,
            "predicted endpoint {predicted:?} must match live flight {live_pos:?}"
        );
    }

    #[test]
    fn test_predict_from_settled_hover_matches_live() {
        // Regression for the ESC-slew clone bug: predicting MID-flight (after
        // the ESC duty has slewed to a non-zero hover value) must still match
        // the live continuation exactly. The freshly-armed test above masked
        // this because the live ESC was also ~0 at t=0.
        let build = || {
            let mut sim = Simulation::new();
            let id = sim.add_drone(create_micro_whoop_config());
            let ctrl = sim.add_controller();
            sim.bind_controller(ctrl, id);
            sim.get_drone_mut(id).unwrap().arm();
            sim.get_drone_mut(id)
                .unwrap()
                .set_position(glam::DVec3::new(0.0, 0.0, 10.0));
            let input = ControllerInput {
                throttle: 0.6,
                yaw: 0.0,
                pitch: 0.0,
                roll: 0.0,
                armed: true,
                aux1: 1.0,
                aux2: 1.0,
            };
            sim.set_controller_input(ctrl, input);
            (sim, ctrl, id)
        };

        // Fly live for 0.5 s so the ESC slew settles to a real hover duty.
        let (mut sim, _ctrl, id) = build();
        for _ in 0..500 {
            sim.step(0.001);
        }

        // Predict 0.2 s forward from this settled state.
        let path = sim.predict_trajectory(id, 0.2, 0.001, 200).unwrap();
        let n = path.len();
        let predicted = glam::DVec3::new(path[n - 8], path[n - 7], path[n - 6]);

        // Continue the same live sim 0.2 s and compare endpoints.
        for _ in 0..200 {
            sim.step(0.001);
        }
        let live_pos = sim.get_drone(id).unwrap().get_state().position;
        assert!(
            (predicted - live_pos).length() < 1e-9,
            "mid-flight prediction {predicted:?} must match live continuation {live_pos:?}"
        );
    }

    #[test]
    fn test_predict_trajectory_continues_past_crash() {
        // Dropped from high up with no throttle: the predicted flight crashes
        // into the ground, and the path keeps going (resting on the terrain)
        // instead of stopping at the impact.
        let mut sim = Simulation::new();
        let id = sim.add_drone(create_micro_whoop_config());
        sim.get_drone_mut(id)
            .unwrap()
            .set_position(glam::DVec3::new(0.0, 0.0, 8.0));

        let path = sim.predict_trajectory(id, 5.0, 0.001, 50).unwrap();
        assert_eq!(path.len(), 8 * 101);
        let ground = sim.world().terrain.height_at(0.0, 0.0);
        let final_z = path[path.len() - 6];
        assert!(
            (final_z - ground).abs() < 0.05,
            "an 8 m free-fall must end resting on the ground within 5 s, z = {final_z}"
        );
        // The impact must be flagged on exactly the touchdown samples: at
        // least one event, and none before the fall reaches the ground.
        let events: Vec<usize> = (0..path.len() / 8).filter(|i| path[i * 8 + 7] > 0.5).collect();
        assert!(!events.is_empty(), "a hard touchdown must flag an event");
        let first = events[0];
        assert!(
            path[first * 8 + 2] - ground < 0.5,
            "first event must be near the ground, z = {}",
            path[first * 8 + 2]
        );
        assert!(first > 10, "free-fall from 8 m takes >0.5 s, event at sample {first}");
    }

    #[test]
    fn test_world_colliders_block_flight() {
        let mut sim = Simulation::new();
        let id = sim.add_drone(create_micro_whoop_config());
        let ctrl = sim.add_controller();
        sim.bind_controller(ctrl, id);
        // A wall installed AFTER the drone exists (the frontend pushes the
        // layout colliders post-init) must still reach the live engine.
        sim.set_world_colliders(vec![crate::colliders::ColliderShape::Box {
            center: [2.0, 0.0, 1.5],
            half: [0.2, 3.0, 1.5],
            yaw: 0.0,
        }]);
        let drone = sim.get_drone_mut(id).unwrap();
        drone.set_position(glam::DVec3::new(0.0, 0.0, 1.5));
        let mut st = drone.get_state().clone();
        st.linear_velocity = glam::DVec3::new(8.0, 0.0, 0.0);
        st.on_ground = false;
        drone.engine.set_state(st);
        for _ in 0..1000 {
            sim.step(0.001);
        }
        let state = sim.get_drone(id).unwrap().get_state();
        assert!(
            state.position.x < 2.0,
            "the wall must stop the drone, x = {}",
            state.position.x
        );
        assert!(state.crashed, "an 8 m/s wall strike is a crash");
    }

    #[test]
    fn test_world_wind_drifts_a_drone_spawned_after_it() {
        let mut sim = Simulation::new();
        // Set the weather BEFORE any drone exists: a drone spawned afterwards
        // must inherit it (add_drone applies the stored wind), and the steady
        // wind must drift it downwind through drag. Kill turbulence so the
        // drift is clean.
        sim.set_wind(glam::DVec3::new(10.0, 0.0, 0.0)); // 10 m/s along +x
        sim.set_wind_turbulence(glam::DVec3::ZERO, glam::DVec3::splat(1.0));
        let id = sim.add_drone(create_micro_whoop_config());
        let ctrl = sim.add_controller();
        sim.bind_controller(ctrl, id);
        {
            let drone = sim.get_drone_mut(id).unwrap();
            drone.set_position(glam::DVec3::new(0.0, 0.0, 5.0));
            drone.arm();
            let mut st = drone.get_state().clone();
            st.on_ground = false;
            drone.engine.set_state(st);
        }
        sim.set_controller_input(
            ctrl,
            ControllerInput {
                throttle: 0.5,
                yaw: 0.0,
                pitch: 0.0,
                roll: 0.0,
                armed: true,
                aux1: 1.0,
                aux2: 1.0,
            },
        );
        for _ in 0..2000 {
            sim.step(0.001);
        }
        let state = sim.get_drone(id).unwrap().get_state();
        assert!(
            state.position.x > 0.3,
            "a drone spawned after set_wind should drift downwind (+x), x = {}",
            state.position.x
        );
    }

    #[test]
    fn test_drone_rests_on_world_collider_roof() {
        let mut sim = Simulation::new();
        let id = sim.add_drone(create_micro_whoop_config());
        let ctrl = sim.add_controller();
        sim.bind_controller(ctrl, id);
        // A container-ish box; the drone settles onto its roof from a few
        // cm and rests there exactly like on the ground.
        sim.set_world_colliders(vec![crate::colliders::ColliderShape::Box {
            center: [10.0, 0.0, 1.0],
            half: [1.2, 3.0, 1.0],
            yaw: 0.0,
        }]);
        let drone = sim.get_drone_mut(id).unwrap();
        drone.set_position(glam::DVec3::new(10.0, 0.0, 2.3));
        for _ in 0..2000 {
            sim.step(0.001);
        }
        let state = sim.get_drone(id).unwrap().get_state();
        let rest = sim.get_drone(id).unwrap().config.resting_cog_height_m();
        assert!(!state.crashed, "a soft rooftop touchdown is not a crash");
        assert!(state.on_ground, "resting on a roof counts as grounded");
        assert!(
            (state.position.z - (2.0 + rest)).abs() < 0.02,
            "must rest its standing height above the roof, z = {} vs roof 2.0 + {rest}",
            state.position.z
        );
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

    // -----------------------------------------------------------------------
    // Multi-drone lifecycle
    // -----------------------------------------------------------------------

    #[test]
    fn test_drone_ids_stable_and_unique_after_removal() {
        let mut sim = Simulation::new();
        let id0 = sim.add_drone(create_micro_whoop_config());
        let id1 = sim.add_drone(create_micro_whoop_config());
        let id2 = sim.add_drone(create_micro_whoop_config());
        assert_ne!(id0, id1);
        assert_ne!(id1, id2);
        assert_ne!(id0, id2);

        // Remove the middle one; ids 0 and 2 must still be reachable.
        sim.remove_drone(id1);
        assert!(sim.get_drone(id0).is_some(), "id0 must survive removal of id1");
        assert!(sim.get_drone(id1).is_none(), "id1 must be gone");
        assert!(sim.get_drone(id2).is_some(), "id2 must survive removal of id1");

        // A new add gets a fresh id (not id1).
        let id3 = sim.add_drone(create_micro_whoop_config());
        assert_ne!(id3, id0);
        assert_ne!(id3, id1);
        assert_ne!(id3, id2);
        assert_eq!(sim.drone_count(), 3);
    }

    #[test]
    fn test_removing_one_drone_leaves_others_state_untouched() {
        let mut sim = Simulation::new();
        let id_a = sim.add_drone(create_micro_whoop_config());
        let id_b = sim.add_drone(create_micro_whoop_config());

        // Give drone A a distinctive position.
        let sentinel = glam::DVec3::new(7.0, 8.0, 9.0);
        sim.get_drone_mut(id_a).unwrap().engine.set_position(sentinel);

        sim.remove_drone(id_b);

        assert_eq!(
            sim.get_drone(id_a).unwrap().get_state().position,
            sentinel,
            "drone A's state must be untouched after drone B removal"
        );
    }

    #[test]
    fn test_step_with_zero_drones_is_safe() {
        let mut sim = Simulation::new();
        // Must not panic.
        for _ in 0..10 {
            sim.step(0.01);
        }
        assert_eq!(sim.drone_count(), 0);
    }

    #[test]
    fn test_re_add_after_remove_gives_clean_state() {
        let mut sim = Simulation::new();
        let id = sim.add_drone(create_micro_whoop_config());

        // Mutate the drone's state.
        {
            let d = sim.get_drone_mut(id).unwrap();
            d.engine.set_position(glam::DVec3::new(100.0, 200.0, 300.0));
            d.arm();
        }

        sim.remove_drone(id);

        // Re-add a fresh drone.
        let id2 = sim.add_drone(create_micro_whoop_config());
        let state = sim.get_drone(id2).unwrap().get_state();
        assert!(!state.armed, "freshly added drone must not be armed");
        let origin = glam::DVec3::ZERO;
        // The default reset position is at the origin (z = pad top or 0).
        // We just need to confirm it is NOT the sentinel we left above.
        assert_ne!(
            state.position,
            glam::DVec3::new(100.0, 200.0, 300.0),
            "re-added drone must start with a clean state"
        );
        let _ = origin; // suppress unused-variable lint
    }

    #[test]
    fn test_removing_nonexistent_drone_is_safe() {
        let mut sim = Simulation::new();
        let id = sim.add_drone(create_micro_whoop_config());
        // Removing a drone that was never added must not panic or corrupt state.
        let result = sim.remove_drone(999_999);
        assert!(result.is_none(), "removing nonexistent id returns None");
        assert_eq!(sim.drone_count(), 1, "existing drone count unchanged");
        assert!(sim.get_drone(id).is_some());
    }

    #[test]
    fn test_controller_bindings_cleaned_up_on_drone_removal() {
        let mut sim = Simulation::new();
        let drone_id = sim.add_drone(create_micro_whoop_config());
        let ctrl_id = sim.add_controller();
        sim.bind_controller(ctrl_id, drone_id);
        assert_eq!(sim.get_binding(ctrl_id), Some(drone_id));

        // Remove the drone: the binding to it must disappear.
        sim.remove_drone(drone_id);
        assert_eq!(
            sim.get_binding(ctrl_id),
            None,
            "binding to removed drone must be cleaned up"
        );
        // The controller itself must still exist.
        assert!(sim.get_controller(ctrl_id).is_some());
    }

    #[test]
    fn test_controller_bindings_cleaned_up_on_controller_removal() {
        let mut sim = Simulation::new();
        let drone_id = sim.add_drone(create_micro_whoop_config());
        let ctrl_id = sim.add_controller();
        sim.bind_controller(ctrl_id, drone_id);

        sim.remove_controller(ctrl_id);
        // After controller removal the binding must be gone.
        assert_eq!(sim.get_binding(ctrl_id), None);
        // Drone must be unaffected.
        assert!(sim.get_drone(drone_id).is_some());
    }

    #[test]
    fn test_set_world_colliders_with_empty_list() {
        // set_world_colliders([]) must not panic and leaves drones in a valid state.
        let mut sim = Simulation::new();
        let id = sim.add_drone(create_micro_whoop_config());
        sim.set_world_colliders(vec![]);
        sim.get_drone_mut(id).unwrap().set_position(glam::DVec3::new(0.0, 0.0, 1.0));
        for _ in 0..20 {
            sim.step(0.01);
        }
        // Drone falls; no panic, no NaN in position.
        let pos = sim.get_drone(id).unwrap().get_state().position;
        assert!(pos.x.is_finite() && pos.y.is_finite() && pos.z.is_finite());
    }

    #[test]
    fn test_set_gates_replaces_world_gates() {
        // Simulation::set_gates must swap the world's collidable gates so a
        // stepping drone actually hits the new course. Install ONE gate and
        // confirm it landed on the world; clearing leaves none.
        let mut sim = Simulation::new();
        sim.set_gates(vec![crate::world::Gate {
            shape: Default::default(),
            center: glam::DVec3::new(0.0, 0.0, 5.0),
            yaw_rad: 0.0,
            pitch_rad: 0.0,
            roll_rad: 0.0,
            radius_m: 2.0,
            tube_radius_m: 0.1,
        }]);
        assert_eq!(sim.world().gates.len(), 1);
        assert_eq!(sim.world().gates[0].center, glam::DVec3::new(0.0, 0.0, 5.0));
        sim.set_gates(vec![]);
        assert_eq!(sim.world().gates.len(), 0, "empty set clears gate physics");
    }

    #[test]
    fn test_multiple_drones_step_independently() {
        // Two drones bound to separate controllers: the unbound one must not
        // move while the bound one is driven.
        let mut sim = Simulation::new();
        let id_driven = sim.add_drone(create_micro_whoop_config());
        let id_idle = sim.add_drone(create_micro_whoop_config());

        let ctrl = sim.add_controller();
        sim.bind_controller(ctrl, id_driven);

        // Arm and position both drones at the same spot.
        for id in [id_driven, id_idle] {
            let d = sim.get_drone_mut(id).unwrap();
            d.engine.set_position(glam::DVec3::new(0.0, 0.0, 5.0));
            d.arm();
        }

        let input = crate::controller::ControllerInput {
            throttle: 0.9,
            armed: true,
            ..Default::default()
        };
        sim.set_controller_input(ctrl, input);

        // Only driven drone has a controller sending commands.
        for _ in 0..100 {
            sim.step(0.001);
        }

        let driven_pos = sim.get_drone(id_driven).unwrap().get_state().position;
        let idle_pos = sim.get_drone(id_idle).unwrap().get_state().position;
        // Idle drone receives no input so it simply falls; driven drone gets
        // thrust and will have a different trajectory.
        assert_ne!(
            driven_pos.z, idle_pos.z,
            "driven and idle drones must have different z after 0.1 s"
        );
    }

    #[test]
    fn test_switch_truck_preset_preserves_tailgate_and_parked_state() {
        let mut sim = Simulation::new();
        let first = sim.spawn_truck_preset("ford_f350_70s", 0.0, 0.0, 0.0);
        assert!(first.parked);
        assert!((first.tailgate_open - 1.0).abs() < 1e-6);

        // Enter driving mode and let tailgate close completely.
        sim.set_truck_parked(false);
        for _ in 0..120 {
            sim.step_truck(1.0 / 60.0);
        }
        let driving = sim.get_truck_state().unwrap();
        assert!(!driving.parked);
        assert!(driving.tailgate_open < 0.01);

        // Switching truck presets while driving must keep tailgate closed (no flap-shut!).
        let switched = sim.spawn_truck_preset("nissan_hardbody_88", 0.0, 0.0, 0.0);
        assert!(!switched.parked);
        assert!(switched.tailgate_open < 0.01);

        // Switching back while parked must preserve open tailgate.
        sim.set_truck_parked(true);
        for _ in 0..120 {
            sim.step_truck(1.0 / 60.0);
        }
        let switched_parked = sim.spawn_truck_preset("gmc_sierra_gmt800", 0.0, 0.0, 0.0);
        assert!(switched_parked.parked);
        assert!(switched_parked.tailgate_open > 0.99);
    }
}
