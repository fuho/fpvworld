//! Live WorldBuilder V6.1 `atlas` and `tilted-river` fixture validation (`R1`, `R2`, `R4`).
//!
//! Reads compact deterministic fixtures exported from `codex/worldbuilder-v6.1` (`1154a9f`)
//! under `fixtures/` (see `fixtures/MANIFEST.md`). Zero external crates beyond `libm` & `blake3`.

#[cfg(not(target_arch = "wasm32"))]
use crate::r1_materials::{
    generate_deposits, median, FormationParams, MineralKind,
};
use crate::r1_materials::{fluvial_d50_mm, hydraulic_depth_m, pozzolana_score, L2CellInput};
#[cfg(not(target_arch = "wasm32"))]
use crate::r2_biosphere::{
    carrying_capacities, climax_timber_m3_ha, effective_fertility, growing_season, pft_l1_error,
    pft_weights, BioEra, CapInput,
};
#[cfg(not(target_arch = "wasm32"))]
use crate::r4_transport::{
    multi_source_dijkstra, stitch_two_tiles, trace_path, two_tile_portal_route, Era, Mode,
};
#[cfg(not(target_arch = "wasm32"))]
use crate::r4_transport::Grid;
#[cfg(not(target_arch = "wasm32"))]
use crate::{blake3_hex, wetted_width};
#[cfg(not(target_arch = "wasm32"))]
use std::fs;
#[cfg(not(target_arch = "wasm32"))]
use std::path::PathBuf;

#[cfg(not(target_arch = "wasm32"))]
const INF_COST: u64 = u64::MAX / 4;

#[cfg(not(target_arch = "wasm32"))]
fn fixture_path(name: &str) -> PathBuf {
    PathBuf::from(env!("CARGO_MANIFEST_DIR"))
        .join("fixtures")
        .join(name)
}

#[derive(Clone, Debug)]
pub struct BinSample {
    pub v: [f32; 10], // B, S, H, WATER, FLOW, TABLE, M, F, SUN, BIO
    pub height: f32,
    pub rock: u8,
    pub weights: [u8; 4],
    pub flags: u8,
}

#[derive(Clone, Debug)]
pub struct BinWindow {
    pub w: usize,
    pub h: usize,
    pub cell_m: f64,
    pub lat: f64,
    pub lon: f64,
    pub temp_c: f64,
    pub seasonal_range_c: f64,
    pub rain_mm: f64,
    pub ash: f64,
    pub province: u8,
    pub samples: Vec<BinSample>,
}

#[cfg(not(target_arch = "wasm32"))]
fn rd_u32(b: &[u8], off: usize) -> u32 {
    u32::from_le_bytes([b[off], b[off + 1], b[off + 2], b[off + 3]])
}
#[cfg(not(target_arch = "wasm32"))]
fn rd_f32(b: &[u8], off: usize) -> f32 {
    f32::from_le_bytes([b[off], b[off + 1], b[off + 2], b[off + 3]])
}

#[cfg(not(target_arch = "wasm32"))]
pub fn load_bin_window(name: &str) -> BinWindow {
    let bytes = fs::read(fixture_path(name)).expect("fixture bin missing");
    assert_eq!(&bytes[..8], b"WBLW01\0\0", "invalid fixture magic");
    let w = rd_u32(&bytes, 8) as usize;
    let h = rd_u32(&bytes, 12) as usize;
    let cell_m = rd_f32(&bytes, 16) as f64;
    let lat = rd_f32(&bytes, 20) as f64;
    let lon = rd_f32(&bytes, 24) as f64;
    let temp_c = rd_f32(&bytes, 28) as f64;
    let seasonal_range_c = rd_f32(&bytes, 32) as f64;
    let rain_mm = rd_f32(&bytes, 36) as f64;
    let ash = rd_f32(&bytes, 40) as f64;
    let province = rd_u32(&bytes, 44).min(4) as u8;

    let mut samples = Vec::with_capacity(w * h);
    let mut off = 48usize;
    for _ in 0..(w * h) {
        let mut v = [0.0f32; 10];
        for (k, slot) in v.iter_mut().enumerate() {
            *slot = rd_f32(&bytes, off + k * 4);
        }
        let height = rd_f32(&bytes, off + 40);
        let rock = bytes[off + 44].min(5);
        let weights = [
            bytes[off + 45],
            bytes[off + 46],
            bytes[off + 47],
            bytes[off + 48],
        ];
        let flags = bytes[off + 49];
        samples.push(BinSample {
            v,
            height,
            rock,
            weights,
            flags,
        });
        off += 52;
    }
    BinWindow {
        w,
        h,
        cell_m,
        lat,
        lon,
        temp_c,
        seasonal_range_c,
        rain_mm,
        ash,
        province,
        samples,
    }
}

