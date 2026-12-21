//! Zero-magic-number configuration schema for `planet-living` (`LW-028`, Audit `A7`).
//!
//! Every tunable physical, ecological, evolutionary, transport, earthwork, morphology,
//! grammar, and realization constant lives in `LivingWorldConfig` and is hashed into
//! `config_blake3()` under `LIVING_NAMESPACE`.

use serde::{Deserialize, Serialize};

/// Canonical BLAKE3 namespace for WorldBuilder V7.1.0 Living World outputs.
pub const LIVING_NAMESPACE: &[u8] = b"worldbuilder-7.1.0-living-v1";

#[derive(Clone, Debug, Serialize, Deserialize)]
pub struct SubstepBand {
    pub name: String,
    pub start_before_yr: f64,
    pub end_before_yr: f64,
    pub dt_yr: f64,
    pub keyframe_stride: u32,
}

impl SubstepBand {
    /// Locked 3-band adaptive schedule: `50–12 ka (200 yr)`, `12–2 ka (50 yr)`, `2 ka–0 (10 yr)`.
    /// Emits 239 keyframes total (1 initial + 38 + 100 + 100), hitting 50k, 12k, 2k, 0 BP exactly.
    pub fn default_schedule() -> Vec<Self> {
        vec![
            Self {
                name: "LGM & Dispersal".into(),
                start_before_yr: 50_000.0,
                end_before_yr: 12_000.0,
                dt_yr: 200.0,
                keyframe_stride: 5,
            },
            Self {
                name: "Neolithic & Metallurgy".into(),
                start_before_yr: 12_000.0,
                end_before_yr: 2_000.0,
                dt_yr: 50.0,
                keyframe_stride: 2,
            },
            Self {
                name: "Classical to Modern".into(),
                start_before_yr: 2_000.0,
                end_before_yr: 0.0,
                dt_yr: 10.0,
                keyframe_stride: 2,
            },
        ]
    }

    pub fn step_count(&self) -> u32 {
        let span = (self.start_before_yr - self.end_before_yr).max(0.0);
        if self.dt_yr <= 0.0 {
            return 0;
        }
        libm::round(span / self.dt_yr) as u32
    }
}

#[derive(Clone, Debug, Serialize, Deserialize)]
pub struct MaterialsParams {
    pub shields_tau_c: f64,
    pub rel_sediment_density: f64,
    pub coarse_delta_slope_coeff: f64,
    pub coarse_delta_q_exp: f64,
    pub pozzolana_half_sat: f64,
    pub ore_fold_excess_start: f64,
    pub ore_cu_scale: f64,
    pub ore_sn_scale: f64,
    pub ore_fe_scale: f64,
    pub ore_au_scale: f64,
    pub ore_pbzn_scale: f64,
    pub resource_lru_tiles: usize,
}

impl Default for MaterialsParams {
    fn default() -> Self {
        Self {
            shields_tau_c: 0.047,
            rel_sediment_density: 1.65,
            coarse_delta_slope_coeff: 1.8e-4,
            coarse_delta_q_exp: -0.45,
            pozzolana_half_sat: 0.22,
            ore_fold_excess_start: 15.0,
            ore_cu_scale: 1.0,
            ore_sn_scale: 1.0,
            ore_fe_scale: 1.0,
            ore_au_scale: 1.0,
            ore_pbzn_scale: 1.0,
            resource_lru_tiles: 40,
        }
    }
}

#[derive(Clone, Debug, Serialize, Deserialize)]
pub struct BiosphereParams {
    pub timber_growth_rate: f64,
    pub timber_fire_base: f64,
    pub frost_threshold_c: f64,
    pub forage_cap_base: f64,
    pub pasture_cap_base: f64,
    pub agri_cap_base: f64,
    pub fishery_cap_base: f64,
    pub biosphere_lru_tiles: usize,
}

impl Default for BiosphereParams {
    fn default() -> Self {
        Self {
            timber_growth_rate: 0.016,
            timber_fire_base: 0.0018,
            frost_threshold_c: -4.0,
            forage_cap_base: 0.65,
            pasture_cap_base: 2.8,
            agri_cap_base: 24.0,
            fishery_cap_base: 5.5,
            biosphere_lru_tiles: 40,
        }
    }
}

#[derive(Clone, Debug, Serialize, Deserialize)]
pub struct GraphTopologyParams {
    pub max_overland_neighbors: usize,
    pub max_maritime_neighbors: usize,
    pub max_maritime_km: f64,
    pub maritime_c_org_gate: f64,
    pub maritime_c_motive_gate: f64,
    pub alpine_slope_penalty: f64,
}

impl Default for GraphTopologyParams {
    fn default() -> Self {
        Self {
            max_overland_neighbors: 6,
            max_maritime_neighbors: 3,
            max_maritime_km: 1850.0,
            maritime_c_org_gate: 0.14,
            maritime_c_motive_gate: 0.10,
            alpine_slope_penalty: 0.0016,
        }
    }
}

