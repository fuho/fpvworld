//! Track R1 prototype: Quantitative Geochemistry, Metallogeny & Aggregate Sorting.
//!
//! Covers:
//! - Packed 10-byte `ResourceTileCell` side-channel (LW-002, LW-010)
//! - Stone quality & extraction cost (R1 §2.1)
//! - Fluvial Shields grain-size sorting D50, sharp vs. aeolian sand, placers (R1 §2.2)
//! - Chemical weathering index W for clay/kaolin/bauxite (R1 §2.3)
//! - Tectonic-conditioned Cox-process discrete ore deposits (R1 §2.4)
//! - Hydropower, Rayleigh wind power, spring-line detector (R1 §2.5)
//! - Evaporite/coastal salt & fossil fuel proxies (R1 §2.6)

use crate::{blake3_hex, rock, strata, wetted_width, SplitMix64, EARTH_GRAVITY, STACKS};
use std::collections::BTreeMap;

pub const FLAG_AEOLIAN_ROUNDED: u8 = 1 << 0;
pub const FLAG_SPRING_LINE: u8 = 1 << 1;
pub const FLAG_BOG_IRON: u8 = 1 << 2;
pub const FLAG_SALT_PAN: u8 = 1 << 3;
pub const FLAG_PLACER_SN: u8 = 1 << 4;
pub const FLAG_PLACER_AU: u8 = 1 << 5;
pub const FLAG_PEAT: u8 = 1 << 6;
pub const FLAG_COAL_POTENTIAL: u8 = 1 << 7;

/// Compact lazy per-cell resource side-channel (target <= 12 B/cell; exact size = 10 B).
#[repr(C)]
#[derive(Clone, Copy, Debug, Default, PartialEq, Eq)]
pub struct ResourceTileCell {
    pub stone_quality: u8,
    /// `[boulder, gravel, sand, silt_clay]`, sums to 255.
    pub grain_frac: [u8; 4],
    pub weathering: u8,
    pub pozzolana: u8,
    /// Log-quantized `[P_hydro, P_wind]`.
    pub hydro_wind: [u8; 2],
    pub flags: u8,
}

impl ResourceTileCell {
    pub fn to_bytes(self) -> [u8; 10] {
        [
            self.stone_quality,
            self.grain_frac[0],
            self.grain_frac[1],
            self.grain_frac[2],
            self.grain_frac[3],
            self.weathering,
            self.pozzolana,
            self.hydro_wind[0],
            self.hydro_wind[1],
            self.flags,
        ]
    }

    pub fn from_bytes(b: [u8; 10]) -> Self {
        Self {
            stone_quality: b[0],
            grain_frac: [b[1], b[2], b[3], b[4]],
            weathering: b[5],
            pozzolana: b[6],
            hydro_wind: [b[7], b[8]],
            flags: b[9],
        }
    }
}

/// R1 §2.1: Stone dimension quality in `[0, 1]`.
pub fn stone_quality(rock_id: u8, stress_norm: f64) -> f64 {
    let r = rock(rock_id);
    let sigma_opt = 0.35;
    let w_sigma = 0.28;
    let diff = stress_norm.clamp(0.0, 1.0) - sigma_opt;
    let q_frac = libm::exp(-(diff * diff) / (2.0 * w_sigma * w_sigma));
    let k_safe = r.k.max(0.12);
    ((0.24 / k_safe) * (0.45 + 0.55 * q_frac)).clamp(0.0, 1.0)
}

/// R1 §2.1: Normalized raw quarry/carving stone extraction cost (work-units / m^3).
/// Harder rock (`low k`) and thicker overburden (`S`) raise quarrying cost;
/// `stone_quality` applies separately for fine ashlar/dimension stone (`ashlar_cost`).
pub fn stone_extraction_cost(rock_id: u8, stress_norm: f64, sediment_m: f64, era_c0: f64) -> f64 {
    let r = rock(rock_id);
    let q_frac = {
        let diff = stress_norm.clamp(0.0, 1.0) - 0.35;
        libm::exp(-(diff * diff) / (2.0 * 0.28 * 0.28))
    };
    let beta_s = 0.35;
    let s0 = 0.5;
    let beta_k = 0.85;
    let k_ref = 0.5;
    // Moderate fracturing reduces quarrying effort; extreme shattering does not help rubble waste.
    let fracture_ease = 1.0 - 0.20 * q_frac;
    era_c0
        * (1.0 + beta_s * (sediment_m - s0).max(0.0))
        * (1.0 + beta_k * (k_ref / r.k.max(0.12)))
        * fracture_ease
}

/// R1 §2.1: Dimension-stone (ashlar) cost accounts for block quality waste factor `Q_stone`.
pub fn ashlar_stone_cost(rock_id: u8, stress_norm: f64, sediment_m: f64, era_c0: f64) -> f64 {
    let base = stone_extraction_cost(rock_id, stress_norm, sediment_m, era_c0);
    let q_stone = stone_quality(rock_id, stress_norm).max(0.35);
    base / q_stone
}

