use serde::{Deserialize, Serialize};

/// Betaflight-style rate curve for one axis: maps stick position [-1, 1]
/// to a target angular rate in deg/s.
#[derive(Debug, Clone, Copy, Serialize, Deserialize)]
pub struct RateConfig {
    /// Base rate multiplier (center sensitivity), typical 0.5-2.5.
    pub rc_rate: f64,
    /// Extra rate at full deflection, 0-1.0.
    pub super_rate: f64,
    /// Expo for finer control around center, 0-1.0.
    pub expo: f64,
}

impl Default for RateConfig {
    fn default() -> Self {
        Self {
            rc_rate: 1.0,
            super_rate: 0.7,
            expo: 0.3,
        }
    }
}

impl RateConfig {
    /// Maximum commanded rate in deg/s (at full stick).
    pub fn max_rate_deg_s(&self) -> f64 {
        (self.rc_rate + self.super_rate) * 200.0
    }

    /// Map stick position [-1, 1] to target rate in deg/s.
    pub fn target_rate_deg_s(&self, stick: f64) -> f64 {
        let stick = stick.clamp(-1.0, 1.0);
        let expo_curve = stick * (1.0 + self.expo * (stick * stick - 1.0));
        expo_curve * self.max_rate_deg_s()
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

    #[test]
    fn test_zero_stick_zero_rate() {
        let rates = RateConfig::default();
        assert_eq!(rates.target_rate_deg_s(0.0), 0.0);
    }

    #[test]
    fn test_full_stick_max_rate() {
        let rates = RateConfig {
            rc_rate: 1.0,
            super_rate: 0.7,
            expo: 0.3,
        };
        // At full deflection the expo curve passes through 1.0 regardless of expo.
        assert!((rates.target_rate_deg_s(1.0) - 340.0).abs() < 1e-9);
        assert!((rates.target_rate_deg_s(-1.0) + 340.0).abs() < 1e-9);
    }

    #[test]
    fn test_expo_softens_center() {
        let no_expo = RateConfig { rc_rate: 1.0, super_rate: 0.0, expo: 0.0 };
        let expo = RateConfig { rc_rate: 1.0, super_rate: 0.0, expo: 0.5 };
        let half_no_expo = no_expo.target_rate_deg_s(0.5);
        let half_expo = expo.target_rate_deg_s(0.5);
        assert!(half_expo < half_no_expo, "expo should reduce mid-stick rate");
        assert!(half_expo > 0.0);
    }
}
