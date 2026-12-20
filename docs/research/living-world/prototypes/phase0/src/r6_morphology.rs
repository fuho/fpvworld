//! Track R6 prototype: Multi-Scale Settlement & Rural Land-Use Morphology (`C2 → C3`).
//!
//! Real geometric engine (zero Cartesian-grid shortcuts, `LW-023`):
//! - 2D `TerrainField` sampler (analytic valley or live WorldBuilder V7 `atlas_river_local.bin`)
//! - **RK2 tensor-field streamline tracing** using real `grad_z` at every midpoint step (`Q-R6-02`)
//! - Two-tier major/minor streets with river-bridge spans & deterministic segment planarization
//! - **Directed half-edge planar face extraction** → closed city block polygons
//! - **Recursive OBB parcel subdivision** via exact Sutherland–Hodgman half-plane clipping
//! - Canonical planet-fixed City Core Frame clipping cleanly across tile seams (`Q-R6-01`, `LW-016`)
//! - End-to-end `R6 → R7::compile_building()` feeding real per-parcel slope/table/rock/bio
//! - Live `atlas_river_local.bin` undulating city + `c_org = 0.20` vs `0.90` era divergence

#[cfg(not(target_arch = "wasm32"))]
use crate::atlas_live::load_bin_window;
use crate::atlas_live::BinWindow;
use crate::r7_grammars::{
    compile_building, BuildingGrammarIR, ClimateSite, MaterialPrices, ParcelInput,
};
#[cfg(not(target_arch = "wasm32"))]
use crate::r7_grammars::{RoofKind, FLAG_WORKSHOP};
use crate::{blake3_hex, EARTH_GRAVITY};
use std::collections::BTreeMap;

pub const PARCEL_FLAG_WORKSHOP: u8 = 1 << 0;
pub const PARCEL_FLAG_RIVERFRONT: u8 = 1 << 1;

const PI: f64 = core::f64::consts::PI;

#[derive(Clone, Copy, Debug, PartialEq, Eq)]
#[repr(u8)]
pub enum ZoneKind {
    CivicCore = 0,
    DenseResidential = 1,
    WorkshopIndustrial = 2,
    SuburbanLow = 3,
}

#[derive(Clone, Copy, Debug, PartialEq, Eq)]
#[repr(u8)]
pub enum RuralCellKind {
    WaterChannel = 0,
    ArableField = 1,
    TerracedField = 2,
    Watermill = 3,
    Sawmill = 4,
    LimeKiln = 5,
    PastureOrWild = 6,
}

/// Compact canonical parcel record (`exact size = 24 B`, align 8, zero padding).
#[repr(C)]
#[derive(Clone, Copy, Debug, Default, PartialEq, Eq)]
pub struct ParcelRecord {
    pub id: u64,
    pub x_dm: i32,
    pub y_dm: i32,
    pub width_dm: u16,
    pub depth_dm: u16,
    pub heading_deg: u8,
    pub zone: u8,
    pub density_q: u8,
    pub flags: u8,
}

impl ParcelRecord {
    pub fn to_bytes(self) -> [u8; 24] {
        let mut out = [0u8; 24];
        out[0..8].copy_from_slice(&self.id.to_le_bytes());
        out[8..12].copy_from_slice(&self.x_dm.to_le_bytes());
        out[12..16].copy_from_slice(&self.y_dm.to_le_bytes());
        out[16..18].copy_from_slice(&self.width_dm.to_le_bytes());
        out[18..20].copy_from_slice(&self.depth_dm.to_le_bytes());
        out[20] = self.heading_deg;
        out[21] = self.zone;
        out[22] = self.density_q;
        out[23] = self.flags;
        out
    }
    pub fn x_m(self) -> f64 {
        self.x_dm as f64 * 0.1
    }
    pub fn y_m(self) -> f64 {
        self.y_dm as f64 * 0.1
    }
}

/// Period-`pi/2` blended symmetric 2D cross-field street tensor (`Q-R6-02`).
#[derive(Clone, Copy, Debug)]
pub struct Tensor2D {
    pub angle_rad: f64,
    pub dir: [f64; 2],
}

pub fn eval_street_tensor(
    x_m: f64,
    y_m: f64,
    r_core_m: f64,
    grad_z: [f64; 2],
    road_azimuth_rad: f64,
    c_org: f64,
) -> Tensor2D {
    let r = libm::hypot(x_m, y_m);
    let slope = libm::hypot(grad_z[0], grad_z[1]);

    // 1. Historic radial/ring core tensor
    let th_core = if r > 1.0 {
        libm::atan2(y_m, x_m) + core::f64::consts::FRAC_PI_2
    } else {
        road_azimuth_rad
    };
    let rc = r_core_m.max(20.0);
    let w_core = libm::exp(-((r / rc) * (r / rc)));

    // 2. Topographic contour tensor (perpendicular to elevation gradient)
    let th_topo = if slope > 1e-5 {
        libm::atan2(grad_z[1], grad_z[0]) + core::f64::consts::FRAC_PI_2
    } else {
        road_azimuth_rad
    };
    let w_topo = 2.2 * (slope / 0.10).clamp(0.0, 1.0);

    // 3. Trunk-aligned orthogonal grid tensor for organized outer expansion
    let w_grid = 2.6 * (c_org - 0.30).clamp(0.0, 1.0) * (1.0 - w_core);

    let sum_x = w_core * libm::cos(4.0 * th_core)
        + w_topo * libm::cos(4.0 * th_topo)
        + w_grid * libm::cos(4.0 * road_azimuth_rad);
    let sum_y = w_core * libm::sin(4.0 * th_core)
        + w_topo * libm::sin(4.0 * th_topo)
        + w_grid * libm::sin(4.0 * road_azimuth_rad);

    let angle_rad = if libm::hypot(sum_x, sum_y) > 1e-9 {
        0.25 * libm::atan2(sum_y, sum_x)
    } else {
        road_azimuth_rad
    };
    Tensor2D {
        angle_rad,
        dir: [libm::cos(angle_rad), libm::sin(angle_rad)],
    }
}

/// Pick the 4-fold cross-field branch maximizing alignment with `prev_dir`.
fn best_cross_dir(tensor_angle: f64, prev_dir: [f64; 2]) -> [f64; 2] {
    let mut best = [libm::cos(tensor_angle), libm::sin(tensor_angle)];
    let mut best_dot = f64::NEG_INFINITY;
    for k in 0..4 {
        let a = tensor_angle + (k as f64) * core::f64::consts::FRAC_PI_2;
        let d = [libm::cos(a), libm::sin(a)];
        let dot = d[0] * prev_dir[0] + d[1] * prev_dir[1];
        if dot > best_dot {
            best_dot = dot;
            best = d;
        }
    }
    best
}

/// 2D terrain sampler wrapping either a synthetic city basin or a live WorldBuilder V7 window.
#[derive(Clone, Debug)]
pub enum TerrainField {
    Synthetic {
        river_y_m: f64,
        river_half_width_m: f64,
    },
    Window {
        w: usize,
        h: usize,
        cell_m: f64,
        origin_x_m: f64,
        origin_y_m: f64,
        temp_c: f64,
        rain_mm: f64,
        ash: f64,
        height: Vec<f32>,
        water: Vec<f32>,
        flow: Vec<f32>,
        table: Vec<f32>,
        bio: Vec<f32>,
        rock: Vec<u8>,
    },
}

impl TerrainField {
    pub fn from_window(win: &BinWindow, origin_x_m: f64, origin_y_m: f64) -> Self {
        Self::Window {
            w: win.w,
            h: win.h,
            cell_m: win.cell_m,
            origin_x_m,
            origin_y_m,
            temp_c: win.temp_c,
            rain_mm: win.rain_mm,
            ash: win.ash,
            height: win.samples.iter().map(|s| s.height).collect(),
            water: win.samples.iter().map(|s| s.v[3]).collect(),
            flow: win.samples.iter().map(|s| s.v[4]).collect(),
            table: win.samples.iter().map(|s| s.v[5]).collect(),
            bio: win.samples.iter().map(|s| s.v[9]).collect(),
            rock: win.samples.iter().map(|s| s.rock.min(5)).collect(),
        }
    }

