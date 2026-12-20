//! Track R2 prototype: Living Biosphere, Timber Economy & Carrying Capacity.
//!
//! Covers:
//! - Packed 8-byte `BiosphereTileCell` side-channel (LW-002, LW-011)
//! - Shared 5-PFT transfer function for macro/local reconciliation (Q-R2-01)
//! - 12-phase orbital growing-season modulation for extreme obliquity (Q-R2-02)
//! - Standing timber volume & analytic logistic growth / charcoal harvest ODE (R2 §2.2)
//! - Era-dependent carrying capacities & draft-animal steppe corridors (R2 §2.4)

use crate::blake3_hex;
use std::collections::BTreeMap;

/// Compact lazy per-cell biosphere side-channel (natural alignment 2, exact size = 8 B).
/// Field order places `u16` first to avoid padding.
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

fn frost_pen(t_min_c: f64) -> f64 {
    0.15 + 0.85 * sigmoid((t_min_c + 12.0) / 4.0)
}

/// R2 §2.3: 12-phase orbital sinusoid growing-season fraction in `[0, 1]`.
/// Samples `T(theta_k) = temp_c + 0.5 * seasonal_range_c * cos(2*pi*k/12)` across `k=0..11`
/// and counts viable months inside `[4, 38] °C` (`Q-R2-02`).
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

/// Effective fertility combining base `F`, volcanic ash, and floodplain fine silt.
pub fn effective_fertility(fertility: f64, ash: f64, silt_frac: f64) -> f64 {
    (fertility.clamp(0.0, 1.0) + 0.35 * ash.max(0.0) + 0.25 * silt_frac.clamp(0.0, 1.0))
        .clamp(0.0, 1.0)
}

/// R2 §2.1: Shared pointwise 5-PFT transfer function (`Q-R2-01`).
/// Returns normalized weights `[needleleaf, broadleaf, grass_steppe, wetland_reed, arid_scrub]`.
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

    let a_needle = gauss(temp_c, 3.0, 8.5)
        * sat(m, 0.25)
        * damp(w, 0.25)
        * (1.2 - 0.5 * fe).clamp(0.4, 1.0);
    let a_broad = gauss(temp_c, 18.0, 9.5)
        * sat(m, 0.35)
        * damp(w, 0.20)
        * (0.4 + 0.6 * fe)
        * frost_pen(t_min);
    let a_grass = gauss(temp_c, 14.0, 13.0)
        * sat(m, 0.14)
        * (1.0 - 0.7 * sat(m, 0.55))
        * damp(w, 0.20);
    let a_reed = (w / 0.35).clamp(0.0, 1.0)
        * sat(m, 0.65)
        * damp(s, 0.04)
        * ((temp_c + 2.0) / 14.0).clamp(0.0, 1.0);
    let a_scrub = ((0.35 - m) / 0.30).clamp(0.02, 1.0) * ((temp_c + 8.0) / 25.0).clamp(0.1, 1.0);

    let mut raw = [a_needle, a_broad, a_grass, a_reed, a_scrub];
    let sum: f64 = raw.iter().sum();
    if sum > 0.0 {
        for v in &mut raw {
            *v /= sum;
        }
    } else {
        raw = [0.0, 0.0, 0.0, 0.0, 1.0];
    }
    raw
}

/// Deterministically quantize `[f64; 5]` PFT fractions to `[u8; 5]` summing to exactly `255`.
pub fn quantize_pft(pft: [f64; 5]) -> [u8; 5] {
    let mut out = [0u8; 5];
    let mut sum: i32 = 0;
    let mut max_idx = 0usize;
    for i in 0..5 {
        out[i] = libm::floor(pft[i].clamp(0.0, 1.0) * 255.0 + 0.5) as u8;
        sum += out[i] as i32;
        if pft[i] > pft[max_idx] {
            max_idx = i;
        }
    }
    let delta = 255 - sum;
    out[max_idx] = (out[max_idx] as i32 + delta).clamp(0, 255) as u8;
    out
}

