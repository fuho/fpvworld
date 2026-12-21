//! Track R3: Coupled `R1 + R2 + R4 + R3` Adaptive `50 ka -> Present` Evolution Engine.
//!
//! - Exact 3-band adaptive schedule (`50–12 ka @ 200 yr`, `12–2 ka @ 50 yr`, `2 ka–0 @ 10 yr`)
//!   emitting 239 keyframes (`t0 = 50,000 BP` + `38` + `100` + `100`, hitting `12k`, `2k`, `0` exactly).
//! - Live coupling to WorldBuilder V7.1 `Planet.recent` (`1 kyr` anomaly record) and 12 glacial
//!   states (`Planet.cycle[0..12]` + `ice_frames`) with emergent/submerging continental shelves.
//! - Timestep-invariant exponential ODE updates so band transitions introduce zero jump.
//! - Pure-Rust `libm`, `blake3`, `BTreeMap`, `SplitMix64` — bit-exact across native & WASM.

use crate::adapter::{MacroNodeInput, MacroPlanetView};
use crate::biosphere::{
    carrying_capacities, climax_timber_m3_ha, effective_fertility, growing_season, pft_weights,
    step_timber_ode,
};
use crate::config::{LivingWorldConfig, LIVING_NAMESPACE};
use crate::grammars::furnace_temp_c;
use crate::materials::{generate_deposits_for_nodes, DepositRecord, DepositSiteInput, MineralKind};
use crate::transport::{
    depleted_extract_cost, multi_source_price_dijkstra, quantize_cost, MaterialClass,
};
use crate::v7_adapter::CubeSpatialGrid;
use crate::SplitMix64;
use planet_math::V;
use planet_solvers::history;
use planet_solvers::strata;
use planet_topology::ico::NONE;
use serde::Serialize;
use std::collections::BTreeMap;

pub const FLAG_ACTIVE_HUB: u8 = 1 << 0;
pub const FLAG_RUIN_SITE: u8 = 1 << 1;
pub const FLAG_SHOCKED: u8 = 1 << 2;
pub const FLAG_DEPLETED: u8 = 1 << 3;
pub const FLAG_EMERGED_LAND: u8 = 1 << 4;
pub const FLAG_GLACIATED: u8 = 1 << 5;

/// Compact keyframe record (exact size = `20 B/node`, `LW-018`/`LW-025`).
#[repr(C)]
#[derive(Clone, Copy, Debug, Default, PartialEq, Eq)]
pub struct MacroKeyframeCell {
    pub pop_q: u16,
    pub ruin_q: u8,
    pub cap: [u8; 5],
    pub traits: [u8; 4],
    pub stocks: [u8; 3],
    pub flags: u8,
    pub polity_id: u16,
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

#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub enum EdgeKind {
    Overland = 0,
    Maritime = 1,
}

#[derive(Clone, Copy, Debug)]
struct GraphEdge {
    a: usize,
    b: usize,
    dist_km: f64,
    slope: f64,
    kind: EdgeKind,
}

#[derive(Clone, Copy, Debug, Serialize)]
pub struct CorridorSegment {
    pub a_node: u32,
    pub b_node: u32,
    pub flux_norm: f32,
    pub kind: u8, // 0=overland, 1=maritime
}

#[derive(Clone, Debug, Serialize)]
pub struct SettlementSummary {
    pub node_idx: u32,
    pub ico_id: u32,
    pub lat_deg: f64,
    pub lon_deg: f64,
    pub pop_density: f64,
    pub t_furnace_c: f64,
    pub ruin: f64,
    pub polity_id: u16,
    pub emerged: bool,
}

#[derive(Clone, Debug, Serialize)]
pub struct LivingMacroTotals {
    pub final_pop_density_sum: f64,
    pub emerged_nodes: usize,
    pub glaciated_nodes: usize,
    pub active_hubs: usize,
    pub ruin_sites: usize,
    pub polity_count: usize,
    pub border_edges: usize,
    pub endogenous_ruin_events: usize,
    pub inundation_ruin_events: usize,
    pub max_t_furnace_c: f64,
    pub mean_t_furnace_c: f64,
    pub deposit_count: usize,
}

#[derive(Clone, Debug, Serialize)]
pub struct LivingMacroSummary {
    pub world_key: String,
    pub config_blake3: String,
    pub state_blake3: String,
    pub macro_k: u8,
    pub n_ico: usize,
    pub n_active: usize,
    pub frame_count: usize,
    pub frame_years: Vec<f64>,
    pub band_boundaries_yr: Vec<f64>,
    pub pop_log_cap: f64,
    pub totals: LivingMacroTotals,
    pub top_settlements: Vec<SettlementSummary>,
}

#[derive(Clone, Debug, Serialize)]
pub struct LivingDiffSummary {
    pub baseline_blake3: String,
    pub counterfactual_blake3: String,
    pub diff_blake3: String,
    pub changed_nodes: usize,
    pub total_nodes: usize,
    pub delta_pop_sum: f64,
    pub mean_abs_delta_t_furnace_c: f64,
    pub delta_polities: i64,
    pub delta_ruin_sites: i64,
}

#[derive(Clone, Debug)]
struct LiveNodeState {
    input: MacroNodeInput,
    lat_rad: f64,
    lon_rad: f64,
    pop: f64,
    ruin: f64,
    cap: [f64; 5],
    traits: [f64; 4],
    timber_m3_ha: f64,
    climax_timber: f64,
    soil_health: f64,
    ore_rem: f64,
    ore_base: f64,
    ore_reserve: f64,
    ore_extracted: f64,
    has_coal: bool,
    has_pozzolana: bool,
    has_lime: bool,
    has_iron: bool,
    has_copper: bool,
    has_tin: bool,
    has_salt: bool,
    polity_id: u16,
    style_seed: u16,
    prev_trade_flux: f64,
    trade_flux: f64,
    shock_timer_yr: f64,
    emerged: bool,
    glaciated: bool,
    was_emerged: bool,
    rock_id: u8,
}

/// Cached output of one `50 ka -> Present` macro simulation.
#[derive(Clone)]
pub struct MacroRunResult {
    pub summary: LivingMacroSummary,
    pub positions: Vec<V>,                    // n_active unit vectors
    pub meta: Vec<[f32; 4]>,                  // [lat_rad, lon_rad, z_m, coast_dist_km]
    pub ico_ids: Vec<u32>,                    // n_active -> ico_id
    pub ico_to_node: Vec<i32>,                // n_ico -> node_idx or -1
    pub triangles: Vec<[u32; 3]>,             // level k triangles
    pub sea_level_curve: Vec<[f32; 3]>,       // [before_yr, sea_level_m, ice_01] per frame
    pub frames: Vec<Vec<u8>>,                 // frame_count x (n_active * 20 B)
    pub corridors: Vec<Vec<CorridorSegment>>, // per frame
    pub state_blake3_bytes: [u8; 32],
    edges_cache: Vec<GraphEdge>,
    price_sources_cache: Vec<Vec<(u32, u64)>>, // 7 materials
    pub pop_log_cap: f64,
    cost_scale: f64,
    lambda_dep: f64,
}