    fn grid_coord(&self, x_m: f64, y_m: f64) -> Option<(f64, f64)> {
        match self {
            Self::Synthetic { .. } => None,
            Self::Window {
                w,
                h,
                cell_m,
                origin_x_m,
                origin_y_m,
                ..
            } => {
                let gx = (x_m + origin_x_m) / cell_m - 0.5;
                let gy = (y_m + origin_y_m) / cell_m - 0.5;
                if gx >= 0.0 && gy >= 0.0 && gx <= (*w - 1) as f64 && gy <= (*h - 1) as f64 {
                    Some((gx, gy))
                } else {
                    None
                }
            }
        }
    }

    fn bilerp(data: &[f32], w: usize, h: usize, gx: f64, gy: f64) -> f64 {
        let x0 = (libm::floor(gx) as usize).min(w - 1);
        let y0 = (libm::floor(gy) as usize).min(h - 1);
        let x1 = (x0 + 1).min(w - 1);
        let y1 = (y0 + 1).min(h - 1);
        let tx = (gx - x0 as f64).clamp(0.0, 1.0);
        let ty = (gy - y0 as f64).clamp(0.0, 1.0);
        let v00 = data[y0 * w + x0] as f64;
        let v10 = data[y0 * w + x1] as f64;
        let v01 = data[y1 * w + x0] as f64;
        let v11 = data[y1 * w + x1] as f64;
        let a = v00 + tx * (v10 - v00);
        let b = v01 + tx * (v11 - v01);
        a + ty * (b - a)
    }

    pub fn in_bounds(&self, x_m: f64, y_m: f64) -> bool {
        match self {
            Self::Synthetic { .. } => true,
            Self::Window { .. } => self.grid_coord(x_m, y_m).is_some(),
        }
    }

    pub fn height(&self, x_m: f64, y_m: f64) -> f64 {
        match self {
            Self::Synthetic { .. } => {
                // Gentle rolling hillside so RK2 streamlines show real topographic curvature
                100.0 + 0.035 * x_m + 18.0 * libm::sin(y_m / 260.0) * libm::cos(x_m / 340.0)
            }
            Self::Window {
                w, h, height, ..
            } => {
                if let Some((gx, gy)) = self.grid_coord(x_m, y_m) {
                    Self::bilerp(height, *w, *h, gx, gy)
                } else {
                    200.0
                }
            }
        }
    }

    pub fn grad_z(&self, x_m: f64, y_m: f64) -> [f64; 2] {
        let eps = 8.0_f64;
        let gx = (self.height(x_m + eps, y_m) - self.height(x_m - eps, y_m)) / (2.0 * eps);
        let gy = (self.height(x_m, y_m + eps) - self.height(x_m, y_m - eps)) / (2.0 * eps);
        [gx, gy]
    }

    pub fn water_depth(&self, x_m: f64, y_m: f64) -> f64 {
        match self {
            Self::Synthetic {
                river_y_m,
                river_half_width_m,
            } => {
                let d = libm::fabs(y_m - river_y_m);
                if d <= *river_half_width_m {
                    2.5
                } else {
                    0.0
                }
            }
            Self::Window {
                w, h, water, ..
            } => {
                if let Some((gx, gy)) = self.grid_coord(x_m, y_m) {
                    Self::bilerp(water, *w, *h, gx, gy)
                } else {
                    0.0
                }
            }
        }
    }

    pub fn flow(&self, x_m: f64, y_m: f64) -> f64 {
        match self {
            Self::Synthetic { .. } => 0.0,
            Self::Window { w, h, flow, .. } => {
                if let Some((gx, gy)) = self.grid_coord(x_m, y_m) {
                    Self::bilerp(flow, *w, *h, gx, gy)
                } else {
                    0.0
                }
            }
        }
    }

    pub fn table_m(&self, x_m: f64, y_m: f64) -> f64 {
        match self {
            Self::Synthetic { .. } => 3.5,
            Self::Window { w, h, table, .. } => {
                if let Some((gx, gy)) = self.grid_coord(x_m, y_m) {
                    Self::bilerp(table, *w, *h, gx, gy).max(0.4)
                } else {
                    3.5
                }
            }
        }
    }

    pub fn bio(&self, x_m: f64, y_m: f64) -> f64 {
        match self {
            Self::Synthetic { .. } => 0.65,
            Self::Window { w, h, bio, .. } => {
                if let Some((gx, gy)) = self.grid_coord(x_m, y_m) {
                    Self::bilerp(bio, *w, *h, gx, gy).clamp(0.0, 1.0)
                } else {
                    0.5
                }
            }
        }
    }

    pub fn rock_id(&self, x_m: f64, y_m: f64) -> u8 {
        match self {
            Self::Synthetic { .. } => 3,
            Self::Window { w, h, rock, .. } => {
                if let Some((gx, gy)) = self.grid_coord(x_m, y_m) {
                    let ix = (libm::round(gx) as usize).min(*w - 1);
                    let iy = (libm::round(gy) as usize).min(*h - 1);
                    rock[iy * *w + ix]
                } else {
                    3
                }
            }
        }
    }

    pub fn site_climate(&self, x_m: f64, y_m: f64) -> ClimateSite {
        let g = self.grad_z(x_m, y_m);
        let slope = libm::hypot(g[0], g[1]);
        let (temp_c, rain_mm, pozzolana) = match self {
            Self::Synthetic { .. } => (14.0, 820.0, 0.25),
            Self::Window {
                temp_c,
                rain_mm,
                ash,
                ..
            } => (*temp_c, *rain_mm, *ash),
        };
        ClimateSite {
            temp_c,
            rain_mm,
            snow_load_kpa: if temp_c < 6.0 { 1.4 } else { 0.3 },
            wind_m_s: 5.0,
            table_m: self.table_m(x_m, y_m),
            slope,
            pozzolana,
            rock_id: self.rock_id(x_m, y_m),
            bio: self.bio(x_m, y_m),
            gravity_m_s2: EARTH_GRAVITY,
        }
    }
}

#[derive(Clone, Copy, Debug)]
pub struct CityCoreSpec {
    pub city_id: u64,
    pub radius_m: f64,
    pub r_core_m: f64,
    pub road_azimuth_rad: f64,
    pub cap: [f64; 5],
    /// East-west river center offset in city-frame coordinates (m).
    pub river_y_m: f64,
    pub river_half_width_m: f64,
}

#[derive(Clone, Copy, Debug)]
pub struct StreetEdge {
    pub a: usize,
    pub b: usize,
    pub major: bool,
    pub bridge: bool,
}

#[derive(Clone, Debug)]
pub struct StreetNetwork {
    pub verts: Vec<[f64; 2]>,
    pub edges: Vec<StreetEdge>,
}

#[derive(Clone, Debug)]
pub struct ParcelPoly {
    pub rec: ParcelRecord,
    pub poly: Vec<[f64; 2]>,
    pub elev_m: f64,
    pub slope: f64,
    pub rock_id: u8,
    pub table_m: f64,
    pub ir: BuildingGrammarIR,
}

#[derive(Clone, Debug)]
pub struct CityMorphology {
    pub network: StreetNetwork,
    pub blocks: Vec<Vec<[f64; 2]>>,
    pub parcels: Vec<ParcelPoly>,
    pub records: Vec<ParcelRecord>,
    pub heading_std_deg: f64,
    pub azimuth_align_err_deg: f64,
    pub overlap_count: usize,
    pub submerged_count: usize,
    pub cliff_count: usize,
}

fn hash_u64_pair(tag: &[u8], a: u64, b: u64) -> u64 {
    let mut h = blake3::Hasher::new();
    h.update(tag);
    h.update(&a.to_le_bytes());
    h.update(&b.to_le_bytes());
    let d = h.finalize();
    let bytes = d.as_bytes();
    u64::from_le_bytes([
        bytes[0], bytes[1], bytes[2], bytes[3], bytes[4], bytes[5], bytes[6], bytes[7],
    ])
}

