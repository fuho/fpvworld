//! Transport on the fixed icosphere. Volumes are in km times steradians
//! (multiply by the planet radius squared to obtain cubic kilometres).
use super::{clean, Plate};
use libm::{cos, sin, sqrt};
use planet_core::rows;
use planet_math::*;
use planet_topology::ico::Globe;

// 1 mm/year = 1 km/Myr. omega carries direction and relative speed.
pub const SPEED: f64 = 52.;
#[derive(Clone, Copy)]
pub struct Spin {
    axis: V,
    s: f64,
    c: f64,
}
impl Spin {
    pub fn new(omega: V, travel: f64) -> Self {
        let angle = omega.len() * travel;
        Self {
            axis: omega.unit(),
            s: sin(angle),
            c: cos(angle),
        }
    }
    pub fn apply(self, p: V) -> V {
        p * self.c + self.axis.cross(p) * self.s + self.axis * (self.axis.dot(p) * (1. - self.c))
    }
}

#[derive(Default, Copy, Clone)]
pub struct Column {
    // Buoyant crust in excess of a 7 km basaltic layer.
    pub root: f64,
    // Surface change in metres and a loose sediment tracer.
    pub relief: f64,
    pub soil: f64,
    pub shield: f64,
    pub detail: f64,
    pub age: f64,
    pub base: f64,
    // A material coordinate survives repeated remapping better than the
    // short-wavelength relief sampled at that coordinate.
    pub origin: V,
    pub weakness: f64,
    pub uplift: f64,
    pub stress: V,
    pub slab: f64,
}
impl Column {
    pub fn continent(self) -> bool {
        self.root >= 12.
    }
    pub fn subsidence(self) -> f64 {
        // Young ocean floor follows half-space cooling. Bound old floor
        // depth as the thermal boundary layer approaches equilibrium.
        let a = self.age;
        if a < 70. {
            350. * sqrt(a)
        } else {
            // Approach a finite plate thickness. Match the young
            // branch and its derivative at the transition.
            let tau = 26.;
            350. * sqrt(70.) + tau * 175. / sqrt(70.) * (1. - libm::exp(-(a - 70.) / tau))
        }
    }
}

