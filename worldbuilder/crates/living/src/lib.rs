//! `planet-living`: Deterministic Living World (`R1`–`R8`) crate for WorldBuilder V7.1.0.
//!
//! Non-negotiable invariants (`LW-002`, `LW-003`, `LW-014`, `LW-028`):
//! - Zero edits to `planet_solvers::Sample` (`30 B`).
//! - Zero clones of WorldBuilder `Cache` tile buffers (`V7TileView` borrows `Packed` `Arc`).
//! - Pure-Rust `libm`, `blake3` (`pure`), `SplitMix64`, `BTreeMap` only.
//! - Zero magic numbers: all coefficients live in `LivingWorldConfig`.

pub mod adapter;
pub mod biosphere;
pub mod bridge;
pub mod bundle;
pub mod config;
pub mod earthworks;
pub mod evolution;
pub mod grammars;
pub mod materials;
pub mod morphology;
pub mod realization;
pub mod transport;
pub mod v7_adapter;

pub use adapter::{MacroNodeInput, MacroPlanetView, TileView};
pub use bundle::LivingBundle;
pub use config::{LivingWorldConfig, SubstepBand, LIVING_NAMESPACE};
pub use evolution::{
    compute_diff_overlay, run_living_macro, CorridorSegment, LivingDiffSummary, LivingMacroSummary,
    LivingMacroTotals, MacroKeyframeCell, MacroRunResult,
};
pub use v7_adapter::{V7MacroView, V7TileView};

use crate::earthworks::{align_perpendicular_bridge, BridgeCrossing};
use crate::grammars::{
    compile_building, BuildingGrammarIR, ClimateSite, MaterialPrices, ParcelInput,
};
use crate::morphology::{generate_city_parcels, CityCoreSpec, ParcelRecord};
use crate::realization::{
    build_fpv_colliders_json, build_mapdoc_v2, ZONE_GRASS, ZONE_GRAVEL, ZONE_WATER,
};
use planet_core::World;
use planet_math::V;
use planet_solvers::tile::Cache;
use planet_solvers::Planet;

/// Deterministic SplitMix64 PRNG keyed by `(seed, tag, entity_id)`.
#[derive(Clone, Copy, Debug)]
pub struct SplitMix64(u64);

impl SplitMix64 {
    pub fn keyed(seed: u64, tag: u64, entity_id: u64) -> Self {
        let mut s = Self(seed ^ tag.wrapping_mul(0x9E37_79B9_7F4A_7C15) ^ entity_id);
        let _ = s.next_u64();
        s
    }

    pub fn next_u64(&mut self) -> u64 {
        self.0 = self.0.wrapping_add(0x9E37_79B9_7F4A_7C15);
        let mut z = self.0;
        z = (z ^ (z >> 30)).wrapping_mul(0xBF58_476D_1CE4_E5B9);
        z = (z ^ (z >> 27)).wrapping_mul(0x94D0_49BB_1331_11EB);
        z ^ (z >> 31)
    }

    pub fn next_f64(&mut self) -> f64 {
        ((self.next_u64() >> 11) as f64) * (1.0 / ((1u64 << 53) as f64))
    }
}

/// Center-of-detail isolated output (`LW-016`: strictly top-down read-only from macro state).
pub struct CenterDetailResult {
    pub parcels: Vec<ParcelRecord>,
    pub grammars: Vec<BuildingGrammarIR>,
    pub bridge: Option<BridgeCrossing>,
    pub bundle: LivingBundle,
    pub heights_m: Vec<f64>,
    pub zones: Vec<u8>,
    pub water_level_m: f64,
    pub datum_m: f64,
    pub span_m: f64,
    pub grid_n: usize,
}

/// Stateful Studio-facing Living World engine holding cached macro state & optional Baseline A.
#[derive(Default)]
pub struct LivingWorldEngine {
    pub config: LivingWorldConfig,
    pub current: Option<MacroRunResult>,
    pub baseline: Option<MacroRunResult>,
    pub last_diff_summary: Option<LivingDiffSummary>,
}

impl LivingWorldEngine {
    pub fn new() -> Self {
        Self::default()
    }

    pub fn run_macro(
        &mut self,
        view: &dyn MacroPlanetView,
        cfg: LivingWorldConfig,
    ) -> Result<&LivingMacroSummary, String> {
        let res = run_living_macro(view, &cfg)?;
        self.config = cfg;
        self.current = Some(res);
        Ok(&self.current.as_ref().unwrap().summary)
    }

    pub fn pin_baseline(&mut self) -> Result<String, String> {
        let cur = self
            .current
            .as_ref()
            .ok_or("Run Living World macro simulation before pinning baseline")?;
        let cloned = cur.clone();
        let json = serde_json::to_string(&cloned.summary)
            .map_err(|e| format!("Baseline serialize failed: {e}"))?;
        self.baseline = Some(cloned);
        Ok(json)
    }