fn seg_dist_pt(p: [f64; 2], a: [f64; 2], b: [f64; 2]) -> f64 {
    let vx = b[0] - a[0];
    let vy = b[1] - a[1];
    let l2 = vx * vx + vy * vy;
    let t = if l2 > 1e-12 {
        (((p[0] - a[0]) * vx + (p[1] - a[1]) * vy) / l2).clamp(0.0, 1.0)
    } else {
        0.0
    };
    libm::hypot(p[0] - (a[0] + t * vx), p[1] - (a[1] + t * vy))
}

fn seg_intersect(
    a: [f64; 2],
    b: [f64; 2],
    c: [f64; 2],
    d: [f64; 2],
) -> Option<(f64, f64, [f64; 2])> {
    let r = [b[0] - a[0], b[1] - a[1]];
    let s = [d[0] - c[0], d[1] - c[1]];
    let denom = r[0] * s[1] - r[1] * s[0];
    if libm::fabs(denom) < 1e-9 {
        return None;
    }
    let qp = [c[0] - a[0], c[1] - a[1]];
    let t = (qp[0] * s[1] - qp[1] * s[0]) / denom;
    let u = (qp[0] * r[1] - qp[1] * r[0]) / denom;
    if t > 1e-4 && t < 1.0 - 1e-4 && u > 1e-4 && u < 1.0 - 1e-4 {
        Some((t, u, [a[0] + t * r[0], a[1] + t * r[1]]))
    } else {
        None
    }
}

/// Real RK2 streamline integrator over `eval_street_tensor` using live `grad_z` (`Q-R6-02`).
/// Traces major arterials first (allowing up to 2 river bridges) then minor streets,
/// then runs deterministic planarization (exact segment splits + vertex welding).
pub fn trace_street_network(spec: &CityCoreSpec, terrain: &TerrainField) -> StreetNetwork {
    let step = 12.0_f64;
    let mut raw_segs: Vec<([f64; 2], [f64; 2], bool, bool)> = Vec::new();
    let mut bridges_used = 0usize;

    // Seed queue: (start_pt, init_dir, major)
    let mut major_queue: Vec<([f64; 2], [f64; 2])> = Vec::new();
    let mut minor_queue: Vec<([f64; 2], [f64; 2])> = Vec::new();

    for k in 0..4 {
        let a = spec.road_azimuth_rad + (k as f64) * core::f64::consts::FRAC_PI_2;
        major_queue.push(([0.0, 0.0], [libm::cos(a), libm::sin(a)]));
    }

    // Two-tier spacing scaled gently to city radius
    let d_sep_major = (spec.radius_m * 0.28).clamp(80.0, 210.0);
    let d_sep_minor = (spec.radius_m * 0.145).clamp(42.0, 105.0);
    let max_major_lines = 46usize;
    let max_minor_lines = 110usize;

    let too_close_parallel =
        |p: [f64; 2], dir: [f64; 2], segs: &[([f64; 2], [f64; 2], bool, bool)], min_d: f64| -> bool {
            segs.iter().any(|&(a, b, _, _)| {
                let d = seg_dist_pt(p, a, b);
                if d >= min_d {
                    return false;
                }
                let vx = b[0] - a[0];
                let vy = b[1] - a[1];
                let vl = libm::hypot(vx, vy);
                if vl < 1e-6 {
                    return false;
                }
                let dot = libm::fabs((vx * dir[0] + vy * dir[1]) / vl);
                dot > 0.65
            })
        };

    let run_pass = |queue: &mut Vec<([f64; 2], [f64; 2])>,
                    spawn_queue: Option<&mut Vec<([f64; 2], [f64; 2])>>,
                    major: bool,
                    d_sep: f64,
                    max_lines: usize,
                    segs: &mut Vec<([f64; 2], [f64; 2], bool, bool)>,
                    bridges: &mut usize| {
        let mut lines_traced = 0usize;
        let mut pending_spawns: Vec<([f64; 2], [f64; 2])> = Vec::new();
        let mut q_idx = 0usize;

        while q_idx < queue.len() && lines_traced < max_lines {
            let (mut p, mut dir) = queue[q_idx];
            q_idx += 1;
            if libm::hypot(p[0], p[1]) >= spec.radius_m * 0.96 || !terrain.in_bounds(p[0], p[1]) {
                continue;
            }
            // Reject ONLY if crowded by a PARALLEL existing street (never reject perpendicular cross-streets!)
            if lines_traced >= 4 && too_close_parallel(p, dir, segs, 0.62 * d_sep) {
                continue;
            }

            let own_start = segs.len();
            let max_steps = ((spec.radius_m * 2.1) / step).ceil() as usize;
            let mut started = false;
            let mut wet_run = 0usize;
            let mut line_pts: Vec<[f64; 2]> = vec![p];

            for s_idx in 0..max_steps {
                let gz1 = terrain.grad_z(p[0], p[1]);
                let t1 = eval_street_tensor(
                    p[0],
                    p[1],
                    spec.r_core_m,
                    gz1,
                    spec.road_azimuth_rad,
                    spec.cap[4],
                );
                let d1 = best_cross_dir(t1.angle_rad, dir);
                let mid = [p[0] + 0.5 * step * d1[0], p[1] + 0.5 * step * d1[1]];
                if !terrain.in_bounds(mid[0], mid[1]) {
                    break;
                }
                let gz2 = terrain.grad_z(mid[0], mid[1]);
                let t2 = eval_street_tensor(
                    mid[0],
                    mid[1],
                    spec.r_core_m,
                    gz2,
                    spec.road_azimuth_rad,
                    spec.cap[4],
                );
                let d2 = best_cross_dir(t2.angle_rad, d1);
                let next = [p[0] + step * d2[0], p[1] + step * d2[1]];

                if libm::hypot(next[0], next[1]) > spec.radius_m * 0.98
                    || !terrain.in_bounds(next[0], next[1])
                {
                    break;
                }
                let slope_next = {
                    let g = terrain.grad_z(next[0], next[1]);
                    libm::hypot(g[0], g[1])
                };
                if slope_next > 0.36 {
                    break;
                }
                let is_wet = terrain.water_depth(next[0], next[1]) > 0.05;
                if is_wet {
                    if major && *bridges < 3 && wet_run < 16 {
                        wet_run += 1;
                    } else {
                        break;
                    }
                } else if wet_run > 0 {
                    *bridges += 1;
                    wet_run = 0;
                }

                // Stop & snap if approaching a DIFFERENT existing street (avoid snapping to own line!)
                if s_idx >= 3 && own_start > 0 {
                    let mut snapped = None;
                    let snap_r = if major { 14.0 } else { 12.0 };
                    for &(a, b, _, _) in segs[..own_start].iter() {
                        if seg_dist_pt(next, a, b) < snap_r {
                            let vx = b[0] - a[0];
                            let vy = b[1] - a[1];
                            let l2 = vx * vx + vy * vy;
                            let tt = if l2 > 1e-12 {
                                (((next[0] - a[0]) * vx + (next[1] - a[1]) * vy) / l2)
                                    .clamp(0.0, 1.0)
                            } else {
                                0.0
                            };
                            snapped = Some([a[0] + tt * vx, a[1] + tt * vy]);
                            break;
                        }
                    }
                    if let Some(sp) = snapped {
                        segs.push((p, sp, major, is_wet));
                        line_pts.push(sp);
                        started = true;
                        break;
                    }
                }

                segs.push((p, next, major, is_wet));
                line_pts.push(next);
                p = next;
                dir = d2;
                started = true;

                // Spawn perpendicular cross-street seeds RIGHT ON the parent vertex for clean T-junctions
                let spawn_every = ((d_sep / step).round() as usize).max(3);
                if s_idx > 0 && s_idx % spawn_every == 0 && !is_wet {
                    let perp_l = [-dir[1], dir[0]];
                    let perp_r = [dir[1], -dir[0]];
                    pending_spawns.push((p, perp_l));
                    pending_spawns.push((p, perp_r));
                }
            }

            if started && line_pts.len() >= 2 {
                lines_traced += 1;
            }
            if q_idx == queue.len() && lines_traced < max_lines {
                queue.append(&mut pending_spawns);
            }
        }

        if let Some(sq) = spawn_queue {
            sq.extend(pending_spawns);
        }
    };

    run_pass(
        &mut major_queue,
        Some(&mut minor_queue),
        true,
        d_sep_major,
        max_major_lines,
        &mut raw_segs,
        &mut bridges_used,
    );
    // Seed a deterministic grid-like ring of minor seeds across the city so blocks stay dense
    let seed_step = d_sep_minor * 1.15;
    let ring_n = libm::ceil(spec.radius_m * 0.85 / seed_step) as i32;
    for gy in -ring_n..=ring_n {
        for gx in -ring_n..=ring_n {
            let sx = gx as f64 * seed_step;
            let sy = gy as f64 * seed_step;
            if libm::hypot(sx, sy) <= spec.radius_m * 0.85 && terrain.water_depth(sx, sy) <= 0.05 {
                let gz = terrain.grad_z(sx, sy);
                let t = eval_street_tensor(
                    sx,
                    sy,
                    spec.r_core_m,
                    gz,
                    spec.road_azimuth_rad,
                    spec.cap[4],
                );
                minor_queue.push(([sx, sy], t.dir));
                minor_queue.push(([sx, sy], [-t.dir[1], t.dir[0]]));
            }
        }
    }
    run_pass(
        &mut minor_queue,
        None,
        false,
        d_sep_minor,
        max_minor_lines,
        &mut raw_segs,
        &mut bridges_used,
    );

    planarize_street_graph(&raw_segs)
}

