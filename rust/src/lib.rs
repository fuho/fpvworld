pub mod analysis;
pub mod attitude;
pub mod battery;
pub mod blackbox;
pub mod colliders;
pub mod config;
pub mod controller;
pub mod drone;
pub mod esc;
pub mod filters;
pub mod imu;
pub mod mixer;
pub mod motor;
pub mod noise;
pub mod physics;
pub mod pid;
pub mod presets;
pub mod rates;
pub mod simulation;
pub mod tuner;
pub mod wind;
pub mod world;

use wasm_bindgen::prelude::*;

use controller::ControllerInput;
use simulation::{DroneId, Simulation};

/// JSON input shape for set_terrain_from_json — mirrors the JS TerrainSpec.
///
/// Locked schema (feature/editor-datamodel):
///   width_m, height_m, spacing_m, cols, rows, heights[], water_level_m,
///   origin{lat,lon,alt_m,x_m,y_m}, lakes[], rivers[]
#[derive(serde::Deserialize)]
struct TerrainSpec {
    width_m: f64,
    height_m: f64,
    spacing_m: f64,
    cols: usize,
    rows: usize,
    heights: Vec<f32>,
    water_level_m: f64,
    #[serde(default)]
    origin: crate::world::TerrainOrigin,
    #[serde(default)]
    lakes: Vec<crate::world::LakeRegion>,
    #[serde(default)]
    rivers: Vec<crate::world::RiverSegment>,
}

/// Decode a .bbl exported by this sim into per-frame replay arrays
/// (time, per-motor RPM/duty, throttle, vbat) for the /audiolab page.
#[wasm_bindgen]
pub fn parse_blackbox(bytes: &[u8]) -> Result<JsValue, JsError> {
    let log = blackbox::decode_replay(bytes)
        .ok_or_else(|| JsError::new("Not a valid Betaflight/FPV-sim .bbl/.bfl file"))?;
    serde_wasm_bindgen::to_value(&log).map_err(|e| JsError::new(&e.to_string()))
}

#[wasm_bindgen]
pub struct WasmSimulation {
    sim: Simulation,
}

#[wasm_bindgen]
impl WasmSimulation {
    #[wasm_bindgen(constructor)]
    pub fn new() -> Self {
        Self {
            sim: Simulation::new(),
        }
    }

    pub fn add_drone(&mut self, preset_name: &str) -> Result<DroneId, JsError> {
        let config = presets::get_preset(preset_name)
            .ok_or_else(|| JsError::new(&format!("Unknown preset: {}", preset_name)))?;
        Ok(self.sim.add_drone(config))
    }

    pub fn add_drone_from_json(&mut self, json: &str) -> Result<DroneId, JsError> {
        let config: drone::DroneConfig = serde_json::from_str(json)
            .map_err(|e| JsError::new(&format!("Invalid config JSON: {}", e)))?;
        Ok(self.sim.add_drone(config))
    }

    pub fn remove_drone(&mut self, id: DroneId) -> bool {
        self.sim.remove_drone(id).is_some()
    }

    pub fn drone_count(&self) -> usize {
        self.sim.drone_count()
    }

    pub fn list_drones(&self) -> Vec<DroneId> {
        self.sim.list_drones()
    }

    pub fn add_controller(&mut self) -> u32 {
        self.sim.add_controller()
    }

    pub fn remove_controller(&mut self, id: u32) -> bool {
        self.sim.remove_controller(id).is_some()
    }

    pub fn bind_controller(&mut self, controller_id: u32, drone_id: DroneId) -> bool {
        self.sim.bind_controller(controller_id, drone_id)
    }

    pub fn unbind_controller(&mut self, controller_id: u32) {
        self.sim.unbind_controller(controller_id)
    }

