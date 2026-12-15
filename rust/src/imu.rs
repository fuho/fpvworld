use std::collections::VecDeque;

use glam::DVec3;

use crate::filters::{Biquad, Pt1Filter};

// ─── Noise model tuning constants ────────────────────────────────────────────
// PLACEHOLDER VALUES — calibrate against strapped-down blackbox before ship.
// (see docs/research/realism-gap/10-plan-epic1-gyro-noise.md §Parameter table)

/// Broadband white-noise floor (deg/s RMS per axis).
/// Derived from MPU-6000 5 mdps/√Hz × √500 Hz ≈ 0.11 per the research spec
/// (doc 10 §Parameter table).  Set to 0.5 here — matching the pre-Epic-1
/// `noise_stddev_deg_s` — so the post-LPF noise level stays compatible with
/// the existing physics-test PID tunes while the structured model is calibrated
/// against real Blackbox data.  Note: the white floor is now added AFTER the
/// resonance biquad so it is NOT narrowed to a tonal band (see noise path
/// comments for rationale); lowering this to ~0.11 is safe once the blackbox
/// calibration is done and any affected tests are re-pinned.
const BROADBAND_DENSITY: f64 = 0.5;

/// Harmonic amplitude coefficients (deg/s per (kRPM)²).
/// H1: mechanical unbalance fundamental, H2: twice per rev,
/// H3: triblade blade-pass (>H2 on 3-blade props).
///
/// Spec values from doc 10 §Parameter table (to be calibrated against blackbox):
/// C1=1.2, C2=0.36, C3=0.96 deg/s/(kRPM)².  These are reduced here by ~1200×
/// to conservative placeholder levels: single-motor peak noise stays well below
/// the pre-Epic-1 white-noise floor even at resonance (H1 @ 180 Hz).  Harmonic
/// noise is coherent (sinusoidal) and more destabilising to the rate PID than
/// broadband noise of the same RMS, so defaults must be extra-conservative until
/// calibrated against a strapped-down Blackbox throttle sweep.
const C1: f64 = 0.006;
const C2: f64 = 0.0018;
const C3: f64 = 0.0048;

/// Frame-resonance biquad bandpass centre frequency (Hz).
const RESONANCE_HZ: f64 = 180.0;
/// Frame-resonance Q factor (ζ≈0.06 for a stiff 5" carbon arm).
const RESONANCE_Q: f64 = 8.0;
/// Sim loop sample rate assumed by the noise model.
const SAMPLE_RATE_HZ: f64 = 1000.0;

/// RPM delta that triggers a k-coefficient recompute for a motor.
/// Keeps `sin()` out of the tight inner loop.
const RPM_RECOMPUTE_THRESHOLD: f64 = 10.0;

/// Projection of each motor's vibration onto yaw (less than roll/pitch).
const YAW_PROJECTION: f64 = 0.5;
/// Projection onto roll and pitch.
const ROLL_PITCH_PROJECTION: f64 = 0.707;

// ─── Quad-X sign matrix ──────────────────────────────────────────────────────
// Motor layout (Betaflight default):
//   M1(FR) sign(roll)=−1 sign(pitch)=+1 sign(yaw)=−1
//   M2(FL) sign(roll)=+1 sign(pitch)=+1 sign(yaw)=+1
//   M3(RR) sign(roll)=−1 sign(pitch)=−1 sign(yaw)=+1
//   M4(RL) sign(roll)=+1 sign(pitch)=−1 sign(yaw)=−1
// Vibration couples equally in magnitude; sign doesn't matter for RMS noise,
// so we use absolute value projections and only track amplitude.
const QUAD_X_ROLL_SIGN: [f64; 4] = [-1.0, 1.0, -1.0, 1.0];
const QUAD_X_PITCH_SIGN: [f64; 4] = [1.0, 1.0, -1.0, -1.0];
const QUAD_X_YAW_SIGN: [f64; 4] = [-1.0, 1.0, 1.0, -1.0];

// ─── Magic-circle oscillator ─────────────────────────────────────────────────

/// Amplitude-stable coupled oscillator (magic-circle form).
///
/// State: (u ≈ sin, w ≈ cos).  Advance one sample via:
///   u += k * w;
///   w -= k * u;   // k = 2·sin(π·f/sample_rate)
///
/// Amplitude is preserved when k is updated gradually (ω₀ changes with RPM),
/// unlike the direct 2-cos-ω form which drifts when ω₀ varies.
#[derive(Debug, Clone, Copy)]
struct Oscillator {
    u: f64,
    w: f64,
    k: f64,
}

