use serde::{Deserialize, Serialize};

/// Which rate curve maps stick position to target angular rate. Mirrors
/// Betaflight's `rates_type` (BETAFLIGHT, RACEFLIGHT, KISS, ACTUAL, QUICK).
#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize, Default)]
#[serde(rename_all = "snake_case")]
pub enum RateCurve {
    /// Classic Betaflight rates: rc_rate base with hyperbolic super rate.
    Betaflight,
    /// Raceflight / FlightOne-style rates.
    Raceflight,
    /// KISS rates.
    Kiss,
    /// Betaflight "Actual" rates: center sensitivity and max rate.
    #[default]
    Actual,
    /// Betaflight "QuickRates".
    Quick,
}

impl RateCurve {
    /// Betaflight `rates_type` id used in blackbox headers / CLI dumps.
    pub fn bf_id(self) -> u8 {
        match self {
            RateCurve::Betaflight => 0,
            RateCurve::Raceflight => 1,
            RateCurve::Kiss => 2,
            RateCurve::Actual => 3,
            RateCurve::Quick => 4,
        }
    }
}

/// Betaflight-compatible rate curve for one axis. Stores the **raw** Betaflight
/// rate-profile integers exactly as the FC and blackbox/CLI do:
///
/// * `rc_rate`  — BF `rcRates[axis]` (0-255). Meaning depends on the curve.
/// * `rc_expo`  — BF `rcExpo[axis]`  (0-100), the expo percentage.
/// * `super_rate` — BF `rates[axis]` (0-255), the super/max rate term.
///
/// Storing the raw integers (not a normalized re-encoding) makes the values
/// transfer 1:1 with a CLI `diff`/`dump` and the blackbox header. The five
/// `apply*` formulas are verbatim from `betaflight/src/main/fc/rc.c` so a real
/// quad's rate profile produces the same deg/s curve here.
#[derive(Debug, Clone, Copy, Serialize, Deserialize)]
pub struct RateConfig {
    #[serde(default)]
    pub curve: RateCurve,
    /// BF `rcRates[axis]` (0-255).
    #[serde(default = "default_rc_rate")]
    pub rc_rate: u8,
    /// BF `rcExpo[axis]` (0-100).
    #[serde(default = "default_rc_expo")]
    pub rc_expo: u8,
    /// BF `rates[axis]` (0-255) — the super/max rate term.
    #[serde(default = "default_super_rate")]
    pub super_rate: u8,
    /// QUICK only: whether expo is applied to the signed stick (BF
    /// `quickRatesRcExpo`). Ignored by the other curves.
    #[serde(default = "default_quick_rates_rc_expo")]
    pub quick_rates_rc_expo: bool,
}

// Defaults reproduce the historical Actual default (center 70 / max 670 /
// expo 0.3) in raw units: rcRates 7 (×10 = 70), rates 67 (×10 = 670),
// rcExpo 30 (= 0.30).
fn default_rc_rate() -> u8 {
    7
}
fn default_rc_expo() -> u8 {
    30
}
fn default_super_rate() -> u8 {
    67
}
fn default_quick_rates_rc_expo() -> bool {
    true
}

/// BF applies extra gain to classic rc_rate above 2.0 (`RC_RATE_INCREMENTAL`).
const RC_RATE_INCREMENTAL: f64 = 14.54;
/// BF setpoint-rate clamp (`SETPOINT_RATE_LIMIT`), deg/s. KISS/QUICK clamp here.
const SETPOINT_RATE_LIMIT: f64 = 1998.0;

fn power3(x: f64) -> f64 {
    x * x * x
}
fn power5(x: f64) -> f64 {
    x * x * x * x * x
}

impl Default for RateConfig {
    fn default() -> Self {
        Self {
            curve: RateCurve::Actual,
            rc_rate: default_rc_rate(),
            rc_expo: default_rc_expo(),
            super_rate: default_super_rate(),
            quick_rates_rc_expo: default_quick_rates_rc_expo(),
        }
    }
}

impl RateConfig {
    /// Maximum commanded rate in deg/s (at full stick). All curves are
    /// monotone and odd, so the peak is the value at |stick| = 1.
    pub fn max_rate_deg_s(&self) -> f64 {
        self.target_rate_deg_s(1.0).abs()
    }