/// R1 §2.2: Estimate hydraulic depth (m) from discharge `q`, slope, and Manning roughness `n_m`.
pub fn hydraulic_depth_m(q: f64, slope: f64, manning_n: f64) -> f64 {
    if q <= 0.0 {
        return 0.0;
    }
    let w = wetted_width(q).max(0.5);
    let s = slope.max(1e-5);
    let n = manning_n.clamp(0.025, 0.075);
    libm::pow((q * n) / (w * libm::sqrt(s)), 0.6)
}

/// R1 §2.2: Median bedgrain size `D50` (mm) using Shields critical shear stress `tau_c* = 0.045`.
/// Note: `g_planet` cancels for constant sediment/water density ratio (`rho_s / rho_w = 2.65`).
pub fn fluvial_d50_mm(q: f64, slope: f64, manning_n: f64) -> f64 {
    let h = hydraulic_depth_m(q, slope, manning_n);
    if h <= 0.0 {
        return 0.02;
    }
    let s = slope.max(1e-5);
    let tau_c = 0.045;
    let rel_density = 1.65; // (2650 - 1000) / 1000
    let d50_m = (h * s) / (rel_density * tau_c);
    (d50_m * 1000.0).clamp(0.004, 1024.0)
}

/// Shields shear stress estimate (dimensionless) for a representative grain diameter `d_mm`.
pub fn shields_tau_star(q: f64, slope: f64, manning_n: f64, d_mm: f64) -> f64 {
    let h = hydraulic_depth_m(q, slope, manning_n);
    let s = slope.max(1e-5);
    let d_m = (d_mm * 0.001).max(1e-5);
    (h * s) / (1.65 * d_m)
}

/// Standard normal CDF via pure-Rust `libm::erfc`.
fn normal_cdf(x: f64) -> f64 {
    0.5 * libm::erfc(-x / core::f64::consts::SQRT_2)
}

/// R1 §2.2: Partition sediment into `[boulder, gravel, sand, silt_clay]` fractions (sum = 255)
/// plus flag indicating whether sand is wind-rounded aeolian (unsuitable for structural concrete).
pub fn partition_grains(d50_mm: f64, rain_mm: f64, moisture: f64) -> ([u8; 4], bool) {
    let aeolian = rain_mm < 150.0 && moisture < 0.1;
    let sigma = 0.8;
    let mu = libm::log(d50_mm.max(0.004));

    let p_silt = normal_cdf((libm::log(0.0625) - mu) / sigma);
    let p_sand_top = normal_cdf((libm::log(2.0) - mu) / sigma);
    let p_gravel_top = normal_cdf((libm::log(64.0) - mu) / sigma);

    let mut raw = [
        (1.0 - p_gravel_top).max(0.0),
        (p_gravel_top - p_sand_top).max(0.0),
        (p_sand_top - p_silt).max(0.0),
        p_silt.max(0.0),
    ];
    let sum: f64 = raw.iter().sum();
    if sum > 0.0 {
        for v in &mut raw {
            *v /= sum;
        }
    } else {
        raw = [0.0, 0.0, 0.0, 1.0];
    }

    // Quantize deterministically so bytes sum to exactly 255.
    let mut out = [0u8; 4];
    let mut rem_sum: i32 = 0;
    let mut max_idx = 0usize;
    for i in 0..4 {
        out[i] = libm::floor(raw[i] * 255.0 + 0.5) as u8;
        rem_sum += out[i] as i32;
        if raw[i] > raw[max_idx] {
            max_idx = i;
        }
    }
    let delta = 255 - rem_sum;
    let adjusted = (out[max_idx] as i32 + delta).clamp(0, 255) as u8;
    out[max_idx] = adjusted;
    (out, aeolian)
}

/// R1 §2.2: Route heavy-mineral placers (Au, Sn) downstream along a receiver chain,
/// trapping where Shields stress drops (gorge exits, point bars, confluences).
pub fn route_placers(
    receivers: &[Option<usize>],
    edge_lengths_m: &[f64],
    tau_star: &[f64],
    lode_sources: &[f64],
    decay_len_m: f64,
    gamma_trap: f64,
) -> Vec<f64> {
    let n = receivers.len();
    let mut placer = lode_sources.to_vec();
    // Compute in-degrees for deterministic Kahn topological order.
    let mut indeg = vec![0usize; n];
    for r in receivers {
        if let Some(j) = *r {
            if j < n {
                indeg[j] += 1;
            }
        }
    }
    let mut queue = Vec::new();
    for (i, &d) in indeg.iter().enumerate() {
        if d == 0 {
            queue.push(i);
        }
    }
    let mut head = 0usize;
    while head < queue.len() {
        let i = queue[head];
        head += 1;
        if let Some(j) = receivers[i] {
            if j < n {
                let len = edge_lengths_m[i].max(0.0);
                let dt = (tau_star[i] - tau_star[j]).max(0.0);
                let atten = libm::exp(-len / decay_len_m.max(1.0));
                let trapped = 1.0 + gamma_trap * dt;
                placer[j] += placer[i] * atten * trapped;
                indeg[j] -= 1;
                if indeg[j] == 0 {
                    queue.push(j);
                }
            }
        }
    }
    placer
}

