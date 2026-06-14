use std::collections::VecDeque;

use glam::DVec3;

use crate::filters::Pt1Filter;

/// Deterministic xorshift64* PRNG: no external dependency, works in WASM.
#[derive(Debug, Clone)]
pub(crate) struct Rng(u64);

impl Rng {
    pub(crate) fn new(seed: u64) -> Self {
        Rng(seed | 1)
    }

    pub(crate) fn next_f64(&mut self) -> f64 {
        // xorshift64*
        let mut x = self.0;
        x ^= x >> 12;
        x ^= x << 25;
        x ^= x >> 27;
        self.0 = x;
        let bits = x.wrapping_mul(0x2545F4914F6CDD1D);
        (bits >> 11) as f64 / (1u64 << 53) as f64
    }

    /// Uniform sample in [-1, 1).
    pub(crate) fn next_symmetric(&mut self) -> f64 {
        2.0 * self.next_f64() - 1.0
    }

    /// Standard normal sample via Box-Muller.
    fn next_gaussian(&mut self) -> f64 {
        let u1 = self.next_f64().max(1e-12);
        let u2 = self.next_f64();
        (-2.0 * u1.ln()).sqrt() * (2.0 * std::f64::consts::PI * u2).cos()
    }
}

/// Simulated gyro: bias + Gaussian noise + low-pass + sample delay.
/// Input and output are body rates in deg/s.
#[derive(Debug, Clone)]
pub struct Imu {
    noise_stddev_deg_s: f64,
    bias_deg_s: DVec3,
    lowpass: [Pt1Filter; 3],
    delay_buffer: VecDeque<DVec3>,
    delay_samples: usize,
    rng: Rng,
    /// Original seed, kept so `reset()` can restore the noise stream — otherwise
    /// the gyro noise diverges across arm/reset and breaks replay determinism.
    seed: u64,
}

impl Imu {
    pub fn new(seed: u64) -> Self {
        Self {
            // Note both the delay (samples, not seconds) and the noise
            // stddev (per sample, so noise power scales with tick rate)
            // assume the 1 kHz loop; revisit if the sim rate ever changes.
            noise_stddev_deg_s: 0.5,
            bias_deg_s: DVec3::new(0.1, -0.07, 0.05),
            lowpass: [Pt1Filter::new(150.0); 3],
            delay_buffer: VecDeque::new(),
            delay_samples: 2, // ~2 ms at 1 kHz
            rng: Rng(seed | 1),
            seed,
        }
    }

    /// Feed the true body rates (deg/s), get what the FC's gyro would report.
    pub fn update(&mut self, true_rate_deg_s: DVec3, dt: f64) -> DVec3 {
        let noisy = true_rate_deg_s
            + self.bias_deg_s
            + DVec3::new(
                self.rng.next_gaussian(),
                self.rng.next_gaussian(),
                self.rng.next_gaussian(),
            ) * self.noise_stddev_deg_s;

        let filtered = DVec3::new(
            self.lowpass[0].apply(noisy.x, dt),
            self.lowpass[1].apply(noisy.y, dt),
            self.lowpass[2].apply(noisy.z, dt),
        );

        self.delay_buffer.push_back(filtered);
        if self.delay_buffer.len() > self.delay_samples + 1 {
            self.delay_buffer.pop_front();
        }
        *self.delay_buffer.front().unwrap()
    }

    pub fn reset(&mut self) {
        for f in &mut self.lowpass {
            f.reset();
        }
        self.delay_buffer.clear();
        // Restore the noise stream so a reset flight replays bit-for-bit.
        self.rng = Rng::new(self.seed);
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn test_imu_tracks_constant_rate() {
        let mut imu = Imu::new(42);
        let truth = DVec3::new(100.0, -50.0, 25.0);
        let mut out = DVec3::ZERO;
        for _ in 0..500 {
            out = imu.update(truth, 0.001);
        }
        // Within bias + noise of the truth.
        assert!((out - truth).length() < 3.0, "gyro too far off: {out:?}");
    }

    #[test]
    fn test_imu_deterministic() {
        let mut a = Imu::new(7);
        let mut b = Imu::new(7);
        for _ in 0..100 {
            let ra = a.update(DVec3::new(10.0, 0.0, 0.0), 0.001);
            let rb = b.update(DVec3::new(10.0, 0.0, 0.0), 0.001);
            assert_eq!(ra, rb);
        }
    }
}
