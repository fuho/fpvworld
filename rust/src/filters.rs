/// First-order low-pass (PT1) filter, the workhorse filter in FC firmware.
#[derive(Debug, Clone, Copy)]
pub struct Pt1Filter {
    cutoff_hz: f64,
    state: f64,
    initialized: bool,
}

impl Pt1Filter {
    pub fn new(cutoff_hz: f64) -> Self {
        Self {
            cutoff_hz,
            state: 0.0,
            initialized: false,
        }
    }

    pub fn apply(&mut self, input: f64, dt: f64) -> f64 {
        if !self.initialized {
            self.state = input;
            self.initialized = true;
            return input;
        }
        let rc = 1.0 / (2.0 * std::f64::consts::PI * self.cutoff_hz);
        let k = dt / (dt + rc);
        self.state += k * (input - self.state);
        self.state
    }

    pub fn reset(&mut self) {
        self.state = 0.0;
        self.initialized = false;
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn test_pt1_converges_to_step() {
        let mut f = Pt1Filter::new(50.0);
        f.apply(0.0, 0.001);
        let mut out = 0.0;
        for _ in 0..1000 {
            out = f.apply(1.0, 0.001);
        }
        assert!((out - 1.0).abs() < 1e-6);
    }

    #[test]
    fn test_pt1_time_constant() {
        // After one time constant (rc = 1/(2*pi*f)), a step reaches ~63.2%.
        let cutoff = 10.0;
        let rc = 1.0 / (2.0 * std::f64::consts::PI * cutoff);
        let dt = 1e-5;
        let steps = (rc / dt).round() as usize;
        let mut f = Pt1Filter::new(cutoff);
        f.apply(0.0, dt);
        let mut out = 0.0;
        for _ in 0..steps {
            out = f.apply(1.0, dt);
        }
        assert!((out - 0.632).abs() < 0.01, "got {out}");
    }
}
