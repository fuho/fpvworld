//! 4-wheel raycast suspension & drivetrain physics for the 3-truck FPV Overland Fleet:
//!   - `ford_f350_70s`      — 1978 Ford F-350 Highboy (5" lift, 37" mud-terrain balloon tires, 460 V8, C6 3-spd, NP205 4-LO)
//!   - `nissan_hardbody_88` — 1988 Nissan D21 Hardbody 4x4 (30" AT tires, 2.4L I4, 4-spd auto, TX10A 4-LO)
//!   - `gmc_sierra_gmt800`  — 2003 GMT800 GMC Sierra 1500 Z71 (32" Z71 AT tires, 5.3L Vortec V8, 4L60E, NP246 2.72 4-LO)
//!
//! Geometry of each preset matches its Blender-authored GLB in `frontend/public/models/` 1:1.

use glam::{DMat3, DQuat, DVec3};
use serde::{Deserialize, Serialize};

use crate::drone::DroneState;
use crate::micro_terrain::micro_height_full;
use crate::world::{
    surface_name, World, SURFACE_ASPHALT, SURFACE_GRASS, SURFACE_GRAVEL, SURFACE_MUD, SURFACE_SAND,
};

pub const GRAVITY_M_S2: f64 = 9.81;
const DRIVELINE_EFFICIENCY: f64 = 0.84;
const SUBMERGE_STALL_S: f64 = 2.2;

#[derive(Debug, Clone)]
pub struct TruckSpec {
    pub id: &'static str,
    pub model_name: &'static str,
    pub mass_kg: f64,
    /// Longitudinal CG shift forward of wheelbase midpoint (+Y forward, creates real front-heavy nose bias).
    pub cg_y_local: f64,
    pub cg_height_local: f64,
    pub wheel_radius_m: f64,
    pub axle_y_m: f64,
    pub track_x_m: f64,
    pub susp_rest_length_m: f64,
    pub susp_max_compression_m: f64,
    pub susp_spring_k: f64,
    /// Asymmetric shock damping: heavy rebound damping prevents floaty pogo-stick jump launches.
    pub susp_bump_c: f64,
    pub susp_rebound_c: f64,
    pub anti_roll_k: f64,
    pub idle_rpm: f64,
    pub redline_rpm: f64,
    pub converter_stall_rpm: f64,
    pub crank_duration_s: f64,
    pub max_torque_nm: f64,
    pub peak_torque_lo_rpm: f64,
    pub peak_torque_hi_rpm: f64,
    pub gear_ratios: &'static [f64],
    pub reverse_ratio: f64,
    pub axle_ratio: f64,
    /// 2-speed transfer case 4-LO reduction ratio (NP205 / TX10A / NP246).
    pub low_range_ratio: f64,
    /// Tire compound grip coefficients (asphalt, gravel, grass/dirt, beach sand, mud) & lateral stiffness.
    pub tire_mu_road: f64,
    pub tire_mu_gravel: f64,
    pub tire_mu_offroad: f64,
    pub tire_mu_sand: f64,
    pub tire_mu_mud: f64,
    pub tire_mu_wet: f64,
    pub tire_lat_stiffness: f64,
    /// Realistic steering rack slew rate (rad/s) at Max Realism (`arcade = 0.0`).
    pub steer_slew_real: f64,
    pub aero_drag_k: f64,
    pub max_speed_m_s: f64,
    pub max_brake_force_n: f64,
    pub intake_height_m: f64,
    pub body_half_w: f64,
    pub body_half_l: f64,
    pub roof_z_cg: f64,
    pub tailgate_pad_root: DVec3,
    pub bed_stow_root: DVec3,
    pub antenna_mast_root: DVec3,
}

impl TruckSpec {
    pub fn by_id(id: &str) -> &'static Self {
        match id {
            "ford_f350_70s" => &SPEC_FORD_F350_70S,
            "nissan_hardbody_88" => &SPEC_NISSAN_HARDBODY_88,
            "gmc_sierra_gmt800" => &SPEC_GMC_SIERRA_GMT800,
            _ => &SPEC_GMC_SIERRA_GMT800,
        }
    }

    #[inline]
    fn wheel_hardpoints_cg(&self) -> [DVec3; 4] {
        // Account for forward CG bias so front & rear leaf/coil springs settle level at static curb height!
        let front_share = (self.axle_y_m + self.cg_y_local) / (2.0 * self.axle_y_m);
        let rear_share = 1.0 - front_share;
        let front_sag = (self.mass_kg * GRAVITY_M_S2 * front_share * 0.5) / self.susp_spring_k;
        let rear_sag = (self.mass_kg * GRAVITY_M_S2 * rear_share * 0.5) / self.susp_spring_k;
        let front_hz = self.wheel_radius_m + (self.susp_rest_length_m - front_sag) - self.cg_height_local;
        let rear_hz = self.wheel_radius_m + (self.susp_rest_length_m - rear_sag) - self.cg_height_local;
        let fy = self.axle_y_m - self.cg_y_local;
        let ry = -self.axle_y_m - self.cg_y_local;
        [
            DVec3::new(-self.track_x_m, fy, front_hz),
            DVec3::new(self.track_x_m, fy, front_hz),
            DVec3::new(-self.track_x_m, ry, rear_hz),
            DVec3::new(self.track_x_m, ry, rear_hz),
        ]
    }
}

pub static SPEC_FORD_F350_70S: TruckSpec = TruckSpec {
    id: "ford_f350_70s",
    model_name: "1978 Ford F-350 460 V8 (5\" Lift)",
    mass_kg: 2950.0,
    cg_y_local: 0.18, // Heavy cast-iron 460 big-block over front Dana 60 axle (~56% front bias)
    cg_height_local: 1.04,
    wheel_radius_m: 0.49, // 37" balloon mud-terrain tires
    axle_y_m: 1.62,
    track_x_m: 0.92,
    susp_rest_length_m: 0.42, // Heavy leaf springs — realistic travel, no trophy-truck launch
    susp_max_compression_m: 0.28,
    susp_spring_k: 76_000.0,
    susp_bump_c: 8_200.0,
    susp_rebound_c: 16_800.0,
    anti_roll_k: 14_500.0,
    idle_rpm: 660.0,
    redline_rpm: 4600.0,
    converter_stall_rpm: 1950.0,
    crank_duration_s: 1.18,
    max_torque_nm: 560.0,
    peak_torque_lo_rpm: 1450.0,
    peak_torque_hi_rpm: 3000.0,
    gear_ratios: &[2.46, 1.46, 1.00], // Classic Ford C6 3-speed heavy-duty automatic
    reverse_ratio: 2.18,
    axle_ratio: 4.10,
    low_range_ratio: 1.96, // NP205 cast-iron gear-driven transfer case
    tire_mu_road: 0.94,    // Soft 37" balloon mud lugs squirm on pavement...
    tire_mu_gravel: 0.86,
    tire_mu_offroad: 1.18, // ...claw into dirt & hills...
    tire_mu_sand: 0.78,    // ...wide balloon footprint floats on beach sand...
    tire_mu_mud: 0.68,     // ...and deep mud lugs out-pull A/T tires in thick mud!
    tire_mu_wet: 0.82,
    tire_lat_stiffness: 5.2,
    steer_slew_real: 1.85, // Heavy lifted solid-axle steering box
    aero_drag_k: 1.28,
    max_speed_m_s: 28.5,
    max_brake_force_n: 26_000.0,
    intake_height_m: 1.52,
    body_half_w: 0.88,
    body_half_l: 2.38,
    roof_z_cg: 0.98,
    tailgate_pad_root: DVec3::new(0.0, -2.78, 1.04),
    bed_stow_root: DVec3::new(0.0, -1.94, 1.09),
    antenna_mast_root: DVec3::new(0.58, -0.32, 3.03),
};

pub static SPEC_NISSAN_HARDBODY_88: TruckSpec = TruckSpec {
    id: "nissan_hardbody_88",
    model_name: "1988 Nissan Hardbody 2.4L I4",
    mass_kg: 1560.0,
    cg_y_local: 0.14,
    cg_height_local: 0.68,
    wheel_radius_m: 0.37, // 30" nimble AT tires
    axle_y_m: 1.34,
    track_x_m: 0.78,
    susp_rest_length_m: 0.34,
    susp_max_compression_m: 0.22,
    susp_spring_k: 43_000.0,
    susp_bump_c: 4_800.0,
    susp_rebound_c: 9_800.0,
    anti_roll_k: 8_800.0,
    idle_rpm: 780.0,
    redline_rpm: 5600.0,
    converter_stall_rpm: 2350.0,
    crank_duration_s: 0.88,
    max_torque_nm: 235.0,
    peak_torque_lo_rpm: 2400.0,
    peak_torque_hi_rpm: 4400.0,
    gear_ratios: &[2.78, 1.54, 1.00, 0.69],
    reverse_ratio: 2.27,
    axle_ratio: 4.37,
    low_range_ratio: 2.02, // Nissan TX10A transfer case
    tire_mu_road: 1.04,
    tire_mu_gravel: 0.80,  // Playful tail-out gravel drift!
    tire_mu_offroad: 0.98,
    tire_mu_sand: 0.64,
    tire_mu_mud: 0.46,
    tire_mu_wet: 0.72,
    tire_lat_stiffness: 6.8,
    steer_slew_real: 2.45,
    aero_drag_k: 0.82,
    max_speed_m_s: 30.0,
    max_brake_force_n: 16_000.0,
    intake_height_m: 1.04,
    body_half_w: 0.76,
    body_half_l: 2.04,
    roof_z_cg: 0.88,
    tailgate_pad_root: DVec3::new(0.0, -2.38, 0.74),
    bed_stow_root: DVec3::new(0.0, -1.62, 0.79),
    antenna_mast_root: DVec3::new(0.50, -0.24, 2.57),
};

