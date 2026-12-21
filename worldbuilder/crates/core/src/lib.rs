use libm::{log2, pow, round, sqrt};
use planet_math::seed;
use planet_topology::TileId;
use serde::{Deserialize, Serialize};
use std::collections::BTreeMap;

#[derive(Clone, Copy, Serialize)]
pub struct ParamDef {
    pub stage: u8,
    pub tier: u8,
    pub key: &'static str,
    pub label: &'static str,
    pub default: f64,
    pub min: f64,
    pub max: f64,
    pub step: f64,
    pub unit: &'static str,
}
macro_rules! params{($(($s:expr,$t:expr,$k:expr,$l:expr,$d:expr,$a:expr,$b:expr,$i:expr,$u:expr)),*)=>{pub const PARAMS:&[ParamDef]=&[$(ParamDef{stage:$s,tier:$t,key:$k,label:$l,default:$d,min:$a,max:$b,step:$i,unit:$u}),*];}}
params!(
    (
        0,
        1,
        "origins.metallicity",
        "Stellar metallicity",
        1.,
        0.1,
        3.,
        0.05,
        "×"
    ),
    (
        0,
        1,
        "origins.snow_line_au",
        "Snow line",
        2.7,
        0.2,
        12.,
        0.1,
        " AU"
    ),
    (
        0,
        1,
        "origins.volatiles",
        "Volatile delivery",
        1.,
        0.,
        3.,
        0.05,
        "×"
    ),
    (
        0,
        1,
        "origins.impactor",
        "Giant impactor mass",
        0.1,
        0.,
        0.5,
        0.01,
        "%"
    ),
    (0, 1, "origins.angle", "Impact angle", 45., 0., 90., 1., "°"),
    (
        0,
        1,
        "origins.energy",
        "Impact energy",
        1.,
        0.,
        5.,
        0.05,
        "×"
    ),
    (
        0,
        1,
        "origins.tides",
        "Moon tidal braking",
        1.,
        0.,
        4.,
        0.05,
        "×"
    ),
    (
        0,
        1,
        "origins.bombardment",
        "Late bombardment",
        1.,
        0.,
        5.,
        0.1,
        "×"
    ),
    (0, 1, "origins.al26", "Aluminium-26", 1., 0., 4., 0.05, "×"),
    (
        0,
        1,
        "origins.uthk",
        "Uranium, thorium and potassium",
        1.,
        0.,
        4.,
        0.05,
        "×"
    ),
    (
        0,
        1,
        "origins.disk_mass",
        "Disk mass",
        1.,
        0.2,
        4.,
        0.05,
        "×"
    ),
    (
        0,
        2,
        "origins.planet_index",
        "System planet",
        -1.,
        -1.,
        15.,
        1.,
        ""
    ),
    (
        0,
        1,
        "atmo.thermostat",
        "CO₂ weathering feedback",
        1.,
        0.,
        1.,
        0.05,
        "%"
    ),
    (
        0,
        0,
        "star.early_fraction",
        "Early luminosity",
        0.7,
        0.1,
        1.5,
        0.01,
        "%"
    ),
    (
        5,
        0,
        "detail.colonization",
        "Plant establishment",
        1.,
        0.,
        1.,
        0.01,
        "%"
    ),
    (
        5,
        1,
        "detail.flood_tolerance_m",
        "Flood tolerance",
        0.35,
        0.05,
        2.,
        0.05,
        " m"
    ),
    (
        1,
        1,
        "tectonics.hotspot_count",
        "Mantle plumes",
        22.,
        0.0,
        160.0,
        1.,
        ""
    ),
    (
        1,
        0,
        "geology.folding",
        "Strata folding",
        1.,
        0.0,
        6.0,
        0.01,
        "×"
    ),
    (
        1,
        0,
        "climate.evapotranspiration_recycle",
        "Rainfall recycling",
        0.45,
        0.0,
        1.0,
        0.01,
        "%"
    ),
    (
        2,
        0,
        "watershed.bias",
        "Upstream inflow",
        1.,
        0.0,
        6.0,
        0.01,
        "×"
    ),
    (
        2,
        0,
        "watershed.evaporation",
        "Basin evaporation",
        1.,
        0.0,
        8.0,
        0.01,
        "×"
    ),
    (
        2,
        0,
        "watershed.refinement",
        "Ridge relief",
        1.,
        0.0,
        4.0,
        0.01,
        "×"
    ),
    (3, 0, "regional.uplift", "Uplift", 1., 0.0, 8.0, 0.01, "×"),
    (
        3,
        0,
        "regional.wave_energy",
        "Wave energy",
        1.,
        0.0,
        6.0,
        0.01,
        "×"
    ),
    (
        3,
        1,
        "regional.lowstand",
        "Lowstand duration",
        0.6,
        0.0,
        1.0,
        0.01,
        "%"
    ),
    (
        4,
        0,
        "meso.hydraulics",
        "Hydraulic transport",
        1.,
        0.0,
        6.0,
        0.01,
        "×"
    ),
    (4, 0, "meso.wind", "Dune transport", 1., 0.0, 6.0, 0.01, "×"),
    (
        5,
        0,
        "detail.recharge",
        "Groundwater recharge",
        1.,
        0.0,
        8.0,
        0.01,
        "×"
    ),
    (
        0,
        2,
        "override.transition_km",
        "Mantle transition",
        660.,
        20.0,
        5000.0,
        10.,
        " km"
    ),
    (
        0,
        2,
        "override.wind_cells",
        "Wind cells",
        3.,
        1.0,
        36.0,
        1.,
        ""
    ),
    (
        0,
        2,
        "override.outer_core",
        "Outer core radius",
        0.54,
        0.01,
        0.99,
        0.01,
        "%"
    ),
    (
        0,
        2,
        "override.inner_core",
        "Inner core radius",
        0.19,
        0.0,
        0.99,
        0.01,
        "%"
    ),
    (
        0,
        2,
        "override.year_days",
        "Year",
        365.,
        1.0,
        20000.0,
        1.,
        " d"
    ),
    (
        0,
        2,
        "override.density",
        "Air density",
        1.23,
        0.01,
        30.0,
        0.01,
        " kg/m³"
    ),
    (
        0,
        2,
        "override.flux",
        "Stellar flux",
        1361.,
        1.0,
        16000.0,
        1.,
        " W/m²"
    ),
    (
        0,
        2,
        "override.luminosity",
        "Luminosity",
        1.,
        0.01,
        30.0,
        0.01,
        " L☉"
    ),
    (
        0,
        2,
        "override.star_radius",
        "Star radius",
        1.,
        0.1,
        6.0,
        0.01,
        " R☉"
    ),
    (
        0,
        0,
        "planet.age_gyr",
        "Planet age",
        4.54,
        0.0,
        30.0,
        0.01,
        " Gyr"
    ),
    (
        0,
        0,
        "planet.mass_earth",
        "Planet mass",
        1.,
        0.01,
        12.0,
        0.01,
        " M⊕"
    ),
    (
        0,
        0,
        "planet.ocean_frac",
        "Initial ocean coverage",
        0.68,
        0.0,
        1.0,
        0.01,
        "%"
    ),
    (
        0,
        0,
        "orbit.distance_au",
        "Orbital distance",
        1.,
        0.01,
        15.0,
        0.01,
        " AU"
    ),
    (
        0,
        0,
        "orbit.axial_tilt_deg",
        "Axial tilt",
        23.4,
        0.0,
        180.0,
        0.1,
        "°"
    ),
    (
        1,
        0,
        "tectonics.vigor",
        "Tectonic activity",
        1.,
        0.0,
        6.0,
        0.01,
        "×"
    ),
    (
        3,
        0,
        "regional.glacial_strength",
        "Glacial carving",
        1.,
        0.0,
        6.0,
        0.01,
        "×"
    ),
    (
        5,
        0,
        "detail.ecology_sim_years",
        "Ecology duration",
        100000.,
        0.0,
        3000000.0,
        1000.,
        " yr"
    ),
    (
        5,
        0,
        "detail.erosion_ecology_ratio",
        "Erosion balance",
        0.45,
        0.0,
        1.0,
        0.01,
        "%"
    ),
    (
        0,
        0,
        "planet.core_iron_fraction",
        "Iron fraction",
        0.32,
        0.0,
        0.98,
        0.01,
        "%"
    ),
    (
        0,
        0,
        "planet.mantle_heat_mult",
        "Mantle heat",
        1.,
        0.05,
        6.0,
        0.01,
        "×"
    ),
    (
        0,
        0,
        "star.mass_solar",
        "Star mass",
        1.,
        0.08,
        5.0,
        0.01,
        " M☉"
    ),
    (
        0,
        0,
        "orbit.rotation_period_hr",
        "Rotation",
        24.,
        1.0,
        720.0,
        1.,
        " h"
    ),
    (
        0,
        0,
        "orbit.eccentricity",
        "Eccentricity",
        0.017,
        0.0,
        0.95,
        0.001,
        ""
    ),
    (
        0,
        0,
        "atmo.surface_pressure_bar",
        "Pressure",
        1.,
        0.01,
        15.0,
        0.01,
        " bar"
    ),
    (
        0,
        0,
        "atmo.greenhouse_warming_c",
        "Greenhouse",
        33.,
        0.0,
        400.0,
        1.,
        " °C"
    ),
    (
        0,
        1,
        "atmo.base_albedo",
        "Albedo",
        0.30,
        0.0,
        0.99,
        0.01,
        "%"
    ),
    (
        1,
        0,
        "tectonics.plate_count",
        "Plates",
        19.,
        2.0,
        150.0,
        1.,
        ""
    ),
    (
        1,
        0,
        "tectonics.age_myr",
        "Solid history",
        4440.,
        0.0,
        20000.0,
        1.,
        " Myr"
    ),
    (
        1,
        0,
        "climate.glacial_intensity",
        "Orbital ice response",
        1.,
        0.0,
        6.0,
        0.01,
        "×"
    ),
    (
        3,
        0,
        "regional.erosion_k",
        "Incision",
        1.,
        0.0,
        8.0,
        0.01,
        "×"
    ),
    (
        4,
        0,
        "meso.strata_contrast",
        "Strata contrast",
        1.,
        0.0,
        8.0,
        0.01,
        "×"
    ),
    (
        4,
        0,
        "meso.talus_angle_deg",
        "Talus angle",
        33.,
        1.0,
        89.0,
        1.,
        "°"
    ),
    (
        4,
        1,
        "meso.catastrophe_freq",
        "Disturbances",
        0.1,
        0.0,
        1.0,
        0.01,
        "%"
    ),
    (
        5,
        0,
        "detail.fertility_wash_rate",
        "Fertility wash",
        0.35,
        0.0,
        1.0,
        0.01,
        "%"
    ),
    (
        5,
        0,
        "detail.root_armor_strength",
        "Root armor",
        3.,
        0.0,
        24.0,
        0.1,
        "×"
    ),
    (
        5,
        1,
        "detail.wildfire_freq",
        "Wildfire",
        0.04,
        0.0,
        1.0,
        0.01,
        "%"
    ),
    (
        0,
        2,
        "override.radius_km",
        "Radius",
        6371.,
        1000.0,
        40000.0,
        1.,
        " km"
    ),
    (
        0,
        2,
        "override.gravity_g",
        "Gravity",
        1.,
        0.01,
        12.0,
        0.01,
        " g"
    ),
    (
        0,
        2,
        "override.mean_temp_c",
        "Mean temperature",
        15.,
        -270.0,
        600.0,
        1.,
        " °C"
    ),
    (
        0,
        2,
        "override.star_temp_k",
        "Star temperature",
        5778.,
        500.0,
        35000.0,
        1.,
        " K"
    ),
    (
        3,
        2,
        "fluvial.stream_m",
        "Area exponent",
        0.45,
        0.1,
        2.0,
        0.01,
        ""
    ),
    (
        3,
        2,
        "fluvial.stream_n",
        "Slope exponent",
        1.,
        0.1,
        3.5,
        0.01,
        ""
    ),
    (
        4,
        2,
        "meso.river_noise_floor",
        "River roughness",
        0.18,
        0.0,
        0.5,
        0.01,
        "%"
    ),
    (
        5,
        2,
        "detail.epoch_count",
        "Epochs",
        25.,
        1.0,
        200.0,
        1.,
        ""
    ),
    (
        5,
        2,
        "detail.humus_decay_halflife_yr",
        "Humus half-life",
        6000.,
        10.0,
        180000.0,
        10.,
        " yr"
    ),
    (
        2,
        2,
        "topology.apron_radius_px",
        "Apron",
        64.,
        32.0,
        112.0,
        1.,
        " px"
    )
);
pub const IDS: [&str; 10] = [
    "astro.rocky.v1",
    "tectonics.rotating_columns.v4",
    "geology.folded.v1",
    "climate.three_layer_atmo.v1",
    "drainage.priority_flood.v1",
    "watershed.mfd.v1",
    "fluvial.braun_willett.v1",
    "meso.shallow_water_pipe.v1",
    "detail.coupled_ecology.v1",
    "origins.accretion.v1",
];
// A version is selectable only when a matching pass is registered.
pub const ALTERNATES: [&str; 10] = [
    "",
    "",
    "",
    "climate.three_layer_long.v1",
    "",
    "watershed.d8.v1",
    "",
    "meso.shallow_water_long.v1",
    "detail.coupled_ecology_daily_sun.v1",
    "",
];
pub const NAMES: [&str; 10] = [
    "stage0",
    "stage1_tectonics",
    "stage1_geology",
    "stage1_climate",
    "stage1_drainage",
    "stage2_watershed",
    "stage3_fluvial",
    "stage4_meso",
    "stage5_coupled",
    "stage_minus1",
];
#[derive(Clone, Serialize, Deserialize, Debug)]
pub struct Extract {
    pub center_lat: f64,
    pub center_lon: f64,
    pub width_m: f64,
    pub height_m: f64,
    pub heading_deg: f64,
    pub output_resolution_m: f64,
}
impl Default for Extract {
    fn default() -> Self {
        Self {
            center_lat: 24.,
            center_lon: 18.,
            width_m: 1000.,
            height_m: 1000.,
            heading_deg: 0.,
            output_resolution_m: 1.,
        }
    }
}
impl Extract {
    pub fn grid(&self) -> [usize; 2] {
        [self.width_m, self.height_m].map(|m| round(m / self.output_resolution_m) as usize)
    }
}
#[derive(Clone, Serialize, Deserialize, Debug)]
pub struct World {
    pub schema_version: u8,
    pub master_seed: String,
    #[serde(default, skip_serializing_if = "BTreeMap::is_empty")]
    pub overrides: BTreeMap<String, f64>,
    #[serde(default, skip_serializing_if = "BTreeMap::is_empty")]
    pub solvers: BTreeMap<String, String>,
    #[serde(default, skip_serializing_if = "BTreeMap::is_empty")]
    pub seed_override: BTreeMap<u8, String>,
    #[serde(default)]
    pub extract: Extract,
}
pub const DERIVED: [&str; 6] = [
    "planet.core_iron_fraction",
    "planet.ocean_frac",
    "orbit.axial_tilt_deg",
    "orbit.rotation_period_hr",
    "planet.mantle_heat_mult",
    "tectonics.plate_count",
];
#[derive(Clone, Copy, Debug, Serialize)]
pub struct Clock {
    pub age: f64,
    pub origin: f64,
    pub solid: f64,
}

