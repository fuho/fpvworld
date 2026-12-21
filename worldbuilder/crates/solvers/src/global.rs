mod connect;
mod events;
mod flexure;
mod front;
mod transport;
use crate::Pass;
use libm::{asin, cos, exp, sin, sqrt};
use planet_core::*;
use planet_math::*;
use planet_topology::ico::Globe;
use std::collections::VecDeque;
use transport::{Column, Spin, Torque, Transport, SPEED};
pub const GLOBAL: [Pass<Planet>; 4] = [
    Pass {
        index: 1,
        input: &["physics"],
        output: &["crust", "height"],
        solve: tectonics,
    },
    Pass {
        index: 2,
        input: &["crust"],
        output: &["geology"],
        solve: geology,
    },
    Pass {
        index: 3,
        input: &["height"],
        output: &["climate", "ice"],
        solve: climate,
    },
    Pass {
        index: 4,
        input: &["height", "climate"],
        output: &["drainage"],
        solve: drainage,
    },
];

#[derive(Default, Clone, Copy)]
pub struct Plate {
    pub omega: V,
    // Co-rotating axes keep short wavelengths rigid under repeated remaps.
    axes: [V; 3],
    pub continental: bool,
    pub age: f64,
}
#[derive(Default, Clone, Copy)]
pub struct Fold {
    pub axis: V,
    pub dip: V,
    pub amplitude: f64,
    pub fault: f64,
    pub province: u8,
    pub eras: [u8; 8],
}
#[derive(Clone, Copy, Debug)]
pub struct Rock {
    pub id: u8,
    pub k: f64,
    pub permeability: f64,
    pub angle: f64,
    pub fertility: f64,
}
pub fn rock(id: u8) -> Rock {
    let [k, permeability, angle, fertility] = [
        [0.24, 0.12, 38., 0.3],
        [0.38, 0.45, 39., 0.88],
        [0.8, 0.9, 34., 0.69],
        [0.68, 0.72, 33., 0.4],
        [1.3, 0.05, 30., 0.82],
        [0.26, 0.18, 41., 0.55],
    ][id as usize];
    Rock {
        id,
        k,
        permeability,
        angle,
        fertility,
    }
}
pub fn strata(depth: f64, province: u8) -> Rock {
    let i = (libm::floor(depth / 32.) as i64).rem_euclid(8) as usize;
    rock(STACKS[province as usize][i])
}
pub const STACKS: [[u8; 8]; 5] = [
    [0, 0, 5, 0, 5, 0, 0, 3],
    [5, 4, 3, 2, 5, 3, 4, 0],
    [4, 3, 4, 2, 3, 2, 4, 3],
    [1, 1, 3, 1, 0, 1, 4, 1],
    [1; 8],
];
struct Source {
    key: u64,
    last: f64,
    next: f64,
    emitted: usize,
}
impl Source {
    fn new(s: u64, i: usize) -> Self {
        let key = mix(s ^ 0x4abfa302 ^ i as u64);
        Self {
            key,
            last: 0.,
            next: 5. + 85. * rand(key, 0),
            emitted: 0,
        }
    }
    // A cycle controls continuous supply over a moving plate. The
    // envelope and its slope agree at the ends of successive cycles.
    fn supply(&mut self, t: f64) -> (f64, f64) {
        while t >= self.next {
            self.last = self.next;
            self.emitted += 1;
            self.next += 35. + 95. * rand(self.key, self.emitted * 3);
        }
        let k = self.emitted * 3;
        let x = (t - self.last) / (self.next - self.last);
        let pulse = sin(std::f64::consts::PI * x).powi(2);
        let width = 0.72 + pulse * (0.2 + 0.65 * rand(self.key, k + 1));
        let power = 0.08 + pulse * (0.30 + 0.90 * rand(self.key, k + 2));
        (width, power)
    }
    fn phase(&self, t: f64) -> f32 {
        (self.emitted as f64 + (t - self.last) / (self.next - self.last)) as f32
    }
}
#[test]
fn moving_plume() {
    let mut source = Source::new(192, 2);
    let next = source.next;
    let peak = source.supply(next * 0.5).1;
    let before = source.supply(next - 1e-6);
    let after = source.supply(next + 1e-6);
    assert!((before.1 - after.1).abs() < 1e-8 && peak > before.1);
    assert!(source.phase(next + 1e-6) >= 1.);
}
pub struct Planet {
    pub history: crate::history::History,
    pub recent: Vec<crate::history::ClimatePoint>,
    pub environment: Vec<u8>,
    pub regional_history: Vec<[f32; 3]>,
    pub thermal: Vec<u8>,
    pub cooling_layers: Vec<Vec<u8>>,
    pub inheritance: Vec<f32>,
    pub ash: Vec<f32>,
    pub shield: Vec<f32>,
    pub arc: Vec<f32>,
    pub formation: crate::preplanet::Formation,
    pub ice_frames: Vec<u16>,
    pub splits: u32,
    pub sutures: u32,
    pub basin_age_myr: f64,
    pub continental_km3: f64,
    pub spin_per_myr: f64,
    pub upwind: Vec<usize>,
    pub cube: planet_topology::Rotation,
    pub observer: Option<fn(&Planet, f64, &[u8])>,
    pub hotspots: Vec<V>,
    pub vent_phase: Vec<f32>,
    /// (Jacobi sweeps, mean moisture residual in rain-equivalent mm/yr).
    /// Glacial maximum first, present second.
    pub climate_convergence: [(usize, f64); 2],
    pub cloud: Vec<f32>,
    pub vapor: Vec<f32>,
    pub jet: Vec<V>,
    pub mid: Vec<V>,
    pub lgm_rain: Vec<f32>,
    pub lgm_cloud: Vec<f32>,
    pub mesh: Globe,
    pub phys: Physics,
    pub preview: bool,
    pub seed: u64,
    pub plates: Vec<Plate>,
    pub plate: Vec<u8>,
    #[cfg(test)]
    bed: Vec<f32>,
    pub z: Vec<f32>,
    // Local tangent-plane reconstructions for the drainage vertices.
    surface: Vec<[f32; 4]>,
    pub thickness: Vec<f32>,
    pub stress: Vec<V>,
    pub slab: Vec<f32>,
    pub fold: Vec<Fold>,
    pub temp: Vec<f32>,
    pub summer: Vec<f32>,
    pub winter: Vec<f32>,
    pub wind: Vec<V>,
    pub rain: Vec<f32>,
    pub ice: Vec<f32>,
    pub velocity: Vec<f32>,
    pub q: Vec<f32>,
    pub lake: Vec<f32>,
    pub salt: Vec<bool>,
    pub basin: Vec<u32>,
    /// Directed endpoints, flow (m³/s), and first downstream storage stage (m).
    pub reaches: Vec<(V, V, f32, f32)>,
    pub receiver: Vec<usize>,
    pub drainage_rank: Vec<u32>,
    pub lowstand: f64,
    pub reservoir: Option<f64>,
    pub(crate) storage: crate::water::storage::Storage,
    pub water: crate::water::Budget,
    pub(crate) coarse_coast: Option<(Vec<f32>, crate::water::Budget)>,
    pub epoch: [f64; 2],
    pub cycle: Vec<crate::water::Budget>,
    pub present_ice: Vec<f32>,
    pub snow: Vec<f32>,
    pub melt_frac: f64,
    pub liquid_frac: f64,
    pub core_progress: f64,
    pub plate_mobility: f64,
    pub tectonic_regime: u8,
    pub surface_temp_c: f64,
    pub impacts_so_far: u32,
    pub last_strike: Option<(usize, f32, f32)>,
}
impl Planet {
    pub fn new(w: &World, preview: bool) -> Self {
        let mesh = Globe::new(if preview { 5 } else { 7 });
        let n = mesh.p.len();
        Self {
            history: Default::default(),
            recent: vec![],
            environment: vec![],
            regional_history: vec![],
            thermal: vec![],
            cooling_layers: vec![],
            inheritance: vec![0.; n],
            formation: crate::preplanet::accrete(w, &mesh.p),
            ice_frames: vec![],
            splits: 0,
            sutures: 0,
            basin_age_myr: 0.,
            continental_km3: 0.,
            spin_per_myr: 0.,
            upwind: vec![],
            mesh,
            cube: Default::default(),
            phys: Physics::new(w),
            preview,
            observer: None,
            hotspots: vec![],
            vent_phase: vec![],
            ash: vec![0.; n],
            shield: vec![0.; n],
            arc: vec![0.; n],
            climate_convergence: [(0, 0.); 2],
            cloud: vec![0.; n],
            vapor: vec![0.; n],
            mid: vec![V::default(); n],
            jet: vec![V::default(); n],
            lgm_rain: vec![0.; n],
            lgm_cloud: vec![0.; n],
            seed: w.rng(1, &[]),
            plates: vec![],
            plate: vec![0; n],
            #[cfg(test)]
            bed: Vec::new(),
            z: vec![0.; n],
            surface: Vec::new(),
            thickness: vec![0.; n],
            stress: vec![V::default(); n],
            slab: vec![0.; n],
            fold: vec![],
            temp: vec![0.; n],
            summer: vec![0.; n],
            winter: vec![0.; n],
            wind: vec![V::default(); n],
            rain: vec![0.; n],
            ice: vec![0.; n],
            velocity: vec![0.; n],
            q: vec![0.; n],
            lake: vec![0.; n],
            salt: vec![false; n],
            basin: vec![0; n],
            reaches: vec![],
            receiver: vec![],
            drainage_rank: vec![],
            lowstand: 0.,
            reservoir: None,
            storage: Default::default(),
            water: Default::default(),
            coarse_coast: None,
            epoch: [0.; 2],
            cycle: vec![],
            present_ice: vec![0.; n],
            snow: vec![0.; n],
            melt_frac: 1.0,
            liquid_frac: 0.0,
            core_progress: 0.35,
            plate_mobility: 0.0,
            tectonic_regime: 0,
            surface_temp_c: 1200.0,
            impacts_so_far: 0,
            last_strike: None,
        }
    }
    pub fn build(w: &World, preview: bool) -> Self {
        let mut p = Self::new(w, preview);
        for s in &GLOBAL {
            s.run(w, &mut p)
        }
        p
    }
    // Retain the exact sampled elevations at the spill graph vertices.
    // Use a compact partition of tangent planes rather than changing the
    // slope abruptly every time a query crosses a triangle edge.
    pub fn elevation(&self, p: V, tri: [usize; 3]) -> f32 {
        let mut sum = 0.;
        let mut weights = 0.;
        let mut seen = [usize::MAX; 21];
        let mut count = 0;
        for i in tri {
            for j in std::iter::once(i).chain(self.mesh.near(i)) {
                if seen[..count].contains(&j) {
                    continue;
                }
                seen[count] = j;
                count += 1;
                let d = p - self.mesh.p[j];
                let [x, y, z, inv] = self.surface[j];
                let r2 = d.dot(d) * inv as f64;
                if r2 >= 1. {
                    continue;
                }
                if r2 < 1e-16 {
                    return self.z[j];
                }
                let a = 1. - r2;
                let w = a * a * a / r2;
                sum += w * (self.z[j] as f64 + d.dot(V(x as f64, y as f64, z as f64)));
                weights += w;
            }
        }
        if weights == 0. {
            return self.z[tri[0]];
        }
        (sum / weights) as f32
    }
    pub fn local_fold(&self, p: V) -> (f64, u8) {
        let (idx, w) = self.mesh.locate(p);
        self.fold_at(p, idx, w)
    }
    pub fn fold_at(&self, p: V, idx: [usize; 3], w: [f64; 3]) -> (f64, u8) {
        let mut axis = V::default();
        let mut dip = V::default();
        let mut amp = 0.;
        let mut fault = 0.;
        let mut province = 0.;
        for (i, t) in idx.into_iter().zip(w) {
            let f = self.fold[i];
            axis = axis + f.axis * t;
            dip = dip + f.dip * t;
            amp += f.amplitude * t;
            fault += f.fault * t;
            province += t * f.province as f64;
        }
        let r = self.phys.radius_km;
        (
            r * p.dot(dip)
                + amp * sin(r * p.dot(axis) + noise(self.seed, p * 130.) * 3.)
                + fault * libm::tanh(noise(self.seed ^ 5, p * 440.) * 16.),
            libm::round(province).clamp(0., 4.) as u8,
        )
    }
}
// Positive normal speed means closure. A shearing margin only creates
// ocean floor if it has a substantial spreading component.
fn boundary_kind(normal: f64, shear: f64, subducts: bool) -> Option<u8> {
    if normal == 0. && shear == 0. {
        None
    } else if normal.abs() < shear * 0.4 {
        Some(3)
    } else if normal < 0. {
        Some(0)
    } else if subducts {
        Some(2)
    } else {
        Some(1)
    }
}

#[test]
fn spreading_requires_divergence() {
    assert_eq!(boundary_kind(0., 0., false), None);
    assert_eq!(boundary_kind(-0.02, 1., false), Some(3));
    assert_eq!(boundary_kind(0.02, 1., true), Some(3));
    assert_eq!(boundary_kind(-1., 0.1, false), Some(0));
    assert_eq!(boundary_kind(1., 0.1, true), Some(2));
    assert_eq!(boundary_kind(1., 0.1, false), Some(1));
}

fn smoothstep_range(edge0: f64, edge1: f64, x: f64) -> f64 {
    if edge0 == edge1 {
        return if x < edge0 { 0. } else { 1. };
    }
    let t = ((x - edge0) / (edge1 - edge0)).clamp(0., 1.);
    t * t * (3. - 2. * t)
}