/// R2 §2.2: Maximum climax standing timber volume (`m^3/ha`).
pub fn climax_timber_m3_ha(bio: f64, pft: [f64; 5], f_eff: f64, sun: f64) -> f64 {
    let b = bio.clamp(0.0, 1.0);
    if b <= 0.0 {
        return 0.0;
    }
    let woody = 380.0 * pft[0] + 460.0 * pft[1];
    let fert = 0.35 + 0.65 * f_eff.clamp(0.0, 1.0);
    let light = (0.4 + 0.6 * sun.clamp(0.0, 1.0)).clamp(0.2, 1.0);
    (b * woody * fert * light).clamp(0.0, 1000.0)
}

/// R2 §2.2: Analytic-logistic + harvest/fire step for standing timber volume (`m^3/ha`).
pub fn step_timber_ode(
    v: f64,
    v_max: f64,
    r_g: f64,
    harvest_m3_ha_yr: f64,
    r_fire_yr: f64,
    dt_yr: f64,
) -> f64 {
    if v_max <= 0.0 || dt_yr <= 0.0 {
        return 0.0;
    }
    let vmax = v_max.max(1.0);
    let r = r_g.max(0.0);
    // Analytic logistic growth solution for `dt_yr`, then exponential fire decay and linear harvest.
    let v_grow = if v <= 0.0 {
        0.0
    } else if r <= 1e-9 {
        v
    } else {
        let e = libm::exp(-r * dt_yr);
        vmax / (1.0 + ((vmax / v) - 1.0) * e)
    };
    let v_fire = v_grow * libm::exp(-r_fire_yr.max(0.0) * dt_yr);
    (v_fire - harvest_m3_ha_yr.max(0.0) * dt_yr).clamp(0.0, vmax)
}

#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub enum BioEra {
    Neolithic,
    BronzeIron,
    Industrial,
    Modern,
}

#[derive(Clone, Copy, Debug, Default)]
pub struct CarryingCaps {
    pub k_forage: f64,
    pub k_pasture: f64,
    pub k_agri: f64,
    pub k_fishery: f64,
    pub draft_corridor: bool,
}

#[derive(Clone, Copy, Debug)]
pub struct CapInput {
    pub bio: f64,
    pub gs: f64,
    pub pft: [f64; 5],
    pub f_eff: f64,
    pub moisture: f64,
    pub slope: f64,
    pub flood_silt: f64,
    pub spring_or_river: f64,
    pub q_m3s: f64,
    pub is_coast: bool,
    pub upwell: f64,
    pub ice: f64,
    pub era: BioEra,
}

/// R2 §2.4: Era-dependent carrying capacities (`person / km^2`).
pub fn carrying_capacities(i: &CapInput) -> CarryingCaps {
    let b = i.bio.clamp(0.0, 1.0);
    let g = i.gs.clamp(0.0, 1.0);
    let m = i.moisture.clamp(0.0, 1.0);
    let s = i.slope.max(0.0);
    let fe = i.f_eff.clamp(0.0, 1.0);

    let k0 = match i.era {
        BioEra::Neolithic => 35.0,
        BioEra::BronzeIron => 95.0,
        BioEra::Industrial => 260.0,
        BioEra::Modern => 600.0,
    };

    let k_forage = 0.8 * g * (0.3 + 0.7 * b) * (1.0 + 1.5 * i.spring_or_river.clamp(0.0, 1.0));
    let k_pasture =
        8.0 * g * (i.pft[2] + 0.35 * i.pft[4]) * (0.4 + 0.6 * m) * damp(s, 0.25);
    // Sterile mineral worlds (`bio == 0`) cap agricultural carrying capacity at 0.
    let k_agri = if b <= 0.0 {
        0.0
    } else {
        k0 * libm::pow(g, 1.2)
            * fe
            * sat(m, 0.28)
            * damp(s, 0.14)
            * (1.0 + 0.5 * i.flood_silt.clamp(0.0, 1.0))
    };
    let w_coast = if i.is_coast { 1.0 } else { 0.0 };
    let w_river = if i.q_m3s > 0.0 { 1.0 } else { 0.0 };
    let k_fishery = 45.0
        * (w_coast * i.upwell.clamp(0.0, 1.0) + w_river * sat(i.q_m3s, 40.0))
        * (1.0 - i.ice.clamp(0.0, 1.0));
    let draft_corridor = i.pft[2] > 0.40 && s < 0.08;

    CarryingCaps {
        k_forage,
        k_pasture,
        k_agri,
        k_fishery,
        draft_corridor,
    }
}