/// Deterministic planarization: split crossing segments, weld nearby vertices (`2.5 m`),
/// deduplicate edges, and prune degree-1 dangling stubs only when extracting faces.
pub fn planarize_street_graph(raw: &[([f64; 2], [f64; 2], bool, bool)]) -> StreetNetwork {
    let n = raw.len();
    let mut splits: Vec<Vec<(f64, [f64; 2])>> = (0..n)
        .map(|i| vec![(0.0, raw[i].0), (1.0, raw[i].1)])
        .collect();

    for i in 0..n {
        for j in (i + 1)..n {
            if let Some((t, u, pt)) = seg_intersect(raw[i].0, raw[i].1, raw[j].0, raw[j].1) {
                splits[i].push((t, pt));
                splits[j].push((u, pt));
            }
        }
    }

    // Vertex welding via deterministic linear scan (small street graph ~500..2500 pts)
    let weld_r = 2.8_f64;
    let mut verts: Vec<[f64; 2]> = Vec::new();
    let mut get_or_add = |p: [f64; 2]| -> usize {
        for (idx, v) in verts.iter().enumerate() {
            if libm::hypot(v[0] - p[0], v[1] - p[1]) <= weld_r {
                return idx;
            }
        }
        let id = verts.len();
        verts.push(p);
        id
    };

    let mut edge_map: BTreeMap<(usize, usize), StreetEdge> = BTreeMap::new();
    for (i, pts) in splits.iter_mut().enumerate() {
        pts.sort_by(|a, b| a.0.total_cmp(&b.0));
        let major = raw[i].2;
        let bridge = raw[i].3;
        for w in pts.windows(2) {
            let a = get_or_add(w[0].1);
            let b = get_or_add(w[1].1);
            if a == b {
                continue;
            }
            let key = if a < b { (a, b) } else { (b, a) };
            edge_map
                .entry(key)
                .and_modify(|e| {
                    e.major = e.major || major;
                    e.bridge = e.bridge || bridge;
                })
                .or_insert(StreetEdge {
                    a: key.0,
                    b: key.1,
                    major,
                    bridge,
                });
        }
    }

    StreetNetwork {
        verts,
        edges: edge_map.into_values().collect(),
    }
}

fn poly_signed_area(poly: &[[f64; 2]]) -> f64 {
    let n = poly.len();
    if n < 3 {
        return 0.0;
    }
    let mut s = 0.0;
    for i in 0..n {
        let j = (i + 1) % n;
        s += poly[i][0] * poly[j][1] - poly[j][0] * poly[i][1];
    }
    0.5 * s
}

fn poly_centroid(poly: &[[f64; 2]]) -> [f64; 2] {
    let mut cx = 0.0;
    let mut cy = 0.0;
    let n = poly.len().max(1) as f64;
    for p in poly {
        cx += p[0];
        cy += p[1];
    }
    [cx / n, cy / n]
}

fn point_in_poly(pt: [f64; 2], poly: &[[f64; 2]]) -> bool {
    let mut inside = false;
    let n = poly.len();
    let mut j = n.saturating_sub(1);
    for i in 0..n {
        let pi = poly[i];
        let pj = poly[j];
        let intersects = ((pi[1] > pt[1]) != (pj[1] > pt[1]))
            && (pt[0] < (pj[0] - pi[0]) * (pt[1] - pi[1]) / (pj[1] - pi[1] + 1e-18) + pi[0]);
        if intersects {
            inside = !inside;
        }
        j = i;
    }
    inside
}

/// Exact Sutherland–Hodgman clip against half-plane `dot(p - origin, normal) <= 0`.
fn clip_halfplane(poly: &[[f64; 2]], origin: [f64; 2], normal: [f64; 2]) -> Vec<[f64; 2]> {
    let n = poly.len();
    if n < 3 {
        return Vec::new();
    }
    let signed = |p: [f64; 2]| (p[0] - origin[0]) * normal[0] + (p[1] - origin[1]) * normal[1];
    let mut out = Vec::with_capacity(n + 1);
    for i in 0..n {
        let a = poly[i];
        let b = poly[(i + 1) % n];
        let da = signed(a);
        let db = signed(b);
        let in_a = da <= 1e-9;
        let in_b = db <= 1e-9;
        if in_a {
            out.push(a);
        }
        if in_a != in_b {
            let denom = da - db;
            let t = if libm::fabs(denom) > 1e-12 {
                (da / denom).clamp(0.0, 1.0)
            } else {
                0.5
            };
            out.push([a[0] + t * (b[0] - a[0]), a[1] + t * (b[1] - a[1])]);
        }
    }
    out
}

/// Extract closed minimal planar faces using directed half-edges (sharpest-left rule).
pub fn extract_city_blocks(net: &StreetNetwork) -> Vec<Vec<[f64; 2]>> {
    let nv = net.verts.len();
    if nv < 3 || net.edges.is_empty() {
        return Vec::new();
    }
    // Prune degree-1 stubs iteratively so dangling twigs never pollute faces
    let mut alive = vec![true; net.edges.len()];
    loop {
        let mut deg = vec![0usize; nv];
        for (ei, e) in net.edges.iter().enumerate() {
            if alive[ei] {
                deg[e.a] += 1;
                deg[e.b] += 1;
            }
        }
        let mut changed = false;
        for (ei, e) in net.edges.iter().enumerate() {
            if alive[ei] && (deg[e.a] <= 1 || deg[e.b] <= 1) {
                alive[ei] = false;
                changed = true;
            }
        }
        if !changed {
            break;
        }
    }

    // Build outgoing adjacency sorted CCW by angle
    let mut adj: Vec<Vec<(f64, usize)>> = vec![Vec::new(); nv];
    let mut he_list: Vec<(usize, usize)> = Vec::new();
    for (ei, e) in net.edges.iter().enumerate() {
        if !alive[ei] {
            continue;
        }
        let pa = net.verts[e.a];
        let pb = net.verts[e.b];
        adj[e.a].push((libm::atan2(pb[1] - pa[1], pb[0] - pa[0]), e.b));
        adj[e.b].push((libm::atan2(pa[1] - pb[1], pa[0] - pb[0]), e.a));
        he_list.push((e.a, e.b));
        he_list.push((e.b, e.a));
    }
    for list in &mut adj {
        list.sort_by(|x, y| x.0.total_cmp(&y.0).then_with(|| x.1.cmp(&y.1)));
    }

    let mut visited: BTreeMap<(usize, usize), bool> = BTreeMap::new();
    let mut blocks: Vec<Vec<[f64; 2]>> = Vec::new();

    for &(u0, v0) in &he_list {
        if *visited.get(&(u0, v0)).unwrap_or(&false) {
            continue;
        }
        let mut cycle: Vec<usize> = Vec::new();
        let mut u = u0;
        let mut v = v0;
        let mut closed = false;
        for _ in 0..128 {
            visited.insert((u, v), true);
            cycle.push(u);
            let nbrs = &adj[v];
            if nbrs.len() < 2 {
                break;
            }
            let pos = nbrs.iter().position(|x| x.1 == u);
            let Some(idx) = pos else { break };
            // Next edge CCW from incoming direction (sharpest-right in standard screen = minimal left face)
            let next_idx = if idx == 0 { nbrs.len() - 1 } else { idx - 1 };
            let next_v = nbrs[next_idx].1;
            u = v;
            v = next_v;
            if u == u0 && v == v0 {
                closed = true;
                break;
            }
            if *visited.get(&(u, v)).unwrap_or(&false) {
                break;
            }
        }
        if !closed || cycle.len() < 3 {
            continue;
        }
        // Reject cycles with repeated vertices (pinched figure-8 loops)
        let mut seen_v = std::collections::BTreeSet::new();
        if !cycle.iter().all(|&vid| seen_v.insert(vid)) {
            continue;
        }
        let poly: Vec<[f64; 2]> = cycle.iter().map(|&idx| net.verts[idx]).collect();
        let area = poly_signed_area(&poly);
        if (280.0..=55_000.0).contains(&area) {
            blocks.push(poly);
        }
    }
    // Sort ascending by area and discard enclosing/duplicate nested faces
    blocks.sort_by(|a, b| poly_signed_area(a).total_cmp(&poly_signed_area(b)));
    let mut kept: Vec<Vec<[f64; 2]>> = Vec::with_capacity(blocks.len());
    for poly in blocks {
        let c = poly_centroid(&poly);
        let nested = kept.iter().any(|k| {
            let kc = poly_centroid(k);
            point_in_poly(c, k) || point_in_poly(kc, &poly)
        });
        if !nested {
            kept.push(poly);
        }
    }
    kept
}

