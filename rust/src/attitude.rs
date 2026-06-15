//! Mahony complementary attitude estimator — Epic 5.
//!
//! Mirrors Betaflight's `imuMahonyAHRSupdate` (see BF src/main/flight/imu.c).
//! Fuses noisy gyro (from the Epic-1 IMU model) with a synthetic body-frame
//! specific force to produce an estimated attitude quaternion.  The estimated
//! quaternion is fed into the Angle / Horizon level loop instead of the true
//! orientation so pilots see realistic bounce-back after punch-outs.
//!
//! # Coordinate convention
//! Matches the rest of the sim:
//!   - X = right (pitch axis), Y = forward (roll axis), Z = up (yaw axis).
//!   - `q` rotates vectors from body → world: `v_world = q * v_body`.
//!   - Gravity in world frame = (0, 0, −g).  In the body frame the specific
//!     force on a hovering craft is `R^T * (0, 0, g) = (0, 0, g)` when level.
//!
//! # Mahony algorithm (BF-parity)
//!
//! At each step:
//!   1. Normalise the specific-force vector `f`; skip the accel correction if
//!      its magnitude falls outside the trust window [0.81, 1.21] g² (i.e.
//!      the trust window is checked on the SQUARED magnitude, matching BF's
//!      `accSquaredNorm`).
//!   2. Compute the error cross-product: `e = f_hat × gravity_body`.
//!      `gravity_body` is the estimated gravity direction in the body frame
//!      (third column of the estimated DCM: `R_est^T * ẑ`).
//!   3. Accumulate the P term: `ω_corr = Kp * e + Ki * integral_err`.
//!   4. Add the correction to the gyro measurement in rad/s.
//!   5. Integrate via first-order quaternion kinematics.
//!
//! # Parameters (PLACEHOLDER — calibrate against strapped-down blackbox)
//!
//! | Constant            | Value     | Source                              |
//! |---------------------|-----------|-------------------------------------|
//! | `KP`                | 0.25      | BF default imuMahonyKp              |
//! | `KI`                | 0.0       | BF default (disabled)               |
//! | `ACCEL_TRUST_SQ_LO` | 0.81      | 0.9 g squared                       |
//! | `ACCEL_TRUST_SQ_HI` | 1.21      | 1.1 g squared                       |
//! | `GYRO_BIAS_DEG_S`   | see below | matches Imu bias_deg_s placeholder  |
//! | `ACCEL_NOISE_G`     | 0.005 g   | white noise RMS on each accel axis  |

use glam::{DQuat, DVec3};

use crate::imu::Rng;

// ─── Tuning constants ─────────────────────────────────────────────────────────
// PLACEHOLDER VALUES — calibrate against strapped-down blackbox data.
// (Doc ref: docs/research/realism-gap/ Epic 5 plan)

/// Mahony proportional gain (attitude correction per unit cross-product error).
/// BF default: 0.25.  Higher values = faster snap to accel, more accel noise
/// fed into the estimate; lower = gyro-drifts more during high-g manoeuvres.
pub const KP: f64 = 0.25;

/// Mahony integral gain (integral winds up and removes steady-state heading
/// error when Ki>0).  BF runs Ki=0 in practice; we follow that.
pub const KI: f64 = 0.0;

/// Lower bound of the accel magnitude-squared trust window (0.9 g)² = 0.81 g².
/// If `|f|² < ACCEL_TRUST_SQ_LO` the correction is skipped (likely free-fall
/// or sustained 0-g push-out).
pub const ACCEL_TRUST_SQ_LO: f64 = 0.81; // (0.9)²

/// Upper bound of the accel magnitude-squared trust window (1.1 g)² = 1.21 g².
/// Values above this indicate an aggressive manoeuvre; correction is skipped to
/// avoid pulling the estimate toward the centripetal acceleration direction.
pub const ACCEL_TRUST_SQ_HI: f64 = 1.21; // (1.1)²

/// White-noise RMS added to each synthetic accelerometer axis (g units).
/// PLACEHOLDER: 0.005 g matches a typical MEMS sensor noise floor.
/// Increase to see more accel-noise coupling into the attitude estimate.
pub const ACCEL_NOISE_G: f64 = 0.005;

