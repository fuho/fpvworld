use glam::{DQuat, DVec3};
use serde::{Deserialize, Serialize};

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct MotorConfig {
    pub kv: f64,
    pub position: DVec3,
    pub direction: i8,
    pub max_thrust: f64,
    pub weight_g: f64,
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
    pub total_mass_g: f64,
    pub drag_coefficient: f64,
    pub cross_sectional_area: f64,
}

impl DroneConfig {
    pub fn total_mass_kg(&self) -> f64 {
        self.total_mass_g / 1000.0
    }

    pub fn moment_of_inertia(&self) -> DVec3 {
        let mass = self.total_mass_kg();
        let arm = self.frame.arm_length_m;
        DVec3::new(
            mass * arm * arm / 3.0,
            mass * arm * arm / 3.0,
            mass * arm * arm / 6.0,
        )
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
    pub armed: bool,
    pub on_ground: bool,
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
    pub armed: bool,
    pub on_ground: bool,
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
            armed: self.armed,
            on_ground: self.on_ground,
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
            armed: false,
            on_ground: true,
        }
    }
}