pub static SPEC_GMC_SIERRA_GMT800: TruckSpec = TruckSpec {
    id: "gmc_sierra_gmt800",
    model_name: "2003 GMC Sierra 1500 5.3L V8",
    mass_kg: 2340.0,
    cg_y_local: 0.16,
    cg_height_local: 0.76,
    wheel_radius_m: 0.41, // 32" Z71 AT tires
    axle_y_m: 1.54,
    track_x_m: 0.86,
    susp_rest_length_m: 0.38,
    susp_max_compression_m: 0.25,
    susp_spring_k: 60_000.0,
    susp_bump_c: 6_600.0,
    susp_rebound_c: 13_400.0,
    anti_roll_k: 12_200.0,
    idle_rpm: 620.0,
    redline_rpm: 5400.0,
    converter_stall_rpm: 2100.0,
    crank_duration_s: 0.96,
    max_torque_nm: 455.0,
    peak_torque_lo_rpm: 2200.0,
    peak_torque_hi_rpm: 4200.0,
    gear_ratios: &[3.06, 1.63, 1.00, 0.70], // GM 4L60E 4-speed auto
    reverse_ratio: 2.29,
    axle_ratio: 3.73,
    low_range_ratio: 2.72, // GM NP246 AutoTrac deep crawl 4-LO!
    tire_mu_road: 1.12,
    tire_mu_gravel: 0.84,
    tire_mu_offroad: 1.06,
    tire_mu_sand: 0.68,
    tire_mu_mud: 0.52,
    tire_mu_wet: 0.78,
    tire_lat_stiffness: 7.4,
    steer_slew_real: 2.25,
    aero_drag_k: 1.02,
    max_speed_m_s: 31.5,
    max_brake_force_n: 21_500.0,
    intake_height_m: 1.16,
    body_half_w: 0.84,
    body_half_l: 2.28,
    roof_z_cg: 0.92,
    tailgate_pad_root: DVec3::new(0.0, -2.64, 0.82),
    bed_stow_root: DVec3::new(0.0, -1.84, 0.87),
    antenna_mast_root: DVec3::new(0.56, -0.26, 2.73),
};

const MAX_REVERSE_SPEED_M_S: f64 = 10.5;
const MAX_STEER_LOW_RAD: f64 = 0.56;
const MAX_STEER_HIGH_RAD: f64 = 0.20;
const STEER_SLEW_RAD_S: f64 = 3.4;

#[derive(Debug, Clone, Copy, Default, Serialize, Deserialize)]
pub struct TruckInput {
    pub throttle: f64,
    pub brake: f64,
    pub steer: f64,
    pub handbrake: bool,
}

#[derive(Debug, Clone, Copy, Serialize, Deserialize)]
pub struct WheelTelemetry {
    pub local_hub_z: f64,
    pub steer_rad: f64,
    pub spin_rad: f64,
    pub compression: f64,
    pub slip: f64,
    pub grounded: bool,
}

impl Default for WheelTelemetry {
    fn default() -> Self {
        Self {
            local_hub_z: 0.41,
            steer_rad: 0.0,
            spin_rad: 0.0,
            compression: 0.35,
            slip: 0.0,
            grounded: true,
        }
    }
}

#[derive(Debug, Clone, Copy, Serialize, Deserialize)]
pub struct LaunchPose {
    pub x: f64,
    pub y: f64,
    pub z: f64,
    pub yaw_rad: f64,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct TruckStateRepr {
    pub preset_id: String,
    pub model_name: String,
    pub position: [f64; 3],
    pub cg_position: [f64; 3],
    pub orientation: [f64; 4],
    pub velocity: [f64; 3],
    pub acceleration: [f64; 3],
    pub forward_speed_m_s: f64,
    pub speed_m_s: f64,
    pub yaw_rad: f64,
    pub steer_rad: f64,
    pub tailgate_open: f64,
    pub parked: bool,
    pub engine_running: bool,
    pub engine_cranking: bool,
    pub park_brake: bool,
    pub low_range: bool,
    pub low_range_locked: bool,
    pub wheel_slip: f64,
    pub surface: String,
    pub surface_code: u8,
    pub arcade_factor: f64,
    pub engine_rpm: f64,
    pub engine_load: f64,
    pub gear: String,
    pub last_impact_m_s: f64,
    pub in_water: bool,
    /// Seconds the engine intake has been continuously submerged underwater.
    pub submerged_s: f64,
    /// True once full submersion has hydro-locked/stalled the engine (triggers recovery home).
    pub engine_flooded: bool,
    pub grounded_wheels: u8,
    pub brake_lights: bool,
    pub reverse_lights: bool,
    pub wheels: [WheelTelemetry; 4],
    pub tailgate_pose: LaunchPose,
    pub bed_stow_pos: [f64; 3],
    pub antenna_pos: [f64; 3],
}

#[derive(Debug, Clone)]
pub struct PickupTruck {
    pub spec: &'static TruckSpec,
    pub cg_pos: DVec3,
    pub orientation: DQuat,
    pub velocity: DVec3,
    pub acceleration: DVec3,
    pub angular_velocity: DVec3,
    inv_inertia_body: DVec3,
    prev_compression: [f64; 4],
    prev_lat_force: [f64; 4],
    pub wheels: [WheelTelemetry; 4],
    pub steer_rad: f64,
    smoothed_throttle: f64,
    smoothed_brake: f64,
    pub tailgate_open: f64,
    pub parked: bool,
    pub engine_running: bool,
    pub crank_remaining_s: f64,
    park_hold_blend: f64,
    creep_ramp_s: f64,
    pub low_range: bool,
    pub low_range_locked: bool,
    low_range_hold_s: f64,
    pub wheel_slip: f64,
    pub dominant_surface: u8,
    /// Single Realism (0.0) <-> Full Arcade (1.0) physics slider (default 0.0 = Max Realism).
    pub arcade_factor: f64,
    pub gear_index: i8,
    shift_cooldown_s: f64,
    pub engine_rpm: f64,
    pub engine_load: f64,
    pub last_impact_m_s: f64,
    pub input: TruckInput,
    pub in_water: bool,
    pub submerged_s: f64,
    pub engine_flooded: bool,
    pub brake_lights: bool,
    pub reverse_lights: bool,
}

impl PickupTruck {
    pub fn spawn(world: &World, x: f64, y: f64, yaw_rad: f64) -> Self {
        Self::spawn_preset(world, "gmc_sierra_gmt800", x, y, yaw_rad)
    }

    pub fn spawn_preset(world: &World, preset_id: &str, x: f64, y: f64, yaw_rad: f64) -> Self {
        let spec = TruckSpec::by_id(preset_id);
        let ground_z = Self::sample_surface_z(world, x, y, 500.0, false);
        let orientation = DQuat::from_rotation_z(-yaw_rad);
        // Realistic heavy steel ladder-frame rotational inertia (slightly higher pitch/yaw inertia for heft).
        let len = spec.body_half_l * 2.15;
        let wid = spec.body_half_w * 2.15;
        let hgt = 1.60;
        let ixx = spec.mass_kg * (len * len + hgt * hgt) / 11.2;
        let iyy = spec.mass_kg * (wid * wid + hgt * hgt) / 11.5;
        let izz = spec.mass_kg * (wid * wid + len * len) / 11.2;

        let mut wheels = [WheelTelemetry::default(); 4];
        for w in &mut wheels {
            w.local_hub_z = spec.wheel_radius_m;
        }

        let cg_offset_world = orientation * DVec3::new(0.0, spec.cg_y_local, spec.cg_height_local);
        let mut truck = Self {
            spec,
            cg_pos: DVec3::new(x, y, ground_z + 0.03) + cg_offset_world,
            orientation,
            velocity: DVec3::ZERO,
            acceleration: DVec3::ZERO,
            angular_velocity: DVec3::ZERO,
            inv_inertia_body: DVec3::new(1.0 / ixx, 1.0 / iyy, 1.0 / izz),
            prev_compression: [0.10; 4],
            prev_lat_force: [0.0; 4],
            wheels,
            steer_rad: 0.0,
            smoothed_throttle: 0.0,
            smoothed_brake: 0.0,
            tailgate_open: 1.0,
            parked: true,
            engine_running: false,
            crank_remaining_s: 0.0,
            park_hold_blend: 1.0,
            creep_ramp_s: 0.0,
            low_range: false,
            low_range_locked: false,
            low_range_hold_s: 0.0,
            wheel_slip: 0.0,
            dominant_surface: SURFACE_GRASS,
            arcade_factor: 0.0,
            gear_index: 0,
            shift_cooldown_s: 0.0,
            engine_rpm: 0.0,
            engine_load: 0.0,
            last_impact_m_s: 0.0,
            input: TruckInput::default(),
            in_water: false,
            submerged_s: 0.0,
            engine_flooded: false,
            brake_lights: false,
            reverse_lights: false,
        };
        for _ in 0..55 {
            truck.step_substep(world, 1.0 / 120.0);
        }
        truck.velocity = DVec3::ZERO;
        truck.acceleration = DVec3::ZERO;
        truck.angular_velocity = DVec3::ZERO;
        truck.last_impact_m_s = 0.0;
        truck.submerged_s = 0.0;
        truck.engine_flooded = false;
        truck.wheel_slip = 0.0;
        truck
    }

    pub fn set_input(&mut self, input: TruckInput) {
        self.input = TruckInput {
            throttle: input.throttle.clamp(-1.0, 1.0),
            brake: input.brake.clamp(0.0, 1.0),
            steer: input.steer.clamp(-1.0, 1.0),
            handbrake: input.handbrake,
        };
    }

    pub fn set_low_range_locked(&mut self, locked: bool) {
        self.low_range_locked = locked;
        self.low_range = locked;
        self.low_range_hold_s = if locked { 1.5 } else { 0.0 };
    }

    pub fn set_arcade_factor(&mut self, arcade: f64) {
        self.arcade_factor = if arcade.is_finite() {
            arcade.clamp(0.0, 1.0)
        } else {
            0.0
        };
    }