#[derive(Clone, Copy, Debug)]
pub struct BioCellInput {
    pub bio: f64,
    pub temp_c: f64,
    pub seasonal_range_c: f64,
    pub moisture: f64,
    pub water_m: f64,
    pub fertility: f64,
    pub sun: f64,
    pub slope: f64,
    pub ash: f64,
    pub silt_frac: f64,
}

pub fn eval_bio_cell(c: &BioCellInput) -> BiosphereTileCell {
    let f_eff = effective_fertility(c.fertility, c.ash, c.silt_frac);
    let pft = pft_weights(
        c.temp_c,
        c.seasonal_range_c,
        c.moisture,
        c.water_m,
        f_eff,
        c.slope,
    );
    let v_max = climax_timber_m3_ha(c.bio, pft, f_eff, c.sun);
    let gs = growing_season(c.temp_c, c.seasonal_range_c);
    let caps = carrying_capacities(&CapInput {
        bio: c.bio,
        gs,
        pft,
        f_eff,
        moisture: c.moisture,
        slope: c.slope,
        flood_silt: c.silt_frac,
        spring_or_river: 0.0,
        q_m3s: 0.0,
        is_coast: false,
        upwell: 0.0,
        ice: 0.0,
        era: BioEra::BronzeIron,
    });
    BiosphereTileCell {
        timber_m3_ha_q: libm::floor((v_max / 1000.0).clamp(0.0, 1.0) * 65535.0 + 0.5) as u16,
        pft: quantize_pft(pft),
        arability: libm::floor((caps.k_agri / 140.0).clamp(0.0, 1.0) * 255.0 + 0.5) as u8,
    }
}

/// Evaluate biosphere tiles in canonical `BTreeMap` order and return `(tiles, blake3_hex)`.
pub fn evaluate_biosphere_batch(
    input_tiles: &[(u64, Vec<BioCellInput>)],
) -> (BTreeMap<u64, Vec<BiosphereTileCell>>, String) {
    let mut map = BTreeMap::new();
    for (tid, cells) in input_tiles {
        let out: Vec<BiosphereTileCell> = cells.iter().map(eval_bio_cell).collect();
        map.insert(*tid, out);
    }
    let mut hasher = blake3::Hasher::new();
    for (tid, cells) in &map {
        hasher.update(&tid.to_le_bytes());
        for c in cells {
            hasher.update(&c.to_bytes());
        }
    }
    (map, blake3_hex(hasher.finalize().as_bytes()))
}

pub fn pft_l1_error(a: [f64; 5], b: [f64; 5]) -> f64 {
    let mut sum = 0.0;
    for i in 0..5 {
        sum += libm::fabs(a[i] - b[i]);
    }
    sum
}

pub fn heterogeneous_patch_inputs() -> Vec<BioCellInput> {
    let mut out = Vec::with_capacity(256);
    for y in 0..16 {
        for x in 0..16 {
            let fx = x as f64 / 15.0;
            let fy = y as f64 / 15.0;
            let river = (x == 7 || x == 8) as u8 as f64;
            out.push(BioCellInput {
                bio: 0.35 + 0.6 * (1.0 - fy * 0.5),
                temp_c: 19.0 - fy * 14.0,
                seasonal_range_c: 14.0 + fy * 8.0,
                moisture: (0.20 + 0.65 * river + 0.25 * (1.0 - fx)).clamp(0.05, 0.98),
                water_m: river * 0.32,
                fertility: 0.25 + 0.60 * (1.0 - fy) + 0.12 * river,
                sun: 0.55 + 0.35 * fx,
                slope: 0.01 + 0.18 * (fx - 0.5).abs() * (1.0 - river),
                ash: if fy > 0.7 { 0.15 } else { 0.0 },
                silt_frac: river * 0.7,
            });
        }
    }
    out
}

#[derive(Debug)]
pub struct R2Report {
    pub gs_earth_vs_75tilt: (f64, f64),
    pub k_agri_earth_vs_75tilt: (f64, f64),
    pub broadleaf_earth_vs_75tilt: (f64, f64),
    pub smelter_ring_v: [f64; 3],
    pub regrown_ring0_v: f64,
    pub macro_local_l1_err: f64,
    pub cell_bytes: usize,
    pub lru40_tile256_mb: f64,
    pub batch_blake3: String,
}

