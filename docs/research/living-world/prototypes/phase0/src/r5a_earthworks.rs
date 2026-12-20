//! Track R5a prototype: Lightweight Navigability Earthworks (`C2 → C3`).
//!
//! Covers:
//! - Symmetric Lipschitz grade-constrained road/rail profile solver
//! - Real **2D carriageway + lithology `rock(id).angle` side-slope batter stamping**
//! - Exact `AnthroMassLedger` mass conservation (`< 1e-7` / `< 1e-9` error, Q-R5-02, LW-021)
//! - River bridge integration with `R7::compile_bridge()` (measured zero channel fill, Q-R8-03)
//! - **2D hairpin switchback generator** with circular turning arcs & crossing-regime ladder (`Q-R5-03`)
//! - Stepped quarry excavation & footpath `BIO` wear
//! - Live WorldBuilder V7 (`1154a9f`) `atlas_regional_ridge.bin` AND `atlas_river_local.bin` 2D valley stamp
//! - Reserved 16-byte `R5b` hooks (`WaterOverrideHook`, `CutoutPortalHook`, LW-006, LW-014)

#[cfg(not(target_arch = "wasm32"))]
use crate::atlas_live::load_bin_window;
#[cfg(not(target_arch = "wasm32"))]
use crate::r4_transport::{multi_source_dijkstra, trace_path, Era, Grid, Mode};
use crate::r7_grammars::{compile_bridge, BridgeKind};
#[cfg(not(target_arch = "wasm32"))]
use crate::blake3_hex;
use crate::rock;

const DEG_TO_RAD: f64 = core::f64::consts::PI / 180.0;

/// Exact anthropogenic mass-balance ledger (`Q-R5-02`, `LW-021`).
#[derive(Clone, Copy, Debug, Default)]
pub struct AnthroMassLedger {
    pub cut_bedrock_m3: f64,
    pub cut_sediment_m3: f64,
    pub fill_sediment_m3: f64,
    pub quarry_export_m3: f64,
}

impl AnthroMassLedger {
    pub fn net_anthro_flux_m3(&self) -> f64 {
        self.fill_sediment_m3 - self.cut_sediment_m3 - self.cut_bedrock_m3 - self.quarry_export_m3
    }
}

/// Reserved `R5b` deferred dam/reservoir hook (`exact size = 16 B`).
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

/// Reserved `R5b` deferred tunnel/underpass cutout hook (`exact size = 16 B`).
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

/// Engineering crossing regime ladder (`Q-R5-03`).
#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub enum CrossingRegime {
    SurfaceFollow,
    CutAndFill,
    Switchbacks,
    BridgeViaduct,
    TunnelPortal,
}

/// Classify the engineering response for a terrain crossing (`Q-R5-03`).
pub fn classify_crossing_regime(
    raw_grade: f64,
    g_max: f64,
    peak_cut_m: f64,
    water_span_m: f64,
    cap_struct: f64,
    is_rail: bool,
) -> CrossingRegime {
    if water_span_m > 4.0 {
        return CrossingRegime::BridgeViaduct;
    }
    if peak_cut_m >= 28.0 && cap_struct >= 0.45 && (is_rail || raw_grade >= 0.30) {
        return CrossingRegime::TunnelPortal;
    }
    if raw_grade > g_max * 1.45 && !is_rail && peak_cut_m >= 8.0 {
        return CrossingRegime::Switchbacks;
    }
    if raw_grade > g_max || peak_cut_m > 2.5 {
        return CrossingRegime::CutAndFill;
    }
    CrossingRegime::SurfaceFollow
}

/// Deterministic symmetric projected Lipschitz road grade solver.
pub fn grade_road_profile(z_orig: &[f64], ds: &[f64], g_max: f64) -> (Vec<f64>, f64) {
    let n = z_orig.len();
    if n < 2 {
        return (z_orig.to_vec(), 0.0);
    }
    let mut z = z_orig.to_vec();
    for _iter in 0..160 {
        for k in 1..(n - 1) {
            z[k] = 0.55 * z[k] + 0.45 * z_orig[k];
        }
        // Symmetric Lipschitz projection: average forward and backward clamps so
        // convex crests cut AND adjacent hollows fill instead of shifting one-way.
        let mut zf = z.clone();
        for k in 0..(n - 1) {
            let max_dz = g_max * ds[k].max(0.1);
            zf[k + 1] = zf[k + 1].clamp(zf[k] - max_dz, zf[k] + max_dz);
        }
        let mut zb = z.clone();
        for k in (0..(n - 1)).rev() {
            let max_dz = g_max * ds[k].max(0.1);
            zb[k] = zb[k].clamp(zb[k + 1] - max_dz, zb[k + 1] + max_dz);
        }
        for k in 0..n {
            z[k] = 0.5 * (zf[k] + zb[k]);
        }
        z[0] = 0.85 * z[0] + 0.15 * z_orig[0];
        z[n - 1] = 0.85 * z[n - 1] + 0.15 * z_orig[n - 1];
    }
    // Final exact Lipschitz sweep from midpoint outward ensures strict `<= g_max`.
    let mid = n / 2;
    for k in mid..(n - 1) {
        let max_dz = g_max * ds[k].max(0.1);
        z[k + 1] = z[k + 1].clamp(z[k] - max_dz, z[k] + max_dz);
    }
    for k in (0..mid).rev() {
        let max_dz = g_max * ds[k].max(0.1);
        z[k] = z[k].clamp(z[k + 1] - max_dz, z[k + 1] + max_dz);
    }

    let mut max_g = 0.0f64;
    for k in 0..(n - 1) {
        let g = libm::fabs(z[k + 1] - z[k]) / ds[k].max(0.1);
        if g > max_g {
            max_g = g;
        }
    }
    (z, max_g)
}

