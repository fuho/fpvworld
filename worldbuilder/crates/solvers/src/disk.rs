//! Deterministic protoplanetary disk and 2.5D symplectic N-body accretion solver.
//! Evolves continuously from -100 Myr (tiny irregular rubble-pile seeds inside a
//! dense gas/dust disk) through giant impacts, lumpy protoplanet hydrostatic
//! relaxation, circumplanetary dust planes, planetary ring formation, and gap
//! carving to a cleared system at 0 Myr. Uses `libm` and `planet_math` exclusively
//! so native, single-threaded WASM, and threaded WASM match bit-for-bit.
use libm::{acos, atan2, cos, exp, log, pow, round, sin, sqrt};
use planet_core::{World, PARAMS};
use planet_math::{rand, seed};
use serde::Serialize;

pub const RINGS: usize = 64;
pub const N_EMBRYOS: usize = 56;
pub const N_SWARM: usize = 1200;
pub const BODY_STRIDE: usize = 12;
pub const TOTAL_STEPS: usize = 400;
pub const FRAME_STRIDE: usize = 4;
pub const FRAME_COUNT: usize = 101; // step 0, 4, 8, ..., 400
pub const START_MYR: f64 = -100.0;
pub const END_MYR: f64 = 0.0;
pub const R_MIN_AU: f64 = 0.08;
pub const R_MAX_AU: f64 = 22.0;

const TAU: f64 = std::f64::consts::TAU;
const PI: f64 = std::f64::consts::PI;
pub const ORB_GM_SCALE: f64 = 64.0;
pub const SIM_DT_SCALE: f64 = 0.90;
const EARTH_MASS_IN_SOLAR: f64 = 3.003e-6;
const TAU_GAS_MYR: f64 = 16.5;
const TAU_SNOW_MYR: f64 = 22.0;

#[derive(Clone, Copy, Debug, PartialEq, Eq, Serialize)]
#[serde(rename_all = "snake_case")]
pub enum PlanetKind {
    Rocky,
    SuperEarth,
    OceanWorld,
    IceGiant,
    GasGiant,
}

impl PlanetKind {
    pub fn code(self) -> u8 {
        match self {
            PlanetKind::Rocky => 0,
            PlanetKind::SuperEarth => 1,
            PlanetKind::OceanWorld => 2,
            PlanetKind::IceGiant => 3,
            PlanetKind::GasGiant => 4,
        }
    }
    pub fn is_selectable(self) -> bool {
        matches!(
            self,
            PlanetKind::Rocky | PlanetKind::SuperEarth | PlanetKind::OceanWorld
        )
    }
}

#[derive(Clone, Debug, PartialEq, Serialize)]
pub struct DiskImpact {
    pub at_myr: f64,
    pub mass_ratio: f64,
    pub angle_deg: f64,
    pub energy_rel: f64,
    pub water_delivered: f64,
}

#[derive(Clone, Debug, Serialize)]
pub struct DiskPlanet {
    pub index: usize,
    pub id: u32,
    pub label: String,
    pub kind: PlanetKind,
    pub selectable: bool,
    pub semi_major_au: f64,
    pub eccentricity: f64,
    pub inclination_deg: f64,
    pub phase_rad: f64,
    pub x0: f64,
    pub y0: f64,
    pub z0: f64,
    pub vx0: f64,
    pub vy0: f64,
    pub vz0: f64,
    pub temp_k: f64,
    pub mass_earth: f64,
    pub radius_km: f64,
    pub radius_vis: f32,
    pub core_iron_fraction: f64,
    pub water_mass_frac: f64,
    pub ocean_frac: f64,
    pub axial_tilt_deg: f64,
    pub rotation_period_hr: f64,
    pub mantle_heat_mult: f64,
    pub eq_temp_c: f64,
    pub flux_wm2: f64,
    pub year_days: f64,
    pub lumpiness: f64,
    pub ring_inner_r: f64,
    pub ring_outer_r: f64,
    pub ring_opacity: f64,
    pub ring_kind: u8, // 0 none, 1 silicate debris, 2 circumplanetary dust, 3 icy rings
    pub habitable_score: f64,
    pub in_habitable_zone: bool,
    pub mergers: u32,
    pub giant_impact: Option<DiskImpact>,
    pub bombardment_tail: f64,
    pub impacts: Vec<DiskImpact>,
    pub orbits_completed: f64,
}

#[derive(Clone, Debug, Serialize)]
pub struct MergerFlash {
    pub at_myr: f64,
    pub x_au: f64,
    pub y_au: f64,
    pub z_au: f64,
    pub vx: f64,
    pub vy: f64,
    pub vz: f64,
    pub energy: f64,
}

#[derive(Clone, Debug)]
pub struct DiskFrame {
    pub time_myr: f64,
    pub snow_line_au: f64,
    pub gas_sigma: [f32; RINGS],
    pub dust_sigma: [f32; RINGS],
    /// `[x, y, z, radius_vis, mass_earth, temp_k, water_frac, kind_and_id, lumpiness, ring_inner, ring_outer, ring_opacity_signed]`
    /// Positive `ring_opacity_signed` = dusty/icy circumplanetary ring;
    /// negative = hot glowing silicate impact debris disk.
    pub bodies: Vec<[f32; BODY_STRIDE]>,
    /// `[x, y, z, ice_frac]` (`ice_frac < 0` marks accreted/dead planetesimal)
    pub swarm: Vec<[f32; 4]>,
}

#[derive(Clone, Debug, Serialize)]
pub struct DiskSystem {
    pub seed: String,
    pub cache_key: String,
    pub star_mass_solar: f64,
    pub star_temp_k: f64,
    pub star_luminosity: f64,
    pub star_radius_solar: f64,
    pub star_spectral_class: String,
    pub star_lifetime_gyr: f64,
    pub metallicity: f64,
    pub disk_mass: f64,
    pub start_myr: f64,
    pub end_myr: f64,
    pub hz_inner_au: f64,
    pub hz_outer_au: f64,
    pub r_min_au: f64,
    pub r_max_au: f64,
    pub initial_snow_line_au: f64,
    pub final_snow_line_au: f64,
    pub orb_gm_scale: f64,
    pub sim_dt_scale: f64,
    pub ring_radii_au: Vec<f32>,
    pub planets: Vec<DiskPlanet>,
    pub default_planet: usize,
    pub flashes: Vec<MergerFlash>,
    pub frame_count: usize,
    #[serde(skip_serializing)]
    pub frames: Vec<DiskFrame>,
}

#[derive(Clone)]
struct Body {
    id: u32,
    alive: bool,
    x: f64,
    y: f64,
    z: f64,
    vx: f64,
    vy: f64,
    vz: f64,
    mass: f64,      // Earth masses (solid core + rock/ice)
    gas_mass: f64,  // Earth masses (accreted H/He envelope)
    iron_mass: f64, // Earth masses
    water_mass: f64,
    spin: [f64; 3], // Relative 3D spin angular momentum vector
    temp_k: f64,
    lumpiness: f64,
    ring_inner: f64,
    ring_outer: f64,
    ring_opacity: f64,
    ring_temp_k: f64,
    ring_kind: u8, // 0 none, 1 silicate debris, 2 circumplanetary dust, 3 icy rings
    mergers: u32,
    giant_impact: Option<DiskImpact>,
    impacts: Vec<DiskImpact>,
    swarm_hits: u32,
    born_myr: f64,
    cum_angle: f64,
}

