use std::rc::Rc;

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

/// Rolling-hill components: (amplitude m, wavelength m, direction rad, phase).
/// Slopes stay mostly under ~30 deg so friction can hold a landed quad.
const TERRAIN_WAVES: [(f64, f64, f64, f64); 5] = [
    (3.0, 90.0, 0.7, 1.3),
    (2.2, 61.0, 2.1, 4.0),
    (1.6, 41.0, 3.9, 0.5),
    (1.0, 27.0, 5.2, 2.2),
    (0.4, 17.0, 0.9, 5.1),
];
/// The spawn/track area stays flat at z = 0 out to this radius...
const TERRAIN_FLAT_RADIUS_M: f64 = 30.0;
/// ...and blends into full hill height by this radius.
const TERRAIN_FULL_RADIUS_M: f64 = 70.0;

/// Heightfield terrain: a square grid of heights centered on the origin,
/// sampled bilinearly. Physics and the renderer read the same grid, so the
/// surface you see is exactly the surface you collide with.
#[derive(Debug, Clone, Serialize)]
pub struct Terrain {
    /// Edge length of the square terrain, meters.
    pub size_m: f64,
    /// Grid spacing, meters.
    pub spacing_m: f64,
    /// Samples per side (size / spacing + 1).
    pub samples: usize,
    /// Row-major heights: index iy * samples + ix; x and y from -size/2.
    pub heights: Vec<f32>,
}

fn smoothstep(lo: f64, hi: f64, x: f64) -> f64 {
    let t = ((x - lo) / (hi - lo)).clamp(0.0, 1.0);
    t * t * (3.0 - 2.0 * t)
}

impl Terrain {
    fn analytic_height(x: f64, y: f64) -> f64 {
        let mut h = 0.0;
        for (amp, wavelength, dir, phase) in TERRAIN_WAVES {
            let u = x * dir.cos() + y * dir.sin();
            h += amp * (std::f64::consts::TAU / wavelength * u + phase).sin();
        }
        h * smoothstep(TERRAIN_FLAT_RADIUS_M, TERRAIN_FULL_RADIUS_M, x.hypot(y))
    }

    pub fn generate(size_m: f64, spacing_m: f64) -> Self {
        let samples = (size_m / spacing_m).round() as usize + 1;
        let half = size_m / 2.0;
        let mut heights = Vec::with_capacity(samples * samples);
        for iy in 0..samples {
            for ix in 0..samples {
                let x = ix as f64 * spacing_m - half;
                let y = iy as f64 * spacing_m - half;
                heights.push(Self::analytic_height(x, y) as f32);
            }
        }
        Self { size_m, spacing_m, samples, heights }
    }

    /// Flat terrain (z = 0 everywhere): the default for engines used on
    /// their own, and identical to the pre-terrain ground plane.
    pub fn flat() -> Self {
        Self { size_m: 2.0, spacing_m: 1.0, samples: 3, heights: vec![0.0; 9] }
    }

    /// Bilinear surface height; coordinates clamp to the terrain edge.
    pub fn height_at(&self, x: f64, y: f64) -> f64 {
        let half = self.size_m / 2.0;
        let max_idx = (self.samples - 1) as f64;
        let gx = ((x + half) / self.spacing_m).clamp(0.0, max_idx);
        let gy = ((y + half) / self.spacing_m).clamp(0.0, max_idx);
        let ix = (gx as usize).min(self.samples - 2);
        let iy = (gy as usize).min(self.samples - 2);
        let fx = gx - ix as f64;
        let fy = gy - iy as f64;
        let h = |jx: usize, jy: usize| self.heights[jy * self.samples + jx] as f64;
        let h00 = h(ix, iy);
        let h10 = h(ix + 1, iy);
        let h01 = h(ix, iy + 1);
        let h11 = h(ix + 1, iy + 1);
        h00 * (1.0 - fx) * (1.0 - fy) + h10 * fx * (1.0 - fy)
            + h01 * (1.0 - fx) * fy + h11 * fx * fy
    }