/// Injected gyro bias (deg/s) that the Mahony filter sees on top of the
/// Epic-1 structured noise.  Matches `Imu::bias_deg_s` signs/magnitudes
/// so both noise sources share the same calibration target.
///
/// Roll/X: +0.1  Pitch/Y: −0.07  Yaw/Z: +0.05  (PLACEHOLDER).
pub const GYRO_BIAS_DEG_S: DVec3 = DVec3::new(0.1, -0.07, 0.05);

/// deg → rad conversion factor used in the estimator inner loop.
const DEG_TO_RAD: f64 = std::f64::consts::PI / 180.0;

// ─── MahonyEstimator ─────────────────────────────────────────────────────────

/// Mahony complementary filter — attitude estimator.
///
/// Maintains an estimated orientation quaternion `q_est` that integrates
/// the noisy gyro signal and corrects it against the body-frame gravity
/// direction derived from the physical accelerometer reading.
///
/// Only the constructor is public (created inside `RealisticPhysics`).
/// The update method is called every FC tick with the gyro output from the
/// Epic-1 `Imu` and the synthetic specific force.
#[derive(Debug, Clone)]
pub struct MahonyEstimator {
    /// Estimated orientation: body → world rotation quaternion.
    q_est: DQuat,
    /// Integral error accumulator (only used when KI > 0).
    integral_err: DVec3,
    /// PRNG for accel white noise (seeded separately from Imu's rng so the
    /// two noise sources are statistically independent).
    rng: Rng,
}

impl MahonyEstimator {
    /// Create an estimator initialised to the identity orientation (level).
    /// `seed` should differ from the `Imu` seed to keep the two RNGs
    /// statistically independent (the caller uses `seed + 1`).
    pub fn new(seed: u64) -> Self {
        Self {
            q_est: DQuat::IDENTITY,
            integral_err: DVec3::ZERO,
            rng: Rng::new(seed),
        }
    }

    /// Reset to the supplied true orientation and clear integral error.
    ///
    /// Called on arm/reset so the estimator starts from the known physical
    /// attitude rather than converging from the identity.
    pub fn reset(&mut self, true_orientation: DQuat) {
        self.q_est = true_orientation.normalize();
        self.integral_err = DVec3::ZERO;
    }

    /// Return the current estimated orientation quaternion (body → world).
    #[inline]
    pub fn q_est(&self) -> DQuat {
        self.q_est
    }

