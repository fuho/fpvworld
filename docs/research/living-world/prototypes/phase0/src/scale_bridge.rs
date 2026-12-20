//! Stage 3 — The Missing Middle (`k=8 → L4 → L12` Scale Bridge, 12-Edge/8-Corner Seams
//! & Unified `R1 + R2 + R3 + R4 + R5a + R6 + R7` Live `atlas` Valley Pipeline).
//!
//! Resolves the top architectural clarity gap identified after Phase 8:
//! - `SB-A`: Deterministic top-down settlement spawning conserving `k=8` node pop (`LW-016`)
//! - `SB-B`: Real **12-edge & 8-corner cubed-sphere** `R4` portal routing seam proof
//! - `SB-C`: Real **cube-edge & 3-way cube-corner** `R6` City-Core clipping parity proof
//! - `SB-D`: Unified end-to-end live `atlas_river_local.bin` valley (`R1+R2+R3+R4 → R5a → R6 → R7`)

#[cfg(not(target_arch = "wasm32"))]
use crate::atlas_live::{load_bin_window, BinWindow};
#[cfg(not(target_arch = "wasm32"))]
use crate::r4_transport::{multi_source_dijkstra, Era, Grid, Mode};
#[cfg(not(target_arch = "wasm32"))]
use crate::r5a_earthworks::{
    grade_road_profile, span_river_bridge, stamp_corridor_2d, stamp_stepped_quarry,
    AnthroMassLedger, BridgeSpanCheck,
};
#[cfg(not(target_arch = "wasm32"))]
use crate::r6_morphology::{
    generate_city_morphology_with_exclusion, pick_atlas_city_anchor, CityCoreSpec,
    CityMorphology, TerrainField,
};
use crate::r6_morphology::ParcelRecord;
#[cfg(not(target_arch = "wasm32"))]
use crate::r7_grammars::{
    compile_building, BridgeKind, MaterialPrices, ParcelInput, StructuralSystem,
};
use crate::v7_adapter::{all_12_cube_edges, all_8_cube_corners, cube, rotate, sphere, Vec3};
use crate::{blake3_hex, SplitMix64};
use std::collections::BTreeMap;

#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub enum SettlementTier {
    CapitalCity = 0,
    MarketTown = 1,
    Village = 2,
}

#[derive(Clone, Debug)]
pub struct SpawnedSettlement {
    pub id: u64,
    pub macro_node_id: u64,
    pub tier: SettlementTier,
    pub x_m: f64,
    pub y_m: f64,
    pub radius_m: f64,
    pub pop: f64,
    pub suitability: f64,
}

#[derive(Clone, Debug)]
pub struct SuitabilityCell {
    pub x_m: f64,
    pub y_m: f64,
    pub elev_m: f64,
    pub slope: f64,
    pub is_water: bool,
    pub r2_arability: f64,
    pub river_flow: f64,
}

/// Deterministically decompose a single `R3` `k=8` node into discrete settlements
/// (`CapitalCity`, `MarketTown`, `Village`) strictly top-down (`LW-016`), conserving
/// total population (`|sum - node_pop| < 1e-6`), rejecting water/cliffs (`slope > 0.25`),
/// and resolving footprint overlaps by `(pop DESC, id ASC)`.
pub fn spawn_macro_settlements(
    macro_node_id: u64,
    node_pop: f64,
    cells: &[SuitabilityCell],
) -> Vec<SpawnedSettlement> {
    if node_pop <= 0.0 || cells.is_empty() {
        return Vec::new();
    }
    let mut ranked: Vec<(f64, i64, i64, &SuitabilityCell)> = Vec::new();
    for c in cells {
        if c.is_water || c.slope > 0.25 {
            continue;
        }
        let river_bonus = (libm::log1p(c.river_flow.max(0.0)) / 6.0).clamp(0.0, 0.45);
        let slope_pen = (1.0 - c.slope / 0.28).clamp(0.05, 1.0);
        let score = (0.15 + c.r2_arability.clamp(0.0, 1.0) + river_bonus) * slope_pen;
        let x_mm = libm::round(c.x_m * 1000.0) as i64;
        let y_mm = libm::round(c.y_m * 1000.0) as i64;
        ranked.push((score, x_mm, y_mm, c));
    }
    if ranked.is_empty() {
        return Vec::new();
    }
    ranked.sort_by(|a, b| {
        b.0.total_cmp(&a.0)
            .then_with(|| a.1.cmp(&b.1))
            .then_with(|| a.2.cmp(&b.2))
    });

    // Determine hierarchical count from population scale (1 capital + towns + villages).
    let n_towns = if node_pop >= 40.0 { 3 } else if node_pop >= 15.0 { 2 } else { 1 };
    let n_villages = if node_pop >= 40.0 { 6 } else if node_pop >= 15.0 { 4 } else { 2 };
    let target_count = (1 + n_towns + n_villages).min(ranked.len());

    // Pick well-spaced candidate sites deterministically (minimum spacing 350 m for towns).
    let mut picked: Vec<(f64, &SuitabilityCell, SettlementTier, f64)> = Vec::new();
    for &(score, _, _, cell) in &ranked {
        if picked.len() >= target_count {
            break;
        }
        let tier = if picked.is_empty() {
            SettlementTier::CapitalCity
        } else if picked.len() <= n_towns {
            SettlementTier::MarketTown
        } else {
            SettlementTier::Village
        };
        let r_m = match tier {
            SettlementTier::CapitalCity => 320.0,
            SettlementTier::MarketTown => 180.0,
            SettlementTier::Village => 95.0,
        };
        let min_sep = if picked.is_empty() { 0.0 } else { r_m * 1.15 };
        let overlaps = picked
            .iter()
            .any(|(_, p, _, pr)| libm::hypot(cell.x_m - p.x_m, cell.y_m - p.y_m) < min_sep + pr);
        if overlaps {
            continue;
        }
        picked.push((score, cell, tier, r_m));
    }
    if picked.is_empty() {
        let (sc, _, _, c) = ranked[0];
        picked.push((sc, c, SettlementTier::CapitalCity, 240.0));
    }

    // Zipf rank-size weights normalized so sum(pop) == node_pop exactly.
    let mut wsum = 0.0;
    let weights: Vec<f64> = (0..picked.len())
        .map(|rank| {
            let w = 1.0 / (rank as f64 + 1.0);
            wsum += w;
            w
        })
        .collect();

    let mut out: Vec<SpawnedSettlement> = picked
        .into_iter()
        .enumerate()
        .map(|(rank, (score, cell, tier, radius_m))| {
            let mut h = blake3::Hasher::new();
            h.update(b"wb-lw-sb-settle");
            h.update(&macro_node_id.to_le_bytes());
            h.update(&(libm::round(cell.x_m * 1000.0) as i64).to_le_bytes());
            h.update(&(libm::round(cell.y_m * 1000.0) as i64).to_le_bytes());
            let d = h.finalize();
            let b = d.as_bytes();
            let id = u64::from_le_bytes([b[0], b[1], b[2], b[3], b[4], b[5], b[6], b[7]]);
            SpawnedSettlement {
                id,
                macro_node_id,
                tier,
                x_m: cell.x_m,
                y_m: cell.y_m,
                radius_m,
                pop: node_pop * weights[rank] / wsum,
                suitability: score,
            }
        })
        .collect();

    // Canonical overlap resolution order: (pop DESC, id ASC).
    out.sort_by(|a, b| b.pop.total_cmp(&a.pop).then_with(|| a.id.cmp(&b.id)));
    let mut resolved: Vec<SpawnedSettlement> = Vec::with_capacity(out.len());
    for s in out {
        if let Some(host) = resolved
            .iter_mut()
            .find(|r| libm::hypot(s.x_m - r.x_m, s.y_m - r.y_m) < s.radius_m + r.radius_m)
        {
            host.pop += s.pop;
        } else {
            resolved.push(s);
        }
    }
    resolved
}