/// R1 §2.3: Chemical weathering index `W` in `[0, 1]` (clay / kaolin / bauxite driver).
pub fn chemical_weathering(temp_c: f64, rain_mm: f64, slope: f64) -> f64 {
    let t_k = temp_c + 273.15;
    let freeze_factor = if temp_c <= 0.0 { 0.02 } else { 1.0 };
    let thermal = libm::exp((t_k - 288.15) / 18.0);
    let rain_pos = rain_mm.max(0.0);
    let moisture = rain_pos / (rain_pos + 800.0);
    let residence = 1.0 / (1.0 + (slope / 0.12) * (slope / 0.12));
    (freeze_factor * thermal * moisture * residence).clamp(0.0, 1.0)
}

/// R1 §1 / Roman hydraulic concrete pozzolana score coupling `Planet.ash` and `rock(3)` limestone.
pub fn pozzolana_score(ash: f64, rock_id: u8, limestone_nearby: f64) -> f64 {
    let lime_factor = if rock_id == 3 {
        1.0
    } else {
        limestone_nearby.clamp(0.0, 1.0) * 0.45
    };
    let ash_factor = (ash / (ash + 0.06)).clamp(0.0, 1.0);
    (ash_factor * lime_factor).clamp(0.0, 1.0)
}

/// R1 §2.5: Hydropower potential (W) on a reach with discharge `q` (m^3/s) and head `drop_m`.
pub fn hydropower_watts(q: f64, drop_m: f64, gravity_m_s2: f64, eta: f64) -> f64 {
    if q <= 0.0 || drop_m <= 0.0 {
        return 0.0;
    }
    let rho_w = 1000.0;
    eta.clamp(0.0, 1.0) * rho_w * gravity_m_s2.max(0.1) * q * drop_m
}

/// R1 §2.5: Rayleigh mean wind power density `(3/pi) * rho_air * v^3` (W/m^2).
pub fn wind_power_density(wind_m_s: f64, pressure_bar: f64, temp_c: f64) -> f64 {
    let v = wind_m_s.max(0.0);
    let t_k = (temp_c + 273.15).max(50.0);
    let rho_air = (pressure_bar.max(0.0) * 100_000.0) / (287.05 * t_k);
    (3.0 / core::f64::consts::PI) * rho_air * v * v * v
}

/// R1 §2.5: Spring-line detection at permeability drop (`rock(2/3)` over `rock(4)`) intersecting `TABLE`.
pub fn detect_spring_line(
    province: u8,
    surface_rock_id: u8,
    depth_m: f64,
    table_m: f64,
    slope: f64,
) -> bool {
    let upper = rock(surface_rock_id);
    if upper.permeability < 0.70 || table_m >= 2.5 || slope < 0.02 {
        return false;
    }
    let layer_idx = (libm::floor(depth_m / 32.0) as i64).rem_euclid(8) as usize;
    let next_rock_id = STACKS[province as usize][(layer_idx + 1) % 8];
    let lower = rock(next_rock_id);
    let _ = strata(depth_m, province);
    lower.permeability <= 0.10
}

/// R1 §2.6: Evaporite / coastal solar salt-pan flags (safe for `0% ocean` all-land worlds).
pub fn salt_evaporite_flags(
    is_salt_basin: bool,
    is_ocean_world: bool,
    dist_to_coast_km: f64,
    temp_c: f64,
    rain_mm: f64,
    slope_deg: f64,
) -> bool {
    if is_salt_basin {
        return true;
    }
    if !is_ocean_world {
        return false;
    }
    dist_to_coast_km < 5.0 && temp_c > 18.0 && rain_mm < 600.0 && slope_deg < 2.0
}

/// Log-quantize power density into `[0, 255]`.
pub fn quantize_log_u8(val: f64, max_ref: f64) -> u8 {
    if val <= 0.0 || !val.is_finite() {
        return 0;
    }
    let norm = libm::log1p(val) / libm::log1p(max_ref.max(1.0));
    libm::floor(norm.clamp(0.0, 1.0) * 255.0 + 0.5) as u8
}

#[derive(Clone, Copy, Debug, PartialEq, Eq, PartialOrd, Ord)]
pub enum MineralKind {
    IronBif = 0,
    Copper = 1,
    Tin = 2,
    Gold = 3,
    LeadZinc = 4,
}