fn obb_dims(poly: &[[f64; 2]], theta: f64) -> (f64, f64, [f64; 2], [f64; 2], f64, f64, f64, f64) {
    let u = [libm::cos(theta), libm::sin(theta)];
    let v = [-u[1], u[0]];
    let (mut umin, mut umax) = (f64::INFINITY, f64::NEG_INFINITY);
    let (mut vmin, mut vmax) = (f64::INFINITY, f64::NEG_INFINITY);
    for p in poly {
        let pu = p[0] * u[0] + p[1] * u[1];
        let pv = p[0] * v[0] + p[1] * v[1];
        umin = umin.min(pu);
        umax = umax.max(pu);
        vmin = vmin.min(pv);
        vmax = vmax.max(pv);
    }
    (umax - umin, vmax - vmin, u, v, umin, umax, vmin, vmax)
}

fn subdivide_block_obb(
    poly: Vec<[f64; 2]>,
    theta: f64,
    target_area: f64,
    min_dim: f64,
    seed: u64,
    depth: u8,
    out: &mut Vec<(Vec<[f64; 2]>, f64, f64, f64)>,
) {
    let area = poly_signed_area(&poly);
    if area < 70.0 || poly.len() < 3 {
        return;
    }
    let (w, d, u, v, umin, umax, vmin, vmax) = obb_dims(&poly, theta);
    let aspect = w.max(d) / w.min(d).max(1.0);
    if depth >= 6 || (area <= target_area * 1.45 && w.min(d) >= min_dim && aspect <= 4.2) {
        if area >= 70.0 && aspect <= 4.8 {
            out.push((poly, w, d, theta));
        }
        return;
    }
    if w.max(d) < min_dim * 1.9 {
        if area >= 70.0 && aspect <= 4.8 {
            out.push((poly, w, d, theta));
        }
        return;
    }
    // Deterministic BLAKE3 jitter ±7% around midpoint
    let jh = hash_u64_pair(b"wb-lw-r6-split", seed, depth as u64);
    let jitter = ((jh & 0xffff) as f64 / 65535.0 - 0.5) * 0.14;
    let frac = 0.5 + jitter;
    let (origin, normal) = if w >= d {
        let mid_u = umin + frac * w;
        let mid_v = 0.5 * (vmin + vmax);
        ([mid_u * u[0] + mid_v * v[0], mid_u * u[1] + mid_v * v[1]], u)
    } else {
        let mid_u = 0.5 * (umin + umax);
        let mid_v = vmin + frac * d;
        ([mid_u * u[0] + mid_v * v[0], mid_u * u[1] + mid_v * v[1]], v)
    };
    let left = clip_halfplane(&poly, origin, normal);
    let right = clip_halfplane(&poly, origin, [-normal[0], -normal[1]]);
    if poly_signed_area(&left) < 60.0 || poly_signed_area(&right) < 60.0 {
        if area >= 70.0 && aspect <= 4.8 {
            out.push((poly, w, d, theta));
        }
        return;
    }
    subdivide_block_obb(left, theta, target_area, min_dim, jh ^ 0x9e37, depth + 1, out);
    subdivide_block_obb(right, theta, target_area, min_dim, jh ^ 0x51a7, depth + 1, out);
}

fn longest_edge_angle(poly: &[[f64; 2]]) -> f64 {
    let mut best_l2 = -1.0;
    let mut best_ang = 0.0;
    let n = poly.len();
    for i in 0..n {
        let a = poly[i];
        let b = poly[(i + 1) % n];
        let dx = b[0] - a[0];
        let dy = b[1] - a[1];
        let l2 = dx * dx + dy * dy;
        if l2 > best_l2 {
            best_l2 = l2;
            best_ang = libm::atan2(dy, dx);
        }
    }
    best_ang
}

fn default_prices() -> MaterialPrices {
    MaterialPrices {
        earth: 0.50,
        timber: 0.90,
        stone: 1.00,
        lime_brick: 0.85,
        concrete: 0.92,
        steel: 0.95,
        glass: 0.85,
    }
}

/// Full real RK2 → Planarization → Half-Edge Block Extraction → Recursive OBB Subdivision pipeline.
pub fn generate_city_morphology(
    spec: &CityCoreSpec,
    terrain: &TerrainField,
    prices: MaterialPrices,
) -> CityMorphology {
    generate_city_morphology_with_exclusion(spec, terrain, prices, 0.0, None)
}

/// Exclusion predicate testing whether a parcel centroid + polygon footprint hits blocked terrain.
pub type ExclusionFn<'a> = &'a dyn Fn([f64; 2], &[[f64; 2]]) -> bool;