impl Body {
    fn total_mass(&self) -> f64 {
        self.mass + self.gas_mass
    }
    fn iron_frac(&self) -> f64 {
        if self.mass > 0. {
            (self.iron_mass / self.mass).clamp(0.05, 0.85)
        } else {
            0.32
        }
    }
    fn water_frac(&self) -> f64 {
        if self.mass > 0. {
            (self.water_mass / self.mass).clamp(0., 0.5)
        } else {
            0.
        }
    }
    fn kind(&self) -> PlanetKind {
        let total = self.total_mass();
        if self.gas_mass > 0.40 * total && total >= 16. {
            PlanetKind::GasGiant
        } else if self.gas_mass > 0.12 * total || (total >= 7.5 && self.water_frac() > 0.06) {
            PlanetKind::IceGiant
        } else if water_to_ocean(self.water_frac()) >= 0.94 {
            PlanetKind::OceanWorld
        } else if total >= 2.0 {
            PlanetKind::SuperEarth
        } else {
            PlanetKind::Rocky
        }
    }
    fn radius_km(&self) -> f64 {
        let total = self.total_mass().max(0.001);
        match self.kind() {
            PlanetKind::GasGiant => 69911. * pow((total / 317.8).max(0.05), 0.12).clamp(0.55, 1.45),
            PlanetKind::IceGiant => 25362. * pow((total / 17.1).max(0.2), 0.28).clamp(0.65, 1.45),
            _ => 6371. * (1.07 - 0.21 * self.iron_frac()) * pow(total, 0.27),
        }
    }
    fn radius_vis(&self) -> f32 {
        let m = self.total_mass().max(0.001);
        if m < 0.03 {
            // Tiny irregular rubble-pile seeds stay genuinely small on early frames.
            return (0.022 + 0.05 * pow(m / 0.03, 0.45)) as f32;
        }
        let r = match self.kind() {
            PlanetKind::GasGiant => 0.30 + 0.085 * log(m / 16. + 1.),
            PlanetKind::IceGiant => 0.21 + 0.06 * log(m / 6. + 1.),
            _ => 0.075 + 0.072 * pow(m, 0.29),
        };
        r.clamp(0.04, 0.56) as f32
    }
    fn orbit(&self, mu: f64) -> (f64, f64, f64, f64) {
        let r2 = self.x * self.x + self.y * self.y + self.z * self.z;
        let r = sqrt(r2).max(1e-6);
        let v2 = self.vx * self.vx + self.vy * self.vy + self.vz * self.vz;
        let inv_a = 2. / r - v2 / mu;
        let a = if inv_a > 1e-4 {
            (1. / inv_a).clamp(R_MIN_AU, R_MAX_AU * 1.4)
        } else {
            r.clamp(R_MIN_AU, R_MAX_AU * 1.4)
        };
        let hx = self.y * self.vz - self.z * self.vy;
        let hy = self.z * self.vx - self.x * self.vz;
        let hz = self.x * self.vy - self.y * self.vx;
        let h2 = hx * hx + hy * hy + hz * hz;
        let h = sqrt(h2).max(1e-12);
        let e2 = (1. - h2 / (mu * a)).max(0.);
        let e = sqrt(e2).clamp(0., 0.85);
        let inc = acos((hz / h).clamp(-1., 1.)).to_degrees();
        let phase = atan2(self.y, self.x);
        (a, e, inc, phase)
    }
    fn signed_ring_opacity(&self) -> f32 {
        if self.ring_opacity <= 0.005 || self.ring_kind == 0 {
            0.0
        } else if self.ring_kind == 1 {
            -(self.ring_opacity.clamp(0., 1.) as f32)
        } else {
            self.ring_opacity.clamp(0., 1.) as f32
        }
    }
}

#[derive(Clone, Copy)]
struct SwarmBody {
    alive: bool,
    x: f64,
    y: f64,
    z: f64,
    vx: f64,
    vy: f64,
    vz: f64,
    mass: f64,
    ice_frac: f64,
}

pub fn disk_cache_key(w: &World) -> String {
    let mut h = planet_math::seed(&w.master_seed, "worldbuilder-disk-v2", &[]);
    for (idx, key) in [
        "star.mass_solar",
        "origins.metallicity",
        "origins.disk_mass",
        "origins.snow_line_au",
        "origins.volatiles",
        "origins.al26",
        "origins.uthk",
        "origins.tides",
    ]
    .iter()
    .enumerate()
    {
        h = planet_math::mix(h ^ w.get(key).to_bits() ^ (idx as u64).wrapping_mul(0x9e37_79b9));
    }
    let h2 = planet_math::mix(h ^ 0x517c_c1b7_2722_0a95);
    format!("{h:016x}{h2:016x}")
}

fn water_to_ocean(water_mass_frac: f64) -> f64 {
    if water_mass_frac <= 0. {
        return 0.;
    }
    let x = (water_mass_frac / 0.0011).max(0.);
    (1. - exp(-pow(x, 0.62) * 1.12)).clamp(0., 1.)
}

fn eq_lumpiness(mass_earth: f64) -> f64 {
    1.0 / (1.0 + pow((mass_earth / 0.045).max(0.), 1.7))
}

fn spectral_class(temp_k: f64) -> String {
    if temp_k >= 10000. {
        "B"
    } else if temp_k >= 7500. {
        "A"
    } else if temp_k >= 6000. {
        "F"
    } else if temp_k >= 5200. {
        "G"
    } else if temp_k >= 3700. {
        "K"
    } else {
        "M"
    }
    .into()
}

fn roman(index: usize) -> String {
    const NUMERALS: [&str; 16] = [
        "I", "II", "III", "IV", "V", "VI", "VII", "VIII", "IX", "X", "XI", "XII", "XIII", "XIV",
        "XV", "XVI",
    ];
    NUMERALS
        .get(index)
        .copied()
        .map(String::from)
        .unwrap_or_else(|| format!("{}", index + 1))
}

fn ring_radius(i: usize) -> f64 {
    let t = i as f64 / (RINGS - 1) as f64;
    R_MIN_AU * pow(R_MAX_AU / R_MIN_AU, t)
}

fn ring_index(r: f64) -> usize {
    let t = log((r / R_MIN_AU).clamp(1., R_MAX_AU / R_MIN_AU)) / log(R_MAX_AU / R_MIN_AU);
    (t * (RINGS - 1) as f64)
        .round()
        .clamp(0., (RINGS - 1) as f64) as usize
}

/// Non-linear time schedule spanning `-100.0 Myr -> 0.0 Myr`.
fn step_time(step: usize) -> f64 {
    let f = (step as f64 / TOTAL_STEPS as f64).clamp(0., 1.);
    START_MYR * (1.0 - pow(f, 1.15))
}

fn star_properties(mass_solar: f64) -> (f64, f64, f64) {
    let luminosity = if mass_solar < 0.43 {
        pow(0.43, 1.2) * pow(mass_solar, 2.3)
    } else {
        pow(mass_solar, 3.5)
    };
    let radius_solar = pow(mass_solar, 0.8);
    let temp_k = 5778. * pow(luminosity / (radius_solar * radius_solar), 0.25);
    (luminosity, radius_solar, temp_k)
}

fn record_frame(
    time_myr: f64,
    snow_line_au: f64,
    gas: &[f64; RINGS],
    dust: &[f64; RINGS],
    bodies: &[Body],
    swarm: &[SwarmBody],
) -> DiskFrame {
    let mut gas_sigma = [0f32; RINGS];
    let mut dust_sigma = [0f32; RINGS];
    for i in 0..RINGS {
        gas_sigma[i] = gas[i] as f32;
        dust_sigma[i] = dust[i] as f32;
    }
    let mut body_out = Vec::with_capacity(bodies.len());
    for b in bodies {
        if !b.alive || time_myr < b.born_myr {
            continue;
        }
        let encoded = b.kind().code() as f32 * 100. + b.id as f32;
        body_out.push([
            b.x as f32,
            b.y as f32,
            b.z as f32,
            b.radius_vis(),
            b.total_mass() as f32,
            b.temp_k as f32,
            b.water_frac() as f32,
            encoded,
            b.lumpiness.clamp(0., 1.) as f32,
            b.ring_inner as f32,
            b.ring_outer as f32,
            b.signed_ring_opacity(),
        ]);
    }
    let mut swarm_out = Vec::with_capacity(swarm.len());
    for p in swarm {
        swarm_out.push([
            p.x as f32,
            p.y as f32,
            p.z as f32,
            if p.alive { p.ice_frac as f32 } else { -1.0 },
        ]);
    }
    DiskFrame {
        time_myr,
        snow_line_au,
        gas_sigma,
        dust_sigma,
        bodies: body_out,
        swarm: swarm_out,
    }
}