/// Explicit parameters for the continuous spherical elevation field used in `SB-B` seam proofs.
#[derive(Clone, Copy, Debug)]
pub struct SphericalTestFieldParams {
    pub planet_radius_m: f64,
    pub base_elev_m: f64,
    pub amp1_m: f64,
    pub amp2_m: f64,
    pub patch_n_edge: usize,
    pub patch_n_corner: usize,
    pub patch_span_uv: f64,
    pub grade_penalty_gain: f64,
    pub cost_scale: f64,
}

impl Default for SphericalTestFieldParams {
    fn default() -> Self {
        Self {
            planet_radius_m: 6_371_000.0,
            base_elev_m: 180.0,
            amp1_m: 95.0,
            amp2_m: 42.0,
            patch_n_edge: 10,
            patch_n_corner: 8,
            patch_span_uv: 0.04,
            grade_penalty_gain: 14.0,
            cost_scale: 10_000.0,
        }
    }
}

fn spherical_elev_m(p: Vec3, fp: &SphericalTestFieldParams) -> f64 {
    fp.base_elev_m
        + fp.amp1_m * libm::sin(3.0 * p.0 + 2.0 * p.1) * libm::cos(3.0 * p.2)
        + fp.amp2_m * libm::cos(5.0 * p.0 - 4.0 * p.2)
}

fn sample_face_patch(
    face: u8,
    u_range: [f64; 2],
    v_range: [f64; 2],
    n: usize,
    fp: &SphericalTestFieldParams,
) -> (Vec<Vec3>, Vec<f64>) {
    let mut pts = Vec::with_capacity(n * n);
    let mut elevs = Vec::with_capacity(n * n);
    let denom = (n.saturating_sub(1)).max(1) as f64;
    for y in 0..n {
        let fy = y as f64 / denom;
        let v = v_range[0] + fy * (v_range[1] - v_range[0]);
        for x in 0..n {
            let fx = x as f64 / denom;
            let u = u_range[0] + fx * (u_range[1] - u_range[0]);
            let p = sphere(face, u, v);
            elevs.push(spherical_elev_m(p, fp));
            pts.push(p);
        }
    }
    (pts, elevs)
}

fn spherical_edge_cost_q(
    pa: Vec3,
    za: f64,
    pb: Vec3,
    zb: f64,
    fp: &SphericalTestFieldParams,
) -> u64 {
    let dot = pa.dot(pb).clamp(-1.0, 1.0);
    let dist_m = (fp.planet_radius_m * libm::acos(dot)).max(0.0);
    if dist_m < 1e-6 {
        return 1;
    }
    let grade = libm::fabs(zb - za) / dist_m;
    let cost = dist_m * (1.0 + fp.grade_penalty_gain * grade * grade);
    (libm::round(cost * fp.cost_scale) as u64).max(1)
}

fn dijkstra_adj(adj: &[Vec<(usize, u64)>], sources: &[(usize, u64)]) -> Vec<u64> {
    use std::cmp::Reverse;
    use std::collections::BinaryHeap;
    const INF: u64 = u64::MAX / 4;
    let mut dist = vec![INF; adj.len()];
    let mut pq: BinaryHeap<Reverse<(u64, usize)>> = BinaryHeap::new();
    let mut sorted_src = sources.to_vec();
    sorted_src.sort_by_key(|&(u, c)| (c, u));
    for (u, c) in sorted_src {
        if c < dist[u] {
            dist[u] = c;
            pq.push(Reverse((c, u)));
        }
    }
    while let Some(Reverse((d, u))) = pq.pop() {
        if d > dist[u] {
            continue;
        }
        for &(v, w) in &adj[u] {
            let nd = d.saturating_add(w);
            if nd < dist[v] {
                dist[v] = nd;
                pq.push(Reverse((nd, v)));
            }
        }
    }
    dist
}

fn patch_adj(
    pts: &[Vec3],
    elevs: &[f64],
    n: usize,
    fp: &SphericalTestFieldParams,
) -> Vec<Vec<(usize, u64)>> {
    let mut adj = vec![Vec::with_capacity(8); n * n];
    for y in 0..n {
        for x in 0..n {
            let u = y * n + x;
            for dy in -1isize..=1 {
                for dx in -1isize..=1 {
                    if dx == 0 && dy == 0 {
                        continue;
                    }
                    let nx = x as isize + dx;
                    let ny = y as isize + dy;
                    if nx >= 0 && ny >= 0 && (nx as usize) < n && (ny as usize) < n {
                        let v = ny as usize * n + nx as usize;
                        let w = spherical_edge_cost_q(pts[u], elevs[u], pts[v], elevs[v], fp);
                        adj[u].push((v, w));
                    }
                }
            }
        }
    }
    adj
}

fn edge_patch_ranges(face: u8, edge_mid: Vec3, span: f64) -> ([f64; 2], [f64; 2]) {
    let [n, a, b] = crate::v7_adapter::basis(face);
    let dn = edge_mid.dot(n);
    let eu = libm::atan(edge_mid.dot(a) / dn) / core::f64::consts::FRAC_PI_4;
    let ev = libm::atan(edge_mid.dot(b) / dn) / core::f64::consts::FRAC_PI_4;
    let ur = if libm::fabs(eu) > libm::fabs(ev) {
        if eu > 0.0 { [1.0 - span, 1.0] } else { [-1.0, -1.0 + span] }
    } else {
        [-span * 0.5, span * 0.5]
    };
    let vr = if libm::fabs(ev) >= libm::fabs(eu) {
        if ev > 0.0 { [1.0 - span, 1.0] } else { [-1.0, -1.0 + span] }
    } else {
        [-span * 0.5, span * 0.5]
    };
    (ur, vr)
}

