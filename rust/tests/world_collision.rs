//! Integration tests for world collider installation and gate collision math.
//!
//! These exercise the public Simulation API (`set_world_colliders`) end-to-end
//! and the gate torus collision resolver through `World::resolve_collisions`,
//! complementing the unit tests in src/world.rs and src/colliders.rs.

use std::rc::Rc;

use fpv_physics::colliders::{ColliderSet, ColliderShape};
use fpv_physics::drone::DroneState;
use fpv_physics::presets;
use fpv_physics::simulation::Simulation;
use fpv_physics::world::{Gate, LaunchPad, Terrain, World};
use glam::DVec3;

// ---------------------------------------------------------------------------
// set_world_colliders: install / replace / clear through the public API
// ---------------------------------------------------------------------------

fn box_shape(center: [f64; 3], half: [f64; 3]) -> ColliderShape {
    ColliderShape::Box { center, half, yaw: 0.0 }
}

#[test]
fn test_set_world_colliders_installs_into_world() {
    let mut sim = Simulation::new();
    assert!(sim.world().colliders.is_empty(), "starts with no colliders");

    sim.set_world_colliders(vec![
        box_shape([10.0, 0.0, 1.0], [1.0, 1.0, 1.0]),
        ColliderShape::Sphere { center: [20.0, 0.0, 1.0], radius: 0.5 },
    ]);
    assert_eq!(sim.world().colliders.len(), 2, "two colliders installed");

    // A point inside the box must register a hit through the installed set.
    let hit = sim.world().colliders.point_hit(DVec3::new(10.0, 0.0, 1.0), 0.05);
    assert!(hit.is_some(), "point inside the installed box must hit");
}

#[test]
fn test_set_world_colliders_replaces_previous_set() {
    let mut sim = Simulation::new();
    sim.set_world_colliders(vec![box_shape([10.0, 0.0, 1.0], [1.0, 1.0, 1.0])]);
    assert_eq!(sim.world().colliders.len(), 1);

    // Re-install with a different set: the old shape must be gone (replace,
    // not append), and the new one must be queryable.
    sim.set_world_colliders(vec![
        ColliderShape::Sphere { center: [50.0, 50.0, 1.0], radius: 2.0 },
    ]);
    assert_eq!(sim.world().colliders.len(), 1, "replace, not append");
    assert!(
        sim.world().colliders.point_hit(DVec3::new(10.0, 0.0, 1.0), 0.05).is_none(),
        "the old box must no longer be present"
    );
    assert!(
        sim.world().colliders.point_hit(DVec3::new(50.0, 50.0, 1.0), 0.05).is_some(),
        "the new sphere must be present"
    );
}

#[test]
fn test_set_world_colliders_empty_clears() {
    let mut sim = Simulation::new();
    sim.set_world_colliders(vec![box_shape([0.0, 0.0, 1.0], [1.0, 1.0, 1.0])]);
    assert_eq!(sim.world().colliders.len(), 1);

    sim.set_world_colliders(vec![]);
    assert!(sim.world().colliders.is_empty(), "empty list clears the set");
    assert!(sim.world().colliders.point_hit(DVec3::new(0.0, 0.0, 1.0), 0.05).is_none());
}

#[test]
fn test_set_world_colliders_reaches_live_drone_engine() {
    // Colliders installed AFTER a drone is spawned must still reach that
    // drone's engine (this is the post-init layout-push path).
    let mut sim = Simulation::new();
    let drone_id = sim.add_drone(presets::get_preset("mini_freestyle").expect("preset"));
    let controller = sim.add_controller();
    assert!(sim.bind_controller(controller, drone_id));

    // Wall the drone in with a tall box right where it spawns; the engine must
    // see it on the next step (no panic, drone stays sane).
    sim.set_world_colliders(vec![box_shape([0.0, 2.0, 2.0], [4.0, 0.2, 4.0])]);

    // Throttle up and fly forward into the wall for a bit.
    sim.set_controller_input(
        controller,
        fpv_physics::controller::ControllerInput {
            throttle: 0.9,
            pitch: 0.5,
            ..Default::default()
        },
    );
    for _ in 0..300 {
        sim.step(1.0 / 1000.0);
    }
    let pos = sim.get_drone(drone_id).expect("drone").get_state().position;
    assert!(pos.is_finite(), "drone position stays finite against the wall: {pos:?}");
}

#[test]
fn test_set_world_colliders_accepts_large_set() {
    // A field of colliders (like a procedural island) must install and remain
    // queryable across the broadphase grid.
    let mut sim = Simulation::new();
    let shapes: Vec<ColliderShape> = (0..200)
        .map(|i| {
            let x = (i % 20) as f64 * 8.0;
            let y = (i / 20) as f64 * 8.0;
            ColliderShape::Capsule { a: [x, y, 0.0], b: [x, y, 5.0], radius: 0.2 }
        })
        .collect();
    sim.set_world_colliders(shapes);
    assert_eq!(sim.world().colliders.len(), 200);
    // A point at the foot of a specific pole must hit.
    assert!(sim.world().colliders.point_hit(DVec3::new(8.0 * 5.0, 8.0 * 3.0, 2.0), 0.3).is_some());
}