    /// Map stick position [-1, 1] to target rate in deg/s, per the selected
    /// curve. Formulas verbatim from `betaflight/src/main/fc/rc.c`.
    pub fn target_rate_deg_s(&self, stick: f64) -> f64 {
        let x = stick.clamp(-1.0, 1.0);
        let xa = x.abs();
        let rc_rate = self.rc_rate as f64;
        let expo = self.rc_expo as f64; // 0..100
        let rates = self.super_rate as f64; // raw 0..255
        match self.curve {
            RateCurve::Betaflight => {
                let e = expo / 100.0;
                let f = x * power3(xa) * e + x * (1.0 - e);
                let mut rc = rc_rate / 100.0;
                if rc > 2.0 {
                    rc += RC_RATE_INCREMENTAL * (rc - 2.0);
                }
                let mut angle = 200.0 * rc * f;
                let super_factor = 1.0 / (1.0 - xa * (rates / 100.0)).clamp(0.01, 1.0);
                angle *= super_factor;
                angle
            }
            RateCurve::Raceflight => {
                // -1..1 curved, then scaled to deg/s with the acro+ modifier.
                let curved = (1.0 + 0.01 * expo * (x * x - 1.0)) * x;
                let mut angle = 10.0 * rc_rate * curved;
                // BF applyRaceflightRates clamps the super factor: 1 +
                // constrainf(|x|·rates, 0, 0.99). Without it, a high super_rate
                // overshoots BF's curve at full stick.
                angle *= 1.0 + (xa * rates * 0.01).clamp(0.0, 0.99);
                angle
            }
            RateCurve::Kiss => {
                let curvef = expo / 100.0;
                let use_rates = 1.0 / (1.0 - xa * (rates / 100.0)).clamp(0.01, 1.0);
                let cmd = (power3(x) * curvef + x * (1.0 - curvef)) * (rc_rate / 1000.0);
                (2000.0 * use_rates * cmd).clamp(-SETPOINT_RATE_LIMIT, SETPOINT_RATE_LIMIT)
            }
            RateCurve::Actual => {
                let e = expo / 100.0;
                let ex = xa * (power5(x) * e + x * (1.0 - e));
                let center_sensitivity = rc_rate * 10.0;
                let stick_movement = (rates * 10.0 - center_sensitivity).max(0.0);
                x * center_sensitivity + stick_movement * ex
            }
            RateCurve::Quick => {
                let rc = rc_rate * 2.0;
                if rc < 1e-9 {
                    return 0.0;
                }
                let max_dps = (rates * 10.0).max(rc);
                let e = expo / 100.0;
                let super_factor_config = (max_dps / rc - 1.0) / (max_dps / rc);
                if self.quick_rates_rc_expo {
                    let curve = power3(x) * e + x * (1.0 - e);
                    let super_factor =
                        1.0 / (1.0 - xa * super_factor_config).clamp(0.01, 1.0);
                    (curve * rc * super_factor).clamp(-SETPOINT_RATE_LIMIT, SETPOINT_RATE_LIMIT)
                } else {
                    let curve = power3(xa) * e + xa * (1.0 - e);
                    let super_factor =
                        1.0 / (1.0 - curve * super_factor_config).clamp(0.01, 1.0);
                    (x * rc * super_factor).clamp(-SETPOINT_RATE_LIMIT, SETPOINT_RATE_LIMIT)
                }
            }
        }
    }
}

/// Rates for all three axes.
#[derive(Debug, Clone, Copy, Serialize, Deserialize, Default)]
pub struct AxisRates {
    pub roll: RateConfig,
    pub pitch: RateConfig,
    pub yaw: RateConfig,
}

#[cfg(test)]
mod tests {
    use super::*;

    fn cfg(curve: RateCurve, rc_rate: u8, rc_expo: u8, super_rate: u8) -> RateConfig {
        RateConfig {
            curve,
            rc_rate,
            rc_expo,
            super_rate,
            quick_rates_rc_expo: true,
        }
    }

    // ── Structural properties shared by every curve ────────────────────────

    #[test]
    fn test_zero_stick_is_zero_rate_all_curves() {
        for curve in [
            RateCurve::Betaflight,
            RateCurve::Raceflight,
            RateCurve::Kiss,
            RateCurve::Actual,
            RateCurve::Quick,
        ] {
            let r = cfg(curve, 100, 30, 70);
            assert_eq!(r.target_rate_deg_s(0.0), 0.0, "{curve:?} nonzero at center");
        }
    }