    pub fn set_controller_input(
        &mut self,
        controller_id: u32,
        throttle: f32,
        yaw: f32,
        pitch: f32,
        roll: f32,
        armed: bool,
        aux1: f32,
        aux2: f32,
    ) {
        let input = ControllerInput {
            throttle,
            yaw,
            pitch,
            roll,
            armed,
            aux1,
            aux2,
        };
        self.sim.set_controller_input(controller_id, input);
    }

    pub fn step(&mut self, dt: f64) {
        self.sim.step(dt);
    }

    /// Predicted flight for the next `horizon_s` seconds assuming the
    /// drone's controller input stays as it is now: a detached copy of the
    /// physics engine is stepped at `dt`, sampling every `stride` steps.
    /// Crashes don't stop it — the path continues through the tumble.
    /// Flat samples of 8 in the physics frame: [x, y, z, qx, qy, qz, qw,
    /// event] with event = 1.0 when that window hit terrain/geometry.
    pub fn predict_trajectory(
        &self,
        drone_id: DroneId,
        horizon_s: f64,
        dt: f64,
        stride: u32,
    ) -> Result<Vec<f64>, JsError> {
        self.sim
            .predict_trajectory(drone_id, horizon_s, dt, stride as usize)
            .ok_or_else(|| JsError::new(&format!("Drone {} not found", drone_id)))
    }

    /// Betaflight .bbl bytes of the drone's last (or in-progress) blackbox
    /// session; empty array when nothing has been recorded.
    pub fn export_blackbox(&self, drone_id: DroneId) -> Result<Vec<u8>, JsError> {
        let drone = self
            .sim
            .get_drone(drone_id)
            .ok_or_else(|| JsError::new(&format!("Drone {} not found", drone_id)))?;
        Ok(drone.engine.export_blackbox().unwrap_or_default())
    }

    /// Raw recorded blackbox frames (engine-native units) for the autotune
    /// analyzer — no .bbl encode/decode round-trip. Empty array if nothing is
    /// recorded yet.
    pub fn get_blackbox_frames(&self, drone_id: DroneId) -> Result<JsValue, JsError> {
        let drone = self
            .sim
            .get_drone(drone_id)
            .ok_or_else(|| JsError::new(&format!("Drone {} not found", drone_id)))?;
        serde_wasm_bindgen::to_value(drone.engine.blackbox_frames())
            .map_err(|e| JsError::new(&format!("Failed to serialize frames: {}", e)))
    }

    pub fn get_drone_state(&self, drone_id: DroneId) -> Result<JsValue, JsError> {
        let drone = self
            .sim
            .get_drone(drone_id)
            .ok_or_else(|| JsError::new(&format!("Drone {} not found", drone_id)))?;
        let state = drone.get_state();
        let state_repr = state.to_repr();
        serde_wasm_bindgen::to_value(&state_repr)
            .map_err(|e| JsError::new(&format!("Failed to serialize state: {}", e)))
    }

    pub fn get_drone_config(&self, drone_id: DroneId) -> Result<JsValue, JsError> {
        let drone = self
            .sim
            .get_drone(drone_id)
            .ok_or_else(|| JsError::new(&format!("Drone {} not found", drone_id)))?;
        let config = drone.get_config();
        serde_wasm_bindgen::to_value(config)
            .map_err(|e| JsError::new(&format!("Failed to serialize config: {}", e)))
    }

    pub fn set_drone_config(&mut self, drone_id: DroneId, json: &str) -> Result<(), JsError> {
        let config: drone::DroneConfig = serde_json::from_str(json)
            .map_err(|e| JsError::new(&format!("Invalid config JSON: {}", e)))?;
        let drone = self
            .sim
            .get_drone_mut(drone_id)
            .ok_or_else(|| JsError::new(&format!("Drone {} not found", drone_id)))?;
        drone.set_config(config);
        Ok(())
    }

    pub fn set_drone_position(
        &mut self,
        drone_id: DroneId,
        x: f64,
        y: f64,
        z: f64,
    ) -> Result<(), JsError> {
        let drone = self
            .sim
            .get_drone_mut(drone_id)
            .ok_or_else(|| JsError::new(&format!("Drone {} not found", drone_id)))?;
        drone.set_position(glam::DVec3::new(x, y, z));
        Ok(())
    }