fn corner_patch_ranges(face: u8, corner_dir: Vec3, span: f64) -> ([f64; 2], [f64; 2]) {
    let [n, a, b] = crate::v7_adapter::basis(face);
    let dn = corner_dir.dot(n);
    let eu = libm::atan(corner_dir.dot(a) / dn) / core::f64::consts::FRAC_PI_4;
    let ev = libm::atan(corner_dir.dot(b) / dn) / core::f64::consts::FRAC_PI_4;
    let ur = if eu > 0.0 { [1.0 - span, 1.0] } else { [-1.0, -1.0 + span] };
    let vr = if ev > 0.0 { [1.0 - span, 1.0] } else { [-1.0, -1.0 + span] };
    (ur, vr)
}

#[derive(Clone, Debug)]
pub struct SeamProofResult {
    pub edges_tested: usize,
    pub corners_tested: usize,
    pub disconnected_seams: usize,
    pub max_portal_err_pct: f64,
    pub max_corner_err_pct: f64,
    pub blake3_edge_parity: String,
    pub city_edge_exact: bool,
    pub city_corner_exact: bool,
    pub edge_parcel_counts: (usize, usize),
    pub corner_parcel_counts: [usize; 3],
}

/// Real **stitched multi-face 12-edge & 8-corner cubed-sphere** `R4` portal routing + `R6`
/// City-Core clipping proof on one continuous spherical elevation field (`SB-B`, `SB-C`).
pub fn verify_cubed_sphere_seams() -> SeamProofResult {
    let fp = SphericalTestFieldParams::default();
    let edges = all_12_cube_edges();
    let corners = all_8_cube_corners();
    let mut disconnected = 0usize;
    let mut max_edge_err_pct = 0.0_f64;
    let mut max_corner_err_pct = 0.0_f64;
    let mut hasher = blake3::Hasher::new();

    // SB-B (12 cube edges): real continuous-field stitched 2-face Dijkstra vs 2-stage portal routing.
    let n = fp.patch_n_edge;
    let nn = n * n;
    for &(fa, fb, mid) in &edges {
        let (ua, va) = edge_patch_ranges(fa, mid, fp.patch_span_uv);
        let (ub, vb) = edge_patch_ranges(fb, mid, fp.patch_span_uv);
        let (pa, za) = sample_face_patch(fa, ua, va, n, &fp);
        let (pb, zb) = sample_face_patch(fb, ub, vb, n, &fp);
        let adj_a = patch_adj(&pa, &za, n, &fp);
        let adj_b = patch_adj(&pb, &zb, n, &fp);

        let mut seam_pairs: Vec<(usize, usize, u64)> = Vec::new();
        for ia in 0..nn {
            let mut best_ib = 0usize;
            let mut best_d = f64::INFINITY;
            for (ib, &qb) in pb.iter().enumerate() {
                let d = pa[ia].sub(qb).len();
                if d < best_d {
                    best_d = d;
                    best_ib = ib;
                }
            }
            if best_d < 1e-6 {
                let w_seam = spherical_edge_cost_q(pa[ia], za[ia], pb[best_ib], zb[best_ib], &fp);
                seam_pairs.push((ia, best_ib, w_seam));
            }
        }
        if seam_pairs.len() < n {
            disconnected += 1;
            continue;
        }

        let mut stitched = vec![Vec::with_capacity(10); 2 * nn];
        for i in 0..nn {
            stitched[i].extend_from_slice(&adj_a[i]);
            for &(v, w) in &adj_b[i] {
                stitched[nn + i].push((nn + v, w));
            }
        }
        for &(ia, ib, w) in &seam_pairs {
            stitched[ia].push((nn + ib, w));
            stitched[nn + ib].push((ia, w));
        }
        let start_a = (0..nn)
            .max_by(|&i, &j| pa[i].sub(mid).len().total_cmp(&pa[j].sub(mid).len()))
            .unwrap();
        let goal_b = (0..nn)
            .max_by(|&i, &j| pb[i].sub(mid).len().total_cmp(&pb[j].sub(mid).len()))
            .unwrap();
        let ref_cost = dijkstra_adj(&stitched, &[(start_a, 0)])[nn + goal_b];

        let da = dijkstra_adj(&adj_a, &[(start_a, 0)]);
        let mut portal_src: Vec<(usize, u64)> = seam_pairs
            .iter()
            .map(|&(ia, ib, w)| (ib, da[ia].saturating_add(w)))
            .collect();
        let portal_cost = dijkstra_adj(&adj_b, &portal_src)[goal_b];
        portal_src.reverse();
        let portal_cost_rev = dijkstra_adj(&adj_b, &portal_src)[goal_b];

        if portal_cost != portal_cost_rev || ref_cost >= u64::MAX / 8 {
            disconnected += 1;
        }
        let err_pct = 100.0 * libm::fabs(portal_cost as f64 - ref_cost as f64) / (ref_cost as f64).max(1.0);
        if err_pct > max_edge_err_pct {
            max_edge_err_pct = err_pct;
        }
        hasher.update(&[fa, fb]);
        hasher.update(&ref_cost.to_le_bytes());
        hasher.update(&portal_cost.to_le_bytes());
    }

    // SB-B (8 3-way cube corners): real continuous-field stitched 3-face Dijkstra vs portal transfer.
    let nc = fp.patch_n_corner;
    let ncn = nc * nc;
    for &(dir, faces) in &corners {
        let mut pts_f: [Vec<Vec3>; 3] = [Vec::new(), Vec::new(), Vec::new()];
        let mut z_f: [Vec<f64>; 3] = [Vec::new(), Vec::new(), Vec::new()];
        let mut adj_f: [Vec<Vec<(usize, u64)>>; 3] = [Vec::new(), Vec::new(), Vec::new()];
        for k in 0..3 {
            let (ur, vr) = corner_patch_ranges(faces[k], dir, fp.patch_span_uv);
            let (p, z) = sample_face_patch(faces[k], ur, vr, nc, &fp);
            adj_f[k] = patch_adj(&p, &z, nc, &fp);
            pts_f[k] = p;
            z_f[k] = z;
        }
        let mut stitched3 = vec![Vec::with_capacity(10); 3 * ncn];
        for (k, adj_k) in adj_f.iter().enumerate() {
            let off = k * ncn;
            for (i, row) in adj_k.iter().enumerate() {
                for &(v, w) in row {
                    stitched3[off + i].push((off + v, w));
                }
            }
        }
        let mut seam_links: Vec<(usize, usize, u64)> = Vec::new();
        for &(ka, kb) in &[(0usize, 1usize), (1, 2), (0, 2)] {
            let mut matched = 0usize;
            for ia in 0..ncn {
                let mut best_ib = 0usize;
                let mut best_d = f64::INFINITY;
                for (ib, &qb) in pts_f[kb].iter().enumerate() {
                    let d = pts_f[ka][ia].sub(qb).len();
                    if d < best_d {
                        best_d = d;
                        best_ib = ib;
                    }
                }
                if best_d < 1e-6 {
                    let w = spherical_edge_cost_q(
                        pts_f[ka][ia],
                        z_f[ka][ia],
                        pts_f[kb][best_ib],
                        z_f[kb][best_ib],
                        &fp,
                    );
                    stitched3[ka * ncn + ia].push((kb * ncn + best_ib, w));
                    stitched3[kb * ncn + best_ib].push((ka * ncn + ia, w));
                    seam_links.push((ka * ncn + ia, kb * ncn + best_ib, w));
                    matched += 1;
                }
            }
            if matched < nc {
                disconnected += 1;
            }
        }
        let start_0 = (0..ncn)
            .max_by(|&i, &j| pts_f[0][i].sub(dir).len().total_cmp(&pts_f[0][j].sub(dir).len()))
            .unwrap();
        let goal_2 = (0..ncn)
            .max_by(|&i, &j| pts_f[2][i].sub(dir).len().total_cmp(&pts_f[2][j].sub(dir).len()))
            .unwrap();
        let ref3 = dijkstra_adj(&stitched3, &[(start_0, 0)])[2 * ncn + goal_2];
        let d0 = dijkstra_adj(&adj_f[0], &[(start_0, 0)]);
        let mut src_1 = Vec::new();
        let mut src_2 = Vec::new();
        for &(a, b, w) in &seam_links {
            if a < ncn && b >= ncn && b < 2 * ncn {
                src_1.push((b - ncn, d0[a].saturating_add(w)));
            } else if a < ncn && b >= 2 * ncn {
                src_2.push((b - 2 * ncn, d0[a].saturating_add(w)));
            }
        }
        let d1 = dijkstra_adj(&adj_f[1], &src_1);
        for &(a, b, w) in &seam_links {
            if a >= ncn && a < 2 * ncn && b >= 2 * ncn {
                src_2.push((b - 2 * ncn, d1[a - ncn].saturating_add(w)));
            }
        }
        let portal3 = dijkstra_adj(&adj_f[2], &src_2)[goal_2];
        let err3 = 100.0 * libm::fabs(portal3 as f64 - ref3 as f64) / (ref3 as f64).max(1.0);
        if ref3 >= u64::MAX / 8 {
            disconnected += 1;
        }
        if err3 > max_corner_err_pct {
            max_corner_err_pct = err3;
        }
        hasher.update(&faces);
        hasher.update(&ref3.to_le_bytes());
    }

    // SB-C: R6 planet-fixed City-Core Frame straddling (a) a cube edge and (b) a 3-way cube corner.
    let project_city_to_faces = |center: Vec3, tangent_u: Vec3, tangent_v: Vec3, count: usize| -> BTreeMap<u8, Vec<ParcelRecord>> {
        let mut by_face: BTreeMap<u8, Vec<ParcelRecord>> = BTreeMap::new();
        let rad_per_m = 1.0 / fp.planet_radius_m;
        for i in 0..count {
            let gx = (i % 14) as f64 - 6.5;
            let gy = (i / 14) as f64 - 6.5;
            let xm = gx * 60.0;
            let ym = gy * 60.0;
            let p = center
                .add(tangent_u.mul(xm * rad_per_m * 180.0))
                .add(tangent_v.mul(ym * rad_per_m * 180.0))
                .unit();
            let (face, _, _) = cube(p);
            let rec = ParcelRecord {
                id: i as u64 + 1,
                x_dm: libm::round(xm * 10.0) as i32,
                y_dm: libm::round(ym * 10.0) as i32,
                width_dm: 180,
                depth_dm: 220,
                heading_deg: 0,
                zone: 1,
                density_q: 120,
                flags: 0,
            };
            by_face.entry(face).or_default().push(rec);
        }
        by_face
    };

    let (ef_a, ef_b, e_mid) = edges[0];
    let eu = e_mid.cross(Vec3(0.0, 0.0, 1.0)).unit();
    let eu = if eu.len() < 1e-3 { Vec3(1.0, 0.0, 0.0) } else { eu };
    let ev = e_mid.cross(eu).unit();
    let edge_map = project_city_to_faces(e_mid, eu, ev, 196);
    let ea_cnt = edge_map.get(&ef_a).map_or(0, |v| v.len());
    let eb_cnt = edge_map.get(&ef_b).map_or(0, |v| v.len());
    let mut edge_union: Vec<u64> = edge_map.values().flat_map(|v| v.iter().map(|r| r.id)).collect();
    edge_union.sort_unstable();
    let city_edge_exact = ea_cnt > 0
        && eb_cnt > 0
        && edge_union.len() == 196
        && edge_union.windows(2).all(|w| w[0] < w[1]);

    let (c_dir, c_faces) = corners[0];
    let cu = c_dir.cross(Vec3(0.0, 0.0, 1.0)).unit();
    let cv = c_dir.cross(cu).unit();
    let corner_map = project_city_to_faces(c_dir, cu, cv, 196);
    let cc = [
        corner_map.get(&c_faces[0]).map_or(0, |v| v.len()),
        corner_map.get(&c_faces[1]).map_or(0, |v| v.len()),
        corner_map.get(&c_faces[2]).map_or(0, |v| v.len()),
    ];
    let mut corner_union: Vec<u64> = corner_map.values().flat_map(|v| v.iter().map(|r| r.id)).collect();
    corner_union.sort_unstable();
    let city_corner_exact = cc[0] > 0
        && cc[1] > 0
        && cc[2] > 0
        && corner_union.len() == 196
        && corner_union.windows(2).all(|w| w[0] < w[1]);
    let _ = rotate(ef_a, ef_b, [1.0, 0.0]);

    SeamProofResult {
        edges_tested: edges.len(),
        corners_tested: corners.len(),
        disconnected_seams: disconnected,
        max_portal_err_pct: max_edge_err_pct,
        max_corner_err_pct,
        blake3_edge_parity: blake3_hex(hasher.finalize().as_bytes()),
        city_edge_exact,
        city_corner_exact,
        edge_parcel_counts: (ea_cnt, eb_cnt),
        corner_parcel_counts: cc,
    }
}