fn build_sample_schedule(total_myr: f64, preview: bool) -> Vec<f64> {
    if total_myr <= 0. {
        return vec![0.];
    }
    let mut times = vec![0.];
    let bands: &[(f64, usize)] = if preview {
        &[(120., 10), (800., 12), (total_myr, 24)]
    } else {
        &[(120., 20), (800., 20), (total_myr, 59)]
    };
    let mut start = 0.;
    for &(end_cap, count) in bands {
        let end = end_cap.min(total_myr);
        if end <= start + 1e-9 || count == 0 {
            continue;
        }
        for k in 1..=count {
            times.push(start + (end - start) * k as f64 / count as f64);
        }
        start = end;
        if end >= total_myr - 1e-9 {
            break;
        }
    }
    if times.last().copied().unwrap_or(0.) < total_myr - 1e-9 {
        times.push(total_myr);
    } else if let Some(last) = times.last_mut() {
        *last = total_myr;
    }
    times
}

fn tectonics(w: &World, t: &mut Planet) {
    integrate(w, t, true, true)
}
fn integrate(w: &World, t: &mut Planet, feedback: bool, drive: bool) {
    let _prof_init = crate::prof::scope("tectonics.init");
    let s = t.seed;
    let count = w.get("tectonics.plate_count") as usize;
    let clock = w.clock();
    let total_myr = clock.age;
    let mut mantle = crate::mantle::Mantle::new(s);
    let heat_mult = w.get("planet.mantle_heat_mult");
    let al26 = w.get("origins.al26");
    let uthk = w.get("origins.uthk");
    let core_iron_frac = w.get("planet.core_iron_fraction");
    let tides = w.get("origins.tides");
    let ecc = w.get("orbit.eccentricity");
    let mass_earth = w.get("planet.mass_earth");
    let impact_energy = w.get("origins.impactor") * w.get("origins.energy");
    let flux = w.get("origins.bombardment");
    let ocean = w.get("planet.ocean_frac");
    let activity = w.get("tectonics.vigor");
    let explicit_zero_solid = w.overrides.get("tectonics.age_myr") == Some(&0.);

    let mut heat = mantle.activity;
    let coarse = mantle.mesh().p.len();
    let mut surface = crate::history::Surface::new(coarse);
    let mut last_exchange = 0.;
    // Integrate the barycentric basis at each coarse vertex over the
    // fine mesh. Its area differs slightly from the k=3 dual cell.
    let mut support: Vec<_> = t.mesh.area.iter().map(|&a| a as f64).collect();
    let globe_area: f64 = support.iter().sum();
    for i in (coarse..support.len()).rev() {
        for p in t.mesh.parents[i] {
            support[p as usize] += 0.5 * support[i];
        }
    }
    let g = &t.mesh;
    let n = g.p.len();
    let r_km = t.phys.radius_km;
    let r2_km = r_km * r_km;
    let r2_m = (r_km * 1000.).powi(2);
    let surface_m2 = 4. * std::f64::consts::PI * r2_m;

    // Restrict each fine contact to a shell cell in a fixed order.
    let mut owner = vec![0usize; n];
    for i in 0..n {
        owner[i] = if i < coarse {
            i
        } else {
            let (idx, weights) = mantle.mesh().locate(g.p[i]);
            idx[(0..3)
                .max_by(|&a, &b| weights[a].total_cmp(&weights[b]))
                .unwrap()]
        };
    }

    let mut seen = vec![false; n];
    let mut queue = VecDeque::new();
    for i in 0..count {
        let mut j = (rand(s, i) * n as f64) as usize;
        while seen[j] {
            j = (j + 1) % n
        }
        queue.push_back(j);
        t.plate[j] = i as u8;
        seen[j] = true;
        t.plates.push(Plate {
            axes: [X, Y, Z],
            omega: V::geo(
                asin(2. * rand(s, i + 100) - 1.).to_degrees(),
                rand(s, i + 200) * 360.,
            ) * (0.2 + rand(s, i + 300)),
            // Plates begin as fresh magma-ocean lithosphere at t = 0 Myr.
            age: 0.,
            continental: rand(s, i + 500) > 0.65,
        })
    }
    while let Some(i) = queue.pop_front() {
        for j in g.near(i) {
            if !seen[j] {
                seen[j] = true;
                t.plate[j] = t.plate[i];
                if rand(s ^ 3, j) < 0.14 {
                    queue.push_front(j)
                } else {
                    queue.push_back(j)
                }
            }
        }
    }

    let warp = |p: V| V(noise(s, p * 5.), noise(s ^ 1, p * 5.), noise(s ^ 2, p * 5.)) * 0.16;
    let warped: Vec<_> = g.p.iter().map(|&p| (p + warp(p)).unit()).collect();
    let mut next: Vec<_> = warped
        .iter()
        .map(|&p| {
            let (tri, weights) = g.locate(p);
            let k = (0..3)
                .max_by(|&a, &b| weights[a].total_cmp(&weights[b]))
                .unwrap();
            t.plate[tri[k]]
        })
        .collect();
    clean(g, &mut next, &mut t.plate);
    let mut connectivity = connect::Connectivity::default();
    connectivity.repair(g, &mut t.plate);

    // Primordial magma-ocean crust starts without thick felsic roots.
    // Craton keels nucleate continuously from plume/komatiite melting.
    let mut rock: Vec<_> =
        g.p.iter()
            .enumerate()
            .map(|(i, &p)| Column {
                age: 0.,
                base: fbm(s ^ 99, warped[i] * 2.7, 6),
                origin: p,
                weakness: 0.,
                root: 0.,
                craton: 0.,
                ..Default::default()
            })
            .collect();

    let scores: Vec<_> = rock
        .iter()
        .zip(&warped)
        .enumerate()
        .map(|(i, (f, &p))| {
            fbm(s ^ 123, p * 2.45, 5)
                + 0.45 * f.base
                + 0.32 * fbm(s ^ 0x8715, p * 6.5, 4)
                + if t.plates[t.plate[i] as usize].continental {
                    0.16
                } else {
                    0.
                }
        })
        .collect();
    let mut sorted = scores.clone();
    let oceanic = 0.56 + 0.08 * rand(w.rng(0, &[]), 742) + 0.06 * rand(s, 0x173bc);
    let shelf = *sorted
        .select_nth_unstable_by((n as f64 * oceanic) as usize, f64::total_cmp)
        .1;
    let primordial_felsic: Vec<f64> = scores
        .iter()
        .map(|&score| {
            let x = sat(0.5 + (score - shelf) * 4.);
            x * x * (3. - 2. * x)
        })
        .collect();
    let mut craton_budget_remaining = (1.0 - oceanic) * globe_area * 29.0;

    // Partition volatile water endowment between primordial degassing and
    // late-veneer bombardment delivery (conserved strictly as total increases).
    let target_water_m3 = t.target_volume_m3(ocean);
    let late_share = if t.formation.strikes.is_empty() {
        0.
    } else {
        (0.12 * flux / (1.0 + flux)).min(0.18)
    };
    let primordial_water_m3 = target_water_m3 * (1.0 - late_share);
    t.reservoir = Some(primordial_water_m3);

    // Initial thermal state directly after disk clearing (t = 0 Myr).
    let [early_flux, early_temp] = t.phys.epoch(w, total_myr);
    let mut melt_frac =
        (0.72 + 0.25 * impact_energy.min(1.5) + 0.12 * al26 + 0.08 * (early_flux / 1361.0 - 0.7))
            .clamp(0.45, 1.0);
    let init_water_bar = (primordial_water_m3 / surface_m2) * 0.10 * t.phys.gravity_g;
    let init_steam_blanket = (init_water_bar / (15.0 + init_water_bar)).clamp(0., 1.);
    let mut surface_temp_c = early_temp
        + 1220.0 * libm::pow(melt_frac, 0.72)
        + 340.0 * init_steam_blanket * (1.0 - melt_frac);
    let init_total_bar = (target_water_m3 / surface_m2) * 0.10 * t.phys.gravity_g;
    let t_cond_init = (100.0 + 250.0 * (init_total_bar / (init_total_bar + 25.0))).min(355.0);
    let mut liquid_frac = if target_water_m3 <= 0. {
        0.
    } else {
        smoothstep_range(t_cond_init + 45.0, t_cond_init - 45.0, surface_temp_c)
    };
    let mut plate_mobility = 0.;
    let mut tectonic_regime = 0u8;
    let mut t_solid_elapsed = 0.;
    let mut wet_myr = 0.;
    let mut impacts_so_far = 0u32;
    let mut last_strike: Option<(usize, f32, f32)> = None;
    let mut hit_idx = 0usize;
    let mut impact_relief = vec![0.; n];
    let mut impact_weakness = vec![0.; n];

    let mut transport = Transport::new(n);
    let mut traction = Torque::new();
    traction.balance(g, &t.plate, &mut t.plates);
    t.spin_per_myr = 0.;
    let mut next_pole_update = 50.;
    let mut volcanic = vec![0.; n];
    for h in 0..w.get("tectonics.hotspot_count") as usize {
        let center = g.p[(rand(s ^ 888, h) * n as f64) as usize];
        t.hotspots.push(center);
    }

    let mut sources: Vec<_> = (0..t.hotspots.len()).map(|i| Source::new(s, i)).collect();
    t.vent_phase.resize(sources.len(), 0.);
    let mut visited = vec![0usize; n];
    let mut stamp = 0usize;
    let mut boundary = vec![0u8; n];
    let mut edge = vec![0.; n];
    let mut tmp = vec![0.; n];
    let mut texture = vec![0.; n];
    let mut anomaly = vec![0.; n];
    let mut events = events::Events::new();

    let sample_times = build_sample_schedule(total_myr, t.preview);
    let mut sample_idx = 0usize;
    let mut myr: f64 = 0.;
    let mut step_num = 0usize;
    drop(_prof_init);

    loop {
        let dt = if step_num == 0 {
            0.
        } else {
            let max_step = if t.preview {
                if myr < 100. {
                    10.
                } else {
                    40.
                }
            } else if myr < 60. {
                2.
            } else if myr < 140. {
                4.
            } else {
                5.
            };
            let next_sample = sample_times.get(sample_idx).copied().unwrap_or(total_myr);
            let target = (myr + max_step).min(next_sample).min(total_myr);
            (target - myr).max(0.)
        };
        if step_num > 0 && dt <= 0. {
            if myr >= total_myr - 1e-9 {
                break;
            }
            sample_idx += 1;
            continue;
        }
        myr += dt;
        t.history.age_myr = myr;
        let [epoch_flux, epoch_temp] = t.phys.epoch(w, (total_myr - myr).max(0.));

        if dt > 0. {
            // 1. Continuous decaying bombardment (early sweep + late tail past 100 Myr).
            let _prof_imp = crate::prof::scope("tectonics.step.impacts");
            impact_relief.fill(0.);
            impact_weakness.fill(0.);
            let mut any_hit = false;
            while hit_idx < t.formation.strikes.len()
                && t.formation.strikes[hit_idx].time_myr <= myr + 1e-9
            {
                let hit = &t.formation.strikes[hit_idx];
                hit_idx += 1;
                any_hit = true;
                crate::preplanet::apply_impact(
                    &t.mesh.p,
                    hit,
                    melt_frac,
                    &mut impact_relief,
                    &mut impact_weakness,
                );
                mantle.impact(t.mesh.p[hit.point], hit.radius);
                melt_frac = (melt_frac + 0.14 * hit.energy.min(1.2)).min(1.0);
                let dw = target_water_m3 * late_share * hit.water_share;
                if dw > 0. {
                    *t.reservoir.as_mut().unwrap() += dw;
                    t.history.water_delivered_m3 += dw;
                }
                impacts_so_far += 1;
                if hit.time_myr > 100. {
                    t.history.late_impacts += 1;
                }
                last_strike = Some((hit.point, hit.radius as f32, hit.time_myr as f32));
            }
            if any_hit {
                for i in 0..n {
                    if impact_relief[i] != 0. {
                        rock[i].relief += impact_relief[i];
                    }
                    if impact_weakness[i] > 0. {
                        rock[i].weakness = (rock[i].weakness + impact_weakness[i]).min(1.);
                    }
                }
            }
            drop(_prof_imp);

            // 2. Plate motion, plumes, boundaries & subduction (emergent mobility).
            let effective_vigor = activity * heat * plate_mobility;
            let angular_rate = if plate_mobility < 0.05 {
                0.
            } else {
                (SPEED * effective_vigor / r_km).min(0.018)
            };
            t.spin_per_myr = angular_rate;
            edge.fill(0.);
            boundary.fill(0);
            t.arc.fill(0.);

            if plate_mobility < 0.05 {
                if melt_frac < 0.5 {
                    for f in &mut rock {
                        f.age += dt;
                    }
                    for p in &mut t.plates {
                        p.age += dt;
                    }
                }
                // Plume shield volcanism operates beneath stagnant/plume lids once crust exists.
                let lid = (1.0 - melt_frac).clamp(0., 1.);
                let fade = exp(-dt / 310.);
                for (i, f) in rock.iter().enumerate() {
                    volcanic[i] = f.shield * fade;
                }
                for (i, source) in sources.iter_mut().enumerate() {
                    let center = t.hotspots[i];
                    let (width, power) = source.supply(myr);
                    if lid > 0.05 {
                        let g = &t.mesh;
                        let mut queue = VecDeque::from([g.locate(center).0[0]]);
                        stamp += 1;
                        while let Some(v) = queue.pop_front() {
                            if std::mem::replace(&mut visited[v], stamp) == stamp {
                                continue;
                            }
                            let d = (1. - center.dot(g.p[v])) / (width * width);
                            if d < 0.00065 {
                                volcanic[v] = volcanic[v].max(power * lid * exp(-d * 8500.));
                                queue.extend(g.near(v));
                            }
                        }
                    }
                    t.vent_phase[i] = source.phase(myr);
                }
                for (f, &v) in rock.iter_mut().zip(&volcanic) {
                    f.shield = v;
                }
            } else {
                {
                    let _prof_ev = crate::prof::scope("tectonics.step.events");
                    if events.advance(t, &rock, &anomaly, dt, effective_vigor) {
                        traction = Torque::new();
                        transport.sync_plate_labels(&t.plate);
                    }
                }
                let g = &t.mesh;
                let spacing = sqrt(4. * std::f64::consts::PI / n as f64);
                let mut active = [false; 256];
                for &id in &t.plate {
                    active[id as usize] = true;
                }
                let peak = t
                    .plates
                    .iter()
                    .enumerate()
                    .filter(|(i, _)| active[*i])
                    .map(|(_, p)| p.omega.len())
                    .fold(0., f64::max);
                let parts = (libm::ceil(peak * dt * angular_rate / (1.55 * spacing)) as usize)
                    .clamp(1, if t.preview { 8 } else { 12 });
                let sub_dt = dt / parts as f64;
                let mut sync_grid = transport::GridSync::Full;
                for sub_idx in 0..parts {
                    {
                        let _prof_ta = crate::prof::scope("tectonics.step.transport_advance");
                        transport.advance_step(
                            g,
                            &mut rock,
                            &mut t.plate,
                            &t.plates,
                            sub_dt,
                            sub_dt * angular_rate,
                            sync_grid,
                            sub_idx + 1 == parts,
                        );
                    }
                    sync_grid = if sub_dt * angular_rate > 0. {
                        let _prof_rn = crate::prof::scope("tectonics.step.relax_nappes");
                        if transport.relax_nappes(g, &mut rock) {
                            transport::GridSync::NappeDirty
                        } else {
                            transport::GridSync::None
                        }
                    } else {
                        transport::GridSync::None
                    };
                }
                if dt * angular_rate > 0. {
                    t.history.transport_steps += parts as u64;
                    {
                        let _prof_st = crate::prof::scope("tectonics.step.stretch");
                        transport.stretch(
                            g,
                            &mut rock,
                            &t.plate,
                            &t.plates,
                            dt * angular_rate,
                            r_km,
                        );
                    }
                    {
                        let _prof_rx = crate::prof::scope("tectonics.step.relax");
                        transport.relax(g, &mut rock, &t.arc, r_km, dt);
                    }
                    {
                        let _prof_cn = crate::prof::scope("tectonics.step.connectivity");
                        connectivity.repair(g, &mut t.plate);
                        transport.sync_plate_labels(&t.plate);
                    }
                }
                for plate in &mut t.plates {
                    let spin = Spin::new(plate.omega, dt * angular_rate);
                    plate.axes = plate.axes.map(|axis| spin.apply(axis));
                }
                let _prof_hs = crate::prof::scope("tectonics.step.hotspots");
                let fade = exp(-dt / 310.);
                for (i, f) in rock.iter().enumerate() {
                    volcanic[i] = f.shield * fade;
                }
                for (i, source) in sources.iter_mut().enumerate() {
                    let center = t.hotspots[i];
                    let j = g.locate(center).0[0];
                    let omega = t.plates[t.plate[j] as usize].omega;
                    let travel = omega.cross(center).len() * dt * angular_rate;
                    let samples = (libm::ceil(travel / 0.009) as usize).clamp(1, 64);
                    for k in 0..samples {
                        let elapsed = dt * (samples - k - 1) as f64 / samples as f64;
                        let (width, power) = source.supply(myr - elapsed);
                        let location = Spin::new(omega, elapsed * angular_rate).apply(center);
                        let mut queue = VecDeque::from([g.locate(location).0[0]]);
                        stamp += 1;
                        while let Some(v) = queue.pop_front() {
                            if std::mem::replace(&mut visited[v], stamp) == stamp {
                                continue;
                            }
                            let d = (1. - location.dot(g.p[v])) / (width * width);
                            if d < 0.00065 {
                                volcanic[v] =
                                    volcanic[v].max(power * exp(-d * 8500. - elapsed / 310.));
                                queue.extend(g.near(v));
                            }
                        }
                    }
                    t.vent_phase[i] = source.phase(myr);
                }
                for (f, &v) in rock.iter_mut().zip(&volcanic) {
                    f.shield = v;
                }
                drop(_prof_hs);
                let _prof_bnd = crate::prof::scope("tectonics.step.boundaries");
                for (i, &p) in g.p.iter().enumerate() {
                    let a = t.plates[t.plate[i] as usize];
                    let continent = rock[i].continent();
                    let mut slab = 0.;
                    for j in g.near(i) {
                        if t.plate[i] == t.plate[j] {
                            continue;
                        }
                        let b = t.plates[t.plate[j] as usize];
                        let dir = (g.p[j] - p).unit();
                        let rel = (a.omega - b.omega).cross(p);
                        let c = rel.dot(dir) * effective_vigor;
                        let shear = rel.cross(dir).len() * effective_vigor;
                        let other = rock[j].continent();
                        let sub = !continent
                            && (other
                                || rock[i].age > rock[j].age
                                || (rock[i].age == rock[j].age && t.plate[i] < t.plate[j]));
                        let Some(kind) = boundary_kind(c, shear, sub) else {
                            continue;
                        };
                        let pull = match kind {
                            2 => {
                                let cell = owner[i];
                                mantle.sink[cell] += c.min(1.5)
                                    * (rock[i].age / 80.).clamp(0.1, 1.)
                                    * f64::from(g.area[i])
                                    / f64::from(mantle.mesh().area[cell])
                                    * r_km
                                    / 6371.
                                    * sqrt(n as f64 / 10242.);
                                0.
                            }
                            0 => -0.18,
                            1 if continent && other => {
                                traction.resist(t.plate[i], p, dir, rel.dot(dir));
                                0.
                            }
                            _ => 0.,
                        };
                        traction.add(t.plate[i], p, dir, pull);
                        if kind == 1 && continent && other {
                            events.contact(t.plate[i], t.plate[j], c);
                        } else if kind == 0 {
                            events.stretch(t.plate[i], -c);
                        }
                        let intensity = ((c.abs() + shear * 0.3) * 32.).clamp(1., 63.) as u8;
                        if intensity > boundary[i] & 63 {
                            boundary[i] = (kind << 6) | intensity;
                        }
                        if kind == 1 || kind == 2 {
                            rock[i].stress = rock[i].stress + dir * (c * dt * 0.012);
                            if sub {
                                edge[i] -= c * 1.6;
                                slab += c * dt * 3.;
                                let arc = g
                                    .near(j)
                                    .filter(|&k| t.plate[k] == t.plate[j])
                                    .max_by(|&u, &v| dir.dot(g.p[u]).total_cmp(&dir.dot(g.p[v])))
                                    .unwrap_or(j);
                                edge[arc] += c * 0.78;
                                t.arc[arc] = (t.arc[arc] + c as f32).min(1.);
                                // Local island-arc / continental-arc magmatism above subducting slab.
                                let cap = (34.0 - rock[arc].root).max(0.) / 34.0;
                                let d_arc =
                                    (c * dt * 0.085 * (0.35 + 0.65 * liquid_frac) * cap).min(1.8);
                                if d_arc > 0. {
                                    let old_u = rock[arc].upper_km;
                                    let add_u = 0.55 * d_arc;
                                    let new_u = old_u + add_u;
                                    rock[arc].upper_km = new_u;
                                    rock[arc].lower_km += 0.45 * d_arc;
                                    if new_u > 1e-9 {
                                        rock[arc].craton =
                                            (old_u * rock[arc].craton / new_u).clamp(0., 1.);
                                        rock[arc].felsic =
                                            ((old_u * rock[arc].felsic + add_u * 0.68) / new_u)
                                                .clamp(0., 1.);
                                    }
                                    rock[arc].strain = (rock[arc].strain + c * dt * 0.04).min(3.);
                                    rock[arc].sync_root();
                                    t.history.arc_growth_km3 += d_arc * g.area[arc] as f64 * r2_km;
                                }
                            } else {
                                edge[i] += c * if other { 2.1 } else { 1.4 };
                            }
                        } else if kind == 0 {
                            edge[i] += c * if continent { 0.76 } else { -0.81 };
                        }
                        edge[i] += shear * 0.13;
                    }
                    let remnant = rock[i].slab * exp(-dt / 45.);
                    if slab == 0. && remnant >= 1. {
                        let cell = owner[i];
                        mantle.sink[cell] += 0.12 * remnant / t.phys.transition_km.max(1.)
                            * g.area[i] as f64
                            / mantle.mesh().area[cell] as f64;
                    }
                    rock[i].slab = if slab > 0. {
                        (rock[i].slab + slab).min(t.phys.transition_km)
                    } else if remnant >= 1. {
                        remnant
                    } else {
                        0.
                    };
                }
            }
            let g = &t.mesh;
            for i in 0..n {
                let k = (dt * 0.0024).min(0.09);
                let mean =
                    g.near(i).map(|j| rock[j].uplift).sum::<f64>() / g.near(i).count() as f64;
                tmp[i] = rock[i].uplift * (1. - 0.5 * k)
                    + (mean - rock[i].uplift) * k * 7.
                    + k * (edge[i] * (6. / g.near(i).count() as f64) + volcanic[i] * heat);
            }
            for (f, &v) in rock.iter_mut().zip(&tmp) {
                f.uplift = v.clamp(-2., 3.);
            }

            // 3. Continuous mantle & core differentiation step.
            let _prof_m = crate::prof::scope("tectonics.step.mantle");
            if !feedback {
                mantle.sink.fill(0.);
            }
            let forcing = crate::mantle::MantleForcing {
                heat_mult,
                al26,
                uthk,
                core_iron_frac,
                tides,
                eccentricity: ecc,
                melt_frac,
                plate_mobility,
            };
            mantle.advance_continuous(dt, myr, forcing);
            t.history.mantle = mantle.ledger;
            t.history.activity = mantle.activity;

            if myr >= next_pole_update && plate_mobility >= 0.05 {
                heat = mantle.activity;
                let vig = activity * heat * plate_mobility;
                t.spin_per_myr = (SPEED * vig / r_km).min(0.018);
                let mut torque = [V::default(); 256];
                let mut weight = [0.; 256];
                for (i, &point) in g.p.iter().enumerate() {
                    let id = t.plate[i] as usize;
                    let a = f64::from(g.area[i]);
                    torque[id] = torque[id] + point.cross(mantle.basal[owner[i]]) * a;
                    weight[id] += a;
                }
                for (id, p) in t.plates.iter_mut().enumerate() {
                    if weight[id] == 0. || vig == 0. || !drive {
                        continue;
                    }
                    let basal = torque[id] * (1. / (weight[id] * 18.));
                    let shear = basal - p.omega * 0.16;
                    t.history.torque += shear.len() * weight[id];
                    p.omega = p.omega + shear * 0.18;
                }
                traction.balance(g, &t.plate, &mut t.plates);
                transport.invalidate();
                next_pole_update += 25.;
            }

            // 4. Magma ocean solidification, surface temperature & steam rainout.
            drop(_prof_m);
            let current_water = t.reservoir.unwrap_or(0.);
            let steam_m3 = current_water * (1.0 - liquid_frac);
            let steam_bar = (steam_m3 / surface_m2) * 0.10 * t.phys.gravity_g;
            let total_bar = (current_water / surface_m2) * 0.10 * t.phys.gravity_g;
            let steam_blanket = (steam_bar / (15.0 + steam_bar)).clamp(0., 1.);
            let tau_cool_myr = 16.0
                * libm::pow(mass_earth.max(0.05), 0.25)
                * (1.0 + 0.85 * steam_blanket)
                * (0.75 + 0.25 * heat_mult.min(3.0));
            let melt_eq = if epoch_flux > 2800. {
                ((epoch_flux - 2800.) / 3200.).clamp(0., 1.)
            } else {
                0.
            };
            melt_frac = melt_eq
                + (melt_frac - melt_eq) * exp(-dt / tau_cool_myr)
                + 0.0004 * dt * mantle.activity * al26 * exp(-myr / 20.);
            melt_frac = melt_frac.clamp(0., 1.);
            if melt_frac < 1e-4 {
                melt_frac = 0.;
            }
            if melt_frac < 0.14 {
                t.history.magma_solid_myr.get_or_insert(myr);
            }
            if melt_frac < 0.5 {
                t_solid_elapsed += dt;
            }
            let magma_warmth = 1220.0 * libm::pow(melt_frac, 0.72);
            let steam_warmth =
                340.0 * steam_blanket * (1.0 - melt_frac) * exp(-t_solid_elapsed / 32.0);
            surface_temp_c = epoch_temp + magma_warmth + steam_warmth;

            let t_cond = (100.0 + 250.0 * (total_bar / (total_bar + 25.0))).min(355.0);
            liquid_frac = if target_water_m3 <= 0. {
                0.
            } else {
                smoothstep_range(t_cond + 45.0, t_cond - 45.0, surface_temp_c)
            };
            if target_water_m3 > 0. && liquid_frac >= 0.5 {
                t.history.ocean_rainout_myr.get_or_insert(myr);
            }
            if liquid_frac > 0.1 && melt_frac < 0.2 {
                wet_myr += dt;
            }

            // 5. Archean craton keel nucleation from mantle plumes/komatiites.
            let _prof_cr = crate::prof::scope("tectonics.step.craton");
            if melt_frac < 0.75 && craton_budget_remaining > 1e-6 {
                let remaining = craton_budget_remaining;
                let hydration_boost = 0.35 + 0.65 * liquid_frac.max(0.15);
                let tau_craton = 240.0 / (hydration_boost * mantle.activity.clamp(0.4, 2.5));
                let add_vol = remaining * (1.0 - exp(-dt / tau_craton));
                let mut w_sum = 0.;
                for (i, f) in rock.iter().enumerate() {
                    let sat_cap = (1.0 - f.root / 38.0).max(0.05);
                    let wt = (anomaly[i] * 2.2 + 0.58 * primordial_felsic[i] + 0.25 * f.shield
                        - 0.12)
                        .max(0.)
                        * sat_cap
                        * g.area[i] as f64;
                    tmp[i] = wt;
                    w_sum += wt;
                }
                if w_sum > 1e-12 {
                    let scale = add_vol / w_sum;
                    let mut added_this_step = 0.;
                    for (i, f) in rock.iter_mut().enumerate() {
                        if tmp[i] <= 0. {
                            continue;
                        }
                        let d_root = tmp[i] * scale / g.area[i] as f64;
                        f.upper_km += 0.58 * d_root;
                        f.lower_km += 0.42 * d_root;
                        f.felsic = (f.felsic + d_root / 20.0).min(0.95);
                        f.sync_root();
                        let dv = d_root * g.area[i] as f64;
                        added_this_step += dv;
                        t.history.craton_growth_km3 += dv * r2_km;
                        if myr < 1800. {
                            f.craton = (f.craton + d_root / 18.0).min(1.);
                        }
                    }
                    craton_budget_remaining = (craton_budget_remaining - added_this_step).max(0.);
                }
            }

            // 6. Emergent stagnant/plume-lid -> mobile-lid plate tectonics onset.
            drop(_prof_cr);
            let water_gel_m = (current_water * liquid_frac) / surface_m2;
            let hydration = (water_gel_m / 350.0).clamp(0., 1.);
            let mean_weakness = rock
                .iter()
                .zip(&g.area)
                .map(|(f, &a)| f.weakness * a as f64)
                .sum::<f64>()
                / globe_area;
            let tau_conv = mantle.activity
                * (0.45 + 0.55 * (mantle.ledger.rms_mm_yr / 25.0).clamp(0.1, 2.5))
                * libm::pow(t.phys.gravity_g.max(0.05), 0.6)
                * libm::pow(r_km / 6371.0, 0.5);
            let buoyancy_barrier = 1.0 + 2.1 * exp(-t_solid_elapsed / 95.0);
            let mu_eff = 1.0 - 0.62 * hydration;
            let damage_factor = 1.0 - 0.22 * mean_weakness.clamp(0., 1.);
            let size_barrier = libm::pow(6371.0 / r_km.max(500.0), 0.55);
            let tau_yield = 1.06 * buoyancy_barrier * mu_eff * damage_factor * size_barrier;
            let yield_ratio = tau_conv / tau_yield.max(0.05);
            let target_mobility = if explicit_zero_solid || melt_frac > 0.35 {
                0.
            } else {
                smoothstep_range(0.88, 1.38, yield_ratio)
                    * (1.0 - smoothstep_range(0.15, 0.45, melt_frac))
            };
            plate_mobility += (target_mobility - plate_mobility) * (1.0 - exp(-dt / 75.0));
            tectonic_regime = if melt_frac >= 0.15 {
                0
            } else if plate_mobility >= 0.45 {
                3
            } else if mantle.activity >= 0.85 || plate_mobility >= 0.10 {
                2
            } else {
                1
            };
            if plate_mobility >= 0.5 {
                t.history.tectonic_onset_myr.get_or_insert(myr);
            }
        }

        let g = &t.mesh;
        anomaly[..coarse].copy_from_slice(&mantle.anomaly);
        for i in coarse..n {
            let [a, b] = g.parents[i];
            anomaly[i] = 0.5 * (anomaly[a as usize] + anomaly[b as usize]);
        }
        let thermal = |i: usize| anomaly[i] * 1800.;

        let next_sample = sample_times.get(sample_idx).copied().unwrap_or(total_myr);
        let capture = step_num == 0 || (myr - next_sample).abs() < 1e-6 || myr >= total_myr - 1e-9;
        if capture {
            let grav = sqrt(t.phys.gravity_g.max(0.05));
            let (mut sum, mut area) = (0., 0.);
            let mut craton_area = 0.;
            let mut fracture_area = 0.;
            t.history.max_root_km = 0.;
            t.history.deep_crust_km3 = 0.;
            t.history.recycled_km3 = transport.sunk * r2_km;
            t.continental_km3 = 0.;
            let adapt = if step_num == 0 {
                1.
            } else {
                1. - exp(-(myr - last_exchange) / 18.)
            };
            {
                let _prof_tx = crate::prof::scope("tectonics.capture.texture_fbm");
                rows(&mut texture, 1024, |r, values| {
                    for (j, h) in values.iter_mut().enumerate() {
                        let i = r * 1024 + j;
                        let f = rock[i];
                        let [x, y, z] = t.plates[t.plate[i] as usize]
                            .axes
                            .map(|axis| axis.dot(g.p[i]));
                        let detail = fbm(s ^ 77, V(x, y, z) * 32., 4);
                        *h = f.detail + (detail - f.detail) * adapt;
                    }
                });
            }
            for (i, f) in rock.iter_mut().enumerate() {
                f.detail = texture[i];
                let craton_calm = 1.0 - 0.72 * f.craton.clamp(0., 1.);
                texture[i] = (0.70 * f.detail + 0.30 * noise(s ^ 88, f.origin * 20.))
                    * (160.
                        + 320. * craton_calm
                        + 480. * f.uplift.abs()
                        + 380. * f.strain.min(2.0));
            }
            let _prof_airy = crate::prof::scope("tectonics.capture.airy");
            let solid_cool = (1.0 - melt_frac).clamp(0., 1.);
            for (i, &f) in rock.iter().enumerate() {
                let cell = g.area[i] as f64;
                t.history.max_root_km = t.history.max_root_km.max(f.root);
                t.continental_km3 += f.root * cell * r2_km;
                if f.craton > 0.25 {
                    craton_area += cell;
                }
                if !f.continent() && f.fracture > 0.25 {
                    fracture_area += cell;
                }
                if !f.continent() {
                    sum += f.age.min(200.) * cell;
                    area += cell;
                }
                t.stress[i] = f.stress * (1.0 + 0.65 * f.strain.min(2.0));
                t.slab[i] = f.slab as f32;
                t.shield[i] = (volcanic[i] * heat * (1. + anomaly[i] * 2.)).min(1.) as f32;
                let supported = f.root.min(20.) + 16. * libm::tanh((f.root - 20.).max(0.) / 22.);
                let root = (7. + supported + f.uplift * 3.2 - f.weakness * 1.5).clamp(4., 75.);
                t.thickness[i] = root as f32;
                let margin = sat(f.root / 21.);
                let continent = margin * margin * (3. - 2. * margin);
                let airy = -1800. - 0.69 * f.subsidence() * solid_cool * (1. - continent)
                    + (root - 7.) * (80. + 10. * f.felsic)
                    + 85. * f.craton;
                let fz = (1. - continent)
                    * f.fracture
                    * (noise(s ^ 0x5f3, f.origin * 26.) * 380. - 110.);
                t.z[i] = ((airy
                    + thermal(i)
                    + f.base * 1900.
                    + texture[i]
                    + f.uplift * 740.
                    + t.shield[i] as f64 * 1900.
                    + fz
                    - f.slab * 2.5)
                    / grav)
                    .clamp(-30000., 30000.) as f32;
            }
            t.history.fracture_area_frac = fracture_area / globe_area;
            t.basin_age_myr = sum / area.max(1e-12);
            drop(_prof_airy);
            let liquid_vol = t.reservoir.unwrap_or(0.) * liquid_frac;
            let spacing_km_apron = r_km * sqrt(4. * std::f64::consts::PI / n as f64);
            let subgrid = ((220.0 - spacing_km_apron) / 165.0).clamp(0., 1.);
            if liquid_vol > 0. && solid_cool > 0.2 && subgrid > 0.01 {
                let _prof_ap = crate::prof::scope("tectonics.capture.mckenzie_apron");
                // Sub-grid McKenzie rifted passive-margin basement apron: gently raises
                // passive ocean floor within 300 km of continental margins without
                // modifying crustal volume or active subduction trenches.
                let r2_m_f = (r_km * 1000.).powi(2);
                let datum_u =
                    crate::water::fill(&t.z, &t.mesh.area, liquid_vol / r2_m_f, t.water.level_m).0;
                let mut dist_apron = vec![f64::INFINITY; n];
                let mut pq_apron = std::collections::BinaryHeap::new();
                for i in 0..n {
                    if rock[i].continent() || rock[i].slab > 0. || t.arc[i] >= 0.15 {
                        continue;
                    }
                    let mut d0 = f64::INFINITY;
                    for j in t.mesh.near(i) {
                        if rock[j].continent() && rock[j].slab == 0. {
                            let dj = 0.5 * (t.mesh.p[i] - t.mesh.p[j]).len() * r_km;
                            if dj < d0 {
                                d0 = dj;
                            }
                        }
                    }
                    if d0.is_finite() && d0 < 300.0 {
                        dist_apron[i] = d0;
                        pq_apron.push(std::cmp::Reverse((d0.to_bits(), i)));
                    }
                }
                while let Some(std::cmp::Reverse((bits, i))) = pq_apron.pop() {
                    if bits != dist_apron[i].to_bits() {
                        continue;
                    }
                    let di = dist_apron[i];
                    if di >= 300.0 {
                        continue;
                    }
                    for j in t.mesh.near(i) {
                        if rock[j].continent() || rock[j].slab > 0. || t.arc[j] >= 0.15 {
                            continue;
                        }
                        let nd = di + (t.mesh.p[i] - t.mesh.p[j]).len() * r_km;
                        if nd < dist_apron[j] && nd < 300.0 {
                            dist_apron[j] = nd;
                            pq_apron.push(std::cmp::Reverse((nd.to_bits(), j)));
                        }
                    }
                }
                for (i, &d_km) in dist_apron.iter().enumerate() {
                    if d_km < 300.0 && !t.mesh.near(i).any(|j| rock[j].slab > 0.) {
                        let s = (1.0 - d_km / 300.0).clamp(0., 1.);
                        let ramp = s * s * (3. - 2. * s);
                        let z_apron = datum_u - 150.0 - 950.0 * (1.0 - ramp);
                        if (t.z[i] as f64) < z_apron {
                            let blend = sqrt(ramp) * subgrid * solid_cool;
                            t.z[i] += ((z_apron - t.z[i] as f64) * blend) as f32;
                        }
                    }
                }
            }
            {
                let _prof_fx = crate::prof::scope("tectonics.capture.flexure");
                flexure::apply_flexure(t, &rock, liquid_vol);
            }
            let g = &t.mesh;
            #[cfg(test)]
            t.bed.clone_from(&t.z);
            let bias = rock
                .iter()
                .zip(&g.area)
                .map(|(f, &a)| f.relief * a as f64)
                .sum::<f64>()
                / globe_area;
            t.history.remap_correction_m += bias.abs();
            t.history.mean_surface_change_m = 0.;
            for (i, f) in rock.iter_mut().enumerate() {
                f.relief -= bias;
                t.z[i] += f.relief as f32;
                t.history.mean_surface_change_m += f.relief.abs() * g.area[i] as f64 / globe_area;
            }
            {
                let _prof_gm = crate::prof::scope("tectonics.capture.grade_margins");
                t.grade_margins(wet_myr);
            }
            t.epoch = [epoch_flux, epoch_temp];
            {
                let _prof_eq = crate::prof::scope("tectonics.capture.equilibrate");
                t.equilibrate_with_steam(surface_temp_c, myr - last_exchange, liquid_frac);
            }
            let b = t.water;
            if b.total_m3 > 0. {
                let residual = (b.total_m3 - b.accounted_m3()).abs();
                t.history.water_residual = t.history.water_residual.max(residual / b.total_m3);
            }
            for (i, soil) in surface.soil.iter_mut().enumerate() {
                *soil = rock[i].soil;
            }
            let liquid_budget = t.reservoir.unwrap_or(0.) * liquid_frac;
            let temp_offset_c = surface_temp_c - epoch_temp;
            {
                let _prof_sa = crate::prof::scope("tectonics.capture.surface_advance");
                surface.advance(
                    w,
                    &t.phys,
                    mantle.mesh(),
                    &t.z[..coarse],
                    liquid_budget,
                    total_myr - last_exchange,
                    total_myr - myr,
                    temp_offset_c,
                    &mut t.history,
                    &mut t.recent,
                );
            }
            last_exchange = myr;
            for i in 0..coarse {
                tmp[i] = surface.relief[i] * mantle.mesh().area[i] as f64 / support[i];
                texture[i] = surface.soil[i] - rock[i].soil;
            }
            for i in coarse..n {
                let [a, b] = t.mesh.parents[i].map(|p| p as usize);
                tmp[i] = 0.5 * (tmp[a] + tmp[b]);
                texture[i] = 0.5 * (texture[a] + texture[b]);
            }
            for (i, f) in rock.iter_mut().enumerate() {
                f.relief += tmp[i];
                f.soil = (f.soil + texture[i]).max(0.);
            }

            // Update live continuous-timeline snapshot on Planet and History.
            t.melt_frac = melt_frac;
            t.liquid_frac = liquid_frac;
            t.core_progress = mantle.core_progress;
            t.plate_mobility = plate_mobility;
            t.tectonic_regime = tectonic_regime;
            t.surface_temp_c = surface_temp_c;
            t.impacts_so_far = impacts_so_far;
            t.last_strike = last_strike;
            t.history.melt_frac = melt_frac;
            t.history.liquid_frac = liquid_frac;
            t.history.core_progress = mantle.core_progress;
            t.history.plate_mobility = plate_mobility;
            t.history.tectonic_regime = tectonic_regime;
            t.history.craton_area_frac = craton_area / globe_area;

            if let Some(send) = t.observer {
                let _prof_obs = crate::prof::scope("tectonics.capture.observer_pack");
                t.thermal = mantle.texture();
                t.environment = mantle.surface(&surface);
                let mut data = Vec::with_capacity(n * 6);
                for i in 0..n {
                    data.extend((libm::roundf(t.z[i]) as i16).to_le_bytes());
                    let stress = if t.slab[i] > 0. {
                        128 + ((t.slab[i] / t.phys.transition_km as f32 * 63.) as u8).max(1)
                    } else {
                        boundary[i]
                    };
                    data.extend([
                        t.thickness[i] as u8,
                        t.plate[i],
                        stress,
                        (rock[i].age / 5.) as u8,
                    ]);
                }
                send(t, myr, &data);
            }
            sample_idx += 1;
        }
        if myr >= total_myr - 1e-9 && step_num > 0 {
            if let Some(last) = t.recent.last().copied() {
                let max = t.recent.iter().map(|p| p.frozen_m3).fold(0., f64::max);
                for record in &mut t.recent {
                    record.ice = if w.get("climate.glacial_intensity") == 0. {
                        0.
                    } else {
                        ((record.frozen_m3 - last.frozen_m3) / (max - last.frozen_m3).max(1.))
                            .clamp(0., 1.)
                    };
                }
            }
            t.regional_history = std::mem::take(&mut surface.archive);
            t.inheritance[..coarse].copy_from_slice(&surface.inheritance());
            for i in coarse..n {
                let [a, b] = t.mesh.parents[i];
                t.inheritance[i] = 0.5 * (t.inheritance[a as usize] + t.inheritance[b as usize]);
            }
            break;
        }
        if total_myr <= 0. {
            break;
        }
        step_num += 1;
    }
}
// One synchronous majority pass followed by deterministic island pruning.
fn clean(g: &Globe, src: &mut [u8], dst: &mut [u8]) {
    rows(dst, 2048, |row, chunk| {
        let base = row * 2048;
        for (col, out) in chunk.iter_mut().enumerate() {
            let i = base + col;
            let id = src[i];
            *out = id;
            let mut candidate = id;
            let mut votes = 0;
            for j in g.near(i) {
                if votes == 0 {
                    candidate = src[j];
                }
                if candidate == src[j] {
                    votes += 1
                } else {
                    votes -= 1
                }
            }
            if candidate != id
                && votes > 0
                && g.near(i).filter(|&j| src[j] == candidate).count() > g.near(i).count() / 2
            {
                *out = candidate;
            }
        }
    });
    prune(g, dst);
}
fn prune(g: &Globe, dst: &mut [u8]) {
    // An in-place join guarantees a pair. Subsequent isolated vertices
    // cannot undo the pair by simultaneously exchanging owners.
    for i in 0..dst.len() {
        if !g.near(i).any(|j| dst[j] == dst[i]) {
            dst[i] = g
                .near(i)
                .map(|j| dst[j])
                .max_by_key(|&a| g.near(i).filter(|&j| dst[j] == a).count())
                .unwrap();
        }
    }
}
fn geology(w: &World, t: &mut Planet) {
    let _prof = crate::prof::scope("geology.total");
    for (i, &p) in t.mesh.p.iter().enumerate() {
        let stress = t.stress[i];
        let f = sat(stress.len() * 0.1);
        let province = if t.z[i] < -1500. {
            4
        } else if t.slab[i] > 0. {
            3
        } else if f > 0.15 {
            1
        } else if t.z[i] < 600. {
            2
        } else {
            0
        };
        let dir = (stress + p.cross(Z) * 0.4).unit();
        t.fold.push(Fold {
            axis: dir.cross(p) * 0.8 + X * 0.2,
            dip: dir * 5. + Y * 9.,
            amplitude: (15. + f * 180.) * w.get("geology.folding"),
            fault: f * 60.,
            province,
            eras: STACKS[province as usize],
        })
    }
}
fn climate(w: &World, t: &mut Planet) {
    let _prof_setup = crate::prof::scope("climate.setup");
    let g = &t.mesh;
    let n = g.p.len();
    let c = &t.phys;
    let tilt = c.season_factor;
    let peak = t.recent.iter().map(|p| p.ice).fold(0., f64::max);
    let glacial = if t.recent.is_empty() { 1. } else { peak }
        * w.get("climate.glacial_intensity")
        * (0.7 + tilt * 0.25 + w.get("orbit.eccentricity") * 3.);
    t.lowstand = 0.;
    let mut up = vec![[0f32; 6]; n];
    let mut mid = vec![0; n];
    let mut jet = vec![0; n];
    let mut lift = vec![0.; n];
    let mut descent = vec![0.; n];

    let spacing_km = c.radius_km * sqrt(4. * std::f64::consts::PI / n as f64);
    let moisture_scale = libm::pow((223.0 / spacing_km).clamp(1.0, 4.0), 0.38) as f32;
    let mut conv = vec![0.; n];
    let recycling = w.get("climate.evapotranspiration_recycle") as f32;
    // Air follows the sea surface. Bathymetric gradients cannot lift
    // vapour or block a wind before it reaches the coast.
    let surface = |i: usize| t.z[i].max(0.);
    for (i, &p) in g.p.iter().enumerate() {
        let lat = asin(p.2);
        let band = lat.abs() * 2. * c.wind_cells;
        let east = Z.cross(p).unit();
        let north = p.cross(east);
        let mut wind = east * (-sin(band)) + north * (0.32 * cos(band) * lat.signum());
        let mut total = 0.;
        for j in g.near(i) {
            let delta = (g.p[j] - p).unit();
            let slope = (surface(j) - surface(i)) as f64 / 5000.;
            let froude = wind.len() / (0.05 + 4. * slope.max(0.));
            wind = wind
                - delta
                    * (wind.dot(delta).max(0.) * (1. - froude).max(0.) * 0.9
                        + slope * 0.18
                        + if t.z[j] < 0. { 0.035 } else { 0. });
        }
        t.wind[i] = wind.unit();
        t.mid[i] = (wind + east * 0.18).unit();
        t.jet[i] = east * (1. + sin(band) * sin(band) * 2.) - north * wind.dot(north);
        let upstream = |v: V| {
            g.near(i)
                .min_by(|&a, &b| v.dot(g.p[a]).total_cmp(&v.dot(g.p[b])))
                .unwrap()
        };
        mid[i] = upstream(t.mid[i]);
        jet[i] = upstream(t.jet[i]);
        conv[i] = ((0.045 + 0.07 * exp(-lat * lat * 22.)) as f32) / moisture_scale;
        for (k, j) in g.near(i).enumerate() {
            let weight = t.wind[i].dot((p - g.p[j]).unit()).max(0.);
            up[i][k] = (weight * weight) as f32;
            total += up[i][k]
        }
        for a in &mut up[i] {
            *a /= total.max(0.0001)
        }
    }
    for i in 0..n {
        for (k, j) in g.near(i).enumerate() {
            let dz = surface(i) - surface(j);
            lift[i] += up[i][k] * dz.max(0.);
            descent[i] += up[i][k] * (-dz).max(0.);
        }
    }
    #[derive(Copy, Clone, Default)]
    struct Air {
        vapor: f32,
        cloud: f32,
        thermal: f32,
        rain: f32,
    }
    let mut air = vec![Air::default(); n];
    let mut future = air.clone();
    let mut cap = vec![0f32; n];
    let mut next = cap.clone();
    // Geometry is immutable during both climate solves.
    for i in 0..n {
        conv[i] = (conv[i] + lift[i] * 0.00024).min(0.92);
        lift[i] = 1. + 0.00065 * lift[i] * c.gravity_g as f32;
        descent[i] = 1. + descent[i] * 0.004;
    }
    drop(_prof_setup);
    for lgm in [true, false] {
        let _prof_jac = crate::prof::scope(if lgm {
            "climate.jacobi_lgm"
        } else {
            "climate.jacobi_present"
        });
        let sea = if lgm { t.lowstand as f32 } else { 0. };
        for (i, &p) in g.p.iter().enumerate() {
            let land = t.z[i] > sea;
            let season = tilt * p.2.abs() * if land { 26. } else { 7. } / sqrt(c.density.max(0.1));
            let temp = c.mean_temp_c + (0.30 - p.2 * p.2) * c.thermal_gradient
                - (t.z[i] - sea).max(0.) as f64 * 0.0065 * c.gravity_g
                - if lgm { 6. * glacial } else { 0. };
            t.temp[i] = temp as f32;
            t.summer[i] = (temp + season) as f32;
            t.winter[i] = (temp - season) as f32;
            cap[i] = exp((temp * 0.045).clamp(-5., 2.)) as f32;
            air[i] = Air {
                thermal: t.temp[i],
                vapor: if land { 0. } else { cap[i] },
                ..Air::default()
            };
        }
        // Longer integration is a stricter convergence check. Keep a
        // hard upper bound for very dry or unusually long flow paths.
        let (limit, tolerance) = if t.preview {
            (24, 1.)
        } else if w.solver(3) == ALTERNATES[3] {
            (208, 0.005)
        } else {
            (132, 0.1)
        };
        for step in 1..=limit {
            // Jacobi update. Each chunk writes disjoint cells, keeping the
            // neighbour summation order identical in both WASM builds.
            const CHUNK: usize = 2048;
            rows(&mut future, CHUNK, |chunk, out| {
                for (offset, cell) in out.iter_mut().enumerate() {
                    let i = chunk * CHUNK + offset;
                    let mut vapor = 0.;
                    for (k, j) in g.near(i).enumerate() {
                        vapor += up[i][k] * air[j].vapor;
                    }
                    cell.thermal = 0.82 * air[jet[i]].thermal + 0.18 * t.temp[i];
                    let lifted = vapor * conv[i];
                    let saturation = cap[i] / lift[i];
                    let condensed = (vapor - saturation).max(lifted * 0.91);
                    let total = air[mid[i]].cloud / descent[i] + condensed;
                    // A finite fallout rate spreads a high condensate load
                    // downwind. Carry unfallen cloud to the next cell.
                    let available = (total - 0.002).max(0.);
                    let rain = available * (0.2 + 0.52 / (1. + available));
                    cell.cloud = total - rain;
                    // A depression is only potential storage. Assuming
                    // every pit evaporates as a lake supplies moisture to
                    // dry basins before their water balance is known.
                    cell.vapor = if t.z[i] <= sea {
                        cap[i]
                    } else {
                        (vapor - condensed + rain * recycling + cap[i] * 0.004).clamp(0., cap[i])
                    };
                    cell.rain = rain * (10300. * moisture_scale) + 40. * cap[i];
                }
            });
            std::mem::swap(&mut air, &mut future);
            if step >= 16 && step % 4 == 0 {
                let mut residual = 0.;
                for (a, b) in air.iter().zip(&future) {
                    residual += (a.rain - b.rain).abs() as f64
                        + 10300. * ((a.vapor - b.vapor).abs() + (a.cloud - b.cloud).abs()) as f64;
                }
                t.climate_convergence[usize::from(!lgm)] = (step, residual / n as f64);
                if residual < tolerance * n as f64 {
                    break;
                }
            }
        }
        for (i, cell) in air.iter().enumerate() {
            let shift = (cell.thermal - t.temp[i]) * 0.1;
            t.temp[i] += shift;
            t.summer[i] += shift;
            t.winter[i] += shift;
            t.cloud[i] = (cell.cloud * 6.).min(1.);
            t.vapor[i] = cell.vapor;
            t.rain[i] = cell.rain;
        }
        if lgm {
            drop(_prof_jac);
            let _prof_ice = crate::prof::scope("climate.ice_flow");
            t.lgm_rain.clone_from(&t.rain);
            t.lgm_cloud.clone_from(&t.cloud);
            for i in 0..n {
                if t.temp[i] < 0. && t.z[i] > sea {
                    t.ice[i] = (-t.temp[i] * 75. + t.rain[i] * 1.4).min(3600.) * glacial as f32
                }
            }
            for _ in 0..10 {
                next.copy_from_slice(&t.ice);
                for i in 0..n {
                    if t.ice[i] == 0. {
                        continue;
                    }
                    for j in g.near(i) {
                        let dz = (t.z[i] + t.ice[i] - t.z[j] - t.ice[j]).max(0.);
                        let flux =
                            (dz * 0.018 * libm::powf(t.ice[i] / 1500., 5.)).min(t.ice[i] * 0.1);
                        next[i] -= flux;
                        next[j] += flux;
                        t.velocity[i] += flux * 0.1;
                    }
                }
                std::mem::swap(&mut next, &mut t.ice)
            }
        }
    }
    if t.reservoir.is_some() {
        let _prof_gb = crate::prof::scope("climate.glacial_budget");
        t.glacial_budget();
        if t.water.total_m3 == 0. {
            t.rain.fill(0.);
            t.cloud.fill(0.);
            t.lgm_rain.fill(0.);
            t.lgm_cloud.fill(0.);
            t.vapor.fill(0.);
        }
    }
}
// Weighted least squares on the spherical one-ring. Limit the slope so
// extrapolated values stay within that vertex's local relief range.
fn tangent_planes(g: &Globe, z: &[f32]) -> Vec<[f32; 4]> {
    let mut planes = vec![[0.; 4]; z.len()];
    rows(&mut planes, 256, |row, chunk| {
        for (col, out) in chunk.iter_mut().enumerate() {
            let i = row * 256 + col;
            let p = g.p[i];
            let east = if p.2.abs() < 0.9 {
                Z.cross(p)
            } else {
                X.cross(p)
            }
            .unit();
            let north = p.cross(east);
            let (mut a, mut b, mut c, mut u, mut v) = (0., 0., 0., 0., 0.);
            let (mut lo, mut hi, mut shortest) = (0f64, 0f64, 1f64);
            for j in g.near(i) {
                let d = g.p[j] - p;
                let dh = (z[j] - z[i]) as f64;
                lo = lo.min(dh);
                hi = hi.max(dh);
                shortest = shortest.min(d.dot(d));
                let x = d.dot(east);
                let y = d.dot(north);
                a += x * x;
                b += x * y;
                c += y * y;
                u += x * dh;
                v += y * dh;
            }
            let gradient = (east * (u * c - v * b) + north * (v * a - u * b))
                * (1. / (a * c - b * b).max(1e-25));
            let support = shortest * 1.96;
            let limit = hi.min(-lo) * 2.;
            let slope = gradient * (limit / (sqrt(support) * gradient.len()).max(1e-15)).min(1.);
            *out = [
                slope.0 as f32,
                slope.1 as f32,
                slope.2 as f32,
                (1. / support) as f32,
            ];
        }
    });
    planes
}
// Do not turn a freely draining slope into a field of isolated pits.
// Resolve from low to high on the parent bed. Leave a small fraction of
// the fall along at least one original downslope edge. The choice of that
// edge responds to the new terrain. Inherited pits have no such constraint.
fn grade_detail(g: &Globe, bed: &[f32], z: &mut [f32], fixed: &[bool]) {
    let mut order: Vec<_> = (0..bed.len())
        .filter(|&i| bed[i] > 0. && !fixed[i])
        .collect();
    order.sort_unstable_by(|&a, &b| bed[a].total_cmp(&bed[b]));
    for i in order {
        let minimum = g
            .near(i)
            .filter(|&j| bed[j] < bed[i])
            .map(|j| z[j] + 0.12 * (bed[i] - bed[j]))
            .fold(f32::INFINITY, f32::min);
        if minimum.is_finite() {
            z[i] = z[i].max(minimum);
        }
    }
}
fn drainage(w: &World, t: &mut Planet) {
    // The finer relief also moves existing vertices. Cache the original
    // climate surface before any refinement for climate-only edits.
    t.coarse_coast = Some((t.z.clone(), t.water));
    let g = &mut t.mesh;
    if !t.preview {
        let _prof_ref = crate::prof::scope("drainage.refine");
        let start = g.p.len();
        g.refine();
        let mut original = t.z.clone();
        original.reserve(g.parents.len() - start);
        for &[a, b] in &g.parents[start..] {
            let (a, b) = (a as usize, b as usize);
            original.push((t.z[a] + t.z[b]) * 0.5);
            macro_rules! interp{($($f:ident),*)=>{$(t.$f.push((t.$f[a]+t.$f[b])*0.5);)*}}
            interp!(
                z,
                rain,
                temp,
                summer,
                winter,
                ice,
                velocity,
                wind,
                stress,
                slab,
                thickness,
                cloud,
                lgm_rain,
                lgm_cloud,
                mid,
                jet,
                vapor,
                shield,
                arc,
                inheritance
            );
            let mid = t.z.len() - 1;
            let stress = (t.stress[a].len() + t.stress[b].len()).min(4.);
            let scarp = if t.plate[a] != t.plate[b] {
                (t.z[a] - t.z[b]).abs().min(1600.) * 0.14
            } else {
                0.
            };
            let relief = (t.z[a] - t.z[b]).abs().min(1400.) * 0.034 * stress as f32;
            t.z[mid] += scarp + relief + 340. * t.arc[mid] * t.arc[mid] + 140. * t.shield[mid];
            t.plate.push(t.plate[a]);
            let mut f = t.fold[a];
            let h = t.fold[b];
            f.axis = (f.axis + h.axis) * 0.5;
            f.dip = (f.dip + h.dip) * 0.5;
            f.amplitude = (f.amplitude + h.amplitude) * 0.5;
            f.fault = (f.fault + h.fault) * 0.5;
            t.fold.push(f);
        }
        // Sample a continuous, shorter wavelength band across the entire
        // refined mesh. Perturbing only inserted vertices leaves a lattice
        // of untouched ridges. Preserve the datum in isolated depressions.
        let frequency = t.phys.radius_km / 86.;
        let relief_seed = t.seed ^ 0x3c9d18;
        // Keep the beds of enclosed seas and their adjacent midpoints.
        // On exposed banks limit the perturbation to preserve clearance.
        let mut bank = t.storage.isolated.clone();
        bank.resize(start, false);
        let mut fixed: Vec<_> = bank
            .iter()
            .zip(&original)
            .map(|(&isolated, &z)| isolated && z <= 0.)
            .collect();
        for edge in &g.parents[start..] {
            let [a, b] = edge.map(|j| j as usize);
            fixed.push(fixed[a] || fixed[b]);
            bank.push(bank[a] && bank[b]);
        }
        for (i, z) in t.z.iter_mut().enumerate() {
            if fixed[i] {
                continue;
            }
            let relief = 18. + 0.10 * z.abs().min(1700.) + 55. * t.stress[i].len().min(2.) as f32;
            let change = relief * fbm(relief_seed, g.p[i] * frequency, 2) as f32;
            *z += if bank[i] {
                change.clamp(-0.5 * z.abs(), 0.5 * z.abs())
            } else {
                change
            };
        }
        grade_detail(g, &original, &mut t.z, &fixed);
    }
    let (flow, evap) = {
        let _prof_rw = crate::prof::scope("drainage.route_water");
        t.route_water(w.clock().solid)
    };
    let g = &t.mesh;
    let n = g.p.len();
    let r = t.phys.radius_km * 1000.;
    let _prof_at = crate::prof::scope("drainage.ash_tangent");
    t.ash = disperse(g, &t.wind, &t.arc, &t.shield);
    t.surface = tangent_planes(g, &t.z);
    drop(_prof_at);
    // After evaporative sinks have been resolved, every nonterminal edge
    // descends exactly one rank. This total order is independent of request order.
    let mut receiving_level = vec![0.; n];
    t.drainage_rank.resize(n, 0);
    t.drainage_rank.fill(0);
    for &i in &flow.order {
        let j = flow.receiver[i];
        if i != j {
            t.drainage_rank[i] = t.drainage_rank[j] + 1;
            // A spill out of one lake is controlled from below by the
            // next lake, never by the upstream reservoir's higher head.
            receiving_level[i] = if t.inland(j) {
                t.z[j] + t.lake[j]
            } else {
                receiving_level[j]
            };
        }
    }
    let dinf_dir = flow.dinf_dir;
    t.receiver = flow.receiver;
    // One connected polyline network for both the globe and the watershed.
    // Use the dominant upstream branch for the tangent at a confluence.
    let mut reaches = std::mem::take(&mut t.reaches);
    reaches.clear();
    let _prof_reach = crate::prof::scope("drainage.reaches");
    let mut upstream: Vec<usize> = (0..n).collect();
    for (i, &j) in t.receiver.iter().enumerate() {
        if i != j && (upstream[j] == j || t.q[i] > t.q[upstream[j]]) {
            upstream[j] = i;
        }
    }
    // The flow graph determines connectivity and discharge. Solve the
    // exposed centreline on the sphere using shared, movable confluences.
    // Keep storage and ocean nodes exact so every tributary has one head.
    let g = &t.mesh;
    let relief_seed = seed(
        w.seed_override.get(&1).unwrap_or(&w.master_seed),
        "2",
        &[t.phys.levels[0] as u32],
    );
    let dx = t.phys.spacing[0] * if t.preview { 4. } else { 1. };
    let valley = |p: V, basin: u32| -> Option<f64> {
        let (tri, w) = g.locate(p);
        let mut support = 0.;
        for (v, a) in tri.into_iter().zip(w) {
            if t.basin[v] == basin {
                support += a;
            }
        }
        if support < 0.5 {
            return None;
        }
        let h = t.elevation(p, tri);
        if h <= 0.
            || t.storage(tri, w)
                .is_some_and(|s| s.margin > 0. && s.level > h)
        {
            return None;
        }
        if t.fold.is_empty() {
            return Some(h as f64);
        }
        let (fold, province) = t.fold_at(p, tri, w);
        let hard = strata((fold as f32 + h) as f64, province).k as f32;
        Some(
            h as f64
                + dx * 0.18
                    * crate::tile::amplitude(h) as f64
                    * crate::tile::relief(relief_seed, p, r / dx, hard) as f64,
        )
    };
    let mut path = g.p.clone();
    let mut changes = Vec::new();
    let active: Vec<_> = (0..n)
        .filter(|&i| t.q[i] >= 250. && t.receiver[i] != i && t.z[i] > 0. && !t.inland(i))
        .collect();
    // Synchronous transverse fits let a bend relax across multiple links.
    // The trust region around the original site prevents crossing a divide
    // or inverting a pair of neighbouring controls.
    for sweep in 0..4 {
        changes.clear();
        for &i in &active {
            let j = t.receiver[i];
            let k = upstream[i];
            let origin = g.p[i];
            let length = (g.p[j] - origin).len();
            let graph_along = path[j] - path[k];
            let along = if let Some(&d) = dinf_dir.get(i).filter(|d| d.len() > 0.5) {
                graph_along * 0.55 + d * (length * 0.90)
            } else {
                graph_along
            };
            let side = origin.cross(along).unit();
            let middle = if k == i {
                origin
            } else {
                (path[j] + path[k]) * 0.5
            };
            let span = if k == i { 0.25 } else { 0.42 };
            let mut weight = 0.;
            let mut offset = 0.;
            let z = valley(origin, t.basin[i]).unwrap_or(t.z[i] as f64);
            for s in -5..=5 {
                let d = s as f64 * length * span / 5.;
                let candidate = (origin + side * d).unit();
                let Some(bed) = valley(candidate, t.basin[i]) else {
                    continue;
                };
                let bend = (candidate - middle).dot(side) / length;
                let rise = ((bed - z) / dx).clamp(-0.45, 0.45);
                let cost = rise + 0.38 * bend * bend + 0.16 * (d / length).powi(2);
                let w = exp(-19. * cost);
                weight += w;
                offset += w * d;
            }
            if weight > 0. {
                let target = (origin + side * (offset / weight)).unit();
                let point = if sweep == 0 {
                    target
                } else {
                    (path[i] * 0.4 + target * 0.6).unit()
                };
                if valley(point, t.basin[i]).is_some() {
                    changes.push((i, point));
                }
            }
        }
        for &(i, pt) in &changes {
            path[i] = pt;
        }
    }
    let tangent = |i: usize| {
        let base = (path[t.receiver[i]] - path[upstream[i]]) * 0.5;
        if let Some(&d) = dinf_dir.get(i).filter(|d| d.len() > 0.5) {
            let len = (path[t.receiver[i]] - path[i]).len();
            base * 0.55 + d * (len * 0.45)
        } else {
            base
        }
    };
    for (i, &j) in t.receiver.iter().enumerate() {
        let outflow = (t.q[i] - evap[i]).max(0.);
        if i == j
            || t.z[i] <= 0.
            || outflow < 250.
            || (t.inland(i)
                && (t.salt[i]
                    || (t.inland(j) && (t.z[i] + t.lake[i] - t.z[j] - t.lake[j]).abs() < 0.002)))
        {
            continue;
        }
        let (a, b) = (path[i], path[j]);
        let mut prev = a;
        let normal = a.cross(b).unit();
        let length = (b - a).len();
        let grade = (t.z[i] - t.z[j]).abs() as f64 / (r * length);
        let radius = (length * 0.12).min(3500. / r) / (1. + grade * 100.);
        let end = if upstream[j] == i { tangent(j) } else { b - a };
        let curve = |u: f64| {
            let v = 1. - u;
            (a * (v * v * (1. + 2. * u)) + b * (u * u * (1. + 2. * v)) + tangent(i) * (u * v * v)
                - end * (u * u * v))
                .unit()
        };
        // Fit three off-mesh valley sections and interpolate their offsets
        // continuously. The envelope vanishes with zero endpoint derivative.
        let shifts = [0.25, 0.5, 0.75].map(|u| {
            let p = curve(u);
            let Some(bed) = valley(p, t.basin[i]) else {
                return 0.;
            };
            let mut sum = 1.;
            let mut shift = 0.;
            for d in [-1., -0.5, 0.5, 1.] {
                if let Some(h) = valley((p + normal * (d * radius)).unit(), t.basin[i]) {
                    let w = exp(((bed - h) * 15. / dx).clamp(-8., 8.) - d * d);
                    sum += w;
                    shift += w * d;
                }
            }
            radius * shift / sum
        });
        for k in 1..=10 {
            let u = k as f64 / 10.;
            let v = 1. - u;
            let next = if k == 10 {
                b
            } else {
                let bend = shifts[0] * v * v + 2. * u * v * shifts[1] + u * u * shifts[2];
                (curve(u) + normal * (bend * 16. * u * u * v * v)).unit()
            };
            reaches.push((prev, next, outflow, receiving_level[i]));
            prev = next;
        }
    }
    t.reaches = reaches;
    t.cube = ocean_frame(t);
}