impl MacroRunResult {
    pub fn keyframe_bytes(&self, frame_idx: usize) -> &[u8] {
        self.frames.get(frame_idx).map(Vec::as_slice).unwrap_or(&[])
    }

    pub fn corridors_for_frame(&self, frame_idx: usize, max_segs: usize) -> &[CorridorSegment] {
        let Some(list) = self.corridors.get(frame_idx) else {
            return &[];
        };
        let len = list.len().min(max_segs);
        &list[..len]
    }

    /// Compute deterministic landed material price field `P_m(x, frame)` on demand (`LW-004`, `LW-008`).
    pub fn price_field(&self, frame_idx: usize, material_id: u8) -> Vec<f32> {
        let n = self.positions.len();
        let Some(frame) = self.frames.get(frame_idx) else {
            return vec![1.0; n];
        };
        let mat_idx = (material_id as usize).min(MaterialClass::ALL.len() - 1);
        let mat = MaterialClass::from_u8(mat_idx as u8);
        let alpha = mat.base_alpha();

        let mut adj: Vec<Vec<(u32, u64)>> = vec![Vec::new(); n];
        let f_bytes = frame;
        let is_passable = |idx: usize| -> bool {
            let flags = f_bytes[idx * 20 + 15];
            (flags & FLAG_EMERGED_LAND) != 0 && (flags & FLAG_GLACIATED) == 0
        };

        for e in &self.edges_cache {
            let flags_a = f_bytes[e.a * 20 + 15];
            let flags_b = f_bytes[e.b * 20 + 15];
            let c_org = 0.5 * (f_bytes[e.a * 20 + 7] as f64 + f_bytes[e.b * 20 + 7] as f64) / 255.0;
            let mode_phi = match e.kind {
                EdgeKind::Overland => {
                    if !is_passable(e.a) || !is_passable(e.b) {
                        continue;
                    }
                    (1.0 - 0.72 * c_org).clamp(0.18, 1.0)
                }
                EdgeKind::Maritime => {
                    if c_org < 0.14 {
                        continue;
                    }
                    (0.28 - 0.18 * c_org).clamp(0.06, 0.28)
                }
            };
            let polity_a = u16::from_le_bytes([f_bytes[e.a * 20 + 16], f_bytes[e.a * 20 + 17]]);
            let polity_b = u16::from_le_bytes([f_bytes[e.b * 20 + 16], f_bytes[e.b * 20 + 17]]);
            let tariff = if polity_a != polity_b && polity_a > 0 && polity_b > 0 {
                1.25
            } else {
                1.0
            };
            let slope_pen = 1.0 + 14.0 * e.slope * e.slope;
            let edge_cost = (e.dist_km * 0.0022) * mode_phi * slope_pen * tariff;
            let q = quantize_cost(edge_cost, self.cost_scale);
            let _ = (flags_a, flags_b);
            adj[e.a].push((e.b as u32, q));
            adj[e.b].push((e.a as u32, q));
        }

        let mut sources = self.price_sources_cache[mat_idx].clone();
        // Apply current frame's remaining ore stock depletion multiplier (`LW-009`).
        if mat == MaterialClass::Iron || mat == MaterialClass::Fuel {
            for (nid, base_q) in &mut sources {
                let ore_rem = f_bytes[*nid as usize * 20 + 14] as f64 / 255.0;
                let extracted = (1.0 - ore_rem).clamp(0.0, 1.0);
                let mult = depleted_extract_cost(1.0, extracted, 1.0, self.lambda_dep);
                *base_q = quantize_cost((*base_q as f64 / self.cost_scale) * mult, self.cost_scale);
            }
        }

        if sources.is_empty() {
            return vec![1.0; n];
        }

        let raw = multi_source_price_dijkstra(n, &adj, &sources, alpha, self.cost_scale);
        let finite_max = raw
            .iter()
            .copied()
            .filter(|v| v.is_finite())
            .fold(1.0f64, f64::max);
        raw.into_iter()
            .map(|v| {
                if v.is_finite() {
                    (v / finite_max).clamp(0.0, 1.0) as f32
                } else {
                    1.0
                }
            })
            .collect()
    }
}

#[inline]
fn q_u8(v: f64) -> u8 {
    libm::floor(v.clamp(0.0, 1.0) * 255.0 + 0.5) as u8
}

#[inline]
fn decode_pop_q(pop_q: u16, pop_log_cap: f64) -> f64 {
    libm::expm1((pop_q as f64 / 65535.0) * libm::log1p(pop_log_cap.max(1.0)))
}

fn interpolate_sea_level(view: &dyn MacroPlanetView, ice_01: f64) -> f64 {
    let cycle = view.glacial_cycle();
    if cycle.is_empty() {
        return ice_01.clamp(0.0, 1.0) * view.lowstand_m();
    }
    let base = view.present_sea_level_m();
    let f = ice_01.clamp(0.0, 1.0);
    // Match `water.rs::phase(k)` ordering: 0 = present, 11 = LGM lowstand.
    let mut prev_p = 0.0;
    let mut prev_l = cycle[0].level_m - base;
    for (k, b) in cycle.iter().enumerate().skip(1) {
        let p = planet_solvers::water::phase(k);
        let l = b.level_m - base;
        if f <= p {
            let t = ((f - prev_p) / (p - prev_p).max(1e-9)).clamp(0.0, 1.0);
            return prev_l + (l - prev_l) * t;
        }
        prev_p = p;
        prev_l = l;
    }
    prev_l
}

fn interpolate_node_ice(ice_cycle: &[f32; 12], ice_01: f64) -> f64 {
    let f = ice_01.clamp(0.0, 1.0);
    let mut prev_p = 0.0;
    let mut prev_h = ice_cycle[0] as f64;
    for (k, &hk) in ice_cycle.iter().enumerate().skip(1) {
        let p = planet_solvers::water::phase(k);
        let h = hk as f64;
        if f <= p {
            let t = ((f - prev_p) / (p - prev_p).max(1e-9)).clamp(0.0, 1.0);
            return prev_h + (h - prev_h) * t;
        }
        prev_p = p;
        prev_h = h;
    }
    prev_h
}