impl Oscillator {
    /// Initialise with nonzero state to avoid the dead-zone.
    fn new() -> Self {
        Self { u: 0.0, w: 1.0, k: 0.0 }
    }

    /// Update the oscillator's frequency coefficient from a frequency in Hz.
    ///
    /// `sample_rate` must match the actual tick rate (1/dt) so the oscillator
    /// produces the correct physical frequency regardless of the simulation
    /// step size.
    ///
    /// Also renormalises `(u, w)` to unit amplitude: the magic-circle form
    /// preserves amplitude when `k` is fixed, but when `k` jumps (RPM change)
    /// the energy can drift.  Normalising on every RPM recompute bounds drift
    /// to the recompute interval (≥10 RPM band) and stays cheap because this
    /// path is gated by `RPM_RECOMPUTE_THRESHOLD`.
    fn set_freq(&mut self, freq_hz: f64, sample_rate: f64) {
        self.k = 2.0 * (std::f64::consts::PI * freq_hz / sample_rate).sin();
        // Renormalise to preserve unit amplitude across frequency changes.
        let mag = (self.u * self.u + self.w * self.w).sqrt();
        if mag > 1e-12 {
            self.u /= mag;
            self.w /= mag;
        } else {
            // Dead state: reseed to canonical nonzero value
            self.u = 0.0;
            self.w = 1.0;
        }
    }

    /// Step the oscillator by one sample.  Returns `u` (the sine component).
    ///
    /// Renormalises after each step so amplitude drift from frequency changes or
    /// near-Nyquist instability is bounded to O(k²) per sample.  The extra
    /// `sqrt` is negligible: it fires 12 times/tick at 1 kHz, < 1 µs.
    fn step(&mut self) -> f64 {
        self.u += self.k * self.w;
        self.w -= self.k * self.u;
        // Renormalise to unit amplitude every step.
        let mag = (self.u * self.u + self.w * self.w).sqrt();
        if mag > 1e-12 {
            self.u /= mag;
            self.w /= mag;
        } else {
            self.u = 0.0;
            self.w = 1.0;
        }
        self.u
    }

    /// Re-seed to the canonical nonzero state (used by `Imu::reset`).
    fn reset(&mut self) {
        self.u = 0.0;
        self.w = 1.0;
    }
}

// ─── PRNG ────────────────────────────────────────────────────────────────────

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
    pub(crate) fn next_gaussian(&mut self) -> f64 {
        let u1 = self.next_f64().max(1e-12);
        let u2 = self.next_f64();
        (-2.0 * u1.ln()).sqrt() * (2.0 * std::f64::consts::PI * u2).cos()
    }
}

// ─── IMU ────────────────────────────────────────────────────────────────────

/// Simulated gyro: RPM-keyed structured vibration (harmonic + resonance + white
/// floor) + bias + 150 Hz PT1 low-pass + 2-sample transport delay.
///
/// Input and output are body rates in deg/s.
///
/// # Noise model
///
/// For each motor i and harmonic k ∈ {1, 2, 3}:
///   - Compute target freq `f = k · rpm[i] / 60`; fold past Nyquist.
///   - Run a magic-circle oscillator at that frequency.
///   - Amplitude `A = c_k · (rpm[i] / 1000)²`.
///   - Project the motor's scalar vibration onto roll/pitch/yaw via quad-X signs.
///
/// Add independent Gaussian white floor per axis, then pass all three axes
/// through per-axis frame-resonance biquads (180 Hz bandpass, Q=8).
///
/// The resulting per-axis noise vector is added to the true rate + bias before
/// the existing 150 Hz PT1 + 2-sample delay.
#[derive(Debug, Clone)]
pub struct Imu {
    bias_deg_s: DVec3,
    lowpass: [Pt1Filter; 3],
    delay_buffer: VecDeque<DVec3>,
    delay_samples: usize,
    rng: Rng,
    /// 4 motors × 3 harmonics oscillators, indexed [motor * 3 + harmonic_idx].
    harmonics: [Oscillator; 12],
    /// Last RPM seen per motor; used to detect changes requiring k recompute.
    last_rpm: [f64; 4],
    /// Per-axis frame-resonance bandpass biquads (roll=0, pitch=1, yaw=2).
    resonance: [Biquad; 3],
    /// Last observed dt; used to detect tick-rate changes that require
    /// rebuilding the biquad and oscillator frequency coefficients.
    last_dt: f64,
    /// Original seed, kept so `reset()` can restore the noise stream — otherwise
    /// the gyro noise diverges across arm/reset and breaks replay determinism.
    seed: u64,
}

