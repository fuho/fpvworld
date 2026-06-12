use glam::{DQuat, DVec3};
use serde::{Deserialize, Serialize};

use crate::pid::PidProfile;
use crate::rates::AxisRates;

/// Stick-commanded stabilization mode, switched by aux1 in flight:
/// aux1 < -0.5 Angle, -0.5..=0.5 Horizon, > 0.5 Acro.
#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize, Default)]
#[serde(rename_all = "snake_case")]
pub enum FlightMode {
    #[default]
    Acro,
    Angle,
    Horizon,
}

/// Flight-controller configuration used by the realistic physics engine.
#[derive(Debug, Clone, Copy, Serialize, Deserialize)]
pub struct FcConfig {
    pub rates: AxisRates,
    pub pid: PidProfile,
    pub airmode: bool,
    /// Minimum motor output while armed (dshot idle).
    pub motor_idle: f64,
    /// RC link packet rate (Hz): how often the FC sees a fresh stick frame,
    /// like an ELRS/CRSF packet rate. Setpoints are smoothed between frames.
    #[serde(default = "default_rc_link_hz")]
    pub rc_link_hz: f64,
    /// Angle mode: max commanded lean, degrees (BF angle_limit).
    #[serde(default = "default_angle_limit_deg")]
    pub angle_limit_deg: f64,
    /// Angle/Horizon leveling strength, (deg/s) of rate setpoint per degree
    /// of attitude error (BF level P / 10).
    #[serde(default = "default_level_strength")]
    pub level_strength: f64,
    /// Horizon mode: stick deflection at which leveling fades to zero.
    #[serde(default = "default_horizon_transition")]
    pub horizon_transition: f64,
}

fn default_rc_link_hz() -> f64 {
    150.0
}

fn default_angle_limit_deg() -> f64 {
    60.0
}

fn default_level_strength() -> f64 {
    5.0
}

fn default_horizon_transition() -> f64 {
    0.75
}