#[derive(Clone, Copy, Default)]
struct Map {
    plate: u8,
    to: [u32; 3],
    weight: [f64; 3],
}
#[derive(Clone, Copy, Default)]
struct Deposit {
    rock: Column,
    area: f64,
    coverage: f64,
    best: f64,
    id: u8,
}
pub struct Transport {
    front: super::front::Front,
    map: Vec<Map>,
    dest: Vec<Deposit>,
    labels: Vec<u8>,
    flux: Vec<f64>,
    // km times steradians, like the shallow inventory.
    pub deep: f64,
    pub sunk: f64,
    last: f64,
    dirty: bool,
}
impl Transport {
    pub fn new(n: usize) -> Self {
        Self {
            front: super::front::Front::new(n),
            map: vec![Map::default(); n],
            dest: vec![Deposit::default(); n],
            labels: vec![0; n],
            flux: vec![0.; n],
            deep: 0.,
            sunk: 0.,
            last: 0.,
            dirty: true,
        }
    }
    pub fn invalidate(&mut self) {
        self.dirty = true;
    }
    pub fn advance(
        &mut self,
        g: &Globe,
        fields: &mut [Column],
        labels: &mut [u8],
        plates: &[Plate],
        dt: f64,
        travel: f64,
    ) {
        if travel == 0. {
            return;
        }
        let spins: Vec<_> = plates.iter().map(|p| Spin::new(p.omega, travel)).collect();
        let refresh = self.dirty || travel != self.last;
        self.dirty = false;
        self.last = travel;
        // A rigid plate keeps its remap stencil until a pole or owner changes.
        // Independent searches can run in parallel. Deposits always reduce
        // in ascending source index, including on atomics WASM.
        rows(&mut self.map, 2048, |row, cells| {
            for (k, map) in cells.iter_mut().enumerate() {
                let i = row * 2048 + k;
                let id = labels[i];
                if !refresh && id == map.plate {
                    continue;
                }
                let q = spins[id as usize].apply(g.p[i]);
                let (to, w) = g.locate(q);
                let mut weight = w.map(|x| x.max(0.));
                let sum = weight.iter().sum::<f64>();
                for x in &mut weight {
                    *x *= g.area[i] as f64 / sum;
                }
                *map = Map {
                    plate: id,
                    to: to.map(|j| j as u32),
                    weight,
                };
            }
        });
        self.front.advance(g, labels, fields, &spins);
        self.dest.fill(Deposit::default());
        for (m, f) in self.map.iter().zip(fields.iter()) {
            let stress = spins[m.plate as usize].apply(f.stress);
            // Old, cold oceanic lithosphere loses overlaps to more
            // buoyant columns. Continental roots stack instead of vanishing.
            let priority = if f.continent() {
                8.
            } else {
                1. / (1. + f.age.min(200.) * 0.009)
            };
            for k in 0..3 {
                let d = &mut self.dest[m.to[k] as usize];
                let a = m.weight[k];
                d.coverage += a;
                d.rock.root += a * f.root;
                d.rock.relief += a * f.relief;
                d.rock.soil += a * f.soil;
                d.rock.shield += a * f.shield;
                d.rock.detail += a * f.detail;
                let w = a * priority;
                d.area += w;
                if w > d.best {
                    d.best = w;
                    d.id = m.plate;
                }
                d.rock.age += w * (f.age + dt);
                d.rock.base += w * f.base;
                d.rock.origin = d.rock.origin + f.origin * w;
                d.rock.weakness += w * f.weakness;
                d.rock.uplift += w * f.uplift;
                d.rock.stress = d.rock.stress + stress * w;
                d.rock.slab += w * f.slab;
            }
        }
        let mut gaps = Vec::new();
        for (i, d) in self.dest.iter().enumerate() {
            let f = &mut fields[i];
            if d.area <= 0. {
                // A spreading gap receives new ocean floor. Grow both
                // neighbouring plates into it at equal half rates.
                *f = Column {
                    origin: g.p[i],
                    ..Default::default()
                };
                self.labels[i] = 255;
                gaps.push(i);
                continue;
            }
            self.labels[i] = d.id;
            let inv = 1. / d.area;
            // A partial gap adds age-zero basalt to the uncovered area.
            // Ignore small stencil errors and interior density fluctuations.
            // Priority is a collision preference, never a measure of area.
            let fraction = d.coverage / g.area[i] as f64;
            let existing = if fraction < 0.98 && self.front.opening(i) {
                fraction
            } else {
                1.
            };
            *f = Column {
                root: d.rock.root / g.area[i] as f64,
                // Avoid stacking hundreds of remnants of one eroded surface
                // in an overlap. Close the signed budget at each exchange.
                relief: d.rock.relief / d.coverage,
                soil: d.rock.soil / d.coverage,
                shield: d.rock.shield / d.coverage * existing,
                detail: d.rock.detail / d.coverage * existing,
                age: d.rock.age * inv * existing,
                base: d.rock.base * inv,
                origin: d.rock.origin.unit(),
                weakness: d.rock.weakness * inv,
                uplift: d.rock.uplift * inv,
                stress: d.rock.stress.tangent(g.p[i]) * inv,
                slab: d.rock.slab * inv,
            };
        }
        self.front.resolve(&mut self.labels);
        gaps.retain(|&i| self.labels[i] == 255);
        while !gaps.is_empty() {
            let mut found = Vec::new();
            gaps.retain(|&i| {
                if let Some(j) = g
                    .near(i)
                    .filter(|&j| self.labels[j] != 255)
                    .max_by(|&a, &b| g.p[i].dot(g.p[a]).total_cmp(&g.p[i].dot(g.p[b])))
                {
                    found.push((i, self.labels[j]));
                    false
                } else {
                    true
                }
            });
            for (i, id) in found {
                self.labels[i] = id;
            }
        }
        clean(g, &mut self.labels, labels);
    }

    /// Stretch a finite-width belt along resolved divergent contacts.
    /// The cold shoulders retain continental volume as the central
    /// column gives way to basalt. Measure opening normal to the contact
    /// in km, independently of the remap stencil or substep count.
    pub fn stretch(
        &mut self,
        g: &Globe,
        fields: &mut [Column],
        labels: &[u8],
        plates: &[Plate],
        travel: f64,
        radius: f64,
    ) {
        self.flux.fill(0.);
        let width = (radius * sqrt(4. * std::f64::consts::PI / fields.len() as f64)).max(90.);
        for (i, &id) in labels.iter().enumerate() {
            if fields[i].root < 0.01 {
                continue;
            }
            let mut opening = 0.;
            let mut away = V::default();
            for j in g.near(i) {
                if labels[j] == id {
                    continue;
                }
                let normal = (g.p[j] - g.p[i]).unit();
                let rel =
                    (plates[labels[j] as usize].omega - plates[id as usize].omega).cross(g.p[i]);
                let rate = rel.dot(normal);
                if rate > opening && rate > 0.4 * rel.cross(normal).len() {
                    opening = rate;
                    away = normal * (-1.);
                }
            }
            if opening == 0. {
                continue;
            }
            let weight = |j: usize| {
                if labels[j] == id {
                    (g.p[j] - g.p[i]).unit().dot(away).max(0.)
                } else {
                    0.
                }
            };
            let sum = g.near(i).map(weight).sum::<f64>();
            if sum <= 0. {
                continue;
            }
            let strain = 0.5 * opening * travel * radius / width;
            let lost = 1. - libm::exp(-strain);
            let amount = lost * fields[i].root * g.area[i] as f64;
            self.flux[i] -= amount;
            fields[i].age *= 1. - lost;
            fields[i].weakness = (fields[i].weakness + lost).min(1.);
            for j in g.near(i) {
                self.flux[j] += amount * weight(j) / sum;
            }
        }
        for (i, f) in fields.iter_mut().enumerate() {
            f.root += self.flux[i] / g.area[i] as f64;
        }
    }