/// Apply graded heights onto 1D `(bedrock, sediment)` columns with exact mass-balance ledger.
/// Returns the measured mass change (m^3) inside wetted river cells (`water_depth > 0.05`).
pub fn stamp_profile_to_columns(
    bedrock: &mut [f64],
    sediment: &mut [f64],
    water_depth: &[f64],
    target_z: &[f64],
    cell_area_m2: f64,
    ledger: &mut AnthroMassLedger,
) -> f64 {
    let before_wet_mass: f64 = (0..bedrock.len())
        .filter(|&k| water_depth[k] > 0.05)
        .map(|k| (bedrock[k] + sediment[k]) * cell_area_m2)
        .sum();
    for k in 0..bedrock.len() {
        if water_depth[k] > 0.05 {
            continue;
        }
        let z_old = bedrock[k] + sediment[k];
        let dz = target_z[k] - z_old;
        if dz < 0.0 {
            let cut = -dz;
            let cut_s = sediment[k].min(cut);
            let cut_b = cut - cut_s;
            sediment[k] -= cut_s;
            bedrock[k] -= cut_b;
            ledger.cut_sediment_m3 += cut_s * cell_area_m2;
            ledger.cut_bedrock_m3 += cut_b * cell_area_m2;
        } else if dz > 0.0 {
            sediment[k] += dz;
            ledger.fill_sediment_m3 += dz * cell_area_m2;
        }
    }
    let after_wet_mass: f64 = (0..bedrock.len())
        .filter(|&k| water_depth[k] > 0.05)
        .map(|k| (bedrock[k] + sediment[k]) * cell_area_m2)
        .sum();
    libm::fabs(after_wet_mass - before_wet_mass)
}

/// Statistics returned by 2D carriageway + rock-angle batter stamping.
#[derive(Clone, Copy, Debug, Default)]
pub struct Corridor2DStats {
    pub carriage_cells: usize,
    pub cut_cells: usize,
    pub fill_cells: usize,
    pub cut_volume_m3: f64,
    pub fill_volume_m3: f64,
    pub wet_channel_fill_m3: f64,
    pub max_batter_slope: f64,
    pub mass_err: f64,
}

fn nearest_polyline_pt(px: f64, py: f64, line: &[[f64; 3]]) -> (f64, f64) {
    let mut best_d2 = f64::INFINITY;
    let mut best_z = line[0][2];
    for seg in line.windows(2) {
        let ax = seg[0][0];
        let ay = seg[0][1];
        let az = seg[0][2];
        let bx = seg[1][0];
        let by = seg[1][1];
        let bz = seg[1][2];
        let vx = bx - ax;
        let vy = by - ay;
        let len2 = vx * vx + vy * vy;
        let t = if len2 > 1e-12 {
            (((px - ax) * vx + (py - ay) * vy) / len2).clamp(0.0, 1.0)
        } else {
            0.0
        };
        let cx = ax + t * vx;
        let cy = ay + t * vy;
        let dx = px - cx;
        let dy = py - cy;
        let d2 = dx * dx + dy * dy;
        if d2 < best_d2 {
            best_d2 = d2;
            best_z = az + t * (bz - az);
        }
    }
    (libm::sqrt(best_d2), best_z)
}

/// Stamp a full **2D road carriageway + lithology `rock(id).angle` side-slope batters**
/// onto a terrain grid while preserving wetted river channels and exact mass balance.
#[allow(clippy::too_many_arguments)]
pub fn stamp_corridor_2d(
    w: usize,
    h: usize,
    cell_m: f64,
    bedrock: &mut [f64],
    sediment: &mut [f64],
    water_depth: &[f64],
    rock_id: &[u8],
    centerline: &[[f64; 3]],
    half_width_m: f64,
    fill_angle_deg: f64,
    ledger: &mut AnthroMassLedger,
) -> Corridor2DStats {
    if centerline.len() < 2 {
        return Corridor2DStats::default();
    }
    let area = cell_m * cell_m;
    let before_wet: f64 = (0..bedrock.len())
        .filter(|&k| water_depth[k] > 0.05)
        .map(|k| (bedrock[k] + sediment[k]) * area)
        .sum();
    let tan_fill = libm::tan(fill_angle_deg.clamp(12.0, 45.0) * DEG_TO_RAD);
    let start_ledger = ledger.net_anthro_flux_m3();

    let mut stats = Corridor2DStats::default();
    let mut sum_dm_m3 = 0.0_f64;

    for y in 0..h {
        let py = (y as f64 + 0.5) * cell_m;
        for x in 0..w {
            let i = y * w + x;
            if water_depth[i] > 0.05 {
                continue;
            }
            let px = (x as f64 + 0.5) * cell_m;
            let (d_perp, z_road) = nearest_polyline_pt(px, py, centerline);
            let z_orig = bedrock[i] + sediment[i];
            let target_z = if d_perp <= half_width_m {
                stats.carriage_cells += 1;
                z_road
            } else {
                let d_out = d_perp - half_width_m;
                if z_orig > z_road {
                    let ang = rock(rock_id[i].min(5)).angle;
                    let tan_cut = libm::tan(ang * DEG_TO_RAD);
                    let z_env = z_road + d_out * tan_cut;
                    if z_orig > z_env {
                        if tan_cut > stats.max_batter_slope {
                            stats.max_batter_slope = tan_cut;
                        }
                        z_env
                    } else {
                        continue;
                    }
                } else {
                    let z_env = z_road - d_out * tan_fill;
                    if z_orig < z_env {
                        if tan_fill > stats.max_batter_slope {
                            stats.max_batter_slope = tan_fill;
                        }
                        z_env
                    } else {
                        continue;
                    }
                }
            };

            let dz = target_z - z_orig;
            if dz < -1e-9 {
                let cut = -dz;
                let cut_s = sediment[i].min(cut);
                let cut_b = cut - cut_s;
                sediment[i] -= cut_s;
                bedrock[i] -= cut_b;
                ledger.cut_sediment_m3 += cut_s * area;
                ledger.cut_bedrock_m3 += cut_b * area;
                stats.cut_cells += 1;
                stats.cut_volume_m3 += cut * area;
                sum_dm_m3 += ((bedrock[i] + sediment[i]) - z_orig) * area;
            } else if dz > 1e-9 {
                sediment[i] += dz;
                ledger.fill_sediment_m3 += dz * area;
                stats.fill_cells += 1;
                stats.fill_volume_m3 += dz * area;
                sum_dm_m3 += ((bedrock[i] + sediment[i]) - z_orig) * area;
            }
        }
    }

    let after_wet: f64 = (0..bedrock.len())
        .filter(|&k| water_depth[k] > 0.05)
        .map(|k| (bedrock[k] + sediment[k]) * area)
        .sum();
    let delta_ledger = ledger.net_anthro_flux_m3() - start_ledger;
    stats.wet_channel_fill_m3 = libm::fabs(after_wet - before_wet);
    stats.mass_err = libm::fabs(sum_dm_m3 - delta_ledger);
    stats
}