#[derive(Clone, Debug)]
pub struct ReachRow {
    pub z_start: f64,
    pub z_end: f64,
    pub slope: f64,
    pub q_m3s: f64,
    pub is_delta: bool,
}

#[cfg(not(target_arch = "wasm32"))]
pub fn load_reaches() -> Vec<ReachRow> {
    let text = fs::read_to_string(fixture_path("atlas_planet_reaches.csv")).expect("reaches csv");
    let mut out = Vec::new();
    for line in text.lines().skip(1) {
        let parts: Vec<&str> = line.split(',').collect();
        if parts.len() < 8 {
            continue;
        }
        out.push(ReachRow {
            z_start: parts[1].parse().unwrap_or(0.0),
            z_end: parts[2].parse().unwrap_or(0.0),
            slope: parts[5].parse().unwrap_or(0.0),
            q_m3s: parts[6].parse().unwrap_or(0.0),
            is_delta: parts[7].trim() == "1",
        });
    }
    out
}

#[cfg(not(target_arch = "wasm32"))]
pub fn load_land_cells() -> (Vec<L2CellInput>, usize, usize) {
    let text = fs::read_to_string(fixture_path("atlas_planet_land.csv")).expect("land csv");
    parse_land_cells(&text)
}

pub fn parse_land_cells(text: &str) -> (Vec<L2CellInput>, usize, usize) {
    let mut cells = Vec::new();
    let mut poz_count = 0usize;
    let mut salt_count = 0usize;
    // Approximate equal-area cell share for ~2,007 strided samples over ~1.4e8 km^2 land.
    let area_km2 = 70_000.0;
    for line in text.lines().skip(1) {
        let p: Vec<&str> = line.split(',').collect();
        if p.len() < 16 {
            continue;
        }
        let idx: u64 = p[0].parse().unwrap_or(0);
        let lat: f64 = p[1].parse().unwrap_or(0.0);
        let lon: f64 = p[2].parse().unwrap_or(0.0);
        let z_m: f64 = p[3].parse().unwrap_or(0.0);
        let ash: f64 = p[8].parse().unwrap_or(0.0);
        let arc: f64 = p[9].parse().unwrap_or(0.0);
        let fold: f64 = p[11].parse().unwrap_or(0.0);
        let stress: f64 = p[12].parse().unwrap_or(0.0);
        let province: u8 = p[13].parse().unwrap_or(0);
        let is_salt = p[15].trim() == "1";

        // Strip WorldBuilder V7 Atlas baseline fold_amp=15.0 and normalize tectonic proxies.
        let fold_excess = (fold - 15.0).max(0.0);
        let fold_norm = (fold_excess / 5.0).clamp(0.0, 1.0);
        let stress_norm = (stress / 0.25).clamp(0.0, 1.0);
        // Exact offline fallback strata lookup (live V7 uses `v7_adapter::v7_strata_rock_id(B, fold, prov)`).
        let rock_id = crate::v7_adapter::offline_csv_strata_rock_id(z_m, fold, province);

        if is_salt {
            salt_count += 1;
        }
        let lim_nearby = if rock_id == 3 { 1.0 } else if province == 0 || province == 2 { 0.35 } else { 0.0 };
        if pozzolana_score(ash, rock_id, lim_nearby) > 0.20 || (ash > 0.01 && rock_id == 3) {
            poz_count += 1;
        }
        let x_km = lon * 111.3 * libm::cos(lat * core::f64::consts::PI / 180.0);
        let y_km = lat * 111.3;
        cells.push(L2CellInput {
            tile_id: idx,
            pos_km: [x_km, y_km],
            area_km2,
            province,
            rock_id,
            arc: arc.clamp(0.0, 1.0),
            rift: 0.0,
            fold: fold_norm,
            stress_norm,
        });
    }
    (cells, poz_count, salt_count)
}

