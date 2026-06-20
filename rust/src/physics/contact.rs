//! Ground-contact, crash and prop-strike constants for the realistic physics
//! model. Unlike the aero coefficients (see [`super::aero`]) these are physical
//! / behavioural constants rather than blackbox-fitted calibration placeholders,
//! so they stay as module consts rather than a tunable struct.
//!
//! The contact-resolution logic itself (`apply_ground_contact`) lives on
//! `RealisticPhysics` in `realistic.rs`; it reads these via `contact::NAME`.

// Ground contact model. The terrain heightfield is the dirt/concrete
// surface; a resting craft holds its CoG resting_cog_height_m above it.
/// Coulomb friction coefficient against the ground (grass-ish).
pub(in crate::physics) const GROUND_FRICTION_MU: f64 = 0.7;
/// Effective friction once the craft is down and not under power: a crashed
/// quad doesn't glide on its belly, the arms and props dig into the dirt.
pub(in crate::physics) const GROUND_FRICTION_MU_TUMBLE: f64 = 1.6;
/// Velocity-proportional "ploughing" drag (1/s) for an unpowered slide:
/// models the frame snagging the ground; on top of Coulomb friction this
/// stops a 12 m/s crash slide within a few meters instead of ten.
pub(in crate::physics) const GROUND_PLOUGH_PER_S: f64 = 2.5;
/// Fraction of vertical speed kept on a hard bounce.
pub(in crate::physics) const GROUND_RESTITUTION: f64 = 0.25;
/// Impacts slower than this don't bounce at all.
pub(in crate::physics) const GROUND_BOUNCE_MIN_SPEED: f64 = 1.0;
/// Speed into the surface that counts as a crash (~0.6 m drop).
pub(in crate::physics) const CRASH_IMPACT_SPEED: f64 = 3.5;
/// Touching down tilted past ~72 deg means the props hit first.
pub(in crate::physics) const CRASH_TILT_UP_Z: f64 = 0.3;
pub(in crate::physics) const CRASH_TILT_MIN_SPEED: f64 = 1.0;
/// Sequential-impulse sweeps over the contact set per physics step. The
/// contacts couple through the body, so a few passes settle the residuals.
pub(in crate::physics) const CONTACT_SOLVER_ITERATIONS: usize = 4;
/// A spinning prop rim striking faster than this starts chipping.
pub(in crate::physics) const PROP_STRIKE_MIN_SPEED: f64 = 2.0;
/// Damage fraction accumulated per m/s of strike speed beyond the threshold:
/// a 5 m/s prop-first hit wrecks the prop, a slow graze only chips it. The
/// damage fraction then feeds the motor model's thrust and drag-torque
/// coefficients (thrust ∝ (1-d)^3), so RPM/current/yaw all follow — it is no
/// longer a linear post-hoc thrust multiplier.
pub(in crate::physics) const PROP_STRIKE_DAMAGE_PER_M_S: f64 = 0.25;

/// Ground-effect height offset: keeps the prop-disc height estimate
/// (CoG height minus this) at dirt level for a resting craft, across all
/// frame classes.
pub(in crate::physics) const FRAME_HALF_HEIGHT_M: f64 = 0.02;