fn pack_frame(
    nodes: &[LiveNodeState],
    cfg: &LivingWorldConfig,
) -> (Vec<u8>, usize, usize, usize, usize) {
    let log_cap = libm::log1p(cfg.evolution.pop_log_cap.max(1.0));
    let mut bytes = Vec::with_capacity(nodes.len() * 20);
    let mut emerged = 0usize;
    let mut glaciated = 0usize;
    let mut hubs = 0usize;
    let mut ruins = 0usize;

    for n in nodes {
        let pop_norm = (libm::log1p(n.pop.max(0.0)) / log_cap).clamp(0.0, 1.0);
        let mut flags = 0u8;
        if n.emerged {
            flags |= FLAG_EMERGED_LAND;
            emerged += 1;
        }
        if n.glaciated {
            flags |= FLAG_GLACIATED;
            glaciated += 1;
        }
        if n.emerged && !n.glaciated && n.pop >= cfg.evolution.hub_pop_threshold {
            flags |= FLAG_ACTIVE_HUB;
            hubs += 1;
        }
        if n.ruin >= cfg.evolution.ruin_flag_threshold {
            flags |= FLAG_RUIN_SITE;
            ruins += 1;
        }
        if n.shock_timer_yr > 0.0 {
            flags |= FLAG_SHOCKED;
        }
        let timber_frac = if n.climax_timber > 1e-3 {
            (n.timber_m3_ha / n.climax_timber).clamp(0.0, 1.0)
        } else {
            0.0
        };
        if n.ore_rem < 0.25 || timber_frac < 0.25 {
            flags |= FLAG_DEPLETED;
        }
        let cell = MacroKeyframeCell {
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
            stocks: [q_u8(timber_frac), q_u8(n.soil_health), q_u8(n.ore_rem)],
            flags,
            polity_id: n.polity_id,
            style_seed: n.style_seed,
        };
        bytes.extend_from_slice(&cell.to_bytes());
    }
    (bytes, emerged, glaciated, hubs, ruins)
}