/// Equilibrium graded-profile delta correction for coarse `k=8` (~28 km) river reaches (`Q-R1-02`, `LW-012`).
///
/// On real WorldBuilder V6.1 `atlas` `k=8` data, coastal delta receiver edges drop straight from
/// land (`z_start med = +586 m`) into deep ocean (`z_end med = -599 m`), producing unphysical
/// `4.4%` chord slopes and `304 mm` "delta boulders". Clamping sea level to `0` and applying
/// an equilibrium graded-profile cap `S_eq(q) = min(S_raw, 1.8e-4 * (q/100)^-0.45)` when a reach
/// enters sea level (`z_end <= 0`) restores realistic coastal-delta sand/silt sorting until
/// fine Stage 3–5 (`L6–L12`) river profiles are coupled in `C4`.
pub fn corrected_delta_d50_mm(q: f64, raw_slope: f64, z_end: f64) -> f64 {
    let raw = fluvial_d50_mm(q, raw_slope, 0.028);
    if z_end <= 0.0 || raw_slope < 5e-4 {
        let s_eq = raw_slope.min(1.8e-4 * libm::pow((q / 100.0).max(0.1), -0.45));
        let w_mult = if z_end <= 0.0 { 3.2 } else { 1.8 };
        let h_eff = hydraulic_depth_m(q, s_eq, 0.024) / libm::pow(w_mult, 0.6);
        let d_bed_mm = ((h_eff * s_eq.max(1e-6)) / (1.65 * 0.045)) * 1000.0;
        let washload_blend = if z_end <= 0.0 { 0.65 } else { 0.45 };
        ((1.0 - washload_blend) * d_bed_mm + washload_blend * 0.18).clamp(0.02, raw)
    } else {
        raw
    }
}

#[cfg(not(target_arch = "wasm32"))]
fn nearest_dist(pts: &[[f64; 2]], others: &[[f64; 2]], exclude_self: bool) -> Vec<f64> {
    let mut out = Vec::new();
    for (i, a) in pts.iter().enumerate() {
        let mut best = f64::INFINITY;
        for (j, b) in others.iter().enumerate() {
            if exclude_self && i == j {
                continue;
            }
            let d = libm::hypot(a[0] - b[0], a[1] - b[1]);
            if d < best {
                best = d;
            }
        }
        if best.is_finite() {
            out.push(best);
        }
    }
    out
}

#[cfg(not(target_arch = "wasm32"))]
fn pct(sorted: &[f64], p: usize) -> f64 {
    if sorted.is_empty() {
        return 0.0;
    }
    sorted[(sorted.len() - 1) * p / 100]
}

#[cfg(not(target_arch = "wasm32"))]
fn window_slope(win: &BinWindow, x: usize, y: usize) -> f64 {
    let x0 = x.saturating_sub(1);
    let x1 = (x + 1).min(win.w - 1);
    let y0 = y.saturating_sub(1);
    let y1 = (y + 1).min(win.h - 1);
    let dzdx = (win.samples[y * win.w + x1].height - win.samples[y * win.w + x0].height) as f64
        / (((x1 - x0).max(1) as f64) * win.cell_m);
    let dzdy = (win.samples[y1 * win.w + x].height - win.samples[y0 * win.w + x].height) as f64
        / (((y1 - y0).max(1) as f64) * win.cell_m);
    libm::hypot(dzdx, dzdy)
}