fn absorb_body(
    bodies: &mut [Body],
    flashes: &mut Vec<MergerFlash>,
    big: usize,
    small: usize,
    now_myr: f64,
    record_flash: bool,
    impact_tilt_seed: u64,
) {
    let b_big = bodies[big].clone();
    let b_sm = bodies[small].clone();
    let dx = b_sm.x - b_big.x;
    let dy = b_sm.y - b_big.y;
    let dz = b_sm.z - b_big.z;
    let dist2 = dx * dx + dy * dy + dz * dz;
    let m1 = b_big.total_mass();
    let m2 = b_sm.total_mass();
    let mt = (m1 + m2).max(1e-9);
    let mass_ratio = (m2 / mt).clamp(0., 1.);
    let rvx = b_sm.vx - b_big.vx;
    let rvy = b_sm.vy - b_big.vy;
    let rvz = b_sm.vz - b_big.vz;
    let rel_v = sqrt(rvx * rvx + rvy * rvy + rvz * rvz);
    let dist = sqrt(dist2).max(1e-6);
    let cos_ang = ((dx * rvx + dy * rvy + dz * rvz).abs() / (dist * rel_v.max(1e-6))).clamp(0., 1.);
    let angle_deg = acos(cos_ang).to_degrees().clamp(0., 90.);
    let energy_rel = (mass_ratio * (1. + rel_v * 0.45) * 3.8).clamp(0.05, 5.0);

    // Off-axis collision angular momentum kick (with realistic 3D plane tilt).
    let tilt_kick = 0.65 + 1.45 * rand(impact_tilt_seed, big * 64 + small);
    let lx = (dy * rvz - dz * rvy) * m2 * 3.6 + (rand(impact_tilt_seed ^ 1, big) - 0.5) * m2 * 2.8;
    let ly =
        (dz * rvx - dx * rvz) * m2 * 3.6 + (rand(impact_tilt_seed ^ 2, small) - 0.5) * m2 * 2.8;
    let lz = (dx * rvy - dy * rvx) * m2 * 1.4 * tilt_kick;
    let water_delivered = b_sm.water_mass / mt;

    let target = &mut bodies[big];
    target.x = (b_big.x * m1 + b_sm.x * m2) / mt;
    target.y = (b_big.y * m1 + b_sm.y * m2) / mt;
    target.z = (b_big.z * m1 + b_sm.z * m2) / mt;
    target.vx = (b_big.vx * m1 + b_sm.vx * m2) / mt;
    target.vy = (b_big.vy * m1 + b_sm.vy * m2) / mt;
    target.vz = (b_big.vz * m1 + b_sm.vz * m2) / mt;
    target.mass = b_big.mass + b_sm.mass;
    target.gas_mass = b_big.gas_mass + b_sm.gas_mass;
    target.iron_mass = b_big.iron_mass + b_sm.iron_mass;
    target.water_mass = b_big.water_mass + b_sm.water_mass;
    target.spin = [
        b_big.spin[0] + b_sm.spin[0] + lx,
        b_big.spin[1] + b_sm.spin[1] + ly,
        b_big.spin[2] + b_sm.spin[2] + lz,
    ];
    target.temp_k = (b_big.temp_k.max(b_sm.temp_k) + 2900. * mass_ratio).min(4500.);
    // Rubble-pile collisions spike lumpiness sharply; larger bodies round out faster afterward.
    let lump_spike = mass_ratio * 0.85 * (1.0 / (1.0 + mt * 1.35));
    target.lumpiness =
        (b_big.lumpiness.max(b_sm.lumpiness * mass_ratio) + lump_spike).clamp(0., 1.);
    target.mergers += 1 + b_sm.mergers;

    // Giant impacts eject an incandescent silicate debris disk around rocky/protoplanet bodies.
    if mass_ratio >= 0.16 && !matches!(target.kind(), PlanetKind::GasGiant | PlanetKind::IceGiant) {
        target.ring_inner = 1.34;
        target.ring_outer = (2.45 + 1.65 * mass_ratio).min(4.2);
        target.ring_opacity = (target.ring_opacity + 0.48 + 0.45 * mass_ratio).min(0.95);
        target.ring_temp_k = 2400.0;
        target.ring_kind = 1;
    }

    let impact = DiskImpact {
        at_myr: now_myr,
        mass_ratio,
        angle_deg,
        energy_rel,
        water_delivered,
    };
    if target
        .giant_impact
        .as_ref()
        .is_none_or(|g| mass_ratio > g.mass_ratio)
    {
        target.giant_impact = Some(impact.clone());
    }
    if target.impacts.len() < 16 {
        target.impacts.push(impact);
    }
    if record_flash {
        flashes.push(MergerFlash {
            at_myr: now_myr,
            x_au: target.x,
            y_au: target.y,
            z_au: target.z,
            vx: target.vx,
            vy: target.vy,
            vz: target.vz,
            energy: (mass_ratio * 2.5).clamp(0.18, 1.6),
        });
    }
    bodies[small].alive = false;
}

