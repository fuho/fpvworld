use crate::drone::BatteryConfig;

/// Per-cell sag at the pack's rated max discharge current (capacity * C).
/// Fixes the internal resistance: IR_cell = 0.9 V / (capacity_Ah * C).
pub const SAG_VOLTS_AT_MAX_C: f64 = 0.9;

/// LiPo open-circuit voltage per cell vs state of charge. The (0, 0) point
/// makes a fully drained pack collapse to nothing over the last 1% instead of
/// holding 3.0 V forever: flight ends when the battery is empty.
const OCV_CURVE: &[(f64, f64)] = &[
    (0.00, 0.00),
    (0.01, 3.00),
    (0.05, 3.40),
    (0.10, 3.60),
    (0.20, 3.70),
    (0.30, 3.75),
    (0.40, 3.78),
    (0.50, 3.81),
    (0.60, 3.85),
    (0.70, 3.91),
    (0.80, 3.98),
    (0.90, 4.08),
    (1.00, 4.20),
];

pub fn ocv_per_cell(soc: f64) -> f64 {
    let soc = soc.clamp(0.0, 1.0);
    let mut prev = OCV_CURVE[0];
    for &point in &OCV_CURVE[1..] {
        if soc <= point.0 {
            let span = point.0 - prev.0;
            let t = if span > f64::EPSILON { (soc - prev.0) / span } else { 1.0 };
            return prev.1 + t * (point.1 - prev.1);
        }
        prev = point;
    }
    OCV_CURVE[OCV_CURVE.len() - 1].1
}

/// LiPo pack: OCV-vs-charge curve plus internal resistance derived from the
/// C rating. Terminal voltage is solved implicitly against voltage-dependent
/// motor loads, so the sag feedback can't oscillate at the physics tick.
#[derive(Debug, Clone)]
pub struct BatteryModel {
    cells: f64,
    capacity_mah: f64,
    internal_resistance_ohm: f64,
}

impl BatteryModel {
    pub fn new(config: &BatteryConfig) -> Self {
        let cells = config.cell_count as f64;
        let max_current_a = (config.capacity_mah / 1000.0) * config.c_rating;
        let ir_cell = if max_current_a > f64::EPSILON {
            SAG_VOLTS_AT_MAX_C / max_current_a
        } else {
            0.0
        };
        Self {
            cells,
            capacity_mah: config.capacity_mah,
            internal_resistance_ohm: cells * ir_cell,
        }
    }

    pub fn capacity_mah(&self) -> f64 {
        self.capacity_mah
    }

    pub fn open_circuit_voltage(&self, remaining_mah: f64) -> f64 {
        let soc = if self.capacity_mah > f64::EPSILON {
            remaining_mah / self.capacity_mah
        } else {
            0.0
        };
        self.cells * ocv_per_cell(soc)
    }

    /// Terminal voltage with the load expressed as I(V) = g * V - h + fixed:
    /// g is the summed motor conductance (duty^2 / R), h the summed back-EMF
    /// feed (duty * bemf / R), fixed any constant draw (FC, VTX).
    /// Solves V = OCV - IR * I(V) in closed form.
    pub fn terminal_voltage(
        &self,
        remaining_mah: f64,
        conductance: f64,
        bemf_feed: f64,
        fixed_current_a: f64,
    ) -> f64 {
        let ocv = self.open_circuit_voltage(remaining_mah);
        let ir = self.internal_resistance_ohm;
        let v = (ocv + ir * (bemf_feed - fixed_current_a)) / (1.0 + ir * conductance);
        v.max(0.0)
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    fn pack_4s_1300() -> BatteryConfig {
        BatteryConfig {
            cell_count: 4,
            capacity_mah: 1300.0,
            c_rating: 100.0,
        }
    }

    #[test]
    fn test_ocv_curve_endpoints() {
        assert_eq!(ocv_per_cell(1.0), 4.2);
        assert_eq!(ocv_per_cell(0.0), 0.0);
        assert!((ocv_per_cell(0.5) - 3.81).abs() < 1e-9);
        // Clamps outside [0, 1].
        assert_eq!(ocv_per_cell(1.5), 4.2);
        assert_eq!(ocv_per_cell(-0.2), 0.0);
    }

    #[test]
    fn test_ocv_curve_monotonic() {
        let mut prev = -1.0;
        for i in 0..=100 {
            let v = ocv_per_cell(i as f64 / 100.0);
            assert!(v >= prev, "OCV must be monotonic in SoC");
            prev = v;
        }
    }

    #[test]
    fn test_full_pack_voltage() {
        let battery = BatteryModel::new(&pack_4s_1300());
        assert!((battery.open_circuit_voltage(1300.0) - 16.8).abs() < 1e-9);
    }

    #[test]
    fn test_sags_under_load() {
        let battery = BatteryModel::new(&pack_4s_1300());
        let unloaded = battery.terminal_voltage(1300.0, 0.0, 0.0, 0.0);
        let loaded = battery.terminal_voltage(1300.0, 0.0, 0.0, 50.0);
        assert!(loaded < unloaded);
        // 1300 mAh 100C -> 130 A rated; IR sized for 0.9 V/cell sag at 130 A,
        // so 50 A should sag the 4S pack ~1.4 V.
        assert!((unloaded - loaded - 4.0 * 0.9 * 50.0 / 130.0).abs() < 0.01);
    }

    #[test]
    fn test_empty_pack_collapses() {
        let battery = BatteryModel::new(&pack_4s_1300());
        assert_eq!(battery.open_circuit_voltage(0.0), 0.0);
        assert!(battery.open_circuit_voltage(13.0) > 11.0); // 1% -> 3 V/cell
    }
}