    pub fn reset_drone(&mut self, drone_id: DroneId) -> Result<(), JsError> {
        let drone = self
            .sim
            .get_drone_mut(drone_id)
            .ok_or_else(|| JsError::new(&format!("Drone {} not found", drone_id)))?;
        drone.reset();
        Ok(())
    }

    /// Face the (disarmed) drone toward a world heading by setting its
    /// orientation to a yaw-only rotation about world +Z. `yaw_rad` follows the
    /// gate/river heading convention (0 = facing +Y/north, clockwise positive),
    /// so body forward (+Y) ends up pointing along `(sin yaw, cos yaw, 0)`.
    /// Used by the race start so the craft is staged pointing down the course at
    /// gate 0 instead of always facing north. Call AFTER reset_drone() and
    /// BEFORE arm() — the FC snaps its attitude estimate to whatever orientation
    /// is current at the first post-arm tick (see realistic.rs reset_fc()).
    pub fn set_drone_yaw(&mut self, drone_id: DroneId, yaw_rad: f64) -> Result<(), JsError> {
        let drone = self
            .sim
            .get_drone_mut(drone_id)
            .ok_or_else(|| JsError::new(&format!("Drone {} not found", drone_id)))?;
        // from_rotation_z(theta) maps body +Y to (-sin theta, cos theta, 0);
        // theta = -yaw_rad makes that (sin yaw, cos yaw, 0) — the heading.
        drone.engine.state_mut().orientation = glam::DQuat::from_rotation_z(-yaw_rad);
        Ok(())
    }

    /// Field repair: full LiPo + fresh props with the craft left where it is.
    /// Backs the "fix" key / TX role — recover from a drained pack or chipped
    /// props mid-session without the reset-to-spawn teleport.
    pub fn repair_drone(&mut self, drone_id: DroneId) -> Result<(), JsError> {
        let drone = self
            .sim
            .get_drone_mut(drone_id)
            .ok_or_else(|| JsError::new(&format!("Drone {} not found", drone_id)))?;
        drone.repair();
        Ok(())
    }

    pub fn arm_drone(&mut self, drone_id: DroneId) -> Result<(), JsError> {
        let drone = self
            .sim
            .get_drone_mut(drone_id)
            .ok_or_else(|| JsError::new(&format!("Drone {} not found", drone_id)))?;
        drone.arm();
        Ok(())
    }

    pub fn disarm_drone(&mut self, drone_id: DroneId) -> Result<(), JsError> {
        let drone = self
            .sim
            .get_drone_mut(drone_id)
            .ok_or_else(|| JsError::new(&format!("Drone {} not found", drone_id)))?;
        drone.disarm();
        Ok(())
    }

    /// God mode: the drone never crashes or impact-disarms and its battery
    /// state of charge is frozen (voltage sag from current still applies).
    pub fn set_god_mode(&mut self, drone_id: DroneId, enabled: bool) -> Result<(), JsError> {
        let drone = self
            .sim
            .get_drone_mut(drone_id)
            .ok_or_else(|| JsError::new(&format!("Drone {} not found", drone_id)))?;
        drone.set_god_mode(enabled);
        Ok(())
    }

    /// Turtle (flip-over-after-crash) mode: while armed, stick deflection
    /// spins the motor pair on that side in reverse to flip the craft back
    /// upright. Toggle off and re-arm to fly away.
    pub fn set_turtle_mode(&mut self, drone_id: DroneId, enabled: bool) -> Result<(), JsError> {
        let drone = self
            .sim
            .get_drone_mut(drone_id)
            .ok_or_else(|| JsError::new(&format!("Drone {} not found", drone_id)))?;
        drone.set_turtle_mode(enabled);
        Ok(())
    }

