pub const PHYSICS_TICK_HZ: f64 = 1000.0;
pub const RIGID_BODY_TICK_HZ: f64 = 200.0;
pub const RENDER_FPS: f64 = 60.0;
pub const GRAVITY: f64 = 9.81;
pub const AIR_DENSITY: f64 = 1.225;
pub const GROUND_EFFECT_DISTANCE: f64 = 0.15;
pub const GROUND_EFFECT_FACTOR: f64 = 1.25;
pub const LINEAR_DRAG_COEFF: f64 = 0.1;
pub const QUADRATIC_DRAG_COEFF: f64 = 0.01;
pub const MOTOR_RESPONSE_TIME: f64 = 0.02;
/// Exponential decay time constant for angular velocity (rotational aero drag).
/// Sets the terminal rotation rate: omega_max = alpha * tau.
pub const ANGULAR_DAMPING_TIME_CONSTANT: f64 = 0.02;
pub const BATTERY_NOMINAL_VOLTAGE_PER_CELL: f64 = 3.7;
pub const BATTERY_FULL_VOLTAGE_PER_CELL: f64 = 4.2;
pub const BATTERY_EMPTY_VOLTAGE_PER_CELL: f64 = 3.3;
pub const BATTERY_INTERNAL_RESISTANCE_PER_CELL: f64 = 0.015;