#[derive(Clone, Copy, Debug)]
pub struct FormationParams {
    pub metallicity: f64,
    pub core_iron_fraction: f64,
    pub age_gyr: f64,
    pub ocean_world: bool,
}

#[derive(Clone, Copy, Debug)]
pub struct L2CellInput {
    pub tile_id: u64,
    pub pos_km: [f64; 2],
    pub area_km2: f64,
    pub province: u8,
    pub rock_id: u8,
    pub arc: f64,
    pub rift: f64,
    pub fold: f64,
    pub stress_norm: f64,
}

#[derive(Clone, Debug)]
pub struct Deposit {
    pub id: u64,
    pub kind: MineralKind,
    pub tile_id: u64,
    pub pos_km: [f64; 2],
    pub reserve_kt: f64,
    pub grade: f64,
}

/// Global metallicity multiplier from `origins.metallicity` & `core_iron_fraction`.
pub fn global_metallicity_mult(f: FormationParams) -> f64 {
    (f.metallicity * (0.5 + 0.5 * (f.core_iron_fraction / 0.32))).clamp(0.1, 4.0)
}

/// Calibrated expected deposit density per `10^6 km^2` (tunable constant set for Q-R1-01).
fn base_intensity_per_mkm2(kind: MineralKind, c: &L2CellInput, f: FormationParams) -> f64 {
    let m = global_metallicity_mult(f);
    let age_bif = libm::exp(-((f.age_gyr - 2.6) / 1.8) * ((f.age_gyr - 2.6) / 1.8)).max(0.25);
    match kind {
        MineralKind::IronBif => {
            if c.province == 0 {
                m * 6.5 * age_bif * (0.25 + 0.75 * c.stress_norm.max(0.15))
            } else if c.arc > 0.20 && c.rock_id == 3 {
                // Skarn iron minor term
                m * 3.0 * c.arc
            } else {
                0.0
            }
        }
        MineralKind::Copper => {
            m * (16.0 * (c.arc + 0.4 * c.rift)
                + 4.5 * (c.stress_norm - 0.30).max(0.0) * (1.0 - 0.5 * c.fold).max(0.3))
        }
        MineralKind::Tin => {
            // Deliberate tectonic anti-correlation with active volcanic arc copper;
            // requires evolved folded granite crust (`fold > 0.25`).
            if c.rock_id == 0 && (c.province == 0 || c.province == 1) && c.fold > 0.25 {
                let non_arc = (1.0 - (2.0 * c.arc).clamp(0.0, 1.0)).max(0.0);
                let evolved = ((c.fold - 0.25) / 0.75).clamp(0.0, 1.0);
                m * 22.0 * evolved * evolved * non_arc
            } else {
                0.0
            }
        }
        MineralKind::Gold => m * 9.0 * (c.arc + c.fold * c.stress_norm),
        MineralKind::LeadZinc => {
            if c.rock_id == 3 && (c.province == 2 || c.fold > 0.15) {
                m * 8.0
            } else {
                0.0
            }
        }
    }
}

/// R1 §2.4: Deterministic Cox-process discrete ore generator keyed by `(stage, kind, tile_id)`.
pub fn generate_deposits(
    cells: &[L2CellInput],
    formation: FormationParams,
    seed_tag: u32,
) -> BTreeMap<u64, Deposit> {
    let mut out = BTreeMap::new();
    let kinds = [
        MineralKind::IronBif,
        MineralKind::Copper,
        MineralKind::Tin,
        MineralKind::Gold,
        MineralKind::LeadZinc,
    ];
    for c in cells {
        let area_mkm2 = (c.area_km2 / 1_000_000.0).max(0.0);
        for kind in kinds {
            let lambda = base_intensity_per_mkm2(kind, c, formation) * area_mkm2;
            if lambda <= 0.0 {
                continue;
            }
            let tag = seed_tag.wrapping_mul(17).wrapping_add(kind as u32);
            let mut rng = SplitMix64::from_key("wb-lw-r1", 1, tag, c.tile_id);
            let count = rng.poisson(lambda);
            for k in 0..count {
                let dx = (rng.next_f64() - 0.5) * libm::sqrt(c.area_km2.max(1.0));
                let dy = (rng.next_f64() - 0.5) * libm::sqrt(c.area_km2.max(1.0));
                let reserve_kt = rng.log_normal(4.8, 0.9).clamp(10.0, 25_000.0);
                let grade = rng.log_normal(-3.2, 0.55).clamp(0.002, 0.65);
                let id = ((c.tile_id & 0x000f_ffff) << 24)
                    | (((kind as u64) & 0x0f) << 16)
                    | (k as u64 & 0xffff);
                out.insert(
                    id,
                    Deposit {
                        id,
                        kind,
                        tile_id: c.tile_id,
                        pos_km: [c.pos_km[0] + dx, c.pos_km[1] + dy],
                        reserve_kt,
                        grade,
                    },
                );
            }
        }
    }
    out
}