/// Multi-source wavefront approximates spherical clearance in mesh edges.
/// Rank Fibonacci orientations by worst corner, using depth to break ties.
fn ocean_frame(t: &Planet) -> planet_topology::Rotation {
    use planet_topology::Rotation;
    let mut distance = vec![u16::MAX; t.z.len()];
    let mut queue = VecDeque::new();
    for (i, d) in distance.iter_mut().enumerate() {
        if t.z[i] >= 0. || t.q[i] > 500. {
            *d = 0;
            queue.push_back(i);
        }
    }
    if queue.len() == distance.len() || t.water.total_m3 == 0. {
        return Rotation::default();
    }
    while let Some(i) = queue.pop_front() {
        for j in t.mesh.near(i) {
            if distance[j] == u16::MAX {
                distance[j] = distance[i] + 1;
                queue.push_back(j);
            }
        }
    }
    let mut best = Rotation::default();
    let mut score = f64::NEG_INFINITY;
    for i in 0..768 {
        let z = (i as f64 + 0.5) / 768.;
        let lon = i as f64 * 2.399963229728653;
        let radius = sqrt(1. - z * z);
        let c = V(radius * cos(lon), radius * sin(lon), z);
        let east = Z.cross(c).unit();
        for j in 0..16 {
            let angle = j as f64 * std::f64::consts::FRAC_PI_2 / 16.;
            let a = east * cos(angle) + c.cross(east) * sin(angle);
            let candidate = Rotation([a, c.cross(a), c]);
            let mut worst = f64::INFINITY;
            for corner in candidate.corners() {
                let (tri, w) = t.mesh.locate(corner);
                let mut depth = 0.;
                let mut clearance = 0.;
                for k in 0..3 {
                    depth -= w[k] * t.z[tri[k]] as f64;
                    clearance += w[k] * distance[tri[k]] as f64;
                }
                worst = worst.min(if depth < 500. {
                    depth / 500. - 1.
                } else {
                    clearance + depth.min(10000.) / 10000.
                });
                if worst <= score {
                    break;
                }
            }
            if worst > score {
                best = candidate;
                score = worst;
            }
        }
    }
    best
}
#[cfg(test)]
mod tests {
    use super::*;
    #[test]
    fn extremes_remain_finite() {
        for high in [false, true] {
            let mut w = World::parse(r#"{"schema_version":2,"master_seed":"limits"}"#).unwrap();
            for p in PARAMS {
                w.overrides
                    .insert(p.key.to_string(), if high { p.max } else { p.min });
            }
            let t = Planet::build(&w, true);
            for f in [&t.z, &t.temp, &t.ice, &t.q, &t.rain] {
                assert!(f.iter().all(|v| v.is_finite()));
            }
            assert!(t.water.level_m.is_finite());
            if !high {
                assert_eq!(t.water.total_m3, 0.);
                assert!(t.rain.iter().chain(&t.ice).all(|v| *v == 0.));
            }
        }
    }
    #[test]
    fn planet() {
        let w = World::parse(r#"{"schema_version":1,"master_seed":"atlas"}"#).unwrap();
        for preview in [true, false] {
            let start = std::time::Instant::now();
            let mut t = Planet::new(&w, preview);

            thread_local! {static COUNT:std::cell::Cell<usize>=const{std::cell::Cell::new(0)};}
            if !preview {
                t.observer = Some(|_, _, bytes| {
                    COUNT.with(|n| n.set(n.get() + bytes.len()));
                });
            }
            for s in &GLOBAL {
                let now = std::time::Instant::now();
                s.run(&w, &mut t);
                println!("{} {:?}", s.id(), now.elapsed());
            }
            if !preview {
                let captured = COUNT.with(|n| n.get());
                assert_eq!(captured, 163842 * 6 * 100);
                assert!(captured < 100_000_000);
            }
            println!("total {:?}", start.elapsed());
            assert_eq!(t.z.len(), if preview { 10242 } else { 655362 });
            assert!(t.q.iter().all(|v| v.is_finite() && *v >= 0.));
            assert!(t.q.iter().any(|&v| v > 100.));
            for (i, &j) in t.receiver.iter().enumerate() {
                assert!(i == j || t.drainage_rank[i] > t.drainage_rank[j]);
            }
            assert!(t.ice.iter().any(|&v| v > 5.));
            // Coverage responds to basin evolution and glaciation. Mass
            // rather than the present wet fraction is invariant.
            let wet = t.z.iter().filter(|&&v| v < 0.).count() as f64 / t.z.len() as f64;
            assert!((wet - t.water.coverage).abs() < 0.02);
            assert!(t.water.coverage > 0.4 && t.water.coverage < 0.92);
            assert!(t.lowstand < 0.);
            let r2 = (t.phys.radius_km * 1000.).powi(2);
            let mut lakes = 0.;
            let mut ocean = 0.;
            for (i, &z) in t.z.iter().enumerate() {
                let area = r2 * t.mesh.area[i] as f64;
                if z > 0. {
                    lakes += area * t.lake[i] as f64;
                } else {
                    ocean -= area * z as f64;
                }
            }
            assert!(lakes > 0.);
            assert!((lakes / t.water.lake_m3 - 1.).abs() < 1e-8);
            assert!((ocean / t.water.ocean_m3 - 1.).abs() < 1e-6);
            let mut last = t.water.ocean_m3;
            assert_eq!(t.cycle.len(), 12);
            for b in &t.cycle {
                assert!(b.ocean_m3 <= last);
                assert!((b.accounted_m3() / t.water.total_m3 - 1.).abs() < 1e-10);
                last = b.ocean_m3;
            }
        }
    }
}
#[cfg(test)]
mod fixtures {
    use super::*;
    fn setup() -> (World, Planet) {
        let w = World::parse(r#"{"schema_version":1,"master_seed":"fixture"}"#).unwrap();
        let p = Planet::new(&w, true);
        (w, p)
    }
    #[test]
    fn recycling() {
        let (mut w, mut dry) = setup();
        tectonics(&w, &mut dry);
        let mut wet = Planet::new(&w, true);
        wet.z.clone_from(&dry.z);
        climate(&w, &mut wet);
        w.overrides
            .insert("climate.evapotranspiration_recycle".into(), 0.);
        climate(&w, &mut dry);
        drainage(&w, &mut wet);
        drainage(&w, &mut dry);
        let discharge = |p: &Planet| {
            p.q.iter()
                .enumerate()
                .filter(|(i, _)| p.z[*i] > 0.)
                .map(|(_, q)| q)
                .sum::<f32>()
        };
        assert!(discharge(&wet) > discharge(&dry));
        assert!(wet.cloud.iter().any(|&v| v > 0.3));
    }
    #[test]
    fn history_and_cleanup() {
        let (w, mut t) = setup();
        t.observer = Some(|p, _, data| {
            assert_eq!(data.len(), p.mesh.p.len() * 6);
            assert!(data.len() * 100 < 100_000_000);
        });
        tectonics(&w, &mut t);
        assert!(t.slab.iter().any(|&l| l > 0.));
        assert!((0..t.z.len()).all(|i| t.mesh.near(i).any(|j| t.plate[j] == t.plate[i])));
    }
    #[test]
    fn submerged_ridges_do_not_lift_air() {
        let (w, mut uniform) = setup();
        let (_, mut ridge) = setup();
        for (i, p) in uniform.mesh.p.iter().enumerate() {
            uniform.z[i] = if p.0 > 0. { 50. } else { -4000. };
            ridge.z[i] = if p.0 <= 0. && p.0 > -0.15 {
                -10.
            } else {
                uniform.z[i]
            };
        }
        climate(&w, &mut uniform);
        climate(&w, &mut ridge);
        assert_eq!(uniform.rain, ridge.rain);
        assert_eq!(uniform.lgm_rain, ridge.lgm_rain);
        assert!(ridge
            .climate_convergence
            .iter()
            .all(|&(n, r)| n > 0 && r.is_finite()));
    }

    #[test]
    fn refinement_keeps_an_exit_on_sloping_land() {
        let g = Globe::new(3);
        let bed: Vec<_> = g.p.iter().map(|p| (p.2 * 100.) as f32).collect();
        let mut z = bed.clone();
        let mut fixed = vec![false; z.len()];
        for (i, h) in z.iter_mut().enumerate() {
            if *h > 0. {
                if i % 7 == 0 {
                    fixed[i] = true;
                } else if i % 3 == 0 {
                    *h -= 60.;
                }
            }
        }
        grade_detail(&g, &bed, &mut z, &fixed);
        for i in 0..bed.len() {
            if fixed[i] || bed[i] <= 0. {
                assert_eq!(z[i], bed[i]);
            } else if g.near(i).any(|j| bed[j] < bed[i]) {
                assert!(g.near(i).any(|j| z[j] < z[i]));
            }
        }
    }

    #[test]
    fn graded_profile_follows_the_liquid_datum() {
        let (_, mut a) = setup();
        let (_, mut b) = setup();
        for i in 0..a.z.len() {
            a.z[i] = [-5000., -600., 600., 5000.][i % 4];
            b.z[i] = a.z[i] + 800.;
        }
        // Use the same volume at a known sea level, avoiding quantile
        // ambiguity between the two middle terraces.
        let volume =
            a.z.iter()
                .zip(&a.mesh.area)
                .map(|(&z, &area)| (-z as f64).max(0.) * area as f64)
                .sum::<f64>()
                * (a.phys.radius_km * 1000.).powi(2);
        a.reservoir = Some(volume);
        b.reservoir = Some(volume);
        a.grade_margins(900.);
        b.grade_margins(900.);
        for (x, y) in a.z.iter().zip(b.z) {
            assert!((y - x - 800.).abs() < 0.001);
        }
        assert!(a.z[1] > -600. && a.z[2] < 600.);
    }

    #[test]
    fn rain_shadow() {
        let (w, mut t) = setup();
        for (i, &p) in t.mesh.p.iter().enumerate() {
            let [_, lon] = p.ll();
            t.z[i] = if lon.abs() < 2.5 {
                2600.
            } else if lon.abs() < 18. {
                40.
            } else {
                -50.
            };
        }
        climate(&w, &mut t);
        let mean = |side: f64| {
            let mut rain = 0.;
            let mut count = 0.;
            for (i, &p) in t.mesh.p.iter().enumerate() {
                let [lat, lon] = p.ll();
                if (8. ..22.).contains(&lat.abs()) && (3. ..10.).contains(&(lon * side)) {
                    rain += t.rain[i];
                    count += 1.;
                }
            }
            rain / count
        };
        assert!(mean(1.) > mean(-1.) * 1.25, "{} vs {}", mean(1.), mean(-1.));
    }
    #[test]
    fn lake_balance() {
        for humid in [true, false] {
            let (w, mut t) = setup();
            t.z.fill(-10.);
            t.z[0] = 10.;
            for i in t.mesh.near(0) {
                t.z[i] = 30.;
            }
            t.temp.fill(20.);
            t.rain.fill(if humid { 6200. } else { 40. });
            drainage(&w, &mut t);
            assert_eq!(t.salt[0], !humid);
            assert_eq!(t.lake[0] == 20., humid);
            assert_eq!(t.receiver[0] == 0, !humid);
        }
    }
    #[test]
    fn continuous_folds() {
        let (w, mut t) = setup();
        tectonics(&w, &mut t);
        geology(&w, &mut t);
        for &[i, j, k] in t.mesh.tris().iter().step_by(113) {
            let a = t.mesh.p[i as usize];
            let b = t.mesh.p[j as usize];
            let c = t.mesh.p[k as usize];
            let p = (a + b).unit();
            let offset = c.tangent(p) * 1e-10;
            let x = t.local_fold((p + offset).unit()).0;
            let y = t.local_fold((p - offset).unit()).0;
            assert!((x - y).abs() < 0.01, "{x} vs {y}");
        }
    }
}

#[test]
fn water_changes_shorelines_without_moving_rock() {
    let run = |fraction, age, observe| {
        let mut w = World::parse(r#"{"schema_version":3,"master_seed":"atlas"}"#).unwrap();
        w.overrides.insert("planet.ocean_frac".into(), fraction);
        w.overrides.insert("tectonics.age_myr".into(), age);
        let mut p = Planet::new(&w, true);
        if observe {
            p.observer = Some(|_, _, _| {});
        }
        tectonics(&w, &mut p);
        p
    };
    let initial = run(0.68, 0., false);
    let wet = run(0.68, 1000., true);
    let dry = run(0.25, 1000., false);
    assert!(dry.water.total_m3 < wet.water.total_m3 && dry.water.coverage < wet.water.coverage);
    assert!(initial.continental_km3 < wet.continental_km3);
    assert_eq!(wet.history.deep_crust_km3, 0.);
    let input_vol = wet.history.craton_growth_km3 + wet.history.arc_growth_km3;
    let total_vol = wet.continental_km3 + wet.history.recycled_km3;
    assert!(
        (input_vol / total_vol - 1.).abs() < 1e-4,
        "input={input_vol} total={total_vol} (cont={}, sunk={})",
        wet.continental_km3,
        wet.history.recycled_km3
    );
    assert!(wet.history.water_residual < 1e-9);
    assert!(dry.history.water_residual < 1e-9);
    assert!(wet.history.mean_surface_change_m > 1.);
    assert_ne!(
        dry.history.mean_surface_change_m,
        wet.history.mean_surface_change_m
    );
    let replay = run(0.68, 1000., false);
    assert_eq!(wet.z, replay.z);
    assert_eq!(wet.history.rock_m3, replay.history.rock_m3);
    assert!(wet.history.transport_steps > 0);
}

#[test]
fn vegetation_follows_habitat_before_300_myr() {
    let run = |water| {
        let mut w = World::parse(
            r#"{"schema_version":3,"master_seed":"atlas","overrides":{"planet.age_gyr":0.2}}"#,
        )
        .unwrap();
        w.overrides.insert("planet.ocean_frac".into(), water);
        let mut p = Planet::new(&w, true);
        tectonics(&w, &mut p);
        assert_eq!(p.history.age_myr, 200.);
        p.history.cover
    };
    assert!(run(0.65) > 0.);
    assert_eq!(run(0.), 0.);
}

#[test]
fn basin_ages_follow_the_elapsed_clock() {
    let mut w = World::parse(r#"{"schema_version":3,"master_seed":"atlas"}"#).unwrap();
    for age in [0., 0.02, 0.1] {
        w.overrides.insert("planet.age_gyr".into(), age);
        let mut p = Planet::new(&w, true);
        tectonics(&w, &mut p);
        assert!(p.basin_age_myr <= age * 1000.);
        assert!(p.plates.iter().all(|plate| plate.age <= age * 1000.));
        assert_eq!(p.history.transport_steps, 0);
    }
}

#[test]
fn evolving_continents() {
    let mut w=World::parse(r#"{"schema_version":3,"master_seed":"atlas","overrides":{"tectonics.age_myr":4800,"planet.ocean_frac":0.32}}"#).unwrap();
    let mut t = Planet::new(&w, true);
    t.observer = Some(|p, _, _| {
        let b = p.water;
        assert!((b.accounted_m3() / b.total_m3 - 1.).abs() < 1e-9);
    });
    tectonics(&w, &mut t);
    assert!(t.splits > 0 && t.sutures > 0);
    w.overrides.insert("tectonics.age_myr".into(), 0.);
    let mut initial = Planet::new(&w, true);
    tectonics(&w, &mut initial);
    assert!(initial
        .plates
        .iter()
        .zip(&t.plates)
        .any(|(a, b)| a.omega != b.omega));
    assert_ne!(initial.basin_age_myr, t.basin_age_myr);
}

fn disperse(g: &Globe, wind: &[V], arc: &[f32], shield: &[f32]) -> Vec<f32> {
    let n = g.p.len();
    // Three upwind transport steps, normalizing the angular kernel so
    // deposition is insensitive to the five-valent vertices.
    let mut ash: Vec<f32> = (0..n).map(|i| arc[i] + 0.38 * shield[i]).collect();
    for _ in 0..3 {
        let mut field = ash.clone();
        rows(&mut field, 1024, |row, cells| {
            for (x, a) in cells.iter_mut().enumerate() {
                let i = row * 1024 + x;
                let (mut sum, mut norm) = (0., 0.);
                for j in g.near(i) {
                    let k = wind[j].dot((g.p[i] - g.p[j]).unit()).max(0.) as f32;
                    sum += k * ash[j];
                    norm += k;
                }
                *a = (*a * 0.42 + 0.52 * sum / norm.max(0.01)).min(1.);
            }
        });
        ash = field;
    }

    ash
}
#[test]
fn ash_follows_wind() {
    let g = Globe::new(4);
    let mut vent = vec![0.; g.p.len()];
    vent[0] = 1.;
    let flow = (g.p[g.near(0).next().unwrap()] - g.p[0]).unit();
    let wind = vec![flow; g.p.len()];
    let ash = disperse(&g, &wind, &vent, &vec![0.; g.p.len()]);
    let down = g.near(0).next().unwrap();
    let up = g
        .near(0)
        .min_by(|&a, &b| flow.dot(g.p[a]).total_cmp(&flow.dot(g.p[b])))
        .unwrap();
    assert!(ash[down] > ash[up] + 0.01)
}

#[test]
fn shared_clock_feedback() {
    let w = World::parse(r#"{"schema_version":3,"master_seed":"atlas"}"#).unwrap();
    let run = |slabs, flow| {
        let mut p = Planet::new(&w, true);
        integrate(&w, &mut p, slabs, flow);
        p
    };
    let p = run(true, true);
    let no_slabs = run(false, true);
    let no_drag = run(true, false);
    assert_eq!(p.regional_history.len(), 642 * p.recent.len());
    assert!(p
        .regional_history
        .iter()
        .all(|v| v.iter().all(|x| x.is_finite() && *x >= 0.)));
    assert!(
        p.regional_history.as_chunks::<642>().0.first().unwrap()
            != p.regional_history.as_chunks::<642>().0.last().unwrap()
    );
    assert!(p
        .recent
        .iter()
        .all(|v| v.ice >= 0. && v.ice <= 1. && v.frozen_m3 <= p.water.total_m3));
    println!(
        "of {} labels, {} changed without cold return, {} changed without drag",
        p.plate.len(),
        p.plate
            .iter()
            .zip(&no_slabs.plate)
            .filter(|(a, b)| a != b)
            .count(),
        p.plate
            .iter()
            .zip(&no_drag.plate)
            .filter(|(a, b)| a != b)
            .count()
    );
    let h = &p.history;
    println!("{h:?}");
    assert_eq!(h.age_myr, 4540.);
    assert_eq!(w.clock().origin, 100.);
    assert_eq!(w.clock().solid, 4440.);
    assert!(h.mantle.steps >= 908 && h.surface_steps >= 18000);
    assert!(h.torque > 0. && h.mantle.slabs > 0. && h.mantle.impacts > 0.);
    assert_eq!(no_slabs.history.mantle.slabs, 0.);
    assert_eq!(no_drag.history.torque, 0.);
    assert_ne!(h.mantle.heat, no_slabs.history.mantle.heat);
    assert_ne!(p.plate, no_slabs.plate);
    assert_ne!(p.plate, no_drag.plate);
    assert!(h.mantle.max_relative_error < 1e-9 && h.water_residual < 1e-9);
    assert!(h.rock_m3 > 0. && (h.rock_m3 / h.deposited_m3 - 1.).abs() < 1e-9);
    assert!(h.cover > 0. && h.runoff_m3_s > 0.);
    assert_eq!(p.recent.first().unwrap().before_yr, 1e6);
    assert_eq!(p.recent.last().unwrap().before_yr, 0.);
    assert!(p.recent.windows(2).all(|a| a[0].before_yr > a[1].before_yr));
    let peaks = p
        .recent
        .windows(3)
        .filter(|a| a[1].ice > a[0].ice && a[1].ice >= a[2].ice && a[1].ice > 0.35)
        .count();
    println!("{peaks} resolved glacial peaks");
    assert!(peaks > 1);
}

#[test]
fn continuous_timeline_conservation_and_milestones() {
    let w = World::parse(r#"{"schema_version":3,"master_seed":"atlas"}"#).unwrap();
    let mut p = Planet::new(&w, true);
    tectonics(&w, &mut p);
    let h = &p.history;
    let cont_frac =
        p.thickness.iter().filter(|&&th| th >= 19.).count() as f64 / p.thickness.len() as f64;
    println!(
        "atlas continuous milestones: magma_solid={:?} rainout={:?} onset={:?} regime={} mob={:.3} late_impacts={} craton={:.3} cont_frac={:.3} max_root={:.1} core={:.3} cov={:.3} water_res={:.2e} mantle_err={:.2e}",
        h.magma_solid_myr,
        h.ocean_rainout_myr,
        h.tectonic_onset_myr,
        h.tectonic_regime,
        h.plate_mobility,
        h.late_impacts,
        h.craton_area_frac,
        cont_frac,
        h.max_root_km,
        h.core_progress,
        p.water.coverage,
        h.water_residual,
        h.mantle.max_relative_error
    );
    let solid = h.magma_solid_myr.expect("magma ocean must solidify");
    let rain = h.ocean_rainout_myr.expect("ocean must rain out");
    let onset = h.tectonic_onset_myr.expect("mobile lid must turn on");
    assert!(solid > 0. && solid < onset && rain > 0. && onset < 1200.);
    assert!(h.late_impacts > 0);
    assert!(h.craton_area_frac > 0.12);
    assert!(h.core_progress > 0.98);
    assert!(h.mantle.max_relative_error < 1e-9);
    assert!(h.water_residual < 1e-9);
    assert_eq!(h.tectonic_regime, 3);
    assert!(h.water_delivered_m3 > 0.);
    let mut replay = Planet::new(&w, true);
    tectonics(&w, &mut replay);
    assert_eq!(p.z, replay.z);
    assert_eq!(p.history.magma_solid_myr, replay.history.magma_solid_myr);
    assert_eq!(
        p.history.tectonic_onset_myr,
        replay.history.tectonic_onset_myr
    );
}

#[test]
fn stagnant_lid_emerges_for_dry_and_mars_sized_worlds() {
    let mut dry = World::parse(r#"{"schema_version":3,"master_seed":"atlas"}"#).unwrap();
    dry.overrides.insert("planet.ocean_frac".into(), 0.);
    let mut p_dry = Planet::new(&dry, true);
    tectonics(&dry, &mut p_dry);
    println!(
        "dry world: onset={:?} mobility={:.3} regime={}",
        p_dry.history.tectonic_onset_myr, p_dry.plate_mobility, p_dry.tectonic_regime
    );
    assert!(
        p_dry.history.tectonic_onset_myr.is_none() || p_dry.plate_mobility < 0.4,
        "dry world stayed mobile: {:?}",
        p_dry.history.tectonic_onset_myr
    );

    let mut mars = World::parse(r#"{"schema_version":3,"master_seed":"atlas"}"#).unwrap();
    mars.overrides.insert("planet.mass_earth".into(), 0.11);
    let mut p_mars = Planet::new(&mars, true);
    tectonics(&mars, &mut p_mars);
    println!(
        "mars world: onset={:?} mobility={:.3} regime={}",
        p_mars.history.tectonic_onset_myr, p_mars.plate_mobility, p_mars.tectonic_regime
    );
    assert!(
        p_mars.history.tectonic_onset_myr.is_none() || p_mars.plate_mobility < 0.4,
        "mars-sized world stayed mobile: {:?}",
        p_mars.history.tectonic_onset_myr
    );
}

#[test]
fn runaway_steam_world_conserves_water_as_steam() {
    let mut hot = World::parse(r#"{"schema_version":3,"master_seed":"atlas"}"#).unwrap();
    hot.overrides.insert("orbit.distance_au".into(), 0.45);
    let mut p = Planet::new(&hot, true);
    tectonics(&hot, &mut p);
    println!(
        "steam world: temp={:.1}C liquid_frac={:.3} steam={:.3e} total={:.3e} cov={:.3} res={:.2e}",
        p.surface_temp_c,
        p.liquid_frac,
        p.water.steam_m3,
        p.water.total_m3,
        p.water.coverage,
        p.history.water_residual
    );
    assert!(p.liquid_frac < 1e-6);
    assert!((p.water.steam_m3 - p.water.total_m3).abs() <= p.water.total_m3 * 1e-9);
    assert_eq!(p.water.coverage, 0.);
    assert!(p.history.water_residual < 1e-9);
}

#[test]
fn no_global_deep_teleportation_and_local_arc_growth() {
    let w = World::parse(r#"{"schema_version":3,"master_seed":"atlas"}"#).unwrap();
    let mut p = Planet::new(&w, true);
    tectonics(&w, &mut p);
    let h = &p.history;
    let input_vol = h.craton_growth_km3 + h.arc_growth_km3;
    let total_vol = p.continental_km3 + h.recycled_km3;
    let mut edge_steps = Vec::new();
    for i in 0..p.mesh.p.len() {
        for j in p.mesh.near(i) {
            if j > i {
                let d = (p.thickness[i] - p.thickness[j]).abs();
                if d > 1.0 {
                    edge_steps.push(d);
                }
            }
        }
    }
    edge_steps.sort_by(f32::total_cmp);
    let p95 = edge_steps
        .get(edge_steps.len().saturating_mul(95) / 100)
        .copied()
        .unwrap_or(0.);
    println!(
        "m3 atlas: deep={} arc={:.3e} craton={:.3e} sunk={:.3e} budget_err={:.2e} fz_frac={:.3} p95_edge_km={:.2}",
        h.deep_crust_km3,
        h.arc_growth_km3,
        h.craton_growth_km3,
        h.recycled_km3,
        (input_vol / total_vol - 1.).abs(),
        h.fracture_area_frac,
        p95
    );
    assert_eq!(h.deep_crust_km3, 0.);
    assert!(h.arc_growth_km3 > 0.);
    assert!(h.fracture_area_frac > 0.01);
    assert!((input_vol / total_vol - 1.).abs() < 1e-4);
    assert!(p95 > 8.0, "expected crisp margin step > 8 km, got {p95}");

    let mut replay = Planet::new(&w, true);
    tectonics(&w, &mut replay);
    assert_eq!(p.z, replay.z);
    assert_eq!(p.history.arc_growth_km3, replay.history.arc_growth_km3);
}

#[test]
fn plume_schedules_are_independent_and_repeatable() {
    let mut a = Source::new(192, 2);
    let mut b = Source::new(192, 3);
    let mut replay = Source::new(192, 2);
    for _ in 0..6 {
        assert_ne!(a.next, b.next);
        let t = a.next + 1.;
        let v = a.supply(t);
        let r = replay.supply(t);
        let other = b.supply(b.next + 1.);
        assert_eq!((v, a.next), (r, replay.next));
        assert_ne!(v, other);
    }
}