    /// Update the estimator one step.
    ///
    /// # Arguments
    /// * `gyro_deg_s` — body-frame rates from the Epic-1 IMU (deg/s, noisy).
    /// * `true_linear_accel_world` — world-frame TOTAL kinematic acceleration
    ///   of the CoG (`force/mass` where force includes thrust, gravity, and
    ///   drag).  This is the net acceleration including gravity's contribution;
    ///   it is zero in hover (thrust cancels gravity), upward-positive during
    ///   a punch-out.
    /// * `true_orientation` — true physics orientation (body→world) used to
    ///   synthesise the body-frame specific force.
    /// * `dt` — simulation step (seconds).
    ///
    /// # Specific-force derivation (sign convention check)
    ///
    /// `true_linear_accel_world` = `a_total` = `(thrust + gravity + drag) / mass`
    ///
    /// An ideal accelerometer measures the **specific force** (reaction to
    /// gravity, positive-up when stationary):
    ///   `f = a_total − g_down_world = a_total + g_up_world`
    ///
    /// where `g_up_world = (0, 0, +9.81)` (the up-reaction convention used
    /// by BF and most MEMS chips).
    ///
    /// Sanity checks:
    /// * **Hover**: `a_total = 0` → `f = (0, 0, +g)` → `|f|² = g²` → inside
    ///   trust window → accel correction active ✓
    /// * **2 g punch** (thrust = 3 g, gravity = −g, net = +2 g):
    ///   `a_total = (0,0,2g)` → `f = (0,0,3g)` → `|f|² = 9g²` → OUTSIDE
    ///   [0.81, 1.21] g² trust window → correction suppressed ✓
    ///
    /// In body frame at level orientation: `Rᵀ·(0,0,+g) = (0,0,+g)` ✓
    pub fn update(
        &mut self,
        gyro_deg_s: DVec3,
        true_linear_accel_world: DVec3,
        true_orientation: DQuat,
        dt: f64,
    ) {
        // ── 1. Synthesise body-frame specific force with noise ────────────────
        //
        // `true_linear_accel_world` is the TOTAL kinematic acceleration
        // (force/mass, gravity already included).  The specific force that an
        // accelerometer reads is:
        //
        //   f = a_total + g_up_world
        //
        // where g_up_world = (0,0,+9.81) (up-reaction convention, same as BF).
        //
        // At hover: a_total = 0  →  f = (0,0,+g)          |f|² = g²  ✓
        // At 2g up: a_total = (0,0,2g) → f = (0,0,3g)     |f|² = 9g² > trust ✓
        //
        // We normalise f before feeding Mahony, so the 9.81 scale cancels out
        // and only the direction matters.
        let g_up_world = DVec3::new(0.0, 0.0, crate::config::GRAVITY);
        let g_body = true_orientation.inverse() * (true_linear_accel_world + g_up_world);

        // Add independent accel white noise (each axis).
        let noise_g = DVec3::new(
            self.rng.next_gaussian() * ACCEL_NOISE_G,
            self.rng.next_gaussian() * ACCEL_NOISE_G,
            self.rng.next_gaussian() * ACCEL_NOISE_G,
        );
        let f_body = g_body + noise_g * crate::config::GRAVITY; // convert noise from g to m/s²

        // ── 2. Mahony accel correction ────────────────────────────────────────
        //
        // Normalise the specific force; skip if outside trust window.
        let f_len_sq = f_body.length_squared();
        // Trust window on magnitude-squared in (m/s²)².  ACCEL_TRUST_SQ_* are
        // in g², so scale to (m/s²)² by multiplying by g².
        let g_sq = crate::config::GRAVITY * crate::config::GRAVITY;
        let trust_lo = ACCEL_TRUST_SQ_LO * g_sq;
        let trust_hi = ACCEL_TRUST_SQ_HI * g_sq;

        let mut err = DVec3::ZERO;
        if f_len_sq >= trust_lo && f_len_sq <= trust_hi {
            let f_hat = f_body / f_len_sq.sqrt(); // normalised specific force

            // Estimated gravity direction in the body frame: the third column
            // of Rᵀ, which is the third row of R.  Since q rotates body→world,
            // R * ê_z (world up = (0,0,1)) gives the column we want when
            // transposed back: R^T * ê_z.
            let grav_est = self.q_est.inverse() * DVec3::Z; // body-frame estimated up

            // Cross-product error: drives the correction toward aligning
            // estimated up with measured up.
            err = f_hat.cross(grav_est);
        }

        // ── 3. Integral term (KI ≈ 0 → negligible) ───────────────────────────
        if KI > 0.0 {
            self.integral_err += err * (KI * dt);
        }

        // ── 4. Gyro correction ────────────────────────────────────────────────
        //
        // Convert Epic-1 noisy gyro from deg/s to rad/s and add the Mahony
        // P correction (+ I accumulated term).
        let gyro_rad_s = gyro_deg_s * DEG_TO_RAD + err * KP + self.integral_err;

        // ── 5. Quaternion integration (first-order) ───────────────────────────
        //
        // qdot = 0.5 * q ⊗ [0, ω]
        // q(t+dt) = normalise(q + qdot * dt)
        let speed = gyro_rad_s.length();
        if speed > 1e-10 {
            let delta = DQuat::from_axis_angle(gyro_rad_s / speed, speed * dt);
            self.q_est = (self.q_est * delta).normalize();
        }
    }
}

// ─── Tests ────────────────────────────────────────────────────────────────────

#[cfg(test)]
mod tests {
    use super::*;

    const DT: f64 = 0.001; // 1 kHz
    const G: f64 = crate::config::GRAVITY;

    /// Helper: run the estimator with a true-level orientation and zero linear
    /// acceleration for `n` steps.  Returns the final estimated orientation.
    fn run_level(n: usize) -> DQuat {
        let mut est = MahonyEstimator::new(42);
        est.reset(DQuat::IDENTITY);
        for _ in 0..n {
            // True orientation: identity (level).  No linear acceleration.
            // Gyro reports zero (no rotation) plus a small persistent bias
            // that matches the IMU bias placeholder.
            let gyro = GYRO_BIAS_DEG_S; // noisy but constant bias, no true rotation
            est.update(gyro, DVec3::ZERO, DQuat::IDENTITY, DT);
        }
        est.q_est()
    }

