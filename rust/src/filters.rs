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

/// Third-order low-pass (PT3): three cascaded PT1 stages with BF's cutoff
/// correction so the -3 dB point lands on `cutoff_hz`. Used for RC smoothing.
#[derive(Debug, Clone, Copy)]
pub struct Pt3Filter {
    cutoff_hz: f64,
    stages: [f64; 3],
    initialized: bool,
}

/// BF pt3FilterGain: 1 / sqrt(2^(1/3) - 1).
const PT3_CUTOFF_CORRECTION: f64 = 1.961459177;

impl Pt3Filter {
    pub fn new(cutoff_hz: f64) -> Self {
        Self {
            cutoff_hz,
            stages: [0.0; 3],
            initialized: false,
        }
    }

    pub fn apply(&mut self, input: f64, dt: f64) -> f64 {
        if !self.initialized {
            self.stages = [input; 3];
            self.initialized = true;
            return input;
        }
        let rc = 1.0 / (2.0 * std::f64::consts::PI * self.cutoff_hz * PT3_CUTOFF_CORRECTION);
        let k = dt / (dt + rc);
        self.stages[0] += k * (input - self.stages[0]);
        self.stages[1] += k * (self.stages[0] - self.stages[1]);
        self.stages[2] += k * (self.stages[1] - self.stages[2]);
        self.stages[2]
    }

    pub fn reset(&mut self) {
        self.stages = [0.0; 3];
        self.initialized = false;
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn test_pt3_converges_to_step() {
        let mut f = Pt3Filter::new(25.0);
        f.apply(0.0, 0.001);
        let mut out = 0.0;
        for _ in 0..1000 {
            out = f.apply(1.0, 0.001);
        }
        assert!((out - 1.0).abs() < 1e-6);
    }

    #[test]
    fn test_pt3_lags_more_than_pt1() {
        let mut p1 = Pt1Filter::new(25.0);
        let mut p3 = Pt3Filter::new(25.0);
        p1.apply(0.0, 0.001);
        p3.apply(0.0, 0.001);
        let (mut o1, mut o3) = (0.0, 0.0);
        for _ in 0..5 {
            o1 = p1.apply(1.0, 0.001);
            o3 = p3.apply(1.0, 0.001);
        }
        assert!(o3 < o1, "pt3 should respond slower initially: {o3} vs {o1}");
    }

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