#[derive(Clone, Copy, Debug)]
pub struct TileCellInput {
    pub rock_id: u8,
    pub province: u8,
    pub depth_m: f64,
    pub stress_norm: f64,
    pub q_m3_s: f64,
    pub slope: f64,
    pub drop_m: f64,
    pub manning_n: f64,
    pub rain_mm: f64,
    pub moisture: f64,
    pub temp_c: f64,
    pub wind_m_s: f64,
    pub pressure_bar: f64,
    pub ash: f64,
    pub limestone_nearby: f64,
    pub table_m: f64,
    pub humus_m: f64,
    pub is_salt_basin: bool,
    pub dist_to_coast_km: f64,
    pub is_ocean_world: bool,
}

pub fn eval_resource_cell(i: &TileCellInput, gravity_m_s2: f64) -> ResourceTileCell {
    let sq = stone_quality(i.rock_id, i.stress_norm);
    let d50 = fluvial_d50_mm(i.q_m3_s, i.slope, i.manning_n);
    let (grain_frac, aeolian) = partition_grains(d50, i.rain_mm, i.moisture);
    let w = chemical_weathering(i.temp_c, i.rain_mm, i.slope);
    let poz = pozzolana_score(i.ash, i.rock_id, i.limestone_nearby);
    let p_hydro = hydropower_watts(i.q_m3_s, i.drop_m, gravity_m_s2, 0.65);
    let p_wind = wind_power_density(i.wind_m_s, i.pressure_bar, i.temp_c);

    let mut flags = 0u8;
    if aeolian {
        flags |= FLAG_AEOLIAN_ROUNDED;
    }
    if detect_spring_line(i.province, i.rock_id, i.depth_m, i.table_m, i.slope) {
        flags |= FLAG_SPRING_LINE;
    }
    if i.humus_m > 0.3 && i.moisture > 0.6 && i.temp_c < 18.0 {
        flags |= FLAG_BOG_IRON;
    }
    if salt_evaporite_flags(
        i.is_salt_basin,
        i.is_ocean_world,
        i.dist_to_coast_km,
        i.temp_c,
        i.rain_mm,
        libm::atan(i.slope) * 180.0 / core::f64::consts::PI,
    ) {
        flags |= FLAG_SALT_PAN;
    }
    if i.humus_m > 0.5 && i.moisture > 0.7 && i.temp_c < 12.0 && i.slope < 0.04 {
        flags |= FLAG_PEAT;
    }
    if i.province == 2 && STACKS[i.province as usize].contains(&4) && i.temp_c > 5.0 {
        flags |= FLAG_COAL_POTENTIAL;
    }

    ResourceTileCell {
        stone_quality: libm::floor(sq * 255.0 + 0.5) as u8,
        grain_frac,
        weathering: libm::floor(w * 255.0 + 0.5) as u8,
        pozzolana: libm::floor(poz * 255.0 + 0.5) as u8,
        hydro_wind: [
            quantize_log_u8(p_hydro, 5.0e8),
            quantize_log_u8(p_wind, 5000.0),
        ],
        flags,
    }
}

/// Evaluate a batch of tiles in canonical `BTreeMap` order and return `(tiles, blake3_hex)`.
pub fn evaluate_tile_batch(
    input_tiles: &[(u64, Vec<TileCellInput>)],
    gravity_m_s2: f64,
) -> (BTreeMap<u64, Vec<ResourceTileCell>>, String) {
    let mut map: BTreeMap<u64, Vec<ResourceTileCell>> = BTreeMap::new();
    for (tid, cells) in input_tiles {
        let out: Vec<ResourceTileCell> = cells
            .iter()
            .map(|c| eval_resource_cell(c, gravity_m_s2))
            .collect();
        map.insert(*tid, out);
    }
    let mut hasher = blake3::Hasher::new();
    for (tid, cells) in &map {
        hasher.update(&tid.to_le_bytes());
        for cell in cells {
            hasher.update(&cell.to_bytes());
        }
    }
    let digest = blake3_hex(hasher.finalize().as_bytes());
    (map, digest)
}

/// Build a synthetic continental grid of 64 L2 tiles (~12.8M km^2 total) for Gate R1-A sweeps.
pub fn synthetic_continent() -> Vec<L2CellInput> {
    let mut cells = Vec::with_capacity(64);
    for gy in 0..8 {
        for gx in 0..8 {
            let tile_id = (gy * 8 + gx) as u64 + 1;
            // West coast volcanic arc, central sedimentary basin, east craton shield.
            let (province, rock_id, arc, rift, fold, stress) = if gx <= 1 {
                (3, 1, 0.85, 0.10, 0.55, 0.70)
            } else if gx == 2 {
                (1, 0, 0.10, 0.05, 0.80, 0.55)
            } else if gx <= 4 {
                (2, 3, 0.02, 0.0, 0.25, 0.20)
            } else {
                (0, 0, 0.0, if gx == 6 && gy == 3 { 0.7 } else { 0.05 }, 0.30, 0.35)
            };
            cells.push(L2CellInput {
                tile_id,
                pos_km: [gx as f64 * 450.0, gy as f64 * 450.0],
                area_km2: 202_500.0,
                province,
                rock_id,
                arc,
                rift,
                fold,
                stress_norm: stress,
            });
        }
    }
    cells
}

