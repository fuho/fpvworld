//! Track R1: Quantitative Geochemistry, Metallogeny & Aggregate Sorting (`LW-010`, `LW-012`).

use crate::config::MaterialsParams;
use crate::SplitMix64;
use planet_solvers::{rock, strata, tile::wetted_width};
use std::collections::BTreeMap;

pub const FLAG_AEOLIAN_ROUNDED: u8 = 1 << 0;
pub const FLAG_SPRING_LINE: u8 = 1 << 1;
pub const FLAG_BOG_IRON: u8 = 1 << 2;
pub const FLAG_SALT_PAN: u8 = 1 << 3;
pub const FLAG_PLACER_SN: u8 = 1 << 4;
pub const FLAG_PLACER_AU: u8 = 1 << 5;
pub const FLAG_PEAT: u8 = 1 << 6;
pub const FLAG_COAL_POTENTIAL: u8 = 1 << 7;

/// Compact lazy per-cell resource side-channel (exact size = 10 B, `LW-010`).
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

/// Deterministic `O(1)`-eviction LRU cache over `ResourceTileCell` tiles (`LW-010`).
pub struct ResourceLruCache {
    capacity: usize,
    tick: u64,
    entries: BTreeMap<u64, (u64, Vec<ResourceTileCell>)>,
}

impl ResourceLruCache {
    pub fn new(capacity: usize) -> Self {
        Self {
            capacity: capacity.max(1),
            tick: 0,
            entries: BTreeMap::new(),
        }
    }

    pub fn insert(&mut self, key: u64, tile: Vec<ResourceTileCell>) {
        self.tick += 1;
        if !self.entries.contains_key(&key) && self.entries.len() >= self.capacity {
            if let Some((&evict_k, _)) = self.entries.iter().min_by_key(|(_, (t, _))| *t) {
                self.entries.remove(&evict_k);
            }
        }
        self.entries.insert(key, (self.tick, tile));
    }

    pub fn get(&mut self, key: u64) -> Option<&[ResourceTileCell]> {
        self.tick += 1;
        let tick = self.tick;
        let entry = self.entries.get_mut(&key)?;
        entry.0 = tick;
        Some(&entry.1)
    }

    pub fn len(&self) -> usize {
        self.entries.len()
    }

    pub fn is_empty(&self) -> bool {
        self.entries.is_empty()
    }
}

/// Dimension-stone quality in `[0, 1]`.
pub fn stone_quality(rock_id: u8, stress_norm: f64) -> f64 {
    let r = rock(rock_id.min(5));
    let diff = stress_norm.clamp(0.0, 1.0) - 0.35;
    let q_frac = libm::exp(-(diff * diff) / (2.0 * 0.28 * 0.28));
    ((0.24 / r.k.max(0.12)) * (0.45 + 0.55 * q_frac)).clamp(0.0, 1.0)
}

pub fn stone_extraction_cost(rock_id: u8, stress_norm: f64, sediment_m: f64, era_c0: f64) -> f64 {
    let r = rock(rock_id.min(5));
    let diff = stress_norm.clamp(0.0, 1.0) - 0.35;
    let q_frac = libm::exp(-(diff * diff) / (2.0 * 0.28 * 0.28));
    let fracture_ease = 1.0 - 0.20 * q_frac;
    era_c0
        * (1.0 + 0.35 * (sediment_m - 0.5).max(0.0))
        * (1.0 + 0.85 * (0.5 / r.k.max(0.12)))
        * fracture_ease
}

/// Hydraulic depth (m) from discharge `q`, slope, and Manning roughness.
pub fn hydraulic_depth_m(q: f64, slope: f64, manning_n: f64) -> f64 {
    if q <= 0.0 {
        return 0.0;
    }
    let w = (wetted_width(q as f32) as f64).max(0.5);
    let s = slope.max(1e-5);
    let n = manning_n.clamp(0.025, 0.075);
    libm::pow((q * n) / (w * libm::sqrt(s)), 0.6)
}