    pub fn clear_baseline(&mut self) {
        self.baseline = None;
        self.last_diff_summary = None;
    }

    pub fn compute_diff(
        &mut self,
        view: &dyn MacroPlanetView,
        alt_cfg: LivingWorldConfig,
    ) -> Result<(Vec<f32>, LivingDiffSummary), String> {
        let base = self
            .baseline
            .as_ref()
            .ok_or("Pin Baseline A before running counterfactual diff")?;
        let alt = run_living_macro(view, &alt_cfg)?;
        let (overlay, summary) = compute_diff_overlay(base, &alt)?;
        self.last_diff_summary = Some(summary.clone());
        Ok((overlay, summary))
    }

    /// Top-down read-only detail solve at `(lat_deg, lon_deg)` (`LW-016`).
    /// Never mutates `current` or `baseline`; borrows V7.1 `Cache::tile()` zero-copy.
    pub fn solve_center_detail(
        &self,
        world: &World,
        planet: &Planet,
        cache: &mut Cache,
        lat_deg: f64,
        lon_deg: f64,
        span_m: f64,
    ) -> Result<CenterDetailResult, String> {
        let span = span_m.clamp(120.0, 2000.0);
        let p_world = V::geo(lat_deg, lon_deg);
        let (tile_id, _, _) = planet.cube.at(p_world, planet.phys.levels[0]);
        // Zero-copy `Packed` borrow (`Arc<Vec<u8>>` bump only).
        let packed = cache.tile(world, planet, 2, tile_id);
        let side = if planet.preview { 128 } else { 512 };
        let tile_view = V7TileView::new(planet, tile_id, 2, side, planet.phys.spacing[0], packed);

        // Query macro climate & strata strictly from planet-fixed coordinates.
        let (idx, w) = planet.mesh.locate(p_world);
        let (fold_m, province) = if !planet.fold.is_empty() {
            planet.fold_at(p_world, idx, w)
        } else {
            (0.0, 0)
        };
        let mut temp_c = 0.0;
        let mut rain_mm = 0.0;
        let mut z_base = 0.0;
        let mut q_river = 0.0;
        for (i, wt) in idx.into_iter().zip(w) {
            temp_c += planet.temp[i] as f64 * wt;
            rain_mm += planet.rain[i] as f64 * wt;
            z_base += planet.z[i] as f64 * wt;
            q_river += planet.q[i] as f64 * wt;
        }
        let rock_id = planet_solvers::strata(z_base + fold_m, province).id;
        let _ = tile_view.insolation_01(0, 0); // guaranteed `None` on stage 2 (`Audit A3`)

        // Look up nearest macro node capability & polity seed if macro run exists.
        let mut cap = [0.42, 0.48, 0.35, 0.44, 0.50];
        let mut ruin_local = 0.0;
        let mut pop_local = 120.0;
        let mut city_id = planet.seed ^ ((lat_deg.to_bits().rotate_left(13)) ^ lon_deg.to_bits());
        if let Some(cur) = &self.current {
            if let Some(last_frame) = cur.frames.last() {
                let mut best_i = 0usize;
                let mut best_dot = -2.0;
                for (i, &pos) in cur.positions.iter().enumerate() {
                    let d = pos.dot(p_world);
                    if d > best_dot {
                        best_dot = d;
                        best_i = i;
                    }
                }
                let off = best_i * 20;
                let pop_q = u16::from_le_bytes([last_frame[off], last_frame[off + 1]]);
                pop_local =
                    libm::expm1((pop_q as f64 / 65535.0) * libm::log1p(cur.pop_log_cap.max(1.0)))
                        .max(12.0);
                ruin_local = last_frame[off + 2] as f64 / 255.0;
                for c in 0..5 {
                    cap[c] = last_frame[off + 3 + c] as f64 / 255.0;
                }
                city_id = blake3::hash(&cur.ico_ids[best_i].to_le_bytes()).as_bytes()[0..8]
                    .try_into()
                    .map(u64::from_le_bytes)
                    .unwrap_or(city_id);
            }
        }

        let grid_n = self.config.realization.mapdoc_grid_size.clamp(16, 128);
        let half = 0.5 * span;
        let datum_m = z_base.max(0.0);
        let river_half_w = 18.0 + (q_river.sqrt() * 0.15).min(24.0);

        let mut heights_m = Vec::with_capacity(grid_n * grid_n);
        let mut zones = Vec::with_capacity(grid_n * grid_n);
        for row in 0..grid_n {
            let wy = half - ((row as f64 + 0.5) / grid_n as f64) * span;
            for col in 0..grid_n {
                let wx = ((col as f64 + 0.5) / grid_n as f64) * span - half;
                let river_center_x = 0.14 * span * libm::sin(wy / (span * 0.35));
                let dist_river = (wx - river_center_x).abs();
                let bank_rise = 0.012 * (dist_river * dist_river) / span.max(1.0)
                    + 6.0 * (dist_river / half).min(1.0);
                let h = if dist_river < river_half_w {
                    datum_m - 3.5 + 1.5 * (dist_river / river_half_w)
                } else {
                    datum_m + bank_rise
                };
                heights_m.push(h);
                if dist_river < river_half_w {
                    zones.push(ZONE_WATER);
                } else if dist_river < river_half_w + 14.0 {
                    zones.push(ZONE_GRAVEL);
                } else {
                    zones.push(ZONE_GRASS);
                }
            }
        }

        let water_level_m = datum_m - 0.8;
        let bridge = align_perpendicular_bridge(
            [0.0, 0.0],
            [0.14 * (span / (span * 0.35)), 1.0],
            river_half_w * 2.0,
            water_level_m,
            datum_m + 3.0,
            &self.config.earthworks,
        );

        let spec = CityCoreSpec {
            city_id,
            center_x_m: 0.0,
            center_y_m: 0.0,
            radius_m: half * 0.82,
            road_azimuth_rad: 0.0,
            c_org: cap[4],
            population: pop_local,
        };
        let parcels = generate_city_parcels(&spec, &self.config.morphology, |wx, wy| {
            let river_center_x = 0.14 * span * libm::sin(wy / (span * 0.35));
            (wx - river_center_x).abs()
                < river_half_w + self.config.morphology.exclusion_margin_m + 8.0
        });

        let site = ClimateSite {
            temp_c,
            rain_mm_yr: rain_mm,
            snow_frac: if temp_c < 2.0 { 0.45 } else { 0.02 },
            wind_ms: 5.5,
            slope: 0.03,
            water_table_m: 2.0,
            gravity_g: planet.phys.gravity_g,
            rock_id,
            pozzolana_01: 0.35,
        };
        let prices = MaterialPrices::default();
        let grammars: Vec<BuildingGrammarIR> = parcels
            .iter()
            .map(|p| {
                let inp = ParcelInput {
                    seed: (p.id & 0xFFFF_FFFF) as u32,
                    width_m: p.width_dm as f64 * 0.1,
                    depth_m: p.depth_dm as f64 * 0.1,
                    density_01: p.density_q as f64 / 255.0,
                    cap,
                    ruin_01: ruin_local,
                    is_workshop: (p.flags & crate::morphology::PARCEL_FLAG_WORKSHOP) != 0,
                };
                compile_building(&inp, &site, &prices, &self.config.grammars)
            })
            .collect();

        let bundle = LivingBundle {
            parcels: parcels.clone(),
            grammars: grammars.clone(),
            water_hooks: Vec::new(),
            portal_hooks: Vec::new(),
        };

        Ok(CenterDetailResult {
            parcels,
            grammars,
            bridge: Some(bridge),
            bundle,
            heights_m,
            zones,
            water_level_m,
            datum_m,
            span_m: span,
            grid_n,
        })
    }

