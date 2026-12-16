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
pub mod freestyle_scoring;
pub mod imu;
pub mod micro_terrain;
pub mod mixer;
pub mod motor;
pub mod noise;
pub mod physics;
pub mod pid;
pub mod presets;
pub mod race_scoring;
pub mod racing_line;
pub mod rates;
pub mod simulation;
pub mod terrain_gen;
pub mod tuner;
pub mod vehicle;
pub mod wind;
pub mod world;
pub mod world_gen;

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
    #[serde(default)]
    surface_h: Vec<f32>,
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
        if !spec.surface_h.is_empty() && (spec.cols < 2 || spec.rows < 2
            || spec.cols.checked_mul(spec.rows) != Some(spec.surface_h.len())
            || spec.heights.len() != spec.surface_h.len() || spec.spacing_m <= 0.) {
            return Err(JsValue::from_str("Invalid terrain surface dimensions"));
        }
        let mut terrain = crate::world::Terrain {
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
            surface_h: spec.surface_h,
            road_mask: Vec::new(),
            surface_type: Vec::new(),
        };
        terrain.rebuild_default_surfaces();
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

    pub fn sample_water(&self, x: f64, y: f64) -> f64 {
        self.sim.world().terrain.splash_level_at(x, y)
    }

    pub fn sample_support(&self, x:f64,y:f64,z:f64)->f64 {
        let world=self.sim.world();
        world.terrain.support_at(&world.colliders,glam::DVec3::new(x,y,z))
    }

    // --- FPV Field Pickup Truck + Deterministic 64x64m Micro-Terrain ---

    pub fn spawn_truck(&mut self, x: f64, y: f64, yaw_rad: f64) -> Result<JsValue, JsError> {
        let repr = self.sim.spawn_truck(x, y, yaw_rad);
        to_js_json(&repr)
    }

    pub fn spawn_truck_preset(&mut self, preset_id: &str, x: f64, y: f64, yaw_rad: f64) -> Result<JsValue, JsError> {
        let repr = self.sim.spawn_truck_preset(preset_id, x, y, yaw_rad);
        to_js_json(&repr)
    }

    pub fn set_road_mask(&mut self, flat_xyr: &[f32]) {
        self.sim.set_road_mask(flat_xyr);
    }

    pub fn set_surface_zones(&mut self, flat_xyrk: &[f32]) {
        self.sim.set_surface_zones(flat_xyrk);
    }

    pub fn sample_surface_type(&self, x: f64, y: f64) -> u8 {
        self.sim.sample_surface_type(x, y)
    }

    pub fn set_truck_arcade(&mut self, arcade: f64) {
        self.sim.set_truck_arcade(arcade);
    }

    pub fn set_truck_input(&mut self, throttle: f64, brake: f64, steer: f64, handbrake: bool) {
        self.sim.set_truck_input(vehicle::TruckInput {
            throttle,
            brake,
            steer,
            handbrake,
        });
    }

    pub fn set_truck_parked(&mut self, parked: bool) {
        self.sim.set_truck_parked(parked);
    }

    pub fn set_truck_engine(&mut self, running: bool) {
        self.sim.set_truck_engine(running);
    }

    pub fn set_truck_low_range(&mut self, locked: bool) {
        self.sim.set_truck_low_range(locked);
    }

    pub fn step_truck(&mut self, dt: f64) {
        self.sim.step_truck(dt);
    }

    pub fn get_truck_state(&self) -> Result<JsValue, JsError> {
        match self.sim.get_truck_state() {
            Some(repr) => to_js_json(&repr),
            None => Ok(JsValue::NULL),
        }
    }

    pub fn sample_micro_height(&self, x: f64, y: f64, focus_x: f64, focus_y: f64, half_extent_m: f64) -> f64 {
        micro_terrain::micro_height_at(&self.sim.world().terrain, x, y, focus_x, focus_y, half_extent_m)
    }

    pub fn sample_micro_height_full(&self, x: f64, y: f64) -> f64 {
        micro_terrain::micro_height_full(&self.sim.world().terrain, x, y)
    }

    pub fn build_micro_terrain_patch(
        &self,
        focus_x: f64,
        focus_y: f64,
        half_extent_m: f64,
        step_m: f64,
        sink_launch_pad: bool,
    ) -> WasmMicroPatch {
        let patch = micro_terrain::build_micro_patch(
            &self.sim.world().terrain,
            focus_x,
            focus_y,
            half_extent_m,
            step_m,
            sink_launch_pad,
        );
        WasmMicroPatch { patch }
    }

    pub fn list_presets() -> Vec<JsValue> {
        presets::list_presets()
            .into_iter()
            .map(|s| JsValue::from_str(s))
            .collect()
    }
}