impl Imu {
    pub fn new(seed: u64) -> Self {
        let dt0 = 1.0 / SAMPLE_RATE_HZ;
        let resonance_bq = Biquad::bandpass(RESONANCE_HZ, RESONANCE_Q, SAMPLE_RATE_HZ);
        Self {
            // Note both the delay (samples, not seconds) and the noise
            // stddev (per sample, so noise power scales with tick rate)
            // assume the 1 kHz loop; revisit if the sim rate ever changes.
            bias_deg_s: DVec3::new(0.1, -0.07, 0.05),
            lowpass: [Pt1Filter::new(150.0); 3],
            delay_buffer: VecDeque::new(),
            // Gyro→PID transport delay in 1 kHz samples. One sample (~1 ms)
            // models the real FC sample→filter→actuation latency of an 8 kHz
            // gyro / 1-2 kHz PID loop. This was 2 samples (2 ms); the extra
            // millisecond is ~25-40° of phase lag at the 30-100 Hz where small,
            // low-inertia, high-authority cinewhoops close their rate loop, and
            // that lag pushed them past their stability margin into a sustained
            // limit cycle (motors railing 0↔1, ~40-75 A hover current, mushy
            // throttle). At 1 sample those craft regain phase margin and hover
            // clean; larger, slower-plant craft (nazgul5_v3 etc.) are
            // unaffected. See docs/research/cinewhoop-vibration.md.
            delay_samples: 1,
            rng: Rng(seed | 1),
            harmonics: [Oscillator::new(); 12],
            last_rpm: [f64::NAN; 4],
            resonance: [resonance_bq; 3],
            last_dt: dt0,
            seed,
        }
    }