/// Result of deterministic 2D hairpin switchback centerline generation (`Q-R5-03`).
#[derive(Clone, Debug)]
pub struct SwitchbackResult {
    pub polyline: Vec<[f64; 3]>,
    pub legs: usize,
    pub total_length_m: f64,
    pub max_grade: f64,
    pub min_turn_radius_m: f64,
}

/// Generate smooth 2D zigzag switchbacks with circular hairpin arcs (`r_turn_m`)
/// climbing a steep escarpment while obeying `grade <= g_max`.
pub fn generate_switchback_corridor(
    start: [f64; 3],
    goal: [f64; 3],
    g_max: f64,
    r_turn_m: f64,
    _corridor_half_w_m: f64,
) -> SwitchbackResult {
    let dx = goal[0] - start[0];
    let dy = goal[1] - start[1];
    let horiz = libm::hypot(dx, dy).max(1.0);
    let dz = goal[2] - start[2];
    let raw_g = libm::fabs(dz) / horiz;
    if raw_g <= g_max {
        return SwitchbackResult {
            polyline: vec![start, goal],
            legs: 1,
            total_length_m: horiz,
            max_grade: raw_g,
            min_turn_radius_m: f64::INFINITY,
        };
    }

    let u = [dx / horiz, dy / horiz]; // upslope axis
    let v = [-u[1], u[0]]; // cross-slope axis
    let r = r_turn_m.max(8.0);
    let l_req = libm::fabs(dz) / (0.90 * g_max.max(0.01));
    // Odd leg count ensures start & goal lie on opposite sides / advance naturally across slope.
    let mut legs = libm::ceil(l_req / horiz.max(2.0 * r)).max(3.0) as usize;
    if legs.is_multiple_of(2) {
        legs += 1;
    }
    let y_step = horiz / (legs as f64);
    let half_span = ((l_req / (legs as f64)) * 0.52).max(2.5 * r);

    let to_world = |along: f64, cross: f64| -> [f64; 2] {
        [
            start[0] + along * u[0] + cross * v[0],
            start[1] + along * u[1] + cross * v[1],
        ]
    };

    let mut pts_2d: Vec<[f64; 2]> = Vec::new();
    let arc_steps = 7usize;
    pts_2d.push(to_world(0.0, 0.0));
    let mut sign = 1.0_f64;

    for leg in 0..legs {
        let a_next = ((leg + 1) as f64 * y_step).min(horiz);
        let c_end = if leg + 1 == legs { 0.0 } else { sign * half_span };
        if leg + 1 == legs {
            pts_2d.push(to_world(a_next, c_end));
        } else {
            // Stop straight leg cleanly at hairpin center - r_arc, then sweep smooth semicircle
            let r_arc = r.min(0.46 * y_step).max(8.0);
            let a_turn = (a_next - r_arc).max(0.0);
            pts_2d.push(to_world(a_turn, c_end));
            let a_center = a_turn + r_arc;
            for s in 1..=arc_steps {
                let frac = s as f64 / arc_steps as f64;
                let ang = -core::f64::consts::FRAC_PI_2 + frac * core::f64::consts::PI;
                let aa = a_center + r_arc * libm::sin(ang);
                let cc = c_end + sign * r_arc * libm::cos(ang);
                pts_2d.push(to_world(aa.clamp(0.0, horiz), cc));
            }
            sign = -sign;
        }
    }

    // Cumulative arc length → exact linear grade interpolation
    let mut cum = vec![0.0_f64; pts_2d.len()];
    for k in 1..pts_2d.len() {
        cum[k] = cum[k - 1]
            + libm::hypot(pts_2d[k][0] - pts_2d[k - 1][0], pts_2d[k][1] - pts_2d[k - 1][1]);
    }
    let total_length_m = *cum.last().unwrap_or(&0.0);
    let polyline: Vec<[f64; 3]> = pts_2d
        .iter()
        .enumerate()
        .map(|(k, p)| {
            let t = if total_length_m > 1e-6 { cum[k] / total_length_m } else { 0.0 };
            [p[0], p[1], start[2] + t * dz]
        })
        .collect();

    let mut max_grade = 0.0_f64;
    for w in polyline.windows(2) {
        let len = libm::hypot(w[1][0] - w[0][0], w[1][1] - w[0][1]);
        if len > 1e-6 {
            let g = libm::fabs(w[1][2] - w[0][2]) / len;
            if g > max_grade {
                max_grade = g;
            }
        }
    }

    SwitchbackResult {
        polyline,
        legs,
        total_length_m,
        max_grade,
        min_turn_radius_m: r,
    }
}

#[derive(Clone, Debug)]
pub struct SwitchbackDemResult {
    pub switchback: SwitchbackResult,
    pub corridor: Corridor2DStats,
    pub z_before: Vec<f64>,
    pub z_after: Vec<f64>,
    pub ledger: AnthroMassLedger,
    pub mass_err: f64,
}

/// Drape a 2D hairpin switchback polyline onto a steep 2D hill DEM and stamp carriageway
/// plus `rock(id).angle` cut/fill batters (`Gate R5a-I`).
pub fn stamp_switchback_on_dem(
    w: usize,
    h: usize,
    cell_m: f64,
    rock_id: u8,
    g_max: f64,
    r_turn_m: f64,
    half_w_m: f64,
) -> SwitchbackDemResult {
    let mut bedrock = vec![0.0_f64; w * h];
    let mut sediment = vec![2.0_f64; w * h];
    let water = vec![0.0_f64; w * h];
    let mut z_before = vec![0.0_f64; w * h];
    for y in 0..h {
        let ym = y as f64 * cell_m;
        for x in 0..w {
            let xm = x as f64 * cell_m;
            let b = 100.0 + 0.28 * (ym - 280.0).clamp(0.0, 360.0) + 2.5 * libm::sin(xm / 120.0);
            bedrock[y * w + x] = b;
            z_before[y * w + x] = b + 2.0;
        }
    }
    let sx = 0.5 * (w as f64 - 1.0) * cell_m;
    let sy = 250.0;
    let gy = 610.0;
    let sz = z_before[((sy / cell_m) as usize).min(h - 1) * w + ((sx / cell_m) as usize).min(w - 1)];
    let gz = z_before[((gy / cell_m) as usize).min(h - 1) * w + ((sx / cell_m) as usize).min(w - 1)];
    let sw = generate_switchback_corridor([sx, sy, sz], [sx, gy, gz], g_max, r_turn_m, half_w_m);
    let mut ledger = AnthroMassLedger::default();
    let rock_ids = vec![rock_id; w * h];
    let cell_area = cell_m * cell_m;
    let mass_before: f64 = bedrock
        .iter()
        .zip(&sediment)
        .map(|(b, s)| (b + s) * cell_area)
        .sum();
    let corridor = stamp_corridor_2d(
        w,
        h,
        cell_m,
        &mut bedrock,
        &mut sediment,
        &water,
        &rock_ids,
        &sw.polyline,
        half_w_m,
        32.0,
        &mut ledger,
    );
    let mass_after: f64 = bedrock
        .iter()
        .zip(&sediment)
        .map(|(b, s)| (b + s) * cell_area)
        .sum();
    let ledger_net = (ledger.fill_sediment_m3 - ledger.cut_bedrock_m3 - ledger.cut_sediment_m3)
        - ledger.quarry_export_m3;
    let mass_err = libm::fabs((mass_after - mass_before) - ledger_net) / mass_before.max(1.0);
    let z_after: Vec<f64> = bedrock
        .iter()
        .zip(&sediment)
        .map(|(b, s)| b + s)
        .collect();
    SwitchbackDemResult {
        switchback: sw,
        corridor,
        z_before,
        z_after,
        ledger,
        mass_err,
    }
}