#[wasm_bindgen]
pub struct WasmMicroPatch {
    patch: micro_terrain::MicroTerrainPatch,
}

#[wasm_bindgen]
impl WasmMicroPatch {
    #[wasm_bindgen(getter)]
    pub fn side(&self) -> usize {
        self.patch.side
    }

    #[wasm_bindgen(getter)]
    pub fn origin_x(&self) -> f64 {
        self.patch.origin_x
    }

    #[wasm_bindgen(getter)]
    pub fn origin_y(&self) -> f64 {
        self.patch.origin_y
    }

    #[wasm_bindgen(getter)]
    pub fn half_extent_m(&self) -> f64 {
        self.patch.half_extent_m
    }

    #[wasm_bindgen(getter)]
    pub fn step_m(&self) -> f64 {
        self.patch.step_m
    }

    pub fn positions(&self) -> Vec<f32> {
        self.patch.positions.clone()
    }

    pub fn normals(&self) -> Vec<f32> {
        self.patch.normals.clone()
    }

    pub fn relief(&self) -> Vec<f32> {
        self.patch.relief.clone()
    }
}

// ---------------------------------------------------------------------------
// Tier-1 compiled WASM modules (presets, terrain/roads, racing line, scoring)
// ---------------------------------------------------------------------------

fn to_js_json<T: serde::Serialize>(value: &T) -> Result<JsValue, JsError> {
    let ser = serde_wasm_bindgen::Serializer::json_compatible();
    value
        .serialize(&ser)
        .map_err(|e| JsError::new(&e.to_string()))
}

#[wasm_bindgen]
pub fn list_library_presets() -> Vec<JsValue> {
    presets::library::list_library_keys()
        .into_iter()
        .map(JsValue::from_str)
        .collect()
}

#[wasm_bindgen]
pub fn get_library_preset_name(key: &str) -> Option<String> {
    presets::library::get_library_name(key)
}

#[wasm_bindgen]
pub fn get_library_preset_json(key: &str) -> Option<String> {
    presets::library::get_library_json(key).map(|s| s.to_string())
}

#[wasm_bindgen]
pub fn canyon_axis_wasm(y: f64) -> f64 {
    terrain_gen::canyon_axis(y)
}

#[wasm_bindgen]
pub fn venue_terrain_wasm(scene: &str, size: f64) -> Result<JsValue, JsError> {
    let t = terrain_gen::generate_venue_terrain(scene, size);
    to_js_json(&t)
}

#[wasm_bindgen]
pub fn simplify_polyline_wasm(pts_flat: &[f64], epsilon: f64) -> Vec<f64> {
    let pts: Vec<[f64; 2]> = pts_flat.chunks_exact(2).map(|c| [c[0], c[1]]).collect();
    terrain_gen::simplify_polyline(&pts, epsilon)
        .into_iter()
        .flat_map(|p| p)
        .collect()
}

#[wasm_bindgen]
pub fn smooth_road_spline_wasm(pts_flat: &[f64], step_m: f64, alpha: f64) -> Vec<f64> {
    let pts: Vec<[f64; 2]> = pts_flat.chunks_exact(2).map(|c| [c[0], c[1]]).collect();
    terrain_gen::smooth_road_spline(&pts, step_m, alpha)
        .into_iter()
        .flat_map(|p| p)
        .collect()
}

#[wasm_bindgen]
pub fn grade_roads_wasm(
    source_heights: &[f64],
    protected_mask: &[u8],
    spec_json: &str,
) -> Result<Vec<f64>, JsError> {
    let input: terrain_gen::GradeInput = serde_json::from_str(spec_json)
        .map_err(|e| JsError::new(&format!("Invalid road-grade spec: {}", e)))?;
    Ok(terrain_gen::grade_roads_heights(
        source_heights,
        protected_mask,
        &input,
    ))
}

#[wasm_bindgen]
pub fn compute_racing_line_wasm(
    gates_json: &str,
    config_json: &str,
    samples_per_segment: usize,
    closed: bool,
    color_mode: &str,
) -> Result<JsValue, JsError> {
    let gates: Vec<racing_line::LineGate> = serde_json::from_str(gates_json)
        .map_err(|e| JsError::new(&format!("Invalid gates JSON: {}", e)))?;
    let cfg: Option<racing_line::LineDroneConfig> = if config_json.is_empty() || config_json == "null" {
        None
    } else {
        serde_json::from_str(config_json).ok()
    };
    match racing_line::compute_racing_line(&gates, cfg.as_ref(), samples_per_segment, closed, color_mode) {
        Some(out) => to_js_json(&out),
        None => Ok(JsValue::NULL),
    }
}