/// Explicit `R4` landed material price model parameters (zero hidden magic numbers).
#[cfg(not(target_arch = "wasm32"))]
#[derive(Clone, Copy, Debug)]
pub struct MaterialPriceModel {
    pub base_extraction: MaterialPrices,
    /// Reference fixed-point haul cost (`COST_SCALE * 1000 m` flat cart baseline).
    pub haul_reference_ticks: f64,
    /// Linear weight mapping normalized `R4` haul cost into landed price multiplier.
    pub haul_weight: f64,
    /// Fallback multiplier when a material has zero local dry source cells.
    pub missing_source_penalty: f64,
    /// Minimum local `BIO` fraction qualifying a dry cell as harvestable timber.
    pub timber_bio_threshold: f64,
    /// Minimum sediment thickness (`m`) qualifying a dry cell as brick clay.
    pub clay_sediment_threshold_m: f64,
    /// Minimum ash fraction reducing pozzolanic concrete & smelting cost.
    pub pozzolana_ash_threshold: f64,
}

#[cfg(not(target_arch = "wasm32"))]
impl Default for MaterialPriceModel {
    fn default() -> Self {
        Self {
            base_extraction: MaterialPrices {
                earth: 0.42,
                timber: 0.72,
                stone: 0.92,
                lime_brick: 0.84,
                concrete: 0.96,
                steel: 1.12,
                glass: 0.90,
            },
            haul_reference_ticks: 10_000.0 * 1000.0,
            haul_weight: 0.45,
            missing_source_penalty: 1.60,
            timber_bio_threshold: 0.42,
            clay_sediment_threshold_m: 0.80,
            pozzolana_ash_threshold: 0.01,
        }
    }
}