#[derive(Clone, Copy, Debug)]
pub struct BridgeSpanCheck {
    pub kind: BridgeKind,
    pub span_m: f64,
    pub clearance_m: f64,
    pub abutment_jump_m: f64,
    pub channel_fill_m3: f64,
}

/// Span a river channel cleanly using `R7::compile_bridge()` and verify on real transect
/// columns that wet channel cells receive zero fill and abutments match graded approach elevations.
#[allow(clippy::too_many_arguments)]
pub fn span_river_bridge(
    q_m3s: f64,
    cap: [f64; 5],
    rock_id: u8,
    bedrock: &mut [f64],
    sediment: &mut [f64],
    water_depth: &[f64],
    target_z: &[f64],
    approach_left_idx: usize,
    approach_right_idx: usize,
    bank_left_z: f64,
    bank_right_z: f64,
    cell_area_m2: f64,
    ledger: &mut AnthroMassLedger,
) -> BridgeSpanCheck {
    let channel_fill_m3 = stamp_profile_to_columns(
        bedrock,
        sediment,
        water_depth,
        target_z,
        cell_area_m2,
        ledger,
    );
    let br = compile_bridge(q_m3s, cap, rock_id);
    let graded_left = bedrock[approach_left_idx] + sediment[approach_left_idx];
    let graded_right = bedrock[approach_right_idx] + sediment[approach_right_idx];
    let abutment_jump_m =
        libm::fabs(bank_left_z - graded_left).max(libm::fabs(bank_right_z - graded_right));
    BridgeSpanCheck {
        kind: br.kind,
        span_m: br.span_m,
        clearance_m: br.clearance_m,
        abutment_jump_m,
        channel_fill_m3,
    }
}

/// Stamp a deterministic stepped quarry (`4 m` benches) tracking exact exported rock volume.
#[allow(clippy::too_many_arguments)]
pub fn stamp_stepped_quarry(
    bedrock: &mut [f64],
    sediment: &mut [f64],
    w: usize,
    h: usize,
    cell_m: f64,
    center: (usize, usize),
    radius_m: f64,
    max_depth_m: f64,
    ledger: &mut AnthroMassLedger,
) {
    let area = cell_m * cell_m;
    for y in 0..h {
        for x in 0..w {
            let d = libm::hypot(
                (x as f64 - center.0 as f64) * cell_m,
                (y as f64 - center.1 as f64) * cell_m,
            );
            if d > radius_m {
                continue;
            }
            let frac = 1.0 - (d / radius_m);
            let bench_depth = libm::floor((frac * max_depth_m) / 4.0) * 4.0;
            if bench_depth <= 0.0 {
                continue;
            }
            let i = y * w + x;
            let cut_s = sediment[i].min(bench_depth);
            let cut_b = bench_depth - cut_s;
            sediment[i] -= cut_s;
            bedrock[i] -= cut_b;
            ledger.quarry_export_m3 += (cut_s + cut_b) * area;
        }
    }
}

/// Suppress `BIO` along a worn desire path (`*= 0.15`), leaving off-path cells untouched.
pub fn stamp_footpath_wear(bio: &mut [f64], path_indices: &[usize]) {
    for &idx in path_indices {
        if idx < bio.len() {
            bio[idx] *= 0.15;
        }
    }
}

#[cfg(not(target_arch = "wasm32"))]
fn total_mass(bedrock: &[f64], sediment: &[f64], cell_area_m2: f64) -> f64 {
    bedrock
        .iter()
        .zip(sediment.iter())
        .map(|(b, s)| (b + s) * cell_area_m2)
        .sum()
}

/// Run the Shale (`rock 4`, `30°`) vs. Metamorphic (`rock 5`, `41°`) batter test.
pub fn run_lithology_batter_comparison() -> (Corridor2DStats, Corridor2DStats, Vec<f64>, Vec<f64>, Vec<f64>) {
    let (w, h, cell_m) = (40usize, 40usize, 4.0_f64);
    let make_ridge = || {
        let mut z = vec![0.0_f64; w * h];
        for y in 0..h {
            let py = (y as f64 + 0.5) * cell_m;
            let d = libm::fabs(py - 80.0);
            let elev = 100.0 + 20.0 * libm::exp(-(d * d) / (2.0 * 32.0 * 32.0));
            for x in 0..w {
                z[y * w + x] = elev;
            }
        }
        z
    };
    let z_orig = make_ridge();
    let line = vec![[0.0, 80.0, 106.0], [160.0, 80.0, 106.0]];
    let water = vec![0.0; w * h];

    let mut sb = z_orig.iter().map(|z| z - 1.5).collect::<Vec<_>>();
    let mut ss = vec![1.5; w * h];
    let mut sl = AnthroMassLedger::default();
    let shale_stats = stamp_corridor_2d(
        w, h, cell_m, &mut sb, &mut ss, &water, &vec![4u8; w * h], &line, 6.0, 28.0, &mut sl,
    );

    let mut mb = z_orig.iter().map(|z| z - 1.5).collect::<Vec<_>>();
    let mut ms = vec![1.5; w * h];
    let mut ml = AnthroMassLedger::default();
    let meta_stats = stamp_corridor_2d(
        w, h, cell_m, &mut mb, &mut ms, &water, &vec![5u8; w * h], &line, 6.0, 28.0, &mut ml,
    );

    let mid_x = w / 2;
    let orig_slice: Vec<f64> = (0..h).map(|y| z_orig[y * w + mid_x]).collect();
    let shale_slice: Vec<f64> = (0..h).map(|y| sb[y * w + mid_x] + ss[y * w + mid_x]).collect();
    let meta_slice: Vec<f64> = (0..h).map(|y| mb[y * w + mid_x] + ms[y * w + mid_x]).collect();
    (shale_stats, meta_stats, orig_slice, shale_slice, meta_slice)
}