pub fn simulate(w: &World) -> DiskSystem {
    let _prof = crate::prof::scope("disk.simulate");
    let s = seed(&w.master_seed, "origins.disk.v2", &[]);
    let star_mass_solar = w.get("star.mass_solar").clamp(0.08, 5.0);
    let metallicity = w.get("origins.metallicity").clamp(0.1, 3.0);
    let disk_mass = w.get("origins.disk_mass").clamp(0.2, 4.0);
    let snow_base = w.get("origins.snow_line_au").clamp(0.2, 12.0);
    let volatiles = w.get("origins.volatiles").clamp(0.0, 3.0);
    let al26 = w.get("origins.al26").clamp(0.0, 4.0);
    let uthk = w.get("origins.uthk").clamp(0.0, 4.0);
    let tides = w.get("origins.tides").clamp(0.0, 4.0);

    let (star_luminosity, star_radius_solar, star_temp_k) = star_properties(star_mass_solar);
    let star_lifetime_gyr = 10.0 * star_mass_solar / star_luminosity;
    let star_spectral_class = spectral_class(star_temp_k);
    let lum_scale = pow(star_luminosity, 0.25).clamp(0.25, 3.5);
    let lum_sqrt = sqrt(star_luminosity);
    let hz_inner_au = 0.75 * lum_sqrt;
    let hz_outer_au = 1.65 * lum_sqrt;
    let final_snow_line_au = (snow_base * lum_scale).clamp(0.3, 18.0);
    let initial_snow_line_au = (final_snow_line_au * 1.45).clamp(0.4, 20.0);

    let ring_radii_au: Vec<f32> = (0..RINGS).map(|i| ring_radius(i) as f32).collect();
    let radii: [f64; RINGS] = std::array::from_fn(ring_radius);

    // Seed 6 subtle pressure-bump dust rings across the protoplanetary nebula.
    let bumps: [(f64, f64, f64); 6] = std::array::from_fn(|k| {
        let r = 0.38 + (k as f64 + 0.3 + 0.4 * rand(s ^ 0x41a, k)) * 2.55;
        let width = 0.07 + 0.09 * rand(s ^ 0x41b, k);
        let amp = 0.65 + 0.95 * rand(s ^ 0x41c, k);
        (r.min(18.5), width, amp)
    });

    let mut gas0 = [0f64; RINGS];
    let mut dust_base = [0f64; RINGS];
    let mut dust_ring_boost = [1f64; RINGS];
    for i in 0..RINGS {
        let r = radii[i];
        let base_gas = disk_mass * sqrt(star_mass_solar) * pow(r, -0.92) * exp(-r / 12.8);
        let mut ring_boost = 1.0;
        for (br, bw, ba) in bumps {
            let d = (log(r) - log(br)) / bw;
            ring_boost += ba * exp(-0.5 * d * d);
        }
        let snow_jump = if r >= initial_snow_line_au { 2.5 } else { 1.0 };
        gas0[i] = base_gas;
        dust_base[i] = base_gas * metallicity * 0.028 * snow_jump;
        dust_ring_boost[i] = ring_boost;
    }
    // Frame 0 (-100 Myr): diffuse collapsing nebula before rings sharpen!
    let mut gas = gas0;
    let mut dust = dust_base;
    let mut gap = [1.0f64; RINGS];

    let mu = ORB_GM_SCALE * star_mass_solar;

    // 56 tiny irregular rubble-pile seeds staggered across [-76, -58] Myr:
    // ZERO pre-formed embryos or planets exist at Frame 0 (-100 Myr)!
    let mut bodies = Vec::with_capacity(N_EMBRYOS);
    let r_emb_min = (0.24 * lum_sqrt.clamp(0.45, 2.2)).max(0.14);
    let r_emb_max = (13.0 * lum_sqrt.clamp(0.55, 1.8)).min(18.0);
    for i in 0..N_EMBRYOS {
        let u = (i as f64 + 0.15 + 0.7 * rand(s ^ 0x101, i)) / N_EMBRYOS as f64;
        let r = r_emb_min * pow(r_emb_max / r_emb_min, pow(u, 1.08));
        let r_frac = (log(r / r_emb_min) / log(r_emb_max / r_emb_min)).clamp(0., 1.);
        let born_myr = (-76.0 + 14.0 * r_frac + 4.0 * rand(s ^ 0x10c, i)).clamp(-76.0, -58.0);
        let phi = TAU * rand(s ^ 0x102, i);
        let ecc = 0.015 + 0.07 * rand(s ^ 0x103, i);
        let inc = (rand(s ^ 0x104, i) - 0.5) * 0.10;
        let v_circ = sqrt(mu / r) * (1. + (rand(s ^ 0x105, i) - 0.5) * ecc);
        let x = r * cos(phi);
        let y = r * sin(phi);
        let z = r * sin(inc) * sin(phi * 1.3 + rand(s ^ 0x106, i) * TAU);
        let vx = -v_circ * sin(phi);
        let vy = v_circ * cos(phi);
        let vz = v_circ * sin(inc) * 0.7 * cos(phi * 1.3 + rand(s ^ 0x106, i) * TAU);

        // Tiny rubble-pile planetesimal cores (0.002 - 0.018 M⊕).
        let mass = (0.002 + 0.016 * rand(s ^ 0x107, i)) * disk_mass.powf(0.25).clamp(0.65, 1.4);
        let radial_iron =
            (0.50 * exp(-r / (2.4 * lum_sqrt.clamp(0.5, 2.2))) + 0.14) * pow(metallicity, 0.35);
        let iron_frac = radial_iron.clamp(0.12, 0.72);
        let snow_frac = if r < final_snow_line_au {
            0.00018 * volatiles * (0.4 + 1.2 * rand(s ^ 0x108, i))
        } else if r < initial_snow_line_au {
            0.0012 * volatiles * (0.5 + 1.4 * rand(s ^ 0x108, i))
        } else {
            (0.06 + 0.14 * rand(s ^ 0x108, i)) * volatiles
        };
        let eq_k = 278. * lum_sqrt / sqrt(r.max(0.05));
        let init_temp = (eq_k + 280. + 420. * al26).clamp(eq_k, 1900.);
        let spin_rate = 0.4 + 1.2 * rand(s ^ 0x109, i);
        let tilt = (rand(s ^ 0x10a, i) - 0.5) * 0.9;
        let lump = 0.85 + 0.15 * rand(s ^ 0x10b, i);
        bodies.push(Body {
            id: i as u32,
            alive: true,
            x,
            y,
            z,
            vx,
            vy,
            vz,
            mass,
            gas_mass: 0.,
            iron_mass: mass * iron_frac,
            water_mass: mass * snow_frac,
            spin: [
                mass * spin_rate * sin(tilt),
                0.,
                mass * spin_rate * cos(tilt),
            ],
            temp_k: init_temp,
            lumpiness: lump,
            ring_inner: 1.4,
            ring_outer: 2.6,
            ring_opacity: 0.,
            ring_temp_k: eq_k,
            ring_kind: 0,
            mergers: 0,
            giant_impact: None,
            impacts: Vec::new(),
            swarm_hits: 0,
            born_myr,
            cum_angle: 0.0,
        });
    }

    // Seed 1,200 planetesimals in a thick 3D protostellar cloud that flattens into the disk!
    let mut swarm = Vec::with_capacity(N_SWARM);
    let r_sw_min = (0.16 * lum_sqrt.clamp(0.45, 2.2)).max(0.10);
    let r_sw_max = (18.0 * lum_sqrt.clamp(0.55, 1.5)).min(21.5);
    for i in 0..N_SWARM {
        let u = rand(s ^ 0x201, i);
        let r = r_sw_min * pow(r_sw_max / r_sw_min, u);
        let phi = TAU * rand(s ^ 0x202, i);
        let ecc = 0.02 + 0.14 * rand(s ^ 0x203, i);
        // Thick 3D cloud inclination (±0.46 rad) flattens under early gas drag.
        let inc = (rand(s ^ 0x204, i) - 0.5) * 0.92;
        let v = sqrt(mu / r) * (1. + (rand(s ^ 0x205, i) - 0.5) * ecc);
        let ice_frac = if r < final_snow_line_au {
            0.0
        } else if r < initial_snow_line_au {
            0.15 + 0.35 * (r - final_snow_line_au)
                / (initial_snow_line_au - final_snow_line_au).max(0.1)
        } else {
            0.55 + 0.40 * rand(s ^ 0x206, i)
        };
        let p_mass = (0.0004 + 0.0014 * rand(s ^ 0x207, i)) * disk_mass * (0.6 + 0.4 * metallicity);
        swarm.push(SwarmBody {
            alive: true,
            x: r * cos(phi),
            y: r * sin(phi),
            z: r * sin(inc) * sin(phi * 1.1 + rand(s ^ 0x208, i) * TAU),
            vx: -v * sin(phi),
            vy: v * cos(phi),
            vz: v * sin(inc) * 0.7 * cos(phi * 1.1 + rand(s ^ 0x208, i) * TAU),
            mass: p_mass,
            ice_frac,
        });
    }

    let mut flashes = Vec::new();
    let mut frames = Vec::with_capacity(FRAME_COUNT);
    frames.push(record_frame(
        START_MYR,
        initial_snow_line_au,
        &gas,
        &dust,
        &bodies,
        &swarm,
    ));

    let mut prev_myr = START_MYR;
    let mut demoted_cursor = 0usize;
    for step in 1..=TOTAL_STEPS {
        let now_myr = step_time(step);
        let elapsed_myr = now_myr - START_MYR; // 0 .. 100
        let dt_myr = now_myr - prev_myr;
        prev_myr = now_myr;

        // 1. Evolve 1D radial gas disk: collapsing nebula (-100 -> -74 Myr), sustained accretion, then dispersal.
        let collapse = (1.0 - elapsed_myr / 26.0).clamp(0.0, 1.0);
        let ring_focus = (1.0 - collapse) * (1.0 - collapse);
        let t_disp = (elapsed_myr - 24.0).max(0.0);
        let snow_line = final_snow_line_au
            + (initial_snow_line_au - final_snow_line_au) * exp(-elapsed_myr / TAU_SNOW_MYR);
        let gas_decay = exp(-t_disp / TAU_GAS_MYR);
        let dust_decay = exp(-t_disp / 24.0);

        for g_val in &mut gap {
            *g_val = (*g_val + (1.0 - *g_val) * (dt_myr * 0.14).min(0.22)).clamp(0.04, 1.0);
        }
        for b in &bodies {
            if !b.alive || now_myr < b.born_myr {
                continue;
            }
            let r = sqrt(b.x * b.x + b.y * b.y);
            let m = b.total_mass();
            if m < 0.06 || r < R_MIN_AU || r > R_MAX_AU {
                continue;
            }
            let hill_w = (0.045
                + 0.055
                    * pow(
                        m / (3.0 * star_mass_solar) * EARTH_MASS_IN_SOLAR * 1e5,
                        1. / 3.,
                    ))
            .clamp(0.045, 0.28);
            let depth = (0.06 + 0.18 * pow(m, 0.45) * dt_myr).clamp(0., 0.88);
            let log_b = log(r);
            for (k, &rk) in radii.iter().enumerate() {
                let d = (log(rk) - log_b) / hill_w;
                if d.abs() < 3.2 {
                    gap[k] = (gap[k] * (1.0 - depth * exp(-0.5 * d * d))).max(0.03);
                }
            }
        }
        for i in 0..RINGS {
            let r = radii[i];
            gas[i] = (gas0[i] * gas_decay * (0.28 + 0.72 * gap[i])).max(0.);
            let snow_ring =
                1.0 + 0.55 * ring_focus * exp(-((log(r) - log(snow_line)) / 0.15).powi(2));
            let drift = 1.0 - 0.18 * (1. - gas_decay) * exp(-r / 4.5);
            let src_i = (i + usize::from(i + 1 < RINGS && gas_decay > 0.12)).min(RINGS - 1);
            let adv = 0.035 * dt_myr * gas_decay;
            let boost_i = 1.0 + (dust_ring_boost[i] - 1.0) * ring_focus;
            let boost_s = 1.0 + (dust_ring_boost[src_i] - 1.0) * ring_focus;
            let raw = dust_base[i] * boost_i * (1. - adv) + dust_base[src_i] * boost_s * adv;
            dust[i] = (raw * dust_decay * snow_ring * gap[i] * drift.max(0.32)).max(0.);
        }

        // Pebble accretion (drives organic growth once seeds nucleate) + outer runaway gas accretion.
        for b in &mut bodies {
            if !b.alive || now_myr < b.born_myr {
                continue;
            }
            let r = sqrt(b.x * b.x + b.y * b.y);
            let ri = ring_index(r);
            let beyond_snow = r >= snow_line * 0.90;
            let zone_boost = if !beyond_snow {
                3.0
            } else {
                // Sticky icy pebbles past the snow line have larger Stokes numbers & Hill radii,
                // letting outer cores reach runaway gas accretion before the nebula disperses.
                (4.4 * pow((r / snow_line.max(1.0)).max(1.0), 0.35)).clamp(4.4, 8.8)
            };
            let local_p = dust[ri] * (1. + 0.65 * r.min(10.0));
            let pebble_rate = local_p * zone_boost * (0.14 + 0.62 * pow(b.mass, 0.58));
            let cap = if beyond_snow { 0.62 } else { 0.45 };
            let dust_gain = (pebble_rate * dt_myr).min(cap * dt_myr);
            if dust_gain > 0. {
                let ice_here = if r >= snow_line {
                    (0.06 + 0.11 * rand(s ^ 0x301, b.id as usize + step * 7)) * volatiles
                } else {
                    0.00016 * volatiles
                };
                let iron_here = (0.48 * exp(-r / 2.6) + 0.14) * pow(metallicity, 0.3);
                b.mass += dust_gain;
                b.iron_mass += dust_gain * iron_here.clamp(0.1, 0.7);
                b.water_mass += dust_gain * ice_here;
                b.temp_k = (b.temp_k + dust_gain * 380.0).min(2400.);
            }
            // Outer cores crossing ~0.85 M⊕ while gas remains build circumplanetary dust planes & gas envelopes!
            if r > snow_line * 0.85 && b.mass >= 0.85 && gas[ri] > 0.008 {
                let gas_rate = 14.0 * gas[ri] * pow(b.mass / 0.85, 1.85);
                let dm = (gas_rate * dt_myr).min(78.0 * dt_myr);
                b.gas_mass = (b.gas_mass + dm).min(340.0 * disk_mass);
                b.temp_k = (b.temp_k + dm * 14.0).min(2100.);
                b.ring_inner = 1.42;
                b.ring_outer = (2.7 + 1.1 * log(b.total_mass() / 5. + 1.)).clamp(2.5, 4.3);
                b.ring_opacity = (b.ring_opacity + 0.09 * dt_myr).min(0.88);
                b.ring_kind = if elapsed_myr < 54.0 { 2 } else { 3 };
                b.ring_temp_k = if b.ring_kind == 2 { 340. } else { 110. };
            } else if b.ring_kind == 2 && gas[ri] <= 0.025 {
                // Circumplanetary dust plane cools and settles into crisp icy rings!
                b.ring_kind = 3;
                b.ring_temp_k = 100.;
            }
        }

        // 2. RESPA multi-timestep symplectic integration:
        // 4 outer mutual-gravity kicks wrapping 12 fast central-star micro-steps (48 star steps/step)
        // so outer planets complete multiple full orbits while inner orbits remain rock-solid.
        let substeps = 4usize;
        let star_micro = 12usize;
        let sim_dt = (dt_myr * SIM_DT_SCALE).clamp(0.008, 0.36);
        let h_dt = sim_dt / substeps as f64;
        let micro_dt = h_dt / star_micro as f64;
        let grav_coupling = 0.0042 * ORB_GM_SCALE;
        let settled_kepler = now_myr >= -3.5;
        let damp = if settled_kepler {
            0.0
        } else {
            (gas_decay * 0.055 * h_dt).min(0.08)
        };
        let n = bodies.len();
        let mut ax = vec![0.0f64; n];
        let mut ay = vec![0.0f64; n];
        let mut az = vec![0.0f64; n];

        for _ in 0..substeps {
            // Outer mutual gravity kicks (O(N^2), only active born bodies prior to -3.5 Myr).
            for i in 0..n {
                ax[i] = 0.;
                ay[i] = 0.;
                az[i] = 0.;
            }
            if !settled_kepler {
                for i in 0..n {
                    if !bodies[i].alive || now_myr < bodies[i].born_myr {
                        continue;
                    }
                    for j in (i + 1)..n {
                        if !bodies[j].alive || now_myr < bodies[j].born_myr {
                            continue;
                        }
                        let dx = bodies[j].x - bodies[i].x;
                        let dy = bodies[j].y - bodies[i].y;
                        let dz = bodies[j].z - bodies[i].z;
                        let dist2 = dx * dx + dy * dy + dz * dz + 0.012;
                        let inv_d3 = grav_coupling / (dist2 * sqrt(dist2));
                        let mj = bodies[j].total_mass();
                        let mi = bodies[i].total_mass();
                        ax[i] += dx * inv_d3 * mj;
                        ay[i] += dy * inv_d3 * mj;
                        az[i] += dz * inv_d3 * mj;
                        ax[j] -= dx * inv_d3 * mi;
                        ay[j] -= dy * inv_d3 * mi;
                        az[j] -= dz * inv_d3 * mi;
                    }
                }
                for i in 0..n {
                    let b = &mut bodies[i];
                    if !b.alive || now_myr < b.born_myr {
                        continue;
                    }
                    b.vx += ax[i] * h_dt;
                    b.vy += ay[i] * h_dt;
                    b.vz += az[i] * h_dt;
                    if damp > 0. {
                        let r = sqrt(b.x * b.x + b.y * b.y + 1e-6);
                        let ri = ring_index(r);
                        let local_gas = (gas[ri] / gas0[ri].max(0.05)).clamp(0., 1.);
                        let k = damp * local_gas * (0.65 + 0.25 * sqrt(b.total_mass()));
                        let v_circ = sqrt(mu / r);
                        let tx = -b.y / r;
                        let ty = b.x / r;
                        b.vx += (tx * v_circ - b.vx) * k;
                        b.vy += (ty * v_circ - b.vy) * k;
                        b.vz *= 1. - k * 1.4;
                    }
                }
            }

            // Inner central-star symplectic micro-steps (O(N), accurate Kepler motion).
            // During settled_kepler (<=10 bodies, last ~12 steps), use 64 symmetric Velocity-Verlet
            // micro-steps so eccentric orbits stay on constant ellipses (< 1e-4 AU precession).
            let micros = if settled_kepler { 64usize } else { star_micro };
            let m_dt = if settled_kepler {
                h_dt / micros as f64
            } else {
                micro_dt
            };
            for b in &mut bodies {
                if !b.alive || now_myr < b.born_myr {
                    continue;
                }
                for _ in 0..micros {
                    let prev_phi = atan2(b.y, b.x);
                    if settled_kepler {
                        let r2 = b.x * b.x + b.y * b.y + b.z * b.z;
                        let inv_r3 = 1. / (r2 * sqrt(r2));
                        let half = 0.5 * m_dt;
                        b.vx += (-mu * b.x * inv_r3) * half;
                        b.vy += (-mu * b.y * inv_r3) * half;
                        b.vz += (-mu * b.z * inv_r3) * half;
                        b.x += b.vx * m_dt;
                        b.y += b.vy * m_dt;
                        b.z += b.vz * m_dt;
                        let r2_n = b.x * b.x + b.y * b.y + b.z * b.z;
                        let inv_r3_n = 1. / (r2_n * sqrt(r2_n));
                        b.vx += (-mu * b.x * inv_r3_n) * half;
                        b.vy += (-mu * b.y * inv_r3_n) * half;
                        b.vz += (-mu * b.z * inv_r3_n) * half;
                    } else {
                        let r2 = b.x * b.x + b.y * b.y + b.z * b.z + 0.0025;
                        let inv_r3 = 1. / (r2 * sqrt(r2));
                        b.vx += (-mu * b.x * inv_r3) * m_dt;
                        b.vy += (-mu * b.y * inv_r3) * m_dt;
                        b.vz += (-mu * b.z * inv_r3) * m_dt;
                        b.x += b.vx * m_dt;
                        b.y += b.vy * m_dt;
                        b.z += b.vz * m_dt;
                    }
                    let r = sqrt(b.x * b.x + b.y * b.y + b.z * b.z);
                    if r < R_MIN_AU * 1.45 || r > R_MAX_AU * 1.12 {
                        let clamped = r.clamp(R_MIN_AU * 1.45, R_MAX_AU * 1.12);
                        let scale = clamped / r.max(1e-6);
                        b.x *= scale;
                        b.y *= scale;
                        b.z *= scale;
                        let v_circ = sqrt(mu / clamped);
                        b.vx = -b.y / clamped * v_circ;
                        b.vy = b.x / clamped * v_circ;
                        b.vz *= 0.5;
                    }
                    let new_phi = atan2(b.y, b.x);
                    let mut dphi = new_phi - prev_phi;
                    if dphi < -PI {
                        dphi += TAU;
                    } else if dphi > PI {
                        dphi -= TAU;
                    }
                    b.cum_angle += dphi;
                }
            }

            // Physical collision & merger pass (frozen after -3.5 Myr once clearing is complete).
            if !settled_kepler {
                for i in 0..n {
                    if !bodies[i].alive || now_myr < bodies[i].born_myr {
                        continue;
                    }
                    for j in (i + 1)..n {
                        if !bodies[j].alive || now_myr < bodies[j].born_myr {
                            continue;
                        }
                        let dx = bodies[j].x - bodies[i].x;
                        let dy = bodies[j].y - bodies[i].y;
                        let dz = bodies[j].z - bodies[i].z;
                        let r_avg = 0.5
                            * (sqrt(bodies[i].x * bodies[i].x + bodies[i].y * bodies[i].y)
                                + sqrt(bodies[j].x * bodies[j].x + bodies[j].y * bodies[j].y));
                        let m_sum = bodies[i].total_mass() + bodies[j].total_mass();
                        let capture = (0.14 + 0.14 * pow(m_sum, 0.30)) * (0.48 + 0.22 * r_avg);
                        let dist2 = dx * dx + dy * dy + dz * dz;
                        if dist2 > capture * capture {
                            continue;
                        }
                        let (big, small) = if bodies[i].total_mass() >= bodies[j].total_mass() {
                            (i, j)
                        } else {
                            (j, i)
                        };
                        absorb_body(
                            &mut bodies,
                            &mut flashes,
                            big,
                            small,
                            now_myr,
                            true,
                            s ^ 0x9931 ^ (step as u64).wrapping_mul(131),
                        );
                    }
                }
            }
        }

        // 3. Advance the 1,200 planetesimals (embryo scatter/capture + 20 star micro-steps + nebula flattening).
        let swarm_micro = 20usize;
        let sw_dt = sim_dt / swarm_micro as f64;
        let z_damp = exp(-sim_dt * if elapsed_myr < 32.0 { 1.4 } else { 0.12 });
        for p in &mut swarm {
            if !p.alive {
                continue;
            }
            let mut pax = 0.0;
            let mut pay = 0.0;
            let mut paz = 0.0;
            let mut captured = false;
            for b in &mut bodies {
                if !b.alive || now_myr < b.born_myr {
                    continue;
                }
                let dx = b.x - p.x;
                let dy = b.y - p.y;
                let dz = b.z - p.z;
                let d2 = dx * dx + dy * dy + dz * dz;
                let cap_r = 0.042 + 0.052 * pow(b.total_mass().max(0.001), 0.28);
                if d2 < cap_r * cap_r {
                    b.mass += p.mass;
                    b.iron_mass += p.mass * (1. - p.ice_frac) * 0.28;
                    b.water_mass += p.mass * p.ice_frac * 0.14 * volatiles;
                    b.temp_k = (b.temp_k + 95. * p.mass).min(4500.);
                    b.swarm_hits += 1;
                    p.alive = false;
                    captured = true;
                    break;
                }
                if d2 < 2.2 {
                    let s2 = d2 + 0.04;
                    let f = grav_coupling * b.total_mass() * 1.4 / (s2 * sqrt(s2));
                    pax += dx * f;
                    pay += dy * f;
                    paz += dz * f;
                }
            }
            if captured {
                continue;
            }
            p.vx += pax * sim_dt;
            p.vy += pay * sim_dt;
            p.vz += paz * sim_dt;
            p.vz *= z_damp;
            for _ in 0..swarm_micro {
                let r2 = p.x * p.x + p.y * p.y + p.z * p.z + 0.004;
                let inv_r3 = 1. / (r2 * sqrt(r2));
                p.vx += (-mu * p.x * inv_r3) * sw_dt;
                p.vy += (-mu * p.y * inv_r3) * sw_dt;
                p.vz += (-mu * p.z * inv_r3) * sw_dt;
                p.x += p.vx * sw_dt;
                p.y += p.vy * sw_dt;
                p.z += p.vz * sw_dt;
            }
            let nr = sqrt(p.x * p.x + p.y * p.y + p.z * p.z);
            if nr < R_MIN_AU * 1.1 || nr > R_MAX_AU * 1.25 {
                p.alive = false;
            }
        }

        // 4. Radiative cooling, hydrostatic lumpiness relaxation, and ring evolution.
        for b in &mut bodies {
            if !b.alive || now_myr < b.born_myr {
                continue;
            }
            let r = sqrt(b.x * b.x + b.y * b.y).max(0.08);
            let eq_k = 278. * lum_sqrt / sqrt(r);
            let cool = exp(-dt_myr / (10.5 + 1.8 * al26));
            b.temp_k = eq_k + (b.temp_k - eq_k) * cool;

            let m = b.total_mass();
            let target_lump = eq_lumpiness(m);
            let heat_factor = 1.0 + ((b.temp_k - 850.0).max(0.0) / 420.0);
            let tau_relax = (13.0 / (0.14 + pow(m, 0.72))) / heat_factor;
            b.lumpiness += (target_lump - b.lumpiness) * (1.0 - exp(-dt_myr / tau_relax.max(0.5)));
            b.lumpiness = b.lumpiness.clamp(0., 1.);

            if b.ring_kind == 1 {
                // Silicate giant-impact debris disk cools and coalesces/settles within ~10-25 Myr.
                b.ring_temp_k = eq_k + (b.ring_temp_k - eq_k) * exp(-dt_myr / 10.0);
                b.ring_opacity *= exp(-dt_myr / 12.0);
                if b.ring_opacity < 0.06 {
                    b.ring_opacity = 0.;
                    b.ring_kind = 0;
                }
            } else if b.ring_kind == 2 && elapsed_myr > 54.0 {
                b.ring_kind = 3;
                b.ring_temp_k = 100.;
            }
        }

        // 5. Clearing phase (-18 -> -4 Myr): demote tiny scraps into swarm and gradually fold
        // excess minor bodies (at most 1 per step) so the system clears smoothly before t = 0
        // with zero jarring consolidation snap or "@ 0.00 yr" impact.
        if now_myr >= -18.0 {
            let scrap_limit = if now_myr >= -10.0 { 0.05 } else { 0.03 };
            for b in &mut bodies {
                if !b.alive || now_myr < b.born_myr || b.total_mass() >= scrap_limit {
                    continue;
                }
                let r = sqrt(b.x * b.x + b.y * b.y);
                let slot = (0..swarm.len())
                    .map(|k| (demoted_cursor + k) % swarm.len())
                    .find(|&k| !swarm[k].alive);
                if let Some(k) = slot {
                    demoted_cursor = (k + 1) % swarm.len();
                    swarm[k] = SwarmBody {
                        alive: true,
                        x: b.x,
                        y: b.y,
                        z: b.z,
                        vx: b.vx,
                        vy: b.vy,
                        vz: b.vz,
                        mass: b.total_mass(),
                        ice_frac: if r >= final_snow_line_au { 0.7 } else { 0.0 },
                    };
                }
                b.alive = false;
            }
            // Fold at most 1 excess minor body per step (faster as -4 Myr nears).
            let mut alive_idx: Vec<usize> = (0..bodies.len())
                .filter(|&i| {
                    bodies[i].alive
                        && now_myr >= bodies[i].born_myr
                        && bodies[i].total_mass() >= 0.04
                })
                .collect();
            let should_fold = alive_idx.len() > 10 && (now_myr >= -9.0 || step % 2 == 0);
            if should_fold {
                alive_idx
                    .sort_by(|&a, &b| bodies[a].total_mass().total_cmp(&bodies[b].total_mass()));
                let small = alive_idx[0];
                let big = alive_idx[1..]
                    .iter()
                    .copied()
                    .min_by(|&a, &b| {
                        let da = (bodies[a].x - bodies[small].x).powi(2)
                            + (bodies[a].y - bodies[small].y).powi(2);
                        let db = (bodies[b].x - bodies[small].x).powi(2)
                            + (bodies[b].y - bodies[small].y).powi(2);
                        da.total_cmp(&db)
                    })
                    .unwrap();
                absorb_body(
                    &mut bodies,
                    &mut flashes,
                    big,
                    small,
                    now_myr,
                    now_myr < -6.0,
                    s ^ 0xbeef ^ (step as u64).wrapping_mul(37),
                );
            }
        }

        // Final safety net at t = 0: guarantee 100% match with `system.planets` and refined giant rings.
        if step == TOTAL_STEPS {
            loop {
                let mut alive_idx: Vec<usize> = (0..bodies.len())
                    .filter(|&i| bodies[i].alive && bodies[i].total_mass() >= 0.04)
                    .collect();
                if alive_idx.len() <= 10 {
                    break;
                }
                alive_idx
                    .sort_by(|&a, &b| bodies[a].total_mass().total_cmp(&bodies[b].total_mass()));
                let small = alive_idx[0];
                let big = alive_idx[1..]
                    .iter()
                    .copied()
                    .min_by(|&a, &b| {
                        let da = (bodies[a].x - bodies[small].x).powi(2)
                            + (bodies[a].y - bodies[small].y).powi(2);
                        let db = (bodies[b].x - bodies[small].x).powi(2)
                            + (bodies[b].y - bodies[small].y).powi(2);
                        da.total_cmp(&db)
                    })
                    .unwrap();
                absorb_body(
                    &mut bodies,
                    &mut flashes,
                    big,
                    small,
                    -4.0,
                    false,
                    s ^ 0xbeef,
                );
            }
            for b in &mut bodies {
                if b.alive && b.total_mass() < 0.04 {
                    b.alive = false;
                }
            }
            // Ensure outer gas/ice giants have refined icy ring systems visible at t = 0.
            let mut has_ring = bodies.iter().any(|b| b.alive && b.ring_opacity > 0.12);
            for b in &mut bodies {
                if !b.alive {
                    continue;
                }
                if matches!(b.kind(), PlanetKind::GasGiant | PlanetKind::IceGiant)
                    && b.ring_opacity < 0.25
                {
                    b.ring_inner = 1.42;
                    b.ring_outer = if matches!(b.kind(), PlanetKind::GasGiant) {
                        3.4
                    } else {
                        2.85
                    };
                    b.ring_opacity = 0.45 + 0.35 * rand(s ^ 0x771, b.id as usize);
                    b.ring_kind = 3;
                    has_ring = true;
                }
            }
            if !has_ring {
                if let Some(b) = bodies
                    .iter_mut()
                    .filter(|b| b.alive)
                    .max_by(|a, b| a.total_mass().total_cmp(&b.total_mass()))
                {
                    b.ring_inner = 1.4;
                    b.ring_outer = 2.9;
                    b.ring_opacity = 0.55;
                    b.ring_kind = 3;
                }
            }
        }

        if step % FRAME_STRIDE == 0 {
            frames.push(record_frame(
                now_myr, snow_line, &gas, &dust, &bodies, &swarm,
            ));
        }
    }

    let mut survivors: Vec<&Body> = bodies.iter().filter(|b| b.alive).collect();
    survivors.sort_by(|a, b| a.orbit(mu).0.total_cmp(&b.orbit(mu).0));

    let mut planets: Vec<DiskPlanet> = survivors
        .iter()
        .enumerate()
        .map(|(index, b)| {
            let (semi_major_au, eccentricity, inclination_deg, phase_rad) = b.orbit(mu);
            let mass_earth = b.total_mass();
            let kind = b.kind();
            let selectable = kind.is_selectable();
            let core_iron_fraction = b.iron_frac();
            let water_mass_frac = b.water_frac();
            let ocean_frac = match kind {
                PlanetKind::GasGiant | PlanetKind::IceGiant => 1.0,
                _ => water_to_ocean(water_mass_frac),
            };
            let radius_km = b.radius_km();
            let shape = sqrt((1. - eccentricity * eccentricity).max(0.01));
            let flux_wm2 = 1361. * star_luminosity / (semi_major_au * semi_major_au * shape);
            let eq_k = pow(flux_wm2 * (1. - 0.30) / (4. * 5.670374419e-8), 0.25);
            let eq_temp_c = eq_k - 273.15;
            let year_days = 365.25 * sqrt(semi_major_au.powi(3) / star_mass_solar);

            let spin_mag =
                sqrt(b.spin[0] * b.spin[0] + b.spin[1] * b.spin[1] + b.spin[2] * b.spin[2])
                    .max(1e-6);
            let axial_tilt_deg = acos((b.spin[2] / spin_mag).clamp(-1., 1.))
                .to_degrees()
                .clamp(2.0, 175.0);
            let base_rot = 24. * (0.65 + 0.35 * tides)
                / (0.45 + 0.55 * (spin_mag / mass_earth.max(0.1)).clamp(0.25, 3.0));
            let rotation_period_hr = base_rot.clamp(6.0, 180.0);

            let giant_e = b.giant_impact.as_ref().map_or(0.8, |g| g.energy_rel);
            let mantle_heat_mult =
                (0.22 * al26 + 0.72 * uthk + 0.08 * giant_e * sqrt(mass_earth)).clamp(0.15, 4.5);
            let bombardment_tail = ((0.65 + 0.14 * b.swarm_hits as f64)
                * (0.5 + 0.5 * w.get("origins.bombardment")))
            .clamp(0.1, 4.5);
            let in_habitable_zone = semi_major_au >= hz_inner_au && semi_major_au <= hz_outer_au;

            let hz_mid = 0.5 * (hz_inner_au + hz_outer_au);
            let hz_dist = ((log(semi_major_au) - log(hz_mid)) / 0.55).powi(2);
            let mass_score = exp(-((log(mass_earth.max(0.05))) / 0.95).powi(2));
            let water_score = if (0.12..=0.92).contains(&ocean_frac) {
                1.0
            } else {
                0.35
            };
            let habitable_score = if selectable {
                (exp(-hz_dist) * (0.45 + 0.55 * mass_score) * water_score).clamp(0., 1.)
            } else {
                0.0
            };

            DiskPlanet {
                index,
                id: b.id,
                label: roman(index),
                kind,
                selectable,
                semi_major_au,
                eccentricity,
                inclination_deg,
                phase_rad,
                x0: b.x,
                y0: b.y,
                z0: b.z,
                vx0: b.vx,
                vy0: b.vy,
                vz0: b.vz,
                temp_k: b.temp_k,
                mass_earth,
                radius_km,
                radius_vis: b.radius_vis(),
                core_iron_fraction,
                water_mass_frac,
                ocean_frac,
                axial_tilt_deg,
                rotation_period_hr,
                mantle_heat_mult,
                eq_temp_c,
                flux_wm2,
                year_days,
                lumpiness: b.lumpiness,
                ring_inner_r: b.ring_inner,
                ring_outer_r: b.ring_outer,
                ring_opacity: b.ring_opacity,
                ring_kind: b.ring_kind,
                habitable_score,
                in_habitable_zone,
                mergers: b.mergers,
                giant_impact: b.giant_impact.clone(),
                bombardment_tail,
                impacts: b.impacts.clone(),
                orbits_completed: b.cum_angle / TAU,
            }
        })
        .collect();

    if !planets.iter().any(|p| p.selectable) {
        let eq_r = lum_sqrt.clamp(0.3, 4.0);
        let flux_wm2 = 1361. * star_luminosity / (eq_r * eq_r);
        let eq_temp_c = pow(flux_wm2 * 0.7 / (4. * 5.670374419e-8), 0.25) - 273.15;
        planets.insert(
            0,
            DiskPlanet {
                index: 0,
                id: 99,
                label: "I".into(),
                kind: PlanetKind::Rocky,
                selectable: true,
                semi_major_au: eq_r,
                eccentricity: 0.02,
                inclination_deg: 0.8,
                phase_rad: 0.4,
                x0: eq_r * cos(0.4),
                y0: eq_r * sin(0.4),
                z0: 0.0,
                vx0: -sqrt(mu / eq_r) * sin(0.4),
                vy0: sqrt(mu / eq_r) * cos(0.4),
                vz0: 0.0,
                temp_k: eq_temp_c + 273.15,
                mass_earth: 1.0,
                radius_km: 6371.,
                radius_vis: 0.147,
                core_iron_fraction: 0.32,
                water_mass_frac: 0.001,
                ocean_frac: 0.68,
                axial_tilt_deg: 23.4,
                rotation_period_hr: 24.0,
                mantle_heat_mult: 1.0,
                eq_temp_c,
                flux_wm2,
                year_days: 365.25 * sqrt(eq_r.powi(3) / star_mass_solar),
                lumpiness: 0.01,
                ring_inner_r: 0.,
                ring_outer_r: 0.,
                ring_opacity: 0.,
                ring_kind: 0,
                habitable_score: 0.92,
                in_habitable_zone: true,
                mergers: 3,
                giant_impact: Some(DiskImpact {
                    at_myr: -22.0,
                    mass_ratio: 0.1,
                    angle_deg: 45.0,
                    energy_rel: 1.0,
                    water_delivered: 0.0005,
                }),
                bombardment_tail: 1.0,
                impacts: Vec::new(),
                orbits_completed: 10.0,
            },
        );
        for (idx, p) in planets.iter_mut().enumerate() {
            p.index = idx;
            p.label = roman(idx);
        }
    }

    let default_planet = planets
        .iter()
        .filter(|p| p.selectable)
        .max_by(|a, b| a.habitable_score.total_cmp(&b.habitable_score))
        .map(|p| p.index)
        .unwrap_or(0);

    if flashes.len() > 64 {
        flashes.sort_by(|a, b| b.energy.total_cmp(&a.energy));
        flashes.truncate(64);
        flashes.sort_by(|a, b| a.at_myr.total_cmp(&b.at_myr));
    }

    DiskSystem {
        seed: w.master_seed.clone(),
        cache_key: disk_cache_key(w),
        star_mass_solar,
        star_temp_k,
        star_luminosity,
        star_radius_solar,
        star_spectral_class,
        star_lifetime_gyr,
        metallicity,
        disk_mass,
        start_myr: START_MYR,
        end_myr: END_MYR,
        hz_inner_au,
        hz_outer_au,
        r_min_au: R_MIN_AU,
        r_max_au: R_MAX_AU,
        initial_snow_line_au,
        final_snow_line_au,
        orb_gm_scale: ORB_GM_SCALE,
        sim_dt_scale: SIM_DT_SCALE,
        ring_radii_au,
        planets,
        default_planet,
        flashes,
        frame_count: frames.len(),
        frames,
    }
}

