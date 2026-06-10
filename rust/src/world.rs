use glam::{DQuat, DVec3};
use serde::{Deserialize, Serialize};

use crate::drone::DroneState;

/// Fraction of an impact's normal speed kept after bouncing off a gate.
const GATE_RESTITUTION: f64 = 0.35;
/// Tangential speed kept while scraping along the gate tube.
const GATE_TANGENTIAL_KEEP: f64 = 0.6;
/// Normal impact speed against a gate that counts as a crash.
const GATE_CRASH_SPEED: f64 = 3.0;

/// A race gate: a torus in the physics frame (x east, y north, z up).
/// With `yaw_rad = 0` the opening faces +y; the ring lies in the x-z plane,
/// rotated about world z by `yaw_rad`.
#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct Gate {
    pub center: DVec3,
    pub yaw_rad: f64,
    /// Major radius: gate center to the middle of the tube.
    pub radius_m: f64,
    /// Minor radius: thickness of the tube itself.
    pub tube_radius_m: f64,
}

/// Static world geometry shared by every drone in the simulation.
#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct World {
    pub gates: Vec<Gate>,
}

impl World {
    pub fn default_track() -> Self {
        let gate = |x: f64, y: f64, z: f64| Gate {
            center: DVec3::new(x, y, z),
            yaw_rad: std::f64::consts::FRAC_PI_2,
            radius_m: 1.5,
            tube_radius_m: 0.08,
        };
        Self {
            gates: vec![gate(10.0, 0.0, 3.0), gate(20.0, -10.0, 4.0), gate(15.0, 8.0, 2.5)],
        }
    }

    /// Resolve collisions between a drone (a sphere of `drone_radius`) and
    /// every gate tube: push out of penetration, bounce the normal velocity,
    /// scrub the tangential one. Returns true when the hit was hard enough
    /// to count as a crash; the caller disarms.
    pub fn resolve_collisions(&self, state: &mut DroneState, drone_radius: f64) -> bool {
        let mut crashed = false;
        for gate in &self.gates {
            let rot = DQuat::from_rotation_z(gate.yaw_rad);
            let p = rot.inverse() * (state.position - gate.center);

            // Closest point on the ring circle (local x-z plane).
            let ring_dist = (p.x * p.x + p.z * p.z).sqrt();
            let radial = if ring_dist > 1e-9 {
                DVec3::new(p.x / ring_dist, 0.0, p.z / ring_dist)
            } else {
                DVec3::X
            };
            let ring_point = radial * gate.radius_m;
            let to_drone = p - ring_point;
            let dist = to_drone.length();
            let contact_radius = gate.tube_radius_m + drone_radius;
            if dist >= contact_radius {
                continue;
            }

            // Degenerate center hit: push along the ring's radial direction.
            let normal = if dist > 1e-9 { to_drone / dist } else { radial };
            let pushed = ring_point + normal * contact_radius;
            state.position = gate.center + rot * pushed;

            let v = rot.inverse() * state.linear_velocity;
            let v_n = v.dot(normal);
            if v_n < 0.0 {
                if -v_n > GATE_CRASH_SPEED {
                    crashed = true;
                }
                let v_t = v - normal * v_n;
                state.linear_velocity =
                    rot * (v_t * GATE_TANGENTIAL_KEEP - normal * v_n * GATE_RESTITUTION);
            }
        }
        if crashed {
            state.crashed = true;
        }
        crashed
    }
}

impl Default for World {
    fn default() -> Self {
        Self::default_track()
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    fn world_with_gate() -> World {
        World {
            gates: vec![Gate {
                center: DVec3::new(10.0, 0.0, 3.0),
                yaw_rad: 0.0, // opening faces +y, ring in the x-z plane
                radius_m: 1.5,
                tube_radius_m: 0.08,
            }],
        }
    }

    fn state_at(pos: DVec3, vel: DVec3) -> DroneState {
        DroneState {
            position: pos,
            linear_velocity: vel,
            ..DroneState::default()
        }
    }

    #[test]
    fn test_flying_through_center_is_clear() {
        let world = world_with_gate();
        let mut state = state_at(DVec3::new(10.0, 0.0, 3.0), DVec3::new(0.0, 5.0, 0.0));
        let crashed = world.resolve_collisions(&mut state, 0.05);
        assert!(!crashed);
        assert_eq!(state.position, DVec3::new(10.0, 0.0, 3.0));
        assert_eq!(state.linear_velocity, DVec3::new(0.0, 5.0, 0.0));
    }

    #[test]
    fn test_penetration_is_pushed_out() {
        let world = world_with_gate();
        // 5 cm inside the tube circle at the top of the ring (x-z plane).
        let mut state = state_at(DVec3::new(10.0, 0.0, 4.45), DVec3::ZERO);
        world.resolve_collisions(&mut state, 0.05);
        let to_ring = state.position - DVec3::new(10.0, 0.0, 4.5);
        assert!(
            (to_ring.length() - 0.13).abs() < 1e-9,
            "should rest on the contact shell, at {to_ring:?}"
        );
    }

    #[test]
    fn test_slow_touch_bounces_without_crash() {
        let world = world_with_gate();
        let mut state = state_at(
            DVec3::new(10.0, -0.1, 4.45),
            DVec3::new(0.0, 1.0, 0.5), // drifting up into the tube from below
        );
        // Move so we actually contact: place right at the tube.
        state.position = DVec3::new(10.0, 0.0, 4.40);
        let crashed = world.resolve_collisions(&mut state, 0.05);
        assert!(!crashed, "a 0.5 m/s graze is not a crash");
        assert!(state.linear_velocity.z <= 0.0, "normal velocity should reflect");
    }

    #[test]
    fn test_fast_hit_crashes() {
        let world = world_with_gate();
        let mut state = state_at(
            DVec3::new(10.0, 0.0, 4.40),
            DVec3::new(0.0, 0.0, 8.0), // slamming up into the tube
        );
        let crashed = world.resolve_collisions(&mut state, 0.05);
        assert!(crashed);
        assert!(state.crashed);
        assert!(
            state.linear_velocity.z < 0.0 && state.linear_velocity.z > -8.0,
            "bounce keeps only part of the speed, got {}",
            state.linear_velocity.z
        );
    }

    #[test]
    fn test_yawed_gate_collides_in_world_frame() {
        let mut world = world_with_gate();
        world.gates[0].yaw_rad = std::f64::consts::FRAC_PI_2; // opening now faces -x
        // Top of the rotated ring is still straight above the center.
        let mut state = state_at(DVec3::new(10.0, 0.0, 4.45), DVec3::ZERO);
        world.resolve_collisions(&mut state, 0.05);
        let to_ring = state.position - DVec3::new(10.0, 0.0, 4.5);
        assert!((to_ring.length() - 0.13).abs() < 1e-9, "pushed to shell: {to_ring:?}");
    }
}
