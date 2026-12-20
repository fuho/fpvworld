//! Track R3 prototype: Coupled `R1 + R4 + R3` Generalized Millennia Evolution Engine.
//!
//! Implements the user-confirmed Living World tenets (`LW-014`..`LW-018`, `LW-023`):
//! - Generalized 5D physical capability vector (NO baked Earth tech tree, LW-015)
//! - Unified energy (carbohydrates/calories, biomass, hydro, wind, fossil) + resources (LW-005)
//! - Human-baseline biology + spatially evolving cultural traits (LW-017)
//! - Spherical great-circle transport graph (zero antimeridian seam) + `R4` anisotropic
//!   overland terrain/alpine/cold barriers + capability-gated maritime sea lanes
//! - Live `R1` folded-strata `generate_deposits()` metallogeny (`Fe`, `Cu`, `Sn`, `Au`, `PbZn`)
//! - Dynamic resource arbitrage & caloric trade multiplier (`Trade Openness` genuinely shifts hubs)
//! - Export-driven depletion & persistent archaeological `ruin_mem` palimpsest ruins (Q-R3-03)
//! - Compact 16-byte `MacroKeyframeCell` for OPFS timeline streaming (Q-R3-02, LW-018)
//! - Timeline snapshot recording (`21` frames + top corridors) for the HTML5 Canvas Workbench

use crate::r1_materials::{generate_deposits, FormationParams, L2CellInput, MineralKind};
use crate::r2_biosphere::{
    carrying_capacities, climax_timber_m3_ha, effective_fertility, growing_season, pft_weights,
    step_timber_ode, BioEra, CapInput,
};
use crate::v7_adapter::{reconstruct_v7_wind_speed_ms, CubeSpatialGrid, Vec3};
use crate::{blake3_hex, SplitMix64};
use std::collections::BTreeMap;
#[cfg(not(target_arch = "wasm32"))]
use std::fs;
#[cfg(not(target_arch = "wasm32"))]
use std::path::PathBuf;
#[cfg(not(target_arch = "wasm32"))]
use std::time::Instant;

pub const FLAG_ACTIVE_HUB: u8 = 1 << 0;
pub const FLAG_RUIN_SITE: u8 = 1 << 1;
pub const FLAG_SHOCKED: u8 = 1 << 2;
pub const FLAG_DEPLETED: u8 = 1 << 3;

const EARTH_RADIUS_KM: f64 = 6371.0;
const DEG_TO_RAD: f64 = core::f64::consts::PI / 180.0;

/// Compact timeline keyframe record (exact size = 20 B/node, LW-018/LW-025).
#[repr(C)]
#[derive(Clone, Copy, Debug, Default, PartialEq, Eq)]
pub struct MacroKeyframeCell {
    /// Log-scaled population density (`person/km^2`).
    pub pop_q: u16,
    /// Palimpsest ruin index `[0..255]`.
    pub ruin_q: u8,
    /// Generalized capability vector `[c_cal, c_therm, c_motive, c_struct, c_org]`.
    pub cap: [u8; 5],
    /// Evolving cultural traits `[innov, trade, steward, expand]`.
    pub traits: [u8; 4],
    /// Local stocks `[timber_frac, soil_health, ore_rem]`.
    pub stocks: [u8; 3],
    pub flags: u8,
    /// Emergent polity ID (`0` = stateless/frontier, `1..` = polity).
    pub polity_id: u16,
    /// Deterministic architectural/cultural style seed bound to polity lineage.
    pub style_seed: u16,
}

impl MacroKeyframeCell {
    pub fn to_bytes(self) -> [u8; 20] {
        let p = self.pop_q.to_le_bytes();
        let pid = self.polity_id.to_le_bytes();
        let ss = self.style_seed.to_le_bytes();
        [
            p[0],
            p[1],
            self.ruin_q,
            self.cap[0],
            self.cap[1],
            self.cap[2],
            self.cap[3],
            self.cap[4],
            self.traits[0],
            self.traits[1],
            self.traits[2],
            self.traits[3],
            self.stocks[0],
            self.stocks[1],
            self.stocks[2],
            self.flags,
            pid[0],
            pid[1],
            ss[0],
            ss[1],
        ]
    }
}

/// Process furnace temperature (`°C`) mapped from generalized thermal capability `c_therm`.
/// `250 °C` (drying/clay) → `750 °C` (lime) → `1100 °C` (Cu/Sn/glass) → `1500 °C` (Fe/steel) → `1900 °C`.
pub fn furnace_temp_c(c_therm: f64) -> f64 {
    250.0 + 1650.0 * libm::pow(c_therm.clamp(0.0, 1.0), 1.4)
}

#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub enum EdgeKind {
    Overland = 0,
    Maritime = 1,
}

/// Explicit analytical graph-topology parameters (zero hidden magic numbers).
#[derive(Clone, Copy, Debug)]
pub struct GraphTopologyParams {
    /// Mean planetary radius (`km`).
    pub planet_radius_km: f64,
    /// Fraction of planet surface covered by land (`(0, 1]`); used to derive equal-area spacing.
    pub land_fraction: f64,
    /// Multiplier applied to analytical equal-area spacing `d_char = R * sqrt(4π * f_land / N)`.
    pub overland_spacing_mult: f64,
    /// Minimum maritime lane distance as a multiple of `d_char` (floored at `maritime_min_floor_km`).
    pub maritime_min_mult: f64,
    /// Physical floor for coastal sea lanes (`km`).
    pub maritime_min_floor_km: f64,
    /// Physical ceiling for coastal sea lanes (`km`).
    pub maritime_max_km: f64,
    /// Maximum maritime sea-lane degree per coastal node.
    pub max_maritime_degree: usize,
    /// Minimum `coastal_access` required to host maritime sea lanes.
    pub coastal_threshold: f64,
}

impl Default for GraphTopologyParams {
    fn default() -> Self {
        Self {
            planet_radius_km: EARTH_RADIUS_KM,
            // Matches live WorldBuilder `atlas` k=8 land fraction: 152,471 / 655,362.
            land_fraction: 152_471.0 / 655_362.0,
            overland_spacing_mult: 1.85,
            maritime_min_mult: 1.25,
            maritime_min_floor_km: 350.0,
            maritime_max_km: 2400.0,
            max_maritime_degree: 3,
            coastal_threshold: 0.55,
        }
    }
}

/// Explicit regional polity consolidation parameters (zero hidden magic numbers).
#[derive(Clone, Copy, Debug)]
pub struct PolityParams {
    /// Minimum population density for a stateless hub to nucleate a new capital.
    pub nucleation_pop_min: f64,
    /// Minimum administrative capability `c_org` required to nucleate a capital.
    pub nucleation_c_org_min: f64,
    /// Base great-circle separation (`km`) between capitals, scaled by `c_org`.
    pub min_capital_spacing_km: f64,
    /// Defender multiplier protecting an already-settled province.
    pub defend_multiplier: f64,
    /// Influence-to-defense ratio required for a stronger empire to vassalize/absorb a weaker capital.
    pub vassalize_ratio: f64,
    /// Capital pop fraction below `peak_pop` triggering internal collapse & fragmentation.
    pub capital_collapse_frac: f64,
    /// Maximum cross-polity border tariff surcharge when `trade_openness == 0`.
    pub border_tariff_max: f64,
    /// Base defense threshold for stateless frontier nodes.
    pub frontier_defend_floor: f64,
}

impl Default for PolityParams {
    fn default() -> Self {
        Self {
            nucleation_pop_min: 24.0,
            nucleation_c_org_min: 0.25,
            min_capital_spacing_km: 1350.0,
            defend_multiplier: 1.35,
            vassalize_ratio: 1.55,
            capital_collapse_frac: 0.35,
            border_tariff_max: 0.65,
            frontier_defend_floor: 8.0,
        }
    }
}

/// Explicit planet-generation descriptors for the non-Earth multi-planet stress suite.
#[derive(Clone, Copy, Debug)]
pub struct PlanetSpec {
    pub land_fraction: f64,
    pub gravity_g: f64,
    pub metallicity: f64,
    pub core_iron_fraction: f64,
    pub age_gyr: f64,
    pub ocean_world: bool,
    pub harmonic_threshold: f64,
    pub base_temp_c: f64,
    pub base_rain_mm: f64,
    pub ash_scale: f64,
    pub coal_base: f64,
}

#[derive(Clone, Copy, Debug)]
pub struct EvolutionConfig {
    /// Initial global cultural prior `[innov, trade, steward, expand]`.
    pub initial_traits: [f64; 4],
    /// Rate at which regions drift toward local environmental selection targets.
    pub drift_rate: f64,
    /// Multiplier on resource endowments (coal, ores, hydro, wind, binder).
    pub resource_mult: f64,
    /// Amplitude of deterministic volcanic/drought shocks.
    pub shock_amp: f64,
    /// Surface gravity relative to Earth (`1.0` = Earth, `2.5` = Super-Earth).
    pub gravity_g: f64,
    /// Number of epochs (`400 × 25 yr = 10,000 yr`).
    pub epochs: usize,
    pub dt_yr: f64,
    pub seed: u32,
    /// Explicit analytical spherical transport graph parameters.
    pub graph: GraphTopologyParams,
    /// Explicit regional polity nucleation/vassalization/tariff parameters.
    pub polity: PolityParams,
}

impl Default for EvolutionConfig {
    fn default() -> Self {
        Self {
            initial_traits: [0.50, 0.50, 0.50, 0.50],
            drift_rate: 0.012,
            resource_mult: 1.0,
            shock_amp: 0.65,
            gravity_g: 1.0,
            epochs: 400,
            dt_yr: 25.0,
            seed: 42,
            graph: GraphTopologyParams::default(),
            polity: PolityParams::default(),
        }
    }
}

/// Narrow read-only node descriptor decoupled from WorldBuilder V7+ internals (LW-014).
#[derive(Clone, Debug)]
pub struct MacroNode {
    pub id: u64,
    pub pos_km: [f64; 2],
    pub lat_deg: f64,
    pub lon_deg: f64,
    pub z_m: f64,
    pub rock_id: u8,
    pub spherical: bool,
    pub temp_c: f64,
    /// Base caloric carrying capacity from R2 (`person/km^2`).
    pub base_k: f64,
    /// Normalized endowments `[0..1]`.
    pub timber_init: f64,
    pub coal: f64,
    pub iron: f64,
    pub copper: f64,
    pub tin: f64,
    pub pbzn: f64,
    pub ash_raw: f64,
    pub hydro: f64,
    pub wind: f64,
    pub ash_lime_binder: f64,
    pub stone: f64,
    pub coastal_access: f64,
    // Dynamic state:
    pub pop: f64,
    pub peak_pop: f64,
    pub peak_struct: f64,
    pub ruin: f64,
    pub ruin_mem: f64,
    /// `[c_cal, c_therm, c_motive, c_struct, c_org]`.
    pub cap: [f64; 5],
    /// `[innov, trade, steward, expand]`.
    pub traits: [f64; 4],
    pub timber_frac: f64,
    pub soil_health: f64,
    pub ore_rem: f64,
    pub trade_volume: f64,
    pub effective_coal: f64,
    pub effective_iron: f64,
    pub effective_copper: f64,
    pub effective_timber: f64,
    pub effective_binder: f64,
    pub shock_timer: u8,
    /// Emergent polity state (LW-025).
    pub polity_id: u16,
    pub style_seed: u16,
    pub is_capital: bool,
    pub peak_trade_vol: f64,
    pub timber_climax_m3_ha: f64,
    pub seasonal_range_c: f64,
    pub moisture: f64,
    pub fertility: f64,
}

#[derive(Clone, Copy, Debug)]
pub struct MacroEdge {
    pub a: usize,
    pub b: usize,
    pub kind: EdgeKind,
    pub dist_km: f64,
    pub base_cost: f64,
    pub conductance: f64,
    pub iso_climate: f64,
    pub last_flow: f64,
}

/// Compact per-epoch frame captured for interactive workbench playback.
#[derive(Clone, Debug)]
pub struct EpochSnapshot {
    pub epoch: usize,
    pub year: f64,
    pub global_pop: f64,
    pub mean_t_furnace_c: f64,
    pub ruin_sites: usize,
    pub trait_std_mean: f64,
    pub overland_active_flow: f64,
    pub maritime_active_flow: f64,
    /// Per-node compact values: `[pop_x10, t_furnace_c, ruin_u8, innov_u8, trade_u8, steward_u8, timber_u8, ore_u8]`.
    pub pop: Vec<f32>,
    pub t_furnace_c: Vec<f32>,
    pub ruin: Vec<u8>,
    pub innov: Vec<u8>,
    pub trade: Vec<u8>,
    pub steward: Vec<u8>,
    pub timber: Vec<u8>,
    pub ore: Vec<u8>,
    pub polity: Vec<u16>,
    pub active_polities: usize,
    pub border_edges: usize,
}

/// Top-flow corridor summary for workbench visualization.
#[derive(Clone, Copy, Debug)]
pub struct CorridorSummary {
    pub a: usize,
    pub b: usize,
    pub kind: EdgeKind,
    pub flow: f64,
}

/// Deterministic canonical simulation result.
#[derive(Debug)]
pub struct SimulationOutput {
    pub nodes: Vec<MacroNode>,
    pub elapsed_ms: f64,
    pub peak_global_pop: f64,
    pub final_global_pop: f64,
    pub mean_cap: [f64; 5],
    pub mean_traits: [f64; 4],
    pub trait_std: [f64; 4],
    pub max_ruin: f64,
    pub ruin_count: usize,
    pub overland_edges: usize,
    pub maritime_edges: usize,
    pub coastal_nodes: usize,
    pub total_trade_flow: f64,
    pub mean_ore_rem: f64,
    pub active_polities: usize,
    pub largest_polity_share: f64,
    pub border_edge_count: usize,
    pub endogenous_ruin_events: usize,
    pub blake3_hex: String,
    pub keyframe_bytes_total: usize,
    pub top_corridors: Vec<CorridorSummary>,
    pub snapshots: Vec<EpochSnapshot>,
}