pub fn median(vals: &mut [f64]) -> f64 {
    if vals.is_empty() {
        return 0.0;
    }
    vals.sort_by(|a, b| a.total_cmp(b));
    let mid = vals.len() / 2;
    if vals.len().is_multiple_of(2) {
        0.5 * (vals[mid - 1] + vals[mid])
    } else {
        vals[mid]
    }
}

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

#[derive(Debug)]
pub struct R1Report {
    pub bronze_cu_sn_median_km: f64,
    pub intra_cu_median_km: f64,
    pub intra_sn_median_km: f64,
    pub extreme_min_deposits: usize,
    pub extreme_max_deposits: usize,
    pub pozzolana_limestone_ash: f64,
    pub pozzolana_limestone_no_ash: f64,
    pub pozzolana_basalt_ash: f64,
    pub atlas_d50_mm: [f64; 5],
    pub placer_peak_idx: usize,
    pub placer_peak_val: f64,
    pub gorge_hydro_mw: f64,
    pub all_land_salt_basins: usize,
    pub all_land_coastal_pans: usize,
    pub cell_bytes: usize,
    pub full_30m_mb: f64,
    pub lru40_tile256_mb: f64,
    pub batch_blake3: String,
    pub stone_cost_granite_vs_sandstone: (f64, f64),
    pub wind_power_10ms_w_m2: f64,
}

pub fn run_r1_diagnostics() -> R1Report {
    let cont = synthetic_continent();
    let mut cu_sn_dists = Vec::new();
    let mut intra_cu_dists = Vec::new();
    let mut intra_sn_dists = Vec::new();

    for seed in 0u32..20 {
        let met = 0.5 + (seed as f64) * (1.5 / 19.0);
        let f = FormationParams {
            metallicity: met,
            core_iron_fraction: 0.32,
            age_gyr: 4.5,
            ocean_world: true,
        };
        let deps = generate_deposits(&cont, f, seed + 100);
        let cu: Vec<[f64; 2]> = deps
            .values()
            .filter(|d| d.kind == MineralKind::Copper)
            .map(|d| d.pos_km)
            .collect();
        let sn: Vec<[f64; 2]> = deps
            .values()
            .filter(|d| d.kind == MineralKind::Tin)
            .map(|d| d.pos_km)
            .collect();
        if !cu.is_empty() && !sn.is_empty() {
            cu_sn_dists.extend(nearest_dist(&cu, &sn, false));
        }
        if cu.len() > 1 {
            intra_cu_dists.extend(nearest_dist(&cu, &cu, true));
        }
        if sn.len() > 1 {
            intra_sn_dists.extend(nearest_dist(&sn, &sn, true));
        }
    }

    // Extreme Q-R1-01 sweep across metallicity 0.1..3.0 and age 0.5..8.0 Gyr
    let mut extreme_min = usize::MAX;
    let mut extreme_max = 0usize;
    for &(met, age) in &[
        (0.1, 0.5),
        (0.1, 4.5),
        (0.5, 2.6),
        (1.0, 4.5),
        (2.0, 2.6),
        (3.0, 8.0),
        (3.0, 2.6),
    ] {
        let deps = generate_deposits(
            &cont,
            FormationParams {
                metallicity: met,
                core_iron_fraction: 0.32,
                age_gyr: age,
                ocean_world: true,
            },
            777,
        );
        extreme_min = extreme_min.min(deps.len());
        extreme_max = extreme_max.max(deps.len());
    }

    // Atlas-parameterized 5-reach river profile: gorge -> upper -> mid -> floodplain -> lowland delta.
    // Lowland deltas operate at very gentle slopes (1e-5..5e-5), producing sand/silt bedload.
    let reaches = [
        (45.0, 0.045, 0.055),
        (80.0, 0.012, 0.045),
        (140.0, 0.002, 0.036),
        (220.0, 0.00018, 0.030),
        (300.0, 0.000025, 0.024),
    ];
    let mut atlas_d50_mm = [0.0; 5];
    let mut taus = [0.0; 5];
    for (idx, &(q, s, n)) in reaches.iter().enumerate() {
        atlas_d50_mm[idx] = fluvial_d50_mm(q, s, n);
        taus[idx] = shields_tau_star(q, s, n, 2.0);
    }
    let receivers = [Some(1), Some(2), Some(3), Some(4), None];
    let edge_lens = [8000.0, 12000.0, 15000.0, 20000.0, 0.0];
    let lode = [1.0, 0.0, 0.0, 0.0, 0.0];
    let placers = route_placers(&receivers, &edge_lens, &taus, &lode, 28_000.0, 0.35);
    let mut peak_idx = 0usize;
    for (i, &v) in placers.iter().enumerate() {
        if v > placers[peak_idx] {
            peak_idx = i;
        }
    }

    let gorge_hydro_mw = hydropower_watts(140.0, 48.0, EARTH_GRAVITY, 0.85) / 1.0e6;

    // All-land check
    let mut salt_basins = 0usize;
    let mut coastal_pans = 0usize;
    for k in 0..8 {
        let is_basin = k == 2 || k == 5;
        let flag = salt_evaporite_flags(is_basin, false, 1.0, 32.0, 120.0, 0.5);
        if flag && is_basin {
            salt_basins += 1;
        } else if flag {
            coastal_pans += 1;
        }
    }

    let sample_batch = sample_tile_batch();
    let (_, batch_blake3) = evaluate_tile_batch(&sample_batch, EARTH_GRAVITY);

    let cell_bytes = core::mem::size_of::<ResourceTileCell>();
    let full_30m_mb = (30_000_000usize * cell_bytes) as f64 / (1024.0 * 1024.0);
    let lru40_tile256_mb = (40usize * 256 * 256 * cell_bytes) as f64 / (1024.0 * 1024.0);

    R1Report {
        bronze_cu_sn_median_km: median(&mut cu_sn_dists),
        intra_cu_median_km: median(&mut intra_cu_dists),
        intra_sn_median_km: median(&mut intra_sn_dists),
        extreme_min_deposits: extreme_min,
        extreme_max_deposits: extreme_max,
        pozzolana_limestone_ash: pozzolana_score(0.20, 3, 1.0),
        pozzolana_limestone_no_ash: pozzolana_score(0.0, 3, 1.0),
        pozzolana_basalt_ash: pozzolana_score(0.20, 1, 0.0),
        atlas_d50_mm,
        placer_peak_idx: peak_idx,
        placer_peak_val: placers[peak_idx],
        gorge_hydro_mw,
        all_land_salt_basins: salt_basins,
        all_land_coastal_pans: coastal_pans,
        cell_bytes,
        full_30m_mb,
        lru40_tile256_mb,
        batch_blake3,
        stone_cost_granite_vs_sandstone: (
            stone_extraction_cost(0, 0.35, 0.2, 1.0),
            stone_extraction_cost(2, 0.35, 0.2, 1.0),
        ),
        wind_power_10ms_w_m2: wind_power_density(10.0, 1.01325, 15.0),
    }
}