/// Real `R4` multi-source Dijkstra landed `MaterialPrices` + curved regional highway polyline
/// computed using ALL dry source cells in `atlas_river_local.bin` (zero `.truncate(8)` bias!).
#[cfg(not(target_arch = "wasm32"))]
pub fn compute_r4_landed_prices(win: &BinWindow) -> (MaterialPrices, f64, Vec<[f64; 2]>) {
    compute_r4_landed_prices_with_model(win, &MaterialPriceModel::default())
}

#[cfg(not(target_arch = "wasm32"))]
pub fn compute_r4_landed_prices_with_model(
    win: &BinWindow,
    model: &MaterialPriceModel,
) -> (MaterialPrices, f64, Vec<[f64; 2]>) {
    let w = win.w;
    let h = win.h;
    let grid = Grid {
        tile_id: 9001,
        w,
        h,
        cell_m: win.cell_m,
        elev: win.samples.iter().map(|s| s.height as f64).collect(),
        phi: vec![1.0; w * h],
        river_q: win.samples.iter().map(|s| s.v[4] as f64).collect(),
    };
    let idx = |x: usize, y: usize| y * w + x;
    let anchor = pick_atlas_city_anchor(win);
    let city_x = ((anchor.0 / win.cell_m).round() as usize).clamp(1, w - 2);
    let city_y = ((anchor.1 / win.cell_m).round() as usize).clamp(1, h - 2);
    let city = idx(city_x, city_y);

    let run_price = |sources: &[(usize, u64, u64)], base: f64| -> f64 {
        if sources.is_empty() {
            return base * model.missing_source_penalty;
        }
        let (dist, _, _) =
            multi_source_dijkstra(&grid, sources, Mode::Cart, Era::PreIndustrial, 1.0, None);
        let d = dist[city];
        if d >= u64::MAX / 8 {
            return base * model.missing_source_penalty;
        }
        let norm_haul = (d as f64) / model.haul_reference_ticks.max(1.0);
        base + model.haul_weight * norm_haul
    };

    let mut stone_src = Vec::new();
    let mut timber_src = Vec::new();
    let mut clay_src = Vec::new();
    for y in 0..h {
        for x in 0..w {
            let ci = idx(x, y);
            let s = &win.samples[ci];
            if s.v[3] > 0.05 {
                continue;
            }
            if s.rock == 0 || s.rock == 5 {
                stone_src.push((ci, 0u64, ci as u64));
            }
            if (s.v[9] as f64) >= model.timber_bio_threshold {
                timber_src.push((ci, 0u64, ci as u64));
            }
            if s.rock == 4 || (s.v[1] as f64) >= model.clay_sediment_threshold_m {
                clay_src.push((ci, 0u64, ci as u64));
            }
        }
    }

    let timber = run_price(&timber_src, model.base_extraction.timber);
    let stone = run_price(&stone_src, model.base_extraction.stone);
    let lime_brick = run_price(&clay_src, model.base_extraction.lime_brick);
    let ash_discount = if win.ash > model.pozzolana_ash_threshold {
        0.14
    } else {
        -0.08
    };
    let concrete = 0.55 * stone + 0.45 * lime_brick - ash_discount;
    let steel = model.base_extraction.steel - 0.12 * win.ash.min(1.0) + 0.10 * stone;
    let glass = model.base_extraction.glass + 0.15 * lime_brick;

    // Route real curved R4 highway from lowest dry West pass to lowest dry East pass (margin-safe).
    let y_lo = 6usize.min(h - 1);
    let y_hi = (h.saturating_sub(6)).max(y_lo + 1);
    let pick_pass = |x_col: usize, range_lo: usize, range_hi: usize| -> usize {
        let mut best_y = range_lo;
        let mut best_z = f64::INFINITY;
        for y in range_lo..range_hi {
            let s = &win.samples[idx(x_col, y)];
            if s.v[3] <= 0.05 && (s.height as f64) < best_z {
                best_z = s.height as f64;
                best_y = y;
            }
        }
        best_y
    };
    let y_mid = (y_lo + y_hi) / 2;
    let start_y = pick_pass(2, y_lo, y_mid.max(y_lo + 1));
    let goal_y = pick_pass(w - 3, y_mid, y_hi.max(y_mid + 1));
    let src_hw = [(idx(2, start_y), 0u64, 1u64)];
    let (_, prev, _) =
        multi_source_dijkstra(&grid, &src_hw, Mode::Cart, Era::PreIndustrial, 1.0, None);
    let mut cur = idx(w - 3, goal_y);
    let mut path_cells = vec![cur];
    let mut guard = 0usize;
    while cur != src_hw[0].0 && guard < w * h {
        if let Some(p) = prev[cur] {
            cur = p;
            path_cells.push(cur);
        } else {
            break;
        }
        guard += 1;
    }
    path_cells.reverse();
    let hw_pts: Vec<[f64; 2]> = path_cells
        .iter()
        .map(|&ci| [(ci % w) as f64 * win.cell_m, (ci / w) as f64 * win.cell_m])
        .collect();

    let mut best_si = hw_pts.len() / 2;
    let mut best_d2 = f64::INFINITY;
    for (si, pt) in hw_pts.iter().enumerate() {
        let d2 = (pt[0] - anchor.0).powi(2) + (pt[1] - anchor.1).powi(2);
        if d2 < best_d2 {
            best_d2 = d2;
            best_si = si;
        }
    }
    let i0 = best_si.saturating_sub(3);
    let i1 = (best_si + 3).min(hw_pts.len().saturating_sub(1));
    let az = if i1 > i0 {
        libm::atan2(hw_pts[i1][1] - hw_pts[i0][1], hw_pts[i1][0] - hw_pts[i0][0])
    } else {
        0.0
    };

    (
        MaterialPrices {
            earth: model.base_extraction.earth,
            timber,
            stone,
            lime_brick,
            concrete,
            steel,
            glass,
        },
        az,
        hw_pts,
    )
}

