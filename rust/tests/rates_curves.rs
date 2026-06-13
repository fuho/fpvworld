//! Integration tests for the Betaflight-compatible rate curves (src/rates.rs).
//!
//! These pin the Actual-rates and classic-Betaflight formulas to hand-computed
//! reference points so a refactor that subtly changes the feel of every real
//! quad profile fails here. Formulas mirror betaflight/src/main/fc/rc.c
//! (applyActualRates / applyBetaflightRates).

use fpv_physics::rates::{RateConfig, RateCurve};

// Rates are stored as the raw Betaflight integers. These helpers take the
// human-facing semantic values used throughout the tests and convert to raw:
// Actual center/max are deg/s (rcRates/rates = value/10); classic rc_rate /
// super_rate are the configurator floats (raw = value*100); expo is 0..1.
fn actual(center: f64, max: f64, expo: f64) -> RateConfig {
    RateConfig {
        curve: RateCurve::Actual,
        rc_rate: (center / 10.0).round() as u8,
        super_rate: (max / 10.0).round() as u8,
        rc_expo: (expo * 100.0).round() as u8,
        ..RateConfig::default()
    }
}

fn betaflight(rc_rate: f64, super_rate: f64, expo: f64) -> RateConfig {
    RateConfig {
        curve: RateCurve::Betaflight,
        rc_rate: (rc_rate * 100.0).round() as u8,
        super_rate: (super_rate * 100.0).round() as u8,
        rc_expo: (expo * 100.0).round() as u8,
        ..RateConfig::default()
    }
}

// ---------------------------------------------------------------------------
// Actual rates — reference points
// ---------------------------------------------------------------------------

#[test]
fn test_actual_zero_and_full_stick() {
    let r = actual(70.0, 670.0, 0.3);
    assert_eq!(r.target_rate_deg_s(0.0), 0.0, "center is zero rate");
    assert!((r.target_rate_deg_s(1.0) - 670.0).abs() < 1e-9, "full stick hits max rate");
    assert!((r.target_rate_deg_s(-1.0) + 670.0).abs() < 1e-9, "full negative hits -max");
}

#[test]
fn test_actual_full_stick_independent_of_expo() {
    // At full deflection the expo term collapses (x^5 == x == 1), so max rate
    // is reached regardless of expo.
    for expo in [0.0, 0.25, 0.5, 0.75, 1.0] {
        let r = actual(70.0, 670.0, expo);
        assert!(
            (r.target_rate_deg_s(1.0) - 670.0).abs() < 1e-9,
            "expo {expo}: full stick must still be 670"
        );
    }
}

#[test]
fn test_actual_no_expo_midpoint_reference() {
    // expo = 0: rate(x) = center*x + (max-center) * (x * |x|) ... actually with
    // expo 0 the shaped term is stick_abs * stick = x*|x| = x^2 for x>0.
    // At x = 0.5: 70*0.5 + (670-70)*(0.5*0.5) = 35 + 600*0.25 = 185 deg/s.
    let r = actual(70.0, 670.0, 0.0);
    assert!((r.target_rate_deg_s(0.5) - 185.0).abs() < 1e-9, "got {}", r.target_rate_deg_s(0.5));
}

#[test]
fn test_actual_center_slope_is_center_sensitivity() {
    // Near center the higher-order terms vanish: d(rate)/d(stick) -> center.
    let r = actual(80.0, 700.0, 0.0);
    let s = 1e-4;
    let slope = r.target_rate_deg_s(s) / s;
    assert!((slope - 80.0).abs() < 0.1, "center slope ~80, got {slope}");
}

#[test]
fn test_actual_max_rate_below_center_clamps() {
    // Degenerate config: max_rate < center_sensitivity. stick_movement clamps
    // to 0 so the curve is pure linear at the center slope, and max_rate_deg_s
    // reports the larger of the two.
    let r = actual(100.0, 50.0, 0.3);
    assert!((r.target_rate_deg_s(1.0) - 100.0).abs() < 1e-9, "full stick = center slope");
    assert!((r.max_rate_deg_s() - 100.0).abs() < 1e-9, "max reported as the larger");
}

// ---------------------------------------------------------------------------
// Classic Betaflight rates — reference points
// ---------------------------------------------------------------------------

#[test]
fn test_betaflight_linear_no_super_no_expo() {
    // rc_rate 1.0 == 200 deg/s base, no super, no expo => perfectly linear.
    let r = betaflight(1.0, 0.0, 0.0);
    assert!((r.target_rate_deg_s(1.0) - 200.0).abs() < 1e-9);
    assert!((r.target_rate_deg_s(0.5) - 100.0).abs() < 1e-9);
    assert!((r.target_rate_deg_s(0.25) - 50.0).abs() < 1e-9);
}

