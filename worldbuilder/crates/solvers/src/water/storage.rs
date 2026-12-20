//! Storage below the sill separating a depression from the largest sea.
//! Volumes here are m times steradians. Nested pits with one outlet share
//! a stage at this resolution. Local drainage resolves smaller lakes.
use super::{basin, fill};
use crate::flood::priority;
use planet_topology::ico::Globe;

#[derive(Default)]
pub(crate) struct Storage {
    depth: Vec<f32>,
    pub isolated: Vec<bool>,
}

struct Pool {
    cells: Vec<usize>,
    sill: f64,
    capacity: f64,
    retained: f64,
}

// Raise the ocean over the filled terrain. On reaching a sill, make
// up the deficit inside its basin before raising the ocean any further.
fn distribute(floor: &[f32], area: &[f32], pools: &mut [Pool], volume: f64, guess: f64) -> f64 {
    pools.sort_by(|a, b| a.sill.total_cmp(&b.sill));
    let stored = pools.iter().map(|p| p.retained).sum::<f64>();
    let scale = (volume / stored.max(1e-20)).min(1.);
    let free = (volume - stored).max(0.);
    let mut deficits = vec![0.];
    for p in pools.iter_mut() {
        p.retained *= scale;
        deficits.push(deficits.last().unwrap() + (p.capacity - p.retained).max(0.));
    }
    let mut lo = 0;
    let mut hi = pools.len();
    while lo < hi {
        let i = (lo + hi) / 2;
        if basin(floor, area, pools[i].sill).0 + deficits[i + 1] <= free {
            lo = i + 1;
        } else {
            hi = i;
        }
    }
    for p in &mut pools[..lo] {
        p.retained = p.capacity;
    }
    let remaining = (free - deficits[lo]).max(0.);
    if let Some(p) = pools.get_mut(lo) {
        let excess = remaining - basin(floor, area, p.sill).0;
        if excess >= 0. {
            p.retained += excess;
            return p.sill;
        }
    }
    fill(floor, area, remaining, guess).0
}

fn largest_sea(g: &Globe, z: &[f32], datum: f64) -> Vec<bool> {
    let mut seen = vec![false; z.len()];
    let mut best = Vec::new();
    let mut size = 0.;
    let mut queue = Vec::new();
    for i in 0..z.len() {
        if seen[i] || z[i] as f64 >= datum {
            continue;
        }
        queue.clear();
        queue.push(i);
        seen[i] = true;
        let mut a = 0.;
        let mut k = 0;
        while k < queue.len() {
            let v = queue[k];
            a += g.area[v] as f64;
            for j in g.near(v) {
                if !seen[j] && (z[j] as f64) < datum {
                    seen[j] = true;
                    queue.push(j);
                }
            }
            k += 1;
        }
        if a > size {
            size = a;
            std::mem::swap(&mut best, &mut queue);
        }
    }
    seen.fill(false);
    for i in best {
        seen[i] = true;
    }
    seen
}