    #[test]
    fn test_curves_are_odd_symmetric() {
        for curve in [
            RateCurve::Betaflight,
            RateCurve::Raceflight,
            RateCurve::Kiss,
            RateCurve::Actual,
            RateCurve::Quick,
        ] {
            let r = cfg(curve, 120, 35, 70);
            for s in [0.1, 0.3, 0.6, 0.9, 1.0] {
                let pos = r.target_rate_deg_s(s);
                let neg = r.target_rate_deg_s(-s);
                assert!(
                    (pos + neg).abs() < 1e-9,
                    "{curve:?} not odd-symmetric at {s}: {pos} vs {neg}"
                );
            }
        }
    }

    #[test]
    fn test_curves_monotone_increasing() {
        for curve in [
            RateCurve::Betaflight,
            RateCurve::Raceflight,
            RateCurve::Kiss,
            RateCurve::Actual,
            RateCurve::Quick,
        ] {
            let r = cfg(curve, 110, 30, 70);
            let mut prev = f64::NEG_INFINITY;
            let mut s = 0.0;
            while s <= 1.0 + 1e-9 {
                let v = r.target_rate_deg_s(s);
                assert!(v + 1e-9 >= prev, "{curve:?} not monotone at {s}: {v} < {prev}");
                prev = v;
                s += 0.05;
            }
        }
    }

    #[test]
    fn test_max_rate_equals_full_stick() {
        for curve in [
            RateCurve::Betaflight,
            RateCurve::Raceflight,
            RateCurve::Kiss,
            RateCurve::Actual,
            RateCurve::Quick,
        ] {
            let r = cfg(curve, 120, 30, 70);
            assert!((r.max_rate_deg_s() - r.target_rate_deg_s(1.0)).abs() < 1e-9);
        }
    }

    // ── Reference values computed by hand from rc.c ────────────────────────

    #[test]
    fn test_actual_reference() {
        // center = rcRates*10 = 70, max = rates*10 = 670, expo 0.3.
        let r = cfg(RateCurve::Actual, 7, 30, 67);
        assert!((r.target_rate_deg_s(1.0) - 670.0).abs() < 1e-9);
        // Near center the slope is the center sensitivity (70 deg/s/unit).
        assert!((r.target_rate_deg_s(0.001) - 0.07).abs() < 1e-3);
    }

    #[test]
    fn test_betaflight_reference() {
        // rc_rate 1.00, super 0.70, expo 0: 200 / (1 - 0.7) = 666.67 deg/s.
        let r = cfg(RateCurve::Betaflight, 100, 0, 70);
        assert!((r.target_rate_deg_s(1.0) - 200.0 / 0.3).abs() < 1e-6);
        // No super, no expo → linear 200 at full, 100 at half.
        let lin = cfg(RateCurve::Betaflight, 100, 0, 0);
        assert!((lin.target_rate_deg_s(1.0) - 200.0).abs() < 1e-9);
        assert!((lin.target_rate_deg_s(0.5) - 100.0).abs() < 1e-9);
    }

    #[test]
    fn test_betaflight_rc_rate_incremental_above_two() {
        // rc_rate 2.5, no super/expo: 2.5 + 14.54*0.5 = 9.77 → 200*9.77 = 1954.
        let r = cfg(RateCurve::Betaflight, 250, 0, 0);
        assert!((r.target_rate_deg_s(1.0) - 200.0 * 9.77).abs() < 1e-6);
    }

    #[test]
    fn test_kiss_reference() {
        // rc_rate 100, rates 70, expo 0:
        // use_rates = 1/(1-0.7) = 3.3333; cmd = 1 * 100/1000 = 0.1;
        // angle = 2000 * 3.3333 * 0.1 = 666.67.
        let r = cfg(RateCurve::Kiss, 100, 0, 70);
        assert!((r.target_rate_deg_s(1.0) - 2000.0 / 3.0).abs() < 1e-6);
    }

    #[test]
    fn test_kiss_clamps_to_limit() {
        // Extreme params blow past the 1998 limit and must clamp.
        let r = cfg(RateCurve::Kiss, 255, 0, 99);
        assert!((r.target_rate_deg_s(1.0) - SETPOINT_RATE_LIMIT).abs() < 1e-9);
    }