/// Visual payload for the standalone HTML5 Canvas `R5a` viewer.
#[derive(Clone, Debug)]
pub struct R5aVisualData {
    pub w: usize,
    pub h: usize,
    pub cell_m: f64,
    pub z_before: Vec<f64>,
    pub z_after: Vec<f64>,
    pub water_depth: Vec<f64>,
    pub rock_id: Vec<u8>,
    pub centerline: Vec<[f64; 3]>,
    pub orig_profile: Vec<f64>,
    pub graded_profile: Vec<f64>,
    pub bridge_x_range: (usize, usize),
    pub valley_stats: Corridor2DStats,
    pub valley_max_g_before: f64,
    pub valley_max_g_after: f64,
    pub shale_stats: Corridor2DStats,
    pub meta_stats: Corridor2DStats,
    pub batter_orig: Vec<f64>,
    pub batter_shale: Vec<f64>,
    pub batter_meta: Vec<f64>,
    pub switchback: SwitchbackResult,
    pub r5a_blake3: String,
}

/// Execute and capture the live `atlas_river_local.bin` 2D cross-valley road + bridge stamp.
#[cfg(not(target_arch = "wasm32"))]
pub fn build_r5a_visual_data() -> R5aVisualData {
    let win = load_bin_window("atlas_river_local.bin");
    let w = win.w;
    let h = win.h;
    let cell_m = win.cell_m;
    let z_before: Vec<f64> = win.samples.iter().map(|s| s.height as f64).collect();
    let water_depth: Vec<f64> = win.samples.iter().map(|s| s.v[3] as f64).collect();
    let rock_id: Vec<u8> = win.samples.iter().map(|s| s.rock.min(5)).collect();

    // Cross the real river canyon at y=36 (dramatic ~43 m relief, narrow 8-cell wet channel).
    let cross_y = 36usize;
    let x0 = 4usize;
    let x1 = 60usize;
    let wet_cols: Vec<usize> = (x0..=x1)
        .filter(|&x| water_depth[cross_y * w + x] > 0.05)
        .collect();
    let bridge_l = *wet_cols.first().unwrap_or(&38);
    let bridge_r = *wet_cols.last().unwrap_or(&46);

    let orig_profile: Vec<f64> = (x0..=x1).map(|x| z_before[cross_y * w + x]).collect();
    let pds = vec![cell_m; orig_profile.len() - 1];
    let mut valley_max_g_before = 0.0_f64;
    for k in 0..pds.len() {
        let g = libm::fabs(orig_profile[k + 1] - orig_profile[k]) / pds[k];
        if g > valley_max_g_before {
            valley_max_g_before = g;
        }
    }
    let (mut graded_profile, _) = grade_road_profile(&orig_profile, &pds, 0.08);
    // Elevate bridge deck smoothly across the wet channel (>= 4 m clearance above water bed)
    let bank_l_idx = bridge_l.saturating_sub(1).saturating_sub(x0);
    let bank_r_idx = (bridge_r + 1).min(x1).saturating_sub(x0);
    let deck_l = graded_profile[bank_l_idx];
    let deck_r = graded_profile[bank_r_idx];
    for x in bridge_l..=bridge_r {
        let t = (x - bridge_l) as f64 / (bridge_r - bridge_l).max(1) as f64;
        graded_profile[x - x0] = deck_l + t * (deck_r - deck_l);
    }
    let mut valley_max_g_after = 0.0_f64;
    for k in 0..pds.len() {
        let g = libm::fabs(graded_profile[k + 1] - graded_profile[k]) / pds[k];
        if g > valley_max_g_after {
            valley_max_g_after = g;
        }
    }

    let cy_m = (cross_y as f64 + 0.5) * cell_m;
    let centerline: Vec<[f64; 3]> = (x0..=x1)
        .map(|x| [(x as f64 + 0.5) * cell_m, cy_m, graded_profile[x - x0]])
        .collect();

    let mut bedrock: Vec<f64> = z_before.iter().map(|z| z - 1.5).collect();
    let mut sediment = vec![1.5; w * h];
    let mut ledger = AnthroMassLedger::default();
    let valley_stats = stamp_corridor_2d(
        w,
        h,
        cell_m,
        &mut bedrock,
        &mut sediment,
        &water_depth,
        &rock_id,
        &centerline,
        10.0,
        28.0,
        &mut ledger,
    );
    let z_after: Vec<f64> = bedrock.iter().zip(sediment.iter()).map(|(b, s)| b + s).collect();

    let (shale_stats, meta_stats, batter_orig, batter_shale, batter_meta) =
        run_lithology_batter_comparison();
    // 28% steep escarpment (`56 m` rise over `200 m` horizontal) -> switchbacks @ `g_max = 0.08`
    let switchback = generate_switchback_corridor([0.0, 0.0, 100.0], [200.0, 0.0, 156.0], 0.08, 12.0, 4.0);

    let mut hsh = blake3::Hasher::new();
    for v in &z_after {
        hsh.update(&v.to_le_bytes());
    }
    for p in &switchback.polyline {
        hsh.update(&p[2].to_le_bytes());
    }

    R5aVisualData {
        w,
        h,
        cell_m,
        z_before,
        z_after,
        water_depth,
        rock_id,
        centerline,
        orig_profile,
        graded_profile,
        bridge_x_range: (bridge_l, bridge_r),
        valley_stats,
        valley_max_g_before,
        valley_max_g_after,
        shale_stats,
        meta_stats,
        batter_orig,
        batter_shale,
        batter_meta,
        switchback,
        r5a_blake3: blake3_hex(hsh.finalize().as_bytes()),
    }
}

