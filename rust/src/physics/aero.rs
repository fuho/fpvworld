//! Aerodynamic coefficients for the realistic physics model: in-plane hub
//! force, translational lift, propwash / vortex-ring-state.
//!
//! These are the model's calibration parameters — almost all PLACEHOLDERS
//! pending blackbox fits — so they live in a single [`AeroParams`] struct with
//! `Default` rather than as scattered `const`s.  That makes the whole tunable
//! surface fittable by the headless tuner (CMA-ego) in one place, and keeps
//! `realistic.rs` focused on the integrator + flight controller.
//!
//! Construction-time values that are NOT live-tunable (the propwash PT1 cutoff
//! and the per-engine RNG seed) stay as module consts below.

/// PT1 cutoff (Hz) shaping the propwash noise into a low-frequency burble.
/// Construction-time: changing it requires rebuilding the filter, so it is a
/// const rather than an [`AeroParams`] field.
pub(in crate::physics) const PROPWASH_CUTOFF_HZ: f64 = 15.0;

/// Per-engine propwash noise seed; keeps tests reproducible.
pub(in crate::physics) const PROPWASH_SEED: u64 = 0x50524F50_57415348; // "PROPWASH"

/// Tunable aerodynamic coefficients for hub force, translational lift, propwash
/// and the Wayne-Johnson VRS mean-thrust correction.  Defaults are the
/// calibrated / placeholder values; `Default::default()` reproduces the
/// pre-refactor constants exactly.
#[derive(Clone, Copy, Debug, PartialEq)]
pub struct AeroParams {
    // ── In-plane hub force (Epic 3) ────────────────────────────────────────
    /// Rotor in-plane hub-force coefficient — drag-per-thrust per unit in-plane
    /// speed (1 / (m/s)).  H = -(c_h · thrust_i) · v_inplane_body, so
    /// H/T ≈ c_h · v matches the Leishman advance-ratio bound (μ/2 ≈ 0.03 at a
    /// 15 m/s cruise → c_h ≈ 2e-3).  Thrust-scaled so it is fleet-correct.
    ///
    /// Calibrated 2.0e-3: physically faithful but NOT something a pilot feels
    /// (the rate PID + the 1.5 cm hub moment arm absorb it).  Closed-loop sweep
    /// (2026-06-20, nazgul5 + cinelog35, Angle mode, vs a c_h=0 twin):
    ///
    ///   c_h     ×def   Δtop-speed   Δlean(ss)   Δrelease   note
    ///   2e-3      1x      1.1 m/s       1.3°       0.6°     calibrated — imperceptible
    ///   6e-3      3x      2.2 m/s       2.3°       1.7°     still below threshold
    ///   2e-2     10x      5.2 m/s       5.5°       2.7°     threshold of "felt"
    ///   6e-2     30x       11 m/s      12.5°       3.4°     clearly felt (mostly drag)
    ///   2e-1    100x       17 m/s        14°       3.4°     heavy-handed
    ///   6e-1+   300x+        —         45–160°    tumbles   UNSTABLE
    ///
    /// The dominant felt effect is forward DRAG, not attitude.  To make
    /// pitch-back a deliberate game-feel cue, run 2e-2…6e-2 and/or raise
    /// `hub_height_above_cog_m` to trade drag for pitch torque.  UIUC
    /// cross-check (sprint/physics-calib): C_T(J)=0.169−0.255·J+0.079·J²;
    /// Leishman μ/2≈0.03 at J=0.19 → c_h≈0.03/15≈2e-3.
    pub c_h: f64,
    /// Height of the rotor hub above the CoG plane (m), the moment-arm Z-offset
    /// for hub-force pitch-back torque.  Motor positions sit in the CoG plane
    /// (arm.z = 0); without this offset `arm × h_body` collapses to pure yaw.
    /// 0.015 m ≈ half the prop radius for a 1S whoop; taller frames are larger.
    pub hub_height_above_cog_m: f64,