impl DiskSystem {
    /// Packs animation frames into a contiguous `Vec<f32>`:
    /// header `[frame_count, RINGS, N_EMBRYOS, N_SWARM, BODY_STRIDE]`
    /// per frame: `[time_myr, snow_line_au, live_body_count, 0.0]`,
    /// `RINGS` gas sigmas, `RINGS` dust sigmas, `N_EMBRYOS * BODY_STRIDE` bodies, `N_SWARM * 4` swarm.
    pub fn pack_frames(&self) -> Vec<f32> {
        let _prof = crate::prof::scope("disk.pack_frames");
        let per_frame = 4 + RINGS * 2 + N_EMBRYOS * BODY_STRIDE + N_SWARM * 4;
        let mut out = Vec::with_capacity(5 + self.frames.len() * per_frame);
        out.extend([
            self.frames.len() as f32,
            RINGS as f32,
            N_EMBRYOS as f32,
            N_SWARM as f32,
            BODY_STRIDE as f32,
        ]);
        for frame in &self.frames {
            let live = frame.bodies.len().min(N_EMBRYOS);
            out.extend([
                frame.time_myr as f32,
                frame.snow_line_au as f32,
                live as f32,
                0.0,
            ]);
            out.extend_from_slice(&frame.gas_sigma);
            out.extend_from_slice(&frame.dust_sigma);
            for b in frame.bodies.iter().take(live) {
                out.extend_from_slice(b);
            }
            for _ in live..N_EMBRYOS {
                out.extend_from_slice(&[0.0; BODY_STRIDE]);
            }
            for p in frame.swarm.iter().take(N_SWARM) {
                out.extend_from_slice(p);
            }
            for _ in frame.swarm.len()..N_SWARM {
                out.extend_from_slice(&[0.0, 0.0, 0.0, -1.0]);
            }
        }
        out
    }
}

