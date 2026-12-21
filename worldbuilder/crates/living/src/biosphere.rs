//! Track R2: Living Biosphere, Timber Economy & Carrying Capacity (`LW-011`).

use crate::config::BiosphereParams;
use std::collections::BTreeMap;

/// Compact lazy per-cell biosphere side-channel (exact size = 8 B, `LW-011`).
#[repr(C)]
#[derive(Clone, Copy, Debug, Default, PartialEq, Eq)]
pub struct BiosphereTileCell {
    /// Scaled `0..1000 m^3/ha` (`timber_m3_ha / 1000 * 65535`).
    pub timber_m3_ha_q: u16,
    /// `[needleleaf, broadleaf, grass_steppe, wetland_reed, arid_scrub]`, sums to 255.
    pub pft: [u8; 5],
    /// Normalized agricultural carrying-capacity index `[0..255]`.
    pub arability: u8,
}

impl BiosphereTileCell {
    pub fn to_bytes(self) -> [u8; 8] {
        let t = self.timber_m3_ha_q.to_le_bytes();
        [
            t[0],
            t[1],
            self.pft[0],
            self.pft[1],
            self.pft[2],
            self.pft[3],
            self.pft[4],
            self.arability,
        ]
    }

    pub fn from_bytes(b: [u8; 8]) -> Self {
        Self {
            timber_m3_ha_q: u16::from_le_bytes([b[0], b[1]]),
            pft: [b[2], b[3], b[4], b[5], b[6]],
            arability: b[7],
        }
    }

    pub fn timber_m3_ha(self) -> f64 {
        (self.timber_m3_ha_q as f64 / 65535.0) * 1000.0
    }
}

pub struct BiosphereLruCache {
    capacity: usize,
    tick: u64,
    entries: BTreeMap<u64, (u64, Vec<BiosphereTileCell>)>,
}

impl BiosphereLruCache {
    pub fn new(capacity: usize) -> Self {
        Self {
            capacity: capacity.max(1),
            tick: 0,
            entries: BTreeMap::new(),
        }
    }

    pub fn insert(&mut self, key: u64, tile: Vec<BiosphereTileCell>) {
        self.tick += 1;
        if !self.entries.contains_key(&key) && self.entries.len() >= self.capacity {
            if let Some((&evict_k, _)) = self.entries.iter().min_by_key(|(_, (t, _))| *t) {
                self.entries.remove(&evict_k);
            }
        }
        self.entries.insert(key, (self.tick, tile));
    }

