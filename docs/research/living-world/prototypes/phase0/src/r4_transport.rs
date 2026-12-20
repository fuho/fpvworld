//! Track R4 prototype: Anisotropic Transport, Flow-Reinforced Networks & Material Price Tensor.
//!
//! Enforces:
//! - Fixed-point `u64` cost quantization (`COST_SCALE = 10_000.0`) (Q-R4-01, LW-008)
//! - Total-order priority queue key `(cost_q, tile_id, cell_idx)` (zero float heap ordering)
//! - `BTreeMap` / sorted `Vec` only (zero `HashMap`)
//! - Pure-Rust `libm` transcendentals only

use crate::{blake3_hex, wetted_width};
use std::cmp::Reverse;
use std::collections::{BTreeMap, BinaryHeap};

/// Fixed-point quantization factor: 1.0 unit = 10,000 ticks (0.0001 precision).
pub const COST_SCALE: f64 = 10_000.0;
const INF_COST: u64 = u64::MAX / 4;

#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub enum Mode {
    Foot,
    Pack,
    Cart,
    Paved,
    Highway,
    Rail,
    River,
    Sea,
}

#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub enum Era {
    PreIndustrial,
    IndustrialRail,
}

/// Tobler's hiking function converted from km/h to m/s (R4 §1.1).
pub fn tobler_speed_m_s(slope: f64) -> f64 {
    (6.0 / 3.6) * libm::exp(-3.5 * libm::fabs(slope + 0.05))
}

fn grade_factor(slope: f64, mode: Mode, gravity_ratio: f64) -> f64 {
    let g_scale = libm::sqrt(gravity_ratio.max(0.05));
    let s = slope * g_scale;
    let abs_s = libm::fabs(s);
    match mode {
        Mode::Foot => 1.0,
        Mode::Pack => {
            let ex = (abs_s - 0.30).max(0.0);
            1.0 + 1.8 * (s / 0.15) * (s / 0.15) + 4500.0 * ex * ex * ex
        }
        Mode::Cart => {
            let ex = (abs_s - 0.12).max(0.0);
            1.0 + 2.8 * (s / 0.06) * (s / 0.06) + 25_000.0 * ex * ex * ex
        }
        Mode::Paved => {
            let ex = (abs_s - 0.10).max(0.0);
            1.0 + 2.5 * (s / 0.05) * (s / 0.05) + 35_000.0 * ex * ex * ex
        }
        Mode::Highway => {
            let ex = (abs_s - 0.07).max(0.0);
            1.0 + 2.2 * (s / 0.04) * (s / 0.04) + 60_000.0 * ex * ex * ex
        }
        Mode::Rail => {
            let ex = (abs_s - 0.03).max(0.0);
            1.0 + 6.0 * (s / 0.015) * (s / 0.015) + 250_000.0 * ex * ex * ex
        }
        Mode::River | Mode::Sea => 1.0,
    }
}

fn base_phi(mode: Mode) -> f64 {
    match mode {
        Mode::Foot => 1.0,
        Mode::Pack => 1.0,
        Mode::Cart => 0.80,
        Mode::Paved => 0.35,
        Mode::Highway => 0.15,
        Mode::Rail => 0.06,
        Mode::River => 0.18,
        Mode::Sea => 0.04,
    }
}

/// R4 §1.3: River crossing penalty scaled by WorldBuilder's `wetted_width(q) = 5 * sqrt(q)`.
pub fn river_crossing_cost(q: f64, era: Era) -> f64 {
    if q <= 0.0 {
        return 0.0;
    }
    let w = wetted_width(q);
    let max_span = match era {
        Era::PreIndustrial => 45.0,
        Era::IndustrialRail => 350.0,
    };
    if q < 6.0 {
        // Shallow ford
        18.0 * w
    } else if w > max_span {
        // Ferry / major obstacle
        95.0 * libm::pow(w, 1.2)
    } else {
        // Buildable bridge
        let cb = match era {
            Era::PreIndustrial => 32.0,
            Era::IndustrialRail => 12.0,
        };
        cb * libm::pow(w, 1.35)
    }
}

/// Quantize a floating-point cost into fixed-point `u64` (saturating safely below `INF_COST`).
pub fn quantize_cost(val: f64) -> u64 {
    if !val.is_finite() || val >= (INF_COST as f64 / COST_SCALE) {
        return INF_COST;
    }
    let scaled = libm::round(val.max(0.0) * COST_SCALE);
    (scaled as u64).clamp(1, INF_COST)
}