pub fn run_r2_diagnostics() -> R2Report {
    // Gate R2-C: Obliquity sweep at constant mean T=14°C.
    let gs_e = growing_season(14.0, 16.0);
    let gs_t = growing_season(14.0, 75.0);
    let p_e = pft_weights(14.0, 16.0, 0.55, 0.0, 0.75, 0.03);
    let p_t = pft_weights(14.0, 75.0, 0.55, 0.0, 0.75, 0.03);
    let k_e = carrying_capacities(&CapInput {
        bio: 0.85,
        gs: gs_e,
        pft: p_e,
        f_eff: 0.75,
        moisture: 0.55,
        slope: 0.03,
        flood_silt: 0.1,
        spring_or_river: 0.0,
        q_m3s: 0.0,
        is_coast: false,
        upwell: 0.0,
        ice: 0.0,
        era: BioEra::BronzeIron,
    })
    .k_agri;
    let k_t = carrying_capacities(&CapInput {
        bio: 0.85,
        gs: gs_t,
        pft: p_t,
        f_eff: 0.75,
        moisture: 0.55,
        slope: 0.03,
        flood_silt: 0.1,
        spring_or_river: 0.0,
        q_m3s: 0.0,
        is_coast: false,
        upwell: 0.0,
        ice: 0.0,
        era: BioEra::BronzeIron,
    })
    .k_agri;

    // Gate R2-D: Charcoal halo around active smelter (rings at 4 km, 12 km, 25 km).
    let v_max = 320.0;
    let mut rings = [v_max; 3];
    let harvests = [16.0, 6.0, 0.5];
    for _ in 0..20 {
        for r in 0..3 {
            rings[r] = step_timber_ode(rings[r], v_max, 0.035, harvests[r], 0.002, 1.0);
        }
    }
    let mut regrown = rings[0];
    for _ in 0..40 {
        regrown = step_timber_ode(regrown, v_max, 0.035, 0.0, 0.002, 1.0);
    }

    // Gate R2-E: Macro vs local L1 PFT error over 16x16 heterogeneous patch.
    let patch = heterogeneous_patch_inputs();
    let n = patch.len() as f64;
    let mut mean_t = 0.0;
    let mut mean_rs = 0.0;
    let mut mean_m = 0.0;
    let mut mean_w = 0.0;
    let mut mean_fe = 0.0;
    let mut mean_s = 0.0;
    let mut avg_pft = [0.0; 5];
    for c in &patch {
        let fe = effective_fertility(c.fertility, c.ash, c.silt_frac);
        mean_t += c.temp_c;
        mean_rs += c.seasonal_range_c;
        mean_m += c.moisture;
        mean_w += c.water_m;
        mean_fe += fe;
        mean_s += c.slope;
        let lp = pft_weights(c.temp_c, c.seasonal_range_c, c.moisture, c.water_m, fe, c.slope);
        for i in 0..5 {
            avg_pft[i] += lp[i];
        }
    }
    for v in &mut avg_pft {
        *v /= n;
    }
    let macro_pft = pft_weights(
        mean_t / n,
        mean_rs / n,
        mean_m / n,
        mean_w / n,
        mean_fe / n,
        mean_s / n,
    );
    let l1_err = pft_l1_error(macro_pft, avg_pft);

    let batch = vec![(11, patch[..128].to_vec()), (22, patch[128..].to_vec())];
    let (_, hash) = evaluate_biosphere_batch(&batch);
    let cell_bytes = core::mem::size_of::<BiosphereTileCell>();
    let lru40_mb = (40usize * 256 * 256 * cell_bytes) as f64 / (1024.0 * 1024.0);

    R2Report {
        gs_earth_vs_75tilt: (gs_e, gs_t),
        k_agri_earth_vs_75tilt: (k_e, k_t),
        broadleaf_earth_vs_75tilt: (p_e[1], p_t[1]),
        smelter_ring_v: rings,
        regrown_ring0_v: regrown,
        macro_local_l1_err: l1_err,
        cell_bytes,
        lru40_tile256_mb: lru40_mb,
        batch_blake3: hash,
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    fn peak_idx(v: [f64; 5]) -> usize {
        let mut best = 0usize;
        for i in 1..5 {
            if v[i] > v[best] {
                best = i;
            }
        }
        best
    }

    #[test]
    fn gate_r2_a_pft_zoning_sanity() {
        let boreal = pft_weights(2.0, 24.0, 0.55, 0.0, 0.35, 0.04);
        let temp_fert = pft_weights(16.0, 14.0, 0.62, 0.0, 0.85, 0.03);
        let steppe = pft_weights(14.0, 20.0, 0.22, 0.0, 0.50, 0.02);
        let wetland = pft_weights(14.0, 14.0, 0.90, 0.32, 0.65, 0.005);
        let desert = pft_weights(26.0, 22.0, 0.04, 0.0, 0.20, 0.03);

        assert_eq!(peak_idx(boreal), 0, "boreal should peak on needleleaf: {boreal:?}");
        assert_eq!(peak_idx(temp_fert), 1, "temperate fertile should peak on broadleaf: {temp_fert:?}");
        assert_eq!(peak_idx(steppe), 2, "steppe should peak on grass_steppe: {steppe:?}");
        assert_eq!(peak_idx(wetland), 3, "wetland should peak on wetland_reed: {wetland:?}");
        assert_eq!(peak_idx(desert), 4, "desert should peak on arid_scrub: {desert:?}");

        for p in [boreal, temp_fert, steppe, wetland, desert] {
            let q = quantize_pft(p);
            let sum: u32 = q.iter().map(|&b| b as u32).sum();
            assert_eq!(sum, 255);
        }
    }

    #[test]
    fn gate_r2_b_sterile_bare_river_invariant() {
        let c = BioCellInput {
            bio: 0.0,
            temp_c: 18.0,
            seasonal_range_c: 12.0,
            moisture: 0.70,
            water_m: 0.0,
            fertility: 0.90,
            sun: 0.90,
            slope: 0.02,
            ash: 0.10,
            silt_frac: 0.50,
        };
        let cell = eval_bio_cell(&c);
        assert_eq!(cell.timber_m3_ha_q, 0);
        assert_eq!(cell.arability, 0);
    }

    #[test]
    fn gate_r2_c_extreme_obliquity_75deg() {
        let rep = run_r2_diagnostics();
        assert!(
            rep.gs_earth_vs_75tilt.1 < rep.gs_earth_vs_75tilt.0 * 0.55,
            "75° tilt must sharply cut growing season: {:?}",
            rep.gs_earth_vs_75tilt
        );
        assert!(
            rep.k_agri_earth_vs_75tilt.1 < rep.k_agri_earth_vs_75tilt.0 * 0.45,
            "75° tilt must slash K_agri: {:?}",
            rep.k_agri_earth_vs_75tilt
        );
        assert!(
            rep.broadleaf_earth_vs_75tilt.1 < rep.broadleaf_earth_vs_75tilt.0,
            "75° tilt must penalize frost-sensitive broadleaf: {:?}",
            rep.broadleaf_earth_vs_75tilt
        );
    }

    #[test]
    fn gate_r2_d_charcoal_deforestation_and_regrowth() {
        let rep = run_r2_diagnostics();
        assert!(
            rep.smelter_ring_v[0] < rep.smelter_ring_v[1]
                && rep.smelter_ring_v[1] < rep.smelter_ring_v[2],
            "expected concentric depletion halo: {:?}",
            rep.smelter_ring_v
        );
        assert!(
            rep.regrown_ring0_v > rep.smelter_ring_v[0] * 1.5,
            "timber must recover after smelter shutdown: {:?} -> {}",
            rep.smelter_ring_v[0],
            rep.regrown_ring0_v
        );
    }

    #[test]
    fn gate_r2_e_macro_local_reconciliation_and_determinism() {
        assert_eq!(core::mem::size_of::<BiosphereTileCell>(), 8);
        let patch = heterogeneous_patch_inputs();
        let fwd = vec![(11, patch[..128].to_vec()), (22, patch[128..].to_vec())];
        let mut rev = fwd.clone();
        rev.reverse();
        let (m1, h1) = evaluate_biosphere_batch(&fwd);
        let (m2, h2) = evaluate_biosphere_batch(&rev);
        assert_eq!(h1, h2);
        assert_eq!(m1, m2);
        let sample = m1[&11][0];
        assert_eq!(BiosphereTileCell::from_bytes(sample.to_bytes()), sample);

        let rep = run_r2_diagnostics();
        assert!(
            rep.macro_local_l1_err < 0.60,
            "macro-vs-local L1 error too large: {:.3}",
            rep.macro_local_l1_err
        );
    }
}