    // ── Translational lift (Epic 3) ────────────────────────────────────────
    /// Translational-lift boost FRACTION coefficient (1 / (m/s)²).  A disc
    /// translating horizontally sees undisturbed air, reducing induced power:
    /// frac = k_tl · v_h² of EACH motor's own thrust (fleet-correct vs an
    /// absolute N/(m/s)² term).  7e-5 → ~1.6% boost at 15 m/s.  Zero at hover.
    pub k_tl: f64,
    /// Hard cap on the translational-lift boost fraction per motor; the
    /// induced-efficiency gain saturates and this guarantees TL can never
    /// invert the throttle map or run away at extreme speed.
    pub tl_max_frac: f64,
    /// Motor speed (rad/s) below which TL is suppressed — a stopped disc
    /// (≤ ~10 RPM) gets no inflow-efficiency gain on a crashed/sliding craft.
    pub tl_omega_min: f64,

    // ── Bluff-body drag ────────────────────────────────────────────────────
    /// Edge-on (body x/y) drag area as a fraction of the disc-plane area.
    /// A starting guess pending flight tests; ducted whoops are draggier
    /// edge-on (~0.5) — tie to a prop-geometry layer if one appears.
    pub edge_on_area_fraction: f64,

    // ── Propwash / vortex-ring turbulence ──────────────────────────────────
    /// Descent speed (m/s along the thrust axis) where propwash starts — above
    /// a normal landing approach, so only proper drops wash out.
    pub propwash_onset_m_s: f64,
    /// Descent speed (m/s) where propwash reaches full intensity.
    pub propwash_full_m_s: f64,
    /// Roll/pitch torque-noise amplitude scale: intensity · weight · arm · this.
    /// 0.12 (down from 0.3) keeps the burble felt without tumbling small craft.
    pub propwash_torque_scale: f64,
    /// Peak per-motor thrust-flutter fraction at full propwash intensity.
    pub propwash_flutter: f64,
    /// 5-inch freestyle reference disc loading (N/m²); higher-loaded discs sit
    /// deeper in their own wake, so propwash intensity scales against this.
    pub propwash_ref_disc_loading: f64,

    // ── Wayne-Johnson VRS mean-thrust correction (Epic 6) ──────────────────
    // T_vrs/T_hover = c0 + c1·λ + c2·λ² + c3·λ³ for vrs_deep_lambda < λ < 0,
    // λ = v_z/v_h.  Two-point fit (Washizu/Wolkovitch): ratio(0)=1, ratio'(0)=0,
    // ~15% peak loss at λ=-1, recovery at λ=-2 → c2=-0.30, c3=-0.15.
    // All PLACEHOLDERS pending flight-log calibration.
    /// Johnson polynomial constant term (ratio = 1.0 at hover, λ=0).
    pub vrs_jw_c0: f64,
    /// Johnson polynomial 1st-order coefficient (0 → smooth tangent at hover).
    pub vrs_jw_c1: f64,
    /// Johnson polynomial 2nd-order coefficient (trough depth/width; ~15% loss).
    pub vrs_jw_c2: f64,
    /// Johnson polynomial 3rd-order coefficient (trough asymmetry; recovery at λ=-2).
    pub vrs_jw_c3: f64,
    /// Normalised descent speed (v_z/v_h) where the VRS window begins; -0.15 so
    /// light climbs and near-hover descents are unaffected.
    pub vrs_onset_lambda: f64,
    /// Normalised descent speed at the deep-VRS / windmill-brake boundary;
    /// below this momentum theory applies again and we blend back to 1.0.
    pub vrs_deep_lambda: f64,
    /// Cosine-blend half-width (λ units) at each edge of the VRS window, to
    /// prevent a step discontinuity where the Johnson correction activates.
    pub vrs_blend_margin: f64,
}

// ── Aero force/thrust-modifier logic on RealisticPhysics ───────────────────
// These methods read the craft state + AeroParams and stage the propwash
// burble, the VRS mean-thrust correction, and the ground-effect boost. They
// live here (rather than realistic.rs) so the aero subsystem owns its logic as
// well as its coefficients. The hub-force / translational-lift term stays in
// `calculate_forces` because it is interleaved with the integrator's thrust /
// gravity / drag force-and-torque accumulation.
use super::contact::FRAME_HALF_HEIGHT_M;
use super::realistic::RealisticPhysics;
use crate::config;
use glam::DVec3;