/// Shields bed grain size `D50` (mm) using `MaterialsParams`.
pub fn fluvial_d50_mm(q: f64, slope: f64, manning_n: f64, cfg: &MaterialsParams) -> f64 {
    let h = hydraulic_depth_m(q, slope, manning_n);
    if h <= 0.0 {
        return 0.02;
    }
    let s = slope.max(1e-5);
    let d50_m = (h * s) / (cfg.rel_sediment_density.max(0.1) * cfg.shields_tau_c.max(0.01));
    (d50_m * 1000.0).clamp(0.004, 1024.0)
}

/// Equilibrium graded-profile cap for coarse `k=5..8` land-to-ocean river reaches (`LW-012`).
pub fn equilibrium_delta_d50_mm(
    q: f64,
    raw_slope: f64,
    z_end_m: f64,
    cfg: &MaterialsParams,
) -> f64 {
    let q_safe = q.max(1.0);
    let eff_slope = if z_end_m <= 0.0 || raw_slope < 5e-4 {
        let cap = cfg.coarse_delta_slope_coeff * libm::pow(q_safe / 100.0, cfg.coarse_delta_q_exp);
        raw_slope.max(1e-5).min(cap.max(1e-5))
    } else {
        raw_slope.max(1e-5)
    };
    let d50 = fluvial_d50_mm(q_safe, eff_slope, 0.032, cfg);
    if z_end_m <= 0.0 {
        (0.7 * d50 + 0.3 * 0.18).clamp(0.05, 4.0)
    } else {
        d50
    }
}

/// Volcanic pozzolana hydraulic-concrete readiness score in `[0, 1]`.
pub fn pozzolana_score(
    ash: f64,
    arc: f64,
    province: u8,
    rock_id: u8,
    cfg: &MaterialsParams,
) -> f64 {
    let volcanic = (ash.max(0.0) * 1.4 + arc.max(0.0) * 0.9).max(0.0);
    let v_sat = volcanic / (volcanic + cfg.pozzolana_half_sat.max(1e-4));
    let karst_bonus = if rock_id == 3 || province == 2 || province == 1 {
        1.0
    } else {
        0.55
    };
    (v_sat * karst_bonus).clamp(0.0, 1.0)
}

#[derive(Clone, Copy, Debug, PartialEq, Eq, PartialOrd, Ord)]
#[repr(u8)]
pub enum MineralKind {
    Iron = 0,
    Copper = 1,
    Tin = 2,
    LeadZinc = 3,
    Gold = 4,
    Coal = 5,
    Salt = 6,
    Pozzolana = 7,
}

#[derive(Clone, Copy, Debug)]
pub struct DepositRecord {
    pub node_idx: usize,
    pub ico_id: u32,
    pub kind: MineralKind,
    pub grade: f64,
    pub reserve: f64,
}