    /// Surface physical parameters `(mu_peak, slide_ratio, lat_scale, roll_drag, sink_m)`
    /// for a given `(TruckSpec, surface_code, in_water, arcade_factor)`.
    #[inline]
    fn surface_physics(&self, surf: u8, in_water: bool) -> (f64, f64, f64, f64, f64) {
        let s = self.spec;
        let a = self.arcade_factor;
        // (mu_peak, slide_ratio, lat_scale, roll_drag, sink_m)
        let (mut mu, slide_r, lat_sc, mut roll, mut sink) = match surf {
            SURFACE_ASPHALT => (s.tire_mu_road, 0.88, 1.05, 0.014, 0.0),
            SURFACE_GRAVEL => (s.tire_mu_gravel, 0.78, 0.74, 0.032, 0.012),
            SURFACE_SAND => {
                // Wide 37" balloon mud tires sink noticeably less in soft beach sand!
                let balloon_float = if s.wheel_radius_m >= 0.47 { 0.72 } else { 1.0 };
                (s.tire_mu_sand, 0.76, 0.62, 0.095 * balloon_float, 0.075 * balloon_float)
            }
            SURFACE_MUD => {
                let mud_lug = if s.wheel_radius_m >= 0.47 { 0.76 } else { 1.0 };
                (s.tire_mu_mud, 0.72, 0.52, 0.135 * mud_lug, 0.105 * mud_lug)
            }
            _ => (s.tire_mu_offroad, 0.82, 0.86, 0.036, 0.018),
        };
        if in_water {
            mu = mu.min(s.tire_mu_wet);
            roll += 0.04;
        }
        // Arcade slider (0 = Max Realism -> 1 = Full Arcade) softens bogging & boosts forgiving grip.
        mu *= 1.0 + 0.34 * a;
        roll *= 1.0 - 0.58 * a;
        sink *= 1.0 - 0.75 * a;
        let eff_lat = lat_sc + (1.15 - lat_sc) * 0.65 * a;
        let eff_slide = slide_r + (0.95 - slide_r) * 0.60 * a;
        (mu, eff_slide, eff_lat, roll, sink)
    }

    pub fn set_engine_running(&mut self, running: bool) {
        if running && self.engine_flooded {
            self.engine_running = false;
            self.crank_remaining_s = 0.0;
            return;
        }
        if running {
            if !self.engine_running && self.crank_remaining_s <= 0.0 {
                // Realistic starter cranking phase: truck stays in Park and undrivable until it catches!
                self.crank_remaining_s = self.spec.crank_duration_s;
                self.gear_index = 0;
                self.engine_load = 0.0;
            }
        } else {
            self.crank_remaining_s = 0.0;
            self.engine_running = false;
            self.gear_index = 0;
            self.engine_load = 0.0;
            self.creep_ramp_s = 0.0;
        }
    }

    pub fn set_engine_running_immediate(&mut self, running: bool) {
        self.crank_remaining_s = 0.0;
        if running && !self.engine_flooded {
            self.engine_running = true;
            if self.engine_rpm < self.spec.idle_rpm {
                self.engine_rpm = self.spec.idle_rpm;
            }
            if self.gear_index == 0 {
                self.gear_index = 1;
            }
            self.park_hold_blend = if self.parked { 1.0 } else { 0.0 };
        } else {
            self.engine_running = false;
            self.gear_index = 0;
            self.engine_load = 0.0;
        }
    }

    pub fn set_parked(&mut self, parked: bool) {
        self.parked = parked;
        if parked {
            self.crank_remaining_s = 0.0;
            self.engine_running = false;
            self.gear_index = 0;
            self.creep_ramp_s = 0.0;
            self.input = TruckInput {
                throttle: 0.0,
                brake: 1.0,
                steer: 0.0,
                handbrake: true,
            };
        }
    }

    #[inline]
    pub fn park_brake_active(&self) -> bool {
        self.parked
            || !self.engine_running
            || self.crank_remaining_s > 0.0
            || self.engine_flooded
            || self.input.handbrake
    }

    #[inline]
    pub fn root_position(&self) -> DVec3 {
        self.cg_pos - self.orientation * DVec3::new(0.0, self.spec.cg_y_local, self.spec.cg_height_local)
    }

    #[inline]
    pub fn yaw_rad(&self) -> f64 {
        let fwd = self.orientation * DVec3::Y;
        fwd.x.atan2(fwd.y)
    }

    pub fn tailgate_launch_pose(&self) -> LaunchPose {
        let p = self.root_position() + self.orientation * self.spec.tailgate_pad_root;
        let rear_yaw = (self.yaw_rad() + std::f64::consts::PI).rem_euclid(std::f64::consts::TAU);
        LaunchPose {
            x: p.x,
            y: p.y,
            z: p.z,
            yaw_rad: rear_yaw,
        }
    }

    pub fn bed_stow_position(&self) -> DVec3 {
        self.root_position() + self.orientation * self.spec.bed_stow_root
    }

    pub fn antenna_position(&self) -> DVec3 {
        self.root_position() + self.orientation * self.spec.antenna_mast_root
    }

    fn gear_label(&self) -> String {
        if self.park_brake_active() || self.gear_index == 0 {
            "P".to_string()
        } else if self.gear_index < 0 {
            if self.low_range { "RL".to_string() } else { "R".to_string() }
        } else {
            let prefix = if self.low_range { "L" } else { "D" };
            format!("{}{}", prefix, self.gear_index.clamp(1, self.spec.gear_ratios.len() as i8))
        }
    }

    fn engine_torque_nm(&self, rpm: f64) -> f64 {
        let s = self.spec;
        let r = rpm.clamp(s.idle_rpm, s.redline_rpm);
        if r < s.peak_torque_lo_rpm {
            let t = (r - s.idle_rpm) / (s.peak_torque_lo_rpm - s.idle_rpm).max(1.0);
            s.max_torque_nm * (0.68 + 0.32 * t)
        } else if r <= s.peak_torque_hi_rpm {
            s.max_torque_nm
        } else {
            let t = (r - s.peak_torque_hi_rpm) / (s.redline_rpm - s.peak_torque_hi_rpm).max(1.0);
            s.max_torque_nm * (1.0 - 0.28 * t)
        }
    }

    fn sample_surface_z(
        world: &World,
        x: f64,
        y: f64,
        ref_z: f64,
        check_bridge_ceiling: bool,
    ) -> f64 {
        let probe = DVec3::new(x, y, ref_z);
        if let Some(floor_z) = world.colliders.bore_floor(probe) {
            return floor_z;
        }
        let mut h = micro_height_full(&world.terrain, x, y);
        let max_z = if check_bridge_ceiling {
            ref_z + 0.45
        } else {
            h + 2.0
        };
        let min_z = h - 0.5;
        if let Some(deck_z) = world.colliders.support_top_at(x, y, min_z, max_z) {
            if deck_z > h {
                h = deck_z;
            }
        }
        h
    }

    pub fn step(&mut self, world: &World, dt: f64) {
        if dt <= 0.0 || !dt.is_finite() {
            return;
        }
        let clamped_dt = dt.min(0.05);
        self.last_impact_m_s = 0.0;
        let v_before = self.velocity;

        let substeps = ((clamped_dt / (1.0 / 120.0)).ceil() as usize).clamp(1, 8);
        let sub_dt = clamped_dt / substeps as f64;
        for _ in 0..substeps {
            self.step_substep(world, sub_dt);
        }

        let raw_acc = (self.velocity - v_before) / clamped_dt;
        let acc_alpha = (clamped_dt * 10.0).min(1.0);
        self.acceleration = self.acceleration.lerp(raw_acc.clamp_length_max(35.0), acc_alpha);

        let target_tg = if self.parked { 1.0 } else { 0.0 };
        let rate = 2.6 * clamped_dt;
        if self.tailgate_open < target_tg {
            self.tailgate_open = (self.tailgate_open + rate).min(target_tg);
        } else if self.tailgate_open > target_tg {
            self.tailgate_open = (self.tailgate_open - rate).max(target_tg);
        }
    }