impl World {
    // Earth-normalized mass balance and angular momentum proxies. No derived
    // value reads another, so even a nominal-valued pin stays independent.
    pub fn formation(&self) -> [f64; 6] {
        let g = |k: &str| {
            self.overrides
                .get(k)
                .copied()
                .unwrap_or_else(|| PARAMS.iter().find(|p| p.key == k).unwrap().default)
        };
        // Unresolved retention and breakup vary independently of the
        // spatial generator. Explicit recipe values always win in get().
        let retention = 0.94 + 0.12 * planet_math::rand(self.rng(0, &[]), 742);
        let plates = 14. + libm::floor(11. * planet_math::rand(self.rng(1, &[]), 9851));
        let energy = g("origins.energy") * g("origins.impactor") * 10.;
        let spin = sqrt(energy) * libm::sin(g("origins.angle").to_radians())
            / libm::sin(std::f64::consts::FRAC_PI_4);
        let vol = g("origins.volatiles")
            * sqrt(2.7 / g("origins.snow_line_au"))
            * (0.9 + 0.1 * g("origins.bombardment"));
        [
            (0.32 * sqrt(g("origins.metallicity")) + 0.027 * (energy - 1.)).clamp(0., 0.98),
            (0.68 * retention * vol / (1. + 0.08 * (energy - 1.))).clamp(0., 1.),
            (23.4 * spin).min(180.),
            (24. * (0.65 + 0.35 * g("origins.tides")) / (0.45 + 0.55 * spin)).clamp(1., 720.),
            (0.22 * g("origins.al26") + 0.72 * g("origins.uthk") + 0.06 * energy).clamp(0.05, 6.),
            plates,
        ]
    }

