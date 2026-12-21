//! Track R5a: Lightweight Navigability Earthworks, `AnthroMassLedger`, Bridges & Reserved `R5b` Hooks (`LW-021`).

use crate::config::EarthworksParams;
use planet_solvers::rock;

/// Exact anthropogenic mass-balance ledger (`Q-R5-02`, `LW-021`).
#[derive(Clone, Copy, Debug, Default, PartialEq)]
pub struct AnthroMassLedger {
    pub cut_bedrock_m3: f64,
    pub cut_sediment_m3: f64,
    pub fill_sediment_m3: f64,
    pub quarry_export_m3: f64,
    pub channel_fill_m3: f64,
}

impl AnthroMassLedger {
    pub fn net_anthro_flux_m3(&self) -> f64 {
        self.fill_sediment_m3 - self.cut_sediment_m3 - self.cut_bedrock_m3 - self.quarry_export_m3
    }
}

/// Reserved `R5b` deferred dam/reservoir hook (exact size = `16 B`, `LW-014`/`LW-021`).
#[repr(C)]
#[derive(Clone, Copy, Debug, Default, PartialEq)]
pub struct WaterOverrideHook {
    pub region_id: u32,
    pub water_level_m: f32,
    pub silt_trap_frac: f32,
    pub flags: u32,
}

impl WaterOverrideHook {
    pub fn to_bytes(self) -> [u8; 16] {
        let mut out = [0u8; 16];
        out[0..4].copy_from_slice(&self.region_id.to_le_bytes());
        out[4..8].copy_from_slice(&self.water_level_m.to_le_bytes());
        out[8..12].copy_from_slice(&self.silt_trap_frac.to_le_bytes());
        out[12..16].copy_from_slice(&self.flags.to_le_bytes());
        out
    }

    pub fn from_bytes(b: [u8; 16]) -> Self {
        Self {
            region_id: u32::from_le_bytes([b[0], b[1], b[2], b[3]]),
            water_level_m: f32::from_le_bytes([b[4], b[5], b[6], b[7]]),
            silt_trap_frac: f32::from_le_bytes([b[8], b[9], b[10], b[11]]),
            flags: u32::from_le_bytes([b[12], b[13], b[14], b[15]]),
        }
    }
}

/// Reserved `R5b` deferred tunnel/underpass cutout hook (exact size = `16 B`, `LW-006`/`LW-021`).
#[repr(C)]
#[derive(Clone, Copy, Debug, Default, PartialEq, Eq)]
pub struct CutoutPortalHook {
    pub portal_id: u32,
    pub entry_x_dm: i32,
    pub entry_y_dm: i32,
    pub radius_dm: u16,
    pub flags: u16,
}

impl CutoutPortalHook {
    pub fn to_bytes(self) -> [u8; 16] {
        let mut out = [0u8; 16];
        out[0..4].copy_from_slice(&self.portal_id.to_le_bytes());
        out[4..8].copy_from_slice(&self.entry_x_dm.to_le_bytes());
        out[8..12].copy_from_slice(&self.entry_y_dm.to_le_bytes());
        out[12..14].copy_from_slice(&self.radius_dm.to_le_bytes());
        out[14..16].copy_from_slice(&self.flags.to_le_bytes());
        out
    }

    pub fn from_bytes(b: [u8; 16]) -> Self {
        Self {
            portal_id: u32::from_le_bytes([b[0], b[1], b[2], b[3]]),
            entry_x_dm: i32::from_le_bytes([b[4], b[5], b[6], b[7]]),
            entry_y_dm: i32::from_le_bytes([b[8], b[9], b[10], b[11]]),
            radius_dm: u16::from_le_bytes([b[12], b[13]]),
            flags: u16::from_le_bytes([b[14], b[15]]),
        }
    }
}

/// Symmetric Lipschitz grade-constrained road profile solver.
pub fn grade_constrained_profile(raw_z: &[f64], ds_m: f64, max_grade: f64) -> Vec<f64> {
    let n = raw_z.len();
    if n == 0 {
        return Vec::new();
    }
    let lim = (ds_m * max_grade.max(0.005)).max(1e-4);
    let mut lo = raw_z.to_vec();
    let mut hi = raw_z.to_vec();
    for i in 1..n {
        lo[i] = lo[i].max(lo[i - 1] - lim);
        hi[i] = hi[i].min(hi[i - 1] + lim);
    }
    for i in (0..n - 1).rev() {
        lo[i] = lo[i].max(lo[i + 1] - lim);
        hi[i] = hi[i].min(hi[i + 1] + lim);
    }
    (0..n).map(|i| 0.5 * (lo[i] + hi[i])).collect()
}