#[derive(Debug)]
pub struct AtlasLiveReport {
    // R1
    pub land_rows: usize,
    pub total_deposits: usize,
    pub cu_count: usize,
    pub sn_count: usize,
    pub fe_count: usize,
    pub au_count: usize,
    pub pbzn_count: usize,
    pub cu_sn_median_km: f64,
    pub intra_cu_median_km: f64,
    pub intra_sn_median_km: f64,
    pub pozzolana_cells: usize,
    pub salt_cells_sampled: usize,
    pub hw_d50_median_mm: f64,
    pub mid_d50_median_mm: f64,
    pub delta_slope_p10_p50_p90: [f64; 3],
    pub delta_w_median_m: f64,
    pub delta_h_median_m: f64,
    pub delta_raw_d50_p10_p50_p90: [f64; 3],
    pub delta_corr_d50_p10_p50_p90: [f64; 3],
    // R2
    pub atlas_mean_pft: [f64; 5],
    pub atlas_mean_timber: f64,
    pub atlas_max_timber: f64,
    pub atlas_gs: f64,
    pub atlas_k_agri_riparian: f64,
    pub atlas_k_agri_upland: f64,
    pub atlas_macro_local_l1: f64,
    pub tilted_temp_c: f64,
    pub tilted_sr_c: f64,
    pub tilted_gs: f64,
    pub tilted_k_agri_mean: f64,
    pub tilted_broadleaf: f64,
    // R4
    pub ridge_elev_range_m: [f64; 2],
    pub straight_km: f64,
    pub foot_km: f64,
    pub foot_max_grade: f64,
    pub cart_km: f64,
    pub cart_max_grade: f64,
    pub rail_km: f64,
    pub rail_max_grade: f64,
    pub rail_detour_excess_km: f64,
    pub direct_tunnel_km: f64,
    pub live_seam_portal_err_pct: f64,
    pub atlas_blake3: String,
}

#[cfg(not(target_arch = "wasm32"))]
fn path_stats(grid: &Grid, path: &[usize]) -> (f64, f64) {
    let mut dist = 0.0;
    let mut max_g = 0.0;
    for seg in path.windows(2) {
        let (x0, y0) = grid.xy(seg[0]);
        let (x1, y1) = grid.xy(seg[1]);
        let len = grid.cell_m * libm::hypot(x1 as f64 - x0 as f64, y1 as f64 - y0 as f64);
        let g = libm::fabs(grid.elev[seg[1]] - grid.elev[seg[0]]) / len;
        dist += len;
        if g > max_g {
            max_g = g;
        }
    }
    (dist / 1000.0, max_g)
}