fn q_u8(v: f64) -> u8 {
    libm::floor(v.clamp(0.0, 1.0) * 255.0 + 0.5) as u8
}

fn pack_node(n: &MacroNode) -> MacroKeyframeCell {
    let pop_norm = (libm::log1p(n.pop.max(0.0)) / libm::log1p(1200.0)).clamp(0.0, 1.0);
    let mut flags = 0u8;
    if n.pop >= 40.0 {
        flags |= FLAG_ACTIVE_HUB;
    }
    if n.ruin >= 0.30 {
        flags |= FLAG_RUIN_SITE;
    }
    if n.shock_timer > 0 {
        flags |= FLAG_SHOCKED;
    }
    if n.ore_rem < 0.25 || n.timber_frac < 0.25 {
        flags |= FLAG_DEPLETED;
    }
    MacroKeyframeCell {
        pop_q: libm::floor(pop_norm * 65535.0 + 0.5) as u16,
        ruin_q: q_u8(n.ruin),
        cap: [
            q_u8(n.cap[0]),
            q_u8(n.cap[1]),
            q_u8(n.cap[2]),
            q_u8(n.cap[3]),
            q_u8(n.cap[4]),
        ],
        traits: [
            q_u8(n.traits[0]),
            q_u8(n.traits[1]),
            q_u8(n.traits[2]),
            q_u8(n.traits[3]),
        ],
        stocks: [q_u8(n.timber_frac), q_u8(n.soil_health), q_u8(n.ore_rem)],
        flags,
        polity_id: n.polity_id,
        style_seed: n.style_seed,
    }
}

fn unit_vec(lat_deg: f64, lon_deg: f64) -> [f64; 3] {
    let lat = lat_deg * DEG_TO_RAD;
    let lon = lon_deg * DEG_TO_RAD;
    let cl = libm::cos(lat);
    [cl * libm::cos(lon), cl * libm::sin(lon), libm::sin(lat)]
}

fn great_circle_km(ua: [f64; 3], ub: [f64; 3]) -> f64 {
    let dot = (ua[0] * ub[0] + ua[1] * ub[1] + ua[2] * ub[2]).clamp(-1.0, 1.0);
    EARTH_RADIUS_KM * libm::acos(dot)
}

/// Physical capability ceilings `[c_cal, c_therm, c_motive, c_struct, c_org]` from
/// effective (local + trade-imported) resources and energy.
fn capability_ceilings(n: &MacroNode, resource_mult: f64) -> [f64; 5] {
    let rm = resource_mult.clamp(0.1, 3.0);
    let timber_e = (n.effective_timber * rm).clamp(0.0, 1.0);
    let coal_e = (n.effective_coal * rm).clamp(0.0, 1.0);
    let hydro_e = (n.hydro * rm).clamp(0.0, 1.0);
    let wind_e = (n.wind * rm).clamp(0.0, 1.0);
    let iron_e = (n.effective_iron * rm).clamp(0.0, 1.0);
    let cu_e = (n.effective_copper * rm).clamp(0.0, 1.0);
    let binder_e = (n.effective_binder * rm).clamp(0.0, 1.0);
    let stone_e = (n.stone * rm).clamp(0.0, 1.0);

    let c_cal = (0.35 + 0.35 * (n.base_k / 60.0).clamp(0.0, 1.0) + 0.15 * hydro_e + 0.15 * iron_e)
        .clamp(0.1, 1.0);
    let c_therm = (0.20 + 0.30 * timber_e + 0.48 * coal_e + 0.14 * iron_e + 0.08 * cu_e)
        .clamp(0.1, 1.0);
    let c_motive = (0.12 + 0.38 * hydro_e + 0.24 * wind_e + 0.40 * coal_e + 0.08 * timber_e)
        .clamp(0.1, 1.0);
    let c_struct = (0.15
        + 0.20 * timber_e
        + 0.20 * stone_e
        + 0.38 * binder_e
        + 0.25 * iron_e
        + 0.10 * cu_e)
        .clamp(0.1, 1.0);
    let c_org = (0.22
        + 0.30 * n.coastal_access
        + 0.22 * (n.pop / 120.0).clamp(0.0, 1.0)
        + 0.14 * (n.trade_volume / (n.trade_volume + 25.0))
        + 0.16 * c_cal)
        .clamp(0.15, 1.0);
    [c_cal, c_therm, c_motive, c_struct, c_org]
}

/// Build deterministic spherical + `R4`-coupled anisotropic transport graph
/// (`Overland` terrain/alpine/cold barriers + `Maritime` coastal sea lanes).
/// Uses `v7_adapter::CubeSpatialGrid` (`O(N)`) and `BTreeMap` canonical `id` tie-breaking (`LW-003`).
pub fn build_transport_graph(nodes: &[MacroNode], k: usize, max_dist_km: f64) -> Vec<MacroEdge> {
    build_transport_graph_gravity(nodes, k, max_dist_km, 1.0)
}

pub fn build_transport_graph_gravity(
    nodes: &[MacroNode],
    k: usize,
    max_dist_km: f64,
    gravity_g: f64,
) -> Vec<MacroEdge> {
    build_transport_graph_with_params(
        nodes,
        k,
        max_dist_km,
        gravity_g,
        &GraphTopologyParams::default(),
    )
}

/// Analytical equal-area characteristic spacing (`km`) on a sphere of land fraction `f_land`.
pub fn characteristic_node_spacing_km(n: usize, params: &GraphTopologyParams) -> f64 {
    let nf = n.max(1) as f64;
    let f_land = params.land_fraction.clamp(0.02, 1.0);
    params.planet_radius_km * libm::sqrt(4.0 * core::f64::consts::PI * f_land / nf)
}

pub fn build_transport_graph_with_params(
    nodes: &[MacroNode],
    k: usize,
    max_dist_km: f64,
    gravity_g: f64,
    params: &GraphTopologyParams,
) -> Vec<MacroEdge> {
    let n = nodes.len();
    let grav_scale = libm::sqrt(gravity_g.clamp(0.11, 5.0));
    let use_sphere = nodes.iter().any(|nd| nd.spherical);
    let uvecs: Vec<Vec3> = if use_sphere {
        nodes
            .iter()
            .map(|nd| {
                let u = unit_vec(nd.lat_deg, nd.lon_deg);
                Vec3(u[0], u[1], u[2])
            })
            .collect()
    } else {
        Vec::new()
    };

    let d_char_km = characteristic_node_spacing_km(n, params);
    let overland_cap = if use_sphere {
        // Never choke below analytical `overland_spacing_mult * d_char_km` so sparse worlds stay connected.
        let min_connected = params.overland_spacing_mult * d_char_km;
        if max_dist_km <= 0.0 {
            min_connected
        } else {
            max_dist_km.max(min_connected)
        }
    } else {
        max_dist_km
    };
    let maritime_min_km = (params.maritime_min_mult * d_char_km).max(params.maritime_min_floor_km);
    let maritime_max_km = params.maritime_max_km.max(maritime_min_km * 1.5);
    let mut adj: BTreeMap<(usize, usize), MacroEdge> = BTreeMap::new();

    if use_sphere {
        // O(N) cubed-sphere spatial hash (replaces O(N^2) scan on full 10k+ k=8 globes).
        let grid = CubeSpatialGrid::build(&uvecs, 24);
        let max_ang = (overland_cap / params.planet_radius_km).min(core::f64::consts::PI);
        let mut hits = Vec::with_capacity(64);
        let mut cands: Vec<(f64, u64, usize)> = Vec::with_capacity(64);

        for i in 0..n {
            grid.query_radius(uvecs[i], max_ang, &mut hits);
            cands.clear();
            for &j in &hits {
                if i == j {
                    continue;
                }
                let d = great_circle_km(
                    [uvecs[i].0, uvecs[i].1, uvecs[i].2],
                    [uvecs[j].0, uvecs[j].1, uvecs[j].2],
                );
                if d <= overland_cap {
                    cands.push((d, nodes[j].id, j));
                }
            }
            cands.sort_by(|a, b| a.0.total_cmp(&b.0).then_with(|| a.1.cmp(&b.1)));
            for &(d, _, j) in cands.iter().take(k) {
                let key = if i < j { (i, j) } else { (j, i) };
                adj.entry(key).or_insert_with(|| {
                    let ni = &nodes[key.0];
                    let nj = &nodes[key.1];
                    let slope = libm::fabs(ni.z_m - nj.z_m) / (d * 1000.0).max(1.0);
                    let grade_pen = libm::exp(3.5 * slope * 15.0 * grav_scale).min(12.0);
                    let elev_excess = ((ni.z_m.max(nj.z_m) - 2100.0).max(0.0)) / 1200.0;
                    let elev_pen = 1.0 + 3.5 * elev_excess * elev_excess;
                    let min_t = ni.temp_c.min(nj.temp_c);
                    let cold_pen = if min_t < -12.0 {
                        2.5
                    } else if min_t < -4.0 {
                        1.4
                    } else {
                        1.0
                    };
                    let base_cost = (d / 240.0) * grade_pen * elev_pen * cold_pen;
                    let cond = 1.0 / (1.0 + base_cost);
                    let dt = libm::fabs(ni.temp_c - nj.temp_c);
                    let dl = libm::fabs(ni.lat_deg - nj.lat_deg);
                    let iso = libm::exp(-dt / 12.0 - dl / 30.0);
                    MacroEdge {
                        a: key.0,
                        b: key.1,
                        kind: EdgeKind::Overland,
                        dist_km: d,
                        base_cost,
                        conductance: cond,
                        iso_climate: iso,
                        last_flow: 0.0,
                    }
                });
            }
        }

        // 2. O(N_coast) maritime sea lanes connecting coastal hubs.
        let coastal_idxs: Vec<usize> = (0..n)
            .filter(|&i| nodes[i].coastal_access >= params.coastal_threshold)
            .collect();
        if coastal_idxs.len() >= 2 {
            let coast_pts: Vec<Vec3> = coastal_idxs.iter().map(|&i| uvecs[i]).collect();
            let cgrid = CubeSpatialGrid::build(&coast_pts, 12);
            let max_sea_ang = (maritime_max_km / params.planet_radius_km).min(core::f64::consts::PI);
            let mut chits = Vec::with_capacity(64);
            for (ci, &i) in coastal_idxs.iter().enumerate() {
                cgrid.query_radius(coast_pts[ci], max_sea_ang, &mut chits);
                cands.clear();
                for &cj in &chits {
                    let j = coastal_idxs[cj];
                    if i == j {
                        continue;
                    }
                    let d = great_circle_km(
                        [uvecs[i].0, uvecs[i].1, uvecs[i].2],
                        [uvecs[j].0, uvecs[j].1, uvecs[j].2],
                    );
                    if (maritime_min_km..=maritime_max_km).contains(&d) {
                        cands.push((d, nodes[j].id, j));
                    }
                }
                cands.sort_by(|a, b| a.0.total_cmp(&b.0).then_with(|| a.1.cmp(&b.1)));
                for &(d, _, j) in cands.iter().take(params.max_maritime_degree) {
                    let key = if i < j { (i, j) } else { (j, i) };
                    adj.entry(key).or_insert_with(|| {
                        let ni = &nodes[key.0];
                        let nj = &nodes[key.1];
                        let base_cost = 0.35 + (d / 1400.0);
                        let cond = 1.0 / (1.0 + base_cost);
                        let dt = libm::fabs(ni.temp_c - nj.temp_c);
                        let dl = libm::fabs(ni.lat_deg - nj.lat_deg);
                        let iso = libm::exp(-dt / 14.0 - dl / 35.0);
                        MacroEdge {
                            a: key.0,
                            b: key.1,
                            kind: EdgeKind::Maritime,
                            dist_km: d,
                            base_cost,
                            conductance: cond,
                            iso_climate: iso,
                            last_flow: 0.0,
                        }
                    });
                }
            }
        }
    } else {
        for i in 0..n {
            let mut cands: Vec<(f64, u64, usize)> = Vec::new();
            for (j, node_j) in nodes.iter().enumerate() {
                if i == j {
                    continue;
                }
                let d = libm::hypot(
                    nodes[i].pos_km[0] - node_j.pos_km[0],
                    nodes[i].pos_km[1] - node_j.pos_km[1],
                );
                if d <= overland_cap {
                    cands.push((d, node_j.id, j));
                }
            }
            cands.sort_by(|a, b| a.0.total_cmp(&b.0).then_with(|| a.1.cmp(&b.1)));
            for &(d, _, j) in cands.iter().take(k) {
                let key = if i < j { (i, j) } else { (j, i) };
                adj.entry(key).or_insert_with(|| {
                    let ni = &nodes[key.0];
                    let nj = &nodes[key.1];
                    let slope = libm::fabs(ni.z_m - nj.z_m) / (d * 1000.0).max(1.0);
                    let grade_pen = libm::exp(3.5 * slope * 15.0 * grav_scale).min(12.0);
                    let base_cost = (d / 240.0) * grade_pen;
                    let cond = 1.0 / (1.0 + base_cost);
                    let dt = libm::fabs(ni.temp_c - nj.temp_c);
                    let dl = libm::fabs(ni.lat_deg - nj.lat_deg);
                    let iso = libm::exp(-dt / 12.0 - dl / 30.0);
                    MacroEdge {
                        a: key.0,
                        b: key.1,
                        kind: EdgeKind::Overland,
                        dist_km: d,
                        base_cost,
                        conductance: cond,
                        iso_climate: iso,
                        last_flow: 0.0,
                    }
                });
            }
        }
    }

    adj.into_values().collect()
}