#[derive(Clone, Debug, Serialize, Deserialize)]
pub struct PolityParams {
    pub nucleation_pop: f64,
    pub nucleation_org: f64,
    pub nucleation_spacing_km: f64,
    pub influence_spread_rate: f64,
    pub border_tariff_friction: f64,
    pub collapse_pop_ratio: f64,
    pub endogenous_trade_loss_frac: f64,
    pub endogenous_ore_threshold: f64,
    pub endogenous_timber_threshold: f64,
    pub max_corridors_per_frame: usize,
}

impl Default for PolityParams {
    fn default() -> Self {
        Self {
            nucleation_pop: 22.0,
            nucleation_org: 0.18,
            nucleation_spacing_km: 420.0,
            influence_spread_rate: 0.0032,
            border_tariff_friction: 0.35,
            collapse_pop_ratio: 0.42,
            endogenous_trade_loss_frac: 0.55,
            endogenous_ore_threshold: 0.18,
            endogenous_timber_threshold: 0.18,
            max_corridors_per_frame: 220,
        }
    }
}

#[derive(Clone, Debug, Serialize, Deserialize)]
pub struct EvolutionParams {
    /// Target icosphere level: `5` (`10,242` verts, WASM default) or `6` (`40,962` verts).
    pub macro_k: u8,
    /// Adaptive `50 ka -> Present` schedule bands.
    pub schedule: Vec<SubstepBand>,
    /// Reference timestep (yr) for rate normalization across adaptive bands.
    pub ref_dt_yr: f64,
    /// Upper cap for `log1p`-quantized `pop_q: u16` (`person/km^2`).
    pub pop_log_cap: f64,
    /// Ice thickness (m) above which a macro node is flagged glaciated and uninhabitable.
    pub ice_barrier_m: f64,
    /// Initial global cultural trait priors `[innovation, trade_openness, stewardship, expansionism]`.
    pub innovation: f64,
    pub trade_openness: f64,
    pub stewardship: f64,
    pub expansionism: f64,
    /// Regional trait adaptation/diffusion speed (`0..1`).
    pub drift_rate: f64,
    /// Global exogenous shock severity (`0` = purely endogenous dynamics).
    pub shock_strength: f64,
    /// Sea-level rise ruin memory bump when inhabited shelf land floods.
    pub inundation_ruin_bump: f64,
    /// Active hub threshold (`person/km^2`).
    pub hub_pop_threshold: f64,
    /// Ruin flag threshold (`[0..1]`).
    pub ruin_flag_threshold: f64,
    /// Initial seed population density at habitable refugia (`person/km^2`).
    pub seed_pop_density: f64,
    /// Intrinsic logistic population growth rate (`1/yr`).
    pub pop_growth_rate: f64,
    /// Ruin memory exponential decay rate (`1/yr`).
    pub ruin_decay_rate: f64,
    pub graph: GraphTopologyParams,
    pub polity: PolityParams,
}

impl Default for EvolutionParams {
    fn default() -> Self {
        Self {
            macro_k: 5,
            schedule: SubstepBand::default_schedule(),
            ref_dt_yr: 25.0,
            pop_log_cap: 1200.0,
            ice_barrier_m: 150.0,
            innovation: 0.52,
            trade_openness: 0.55,
            stewardship: 0.50,
            expansionism: 0.45,
            drift_rate: 0.35,
            shock_strength: 0.0,
            inundation_ruin_bump: 0.45,
            hub_pop_threshold: 40.0,
            ruin_flag_threshold: 0.30,
            seed_pop_density: 0.45,
            pop_growth_rate: 0.0022,
            ruin_decay_rate: 0.00028,
            graph: GraphTopologyParams::default(),
            polity: PolityParams::default(),
        }
    }
}

#[derive(Clone, Debug, Serialize, Deserialize)]
pub struct TransportParams {
    pub cost_scale: f64,
    pub lambda_dep: f64,
    pub physarum_alpha: f64,
    pub physarum_decay: f64,
    pub river_phi: f64,
    pub sea_phi: f64,
    pub foot_phi: f64,
    pub cart_phi: f64,
    pub paved_phi: f64,
    pub highway_phi: f64,
    pub rail_phi: f64,
}

impl Default for TransportParams {
    fn default() -> Self {
        Self {
            cost_scale: 10_000.0,
            lambda_dep: 2.2,
            physarum_alpha: 0.85,
            physarum_decay: 0.05,
            river_phi: 0.18,
            sea_phi: 0.04,
            foot_phi: 1.0,
            cart_phi: 0.80,
            paved_phi: 0.35,
            highway_phi: 0.15,
            rail_phi: 0.06,
        }
    }
}

#[derive(Clone, Debug, Serialize, Deserialize)]
pub struct EarthworksParams {
    pub carriageway_width_m: f64,
    pub batter_angle_deg: f64,
    pub switchback_min_radius_m: f64,
    pub switchback_max_grade: f64,
    pub bridge_clearance_m: f64,
    pub bridge_bank_setback_m: f64,
}

impl Default for EarthworksParams {
    fn default() -> Self {
        Self {
            carriageway_width_m: 8.5,
            batter_angle_deg: 34.0,
            switchback_min_radius_m: 24.0,
            switchback_max_grade: 0.08,
            bridge_clearance_m: 7.5,
            bridge_bank_setback_m: 4.0,
        }
    }
}

