//! Integration tests for the LiPo battery model (src/battery.rs):
//! open-circuit voltage curve, sag under load, and empty/cutoff edge cases.
//!
//! Internal resistance is sized so the pack sags SAG_VOLTS_AT_MAX_C (0.9 V) per
//! cell at its rated max discharge current (capacity_Ah * C). These tests pin
//! that relationship at hand-computed reference loads.

use fpv_physics::battery::{ocv_per_cell, BatteryModel, SAG_VOLTS_AT_MAX_C};
use fpv_physics::drone::BatteryConfig;

fn pack(cells: u32, mah: f64, c: f64) -> BatteryConfig {
    BatteryConfig { cell_count: cells, capacity_mah: mah, c_rating: c }
}

// ---------------------------------------------------------------------------
// Open-circuit voltage curve
// ---------------------------------------------------------------------------

#[test]
fn test_ocv_endpoints_and_clamp() {
    assert_eq!(ocv_per_cell(1.0), 4.2, "full cell");
    assert_eq!(ocv_per_cell(0.0), 0.0, "drained cell collapses to zero");
    assert_eq!(ocv_per_cell(1.5), 4.2, "clamps above full");
    assert_eq!(ocv_per_cell(-0.3), 0.0, "clamps below empty");
}

#[test]
fn test_ocv_monotone_in_soc() {
    let mut prev = -1.0;
    for i in 0..=1000 {
        let v = ocv_per_cell(i as f64 / 1000.0);
        assert!(v >= prev - 1e-12, "OCV must be monotone non-decreasing in SoC");
        prev = v;
    }
}

#[test]
fn test_ocv_interpolates_between_knots() {
    // Halfway between the 0.40 (3.78) and 0.50 (3.81) knots: 0.45 -> 3.795.
    assert!((ocv_per_cell(0.45) - 3.795).abs() < 1e-9, "got {}", ocv_per_cell(0.45));
    // Exactly on a knot.
    assert!((ocv_per_cell(0.90) - 4.08).abs() < 1e-9);
}

#[test]
fn test_full_pack_voltage_scales_with_cells() {
    let b1s = BatteryModel::new(&pack(1, 1000.0, 50.0));
    let b6s = BatteryModel::new(&pack(6, 1000.0, 50.0));
    assert!((b1s.open_circuit_voltage(1000.0) - 4.2).abs() < 1e-9);
    assert!((b6s.open_circuit_voltage(1000.0) - 6.0 * 4.2).abs() < 1e-9, "6S full = 25.2 V");
}

#[test]
fn test_open_circuit_voltage_tracks_remaining_charge() {
    let b = BatteryModel::new(&pack(4, 1500.0, 80.0));
    let full = b.open_circuit_voltage(1500.0);
    let half = b.open_circuit_voltage(750.0);
    let near_empty = b.open_circuit_voltage(15.0); // 1% SoC
    assert!(full > half && half > near_empty, "voltage drops as charge drains");
    assert!((full - 4.0 * 4.2).abs() < 1e-9, "full 4S = 16.8 V");
    assert!((half - 4.0 * 3.81).abs() < 1e-9, "50% 4S = 4 * 3.81");
}

// ---------------------------------------------------------------------------
// Sag under load
// ---------------------------------------------------------------------------

#[test]
fn test_terminal_voltage_sags_with_fixed_current() {
    // 1300 mAh 100C => 130 A rated; IR sized for 0.9 V/cell sag at 130 A.
    // A 65 A fixed draw should sag a 4S pack by 4 * 0.9 * 65/130 = 1.8 V.
    let b = BatteryModel::new(&pack(4, 1300.0, 100.0));
    let unloaded = b.terminal_voltage(1300.0, 0.0, 0.0, 0.0);
    let loaded = b.terminal_voltage(1300.0, 0.0, 0.0, 65.0);
    assert!(loaded < unloaded, "load must sag the pack");
    let expected_sag = 4.0 * SAG_VOLTS_AT_MAX_C * 65.0 / 130.0;
    assert!((unloaded - loaded - expected_sag).abs() < 0.01, "sag {} vs expected {expected_sag}", unloaded - loaded);
}

#[test]
fn test_sag_at_rated_max_current_is_full_cell_sag() {
    // Drawing exactly the rated max current (capacity_Ah * C) must sag the pack
    // by SAG_VOLTS_AT_MAX_C * cells (0.9 V per cell), by construction.
    let b = BatteryModel::new(&pack(6, 1000.0, 120.0)); // 1.0 Ah * 120 = 120 A rated
    let unloaded = b.terminal_voltage(1000.0, 0.0, 0.0, 0.0);
    let at_max = b.terminal_voltage(1000.0, 0.0, 0.0, 120.0);
    let expected = 6.0 * SAG_VOLTS_AT_MAX_C; // 5.4 V
    assert!((unloaded - at_max - expected).abs() < 1e-6, "sag {} vs {expected}", unloaded - at_max);
}

#[test]
fn test_sag_scales_linearly_with_current() {
    let b = BatteryModel::new(&pack(4, 1300.0, 100.0));
    let v0 = b.terminal_voltage(1300.0, 0.0, 0.0, 0.0);
    let v30 = v0 - b.terminal_voltage(1300.0, 0.0, 0.0, 30.0);
    let v60 = v0 - b.terminal_voltage(1300.0, 0.0, 0.0, 60.0);
    assert!((v60 - 2.0 * v30).abs() < 1e-9, "double the current -> double the sag");
}