/// R4 §1: Directional quantized edge traversal cost.
pub fn edge_cost_quantized(
    mode: Mode,
    len_m: f64,
    slope: f64,
    surface_phi: f64,
    river_q: f64,
    era: Era,
    gravity_ratio: f64,
) -> u64 {
    let raw = match mode {
        Mode::Foot => {
            let v = tobler_speed_m_s(slope * libm::sqrt(gravity_ratio.max(0.05))).max(0.08);
            (len_m / v) * surface_phi.max(0.5)
        }
        Mode::River => {
            let abs_s = libm::fabs(slope);
            let q_min = match era {
                Era::PreIndustrial => 20.0,
                Era::IndustrialRail => 60.0,
            };
            if river_q < q_min || abs_s > 0.008 {
                // Rapids / unnavigable -> force land portage
                return INF_COST;
            }
            let dir_mult = if slope < 0.0 {
                // Downstream
                0.35
            } else {
                // Upstream asymmetry
                match era {
                    Era::PreIndustrial => 2.6,
                    Era::IndustrialRail => 0.85,
                }
            };
            len_m * base_phi(Mode::River) * dir_mult
        }
        Mode::Sea => len_m * base_phi(Mode::Sea) * surface_phi.max(0.5),
        _ => {
            let f = grade_factor(slope, mode, gravity_ratio);
            len_m * base_phi(mode) * f * surface_phi.max(0.5) + river_crossing_cost(river_q, era)
        }
    };
    quantize_cost(raw)
}

/// Minimal uniform grid model used in R4 verification gates.
#[derive(Clone, Debug)]
pub struct Grid {
    pub tile_id: u64,
    pub w: usize,
    pub h: usize,
    pub cell_m: f64,
    pub elev: Vec<f64>,
    pub phi: Vec<f64>,
    pub river_q: Vec<f64>,
}

impl Grid {
    pub fn idx(&self, x: usize, y: usize) -> usize {
        y * self.w + x
    }

    pub fn xy(&self, i: usize) -> (usize, usize) {
        (i % self.w, i / self.w)
    }

    pub fn neighbors(&self, i: usize) -> Vec<(usize, f64)> {
        let (x, y) = self.xy(i);
        let mut out = Vec::with_capacity(8);
        for dy in -1isize..=1 {
            for dx in -1isize..=1 {
                if dx == 0 && dy == 0 {
                    continue;
                }
                let nx = x as isize + dx;
                let ny = y as isize + dy;
                if nx >= 0 && ny >= 0 && (nx as usize) < self.w && (ny as usize) < self.h {
                    let len = self.cell_m * if dx != 0 && dy != 0 { core::f64::consts::SQRT_2 } else { 1.0 };
                    out.push((self.idx(nx as usize, ny as usize), len));
                }
            }
        }
        out
    }
}