#[test]
fn test_betaflight_super_rate_full_stick() {
    // super 0.7 boosts full stick by 1/(1-0.7): 200 / 0.3 = 666.67 deg/s,
    // independent of expo at full deflection.
    for expo in [0.0, 0.3, 0.6] {
        let r = betaflight(1.0, 0.7, expo);
        let expected = 200.0 / 0.3;
        assert!(
            (r.target_rate_deg_s(1.0) - expected).abs() < 1e-6,
            "expo {expo}: full stick super, got {}",
            r.target_rate_deg_s(1.0)
        );
        assert!((r.max_rate_deg_s() - expected).abs() < 1e-6, "max_rate matches full-stick rate");
    }
}

#[test]
fn test_betaflight_rc_rate_scales_base() {
    // rc_rate 1.5 -> 300 deg/s base (200 * 1.5), no super, no expo, linear.
    let r = betaflight(1.5, 0.0, 0.0);
    assert!((r.target_rate_deg_s(1.0) - 300.0).abs() < 1e-9);
    assert!((r.target_rate_deg_s(0.5) - 150.0).abs() < 1e-9);
}

#[test]
fn test_betaflight_rc_rate_incremental_above_two() {
    // BF boosts rc_rate above 2.0: adjusted = rc + 14.54*(rc-2).
    // rc 2.5 -> 2.5 + 14.54*0.5 = 9.77 -> 200 * 9.77 = 1954 deg/s at full stick,
    // no super, no expo.
    let r = betaflight(2.5, 0.0, 0.0);
    assert!((r.target_rate_deg_s(1.0) - 200.0 * 9.77).abs() < 1e-6, "got {}", r.target_rate_deg_s(1.0));
    assert!((r.max_rate_deg_s() - 200.0 * 9.77).abs() < 1e-6);
}

#[test]
fn test_betaflight_rc_rate_exactly_two_no_boost() {
    // rc_rate exactly 2.0 sits on the boundary: no incremental boost.
    let r = betaflight(2.0, 0.0, 0.0);
    assert!((r.target_rate_deg_s(1.0) - 400.0).abs() < 1e-9, "200*2 with no boost, got {}", r.target_rate_deg_s(1.0));
}

// ---------------------------------------------------------------------------
// Shared invariants across both curves
// ---------------------------------------------------------------------------

#[test]
fn test_curves_are_odd_symmetric() {
    let curves = [actual(70.0, 670.0, 0.4), betaflight(1.2, 0.7, 0.3), actual(60.0, 400.0, 0.0)];
    for c in curves {
        for s in [0.05, 0.2, 0.45, 0.7, 0.95, 1.0] {
            let pos = c.target_rate_deg_s(s);
            let neg = c.target_rate_deg_s(-s);
            assert!((pos + neg).abs() < 1e-9, "curve must be odd-symmetric at {s}: {pos} vs {neg}");
        }
    }
}

#[test]
fn test_curves_are_monotone_increasing() {
    // Across the whole stick range each curve must be non-decreasing.
    let curves = [actual(70.0, 670.0, 0.5), betaflight(1.0, 0.7, 0.4)];
    for c in curves {
        let mut prev = c.target_rate_deg_s(0.0);
        let mut s = 0.0;
        while s <= 1.0 {
            let v = c.target_rate_deg_s(s);
            assert!(v >= prev - 1e-9, "rate must not decrease: {v} < {prev} at stick {s}");
            prev = v;
            s += 0.01;
        }
    }
}

#[test]
fn test_expo_softens_midstick_both_curves() {
    // Higher expo lowers the mid-stick rate (finer center control) while full
    // stick is unchanged.
    let a_lo = actual(70.0, 670.0, 0.0).target_rate_deg_s(0.5);
    let a_hi = actual(70.0, 670.0, 0.8).target_rate_deg_s(0.5);
    assert!(a_hi < a_lo && a_hi > 0.0, "actual expo softens mid: {a_hi} < {a_lo}");

    let b_lo = betaflight(1.0, 0.7, 0.0).target_rate_deg_s(0.5);
    let b_hi = betaflight(1.0, 0.7, 0.8).target_rate_deg_s(0.5);
    assert!(b_hi < b_lo && b_hi > 0.0, "bf expo softens mid: {b_hi} < {b_lo}");
}

#[test]
fn test_stick_clamps_beyond_unit() {
    // Stick inputs are clamped to [-1, 1]; over-range maps to the full-stick rate.
    let r = actual(70.0, 670.0, 0.3);
    assert_eq!(r.target_rate_deg_s(2.0), r.target_rate_deg_s(1.0));
    assert_eq!(r.target_rate_deg_s(-5.0), r.target_rate_deg_s(-1.0));

    let b = betaflight(1.0, 0.7, 0.3);
    assert_eq!(b.target_rate_deg_s(3.0), b.target_rate_deg_s(1.0));
}

#[test]
fn test_default_rate_config_is_actual() {
    let d = RateConfig::default();
    assert_eq!(d.curve, RateCurve::Actual);
    // Default Actual reaches its max rate at full stick.
    assert!((d.target_rate_deg_s(1.0) - d.max_rate_deg_s()).abs() < 1e-9);
}