    /// Hover-level test: after 5 s with zero true rotation and level
    /// orientation, the estimated quaternion must be within 1° of level
    /// (i.e. the Mahony accel correction counteracts gyro bias drift).
    #[test]
    fn test_hover_level_convergence() {
        let steps = 5000; // 5 s at 1 kHz
        let q = run_level(steps);

        // Body-frame estimated up direction.
        let up_est = q.inverse() * DVec3::Z;
        // True up is (0,0,1) when level; measure the tilt angle.
        let tilt_rad = up_est.angle_between(DVec3::Z);
        let tilt_deg = tilt_rad.to_degrees();

        assert!(
            tilt_deg < 1.0,
            "hover-level: estimated tilt {tilt_deg:.3}° (must be < 1°); up_est = {up_est:?}"
        );
    }

    /// Punch-release test: after a brief punch (high linear accel, accel
    /// outside trust window so estimator is gyro-only), check that on release
    /// the estimator does NOT snap back instantly — it converges slowly via
    /// the P gain.  This validates that the trust window suppresses the accel
    /// correction during aggressive manoeuvres.
    #[test]
    fn test_punch_accel_outside_trust_window() {
        let mut est = MahonyEstimator::new(99);
        est.reset(DQuat::IDENTITY);

        // Simulate: gyro reports 180 deg/s pitch-up for 0.1 s (= 18° tilt).
        // Simultaneously inject a very large linear accel (like a punch-out)
        // that pushes the true accel magnitude above 1.1 g (outside trust).
        let gyro_pitch_up = DVec3::new(180.0, 0.0, 0.0); // deg/s body-x (pitch)
        // Punch: linear accel = 5 g upward in world frame.
        let a_punch_world = DVec3::new(0.0, 0.0, 5.0 * G);

        let punch_steps = 100; // 0.1 s
        for _ in 0..punch_steps {
            est.update(gyro_pitch_up, a_punch_world, DQuat::IDENTITY, DT);
        }
        // After punch: estimator should have pitched somewhat.
        let tilt_after_punch = (est.q_est().inverse() * DVec3::Z).angle_between(DVec3::Z).to_degrees();

        // After a 180 deg/s pitch for 0.1 s → ~18° of tilt;
        // trust window OFF during punch so it's pure gyro integration.
        // We just check it tilted meaningfully (at least 10°).
        assert!(
            tilt_after_punch > 10.0,
            "estimator should have tilted during punch-out, got {tilt_after_punch:.2}°"
        );

        // Now release: zero gyro, zero linear accel (back to hover).
        // After 2 s (2000 steps) the estimator should have started returning
        // to level but NOT be instantly level (non-instant recovery).
        let recover_steps = 200; // 0.2 s — partial recovery only
        for _ in 0..recover_steps {
            est.update(DVec3::ZERO, DVec3::ZERO, DQuat::IDENTITY, DT);
        }
        let tilt_after_200ms = (est.q_est().inverse() * DVec3::Z).angle_between(DVec3::Z).to_degrees();

        // Must have started recovering but not be fully level yet.
        // With Kp=0.25 the error closes roughly as (1 - exp(-Kp*t)) from the
        // initial tilt — after 0.2 s at Kp=0.25 it should be partially closed
        // but still > 2° from level.
        assert!(
            tilt_after_200ms > 2.0,
            "estimator should NOT snap instantly level after punch, got {tilt_after_200ms:.2}° (expected >2°)"
        );
        assert!(
            tilt_after_200ms < tilt_after_punch,
            "estimator should have started recovering (before:{tilt_after_punch:.2}° after:{tilt_after_200ms:.2}°)"
        );
    }

    /// Acro-independence test: the estimator is never called when the FC is in
    /// Acro mode (RealisticPhysics wires it only through level_rate_targets).
    /// Here we verify that calling update with perfect inputs produces a
    /// well-normalised quaternion (no NaN / inf).
    #[test]
    fn test_estimator_stays_normalised() {
        let mut est = MahonyEstimator::new(13);
        est.reset(DQuat::IDENTITY);
        // Run 1000 steps with random-ish gyro inputs.
        let big_rate = DVec3::new(360.0, -90.0, 45.0);
        for _ in 0..1000 {
            est.update(big_rate, DVec3::ZERO, DQuat::IDENTITY, DT);
            let q = est.q_est();
            let len = (q.x * q.x + q.y * q.y + q.z * q.z + q.w * q.w).sqrt();
            assert!(
                (len - 1.0).abs() < 1e-9,
                "quaternion not normalised: len={len}"
            );
        }
    }

