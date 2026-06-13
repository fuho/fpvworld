//! Wind & atmospheric turbulence.
//!
//! A [`WindField`] produces a world-frame wind velocity (m/s) at any point and
//! time. The total is the sum of three contributions:
//!
//!   wind = steady + gust + turbulence
//!
//! * **steady** — a constant prevailing-wind vector (direction + magnitude).
//! * **gust** — deterministic "1-cosine" bursts (MIL-F-8785C shape) that ramp
//!   up to a peak and settle back, triggered manually or by the caller.
//! * **turbulence** — three independent Ornstein-Uhlenbeck (OU) processes, one
//!   per world axis. OU is a band-limited (Dryden-flavoured) colored noise: a
//!   first-order low-pass of white noise with a configurable correlation time
//!   `tau` and steady-state standard deviation `sigma`. The exact-discretized
//!   update keeps the stationary variance at `sigma^2` for *any* `dt`, so the
//!   process is unconditionally stable and timestep-independent.
//!
//! The result is meant to be ADDED into the relative-airspeed term of the drag
//! model: the air a drone feels is `v_drone - wind`. See `WIND_INTEGRATION.md`
//! at the repo root for the exact realistic.rs patch.
//!
//! Determinism: turbulence is driven by the same `pub(crate)` xorshift [`Rng`]
//! the IMU uses, so a fixed seed reproduces a wind history bit-for-bit.

use glam::DVec3;

use crate::imu::Rng;

/// Default steady-state turbulence stddev per horizontal axis (m/s). A light
/// breeze for a small quad at a few metres altitude — alive but controllable.
const DEFAULT_SIGMA_HORIZONTAL: f64 = 0.8;
/// Vertical turbulence is gentler so it reads as bumpiness, not lift/drop.
const DEFAULT_SIGMA_VERTICAL: f64 = 0.5;
/// Default horizontal correlation time (s): how long a gust-eddy persists.
const DEFAULT_TAU_HORIZONTAL: f64 = 1.0;
/// Vertical eddies turn over faster than horizontal ones.
const DEFAULT_TAU_VERTICAL: f64 = 0.4;
/// Safety clamp: turbulence magnitude is capped at this many sigma so a freak
/// tail draw can never produce a pathological wind spike.
const TURBULENCE_SIGMA_CLAMP: f64 = 3.0;

/// Standard-normal sample via Box-Muller, built on the xorshift [`Rng`]'s
/// uniform `next_f64`. Mirrors imu.rs's private `next_gaussian` so the wind
/// module reuses the same PRNG without widening that method's visibility.
fn gaussian(rng: &mut Rng) -> f64 {
    let u1 = rng.next_f64().max(1e-12);
    let u2 = rng.next_f64();
    (-2.0 * u1.ln()).sqrt() * (2.0 * std::f64::consts::PI * u2).cos()
}

/// Scalar Ornstein-Uhlenbeck process: temporally-correlated zero-mean noise
/// with stationary stddev `sigma` and correlation time `tau`.
///
/// Exact discrete update (NOT an Euler approximation):
///   a = exp(-dt/tau)
///   x <- a * x + sigma * sqrt(1 - a^2) * N(0,1)
/// The injection scale `sigma*sqrt(1-a^2)` is chosen so the stationary variance
/// stays `sigma^2` regardless of `dt`.
#[derive(Debug, Clone)]
struct OrnsteinUhlenbeck {
    value: f64,
    sigma: f64,
    tau: f64,
}

impl OrnsteinUhlenbeck {
    fn new(sigma: f64, tau: f64) -> Self {
        Self {
            value: 0.0,
            sigma,
            // Guard against a zero/negative tau collapsing the decay factor.
            tau: tau.max(1e-6),
        }
    }

    /// Advance by `dt` seconds, drawing one standard-normal sample from `rng`.
    fn step(&mut self, dt: f64, rng: &mut Rng) -> f64 {
        let a = (-dt / self.tau).exp();
        let injection = self.sigma * (1.0 - a * a).sqrt();
        self.value = a * self.value + injection * gaussian(rng);
        // Clamp the tail: OU is already variance-bounded, this just rules out
        // freak spikes from the Gaussian draw.
        let limit = self.sigma * TURBULENCE_SIGMA_CLAMP;
        self.value = self.value.clamp(-limit, limit);
        self.value
    }

    fn reset(&mut self) {
        self.value = 0.0;
    }
}

