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

// ─────────────────────────────────────────────────────────────────────────────
// Biquad filter (RBJ cookbook), used for frame-resonance bandpass in the IMU.
// ─────────────────────────────────────────────────────────────────────────────

/// Second-order IIR (biquad) filter.  Coefficients are precomputed at
/// construction; the filter processes one sample per `apply` call.
///
/// Direct-form II transposed:
///   y[n] = b0·x[n] + s1
///   s1   = b1·x[n] − a1·y[n] + s2
///   s2   = b2·x[n] − a2·y[n]
#[derive(Debug, Clone, Copy)]
pub struct Biquad {
    b0: f64,
    b1: f64,
    b2: f64,
    a1: f64,
    a2: f64,
    s1: f64,
    s2: f64,
}

impl Biquad {
    /// Construct a bandpass biquad from RBJ cookbook (constant-skirt-gain peak).
    ///
    /// * `f_center_hz` – centre frequency in Hz
    /// * `q`           – quality factor (higher = narrower)
    /// * `sample_rate` – sample rate in Hz (1000.0 for the 1 kHz sim loop)
    pub fn bandpass(f_center_hz: f64, q: f64, sample_rate: f64) -> Self {
        let w0 = 2.0 * std::f64::consts::PI * f_center_hz / sample_rate;
        let alpha = w0.sin() / (2.0 * q);
        let b0 = alpha;
        let b1 = 0.0;
        let b2 = -alpha;
        let a0 = 1.0 + alpha;
        let a1 = -2.0 * w0.cos();
        let a2 = 1.0 - alpha;
        Self {
            b0: b0 / a0,
            b1: b1 / a0,
            b2: b2 / a0,
            a1: a1 / a0,
            a2: a2 / a0,
            s1: 0.0,
            s2: 0.0,
        }
    }

    /// Process one sample.
    pub fn apply(&mut self, x: f64) -> f64 {
        let y = self.b0 * x + self.s1;
        self.s1 = self.b1 * x - self.a1 * y + self.s2;
        self.s2 = self.b2 * x - self.a2 * y;
        y
    }

    /// Zero the internal state (delays).
    pub fn reset(&mut self) {
        self.s1 = 0.0;
        self.s2 = 0.0;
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
    fn test_biquad_bandpass_passes_center_frequency() {
        // Drive the bandpass at its centre frequency for long enough to reach
        // steady state; the gain should be significantly above zero (≥0.4).
        let f_center = 180.0_f64;
        let sample_rate = 1000.0_f64;
        let mut bq = Biquad::bandpass(f_center, 8.0, sample_rate);
        let dt = 1.0 / sample_rate;
        let n_cycles = 200;
        let mut peak = 0.0_f64;
        for i in 0..(n_cycles * (sample_rate as usize)) {
            let t = i as f64 * dt;
            let x = (2.0 * std::f64::consts::PI * f_center * t).sin();
            let y = bq.apply(x);
            if i > (n_cycles - 2) * (sample_rate as usize) {
                peak = peak.max(y.abs());
            }
        }
        assert!(peak > 0.4, "bandpass gain at centre freq too low: {peak}");
    }

    #[test]
    fn test_biquad_rejects_dc() {
        let mut bq = Biquad::bandpass(180.0, 8.0, 1000.0);
        for _ in 0..5000 {
            bq.apply(1.0);
        }
        let y = bq.apply(1.0);
        // DC should be ~0 at steady state for a bandpass
        assert!(y.abs() < 1e-6, "bandpass should reject DC, got {y}");
    }

    #[test]
    fn test_biquad_reset() {
        let mut bq = Biquad::bandpass(180.0, 8.0, 1000.0);
        for _ in 0..100 {
            bq.apply(1.0);
        }
        bq.reset();
        // After reset with zero input, output should be zero
        let y = bq.apply(0.0);
        assert_eq!(y, 0.0, "after reset output must be zero");
    }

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
