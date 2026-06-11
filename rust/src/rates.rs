use serde::{Deserialize, Serialize};

/// Which rate curve maps stick position to target angular rate.
#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize, Default)]
#[serde(rename_all = "snake_case")]
pub enum RateCurve {
    /// Betaflight "Actual" rates: center sensitivity and max rate in deg/s.
    #[default]
    Actual,
    /// Classic Betaflight rates: rc_rate base with hyperbolic super rate.
    Betaflight,
}

/// Betaflight-compatible rate curve for one axis: maps stick position [-1, 1]
/// to a target angular rate in deg/s. Formulas match betaflight/src/main/fc/rc.c
/// (applyActualRates / applyBetaflightRates) so real-quad rate profiles
/// transfer 1:1.
#[derive(Debug, Clone, Copy, Serialize, Deserialize)]
pub struct RateConfig {
    #[serde(default)]
    pub curve: RateCurve,
    /// Actual: deg/s per unit of stick around center (BF "Center Sensitivity").
    #[serde(default = "default_center_sensitivity")]
    pub center_sensitivity: f64,
    /// Actual: rate at full deflection, deg/s (BF "Max Rate").
    #[serde(default = "default_max_rate")]
    pub max_rate: f64,
    /// Betaflight classic: base rate; 1.0 = 200 deg/s before super rate.
    #[serde(default = "default_rc_rate")]
    pub rc_rate: f64,
    /// Betaflight classic: hyperbolic boost toward full stick, 0..<1.
    #[serde(default)]
    pub super_rate: f64,
    /// Expo for finer control around center, 0-1 (shape differs per curve,
    /// matching the respective BF formula).
    #[serde(default)]
    pub expo: f64,
}

fn default_center_sensitivity() -> f64 {
    70.0
}

fn default_max_rate() -> f64 {
    670.0
}

fn default_rc_rate() -> f64 {
    1.0
}

/// BF applies extra gain to classic rc_rate above 2.0.
const RC_RATE_INCREMENTAL: f64 = 14.54;

impl Default for RateConfig {
    fn default() -> Self {
        Self {
            curve: RateCurve::Actual,
            center_sensitivity: default_center_sensitivity(),
            max_rate: default_max_rate(),
            rc_rate: default_rc_rate(),
            super_rate: 0.7,
            expo: 0.3,
        }
    }
}

impl RateConfig {
    /// Maximum commanded rate in deg/s (at full stick).
    pub fn max_rate_deg_s(&self) -> f64 {
        match self.curve {
            RateCurve::Actual => self.max_rate.max(self.center_sensitivity),
            RateCurve::Betaflight => {
                let rc_rate = self.adjusted_rc_rate();
                let super_factor = 1.0 / (1.0 - self.super_rate).clamp(0.01, 1.0);
                200.0 * rc_rate * super_factor
            }
        }
    }

    /// Map stick position [-1, 1] to target rate in deg/s.
    pub fn target_rate_deg_s(&self, stick: f64) -> f64 {
        let stick = stick.clamp(-1.0, 1.0);
        match self.curve {
            RateCurve::Actual => self.actual_rate(stick),
            RateCurve::Betaflight => self.betaflight_rate(stick),
        }
    }

    fn actual_rate(&self, stick: f64) -> f64 {
        let stick_abs = stick.abs();
        // BF: expof = |x| * (x^5 * expo + x * (1 - expo))
        let expo_shaped = stick_abs * (stick.powi(5) * self.expo + stick * (1.0 - self.expo));
        let stick_movement = (self.max_rate - self.center_sensitivity).max(0.0);
        self.center_sensitivity * stick + stick_movement * expo_shaped
    }

    fn betaflight_rate(&self, stick: f64) -> f64 {
        let stick_abs = stick.abs();
        // BF: x = x * |x|^3 * expo + x * (1 - expo)
        let shaped = stick * stick_abs.powi(3) * self.expo + stick * (1.0 - self.expo);
        let mut rate = 200.0 * self.adjusted_rc_rate() * shaped;
        if self.super_rate > 0.0 {
            rate /= (1.0 - stick_abs * self.super_rate).clamp(0.01, 1.0);
        }
        rate
    }