/// Keep legacy wrapper name for clarity in callers.
pub fn build_knn_edges(nodes: &[MacroNode], k: usize, max_dist_km: f64) -> Vec<MacroEdge> {
    build_transport_graph(nodes, k, max_dist_km)
}

fn capture_snapshot(
    nodes: &[MacroNode],
    epoch: usize,
    dt_yr: f64,
    overland_active_flow: f64,
    maritime_active_flow: f64,
    border_edges: usize,
) -> EpochSnapshot {
    let nf = nodes.len().max(1) as f64;
    let mut g_pop = 0.0;
    let mut sum_t = 0.0;
    let mut ruin_sites = 0usize;
    let mut mean_tr = [0.0; 4];
    let mut pop = Vec::with_capacity(nodes.len());
    let mut t_furnace_c = Vec::with_capacity(nodes.len());
    let mut ruin = Vec::with_capacity(nodes.len());
    let mut innov = Vec::with_capacity(nodes.len());
    let mut trade = Vec::with_capacity(nodes.len());
    let mut steward = Vec::with_capacity(nodes.len());
    let mut timber = Vec::with_capacity(nodes.len());
    let mut ore = Vec::with_capacity(nodes.len());
    let mut polity = Vec::with_capacity(nodes.len());
    let mut pol_counts: BTreeMap<u16, usize> = BTreeMap::new();

    for n in nodes {
        let tf = furnace_temp_c(n.cap[1]);
        g_pop += n.pop;
        sum_t += tf;
        if n.ruin >= 0.30 {
            ruin_sites += 1;
        }
        if n.polity_id > 0 {
            *pol_counts.entry(n.polity_id).or_insert(0) += 1;
        }
        for t in 0..4 {
            mean_tr[t] += n.traits[t];
        }
        pop.push(n.pop as f32);
        t_furnace_c.push(tf as f32);
        ruin.push(q_u8(n.ruin));
        innov.push(q_u8(n.traits[0]));
        trade.push(q_u8(n.traits[1]));
        steward.push(q_u8(n.traits[2]));
        timber.push(q_u8(n.timber_frac));
        ore.push(q_u8(n.ore_rem));
        polity.push(n.polity_id);
    }
    for v in &mut mean_tr {
        *v /= nf;
    }
    let mut std_sum = 0.0;
    for t in 0..4 {
        let var: f64 = nodes
            .iter()
            .map(|n| {
                let d = n.traits[t] - mean_tr[t];
                d * d
            })
            .sum::<f64>()
            / nf;
        std_sum += libm::sqrt(var);
    }

    EpochSnapshot {
        epoch,
        year: epoch as f64 * dt_yr,
        global_pop: g_pop,
        mean_t_furnace_c: sum_t / nf,
        ruin_sites,
        trait_std_mean: std_sum / 4.0,
        overland_active_flow,
        maritime_active_flow,
        pop,
        t_furnace_c,
        ruin,
        innov,
        trade,
        steward,
        timber,
        ore,
        polity,
        active_polities: pol_counts.len(),
        border_edges,
    }
}