/// Canonical multi-source Dijkstra with total-order key `(cost_q, tile_id, cell_idx)`.
/// Returns `(dist_q, parent, source_id)` per node.
pub fn multi_source_dijkstra(
    grid: &Grid,
    sources: &[(usize, u64, u64)], // (cell_idx, init_cost_q, source_tag)
    mode: Mode,
    era: Era,
    gravity_ratio: f64,
    edge_tier_bonus: Option<&BTreeMap<(usize, usize), f64>>,
) -> (Vec<u64>, Vec<Option<usize>>, Vec<Option<u64>>) {
    let n = grid.w * grid.h;
    let mut dist = vec![INF_COST; n];
    let mut parent = vec![None; n];
    let mut src_tag = vec![None; n];
    let mut heap: BinaryHeap<Reverse<(u64, u64, u32)>> = BinaryHeap::new();

    // Sort sources canonically so insertion order can never matter.
    let mut sorted = sources.to_vec();
    sorted.sort_by_key(|&(cell, init_c, tag)| (init_c, tag, cell));

    for (cell, init_c, tag) in sorted {
        if init_c < dist[cell] || (init_c == dist[cell] && src_tag[cell].is_none_or(|t| tag < t)) {
            dist[cell] = init_c;
            src_tag[cell] = Some(tag);
            heap.push(Reverse((init_c, grid.tile_id, cell as u32)));
        }
    }

    while let Some(Reverse((c, _tid, u32_idx))) = heap.pop() {
        let u = u32_idx as usize;
        if c > dist[u] {
            continue;
        }
        for (v, len_m) in grid.neighbors(u) {
            let slope = (grid.elev[v] - grid.elev[u]) / len_m;
            let phi = 0.5 * (grid.phi[u] + grid.phi[v]);
            let rq = if grid.river_q[v] > 0.0 && grid.river_q[u] == 0.0 {
                grid.river_q[v]
            } else {
                0.0
            };
            let mut step = edge_cost_quantized(mode, len_m, slope, phi, rq, era, gravity_ratio);
            if step == INF_COST {
                continue;
            }
            if let Some(bonus) = edge_tier_bonus {
                let key = if u < v { (u, v) } else { (v, u) };
                if let Some(&mult) = bonus.get(&key) {
                    step = ((step as f64) * mult).max(1.0) as u64;
                }
            }
            let cand = c.saturating_add(step).min(INF_COST);
            let better = cand < dist[v]
                || (cand == dist[v]
                    && parent[v].is_none_or(|p| u < p));
            if better {
                dist[v] = cand;
                parent[v] = Some(u);
                src_tag[v] = src_tag[u];
                heap.push(Reverse((cand, grid.tile_id, v as u32)));
            }
        }
    }
    (dist, parent, src_tag)
}

pub fn trace_path(parent: &[Option<usize>], start: usize, goal: usize) -> Vec<usize> {
    let mut path = vec![goal];
    let mut cur = goal;
    while cur != start {
        if let Some(p) = parent[cur] {
            path.push(p);
            cur = p;
        } else {
            return vec![];
        }
    }
    path.reverse();
    path
}

/// R4 §2: Canonical 2-tile cube-edge portal router.
/// Border portals along the seam between `tile_a` (right col) and `tile_b` (left col)
/// are owned canonically by `min(tile_a, tile_b)`.
pub fn two_tile_portal_route(
    a: &Grid,
    b: &Grid,
    start_a: usize,
    goal_b: usize,
    mode: Mode,
    era: Era,
) -> (u64, usize) {
    let _owner_tile = a.tile_id.min(b.tile_id);
    assert_eq!(a.h, b.h, "matching cube-edge heights required");
    // Choose every 2nd border row as canonical portal (deterministic stride).
    let (dist_a, _, _) = multi_source_dijkstra(a, &[(start_a, 0, a.tile_id)], mode, era, 1.0, None);
    let mut portal_sources_b = Vec::new();
    for y in (0..a.h).step_by(2) {
        let cell_a = a.idx(a.w - 1, y);
        let cell_b = b.idx(0, y);
        let slope = (b.elev[cell_b] - a.elev[cell_a]) / a.cell_m;
        let phi = 0.5 * (a.phi[cell_a] + b.phi[cell_b]);
        let seam_step = edge_cost_quantized(mode, a.cell_m, slope, phi, 0.0, era, 1.0);
        let enter_b = dist_a[cell_a].saturating_add(seam_step).min(INF_COST);
        portal_sources_b.push((cell_b, enter_b, y as u64));
    }
    let (dist_b, _, src_y) = multi_source_dijkstra(b, &portal_sources_b, mode, era, 1.0, None);
    (dist_b[goal_b], src_y[goal_b].unwrap_or(0) as usize)
}

/// Stitch two horizontally adjacent grids into one seamless reference grid.
pub fn stitch_two_tiles(a: &Grid, b: &Grid) -> Grid {
    let w = a.w + b.w;
    let h = a.h;
    let mut elev = vec![0.0; w * h];
    let mut phi = vec![1.0; w * h];
    let mut river_q = vec![0.0; w * h];
    for y in 0..h {
        for x in 0..a.w {
            let si = a.idx(x, y);
            let di = y * w + x;
            elev[di] = a.elev[si];
            phi[di] = a.phi[si];
            river_q[di] = a.river_q[si];
        }
        for x in 0..b.w {
            let si = b.idx(x, y);
            let di = y * w + (a.w + x);
            elev[di] = b.elev[si];
            phi[di] = b.phi[si];
            river_q[di] = b.river_q[si];
        }
    }
    Grid {
        tile_id: a.tile_id.min(b.tile_id),
        w,
        h,
        cell_m: a.cell_m,
        elev,
        phi,
        river_q,
    }
}