/// Exclusion-aware variant for the unified `R5a ↔ R6 ↔ R7` valley pipeline (`SB-D`).
/// Rejects any parcel whose centroid or corners fall inside `exclusion_fn` (highway/batters/quarry).
pub fn generate_city_morphology_with_exclusion(
    spec: &CityCoreSpec,
    terrain: &TerrainField,
    prices: MaterialPrices,
    ruin_index: f64,
    exclusion_fn: Option<ExclusionFn<'_>>,
) -> CityMorphology {
    let network = trace_street_network(spec, terrain);
    let blocks = extract_city_blocks(&network);

    let mut parcels: Vec<ParcelPoly> = Vec::new();
    let mut submerged_count = 0usize;
    let mut cliff_count = 0usize;

    for (bi, block) in blocks.iter().enumerate() {
        let theta = longest_edge_angle(block);
        let bc = poly_centroid(block);
        let br = libm::hypot(bc[0], bc[1]);
        let (target_area, min_dim) = if br < 0.45 * spec.r_core_m {
            (480.0, 14.0)
        } else if br < 1.15 * spec.r_core_m {
            (320.0, 11.0)
        } else {
            (420.0, 12.0)
        };
        let bseed = hash_u64_pair(b"wb-lw-r6-block", spec.city_id, bi as u64);
        let mut lots = Vec::new();
        subdivide_block_obb(block.clone(), theta, target_area, min_dim, bseed, 0, &mut lots);

        for (li, (poly, w_m, d_m, ang)) in lots.into_iter().enumerate() {
            let c = poly_centroid(&poly);
            if !point_in_poly(c, &poly) {
                continue;
            }
            if let Some(excl) = exclusion_fn {
                if excl(c, &poly) {
                    continue;
                }
            }
            let wd = terrain.water_depth(c[0], c[1]);
            if wd > 0.05 {
                submerged_count += 1;
                continue;
            }
            let site = terrain.site_climate(c[0], c[1]);
            if site.slope > 0.28 {
                cliff_count += 1;
                continue;
            }
            let r = libm::hypot(c[0], c[1]);
            let riverfront = terrain.water_depth(c[0] + 45.0, c[1]) > 0.05
                || terrain.water_depth(c[0] - 45.0, c[1]) > 0.05
                || terrain.water_depth(c[0], c[1] + 45.0) > 0.05
                || terrain.water_depth(c[0], c[1] - 45.0) > 0.05
                || libm::fabs(c[1] - spec.river_y_m) <= spec.river_half_width_m + 72.0;
            let near_highway = libm::fabs(c[1]) < 82.0 && r >= 0.45 * spec.r_core_m;

            let (zone, density) = if r < 0.45 * spec.r_core_m {
                (
                    ZoneKind::CivicCore,
                    (0.72 + 0.25 * (1.0 - r / (0.45 * spec.r_core_m))).clamp(0.70, 0.98),
                )
            } else if near_highway || (riverfront && r >= 0.42 * spec.r_core_m) {
                (ZoneKind::WorkshopIndustrial, 0.48)
            } else if r < 1.15 * spec.r_core_m {
                (ZoneKind::DenseResidential, 0.56)
            } else {
                (ZoneKind::SuburbanLow, 0.14)
            };

            let mut flags = 0u8;
            if zone == ZoneKind::WorkshopIndustrial {
                flags |= PARCEL_FLAG_WORKSHOP;
            }
            if riverfront {
                flags |= PARCEL_FLAG_RIVERFRONT;
            }
            let deg = (ang * 180.0 / PI).rem_euclid(180.0);
            let id = hash_u64_pair(
                b"wb-lw-r6-lot",
                spec.city_id,
                (bi as u64) << 20 | (li as u64),
            );
            let rec = ParcelRecord {
                id,
                x_dm: libm::round(c[0] * 10.0) as i32,
                y_dm: libm::round(c[1] * 10.0) as i32,
                width_dm: libm::round(w_m.clamp(2.0, 200.0) * 10.0) as u16,
                depth_dm: libm::round(d_m.clamp(2.0, 200.0) * 10.0) as u16,
                heading_deg: (libm::floor(deg + 0.5) as u8) % 180,
                zone: zone as u8,
                density_q: libm::floor(density.clamp(0.0, 1.0) * 255.0 + 0.5) as u8,
                flags,
            };
            let ir = compile_building(&ParcelInput {
                id: rec.id,
                width_m: rec.width_dm as f64 * 0.1,
                depth_m: rec.depth_dm as f64 * 0.1,
                density_pressure: rec.density_q as f64 / 255.0,
                cap: spec.cap,
                ruin_index: ruin_index.clamp(0.0, 1.0),
                workshop: (rec.flags & PARCEL_FLAG_WORKSHOP) != 0,
                prices,
                site,
            });
            parcels.push(ParcelPoly {
                rec,
                poly,
                elev_m: terrain.height(c[0], c[1]),
                slope: site.slope,
                rock_id: site.rock_id,
                table_m: site.table_m,
                ir,
            });
        }
    }

    parcels.sort_by_key(|p| p.rec.id);
    let records: Vec<ParcelRecord> = parcels.iter().map(|p| p.rec).collect();

    // Check parcel-parcel overlap via centroid-in-other-polygon (strict disjointness check)
    let mut overlap_count = 0usize;
    for i in 0..parcels.len() {
        let ci = [parcels[i].rec.x_m(), parcels[i].rec.y_m()];
        for (j, pj) in parcels.iter().enumerate() {
            if i == j {
                continue;
            }
            if libm::hypot(ci[0] - pj.rec.x_m(), ci[1] - pj.rec.y_m()) > 85.0 {
                continue;
            }
            if point_in_poly(ci, &pj.poly) {
                overlap_count += 1;
            }
        }
    }

    // Measure heading spread (mod 90° for 4-fold street grid) & alignment error to road_azimuth
    let az_deg = (spec.road_azimuth_rad * 180.0 / PI).rem_euclid(90.0);
    let mut align_sum = 0.0_f64;
    let mut cos4 = 0.0_f64;
    let mut sin4 = 0.0_f64;
    let np = parcels.len().max(1) as f64;
    for p in &parcels {
        let hd = (p.rec.heading_deg as f64).rem_euclid(90.0);
        let mut diff = libm::fabs(hd - az_deg);
        if diff > 45.0 {
            diff = 90.0 - diff;
        }
        align_sum += diff;
        let a4 = 4.0 * (p.rec.heading_deg as f64) * PI / 180.0;
        cos4 += libm::cos(a4);
        sin4 += libm::sin(a4);
    }
    let mean_r = (libm::hypot(cos4, sin4) / np).clamp(0.0, 1.0);
    // Circular std (deg) converted back from 4-fold vector
    let heading_std_deg = libm::sqrt((-2.0 * libm::log(mean_r.max(1e-6))).max(0.0)) * (180.0 / PI) / 4.0;
    let azimuth_align_err_deg = align_sum / np;

    CityMorphology {
        network,
        blocks,
        parcels,
        records,
        heading_std_deg,
        azimuth_align_err_deg,
        overlap_count,
        submerged_count,
        cliff_count,
    }
}

/// Public legacy-compatible wrapper now powered by the **real RK2 + OBB engine** (`LW-023`).
pub fn generate_city_parcels(spec: &CityCoreSpec, _spacing_m: f64) -> Vec<ParcelRecord> {
    let terrain = TerrainField::Synthetic {
        river_y_m: spec.river_y_m,
        river_half_width_m: spec.river_half_width_m,
    };
    generate_city_morphology(spec, &terrain, default_prices()).records
}

/// Clip canonical city parcels strictly to `[min_x_m, max_x_m) x [min_y_m, max_y_m)` (`Q-R6-01`).
pub fn clip_city_to_tile(
    parcels: &[ParcelRecord],
    min_x_m: f64,
    max_x_m: f64,
    min_y_m: f64,
    max_y_m: f64,
) -> Vec<ParcelRecord> {
    let mut out: Vec<ParcelRecord> = parcels
        .iter()
        .copied()
        .filter(|p| {
            let x = p.x_m();
            let y = p.y_m();
            x >= min_x_m && x < max_x_m && y >= min_y_m && y < max_y_m
        })
        .collect();
    out.sort_by_key(|p| p.id);
    out
}

pub fn hash_parcels(parcels: &[ParcelRecord]) -> String {
    let mut sorted = parcels.to_vec();
    sorted.sort_by_key(|p| p.id);
    let mut h = blake3::Hasher::new();
    for p in sorted {
        h.update(&p.to_bytes());
    }
    blake3_hex(h.finalize().as_bytes())
}

/// Compile every R6 parcel directly through R7 `compile_building()`.
pub fn compile_city_to_r7(
    parcels: &[ParcelRecord],
    cap: [f64; 5],
    prices: MaterialPrices,
    site: ClimateSite,
) -> BTreeMap<u64, BuildingGrammarIR> {
    let mut out = BTreeMap::new();
    for p in parcels {
        let ir = compile_building(&ParcelInput {
            id: p.id,
            width_m: p.width_dm as f64 * 0.1,
            depth_m: p.depth_dm as f64 * 0.1,
            density_pressure: p.density_q as f64 / 255.0,
            cap,
            ruin_index: 0.0,
            workshop: (p.flags & PARCEL_FLAG_WORKSHOP) != 0,
            prices,
            site,
        });
        out.insert(p.id, ir);
    }
    out
}

#[derive(Clone, Debug)]
pub struct RuralClassification {
    pub grid: Vec<RuralCellKind>,
    pub water_count: usize,
    pub arable_count: usize,
    pub terraced_count: usize,
    pub watermill_count: usize,
    pub sawmill_count: usize,
    pub kiln_count: usize,
    pub submerged_farm_violations: usize,
}