/// Run `cfg.epochs` fixed-step millennia simulation, sorting nodes canonically by `id` first
/// so input permutation can never alter results (`LW-003`).
pub fn simulate_millennia_with_history(
    mut raw_nodes: Vec<MacroNode>,
    edges_knn: usize,
    max_edge_km: f64,
    cfg: &EvolutionConfig,
    record_history: bool,
) -> SimulationOutput {
    raw_nodes.sort_by_key(|n| n.id);
    for n in &mut raw_nodes {
        n.traits = cfg.initial_traits;
        n.timber_frac = 1.0;
        n.soil_health = 1.0;
        n.ore_rem = 1.0;
        n.peak_pop = n.pop;
        n.peak_struct = n.cap[3];
        n.ruin = 0.0;
        n.ruin_mem = 0.0;
        n.trade_volume = 0.0;
        n.effective_coal = n.coal;
        n.effective_iron = n.iron;
        n.effective_copper = n.copper;
        n.effective_timber = n.timber_init;
        n.effective_binder = n.ash_lime_binder;
        n.shock_timer = 0;
        n.polity_id = 0;
        n.style_seed = 0;
        n.is_capital = false;
        n.peak_trade_vol = 0.0;
    }
    let mut edges = build_transport_graph_with_params(
        &raw_nodes,
        edges_knn,
        max_edge_km,
        cfg.gravity_g,
        &cfg.graph,
    );
    let len = raw_nodes.len();
    let overland_edges = edges.iter().filter(|e| e.kind == EdgeKind::Overland).count();
    let maritime_edges = edges.iter().filter(|e| e.kind == EdgeKind::Maritime).count();
    let coastal_nodes = raw_nodes
        .iter()
        .filter(|n| n.coastal_access >= cfg.graph.coastal_threshold)
        .count();
    let node_uvecs: Vec<Vec3> = raw_nodes
        .iter()
        .map(|nd| {
            let u = unit_vec(nd.lat_deg, nd.lon_deg);
            Vec3(u[0], u[1], u[2])
        })
        .collect();

    let mut degree = vec![0.0f64; len];
    for e in &edges {
        degree[e.a] += e.conductance;
        degree[e.b] += e.conductance;
    }
    let max_deg = degree.iter().copied().fold(1.0f64, f64::max);

    #[cfg(not(target_arch = "wasm32"))]
    let start = Instant::now();
    let mut peak_global_pop = 0.0f64;
    let mut pop_delta = vec![0.0f64; len];
    let mut cap_diff = vec![[0.0f64; 5]; len];
    let mut trait_diff = vec![[0.0f64; 4]; len];
    let mut trade_vol = vec![0.0f64; len];
    let mut export_press = vec![0.0f64; len];
    let mut imp_coal = vec![0.0f64; len];
    let mut imp_iron = vec![0.0f64; len];
    let mut imp_copper = vec![0.0f64; len];
    let mut imp_timber = vec![0.0f64; len];
    let mut imp_binder = vec![0.0f64; len];
    let mut best_polity = vec![(0.0f64, 0u16, 0u16); len];
    let mut next_polity_id: u16 = 1;
    let mut endogenous_ruin_events = 0usize;
    let mut last_border_edges = 0usize;
    let mut kf_bytes = 0usize;
    let mut final_hasher = blake3::Hasher::new();
    let mut total_trade_flow = 0.0f64;

    let snap_stride = (cfg.epochs / 20).max(1);
    let mut snapshots = Vec::new();
    if record_history {
        snapshots.push(capture_snapshot(&raw_nodes, 0, cfg.dt_yr, 0.0, 0.0, 0));
    }

    for epoch in 0..cfg.epochs {
        pop_delta.fill(0.0);
        cap_diff.fill([0.0; 5]);
        trait_diff.fill([0.0; 4]);
        trade_vol.fill(0.0);
        export_press.fill(0.0);
        imp_coal.fill(0.0);
        imp_iron.fill(0.0);
        imp_copper.fill(0.0);
        imp_timber.fill(0.0);
        imp_binder.fill(0.0);

        let mut overland_flow_sum = 0.0f64;
        let mut maritime_flow_sum = 0.0f64;
        let mut border_edges_epoch = 0usize;
        best_polity.fill((0.0, 0, 0));

        // Seed emergent polities when stateless civic hubs mature, respecting min_capital_spacing_km (LW-025).
        let pol_p = &cfg.polity;
        let mut active_caps: Vec<(Vec3, f64)> = raw_nodes
            .iter()
            .enumerate()
            .filter(|(_, n)| n.is_capital)
            .map(|(idx, n)| (node_uvecs[idx], n.cap[4]))
            .collect();
        for idx in 0..len {
            let n = &mut raw_nodes[idx];
            if n.polity_id == 0
                && n.pop >= pol_p.nucleation_pop_min
                && n.cap[4] >= pol_p.nucleation_c_org_min
            {
                let ui = node_uvecs[idx];
                let too_close = active_caps.iter().any(|&(cu, cc)| {
                    let min_sep = pol_p.min_capital_spacing_km * (0.7 + 0.6 * cc);
                    let d = great_circle_km([ui.0, ui.1, ui.2], [cu.0, cu.1, cu.2]);
                    d < min_sep
                });
                if !too_close {
                    n.polity_id = next_polity_id;
                    n.style_seed = (next_polity_id.wrapping_mul(26543)) ^ ((n.id & 0xffff) as u16);
                    n.is_capital = true;
                    active_caps.push((ui, n.cap[4]));
                    next_polity_id = next_polity_id.saturating_add(1).max(1);
                }
            } else if n.is_capital
                && n.peak_pop > 10.0
                && n.pop < pol_p.capital_collapse_frac * n.peak_pop
            {
                // Collapsed capital loses hegemony, fragmenting its polity.
                n.is_capital = false;
                n.polity_id = 0;
            }
        }

        // Anisotropic edge diffusion, capability-gated maritime lanes, border tariffs & resource arbitrage.
        for e in &mut edges {
            let (i, j) = (e.a, e.b);
            let trade_ij = 0.5 * (raw_nodes[i].traits[1] + raw_nodes[j].traits[1]);
            let c_motive_ij = 0.5 * (raw_nodes[i].cap[2] + raw_nodes[j].cap[2]);
            let c_org_ij = 0.5 * (raw_nodes[i].cap[4] + raw_nodes[j].cap[4]);

            // Cross-polity border tariff friction visibly redirects trade (LW-025).
            let pi_pol = raw_nodes[i].polity_id;
            let pj_pol = raw_nodes[j].polity_id;
            let tariff = if pi_pol != 0 && pj_pol != 0 && pi_pol != pj_pol {
                border_edges_epoch += 1;
                1.0 + cfg.polity.border_tariff_max * (1.0 - trade_ij)
            } else {
                1.0
            };

            let active_cond = match e.kind {
                EdgeKind::Overland => e.conductance * (0.65 + 0.75 * c_motive_ij) / tariff,
                EdgeKind::Maritime => {
                    let sail_gate = ((0.55 * c_motive_ij + 0.45 * c_org_ij - 0.18) / 0.60)
                        .clamp(0.0, 1.0);
                    e.conductance * (0.08 + 1.05 * sail_gate) / tariff
                }
            };

            // Deterministic polity influence propagation along low-cost edges.
            if pi_pol != 0 && pi_pol != pj_pol {
                let reach = 0.35 + 1.15 * raw_nodes[i].cap[4];
                let inf = raw_nodes[i].pop
                    * (0.45 + raw_nodes[i].traits[3])
                    * (0.5 + 0.5 * raw_nodes[i].cap[4])
                    / (1.0 + e.base_cost / reach);
                if inf > best_polity[j].0
                    || (inf == best_polity[j].0 && pi_pol < best_polity[j].1)
                {
                    best_polity[j] = (inf, pi_pol, raw_nodes[i].style_seed);
                }
            }
            if pj_pol != 0 && pj_pol != pi_pol {
                let reach = 0.35 + 1.15 * raw_nodes[j].cap[4];
                let inf = raw_nodes[j].pop
                    * (0.45 + raw_nodes[j].traits[3])
                    * (0.5 + 0.5 * raw_nodes[j].cap[4])
                    / (1.0 + e.base_cost / reach);
                if inf > best_polity[i].0
                    || (inf == best_polity[i].0 && pj_pol < best_polity[i].1)
                {
                    best_polity[i] = (inf, pj_pol, raw_nodes[j].style_seed);
                }
            }

            let w_idea = active_cond * e.iso_climate * trade_ij;
            let w_mig = active_cond * trade_ij * 0.025;

            let pi = raw_nodes[i].pop;
            let pj = raw_nodes[j].pop;
            let mig = w_mig * (raw_nodes[j].traits[3] * pj - raw_nodes[i].traits[3] * pi);
            pop_delta[i] += mig;
            pop_delta[j] -= mig;

            for d in 0..5 {
                let flow = w_idea * 0.018 * (raw_nodes[j].cap[d] - raw_nodes[i].cap[d]);
                cap_diff[i][d] += flow;
                cap_diff[j][d] -= flow;
            }
            for t in 0..4 {
                let tf = w_idea * 0.010 * (raw_nodes[j].traits[t] - raw_nodes[i].traits[t]);
                trait_diff[i][t] += tf;
                trait_diff[j][t] -= tf;
            }

            // Dynamic traded resource access & complementarity
            let ci = raw_nodes[i].coal * raw_nodes[i].ore_rem;
            let cj = raw_nodes[j].coal * raw_nodes[j].ore_rem;
            let fi = raw_nodes[i].iron * raw_nodes[i].ore_rem;
            let fj = raw_nodes[j].iron * raw_nodes[j].ore_rem;
            let cui = raw_nodes[i].copper * raw_nodes[i].ore_rem;
            let cuj = raw_nodes[j].copper * raw_nodes[j].ore_rem;
            let ti = raw_nodes[i].timber_init * raw_nodes[i].timber_frac;
            let tj = raw_nodes[j].timber_init * raw_nodes[j].timber_frac;
            let bi = raw_nodes[i].ash_lime_binder;
            let bj = raw_nodes[j].ash_lime_binder;

            let arb_w = active_cond * trade_ij * trade_ij * 0.85;
            imp_coal[i] += arb_w * cj;
            imp_coal[j] += arb_w * ci;
            imp_iron[i] += arb_w * fj;
            imp_iron[j] += arb_w * fi;
            imp_copper[i] += arb_w * cuj;
            imp_copper[j] += arb_w * cui;
            imp_timber[i] += arb_w * tj;
            imp_timber[j] += arb_w * ti;
            imp_binder[i] += arb_w * bj;
            imp_binder[j] += arb_w * bi;

            let comp = libm::fabs(ci - cj)
                + libm::fabs(fi - fj)
                + libm::fabs(cui - cuj)
                + libm::fabs(ti - tj)
                + libm::fabs(bi - bj);
            let eflow = active_cond * trade_ij * trade_ij * libm::sqrt((pi * pj).max(0.01)) * (0.45 + comp);
            e.last_flow = eflow;
            trade_vol[i] += eflow;
            trade_vol[j] += eflow;
            export_press[i] += eflow * 0.025;
            export_press[j] += eflow * 0.025;

            match e.kind {
                EdgeKind::Overland => overland_flow_sum += eflow,
                EdgeKind::Maritime => maritime_flow_sum += eflow,
            }
        }
        total_trade_flow = overland_flow_sum + maritime_flow_sum;
        last_border_edges = border_edges_epoch;

        // Resolve polity expansion, switching & empire vassalization cleanly without order dependence.
        let pol_p = &cfg.polity;
        for (i, n) in raw_nodes.iter_mut().enumerate() {
            let (inf, cand_pol, cand_style) = best_polity[i];
            if cand_pol == 0 || cand_pol == n.polity_id {
                continue;
            }
            if n.is_capital {
                let cap_defend = n.pop * (0.95 + 0.85 * n.cap[4]) * pol_p.defend_multiplier;
                if inf > cap_defend * pol_p.vassalize_ratio {
                    // Stronger empire vassalizes/absorbs weaker capital.
                    n.is_capital = false;
                    n.polity_id = cand_pol;
                    n.style_seed = cand_style;
                }
            } else {
                let defend = if n.polity_id == 0 {
                    pol_p.frontier_defend_floor
                } else {
                    n.pop * (0.95 + 0.85 * n.cap[4]) * pol_p.defend_multiplier
                };
                if inf > defend {
                    n.polity_id = cand_pol;
                    n.style_seed = cand_style;
                }
            }
        }

        let mut g_pop = 0.0;
        let record_kf = epoch % 2 == 0;
        for (i, n) in raw_nodes.iter_mut().enumerate() {
            // Update effective endowments (local + bounded trade imports)
            n.trade_volume = trade_vol[i];
            n.effective_coal = (n.coal * n.ore_rem).max((imp_coal[i] * 1.25).min(0.88));
            n.effective_iron = (n.iron * n.ore_rem).max((imp_iron[i] * 1.10).min(0.85));
            n.effective_copper = (n.copper * n.ore_rem).max((imp_copper[i] * 1.10).min(0.85));
            n.effective_timber = (n.timber_init * n.timber_frac).max((imp_timber[i] * 0.95).min(0.85));
            n.effective_binder = n.ash_lime_binder.max((imp_binder[i] * 1.10).min(0.85));

            // Deterministic localized volcanic/climate shock
            if cfg.shock_amp > 0.0 && n.shock_timer == 0 {
                let mut rng = SplitMix64::from_key("wb-lw-r3", epoch as u8, cfg.seed, n.id);
                if rng.next_f64() < 0.0020 * cfg.shock_amp {
                    n.shock_timer = 5; // 125-year shock window
                }
            }
            let shock_mult = if n.shock_timer > 0 {
                n.shock_timer -= 1;
                (1.0 - 0.78 * cfg.shock_amp).clamp(0.14, 1.0)
            } else {
                1.0
            };

            // 1. Unified energy/caloric carrying capacity + openness-gated trade arbitrage
            //    (coastal entrepôts gain stronger maritime specialization multiplier).
            let port_bonus = 1.0 + 0.45 * n.coastal_access;
            let trade_k_mult = 1.0
                + 1.15 * port_bonus * n.traits[1] * (n.trade_volume / (n.trade_volume + 18.0));
            let k_eff = (n.base_k
                * n.soil_health
                * shock_mult
                * trade_k_mult
                * (1.0 + 1.8 * n.cap[0] + 1.2 * n.cap[2] + 0.8 * n.cap[4]))
            .max(0.25);

            // 2. Logistic growth + migration
            let r_p = 0.014;
            let growth = r_p * n.pop * (1.0 - n.pop / k_eff) * cfg.dt_yr;
            let prev_pop = n.pop;
            n.pop = (n.pop + growth + pop_delta[i]).clamp(0.05, k_eff * 1.15);

            // 3. Resource-gated capability evolution (NO baked Earth eras)
            let ceil = capability_ceilings(n, cfg.resource_mult);
            let surplus = ((n.pop / 25.0).clamp(0.08, 1.0)) * (0.4 + 0.6 * n.cap[0]);
            let collapse_loss = if prev_pop > 1.0 {
                ((prev_pop - n.pop) / prev_pop).max(0.0)
            } else {
                0.0
            };
            let rates = [0.016, 0.014, 0.013, 0.014, 0.015];
            for d in 0..5 {
                let gap = (ceil[d] - n.cap[d]).max(0.0);
                let local_gain = rates[d] * (0.35 + 1.3 * n.traits[0]) * surplus * gap;
                // Diffusion can push slightly above local ceiling (imported tools/ideas), clamped softly.
                let soft_ceil = (ceil[d] + 0.08).min(1.0);
                n.cap[d] = (n.cap[d] + local_gain + cap_diff[i][d] - 0.08 * collapse_loss)
                    .clamp(0.02, soft_ceil);
            }

            // 4. Spatial cultural trait selection & diffusion (LW-017)
            let hub_score = (degree[i] / max_deg).clamp(0.0, 1.0);
            let min_stock = if n.coal + n.iron + n.copper > 0.01 {
                n.timber_frac.min(n.soil_health).min(n.ore_rem)
            } else {
                n.timber_frac.min(n.soil_health)
            };
            let stress = (1.0 - min_stock).clamp(0.0, 1.0);
            let frontier = (1.0 - (n.pop / k_eff).clamp(0.0, 1.0)).clamp(0.0, 1.0);
            let targets = [
                (0.28 + 0.45 * hub_score + 0.25 * n.coastal_access).clamp(0.05, 0.95),
                (0.20 + 0.50 * hub_score + 0.28 * n.coastal_access).clamp(0.05, 0.95),
                (0.22 + 0.68 * stress).clamp(0.05, 0.95),
                (0.25 + 0.55 * frontier).clamp(0.05, 0.95),
            ];
            for t in 0..4 {
                n.traits[t] = (n.traits[t]
                    + cfg.drift_rate * (targets[t] - n.traits[t])
                    + trait_diff[i][t])
                    .clamp(0.05, 0.95);
            }

            // 5. Extraction depletion driven by population + industrial/export throughput;
            // real R2 timber ODE replaces inline regrowth proxy!
            let waste_mult = 1.0 - 0.75 * n.traits[2];
            let load = (n.pop / 75.0).clamp(0.0, 2.8)
                * (0.35 + 0.65 * n.cap[1])
                * (1.0 + 0.25 * export_press[i].min(4.0));
            let local_bio_load = load / libm::pow(trade_k_mult, 0.75);
            let v_max = n.timber_climax_m3_ha.max(40.0);
            let v_cur = (n.timber_frac * v_max).max(1.0);
            let harvest_rate = (0.011 * local_bio_load * waste_mult * v_max) / cfg.dt_yr.max(1.0);
            let fire_rate = if n.temp_c > 24.0 && n.moisture < 0.35 {
                0.0008
            } else {
                0.0002
            };
            let v_next = step_timber_ode(v_cur, v_max, 0.016, harvest_rate, fire_rate, cfg.dt_yr);
            n.timber_frac = (v_next / v_max).clamp(0.05, 1.0);

            let s_regrow = 0.008 * (1.0 - n.soil_health);
            n.soil_health =
                (n.soil_health + s_regrow - 0.006 * local_bio_load * waste_mult).clamp(0.18, 1.0);
            // Finite mineral/coal reserves do not regenerate.
            if n.coal + n.iron + n.copper > 0.01 {
                n.ore_rem = (n.ore_rem - 0.0029 * load * waste_mult).clamp(0.04, 1.0);
            }

            // 5b. Endogenous resource-exhaustion & trade-bust contraction (fires even at shock_amp=0!).
            if n.trade_volume > n.peak_trade_vol {
                n.peak_trade_vol = n.trade_volume;
            }
            let has_ore = n.coal + n.iron + n.copper > 0.15;
            let ore_bust = has_ore
                && n.ore_rem < 0.40
                && n.effective_coal + n.effective_iron < 0.35
                && n.peak_pop > 6.0;
            let timber_bust = n.timber_init > 0.35 && n.timber_frac < 0.25 && n.peak_pop > 6.0;
            let trade_bust = n.peak_trade_vol > 12.0 && n.trade_volume < 0.45 * n.peak_trade_vol;
            if ore_bust || timber_bust || trade_bust {
                let sev = (if ore_bust { 0.45 * (0.36 - n.ore_rem) / 0.32 } else { 0.0 }
                    + if timber_bust { 0.35 * (0.25 - n.timber_frac) / 0.20 } else { 0.0 }
                    + if trade_bust { 0.30 } else { 0.0 })
                    .clamp(0.05, 0.55)
                    * waste_mult.clamp(0.35, 1.0);
                n.pop = (n.pop * (1.0 - 0.14 * sev)).max(0.25);
                n.ruin_mem = (n.ruin_mem * 0.996).max((0.28 + 0.72 * sev).clamp(0.0, 1.0));
                if n.ruin_mem >= 0.30 {
                    endogenous_ruin_events += 1;
                }
            }

            // 6. Persistent archaeological palimpsest ruin tracking
            if n.pop > n.peak_pop {
                n.peak_pop = n.pop;
            }
            if n.cap[3] > n.peak_struct {
                n.peak_struct = n.cap[3];
            }
            let drop = if n.peak_pop > 1.0 {
                (1.0 - n.pop / n.peak_pop).clamp(0.0, 1.0)
            } else {
                0.0
            };
            let inst_ruin = (drop * (0.35 + 0.65 * n.peak_struct)).clamp(0.0, 1.0);
            n.ruin_mem = (n.ruin_mem * 0.996).max(inst_ruin);
            n.ruin = n.ruin_mem;
            g_pop += n.pop;

            if record_kf {
                kf_bytes += core::mem::size_of::<MacroKeyframeCell>();
            }
        }
        if g_pop > peak_global_pop {
            peak_global_pop = g_pop;
        }
        if record_history && ((epoch + 1) % snap_stride == 0 || epoch + 1 == cfg.epochs) {
            snapshots.push(capture_snapshot(
                &raw_nodes,
                epoch + 1,
                cfg.dt_yr,
                overland_flow_sum,
                maritime_flow_sum,
                border_edges_epoch,
            ));
        }
    }

    #[cfg(not(target_arch = "wasm32"))]
    let elapsed_ms = start.elapsed().as_secs_f64() * 1000.0;
    #[cfg(target_arch = "wasm32")]
    let elapsed_ms = 0.0;
    let nf = len.max(1) as f64;
    let mut final_global_pop = 0.0;
    let mut mean_cap = [0.0; 5];
    let mut mean_traits = [0.0; 4];
    let mut max_ruin = 0.0f64;
    let mut ruin_count = 0usize;
    let mut mean_ore_rem = 0.0f64;
    let mut pol_counts: BTreeMap<u16, usize> = BTreeMap::new();
    for n in &raw_nodes {
        final_global_pop += n.pop;
        if n.polity_id > 0 {
            *pol_counts.entry(n.polity_id).or_insert(0) += 1;
        }
        for d in 0..5 {
            mean_cap[d] += n.cap[d];
        }
        for t in 0..4 {
            mean_traits[t] += n.traits[t];
        }
        mean_ore_rem += n.ore_rem;
        if n.ruin > max_ruin {
            max_ruin = n.ruin;
        }
        if n.ruin >= 0.30 {
            ruin_count += 1;
        }
        final_hasher.update(&n.id.to_le_bytes());
        final_hasher.update(&pack_node(n).to_bytes());
    }
    for v in &mut mean_cap {
        *v /= nf;
    }
    for v in &mut mean_traits {
        *v /= nf;
    }
    mean_ore_rem /= nf;
    let mut trait_std = [0.0; 4];
    for n in &raw_nodes {
        for t in 0..4 {
            let d = n.traits[t] - mean_traits[t];
            trait_std[t] += d * d;
        }
    }
    for v in &mut trait_std {
        *v = libm::sqrt(*v / nf);
    }

    // Collect top 180 highest-flow corridors deterministically for visualization
    let mut edge_list: Vec<CorridorSummary> = edges
        .iter()
        .map(|e| CorridorSummary {
            a: e.a,
            b: e.b,
            kind: e.kind,
            flow: e.last_flow,
        })
        .collect();
    edge_list.sort_by(|x, y| {
        y.flow
            .total_cmp(&x.flow)
            .then_with(|| x.a.cmp(&y.a))
            .then_with(|| x.b.cmp(&y.b))
    });
    edge_list.truncate(180);

    let active_polities = pol_counts.len();
    let max_pol_nodes = pol_counts.values().copied().max().unwrap_or(0);
    let largest_polity_share = max_pol_nodes as f64 / nf;

    SimulationOutput {
        nodes: raw_nodes,
        elapsed_ms,
        peak_global_pop,
        final_global_pop,
        mean_cap,
        mean_traits,
        trait_std,
        max_ruin,
        ruin_count,
        overland_edges,
        maritime_edges,
        coastal_nodes,
        total_trade_flow,
        mean_ore_rem,
        active_polities,
        largest_polity_share,
        border_edge_count: last_border_edges,
        endogenous_ruin_events,
        blake3_hex: blake3_hex(final_hasher.finalize().as_bytes()),
        keyframe_bytes_total: kf_bytes,
        top_corridors: edge_list,
        snapshots,
    }
}