    /// Install the procedural world's collision primitives (JSON array of
    /// capsule/sphere/box shapes in the physics frame, as produced by the
    /// frontend world layout). Every drone's contact hull then resolves
    /// against them. Returns how many shapes were installed.
    pub fn set_world_colliders(&mut self, json: &str) -> Result<usize, JsError> {
        let shapes: Vec<colliders::ColliderShape> = serde_json::from_str(json)
            .map_err(|e| JsError::new(&format!("Invalid collider JSON: {}", e)))?;
        let count = shapes.len();
        self.sim.set_world_colliders(shapes);
        Ok(count)
    }

    /// Register the river segments produced by the JS river-trace so the
    /// physics knows where the river water surface is for splash detection.
    ///
    /// `json` is a JSON array of objects matching `RiverSegment`:
    ///   `[{ cx, cy, half_along, half_across, yaw_rad, surface_z }, ...]`
    ///
    /// This replaces any previously registered river segments. Call once after
    /// `buildWorldLayout` has traced the river; drones spawned later inherit the
    /// river automatically via the shared terrain reference.
    /// Returns the number of segments registered.
    pub fn add_river_segments(&mut self, json: &str) -> Result<usize, JsError> {
        let segs: Vec<world::RiverSegment> = serde_json::from_str(json)
            .map_err(|e| JsError::new(&format!("Invalid river segment JSON: {}", e)))?;
        let count = segs.len();
        self.sim.set_river_segments(segs);
        Ok(count)
    }

    /// Steady prevailing wind for the whole world (m/s, physics frame:
    /// x = right/east, y = forward/north, z = up). Pushed to every drone and
    /// inherited by drones spawned later. Couples through aerodynamic drag, so
    /// a hovering quad drifts downwind.
    pub fn set_wind(&mut self, x: f64, y: f64, z: f64) {
        self.sim.set_wind(glam::DVec3::new(x, y, z));
    }

    /// World turbulence: per-axis gust stddev (m/s) and correlation time (s).
    /// Larger sigma = bumpier air; larger tau = slower, longer gust-eddies.
    pub fn set_wind_turbulence(&mut self, sx: f64, sy: f64, sz: f64, tx: f64, ty: f64, tz: f64) {
        self.sim.set_wind_turbulence(
            glam::DVec3::new(sx, sy, sz),
            glam::DVec3::new(tx, ty, tz),
        );
    }

    /// Arm a one-cosine gust (peak m/s vector, rise s, hold s) on every drone.
    pub fn trigger_wind_gust(&mut self, x: f64, y: f64, z: f64, rise: f64, hold: f64) {
        self.sim
            .trigger_wind_gust(glam::DVec3::new(x, y, z), rise, hold);
    }

    /// Static world geometry (gates) so the renderer draws exactly what the
    /// physics collides with.
    pub fn get_gates(&self) -> Result<JsValue, JsError> {
        serde_wasm_bindgen::to_value(&self.sim.world().gates)
            .map_err(|e| JsError::new(&format!("Failed to serialize gates: {}", e)))
    }

    /// Install the collidable gates for an armed race course so the drone bounces
    /// off the frames (the open center stays passable — gates are tori). Reuses
    /// the SAME gate-physics path as the baked world gates: `World::set_gates`
    /// swaps `world.gates`, which `World::resolve_collisions` reads every step.
    ///
    /// `json` is a JSON array of gates matching `world::Gate`:
    ///   `[{ center:[x,y,z], yaw_rad, pitch_rad?, roll_rad?, radius_m,
    ///      tube_radius_m }, ...]`
    /// `pitch_rad`/`roll_rad` are optional (default 0), so a flat yaw-only course
    /// works unchanged and a banked/tilted gate collides as it renders.
    ///
    /// Pass an empty array (`[]`) to clear gate physics when the race ends.
    /// Returns the number of gates installed.
    pub fn set_gates(&mut self, json: &str) -> Result<usize, JsError> {
        let gates: Vec<world::Gate> = serde_json::from_str(json)
            .map_err(|e| JsError::new(&format!("Invalid gate JSON: {}", e)))?;
        let count = gates.len();
        self.sim.set_gates(gates);
        Ok(count)
    }