fn clamp_and_round(key: &str, v: f64, step: f64) -> f64 {
    let rounded = round(v / step) * step;
    if let Some(p) = PARAMS.iter().find(|p| p.key == key) {
        rounded.clamp(p.min, p.max)
    } else {
        rounded
    }
}

/// Resolves a user `World` against the simulated `DiskSystem`.
pub fn resolve_world(w: &World, system: &DiskSystem) -> (World, Option<DiskPlanet>) {
    let raw_idx = w.get("origins.planet_index").round() as i32;
    if raw_idx < 0 || system.planets.is_empty() {
        return (w.clone(), None);
    }
    let idx = (raw_idx as usize).min(system.planets.len() - 1);
    let planet = &system.planets[idx];
    let mut resolved = w.clone();
    let mut set_if_unpinned = |k: &str, v: f64, step: f64| {
        if !w.overrides.contains_key(k) {
            resolved
                .overrides
                .insert(k.into(), clamp_and_round(k, v, step));
        }
    };
    set_if_unpinned("orbit.distance_au", planet.semi_major_au, 0.01);
    set_if_unpinned("orbit.eccentricity", planet.eccentricity, 0.001);
    set_if_unpinned("planet.mass_earth", planet.mass_earth, 0.01);
    set_if_unpinned("planet.core_iron_fraction", planet.core_iron_fraction, 0.01);
    set_if_unpinned("planet.ocean_frac", planet.ocean_frac, 0.01);
    set_if_unpinned("orbit.axial_tilt_deg", planet.axial_tilt_deg, 0.1);
    set_if_unpinned("orbit.rotation_period_hr", planet.rotation_period_hr, 1.0);
    set_if_unpinned("planet.mantle_heat_mult", planet.mantle_heat_mult, 0.01);
    if let Some(g) = &planet.giant_impact {
        set_if_unpinned("origins.impactor", g.mass_ratio.clamp(0.01, 0.5), 0.01);
        set_if_unpinned("origins.angle", g.angle_deg, 1.0);
        set_if_unpinned("origins.energy", g.energy_rel, 0.05);
    }
    set_if_unpinned("origins.bombardment", planet.bombardment_tail, 0.1);
    (resolved, Some(planet.clone()))
}