/// Convenience wrapper without history recording.
pub fn simulate_millennia(
    raw_nodes: Vec<MacroNode>,
    edges_knn: usize,
    max_edge_km: f64,
    cfg: &EvolutionConfig,
) -> SimulationOutput {
    simulate_millennia_with_history(raw_nodes, edges_knn, max_edge_km, cfg, false)
}

#[allow(clippy::too_many_arguments)]
fn mk_node(
    id: u64,
    x: f64,
    y: f64,
    base_k: f64,
    timber: f64,
    coal: f64,
    iron: f64,
    copper: f64,
    hydro: f64,
    wind: f64,
    binder: f64,
    coastal: f64,
) -> MacroNode {
    MacroNode {
        id,
        pos_km: [x, y],
        lat_deg: 30.0 + y / 111.0,
        lon_deg: x / 111.3,
        z_m: 150.0,
        rock_id: 3,
        spherical: false,
        temp_c: 15.0 - y / 260.0,
        base_k,
        timber_init: timber,
        coal,
        iron,
        copper,
        tin: 0.0,
        pbzn: 0.0,
        ash_raw: 0.0,
        hydro,
        wind,
        ash_lime_binder: binder,
        stone: 0.65,
        coastal_access: coastal,
        pop: 2.0,
        peak_pop: 2.0,
        peak_struct: 0.08,
        ruin: 0.0,
        ruin_mem: 0.0,
        cap: [0.10, 0.06, 0.05, 0.08, 0.08],
        traits: [0.5; 4],
        timber_frac: 1.0,
        soil_health: 1.0,
        ore_rem: 1.0,
        trade_volume: 0.0,
        effective_coal: coal,
        effective_iron: iron,
        effective_copper: copper,
        effective_timber: timber,
        effective_binder: binder,
        shock_timer: 0,
        polity_id: 0,
        style_seed: 0,
        is_capital: false,
        peak_trade_vol: 0.0,
        timber_climax_m3_ha: 220.0 * timber.max(0.2),
        seasonal_range_c: 12.0,
        moisture: 0.55,
        fertility: 0.65,
    }
}

/// Build 3 distinct 36-node worlds for Gate R3-A capability divergence.
pub fn divergence_world(profile: u8) -> Vec<MacroNode> {
    let mut out = Vec::with_capacity(36);
    for gy in 0..6 {
        for gx in 0..6 {
            let id = (gy * 6 + gx) as u64 + 1;
            let (x, y) = (gx as f64 * 180.0, gy as f64 * 180.0);
            let node = match profile {
                // 0: Coal + Iron + Timber industrial basin
                0 => mk_node(id, x, y, 36.0, 0.85, 0.95, 0.90, 0.25, 0.15, 0.25, 0.30, 0.35),
                // 1: Zero-coal, high hydropower + wind + timber
                1 => mk_node(id, x, y, 34.0, 0.85, 0.00, 0.25, 0.20, 0.95, 0.90, 0.25, 0.60),
                // 2: Timber-poor, volcanic-ash + limestone + copper coast
                _ => mk_node(id, x, y, 32.0, 0.15, 0.00, 0.20, 0.85, 0.20, 0.45, 0.98, 0.90),
            };
            out.push(node);
        }
    }
    out
}

/// Build 64-node continent with distinct coastal trade hubs, isolated interior, and stressed zone.
pub fn culture_world() -> Vec<MacroNode> {
    let mut out = Vec::with_capacity(64);
    for gy in 0..8 {
        for gx in 0..8 {
            let id = (gy * 8 + gx) as u64 + 1;
            let is_coast = gx == 0 || gx == 7 || gy == 0 || gy == 7;
            let stressed = (2..=4).contains(&gx) && (2..=3).contains(&gy);
            let mut n = mk_node(
                id,
                gx as f64 * 190.0,
                gy as f64 * 190.0,
                if is_coast { 42.0 } else { 28.0 },
                if stressed { 0.45 } else { 0.95 },
                if stressed { 0.90 } else { 0.00 },
                if stressed { 0.90 } else { 0.00 },
                if stressed { 0.20 } else { 0.00 },
                if is_coast { 0.65 } else { 0.15 },
                if is_coast { 0.70 } else { 0.20 },
                0.40,
                if is_coast { 1.0 } else { 0.0 },
            );
            n.pop = if is_coast { 10.0 } else { 1.5 };
            out.push(n);
        }
    }
    out
}

/// Load real WorldBuilder V7 (`1154a9f`) `atlas` land graph with:
/// - Exact folded-depth `strata()` (stripping `fold_amp = 15.0` baseline)
/// - Live `R1::generate_deposits()` metallogeny (`Fe`, `Cu`, `Sn`, `Au`, `PbZn`)
/// - Geometric 8-octant spherical coastline detection
/// - Realistic latitude/coastal wind exposure
#[cfg(not(target_arch = "wasm32"))]
pub fn load_atlas_macro_nodes() -> (Vec<MacroNode>, BTreeMap<u8, usize>) {
    let path = PathBuf::from(env!("CARGO_MANIFEST_DIR"))
        .join("fixtures")
        .join("atlas_planet_land.csv");
    let text = fs::read_to_string(path).expect("atlas_planet_land.csv missing");
    parse_atlas_macro_nodes(&text)
}

/// Pure `&str` parser usable identically on native `aarch64` and `wasm32-unknown-unknown`.
/// Wires real `R1` metallogeny, real `R2` PFT/carrying-capacity/timber ODE inputs,
/// `v7_adapter::reconstruct_v7_wind_speed_ms`, and `O(N)` `CubeSpatialGrid` coastline detection.
pub fn parse_atlas_macro_nodes(text: &str) -> (Vec<MacroNode>, BTreeMap<u8, usize>) {
    let mut nodes = Vec::new();
    let mut l2_cells = Vec::new();
    let mut id_to_idx: BTreeMap<u64, usize> = BTreeMap::new();
    let mut rock_hist: BTreeMap<u8, usize> = BTreeMap::new();
    let mut raw_rain_temp: Vec<(f64, f64, f64, f64)> = Vec::new();

    for line in text.lines().skip(1) {
        let p: Vec<&str> = line.split(',').collect();
        if p.len() < 16 {
            continue;
        }
        let id: u64 = p[0].parse().unwrap_or(0);
        let lat: f64 = p[1].parse().unwrap_or(0.0);
        let lon: f64 = p[2].parse().unwrap_or(0.0);
        let z_m: f64 = p[3].parse().unwrap_or(0.0);
        let rain: f64 = p[4].parse().unwrap_or(0.0);
        let temp: f64 = p[5].parse().unwrap_or(0.0);
        let ash: f64 = p[8].parse().unwrap_or(0.0);
        let arc: f64 = p[9].parse().unwrap_or(0.0);
        let fold: f64 = p[11].parse().unwrap_or(15.0);
        let stress: f64 = p[12].parse().unwrap_or(0.0);
        let prov: u8 = p[13].parse().unwrap_or(0);

        let fold_excess = (fold - 15.0).max(0.0);
        let fold_norm = (fold_excess / 5.0).clamp(0.0, 1.0);
        let stress_norm = (stress / 0.25).clamp(0.0, 1.0);
        let rk = crate::v7_adapter::offline_csv_strata_rock_id(z_m, fold, prov);
        *rock_hist.entry(rk).or_insert(0) += 1;

        let x_km = lon * 111.3 * libm::cos(lat * DEG_TO_RAD);
        let y_km = lat * 111.3;
        let rain_f = (rain / (rain + 750.0)).clamp(0.0, 1.0);
        let sr_c = (4.0 + 20.0 * libm::fabs(libm::sin(lat * DEG_TO_RAD))).clamp(3.0, 26.0);
        let rock_fert = crate::rock(rk).fertility;
        let f_eff = effective_fertility(rock_fert, ash, if z_m < 350.0 { 0.35 } else { 0.05 });
        let moisture = (rain / 1600.0).clamp(0.05, 1.0);
        let pft = pft_weights(temp, sr_c, moisture, 0.0, f_eff, 0.03);
        let timber_max = climax_timber_m3_ha((rain_f * 1.15).clamp(0.1, 1.0), pft, f_eff, 0.85);
        let binder = if rk == 3 {
            0.45 + 0.55 * (ash / (ash + 0.08)).clamp(0.0, 1.0)
        } else {
            0.12
        };

        let idx = nodes.len();
        id_to_idx.insert(id, idx);
        l2_cells.push(L2CellInput {
            tile_id: id,
            pos_km: [x_km, y_km],
            area_km2: 70_000.0,
            province: prov,
            rock_id: rk,
            arc: arc.clamp(0.0, 1.0),
            rift: 0.0,
            fold: fold_norm,
            stress_norm,
        });
        raw_rain_temp.push((sr_c, moisture, f_eff, rain_f));

        nodes.push(MacroNode {
            id,
            pos_km: [x_km, y_km],
            lat_deg: lat,
            lon_deg: lon,
            z_m,
            rock_id: rk,
            spherical: true,
            temp_c: temp,
            base_k: 8.0, // Populated from real R2 carrying_capacities() once coastal_access is known.
            timber_init: (timber_max / 360.0).clamp(0.05, 1.0),
            coal: if prov == 2 || rk == 4 { 0.78 } else { 0.04 },
            iron: 0.03,
            copper: (arc * 0.65).clamp(0.0, 0.75),
            tin: 0.0,
            pbzn: 0.0,
            ash_raw: ash,
            hydro: (rain_f * (z_m / 1800.0).clamp(0.0, 1.0)).clamp(0.05, 1.0),
            wind: 0.25,
            ash_lime_binder: binder,
            stone: if rk == 0 || rk == 5 { 0.90 } else { 0.55 },
            coastal_access: 0.0,
            pop: 0.6,
            peak_pop: 0.6,
            peak_struct: 0.08,
            ruin: 0.0,
            ruin_mem: 0.0,
            cap: [0.10, 0.06, 0.05, 0.08, 0.08],
            traits: [0.5; 4],
            timber_frac: 1.0,
            soil_health: 1.0,
            ore_rem: 1.0,
            trade_volume: 0.0,
            effective_coal: 0.0,
            effective_iron: 0.0,
            effective_copper: 0.0,
            effective_timber: 0.0,
            effective_binder: binder,
            shock_timer: 0,
            polity_id: 0,
            style_seed: 0,
            is_capital: false,
            peak_trade_vol: 0.0,
            timber_climax_m3_ha: timber_max.max(40.0),
            seasonal_range_c: sr_c,
            moisture,
            fertility: f_eff,
        });
    }

    // 1. Run real R1 Cox-process metallogeny over folded-strata Atlas land cells!
    let deps = generate_deposits(
        &l2_cells,
        FormationParams {
            metallicity: 1.0,
            core_iron_fraction: 0.32,
            age_gyr: 4.54,
            ocean_world: true,
        },
        42,
    );
    let mut fe_raw = vec![0.0f64; nodes.len()];
    let mut cu_raw = vec![0.0f64; nodes.len()];
    let mut sn_raw = vec![0.0f64; nodes.len()];
    let mut pb_raw = vec![0.0f64; nodes.len()];
    for d in deps.values() {
        if let Some(&ni) = id_to_idx.get(&d.tile_id) {
            let wt = (libm::log1p(d.reserve_kt) / 9.5).clamp(0.25, 1.0);
            match d.kind {
                MineralKind::IronBif => fe_raw[ni] += wt,
                MineralKind::Copper => cu_raw[ni] += wt,
                MineralKind::Tin => sn_raw[ni] += wt,
                MineralKind::LeadZinc => pb_raw[ni] += wt,
                MineralKind::Gold => {}
            }
        }
    }

    // 2. O(N) CubeSpatialGrid 8-octant spherical coastline detection + real R2 carrying capacities!
    let uvecs: Vec<Vec3> = nodes
        .iter()
        .map(|nd| {
            let u = unit_vec(nd.lat_deg, nd.lon_deg);
            Vec3(u[0], u[1], u[2])
        })
        .collect();
    let grid = CubeSpatialGrid::build(&uvecs, 18);
    let max_coast_ang = (800.0 / EARTH_RADIUS_KM).min(core::f64::consts::PI);
    let mut hits = Vec::with_capacity(64);
    for i in 0..nodes.len() {
        let lat_r = nodes[i].lat_deg * DEG_TO_RAD;
        let lon_r = nodes[i].lon_deg * DEG_TO_RAD;
        let east = [-libm::sin(lon_r), libm::cos(lon_r), 0.0];
        let north = [
            -libm::sin(lat_r) * libm::cos(lon_r),
            -libm::sin(lat_r) * libm::sin(lon_r),
            libm::cos(lat_r),
        ];
        let ui = uvecs[i];
        let mut oct = [false; 8];
        let mut fe_halo = fe_raw[i];
        let mut cu_halo = cu_raw[i];
        let mut sn_halo = sn_raw[i];
        let mut pb_halo = pb_raw[i];
        grid.query_radius(ui, max_coast_ang, &mut hits);
        for &j in &hits {
            if i == j {
                continue;
            }
            let d = great_circle_km([ui.0, ui.1, ui.2], [uvecs[j].0, uvecs[j].1, uvecs[j].2]);
            if d > 800.0 {
                continue;
            }
            if d <= 360.0 {
                fe_halo += 0.25 * fe_raw[j];
                cu_halo += 0.25 * cu_raw[j];
                sn_halo += 0.25 * sn_raw[j];
                pb_halo += 0.25 * pb_raw[j];
            }
            let dv = [uvecs[j].0 - ui.0, uvecs[j].1 - ui.1, uvecs[j].2 - ui.2];
            let xe = dv[0] * east[0] + dv[1] * east[1] + dv[2] * east[2];
            let yn = dv[0] * north[0] + dv[1] * north[1] + dv[2] * north[2];
            let ang = libm::atan2(yn, xe) + core::f64::consts::PI;
            let bin = ((ang / (2.0 * core::f64::consts::PI) * 8.0) as usize).min(7);
            oct[bin] = true;
        }
        let empty = oct.iter().filter(|&&f| !f).count();
        let elev_boost = if nodes[i].z_m < 1100.0 {
            0.35
        } else if nodes[i].z_m < 1650.0 {
            0.15
        } else {
            0.0
        };
        let coast = if empty >= 3 {
            (0.45 + 0.14 * (empty as f64) + elev_boost).clamp(0.0, 1.0)
        } else if nodes[i].z_m < 500.0 {
            0.65
        } else {
            0.05
        };

        // Reconstruct physical wind speed from V7 pre-normalized climate() law.
        let est_slope = (libm::fabs(nodes[i].z_m) / 14000.0).clamp(0.005, 0.28);
        let wind_ms = reconstruct_v7_wind_speed_ms(lat_r, 3.0, est_slope, coast >= 0.55);
        let (sr_c, moisture, f_eff, rain_f) = raw_rain_temp[i];
        let gs = growing_season(nodes[i].temp_c, sr_c);
        let pft = pft_weights(nodes[i].temp_c, sr_c, moisture, 0.0, f_eff, est_slope);
        let caps = carrying_capacities(&CapInput {
            bio: (rain_f * 1.15).clamp(0.05, 1.0),
            gs,
            pft,
            f_eff,
            moisture,
            slope: est_slope,
            flood_silt: if nodes[i].z_m < 350.0 { 0.35 } else { 0.05 },
            spring_or_river: (rain_f * 0.8 + if nodes[i].z_m < 800.0 { 0.2 } else { 0.0 }).min(1.0),
            q_m3s: if nodes[i].z_m < 650.0 { 35.0 * rain_f } else { 5.0 * rain_f },
            is_coast: coast >= 0.55,
            upwell: 0.45,
            ice: if nodes[i].temp_c < -2.0 { 0.85 } else { 0.0 },
            era: BioEra::Neolithic,
        });
        let base_k = (1.5
            + caps.k_forage * 2.5
            + caps.k_pasture * 1.6
            + caps.k_agri * 1.8
            + caps.k_fishery * 0.75)
            .clamp(1.0, 62.0);

        nodes[i].coastal_access = coast;
        nodes[i].wind = (wind_ms / 11.5).clamp(0.08, 1.0);
        nodes[i].base_k = base_k;
        nodes[i].iron = (0.03 + fe_halo * 0.72).clamp(0.03, 1.0);
        nodes[i].copper = (nodes[i].copper + cu_halo * 0.78).clamp(0.0, 1.0);
        nodes[i].tin = (sn_halo * 0.78).clamp(0.0, 1.0);
        nodes[i].pbzn = (pb_halo * 0.75).clamp(0.0, 1.0);
        nodes[i].pop = if nodes[i].base_k > 20.0 && coast >= 0.55 {
            6.5
        } else if nodes[i].base_k > 16.0 {
            2.2
        } else {
            0.6
        };
    }

    (nodes, rock_hist)
}