/// Compute Gini coefficient for non-negative edge fluxes in `[0, 1]`.
pub fn gini(vals: &[f64]) -> f64 {
    if vals.is_empty() {
        return 0.0;
    }
    let mut sorted = vals.to_vec();
    sorted.sort_by(|a, b| a.total_cmp(b));
    let sum: f64 = sorted.iter().sum();
    if sum <= 0.0 {
        return 0.0;
    }
    let n = sorted.len() as f64;
    let weighted: f64 = sorted
        .iter()
        .enumerate()
        .map(|(i, &v)| (2.0 * (i as f64 + 1.0) - n - 1.0) * v)
        .sum();
    weighted / (n * sum)
}

#[derive(Clone, Debug)]
pub struct MaterialSource {
    pub cell: usize,
    pub id: u64,
    pub base_extract_cost: f64,
    pub reserve: f64,
    pub extracted: f64,
}

/// R4 §4 / LW-004: Multi-source Spatial Material Price Tensor `P_m(x, t)` with optional depletion.
pub fn compute_material_price_field(
    grid: &Grid,
    sources: &[MaterialSource],
    alpha_m: f64,
    mode: Mode,
    era: Era,
    lambda_dep: f64,
) -> (Vec<f64>, Vec<Option<u64>>) {
    let alpha_safe = alpha_m.max(1e-4);
    let seeds: Vec<(usize, u64, u64)> = sources
        .iter()
        .map(|s| {
            let dep_mult = 1.0 + lambda_dep * (s.extracted / s.reserve.max(1e-6));
            let c_ext = s.base_extract_cost * dep_mult;
            let init_dist = quantize_cost(c_ext / alpha_safe);
            (s.cell, init_dist, s.id)
        })
        .collect();
    let (dist_q, _, src_id) = multi_source_dijkstra(grid, &seeds, mode, era, 1.0, None);
    let prices: Vec<f64> = dist_q
        .iter()
        .map(|&dq| {
            if dq >= INF_COST {
                f64::INFINITY
            } else {
                (dq as f64 / COST_SCALE) * alpha_safe
            }
        })
        .collect();
    (prices, src_id)
}

/// Ridge fixture (30% steep wall with a 6% pass saddle) for Gate R4-A.
pub fn ridge_fixture() -> Grid {
    let (w, h) = (25, 25);
    let cell_m = 100.0;
    let mut elev = vec![0.0; w * h];
    for y in 0..h {
        for x in 0..w {
            let dx = (x as f64 - 12.0).abs();
            // Steep ridge centered at x=12, height 120 m, with gentle saddle near y=21.
            let wall = (120.0 - dx * 32.0).max(0.0);
            let saddle_dist = (y as f64 - 21.0).abs();
            let saddle_cut = if saddle_dist <= 3.0 {
                0.84 * (1.0 - saddle_dist / 4.0)
            } else {
                0.0
            };
            elev[y * w + x] = wall * (1.0 - saddle_cut);
        }
    }
    Grid {
        tile_id: 1,
        w,
        h,
        cell_m,
        elev,
        phi: vec![1.0; w * h],
        river_q: vec![0.0; w * h],
    }
}

/// River + gorge + waterfall fixture for Gate R4-B.
pub fn river_fixture() -> Grid {
    let (w, h) = (24, 24);
    let mut elev = vec![0.0; w * h];
    let mut river_q = vec![0.0; w * h];
    for y in 0..h {
        for x in 0..w {
            let mut z = (24 - y) as f64 * 0.4; // gentle downstream slope = 0.004
            if x == 12 {
                // Narrow gorge at y=6 (q=18 m^3/s), wide reach at y=16 (q=420 m^3/s).
                river_q[y * w + x] = if y <= 9 { 18.0 } else { 420.0 };
                // Waterfall at y=12 (sharp 18 m drop over 100 m = 18% slope)
                if y >= 12 {
                    z -= 18.0;
                }
            } else if y >= 12 {
                z -= 18.0;
            }
            elev[y * w + x] = z;
        }
    }
    Grid {
        tile_id: 2,
        w,
        h,
        cell_m: 100.0,
        elev,
        phi: vec![1.0; w * h],
        river_q,
    }
}