    pub fn parse(json: &str) -> Result<Self, String> {
        let mut w: Self = serde_json::from_str(json).map_err(|e| e.to_string())?;
        if w.master_seed.is_empty()
            || w.master_seed.len() > 128
            || !(1..=3).contains(&w.schema_version)
        {
            return Err("Invalid world seed or schema".into());
        }
        w.schema_version = 3;
        for (k, v) in &w.overrides {
            let p = PARAMS
                .iter()
                .find(|p| p.key == k)
                .ok_or(format!("Unknown parameter {k}"))?;
            // The slider is a convenient window. Typed durations can extend it.
            // Keep tick counters and keyframe scheduling safe on wasm32.
            let limit = if k == "tectonics.age_myr" {
                1_000_000.
            } else {
                p.max
            };
            if *v < p.min || *v > limit {
                return Err(format!("Out of bounds: {k}"));
            }
        }
        // Old descriptors sometimes pin the former default by its ID.
        if w.solvers.get(NAMES[1]).is_some_and(|s| {
            matches!(
                s.as_str(),
                "tectonics.euler_kinematic.v2" | "tectonics.rotating_columns.v3"
            )
        }) {
            w.solvers.remove(NAMES[1]);
        }
        for (k, v) in &w.solvers {
            if !NAMES
                .iter()
                .enumerate()
                .any(|(i, &n)| n == k && !v.is_empty() && (IDS[i] == v || ALTERNATES[i] == v))
            {
                return Err(format!("Unsupported solver {v}"));
            }
        }
        w.solvers.retain(|k, v| {
            NAMES
                .iter()
                .enumerate()
                .any(|(i, &n)| n == k && v != IDS[i])
        });
        if w.seed_override
            .iter()
            .any(|(&k, v)| !(1..=5).contains(&k) || v.is_empty() || v.len() > 128)
        {
            return Err("Invalid stage seed".into());
        }
        w.overrides.retain(|k, v| {
            DERIVED.contains(&k.as_str())
                || k.starts_with("override.")
                || PARAMS.iter().any(|p| p.key == k && p.default != *v)
        });
        let e = &w.extract;
        let [a, b] = e.grid();
        if e.center_lat.abs() > 90.
            || e.center_lon.abs() > 180.
            || !(0.25..=5000.).contains(&e.output_resolution_m)
            || a == 0
            || b == 0
            || a.saturating_mul(b) > 32000000
            || a.max(b) > 65536
            || e.width_m.max(e.height_m) > 2000000.
        {
            return Err(
                "Use a valid position and at most 32 million pixels (65,536 per side)".into(),
            );
        }
        Ok(w)
    }
    pub fn solver(&self, index: usize) -> &str {
        self.solvers
            .get(NAMES[index])
            .map(String::as_str)
            .unwrap_or(IDS[index])
    }
    /// Legacy explicit solid durations select an experimental endpoint.
    /// One clock drives the stellar forcing, cooling, motion and local replay.
    pub fn clock(&self) -> Clock {
        let age = self
            .overrides
            .get("planet.age_gyr")
            .copied()
            .unwrap_or(4.54)
            * 1000.;
        let origin = age.min(100.);
        let solid = self
            .overrides
            .get("tectonics.age_myr")
            .copied()
            .unwrap_or(age - origin);
        Clock {
            origin,
            solid,
            age: origin + solid,
        }
    }
    pub fn get(&self, k: &str) -> f64 {
        if k == "tectonics.age_myr" {
            return self.clock().solid;
        }
        if k == "planet.age_gyr" {
            return self.clock().age / 1000.;
        }
        if let Some(i) = DERIVED.iter().position(|&key| k == key) {
            return self
                .overrides
                .get(k)
                .copied()
                .unwrap_or_else(|| self.formation()[i]);
        }
        self.overrides
            .get(k)
            .copied()
            .unwrap_or_else(|| PARAMS.iter().find(|p| p.key == k).unwrap().default)
    }
    pub fn obliquity(&self) -> f64 {
        let angle = self.get("orbit.axial_tilt_deg");
        angle.min(180. - angle).to_radians()
    }
    pub fn rng(&self, s: u8, key: &[u32]) -> u64 {
        seed(
            self.seed_override.get(&s).unwrap_or(&self.master_seed),
            &s.to_string(),
            key,
        )
    }
    pub fn key(&self, stage: u8, preview: bool, tile: Option<TileId>) -> String {
        let mut h = blake3::Hasher::new();
        h.update(b"worldbuilder-8.0.0")
            .update(&[preview as u8])
            .update(self.master_seed.as_bytes());
        for s in 0..=stage {
            h.update(&self.rng(s, &[]).to_le_bytes());
            for i in 0..IDS.len() {
                if stage_of(i) == s {
                    h.update(self.solver(i).as_bytes());
                }
            }
            for p in PARAMS.iter().filter(|p| p.stage == s) {
                if let Some(v) = self.overrides.get(p.key) {
                    h.update(p.key.as_bytes()).update(&v.to_le_bytes());
                }
            }
        }
        if let Some(t) = tile {
            for c in t.key() {
                h.update(&c.to_le_bytes());
            }
        }
        h.finalize().to_hex().to_string()
    }
}
pub fn stage_of(i: usize) -> u8 {
    [0, 1, 1, 1, 1, 2, 3, 4, 5, 0][i]
}
pub trait StageSolver<T>: Send + Sync {
    fn index(&self) -> usize;
    fn id(&self) -> &'static str {
        IDS[self.index()]
    }
    fn schema(&self) -> Vec<ParamDef> {
        PARAMS
            .iter()
            .copied()
            .filter(|p| p.stage == stage_of(self.index()))
            .collect()
    }
    fn reads(&self) -> &'static [&'static str];
    fn writes(&self) -> &'static [&'static str];
    fn run(&self, w: &World, t: &mut T);
}
#[derive(Clone, Debug, Serialize)]
pub struct Physics {
    pub radius_km: f64,
    pub gravity_g: f64,
    pub transition_km: f64,
    pub outer_core: f64,
    pub inner_core: f64,
    pub star_temp_k: f64,
    pub luminosity: f64,
    pub star_radius: f64,
    pub flux: f64,
    pub peri_flux: f64,
    pub apo_flux: f64,
    pub main_sequence_gyr: f64,
    pub equilibrium_c: f64,
    pub thermal_gradient: f64,
    pub season_factor: f64,
    pub mantle_activity: f64,
    pub mean_temp_c: f64,
    pub year_days: f64,
    pub wind_cells: f64,
    pub density: f64,
    pub levels: [u8; 4],
    pub spacing: [f64; 4],
}
impl Physics {
    /// Canonical address dependency. The k=8 → L2 jump alone would be 5.7×,
    /// so the first solve always starts at L1. Interactive 128² tiles
    /// already have the density of the micro tier and read L10 directly.
    pub fn parent(&self, stage: u8, level: u8, interactive: bool) -> Option<(u8, u8)> {
        if stage == 5 && interactive {
            return Some((4, self.levels[2]));
        }
        if level <= 1 {
            return None;
        }
        let parent = level.saturating_sub(2).max(1);
        let pass = if parent <= self.levels[0] {
            2
        } else if parent <= self.levels[1] {
            3
        } else {
            4
        };
        Some((pass, parent))
    }