// ---------------------------------------------------------------------------
// Gate collision math through World::resolve_collisions
// ---------------------------------------------------------------------------

fn world_with_gate(gate: Gate) -> World {
    World {
        gates: vec![gate],
        terrain: Rc::new(Terrain::flat()),
        pad: LaunchPad::standard(),
        colliders: Rc::new(ColliderSet::default()),
    }
}

fn state_at(pos: DVec3, vel: DVec3) -> DroneState {
    DroneState { position: pos, linear_velocity: vel, ..DroneState::default() }
}

#[test]
fn test_no_gates_never_collides() {
    let world = World {
        gates: vec![],
        terrain: Rc::new(Terrain::flat()),
        pad: LaunchPad::standard(),
        colliders: Rc::new(ColliderSet::default()),
    };
    let mut state = state_at(DVec3::new(0.0, 0.0, 5.0), DVec3::new(10.0, 0.0, 0.0));
    let crashed = world.resolve_collisions(&mut state, 0.1);
    assert!(!crashed);
    assert_eq!(state.position, DVec3::new(0.0, 0.0, 5.0), "no gate, no push");
}

#[test]
fn test_far_from_gate_is_untouched() {
    let world = world_with_gate(Gate {
        shape: fpv_physics::world::GateShape::Round,
        center: DVec3::new(0.0, 0.0, 3.0),
        yaw_rad: 0.0,
        pitch_rad: 0.0, roll_rad: 0.0,
        radius_m: 1.5,
        tube_radius_m: 0.08,
    });
    // 50 m away: nothing happens.
    let mut state = state_at(DVec3::new(50.0, 0.0, 3.0), DVec3::new(-9.0, 0.0, 0.0));
    let crashed = world.resolve_collisions(&mut state, 0.05);
    assert!(!crashed);
    assert_eq!(state.position, DVec3::new(50.0, 0.0, 3.0));
    assert_eq!(state.linear_velocity, DVec3::new(-9.0, 0.0, 0.0));
}

#[test]
fn test_pushed_out_to_contact_shell() {
    // Penetrating the top of the ring tube: resolver pushes the drone to
    // exactly the contact shell (tube_radius + drone_radius from the ring).
    let gate = Gate {
        shape: fpv_physics::world::GateShape::Round,
        center: DVec3::new(0.0, 0.0, 3.0),
        yaw_rad: 0.0, // ring in x-z plane, top of ring at z = 3 + radius
        pitch_rad: 0.0, roll_rad: 0.0,
        radius_m: 1.5,
        tube_radius_m: 0.08,
    };
    let world = world_with_gate(gate);
    let drone_radius = 0.05;
    let ring_top = DVec3::new(0.0, 0.0, 3.0 + 1.5);
    // Start 3 cm inside the tube circle (radius 0.08), straight above the ring.
    let mut state = state_at(ring_top + DVec3::new(0.0, 0.0, -0.03), DVec3::ZERO);
    world.resolve_collisions(&mut state, drone_radius);
    let to_ring = state.position - ring_top;
    let shell = 0.08 + drone_radius;
    assert!(
        (to_ring.length() - shell).abs() < 1e-9,
        "should rest exactly on the contact shell {shell}, got {}",
        to_ring.length()
    );
}

#[test]
fn test_slow_normal_hit_bounces_no_crash() {
    let gate = Gate {
        shape: fpv_physics::world::GateShape::Round,
        center: DVec3::new(0.0, 0.0, 3.0),
        yaw_rad: 0.0,
        pitch_rad: 0.0, roll_rad: 0.0,
        radius_m: 1.5,
        tube_radius_m: 0.08,
    };
    let world = world_with_gate(gate);
    let ring_top = DVec3::new(0.0, 0.0, 4.5);
    // Drift slowly up into the tube from just below (2 m/s < 3 m/s crash speed).
    let mut state = state_at(ring_top - DVec3::new(0.0, 0.0, 0.10), DVec3::new(0.0, 0.0, 2.0));
    let crashed = world.resolve_collisions(&mut state, 0.05);
    assert!(!crashed, "a 2 m/s contact is below the crash threshold");
    assert!(!state.crashed);
    // Normal velocity (up) must reflect downward after the bounce.
    assert!(state.linear_velocity.z < 0.0, "normal velocity reflects: {}", state.linear_velocity.z);
}

#[test]
fn test_fast_normal_hit_crashes_and_loses_energy() {
    let gate = Gate {
        shape: fpv_physics::world::GateShape::Round,
        center: DVec3::new(0.0, 0.0, 3.0),
        yaw_rad: 0.0,
        pitch_rad: 0.0, roll_rad: 0.0,
        radius_m: 1.5,
        tube_radius_m: 0.08,
    };
    let world = world_with_gate(gate);
    let ring_top = DVec3::new(0.0, 0.0, 4.5);
    let mut state = state_at(ring_top - DVec3::new(0.0, 0.0, 0.10), DVec3::new(0.0, 0.0, 10.0));
    let crashed = world.resolve_collisions(&mut state, 0.05);
    assert!(crashed, "10 m/s normal hit must crash");
    assert!(state.crashed);
    // Restitution 0.35: bounce keeps ~35% of the inbound normal speed.
    let bounce = state.linear_velocity.z;
    assert!(bounce < 0.0, "bounce reverses normal velocity, got {bounce}");
    assert!((bounce + 10.0 * 0.35).abs() < 1e-6, "restitution should be 0.35, got {bounce}");
}