#[wasm_bindgen]
pub struct WasmRaceTracker {
    engine: race_scoring::RaceEngine,
}

#[wasm_bindgen]
impl WasmRaceTracker {
    #[wasm_bindgen(constructor)]
    pub fn new(gates_json: &str, best_lap_ms: Option<f64>, separate_start: bool) -> Result<WasmRaceTracker, JsError> {
        let gates: Vec<race_scoring::GateDef> = serde_json::from_str(gates_json)
            .map_err(|e| JsError::new(&format!("Invalid race gates: {}", e)))?;
        Ok(Self {
            engine: race_scoring::RaceEngine::new(gates, best_lap_ms, separate_start),
        })
    }

    pub fn set_gates(&mut self, gates_json: &str, separate_start: bool) -> Result<(), JsError> {
        let gates: Vec<race_scoring::GateDef> = serde_json::from_str(gates_json)
            .map_err(|e| JsError::new(&format!("Invalid race gates: {}", e)))?;
        self.engine.set_gates(gates, separate_start);
        Ok(())
    }

    pub fn reset(&mut self) {
        self.engine.reset();
    }

    pub fn break_segment(&mut self) {
        self.engine.break_segment();
    }

    pub fn mark_practice(&mut self, reason: &str) {
        self.engine.mark_practice(reason.to_string());
    }

    pub fn set_best_lap_ms(&mut self, ms: Option<f64>) {
        self.engine.set_best_lap_ms(ms);
    }

    pub fn dnf(&mut self) -> String {
        self.engine.dnf().to_string()
    }

    pub fn advance_to_finish(&mut self) -> usize {
        self.engine.advance_to_finish()
    }

    pub fn update(&mut self, x: f64, y: f64, z: f64, now_ms: f64, plus_5s: bool) -> Result<JsValue, JsError> {
        let ev = self.engine.update([x, y, z], now_ms, plus_5s);
        to_js_json(&ev)
    }

    pub fn state(&self) -> Result<JsValue, JsError> {
        to_js_json(&self.engine.state())
    }
}

#[wasm_bindgen]
pub struct WasmFreestyleScorer {
    engine: freestyle_scoring::FreestyleEngine,
}

#[wasm_bindgen]
impl WasmFreestyleScorer {
    #[wasm_bindgen(constructor)]
    pub fn new() -> Self {
        Self {
            engine: freestyle_scoring::FreestyleEngine::new(),
        }
    }

    #[allow(clippy::too_many_arguments)]
    pub fn update(
        &mut self,
        pos_z: f64,
        vel_x: f64,
        vel_y: f64,
        vel_z: f64,
        gyro_x: f64,
        gyro_y: f64,
        gyro_z: f64,
        has_quat: bool,
        qx: f64,
        qy: f64,
        qz: f64,
        qw: f64,
        agl: f64,
        obstacle_dist: f64,
        crashed: bool,
        armed: bool,
        on_ground: bool,
        dt: f64,
        now_ms: f64,
    ) -> Result<JsValue, JsError> {
        let evs = self.engine.update(
            pos_z, vel_x, vel_y, vel_z, gyro_x, gyro_y, gyro_z,
            has_quat, qx, qy, qz, qw, agl, obstacle_dist,
            crashed, armed, on_ground, dt, now_ms,
        );
        to_js_json(&evs)
    }

    pub fn reset(&mut self) {
        self.engine.reset();
    }

    pub fn get_state(&self, now_ms: f64) -> Result<JsValue, JsError> {
        to_js_json(&self.engine.state(now_ms))
    }

    pub fn get_run_summary(&self) -> Result<JsValue, JsError> {
        to_js_json(&self.engine.summary())
    }

    pub fn get_score(&self) -> f64 {
        self.engine.score
    }

    pub fn get_combo(&self) -> u32 {
        self.engine.combo
    }

    pub fn get_multiplier(&self) -> u32 {
        self.engine.multiplier()
    }

    pub fn get_proximity_progress(&self) -> f64 {
        self.engine.proximity_progress()
    }
}

#[wasm_bindgen]
pub fn compute_body_up_z_wasm(qx: f64, qy: f64, qz: f64, qw: f64) -> f64 {
    freestyle_scoring::compute_body_up_z(qx, qy, qz, qw)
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