impl RealisticPhysics {
    pub(in crate::physics) fn update_propwash(&mut self, dt: f64) {
        let p = self.aero_params;
        let up = self.state.orientation * DVec3::Z;
        let v = self.state.linear_velocity;
        let axial = v.dot(up); // negative = descending through the disc
        let horizontal = (v.x * v.x + v.y * v.y).sqrt();

        let mut intensity = 0.0;
        if axial < -p.propwash_onset_m_s && horizontal < 1.5 * axial.abs() {
            intensity = ((-axial - p.propwash_onset_m_s)
                / (p.propwash_full_m_s - p.propwash_onset_m_s))
                .clamp(0.0, 1.0);
            // Higher disc loading sits deeper in its own wake.
            let weight = config::GRAVITY * self.config.total_mass_kg();
            let r = self.config.props.diameter_m * 0.5;
            let disc_area = self.config.motors.len() as f64 * std::f64::consts::PI * r * r;
            if disc_area > 1e-9 {
                intensity *= (weight / disc_area / p.propwash_ref_disc_loading).min(2.0);
            }
        }

        // Filters keep running on the raw noise so the burble fades in with
        // its shape already developed; intensity scales it outside.
        let amp = intensity
            * config::GRAVITY
            * self.config.total_mass_kg()
            * self.config.frame.arm_length_m
            * p.propwash_torque_scale;
        let nx = self.propwash_rng.next_symmetric();
        let ny = self.propwash_rng.next_symmetric();
        self.propwash_torque = DVec3::new(
            amp * self.propwash_torque_lp[0].apply(nx, dt),
            amp * self.propwash_torque_lp[1].apply(ny, dt),
            0.0,
        );
        for i in 0..4 {
            let n = self.propwash_rng.next_symmetric();
            self.propwash_flutter[i] =
                1.0 + p.propwash_flutter * intensity * self.propwash_flutter_lp[i].apply(n, dt);
        }

        // ── Epic 6: Wayne Johnson VRS mean thrust correction ─────────────────
        // The stochastic burble above supplies the OSCILLATION pilots fight;
        // this supplies the MEAN thrust reduction in the VRS window (Johnson
        // 1980 cubic in λ = v_z/v_h). Layered: vrs_mean_factor shifts the mean,
        // propwash_flutter provides the zero-mean oscillation. Same
        // horizontal < 1.5·|axial| gate as the burble.
        self.vrs_mean_factor = self.compute_vrs_mean_factor(axial, horizontal);
    }

    /// Compute the Wayne Johnson VRS mean thrust correction factor.
    ///
    /// Returns a multiplier in `(0, 1]`: 1.0 outside the VRS window (hover,
    /// climbing, fast forward descent); < 1.0 inside, following the Johnson
    /// cubic. `axial_descent` is the velocity along the body thrust axis
    /// (negative = descending); `horizontal` is the horizontal speed.
    pub(in crate::physics) fn compute_vrs_mean_factor(
        &self,
        axial_descent: f64,
        horizontal: f64,
    ) -> f64 {
        let p = self.aero_params;
        // Only apply when descending and slow enough sideways to stay in own wake.
        if axial_descent >= 0.0 || horizontal >= 1.5 * axial_descent.abs() {
            return 1.0;
        }

        // Hover induced velocity: v_h = sqrt(T / (2 * rho * A_total))
        // Use current total thrust; clamp to a small positive floor so a
        // fully-stopped motor set doesn't produce NaN.
        let total_thrust = self.state.motors.iter().map(|m| m.thrust).sum::<f64>().max(1e-6);
        let r = self.config.props.diameter_m * 0.5;
        let disc_area = self.config.motors.len() as f64 * std::f64::consts::PI * r * r;
        let v_h = (total_thrust / (2.0 * config::AIR_DENSITY * disc_area.max(1e-9))).sqrt();
        if v_h < 1e-6 {
            return 1.0; // disc is idle; no induced flow to compare against
        }

        // Normalised descent speed: λ < 0 in descent.
        let lambda = axial_descent / v_h; // negative

        // Only apply in the VRS window.
        if lambda >= p.vrs_onset_lambda || lambda <= p.vrs_deep_lambda {
            return 1.0;
        }

        // Johnson cubic polynomial: T_vrs/T_hover as a function of λ.
        // Reference: Johnson (1980) "Helicopter Theory" §4-3.
        // At λ = 0:  ratio = C0 = 1.0 (momentum theory exact at hover).
        // At λ ≈ -1: ratio ≈ 0.85 (deep VRS, ~15% thrust loss).
        // At λ ≈ -2: ratio → 1.0 (windmill-brake state, momentum theory
        //             applicable again with the opposite sign convention).
        let ratio = p.vrs_jw_c0
            + p.vrs_jw_c1 * lambda
            + p.vrs_jw_c2 * lambda * lambda
            + p.vrs_jw_c3 * lambda * lambda * lambda;

        // The polynomial directly gives the thrust ratio T_vrs/T_hover.
        // Clamp to [0, 1]: we model thrust LOSS only, never gain, via this
        // path (gains are from TL / ground effect on the climb side).
        let raw_factor = ratio.clamp(0.0, 1.0);

        // Smooth blend at the onset edge (λ → vrs_onset_lambda from below)
        // and at the deep edge (λ → vrs_deep_lambda from above).
        // Uses a cosine ramp over p.vrs_blend_margin in λ so there is no
        // discontinuity in thrust as the craft enters or exits VRS.
        let onset_blend = if lambda > p.vrs_onset_lambda - p.vrs_blend_margin {
            // λ is within blend margin of the onset edge.
            let t = (p.vrs_onset_lambda - lambda) / p.vrs_blend_margin; // 0→1 as λ moves into VRS
            let t = t.clamp(0.0, 1.0);
            0.5 * (1.0 - (std::f64::consts::PI * t).cos()) // cosine fade-in
        } else {
            1.0
        };
        let deep_blend = if lambda < p.vrs_deep_lambda + p.vrs_blend_margin {
            // λ is within blend margin of the deep edge.
            let t = (lambda - p.vrs_deep_lambda) / p.vrs_blend_margin; // 0→1 as λ moves toward onset
            let t = t.clamp(0.0, 1.0);
            0.5 * (1.0 - (std::f64::consts::PI * t).cos()) // cosine fade-out from deep side
        } else {
            1.0
        };
        let blend = onset_blend * deep_blend;

        // Blend between 1.0 (no correction) and raw_factor (full Johnson correction).
        1.0 - blend * (1.0 - raw_factor)
    }