fn sample_tile_batch() -> Vec<(u64, Vec<TileCellInput>)> {
    let mk = |rock_id, province, q, slope, rain, m, ash, table| TileCellInput {
        rock_id,
        province,
        depth_m: 10.0,
        stress_norm: 0.35,
        q_m3_s: q,
        slope,
        drop_m: slope * 100.0,
        manning_n: 0.038,
        rain_mm: rain,
        moisture: m,
        temp_c: 16.0,
        wind_m_s: 6.0,
        pressure_bar: 1.01325,
        ash,
        limestone_nearby: if rock_id == 3 { 1.0 } else { 0.0 },
        table_m: table,
        humus_m: 0.2,
        is_salt_basin: false,
        dist_to_coast_km: 80.0,
        is_ocean_world: true,
    };
    vec![
        (101, vec![mk(3, 1, 80.0, 0.015, 900.0, 0.55, 0.18, 1.2), mk(2, 1, 0.0, 0.12, 800.0, 0.4, 0.0, 1.5)]),
        (205, vec![mk(0, 0, 15.0, 0.04, 1200.0, 0.65, 0.0, 4.0), mk(4, 2, 220.0, 0.001, 45.0, 0.04, 0.0, 12.0)]),
        (309, vec![mk(1, 3, 140.0, 0.025, 1400.0, 0.72, 0.25, 2.0), mk(3, 2, 300.0, 0.0002, 700.0, 0.5, 0.0, 0.8)]),
    ]
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn gate_r1_a_bronze_cu_sn_separation() {
        let rep = run_r1_diagnostics();
        assert!(
            rep.bronze_cu_sn_median_km > rep.intra_cu_median_km
                && rep.bronze_cu_sn_median_km > rep.intra_sn_median_km,
            "Expected Cu-Sn median ({:.1} km) > intra-Cu ({:.1}) and intra-Sn ({:.1})",
            rep.bronze_cu_sn_median_km,
            rep.intra_cu_median_km,
            rep.intra_sn_median_km
        );
        assert!(
            rep.extreme_min_deposits >= 10 && rep.extreme_max_deposits <= 4500,
            "Extreme metallicity/age sweep out of playable bounds: min={}, max={}",
            rep.extreme_min_deposits,
            rep.extreme_max_deposits
        );
    }

    #[test]
    fn gate_r1_b_roman_pozzolana_coupling() {
        let poz_ok = pozzolana_score(0.20, 3, 1.0);
        let no_ash = pozzolana_score(0.0, 3, 1.0);
        let basalt_ash = pozzolana_score(0.20, 1, 0.0);
        assert!(poz_ok > 0.60, "expected >0.60, got {poz_ok}");
        assert!(no_ash < 0.20, "expected <0.20, got {no_ash}");
        assert!(basalt_ash < 0.20, "expected <0.20, got {basalt_ash}");
    }

    #[test]
    fn gate_r1_c_fluvial_vs_aeolian_sorting() {
        let rep = run_r1_diagnostics();
        for w in rep.atlas_d50_mm.windows(2) {
            assert!(w[0] > w[1], "D50 must decrease downstream: {:?}", rep.atlas_d50_mm);
        }
        assert!(rep.atlas_d50_mm[0] > 64.0, "gorge should carry boulders/cobbles");
        assert!(rep.atlas_d50_mm[4] < 2.0, "delta should carry sand/silt");
        assert!(
            rep.placer_peak_idx >= 1 && rep.placer_peak_idx <= 2,
            "placer should peak at gorge exit / upper-mid shear drop, got reach {}",
            rep.placer_peak_idx
        );

        let (grain, aeolian) = partition_grains(0.35, 40.0, 0.04);
        assert!(aeolian, "arid desert cell must flag AEOLIAN_ROUNDED");
        let sum: u32 = grain.iter().map(|&b| b as u32).sum();
        assert_eq!(sum, 255, "grain fractions must sum to 255");

        // Verify granite raw quarrying cost > sandstone raw quarrying cost (softer rock cheaper to quarry).
        assert!(
            stone_extraction_cost(0, 0.35, 0.2, 1.0) > stone_extraction_cost(2, 0.35, 0.2, 1.0),
            "granite should cost more to quarry than softer sandstone"
        );
    }

    #[test]
    fn gate_r1_d_springs_hydro_and_all_land() {
        // In STACKS[1] = [5,4,3,2,5,3,4,0], depth 96..128 is rock(2) sandstone over depth 128..160 rock(5)
        // In STACKS[2] = [4,3,4,2,3,2,4,3], depth 32..64 is rock(3) limestone over depth 64..96 rock(4) shale.
        assert!(detect_spring_line(2, 3, 40.0, 1.2, 0.08));
        assert!(!detect_spring_line(2, 4, 10.0, 1.2, 0.08));
        assert!(!detect_spring_line(2, 3, 40.0, 8.0, 0.08));

        let hydro_steep = hydropower_watts(140.0, 48.0, EARTH_GRAVITY, 0.85);
        let hydro_flat = hydropower_watts(140.0, 1.5, EARTH_GRAVITY, 0.85);
        assert!(hydro_steep > hydro_flat * 20.0);

        let wpd = wind_power_density(10.0, 1.01325, 15.0);
        // Expected: (3/pi) * 1.225 * 1000 ≈ 1169.8 W/m^2
        assert!((wpd - 1169.8).abs() < 5.0, "unexpected Rayleigh wind power: {wpd}");

        // All-land world: only endorheic basins get salt flag, zero coastal salt pans.
        let rep = run_r1_diagnostics();
        assert_eq!(rep.all_land_salt_basins, 2);
        assert_eq!(rep.all_land_coastal_pans, 0);
        assert!(chemical_weathering(-10.0, 400.0, 0.05) < chemical_weathering(26.0, 2200.0, 0.01));
    }

    #[test]
    fn gate_r1_e_determinism_and_memory_budget() {
        assert_eq!(core::mem::size_of::<ResourceTileCell>(), 10);
        let fwd = sample_tile_batch();
        let mut rev = fwd.clone();
        rev.reverse();
        let mut inter = fwd.clone();
        inter.swap(0, 1);

        let (m1, h1) = evaluate_tile_batch(&fwd, EARTH_GRAVITY);
        let (m2, h2) = evaluate_tile_batch(&rev, EARTH_GRAVITY);
        let (m3, h3) = evaluate_tile_batch(&inter, EARTH_GRAVITY);
        assert_eq!(h1, h2);
        assert_eq!(h2, h3);
        assert_eq!(m1, m2);
        assert_eq!(m2, m3);

        // Byte round-trip
        let c = m1[&101][0];
        assert_eq!(ResourceTileCell::from_bytes(c.to_bytes()), c);

        // Memory budget: 40-slot 256x256 LRU ring stays <= 26 MB (comfortably inside 1.2 GB heap).
        let lru40_mb = (40usize * 256 * 256 * core::mem::size_of::<ResourceTileCell>()) as f64
            / (1024.0 * 1024.0);
        assert!(lru40_mb <= 26.0, "LRU ring too large: {lru40_mb:.2} MB");
    }
}