/// Multi-planet stress presets for Gate `R3-G` (`R1 -> R2 -> R3 -> R7`).
#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub enum PlanetPreset {
    DesertZeroOcean,
    SuperEarth25g,
    Archipelago80Pct,
    LowMetalVolcanic,
}

impl PlanetPreset {
    pub fn name(self) -> &'static str {
        match self {
            PlanetPreset::DesertZeroOcean => "Desert 0% Ocean",
            PlanetPreset::SuperEarth25g => "Super-Earth 2.5g",
            PlanetPreset::Archipelago80Pct => "Archipelago 80% Ocean",
            PlanetPreset::LowMetalVolcanic => "Low-Metal Volcanic",
        }
    }

    pub fn spec(self) -> PlanetSpec {
        match self {
            PlanetPreset::DesertZeroOcean => PlanetSpec {
                land_fraction: 1.00,
                gravity_g: 1.0,
                metallicity: 1.0,
                core_iron_fraction: 0.32,
                age_gyr: 4.54,
                ocean_world: false,
                harmonic_threshold: -2.0,
                base_temp_c: 34.0,
                base_rain_mm: 95.0,
                ash_scale: 0.02,
                coal_base: 0.12,
            },
            PlanetPreset::SuperEarth25g => PlanetSpec {
                land_fraction: 0.35,
                gravity_g: 2.5,
                metallicity: 1.4,
                core_iron_fraction: 0.34,
                age_gyr: 4.54,
                ocean_world: true,
                harmonic_threshold: 0.32,
                base_temp_c: 24.0,
                base_rain_mm: 900.0,
                ash_scale: 0.08,
                coal_base: 0.55,
            },
            PlanetPreset::Archipelago80Pct => PlanetSpec {
                land_fraction: 0.18,
                gravity_g: 1.0,
                metallicity: 1.0,
                core_iron_fraction: 0.32,
                age_gyr: 4.54,
                ocean_world: true,
                harmonic_threshold: 0.85,
                base_temp_c: 27.0,
                base_rain_mm: 1550.0,
                ash_scale: 0.22,
                coal_base: 0.05,
            },
            PlanetPreset::LowMetalVolcanic => PlanetSpec {
                land_fraction: 0.30,
                gravity_g: 1.0,
                metallicity: 0.15,
                core_iron_fraction: 0.18,
                age_gyr: 1.8,
                ocean_world: true,
                harmonic_threshold: 0.42,
                base_temp_c: 26.0,
                base_rain_mm: 1100.0,
                ash_scale: 0.85,
                coal_base: 0.03,
            },
        }
    }

    pub fn gravity_g(self) -> f64 {
        self.spec().gravity_g
    }
}

/// Generate a deterministic spherical planet using explicit `PlanetSpec` spherical-harmonic
/// continental masks and real `CubeSpatialGrid` 8-octant geometric coastline detection.
pub fn generate_planet_nodes(preset: PlanetPreset, count: usize, seed: u64) -> Vec<MacroNode> {
    let sp = preset.spec();
    let mut rng = SplitMix64::from_seed(seed);
    let n = count.max(120);
    let mut nodes = Vec::with_capacity(n);
    let mut l2 = Vec::with_capacity(n);
    let golden = core::f64::consts::PI * (3.0 - libm::sqrt(5.0));

    // Deterministic oversampled Fibonacci scan keeping exactly `n` land points passing the continental mask.
    let total_scan = ((n as f64) / sp.land_fraction.max(0.10)).ceil() as usize * 3;
    for s_idx in 0..total_scan {
        if nodes.len() >= n {
            break;
        }
        let z_unit = 1.0 - 2.0 * ((s_idx as f64 + 0.5) / total_scan as f64);
        let lat_rad = libm::asin(z_unit.clamp(-1.0, 1.0));
        let lon_rad =
            ((s_idx as f64 * golden) % (2.0 * core::f64::consts::PI)) - core::f64::consts::PI;

        // Low-order harmonics form broad continents; higher-order harmonics form island arcs.
        let h_val = match preset {
            PlanetPreset::DesertZeroOcean => 1.0,
            PlanetPreset::SuperEarth25g => {
                libm::cos(2.0 * lon_rad) * libm::cos(lat_rad) + 0.55 * libm::sin(3.0 * lat_rad)
            }
            PlanetPreset::Archipelago80Pct => {
                libm::sin(5.0 * lon_rad) * libm::cos(4.0 * lat_rad)
                    + 0.70 * libm::cos(7.0 * lat_rad + 3.0 * lon_rad)
            }
            PlanetPreset::LowMetalVolcanic => {
                libm::cos(2.0 * lon_rad + 0.8) * libm::cos(lat_rad * 1.4)
                    + 0.50 * libm::sin(3.0 * lon_rad) * libm::sin(2.0 * lat_rad)
            }
        };
        if sp.ocean_world && h_val < sp.harmonic_threshold {
            continue;
        }

        let i = nodes.len();
        let lat_deg = lat_rad / DEG_TO_RAD;
        let lon_deg = lon_rad / DEG_TO_RAD;
        let relief_h = (h_val - sp.harmonic_threshold.max(0.0)).max(0.0);
        let z_m = match preset {
            PlanetPreset::DesertZeroOcean => {
                let basin = libm::sin(lat_rad * 3.0) * libm::cos(lon_rad * 2.0);
                (850.0 + 1400.0 * basin + (rng.next_f64() - 0.5) * 350.0).max(50.0)
            }
            PlanetPreset::SuperEarth25g => (180.0 + 2400.0 * relief_h + 250.0 * rng.next_f64()).max(50.0),
            PlanetPreset::Archipelago80Pct => (60.0 + 620.0 * relief_h + 180.0 * rng.next_f64()).max(20.0),
            PlanetPreset::LowMetalVolcanic => (180.0 + 1900.0 * relief_h + 260.0 * rng.next_f64()).max(40.0),
        };
        let rain = if !sp.ocean_world {
            if z_m < 320.0 { 420.0 } else { sp.base_rain_mm * (0.6 + 0.8 * rng.next_f64()) }
        } else {
            sp.base_rain_mm * (0.65 + 0.70 * rng.next_f64())
        };
        let temp = sp.base_temp_c - 30.0 * libm::fabs(libm::sin(lat_rad));
        let ash = sp.ash_scale * (0.55 + 0.90 * rng.next_f64());
        let arc = if matches!(preset, PlanetPreset::LowMetalVolcanic | PlanetPreset::Archipelago80Pct) {
            0.72
        } else if matches!(preset, PlanetPreset::SuperEarth25g) {
            0.40
        } else {
            0.15
        };
        let prov = match preset {
            PlanetPreset::DesertZeroOcean => 2u8,
            PlanetPreset::SuperEarth25g => 1u8,
            PlanetPreset::Archipelago80Pct | PlanetPreset::LowMetalVolcanic => 3u8,
        };
        let rk = match preset {
            PlanetPreset::DesertZeroOcean => if z_m < 320.0 { 3 } else { 2 },
            PlanetPreset::SuperEarth25g => 5,
            PlanetPreset::Archipelago80Pct => 1,
            PlanetPreset::LowMetalVolcanic => if i % 3 == 0 { 3 } else { 1 },
        };
        let x_km = lon_deg * 111.3 * libm::cos(lat_rad);
        let y_km = lat_deg * 111.3;
        let rain_f = (rain / (rain + 750.0)).clamp(0.0, 1.0);
        let sr_c = (6.0 + 18.0 * libm::fabs(libm::sin(lat_rad))).clamp(4.0, 24.0);
        let moisture = (rain / 1500.0).clamp(0.04, 1.0);
        let f_eff = effective_fertility(
            crate::rock(rk).fertility,
            ash,
            if z_m < 350.0 { 0.3 } else { 0.05 },
        );
        let pft = pft_weights(temp, sr_c, moisture, 0.0, f_eff, 0.04);
        let timber_max = climax_timber_m3_ha((rain_f * 1.1).clamp(0.05, 1.0), pft, f_eff, 0.85);
        let binder = if rk == 3 || matches!(preset, PlanetPreset::LowMetalVolcanic) {
            (0.42 + 0.55 * (ash / (ash + 0.10))).clamp(0.0, 1.0)
        } else {
            0.18
        };
        l2.push(L2CellInput {
            tile_id: i as u64 + 1,
            pos_km: [x_km, y_km],
            area_km2: 80_000.0,
            province: prov,
            rock_id: rk,
            arc,
            rift: 0.0,
            fold: if matches!(preset, PlanetPreset::SuperEarth25g) { 0.85 } else { 0.35 },
            stress_norm: 0.45,
        });
        nodes.push(MacroNode {
            id: i as u64 + 1,
            pos_km: [x_km, y_km],
            lat_deg,
            lon_deg,
            z_m,
            rock_id: rk,
            spherical: true,
            temp_c: temp,
            base_k: 8.0, // Filled below after geometric coastline detection via real R2 carrying_capacities()
            timber_init: (timber_max / 360.0).clamp(0.05, 1.0),
            coal: sp.coal_base,
            iron: 0.02,
            copper: if matches!(preset, PlanetPreset::LowMetalVolcanic) { 0.03 } else { 0.08 * arc },
            tin: 0.0,
            pbzn: 0.0,
            ash_raw: ash,
            hydro: (rain_f * (z_m / 1800.0).clamp(0.05, 1.0)).clamp(0.05, 1.0),
            wind: 0.25,
            ash_lime_binder: binder,
            stone: 0.72,
            coastal_access: 0.0,
            pop: 2.0,
            peak_pop: 2.0,
            peak_struct: 0.08,
            ruin: 0.0,
            ruin_mem: 0.0,
            cap: [0.10, 0.06, 0.05, 0.08, 0.08],
            traits: [0.5; 4],
            timber_frac: 1.0,
            soil_health: 1.0,
            ore_rem: 1.0,
            trade_volume: 0.0,
            effective_coal: sp.coal_base,
            effective_iron: 0.02,
            effective_copper: 0.02,
            effective_timber: (timber_max / 360.0).clamp(0.05, 1.0),
            effective_binder: binder,
            shock_timer: 0,
            polity_id: 0,
            style_seed: 0,
            is_capital: false,
            peak_trade_vol: 0.0,
            timber_climax_m3_ha: timber_max.max(40.0),
            seasonal_range_c: sr_c,
            moisture,
            fertility: f_eff,
        });
    }

    // Geometric 8-octant coastline detection on ocean worlds (zero hardcoded coastal values!).
    let gp = GraphTopologyParams {
        land_fraction: sp.land_fraction,
        ..GraphTopologyParams::default()
    };
    let d_char = characteristic_node_spacing_km(nodes.len(), &gp);
    let coast_radius_km = (2.1 * d_char).max(650.0);
    let uvecs: Vec<Vec3> = nodes
        .iter()
        .map(|nd| {
            let u = unit_vec(nd.lat_deg, nd.lon_deg);
            Vec3(u[0], u[1], u[2])
        })
        .collect();
    let grid = CubeSpatialGrid::build(&uvecs, 18);
    let mut hits = Vec::with_capacity(64);
    for i in 0..nodes.len() {
        let coast = if !sp.ocean_world {
            0.0
        } else {
            let lat_r = nodes[i].lat_deg * DEG_TO_RAD;
            let lon_r = nodes[i].lon_deg * DEG_TO_RAD;
            let east = [-libm::sin(lon_r), libm::cos(lon_r), 0.0];
            let north = [
                -libm::sin(lat_r) * libm::cos(lon_r),
                -libm::sin(lat_r) * libm::sin(lon_r),
                libm::cos(lat_r),
            ];
            let ui = uvecs[i];
            let mut oct = [false; 8];
            grid.query_radius(ui, coast_radius_km / EARTH_RADIUS_KM, &mut hits);
            for &j in &hits {
                if i == j {
                    continue;
                }
                let dv = [uvecs[j].0 - ui.0, uvecs[j].1 - ui.1, uvecs[j].2 - ui.2];
                let xe = dv[0] * east[0] + dv[1] * east[1] + dv[2] * east[2];
                let yn = dv[0] * north[0] + dv[1] * north[1] + dv[2] * north[2];
                let ang = libm::atan2(yn, xe) + core::f64::consts::PI;
                let bin = ((ang / (2.0 * core::f64::consts::PI) * 8.0) as usize).min(7);
                oct[bin] = true;
            }
            let empty = oct.iter().filter(|&&f| !f).count();
            if empty >= 3 {
                (0.45 + 0.14 * empty as f64).clamp(0.0, 1.0)
            } else {
                0.08
            }
        };
        let lat_rad = nodes[i].lat_deg * DEG_TO_RAD;
        let rain_f = nodes[i].moisture.clamp(0.05, 1.0);
        let gs = growing_season(nodes[i].temp_c, nodes[i].seasonal_range_c);
        let pft = pft_weights(
            nodes[i].temp_c,
            nodes[i].seasonal_range_c,
            nodes[i].moisture,
            0.0,
            nodes[i].fertility,
            0.04,
        );
        let caps = carrying_capacities(&CapInput {
            bio: (rain_f * 1.1).clamp(0.05, 1.0),
            gs,
            pft,
            f_eff: nodes[i].fertility,
            moisture: nodes[i].moisture,
            slope: if matches!(preset, PlanetPreset::SuperEarth25g) { 0.14 } else { 0.04 },
            flood_silt: if nodes[i].z_m < 350.0 { 0.3 } else { 0.05 },
            spring_or_river: rain_f,
            q_m3s: 30.0 * rain_f,
            is_coast: coast >= gp.coastal_threshold,
            upwell: 0.45,
            ice: if nodes[i].temp_c < -2.0 { 0.8 } else { 0.0 },
            era: BioEra::Neolithic,
        });
        let base_k = (1.5
            + caps.k_forage * 2.5
            + caps.k_pasture * 1.5
            + caps.k_agri * 1.7
            + caps.k_fishery * 0.8)
            .clamp(1.0, 62.0);
        let wind_ms = reconstruct_v7_wind_speed_ms(lat_rad, 3.0, 0.05, coast >= gp.coastal_threshold);
        nodes[i].coastal_access = coast;
        nodes[i].base_k = base_k;
        nodes[i].wind = (wind_ms / 11.5).clamp(0.08, 1.0);
        nodes[i].pop = if base_k > 15.0 { 4.2 } else { 1.4 };
        nodes[i].peak_pop = nodes[i].pop;
    }

    let deps = generate_deposits(
        &l2,
        FormationParams {
            metallicity: sp.metallicity,
            core_iron_fraction: sp.core_iron_fraction,
            age_gyr: sp.age_gyr,
            ocean_world: sp.ocean_world,
        },
        seed as u32,
    );
    for d in deps.values() {
        let idx = (d.tile_id - 1) as usize;
        if idx < nodes.len() {
            let wt = (libm::log1p(d.reserve_kt) / 9.5).clamp(0.15, 0.95);
            match d.kind {
                MineralKind::IronBif => nodes[idx].iron = (nodes[idx].iron + wt * sp.metallicity.min(1.0)).clamp(0.02, 1.0),
                MineralKind::Copper => nodes[idx].copper = (nodes[idx].copper + wt * sp.metallicity.min(1.0)).clamp(0.01, 1.0),
                MineralKind::Tin => nodes[idx].tin = (nodes[idx].tin + wt * sp.metallicity.min(1.0)).clamp(0.0, 1.0),
                MineralKind::LeadZinc => nodes[idx].pbzn = (nodes[idx].pbzn + wt * sp.metallicity.min(1.0)).clamp(0.0, 1.0),
                MineralKind::Gold => {}
            }
        }
    }
    nodes
}

