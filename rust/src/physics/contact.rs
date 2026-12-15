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

use super::realistic::RealisticPhysics;
use crate::config;
use crate::drone::DroneState;
use glam::DVec3;

impl RealisticPhysics {
    /// Resolve contact with the terrain surface: crash on hard touchdown,
    /// bounce or dead-stop the motion into the surface, Coulomb friction on
    /// the slide, and a righting spring that settles the craft onto the
    /// slope (or turtled onto it when inverted). The CoG rests a frame-
    /// proportional height above the surface (the craft stands on its
    /// bottom plate/arms), so it visually sits ON hard ground — the launch
    /// slab made the old CoG-on-the-surface convention read as sunken.
    /// Contact strength scales with how much weight actually rests on the
    /// ground, so a throttled-up quad lifts off unhindered.
    pub(in crate::physics) fn apply_ground_contact(&mut self, dt: f64) {
        // Gather penetrating contact points (world frame).
        struct Contact {
            r: DVec3, // CoG -> contact point, world frame
            n: DVec3, // surface normal
            prop: Option<usize>,
            splash: bool,
        }
        let rot = self.state.orientation;
        let mut contacts: Vec<Contact> = Vec::new();
        let mut max_depth = 0.0_f64;
        // Deepest world-collider push (normal * depth) for the positional
        // correction; terrain corrects vertically, colliders along their
        // own normal (think hovering against a wall or resting on a roof).
        let mut collider_push = DVec3::ZERO;
        for p in &self.contact_points {
            let r = rot * p.pos;
            let world = self.state.position + r;
            if let Some(ground) = self.terrain.contact_ground(&self.world_colliders,world) {
                let surface = if self.terrain.surface_h.is_empty() {
                    ground
                } else {
                    ground.max(self.terrain.splash_level_at(world.x, world.y))
                };
                let depth = surface - world.z;
                if depth > 0.0 {
                    max_depth = max_depth.max(depth);
                    // Splash when the contact hits terrain that is under the
                    // effective water surface at this (x, y): either the global
                    // ocean (ground < water_level_m) or an inland lake whose own
                    // surface_z is above the terrain floor at that point.
                    let splash_level = self.terrain.splash_level_at(world.x, world.y);
                    contacts.push(Contact {
                        r,
                        n: self.terrain.normal_at(world.x, world.y),
                        prop: p.prop,
                        splash: ground < splash_level,
                    });
                }
            }
            if let Some(hit) =
                self.world_colliders.point_hit(world, crate::colliders::POINT_SKIN_M)
            {
                // Impulses engage anywhere inside the skin (so wires catch),
                // but the positional push only resolves true surface
                // penetration — a resting craft sits ON the shape, not
                // hovering a skin above it.
                let push = (hit.depth - crate::colliders::POINT_SKIN_M).max(0.0);
                if push > collider_push.length() {
                    collider_push = hit.normal * push;
                }
                contacts.push(Contact { r, n: hit.normal, prop: p.prop, splash: false });
            }
        }
        if contacts.is_empty() {
            self.state.on_ground = false;
            return;
        }

        let touchdown = !self.state.on_ground;
        self.state.on_ground = true;

        let mass = self.config.total_mass_kg();
        let moi = self.config.moment_of_inertia();
        // Point velocity and the world-frame inverse-inertia map; angular
        // velocity lives in the body frame, impulses arrive in world frame.
        let omega_world = rot * self.state.angular_velocity;
        let inv_inertia_world = |v: DVec3| {
            let b = rot.inverse() * v;
            rot * DVec3::new(b.x / moi.x, b.y / moi.y, b.z / moi.z)
        };

        let vel = self.state.linear_velocity;
        let up = rot * DVec3::Z;
        // Worst point-impact speed into its surface decides crash/bounce;
        // a flat drop and a one-corner clip both read correctly.
        let impact = contacts
            .iter()
            .map(|c| -(vel + omega_world.cross(c.r)).dot(c.n))
            .fold(0.0_f64, f64::max);

        // A turtle flip tumbles the craft on purpose — don't re-crash it.
        // Water is unforgiving either way: any splashdown (ground below the
        // water table) drowns the electronics.
        let turtling = self.state.turtle_mode && self.state.armed;
        let splash = contacts.iter().any(|c| c.splash);
        if touchdown && !self.state.god_mode {
            // Crash energy is the speed *into* the surface (closing speed along
            // the contact normal), not raw total speed — a fast, level skim that
            // merely grazes terrain has near-zero closing speed and should
            // survive, while a head-on hit still registers a high `impact`.
            let hard_normal = impact > CRASH_IMPACT_SPEED;
            let props_first =
                up.dot(contacts[0].n) < CRASH_TILT_UP_Z && vel.length() > CRASH_TILT_MIN_SPEED;
            if splash || (!turtling && (hard_normal || props_first)) {
                self.state.crashed = true;
                self.state.armed = false;
            }
        }

        // A spinning prop that strikes the surface chips: damage scales with
        // how hard the rim point hit, and bites only when the rotor carries
        // real rpm (a parked prop touching grass is fine).
        if !self.state.god_mode {
            for c in &contacts {
                let Some(i) = c.prop else { continue };
                let strike = -(vel + omega_world.cross(c.r)).dot(c.n);
                if strike <= PROP_STRIKE_MIN_SPEED {
                    continue;
                }
                let max_rpm = self.config.battery.cell_count as f64
                    * self.config.motors[i].kv
                    * config::BATTERY_NOMINAL_VOLTAGE_PER_CELL;
                let spinning = self.state.motors[i].current_rpm > 0.1 * max_rpm.max(1.0);
                if spinning {
                    let dmg = &mut self.state.prop_damage[i];
                    *dmg = (*dmg + (strike - PROP_STRIKE_MIN_SPEED) * PROP_STRIKE_DAMAGE_PER_M_S)
                        .min(1.0);
                }
            }
        }

        // Sequential impulses: kill each point's velocity into the surface
        // (with a small bounce on hard hits) and apply Coulomb friction at
        // the point. Off-center impulses torque the body, so the craft tips
        // onto its support polygon, rocks, and settles — no righting spring.
        let powered = self.state.armed && !self.state.crashed;
        let mu = if powered { GROUND_FRICTION_MU } else { GROUND_FRICTION_MU_TUMBLE };
        let restitution = if impact > GROUND_BOUNCE_MIN_SPEED { GROUND_RESTITUTION } else { 0.0 };
        let apply_impulse = |state: &mut DroneState, r: DVec3, j: DVec3| {
            state.linear_velocity += j / mass;
            let dw = inv_inertia_world(r.cross(j));
            state.angular_velocity += rot.inverse() * dw;
        };
        for _ in 0..CONTACT_SOLVER_ITERATIONS {
            for c in &contacts {
                let omega_w = rot * self.state.angular_velocity;
                let v_pt = self.state.linear_velocity + omega_w.cross(c.r);
                let v_n = v_pt.dot(c.n);
                if v_n < 0.0 {
                    let ang = inv_inertia_world(c.r.cross(c.n)).cross(c.r);
                    let k_n = 1.0 / mass + c.n.dot(ang);
                    let j_n = -(1.0 + restitution) * v_n / k_n;
                    apply_impulse(&mut self.state, c.r, c.n * j_n);

                    // Friction clamped by the Coulomb cone of this impulse.
                    let omega_w = rot * self.state.angular_velocity;
                    let v_pt = self.state.linear_velocity + omega_w.cross(c.r);
                    let v_t = v_pt - c.n * v_pt.dot(c.n);
                    let t_speed = v_t.length();
                    if t_speed > 1e-9 {
                        let t = -v_t / t_speed;
                        let ang_t = inv_inertia_world(c.r.cross(t)).cross(c.r);
                        let k_t = 1.0 / mass + t.dot(ang_t);
                        let j_t = (t_speed / k_t).min(mu * j_n);
                        apply_impulse(&mut self.state, c.r, t * j_t);
                    }
                }
            }
        }

        // Unpowered slides plough: the frame snags the dirt instead of
        // gliding, stopping a crash slide within a few meters.
        if !powered {
            let n0 = contacts[0].n;
            let v = self.state.linear_velocity;
            let v_t = v - n0 * v.dot(n0);
            self.state.linear_velocity -= v_t * (GROUND_PLOUGH_PER_S * dt).min(1.0);
        }

        // Positional correction: lift straight out by the deepest remaining
        // terrain penetration (so a resting craft sits exactly on the
        // surface), plus the deepest world-collider push along its normal.
        self.state.position.z += max_depth;
        self.state.position += collider_push;
    }
}