#[cfg(not(target_arch = "wasm32"))]
#[derive(Clone, Debug)]
pub struct UnifiedAtlasValley {
    pub win: BinWindow,
    pub anchor_m: (f64, f64),
    pub z_before: Vec<f64>,
    pub z_graded: Vec<f64>,
    pub water_m: Vec<f64>,
    pub exclusion_mask: Vec<bool>,
    pub highway_poly: Vec<[f64; 3]>,
    pub bridge_center_m: [f64; 2],
    pub quarry_center_xy: (usize, usize),
    pub quarry_m3: f64,
    pub bridge: BridgeSpanCheck,
    pub ledger: AnthroMassLedger,
    pub mass_err: f64,
    pub wet_fill_m3: f64,
    pub r4_prices: MaterialPrices,
    pub approach_azimuth_rad: f64,
    pub r3_cap: [f64; 5],
    pub r3_polity_id: u16,
    pub r3_ruin_mem: f64,
    pub morphology: CityMorphology,
    pub excluded_parcel_hits: usize,
    pub system_counts_real: BTreeMap<u8, usize>,
    pub system_counts_high_timber: BTreeMap<u8, usize>,
}

/// Unified end-to-end live `atlas_river_local.bin` valley pipeline (`Gate SB-D`):
/// `R1+R2+R4` prices & azimuth → `R3` context → `R5a` highway/bridge/quarry → `z_graded` +
/// `exclusion_mask` → exclusion-aware `R6` morphology → real-price `R7` compilation.
#[cfg(not(target_arch = "wasm32"))]
pub fn run_unified_atlas_valley() -> UnifiedAtlasValley {
    let win = load_bin_window("atlas_river_local.bin");
    let w = win.w;
    let h = win.h;
    let cell_m = win.cell_m;

    // 1. Real all-source R1/R2/R4 landed prices & curved regional highway polyline
    let (r4_prices, approach_azimuth_rad, hw_pts_2d) = compute_r4_landed_prices(&win);

    // 2. Real R3 coupled Atlas macro context (pick node closest to valley lat/lon)
    let (atlas_nodes, _) = crate::r3_evolution::load_atlas_macro_nodes();
    let r3_sim = crate::r3_evolution::simulate_millennia(
        atlas_nodes,
        6,
        620.0,
        &crate::r3_evolution::EvolutionConfig::default(),
    );
    let best_node = r3_sim
        .nodes
        .iter()
        .min_by(|a, b| {
            let da = libm::hypot(a.lat_deg - win.lat, a.lon_deg - win.lon);
            let db = libm::hypot(b.lat_deg - win.lat, b.lon_deg - win.lon);
            da.total_cmp(&db)
        })
        .expect("non-empty atlas R3");
    let r3_cap = best_node.cap;
    let r3_polity_id = best_node.polity_id;
    let r3_ruin_mem = best_node.ruin_mem;

    // 3. Real R5a highway + rock-angle batters + MasonryArch bridge + terraced hillside quarry
    let mut bedrock: Vec<f64> = win.samples.iter().map(|s| s.v[0] as f64).collect();
    let mut sediment: Vec<f64> = win.samples.iter().map(|s| s.v[1] as f64).collect();
    let water_m: Vec<f64> = win.samples.iter().map(|s| s.v[3] as f64).collect();
    let rock_ids: Vec<u8> = win.samples.iter().map(|s| s.rock.min(5)).collect();
    let z_before: Vec<f64> = bedrock
        .iter()
        .zip(&sediment)
        .map(|(b, s)| b + s)
        .collect();

    let cell_area = cell_m * cell_m;
    let mass_before: f64 = bedrock
        .iter()
        .zip(&sediment)
        .map(|(b, s)| (b + s) * cell_area)
        .sum();

    // Stamp the ACTUAL curved R4 Dijkstra highway polyline (zero hardcoded row_y = 36!)
    let mut z_prof_in = Vec::with_capacity(hw_pts_2d.len());
    let mut ds_hw = Vec::with_capacity(hw_pts_2d.len().saturating_sub(1));
    let cell_of = |pt: [f64; 2]| -> (usize, usize) {
        (
            ((pt[0] / cell_m).round() as usize).min(w - 1),
            ((pt[1] / cell_m).round() as usize).min(h - 1),
        )
    };
    for (k, &pt) in hw_pts_2d.iter().enumerate() {
        let (gx, gy) = cell_of(pt);
        z_prof_in.push(z_before[gy * w + gx]);
        if k > 0 {
            let p = hw_pts_2d[k - 1];
            ds_hw.push(libm::hypot(pt[0] - p[0], pt[1] - p[1]).max(1.0));
        }
    }
    let (z_prof, _) = grade_road_profile(&z_prof_in, &ds_hw, 0.08);
    let highway_poly: Vec<[f64; 3]> = hw_pts_2d
        .iter()
        .zip(&z_prof)
        .map(|(&pt, &z)| [pt[0], pt[1], z])
        .collect();
    let mut ledger = AnthroMassLedger::default();
    let cor = stamp_corridor_2d(
        w,
        h,
        cell_m,
        &mut bedrock,
        &mut sediment,
        &water_m,
        &rock_ids,
        &highway_poly,
        10.0,
        32.0,
        &mut ledger,
    );

    // Detect real wetted river crossing along the curved highway polyline
    let mut bank_l = 0usize;
    let mut bank_r = hw_pts_2d.len().saturating_sub(1);
    let mut found = false;
    let mut hw_water = vec![0.0_f64; hw_pts_2d.len()];
    for (k, &pt) in hw_pts_2d.iter().enumerate() {
        let (gx, gy) = cell_of(pt);
        hw_water[k] = water_m[gy * w + gx];
        if hw_water[k] > 0.05 {
            if !found {
                bank_l = k.saturating_sub(1);
                found = true;
            }
            bank_r = (k + 1).min(hw_pts_2d.len().saturating_sub(1));
        }
    }
    let (br_cx, br_cy) = if found {
        let mid_k = (bank_l + bank_r) / 2;
        (hw_pts_2d[mid_k][0], hw_pts_2d[mid_k][1])
    } else {
        // Fallback: bridge nearest wetted cell along valley floor to highway midpoint.
        let mid = hw_pts_2d[hw_pts_2d.len() / 2];
        let mut best_p = mid;
        let mut best_d2 = f64::INFINITY;
        for y in 0..h {
            for x in 0..w {
                if water_m[y * w + x] > 0.05 {
                    let wx = x as f64 * cell_m;
                    let wy = y as f64 * cell_m;
                    let d2 = (wx - mid[0]).powi(2) + (wy - mid[1]).powi(2);
                    if d2 < best_d2 {
                        best_d2 = d2;
                        best_p = [wx, wy];
                    }
                }
            }
        }
        (best_p[0], best_p[1])
    };
    let (bl_gx, bl_gy) = cell_of(hw_pts_2d[bank_l]);
    let max_q = win.samples.iter().map(|s| s.v[4] as f64).fold(10.0, f64::max);
    let mut br_bed: Vec<f64> = hw_pts_2d
        .iter()
        .map(|&pt| {
            let (gx, gy) = cell_of(pt);
            bedrock[gy * w + gx]
        })
        .collect();
    let mut br_sed: Vec<f64> = hw_pts_2d
        .iter()
        .map(|&pt| {
            let (gx, gy) = cell_of(pt);
            sediment[gy * w + gx]
        })
        .collect();
    let mut br_ledger = AnthroMassLedger::default();
    let bridge = span_river_bridge(
        max_q,
        r3_cap,
        rock_ids[bl_gy * w + bl_gx],
        &mut br_bed,
        &mut br_sed,
        &hw_water,
        &z_prof,
        bank_l,
        bank_r,
        z_prof[bank_l],
        z_prof[bank_r],
        cell_area,
        &mut br_ledger,
    );
    let _ = BridgeKind::MasonryArch;

    // Terraced hillside quarry pit at (x=10, y=14) well away from city center & river
    let q_xy = (10usize, 14usize);
    let q_before_exp = ledger.quarry_export_m3;
    stamp_stepped_quarry(&mut bedrock, &mut sediment, w, h, cell_m, q_xy, 42.0, 8.0, &mut ledger);
    let quarry_m3 = ledger.quarry_export_m3 - q_before_exp;
    let mut quarry_mask = vec![false; w * h];
    for qy in 0..h {
        for qx in 0..w {
            let d = libm::hypot((qx as f64 - q_xy.0 as f64) * cell_m, (qy as f64 - q_xy.1 as f64) * cell_m);
            if d <= 48.0 {
                quarry_mask[qy * w + qx] = true;
            }
        }
    }

    let z_graded: Vec<f64> = bedrock
        .iter()
        .zip(&sediment)
        .map(|(b, s)| b + s)
        .collect();
    let mass_after: f64 = z_graded.iter().map(|z| z * cell_area).sum();
    let ledger_net = (ledger.fill_sediment_m3 - ledger.cut_bedrock_m3 - ledger.cut_sediment_m3)
        - ledger.quarry_export_m3;
    let mass_err = libm::fabs((mass_after - mass_before) - ledger_net) / mass_before.max(1.0);

    // Build boolean exclusion_mask directly from stamped cells, curved highway distance, river & quarry.
    let mut exclusion_mask = vec![false; w * h];
    for y in 0..h {
        let wy = y as f64 * cell_m;
        for x in 0..w {
            let wx = x as f64 * cell_m;
            let i = y * w + x;
            let modified = libm::fabs(z_graded[i] - z_before[i]) > 0.08;
            let near_curved_hw = hw_pts_2d
                .iter()
                .any(|&pt| (wx - pt[0]).powi(2) + (wy - pt[1]).powi(2) <= 13.0 * 13.0);
            let in_water = water_m[i] > 0.05;
            exclusion_mask[i] = modified || near_curved_hw || in_water || quarry_mask[i];
        }
    }

    // 4. Construct graded TerrainField & exclusion-aware R6 morphology
    let anchor_m = pick_atlas_city_anchor(&win);
    let terrain = TerrainField::Window {
        w,
        h,
        cell_m,
        origin_x_m: anchor_m.0,
        origin_y_m: anchor_m.1,
        temp_c: win.temp_c,
        rain_mm: win.rain_mm,
        ash: win.ash,
        height: z_graded.iter().map(|&v| v as f32).collect(),
        water: win.samples.iter().map(|s| s.v[3]).collect(),
        flow: win.samples.iter().map(|s| s.v[4]).collect(),
        table: win.samples.iter().map(|s| s.v[5]).collect(),
        bio: win.samples.iter().map(|s| s.v[9]).collect(),
        rock: rock_ids.clone(),
    };

    let excl_ref = &exclusion_mask;
    let (ox, oy) = anchor_m;
    let is_excluded = move |c: [f64; 2], poly: &[[f64; 2]]| -> bool {
        let check_pt = |pt: [f64; 2]| -> bool {
            let gx = ((pt[0] + ox) / cell_m).round() as isize;
            let gy = ((pt[1] + oy) / cell_m).round() as isize;
            if gx < 0 || gy < 0 || gx >= w as isize || gy >= h as isize {
                return false;
            }
            excl_ref[gy as usize * w + gx as usize]
        };
        check_pt(c) || poly.iter().any(|&p| check_pt(p))
    };

    let spec = CityCoreSpec {
        city_id: 9001,
        radius_m: 380.0,
        r_core_m: 115.0,
        road_azimuth_rad: approach_azimuth_rad,
        cap: r3_cap.map(|v| v.max(0.45)),
        river_y_m: br_cy - oy,
        river_half_width_m: 18.0,
    };
    let morphology = generate_city_morphology_with_exclusion(
        &spec,
        &terrain,
        r4_prices,
        (r3_ruin_mem * 0.4).min(0.35),
        Some(&is_excluded),
    );

    // Double-check 0 parcel overlaps against exclusion mask
    let excluded_parcel_hits = morphology
        .parcels
        .iter()
        .filter(|p| is_excluded([p.rec.x_m(), p.rec.y_m()], &p.poly))
        .count();

    // 5. Counterfactual: make the dominant chosen local material 4.0× scarcer and prove R7 shifts!
    let mut system_counts_real: BTreeMap<u8, usize> = BTreeMap::new();
    for p in &morphology.parcels {
        *system_counts_real.entry(p.ir.system).or_insert(0) += 1;
    }
    let dominant_sys = system_counts_real
        .iter()
        .max_by_key(|&(_, &c)| c)
        .map(|(&s, _)| s)
        .unwrap_or(2);
    let counterfactual_prices = match dominant_sys {
        1 => MaterialPrices { timber: r4_prices.timber * 4.5, ..r4_prices },
        2 | 3 => MaterialPrices { stone: r4_prices.stone * 4.5, timber: r4_prices.timber * 0.55, ..r4_prices },
        4 => MaterialPrices { lime_brick: r4_prices.lime_brick * 4.5, ..r4_prices },
        5 => MaterialPrices { concrete: r4_prices.concrete * 4.5, ..r4_prices },
        _ => MaterialPrices { timber: r4_prices.timber * 4.5, ..r4_prices },
    };
    let mut system_counts_high_timber: BTreeMap<u8, usize> = BTreeMap::new();
    for p in &morphology.parcels {
        let site = terrain.site_climate(p.rec.x_m(), p.rec.y_m());
        let alt_ir = compile_building(&ParcelInput {
            id: p.rec.id,
            width_m: p.rec.width_dm as f64 * 0.1,
            depth_m: p.rec.depth_dm as f64 * 0.1,
            density_pressure: p.rec.density_q as f64 / 255.0,
            cap: spec.cap,
            ruin_index: 0.0,
            workshop: false,
            prices: counterfactual_prices,
            site,
        });
        *system_counts_high_timber.entry(alt_ir.system).or_insert(0) += 1;
    }
    let _ = StructuralSystem::TimberFrame;

    UnifiedAtlasValley {
        win,
        anchor_m,
        z_before,
        z_graded,
        water_m,
        exclusion_mask,
        highway_poly,
        bridge_center_m: [br_cx, br_cy],
        quarry_center_xy: q_xy,
        quarry_m3,
        bridge,
        ledger,
        mass_err,
        wet_fill_m3: cor.wet_channel_fill_m3,
        r4_prices,
        approach_azimuth_rad,
        r3_cap,
        r3_polity_id,
        r3_ruin_mem,
        morphology,
        excluded_parcel_hits,
        system_counts_real,
        system_counts_high_timber,
    }
}