    /// Outward surface normal from central height differences.
    pub fn normal_at(&self, x: f64, y: f64) -> DVec3 {
        let e = self.spacing_m;
        let dhdx = (self.height_at(x + e, y) - self.height_at(x - e, y)) / (2.0 * e);
        let dhdy = (self.height_at(x, y + e) - self.height_at(x, y - e)) / (2.0 * e);
        DVec3::new(-dhdx, -dhdy, 1.0).normalize()
    }
}

/// Static world geometry shared by every drone in the simulation.
#[derive(Debug, Clone)]
pub struct World {
    pub gates: Vec<Gate>,
    pub terrain: Rc<Terrain>,
}

impl World {
    pub fn default_track() -> Self {
        let terrain = Rc::new(Terrain::generate(400.0, 2.0));

        /// Gate sizes as (major radius, tube radius), small / medium / large.
        const GATE_SIZES: [(f64, f64); 3] = [(0.9, 0.06), (1.5, 0.08), (2.5, 0.12)];
        /// Clearance between the bottom of the tube and the ground below it.
        const GATE_GROUND_CLEARANCE_M: f64 = 0.8;
        /// Course waypoints as (x, y, size index into GATE_SIZES): a loop
        /// that starts at the edge of the flat spawn clearing, rings the
        /// map counterclockwise over the hills, and closes back on itself.
        /// Every gate after the first sits outside the spawn clearing.
        const WAYPOINTS: [(f64, f64, usize); 14] = [
            (30.0, 0.0, 2), // start gate, at the flat-zone edge
            (75.0, 25.0, 1),
            (120.0, 60.0, 2),
            (150.0, 120.0, 1),
            (110.0, 160.0, 0),
            (40.0, 150.0, 1),
            (-40.0, 160.0, 2),
            (-120.0, 120.0, 1),
            (-160.0, 40.0, 0),
            (-150.0, -60.0, 2),
            (-90.0, -130.0, 1),
            (0.0, -160.0, 0),
            (90.0, -120.0, 1),
            (60.0, -50.0, 2),
        ];

        let gates = WAYPOINTS
            .iter()
            .enumerate()
            .map(|(i, &(x, y, size))| {
                let (radius_m, tube_radius_m) = GATE_SIZES[size];
                // Each opening faces the next gate on the loop. With yaw = 0
                // the opening normal is +y, so offset the heading by -90 deg.
                let (nx, ny, _) = WAYPOINTS[(i + 1) % WAYPOINTS.len()];
                let yaw_rad = (ny - y).atan2(nx - x) - std::f64::consts::FRAC_PI_2;
                // Sit the gate on the terrain: ring bottom clears the ground.
                let z = terrain.height_at(x, y)
                    + radius_m
                    + tube_radius_m
                    + GATE_GROUND_CLEARANCE_M;
                Gate { center: DVec3::new(x, y, z), yaw_rad, radius_m, tube_radius_m }
            })
            .collect();

        Self { gates, terrain }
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
        // God mode: the bounce above still resolves, but the hit never
        // counts as a crash (and so never disarms the caller's FC).
        let crashed = crashed && !state.god_mode;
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
            terrain: Rc::new(Terrain::flat()),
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
    fn test_god_mode_fast_hit_bounces_without_crash() {
        let world = world_with_gate();
        let mut state = state_at(
            DVec3::new(10.0, 0.0, 4.40),
            DVec3::new(0.0, 0.0, 8.0), // same slam as test_fast_hit_crashes
        );
        state.god_mode = true;
        let crashed = world.resolve_collisions(&mut state, 0.05);
        assert!(!crashed, "god mode must not report a crash to the caller");
        assert!(!state.crashed, "god mode must not set the crashed flag");
        assert!(
            state.linear_velocity.z < 0.0,
            "the bounce must still resolve physically, got {}",
            state.linear_velocity.z
        );
    }

    #[test]
    fn test_terrain_flat_at_spawn_and_track() {
        let t = Terrain::generate(400.0, 2.0);
        for (x, y) in [(0.0, 0.0), (-1.5, 0.0), (10.0, 0.0), (20.0, -10.0), (15.0, 8.0)] {
            assert_eq!(t.height_at(x, y), 0.0, "({x},{y}) must stay flat");
            assert!(t.normal_at(x, y).z > 0.9999);
        }
    }

    #[test]
    fn test_terrain_has_hills_outside_flat_zone() {
        let t = Terrain::generate(400.0, 2.0);
        let mut max_abs: f64 = 0.0;
        for iy in 0..t.samples {
            for ix in 0..t.samples {
                max_abs = max_abs.max((t.heights[iy * t.samples + ix] as f64).abs());
            }
        }
        assert!(max_abs > 3.0, "hills should be a few meters tall, got {max_abs}");
        assert!(max_abs < 10.0, "hills should not be mountains, got {max_abs}");
    }

    #[test]
    fn test_terrain_bilinear_matches_grid_and_interpolates() {
        let t = Terrain::generate(400.0, 2.0);
        // Exactly on a grid node (90, 80): index lookup must match.
        let ix = ((90.0 + 200.0) / 2.0) as usize;
        let iy = ((80.0 + 200.0) / 2.0) as usize;
        let node = t.heights[iy * t.samples + ix] as f64;
        assert!((t.height_at(90.0, 80.0) - node).abs() < 1e-12);
        // Midpoint of a cell edge is the average of its two nodes.
        let right = t.heights[iy * t.samples + ix + 1] as f64;
        assert!((t.height_at(91.0, 80.0) - (node + right) / 2.0).abs() < 1e-12);
    }

    #[test]
    fn test_terrain_clamps_outside_bounds() {
        let t = Terrain::generate(400.0, 2.0);
        assert_eq!(t.height_at(500.0, 500.0), t.height_at(200.0, 200.0));
        assert!(t.normal_at(5000.0, 0.0).is_finite());
    }

    #[test]
    fn test_flat_terrain_is_zero_everywhere() {
        let t = Terrain::flat();
        assert_eq!(t.height_at(123.0, -456.0), 0.0);
        assert_eq!(t.normal_at(7.0, 7.0), DVec3::Z);
    }

    #[test]
    fn test_default_track_course_layout() {
        let world = World::default_track();
        assert_eq!(world.terrain.size_m, 400.0, "4x play area (400 m side)");
        assert!(world.gates.len() >= 10, "got {} gates", world.gates.len());

        // At least three distinct gate sizes.
        let mut radii: Vec<i64> =
            world.gates.iter().map(|g| (g.radius_m * 1000.0).round() as i64).collect();
        radii.sort_unstable();
        radii.dedup();
        assert!(radii.len() >= 3, "want >= 3 gate sizes, got {radii:?}");

        let half = world.terrain.size_m / 2.0;
        for (i, g) in world.gates.iter().enumerate() {
            let r = g.center.x.hypot(g.center.y);
            if i == 0 {
                assert!(r >= TERRAIN_FLAT_RADIUS_M - 1e-9, "start gate at the clearing edge");
            } else {
                assert!(r > TERRAIN_FLAT_RADIUS_M, "gate {i} inside the spawn clearing");
            }
            assert!(g.center.x.abs() < half && g.center.y.abs() < half, "gate {i} off the map");
            // Gates sit on the terrain: ring bottom above ground, not floating.
            let ground = world.terrain.height_at(g.center.x, g.center.y);
            let bottom = g.center.z - g.radius_m - g.tube_radius_m;
            assert!(bottom > ground, "gate {i} is buried");
            assert!(bottom - ground < 3.0, "gate {i} floats too high");
        }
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