    fn step_substep(&mut self, world: &World, dt: f64) {
        let s = self.spec;
        let right = self.orientation * DVec3::X;
        let forward = self.orientation * DVec3::Y;
        let up = self.orientation * DVec3::Z;

        // Check full submersion over engine intake (stalls engine after SUBMERGE_STALL_S seconds).
        let root_z = self.root_position().z;
        let water_z = world.terrain.splash_level_at(self.cg_pos.x, self.cg_pos.y);
        let intake_depth = water_z - (root_z + s.intake_height_m);
        if intake_depth > 0.0 {
            self.submerged_s += dt;
            if self.submerged_s >= SUBMERGE_STALL_S && !self.engine_flooded {
                self.engine_flooded = true;
                self.engine_running = false;
                self.crank_remaining_s = 0.0;
                self.gear_index = 0;
            }
        } else {
            self.submerged_s = (self.submerged_s - dt * 2.0).max(0.0);
        }

        // Advance starter cranking timer before allowing engine to catch & release park brake!
        if self.crank_remaining_s > 0.0 {
            self.crank_remaining_s = (self.crank_remaining_s - dt).max(0.0);
            if self.crank_remaining_s <= 0.0 && !self.engine_flooded && !self.parked {
                self.engine_running = true;
                self.gear_index = 1;
                self.engine_rpm = s.idle_rpm * 1.55;
                self.creep_ramp_s = 0.0;
            }
        }

        let fwd_speed = self.velocity.dot(forward);
        let abs_speed = self.velocity.length();
        let park_brake = self.park_brake_active();
        let target_hold = if park_brake { 1.0 } else { 0.0 };
        let hold_step = dt / 0.16;
        if self.park_hold_blend < target_hold {
            self.park_hold_blend = (self.park_hold_blend + hold_step).min(target_hold);
        } else if self.park_hold_blend > target_hold {
            self.park_hold_blend = (self.park_hold_blend - hold_step).max(target_hold);
        }
        if self.engine_running && !park_brake {
            self.creep_ramp_s = (self.creep_ramp_s + dt).min(0.45);
        } else {
            self.creep_ramp_s = 0.0;
        }
        let uphill_sin = forward.z; // sin(pitch): +0.25 ≈ 14.5 deg uphill, +0.50 = 30 deg uphill

        let a = self.arcade_factor;
        let speed_t = (abs_speed / s.max_speed_m_s).clamp(0.0, 1.0);
        let max_steer = MAX_STEER_LOW_RAD + (MAX_STEER_HIGH_RAD - MAX_STEER_LOW_RAD) * speed_t;
        let target_steer = if self.parked {
            0.0
        } else {
            self.input.steer * max_steer
        };
        // Heavy realistic steering rack slew at arcade=0; snappy steering at arcade=1
        let steer_slew = s.steer_slew_real + (STEER_SLEW_RAD_S + 0.6 - s.steer_slew_real) * a;
        let max_delta = steer_slew * dt;
        self.steer_rad += (target_steer - self.steer_rad).clamp(-max_delta, max_delta);

        // Realistic throttle intake/flywheel lag & hydraulic brake pressure build (snappier at high arcade)
        let thr_rate = 5.2 + 18.0 * a;
        let brk_rate = 8.0 + 18.0 * a;
        self.smoothed_throttle += (self.input.throttle - self.smoothed_throttle) * (dt * thr_rate).min(1.0);
        self.smoothed_brake += (self.input.brake - self.smoothed_brake) * (dt * brk_rate).min(1.0);

        let mut drive_cmd = 0.0;
        let mut brake_cmd = 0.0;
        self.brake_lights = false;
        self.reverse_lights = false;

        if park_brake {
            brake_cmd = 1.0;
            self.gear_index = 0;
            let target_rpm = if self.crank_remaining_s > 0.0 {
                205.0
            } else if self.engine_running {
                s.idle_rpm
            } else {
                0.0
            };
            self.engine_rpm += (target_rpm - self.engine_rpm) * (dt * 7.5).min(1.0);
            self.engine_load += (0.0 - self.engine_load) * (dt * 8.0).min(1.0);
        } else {
            let thr = self.smoothed_throttle;
            let brk = self.smoothed_brake;
            if thr > 0.02 {
                if fwd_speed < -0.5 {
                    brake_cmd = thr;
                    self.brake_lights = true;
                } else {
                    drive_cmd = thr;
                    if self.gear_index <= 0 {
                        self.gear_index = 1;
                    }
                }
            } else if thr < -0.02 {
                if fwd_speed > 0.5 {
                    brake_cmd = -thr;
                    self.brake_lights = true;
                } else {
                    drive_cmd = thr;
                    self.gear_index = -1;
                    self.reverse_lights = true;
                }
            }
            if brk > 0.02 {
                if fwd_speed > 0.45 {
                    brake_cmd = brake_cmd.max(brk);
                    self.brake_lights = true;
                } else {
                    drive_cmd = -brk * 0.85;
                    self.gear_index = -1;
                    self.reverse_lights = true;
                }
            }
            if drive_cmd >= 0.0 && fwd_speed > 0.2 && self.gear_index <= 0 {
                self.gear_index = 1;
            }
            if self.gear_index == 0 {
                self.gear_index = 1;
            }

            // --- Auto-4LO transfer case engagement on steep climbs (or manual lock via G) ---
            self.low_range_hold_s = (self.low_range_hold_s - dt).max(0.0);
            if self.low_range_locked {
                self.low_range = true;
            } else {
                let steep_climb = (drive_cmd > 0.35 && uphill_sin > 0.21 && fwd_speed < 6.5)
                    || (drive_cmd > 0.72 && uphill_sin > 0.13 && fwd_speed < 2.4)
                    || (drive_cmd < -0.35 && uphill_sin < -0.21 && fwd_speed > -5.5);
                if steep_climb && !self.low_range {
                    self.low_range = true;
                    self.low_range_hold_s = 1.8;
                    if self.gear_index > 1 {
                        self.gear_index = 1;
                    }
                } else if self.low_range && self.low_range_hold_s <= 0.0 {
                    let gentle_grade = uphill_sin.abs() < 0.12;
                    let fast_enough = fwd_speed.abs() > 5.8 || (gentle_grade && drive_cmd.abs() < 0.25);
                    if gentle_grade && fast_enough {
                        self.low_range = false;
                    }
                }
            }

            let num_gears = s.gear_ratios.len() as i8;
            self.shift_cooldown_s = (self.shift_cooldown_s - dt).max(0.0);
            let tc_ratio = if self.low_range { s.low_range_ratio } else { 1.0 };
            let active_ratio = if self.gear_index < 0 {
                s.reverse_ratio
            } else {
                s.gear_ratios[(self.gear_index.clamp(1, num_gears) - 1) as usize]
            };

            // Wheel spin feeds back into engine RPM so spinning tires genuinely rev the motor!
            let effective_wheel_speed = fwd_speed.abs() + self.wheel_slip * 6.5;
            let wheel_rpm = (effective_wheel_speed / (std::f64::consts::TAU * s.wheel_radius_m)) * 60.0;
            let direct_rpm = wheel_rpm * active_ratio * tc_ratio * s.axle_ratio;

            // Realistic hydraulic torque-converter slip: climbs smoothly to converter stall RPM under heavy throttle
            let converter_rpm = s.idle_rpm
                + drive_cmd.abs() * (s.converter_stall_rpm - s.idle_rpm)
                + self.wheel_slip * 900.0;
            let target_rpm = direct_rpm.max(converter_rpm).clamp(s.idle_rpm, s.redline_rpm);
            self.engine_rpm += (target_rpm - self.engine_rpm) * (dt * 11.0).min(1.0);

            if self.gear_index >= 1 && self.shift_cooldown_s <= 0.0 {
                let upshift_rpm = s.idle_rpm + (s.redline_rpm - s.idle_rpm) * (0.58 + drive_cmd.abs() * 0.28);
                let downshift_rpm = s.idle_rpm + (s.redline_rpm - s.idle_rpm) * (0.28 + drive_cmd.abs() * 0.16);
                let min_upshift_v = if self.low_range { 2.0 } else { 3.5 };
                if self.gear_index < num_gears
                    && self.engine_rpm > upshift_rpm
                    && fwd_speed > min_upshift_v
                    && self.wheel_slip < 0.25
                {
                    self.gear_index += 1;
                    self.shift_cooldown_s = 0.45;
                } else if self.gear_index > 1 && self.engine_rpm < downshift_rpm {
                    self.gear_index -= 1;
                    self.shift_cooldown_s = 0.40;
                }
            }

            let grade_load = (uphill_sin.max(0.0) * 0.45) * drive_cmd.abs();
            let target_load = (drive_cmd.abs() * 0.85 + grade_load + 0.06).clamp(0.05, 1.0);
            self.engine_load += (target_load - self.engine_load) * (dt * 9.0).min(1.0);
        }

        // --- True physical drivetrain wheel force (no arbitrary artificial cap!) ---
        let num_gears = s.gear_ratios.len() as i8;
        let tc_ratio = if self.low_range { s.low_range_ratio } else { 1.0 };
        let active_ratio = if self.gear_index < 0 {
            s.reverse_ratio
        } else if self.gear_index >= 1 {
            s.gear_ratios[(self.gear_index.clamp(1, num_gears) - 1) as usize]
        } else {
            0.0
        };
        let wheel_rpm_actual = (fwd_speed.abs() / (std::f64::consts::TAU * s.wheel_radius_m)) * 60.0;
        let direct_rpm_actual = wheel_rpm_actual * active_ratio * tc_ratio * s.axle_ratio;
        let speed_ratio = (direct_rpm_actual / self.engine_rpm.max(s.idle_rpm)).clamp(0.0, 1.0);
        // Hydraulic torque converter multiplies torque up to ~2.15x at zero wheel speed (stall), tapering to 1.0x at coupling.
        let converter_mult = 1.0 + 1.15 * (1.0 - speed_ratio / 0.85).max(0.0);
        // Natural soft rev-limiter taper only when approaching redline in current gear.
        let redline_taper = if direct_rpm_actual > s.redline_rpm * 0.90 {
            (1.0 - (direct_rpm_actual - s.redline_rpm * 0.90) / (s.redline_rpm * 0.14)).clamp(0.0, 1.0)
        } else {
            1.0
        };
        let engine_torque = self.engine_torque_nm(self.engine_rpm) * converter_mult * redline_taper;
        let total_drivetrain_force =
            (engine_torque * active_ratio * tc_ratio * s.axle_ratio * DRIVELINE_EFFICIENCY) / s.wheel_radius_m;

        let mut total_force = DVec3::new(0.0, 0.0, -s.mass_kg * GRAVITY_M_S2);
        let mut total_torque = DVec3::ZERO;

        let hardpoints = s.wheel_hardpoints_cg();
        let mut compressions = [0.0f64; 4];
        let mut wheel_normals = [DVec3::Z; 4];
        let mut wheel_contact_pts = [DVec3::ZERO; 4];
        let mut wheel_loads = [0.0f64; 4];
        let mut wheel_surfaces = [SURFACE_GRASS; 4];
        let mut wheel_in_water = [false; 4];
        let mut grounded = [false; 4];
        let mut any_water = intake_depth > -s.intake_height_m + 0.25;

        // --- Pass 1: 4-wheel raycast suspension with asymmetric bump/rebound damping & soft-surface sink ---
        for i in 0..4 {
            let hp_local = hardpoints[i];
            let hp_world = self.cg_pos + self.orientation * hp_local;
            let max_ray = s.susp_rest_length_m + s.wheel_radius_m;

            let mut ground_z = Self::sample_surface_z(world, hp_world.x, hp_world.y, hp_world.z, true);
            let w_water_z = world.terrain.splash_level_at(hp_world.x, hp_world.y);
            if ground_z < w_water_z + 0.05 && hp_world.z - max_ray < w_water_z {
                any_water = true;
                wheel_in_water[i] = true;
            }
            let surf_code = world.terrain.surface_at(hp_world.x, hp_world.y);
            wheel_surfaces[i] = surf_code;
            let (_, _, _, _, sink_m) = self.surface_physics(surf_code, wheel_in_water[i]);
            // Tires physically sink slightly into soft beach sand & mud!
            ground_z -= sink_m;

            let g_xp = Self::sample_surface_z(world, hp_world.x + 0.35, hp_world.y, hp_world.z, true);
            let g_xm = Self::sample_surface_z(world, hp_world.x - 0.35, hp_world.y, hp_world.z, true);
            let g_yp = Self::sample_surface_z(world, hp_world.x, hp_world.y + 0.35, hp_world.z, true);
            let g_ym = Self::sample_surface_z(world, hp_world.x, hp_world.y - 0.35, hp_world.z, true);
            let g_normal = DVec3::new(-(g_xp - g_xm) / 0.70, -(g_yp - g_ym) / 0.70, 1.0).normalize();

            let dist = hp_world.z - ground_z;
            if dist < max_ray && up.z > 0.25 {
                grounded[i] = true;
                let comp = (max_ray - dist).clamp(0.0, s.susp_max_compression_m);
                let comp_vel = (comp - self.prev_compression[i]) / dt;
                self.prev_compression[i] = comp;
                compressions[i] = comp;

                // Asymmetric shocks: heavier rebound damping keeps truck planted off crests & prevents pogo landings!
                let damp_c = if comp_vel >= 0.0 { s.susp_bump_c } else { s.susp_rebound_c };
                let bump_extra = if comp > s.susp_max_compression_m * 0.72 {
                    let over = comp - s.susp_max_compression_m * 0.72;
                    over * s.susp_spring_k * 4.2 + comp_vel.max(0.0) * s.susp_bump_c * 1.6
                } else {
                    0.0
                };
                let f_susp = (comp * s.susp_spring_k + comp_vel * damp_c + bump_extra).max(0.0);
                wheel_loads[i] = f_susp;
                wheel_normals[i] = g_normal;

                let contact_pt = DVec3::new(hp_world.x, hp_world.y, ground_z);
                wheel_contact_pts[i] = contact_pt;

                let force_n = g_normal * f_susp;
                total_force += force_n;
                let r = (hp_world - self.cg_pos) - up * (s.susp_rest_length_m - comp);
                total_torque += r.cross(force_n);

                let hub_drop = (s.susp_rest_length_m - comp).clamp(0.14, s.susp_rest_length_m);
                let hp_root_z = s.cg_height_local + hp_local.z;
                self.wheels[i].local_hub_z = (hp_root_z - hub_drop).clamp(s.wheel_radius_m - 0.14, s.wheel_radius_m + 0.22);
                self.wheels[i].compression = (comp / s.susp_max_compression_m).clamp(0.0, 1.0);
                self.wheels[i].grounded = true;
            } else {
                self.prev_compression[i] = 0.0;
                compressions[i] = 0.0;
                self.wheels[i].local_hub_z = (s.cg_height_local + hp_local.z - s.susp_rest_length_m).max(0.16);
                self.wheels[i].compression = 0.0;
                self.wheels[i].grounded = false;
                self.wheels[i].slip = 0.0;
            }
        }
        self.in_water = any_water;

        let grounded_count = grounded.iter().filter(|&&g| g).count();

        // --- Pass 2: Anti-roll bars ---
        for &(l, r_idx) in &[(0usize, 1usize), (2usize, 3usize)] {
            let diff = compressions[l] - compressions[r_idx];
            let arb_force = diff * s.anti_roll_k;
            if grounded[l] {
                let f = -up * arb_force;
                total_force += f;
                total_torque += (wheel_contact_pts[l] - self.cg_pos).cross(f);
            }
            if grounded[r_idx] {
                let f = up * arb_force;
                total_force += f;
                total_torque += (wheel_contact_pts[r_idx] - self.cg_pos).cross(f);
            }
        }

        // --- Pass 3: Multi-surface 4WD tire traction, friction circle, relaxation & real wheelspin ---
        let mut slip_accum = 0.0;
        let mut slip_wheels = 0.0;
        let mut surf_counts = [0u8; 5];

        for i in 0..4 {
            let is_front = i < 2;
            let steer = if is_front { self.steer_rad } else { 0.0 };
            self.wheels[i].steer_rad = steer;

            if !grounded[i] {
                let free_speed = if park_brake {
                    0.0
                } else {
                    fwd_speed + drive_cmd * 5.0
                };
                self.wheels[i].spin_rad += (free_speed / s.wheel_radius_m) * dt * 0.7;
                self.wheels[i].slip = 0.0;
                self.prev_lat_force[i] *= (1.0 - dt * 10.0).max(0.0);
                continue;
            }

            let surf_code = wheel_surfaces[i];
            if (surf_code as usize) < surf_counts.len() {
                surf_counts[surf_code as usize] += 1;
            }

            let normal = wheel_normals[i];
            let load = wheel_loads[i].min(s.mass_kg * GRAVITY_M_S2 * 0.85);

            let (s_st, c_st) = steer.sin_cos();
            let raw_fwd = forward * c_st + right * s_st;
            let w_fwd = (raw_fwd - normal * raw_fwd.dot(normal)).normalize_or_zero();
            let w_right = w_fwd.cross(normal).normalize_or_zero();

            let r_contact = wheel_contact_pts[i] - self.cg_pos;
            let v_patch = self.velocity + self.angular_velocity.cross(r_contact);
            let v_long = v_patch.dot(w_fwd);
            let v_lat = v_patch.dot(w_right);

            let (mu_surface, slide_ratio, lat_scale, roll_c, _sink) =
                self.surface_physics(surf_code, wheel_in_water[i]);

            // Locked center transfer case in 4-LO splits torque 50/50 front/rear; 4-HI biases 42/58 rear.
            let axle_split = if self.low_range {
                0.50
            } else if is_front {
                0.42
            } else {
                0.58
            };
            let mut f_long = 0.0;
            if !park_brake {
                if drive_cmd > 0.0 {
                    let top_gov = if v_long > s.max_speed_m_s * 0.85 {
                        (1.0 - (v_long - s.max_speed_m_s * 0.85) / (s.max_speed_m_s * 0.20)).clamp(0.0, 1.0)
                    } else {
                        1.0
                    };
                    f_long += drive_cmd * total_drivetrain_force * axle_split * 0.5 * top_gov * (1.0 + 0.22 * a);
                } else if drive_cmd < 0.0 {
                    let rev_gov = (1.0 - (-v_long / MAX_REVERSE_SPEED_M_S).clamp(0.0, 1.0)).max(0.0);
                    f_long += drive_cmd * total_drivetrain_force * axle_split * 0.5 * (0.20 + 0.80 * rev_gov);
                } else if self.engine_running && brake_cmd < 0.02 && self.gear_index >= 1 {
                    if v_long < 1.5 {
                        // Subtle automatic transmission idle creep (ramps smoothly after engine catches)
                        let creep_blend = (self.creep_ramp_s / 0.45).clamp(0.0, 1.0);
                        f_long += (s.mass_kg * 0.11 * creep_blend)
                            * axle_split
                            * 0.5
                            * (1.0 - (v_long / 1.5).clamp(0.0, 1.0));
                    } else {
                        // Realistic compression engine braking off throttle (authoritative in 4-LO downhill!)
                        let eng_brake = 0.016 * active_ratio * tc_ratio * s.axle_ratio * (1.0 - 0.55 * a);
                        f_long -= v_long * (s.mass_kg * eng_brake * 0.12);
                    }
                }
            }

            // Surface-dependent rolling resistance (sand & deep mud sap momentum heavily unless in 4-LO!)
            let mud_bog_quad = if surf_code == SURFACE_MUD || surf_code == SURFACE_SAND {
                v_long.abs() * roll_c * 0.35
            } else {
                0.0
            };
            f_long -= v_long * (s.mass_kg * (roll_c + mud_bog_quad));

            // Smooth continuous hill-hold / service braking (no discontinuous signum kick on slopes!)
            let effective_brake = brake_cmd.max(self.park_hold_blend);
            if effective_brake > 0.01 {
                let cap = s.max_brake_force_n * 0.25 * effective_brake;
                let smooth_dir = (v_long / 0.14).clamp(-1.0, 1.0);
                f_long -= cap * smooth_dir;
            }

            let mu_lat = mu_surface * if is_front { 0.96 } else { 1.04 };
            let slip_denom = v_long.abs().max(1.8);
            let slip_angle = (v_lat / slip_denom).atan();
            let raw_f_lat = -mu_lat
                * load
                * (2.0 / std::f64::consts::PI)
                * (s.tire_lat_stiffness * lat_scale * slip_angle).atan();

            let mut target_f_lat = raw_f_lat;
            if abs_speed < 1.5 {
                let damp_cap = load * mu_lat;
                let f_visc = (-v_lat * (s.mass_kg * 1.4)).clamp(-damp_cap, damp_cap);
                let blend = 1.0 - (abs_speed / 1.5);
                target_f_lat = target_f_lat * (1.0 - blend) + f_visc * blend;
            }

            // Tire sidewall relaxation lag at Realism (eliminates twitchy arcade snapping in corners)
            let relax_rate = 13.0 + 38.0 * a;
            let mut f_lat = self.prev_lat_force[i] + (target_f_lat - self.prev_lat_force[i]) * (dt * relax_rate).min(1.0);
            self.prev_lat_force[i] = f_lat;

            // --- Peak vs Sliding Tire Friction Circle (real wheelspin when torque exceeds μ·N!) ---
            let max_grip = (load * mu_surface).max(1.0);
            let f_mag = f_long.hypot(f_lat);
            let mut w_slip = 0.0;
            if f_mag > max_grip {
                let excess = (f_mag / max_grip - 1.0).clamp(0.0, 2.5);
                w_slip = (excess * 0.78).clamp(0.0, 1.0);
                // Kinetic sliding friction drops below peak static grip (surface-specific breakaway!)
                let slide_grip = max_grip * (1.0 - (1.0 - slide_ratio) * w_slip);
                let sc = slide_grip / f_mag;
                f_long *= sc;
                f_lat *= sc;
            }
            self.wheels[i].slip = w_slip;
            if drive_cmd.abs() > 0.05 {
                slip_accum += w_slip;
                slip_wheels += 1.0;
            }

            if !park_brake {
                let spin_extra = if w_slip > 0.05 && drive_cmd.abs() > 0.05 {
                    drive_cmd.signum() * w_slip * 18.0
                } else {
                    0.0
                };
                self.wheels[i].spin_rad += (v_long / s.wheel_radius_m + spin_extra) * dt;
            }

            let tire_force = w_fwd * f_long + w_right * f_lat;
            total_force += tire_force;
            // At Max Realism, apply tire force right near the ground patch so body roll, squat & dive are authentic!
            let roll_center_lift = 0.07 + 0.22 * a;
            let r_tire = r_contact + up * roll_center_lift;
            total_torque += r_tire.cross(tire_force);
        }

        if grounded_count > 0 {
            let mut best_code = self.dominant_surface;
            let mut best_cnt = 0u8;
            for (code, &cnt) in surf_counts.iter().enumerate() {
                if cnt > best_cnt {
                    best_cnt = cnt;
                    best_code = code as u8;
                }
            }
            self.dominant_surface = best_code;
        }

        let target_slip = if slip_wheels > 0.0 { slip_accum / slip_wheels } else { 0.0 };
        self.wheel_slip += (target_slip - self.wheel_slip) * (dt * 12.0).min(1.0);

        // --- Pass 4: Realistic aero drag, water drag, and GROUNDED-ONLY chassis damping ---
        let speed_sq = self.velocity.length_squared();
        if speed_sq > 1e-6 {
            total_force -= self.velocity * (s.aero_drag_k * speed_sq.sqrt());
        }
        if self.in_water {
            let depth = (water_z - root_z).max(0.0);
            total_force -= self.velocity * (s.mass_kg * 0.28 * depth.min(2.0));
            if depth > 0.70 {
                total_force.z += (depth - 0.70).min(0.85) * s.mass_kg * GRAVITY_M_S2 * 0.30;
            }
        }

        let body_omega = self.orientation.inverse() * self.angular_velocity;
        let damp_scale = s.mass_kg / 2340.0;
        let ground_factor = 0.04 + 0.96 * (grounded_count as f64 / 4.0);
        let arcade_stab = 1.0 + 0.75 * a;
        let damp_torque_body = DVec3::new(
            -body_omega.x * 1350.0 * damp_scale * ground_factor * arcade_stab,
            -body_omega.y * 1150.0 * damp_scale * ground_factor * arcade_stab,
            -body_omega.z * 850.0 * damp_scale * ground_factor * arcade_stab,
        );
        total_torque += self.orientation * damp_torque_body;

        // Self-righting ONLY engages at high Arcade slider settings (> 0.65); 0% Realism stays 100% physical!
        if a > 0.65 && up.z < 0.62 {
            let right_scale = ((a - 0.65) / 0.35).clamp(0.0, 1.0);
            let righting_axis = up.cross(DVec3::Z);
            total_torque += righting_axis * (14_000.0 * damp_scale * right_scale * (0.62 - up.z));
        }

        // --- Pass 5: Integrate ---
        self.velocity += (total_force / s.mass_kg) * dt;

        let rot_m = DMat3::from_quat(self.orientation);
        let inv_i_world = rot_m * DMat3::from_diagonal(self.inv_inertia_body) * rot_m.transpose();
        self.angular_velocity += (inv_i_world * total_torque) * dt;
        if self.angular_velocity.length() > 5.0 {
            self.angular_velocity = self.angular_velocity.normalize() * 5.0;
        }

        if park_brake && grounded_count >= 2 && self.velocity.length() < 0.08 {
            // Gentle parked static-friction rest settle (avoids horizontal velocity snap / suspension hop on slopes)
            let settle = (1.0 - 5.5 * dt).max(0.0);
            self.velocity.x *= settle;
            self.velocity.y *= settle;
            self.angular_velocity *= (1.0 - 4.5 * dt).max(0.0);
        }

        self.cg_pos += self.velocity * dt;

        let omega_len = self.angular_velocity.length();
        if omega_len > 1e-9 {
            let dq = DQuat::from_axis_angle(self.angular_velocity / omega_len, omega_len * dt);
            self.orientation = (dq * self.orientation).normalize();
        }

        // --- Pass 6: Dense 22-probe rigid-body chassis collision hull (with real roof/side rest contacts!) ---
        self.resolve_chassis_collisions(world, inv_i_world);

        let half_w = world.terrain.width_m * 0.5 - 6.0;
        let half_h = world.terrain.height_m * 0.5 - 6.0;
        if half_w > 10.0 && half_h > 10.0 {
            if self.cg_pos.x < -half_w {
                self.cg_pos.x = -half_w;
                self.velocity.x = self.velocity.x.max(0.0);
            } else if self.cg_pos.x > half_w {
                self.cg_pos.x = half_w;
                self.velocity.x = self.velocity.x.min(0.0);
            }
            if self.cg_pos.y < -half_h {
                self.cg_pos.y = -half_h;
                self.velocity.y = self.velocity.y.max(0.0);
            } else if self.cg_pos.y > half_h {
                self.cg_pos.y = half_h;
                self.velocity.y = self.velocity.y.min(0.0);
            }
        }
    }