    /// Linear scenario anchored at today's flux. Beyond the formation date
    /// retain the earliest forcing instead of extrapolating negative energy.
    pub fn epoch(&self, w: &World, lookback_myr: f64) -> [f64; 2] {
        let age = w.get("planet.age_gyr") * 1000.;
        let fraction = if age > 0. && !w.overrides.contains_key("override.flux") {
            (lookback_myr / age).clamp(0., 1.)
        } else {
            0.
        };
        let ratio = 1. + fraction * (w.get("star.early_fraction") - 1.);
        let warming = if w.overrides.contains_key("override.mean_temp_c") {
            0.
        } else {
            (self.equilibrium_c + 273.15) * (pow(ratio, 0.25) - 1.)
        };
        // Equilibrium of a log-CO2 source and temperature-sensitive
        // silicate sink. Finite carbon supply limits greenhouse gain.
        let feedback = (-warming * 0.79).clamp(-12., 24.) * w.get("atmo.thermostat");
        [self.flux * ratio, self.mean_temp_c + warming + feedback]
    }
    pub fn new(w: &World) -> Self {
        let g = |k| w.get(k);
        let dec = |k: &str, v: f64| w.overrides.get(k).copied().unwrap_or(v);
        let (m, c, s, d) = (
            g("planet.mass_earth"),
            g("planet.core_iron_fraction"),
            g("star.mass_solar"),
            g("orbit.distance_au"),
        );
        let radius_km = dec(
            "override.radius_km",
            6371. * (1.07 - 0.21 * c) * pow(m, 0.27),
        );
        let r = radius_km / 6371.;
        let gravity_g = dec("override.gravity_g", m / (r * r));
        let outer_core = dec(
            "override.outer_core",
            pow(c * 5514. * m / (r * r * r * 11500.), 1. / 3.).min(0.94),
        );
        let inner_core = dec(
            "override.inner_core",
            outer_core
                * (0.34 * sqrt(g("planet.age_gyr") / 4.54) / sqrt(g("planet.mantle_heat_mult"))
                    * pow(m, -0.1))
                .min(0.95),
        )
        .min(outer_core);
        let luminosity = dec(
            "override.luminosity",
            if s < 0.43 {
                pow(0.43, 1.2) * pow(s, 2.3)
            } else {
                pow(s, 3.5)
            },
        );
        let star_radius = dec("override.star_radius", pow(s, 0.8));
        let star_temp_k = dec(
            "override.star_temp_k",
            5778. * pow(luminosity / (star_radius * star_radius), 0.25),
        );
        // Time average of 1/r² for a Kepler ellipse. A flux override fixes
        // the annual mean while retaining the orbit's relative extremes.
        let e = g("orbit.eccentricity");
        let shape = sqrt(1. - e * e);
        let flux = dec("override.flux", 1361. * luminosity / (d * d * shape));
        let peri_flux = flux * shape / (1. - e).powi(2);
        let apo_flux = flux * shape / (1. + e).powi(2);
        let main_sequence_gyr = 10. * s / luminosity;
        let tilt = libm::sin(w.obliquity());
        // Leading even latitude harmonic. Match the old Earth gradient
        // and reverse the annual contrast near 54.7 degrees.
        let season_factor = tilt / libm::sin(23.4_f64.to_radians());
        let thermal_gradient =
            51. * (1. - 1.5 * tilt * tilt) / (1. - 1.5 * libm::sin(23.4_f64.to_radians()).powi(2));
        let mantle_activity =
            g("planet.mantle_heat_mult") * sqrt(5.54 / (1. + g("planet.age_gyr"))).clamp(0.45, 2.);
        let equilibrium_c = pow(
            flux * (1. - g("atmo.base_albedo")) / (4. * 5.670374419e-8),
            0.25,
        ) - 273.15;
        let mean_temp_c = dec(
            "override.mean_temp_c",
            equilibrium_c + g("atmo.greenhouse_warming_c"),
        );
        let year_days = dec("override.year_days", 365.25 * sqrt(d * d * d / s));
        let wind_cells = dec(
            "override.wind_cells",
            round(3. * sqrt(r * 24. / g("orbit.rotation_period_hr"))).max(1.),
        );
        let density = dec(
            "override.density",
            1e5 * g("atmo.surface_pressure_bar") / (287.05 * (mean_temp_c + 273.15)),
        );
        let base = radius_km * 1000. * std::f64::consts::FRAC_PI_2 / 512.;
        let local = round(log2(base)) as u8;
        let levels = [local - 10, local - 6, local - 4, local];
        let spacing = levels.map(|l| base / (1u32 << l) as f64);
        Self {
            radius_km,
            gravity_g,
            transition_km: dec("override.transition_km", 660. / gravity_g),
            outer_core,
            inner_core,
            star_temp_k,
            luminosity,
            star_radius,
            flux,
            peri_flux,
            apo_flux,
            main_sequence_gyr,
            equilibrium_c,
            thermal_gradient,
            season_factor,
            mantle_activity,
            mean_temp_c,
            year_days,
            wind_cells,
            density,
            levels,
            spacing,
        }
    }
}
pub fn rows<T: Send>(out: &mut [T], n: usize, f: impl Fn(usize, &mut [T]) + Send + Sync) {
    #[cfg(feature = "parallel")]
    {
        use rayon::prelude::*;
        out.par_chunks_mut(n).enumerate().for_each(|(i, r)| f(i, r));
    }
    #[cfg(not(feature = "parallel"))]
    for (i, r) in out.chunks_mut(n).enumerate() {
        f(i, r)
    }
}
pub fn rows2<A: Send, B: Send>(
    a: &mut [A],
    b: &mut [B],
    n: usize,
    f: impl Fn(usize, &mut [A], &mut [B]) + Send + Sync,
) {
    #[cfg(feature = "parallel")]
    {
        use rayon::prelude::*;
        a.par_chunks_mut(n)
            .zip(b.par_chunks_mut(n))
            .enumerate()
            .for_each(|(i, (ra, rb))| f(i, ra, rb));
    }
    #[cfg(not(feature = "parallel"))]
    for (i, (ra, rb)) in a.chunks_mut(n).zip(b.chunks_mut(n)).enumerate() {
        f(i, ra, rb)
    }
}
pub fn rows3<A: Send, B: Send, C: Send>(
    a: &mut [A],
    b: &mut [B],
    c: &mut [C],
    n: usize,
    f: impl Fn(usize, &mut [A], &mut [B], &mut [C]) + Send + Sync,
) {
    #[cfg(feature = "parallel")]
    {
        use rayon::prelude::*;
        a.par_chunks_mut(n)
            .zip(b.par_chunks_mut(n))
            .zip(c.par_chunks_mut(n))
            .enumerate()
            .for_each(|(i, ((ra, rb), rc))| f(i, ra, rb, rc));
    }
    #[cfg(not(feature = "parallel"))]
    for (i, ((ra, rb), rc)) in a
        .chunks_mut(n)
        .zip(b.chunks_mut(n))
        .zip(c.chunks_mut(n))
        .enumerate()
    {
        f(i, ra, rb, rc)
    }
}
#[test]
fn migrate_label_only_tectonics() {
    for id in [
        "tectonics.euler_kinematic.v2",
        "tectonics.rotating_columns.v3",
    ] {
        let w=World::parse(&format!(r#"{{"schema_version":3,"master_seed":"atlas","solvers":{{"stage1_tectonics":"{id}"}}}}"#)).unwrap();
        assert_eq!(w.solver(1), "tectonics.rotating_columns.v4");
    }
}

#[test]
fn earth() {
    let mut w = World::parse(r#"{"schema_version":1,"master_seed":"Earth"}"#).unwrap();
    let p = Physics::new(&w);
    assert!(
        (p.gravity_g - 1.).abs() < 0.01
            && (p.mean_temp_c - 15.).abs() < 1.
            && p.wind_cells == 3.
            && (p.radius_km - 6371.).abs() < 20.
    );
    let old = w.clone();
    w.overrides.insert("detail.epoch_count".into(), 10.);
    for i in 0..5 {
        assert_eq!(w.key(i, false, None), old.key(i, false, None))
    }
    assert_ne!(w.key(5, false, None), old.key(5, false, None));
    let j = serde_json::to_string(&w).unwrap();
    assert_eq!(
        j,
        serde_json::to_string(&World::parse(&j).unwrap()).unwrap()
    );
    for m in [0.11, 1., 3., 5.] {
        w.overrides.insert("planet.mass_earth".into(), m);
        assert!((0.7..=1.4143).contains(&Physics::new(&w).spacing[3]))
    }
}

#[test]
fn parameter_defaults_and_endpoints_are_reachable() {
    for p in PARAMS {
        assert!(
            p.step > 0. && p.min <= p.default && p.default <= p.max,
            "{}",
            p.key
        );
        for value in [p.default, p.max] {
            let ticks = (value - p.min) / p.step;
            assert!((ticks - ticks.round()).abs() < 1e-6, "{}", p.key);
        }
    }
}

#[test]
fn orbit_energy_and_seasons() {
    let mut w = World::parse(r#"{"schema_version":2,"master_seed":"orbit"}"#).unwrap();
    w.overrides.insert("orbit.eccentricity".into(), 0.6);
    let p = Physics::new(&w);
    assert!((p.flux / 1361. - 1.25).abs() < 1e-10);
    assert!((p.peri_flux / p.apo_flux - 16.).abs() < 1e-10);
    assert!((p.main_sequence_gyr - 10.).abs() < 1e-10);
    w.overrides.insert("override.flux".into(), 800.);
    w.overrides.insert("orbit.axial_tilt_deg".into(), 156.6);
    let b = Physics::new(&w);
    assert_eq!(b.flux, 800.);
    assert!((b.thermal_gradient - p.thermal_gradient).abs() < 1e-9);
    w.overrides.insert("orbit.axial_tilt_deg".into(), 90.);
    assert!(Physics::new(&w).thermal_gradient < 0.);
    w.overrides.insert("planet.age_gyr".into(), 1.);
    assert!(Physics::new(&w).mantle_activity > p.mantle_activity);
}

#[test]
fn formation_pins_and_weathering() {
    for version in 1..=3 {
        let mut w=World::parse(&format!(r#"{{"schema_version":{version},"master_seed":"atlas","overrides":{{"origins.energy":2.0}}}}"#)).unwrap();
        assert_eq!(w.schema_version, 3);
        let original = w.formation();
        for (i, key) in DERIVED.iter().enumerate() {
            let v = PARAMS.iter().find(|p| p.key == *key).unwrap().default;
            w.overrides.insert(key.to_string(), v);
            let parsed = World::parse(&serde_json::to_string(&w).unwrap()).unwrap();
            let mut expected = original;
            expected[i] = v;
            assert_eq!(DERIVED.map(|k| parsed.get(k)), expected);
            w.overrides.remove(*key);
        }
        let c = Physics::new(&w);
        assert!(c.epoch(&w, 4540.)[1] > 0.);
        w.overrides.insert("atmo.thermostat".into(), 0.);
        assert!(c.epoch(&w, 4540.)[1] < 0.);
        w.overrides.insert("override.mean_temp_c".into(), 7.);
        assert_eq!(Physics::new(&w).epoch(&w, 4540.)[1], 7.);
    }
}

#[test]
fn canonical_ladder() {
    let mut w = World::parse(r#"{"schema_version":3,"master_seed":"tiers"}"#).unwrap();
    for mass in 11..=500 {
        w.overrides
            .insert("planet.mass_earth".into(), mass as f64 / 100.);
        let p = Physics::new(&w);
        let (mut stage, mut level) = (5, p.levels[3]);
        let mut dx = p.spacing[3];
        while let Some((s, l)) = p.parent(stage, level, false) {
            let next = dx * (1 << (level - l)) as f64;
            assert!(next / dx <= 4.5);
            (stage, level, dx) = (s, l, next);
        }
        let globe = p.radius_km * 1000. * libm::sqrt(4. * std::f64::consts::PI / 655362.);
        assert!(globe / dx <= 4.5);
        assert_eq!(level, 1)
    }
}

#[test]
fn continuous_history_covers_age_and_legacy_endpoints() {
    let mut w = World::parse(r#"{"schema_version":2,"master_seed":"clock"}"#).unwrap();
    for age in [0., 0.02, 0.1, 0.15, 4.54, 10., 30.] {
        w.overrides.insert("planet.age_gyr".into(), age);
        let c = w.clock();
        assert_eq!(c.age, age * 1000.);
        assert_eq!(c.origin + c.solid, c.age);
        assert!(c.origin <= 100. && c.solid >= 0.);
        assert_eq!(w.get("tectonics.age_myr"), c.solid);
    }
    w.overrides.insert("tectonics.age_myr".into(), 1200.);
    assert_eq!(w.clock().age, 1300.);
    assert_eq!(w.get("planet.age_gyr"), 1.3);
}

#[test]
fn seeded_formation_respects_nominal_pins() {
    let mut w=World::parse(r#"{"schema_version":3,"master_seed":"atlas","solvers":{"stage1_tectonics":"tectonics.rotating_columns.v3"}}"#).unwrap();
    let water = w.get("planet.ocean_frac");
    let mut counts = std::collections::BTreeSet::new();
    for i in 0..16 {
        w.master_seed = i.to_string();
        counts.insert(w.get("tectonics.plate_count") as usize);
    }
    assert!(counts.len() > 3);
    assert_ne!(water, w.get("planet.ocean_frac"));
    w.overrides.insert("planet.ocean_frac".into(), 0.68);
    w.overrides.insert("tectonics.plate_count".into(), 19.);
    assert_eq!(w.get("planet.ocean_frac"), 0.68);
    assert_eq!(w.get("tectonics.plate_count"), 19.);
    assert_eq!(w.solver(1), "tectonics.rotating_columns.v4");
}
