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

    // ── TPA (throttle PID attenuation) ─────────────────────────────────────
    /// TPA rate: fraction of D attenuation at full throttle (0 = disabled).
    /// BF default: 0.65. At throttle > tpa_breakpoint, D is multiplied by
    /// `1 - tpa_rate * (throttle - breakpoint) / (1 - breakpoint)`.
    #[serde(default = "default_tpa_rate")]
    pub tpa_rate: f64,
    /// Throttle (0-1 normalized) above which TPA starts attenuating D.
    /// BF default: 1250 µs on a 1000-2000 scale → 0.25 normalized.
    #[serde(default = "default_tpa_breakpoint")]
    pub tpa_breakpoint: f64,

    // ── Anti-gravity ────────────────────────────────────────────────────────
    /// Anti-gravity gain (BF units, same scale as PID I gain numbers).
    /// During fast throttle changes the I-term is boosted by this factor
    /// applied to the smoothed throttle-derivative. 0 = disabled.
    /// BF default: 80.
    #[serde(default = "default_anti_gravity_gain")]
    pub anti_gravity_gain: f64,

    // ── D-min ("damped light") ──────────────────────────────────────────────
    /// D-min for roll as a fraction of the configured D gain (0 = disabled,
    /// i.e. full D always). When active D interpolates from d_min_roll*D
    /// toward D based on gyro/setpoint activity. BF default: ~35 when D=40.
    /// Expressed as a fraction here so the relationship scales with D tuning.
    #[serde(default = "default_d_min_ratio")]
    pub d_min_roll: f64,
    /// D-min for pitch (same semantics as d_min_roll).
    #[serde(default = "default_d_min_ratio")]
    pub d_min_pitch: f64,
    /// D-min gyro gain: how strongly gyro activity boosts D toward full.
    /// BF dMinGyroGain default ≈ 37. Lowering = D stays near d_min more.
    #[serde(default = "default_d_min_gyro_gain")]
    pub d_min_gyro_gain: f64,
    /// D-min advance: how strongly setpoint velocity boosts D (anticipates
    /// stick inputs). BF dMinSetpointGain default ≈ 20.
    #[serde(default = "default_d_min_advance")]
    pub d_min_advance: f64,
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

fn default_tpa_rate() -> f64 {
    0.0 // disabled by default so existing tunes are untouched
}

fn default_tpa_breakpoint() -> f64 {
    0.25 // 1250 µs on BF 1000-2000 µs scale
}

fn default_anti_gravity_gain() -> f64 {
    0.0 // disabled by default
}

fn default_d_min_ratio() -> f64 {
    0.0 // 0 = feature disabled (D always at full configured value)
}

fn default_d_min_gyro_gain() -> f64 {
    37.0
}

fn default_d_min_advance() -> f64 {
    20.0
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
            tpa_rate: default_tpa_rate(),
            tpa_breakpoint: default_tpa_breakpoint(),
            anti_gravity_gain: default_anti_gravity_gain(),
            d_min_roll: default_d_min_ratio(),
            d_min_pitch: default_d_min_ratio(),
            d_min_gyro_gain: default_d_min_gyro_gain(),
            d_min_advance: default_d_min_advance(),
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
    /// Active-braking strength: 0 = coast, 1 = hard brake.
    /// When the ESC is spinning down (commanded < slewed), a braking=1 ESC
    /// applies an extra pull-down proportional to the speed error, shortening
    /// the spin-down time beyond what passive coast allows.
    #[serde(default)]
    pub braking: f64,
}