    /// In-ground-effect thrust multiplier, the classic image-rotor form
    /// 1/(1 - (R/4h)^2) capped at GROUND_EFFECT_FACTOR, faded back to 1.0 by
    /// 1.5 prop diameters up. One height for all motors — per-motor height
    /// over slopes is overkill.
    pub(in crate::physics) fn ground_effect_boost(&self) -> f64 {
        let ground = self
            .terrain
            .height_at(self.state.position.x, self.state.position.y);
        // The terrain surface is the resting CoG plane; the prop discs sit
        // roughly half a frame height closer to the dirt than the CoG.
        let h = self.state.position.z - ground - FRAME_HALF_HEIGHT_M;
        let r = self.config.props.diameter_m * 0.5;
        let fade_top = 1.5 * self.config.props.diameter_m;
        if h >= fade_top {
            return 1.0;
        }
        let raw = if h > r * 0.5 {
            let x = r / (4.0 * h);
            (1.0 / (1.0 - x * x)).min(config::GROUND_EFFECT_FACTOR)
        } else {
            // Below the formula's validity the boost saturates.
            config::GROUND_EFFECT_FACTOR
        };
        // Fade the residual boost out over the last half diameter so there
        // is no step at the band's upper edge.
        let fade = ((fade_top - h) / (0.5 * self.config.props.diameter_m)).clamp(0.0, 1.0);
        1.0 + (raw - 1.0) * fade
    }
}

impl Default for AeroParams {
    fn default() -> Self {
        Self {
            c_h: 2.0e-3,
            hub_height_above_cog_m: 0.015,
            k_tl: 7.0e-5,
            tl_max_frac: 0.06,
            tl_omega_min: 1.0,
            edge_on_area_fraction: 0.35,
            propwash_onset_m_s: 3.0,
            propwash_full_m_s: 8.0,
            propwash_torque_scale: 0.12,
            propwash_flutter: 0.10,
            propwash_ref_disc_loading: 126.0,
            vrs_jw_c0: 1.0,
            vrs_jw_c1: 0.0,
            vrs_jw_c2: -0.30,
            vrs_jw_c3: -0.15,
            vrs_onset_lambda: -0.15,
            vrs_deep_lambda: -2.0,
            vrs_blend_margin: 0.15,
        }
    }
}
