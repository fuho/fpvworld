use crate::drone::MotorConfig;

/// Per-motor mix from throttle plus PID axis outputs, derived from the motor
/// geometry so any quad layout works:
///   - +x torque demand (nose up) loads the front motors (+y positions)
///   - +y torque demand (roll right) loads the left motors (-x positions)
///   - +z torque demand loads the motors whose reaction direction is +1
pub fn mix_motors(
    throttle: f64,
    torque_x: f64,
    torque_y: f64,
    torque_z: f64,
    motors: &[MotorConfig],
) -> Vec<f64> {
    motors
        .iter()
        .map(|m| {
            throttle
                + torque_x * m.position.y.signum()
                - torque_y * m.position.x.signum()
                + torque_z * m.direction as f64
        })
        .collect()
}

/// Airmode: keep control authority at zero throttle by shifting the whole
/// motor set up (or down) so differential commands survive clamping.
pub fn apply_airmode(mix: &mut [f64], idle: f64) {
    let min = mix.iter().cloned().fold(f64::INFINITY, f64::min);
    if min < idle {
        let offset = idle - min;
        for m in mix.iter_mut() {
            *m += offset;
        }
    }
    let max = mix.iter().cloned().fold(f64::NEG_INFINITY, f64::max);
    if max > 1.0 {
        let offset = max - 1.0;
        for m in mix.iter_mut() {
            *m -= offset;
        }
    }
    for m in mix.iter_mut() {
        *m = m.clamp(0.0, 1.0);
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::presets::micro_whoop::create_micro_whoop_config;

    #[test]
    fn test_mix_pitch_axis() {
        let config = create_micro_whoop_config();
        // +x torque demand (nose up): front motors (+y) up, back motors down.
        let mix = mix_motors(0.5, 0.1, 0.0, 0.0, &config.motors);
        assert!(mix[0] > 0.5 && mix[1] > 0.5, "front motors up: {mix:?}");
        assert!(mix[2] < 0.5 && mix[3] < 0.5, "back motors down: {mix:?}");
    }

    #[test]
    fn test_mix_roll_axis() {
        let config = create_micro_whoop_config();
        // +y torque demand: left motors (-x) up, right motors (+x) down.
        let mix = mix_motors(0.5, 0.0, 0.1, 0.0, &config.motors);
        assert!(mix[1] > 0.5 && mix[2] > 0.5, "left motors up: {mix:?}");
        assert!(mix[0] < 0.5 && mix[3] < 0.5, "right motors down: {mix:?}");
    }

    #[test]
    fn test_airmode_preserves_differential_at_zero_throttle() {
        let config = create_micro_whoop_config();
        let mut mix = mix_motors(0.0, 0.1, 0.0, 0.0, &config.motors);
        apply_airmode(&mut mix, 0.04);
        // Without airmode the back motors would clamp to 0 and the
        // differential would be lost.
        assert!(mix[0] - mix[2] > 0.15, "differential kept: {mix:?}");
        assert!(mix.iter().all(|&m| (0.0..=1.0).contains(&m)));
        assert!(mix.iter().cloned().fold(f64::INFINITY, f64::min) >= 0.04 - 1e-12);
    }

    #[test]
    fn test_airmode_clamps_saturated_top() {
        let config = create_micro_whoop_config();
        let mut mix = mix_motors(0.95, 0.2, 0.0, 0.0, &config.motors);
        apply_airmode(&mut mix, 0.04);
        assert!(mix.iter().all(|&m| (0.0..=1.0).contains(&m)));
        // Differential survives by pushing the whole set down.
        assert!(mix[0] - mix[2] > 0.2, "differential kept: {mix:?}");
    }
}