    /// Terrain heightfield; the renderer displaces its ground mesh from the
    /// same grid the physics grounds against.
    pub fn get_terrain(&self) -> Result<JsValue, JsError> {
        serde_wasm_bindgen::to_value(self.sim.world().terrain.as_ref())
            .map_err(|e| JsError::new(&format!("Failed to serialize terrain: {}", e)))
    }

    /// Replace the world terrain with one built from a TerrainSpec JSON produced
    /// by the map editor's `toTerrainSpec(doc)`.  The new terrain is fanned out
    /// to every live drone engine immediately, exactly as `set_river_segments` does.
    /// HARD RULE: does NOT call Terrain::generate or alter any physics constant.
    pub fn set_terrain_from_json(&mut self, spec_json: &str) -> Result<(), JsValue> {
        let spec: TerrainSpec = serde_json::from_str(spec_json)
            .map_err(|e| JsValue::from_str(&format!("set_terrain_from_json: {}", e)))?;
        let terrain = crate::world::Terrain {
            width_m: spec.width_m,
            height_m: spec.height_m,
            spacing_m: spec.spacing_m,
            cols: spec.cols,
            rows: spec.rows,
            heights: spec.heights,
            water_level_m: spec.water_level_m,
            origin: spec.origin,
            lakes: spec.lakes,
            rivers: spec.rivers,
        };
        let terrain = std::rc::Rc::new(terrain);
        self.sim.set_terrain(terrain);
        Ok(())
    }

    /// Launch pad dimensions (origin-centered) so the renderer can draw the
    /// concrete slab whose plateau is baked into the terrain heightfield.
    pub fn get_launch_pad(&self) -> Result<JsValue, JsError> {
        serde_wasm_bindgen::to_value(&self.sim.world().pad)
            .map_err(|e| JsError::new(&format!("Failed to serialize launch pad: {}", e)))
    }

    /// Sample the terrain height at physics coordinates (x, y) in metres.
    /// Delegates to `Terrain::height_at` which clamps out-of-bounds coordinates
    /// to the grid boundary, so this never panics. Returns 0.0 on a flat world
    /// (the default before terrain is loaded).
    pub fn sample_height(&self, x: f32, y: f32) -> f32 {
        self.sim.world().terrain.height_at(x as f64, y as f64) as f32
    }

    pub fn list_presets() -> Vec<JsValue> {
        presets::list_presets()
            .into_iter()
            .map(|s| JsValue::from_str(s))
            .collect()
    }
}

impl Default for WasmSimulation {
    fn default() -> Self {
        Self::new()
    }
}

#[wasm_bindgen(start)]
pub fn init() {
}

#[cfg(test)]
mod tests {
    /// Pins the yaw convention `set_drone_yaw` relies on (BUG 3 / race spawn
    /// facing): the orientation it sets, `from_rotation_z(-yaw)`, must rotate
    /// body forward (+Y) onto the gate/river heading `(sin yaw, cos yaw, 0)` —
    /// the same heading `_armRace` stages the craft along. If glam's rotation
    /// sense ever changed, the drone would spawn facing the wrong way and this
    /// test would catch it.
    #[test]
    fn set_drone_yaw_faces_body_forward_along_gate_heading() {
        use glam::{DQuat, DVec3};
        for &yaw in &[0.0_f64, std::f64::consts::FRAC_PI_2, std::f64::consts::PI, -0.7] {
            let q = DQuat::from_rotation_z(-yaw); // exactly what set_drone_yaw applies
            let fwd = q * DVec3::Y; // body forward = +Y
            let want = DVec3::new(yaw.sin(), yaw.cos(), 0.0);
            assert!((fwd - want).length() < 1e-12, "yaw {yaw}: fwd {fwd:?} != {want:?}");
        }
    }
}