impl Storage {
    // Signed clearance is the quantity consumed by the globe and drainage.
    // Return the main datum, wetted area, isolated volume and wet pool count.
    #[allow(clippy::too_many_arguments)]
    pub fn solve(
        &mut self,
        g: &Globe,
        z: &mut [f32],
        volume: f64,
        guess: f64,
        dt: f64,
        vapor: &[f32],
        mean: f64,
        gradient: f64,
    ) -> (f64, f64, f64, usize) {
        let n = z.len();
        let a = &g.area;
        let (datum, wet) = fill(z, a, volume, guess);
        self.isolated.resize(n, false);
        self.isolated.fill(false);
        let first = self.depth.is_empty();
        self.depth.resize(n, 0.);
        let main = largest_sea(g, z, datum);
        if volume == 0.
            || !(0..n).any(|i| !main[i] && ((z[i] as f64) < datum || self.depth[i] > 0.))
        {
            for (i, h) in z.iter_mut().enumerate() {
                *h = (*h as f64 - datum) as f32;
                self.depth[i] = (-*h).max(0.);
            }
            return (datum, wet, 0., 0);
        }
        let flow = priority(z, |i| main[i], |i| g.near(i));
        let mut floor = z.to_vec();
        let mut seen = main;
        let mut pools = Vec::new();
        // Idealized effective freshwater exchange in mm/yr. Route upland
        // supply to the first depression. Evaporation draws from local
        // storage, and vapour returns to the planetary reservoir.
        let mut runoff = vec![0.; n];
        for &i in flow.order.iter().rev() {
            let j = flow.receiver[i];
            if j != i && flow.line[i] <= z[i] {
                runoff[j] += runoff[i] + vapor[i] as f64 * a[i] as f64 * 0.012;
            }
        }
        for i in 0..n {
            if seen[i] || z[i] >= flow.line[i] || (z[i] as f64 >= datum && self.depth[i] == 0.) {
                continue;
            }
            let sill = flow.line[i];
            let mut cells = vec![i];
            let mut capacity = 0.;
            let mut stored = 0.;
            let mut flux = 0.;
            seen[i] = true;
            let mut k = 0;
            while k < cells.len() {
                let v = cells[k];
                floor[v] = sill;
                let area = a[v] as f64;
                capacity += (sill as f64 - z[v] as f64) * area;
                let previous = if first {
                    (datum - z[v] as f64).max(0.)
                } else {
                    self.depth[v] as f64
                };
                stored += area * previous;
                let temp = mean + (0.30 - g.p[v].2.powi(2)) * gradient;
                let evaporation = (0.045 + 0.0025 * temp).clamp(0.005, 0.18);
                flux += runoff[v] + area * (0.065 * vapor[v] as f64 - evaporation);
                for j in g.near(v) {
                    if !seen[j] && z[j] < sill && flow.line[j] == sill {
                        seen[j] = true;
                        cells.push(j);
                    }
                }
                k += 1;
            }
            let retained = (stored + dt * 1000. * flux).clamp(0., capacity);
            pools.push(Pool {
                cells,
                sill: sill as f64,
                capacity,
                retained,
            });
        }
        let level = distribute(&floor, a, &mut pools, volume, datum);
        let mut enclosed = 0.;
        let mut count = 0;
        for p in pools {
            if level > p.sill {
                continue;
            }
            let heights: Vec<_> = p.cells.iter().map(|&i| z[i]).collect();
            let weights: Vec<_> = p.cells.iter().map(|&i| a[i]).collect();
            let stage = fill(&heights, &weights, p.retained, p.sill).0;
            enclosed += p.retained;
            count += usize::from(p.retained > 0.);
            for i in p.cells {
                self.isolated[i] = true;
                let h = z[i] as f64 - stage;
                // Match dry banks to the ocean datum at the divide.
                z[i] = if h > 0. {
                    (h * (p.sill - level) / (p.sill - stage).max(1e-9)).max(0.001) as f32
                } else if h == 0. {
                    0.001
                } else {
                    h as f32
                };
            }
        }
        let mut wet = 0.;
        for (i, h) in z.iter_mut().enumerate() {
            if !self.isolated[i] {
                *h = (*h as f64 - level) as f32;
            }
            self.depth[i] = (-*h).max(0.);
            if *h < 0. {
                wet += a[i] as f64;
            }
        }
        (level, wet, enclosed, count)
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    #[test]
    fn overtopping_fills_the_deficit_before_the_ocean_rises() {
        let floor = [-10., 5.];
        let a = [1., 1.];
        for (target, datum, stored) in [(12., 0., 2.), (19., 5., 4.), (27., 6., 10.)] {
            let mut pools = [Pool {
                cells: vec![1],
                sill: 5.,
                capacity: 10.,
                retained: 2.,
            }];
            let stage = distribute(&floor, &a, &mut pools, target, 0.);
            assert_eq!(stage, datum);
            assert_eq!(pools[0].retained, stored);
        }
    }

    #[test]
    fn inland_sea_drains_refills_and_reconnects() {
        let g = Globe::new(3);
        let mut z = vec![-100.; g.p.len()];
        for i in g.near(0) {
            z[i] = 50.;
        }
        let total = basin(&z, &g.area, 0.).0;
        let mut state = Storage::default();
        for (dt, moist, temp, wall) in [
            (0., 1., 0., 50.),
            (5., 0., 50., 50.),
            (10., 1., -20., 50.),
            (5., 0., 10., -50.),
        ] {
            let mut bed = z.clone();
            for i in g.near(0) {
                bed[i] = wall;
            }
            let vapor = vec![moist; z.len()];
            let (level, _, stored, count) =
                state.solve(&g, &mut bed, total, 0., dt, &vapor, temp, 0.);
            let actual = basin(&bed, &g.area, 0.).0;
            assert!((actual / total - 1.).abs() < 1e-6);
            if wall < 0. {
                assert_eq!(count, 0);
                assert!(!state.isolated[0]);
                assert!((bed[0] as f64 + 100. + level).abs() < 0.001);
            } else if temp > 0. {
                assert!(bed[0] > 0. && level > 0.);
                assert_eq!(stored, 0.);
            } else {
                assert_eq!(count, 1);
                assert_eq!(bed[0], if dt > 0. { -150. } else { -100. });
            }
        }
    }
}