    pub fn get(&mut self, key: u64) -> Option<&[BiosphereTileCell]> {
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

fn gauss(x: f64, mu: f64, sigma: f64) -> f64 {
    let d = (x - mu) / sigma.max(1e-6);
    libm::exp(-(d * d))
}

fn sat(x: f64, x0: f64) -> f64 {
    let xp = x.max(0.0);
    xp / (xp + x0.max(1e-6))
}

fn damp(x: f64, x0: f64) -> f64 {
    let r = x / x0.max(1e-6);
    1.0 / (1.0 + r * r)
}

fn sigmoid(x: f64) -> f64 {
    1.0 / (1.0 + libm::exp(-x.clamp(-30.0, 30.0)))
}

/// 12-phase orbital sinusoid growing-season fraction in `[0, 1]`.
pub fn growing_season(temp_c: f64, seasonal_range_c: f64) -> f64 {
    let amp = 0.5 * seasonal_range_c.max(0.0);
    let mut viable = 0.0;
    for k in 0..12 {
        let theta = (2.0 * core::f64::consts::PI * k as f64) / 12.0;
        let tk = temp_c + amp * libm::cos(theta);
        if (4.0..=38.0).contains(&tk) {
            viable += 1.0;
        }
    }
    viable / 12.0
}

pub fn effective_fertility(fertility: f64, ash: f64, silt_frac: f64) -> f64 {
    (fertility.clamp(0.0, 1.0) + 0.35 * ash.max(0.0) + 0.25 * silt_frac.clamp(0.0, 1.0))
        .clamp(0.0, 1.0)
}

/// Shared pointwise 5-PFT transfer function (`[needle, broad, grass, wetland, scrub]`).
pub fn pft_weights(
    temp_c: f64,
    seasonal_range_c: f64,
    moisture: f64,
    water_m: f64,
    f_eff: f64,
    slope: f64,
) -> [f64; 5] {
    let m = moisture.clamp(0.0, 1.0);
    let w = water_m.max(0.0);
    let fe = f_eff.clamp(0.0, 1.0);
    let s = slope.max(0.0);
    let t_min = temp_c - 0.5 * seasonal_range_c.max(0.0);
    let frost = 0.15 + 0.85 * sigmoid((t_min + 12.0) / 4.0);

    let a_needle =
        gauss(temp_c, 3.0, 8.5) * sat(m, 0.25) * damp(w, 0.25) * (1.2 - 0.5 * fe).clamp(0.4, 1.0);
    let a_broad =
        gauss(temp_c, 18.0, 9.5) * sat(m, 0.35) * damp(w, 0.20) * (0.4 + 0.6 * fe) * frost;
    let a_grass =
        gauss(temp_c, 14.0, 13.0) * sat(m, 0.14) * (1.0 - 0.7 * sat(m, 0.55)) * damp(w, 0.20);
    let a_reed = (w / 0.35).clamp(0.0, 1.0) * sat(m, 0.65) * damp(s, 0.04);
    let a_scrub = (1.0 - sat(m, 0.22)).clamp(0.05, 1.0) * gauss(temp_c, 21.0, 18.0);

    let raw = [a_needle, a_broad, a_grass, a_reed, a_scrub];
    let sum: f64 = raw.iter().sum();
    if sum <= 1e-12 {
        [0.0, 0.0, 0.0, 0.0, 1.0]
    } else {
        raw.map(|v| v / sum)
    }
}

/// Climax standing timber volume (`m^3/ha`).
pub fn climax_timber_m3_ha(pft: [f64; 5], temp_c: f64, moisture: f64, f_eff: f64) -> f64 {
    let canopy = 0.85 * pft[0] + 1.15 * pft[1] + 0.12 * pft[2] + 0.04 * pft[4];
    let thermal = gauss(temp_c, 14.0, 16.0).max(0.05);
    let water = sat(moisture, 0.28);
    (420.0 * canopy * thermal * water * (0.45 + 0.55 * f_eff.clamp(0.0, 1.0))).clamp(0.0, 1000.0)
}

/// Exact exponential integration of logistic growth + linear harvest/fire (timestep-invariant).
pub fn step_timber_ode(
    v_cur: f64,
    v_max: f64,
    r_grow: f64,
    harvest_rate: f64,
    fire_rate: f64,
    dt_yr: f64,
) -> f64 {
    if v_max <= 1e-6 {
        return 0.0;
    }
    let dt = dt_yr.max(0.0);
    let loss = harvest_rate.max(0.0) + fire_rate.max(0.0);
    let eff_r = r_grow - loss / v_max.max(1.0);
    if libm::fabs(eff_r) < 1e-9 {
        return (v_cur - loss * dt).clamp(0.0, v_max);
    }
    let eq = (v_max * eff_r / r_grow.max(1e-9)).clamp(0.0, v_max);
    let decay = libm::exp(-r_grow.max(1e-9) * dt);
    let v_next = eq + (v_cur - eq) * decay;
    v_next.clamp(0.0, v_max)
}

#[derive(Clone, Copy, Debug)]
pub struct CarryingCapacities {
    pub k_forage: f64,
    pub k_pasture: f64,
    pub k_agri: f64,
    pub k_fishery: f64,
}

/// Compute livelihood carrying capacities (`person/km^2`) from `R2` biophysical state.
#[allow(clippy::too_many_arguments)]
pub fn carrying_capacities(
    pft: [f64; 5],
    grow_frac: f64,
    moisture: f64,
    f_eff: f64,
    slope: f64,
    coast_dist_km: f64,
    river_q: f64,
    cfg: &BiosphereParams,
) -> CarryingCapacities {
    let flat = damp(slope, 0.14);
    let water_acc = sat(moisture, 0.25);
    let k_forage = cfg.forage_cap_base
        * (0.4 + 0.8 * pft[1] + 0.5 * pft[0] + 0.6 * pft[2] + 0.9 * pft[3])
        * grow_frac.max(0.08);
    let k_pasture = cfg.pasture_cap_base
        * (1.25 * pft[2] + 0.55 * pft[4] + 0.35 * pft[1])
        * grow_frac.max(0.10);
    let k_agri = cfg.agri_cap_base * grow_frac * water_acc * (0.25 + 0.75 * f_eff) * flat;
    let coast_fish = libm::exp(-coast_dist_km.max(0.0) / 140.0);
    let river_fish = sat(river_q.max(0.0), 400.0);
    let k_fishery = cfg.fishery_cap_base * (coast_fish + 0.75 * river_fish).min(1.6);
    CarryingCapacities {
        k_forage: k_forage.max(0.0),
        k_pasture: k_pasture.max(0.0),
        k_agri: k_agri.max(0.0),
        k_fishery: k_fishery.max(0.0),
    }
}