    #[test]
    fn test_quick_reference() {
        // rc_rate 100 → rcRate 200; rates 70 → maxDPS = max(700,200) = 700;
        // expo 0 → curve = 1; superCfg = 1 - 200/700 = 0.7143;
        // superFactor = 1/(1-0.7143) = 3.5; angle = 1*200*3.5 = 700 (=maxDPS).
        let r = cfg(RateCurve::Quick, 100, 0, 70);
        assert!((r.target_rate_deg_s(1.0) - 700.0).abs() < 1e-6);
    }

    #[test]
    fn test_quick_expo_flag_changes_midstick_only() {
        let on = cfg(RateCurve::Quick, 100, 40, 70);
        let mut off = on;
        off.quick_rates_rc_expo = false;
        // Endpoints match; the expo placement only reshapes the middle.
        assert!((on.target_rate_deg_s(1.0) - off.target_rate_deg_s(1.0)).abs() < 1e-6);
        assert!((on.target_rate_deg_s(0.5) - off.target_rate_deg_s(0.5)).abs() > 1.0);
    }

    #[test]
    fn test_raceflight_reference() {
        // rc_rate 37 → base 370; super 0, expo 0: angle = 10*37*1 = 370.
        let r = cfg(RateCurve::Raceflight, 37, 0, 0);
        assert!((r.target_rate_deg_s(1.0) - 370.0).abs() < 1e-9);
        // Acro+ super adds |x|*rates*0.01: rates 50 → ×1.5 at full stick.
        let s = cfg(RateCurve::Raceflight, 37, 0, 50);
        assert!((s.target_rate_deg_s(1.0) - 370.0 * 1.5).abs() < 1e-6);
    }

    #[test]
    fn test_expo_softens_midstick() {
        // For every curve, more expo lowers the mid-stick rate (softer center)
        // while keeping it positive. Each curve interprets rc_rate/super_rate
        // differently, so use a non-degenerate (rc_rate, super_rate) per curve —
        // Actual in particular needs max (super*10) > center (rc*10) for the
        // expo-shaped movement term to be non-zero.
        let params = [
            (RateCurve::Betaflight, 120u8, 70u8),
            (RateCurve::Raceflight, 50, 50),
            (RateCurve::Kiss, 100, 70),
            (RateCurve::Actual, 7, 67),
            (RateCurve::Quick, 100, 70),
        ];
        for (curve, rc_rate, super_rate) in params {
            let lo = cfg(curve, rc_rate, 0, super_rate).target_rate_deg_s(0.5);
            let hi = cfg(curve, rc_rate, 80, super_rate).target_rate_deg_s(0.5);
            assert!(hi < lo && hi > 0.0, "{curve:?} expo should soften: {hi} !< {lo}");
        }
    }

    #[test]
    fn test_stick_clamped_beyond_unit() {
        let r = cfg(RateCurve::Actual, 7, 30, 67);
        assert_eq!(r.target_rate_deg_s(2.0), r.target_rate_deg_s(1.0));
        assert_eq!(r.target_rate_deg_s(-2.0), r.target_rate_deg_s(-1.0));
    }

    #[test]
    fn test_default_is_actual_670() {
        let r = RateConfig::default();
        assert_eq!(r.curve, RateCurve::Actual);
        assert!((r.max_rate_deg_s() - 670.0).abs() < 1e-9);
    }

    #[test]
    fn test_serde_round_trip_raw_fields() {
        let r = cfg(RateCurve::Quick, 110, 25, 80);
        let json = serde_json::to_string(&r).unwrap();
        let back: RateConfig = serde_json::from_str(&json).unwrap();
        assert_eq!(back.curve, r.curve);
        assert_eq!(back.rc_rate, r.rc_rate);
        assert_eq!(back.rc_expo, r.rc_expo);
        assert_eq!(back.super_rate, r.super_rate);
    }

    #[test]
    fn test_serde_defaults_fill_missing() {
        // A minimal object (just the curve) fills the rest from defaults.
        let r: RateConfig = serde_json::from_str(r#"{"curve":"actual"}"#).unwrap();
        assert_eq!(r.rc_rate, 7);
        assert_eq!(r.super_rate, 67);
        assert_eq!(r.rc_expo, 30);
    }
}