/// Run the full coupled `R1 + R2 + R4 + R3` `50 ka -> Present` simulation against a `MacroPlanetView`.
pub fn run_living_macro(
    view: &dyn MacroPlanetView,
    cfg: &LivingWorldConfig,
) -> Result<MacroRunResult, String> {
    cfg.validate()?;
    let target_k = view.effective_level(cfg.evolution.macro_k);
    let all_inputs = view.aggregate_macro_nodes(target_k);
    let triangles = view.macro_triangles(target_k).to_vec();
    let n_ico = all_inputs.len();
    let radius_km = view.physics().radius_km.max(100.0);
    let lowstand_m = view.lowstand_m().min(0.0);
    let cooling_c = view.glacial_cooling_c();
    let world_key = view.world_key();
    let config_hash = cfg.config_blake3();
    let base_seed = view.seed() ^ cfg.seed_salt;

    // Active nodes include present land AND continental shelves exposed at LGM lowstand.
    let mut ico_ids = Vec::new();
    let mut ico_to_node = vec![-1i32; n_ico];
    let mut active_inputs = Vec::new();
    for (ico, inp) in all_inputs.into_iter().enumerate() {
        if inp.z_m as f64 > lowstand_m - 2.0 {
            let nid = active_inputs.len();
            ico_ids.push(ico as u32);
            ico_to_node[ico] = nid as i32;
            active_inputs.push(inp);
        }
    }
    let n_active = active_inputs.len();
    if n_active == 0 {
        return Err("Planet has no emerged land or shelf nodes above lowstand".into());
    }

    // Track R1: Folded-strata metallogeny & material deposits across active nodes.
    let deposits: Vec<DepositRecord> =
        generate_deposits_for_nodes(base_seed, n_active, &cfg.materials, |idx| {
            let a = &active_inputs[idx];
            DepositSiteInput {
                ico_id: a.ico_id,
                depth_m: (a.z_m as f64).abs() + a.fold_offset_m as f64,
                province: a.province,
                fold_amp: a.fold_amp as f64,
                stress_mag: a.stress_mag as f64,
                arc: a.arc as f64,
                shield: a.shield as f64,
                ash: a.ash as f64,
                salt: a.salt,
                coast_dist_km: a.coast_dist_km as f64,
                rain_mm_yr: a.rain_mm_yr as f64,
            }
        });

    let mut deposit_map: BTreeMap<usize, Vec<DepositRecord>> = BTreeMap::new();
    for d in &deposits {
        deposit_map.entry(d.node_idx).or_default().push(*d);
    }

    // Initialize state vectors at `t0 = schedule[0].start_before_yr` (`50,000 BP`).
    let t0 = cfg.evolution.schedule[0].start_before_yr;
    let cp0 = history::sample(view.recent_climate(), t0);
    let ice0 = cp0.ice.clamp(0.0, 1.0);
    let sea0 = interpolate_sea_level(view, ice0);

    let mut positions = Vec::with_capacity(n_active);
    let mut meta = Vec::with_capacity(n_active);
    let mut nodes = Vec::with_capacity(n_active);
    let mut price_sources: Vec<Vec<(u32, u64)>> = vec![Vec::new(); MaterialClass::ALL.len()];

    for (idx, inp) in active_inputs.iter().enumerate() {
        let lat_rad = libm::asin(inp.pos.2.clamp(-1.0, 1.0));
        let lon_rad = libm::atan2(inp.pos.1, inp.pos.0);
        positions.push(inp.pos);
        meta.push([lat_rad as f32, lon_rad as f32, inp.z_m, inp.coast_dist_km]);

        let rock_id = strata(
            inp.z_m as f64 + inp.fold_offset_m as f64,
            inp.province.min(4),
        )
        .id;
        let deps = deposit_map.get(&idx);
        let mut ore_reserve = 0.0;
        let mut has_coal = false;
        let mut has_pozz = false;
        let mut has_fe = false;
        let mut has_cu = false;
        let mut has_sn = false;
        let mut has_salt = inp.salt;
        if let Some(list) = deps {
            for d in list {
                match d.kind {
                    MineralKind::Iron => {
                        has_fe = true;
                        ore_reserve += d.reserve;
                    }
                    MineralKind::Copper => {
                        has_cu = true;
                        ore_reserve += d.reserve * 0.8;
                    }
                    MineralKind::Tin => {
                        has_sn = true;
                        ore_reserve += d.reserve * 0.6;
                    }
                    MineralKind::LeadZinc | MineralKind::Gold => {
                        ore_reserve += d.reserve * 0.4;
                    }
                    MineralKind::Coal => has_coal = true,
                    MineralKind::Pozzolana => has_pozz = true,
                    MineralKind::Salt => has_salt = true,
                }
            }
        }
        let has_lime = rock_id == 3;
        let ore_base = if ore_reserve > 0.0 { 1.0 } else { 0.0 };

        // Register R4 material sources canonically.
        let cs = cfg.transport.cost_scale;
        if rock_id == 0 || rock_id == 1 || rock_id == 5 {
            price_sources[MaterialClass::Stone as usize]
                .push((idx as u32, quantize_cost(0.22, cs)));
        }
        if has_lime {
            price_sources[MaterialClass::Lime as usize].push((idx as u32, quantize_cost(0.25, cs)));
        }
        if has_fe {
            price_sources[MaterialClass::Iron as usize].push((idx as u32, quantize_cost(0.35, cs)));
        }
        if has_pozz {
            price_sources[MaterialClass::HydraulicConcrete as usize]
                .push((idx as u32, quantize_cost(0.30, cs)));
        }
        if has_coal {
            price_sources[MaterialClass::Fuel as usize].push((idx as u32, quantize_cost(0.28, cs)));
        }
        if rock_id == 4 || inp.q_m3_s > 250.0 {
            price_sources[MaterialClass::Clay as usize].push((idx as u32, quantize_cost(0.20, cs)));
        }

        let ice_m0 = interpolate_node_ice(&inp.ice_cycle_m, ice0);
        let emerged = inp.z_m as f64 > sea0;
        let glaciated = ice_m0 >= cfg.evolution.ice_barrier_m;
        let temp_eff = inp.temp_c as f64 - ice0 * cooling_c;
        let rain_eff = (inp.rain_mm_yr as f64) * (1.0 - ice0) + (inp.lgm_rain_mm_yr as f64) * ice0;
        let moisture = (rain_eff / 1600.0).clamp(0.0, 1.0);
        let season_range = (inp.summer_c - inp.winter_c).abs() as f64;
        let f_eff =
            effective_fertility(planet_solvers::rock(rock_id).fertility, inp.ash as f64, 0.2);
        let pft = pft_weights(temp_eff, season_range, moisture, 0.0, f_eff, 0.03);
        let climax = climax_timber_m3_ha(pft, temp_eff, moisture, f_eff);
        if climax > 95.0 {
            price_sources[MaterialClass::Timber as usize]
                .push((idx as u32, quantize_cost(0.20, cs)));
        }

        let habitable_warm = emerged && !glaciated && temp_eff > 4.0 && rain_eff > 260.0;
        let mut rng = SplitMix64::keyed(base_seed, 0x5233_0001, inp.ico_id as u64);
        let seed_pop = if habitable_warm && rng.next_f64() < 0.35 {
            cfg.evolution.seed_pop_density * (0.6 + 0.8 * rng.next_f64())
        } else {
            0.0
        };

        nodes.push(LiveNodeState {
            input: *inp,
            lat_rad,
            lon_rad,
            pop: seed_pop,
            ruin: 0.0,
            cap: [0.10, 0.06, 0.05, 0.04, 0.06],
            traits: [
                cfg.evolution.innovation,
                cfg.evolution.trade_openness,
                cfg.evolution.stewardship,
                cfg.evolution.expansionism,
            ],
            timber_m3_ha: climax * 0.92,
            climax_timber: climax,
            soil_health: 0.85,
            ore_rem: ore_base,
            ore_base,
            ore_reserve: ore_reserve.max(0.0),
            ore_extracted: 0.0,
            has_coal,
            has_pozzolana: has_pozz,
            has_lime,
            has_iron: has_fe,
            has_copper: has_cu,
            has_tin: has_sn,
            has_salt,
            polity_id: 0,
            style_seed: 0,
            prev_trade_flux: 0.0,
            trade_flux: 0.0,
            shock_timer_yr: 0.0,
            emerged,
            glaciated,
            was_emerged: emerged,
            rock_id,
        });
    }

    // Build deterministic overland + maritime graph via V7.1 adjacency & `CubeSpatialGrid`.
    let level_adj = view.macro_adj(target_k);
    let mut edges: Vec<GraphEdge> = Vec::new();
    let mut adj_edges: Vec<Vec<usize>> = vec![Vec::new(); n_active];
    for (a, &ico_a) in ico_ids.iter().enumerate() {
        let pa = positions[a];
        for &ico_bn in &level_adj[ico_a as usize] {
            if ico_bn == NONE {
                break;
            }
            let b_i = ico_to_node[ico_bn as usize];
            if b_i < 0 {
                continue;
            }
            let b = b_i as usize;
            if b <= a {
                continue;
            }
            let pb = positions[b];
            let dist_km = radius_km * libm::acos(pa.dot(pb).clamp(-1.0, 1.0));
            let slope = libm::fabs((nodes[a].input.z_m - nodes[b].input.z_m) as f64)
                / (dist_km * 1000.0).max(1.0);
            let ei = edges.len();
            edges.push(GraphEdge {
                a,
                b,
                dist_km,
                slope,
                kind: EdgeKind::Overland,
            });
            adj_edges[a].push(ei);
            adj_edges[b].push(ei);
        }
    }

    // Add coastal maritime candidate edges using O(N) `CubeSpatialGrid`.
    let coastal_indices: Vec<usize> = (0..n_active)
        .filter(|&i| nodes[i].input.coast_dist_km < 260.0)
        .collect();
    if coastal_indices.len() > 1 {
        let grid = CubeSpatialGrid::build(&positions, 16);
        let max_angle = (cfg.evolution.graph.max_maritime_km / radius_km).min(0.65);
        let mut neighbors = Vec::new();
        for &a in &coastal_indices {
            grid.query_radius(positions[a], max_angle, &mut neighbors);
            let mut cands: Vec<(u64, usize, f64)> = Vec::new();
            for &b in &neighbors {
                if b <= a || nodes[b].input.coast_dist_km >= 260.0 {
                    continue;
                }
                let dist_km =
                    radius_km * libm::acos(positions[a].dot(positions[b]).clamp(-1.0, 1.0));
                if dist_km < 220.0 || dist_km > cfg.evolution.graph.max_maritime_km {
                    continue;
                }
                let dk = libm::round(dist_km * 100.0) as u64;
                cands.push((dk, b, dist_km));
            }
            cands.sort_unstable_by_key(|&(dk, b, _)| (dk, b));
            for (_, b, dist_km) in cands
                .into_iter()
                .take(cfg.evolution.graph.max_maritime_neighbors)
            {
                let already = adj_edges[a].iter().any(|&ei| {
                    let e = edges[ei];
                    (e.a == a && e.b == b) || (e.a == b && e.b == a)
                });
                if !already {
                    let ei = edges.len();
                    edges.push(GraphEdge {
                        a,
                        b,
                        dist_km,
                        slope: 0.0,
                        kind: EdgeKind::Maritime,
                    });
                    adj_edges[a].push(ei);
                    adj_edges[b].push(ei);
                }
            }
        }
    }

    // Track output frames, curves, corridors & BLAKE3 digest.
    let mut frames = Vec::new();
    let mut frame_years = Vec::new();
    let mut sea_level_curve = Vec::new();
    let mut corridors = Vec::new();
    let mut state_hasher = blake3::Hasher::new();
    state_hasher.update(LIVING_NAMESPACE);
    state_hasher.update(world_key.as_bytes());
    state_hasher.update(&config_hash);

    let mut next_polity_id: u16 = 1;
    let mut endogenous_ruin_events = 0usize;
    let mut inundation_ruin_events = 0usize;
    let mut band_boundaries_yr = vec![t0];
    for b in &cfg.evolution.schedule {
        band_boundaries_yr.push(b.end_before_yr);
    }

    let collect_corridors =
        |nodes: &[LiveNodeState], edges: &[GraphEdge], max_segs: usize| -> Vec<CorridorSegment> {
            let mut ranked: Vec<(u64, usize, f64, u8)> = Vec::new();
            for (ei, e) in edges.iter().enumerate() {
                let na = &nodes[e.a];
                let nb = &nodes[e.b];
                let flux = match e.kind {
                    EdgeKind::Overland => {
                        if !na.emerged || !nb.emerged || na.glaciated || nb.glaciated {
                            continue;
                        }
                        let trade_avg = 0.5 * (na.traits[1] + nb.traits[1]);
                        let org_avg = 0.5 * (na.cap[4] + nb.cap[4]);
                        (libm::sqrt(na.pop * nb.pop) * trade_avg * (0.25 + org_avg))
                            / (1.0 + 0.002 * e.dist_km + 22.0 * e.slope)
                    }
                    EdgeKind::Maritime => {
                        if !na.emerged || !nb.emerged || na.glaciated || nb.glaciated {
                            continue;
                        }
                        let org_avg = 0.5 * (na.cap[4] + nb.cap[4]);
                        let mot_avg = 0.5 * (na.cap[2] + nb.cap[2]);
                        if org_avg < cfg.evolution.graph.maritime_c_org_gate
                            || mot_avg < cfg.evolution.graph.maritime_c_motive_gate
                        {
                            continue;
                        }
                        (libm::sqrt(na.pop * nb.pop) * 0.5 * (na.traits[1] + nb.traits[1]) * 1.45)
                            / (1.0 + 0.0009 * e.dist_km)
                    }
                };
                if flux > 0.35 {
                    let key = u64::MAX - libm::round(flux * 1000.0) as u64;
                    ranked.push((key, ei, flux, e.kind as u8));
                }
            }
            ranked.sort_unstable_by_key(|&(k, ei, _, _)| (k, ei));
            let max_flux = ranked.first().map(|r| r.2).unwrap_or(1.0).max(1e-6);
            ranked
                .into_iter()
                .take(max_segs)
                .map(|(_, ei, f, kind)| {
                    let e = edges[ei];
                    CorridorSegment {
                        a_node: e.a as u32,
                        b_node: e.b as u32,
                        flux_norm: (f / max_flux).clamp(0.0, 1.0) as f32,
                        kind,
                    }
                })
                .collect()
        };

    // Emit initial t0 frame.
    let (f0, _, _, _, _) = pack_frame(&nodes, cfg);
    state_hasher.update(&f0);
    frames.push(f0);
    frame_years.push(t0);
    sea_level_curve.push([t0 as f32, sea0 as f32, ice0 as f32]);
    corridors.push(collect_corridors(
        &nodes,
        &edges,
        cfg.evolution.polity.max_corridors_per_frame,
    ));

    // Adaptive 3-band integration loop.
    let mut prev_pop = vec![0.0f64; n_active];
    let mut prev_traits = vec![[0.0f64; 4]; n_active];
    let mut prev_cap = vec![[0.0f64; 5]; n_active];
    let mut prev_polity = vec![0u16; n_active];
    let mut polity_scores = vec![0.0f64; n_active];

    let mut elapsed_total_yr = 0.0f64;
    for band in &cfg.evolution.schedule {
        let steps = band.step_count();
        let dt = band.dt_yr;
        for step_i in 1..=steps {
            let before_yr = (band.start_before_yr - step_i as f64 * dt).max(band.end_before_yr);
            elapsed_total_yr += dt;

            // Live V7.1 climate & 12-state glacial sea-level forcing.
            let cp = history::sample(view.recent_climate(), before_yr);
            let ice_01 = cp.ice.clamp(0.0, 1.0);
            let sea_m = interpolate_sea_level(view, ice_01);

            for i in 0..n_active {
                let n = &mut nodes[i];
                let ice_m = interpolate_node_ice(&n.input.ice_cycle_m, ice_01);
                n.was_emerged = n.emerged;
                n.emerged = n.input.z_m as f64 > sea_m;
                n.glaciated = ice_m >= cfg.evolution.ice_barrier_m;
                n.prev_trade_flux = n.trade_flux;
                n.trade_flux = 0.0;
                if n.shock_timer_yr > 0.0 {
                    n.shock_timer_yr = (n.shock_timer_yr - dt).max(0.0);
                }
                prev_pop[i] = n.pop;
                prev_traits[i] = n.traits;
                prev_cap[i] = n.cap;
                prev_polity[i] = n.polity_id;
                polity_scores[i] = 0.0;
            }

            // Compute inter-node trade flux & neighbor diffusion deterministically.
            let mut pop_inflow = vec![0.0f64; n_active];
            let mut cap_diff = vec![[0.0f64; 5]; n_active];
            let mut trait_diff = vec![[0.0f64; 4]; n_active];
            let mut deg_w = vec![0.0f64; n_active];

            for e in &edges {
                let a = e.a;
                let b = e.b;
                let pass_a = nodes[a].emerged && !nodes[a].glaciated;
                let pass_b = nodes[b].emerged && !nodes[b].glaciated;
                if !pass_a && !pass_b {
                    continue;
                }
                let dist_term = match e.kind {
                    EdgeKind::Overland => {
                        if !pass_a || !pass_b {
                            continue;
                        }
                        1.0 / (1.0 + 0.0022 * e.dist_km + 18.0 * e.slope)
                    }
                    EdgeKind::Maritime => {
                        if !pass_a || !pass_b {
                            continue;
                        }
                        let org_avg = 0.5 * (prev_cap[a][4] + prev_cap[b][4]);
                        let mot_avg = 0.5 * (prev_cap[a][2] + prev_cap[b][2]);
                        if org_avg < cfg.evolution.graph.maritime_c_org_gate
                            || mot_avg < cfg.evolution.graph.maritime_c_motive_gate
                        {
                            continue;
                        }
                        1.45 / (1.0 + 0.0009 * e.dist_km)
                    }
                };
                let tariff =
                    if prev_polity[a] != prev_polity[b] && prev_polity[a] > 0 && prev_polity[b] > 0
                    {
                        1.0 / (1.0 + cfg.evolution.polity.border_tariff_friction)
                    } else {
                        1.0
                    };
                let trade_open = 0.5 * (prev_traits[a][1] + prev_traits[b][1]);
                let w = dist_term * trade_open * tariff;
                let flux = libm::sqrt(prev_pop[a] * prev_pop[b]) * w;
                nodes[a].trade_flux += flux;
                nodes[b].trade_flux += flux;

                // Migration down population-density gradient (exp-normalized by dt).
                let mig = 0.00035 * w * (prev_pop[a] - prev_pop[b]) * dt;
                pop_inflow[b] += mig;
                pop_inflow[a] -= mig;

                // Capability & cultural diffusion.
                let dw = w * (0.25 + 0.75 * (prev_pop[a] + prev_pop[b]) / 120.0).min(1.8);
                deg_w[a] += dw;
                deg_w[b] += dw;
                for c in 0..5 {
                    cap_diff[a][c] += dw * (prev_cap[b][c] - prev_cap[a][c]).max(0.0);
                    cap_diff[b][c] += dw * (prev_cap[a][c] - prev_cap[b][c]).max(0.0);
                }
                for t in 0..4 {
                    trait_diff[a][t] += dw * (prev_traits[b][t] - prev_traits[a][t]);
                    trait_diff[b][t] += dw * (prev_traits[a][t] - prev_traits[b][t]);
                }

                // Polity influence pressure across connected edges.
                if prev_polity[a] > 0 && prev_polity[a] != prev_polity[b] {
                    let press = prev_pop[a] * prev_traits[a][3] * (0.35 + prev_cap[a][4]) * w;
                    if press > polity_scores[b] {
                        polity_scores[b] = press;
                    }
                }
                if prev_polity[b] > 0 && prev_polity[b] != prev_polity[a] {
                    let press = prev_pop[b] * prev_traits[b][3] * (0.35 + prev_cap[b][4]) * w;
                    if press > polity_scores[a] {
                        polity_scores[a] = press;
                    }
                }
            }

            // Emergent shelf inundation retreat: move flooded pop onto best emerged neighbor.
            for i in 0..n_active {
                if nodes[i].was_emerged && !nodes[i].emerged && prev_pop[i] > 0.2 {
                    nodes[i].ruin = (nodes[i].ruin + cfg.evolution.inundation_ruin_bump).min(1.0);
                    inundation_ruin_events += 1;
                    let mut best_nb = None;
                    let mut best_z = -1e9;
                    for &ei in &adj_edges[i] {
                        let e = edges[ei];
                        let other = if e.a == i { e.b } else { e.a };
                        if nodes[other].emerged
                            && !nodes[other].glaciated
                            && (nodes[other].input.z_m as f64) > best_z
                        {
                            best_z = nodes[other].input.z_m as f64;
                            best_nb = Some(other);
                        }
                    }
                    if let Some(nb) = best_nb {
                        pop_inflow[nb] += 0.72 * prev_pop[i];
                    }
                    nodes[i].pop = 0.0;
                    nodes[i].polity_id = 0;
                }
            }

            // Local biosphere, capability, population, cultural drift & endogenous collapse step.
            let time_norm = (elapsed_total_yr / 50_000.0).clamp(0.0, 1.0);
            let shock_wave = if cfg.evolution.shock_strength > 0.0 {
                let p = libm::sin(elapsed_total_yr * 0.0014) * libm::cos(elapsed_total_yr * 0.0005);
                if p > 0.92 {
                    cfg.evolution.shock_strength
                } else {
                    0.0
                }
            } else {
                0.0
            };

            for i in 0..n_active {
                let n = &mut nodes[i];
                if !n.emerged || n.glaciated {
                    n.pop = (n.pop * libm::exp(-0.04 * dt)).max(0.0);
                    n.polity_id = 0;
                    continue;
                }

                let temp_eff = n.input.temp_c as f64 - ice_01 * cooling_c;
                let rain_eff = (n.input.rain_mm_yr as f64) * (1.0 - ice_01)
                    + (n.input.lgm_rain_mm_yr as f64) * ice_01;
                let moisture = (rain_eff / 1600.0).clamp(0.0, 1.0);
                let season_range = (n.input.summer_c - n.input.winter_c).abs() as f64;
                let grow_frac = growing_season(temp_eff, season_range);
                let f_eff = effective_fertility(
                    planet_solvers::rock(n.rock_id).fertility * n.soil_health,
                    n.input.ash as f64,
                    0.2,
                );
                let pft = pft_weights(temp_eff, season_range, moisture, 0.0, f_eff, 0.03);
                let climax = climax_timber_m3_ha(pft, temp_eff, moisture, f_eff);
                n.climax_timber = climax;
                let caps = carrying_capacities(
                    pft,
                    grow_frac,
                    moisture,
                    f_eff,
                    0.03,
                    n.input.coast_dist_km as f64,
                    n.input.q_m3_s as f64,
                    &cfg.biosphere,
                );

                // Timber ODE (exact exponential integration).
                let waste_mult = 1.45 - 0.85 * n.traits[2]; // stewardship curbs overharvesting
                let local_bio_load = (n.pop / 38.0).clamp(0.0, 2.5);
                let harvest_rate =
                    0.0085 * local_bio_load * waste_mult * (0.6 + n.cap[1]) * climax.max(1.0);
                n.timber_m3_ha = step_timber_ode(
                    n.timber_m3_ha,
                    climax,
                    cfg.biosphere.timber_growth_rate,
                    harvest_rate,
                    cfg.biosphere.timber_fire_base * climax.max(1.0),
                    dt,
                );
                let timber_frac = if climax > 1e-3 {
                    (n.timber_m3_ha / climax).clamp(0.0, 1.0)
                } else {
                    0.0
                };

                // Ore extraction & depletion feedback.
                if n.ore_reserve > 1e-3 && n.cap[1] > 0.14 && n.pop > 6.0 {
                    let ext = 0.0012 * n.pop * n.cap[1] * (1.2 - 0.6 * n.traits[2]) * dt;
                    n.ore_extracted = (n.ore_extracted + ext).min(n.ore_reserve);
                    n.ore_rem = (1.0 - n.ore_extracted / n.ore_reserve).clamp(0.0, 1.0);
                }

                // Soil health response to stewardship & pressure.
                let soil_target = (0.98
                    - 0.25 * (n.pop / 140.0).clamp(0.0, 1.0) * (1.3 - n.traits[2]))
                    .clamp(0.35, 1.0);
                n.soil_health += (soil_target - n.soil_health) * (1.0 - libm::exp(-0.0009 * dt));

                // Generalized 5D physical capability vector (`LW-015`).
                let innov = n.traits[0];
                let trade_boost = (n.trade_flux / 45.0).clamp(0.0, 1.0) * n.traits[1];
                let fuel_bonus = if n.has_coal { 0.32 } else { 0.08 * timber_frac };
                let metal_bonus = if n.has_iron {
                    0.24
                } else if n.has_copper && n.has_tin {
                    0.14
                } else {
                    0.04
                };
                let pozz_bonus = if n.has_pozzolana || n.has_lime {
                    0.16
                } else {
                    0.0
                };
                let hydro_bonus = (n.input.q_m3_s as f64 / 3500.0).clamp(0.0, 0.22);
                let pop_tech = (libm::log1p(n.pop) / libm::log1p(260.0)).clamp(0.0, 1.0);

                let cap_targets = [
                    (0.12 + 0.55 * (caps.k_agri / 24.0).clamp(0.0, 1.0) + 0.33 * time_norm)
                        .clamp(0.0, 1.0),
                    (0.08
                        + 0.30 * pop_tech
                        + 0.24 * innov
                        + fuel_bonus
                        + metal_bonus
                        + 0.16 * trade_boost)
                        .clamp(0.0, 1.0),
                    (0.06 + 0.30 * pop_tech + hydro_bonus + 0.30 * fuel_bonus + 0.22 * trade_boost)
                        .clamp(0.0, 1.0),
                    (0.05 + 0.28 * pop_tech + pozz_bonus + 0.32 * n.cap[1] + 0.18 * trade_boost)
                        .clamp(0.0, 1.0),
                    (0.08 + 0.34 * pop_tech + 0.30 * trade_boost + 0.18 * innov + 0.10 * time_norm)
                        .clamp(0.0, 1.0),
                ];
                let learn_rate = (0.00018 + 0.00045 * innov) * (0.35 + 0.65 * time_norm);
                let learn_alpha = 1.0 - libm::exp(-learn_rate * dt);
                let diff_alpha = 1.0 - libm::exp(-0.00055 * dt);
                for c in 0..5 {
                    let diff = if deg_w[i] > 1e-6 {
                        cap_diff[i][c] / deg_w[i]
                    } else {
                        0.0
                    };
                    n.cap[c] = (n.cap[c]
                        + (cap_targets[c] - n.cap[c]) * learn_alpha
                        + diff * diff_alpha * 0.45)
                        .clamp(0.0, 1.0);
                }

                // Effective carrying capacity scales smoothly from foraging -> agriculture -> industrial.
                let k_eff = (caps.k_forage
                    + caps.k_pasture * (0.35 + 0.65 * n.cap[0])
                    + caps.k_agri * (0.08 + 2.4 * n.cap[0] * n.cap[0] + 1.4 * n.cap[2])
                    + caps.k_fishery * (0.6 + 0.8 * n.cap[4]))
                    * (0.65 + 0.35 * timber_frac.max(0.2))
                    * (1.0 + 0.45 * trade_boost)
                    * (1.0 + if n.has_salt { 0.10 } else { 0.0 });
                let k_safe = k_eff.max(0.05);

                // Logistic population growth + migration (exact exponential step).
                let r_p = cfg.evolution.pop_growth_rate * (0.55 + 0.45 * n.cap[0]);
                let p_cur = (n.pop + pop_inflow[i] * 0.15).max(0.0);
                let e_rt = libm::exp(-r_p * dt);
                let p_log = if p_cur > 1e-6 {
                    k_safe / (1.0 + (k_safe / p_cur - 1.0) * e_rt)
                } else if grow_frac > 0.25 && k_safe > 0.8 {
                    cfg.evolution.seed_pop_density * 0.15
                } else {
                    0.0
                };
                n.pop = p_log.clamp(0.0, cfg.evolution.pop_log_cap);

                // Regional cultural trait evolution (`LW-017`).
                let scarcity = ((1.0 - timber_frac) * 0.5 + (1.0 - n.ore_rem) * 0.5 * n.ore_base)
                    .clamp(0.0, 1.0);
                let target_traits = [
                    (0.30 + 0.50 * trade_boost + 0.20 * pop_tech).clamp(0.05, 0.95),
                    (0.25
                        + 0.55 * u8::from((n.input.coast_dist_km as f64) < 250.0) as f64 * 0.5
                        + 0.35 * trade_boost)
                        .clamp(0.05, 0.95),
                    (0.25 + 0.65 * scarcity).clamp(0.05, 0.95),
                    (0.25 + 0.50 * pop_tech * (1.0 - scarcity * 0.4)).clamp(0.05, 0.95),
                ];
                let drift_alpha =
                    1.0 - libm::exp(-0.00018 * cfg.evolution.drift_rate.max(0.05) * dt);
                for t in 0..4 {
                    let td = if deg_w[i] > 1e-6 {
                        trait_diff[i][t] / deg_w[i]
                    } else {
                        0.0
                    };
                    n.traits[t] = (n.traits[t]
                        + (target_traits[t] - n.traits[t]) * drift_alpha
                        + td * drift_alpha * 0.35)
                        .clamp(0.05, 0.95);
                }

                // Zero-shock endogenous boom-bust & ruin memory (`LW-025`).
                let trade_loss = if n.prev_trade_flux > 1.0 {
                    (n.prev_trade_flux - n.trade_flux) / n.prev_trade_flux
                } else {
                    0.0
                };
                let ore_bust =
                    n.ore_base > 0.5 && n.ore_rem < cfg.evolution.polity.endogenous_ore_threshold;
                let timber_bust =
                    climax > 60.0 && timber_frac < cfg.evolution.polity.endogenous_timber_threshold;
                let trade_bust = trade_loss > cfg.evolution.polity.endogenous_trade_loss_frac;

                if (ore_bust || timber_bust || trade_bust || shock_wave > 0.0) && n.pop > 18.0 {
                    let bust_factor = if shock_wave > 0.0 {
                        (1.0 - shock_wave * 0.55).clamp(0.25, 0.9)
                    } else {
                        0.72
                    };
                    n.pop *= bust_factor;
                    n.ruin = (n.ruin + (1.0 - bust_factor) * 1.15).min(1.0);
                    n.shock_timer_yr = 120.0;
                    if shock_wave <= 0.0 {
                        endogenous_ruin_events += 1;
                    }
                    if bust_factor < cfg.evolution.polity.collapse_pop_ratio {
                        n.polity_id = 0;
                    }
                } else {
                    n.ruin *= libm::exp(-cfg.evolution.ruin_decay_rate * dt);
                }

                // Emergent polity nucleation & lineage seed.
                if n.polity_id == 0
                    && n.pop >= cfg.evolution.polity.nucleation_pop
                    && n.cap[4] >= cfg.evolution.polity.nucleation_org
                {
                    let pid = next_polity_id;
                    next_polity_id = next_polity_id.saturating_add(1).max(1);
                    n.polity_id = pid;
                    let mut rng = SplitMix64::keyed(
                        base_seed,
                        0x504F_4C49,
                        pid as u64 ^ (n.input.ico_id as u64),
                    );
                    n.style_seed = (rng.next_u64() & 0xFFFF) as u16;
                }
            }

            // Deterministic polity spread step.
            for i in 0..n_active {
                if nodes[i].polity_id == 0 && polity_scores[i] > 18.0 {
                    let mut best_p = 0u16;
                    let mut best_s = 0u16;
                    let mut best_pop = 0.0;
                    for &ei in &adj_edges[i] {
                        let e = edges[ei];
                        let other = if e.a == i { e.b } else { e.a };
                        if prev_polity[other] > 0 && prev_pop[other] > best_pop {
                            best_pop = prev_pop[other];
                            best_p = prev_polity[other];
                            best_s = nodes[other].style_seed;
                        }
                    }
                    if best_p > 0 {
                        nodes[i].polity_id = best_p;
                        nodes[i].style_seed = best_s;
                    }
                }
            }

            if step_i % band.keyframe_stride == 0 || step_i == steps {
                let (bytes, _, _, _, _) = pack_frame(&nodes, cfg);
                state_hasher.update(&bytes);
                frames.push(bytes);
                frame_years.push(before_yr);
                sea_level_curve.push([before_yr as f32, sea_m as f32, ice_01 as f32]);
                corridors.push(collect_corridors(
                    &nodes,
                    &edges,
                    cfg.evolution.polity.max_corridors_per_frame,
                ));
            }
        }
    }

    // Final KPIs & top settlements.
    let mut polities = std::collections::BTreeSet::<u16>::new();
    let mut emerged_nodes = 0usize;
    let mut glaciated_nodes = 0usize;
    let mut active_hubs = 0usize;
    let mut ruin_sites = 0usize;
    let mut final_pop_sum = 0.0f64;
    let mut max_tf = 0.0f64;
    let mut tf_sum = 0.0f64;

    let mut ranked_settle: Vec<(u64, usize)> = Vec::with_capacity(n_active);
    for (idx, n) in nodes.iter().enumerate() {
        if n.emerged {
            emerged_nodes += 1;
        }
        if n.glaciated {
            glaciated_nodes += 1;
        }
        if n.emerged && !n.glaciated && n.pop >= cfg.evolution.hub_pop_threshold {
            active_hubs += 1;
        }
        if n.ruin >= cfg.evolution.ruin_flag_threshold {
            ruin_sites += 1;
        }
        if n.polity_id > 0 {
            polities.insert(n.polity_id);
        }
        final_pop_sum += n.pop;
        let tf = furnace_temp_c(n.cap[1]);
        if tf > max_tf {
            max_tf = tf;
        }
        tf_sum += tf;
        let key = u64::MAX - libm::round(n.pop * 1000.0) as u64;
        ranked_settle.push((key, idx));
    }
    let mut border_edges = 0usize;
    for e in &edges {
        let pa = nodes[e.a].polity_id;
        let pb = nodes[e.b].polity_id;
        if pa > 0 && pb > 0 && pa != pb {
            border_edges += 1;
        }
    }

    ranked_settle.sort_unstable();
    let top_settlements: Vec<SettlementSummary> = ranked_settle
        .into_iter()
        .take(24)
        .map(|(_, idx)| {
            let n = &nodes[idx];
            SettlementSummary {
                node_idx: idx as u32,
                ico_id: n.input.ico_id,
                lat_deg: n.lat_rad.to_degrees(),
                lon_deg: n.lon_rad.to_degrees(),
                pop_density: n.pop,
                t_furnace_c: furnace_temp_c(n.cap[1]),
                ruin: n.ruin,
                polity_id: n.polity_id,
                emerged: n.emerged,
            }
        })
        .collect();

    let state_blake3_bytes = *state_hasher.finalize().as_bytes();
    let state_blake3 = blake3::Hash::from_bytes(state_blake3_bytes)
        .to_hex()
        .to_string();

    let summary = LivingMacroSummary {
        world_key,
        config_blake3: blake3::Hash::from_bytes(config_hash).to_hex().to_string(),
        state_blake3,
        macro_k: target_k,
        n_ico,
        n_active,
        frame_count: frames.len(),
        frame_years,
        band_boundaries_yr,
        pop_log_cap: cfg.evolution.pop_log_cap,
        totals: LivingMacroTotals {
            final_pop_density_sum: final_pop_sum,
            emerged_nodes,
            glaciated_nodes,
            active_hubs,
            ruin_sites,
            polity_count: polities.len(),
            border_edges,
            endogenous_ruin_events,
            inundation_ruin_events,
            max_t_furnace_c: max_tf,
            mean_t_furnace_c: tf_sum / n_active.max(1) as f64,
            deposit_count: deposits.len(),
        },
        top_settlements,
    };

    Ok(MacroRunResult {
        summary,
        positions,
        meta,
        ico_ids,
        ico_to_node,
        triangles,
        sea_level_curve,
        frames,
        corridors,
        state_blake3_bytes,
        edges_cache: edges,
        price_sources_cache: price_sources,
        pop_log_cap: cfg.evolution.pop_log_cap,
        cost_scale: cfg.transport.cost_scale,
        lambda_dep: cfg.transport.lambda_dep,
    })
}