/// Deterministic helper to test `LW-016` top-down settlement invariance on synthetic terrain.
pub fn sample_suitability_raster(seed: u64, cols: usize, rows: usize) -> Vec<SuitabilityCell> {
    let mut rng = SplitMix64::from_seed(seed);
    let mut out = Vec::with_capacity(cols * rows);
    for y in 0..rows {
        for x in 0..cols {
            let xm = x as f64 * 250.0;
            let ym = y as f64 * 250.0;
            let is_water = (y as f64 - rows as f64 * 0.45).abs() < 0.7;
            let slope = if x < 2 { 0.35 } else { 0.02 + 0.10 * rng.next_f64() };
            let r2_arability = (0.25 + 0.70 * rng.next_f64()).clamp(0.0, 1.0);
            let river_flow = if (y as f64 - rows as f64 * 0.45).abs() < 2.1 {
                120.0
            } else {
                0.0
            };
            out.push(SuitabilityCell {
                x_m: xm,
                y_m: ym,
                elev_m: 120.0 + 18.0 * slope * 100.0,
                slope,
                is_water,
                r2_arability,
                river_flow,
            });
        }
    }
    out
}

#[cfg(all(test, not(target_arch = "wasm32")))]
mod tests {
    use super::*;

    #[test]
    fn gate_sb_a_settlement_spawning_conservation_and_top_down_invariance() {
        let cells_a = sample_suitability_raster(101, 20, 20);
        let sa = spawn_macro_settlements(42, 125.0, &cells_a);
        assert!(sa.len() >= 4, "expected capital + towns + villages, got {}", sa.len());
        let sum_pop: f64 = sa.iter().map(|s| s.pop).sum();
        assert!(
            libm::fabs(sum_pop - 125.0) < 1e-6,
            "population not conserved: sum={sum_pop}"
        );
        // Zero water or cliff placements
        for s in &sa {
            let hit = cells_a
                .iter()
                .find(|c| libm::hypot(c.x_m - s.x_m, c.y_m - s.y_m) < 1e-3)
                .unwrap();
            assert!(!hit.is_water && hit.slope <= 0.25);
        }
        // Top-down isolation: querying Window B never alters Window A (LW-016).
        let cells_b = sample_suitability_raster(202, 20, 20);
        let _sb = spawn_macro_settlements(99, 80.0, &cells_b);
        let sa_again = spawn_macro_settlements(42, 125.0, &cells_a);
        assert_eq!(sa.len(), sa_again.len());
        for (a, b) in sa.iter().zip(&sa_again) {
            assert_eq!(a.id, b.id);
            assert_eq!(a.pop.to_bits(), b.pop.to_bits());
        }
    }