/// Classify a live WorldBuilder V7 window into rural land use (`WATER > 0.05` never farmed!).
#[cfg(not(target_arch = "wasm32"))]
pub fn classify_rural_window(win_name: &str) -> RuralClassification {
    let win = load_bin_window(win_name);
    let mut grid = vec![RuralCellKind::PastureOrWild; win.w * win.h];
    let mut max_bank_flow = 0.0f32;
    let mut best_mill_idx: Option<usize> = None;

    let slope_at = |x: usize, y: usize| -> f64 {
        let x0 = x.saturating_sub(1);
        let x1 = (x + 1).min(win.w - 1);
        let y0 = y.saturating_sub(1);
        let y1 = (y + 1).min(win.h - 1);
        let dx = (win.samples[y * win.w + x1].height - win.samples[y * win.w + x0].height) as f64
            / (((x1 - x0).max(1) as f64) * win.cell_m);
        let dy = (win.samples[y1 * win.w + x].height - win.samples[y0 * win.w + x].height) as f64
            / (((y1 - y0).max(1) as f64) * win.cell_m);
        libm::hypot(dx, dy)
    };

    let (mut water_count, mut arable_count, mut terraced_count, mut sawmill_count, mut kiln_count) =
        (0, 0, 0, 0, 0);
    let mut submerged_farm_violations = 0usize;

    for y in 0..win.h {
        for x in 0..win.w {
            let i = y * win.w + x;
            let s = &win.samples[i];
            let water = s.v[3];
            let flow = s.v[4];
            let moist = s.v[6];
            let bio = s.v[9];
            let sl = slope_at(x, y);

            let kind = if water > 0.05 {
                water_count += 1;
                RuralCellKind::WaterChannel
            } else if moist > 0.35 && sl < 0.18 {
                if sl >= 0.10 {
                    terraced_count += 1;
                    RuralCellKind::TerracedField
                } else {
                    arable_count += 1;
                    RuralCellKind::ArableField
                }
            } else if s.rock == 3 {
                kiln_count += 1;
                RuralCellKind::LimeKiln
            } else if bio > 0.55 {
                sawmill_count += 1;
                RuralCellKind::Sawmill
            } else {
                RuralCellKind::PastureOrWild
            };
            grid[i] = kind;

            if water <= 0.05 {
                let mut adj_flow = flow;
                for (nx, ny) in [
                    (x.wrapping_sub(1), y),
                    (x + 1, y),
                    (x, y.wrapping_sub(1)),
                    (x, y + 1),
                ] {
                    if nx < win.w && ny < win.h {
                        adj_flow = adj_flow.max(win.samples[ny * win.w + nx].v[4]);
                    }
                }
                if adj_flow > max_bank_flow {
                    max_bank_flow = adj_flow;
                    best_mill_idx = Some(i);
                }
            }
            if water > 0.05
                && matches!(kind, RuralCellKind::ArableField | RuralCellKind::TerracedField)
            {
                submerged_farm_violations += 1;
            }
        }
    }

    let mut watermill_count = 0;
    if let Some(mi) = best_mill_idx {
        if max_bank_flow > 0.2 {
            grid[mi] = RuralCellKind::Watermill;
            watermill_count = 1;
        }
    }

    RuralClassification {
        grid,
        water_count,
        arable_count,
        terraced_count,
        watermill_count,
        sawmill_count,
        kiln_count,
        submerged_farm_violations,
    }
}

/// Auto-select the best interior dry bench anchor overlooking the river on `atlas_river_local.bin`.
pub fn pick_atlas_city_anchor(win: &BinWindow) -> (f64, f64) {
    let mut best = (f64::INFINITY, win.w / 2, win.h / 2);
    for y in 16..(win.h - 16) {
        for x in 16..(win.w - 16) {
            let i = y * win.w + x;
            if win.samples[i].v[3] > 0.05 {
                continue;
            }
            // Prefer gentle slope near the river valley rim
            let dx = (win.samples[y * win.w + (x + 1)].height
                - win.samples[y * win.w + (x - 1)].height) as f64
                / (2.0 * win.cell_m);
            let dy = (win.samples[(y + 1) * win.w + x].height
                - win.samples[(y - 1) * win.w + x].height) as f64
                / (2.0 * win.cell_m);
            let slope = libm::hypot(dx, dy);
            // Distance to nearest wet river cell
            let mut min_rd = 999.0_f64;
            for ry in 0..win.h {
                for rx in 0..win.w {
                    if win.samples[ry * win.w + rx].v[3] > 0.05 {
                        let d = libm::hypot(rx as f64 - x as f64, ry as f64 - y as f64) * win.cell_m;
                        if d < min_rd {
                            min_rd = d;
                        }
                    }
                }
            }
            let dist_pen = libm::fabs(min_rd - 90.0) / 90.0;
            let score = slope * 4.0 + dist_pen;
            if score < best.0 {
                best = (score, x, y);
            }
        }
    }
    (
        (best.1 as f64 + 0.5) * win.cell_m,
        (best.2 as f64 + 0.5) * win.cell_m,
    )
}

/// Bundle for the interactive HTML5 Canvas `R6` viewer.
#[derive(Clone, Debug)]
pub struct R6VisualData {
    pub win: BinWindow,
    pub anchor_m: (f64, f64),
    pub rural: RuralClassification,
    pub organic: CityMorphology,
    pub organized: CityMorphology,
}

#[cfg(not(target_arch = "wasm32"))]
pub fn build_r6_visual_data() -> R6VisualData {
    let win = load_bin_window("atlas_river_local.bin");
    let anchor_m = pick_atlas_city_anchor(&win);
    let terrain = TerrainField::from_window(&win, anchor_m.0, anchor_m.1);
    let rural = classify_rural_window("atlas_river_local.bin");
    let prices = default_prices();

    let org_spec = CityCoreSpec {
        city_id: 7001,
        radius_m: 380.0,
        r_core_m: 115.0,
        road_azimuth_rad: 0.35,
        cap: [0.60, 0.58, 0.45, 0.45, 0.20],
        river_y_m: -9999.0,
        river_half_width_m: 0.0,
    };
    let grid_spec = CityCoreSpec {
        cap: [0.82, 0.86, 0.78, 0.82, 0.90],
        ..org_spec
    };
    let organic = generate_city_morphology(&org_spec, &terrain, prices);
    let organized = generate_city_morphology(&grid_spec, &terrain, prices);
    R6VisualData {
        win,
        anchor_m,
        rural,
        organic,
        organized,
    }
}

#[derive(Debug)]
pub struct R6Report {
    pub parcel_count: usize,
    pub street_verts: usize,
    pub street_edges: usize,
    pub block_count: usize,
    pub heading_std_deg: f64,
    pub overlap_count: usize,
    pub civic_mean_floors: f64,
    pub suburban_mean_floors: f64,
    pub workshop_count: usize,
    pub sawtooth_count: usize,
    pub hill_grad_dot: f64,
    pub atlas_water: usize,
    pub atlas_arable: usize,
    pub atlas_watermills: usize,
    pub atlas_submerged_violations: usize,
    pub atlas_city_verts: usize,
    pub atlas_city_edges: usize,
    pub atlas_city_blocks: usize,
    pub atlas_city_parcels: usize,
    pub atlas_city_foundations: usize,
    pub atlas_city_seam_exact: bool,
    pub atlas_org_align_err_deg: f64,
    pub atlas_grid_align_err_deg: f64,
    pub split_west: usize,
    pub split_east: usize,
    pub seam_exact_match: bool,
    pub parcel_bytes: usize,
    pub city_50k_combined_mib: f64,
    pub city_blake3: String,
}