#[test]
fn test_god_mode_suppresses_crash_but_still_bounces() {
    let gate = Gate {
        shape: fpv_physics::world::GateShape::Round,
        center: DVec3::new(0.0, 0.0, 3.0),
        yaw_rad: 0.0,
        pitch_rad: 0.0, roll_rad: 0.0,
        radius_m: 1.5,
        tube_radius_m: 0.08,
    };
    let world = world_with_gate(gate);
    let ring_top = DVec3::new(0.0, 0.0, 4.5);
    let mut state = state_at(ring_top - DVec3::new(0.0, 0.0, 0.10), DVec3::new(0.0, 0.0, 10.0));
    state.god_mode = true;
    let crashed = world.resolve_collisions(&mut state, 0.05);
    assert!(!crashed, "god mode never reports a crash");
    assert!(!state.crashed, "god mode never sets the crashed flag");
    assert!(state.linear_velocity.z < 0.0, "the bounce still resolves physically");
}

#[test]
fn test_tangential_scrape_keeps_most_speed() {
    // A drone sliding tangentially along the tube (no inward normal velocity)
    // must keep most of its tangential speed (GATE_TANGENTIAL_KEEP = 0.6) and
    // never crash. Approach the top of the ring moving sideways (+x) while
    // gently pressing in (-z) so we contact but the dominant motion is lateral.
    let gate = Gate {
        shape: fpv_physics::world::GateShape::Round,
        center: DVec3::new(0.0, 0.0, 3.0),
        yaw_rad: 0.0,
        pitch_rad: 0.0, roll_rad: 0.0,
        radius_m: 1.5,
        tube_radius_m: 0.08,
    };
    let world = world_with_gate(gate);
    let ring_top = DVec3::new(0.0, 0.0, 4.5);
    let mut state = state_at(
        ring_top - DVec3::new(0.0, 0.0, 0.05),
        DVec3::new(5.0, 0.0, 0.5), // mostly lateral, slight inward push
    );
    let crashed = world.resolve_collisions(&mut state, 0.05);
    assert!(!crashed, "a tangential scrape is not a crash");
    // Lateral (x) speed should survive substantially.
    assert!(state.linear_velocity.x > 2.0, "kept lateral speed, got {}", state.linear_velocity.x);
}

#[test]
fn test_yawed_gate_resolves_in_world_frame() {
    // A gate yawed 90 deg: the resolver works in the gate's local frame, so a
    // penetration at the world-frame top of the rotated ring still pushes to
    // the contact shell.
    let gate = Gate {
        shape: fpv_physics::world::GateShape::Round,
        center: DVec3::new(5.0, 5.0, 3.0),
        yaw_rad: std::f64::consts::FRAC_PI_2,
        pitch_rad: 0.0, roll_rad: 0.0,
        radius_m: 1.5,
        tube_radius_m: 0.08,
    };
    let world = world_with_gate(gate);
    let drone_radius = 0.05;
    let ring_top = DVec3::new(5.0, 5.0, 4.5); // top of ring is yaw-invariant
    let mut state = state_at(ring_top - DVec3::new(0.0, 0.0, 0.03), DVec3::ZERO);
    world.resolve_collisions(&mut state, drone_radius);
    let to_ring = state.position - ring_top;
    assert!((to_ring.length() - (0.08 + drone_radius)).abs() < 1e-9, "pushed to shell: {to_ring:?}");
}

#[test]
fn test_outbound_velocity_not_reflected() {
    // A drone already moving away from the surface (v dot normal > 0) inside the
    // tube gets position-corrected but its velocity is left alone — we only
    // damp velocity heading INTO the gate.
    let gate = Gate {
        shape: fpv_physics::world::GateShape::Round,
        center: DVec3::new(0.0, 0.0, 3.0),
        yaw_rad: 0.0,
        pitch_rad: 0.0, roll_rad: 0.0,
        radius_m: 1.5,
        tube_radius_m: 0.08,
    };
    let world = world_with_gate(gate);
    let ring_top = DVec3::new(0.0, 0.0, 4.5);
    // Just ABOVE the ring (the closest ring point is the top, so the contact
    // normal points +z) but still inside the shell. Moving up and outward (+z)
    // means v dot normal > 0: the resolver corrects position but leaves the
    // already-separating velocity alone.
    let mut state = state_at(ring_top + DVec3::new(0.0, 0.0, 0.10), DVec3::new(0.0, 0.0, 3.0));
    let before = state.linear_velocity;
    let crashed = world.resolve_collisions(&mut state, 0.05);
    assert!(!crashed);
    assert_eq!(state.linear_velocity, before, "outbound velocity must be untouched");
}