    /// Regression guard: a REALISTIC ~2 g net punch must push the specific-force
    /// magnitude OUTSIDE the trust window so the accel correction is suppressed.
    ///
    /// This test guards the sign-fix for the specific-force formula.  With the
    /// old (wrong) formula `R^T * (g_up − a_total)` a 2 g upward punch would
    /// yield magnitude = g (inside the window) and corrupt the estimate.
    ///
    /// With the corrected formula `R^T * (a_total + g_up)`:
    ///   a_total = (0, 0, 2g)  →  f = (0, 0, 3g)  →  |f|² = 9g² >> 1.21g²
    ///
    /// The test asserts the trust window rejects the reading and that the
    /// estimator therefore stays on gyro-only integration (it diverges from
    /// the true level orientation, since we inject zero gyro + a level
    /// orientation but let the estimator drift without accel correction).
    #[test]
    fn test_realistic_2g_punch_exits_trust_window() {
        // Compute the specific-force magnitude for a 2g upward punch.
        // a_total = (0, 0, 2g) (thrust = 3g, gravity = -g, net = 2g up).
        let a_total = DVec3::new(0.0, 0.0, 2.0 * G);
        let g_up = DVec3::new(0.0, 0.0, G);
        // Corrected specific force: a_total + g_up
        let f = a_total + g_up;
        let f_len_sq = f.length_squared();
        let g_sq = G * G;

        // Must be OUTSIDE the trust window [0.81, 1.21] g².
        assert!(
            f_len_sq > ACCEL_TRUST_SQ_HI * g_sq,
            "2g punch: |f|² = {f_len_sq:.3} should exceed trust_hi = {:.3} g² = {:.3}; \
             formula gives |f| = {:.3} g",
            ACCEL_TRUST_SQ_HI,
            ACCEL_TRUST_SQ_HI * g_sq,
            f_len_sq.sqrt() / G
        );

        // Also verify the OLD (wrong) formula would have sat INSIDE the window
        // (confirming this test actually guards the regression):
        let f_old = g_up - a_total; // old formula: g_up - a_total
        let f_old_sq = f_old.length_squared();
        assert!(
            f_old_sq >= ACCEL_TRUST_SQ_LO * g_sq && f_old_sq <= ACCEL_TRUST_SQ_HI * g_sq,
            "sanity: old formula for 2g punch should land inside trust window \
             (|f_old|² = {f_old_sq:.3}); if this fails the test guard is invalid"
        );

        // Integration check: run the estimator with a 2g punch and zero gyro
        // for 0.2 s.  With the corrected formula the trust window rejects the
        // accel, so the estimator stays at its initial (identity) orientation
        // — it has no gyro signal to drift and no accel correction to apply.
        let mut est = MahonyEstimator::new(555);
        est.reset(DQuat::IDENTITY);
        for _ in 0..200 {
            // True orientation: level.  True a_total: 2g upward.
            est.update(DVec3::ZERO, a_total, DQuat::IDENTITY, DT);
        }
        // Estimator must NOT have been pulled toward an incorrect direction.
        // (With the old formula it would have been driven toward a WRONG
        // estimated up direction because the accel was inside the trust window.)
        let up_est = est.q_est().inverse() * DVec3::Z;
        let tilt_deg = up_est.angle_between(DVec3::Z).to_degrees();
        assert!(
            tilt_deg < 1.0,
            "2g punch trust-window guard: estimator should be near identity \
             orientation (accel suppressed), but tilt = {tilt_deg:.3}°"
        );
    }

    /// Determinism: two estimators with the same seed and same inputs must
    /// produce identical outputs.
    #[test]
    fn test_estimator_deterministic() {
        let mut a = MahonyEstimator::new(77);
        let mut b = MahonyEstimator::new(77);
        a.reset(DQuat::IDENTITY);
        b.reset(DQuat::IDENTITY);
        let gyro = DVec3::new(30.0, -15.0, 5.0);
        let accel = DVec3::new(0.0, 0.0, 0.5);
        for _ in 0..500 {
            a.update(gyro, accel, DQuat::IDENTITY, DT);
            b.update(gyro, accel, DQuat::IDENTITY, DT);
            assert_eq!(a.q_est(), b.q_est());
        }
    }
}