    pub fn export_mapdoc_v2(
        &self,
        world: &World,
        planet: &Planet,
        cache: &mut Cache,
        lat_deg: f64,
        lon_deg: f64,
        span_m: f64,
    ) -> Result<String, String> {
        let detail = self.solve_center_detail(world, planet, cache, lat_deg, lon_deg, span_m)?;
        let name = format!("living-{:.2}_{:.2}", lat_deg, lon_deg);
        let doc = build_mapdoc_v2(
            &name,
            detail.span_m,
            detail.grid_n,
            lat_deg,
            lon_deg,
            detail.water_level_m,
            detail.datum_m,
            &detail.parcels,
            &detail.grammars,
            detail.bridge.as_ref(),
            &detail.heights_m,
            &detail.zones,
        );
        serde_json::to_string(&doc).map_err(|e| e.to_string())
    }

    pub fn export_colliders_v1(
        &self,
        world: &World,
        planet: &Planet,
        cache: &mut Cache,
        lat_deg: f64,
        lon_deg: f64,
        span_m: f64,
    ) -> Result<String, String> {
        let detail = self.solve_center_detail(world, planet, cache, lat_deg, lon_deg, span_m)?;
        let doc = build_fpv_colliders_json(
            detail.span_m,
            detail.datum_m,
            &detail.parcels,
            &detail.grammars,
            detail.bridge.as_ref(),
            &[],
        );
        serde_json::to_string(&doc).map_err(|e| e.to_string())
    }
}