    /// Relax the lower crust on physical time, independently of the number
    /// of contact remaps. The stable explicit exchange is limited to 1/7 of
    /// each donor's excess per neighbour. Stronger compression detaches dense
    /// roots into a mixed reservoir rather than discarding excess volume.
    pub fn relax(&mut self, g: &Globe, fields: &mut [Column], arc: &[f32], radius: f64, dt: f64) {
        if dt <= 0. {
            return;
        }
        let spacing2 = 4. * std::f64::consts::PI * radius * radius / fields.len() as f64;
        let rate = dt * 12500. / spacing2;
        let steps = (libm::ceil(rate) as usize).clamp(1, 24);
        let fraction = (rate / steps as f64).min(1.) / 7.;
        for _ in 0..steps {
            self.flux.fill(0.);
            for (i, f) in fields.iter().enumerate() {
                if f.root <= 29. {
                    continue;
                }
                let excess = f.root - 29.;
                for j in g.near(i) {
                    // Lower-crustal flow needs a contiguous ductile layer.
                    // A young ocean basin cannot accept the same flux as
                    // a thick adjoining continental column.
                    let mobility = (fields[j].root / 12.).clamp(0., 1.).powi(2)
                        * (fields[j].age / 40.).clamp(0.04, 1.);
                    let transfer = excess.min((f.root - fields[j].root).max(0.))
                        * g.area[i] as f64
                        * fraction
                        * mobility;
                    self.flux[i] -= transfer;
                    self.flux[j] += transfer;
                }
            }
            for (i, f) in fields.iter_mut().enumerate() {
                f.root += self.flux[i] / g.area[i] as f64;
            }
        }
        let release = self.deep * (1. - libm::exp(-dt / 45.));
        let detach = 1. - libm::exp(-dt / 18.);
        let mut capacity = 0.;
        for (i, f) in fields.iter_mut().enumerate() {
            // Above 65 km of excess the column is mechanically unstable.
            let loss = (f.root - 65.).max((f.root - 43.).max(0.) * detach);
            let area = g.area[i] as f64;
            f.root -= loss;
            self.deep += area * loss;
            self.sunk += area * loss;
            // Keep a young opening weak for the cooling interval.
            // Recycle preferentially into older margins and island arcs.
            let cool = (f.age / 65.).clamp(0., 1.);
            let affinity = ((f.root / 18.).min(1.).powi(2) * cool).max(arc[i] as f64 * 0.1);
            self.flux[i] = affinity * (28. - f.root).max(0.);
            capacity += area * self.flux[i];
        }
        if release > 0. && capacity > 0. {
            let fraction = (release / capacity).min(1.);
            for (i, f) in fields.iter_mut().enumerate() {
                f.root += fraction * self.flux[i];
            }
            self.deep -= fraction * capacity;
        }
    }
}