#[cfg(test)]
mod tests {
    use super::*;

    fn world(seed_name: &str) -> World {
        World::parse(&format!(
            r#"{{"schema_version":3,"master_seed":"{seed_name}"}}"#
        ))
        .unwrap()
    }

    #[test]
    fn disk_is_deterministic_and_seed_sensitive() {
        let a = simulate(&world("atlas"));
        let b = simulate(&world("atlas"));
        let c = simulate(&world("other-star"));
        assert_eq!(a.frame_count, FRAME_COUNT);
        assert_eq!(a.pack_frames(), b.pack_frames());
        assert_ne!(a.pack_frames(), c.pack_frames());
        assert!(a.planets.iter().any(|p| p.selectable));
    }

    #[test]
    fn starts_from_nebula_relaxes_lumpiness_orbits_outer_planets_and_clears_ghosts() {
        for name in [
            "atlas", "sol", "kepler", "vega", "lyra", "cygnus", "orion", "draco", "cetus", "hydra",
        ] {
            let sys = simulate(&world(name));
            let first = sys.frames.first().unwrap();
            let last = sys.frames.last().unwrap();
            assert_eq!(first.time_myr, START_MYR);
            assert_eq!(last.time_myr, END_MYR);
            // Frame 0 (-100 Myr) is a pure collapsing nebula with ZERO pre-formed planets or embryos!
            assert!(
                first.bodies.is_empty(),
                "seed {name}: expected empty Frame 0 nebula, found {} bodies",
                first.bodies.len()
            );
            // Peak rubble-pile nucleation around -65 -> -45 Myr.
            let peak = sys
                .frames
                .iter()
                .filter(|f| f.time_myr >= -68.0 && f.time_myr <= -40.0)
                .max_by_key(|f| f.bodies.len())
                .unwrap();
            assert!(
                peak.bodies.len() >= 20,
                "seed {name}: expected >=20 nucleated rubble piles, got {}",
                peak.bodies.len()
            );
            let mean_lump_peak: f32 =
                peak.bodies.iter().map(|b| b[8]).sum::<f32>() / peak.bodies.len().max(1) as f32;
            let mean_lump_end: f64 =
                sys.planets.iter().map(|p| p.lumpiness).sum::<f64>() / sys.planets.len() as f64;
            assert!(
                mean_lump_end < (mean_lump_peak as f64) * 0.6,
                "seed {name}: lumpiness did not relax ({mean_lump_peak} -> {mean_lump_end})"
            );
            // Even the outermost surviving planet completes multiple full orbits during formation!
            let outer = sys.planets.last().unwrap();
            assert!(
                outer.orbits_completed >= 1.5,
                "seed {name}: outer planet {} at {:.2} AU only completed {:.2} orbits",
                outer.label,
                outer.semi_major_au,
                outer.orbits_completed
            );
            // Every live body in the final frame maps directly to `system.planets` with matching t=0 state.
            assert_eq!(last.bodies.len(), sys.planets.len(), "seed {name}");
            for p in &sys.planets {
                let b = last
                    .bodies
                    .iter()
                    .find(|row| (row[7].round() as u32) % 100 == p.id)
                    .expect("planet present in final frame");
                assert!((p.x0 - b[0] as f64).abs() < 1e-4, "seed {name} x0 mismatch");
                assert!((p.y0 - b[1] as f64).abs() < 1e-4, "seed {name} y0 mismatch");
                assert!((p.z0 - b[2] as f64).abs() < 1e-4, "seed {name} z0 mismatch");
                assert!(
                    (p.temp_k - b[5] as f64).abs() < 1e-2,
                    "seed {name} temp_k mismatch"
                );
            }
            // At least one planet has a visible ring system.
            assert!(
                sys.planets.iter().any(|p| p.ring_opacity > 0.1),
                "seed {name}: no rings"
            );
            let first_gas: f32 = first.gas_sigma.iter().sum();
            let last_gas: f32 = last.gas_sigma.iter().sum();
            assert!(
                last_gas < first_gas * 0.02,
                "seed {name}: gas ratio {}",
                last_gas / first_gas
            );
            assert!(sys.final_snow_line_au < sys.initial_snow_line_au);
            let packed = sys.pack_frames();
            let per_frame = 4 + RINGS * 2 + N_EMBRYOS * BODY_STRIDE + N_SWARM * 4;
            assert_eq!(packed.len(), 5 + sys.frames.len() * per_frame);
            assert!(packed.iter().all(|v| v.is_finite()));
        }
    }