impl Default for EscConfig {
    fn default() -> Self {
        Self {
            deadband: 0.02,
            min_throttle: 0.05,
            max_throttle: 1.0,
            throttle_curve: 1.0,
            response_time: 0.02,
            braking: 0.0,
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

/// One point of the drone's collision hull, in the body frame. `prop` names
/// the motor index when the point sits on that prop's disc rim, so contact
/// resolution knows a prop (not the frame) took the hit.
#[derive(Debug, Clone, Copy)]
pub struct ContactPoint {
    pub pos: DVec3,
    pub prop: Option<usize>,
}

impl DroneConfig {
    pub fn total_mass_kg(&self) -> f64 {
        self.total_mass_g / 1000.0
    }

    /// Body collision box full extents [w right, d forward, h up], solved
    /// from the per-axis drag silhouettes when present (ax = d*h, ay = w*h,
    /// az = w*d), clamped to frame-plausible proportions. The drag model and
    /// the contact hull describe the same physical body.
    pub fn body_box_m(&self) -> DVec3 {
        let wb = self.frame.wheelbase_m;
        let (w, d, h) = match self.drag_areas_m2 {
            Some([ax, ay, az]) if ax > 0.0 && ay > 0.0 && az > 0.0 => {
                ((ay * az / ax).sqrt(), (ax * az / ay).sqrt(), (ax * ay / az).sqrt())
            }
            _ => (wb * 0.85, wb * 0.85, wb * 0.12),
        };
        DVec3::new(
            w.clamp(wb * 0.3, wb * 1.4),
            d.clamp(wb * 0.3, wb * 1.4),
            h.clamp(wb * 0.08, wb * 0.6),
        )
    }

    /// The collision hull as contact points: the 8 corners of the body box
    /// plus 4 rim points per prop disc (at the motor position, prop radius).
    /// Ground/world contact resolves against these, so the craft rests on
    /// its lowest real points, levers over its arms in turtle mode, and
    /// knows which prop struck what.
    pub fn contact_points(&self) -> Vec<ContactPoint> {
        let half = self.body_box_m() / 2.0;
        let mut pts = Vec::with_capacity(8 + self.motors.len() * 4);
        for sx in [-1.0, 1.0] {
            for sy in [-1.0, 1.0] {
                for sz in [-1.0, 1.0] {
                    pts.push(ContactPoint {
                        pos: DVec3::new(half.x * sx, half.y * sy, half.z * sz),
                        prop: None,
                    });
                }
            }
        }
        let r = self.props.diameter_m / 2.0;
        for (i, motor) in self.motors.iter().enumerate() {
            for k in 0..4 {
                let a = k as f64 * std::f64::consts::FRAC_PI_2;
                pts.push(ContactPoint {
                    pos: motor.position + DVec3::new(a.cos() * r, a.sin() * r, 0.0),
                    prop: Some(i),
                });
            }
        }
        pts
    }

    /// Resting CoG height above flat ground: how far the lowest contact
    /// point (body-box bottom or a prop rim) hangs below the CoG when the
    /// craft sits level. Derived from the contact hull, not a magic number.
    pub fn resting_cog_height_m(&self) -> f64 {
        self.contact_points()
            .iter()
            .map(|p| -p.pos.z)
            .fold(0.0, f64::max)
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
    /// Per-prop damage, 0 (pristine) to 1 (destroyed). A spinning prop that
    /// strikes the ground or world geometry chips; damage drops the prop's
    /// thrust AND drag-torque coefficients inside the motor model
    /// (thrust ∝ (1-d)^3), so RPM/current/yaw all respond. reset() fits fresh
    /// props; re-arming after a crash does not.
    #[serde(default)]
    pub prop_damage: [f64; 4],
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
    pub prop_damage: [f64; 4],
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
            prop_damage: self.prop_damage,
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
            prop_damage: [0.0; 4],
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

    /// The body box inverts the drag silhouettes: ax = d*h, ay = w*h,
    /// az = w*d must hold for the solved extents (within the clamps).
    #[test]
    fn test_body_box_solves_drag_areas() {
        let config = crate::presets::micro_whoop::create_micro_whoop_config();
        let [ax, ay, az] = config.drag_areas_m2.unwrap();
        let b = config.body_box_m();
        assert!((b.y * b.z - ax).abs() < 1e-9, "d*h must equal ax");
        assert!((b.x * b.z - ay).abs() < 1e-9, "w*h must equal ay");
        assert!((b.x * b.y - az).abs() < 1e-9, "w*d must equal az");
        // And the proportions are frame-plausible for a 65 mm whoop.
        assert!(b.x > 0.03 && b.x < 0.09, "width {b:?}");
        assert!(b.z > 0.01 && b.z < 0.04, "height {b:?}");
    }

    /// Contact hull: 8 box corners + 4 rim points per prop, and the resting
    /// height is exactly how far the lowest point hangs below the CoG.
    #[test]
    fn test_contact_points_and_resting_height() {
        let config = crate::presets::micro_whoop::create_micro_whoop_config();
        let pts = config.contact_points();
        assert_eq!(pts.len(), 8 + 4 * 4);
        assert_eq!(pts.iter().filter(|p| p.prop.is_some()).count(), 16);
        let lowest = pts.iter().map(|p| -p.pos.z).fold(0.0, f64::max);
        assert!((config.resting_cog_height_m() - lowest).abs() < 1e-12);
        // Motors sit in the CoG plane, so the box bottom is the lowest point.
        assert!((lowest - config.body_box_m().z / 2.0).abs() < 1e-12);
    }
}