    fn resolve_chassis_collisions(&mut self, world: &World, inv_i_world: DMat3) {
        let s = self.spec;
        let hw = s.body_half_w;
        let hl = s.body_half_l;
        let rz = s.roof_z_cg;
        let cy = s.cg_y_local;
        // 22 hull probes shifted into CG-local frame (bumpers, flanks, hood corners, cab roof & bed rails).
        let probes: [DVec3; 22] = [
            // Front bumper & grille
            DVec3::new(-hw, hl * 0.94 - cy, 0.02),
            DVec3::new(-hw * 0.5, hl - cy, 0.02),
            DVec3::new(0.0, hl - cy, 0.02),
            DVec3::new(hw * 0.5, hl - cy, 0.02),
            DVec3::new(hw, hl * 0.94 - cy, 0.02),
            // Left & right side body flanks
            DVec3::new(-hw, hl * 0.55 - cy, 0.16),
            DVec3::new(-hw, hl * 0.12 - cy, 0.22),
            DVec3::new(-hw, -hl * 0.35 - cy, 0.18),
            DVec3::new(-hw, -hl * 0.78 - cy, 0.16),
            DVec3::new(hw, hl * 0.55 - cy, 0.16),
            DVec3::new(hw, hl * 0.12 - cy, 0.22),
            DVec3::new(hw, -hl * 0.35 - cy, 0.18),
            DVec3::new(hw, -hl * 0.78 - cy, 0.16),
            // Rear bumper
            DVec3::new(-hw * 0.92, -hl * 0.96 - cy, 0.02),
            DVec3::new(0.0, -hl * 0.98 - cy, 0.02),
            DVec3::new(hw * 0.92, -hl * 0.96 - cy, 0.02),
            // Cab roof front/rear corners + bed top rails (supports realistic upside-down / side resting!)
            DVec3::new(-hw * 0.78, 0.55 - cy, rz),
            DVec3::new(hw * 0.78, 0.55 - cy, rz),
            DVec3::new(-hw * 0.78, -0.35 - cy, rz),
            DVec3::new(hw * 0.78, -0.35 - cy, rz),
            DVec3::new(-hw * 0.86, -hl * 0.85 - cy, 0.42),
            DVec3::new(hw * 0.86, -hl * 0.85 - cy, 0.42),
        ];

        let skin = 0.40;
        for _pass in 0..2 {
            for local in probes {
                let r = self.orientation * local;
                let p = self.cg_pos + r;

                // 1) Rigid-body terrain contact with angular response & steel-on-dirt Coulomb friction
                let ground_z = Self::sample_surface_z(world, p.x, p.y, p.z, true);
                let min_z = ground_z + 0.10;
                if p.z < min_z {
                    let pen = min_z - p.z;
                    self.cg_pos.z += pen * 0.55;
                    let n = DVec3::Z;
                    let v_pt = self.velocity + self.angular_velocity.cross(r);
                    let vn = v_pt.dot(n);
                    if vn < 0.0 {
                        let impact_speed = -vn;
                        if impact_speed > self.last_impact_m_s {
                            self.last_impact_m_s = impact_speed;
                        }
                        let restitution = if impact_speed > 2.2 { 0.08 } else { 0.0 };
                        let r_cross_n = r.cross(n);
                        let denom = (1.0 / s.mass_kg) + (inv_i_world * r_cross_n).cross(r).dot(n);
                        let j = -(1.0 + restitution) * vn / denom.max(1e-6);
                        let impulse = n * j;
                        self.velocity += impulse / s.mass_kg;
                        self.angular_velocity += (inv_i_world * r.cross(impulse)) * 0.55;

                        // Heavy Coulomb friction slows a rolled/scraping truck cleanly to a stop!
                        let v_t = v_pt - n * vn;
                        let vt_len = v_t.length();
                        if vt_len > 1e-4 {
                            let t_dir = v_t / vt_len;
                            let r_cross_t = r.cross(t_dir);
                            let denom_t = (1.0 / s.mass_kg) + (inv_i_world * r_cross_t).cross(r).dot(t_dir);
                            let j_t = (vt_len / denom_t.max(1e-6)).min(0.65 * j);
                            let f_imp = -t_dir * j_t;
                            self.velocity += f_imp / s.mass_kg;
                            self.angular_velocity += (inv_i_world * r.cross(f_imp)) * 0.35;
                        }
                    }
                }

                // 2) World static obstacle colliders (trees, walls, rocks, buildings)
                if let Some(hit) = world.colliders.point_hit(p, skin) {
                    if hit.normal.z > 0.80 && hit.depth < 0.36 {
                        continue;
                    }
                    self.cg_pos += hit.normal * hit.depth;
                    let v_pt = self.velocity + self.angular_velocity.cross(r);
                    let vn = v_pt.dot(hit.normal);
                    if vn < 0.0 {
                        let impact_speed = -vn;
                        if impact_speed > self.last_impact_m_s {
                            self.last_impact_m_s = impact_speed;
                        }
                        let restitution = 0.14;
                        let r_cross_n = r.cross(hit.normal);
                        let denom = (1.0 / s.mass_kg)
                            + (inv_i_world * r_cross_n).cross(r).dot(hit.normal);
                        let j = -(1.0 + restitution) * vn / denom.max(1e-6);
                        let impulse = hit.normal * j;
                        self.velocity += impulse / s.mass_kg;
                        let mut ang_imp = inv_i_world * r.cross(impulse);
                        ang_imp.x *= 0.25;
                        ang_imp.y *= 0.25;
                        self.angular_velocity += ang_imp;

                        let v_t = v_pt - hit.normal * vn;
                        let vt_len = v_t.length();
                        if vt_len > 1e-4 {
                            let fric = (0.38 * j / s.mass_kg).min(vt_len * 0.45);
                            self.velocity -= (v_t / vt_len) * fric;
                        }
                    }
                }
            }
        }
    }