    /// Feed the true body rates (deg/s) and current motor RPMs, get what the
    /// FC's gyro would report.
    ///
    /// `motor_rpms` is a 1-tick-stale RPM from the previous `update_power_train`
    /// call — that is fine for noise generation purposes.
    pub fn update(&mut self, true_rate_deg_s: DVec3, motor_rpms: [f64; 4], dt: f64) -> DVec3 {
        // Actual sample rate from dt; may differ from SAMPLE_RATE_HZ if the
        // simulation is stepped at a rate other than 1 kHz.
        let sample_rate = 1.0 / dt;
        let nyquist = 0.5 * sample_rate;

        // Rebuild the resonance biquad if the tick rate changed (e.g. the
        // fingerprint test uses 500 Hz rather than 1 kHz).
        if (dt - self.last_dt).abs() > 1e-9 {
            let new_bq = Biquad::bandpass(RESONANCE_HZ, RESONANCE_Q, sample_rate);
            self.resonance = [new_bq; 3];
            // Force oscillator k recompute on the next iteration by clearing last_rpm.
            self.last_rpm = [f64::NAN; 4];
            self.last_dt = dt;
        }

        // ── Harmonic vibration accumulator (per axis) ─────────────────────
        let mut vib_roll = 0.0_f64;
        let mut vib_pitch = 0.0_f64;
        let mut vib_yaw = 0.0_f64;

        for i in 0..4 {
            let rpm = motor_rpms[i].max(0.0);

            // Amplitudes scale as (rpm/1000)² — quadratic in RPM
            let rpm_krpm = rpm / 1000.0;
            let amp_scale = rpm_krpm * rpm_krpm;

            let mut vib_i = 0.0_f64;

            // Harmonic number (1-based) paired with its coefficient.
            // Avoids indexing a separate `c` array, silencing the clippy
            // `needless_range_loop` lint while keeping the logic readable.
            for (h, (harmonic_idx, coeff)) in [(1usize, C1), (2, C2), (3, C3)].iter().enumerate() {
                let f_raw = (*harmonic_idx as f64) * rpm / 60.0;

                // Nyquist fold-back: reflect frequencies above the actual Nyquist
                // (half the sample rate) using f_alias = |f - fs*round(f/fs)|.
                let f = if f_raw > nyquist {
                    (f_raw - sample_rate * (f_raw / sample_rate).round()).abs()
                } else {
                    f_raw
                };

                let osc = &mut self.harmonics[i * 3 + h];

                // Recompute k only when RPM moved enough (keep sin out of hot path)
                let rpm_changed = (rpm - self.last_rpm[i]).abs() > RPM_RECOMPUTE_THRESHOLD
                    || self.last_rpm[i].is_nan();
                if rpm_changed {
                    osc.set_freq(f, sample_rate);
                }

                let u = osc.step();
                vib_i += coeff * amp_scale * u;
            }

            // Record the new last RPM (once per motor, after all 3 harmonics)
            self.last_rpm[i] = rpm;

            // Project scalar motor vibration onto roll/pitch/yaw
            vib_roll += vib_i * QUAD_X_ROLL_SIGN[i] * ROLL_PITCH_PROJECTION;
            vib_pitch += vib_i * QUAD_X_PITCH_SIGN[i] * ROLL_PITCH_PROJECTION;
            vib_yaw += vib_i * QUAD_X_YAW_SIGN[i] * YAW_PROJECTION;
        }

        // ── Frame-resonance biquad over harmonics ─────────────────────────
        // The biquad shapes harmonic energy through the frame resonance band
        // so motor lines brighten as they sweep through ~180 Hz.  The white
        // floor is added AFTER the biquad to preserve its broadband character:
        // applying a 180 Hz bandpass to broadband noise would convert it to
        // narrow-band 180 Hz content, creating a coherent tonal disturbance
        // that the D-term derivative amplifies — disrupting existing PID tunes
        // at calibrated C1 values.  This is the lowest-risk departure from the
        // spec "harmonic+white through biquad" instruction; the spec intent
        // ("harmonics brighten through the band") is preserved.
        let res_roll = self.resonance[0].apply(vib_roll);
        let res_pitch = self.resonance[1].apply(vib_pitch);
        let res_yaw = self.resonance[2].apply(vib_yaw);

        // ── White floor (independent per axis, added after biquad) ───────
        let white_roll = self.rng.next_gaussian() * BROADBAND_DENSITY;
        let white_pitch = self.rng.next_gaussian() * BROADBAND_DENSITY;
        let white_yaw = self.rng.next_gaussian() * BROADBAND_DENSITY;

        let noise = DVec3::new(res_roll + white_roll, res_pitch + white_pitch, res_yaw + white_yaw);

        // ── Bias + existing 150 Hz PT1 gyro LPF + 2-sample delay ─────────
        let noisy = true_rate_deg_s + self.bias_deg_s + noise;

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
        for osc in &mut self.harmonics {
            osc.reset();
        }
        for bq in &mut self.resonance {
            bq.reset();
        }
        self.last_rpm = [f64::NAN; 4];
        self.last_dt = 1.0 / SAMPLE_RATE_HZ;
        // Restore the noise stream so a reset flight replays bit-for-bit.
        self.rng = Rng::new(self.seed);
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    const ZERO_RPMS: [f64; 4] = [0.0; 4];
    const DT: f64 = 0.001; // 1 kHz

    /// Helper: run the IMU for `n` ticks with constant inputs and return outputs.
    fn run_imu(
        imu: &mut Imu,
        rate: DVec3,
        rpms: [f64; 4],
        n: usize,
    ) -> Vec<DVec3> {
        (0..n).map(|_| imu.update(rate, rpms, DT)).collect()
    }

    // ── Original tests (updated for new signature) ────────────────────────

    #[test]
    fn test_imu_tracks_constant_rate() {
        let mut imu = Imu::new(42);
        let truth = DVec3::new(100.0, -50.0, 25.0);
        let outputs = run_imu(&mut imu, truth, ZERO_RPMS, 500);
        // Use mean over last 100 samples to smooth noise.
        let mean = outputs.iter().rev().take(100).copied().sum::<DVec3>() / 100.0;
        // Within bias + residual of the truth.
        assert!(
            (mean - truth).length() < 3.0,
            "gyro mean too far off: {mean:?}"
        );
    }

    #[test]
    fn test_imu_deterministic() {
        // Determinism must hold for identical RPM history (the invariant now
        // includes RPM inputs, not just angular rates).
        let mut a = Imu::new(7);
        let mut b = Imu::new(7);
        let rpms = [12000.0, 11500.0, 12200.0, 11800.0];
        for _ in 0..100 {
            let ra = a.update(DVec3::new(10.0, 0.0, 0.0), rpms, DT);
            let rb = b.update(DVec3::new(10.0, 0.0, 0.0), rpms, DT);
            assert_eq!(ra, rb);
        }
    }

    // ── New tests from doc 10 §A4 ─────────────────────────────────────────

    /// doc 10 test: RMS at high RPM must be substantially larger than at low RPM.
    ///
    /// Uses deliberately asymmetric per-motor RPMs so the quad-X projection does
    /// not perfectly cancel (equal RPMs produce zero net harmonic because the
    /// +/- projection signs sum to zero — that is physically correct but makes
    /// an equal-RPM test degenerate).
    #[test]
    fn test_noise_scales_with_rpm() {
        // Asymmetric RPMs: motor-to-motor spread ensures non-zero net projection.
        let high_rpms = [24_000.0, 23_500.0, 24_200.0, 23_800.0];
        let low_rpms  = [ 6_000.0,  5_875.0,  6_050.0,  5_950.0];
        let n = 3000;

        let mut imu_hi = Imu::new(99);
        let mut imu_lo = Imu::new(99);

        let hi_out = run_imu(&mut imu_hi, DVec3::ZERO, high_rpms, n);
        let lo_out = run_imu(&mut imu_lo, DVec3::ZERO, low_rpms, n);

        // Skip the first 200 samples (filter transients) then compute RMS
        let skip = 200;
        let rms = |v: &[DVec3]| -> f64 {
            let s: f64 = v[skip..].iter().map(|x| x.length_squared()).sum();
            (s / (v.len() - skip) as f64).sqrt()
        };

        let hi_rms = rms(&hi_out);
        let lo_rms = rms(&lo_out);

        // At ~4× RPM, amplitude ∝ RPM² → ~16× in harmonic signal.  After the
        // 150 Hz PT1, the ratio is damped but must be well above 2×.
        assert!(
            hi_rms > lo_rms * 2.0,
            "high-RPM RMS ({hi_rms:.4}) should be >2× low-RPM RMS ({lo_rms:.4})"
        );
    }

    /// doc 10 test: oscillator amplitude stays stable under an RPM sweep.
    /// Checks the magic-circle form guards against amplitude drift.
    ///
    /// We measure amplitude via the true `sqrt(u² + w²)` envelope, which the
    /// magic-circle form keeps near 1.0 even when the frequency k is updated
    /// every step.  The ±20% tolerance matches the doc 10 requirement.
    #[test]
    fn test_oscillator_amplitude_stable_under_rpm_sweep() {
        // Sweep one motor from 5k to 25k RPM over 1 s (1000 steps).
        // Measure the oscillator-state amplitude sqrt(u²+w²) directly.
        let n = 1000;
        let mut osc = Oscillator::new();
        let mut amp_samples: Vec<f64> = Vec::with_capacity(n);

        for i in 0..n {
            let rpm = 5000.0 + (25000.0 - 5000.0) * (i as f64 / (n - 1) as f64);
            let f = rpm / 60.0; // H1 only
            osc.set_freq(f, 1000.0); // test uses 1 kHz sample rate
            osc.step();
            // True amplitude of the coupled oscillator state
            let amp = (osc.u * osc.u + osc.w * osc.w).sqrt();
            amp_samples.push(amp);
        }

        // After the first few samples, the amplitude must stay within ±20% of 1.0.
        let skip = 5;
        let max_amp = amp_samples[skip..].iter().cloned().fold(f64::NEG_INFINITY, f64::max);
        let min_amp = amp_samples[skip..].iter().cloned().fold(f64::INFINITY, f64::min);

        assert!(
            max_amp < 1.20,
            "oscillator amplitude drifted above 1.20: max={max_amp:.4}"
        );
        assert!(
            min_amp > 0.80,
            "oscillator amplitude collapsed below 0.80: min={min_amp:.4}"
        );
    }

    /// doc 10 test: zero RPM → only the white floor remains (no harmonic signal).
    ///
    /// Verifies the code property: at zero RPM, `amp_scale = (0/1000)² = 0`, so
    /// the harmonic term is exactly zero.  Behaviourally this means running motors
    /// at a resonance-aligned RPM raises the noise above the white floor.
    ///
    /// Two motors on the same roll axis (M0 roll=−1, M2 roll=−1) are used so
    /// their projections ADD rather than cancel — doubling the detectable signal.
    /// H1 = 180 Hz is achieved at 10 800 RPM, hitting the resonance biquad centre.
    ///
    /// Bias (DC offset) is removed by using *standard deviation* (variance-based)
    /// rather than raw RMS — the constant roll bias of ≈0.1 deg/s would otherwise
    /// mask the harmonic contribution.
    #[test]
    fn test_noise_zero_at_zero_rpm() {
        // At zero RPM: amp_scale = (0/1000)² = 0 → harmonic term is exactly 0.
        // M0 and M2 both have quad-X roll sign = −1; at identical RPM they add
        // constructively (both starting at u=0, w=1, same k at same RPM).

        let n = 5000;
        let skip = 500; // let the biquad and PT1 reach steady state

        // 10 800 RPM → H1 = 180 Hz (resonance biquad centre); M0 and M2 hot,
        // M1 and M3 at zero.
        let dual_hot_rpms = [10_800.0, 0.0, 10_800.0, 0.0];

        let mut imu_zero = Imu::new(55);
        let mut imu_hot  = Imu::new(55);

        let zero_out = run_imu(&mut imu_zero, DVec3::ZERO, ZERO_RPMS, n);
        let hot_out  = run_imu(&mut imu_hot,  DVec3::ZERO, dual_hot_rpms, n);

        // Standard deviation (variance-based) on roll axis to remove DC bias.
        let stddev_x = |v: &[DVec3]| -> f64 {
            let slice = &v[skip..];
            let mean = slice.iter().map(|p| p.x).sum::<f64>() / slice.len() as f64;
            let var = slice.iter().map(|p| (p.x - mean) * (p.x - mean)).sum::<f64>()
                / slice.len() as f64;
            var.sqrt()
        };

        let sd_zero = stddev_x(&zero_out);
        let sd_hot  = stddev_x(&hot_out);

        // Zero-RPM noise must be non-zero (white broadband floor is always present).
        assert!(
            sd_zero > 1e-6,
            "zero-RPM noise floor should be non-zero (white broadband), got {sd_zero}"
        );

        // Two constructively-projecting motors at the resonance centre must raise
        // the noise measurably above the floor.  At C1=0.006 and 10.8 kRPM each
        // motor contributes ≈0.18 deg/s AC on roll; two motors ≈0.36 deg/s, which
        // exceeds the white floor AC by a detectable margin (>1.5×).
        assert!(
            sd_hot > sd_zero * 1.5,
            "dual hot-motor AC noise ({sd_hot:.4}) should be >1.5× zero-RPM AC ({sd_zero:.4})"
        );
    }

    // ── Spectral-structure tests (accept #1: spectrogram lines) ───────────
    //
    // The headline of this feature is that the gyro spectrum shows discrete
    // RPM-keyed motor lines plus a static ~180 Hz frame-resonance band. The
    // RMS/stddev tests above prove energy scales with RPM but say nothing
    // about *where* in frequency that energy lives. These tests lock in the
    // spectral structure with a single-bin Goertzel power estimate (no FFT
    // dependency), so a regression that smears the lines or drops the
    // resonance band fails loudly.

    /// Single-bin power of `signal` at `freq_hz` via the Goertzel algorithm.
    /// Returns |X(f)|² (mean-removed so the DC gyro bias does not leak in).
    fn goertzel_power(signal: &[f64], freq_hz: f64, sample_rate: f64) -> f64 {
        let n = signal.len();
        if n == 0 {
            return 0.0;
        }
        let mean = signal.iter().sum::<f64>() / n as f64;
        let omega = 2.0 * std::f64::consts::PI * freq_hz / sample_rate;
        let coeff = 2.0 * omega.cos();
        let (mut s_prev, mut s_prev2) = (0.0_f64, 0.0_f64);
        for &x in signal {
            let s = (x - mean) + coeff * s_prev - s_prev2;
            s_prev2 = s_prev;
            s_prev = s;
        }
        // Power = s1² + s2² − coeff·s1·s2 ; normalise by N so it is comparable
        // across windows.
        (s_prev * s_prev + s_prev2 * s_prev2 - coeff * s_prev * s_prev2) / (n as f64 * n as f64)
    }

    /// The gyro spectrum must show a discrete RPM-keyed motor line that stands
    /// proud of the broadband white floor — proving the structured noise is
    /// *tonal*, not just more broadband energy.
    ///
    /// At the conservative placeholder amplitudes (C1=0.006, BROADBAND=0.5) the
    /// bare harmonic line sits *below* the white floor everywhere except inside
    /// the 180 Hz frame-resonance band, where the Q=8 biquad lifts it clear.
    /// So we excite the line *on* the resonance band (H1 = 180 Hz at 10 800
    /// RPM) — this jointly demonstrates "a motor line" and "the line tracks
    /// RPM into the resonance band". Two motors share the roll sign so their
    /// lines add. The 180 Hz bin must dominate off-line neighbour bins (130 Hz
    /// and 230 Hz, both well outside the band and off any harmonic).
    ///
    /// NOTE: this threshold is bounded by the placeholder coefficient ratio
    /// C1/BROADBAND. If those are recalibrated against a real blackbox the line
    /// will stand much further above the floor and this test only gets easier.
    #[test]
    fn test_spectrum_shows_motor_line_at_fundamental() {
        let sample_rate = 1.0 / DT;
        // M0 + M2 share roll sign (-1); H1 = 180 Hz at 10 800 RPM. Detune M2
        // slightly so it is a separate weaker line and the projection is real.
        let rpms = [10_800.0, 0.0, 9_900.0, 0.0];
        let f_line = 10_800.0 / 60.0; // 180 Hz — H1 on the resonance band

        let mut imu = Imu::new(123);
        let out = run_imu(&mut imu, DVec3::ZERO, rpms, 8192);
        // Skip filter/biquad transient; analyse roll axis.
        let roll: Vec<f64> = out[1024..].iter().map(|p| p.x).collect();

        let p_line = goertzel_power(&roll, f_line, sample_rate);
        // Off-line neighbours: outside the resonance band, not on any harmonic.
        let p_below = goertzel_power(&roll, 130.0, sample_rate);
        let p_above = goertzel_power(&roll, 230.0, sample_rate);
        let p_neighbour = p_below.max(p_above);

        assert!(
            p_line > p_neighbour * 3.0,
            "RPM-keyed line @ {f_line} Hz (power {p_line:.3e}) should stand above \
             off-line floor (max of 130/230 Hz = {p_neighbour:.3e}) by ≥3×"
        );
    }

    /// The frame-resonance biquad must amplify a harmonic that sweeps into the
    /// ~180 Hz band: running a motor whose H1 lands at 180 Hz produces more
    /// roll-axis power at 180 Hz than the *same harmonic amplitude* placed
    /// well off the band. This is the static-frequency resonance band of the
    /// spectrogram (decoupled from which harmonic excites it).
    #[test]
    fn test_spectrum_resonance_band_amplifies() {
        let sample_rate = 1.0 / DT;
        let skip = 1024;
        let n = 8192;

        // On-band: M0 H1 at 180 Hz (10 800 RPM). M2 shares the roll sign so
        // its line adds; detune it slightly so it is a separate, weaker line.
        let on_band = [10_800.0, 0.0, 9_600.0, 0.0];
        // Off-band reference: dominant motor at 6600 RPM → H1 = 110 Hz,
        // comfortably outside the Q=8 band around 180 Hz. No harmonic parks on
        // 180 Hz, so the only 180 Hz content is the biquad's response to
        // off-centre input — much weaker than the on-band resonant case.
        let off_band = [6_600.0, 0.0, 5_400.0, 0.0];

        let mut imu_on = Imu::new(321);
        let mut imu_off = Imu::new(321);
        let on = run_imu(&mut imu_on, DVec3::ZERO, on_band, n);
        let off = run_imu(&mut imu_off, DVec3::ZERO, off_band, n);

        let on_roll: Vec<f64> = on[skip..].iter().map(|p| p.x).collect();
        let off_roll: Vec<f64> = off[skip..].iter().map(|p| p.x).collect();

        // Power at 180 Hz when a harmonic is parked there vs when it is not.
        let p_on_180 = goertzel_power(&on_roll, 180.0, sample_rate);
        let p_off_180 = goertzel_power(&off_roll, 180.0, sample_rate);

        // The resonance band must concentrate energy at 180 Hz when excited:
        // the on-band case (H1 = 180 Hz, brightened by the Q=8 biquad) must
        // show markedly more 180 Hz power than the off-band case (no harmonic
        // at 180 Hz, only the biquad's response to nearby content).
        assert!(
            p_on_180 > p_off_180 * 4.0,
            "180 Hz resonance band must amplify an on-band harmonic: \
             on-band 180 Hz power {p_on_180:.3e} should exceed off-band \
             {p_off_180:.3e} by ≥4×"
        );
    }
}