/// A deterministic "1-cosine" gust (MIL-F-8785C): the wind ramps smoothly from
/// 0 to `peak` over `rise` seconds, holds, then ramps back down over `rise`
/// seconds — an S-curve bump along a fixed direction.
#[derive(Debug, Clone)]
struct CosineGust {
    /// Peak velocity vector (m/s) at the top of the bump.
    peak: DVec3,
    /// Ramp-up / ramp-down duration (s) for each half of the bump.
    rise: f64,
    /// Seconds to hold at full peak between the two ramps.
    hold: f64,
    /// Absolute time the gust was armed at.
    start_t: f64,
    active: bool,
}

impl CosineGust {
    /// Velocity contribution (m/s) of this gust at absolute time `t`.
    fn sample(&self, t: f64) -> DVec3 {
        if !self.active {
            return DVec3::ZERO;
        }
        let elapsed = t - self.start_t;
        let total = 2.0 * self.rise + self.hold;
        if elapsed <= 0.0 || elapsed >= total {
            return DVec3::ZERO;
        }
        // Normalized 0..1 ramp factor across the S-curve.
        let factor = if elapsed < self.rise {
            // Ramp up.
            0.5 * (1.0 - (std::f64::consts::PI * elapsed / self.rise).cos())
        } else if elapsed < self.rise + self.hold {
            // Hold at peak.
            1.0
        } else {
            // Ramp down.
            let down = elapsed - self.rise - self.hold;
            0.5 * (1.0 + (std::f64::consts::PI * down / self.rise).cos())
        };
        self.peak * factor
    }

    fn done(&self, t: f64) -> bool {
        self.active && (t - self.start_t) >= (2.0 * self.rise + self.hold)
    }
}

/// World-frame wind field: steady wind + transient gusts + OU turbulence.
///
/// The struct owns its own [`Rng`] so turbulence is reproducible per seed and
/// independent of any other stochastic system in the sim.
#[derive(Debug, Clone)]
pub struct WindField {
    /// Constant prevailing wind vector (world frame, m/s).
    steady: DVec3,
    turbulence: [OrnsteinUhlenbeck; 3],
    gust: Option<CosineGust>,
    rng: Rng,
    /// Cached latest turbulence vector, refreshed on `step`. `sample` is a pure
    /// read so it can be called many times per frame (e.g. per motor) cheaply.
    turbulence_now: DVec3,
    /// Absolute sim time, advanced by `step`.
    t: f64,
}

impl WindField {
    /// A calm field: no steady wind, default light turbulence parameters.
    pub fn new(seed: u64) -> Self {
        Self {
            steady: DVec3::ZERO,
            turbulence: [
                OrnsteinUhlenbeck::new(DEFAULT_SIGMA_HORIZONTAL, DEFAULT_TAU_HORIZONTAL),
                OrnsteinUhlenbeck::new(DEFAULT_SIGMA_HORIZONTAL, DEFAULT_TAU_HORIZONTAL),
                OrnsteinUhlenbeck::new(DEFAULT_SIGMA_VERTICAL, DEFAULT_TAU_VERTICAL),
            ],
            gust: None,
            rng: Rng::new(seed),
            turbulence_now: DVec3::ZERO,
            t: 0.0,
        }
    }

    /// A field with a steady wind vector and default turbulence.
    pub fn with_steady(seed: u64, steady: DVec3) -> Self {
        let mut field = Self::new(seed);
        field.steady = steady;
        field
    }

    /// Set the constant prevailing-wind vector (world frame, m/s).
    pub fn set_steady(&mut self, steady: DVec3) {
        self.steady = steady;
    }

    /// Replace the turbulence parameters. `sigma` and `tau` are per-axis
    /// [x, y, z] in m/s and seconds. Resets the running OU state to zero so the
    /// new statistics take effect cleanly.
    pub fn set_turbulence(&mut self, sigma: DVec3, tau: DVec3) {
        self.turbulence = [
            OrnsteinUhlenbeck::new(sigma.x, tau.x),
            OrnsteinUhlenbeck::new(sigma.y, tau.y),
            OrnsteinUhlenbeck::new(sigma.z, tau.z),
        ];
    }

    /// Arm a "1-cosine" gust: ramp to `peak` (m/s vector) over `rise` seconds,
    /// hold for `hold` seconds, ramp back down over `rise` seconds. Overwrites
    /// any in-flight gust.
    pub fn trigger_gust(&mut self, peak: DVec3, rise: f64, hold: f64) {
        self.gust = Some(CosineGust {
            peak,
            rise: rise.max(1e-3),
            hold: hold.max(0.0),
            start_t: self.t,
            active: true,
        });
    }

    /// Advance the turbulence processes (and retire any finished gust) by `dt`
    /// seconds. Call once per physics tick BEFORE sampling.
    pub fn step(&mut self, dt: f64) {
        self.t += dt;
        self.turbulence_now = DVec3::new(
            self.turbulence[0].step(dt, &mut self.rng),
            self.turbulence[1].step(dt, &mut self.rng),
            self.turbulence[2].step(dt, &mut self.rng),
        );
        if let Some(g) = &self.gust {
            if g.done(self.t) {
                self.gust = None;
            }
        }
    }