#[derive(Clone, Debug, Serialize, Deserialize)]
pub struct MorphologyParams {
    pub streamline_step_m: f64,
    pub block_min_area_m2: f64,
    pub obb_min_width_m: f64,
    pub obb_min_depth_m: f64,
    pub exclusion_margin_m: f64,
    pub min_building_gap_m: f64,
    pub plaza_radius_m: f64,
}

impl Default for MorphologyParams {
    fn default() -> Self {
        Self {
            streamline_step_m: 12.0,
            block_min_area_m2: 650.0,
            obb_min_width_m: 12.0,
            obb_min_depth_m: 14.0,
            exclusion_margin_m: 6.0,
            min_building_gap_m: 6.5,
            plaza_radius_m: 26.0,
        }
    }
}

#[derive(Clone, Debug, Serialize, Deserialize)]
pub struct GrammarParams {
    pub earth_compressive_mpa: f64,
    pub masonry_compressive_mpa: f64,
    pub brick_compressive_mpa: f64,
    pub concrete_compressive_mpa: f64,
    pub steel_yield_mpa: f64,
    pub ruin_decay_per_kyr: f64,
    pub snow_load_factor: f64,
    pub wind_load_factor: f64,
}

impl Default for GrammarParams {
    fn default() -> Self {
        Self {
            earth_compressive_mpa: 1.5,
            masonry_compressive_mpa: 14.0,
            brick_compressive_mpa: 18.0,
            concrete_compressive_mpa: 32.0,
            steel_yield_mpa: 250.0,
            ruin_decay_per_kyr: 0.22,
            snow_load_factor: 1.0,
            wind_load_factor: 1.0,
        }
    }
}

#[derive(Clone, Debug, Serialize, Deserialize)]
pub struct RealizationParams {
    pub lod0_radius_m: f64,
    pub lod1_radius_m: f64,
    pub lod2_radius_m: f64,
    pub tree_min_spacing_m: f64,
    pub farm_bank_radius_m: f64,
    pub mapdoc_grid_size: usize,
}

impl Default for RealizationParams {
    fn default() -> Self {
        Self {
            lod0_radius_m: 120.0,
            lod1_radius_m: 380.0,
            lod2_radius_m: 1200.0,
            tree_min_spacing_m: 9.0,
            farm_bank_radius_m: 140.0,
            mapdoc_grid_size: 64,
        }
    }
}

#[derive(Clone, Debug, Default, Serialize, Deserialize)]
pub struct LivingWorldConfig {
    pub seed_salt: u64,
    pub materials: MaterialsParams,
    pub biosphere: BiosphereParams,
    pub evolution: EvolutionParams,
    pub transport: TransportParams,
    pub earthworks: EarthworksParams,
    pub morphology: MorphologyParams,
    pub grammars: GrammarParams,
    pub realization: RealizationParams,
}

impl LivingWorldConfig {
    /// Deterministic 32-byte BLAKE3 hash of namespace + canonical JSON config.
    pub fn config_blake3(&self) -> [u8; 32] {
        let mut h = blake3::Hasher::new();
        h.update(LIVING_NAMESPACE);
        let bytes = serde_json::to_vec(self).expect("LivingWorldConfig must serialize");
        h.update(&bytes);
        *h.finalize().as_bytes()
    }

    pub fn config_blake3_hex(&self) -> String {
        blake3::Hash::from_bytes(self.config_blake3())
            .to_hex()
            .to_string()
    }

    pub fn parse_or_default(json: &str) -> Result<Self, String> {
        let trimmed = json.trim();
        if trimmed.is_empty() || trimmed == "{}" {
            return Ok(Self::default());
        }
        serde_json::from_str(trimmed).map_err(|e| format!("Invalid LivingWorldConfig: {e}"))
    }

    pub fn validate(&self) -> Result<(), String> {
        if !(5..=6).contains(&self.evolution.macro_k) {
            return Err("evolution.macro_k must be 5 or 6".into());
        }
        if self.evolution.schedule.is_empty() {
            return Err("evolution.schedule must be non-empty".into());
        }
        let mut prev_end = self.evolution.schedule[0].start_before_yr;
        for band in &self.evolution.schedule {
            if band.dt_yr <= 0.0 {
                return Err(format!("band '{}' dt_yr must be > 0", band.name));
            }
            if band.start_before_yr <= band.end_before_yr {
                return Err(format!(
                    "band '{}' start_before_yr must be > end_before_yr",
                    band.name
                ));
            }
            if (band.start_before_yr - prev_end).abs() > 1e-6 {
                return Err(format!("band '{}' is not contiguous", band.name));
            }
            if band.keyframe_stride == 0 {
                return Err(format!("band '{}' keyframe_stride must be >= 1", band.name));
            }
            prev_end = band.end_before_yr;
        }
        Ok(())
    }

    pub fn default_json() -> String {
        serde_json::to_string(&Self::default()).expect("default config serializes")
    }
}