impl Default for FcConfig {
    fn default() -> Self {
        Self {
            rates: AxisRates::default(),
            pid: PidProfile::default(),
            airmode: true,
            motor_idle: 0.04,
            rc_link_hz: default_rc_link_hz(),
            angle_limit_deg: default_angle_limit_deg(),
            level_strength: default_level_strength(),
            horizon_transition: default_horizon_transition(),
        }
    }
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct MotorConfig {
    pub kv: f64,
    pub position: DVec3,
    pub direction: i8,
    pub max_thrust: f64,
    pub weight_g: f64,
    /// Winding resistance (effective, including ESC/wiring) in ohms.
    #[serde(default = "default_motor_resistance")]
    pub resistance_ohm: f64,
    /// Rotor + prop moment of inertia about the shaft, kg*m^2.
    #[serde(default = "default_rotor_inertia")]
    pub rotor_inertia_kg_m2: f64,
    /// No-load current (bearing/iron losses), amps.
    #[serde(default = "default_idle_current")]
    pub idle_current_a: f64,
}

fn default_motor_resistance() -> f64 {
    0.3
}

fn default_rotor_inertia() -> f64 {
    2e-6
}

fn default_idle_current() -> f64 {
    0.3
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct PropConfig {
    pub diameter_m: f64,
    pub pitch: f64,
    pub blade_count: u32,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct BatteryConfig {
    pub cell_count: u32,
    pub capacity_mah: f64,
    pub c_rating: f64,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct EscConfig {
    pub deadband: f64,
    pub min_throttle: f64,
    pub max_throttle: f64,
    pub throttle_curve: f64,
    pub response_time: f64,
}

impl Default for EscConfig {
    fn default() -> Self {
        Self {
            deadband: 0.02,
            min_throttle: 0.05,
            max_throttle: 1.0,
            throttle_curve: 1.0,
            response_time: 0.02,
        }
    }
}

/// FPV camera image format. Fixed formats render letterboxed/pillarboxed
/// within the canvas; `Screen` fills the window at its native aspect.
#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize, Default)]
pub enum CameraFormat {
    #[default]
    #[serde(rename = "screen")]
    Screen,
    #[serde(rename = "4:3")]
    FourThree,
    #[serde(rename = "16:9")]
    SixteenNine,
}

/// FPV camera configuration (visual only; no effect on physics).
#[derive(Debug, Clone, Copy, PartialEq, Serialize, Deserialize)]
pub struct CameraConfig {
    /// Field of view in degrees.
    #[serde(default = "default_camera_fov_deg")]
    pub fov_deg: f64,
    /// Image format / aspect ratio.
    #[serde(default)]
    pub format: CameraFormat,
    /// Mounting tilt above the body's forward axis, in degrees. Racing
    /// builds run steep (30-50°), cinematic rigs shallow (~10°).
    #[serde(default = "default_camera_angle_deg")]
    pub angle_deg: f64,
}

fn default_camera_fov_deg() -> f64 {
    120.0
}

fn default_camera_angle_deg() -> f64 {
    30.0
}

impl Default for CameraConfig {
    fn default() -> Self {
        Self {
            fov_deg: default_camera_fov_deg(),
            format: CameraFormat::default(),
            angle_deg: default_camera_angle_deg(),
        }
    }
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct FrameConfig {
    pub wheelbase_m: f64,
    pub arm_length_m: f64,
    pub weight_g: f64,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct DroneConfig {
    pub name: String,
    pub frame: FrameConfig,
    pub motors: Vec<MotorConfig>,
    pub props: PropConfig,
    pub battery: BatteryConfig,
    pub esc: EscConfig,
    pub total_mass_g: f64,
    pub drag_coefficient: f64,
    pub cross_sectional_area: f64,
    /// Optional per-body-axis drag reference areas [x=right, y=forward,
    /// z=up] in m^2 (frontal, side, top-down silhouettes). When absent the
    /// drag model falls back to cross_sectional_area scaled by the edge-on
    /// fraction for x/y.
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub drag_areas_m2: Option<[f64; 3]>,
    /// Constant draw of FC + RX + VTX in watts.
    #[serde(default = "default_avionics_power")]
    pub avionics_power_w: f64,
    #[serde(default)]
    pub fc: FcConfig,
    /// FPV camera lens/format (visual only).
    #[serde(default)]
    pub camera: CameraConfig,
}

fn default_avionics_power() -> f64 {
    3.0
}

impl DroneConfig {
    pub fn total_mass_kg(&self) -> f64 {
        self.total_mass_g / 1000.0
    }

    /// Resting CoG height above the ground surface: the frame stands on its
    /// bottom plate/arms, so the CoG sits about half a body height up.
    /// Matches the renderer's body proportions (body height = 0.12 *
    /// wheelbase), so every craft visually rests ON a hard surface instead
    /// of sinking into it.
    pub fn resting_cog_height_m(&self) -> f64 {
        self.frame.wheelbase_m * 0.06
    }

    pub fn moment_of_inertia(&self) -> DVec3 {
        // Motors as point masses at their arm positions.
        let mut moi = DVec3::ZERO;
        let mut motor_mass_kg = 0.0;
        for motor in &self.motors {
            let m = motor.weight_g / 1000.0;
            motor_mass_kg += m;
            let p = motor.position;
            moi.x += m * (p.y * p.y + p.z * p.z);
            moi.y += m * (p.x * p.x + p.z * p.z);
            moi.z += m * (p.x * p.x + p.y * p.y);
        }

        // Remaining mass (frame, battery, FC stack) as a flat disc spanning
        // half the arm length, centered on the body.
        let central_mass_kg = (self.total_mass_kg() - motor_mass_kg).max(0.0);
        let r = self.frame.arm_length_m * 0.5;
        moi.x += central_mass_kg * r * r / 4.0;
        moi.y += central_mass_kg * r * r / 4.0;
        moi.z += central_mass_kg * r * r / 2.0;

        moi
    }
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct MotorState {
    pub current_rpm: f64,
    pub target_rpm: f64,
    pub thrust: f64,
    pub current_draw_a: f64,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct DroneState {
    pub position: DVec3,
    pub orientation: DQuat,
    pub linear_velocity: DVec3,
    pub angular_velocity: DVec3,
    pub motors: Vec<MotorState>,
    pub battery_voltage: f64,
    pub battery_remaining_mah: f64,
    /// Total pack current (motors + avionics), amps.
    #[serde(default)]
    pub battery_current_a: f64,
    pub armed: bool,
    pub on_ground: bool,
    /// Set on a hard impact; the FC disarms and stays down until re-armed.
    #[serde(default)]
    pub crashed: bool,
    /// Current stabilization mode (from aux1).
    #[serde(default)]
    pub flight_mode: FlightMode,
    /// Whether airmode is currently active (config && aux2).
    #[serde(default = "default_true")]
    pub airmode: bool,
    /// God mode: impacts never crash/disarm and the pack's state of charge
    /// is frozen (sag from instantaneous current still applies). User
    /// intent, not flight state: survives reset() and arm().
    #[serde(default)]
    pub god_mode: bool,
    /// Turtle (flip-over-after-crash) mode: while armed, sticks spin one
    /// motor pair in reverse to flip an upside-down craft. Transient (off
    /// after reset()).
    #[serde(default)]
    pub turtle_mode: bool,
}

fn default_true() -> bool {
    true
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct Vec3Repr {
    pub x: f64,
    pub y: f64,
    pub z: f64,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct QuatRepr {
    pub x: f64,
    pub y: f64,
    pub z: f64,
    pub w: f64,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct DroneStateRepr {
    pub position: Vec3Repr,
    pub orientation: QuatRepr,
    pub linear_velocity: Vec3Repr,
    pub angular_velocity: Vec3Repr,
    pub motors: Vec<MotorState>,
    pub battery_voltage: f64,
    pub battery_remaining_mah: f64,
    pub battery_current_a: f64,
    pub armed: bool,
    pub on_ground: bool,
    pub crashed: bool,
    pub flight_mode: FlightMode,
    pub airmode: bool,
    pub god_mode: bool,
    pub turtle_mode: bool,
}

impl DroneState {
    pub fn to_repr(&self) -> DroneStateRepr {
        DroneStateRepr {
            position: Vec3Repr {
                x: self.position.x,
                y: self.position.y,
                z: self.position.z,
            },
            orientation: QuatRepr {
                x: self.orientation.x,
                y: self.orientation.y,
                z: self.orientation.z,
                w: self.orientation.w,
            },
            linear_velocity: Vec3Repr {
                x: self.linear_velocity.x,
                y: self.linear_velocity.y,
                z: self.linear_velocity.z,
            },
            angular_velocity: Vec3Repr {
                x: self.angular_velocity.x,
                y: self.angular_velocity.y,
                z: self.angular_velocity.z,
            },
            motors: self.motors.clone(),
            battery_voltage: self.battery_voltage,
            battery_remaining_mah: self.battery_remaining_mah,
            battery_current_a: self.battery_current_a,
            armed: self.armed,
            on_ground: self.on_ground,
            crashed: self.crashed,
            flight_mode: self.flight_mode,
            airmode: self.airmode,
            god_mode: self.god_mode,
            turtle_mode: self.turtle_mode,
        }
    }
}

impl Default for DroneState {
    fn default() -> Self {
        Self {
            position: DVec3::ZERO,
            orientation: DQuat::IDENTITY,
            linear_velocity: DVec3::ZERO,
            angular_velocity: DVec3::ZERO,
            motors: Vec::new(),
            battery_voltage: 0.0,
            battery_remaining_mah: 0.0,
            battery_current_a: 0.0,
            armed: false,
            on_ground: true,
            crashed: false,
            flight_mode: FlightMode::default(),
            airmode: true,
            god_mode: false,
            turtle_mode: false,
        }
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    /// Old JSON configs predate the camera section; they must still parse,
    /// falling back to the default 120 deg / screen-fill camera.
    #[test]
    fn test_config_without_camera_key_uses_defaults() {
        let config = crate::presets::micro_whoop::create_micro_whoop_config();
        let mut json = serde_json::to_value(&config).unwrap();
        assert!(
            json.as_object_mut().unwrap().remove("camera").is_some(),
            "serialized config should contain a camera key"
        );
        let parsed: DroneConfig = serde_json::from_value(json).unwrap();
        assert_eq!(parsed.camera, CameraConfig::default());
        assert_eq!(parsed.camera.fov_deg, 120.0);
        assert_eq!(parsed.camera.format, CameraFormat::Screen);
    }

    /// The format enum round-trips through its human-readable JSON names.
    #[test]
    fn test_camera_format_serde_names() {
        let json = r#"{ "fov_deg": 95.0, "format": "4:3" }"#;
        let cam: CameraConfig = serde_json::from_str(json).unwrap();
        assert_eq!(cam.format, CameraFormat::FourThree);
        assert_eq!(cam.fov_deg, 95.0);
        assert_eq!(
            serde_json::to_string(&CameraFormat::SixteenNine).unwrap(),
            "\"16:9\""
        );
        assert_eq!(
            serde_json::to_string(&CameraFormat::Screen).unwrap(),
            "\"screen\""
        );
    }
}