    pub fn resolve_drone_contact(&self, state: &mut DroneState, drone_radius: f64) -> bool {
        let root = self.root_position();
        let inv_q = self.orientation.inverse();
        let local = inv_q * (state.position - root);

        if local.length_squared() > 4.6 * 4.6 {
            return false;
        }

        let mut crashed = false;
        let tg_z = self.spec.tailgate_pad_root.z - 0.03;
        let pad_z = tg_z + drone_radius.min(0.12);
        let tg_y = self.spec.tailgate_pad_root.y;

        // 1) Open tailgate landing platform
        if self.tailgate_open > 0.65
            && local.x.abs() <= self.spec.body_half_w
            && local.y >= tg_y - 0.36
            && local.y <= tg_y + 0.36
            && local.z <= pad_z
            && local.z >= tg_z - 0.35
        {
            let corrected = DVec3::new(local.x, local.y, pad_z);
            state.position = root + self.orientation * corrected;
            let up = self.orientation * DVec3::Z;
            let rel_v = state.linear_velocity - self.velocity;
            let vn = rel_v.dot(up);
            if vn < 0.0 {
                let vt = rel_v - up * vn;
                state.linear_velocity = self.velocity + vt * 0.65;
            }
            if !state.armed {
                state.angular_velocity *= 0.2;
            }
            return false;
        }

        // 2) Open pickup bed floor
        if local.x.abs() <= self.spec.body_half_w * 0.88
            && local.y >= tg_y + 0.32
            && local.y <= -0.58
            && local.z <= pad_z
            && local.z >= tg_z - 0.35
        {
            let corrected = DVec3::new(local.x, local.y, pad_z);
            state.position = root + self.orientation * corrected;
            let up = self.orientation * DVec3::Z;
            let rel_v = state.linear_velocity - self.velocity;
            let vn = rel_v.dot(up);
            if vn < 0.0 {
                let vt = rel_v - up * vn;
                state.linear_velocity = self.velocity + vt * 0.65;
            }
            return false;
        }

        // 3) Solid cab + hood box
        let half = DVec3::new(self.spec.body_half_w + 0.08, self.spec.body_half_l * 0.62, 0.82);
        let center = DVec3::new(0.0, self.spec.body_half_l * 0.38, self.spec.cg_height_local + 0.38);
        let d = local - center;
        let q = d.abs() - half;
        let skin = drone_radius.clamp(0.04, 0.18);
        if q.max_element() < skin {
            let (local_n, depth) = if q.max_element() <= 0.0 {
                if q.x >= q.y && q.x >= q.z {
                    (DVec3::new(d.x.signum(), 0.0, 0.0), -q.x + skin)
                } else if q.y >= q.z {
                    (DVec3::new(0.0, d.y.signum(), 0.0), -q.y + skin)
                } else {
                    (DVec3::new(0.0, 0.0, d.z.signum()), -q.z + skin)
                }
            } else {
                let clamped = d.clamp(-half, half);
                let delta = d - clamped;
                let dist = delta.length();
                if dist >= skin || dist <= 1e-9 {
                    return false;
                }
                (delta / dist, skin - dist)
            };
            let world_n = self.orientation * local_n;
            state.position += world_n * depth;
            let rel_v = state.linear_velocity - self.velocity;
            let vn = rel_v.dot(world_n);
            if vn < 0.0 {
                if -vn > 4.5 && local_n.z < 0.7 && !state.god_mode {
                    crashed = true;
                    state.crashed = true;
                }
                let vt = rel_v - world_n * vn;
                state.linear_velocity = self.velocity + vt * 0.7 - world_n * vn * 0.25;
            }
        }
        crashed
    }

