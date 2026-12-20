mod connect;
mod events;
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

fn tectonics(w: &World, t: &mut Planet) {
    integrate(w, t, true, true)
}
fn integrate(w: &World, t: &mut Planet, feedback: bool, drive: bool) {
    let s = t.seed;
    let count = w.get("tectonics.plate_count") as usize;
    let clock = w.clock();
    let mut mantle = crate::mantle::Mantle::new(s);
    let heat_mult = w.get("planet.mantle_heat_mult");
    let mut at = 0.;
    let mut hits = t.formation.strikes.iter().peekable();
    for frame in 0..crate::preplanet::STEPS {
        let age = |k: f64| clock.origin * k / (crate::preplanet::STEPS - 1) as f64;
        while let Some(hit) = hits.next_if(|h| h.at <= frame as f64) {
            mantle.advance(age(hit.at) - at, age(hit.at), heat_mult);
            mantle.impact(t.mesh.p[hit.point], hit.radius);
            at = age(hit.at);
        }
        let end = age(frame as f64);
        mantle.advance(end - at, end, heat_mult);
        at = end;
        if t.observer.is_some() {
            t.cooling_layers.push(mantle.texture());
        }
    }
    let mut heat = mantle.activity;
    let activity = w.get("tectonics.vigor");
    let mut vigor = activity * heat;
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
    let ocean = w.get("planet.ocean_frac");
    let duration = clock.solid;
    let steps = libm::ceil(duration / 5.) as usize;
    let g = &t.mesh;
    let n = g.p.len();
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
            // Initial floor dates from local solidification during Origin.
            age: (clock.origin - (12. + rand(s, i + 400) * 75.)).max(0.),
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
    let basins = &t.formation.relief[n * (crate::preplanet::STEPS - 1)..];
    let mut rock: Vec<_> =
        g.p.iter()
            .enumerate()
            .map(|(i, &p)| {
                let plate = t.plates[t.plate[i] as usize];
                let base = fbm(s ^ 99, warped[i] * 2.7, 6) + basins[i] as f64 / 5000.;
                Column {
                    age: plate.age,
                    base,
                    origin: p,
                    weakness: t.formation.weakness[i] as f64,
                    ..Default::default()
                }
            })
            .collect();
    // Distinguish plate membership from crust type. Smooth continental
    // margins can cross plate boundaries. Water supply is independent.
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
    // Shared formation history correlates shelf supply with retention,
    // but changing the ocean slider alone cannot reshape the initial rock.
    let oceanic = 0.56 + 0.08 * rand(w.rng(0, &[]), 742) + 0.06 * rand(s, 0x173bc);
    let shelf = *sorted
        .select_nth_unstable_by((n as f64 * oceanic) as usize, f64::total_cmp)
        .1;
    for (f, score) in rock.iter_mut().zip(scores) {
        let x = sat(0.5 + (score - shelf) * 4.);
        f.root = (27. + f.base * 4.) * x * x * (3. - 2. * x);
    }
    let mut transport = Transport::new(n);
    let mut traction = Torque::new();
    traction.balance(g, &t.plate, &mut t.plates);
    t.spin_per_myr = (SPEED * vigor / t.phys.radius_km).min(0.018);
    let mut change = 50.;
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

    let mut tick = 0;
    let mut previous_myr = 0.;
    let stride = if t.preview { 8 } else { 1 };
    let mut frame = 0;
    let frames = if steps >= 1000 {
        steps.min(255)
    } else {
        steps.min(99)
    };

    let mut events = events::Events::new();
    let mut anomaly = vec![0.; n];
    loop {
        let myr = (tick as f64 * 5.).min(duration);
        let dt = myr - previous_myr;
        if events.advance(t, &rock, &anomaly, dt, vigor) {
            traction = Torque::new();
            transport.invalidate();
        }
        let g = &t.mesh;
        previous_myr = myr;
        t.history.age_myr = clock.origin + myr;
        // Bound each rotation on very hot, small planets. Apply the same
        // angular rate to advected volcanic edifices and crust.
        let angular_rate = t.spin_per_myr;
        // The narrow contact stencil cannot follow several cells of travel
        // in one remap. Subcycle only transport, preserving archive cadence.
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
        for _ in 0..parts {
            transport.advance(
                g,
                &mut rock,
                &mut t.plate,
                &t.plates,
                sub_dt,
                sub_dt * angular_rate,
            );
        }
        if dt * angular_rate > 0. {
            t.history.transport_steps += parts as u64;
            transport.stretch(
                g,
                &mut rock,
                &t.plate,
                &t.plates,
                dt * angular_rate,
                t.phys.radius_km,
            );
            transport.relax(g, &mut rock, &t.arc, t.phys.radius_km, dt);
            connectivity.repair(g, &mut t.plate);
        }
        edge.fill(0.);
        boundary.fill(0);
        for plate in &mut t.plates {
            let spin = Spin::new(plate.omega, dt * angular_rate);
            plate.axes = plate.axes.map(|axis| spin.apply(axis));
        }
        // Carry old edifices as a decaying field on the rock. Sweep each
        // source over the distance travelled during this step, including
        // fractional steps at high drift speed. This avoids a string of
        // identical point deposits separated by one eruption interval.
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
                if dt == 0. {
                    continue;
                }
                let location = Spin::new(omega, elapsed * angular_rate).apply(center);
                let mut queue = VecDeque::from([g.locate(location).0[0]]);
                stamp += 1;
                while let Some(v) = queue.pop_front() {
                    if std::mem::replace(&mut visited[v], stamp) == stamp {
                        continue;
                    }
                    let d = (1. - location.dot(g.p[v])) / (width * width);
                    if d < 0.00065 {
                        volcanic[v] = volcanic[v].max(power * exp(-d * 8500. - elapsed / 310.));
                        queue.extend(g.near(v));
                    }
                }
            }
            t.vent_phase[i] = source.phase(myr);
        }
        for (f, &v) in rock.iter_mut().zip(&volcanic) {
            f.shield = v;
        }
        t.arc.fill(0.);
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
                let c = rel.dot(dir) * vigor;
                let shear = rel.cross(dir).len() * vigor;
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
                        // Replace prescribed slab pull with cold input to
                        // the volume solve. Buoyancy returns via basal drag.
                        let cell = owner[i];
                        mantle.sink[cell] +=
                            c.min(1.5) * (rock[i].age / 80.).clamp(0.1, 1.) * f64::from(g.area[i])
                                / f64::from(mantle.mesh().area[cell])
                                * t.phys.radius_km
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
                        // A volcanic arc on the overriding side of the trench.
                        let arc = g
                            .near(j)
                            .filter(|&k| t.plate[k] == t.plate[j])
                            .max_by(|&u, &v| dir.dot(g.p[u]).total_cmp(&dir.dot(g.p[v])))
                            .unwrap_or(j);
                        edge[arc] += c * 0.78;
                        t.arc[arc] = (t.arc[arc] + c as f32).min(1.);
                    } else {
                        edge[i] += c * if other { 2.1 } else { 1.4 };
                    }
                } else if kind == 0 {
                    edge[i] += c * if continent { 0.76 } else { -0.81 };
                }
                edge[i] += shear * 0.13;
            }
            // Detached material continues to cool the mantle as it sinks.
            // Retain a fading depth on the transported column.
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
        for i in 0..n {
            let k = (dt * 0.0024).min(0.09);
            let mean = g.near(i).map(|j| rock[j].uplift).sum::<f64>() / g.near(i).count() as f64;
            tmp[i] = rock[i].uplift * (1. - 0.5 * k)
                + (mean - rock[i].uplift) * k * 7.
                + k * (edge[i] * (6. / g.near(i).count() as f64) + volcanic[i] * heat);
        }
        for (f, &v) in rock.iter_mut().zip(&tmp) {
            f.uplift = v.clamp(-2., 3.);
        }
        if !feedback {
            mantle.sink.fill(0.);
        }
        mantle.advance(dt, t.history.age_myr, heat_mult);
        t.history.mantle = mantle.ledger;
        t.history.activity = mantle.activity;
        if myr >= change {
            heat = mantle.activity;
            vigor = activity * heat;
            t.spin_per_myr = (SPEED * vigor / t.phys.radius_km).min(0.018);
            // Area-averaged basal shear drives changes of the Euler poles.
            let mut torque = [V::default(); 256];
            let mut weight = [0.; 256];
            for (i, &point) in g.p.iter().enumerate() {
                let id = t.plate[i] as usize;
                let a = f64::from(g.area[i]);
                torque[id] = torque[id] + point.cross(mantle.basal[owner[i]]) * a;
                weight[id] += a;
            }
            for (id, p) in t.plates.iter_mut().enumerate() {
                if weight[id] == 0. || vigor == 0. || !drive {
                    continue;
                }
                let basal = torque[id] * (1. / (weight[id] * 18.));
                let shear = basal - p.omega * 0.16;
                t.history.torque += shear.len() * weight[id];
                p.omega = p.omega + shear * 0.18;
            }
            traction.balance(g, &t.plate, &mut t.plates);
            transport.invalidate();
            change += 25.;
        }
        anomaly[..coarse].copy_from_slice(&mantle.anomaly);
        for i in coarse..n {
            let [a, b] = g.parents[i];
            anomaly[i] = 0.5 * (anomaly[a as usize] + anomaly[b as usize]);
        }
        let thermal = |i: usize| anomaly[i] * 1800.;
        // Physics uses the same dates with and without a playback observer.
        let capture = tick * frames >= frame * steps;
        if tick == 0 || capture || tick == steps {
            let grav = sqrt(t.phys.gravity_g);
            let (mut sum, mut area) = (0., 0.);
            let r2 = t.phys.radius_km * t.phys.radius_km;
            t.history.max_root_km = 0.;
            t.history.deep_crust_km3 = transport.deep * r2;
            t.history.recycled_km3 = transport.sunk * r2;
            t.continental_km3 = t.history.deep_crust_km3;
            // Averages of distant material coordinates can collapse a
            // continent to a line in texture space. Use the plate frame
            // for fine structure, retaining a weaker inherited signal.
            // Relax toward a new frame gradually after a change of owner.
            let adapt = if tick == 0 {
                1.
            } else {
                1. - exp(-(myr - last_exchange) / 18.)
            };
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
            for (i, f) in rock.iter_mut().enumerate() {
                f.detail = texture[i];
                texture[i] = (0.85 * f.detail + 0.15 * noise(s ^ 88, f.origin * 16.))
                    * (940. + 380. * f.uplift.abs());
            }
            for (i, &f) in rock.iter().enumerate() {
                let cell = g.area[i] as f64;
                t.history.max_root_km = t.history.max_root_km.max(f.root);
                t.continental_km3 += f.root * cell * t.phys.radius_km * t.phys.radius_km;
                if !f.continent() {
                    sum += f.age.min(200.) * cell;
                    area += cell;
                }
                t.stress[i] = f.stress;
                t.slab[i] = f.slab as f32;
                t.shield[i] = (volcanic[i] * heat * (1. + anomaly[i] * 2.)).min(1.) as f32;
                // Airy compensation of transported buoyant crust. Ridges
                // cool and deepen, while thickened roots support ranges.
                // Reduce the buoyancy of deep roots as denser lower crust
                // forms. Keep the actual transported volume unchanged.
                let supported = f.root.min(30.) + 26. * libm::tanh((f.root - 30.).max(0.) / 26.);
                let root = (7. + supported + f.uplift * 3. - f.weakness * 1.5).clamp(4., 75.);
                t.thickness[i] = root as f32;
                // Cooling subsidence dies out across the stretched
                // continental shelf before the full craton thickness.
                let margin = sat(f.root / 21.);
                let continent = margin * margin * (3. - 2. * margin);
                let airy = -2500. - f.subsidence() * (1. - continent) + (root - 7.) * 125.;
                t.z[i] = ((airy
                    + thermal(i)
                    + f.base * 1900.
                    + texture[i]
                    + f.uplift * 740.
                    + t.shield[i] as f64 * 1900.
                    - f.slab * 2.5)
                    / grav)
                    .clamp(-30000., 30000.) as f32;
            }
            t.basin_age_myr = sum / area.max(1e-12);
            // Flexural support distributes the load of a slab, arc and
            // crustal step across neighbouring columns. Exchange equal
            // area-weighted volume per pair before solving the sea datum.
            // Passive margins can lie entirely inside a plate. Extend
            // support across the transition, including adjacent cells.
            let spacing = t.phys.radius_km * sqrt(4. * std::f64::consts::PI / n as f64);
            let coupling = (50. / spacing).powi(2).min(0.85);
            let mut margin = vec![false; n];
            for i in 0..n {
                margin[i] = boundary[i] != 0
                    || t.slab[i] > 0.
                    || g.near(i)
                        .any(|j| (t.thickness[i] - t.thickness[j]).abs() > 2.);
            }
            for _ in 0..2 {
                tmp.fill(0.);
                for i in 0..n {
                    if !margin[i] {
                        continue;
                    }
                    for j in g.near(i) {
                        if j < i && margin[j] {
                            continue;
                        }
                        let exchange = (t.z[j] - t.z[i]) as f64 * coupling / 6.
                            * g.area[i].min(g.area[j]) as f64;
                        tmp[i] += exchange;
                        tmp[j] -= exchange;
                    }
                }
                for i in 0..n {
                    t.z[i] += (tmp[i] / g.area[i] as f64) as f32;
                }
            }
            // Preserve the rock-only surface independently of the water supply.
            #[cfg(test)]
            t.bed.clone_from(&t.z);
            // Overlaps average surface change as a concentration. Remove
            // only its global mean drift, preserving local relief contrasts.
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
            if tick == 0 {
                t.set_inventory(ocean);
            }
            // Shore processes respond to the evolving liquid datum. The
            // unconstrained bed above is rebuilt from the columns at each
            // sample, so this is a profile response, not repeated erosion.
            t.grade_margins(myr);
            t.epoch = t.phys.epoch(w, duration - myr);
            t.equilibrate(t.epoch[1], myr - last_exchange);
            let b = t.water;
            let residual = (b.total_m3 - b.accounted_m3()).abs();
            t.history.water_residual = t.history.water_residual.max(residual / b.total_m3.max(1.));
            for (i, soil) in surface.soil.iter_mut().enumerate() {
                *soil = rock[i].soil;
            }
            surface.advance(
                w,
                &t.phys,
                mantle.mesh(),
                &t.z[..coarse],
                t.reservoir.unwrap(),
                duration - last_exchange,
                duration - myr,
                &mut t.history,
                &mut t.recent,
            );
            last_exchange = myr;
            // Apply this interval's net erosion and deposition to the
            // next transport step. Prolongation preserves signed volume.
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
            frame += 1;
            if let Some(send) = t.observer {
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
        }
        if tick == steps {
            // Map the dynamic ice trajectory onto high-resolution response
            // fields relative to the present. Retain the raw mass as well.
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
        tick = (tick + stride).min(steps);
    }
}
// One synchronous majority pass followed by deterministic island pruning.
fn clean(g: &Globe, src: &mut [u8], dst: &mut [u8]) {
    for (i, out) in dst.iter_mut().enumerate() {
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
        conv[i] = (0.045 + 0.07 * exp(-lat * lat * 22.)) as f32;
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
    for lgm in [true, false] {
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
                    cell.rain = rain * 10300. + 40. * cap[i];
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
        let start = g.p.len();
        g.refine();
        for &[a, b] in &g.parents[start..] {
            let (a, b) = (a as usize, b as usize);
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
        let original = t.z.clone();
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
            let relief = 68. + 0.16 * z.abs().min(1700.) + 70. * t.stress[i].len().min(2.) as f32;
            let change = relief * fbm(relief_seed, g.p[i] * frequency, 2) as f32;
            *z += if bank[i] {
                change.clamp(-0.5 * z.abs(), 0.5 * z.abs())
            } else {
                change
            };
        }
        grade_detail(g, &original, &mut t.z, &fixed);
    }
    let (flow, evap) = t.route_water(w.clock().solid);
    let g = &t.mesh;
    let n = g.p.len();
    let r = t.phys.radius_km * 1000.;
    t.ash = disperse(g, &t.wind, &t.arc, &t.shield);
    t.surface = tangent_planes(g, &t.z);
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
    t.receiver = flow.receiver;
    // One connected polyline network for both the globe and the watershed.
    // Use the dominant upstream branch for the tangent at a confluence.
    let mut reaches = std::mem::take(&mut t.reaches);
    reaches.clear();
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
            let along = path[j] - path[k];
            let side = origin.cross(along).unit();
            let length = (g.p[j] - origin).len();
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
                let cost = rise + 0.9 * bend * bend + 0.16 * (d / length).powi(2);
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
    let tangent = |i: usize| (path[t.receiver[i]] - path[upstream[i]]) * 0.5;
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
    assert_eq!(dry.plate, wet.plate);
    assert_eq!(dry.thickness, wet.thickness);
    assert_eq!(dry.continental_km3, wet.continental_km3);
    assert!((initial.continental_km3 / wet.continental_km3 - 1.).abs() < 1e-10);
    assert_eq!(initial.water.total_m3, wet.water.total_m3);
    assert_eq!(dry.bed, wet.bed);
    assert_ne!(
        dry.history.mean_surface_change_m,
        wet.history.mean_surface_change_m
    );
    assert!(wet.history.mean_surface_change_m > 1.);
    let replay = run(0.68, 1000., false);
    assert_eq!(wet.z, replay.z);
    assert_eq!(wet.history.rock_m3, replay.history.rock_m3);
    let n = wet.plate.len();
    assert!(
        wet.plate
            .iter()
            .zip(&initial.plate)
            .filter(|(a, b)| a != b)
            .count()
            > n / 3
    );
    assert!(
        wet.thickness
            .iter()
            .zip(&initial.thickness)
            .filter(|(a, b)| (**a > 19.) != (**b > 19.))
            .count()
            > n / 10
    );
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