#[test]
fn test_higher_c_rating_sags_less() {
    // Same pack capacity, higher C rating -> lower internal resistance ->
    // less sag at the same load.
    let low_c = BatteryModel::new(&pack(4, 1300.0, 50.0));
    let high_c = BatteryModel::new(&pack(4, 1300.0, 150.0));
    let load = 60.0;
    let sag_low = low_c.terminal_voltage(1300.0, 0.0, 0.0, 0.0) - low_c.terminal_voltage(1300.0, 0.0, 0.0, load);
    let sag_high = high_c.terminal_voltage(1300.0, 0.0, 0.0, 0.0) - high_c.terminal_voltage(1300.0, 0.0, 0.0, load);
    assert!(sag_high < sag_low, "higher C sags less: {sag_high} < {sag_low}");
    // Specifically 3x the C => 1/3 the sag.
    assert!((sag_low - 3.0 * sag_high).abs() < 1e-6, "sag should scale inversely with C");
}

#[test]
fn test_conductance_load_sags_pack() {
    // A resistive motor load I(V) = g*V also sags the terminal voltage:
    // V = OCV / (1 + IR*g). Larger conductance -> lower V.
    let b = BatteryModel::new(&pack(4, 1300.0, 100.0));
    let v_small = b.terminal_voltage(1300.0, 0.5, 0.0, 0.0);
    let v_big = b.terminal_voltage(1300.0, 5.0, 0.0, 0.0);
    let unloaded = b.terminal_voltage(1300.0, 0.0, 0.0, 0.0);
    assert!(v_small < unloaded && v_big < v_small, "more conductance -> more sag");
}

#[test]
fn test_bemf_feed_raises_terminal_voltage() {
    // A back-EMF feed term acts as a current source pushing V up relative to a
    // pure fixed draw — the implicit solver accounts for it.
    let b = BatteryModel::new(&pack(4, 1300.0, 100.0));
    let base = b.terminal_voltage(1300.0, 1.0, 0.0, 10.0);
    let with_bemf = b.terminal_voltage(1300.0, 1.0, 20.0, 10.0);
    assert!(with_bemf > base, "bemf feed lifts terminal voltage: {with_bemf} > {base}");
}

// ---------------------------------------------------------------------------
// Empty / cutoff edge cases
// ---------------------------------------------------------------------------

#[test]
fn test_empty_pack_open_circuit_collapses() {
    let b = BatteryModel::new(&pack(4, 1300.0, 100.0));
    assert_eq!(b.open_circuit_voltage(0.0), 0.0, "drained pack reads 0 V");
    // The last 1% collapses from 3 V/cell to 0, so flight can actually end.
    let at_1pct = b.open_circuit_voltage(13.0); // 1% of 1300
    assert!(at_1pct > 11.0 && at_1pct < 12.5, "1% SoC 4S ~ 12 V, got {at_1pct}");
}

#[test]
fn test_terminal_voltage_never_negative_under_extreme_load() {
    // An absurd load must not drive the modelled terminal voltage below 0.
    let b = BatteryModel::new(&pack(1, 100.0, 5.0)); // tiny, high IR pack
    let v = b.terminal_voltage(100.0, 0.0, 0.0, 10_000.0);
    assert!(v >= 0.0, "terminal voltage clamps at 0, got {v}");
}

#[test]
fn test_empty_pack_sags_to_zero_under_load() {
    let b = BatteryModel::new(&pack(4, 1300.0, 100.0));
    // At 0 charge OCV is 0, so any load leaves terminal voltage at 0.
    let v = b.terminal_voltage(0.0, 1.0, 0.0, 10.0);
    assert_eq!(v, 0.0, "an empty pack under load delivers nothing");
}

#[test]
fn test_zero_capacity_pack_is_safe() {
    // Degenerate config (0 mAh): no panic, no NaN. IR falls back to 0 and OCV
    // reads as fully drained.
    let b = BatteryModel::new(&pack(4, 0.0, 100.0));
    assert_eq!(b.capacity_mah(), 0.0);
    let ocv = b.open_circuit_voltage(0.0);
    assert!(ocv.is_finite(), "OCV must be finite for a 0 mAh pack: {ocv}");
    let v = b.terminal_voltage(0.0, 1.0, 0.0, 5.0);
    assert!(v.is_finite() && v >= 0.0, "terminal voltage finite & non-negative: {v}");
}

#[test]
fn test_zero_c_rating_has_no_sag() {
    // c_rating 0 -> max_current 0 -> IR falls back to 0: the pack is an ideal
    // voltage source (no sag regardless of load). Documents the guard branch.
    let b = BatteryModel::new(&pack(4, 1300.0, 0.0));
    let unloaded = b.terminal_voltage(1300.0, 0.0, 0.0, 0.0);
    let loaded = b.terminal_voltage(1300.0, 2.0, 0.0, 80.0);
    assert!((unloaded - loaded).abs() < 1e-12, "zero C => zero IR => no sag");
}