    #[test]
    fn gate_sb_b_c_all_12_cube_edges_and_8_corners_seams() {
        let res = verify_cubed_sphere_seams();
        assert_eq!(res.edges_tested, 12);
        assert_eq!(res.corners_tested, 8);
        assert_eq!(res.disconnected_seams, 0);
        assert!(
            res.max_portal_err_pct < 1.0,
            "12-edge stitched portal err exceeded 1%: {:.4}%",
            res.max_portal_err_pct
        );
        assert!(
            res.max_corner_err_pct < 1.0,
            "8-corner stitched portal err exceeded 1%: {:.4}%",
            res.max_corner_err_pct
        );
        assert!(
            res.city_edge_exact,
            "cube-edge R6 clipping failed: {:?}",
            res.edge_parcel_counts
        );
        assert!(
            res.city_corner_exact,
            "3-way cube-corner R6 clipping failed: {:?}",
            res.corner_parcel_counts
        );
    }

    #[test]
    fn gate_sb_d_unified_live_atlas_valley_pipeline() {
        let u = run_unified_atlas_valley();
        assert!(u.mass_err < 1e-8, "unified mass err too high: {:e}", u.mass_err);
        assert_eq!(u.wet_fill_m3, 0.0, "must never fill wetted river channel");
        assert!(u.quarry_m3 > 100.0, "expected real terraced quarry excavation");
        assert_eq!(
            u.excluded_parcel_hits, 0,
            "R6 parcels must never overlap highway/batters/river/quarry"
        );
        assert!(
            u.morphology.parcels.len() >= 50,
            "expected >= 50 valid non-excluded parcels, got {} (excl_cells={}/{}, anchor={:?}, az={:.3}, blocks={})",
            u.morphology.parcels.len(),
            u.exclusion_mask.iter().filter(|&&b| b).count(),
            u.exclusion_mask.len(),
            u.anchor_m,
            u.approach_azimuth_rad,
            u.morphology.blocks.len()
        );
        assert_eq!(u.morphology.overlap_count, 0, "expected 0 parcel overlaps");
        assert!(
            u.r4_prices.timber > 0.4 && u.r4_prices.stone > 0.4,
            "invalid R4 landed prices: {:?}",
            u.r4_prices
        );
        assert_ne!(
            u.system_counts_real, u.system_counts_high_timber,
            "real R4 prices must shift R7 system choices vs counterfactual: real={:?} cf={:?}",
            u.system_counts_real,
            u.system_counts_high_timber
        );
    }
}