    pub fn to_repr(&self) -> TruckStateRepr {
        let root = self.root_position();
        let fwd = self.orientation * DVec3::Y;
        let grounded_wheels = self.wheels.iter().filter(|w| w.grounded).count() as u8;
        let ant = self.antenna_position();
        let stow = self.bed_stow_position();
        TruckStateRepr {
            preset_id: self.spec.id.to_string(),
            model_name: self.spec.model_name.to_string(),
            position: [root.x, root.y, root.z],
            cg_position: [self.cg_pos.x, self.cg_pos.y, self.cg_pos.z],
            orientation: [
                self.orientation.x,
                self.orientation.y,
                self.orientation.z,
                self.orientation.w,
            ],
            velocity: [self.velocity.x, self.velocity.y, self.velocity.z],
            acceleration: [self.acceleration.x, self.acceleration.y, self.acceleration.z],
            forward_speed_m_s: self.velocity.dot(fwd),
            speed_m_s: self.velocity.length(),
            yaw_rad: self.yaw_rad(),
            steer_rad: self.steer_rad,
            tailgate_open: self.tailgate_open,
            parked: self.parked,
            engine_running: self.engine_running,
            engine_cranking: self.crank_remaining_s > 0.0,
            park_brake: self.park_brake_active(),
            low_range: self.low_range,
            low_range_locked: self.low_range_locked,
            wheel_slip: self.wheel_slip,
            surface: surface_name(self.dominant_surface).to_string(),
            surface_code: self.dominant_surface,
            arcade_factor: self.arcade_factor,
            engine_rpm: self.engine_rpm,
            engine_load: self.engine_load,
            gear: self.gear_label(),
            last_impact_m_s: self.last_impact_m_s,
            in_water: self.in_water,
            submerged_s: self.submerged_s,
            engine_flooded: self.engine_flooded,
            grounded_wheels,
            brake_lights: self.brake_lights,
            reverse_lights: self.reverse_lights,
            wheels: self.wheels,
            tailgate_pose: self.tailgate_launch_pose(),
            bed_stow_pos: [stow.x, stow.y, stow.z],
            antenna_pos: [ant.x, ant.y, ant.z],
        }
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::colliders::{ColliderSet, ColliderShape};
    use crate::world::{Terrain, TerrainOrigin};
    use std::rc::Rc;

    fn flat_world() -> World {
        let mut w = World::default_track();
        w.terrain = Rc::new(Terrain::flat());
        w.colliders = Rc::new(ColliderSet::default());
        w
    }

    fn sloped_world(grade_tan: f64) -> World {
        // 81x81 grid (160m x 160m, 2m spacing) sloping smoothly upward along +Y!
        let cols = 81usize;
        let rows = 81usize;
        let spacing = 2.0f64;
        let mut heights = vec![0.0f32; cols * rows];
        for r in 0..rows {
            let y = (r as f64 - 40.0) * spacing;
            let z = (y * grade_tan) as f32;
            for c in 0..cols {
                heights[r * cols + c] = z;
            }
        }
        let mut w = World::default_track();
        w.terrain = Rc::new(Terrain {
            cols,
            rows,
            spacing_m: spacing,
            width_m: (cols - 1) as f64 * spacing,
            height_m: (rows - 1) as f64 * spacing,
            heights,
            water_level_m: -100.0,
            lakes: vec![],
            rivers: vec![],
            surface_h: vec![],
            origin: TerrainOrigin::default(),
            road_mask: vec![],
            surface_type: vec![],
        });
        w.colliders = Rc::new(ColliderSet::default());
        w
    }

    #[test]
    fn all_three_truck_presets_settle_flush_on_their_wheels() {
        let world = flat_world();
        for id in ["ford_f350_70s", "nissan_hardbody_88", "gmc_sierra_gmt800"] {
            let truck = PickupTruck::spawn_preset(&world, id, 0.0, 0.0, 0.0);
            let repr = truck.to_repr();
            assert_eq!(repr.preset_id, id);
            assert_eq!(repr.grounded_wheels, 4);
            assert!(
                repr.position[2].abs() < 0.06,
                "{id}: root should sit flush on z=0, got {}",
                repr.position[2]
            );
            for w in repr.wheels {
                assert!(
                    (w.local_hub_z - truck.spec.wheel_radius_m).abs() < 0.05,
                    "{id}: hub_z should match wheel_radius {}, got {}",
                    truck.spec.wheel_radius_m,
                    w.local_hub_z
                );
            }
        }
    }

    #[test]
    fn disarmed_engine_locks_park_brake_and_blocks_throttle() {
        let world = flat_world();
        let mut truck = PickupTruck::spawn_preset(&world, "ford_f350_70s", 0.0, 0.0, 0.0);
        truck.set_parked(false);
        truck.set_input(TruckInput { throttle: 1.0, brake: 0.0, steer: 0.0, handbrake: false });
        for _ in 0..60 {
            truck.step(&world, 1.0 / 60.0);
        }
        let repr = truck.to_repr();
        assert!(repr.park_brake);
        assert_eq!(repr.gear, "P");
        assert!(repr.position[1].abs() < 0.05);
    }

    #[test]
    fn armed_engine_accelerates_and_steers_right() {
        let world = flat_world();
        let mut truck = PickupTruck::spawn_preset(&world, "nissan_hardbody_88", 0.0, 0.0, 0.0);
        truck.set_parked(false);
        truck.set_engine_running(true);
        truck.set_input(TruckInput { throttle: 1.0, brake: 0.0, steer: 0.45, handbrake: false });
        for _ in 0..180 {
            truck.step(&world, 1.0 / 60.0);
        }
        let repr = truck.to_repr();
        assert!(repr.engine_running);
        assert!(repr.forward_speed_m_s > 6.0);
        assert!(repr.position[1] > 6.0);
        assert!(repr.position[0] > 1.2);
    }

    #[test]
    fn steep_hill_engages_low_range_and_climbs_cleanly() {
        // 30-degree steep off-road climb (tan(30 deg) ≈ 0.577)
        let world = sloped_world(0.577);
        for id in ["ford_f350_70s", "nissan_hardbody_88", "gmc_sierra_gmt800"] {
            let mut truck = PickupTruck::spawn_preset(&world, id, 0.0, 0.0, 0.0);
            truck.set_parked(false);
            truck.set_engine_running(true);
            truck.set_input(TruckInput { throttle: 1.0, brake: 0.0, steer: 0.0, handbrake: false });
            for _ in 0..240 {
                truck.step(&world, 1.0 / 60.0);
            }
            let repr = truck.to_repr();
            assert!(repr.low_range, "{id} should engage 4-LO on 30-deg climb");
            assert!(repr.gear.starts_with('L'), "{id} gear should report L1/L2, got {}", repr.gear);
            assert!(
                repr.position[1] > 5.0,
                "{id} should climb up the 30-deg hill instead of giving up, got y={}",
                repr.position[1]
            );
        }
    }

    #[test]
    fn rolled_truck_stays_flipped_without_arcadey_self_righting() {
        let world = flat_world();
        let mut truck = PickupTruck::spawn_preset(&world, "gmc_sierra_gmt800", 0.0, 0.0, 0.0);
        truck.set_parked(false);
        truck.set_engine_running(true);
        // Roll the truck upside-down onto its roof
        truck.orientation = DQuat::from_rotation_y(std::f64::consts::PI);
        truck.cg_pos.z = 1.25;
        truck.velocity = DVec3::ZERO;
        truck.angular_velocity = DVec3::ZERO;
        for _ in 0..180 {
            truck.step(&world, 1.0 / 60.0);
        }
        let up = truck.orientation * DVec3::Z;
        assert!(
            up.z < -0.5,
            "flipped truck must stay on its roof instead of magically self-righting (up.z={})",
            up.z
        );
    }

    #[test]
    fn center_grille_stops_solidly_against_thin_tree_trunk() {
        let mut world = flat_world();
        world.colliders = Rc::new(ColliderSet::new(vec![ColliderShape::Capsule {
            a: [0.0, 6.0, 0.0],
            b: [0.0, 6.0, 8.0],
            radius: 0.22,
        }]));
        let mut truck = PickupTruck::spawn_preset(&world, "gmc_sierra_gmt800", 0.0, 0.0, 0.0);
        truck.set_parked(false);
        truck.set_engine_running(true);
        truck.set_input(TruckInput { throttle: 1.0, brake: 0.0, steer: 0.0, handbrake: false });
        let mut max_impact = 0.0f64;
        for _ in 0..180 {
            truck.step(&world, 1.0 / 60.0);
            max_impact = max_impact.max(truck.last_impact_m_s);
        }
        assert!(truck.to_repr().position[1] < 4.5);
        assert!(max_impact > 1.0);
    }

    #[test]
    fn full_submersion_stalls_and_floods_engine_after_two_seconds() {
        let mut world = flat_world();
        let mut t = Terrain::flat();
        t.water_level_m = 3.0;
        world.terrain = Rc::new(t);
        let mut truck = PickupTruck::spawn_preset(&world, "nissan_hardbody_88", 0.0, 0.0, 0.0);
        truck.set_parked(false);
        truck.set_engine_running_immediate(true);
        assert!(truck.engine_running);
        for _ in 0..160 {
            truck.step(&world, 1.0 / 60.0);
        }
        let repr = truck.to_repr();
        assert!(repr.engine_flooded, "engine must flood after >2.2s underwater");
        assert!(!repr.engine_running, "flooded engine must stall/die");
        assert!(repr.park_brake);
    }

    #[test]
    fn cannot_drive_while_starter_is_still_cranking() {
        let world = flat_world();
        let mut truck = PickupTruck::spawn_preset(&world, "ford_f350_70s", 0.0, 0.0, 0.0);
        truck.set_parked(false);
        truck.set_engine_running(true);
        truck.set_input(TruckInput { throttle: 1.0, brake: 0.0, steer: 0.0, handbrake: false });

        // First 0.6 s: still cranking (F-350 crank is 1.18 s) -> must stay in Park and not drive!
        for _ in 0..36 {
            truck.step(&world, 1.0 / 60.0);
        }
        let mid = truck.to_repr();
        assert!(mid.engine_cranking);
        assert!(!mid.engine_running);
        assert!(mid.park_brake);
        assert!(mid.position[1].abs() < 0.05, "must not move while cranking, y={}", mid.position[1]);

        // Step past cranking + 1.5 s of driving -> catches and accelerates cleanly!
        for _ in 0..150 {
            truck.step(&world, 1.0 / 60.0);
        }
        let after = truck.to_repr();
        assert!(!after.engine_cranking);
        assert!(after.engine_running);
        assert!(after.position[1] > 4.0);
    }

    #[test]
    fn arm_disarm_on_slope_does_not_jump() {
        let world = sloped_world(0.26); // ~14.5 deg uneven slope
        let mut truck = PickupTruck::spawn_preset(&world, "gmc_sierra_gmt800", 0.0, 0.0, 0.0);
        truck.set_parked(false);
        for _ in 0..60 {
            truck.step(&world, 1.0 / 60.0);
        }
        let z0 = truck.to_repr().position[2];
        // Start & stop engine on slope without throttle: vertical velocity must stay calm (no jump!)
        truck.set_engine_running_immediate(true);
        let mut max_vz = 0.0f64;
        for _ in 0..30 {
            truck.step(&world, 1.0 / 60.0);
            max_vz = max_vz.max(truck.velocity.z.abs());
        }
        truck.set_engine_running(false);
        for _ in 0..30 {
            truck.step(&world, 1.0 / 60.0);
            max_vz = max_vz.max(truck.velocity.z.abs());
        }
        assert!(max_vz < 0.35, "arm/disarm on slope should not hop (max |vz|={max_vz})");
        assert!((truck.to_repr().position[2] - z0).abs() < 0.20);
    }

    #[test]
    fn surface_type_mud_and_sand_reduce_traction_vs_asphalt_and_f350_outperforms_in_mud() {
        let make_surface_world = |code: u8| {
            let mut w = flat_world();
            let mut t = Terrain::flat();
            t.surface_type = vec![code; t.cols * t.rows];
            w.terrain = Rc::new(t);
            w
        };
        let w_asphalt = make_surface_world(SURFACE_ASPHALT);
        let w_mud = make_surface_world(SURFACE_MUD);

        let run_sprint = |world: &World, preset: &str, arcade: f64| {
            let mut truck = PickupTruck::spawn_preset(world, preset, 0.0, 0.0, 0.0);
            truck.set_parked(false);
            truck.set_arcade_factor(arcade);
            truck.set_engine_running_immediate(true);
            truck.set_input(TruckInput { throttle: 1.0, brake: 0.0, steer: 0.0, handbrake: false });
            for _ in 0..120 {
                truck.step(world, 1.0 / 60.0);
            }
            truck.to_repr()
        };

        let hardbody_asphalt = run_sprint(&w_asphalt, "nissan_hardbody_88", 0.0);
        let hardbody_mud = run_sprint(&w_mud, "nissan_hardbody_88", 0.0);
        let f350_mud = run_sprint(&w_mud, "ford_f350_70s", 0.0);
        let hardbody_mud_arcade = run_sprint(&w_mud, "nissan_hardbody_88", 1.0);

        assert_eq!(hardbody_asphalt.surface, "asphalt");
        assert_eq!(hardbody_mud.surface, "mud");
        assert!(
            hardbody_mud.forward_speed_m_s < hardbody_asphalt.forward_speed_m_s * 0.78,
            "mud must slow truck vs asphalt ({} vs {})",
            hardbody_mud.forward_speed_m_s,
            hardbody_asphalt.forward_speed_m_s
        );
        assert!(
            f350_mud.forward_speed_m_s > hardbody_mud.forward_speed_m_s,
            "F-350 37-inch mud lugs ({}) should out-pull Hardbody A/T ({}) in mud",
            f350_mud.forward_speed_m_s,
            hardbody_mud.forward_speed_m_s
        );
        assert!(
            hardbody_mud_arcade.forward_speed_m_s > hardbody_mud.forward_speed_m_s,
            "Arcade slider 1.0 ({}) should be more forgiving in mud than Max Realism 0.0 ({})",
            hardbody_mud_arcade.forward_speed_m_s,
            hardbody_mud.forward_speed_m_s
        );
    }
}