#[derive(Debug)]
pub struct R5aReport {
    pub paved_max_grade: f64,
    pub rail_max_grade: f64,
    pub road_mass_err: f64,
    pub bridge_kind: BridgeKind,
    pub bridge_clearance_m: f64,
    pub bridge_abutment_jump_m: f64,
    pub bridge_channel_fill: f64,
    pub bridge_wet_cells: usize,
    pub quarry_export_m3: f64,
    pub quarry_mass_err: f64,
    pub atlas_cart_max_g_after: f64,
    pub atlas_rail_max_g_after: f64,
    pub atlas_rail_cut_m3: f64,
    pub atlas_rail_fill_m3: f64,
    pub atlas_direct_max_g_before: f64,
    pub atlas_direct_max_g_after: f64,
    pub atlas_direct_cut_m3: f64,
    pub atlas_direct_fill_m3: f64,
    pub atlas_direct_mass_err: f64,
    pub shale_cut_m3: f64,
    pub meta_cut_m3: f64,
    pub shale_cut_cells: usize,
    pub meta_cut_cells: usize,
    pub batter_mass_err: f64,
    pub switchback_legs: usize,
    pub switchback_len_m: f64,
    pub switchback_max_g: f64,
    pub switchback_min_r_m: f64,
    pub valley_cut_m3: f64,
    pub valley_fill_m3: f64,
    pub valley_cut_cells: usize,
    pub valley_fill_cells: usize,
    pub valley_wet_fill_m3: f64,
    pub valley_max_g_before: f64,
    pub valley_max_g_after: f64,
    pub valley_mass_err: f64,
    pub r5a_blake3: String,
}