/// Multi-epoch Physarum convergence & decay simulation (Gate R4-C).
pub fn run_physarum_fixture() -> (usize, usize, f64, f64, f64, f64) {
    let (w, h) = (20, 20);
    let grid = Grid {
        tile_id: 10,
        w,
        h,
        cell_m: 1000.0,
        elev: vec![0.0; w * h],
        phi: vec![1.0; w * h],
        river_q: vec![0.0; w * h],
    };
    let towns: &[(usize, f64)] = &[
        (grid.idx(2, 2), 120.0),
        (grid.idx(4, 3), 80.0),
        (grid.idx(10, 4), 200.0),
        (grid.idx(16, 3), 90.0),
        (grid.idx(3, 10), 140.0),
        (grid.idx(10, 10), 300.0),
        (grid.idx(17, 11), 110.0),
        (grid.idx(4, 17), 100.0),
        (grid.idx(11, 16), 160.0),
        (grid.idx(17, 17), 130.0),
    ];
    let mines: &[(usize, f64)] = &[
        (grid.idx(1, 18), 95.0),  // index 0 — depleted at epoch 20
        (grid.idx(18, 2), 95.0),
        (grid.idx(10, 1), 90.0),
    ];
    let mut nodes: Vec<(usize, f64)> = towns.to_vec();
    nodes.extend_from_slice(mines);

    let mut tier: BTreeMap<(usize, usize), f64> = BTreeMap::new();
    let mut flux_hist = BTreeMap::new();
    let mut universe: Vec<(usize, usize)> = Vec::new();
    let mut mine0_spur_peak = 0.0f64;
    let mut gini_e1 = 0.0;
    let mut gini_e20 = 0.0;

    for epoch in 0..30 {
        // Non-saturating concave conductance multiplier so high-tier trunks genuinely pull traffic.
        let bonus: BTreeMap<(usize, usize), f64> = tier
            .iter()
            .map(|(&k, &t)| (k, (1.0 / (1.0 + 0.75 * t)).clamp(0.18, 1.0)))
            .collect();
        let mut flux: BTreeMap<(usize, usize), f64> = BTreeMap::new();
        for (i, &(u, pop_i)) in nodes.iter().enumerate() {
            // Deplete mine 0 (node index 10) after epoch 20.
            let p_i = if epoch >= 20 && i == 10 { 0.0 } else { pop_i };
            if p_i <= 0.0 {
                continue;
            }
            let (_, parent, _) = multi_source_dijkstra(&grid, &[(u, 0, i as u64)], Mode::Cart, Era::PreIndustrial, 1.0, Some(&bonus));
            for (j, &(v, pop_j)) in nodes.iter().enumerate() {
                if j <= i {
                    continue;
                }
                let p_j = if epoch >= 20 && j == 10 { 0.0 } else { pop_j };
                if p_j <= 0.0 {
                    continue;
                }
                let path = trace_path(&parent, u, v);
                let demand = (p_i * p_j) / 10_000.0;
                for seg in path.windows(2) {
                    let key = if seg[0] < seg[1] { (seg[0], seg[1]) } else { (seg[1], seg[0]) };
                    *flux.entry(key).or_insert(0.0) += demand;
                }
            }
        }
        if epoch == 0 {
            universe = flux.keys().copied().collect();
            let vals: Vec<f64> = universe.iter().map(|k| *flux.get(k).unwrap_or(&0.0)).collect();
            gini_e1 = gini(&vals);
        } else if epoch == 19 {
            for &k in flux.keys() {
                if !universe.contains(&k) {
                    universe.push(k);
                }
            }
            let vals: Vec<f64> = universe.iter().map(|k| *flux.get(k).unwrap_or(&0.0)).collect();
            gini_e20 = gini(&vals);
            // Measure peak tier adjacent to mine 0 (idx 1,18).
            let m0 = mines[0].0;
            mine0_spur_peak = tier
                .iter()
                .filter(|&(&(a, b), _)| a == m0 || b == m0)
                .map(|(_, &t)| t)
                .fold(0.0, f64::max);
        }
        // Update tiers with hysteresis (eta_dec << eta_up) and higher trunk threshold.
        let mut keys: Vec<(usize, usize)> = tier.keys().copied().collect();
        for &k in flux.keys() {
            if !tier.contains_key(&k) {
                keys.push(k);
            }
        }
        keys.sort();
        keys.dedup();
        for k in keys {
            let f = *flux.get(&k).unwrap_or(&0.0);
            let cur = *tier.get(&k).unwrap_or(&0.0);
            let next = (cur + 0.08 * (f - 5.0).max(0.0) - 0.04 * (4.0 - f).max(0.0)).clamp(0.0, 5.0);
            if next > 0.01 {
                tier.insert(k, next);
            } else {
                tier.remove(&k);
            }
        }
        flux_hist = flux;
    }
    let m0 = mines[0].0;
    let mine0_spur_after = tier
        .iter()
        .filter(|&(&(a, b), _)| a == m0 || b == m0)
        .map(|(_, &t)| t)
        .fold(0.0, f64::max);
    let high_tier_edges = tier.values().filter(|&&t| t >= 3.5).count();
    let pairwise_routes = nodes.len() * (nodes.len() - 1) / 2;
    let _ = flux_hist;
    (
        high_tier_edges,
        pairwise_routes,
        gini_e1,
        gini_e20,
        mine0_spur_peak,
        mine0_spur_after,
    )
}