/// Stamp a dry-land graded road cross-section with lithology-angle batters into a 2D heightfield.
/// Wet channel cells (`water_mask[i]`) are strictly preserved (`channel_fill_m3 == 0`).
#[allow(clippy::too_many_arguments)]
pub fn stamp_corridor_earthworks(
    bedrock: &mut [f64],
    sediment: &mut [f64],
    water_mask: &[bool],
    rock_ids: &[u8],
    width: usize,
    height: usize,
    cell_m: f64,
    centerline: &[[f64; 2]],
    target_z: &[f64],
    cfg: &EarthworksParams,
) -> AnthroMassLedger {
    let mut ledger = AnthroMassLedger::default();
    let cell_area = cell_m * cell_m;
    let half_w = 0.5 * cfg.carriageway_width_m;
    let deg2rad = core::f64::consts::PI / 180.0;

    for y in 0..height {
        let wy = (y as f64 + 0.5) * cell_m;
        for x in 0..width {
            let idx = y * width + x;
            if water_mask[idx] {
                continue;
            }
            let wx = (x as f64 + 0.5) * cell_m;
            let mut best_d = f64::INFINITY;
            let mut best_tz = 0.0;
            for (k, pt) in centerline.iter().enumerate() {
                let dx = wx - pt[0];
                let dy = wy - pt[1];
                let d = libm::sqrt(dx * dx + dy * dy);
                if d < best_d {
                    best_d = d;
                    best_tz = target_z[k];
                }
            }
            let cur_z = bedrock[idx] + sediment[idx];
            let angle_deg = rock(rock_ids[idx].min(5))
                .angle
                .max(cfg.batter_angle_deg * 0.6);
            let slope_lim = libm::tan(angle_deg * deg2rad);
            let batter_reach = (best_d - half_w).max(0.0);
            if best_d <= half_w {
                let dz = best_tz - cur_z;
                if dz > 0.0 {
                    sediment[idx] += dz;
                    ledger.fill_sediment_m3 += dz * cell_area;
                } else if dz < 0.0 {
                    let cut = -dz;
                    let s_cut = cut.min(sediment[idx]);
                    sediment[idx] -= s_cut;
                    let b_cut = cut - s_cut;
                    bedrock[idx] -= b_cut;
                    ledger.cut_sediment_m3 += s_cut * cell_area;
                    ledger.cut_bedrock_m3 += b_cut * cell_area;
                }
            } else if batter_reach < 45.0 {
                let delta = cur_z - best_tz;
                let allowed = batter_reach * slope_lim;
                if delta > allowed {
                    let cut = delta - allowed;
                    let s_cut = cut.min(sediment[idx]);
                    sediment[idx] -= s_cut;
                    let b_cut = cut - s_cut;
                    bedrock[idx] -= b_cut;
                    ledger.cut_sediment_m3 += s_cut * cell_area;
                    ledger.cut_bedrock_m3 += b_cut * cell_area;
                } else if -delta > allowed {
                    let fill = (-delta) - allowed;
                    sediment[idx] += fill;
                    ledger.fill_sediment_m3 += fill * cell_area;
                }
            }
        }
    }
    ledger
}

/// Strictly perpendicular bank-to-bank bridge alignment spec (flight-test lesson baked into Rust).
#[derive(Clone, Copy, Debug)]
pub struct BridgeCrossing {
    pub bank_a: [f64; 2],
    pub bank_b: [f64; 2],
    pub center: [f64; 2],
    pub span_m: f64,
    pub yaw_rad: f64,
    pub deck_z_m: f64,
    pub clearance_m: f64,
}

pub fn align_perpendicular_bridge(
    channel_center: [f64; 2],
    channel_tangent: [f64; 2],
    wetted_width_m: f64,
    water_z_m: f64,
    bank_z_m: f64,
    cfg: &EarthworksParams,
) -> BridgeCrossing {
    let t_len = libm::sqrt(
        channel_tangent[0] * channel_tangent[0] + channel_tangent[1] * channel_tangent[1],
    )
    .max(1e-6);
    let tx = channel_tangent[0] / t_len;
    let ty = channel_tangent[1] / t_len;
    // Perpendicular bank-to-bank normal.
    let nx = -ty;
    let ny = tx;
    let half_span = 0.5 * wetted_width_m.max(8.0) + cfg.bridge_bank_setback_m;
    let bank_a = [
        channel_center[0] - nx * half_span,
        channel_center[1] - ny * half_span,
    ];
    let bank_b = [
        channel_center[0] + nx * half_span,
        channel_center[1] + ny * half_span,
    ];
    let deck_z_m = bank_z_m.max(water_z_m + cfg.bridge_clearance_m);
    BridgeCrossing {
        bank_a,
        bank_b,
        center: channel_center,
        span_m: 2.0 * half_span,
        yaw_rad: libm::atan2(ny, nx),
        deck_z_m,
        clearance_m: deck_z_m - water_z_m,
    }
}