    /// Sample the total wind velocity (world frame, m/s) at world position
    /// `pos` and absolute time `t`. Pure read of the state last advanced by
    /// [`WindField::step`]; safe to call many times per frame.
    ///
    /// `pos` is accepted for API completeness and future spatial variation
    /// (e.g. terrain-sheltered pockets); the current model is spatially uniform
    /// so the value is not yet used.
    pub fn sample(&self, _pos: DVec3, t: f64) -> DVec3 {
        let gust = self.gust.as_ref().map_or(DVec3::ZERO, |g| g.sample(t));
        self.steady + gust + self.turbulence_now
    }

    /// Convenience: sample at the field's own current time.
    pub fn sample_now(&self, pos: DVec3) -> DVec3 {
        self.sample(pos, self.t)
    }

    /// Zero the turbulence state and clear gusts; keeps configured parameters.
    pub fn reset(&mut self) {
        for ou in &mut self.turbulence {
            ou.reset();
        }
        self.gust = None;
        self.turbulence_now = DVec3::ZERO;
        self.t = 0.0;
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    /// Mean wind over a long run converges to the steady wind: turbulence is
    /// zero-mean, so the time-average of the total equals the steady vector.
    #[test]
    fn mean_converges_to_steady_wind() {
        let steady = DVec3::new(3.0, -1.5, 0.0);
        let mut field = WindField::with_steady(1234, steady);
        let dt = 0.001;
        let n = 200_000;
        let mut sum = DVec3::ZERO;
        for _ in 0..n {
            field.step(dt);
            sum += field.sample_now(DVec3::ZERO);
        }
        let mean = sum / n as f64;
        let err = (mean - steady).length();
        assert!(err < 0.05, "mean {mean:?} should be near steady {steady:?}, err {err}");
    }

    /// Turbulence stays bounded: with the 3-sigma clamp, no axis can exceed
    /// 3*sigma, so the total never runs away from the steady wind.
    #[test]
    fn turbulence_is_bounded() {
        let mut field = WindField::new(99);
        // Push the parameters hard to stress the bound.
        field.set_turbulence(DVec3::splat(2.0), DVec3::splat(0.3));
        let dt = 0.001;
        let limit = 2.0 * TURBULENCE_SIGMA_CLAMP;
        for _ in 0..500_000 {
            field.step(dt);
            let w = field.sample_now(DVec3::ZERO);
            assert!(w.x.abs() <= limit + 1e-9, "x out of bound: {}", w.x);
            assert!(w.y.abs() <= limit + 1e-9, "y out of bound: {}", w.y);
            assert!(w.z.abs() <= limit + 1e-9, "z out of bound: {}", w.z);
            assert!(w.is_finite());
        }
    }

    /// Stationary stddev of an OU axis matches its configured sigma. Confirms
    /// the exact-discretization injection scale is correct.
    #[test]
    fn turbulence_stddev_matches_sigma() {
        let sigma = 1.0;
        let mut field = WindField::new(2024);
        field.set_turbulence(DVec3::new(sigma, sigma, sigma), DVec3::splat(0.8));
        let dt = 0.001;
        // Burn-in so the process reaches steady state.
        for _ in 0..20_000 {
            field.step(dt);
        }
        let n = 400_000;
        let mut sum = 0.0;
        let mut sum_sq = 0.0;
        for _ in 0..n {
            field.step(dt);
            let x = field.sample_now(DVec3::ZERO).x; // steady is zero here
            sum += x;
            sum_sq += x * x;
        }
        let mean = sum / n as f64;
        let var = sum_sq / n as f64 - mean * mean;
        let std = var.sqrt();
        // The 3-sigma clamp trims the tails slightly, so allow a wide band.
        assert!(
            (std - sigma).abs() < 0.15,
            "measured stddev {std} should be near sigma {sigma}"
        );
    }

    /// Temporal correlation / continuity: consecutive samples a small dt apart
    /// are close (the field does not jump like white noise). A correlated
    /// process has small step-to-step deltas relative to its sigma.
    #[test]
    fn turbulence_is_temporally_continuous() {
        let mut field = WindField::new(555);
        field.set_turbulence(DVec3::splat(1.0), DVec3::splat(1.0));
        let dt = 0.001;
        for _ in 0..10_000 {
            field.step(dt);
        }
        let mut prev = field.sample_now(DVec3::ZERO);
        let mut max_delta: f64 = 0.0;
        for _ in 0..50_000 {
            field.step(dt);
            let now = field.sample_now(DVec3::ZERO);
            max_delta = max_delta.max((now - prev).length());
            prev = now;
        }
        // With tau=1s and dt=1ms, a single step injects at most
        // sigma*sqrt(1-exp(-2*dt/tau)) ~ sigma*0.045 of noise per axis. The
        // jump should be far below sigma. White noise would give jumps ~sigma.
        assert!(
            max_delta < 0.3,
            "step-to-step delta {max_delta} too large for a correlated process"
        );
    }

    /// Positive lag-1 autocorrelation: correlated noise's successive samples
    /// covary positively, unlike white noise (zero) or anti-correlated noise.
    #[test]
    fn turbulence_has_positive_autocorrelation() {
        let mut field = WindField::new(818);
        field.set_turbulence(DVec3::splat(1.0), DVec3::splat(1.0));
        let dt = 0.01;
        for _ in 0..5_000 {
            field.step(dt);
        }
        let n = 200_000;
        let mut prev = field.sample_now(DVec3::ZERO).x;
        let mut cov = 0.0;
        let mut var = 0.0;
        for _ in 0..n {
            field.step(dt);
            let now = field.sample_now(DVec3::ZERO).x;
            cov += prev * now;
            var += prev * prev;
            prev = now;
        }
        let autocorr = cov / var;
        // theoretical lag-1 = exp(-dt/tau) = exp(-0.01) ~ 0.99
        assert!(autocorr > 0.8, "lag-1 autocorrelation {autocorr} too low");
    }

    /// Determinism: same seed + same calls => bit-identical wind history.
    #[test]
    fn deterministic_under_fixed_seed() {
        let mut a = WindField::with_steady(7, DVec3::new(1.0, 2.0, 3.0));
        let mut b = WindField::with_steady(7, DVec3::new(1.0, 2.0, 3.0));
        let dt = 0.001;
        for _ in 0..10_000 {
            a.step(dt);
            b.step(dt);
            assert_eq!(a.sample_now(DVec3::ZERO), b.sample_now(DVec3::ZERO));
        }
    }

    /// Different seeds diverge: turbulence is not accidentally seed-invariant.
    #[test]
    fn different_seeds_diverge() {
        let mut a = WindField::new(1);
        let mut b = WindField::new(2);
        let dt = 0.001;
        let mut diff = false;
        for _ in 0..1_000 {
            a.step(dt);
            b.step(dt);
            if a.sample_now(DVec3::ZERO) != b.sample_now(DVec3::ZERO) {
                diff = true;
                break;
            }
        }
        assert!(diff, "distinct seeds produced identical turbulence");
    }

    /// The 1-cosine gust ramps from zero to its peak and back to zero, and is
    /// retired afterwards.
    #[test]
    fn cosine_gust_ramps_and_retires() {
        let mut field = WindField::new(42);
        // No turbulence so we isolate the gust.
        field.set_turbulence(DVec3::ZERO, DVec3::splat(1.0));
        let peak = DVec3::new(4.0, 0.0, 0.0);
        field.trigger_gust(peak, 0.5, 0.2);
        let dt = 0.01;

        // At t just after arming, gust is near zero.
        field.step(dt);
        let early = field.sample_now(DVec3::ZERO);
        assert!(early.x < peak.x * 0.5, "gust should start small: {early:?}");

        // Mid-hold (rise + half hold ~ 0.6s) it should be at the peak.
        let mut peaked = DVec3::ZERO;
        for _ in 0..60 {
            field.step(dt);
            let w = field.sample_now(DVec3::ZERO);
            if w.x > peaked.x {
                peaked = w;
            }
        }
        assert!(
            (peaked.x - peak.x).abs() < 0.05,
            "gust should reach peak {peak:?}, got {peaked:?}"
        );

        // Run well past the total duration; gust is gone and field is zero
        // (no steady, no turbulence).
        for _ in 0..200 {
            field.step(dt);
        }
        let after = field.sample_now(DVec3::ZERO);
        assert!(after.length() < 1e-9, "gust should have retired: {after:?}");
    }

    /// `reset` zeros the running state but keeps configured parameters.
    #[test]
    fn reset_clears_state() {
        let mut field = WindField::with_steady(3, DVec3::new(2.0, 0.0, 0.0));
        for _ in 0..1_000 {
            field.step(0.001);
        }
        field.reset();
        // Immediately after reset, before any step, turbulence is zero so the
        // sample equals the (preserved) steady wind.
        let w = field.sample_now(DVec3::ZERO);
        assert_eq!(w, DVec3::new(2.0, 0.0, 0.0));
    }
}