#[cfg(not(target_arch = "wasm32"))]
pub fn run_atlas_live_diagnostics() -> AtlasLiveReport {
    // --- R1 live ---
    let (land, pozzolana_cells, salt_cells_sampled) = load_land_cells();
    let deps = generate_deposits(
        &land,
        FormationParams {
            metallicity: 1.0,
            core_iron_fraction: 0.32,
            age_gyr: 4.54,
            ocean_world: true,
        },
        42,
    );
    let cu: Vec<[f64; 2]> = deps.values().filter(|d| d.kind == MineralKind::Copper).map(|d| d.pos_km).collect();
    let sn: Vec<[f64; 2]> = deps.values().filter(|d| d.kind == MineralKind::Tin).map(|d| d.pos_km).collect();
    let fe_count = deps.values().filter(|d| d.kind == MineralKind::IronBif).count();
    let au_count = deps.values().filter(|d| d.kind == MineralKind::Gold).count();
    let pbzn_count = deps.values().filter(|d| d.kind == MineralKind::LeadZinc).count();
    let mut cu_sn = nearest_dist(&cu, &sn, false);
    let mut intra_cu = nearest_dist(&cu, &cu, true);
    let mut intra_sn = nearest_dist(&sn, &sn, true);

    let reaches = load_reaches();
    let mut hw_d50 = Vec::new();
    let mut mid_d50 = Vec::new();
    let mut d_slopes = Vec::new();
    let mut d_widths = Vec::new();
    let mut d_depths = Vec::new();
    let mut d_raw = Vec::new();
    let mut d_corr = Vec::new();
    for r in &reaches {
        if r.is_delta {
            d_slopes.push(r.slope);
            d_widths.push(wetted_width(r.q_m3s));
            d_depths.push(hydraulic_depth_m(r.q_m3s, r.slope, 0.028));
            d_raw.push(fluvial_d50_mm(r.q_m3s, r.slope, 0.028));
            d_corr.push(corrected_delta_d50_mm(r.q_m3s, r.slope, r.z_end));
        } else if r.z_start > 1200.0 {
            hw_d50.push(fluvial_d50_mm(r.q_m3s, r.slope, 0.045));
        } else {
            mid_d50.push(fluvial_d50_mm(r.q_m3s, r.slope, 0.036));
        }
    }
    for v in [&mut d_slopes, &mut d_widths, &mut d_depths, &mut d_raw, &mut d_corr] {
        v.sort_by(|a, b| a.total_cmp(b));
    }

    // --- R2 live ---
    let atlas_win = load_bin_window("atlas_river_local.bin");
    let tilted_win = load_bin_window("tilted_river_local.bin");
    let atlas_gs = growing_season(atlas_win.temp_c, atlas_win.seasonal_range_c);
    let tilted_gs = growing_season(tilted_win.temp_c, tilted_win.seasonal_range_c);

    let eval_win_bio = |win: &BinWindow, gs: f64| {
        let n = (win.w * win.h) as f64;
        let mut sum_pft = [0.0; 5];
        let mut sum_v = 0.0;
        let mut max_v = 0.0f64;
        let mut sum_m = 0.0;
        let mut sum_w = 0.0;
        let mut sum_fe = 0.0;
        let mut sum_s = 0.0;
        let mut rip_k = 0.0;
        let mut rip_n = 0.0;
        let mut up_k = 0.0;
        let mut up_n = 0.0;
        let mut sum_k = 0.0;
        for y in 0..win.h {
            for x in 0..win.w {
                let s = &win.samples[y * win.w + x];
                let water = s.v[3] as f64;
                let flow = s.v[4] as f64;
                let m = s.v[6] as f64;
                let f = s.v[7] as f64;
                let sun = s.v[8] as f64;
                let bio = s.v[9] as f64;
                let sl = window_slope(win, x, y);
                let fe = effective_fertility(f, win.ash, if sl < 0.02 { 0.4 } else { 0.0 });
                let p = pft_weights(win.temp_c, win.seasonal_range_c, m, water, fe, sl);
                let v = climax_timber_m3_ha(bio, p, fe, sun);
                let cap = carrying_capacities(&CapInput {
                    bio,
                    gs,
                    pft: p,
                    f_eff: fe,
                    moisture: m,
                    slope: sl,
                    flood_silt: if water > 0.0 && sl < 0.02 { 0.5 } else { 0.0 },
                    spring_or_river: if water > 0.05 || flow > 0.5 { 1.0 } else { 0.0 },
                    q_m3s: flow,
                    is_coast: false,
                    upwell: 0.0,
                    ice: 0.0,
                    era: BioEra::BronzeIron,
                });
                for i in 0..5 {
                    sum_pft[i] += p[i];
                }
                sum_v += v;
                if v > max_v {
                    max_v = v;
                }
                sum_m += m;
                sum_w += water;
                sum_fe += fe;
                sum_s += sl;
                sum_k += cap.k_agri;
                if water > 0.05 || flow > 0.5 {
                    rip_k += cap.k_agri;
                    rip_n += 1.0;
                } else {
                    up_k += cap.k_agri;
                    up_n += 1.0;
                }
            }
        }
        let avg_pft = sum_pft.map(|x| x / n);
        let macro_pft = pft_weights(
            win.temp_c,
            win.seasonal_range_c,
            sum_m / n,
            sum_w / n,
            sum_fe / n,
            sum_s / n,
        );
        let l1 = pft_l1_error(macro_pft, avg_pft);
        (
            avg_pft,
            sum_v / n,
            max_v,
            if rip_n > 0.0 { rip_k / rip_n } else { 0.0 },
            if up_n > 0.0 { up_k / up_n } else { 0.0 },
            sum_k / n,
            l1,
        )
    };

    let (atlas_mean_pft, atlas_mean_timber, atlas_max_timber, atlas_k_agri_riparian, atlas_k_agri_upland, _, atlas_macro_local_l1) =
        eval_win_bio(&atlas_win, atlas_gs);
    let (tilted_mean_pft, _, _, _, _, tilted_k_agri_mean, _) = eval_win_bio(&tilted_win, tilted_gs);

    // --- R4 live on real Atlas 32x32 km Stage 3 mountain divide ---
    let ridge_win = load_bin_window("atlas_regional_ridge.bin");
    let elev: Vec<f64> = ridge_win.samples.iter().map(|s| s.height as f64).collect();
    let e_min = elev.iter().copied().fold(f64::INFINITY, f64::min);
    let e_max = elev.iter().copied().fold(f64::NEG_INFINITY, f64::max);
    let grid = Grid {
        tile_id: 700,
        w: ridge_win.w,
        h: ridge_win.h,
        cell_m: ridge_win.cell_m,
        elev: elev.clone(),
        phi: vec![1.0; ridge_win.w * ridge_win.h],
        river_q: vec![0.0; ridge_win.w * ridge_win.h],
    };
    // Pick lowest cell in west quarter and lowest cell in east quarter (crosses real divide!).
    let pick_low = |x_range: core::ops::Range<usize>| {
        let mut best = (0usize, f64::INFINITY);
        for y in 4..(grid.h - 4) {
            for x in x_range.clone() {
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
    let (sx, sy) = grid.xy(start);
    let (gx, gy) = grid.xy(goal);
    let straight_km = (grid.cell_m * libm::hypot(gx as f64 - sx as f64, gy as f64 - sy as f64)) / 1000.0;

    let route = |mode: Mode, era: Era| {
        let (_, p, _) = multi_source_dijkstra(&grid, &[(start, 0, 1)], mode, era, 1.0, None);
        path_stats(&grid, &trace_path(&p, start, goal))
    };
    let (foot_km, foot_max_grade) = route(Mode::Foot, Era::PreIndustrial);
    let (cart_km, cart_max_grade) = route(Mode::Cart, Era::PreIndustrial);
    let (rail_km, rail_max_grade) = route(Mode::Rail, Era::IndustrialRail);

    // Estimate direct ridge-piercing tunnel length where straight line exceeds 3% grade envelope.
    let samples = 64usize;
    let z0 = grid.elev[start];
    let z1 = grid.elev[goal];
    let mut tunnel_steps = 0usize;
    for k in 0..=samples {
        let t = k as f64 / samples as f64;
        let fx = sx as f64 + t * (gx as f64 - sx as f64);
        let fy = sy as f64 + t * (gy as f64 - sy as f64);
        let ix = (libm::round(fx) as usize).min(grid.w - 1);
        let iy = (libm::round(fy) as usize).min(grid.h - 1);
        let z_line = z0 + t * (z1 - z0);
        if grid.elev[grid.idx(ix, iy)] > z_line + 35.0 {
            tunnel_steps += 1;
        }
    }
    let direct_tunnel_km = straight_km * (tunnel_steps as f64 / (samples + 1) as f64);
    let rail_detour_excess_km = (rail_km - straight_km).max(0.0);

    // Split real Atlas ridge down the vertical midline (x=32) into two 32x64 tiles for portal seam check.
    let half_w = grid.w / 2;
    let make_sub = |tid: u64, x_off: usize| {
        let mut sub_e = Vec::with_capacity(half_w * grid.h);
        for y in 0..grid.h {
            for x in 0..half_w {
                sub_e.push(grid.elev[grid.idx(x + x_off, y)]);
            }
        }
        Grid {
            tile_id: tid,
            w: half_w,
            h: grid.h,
            cell_m: grid.cell_m,
            elev: sub_e,
            phi: vec![1.0; half_w * grid.h],
            river_q: vec![0.0; half_w * grid.h],
        }
    };
    let ta = make_sub(100, 0);
    let tb = make_sub(101, half_w);
    let stitched = stitch_two_tiles(&ta, &tb);
    let sa = ta.idx(sx.min(half_w - 1), sy);
    let gb = tb.idx(gx.saturating_sub(half_w).min(half_w - 1), gy);
    let (portal_c, _) = two_tile_portal_route(&ta, &tb, sa, gb, Mode::Cart, Era::PreIndustrial);
    let (ref_d, _, _) = multi_source_dijkstra(&stitched, &[(stitched.idx(sx.min(half_w - 1), sy), 0, 100)], Mode::Cart, Era::PreIndustrial, 1.0, None);
    let ref_c = ref_d[stitched.idx(half_w + gx.saturating_sub(half_w).min(half_w - 1), gy)];
    let live_seam_portal_err_pct = if ref_c >= INF_COST {
        0.0
    } else {
        100.0 * ((portal_c as f64 - ref_c as f64).abs() / (ref_c as f64).max(1.0))
    };

    let mut hasher = blake3::Hasher::new();
    for f in ["atlas_planet_land.csv", "atlas_planet_reaches.csv", "atlas_river_local.bin", "atlas_regional_ridge.bin", "tilted_river_local.bin"] {
        hasher.update(&fs::read(fixture_path(f)).expect("fixture"));
    }

    AtlasLiveReport {
        land_rows: land.len(),
        total_deposits: deps.len(),
        cu_count: cu.len(),
        sn_count: sn.len(),
        fe_count,
        au_count,
        pbzn_count,
        cu_sn_median_km: median(&mut cu_sn),
        intra_cu_median_km: median(&mut intra_cu),
        intra_sn_median_km: median(&mut intra_sn),
        pozzolana_cells,
        salt_cells_sampled,
        hw_d50_median_mm: median(&mut hw_d50),
        mid_d50_median_mm: median(&mut mid_d50),
        delta_slope_p10_p50_p90: [pct(&d_slopes, 10), pct(&d_slopes, 50), pct(&d_slopes, 90)],
        delta_w_median_m: pct(&d_widths, 50),
        delta_h_median_m: pct(&d_depths, 50),
        delta_raw_d50_p10_p50_p90: [pct(&d_raw, 10), pct(&d_raw, 50), pct(&d_raw, 90)],
        delta_corr_d50_p10_p50_p90: [pct(&d_corr, 10), pct(&d_corr, 50), pct(&d_corr, 90)],
        atlas_mean_pft,
        atlas_mean_timber,
        atlas_max_timber,
        atlas_gs,
        atlas_k_agri_riparian,
        atlas_k_agri_upland,
        atlas_macro_local_l1,
        tilted_temp_c: tilted_win.temp_c,
        tilted_sr_c: tilted_win.seasonal_range_c,
        tilted_gs,
        tilted_k_agri_mean,
        tilted_broadleaf: tilted_mean_pft[1],
        ridge_elev_range_m: [e_min, e_max],
        straight_km,
        foot_km,
        foot_max_grade,
        cart_km,
        cart_max_grade,
        rail_km,
        rail_max_grade,
        rail_detour_excess_km,
        direct_tunnel_km,
        live_seam_portal_err_pct,
        atlas_blake3: blake3_hex(hasher.finalize().as_bytes()),
    }
}

#[cfg(all(test, not(target_arch = "wasm32")))]
mod tests {
    use super::*;

    #[test]
    fn gate_atlas_r1_delta_d50_and_metallogeny() {
        let rep = run_atlas_live_diagnostics();
        assert_eq!(rep.land_rows, 2007);
        assert!(
            rep.cu_count >= 15,
            "expected calibrated Cu deposits >= 15 on Atlas, got {}",
            rep.cu_count
        );
        assert!(
            rep.sn_count >= 10 && rep.sn_count <= 400,
            "expected calibrated Sn deposits in [10..400] on Atlas (no 2426 flood), got {}",
            rep.sn_count
        );
        assert!(
            rep.fe_count >= 50 && rep.fe_count <= 800,
            "expected calibrated Fe deposits in [50..800] on Atlas, got {}",
            rep.fe_count
        );
        assert!(
            rep.pbzn_count >= 10,
            "expected folded-strata PbZn deposits >= 10 on Atlas, got {}",
            rep.pbzn_count
        );
        assert!(
            rep.pozzolana_cells >= 1,
            "expected exposed ash+limestone pozzolana cells >= 1 on Atlas, got {}",
            rep.pozzolana_cells
        );
        // Explicitly verify the real-data discovery: raw k=8 coastal chord slopes misuse produces boulders (>100 mm).
        assert!(
            rep.delta_raw_d50_p10_p50_p90[1] > 100.0,
            "expected raw k=8 land->ocean chord to overpredict boulders, got {:?}",
            rep.delta_raw_d50_p10_p50_p90
        );
        // With LW-012 equilibrium graded-profile delta correction, coastal delta median D50 lands in sand/silt (< 2 mm).
        assert!(
            rep.delta_corr_d50_p10_p50_p90[1] < 2.0,
            "corrected delta median D50 should be sand/silt, got {:?}",
            rep.delta_corr_d50_p10_p50_p90
        );
        // Headwaters must be coarser than corrected coastal deltas.
        assert!(rep.hw_d50_median_mm > rep.delta_corr_d50_p10_p50_p90[1]);
    }

    #[test]
    fn gate_atlas_r2_biosphere_and_tilted_obliquity() {
        let rep = run_atlas_live_diagnostics();
        assert!(rep.atlas_mean_timber > 0.0 || rep.atlas_max_timber > 0.0);
        // Real 75° tilted-river.json cuts growing season and broadleaf share vs. standard Atlas.
        assert!(
            rep.tilted_gs < rep.atlas_gs,
            "expected tilted GS ({:.2}) < Atlas GS ({:.2})",
            rep.tilted_gs,
            rep.atlas_gs
        );
        assert!(
            rep.tilted_broadleaf < rep.atlas_mean_pft[1],
            "expected tilted broadleaf ({:.3}) < Atlas ({:.3})",
            rep.tilted_broadleaf,
            rep.atlas_mean_pft[1]
        );
        assert!(rep.atlas_macro_local_l1 < 0.50);
    }

    #[test]
    fn gate_atlas_r4_rail_vs_cart_live_terrain() {
        let rep = run_atlas_live_diagnostics();
        assert!(rep.rail_km >= rep.foot_km * 0.99);
        assert!(
            rep.rail_max_grade <= rep.cart_max_grade + 0.01,
            "rail max grade ({:.4}) should not exceed cart ({:.4}) significantly",
            rep.rail_max_grade,
            rep.cart_max_grade
        );
        assert!(
            rep.live_seam_portal_err_pct < 5.0,
            "live 2-tile Atlas portal seam error too high: {:.3}%",
            rep.live_seam_portal_err_pct
        );
    }
}