/// Compare counterfactual run `alt` against pinned baseline `base`.
/// Returns `(overlay_f32, summary)` where each node emits 4 floats:
/// `[delta_t_furnace_c, delta_log_pop, polity_changed_01, delta_ruin_01]`.
pub fn compute_diff_overlay(
    base: &MacroRunResult,
    alt: &MacroRunResult,
) -> Result<(Vec<f32>, LivingDiffSummary), String> {
    let n = base.positions.len();
    if alt.positions.len() != n {
        return Err("Baseline and counterfactual node counts differ (match macro_k)".into());
    }
    let fb = base.frames.last().ok_or("Baseline has no frames")?;
    let fa = alt.frames.last().ok_or("Counterfactual has no frames")?;

    let mut out = Vec::with_capacity(n * 4);
    let mut changed_nodes = 0usize;
    let mut delta_pop_sum = 0.0f64;
    let mut abs_dtf_sum = 0.0f64;
    let mut diff_hasher = blake3::Hasher::new();
    diff_hasher.update(LIVING_NAMESPACE);
    diff_hasher.update(&base.state_blake3_bytes);
    diff_hasher.update(&alt.state_blake3_bytes);

    for i in 0..n {
        let ob = i * 20;
        let pop_bq = u16::from_le_bytes([fb[ob], fb[ob + 1]]);
        let pop_aq = u16::from_le_bytes([fa[ob], fa[ob + 1]]);
        let pop_b = decode_pop_q(pop_bq, base.pop_log_cap);
        let pop_a = decode_pop_q(pop_aq, alt.pop_log_cap);

        let ruin_b = fb[ob + 2] as f64 / 255.0;
        let ruin_a = fa[ob + 2] as f64 / 255.0;

        let tf_b = furnace_temp_c(fb[ob + 4] as f64 / 255.0);
        let tf_a = furnace_temp_c(fa[ob + 4] as f64 / 255.0);

        let pol_b = u16::from_le_bytes([fb[ob + 16], fb[ob + 17]]);
        let pol_a = u16::from_le_bytes([fa[ob + 16], fa[ob + 17]]);

        let d_tf = (tf_a - tf_b) as f32;
        let d_lpop = (libm::log1p(pop_a) - libm::log1p(pop_b)) as f32;
        let pol_chg = if pol_a != pol_b { 1.0f32 } else { 0.0f32 };
        let d_ruin = (ruin_a - ruin_b) as f32;

        if d_tf.abs() > 0.5 || d_lpop.abs() > 0.01 || pol_chg > 0.5 || d_ruin.abs() > 0.01 {
            changed_nodes += 1;
        }
        delta_pop_sum += pop_a - pop_b;
        abs_dtf_sum += libm::fabs(tf_a - tf_b);

        for v in [d_tf, d_lpop, pol_chg, d_ruin] {
            out.push(v);
            diff_hasher.update(&v.to_bits().to_le_bytes());
        }
    }

    let summary = LivingDiffSummary {
        baseline_blake3: base.summary.state_blake3.clone(),
        counterfactual_blake3: alt.summary.state_blake3.clone(),
        diff_blake3: diff_hasher.finalize().to_hex().to_string(),
        changed_nodes,
        total_nodes: n,
        delta_pop_sum,
        mean_abs_delta_t_furnace_c: abs_dtf_sum / n.max(1) as f64,
        delta_polities: alt.summary.totals.polity_count as i64
            - base.summary.totals.polity_count as i64,
        delta_ruin_sites: alt.summary.totals.ruin_sites as i64
            - base.summary.totals.ruin_sites as i64,
    };
    Ok((out, summary))
}