/// Deterministic `10,000`-node full-`k=8`-scale spherical globe for native vs. WASM parity & timing.
pub fn run_10k_globe_benchmark() -> SimulationOutput {
    let sp = PlanetPreset::SuperEarth25g.spec();
    let nodes = generate_planet_nodes(PlanetPreset::SuperEarth25g, 10_000, 7777);
    let cfg = EvolutionConfig {
        epochs: 400,
        gravity_g: 1.0,
        graph: GraphTopologyParams {
            land_fraction: sp.land_fraction,
            ..GraphTopologyParams::default()
        },
        ..EvolutionConfig::default()
    };
    simulate_millennia(nodes, 6, 0.0, &cfg)
}

#[derive(Clone, Debug)]
pub struct MultiPlanetRow {
    pub name: &'static str,
    pub gravity_g: f64,
    pub nodes: usize,
    pub coastal_pct: f64,
    pub overland_edges: usize,
    pub maritime_edges: usize,
    pub maritime_edge_share: f64,
    pub final_pop: f64,
    pub mean_t_furnace_c: f64,
    pub mean_binder: f64,
    pub active_polities: usize,
    pub border_edges: usize,
    pub ruin_count: usize,
    pub r7_max_floors: u8,
    pub blake3_prefix: String,
}

pub fn run_multiplanet_suite() -> Vec<MultiPlanetRow> {
    let presets = [
        PlanetPreset::DesertZeroOcean,
        PlanetPreset::SuperEarth25g,
        PlanetPreset::Archipelago80Pct,
        PlanetPreset::LowMetalVolcanic,
    ];
    let mut rows = Vec::with_capacity(presets.len());
    for (idx, preset) in presets.iter().enumerate() {
        let sp = preset.spec();
        let nodes = generate_planet_nodes(*preset, 1000, 1000 + idx as u64 * 79);
        let cfg = EvolutionConfig {
            gravity_g: sp.gravity_g,
            epochs: 280,
            graph: GraphTopologyParams {
                land_fraction: sp.land_fraction,
                ..GraphTopologyParams::default()
            },
            ..EvolutionConfig::default()
        };
        let sim = simulate_millennia(nodes, 6, 0.0, &cfg);
        let total_e = (sim.overland_edges + sim.maritime_edges).max(1) as f64;
        let g_ms2 = sp.gravity_g * crate::EARTH_GRAVITY;
        let mech = crate::r7_grammars::eval_structural_mechanics(
            crate::r7_grammars::StructuralSystem::MortaredMasonry,
            4,
            6.0,
            g_ms2,
            0.25,
        );
        rows.push(MultiPlanetRow {
            name: preset.name(),
            gravity_g: sp.gravity_g,
            nodes: sim.nodes.len(),
            coastal_pct: 100.0 * sim.coastal_nodes as f64 / sim.nodes.len().max(1) as f64,
            overland_edges: sim.overland_edges,
            maritime_edges: sim.maritime_edges,
            maritime_edge_share: sim.maritime_edges as f64 / total_e,
            final_pop: sim.final_global_pop,
            mean_t_furnace_c: furnace_temp_c(sim.mean_cap[1]),
            mean_binder: sim.nodes.iter().map(|n| n.effective_binder).sum::<f64>()
                / sim.nodes.len().max(1) as f64,
            active_polities: sim.active_polities,
            border_edges: sim.border_edge_count,
            ruin_count: sim.ruin_count,
            r7_max_floors: mech.f_max_phys,
            blake3_prefix: sim.blake3_hex[..16].to_string(),
        });
    }
    rows
}

#[derive(Debug)]
pub struct R3Report {
    pub coal_t_furnace: f64,
    pub hydro_t_furnace: f64,
    pub hydro_motive: f64,
    pub ash_struct: f64,
    pub coal_struct: f64,
    pub hub_trade_vs_interior: (f64, f64),
    pub hub_innov_vs_interior: (f64, f64),
    pub stressed_steward_vs_abundant: (f64, f64),
    pub culture_trait_std: [f64; 4],
    pub collapse_max_ruin: f64,
    pub collapse_ruin_count: usize,
    pub collapse_survival_ratio: f64,
    pub atlas_nodes: usize,
    pub atlas_coastal_nodes: usize,
    pub atlas_overland_edges: usize,
    pub atlas_maritime_edges: usize,
    pub atlas_rock_hist: BTreeMap<u8, usize>,
    pub atlas_elapsed_ms: f64,
    pub atlas_base_pop: f64,
    pub atlas_base_survival: f64,
    pub atlas_base_t_furnace: f64,
    pub atlas_low_res_t_furnace: f64,
    pub atlas_low_trade_pop: f64,
    pub atlas_high_trade_pop: f64,
    pub atlas_low_trade_coastal_pop: f64,
    pub atlas_high_trade_coastal_pop: f64,
    pub atlas_low_steward_ruins: usize,
    pub atlas_high_steward_ruins: usize,
    pub atlas_low_steward_ore: f64,
    pub atlas_high_steward_ore: f64,
    pub atlas_ruin_count: usize,
    pub atlas_active_polities: usize,
    pub atlas_border_edges: usize,
    pub atlas_zero_shock_low_stew_ruins: usize,
    pub atlas_zero_shock_high_stew_ruins: usize,
    pub atlas_zero_shock_scarce_ruins: usize,
    pub multiplanet_rows: Vec<MultiPlanetRow>,
    pub atlas_blake3: String,
    pub keyframe_bytes: usize,
    pub raw_250x10k_mb: f64,
}