    #[test]
    fn disk_mass_and_volatiles_shape_outcome() {
        let mut light = world("atlas");
        light.overrides.insert("origins.disk_mass".into(), 0.35);
        light.overrides.insert("origins.volatiles".into(), 0.2);
        let mut heavy = world("atlas");
        heavy.overrides.insert("origins.disk_mass".into(), 2.8);
        heavy.overrides.insert("origins.volatiles".into(), 2.5);
        let s_light = simulate(&light);
        let s_heavy = simulate(&heavy);
        let m_light: f64 = s_light.planets.iter().map(|p| p.mass_earth).sum();
        let m_heavy: f64 = s_heavy.planets.iter().map(|p| p.mass_earth).sum();
        assert!(m_heavy > m_light * 2.0, "{m_heavy} vs {m_light}");
        assert_ne!(s_light.cache_key, s_heavy.cache_key);
    }

    #[test]
    fn resolve_world_respects_user_overrides_and_rounds() {
        let mut w = world("atlas");
        let sys = simulate(&w);
        let (unchanged, none_planet) = resolve_world(&w, &sys);
        assert!(none_planet.is_none());
        assert_eq!(unchanged.overrides, w.overrides);

        w.overrides
            .insert("origins.planet_index".into(), sys.default_planet as f64);
        w.overrides.insert("planet.mass_earth".into(), 1.75);
        let (resolved, active) = resolve_world(&w, &sys);
        let p = active.expect("active planet");
        assert_eq!(resolved.get("planet.mass_earth"), 1.75);
        assert!((resolved.get("orbit.distance_au") - p.semi_major_au).abs() <= 0.01);
        assert!((resolved.get("planet.core_iron_fraction") - p.core_iron_fraction).abs() <= 0.01);
        assert!((resolved.get("orbit.rotation_period_hr").fract()).abs() < 1e-9);
    }
}
