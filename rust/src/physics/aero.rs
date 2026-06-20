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