#[cfg(not(target_arch = "wasm32"))]
pub fn run_r3_diagnostics() -> R3Report {
    let base_cfg = EvolutionConfig::default();
    let w0 = simulate_millennia(divergence_world(0), 4, 280.0, &base_cfg);
    let w1 = simulate_millennia(divergence_world(1), 4, 280.0, &base_cfg);
    let w2 = simulate_millennia(divergence_world(2), 4, 280.0, &base_cfg);

    let cult = simulate_millennia(culture_world(), 4, 280.0, &base_cfg);
    let (mut ht, mut it, mut hi, mut ii, mut ss, mut ab) = (0.0, 0.0, 0.0, 0.0, 0.0, 0.0);
    let (mut hn, mut in_, mut sn, mut an) = (0.0f64, 0.0f64, 0.0f64, 0.0f64);
    for n in &cult.nodes {
        if n.coastal_access > 0.5 {
            ht += n.traits[1];
            hi += n.traits[0];
            hn += 1.0;
        } else {
            it += n.traits[1];
            ii += n.traits[0];
            in_ += 1.0;
        }
        if n.coal > 0.5 {
            ss += n.traits[2];
            sn += 1.0;
        } else if n.coastal_access < 0.5 {
            ab += n.traits[2];
            an += 1.0;
        }
    }

    let col_cfg = EvolutionConfig {
        initial_traits: [0.65, 0.55, 0.22, 0.55],
        drift_rate: 0.004,
        shock_amp: 1.15,
        ..base_cfg
    };
    let col = simulate_millennia(culture_world(), 4, 280.0, &col_cfg);

    // Live WorldBuilder V7 (1154a9f) coupled R1+R4+R3 10,000-year benchmark & sensitivity
    let (atlas_nodes, atlas_rock_hist) = load_atlas_macro_nodes();
    let atlas_base = simulate_millennia(atlas_nodes.clone(), 6, 620.0, &base_cfg);
    let atlas_low_res = simulate_millennia(
        atlas_nodes.clone(),
        6,
        620.0,
        &EvolutionConfig {
            resource_mult: 0.25,
            ..base_cfg
        },
    );
    let atlas_low_trade = simulate_millennia(
        atlas_nodes.clone(),
        6,
        620.0,
        &EvolutionConfig {
            initial_traits: [0.50, 0.15, 0.50, 0.50],
            drift_rate: 0.002,
            ..base_cfg
        },
    );
    let atlas_high_trade = simulate_millennia(
        atlas_nodes.clone(),
        6,
        620.0,
        &EvolutionConfig {
            initial_traits: [0.50, 0.85, 0.50, 0.60],
            drift_rate: 0.002,
            ..base_cfg
        },
    );
    let atlas_low_steward = simulate_millennia(
        atlas_nodes.clone(),
        6,
        620.0,
        &EvolutionConfig {
            initial_traits: [0.60, 0.55, 0.20, 0.55],
            drift_rate: 0.002,
            ..base_cfg
        },
    );
    let atlas_high_steward = simulate_millennia(
        atlas_nodes.clone(),
        6,
        620.0,
        &EvolutionConfig {
            initial_traits: [0.50, 0.50, 0.85, 0.45],
            drift_rate: 0.002,
            ..base_cfg
        },
    );
    // Gate R3-F: Zero-shock endogenous resource-exhaustion boom-bust ruins & polities.
    let atlas_zs_low_stew = simulate_millennia(
        atlas_nodes.clone(),
        6,
        620.0,
        &EvolutionConfig {
            initial_traits: [0.60, 0.55, 0.15, 0.55],
            drift_rate: 0.001,
            shock_amp: 0.0,
            ..base_cfg
        },
    );
    let atlas_zs_high_stew = simulate_millennia(
        atlas_nodes.clone(),
        6,
        620.0,
        &EvolutionConfig {
            initial_traits: [0.50, 0.50, 0.88, 0.45],
            drift_rate: 0.001,
            shock_amp: 0.0,
            ..base_cfg
        },
    );
    let atlas_zs_scarce = simulate_millennia(
        atlas_nodes,
        6,
        620.0,
        &EvolutionConfig {
            initial_traits: [0.55, 0.55, 0.25, 0.55],
            drift_rate: 0.001,
            resource_mult: 0.25,
            shock_amp: 0.0,
            ..base_cfg
        },
    );
    let multiplanet_rows = run_multiplanet_suite();

    let atlas_low_trade_coastal_pop: f64 = atlas_low_trade
        .nodes
        .iter()
        .filter(|n| n.coastal_access >= 0.55)
        .map(|n| n.pop)
        .sum();
    let atlas_high_trade_coastal_pop: f64 = atlas_high_trade
        .nodes
        .iter()
        .filter(|n| n.coastal_access >= 0.55)
        .map(|n| n.pop)
        .sum();

    let keyframe_bytes = core::mem::size_of::<MacroKeyframeCell>();
    let raw_250x10k_mb = (250usize * 10_000 * keyframe_bytes) as f64 / (1024.0 * 1024.0);

    R3Report {
        coal_t_furnace: furnace_temp_c(w0.mean_cap[1]),
        hydro_t_furnace: furnace_temp_c(w1.mean_cap[1]),
        hydro_motive: w1.mean_cap[2],
        ash_struct: w2.mean_cap[3],
        coal_struct: w0.mean_cap[3],
        hub_trade_vs_interior: (ht / hn.max(1.0), it / in_.max(1.0)),
        hub_innov_vs_interior: (hi / hn.max(1.0), ii / in_.max(1.0)),
        stressed_steward_vs_abundant: (ss / sn.max(1.0), ab / an.max(1.0)),
        culture_trait_std: cult.trait_std,
        collapse_max_ruin: col.max_ruin,
        collapse_ruin_count: col.ruin_count,
        collapse_survival_ratio: col.final_global_pop / col.peak_global_pop.max(1.0),
        atlas_nodes: atlas_base.nodes.len(),
        atlas_coastal_nodes: atlas_base.coastal_nodes,
        atlas_overland_edges: atlas_base.overland_edges,
        atlas_maritime_edges: atlas_base.maritime_edges,
        atlas_rock_hist,
        atlas_elapsed_ms: atlas_base.elapsed_ms,
        atlas_base_pop: atlas_base.final_global_pop,
        atlas_base_survival: atlas_base.final_global_pop / atlas_base.peak_global_pop.max(1.0),
        atlas_base_t_furnace: furnace_temp_c(atlas_base.mean_cap[1]),
        atlas_low_res_t_furnace: furnace_temp_c(atlas_low_res.mean_cap[1]),
        atlas_low_trade_pop: atlas_low_trade.final_global_pop,
        atlas_high_trade_pop: atlas_high_trade.final_global_pop,
        atlas_low_trade_coastal_pop,
        atlas_high_trade_coastal_pop,
        atlas_low_steward_ruins: atlas_low_steward.ruin_count,
        atlas_high_steward_ruins: atlas_high_steward.ruin_count,
        atlas_low_steward_ore: atlas_low_steward.mean_ore_rem,
        atlas_high_steward_ore: atlas_high_steward.mean_ore_rem,
        atlas_ruin_count: atlas_base.ruin_count,
        atlas_active_polities: atlas_base.active_polities,
        atlas_border_edges: atlas_base.border_edge_count,
        atlas_zero_shock_low_stew_ruins: atlas_zs_low_stew.ruin_count,
        atlas_zero_shock_high_stew_ruins: atlas_zs_high_stew.ruin_count,
        atlas_zero_shock_scarce_ruins: atlas_zs_scarce.ruin_count,
        multiplanet_rows,
        atlas_blake3: atlas_base.blake3_hex,
        keyframe_bytes,
        raw_250x10k_mb,
    }
}

#[cfg(all(test, not(target_arch = "wasm32")))]
mod tests {
    use super::*;

    #[test]
    fn gate_r3_a_emergent_capability_divergence() {
        let rep = run_r3_diagnostics();
        assert!(
            rep.coal_t_furnace > rep.hydro_t_furnace + 180.0,
            "coal world should reach higher T_furnace than zero-coal hydro world: coal={:.1}, hydro={:.1}",
            rep.coal_t_furnace,
            rep.hydro_t_furnace
        );
        assert!(
            rep.hydro_motive > 0.50,
            "zero-coal hydro/wind world must still develop high motive power: {:.3}",
            rep.hydro_motive
        );
        assert!(
            rep.ash_struct > rep.coal_struct,
            "volcanic-ash+limestone coast should beat coal basin on structural binder capability: ash={:.3}, coal={:.3}",
            rep.ash_struct,
            rep.coal_struct
        );
    }

    #[test]
    fn gate_r3_b_spatial_cultural_trait_evolution() {
        let rep = run_r3_diagnostics();
        assert!(
            rep.hub_trade_vs_interior.0 > rep.hub_trade_vs_interior.1 + 0.08,
            "coastal hubs must evolve higher trade openness: {:?}",
            rep.hub_trade_vs_interior
        );
        assert!(
            rep.hub_innov_vs_interior.0 > rep.hub_innov_vs_interior.1 + 0.05,
            "coastal hubs must evolve higher innovation: {:?}",
            rep.hub_innov_vs_interior
        );
        assert!(
            rep.stressed_steward_vs_abundant.0 > rep.stressed_steward_vs_abundant.1 + 0.05,
            "depleted zones must evolve higher stewardship: {:?}",
            rep.stressed_steward_vs_abundant
        );
        let max_std = rep.culture_trait_std.iter().copied().fold(0.0f64, f64::max);
        assert!(
            max_std > 0.04,
            "expected spatial trait divergence > 0.04, got {:?}",
            rep.culture_trait_std
        );
    }

    #[test]
    fn gate_r3_c_collapse_depletion_and_palimpsest() {
        let rep = run_r3_diagnostics();
        assert!(
            rep.collapse_ruin_count >= 1 && rep.collapse_max_ruin > 0.35,
            "expected >=1 collapsed ruin hub (>0.35), got count={} max={:.3}",
            rep.collapse_ruin_count,
            rep.collapse_max_ruin
        );
        assert!(
            rep.collapse_survival_ratio > 0.20,
            "global population must survive collapse (>20% of peak): {:.3}",
            rep.collapse_survival_ratio
        );
    }

    #[test]
    fn gate_r3_d_live_atlas_10kyr_and_sensitivity() {
        let rep = run_r3_diagnostics();
        assert_eq!(rep.atlas_nodes, 2007);
        assert!(
            rep.atlas_rock_hist.get(&3).copied().unwrap_or(0) > 0,
            "folded-depth strata must expose limestone (rock 3): {:?}",
            rep.atlas_rock_hist
        );
        assert!(
            rep.atlas_rock_hist.get(&2).copied().unwrap_or(0) > 0,
            "folded-depth strata must expose sandstone (rock 2): {:?}",
            rep.atlas_rock_hist
        );
        assert!(
            rep.atlas_maritime_edges > 50,
            "expected active maritime sea lanes on spherical Atlas, got {}",
            rep.atlas_maritime_edges
        );
        assert!(
            rep.atlas_ruin_count >= 5 && rep.atlas_ruin_count < 800,
            "expected localized palimpsest ruins [5..800] on default Atlas, got {}",
            rep.atlas_ruin_count
        );
        assert!(
            rep.atlas_base_survival > 0.60,
            "default Atlas global survival too low: {:.3}",
            rep.atlas_base_survival
        );
        assert!(
            rep.atlas_high_trade_pop > rep.atlas_low_trade_pop * 1.08,
            "high_trade must lift Atlas pop > +8% vs low_trade: low={:.0}, high={:.0}",
            rep.atlas_low_trade_pop,
            rep.atlas_high_trade_pop
        );
        assert!(
            rep.atlas_high_trade_coastal_pop > rep.atlas_low_trade_coastal_pop * 1.10,
            "high_trade must lift Atlas coastal pop > +10% vs low_trade: low={:.0}, high={:.0}",
            rep.atlas_low_trade_coastal_pop,
            rep.atlas_high_trade_coastal_pop
        );
        assert!(
            rep.atlas_low_steward_ruins > rep.atlas_high_steward_ruins
                || rep.atlas_low_steward_ore < rep.atlas_high_steward_ore - 0.02,
            "low stewardship must deplete more/create more ruins than high stewardship: ruins {} vs {}, ore {:.3} vs {:.3}",
            rep.atlas_low_steward_ruins,
            rep.atlas_high_steward_ruins,
            rep.atlas_low_steward_ore,
            rep.atlas_high_steward_ore
        );
        assert!(
            rep.atlas_base_t_furnace > rep.atlas_low_res_t_furnace + 65.0,
            "resource_mult slider must shift T_furnace: base={:.1}, low={:.1}",
            rep.atlas_base_t_furnace,
            rep.atlas_low_res_t_furnace
        );
        assert!(
            rep.atlas_elapsed_ms < 5000.0,
            "10kyr live atlas run too slow even in debug: {:.1} ms",
            rep.atlas_elapsed_ms
        );
    }

    #[test]
    fn gate_r3_e_determinism_and_opfs_budget() {
        assert_eq!(core::mem::size_of::<MacroKeyframeCell>(), 20);
        let raw_mb = (250usize * 10_000 * core::mem::size_of::<MacroKeyframeCell>()) as f64
            / (1024.0 * 1024.0);
        assert!(
            raw_mb <= 50.0,
            "250x10k keyframes exceed 50 MiB budget (<< 120 MiB): {raw_mb:.2} MiB"
        );

        let cfg = EvolutionConfig::default();
        let (mut fwd, _) = load_atlas_macro_nodes();
        fwd.truncate(220);
        let mut rev = fwd.clone();
        rev.reverse();
        let out1 = simulate_millennia(fwd, 6, 620.0, &cfg);
        let out2 = simulate_millennia(rev, 6, 620.0, &cfg);
        assert_eq!(out1.blake3_hex, out2.blake3_hex);
    }

    #[test]
    fn gate_r3_f_zero_shock_endogenous_ruins_and_polities() {
        let rep = run_r3_diagnostics();
        assert!(
            (10..=90).contains(&rep.atlas_active_polities) && rep.atlas_border_edges > 50,
            "expected consolidated regional polities [10..90] and borders >50, got {} polities / {} borders",
            rep.atlas_active_polities,
            rep.atlas_border_edges
        );
        assert!(
            rep.atlas_zero_shock_low_stew_ruins > rep.atlas_zero_shock_high_stew_ruins,
            "at shock_amp=0, low stewardship must produce strictly more exhaustion ruins: low={} high={}",
            rep.atlas_zero_shock_low_stew_ruins,
            rep.atlas_zero_shock_high_stew_ruins
        );
        assert!(
            rep.atlas_zero_shock_scarce_ruins > 0,
            "resource-scarce zero-shock run must trigger endogenous boom-bust ruins"
        );
    }

    #[test]
    fn gate_r3_g_multiplanet_stress_suite() {
        let rows = run_multiplanet_suite();
        assert_eq!(rows.len(), 4);
        let desert = &rows[0];
        let super_e = &rows[1];
        let arch = &rows[2];
        let low_metal = &rows[3];
        for r in &rows {
            assert!(
                r.overland_edges > 0,
                "{} must have connected overland edges, got 0",
                r.name
            );
        }
        assert_eq!(desert.maritime_edges, 0, "0% ocean world must have 0 sea lanes");
        assert!(
            desert.overland_edges > 1000 && desert.active_polities < 120,
            "0% ocean world must form connected multi-node polities: ov={} pol={}",
            desert.overland_edges,
            desert.active_polities
        );
        assert!(
            super_e.maritime_edges > 0 && low_metal.maritime_edges > 0 && arch.maritime_edges > 0,
            "ocean worlds must have active maritime lanes"
        );
        assert!(
            super_e.r7_max_floors < 30,
            "2.5g super-Earth must have strictly lower masonry floor ceiling: {}",
            super_e.r7_max_floors
        );
        assert!(
            arch.maritime_edge_share > super_e.maritime_edge_share
                && arch.maritime_edge_share > low_metal.maritime_edge_share,
            "archipelago must have highest maritime share: arch={:.3} super={:.3} low={:.3}",
            arch.maritime_edge_share,
            super_e.maritime_edge_share,
            low_metal.maritime_edge_share
        );
        assert!(
            low_metal.mean_binder > desert.mean_binder,
            "volcanic low-metal world must have higher pozzolanic binder than desert: {:.3} vs {:.3}",
            low_metal.mean_binder,
            desert.mean_binder
        );
    }
}