/// Folded-strata Cox-process mineral genesis conditioned on live V7.1 geology (`R1`, `LW-023`).
pub fn generate_deposits_for_nodes<F>(
    seed: u64,
    count: usize,
    cfg: &MaterialsParams,
    mut sample_fn: F,
) -> Vec<DepositRecord>
where
    F: FnMut(usize) -> DepositSiteInput,
{
    let mut out = Vec::new();
    for idx in 0..count {
        let s = sample_fn(idx);
        let rock_id = strata(s.depth_m, s.province.min(4)).id;
        let fold_excess = (s.fold_amp - cfg.ore_fold_excess_start).max(0.0) / 80.0;
        let stress_n = (s.stress_mag / 2.2).clamp(0.0, 1.0);
        let arc_n = s.arc.clamp(0.0, 1.0);
        let shield_n = s.shield.clamp(0.0, 1.0);
        let mut rng = SplitMix64::keyed(seed, 0x5231_0001, s.ico_id as u64);

        let fe_p = (0.04
            + 0.14 * (u8::from(s.province == 0 || s.province == 1) as f64)
            + 0.10 * fold_excess)
            * cfg.ore_fe_scale;
        if rng.next_f64() < fe_p.clamp(0.0, 0.45) {
            out.push(DepositRecord {
                node_idx: idx,
                ico_id: s.ico_id,
                kind: MineralKind::Iron,
                grade: (0.45 + 0.55 * rng.next_f64()).clamp(0.1, 1.0),
                reserve: 120.0 + 380.0 * rng.next_f64(),
            });
        }

        let cu_p = (0.015 + 0.18 * arc_n + 0.08 * stress_n + 0.06 * fold_excess) * cfg.ore_cu_scale;
        if rng.next_f64() < cu_p.clamp(0.0, 0.38) {
            out.push(DepositRecord {
                node_idx: idx,
                ico_id: s.ico_id,
                kind: MineralKind::Copper,
                grade: (0.40 + 0.60 * rng.next_f64()).clamp(0.1, 1.0),
                reserve: 60.0 + 200.0 * rng.next_f64(),
            });
        }

        let sn_p =
            (0.012 + 0.10 * u8::from(rock_id == 0 || rock_id == 5) as f64 + 0.05 * fold_excess)
                * cfg.ore_sn_scale;
        if rng.next_f64() < sn_p.clamp(0.0, 0.25) {
            out.push(DepositRecord {
                node_idx: idx,
                ico_id: s.ico_id,
                kind: MineralKind::Tin,
                grade: (0.35 + 0.65 * rng.next_f64()).clamp(0.1, 1.0),
                reserve: 35.0 + 110.0 * rng.next_f64(),
            });
        }

        let pb_p = (0.012 + 0.11 * u8::from(rock_id == 3) as f64 + 0.06 * fold_excess)
            * cfg.ore_pbzn_scale;
        if rng.next_f64() < pb_p.clamp(0.0, 0.26) {
            out.push(DepositRecord {
                node_idx: idx,
                ico_id: s.ico_id,
                kind: MineralKind::LeadZinc,
                grade: (0.35 + 0.65 * rng.next_f64()).clamp(0.1, 1.0),
                reserve: 45.0 + 130.0 * rng.next_f64(),
            });
        }

        let au_p = (0.008 + 0.09 * stress_n + 0.07 * shield_n) * cfg.ore_au_scale;
        if rng.next_f64() < au_p.clamp(0.0, 0.18) {
            out.push(DepositRecord {
                node_idx: idx,
                ico_id: s.ico_id,
                kind: MineralKind::Gold,
                grade: (0.45 + 0.55 * rng.next_f64()).clamp(0.1, 1.0),
                reserve: 20.0 + 80.0 * rng.next_f64(),
            });
        }

        if s.province == 2 || rock_id == 4 {
            let coal_p = 0.08 + 0.14 * (u8::from(s.province == 2) as f64);
            if rng.next_f64() < coal_p {
                out.push(DepositRecord {
                    node_idx: idx,
                    ico_id: s.ico_id,
                    kind: MineralKind::Coal,
                    grade: (0.45 + 0.55 * rng.next_f64()).clamp(0.1, 1.0),
                    reserve: 180.0 + 620.0 * rng.next_f64(),
                });
            }
        }

        if s.salt || (s.coast_dist_km < 90.0 && s.rain_mm_yr < 420.0) {
            out.push(DepositRecord {
                node_idx: idx,
                ico_id: s.ico_id,
                kind: MineralKind::Salt,
                grade: 0.75,
                reserve: 260.0,
            });
        }

        let pozz = pozzolana_score(s.ash, s.arc, s.province, rock_id, cfg);
        if pozz > 0.32 {
            out.push(DepositRecord {
                node_idx: idx,
                ico_id: s.ico_id,
                kind: MineralKind::Pozzolana,
                grade: pozz,
                reserve: 300.0 * pozz,
            });
        }
    }
    out
}

#[derive(Clone, Copy, Debug)]
pub struct DepositSiteInput {
    pub ico_id: u32,
    pub depth_m: f64,
    pub province: u8,
    pub fold_amp: f64,
    pub stress_mag: f64,
    pub arc: f64,
    pub shield: f64,
    pub ash: f64,
    pub salt: bool,
    pub coast_dist_km: f64,
    pub rain_mm_yr: f64,
}