    fn adjusted_rc_rate(&self) -> f64 {
        if self.rc_rate > 2.0 {
            self.rc_rate + RC_RATE_INCREMENTAL * (self.rc_rate - 2.0)
        } else {
            self.rc_rate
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

    fn actual(center: f64, max: f64, expo: f64) -> RateConfig {
        RateConfig {
            curve: RateCurve::Actual,
            center_sensitivity: center,
            max_rate: max,
            expo,
            ..RateConfig::default()
        }
    }

    fn betaflight(rc_rate: f64, super_rate: f64, expo: f64) -> RateConfig {
        RateConfig {
            curve: RateCurve::Betaflight,
            rc_rate,
            super_rate,
            expo,
            ..RateConfig::default()
        }
    }

    #[test]
    fn test_zero_stick_zero_rate() {
        assert_eq!(actual(70.0, 670.0, 0.3).target_rate_deg_s(0.0), 0.0);
        assert_eq!(betaflight(1.0, 0.7, 0.3).target_rate_deg_s(0.0), 0.0);
    }

    #[test]
    fn test_actual_full_stick_hits_max_rate() {
        for expo in [0.0, 0.3, 1.0] {
            let rates = actual(70.0, 670.0, expo);
            assert!((rates.target_rate_deg_s(1.0) - 670.0).abs() < 1e-9);
            assert!((rates.target_rate_deg_s(-1.0) + 670.0).abs() < 1e-9);
            assert!((rates.max_rate_deg_s() - 670.0).abs() < 1e-9);
        }
    }

    #[test]
    fn test_actual_center_slope_is_center_sensitivity() {
        // Near center the quadratic/expo terms vanish; slope = center sensitivity.
        let rates = actual(70.0, 670.0, 0.0);
        let rate = rates.target_rate_deg_s(0.01);
        assert!((rate - 0.7).abs() < 0.07, "center slope ~70 deg/s, got {rate} at 1% stick");
    }

    #[test]
    fn test_betaflight_full_stick_super_rate() {
        // rc_rate 1.0, super 0.7: 200 / (1 - 0.7) = 666.67 deg/s, expo-independent.
        for expo in [0.0, 0.3] {
            let rates = betaflight(1.0, 0.7, expo);
            assert!((rates.target_rate_deg_s(1.0) - 200.0 / 0.3).abs() < 1e-6);
            assert!((rates.max_rate_deg_s() - 200.0 / 0.3).abs() < 1e-6);
        }
    }

    #[test]
    fn test_betaflight_no_super_is_linear_200() {
        let rates = betaflight(1.0, 0.0, 0.0);
        assert!((rates.target_rate_deg_s(1.0) - 200.0).abs() < 1e-9);
        assert!((rates.target_rate_deg_s(0.5) - 100.0).abs() < 1e-9);
    }

    #[test]
    fn test_expo_softens_center_both_curves() {
        let a0 = actual(70.0, 670.0, 0.0).target_rate_deg_s(0.5);
        let a1 = actual(70.0, 670.0, 0.8).target_rate_deg_s(0.5);
        assert!(a1 < a0 && a1 > 0.0, "actual expo should soften mid-stick: {a1} < {a0}");

        let b0 = betaflight(1.0, 0.7, 0.0).target_rate_deg_s(0.5);
        let b1 = betaflight(1.0, 0.7, 0.8).target_rate_deg_s(0.5);
        assert!(b1 < b0 && b1 > 0.0, "bf expo should soften mid-stick: {b1} < {b0}");
    }

    #[test]
    fn test_curve_is_odd_symmetric() {
        for cfg in [actual(70.0, 670.0, 0.4), betaflight(1.2, 0.7, 0.3)] {
            for s in [0.1, 0.3, 0.6, 0.9] {
                let pos = cfg.target_rate_deg_s(s);
                let neg = cfg.target_rate_deg_s(-s);
                assert!((pos + neg).abs() < 1e-9, "curve must be symmetric at {s}");
            }
        }
    }

    #[test]
    fn test_rc_rate_incremental_above_two() {
        // BF boosts rc_rate above 2.0; 2.5 -> 2.5 + 14.54*0.5 = 9.77 -> 1954 deg/s.
        let rates = betaflight(2.5, 0.0, 0.0);
        assert!((rates.max_rate_deg_s() - 200.0 * 9.77).abs() < 1e-6);
    }
}