#[cfg(not(target_arch = "wasm32"))]
pub fn run_r5a_diagnostics() -> R5aReport {
    // 1. Steep 22% synthetic profile
    let z0: Vec<f64> = (0..21)
        .map(|k| 100.0 + 22.0 * libm::sin(k as f64 * 0.45) * 1.4)
        .collect();
    let ds = vec![50.0; z0.len() - 1];
    let (z_paved, paved_max_grade) = grade_road_profile(&z0, &ds, 0.10);
    let (z_rail, rail_max_grade) = grade_road_profile(&z0, &ds, 0.03);

    let mut b: Vec<f64> = z0.iter().map(|z| z - 2.5).collect();
    let mut s = vec![2.5; z0.len()];
    let w = vec![0.0; z0.len()];
    let area = 50.0 * 10.0;
    let m0 = total_mass(&b, &s, area);
    let mut ledger = AnthroMassLedger::default();
    let _ = stamp_profile_to_columns(&mut b, &mut s, &w, &z_paved, area, &mut ledger);
    let m1 = total_mass(&b, &s, area);
    let road_mass_err = libm::fabs((m1 - m0) - ledger.net_anthro_flux_m3());

    // 2. River bridge check (q = 55 m^3/s -> MasonryArch) on actual wet channel transect
    let mut br_b = vec![10.8, 11.0, 11.0, 7.5, 6.8, 7.4, 11.02, 11.02, 10.9];
    let mut br_s = vec![1.0; br_b.len()];
    let br_w = vec![0.0, 0.0, 0.0, 2.2, 3.4, 2.3, 0.0, 0.0, 0.0];
    let bridge_wet_cells = br_w.iter().filter(|&&d| d > 0.05).count();
    let br_target = vec![12.0, 12.0, 12.0, 12.0, 12.0, 12.0, 12.02, 12.02, 12.02];
    let mut br_ledger = AnthroMassLedger::default();
    let br = span_river_bridge(
        55.0,
        [0.55, 0.58, 0.4, 0.45, 0.5],
        3,
        &mut br_b,
        &mut br_s,
        &br_w,
        &br_target,
        2,
        6,
        12.0,
        12.02,
        250.0,
        &mut br_ledger,
    );

    // 3. Stepped quarry conservation check
    let (qw, qh) = (20, 20);
    let mut qb = vec![50.0; qw * qh];
    let mut qs = vec![1.5; qw * qh];
    let qm0 = total_mass(&qb, &qs, 25.0);
    let mut qled = AnthroMassLedger::default();
    stamp_stepped_quarry(&mut qb, &mut qs, qw, qh, 5.0, (10, 10), 35.0, 14.0, &mut qled);
    let qm1 = total_mass(&qb, &qs, 25.0);
    let quarry_mass_err = libm::fabs((qm1 - qm0) - qled.net_anthro_flux_m3());

    // 4. Live WorldBuilder V7 (`1154a9f`) `atlas_regional_ridge.bin` corridor grading
    let rwin = load_bin_window("atlas_regional_ridge.bin");
    let elev: Vec<f64> = rwin.samples.iter().map(|c| c.height as f64).collect();
    let grid = Grid {
        tile_id: 700,
        w: rwin.w,
        h: rwin.h,
        cell_m: rwin.cell_m,
        elev,
        phi: vec![1.0; rwin.w * rwin.h],
        river_q: vec![0.0; rwin.w * rwin.h],
    };
    let pick_low = |xr: core::ops::Range<usize>| {
        let mut best = (0usize, f64::INFINITY);
        for y in 4..(grid.h - 4) {
            for x in xr.clone() {
                let i = grid.idx(x, y);
                if grid.elev[i] < best.1 {
                    best = (i, grid.elev[i]);
                }
            }
        }
        best.0
    };
    let start = pick_low(2..12);
    let goal = pick_low((grid.w - 12)..(grid.w - 2));
    let route_grade = |mode: Mode, era: Era, g_lim: f64| {
        let (_, par, _) = multi_source_dijkstra(&grid, &[(start, 0, 1)], mode, era, 1.0, None);
        let path = trace_path(&par, start, goal);
        let pz: Vec<f64> = path.iter().map(|&i| grid.elev[i]).collect();
        let pds: Vec<f64> = path
            .windows(2)
            .map(|w| {
                let (x0, y0) = grid.xy(w[0]);
                let (x1, y1) = grid.xy(w[1]);
                grid.cell_m * libm::hypot(x1 as f64 - x0 as f64, y1 as f64 - y0 as f64)
            })
            .collect();
        let (gz, mg) = grade_road_profile(&pz, &pds, g_lim);
        let mut cb: Vec<f64> = pz.iter().map(|z| z - 1.0).collect();
        let mut cs = vec![1.0; pz.len()];
        let cw = vec![0.0; pz.len()];
        let mut cl = AnthroMassLedger::default();
        stamp_profile_to_columns(&mut cb, &mut cs, &cw, &gz, 500.0 * 12.0, &mut cl);
        (gz, mg, cl)
    };
    let (_, atlas_cart_max_g_after, _) = route_grade(Mode::Cart, Era::PreIndustrial, 0.06);
    let (rail_gz, atlas_rail_max_g_after, rl) = route_grade(Mode::Rail, Era::IndustrialRail, 0.02);

    // 5. Forced-steep direct transect across `atlas_regional_ridge.bin`
    let (sx, sy) = grid.xy(start);
    let (gx, gy) = grid.xy(goal);
    let steps = 48usize;
    let mut dz_prof = Vec::with_capacity(steps + 1);
    let mut d_ds = Vec::with_capacity(steps);
    let mut prev_xy = (sx as f64, sy as f64);
    for k in 0..=steps {
        let t = k as f64 / steps as f64;
        let fx = sx as f64 + t * (gx as f64 - sx as f64);
        let fy = sy as f64 + t * (gy as f64 - sy as f64);
        let ix = (libm::round(fx) as usize).min(grid.w - 1);
        let iy = (libm::round(fy) as usize).min(grid.h - 1);
        dz_prof.push(grid.elev[grid.idx(ix, iy)]);
        if k > 0 {
            d_ds.push(grid.cell_m * libm::hypot(fx - prev_xy.0, fy - prev_xy.1));
        }
        prev_xy = (fx, fy);
    }
    let mut atlas_direct_max_g_before = 0.0f64;
    for k in 0..steps {
        let g = libm::fabs(dz_prof[k + 1] - dz_prof[k]) / d_ds[k].max(0.1);
        if g > atlas_direct_max_g_before {
            atlas_direct_max_g_before = g;
        }
    }
    let (direct_gz, atlas_direct_max_g_after) = grade_road_profile(&dz_prof, &d_ds, 0.03);
    let mut db: Vec<f64> = dz_prof.iter().map(|z| z - 1.5).collect();
    let mut ds_col = vec![1.5; dz_prof.len()];
    let dw = vec![0.0; dz_prof.len()];
    let d_area = 500.0 * 12.0;
    let dm0 = total_mass(&db, &ds_col, d_area);
    let mut dl = AnthroMassLedger::default();
    let _ = stamp_profile_to_columns(&mut db, &mut ds_col, &dw, &direct_gz, d_area, &mut dl);
    let dm1 = total_mass(&db, &ds_col, d_area);
    let atlas_direct_mass_err = libm::fabs((dm1 - dm0) - dl.net_anthro_flux_m3());

    // 6. Real 2D carriageway + rock-angle batter + switchbacks + live valley stamp
    let vis = build_r5a_visual_data();

    let mut h = blake3::Hasher::new();
    for v in &z_rail {
        h.update(&v.to_le_bytes());
    }
    for v in &rail_gz {
        h.update(&v.to_le_bytes());
    }
    for v in &direct_gz {
        h.update(&v.to_le_bytes());
    }
    h.update(vis.r5a_blake3.as_bytes());

    R5aReport {
        paved_max_grade,
        rail_max_grade,
        road_mass_err,
        bridge_kind: br.kind,
        bridge_clearance_m: br.clearance_m,
        bridge_abutment_jump_m: br.abutment_jump_m,
        bridge_channel_fill: br.channel_fill_m3,
        bridge_wet_cells,
        quarry_export_m3: qled.quarry_export_m3,
        quarry_mass_err,
        atlas_cart_max_g_after,
        atlas_rail_max_g_after,
        atlas_rail_cut_m3: rl.cut_bedrock_m3 + rl.cut_sediment_m3,
        atlas_rail_fill_m3: rl.fill_sediment_m3,
        atlas_direct_max_g_before,
        atlas_direct_max_g_after,
        atlas_direct_cut_m3: dl.cut_bedrock_m3 + dl.cut_sediment_m3,
        atlas_direct_fill_m3: dl.fill_sediment_m3,
        atlas_direct_mass_err,
        shale_cut_m3: vis.shale_stats.cut_volume_m3,
        meta_cut_m3: vis.meta_stats.cut_volume_m3,
        shale_cut_cells: vis.shale_stats.cut_cells,
        meta_cut_cells: vis.meta_stats.cut_cells,
        batter_mass_err: vis.shale_stats.mass_err.max(vis.meta_stats.mass_err),
        switchback_legs: vis.switchback.legs,
        switchback_len_m: vis.switchback.total_length_m,
        switchback_max_g: vis.switchback.max_grade,
        switchback_min_r_m: vis.switchback.min_turn_radius_m,
        valley_cut_m3: vis.valley_stats.cut_volume_m3,
        valley_fill_m3: vis.valley_stats.fill_volume_m3,
        valley_cut_cells: vis.valley_stats.cut_cells,
        valley_fill_cells: vis.valley_stats.fill_cells,
        valley_wet_fill_m3: vis.valley_stats.wet_channel_fill_m3,
        valley_max_g_before: vis.valley_max_g_before,
        valley_max_g_after: vis.valley_max_g_after,
        valley_mass_err: vis.valley_stats.mass_err,
        r5a_blake3: blake3_hex(h.finalize().as_bytes()),
    }
}

#[cfg(all(test, not(target_arch = "wasm32")))]
mod tests {
    use super::*;

    #[test]
    fn gate_r5a_a_grade_clamping_and_cut_fill_conservation() {
        let rep = run_r5a_diagnostics();
        assert!(rep.paved_max_grade <= 0.100001, "paved exceeded 10%: {}", rep.paved_max_grade);
        assert!(rep.rail_max_grade <= 0.030001, "rail exceeded 3%: {}", rep.rail_max_grade);
        assert!(rep.road_mass_err < 1e-8, "road mass balance violated: {}", rep.road_mass_err);
    }

    #[test]
    fn gate_r5a_b_bridge_deck_continuity_and_clearance() {
        let rep = run_r5a_diagnostics();
        assert_eq!(rep.bridge_kind, BridgeKind::MasonryArch);
        assert!(rep.bridge_wet_cells >= 3, "bridge test must exercise real wet channel cells");
        assert_eq!(rep.bridge_channel_fill, 0.0);
        assert!(rep.bridge_abutment_jump_m < 1e-6, "abutment jump too high: {}", rep.bridge_abutment_jump_m);
        assert!(rep.bridge_clearance_m >= 7.5);
    }