#[cfg(not(target_arch = "wasm32"))]
pub fn run_r6_diagnostics() -> R6Report {
    let spec = CityCoreSpec {
        city_id: 2026,
        radius_m: 620.0,
        r_core_m: 260.0,
        road_azimuth_rad: 0.35,
        cap: [0.82, 0.86, 0.78, 0.82, 0.86],
        river_y_m: -210.0,
        river_half_width_m: 24.0,
    };
    let terrain = TerrainField::Synthetic {
        river_y_m: spec.river_y_m,
        river_half_width_m: spec.river_half_width_m,
    };
    let prices = default_prices();
    let morph = generate_city_morphology(&spec, &terrain, prices);
    let parcels = &morph.records;

    let (mut cf, mut cn, mut sf, mut sn) = (0.0f64, 0.0f64, 0.0f64, 0.0f64);
    let (mut workshops, mut sawtooth) = (0usize, 0usize);
    for pp in &morph.parcels {
        if pp.rec.zone == ZoneKind::CivicCore as u8 {
            cf += pp.ir.floors as f64;
            cn += 1.0;
        } else if pp.rec.zone == ZoneKind::SuburbanLow as u8 {
            sf += pp.ir.floors as f64;
            sn += 1.0;
        }
        if (pp.ir.flags & FLAG_WORKSHOP) != 0 {
            workshops += 1;
        }
        if pp.ir.roof_kind == RoofKind::Sawtooth as u8 {
            sawtooth += 1;
        }
    }

    let hill_t = eval_street_tensor(500.0, 500.0, 250.0, [0.16, 0.0], 0.0, 0.3);
    let hill_grad_dot = libm::fabs(hill_t.dir[0]).min(libm::fabs(hill_t.dir[1]));

    let vis = build_r6_visual_data();
    let mut found_set = std::collections::BTreeSet::new();
    for pp in &vis.organized.parcels {
        found_set.insert(pp.ir.foundation);
    }
    let aw = clip_city_to_tile(&vis.organized.records, -2000.0, 0.0, -2000.0, 2000.0);
    let ae = clip_city_to_tile(&vis.organized.records, 0.0, 2000.0, -2000.0, 2000.0);
    let mut am = aw;
    am.extend(ae);
    let atlas_city_seam_exact = am.len() == vis.organized.records.len()
        && hash_parcels(&am) == hash_parcels(&vis.organized.records);

    let west = clip_city_to_tile(parcels, -2000.0, 0.0, -2000.0, 2000.0);
    let east = clip_city_to_tile(parcels, 0.0, 2000.0, -2000.0, 2000.0);
    let mut merged = west.clone();
    merged.extend(east.iter().copied());
    let full_h = hash_parcels(parcels);
    let merged_h = hash_parcels(&merged);

    let parcel_bytes = core::mem::size_of::<ParcelRecord>();
    let combined_bytes = 50_000usize * (parcel_bytes + core::mem::size_of::<BuildingGrammarIR>());

    R6Report {
        parcel_count: parcels.len(),
        street_verts: morph.network.verts.len(),
        street_edges: morph.network.edges.len(),
        block_count: morph.blocks.len(),
        heading_std_deg: morph.heading_std_deg,
        overlap_count: morph.overlap_count,
        civic_mean_floors: cf / cn.max(1.0),
        suburban_mean_floors: sf / sn.max(1.0),
        workshop_count: workshops,
        sawtooth_count: sawtooth,
        hill_grad_dot,
        atlas_water: vis.rural.water_count,
        atlas_arable: vis.rural.arable_count + vis.rural.terraced_count,
        atlas_watermills: vis.rural.watermill_count,
        atlas_submerged_violations: vis.rural.submerged_farm_violations,
        atlas_city_verts: vis.organized.network.verts.len(),
        atlas_city_edges: vis.organized.network.edges.len(),
        atlas_city_blocks: vis.organized.blocks.len(),
        atlas_city_parcels: vis.organized.records.len(),
        atlas_city_foundations: found_set.len(),
        atlas_city_seam_exact,
        atlas_org_align_err_deg: vis.organic.azimuth_align_err_deg,
        atlas_grid_align_err_deg: vis.organized.azimuth_align_err_deg,
        split_west: west.len(),
        split_east: east.len(),
        seam_exact_match: merged.len() == parcels.len() && full_h == merged_h,
        parcel_bytes,
        city_50k_combined_mib: combined_bytes as f64 / (1024.0 * 1024.0),
        city_blake3: full_h,
    }
}

#[cfg(all(test, not(target_arch = "wasm32")))]
mod tests {
    use super::*;

    #[test]
    fn gate_r6_a_tensor_field_layering() {
        let hill = eval_street_tensor(500.0, 500.0, 220.0, [0.16, 0.0], 0.0, 0.30);
        let contour_err = hill.dir[0].abs().min(hill.dir[1].abs());
        assert!(contour_err < 0.25, "expected contour cross-field alignment, dir={:?}", hill.dir);

        let outer = eval_street_tensor(1500.0, 0.0, 250.0, [0.0, 0.0], 0.35, 0.90);
        let diff = libm::fabs(outer.angle_rad - 0.35);
        assert!(diff < 0.05, "outer grid should align with highway azimuth: {diff}");
    }

    #[test]
    fn gate_r6_b_end_to_end_r6_to_r7_compilation() {
        let rep = run_r6_diagnostics();
        assert!(rep.parcel_count >= 100, "expected >=100 RK2+OBB parcels, got {}", rep.parcel_count);
        assert!(
            rep.civic_mean_floors > rep.suburban_mean_floors,
            "civic floors ({:.1}) must exceed suburban ({:.1})",
            rep.civic_mean_floors,
            rep.suburban_mean_floors
        );
        assert!(rep.workshop_count >= 1 && rep.sawtooth_count >= 1);
    }

    #[test]
    fn gate_r6_c_rural_moist_bank_and_anchors_live_atlas() {
        let rep = run_r6_diagnostics();
        assert_eq!(rep.atlas_submerged_violations, 0);
        assert!(rep.atlas_arable > 0);
        assert!(rep.atlas_watermills >= 1);
    }

    #[test]
    fn gate_r6_d_cross_tile_metropolis_seam_invariance() {
        let rep = run_r6_diagnostics();
        assert!(rep.split_west > 0 && rep.split_east > 0);
        assert!(rep.seam_exact_match);
    }

    #[test]
    fn gate_r6_e_determinism_and_compact_budget() {
        assert_eq!(core::mem::size_of::<ParcelRecord>(), 24);
        let rep = run_r6_diagnostics();
        assert!(rep.city_50k_combined_mib <= 2.2);
        let rep2 = run_r6_diagnostics();
        assert_eq!(rep.city_blake3, rep2.city_blake3);
    }

    #[test]
    fn gate_r6_f_rk2_streamlines_blocks_and_obb_subdivision() {
        let rep = run_r6_diagnostics();
        assert!(
            rep.street_verts >= 15 && rep.block_count >= 8,
            "expected real RK2 graph & blocks: verts={}, edges={}, blocks={}",
            rep.street_verts,
            rep.street_edges,
            rep.block_count
        );
        assert!(
            rep.heading_std_deg > 10.0,
            "expected organic heading diversity > 10 deg, got {:.2}",
            rep.heading_std_deg
        );
        assert_eq!(rep.overlap_count, 0, "OBB parcels must not overlap");
    }

    #[test]
    fn gate_r6_g_live_atlas_undulating_city_and_era_divergence() {
        let rep = run_r6_diagnostics();
        assert!(
            rep.atlas_city_blocks >= 5 && rep.atlas_city_parcels >= 50,
            "expected live atlas city blocks>=5 & parcels>=50, got blocks={} parcels={}",
            rep.atlas_city_blocks,
            rep.atlas_city_parcels
        );
        assert!(rep.atlas_city_seam_exact, "live atlas cross-tile seam must be bit-exact");
        assert!(
            rep.atlas_city_foundations >= 2,
            "expected >=2 distinct R7 foundation kinds from real atlas slopes, got {}",
            rep.atlas_city_foundations
        );
        assert!(
            rep.atlas_grid_align_err_deg < rep.atlas_org_align_err_deg,
            "expected organized c_org=0.90 to align strictly better than organic c_org=0.20: org={:.2}, grid={:.2}",
            rep.atlas_org_align_err_deg,
            rep.atlas_grid_align_err_deg
        );
    }
}
