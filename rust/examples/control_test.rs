use fpv_physics::controller::ControllerInput;
use fpv_physics::presets;
use fpv_physics::simulation::Simulation;

fn main() {
    let mut sim = Simulation::new();
    
    // Add a micro whoop drone
    let config = presets::micro_whoop::create_micro_whoop_config();
    let drone_id = sim.add_drone(config);
    
    // Add and bind a controller
    let controller_id = sim.add_controller();
    sim.bind_controller(controller_id, drone_id);
    
    // Test different input combinations
    let test_cases = vec![
        ("Throttle 0.5, neutral", ControllerInput {
            throttle: 0.5,
            yaw: 0.0,
            pitch: 0.0,
            roll: 0.0,
            armed: true,
            aux1: 0.0,
            aux2: 0.0,
        }),
        ("Throttle 1.0, neutral", ControllerInput {
            throttle: 1.0,
            yaw: 0.0,
            pitch: 0.0,
            roll: 0.0,
            armed: true,
            aux1: 0.0,
            aux2: 0.0,
        }),
        ("Throttle 0.5, yaw +1", ControllerInput {
            throttle: 0.5,
            yaw: 1.0,
            pitch: 0.0,
            roll: 0.0,
            armed: true,
            aux1: 0.0,
            aux2: 0.0,
        }),
        ("Throttle 0.5, pitch +1", ControllerInput {
            throttle: 0.5,
            yaw: 0.0,
            pitch: 1.0,
            roll: 0.0,
            armed: true,
            aux1: 0.0,
            aux2: 0.0,
        }),
        ("Throttle 0.5, roll +1", ControllerInput {
            throttle: 0.5,
            yaw: 0.0,
            pitch: 0.0,
            roll: 1.0,
            armed: true,
            aux1: 0.0,
            aux2: 0.0,
        }),
    ];
    
    for (test_name, input) in test_cases {
        println!("\n=== {} ===", test_name);
        println!("Time(s) | Pos X | Pos Y | Pos Z | Quat X | Quat Y | Quat Z | Quat W");
        println!("--------|-------|-------|-------|--------|--------|--------|-------");
        
        // Reset drone state
        sim.get_drone_mut(drone_id).unwrap().reset();
        sim.get_drone_mut(drone_id).unwrap().arm();
        
        // Simulate 1 second at 100ms intervals
        let dt = 0.1;
        for step in 0..=10 {
            let state = sim.get_drone(drone_id).unwrap().get_state();
            let pos = state.position;
            let quat = state.orientation;
            
            println!("{:.1}     | {:.3} | {:.3} | {:.3} | {:.3}  | {:.3}  | {:.3}  | {:.3}",
                step as f64 * dt,
                pos.x,
                pos.y,
                pos.z,
                quat.x,
                quat.y,
                quat.z,
                quat.w
            );
            
            // Apply input and step
            sim.set_controller_input(controller_id, input);
            sim.step(dt);
        }
    }
}