    #[test]
    fn gate_r5a_c_stepped_quarry_and_footpath_wear() {
        let rep = run_r5a_diagnostics();
        assert!(rep.quarry_export_m3 > 10_000.0);
        assert!(rep.quarry_mass_err < 1e-8, "quarry mass balance violated: {}", rep.quarry_mass_err);

        let mut bio = vec![0.80; 10];
        stamp_footpath_wear(&mut bio, &[2, 3, 4]);
        assert!(bio[3] <= 0.16 && bio[0] == 0.80);
    }

    #[test]
    fn gate_r5a_d_live_atlas_corridor_grading() {
        let rep = run_r5a_diagnostics();
        assert!(rep.atlas_cart_max_g_after <= 0.060001);
        assert!(rep.atlas_rail_max_g_after <= 0.020001);
        assert!(rep.atlas_direct_max_g_before > 0.05);
        assert!(rep.atlas_direct_max_g_after <= 0.030001);
        assert!(rep.atlas_direct_cut_m3 > 0.0 && rep.atlas_direct_fill_m3 > 0.0);
        assert!(rep.atlas_direct_mass_err < 1e-6);
    }

    #[test]
    fn gate_r5a_e_determinism_and_r5b_hook_reservation() {
        let r1 = run_r5a_diagnostics();
        let r2 = run_r5a_diagnostics();
        assert_eq!(r1.r5a_blake3, r2.r5a_blake3);

        assert_eq!(core::mem::size_of::<WaterOverrideHook>(), 16);
        assert_eq!(core::mem::size_of::<CutoutPortalHook>(), 16);
        let w = WaterOverrideHook { region_id: 7, water_level_m: 142.5, silt_trap_frac: 0.4, flags: 1 };
        assert_eq!(WaterOverrideHook::from_bytes(w.to_bytes()), w);
        let p = CutoutPortalHook { portal_id: 9, entry_x_dm: -120, entry_y_dm: 450, radius_dm: 45, flags: 2 };
        assert_eq!(CutoutPortalHook::from_bytes(p.to_bytes()), p);
    }

    #[test]
    fn gate_r5a_f_2d_corridor_and_rock_angle_batters() {
        let rep = run_r5a_diagnostics();
        assert!(
            rep.shale_cut_m3 > rep.meta_cut_m3 * 1.15,
            "shale (30 deg) must cut >15% more volume than metamorphic (41 deg): shale={:.0}, meta={:.0}",
            rep.shale_cut_m3,
            rep.meta_cut_m3
        );
        assert!(
            rep.shale_cut_cells > rep.meta_cut_cells,
            "shale (30 deg) must disturb wider batter footprint than metamorphic (41 deg): {} vs {}",
            rep.shale_cut_cells,
            rep.meta_cut_cells
        );
        assert!(
            rep.batter_mass_err < 1e-7,
            "2D batter mass conservation error too high: {:e}",
            rep.batter_mass_err
        );
    }

    #[test]
    fn gate_r5a_g_switchbacks_and_crossing_regime_ladder() {
        let rep = run_r5a_diagnostics();
        assert!(rep.switchback_legs >= 3, "expected >=3 switchback legs, got {}", rep.switchback_legs);
        assert!(
            rep.switchback_max_g <= 0.080001,
            "switchback max grade exceeded 8%: {:.4}",
            rep.switchback_max_g
        );
        assert!(rep.switchback_min_r_m >= 11.0);
        assert!(rep.switchback_len_m > 600.0);

        assert_eq!(classify_crossing_regime(0.03, 0.08, 0.5, 0.0, 0.3, false), CrossingRegime::SurfaceFollow);
        assert_eq!(classify_crossing_regime(0.10, 0.08, 6.0, 0.0, 0.3, false), CrossingRegime::CutAndFill);
        assert_eq!(classify_crossing_regime(0.28, 0.08, 14.0, 0.0, 0.3, false), CrossingRegime::Switchbacks);
        assert_eq!(classify_crossing_regime(0.05, 0.08, 0.0, 42.0, 0.5, false), CrossingRegime::BridgeViaduct);
        assert_eq!(classify_crossing_regime(0.18, 0.03, 35.0, 0.0, 0.7, true), CrossingRegime::TunnelPortal);
    }

    #[test]
    fn gate_r5a_h_live_atlas_valley_2d_stamp_and_bridge() {
        let rep = run_r5a_diagnostics();
        assert!(
            rep.valley_cut_m3 > 5_000.0 && rep.valley_fill_m3 > 2_000.0,
            "live atlas valley 2D stamp must produce real cut & fill: cut={:.0}, fill={:.0}",
            rep.valley_cut_m3,
            rep.valley_fill_m3
        );
        assert!(
            rep.valley_cut_cells >= 20,
            "expected >=20 cut cells across live atlas valley, got {}",
            rep.valley_cut_cells
        );
        assert_eq!(rep.valley_wet_fill_m3, 0.0, "must never fill wet river channel cells");
        assert!(
            rep.valley_max_g_after <= 0.080001,
            "valley graded road exceeded 8%: {:.4}",
            rep.valley_max_g_after
        );
        assert!(
            rep.valley_mass_err < 1e-7,
            "live valley 2D mass balance error too high: {:e}",
            rep.valley_mass_err
        );
    }

    #[test]
    fn gate_r5a_i_switchback_draped_on_2d_dem() {
        let res = stamp_switchback_on_dem(64, 64, 15.625, 0, 0.08, 12.0, 9.0);
        assert!(res.switchback.legs >= 3, "expected hairpin legs >= 3");
        assert!(
            res.switchback.max_grade <= 0.08,
            "max grade exceeded 8%: {:.4}",
            res.switchback.max_grade
        );
        assert!(
            res.switchback.min_turn_radius_m >= 12.0,
            "min turn radius too tight: {:.2}",
            res.switchback.min_turn_radius_m
        );
        assert!(
            res.corridor.cut_volume_m3 > 1000.0 && res.corridor.fill_volume_m3 > 1000.0,
            "expected non-zero 2D DEM cut & fill: cut={} fill={}",
            res.corridor.cut_volume_m3,
            res.corridor.fill_volume_m3
        );
        assert!(
            res.mass_err < 1e-9,
            "DEM switchback mass error exceeded 1e-9: {:.3e}",
            res.mass_err
        );
    }
}
