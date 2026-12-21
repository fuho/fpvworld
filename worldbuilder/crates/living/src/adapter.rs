//! Narrow read-only adapter traits decoupling `planet-living` from WorldBuilder V7.1 internals
//! (`LW-014`, `LW-024`, `LW-028`, Audit Findings `A1`–`A3`).

use planet_core::Physics;
use planet_math::V;
use planet_solvers::history::ClimatePoint;
use planet_solvers::tile::Sample;
use planet_solvers::water::Budget;
use planet_topology::{ico::Globe, Rotation, TileId};

/// Aggregated macro node at icosphere level `target_k` (`k=5 -> 10,242`, `k=6 -> 40,962`).
/// Solves Audit Finding `A1` by reducing V7.1's `k=8` (`655,362`) drainage mesh in one O(N) pass.
#[derive(Clone, Copy, Debug)]
pub struct MacroNodeInput {
    pub ico_id: u32,
    pub pos: V,
    pub area_m2: f64,
    pub z_m: f32,
    pub q_m3_s: f32,
    pub temp_c: f32,
    pub summer_c: f32,
    pub winter_c: f32,
    pub rain_mm_yr: f32,
    pub lgm_rain_mm_yr: f32,
    pub ice_m: f32,
    pub ice_cycle_m: [f32; 12],
    pub wind_ms: f32,
    pub ash: f32,
    pub arc: f32,
    pub shield: f32,
    pub stress_mag: f32,
    pub thickness_m: f32,
    pub fold_amp: f32,
    pub fold_offset_m: f32,
    pub province: u8,
    pub salt: bool,
    pub is_land: bool,
    pub basin_id: u32,
    pub coast_dist_km: f32,
}

/// Read-only view of a completed WorldBuilder V7.1 `Planet` for `R1`/`R2`/`R3`/`R4`.
pub trait MacroPlanetView {
    fn world_key(&self) -> String;
    fn seed(&self) -> u64;
    fn physics(&self) -> &Physics;
    fn globe(&self) -> &Globe;
    fn cube_rotation(&self) -> Rotation;
    /// V7.1's 1,001 dated 1 kyr samples over the last 1 Myr (`Planet.recent`).
    fn recent_climate(&self) -> &[ClimatePoint];
    /// V7.1's 12 solved glacial cycle budgets (`Planet.cycle[0..12]`, 0=Present, 11=LGM).
    fn glacial_cycle(&self) -> &[Budget];
    /// Present baseline sea level datum (`Planet.water.level_m`).
    fn present_sea_level_m(&self) -> f64;
    /// Glacial lowstand relative to present (`Planet.lowstand`, negative in metres).
    fn lowstand_m(&self) -> f64;
    /// Peak LGM temperature anomaly (°C, matching `global::climate`).
    fn glacial_cooling_c(&self) -> f64;
    /// Default target macro prefix level (`5` or `6`).
    fn macro_level(&self) -> u8;
    /// Effective level clamped to available `Globe.levels` (`preview` caps at `k=5`).
    fn effective_level(&self, target_k: u8) -> u8;
    /// One-pass O(N) upward reduction from finest `Planet` mesh onto `0..N_k` via `Globe.parents`.
    fn aggregate_macro_nodes(&self, target_k: u8) -> Vec<MacroNodeInput>;
    /// Triangle indices at `effective_level(target_k)`.
    fn macro_triangles(&self, target_k: u8) -> &[[u32; 3]];
    /// Sorted neighbor adjacency restricted to `0..N_k` built from `macro_triangles`.
    fn macro_adj(&self, target_k: u8) -> Vec<[u32; 6]>;
    /// Folded stratigraphic depth offset (m) & province (`0..=4`) at unit vector `p`.
    fn fold_at(&self, p: V) -> (f64, u8);
}

/// Read-only, zero-copy view of one packed WorldBuilder V7.1 tile (`Cache::tile()`).
/// Solves Audit Findings `A2` (`Packed` has no apron/`Climate`) and `A3` (`stage < 5` guard).
pub trait TileView {
    fn tile_id(&self) -> TileId;
    /// Stage index (`2=Continental`, `3=Regional`, `4=Mesoscale`, `5=Local`).
    fn stage(&self) -> u8;
    /// Interior side length (`128` preview/strip, `512` full). No apron stored in `Packed`.
    fn side(&self) -> usize;
    fn cell_spacing_m(&self) -> f64;
    /// Unpack sample at interior `(x, y)` directly from borrowed `Arc<Vec<u8>>` at stride 30 B.
    fn sample(&self, x: usize, y: usize) -> Sample;
    /// Safe insolation accessor: returns `Some(sun_01)` ONLY when `stage() == 5`.
    /// For `stage() < 5`, `Sample.v[SUN]` carries private `pack_reach` metadata (`tile.rs`).
    fn insolation_01(&self, x: usize, y: usize) -> Option<f32> {
        (self.stage() == 5).then(|| self.sample(x, y).v[planet_solvers::tile::SUN])
    }
    /// Safe biome-affinity accessor: returns `Some(weights)` ONLY when `stage() == 5`.
    /// For `stage() < 5`, `Sample.weights` carries private `reach_point` metadata.
    fn biome_weights(&self, x: usize, y: usize) -> Option<[u8; 4]> {
        (self.stage() == 5).then(|| self.sample(x, y).weights)
    }
    /// Reconstructed `(fold_offset_m, province, temp_c, rain_mm_yr, ice_m)` at interior `(x, y)`.
    fn climate_and_strata(&self, x: usize, y: usize) -> (f64, u8, f32, f32, f32);
}