// Resolve the local traction into a torque about the planet centre.
// Slab pull strengthens with cooling. A ridge pushes both plates apart.
// Remove mean spin so a shared rotation cannot masquerade as drift.
pub struct Torque {
    force: [V; 256],
    length: [f64; 256],
    resistance: [V; 256],
    contacts: [usize; 256],
}
impl Torque {
    pub fn new() -> Self {
        Self {
            force: [V::default(); 256],
            length: [0.; 256],
            resistance: [V::default(); 256],
            contacts: [0; 256],
        }
    }
    pub fn add(&mut self, id: u8, p: V, dir: V, pull: f64) {
        let k = id as usize;
        self.force[k] = self.force[k] + p.cross(dir) * pull;
        self.length[k] += 1.;
    }
    // A buoyant collision resists the closing component of motion
    // even if most of the same plate boundary is oceanic.
    pub fn resist(&mut self, id: u8, p: V, normal: V, closing: f64) {
        let k = id as usize;
        self.resistance[k] = self.resistance[k] - p.cross(normal) * closing;
        self.contacts[k] += 1;
    }
    pub fn balance(&mut self, g: &Globe, labels: &[u8], plates: &mut [Plate]) {
        let mut area = [0.; 256];
        for (i, &id) in labels.iter().enumerate() {
            area[id as usize] += g.area[i] as f64;
        }
        let mut mean = V::default();
        for (i, plate) in plates.iter_mut().enumerate() {
            if self.length[i] > 0. {
                let traction = self.force[i] * (1. / self.length[i]);
                let drag =
                    self.resistance[i] * (0.68 / (self.contacts[i] as f64 + self.length[i] * 0.04));
                plate.omega = plate.omega * 0.94 + traction * 0.28 + drag;
                let speed = plate.omega.len();
                if speed > 1.45 {
                    plate.omega = plate.omega * (1.45 / speed);
                }
            }
            mean = mean + plate.omega * area[i];
        }
        let total = area.iter().sum::<f64>();
        for plate in plates {
            plate.omega = plate.omega - mean * (1. / total);
        }
        *self = Self::new();
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    #[test]
    fn cooling_is_continuous_and_flattens_on_old_floor() {
        let depth = |age| {
            2500.
                + Column {
                    age,
                    ..Default::default()
                }
                .subsidence()
        };
        assert_eq!(depth(0.), 2500.);
        assert!((depth(70.) - depth(69.9999)).abs() < 0.01);
        assert!(depth(200.) > depth(70.) && depth(4500.) < 6000.);
        assert!(depth(4500.) - depth(200.) < 5.);
    }

    #[test]
    fn ductile_exchange_requires_a_receiving_root() {
        let g = Globe::new(3);
        let mut t = Transport::new(g.p.len());
        let mut crust = vec![
            Column {
                age: 100.,
                ..Default::default()
            };
            g.p.len()
        ];
        crust[0].root = 40.;
        let mut ring = g.near(0);
        let ocean = ring.next().unwrap();
        let shelf = ring.next().unwrap();
        let thick = ring.next().unwrap();
        crust[shelf].root = 6.;
        crust[thick].root = 12.;
        t.relax(&g, &mut crust, &vec![0.; g.p.len()], 6371., 1.);
        assert_eq!(crust[ocean].root, 0.);
        assert!(crust[shelf].root > 6.);
        assert!(crust[thick].root - 12. > crust[shelf].root - 6.);
    }

    #[test]
    fn recycling_spares_newly_opened_basins() {
        let g = Globe::new(3);
        let mut t = Transport::new(g.p.len());
        t.deep = 20.;
        let mut crust = vec![
            Column {
                root: 8.,
                age: 100.,
                ..Default::default()
            };
            g.p.len()
        ];
        crust[0].age = 0.;
        let first = t.deep;
        t.relax(&g, &mut crust, &vec![0.; g.p.len()], 6371., 10.);
        assert_eq!(crust[0].root, 8.);
        assert!(crust[1].root > 8. && t.deep < first);
    }

    #[test]
    fn only_extension_thins_the_contact_and_retains_volume() {
        let g = Globe::new(4);
        let ids: Vec<_> = g.p.iter().map(|p| u8::from(p.1 > 0.)).collect();
        let initial = vec![
            Column {
                root: 27.,
                age: 100.,
                ..Default::default()
            };
            ids.len()
        ];
        let mut t = Transport::new(ids.len());
        let run = |t: &mut Transport, spin: V| {
            let mut cells = initial.clone();
            let plates = [
                Plate::default(),
                Plate {
                    omega: spin,
                    ..Plate::default()
                },
            ];
            t.stretch(&g, &mut cells, &ids, &plates, 0.05, 6371.);
            cells
        };
        let open = run(&mut t, Z);
        let closed = run(&mut t, Z * (-1.));
        assert!(open
            .iter()
            .zip(&g.p)
            .any(|(f, p)| p.0 > 0.95 && f.root < 25.));
        assert!(closed
            .iter()
            .zip(&g.p)
            .all(|(f, p)| p.0 < 0.95 || f.root == 27.));
        let residual: f64 = open
            .iter()
            .zip(g.area.iter())
            .map(|(f, a)| (f.root - 27.) * (*a as f64))
            .sum();
        assert!(residual.abs() < 1e-10);
    }

    #[test]
    fn lower_crust_budget_includes_deep_material() {
        let g = Globe::new(3);
        let n = g.p.len();
        let mut fields = vec![
            Column {
                root: 22.,
                age: 100.,
                ..Default::default()
            };
            n
        ];
        fields[0].root = 9000.;
        let mut t = Transport::new(n);
        let volume = |f: &[Column]| {
            f.iter()
                .zip(&g.area)
                .map(|(c, a)| c.root * *a as f64)
                .sum::<f64>()
        };
        let original = volume(&fields);
        for _ in 0..3 {
            t.relax(&g, &mut fields, &vec![0.; n], 6371., 5.);
            assert!(fields.iter().all(|c| (0.0..=65.000001).contains(&c.root)));
            assert!(((volume(&fields) + t.deep) / original - 1.).abs() < 1e-12);
        }
        assert!(t.sunk > t.deep && t.deep > 0.);
    }
    #[test]
    fn half_turn_carries_a_continent() {
        let g = Globe::new(4);
        let mut labels = vec![0; g.p.len()];
        let mut cells: Vec<_> =
            g.p.iter()
                .map(|p| {
                    let land = p.0 > 0.85;
                    Column {
                        origin: *p,
                        root: if land { 28. } else { 0. },
                        base: if land { 1. } else { -1. },
                        shield: if land { 1. } else { 0. },
                        weakness: if land { 1. } else { 0. },
                        age: 32.,
                        ..Default::default()
                    }
                })
                .collect();
        let volume = |c: &[Column]| {
            c.iter()
                .zip(&g.area)
                .map(|(f, &a)| f.root * a as f64)
                .sum::<f64>()
        };
        let v = volume(&cells);
        let mut t = Transport::new(g.p.len());
        let pole = Plate {
            omega: Z,
            ..Default::default()
        };
        for _ in 0..24 {
            t.advance(
                &g,
                &mut cells,
                &mut labels,
                &[pole],
                5.,
                std::f64::consts::PI / 24.,
            );
            assert!((volume(&cells) / v - 1.).abs() < 1e-12);
        }
        for (&p, c) in g.p.iter().zip(cells) {
            assert!(c.origin.dot(V(-p.0, -p.1, p.2)) > 0.985);
            if p.0 < -0.98 {
                assert!(c.shield > 0.8);
                assert!(c.root > 15. && c.base > 0.5 && c.weakness > 0.7);
            }
            if p.0 > 0.98 {
                assert!(c.root < 1. && c.base < 0.);
            }
            assert!((c.age - 152.).abs() < 1e-6);
        }
    }
    #[test]
    fn small_opening_preserves_part_of_the_old_floor() {
        let g = Globe::new(4);
        let mut ids: Vec<_> = g.p.iter().map(|p| u8::from(p.1 < 0.)).collect();
        let mut cols = vec![
            Column {
                age: 100.,
                ..Default::default()
            };
            ids.len()
        ];
        let poles = [Z, -Z].map(|omega| Plate {
            omega,
            ..Default::default()
        });
        Transport::new(ids.len()).advance(&g, &mut cols, &mut ids, &poles, 1., 0.015);
        assert!(cols.iter().all(|c| c.age > 0.));
        assert!(cols.iter().zip(&g.p).any(|(c, p)| p.0 > 0.9 && c.age < 99.));
        assert!(cols
            .iter()
            .zip(&g.p)
            .all(|(c, p)| p.0 > -0.9 || (c.age - 101.).abs() < 1e-8));
    }
    #[test]
    fn ridge_replenishes_and_collision_thickens() {
        let g = Globe::new(4);
        let mut labels: Vec<_> = g.p.iter().map(|p| u8::from(p.1 < 0.)).collect();
        let mut cells = vec![
            Column {
                root: 28.,
                age: 75.,
                ..Default::default()
            };
            g.p.len()
        ];
        let mut t = Transport::new(g.p.len());
        let plates = [
            Plate {
                omega: Z,
                ..Default::default()
            },
            Plate {
                omega: -Z,
                ..Default::default()
            },
        ];
        t.advance(&g, &mut cells, &mut labels, &plates, 5., 0.);
        assert!(cells.iter().all(|c| c.age == 75. && c.root == 28.));
        t.advance(&g, &mut cells, &mut labels, &plates, 5., 0.18);
        let sample = |p| cells[g.locate(p).0[0]];
        assert_eq!(sample(X).age, 0.);
        assert_eq!(sample(X).root, 0.);
        assert!(sample(-X).root > 35.);
        assert!(sample(X).subsidence() < sample(-X).subsidence());
    }
}