#[derive(Debug)]
pub struct R4Report {
    pub foot_max_grade: f64,
    pub cart_max_grade: f64,
    pub rail_max_grade: f64,
    pub gravity_cost_038_100_200: [u64; 3],
    pub river_cross_y: usize,
    pub portage_bypassed_falls: bool,
    pub physarum_high_tier: usize,
    pub physarum_pairwise: usize,
    pub gini_epoch1: f64,
    pub gini_epoch20: f64,
    pub spur_tier_peak: f64,
    pub spur_tier_after_depletion: f64,
    pub iron_price_pre_vs_rail: (f64, f64),
    pub monopoly_share_no_dep: f64,
    pub monopoly_share_with_dep: f64,
    pub seam_portal_rel_err_pct: f64,
    pub flat_plain_blake3: String,
}

pub fn run_r4_diagnostics() -> R4Report {
    let ridge = ridge_fixture();
    let start = ridge.idx(3, 10);
    let goal = ridge.idx(21, 10);

    let max_grade = |mode: Mode, era: Era, g: f64| -> (f64, u64) {
        let (d, p, _) = multi_source_dijkstra(&ridge, &[(start, 0, 1)], mode, era, g, None);
        let path = trace_path(&p, start, goal);
        let mut mg = 0.0f64;
        for seg in path.windows(2) {
            let (x0, y0) = ridge.xy(seg[0]);
            let (x1, y1) = ridge.xy(seg[1]);
            let len = ridge.cell_m * libm::hypot(x1 as f64 - x0 as f64, y1 as f64 - y0 as f64);
            let s = libm::fabs((ridge.elev[seg[1]] - ridge.elev[seg[0]]) / len);
            if s > mg {
                mg = s;
            }
        }
        (mg, d[goal])
    };
    let (foot_max_grade, _) = max_grade(Mode::Foot, Era::PreIndustrial, 1.0);
    let (cart_max_grade, c100) = max_grade(Mode::Cart, Era::PreIndustrial, 1.0);
    let (rail_max_grade, _) = max_grade(Mode::Rail, Era::IndustrialRail, 1.0);
    let (_, c038) = max_grade(Mode::Cart, Era::PreIndustrial, 0.38);
    let (_, c200) = max_grade(Mode::Cart, Era::PreIndustrial, 2.00);

    // Gate R4-B
    let river = river_fixture();
    let rs = river.idx(4, 15);
    let rg = river.idx(20, 15);
    let (_, rp, _) = multi_source_dijkstra(&river, &[(rs, 0, 1)], Mode::Cart, Era::PreIndustrial, 1.0, None);
    let rpath = trace_path(&rp, rs, rg);
    let river_cross_y = rpath
        .iter()
        .map(|&i| river.xy(i))
        .find(|&(x, _)| x == 12)
        .map(|(_, y)| y)
        .unwrap_or(99);

    let (nav_dist, _, _) = multi_source_dijkstra(
        &river,
        &[(river.idx(12, 4), 0, 1)],
        Mode::River,
        Era::PreIndustrial,
        1.0,
        None,
    );
    let portage_bypassed_falls = nav_dist[river.idx(12, 16)] >= INF_COST;

    // Gate R4-C
    let (high_t, pair_n, g1, g20, sp_peak, sp_after) = run_physarum_fixture();

    // Gate R4-D
    let price_grid = Grid {
        tile_id: 20,
        w: 24,
        h: 12,
        cell_m: 5000.0,
        elev: vec![0.0; 24 * 12],
        phi: vec![1.0; 24 * 12],
        river_q: vec![0.0; 24 * 12],
    };
    let sources_no_dep = [
        MaterialSource { cell: price_grid.idx(2, 6), id: 1, base_extract_cost: 12.0, reserve: 100.0, extracted: 95.0 },
        MaterialSource { cell: price_grid.idx(18, 6), id: 2, base_extract_cost: 14.5, reserve: 100.0, extracted: 5.0 },
    ];
    let (p_pre, s_no_dep) = compute_material_price_field(&price_grid, &sources_no_dep, 0.0025, Mode::Cart, Era::PreIndustrial, 0.0);
    let (p_rail, _) = compute_material_price_field(&price_grid, &sources_no_dep, 0.0007, Mode::Rail, Era::IndustrialRail, 0.0);
    let (_, s_with_dep) = compute_material_price_field(&price_grid, &sources_no_dep, 0.0025, Mode::Cart, Era::PreIndustrial, 2.2);
    let target_cell = price_grid.idx(22, 6);
    let share_1 = |tags: &[Option<u64>]| -> f64 {
        let tot = tags.iter().filter(|t| t.is_some()).count() as f64;
        let c1 = tags.iter().filter(|&&t| t == Some(1)).count() as f64;
        c1 / tot.max(1.0)
    };

    // Gate R4-E: 2-tile portal seam + flat-plain hash
    let make_half = |tid: u64, offset_x: usize| {
        let (w, h) = (12, 12);
        let mut elev = vec![0.0; w * h];
        for y in 0..h {
            for x in 0..w {
                let gx = (x + offset_x) as f64;
                let gy = y as f64;
                elev[y * w + x] = 20.0 * libm::sin(gx * 0.25) * libm::cos(gy * 0.22);
            }
        }
        Grid { tile_id: tid, w, h, cell_m: 100.0, elev, phi: vec![1.0; w * h], river_q: vec![0.0; w * h] }
    };
    let ta = make_half(10, 0);
    let tb = make_half(11, 12);
    let stitched = stitch_two_tiles(&ta, &tb);
    let (portal_c, _) = two_tile_portal_route(&ta, &tb, ta.idx(2, 5), tb.idx(9, 7), Mode::Cart, Era::PreIndustrial);
    let (ref_d, _, _) = multi_source_dijkstra(&stitched, &[(stitched.idx(2, 5), 0, 10)], Mode::Cart, Era::PreIndustrial, 1.0, None);
    let ref_c = ref_d[stitched.idx(21, 7)];
    let seam_portal_rel_err_pct = 100.0 * ((portal_c as f64 - ref_c as f64).abs() / (ref_c as f64).max(1.0));

    let flat = Grid { tile_id: 99, w: 12, h: 12, cell_m: 100.0, elev: vec![0.0; 144], phi: vec![1.0; 144], river_q: vec![0.0; 144] };
    let (fd, fp, _) = multi_source_dijkstra(&flat, &[(0, 0, 1), (11, 0, 2)], Mode::Foot, Era::PreIndustrial, 1.0, None);
    let mut h = blake3::Hasher::new();
    for d in &fd {
        h.update(&d.to_le_bytes());
    }
    for p in &fp {
        h.update(&p.unwrap_or(usize::MAX).to_le_bytes());
    }

    R4Report {
        foot_max_grade,
        cart_max_grade,
        rail_max_grade,
        gravity_cost_038_100_200: [c038, c100, c200],
        river_cross_y,
        portage_bypassed_falls,
        physarum_high_tier: high_t,
        physarum_pairwise: pair_n,
        gini_epoch1: g1,
        gini_epoch20: g20,
        spur_tier_peak: sp_peak,
        spur_tier_after_depletion: sp_after,
        iron_price_pre_vs_rail: (p_pre[target_cell], p_rail[target_cell]),
        monopoly_share_no_dep: share_1(&s_no_dep),
        monopoly_share_with_dep: share_1(&s_with_dep),
        seam_portal_rel_err_pct,
        flat_plain_blake3: blake3_hex(h.finalize().as_bytes()),
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn gate_r4_a_grade_ceiling_and_switchbacks() {
        let rep = run_r4_diagnostics();
        assert!(rep.foot_max_grade > rep.cart_max_grade, "foot should cross steeper ridge than cart");
        assert!(rep.cart_max_grade <= 0.16, "cart exceeded safe pass grade: {}", rep.cart_max_grade);
        assert!(rep.rail_max_grade <= rep.cart_max_grade, "rail must seek gentler grades than cart");
        assert!(
            rep.gravity_cost_038_100_200[0] < rep.gravity_cost_038_100_200[1]
                && rep.gravity_cost_038_100_200[1] < rep.gravity_cost_038_100_200[2],
            "gravity cost scaling failed: {:?}",
            rep.gravity_cost_038_100_200
        );
    }

    #[test]
    fn gate_r4_b_bridge_narrowing_and_portage() {
        let rep = run_r4_diagnostics();
        assert!(rep.river_cross_y <= 9, "road should divert north to narrow gorge (q=18), crossed at y={}", rep.river_cross_y);
        assert!(rep.portage_bypassed_falls, "river navigation must block at 18% waterfall, forcing land portage");
    }

    #[test]
    fn gate_r4_c_physarum_network_convergence() {
        let rep = run_r4_diagnostics();
        assert!(
            rep.physarum_high_tier > 0 && rep.physarum_high_tier < rep.physarum_pairwise,
            "expected trunk consolidation: high_tier={}, pairwise={}",
            rep.physarum_high_tier,
            rep.physarum_pairwise
        );
        assert!(
            rep.gini_epoch20 >= rep.gini_epoch1,
            "flux concentration Gini should hold or rise: e1={:.3}, e20={:.3}",
            rep.gini_epoch1,
            rep.gini_epoch20
        );
        assert!(
            rep.spur_tier_after_depletion < rep.spur_tier_peak,
            "depleted mine spur must slowly decay: peak={:.2}, after={:.2}",
            rep.spur_tier_peak,
            rep.spur_tier_after_depletion
        );
    }

    #[test]
    fn gate_r4_d_material_price_tensor_and_depletion() {
        let rep = run_r4_diagnostics();
        let minehead = 14.5;
        let pre_transport = rep.iron_price_pre_vs_rail.0 - minehead;
        let rail_transport = rep.iron_price_pre_vs_rail.1 - minehead;
        assert!(
            rail_transport < pre_transport * 0.10,
            "rail should collapse distant iron transport component >10x: pre_tr={pre_transport:.2}, rail_tr={rail_transport:.2}"
        );
        assert!(
            rep.iron_price_pre_vs_rail.1 < rep.iron_price_pre_vs_rail.0 * 0.35,
            "rail should slash landed distant iron price: pre={:.2}, rail={:.2}",
            rep.iron_price_pre_vs_rail.0,
            rep.iron_price_pre_vs_rail.1
        );
        assert!(
            rep.monopoly_share_with_dep < rep.monopoly_share_no_dep,
            "soft depletion guard must reduce single-mine catchment dominance: no_dep={:.2}, with_dep={:.2}",
            rep.monopoly_share_no_dep,
            rep.monopoly_share_with_dep
        );
    }

    #[test]
    fn gate_r4_e_determinism_and_seam_continuity() {
        let flat = Grid { tile_id: 99, w: 12, h: 12, cell_m: 100.0, elev: vec![0.0; 144], phi: vec![1.0; 144], river_q: vec![0.0; 144] };
        let (d1, p1, s1) = multi_source_dijkstra(&flat, &[(0, 0, 1), (11, 0, 2)], Mode::Foot, Era::PreIndustrial, 1.0, None);
        let (d2, p2, s2) = multi_source_dijkstra(&flat, &[(11, 0, 2), (0, 0, 1)], Mode::Foot, Era::PreIndustrial, 1.0, None);
        assert_eq!(d1, d2);
        assert_eq!(p1, p2);
        assert_eq!(s1, s2);

        let rep = run_r4_diagnostics();
        assert!(
            rep.seam_portal_rel_err_pct < 5.0,
            "2-tile portal seam error too high: {:.3}%",
            rep.seam_portal_rel_err_pct
        );
    }
}
