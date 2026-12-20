//! Collision and extension histories are local to the participating plates.
//! Evaluate them before the next motion step. The archive never sees labels
//! changed after the contact fields for that date have already been computed.
use super::{transport::Column, Planet};
use planet_math::{rand, V, X, Y, Z};
use planet_topology::ico::Globe;
use std::{cmp::Reverse, collections::BinaryHeap};

#[derive(Default, Clone, Copy)]
struct Collision {
    impulse: f64,
    duration: f64,
    current: f64,
}
const SLOTS: usize = 256;
pub(super) struct Events {
    pairs: Vec<Collision>,
    extension: [f64; SLOTS],
    tension: [f64; SLOTS],
    rest: [f64; SLOTS],
    previous_dt: f64,
}
impl Events {
    pub fn new() -> Self {
        Self {
            pairs: vec![Collision::default(); SLOTS * SLOTS],
            extension: [0.; SLOTS],
            tension: [0.; SLOTS],
            rest: [0.; SLOTS],
            previous_dt: 0.,
        }
    }
    pub fn contact(&mut self, a: u8, b: u8, rate: f64) {
        // Count an undirected pair only once. The caller uses the same
        // normal on both sides up to the tangent-plane projection.
        if a < b {
            self.pairs[a as usize * SLOTS + b as usize].current += rate;
        }
    }
    pub fn stretch(&mut self, id: u8, rate: f64) {
        self.extension[id as usize] += rate;
    }
    fn clear(&mut self, id: usize) {
        for j in 0..SLOTS {
            self.pairs[id * SLOTS + j] = Collision::default();
            self.pairs[j * SLOTS + id] = Collision::default();
        }
        self.tension[id] = 0.;
        self.extension[id] = 0.;
        self.rest[id] = 145.;
    }
    pub fn advance(
        &mut self,
        t: &mut Planet,
        rock: &[Column],
        thermal: &[f64],
        dt: f64,
        vigor: f64,
    ) -> bool {
        let elapsed = std::mem::replace(&mut self.previous_dt, dt);
        if elapsed == 0. || vigor <= 0. {
            self.extension.fill(0.);
            self.pairs.fill(Collision::default());
            return false;
        }
        let n = t.plates.len();
        let mut size = [0.; SLOTS];
        let mut continental = [0.; SLOTS];
        let mut heating = [0.; SLOTS];
        for (i, &id) in t.plate.iter().enumerate() {
            let k = id as usize;
            let a = t.mesh.area[i] as f64;
            size[k] += a;
            if rock[i].continent() {
                continental[k] += a;
            }
            heating[k] += a * thermal[i].max(0.);
        }
        let mut candidates = Vec::new();
        // Scale contact length by mean spacing to compare preview and full
        // grids. A sustained collision can weld. A glancing impact decays.
        let edge = libm::sqrt(4. * std::f64::consts::PI / rock.len() as f64);
        let fade = libm::exp(-elapsed / 140.);
        for rest in &mut self.rest[..n] {
            *rest = (*rest - elapsed).max(0.);
        }
        for i in 0..n {
            for j in i + 1..n {
                let c = &mut self.pairs[i * SLOTS + j];
                let closing = std::mem::take(&mut c.current);
                if closing == 0. {
                    c.impulse *= fade;
                    c.duration = (c.duration - 2. * elapsed).max(0.);
                    continue;
                }
                c.duration += elapsed;
                c.impulse = c.impulse * fade + closing * edge * elapsed;
                let small = size[i].min(size[j]);
                if small <= 0. || self.rest[i] > 0. || self.rest[j] > 0. {
                    continue;
                }
                let threshold = 145. + 145. * rand(t.seed ^ 0x73c1, i * SLOTS + j);
                let load = c.impulse / libm::sqrt(small);
                if c.duration >= threshold && load > 85. {
                    candidates.push((load, i, j));
                }
            }
        }
        let mut changed = false;
        let mut busy = [false; SLOTS];
        // Strongest eligible pair first, with stable IDs for exact ties.
        candidates.sort_by(|a, b| b.0.total_cmp(&a.0).then((a.1, a.2).cmp(&(b.1, b.2))));
        for (_, a, b) in candidates {
            if busy[a] || busy[b] {
                continue;
            }
            let (i, j) = if size[a] < size[b] { (a, b) } else { (b, a) };
            let sum = size[i] + size[j];
            t.plates[j].omega =
                (t.plates[j].omega * size[j] + t.plates[i].omega * size[i]) * (1. / sum);
            t.plates[j].continental = continental[i] + continental[j] > 0.5 * sum;
            for id in &mut t.plate {
                if *id == i as u8 {
                    *id = j as u8;
                }
            }
            busy[i] = true;
            busy[j] = true;
            self.clear(i);
            self.clear(j);
            t.sutures += 1;
            changed = true;
        }
        let mut rifts = Vec::new();
        for i in 0..n {
            let extension = std::mem::take(&mut self.extension[i]);
            if busy[i] || self.rest[i] > 0. || size[i] < 0.32 {
                continue;
            }
            let insulated = continental[i] / size[i];
            let stretch = (extension * edge / libm::sqrt(size[i])).min(2.);
            // Insulated interiors accumulate tension, especially under
            // broad, buoyant rafts. Avoid preferentially splitting tiny
            // oceanic plates while a supercontinent stays locked.
            let raft = (continental[i] / 0.9).min(1.);
            let rate = stretch * 0.52
                + vigor * (0.15 + insulated * (1.1 + 3.2 * raft) + heating[i] / size[i]);
            self.tension[i] = self.tension[i] * libm::exp(-elapsed / 750.) + rate * elapsed;
            let threshold = 210. + 260. * rand(t.seed ^ 0x73d9, i);
            if self.tension[i] > threshold {
                rifts.push(i);
            }
        }
        for i in rifts {
            let slot = (0..n)
                .find(|&j| !busy[j] && size[j] == 0.)
                .unwrap_or(t.plates.len());
            if slot >= 255 {
                break;
            }
            if divide(t, rock, thermal, i, slot) {
                t.splits += 1;
                self.clear(i);
                self.clear(slot);
                busy[slot] = true;
                changed = true;
            } else {
                self.tension[i] *= 0.5;
            }
        }
        changed
    }
}

// Grow two connected regions from opposite ends of a plate. Crossing a
// weak, hot, stressed column costs more for an intact region, so the two
// fronts tend to meet along a mechanically weak belt.
fn divide(t: &mut Planet, rock: &[Column], thermal: &[f64], id: usize, child: usize) -> bool {
    let g = &t.mesh;
    let mut center = V::default();
    let mut count = 0;
    for (j, &k) in t.plate.iter().enumerate() {
        if k as usize == id {
            center = center + g.p[j];
            count += 1;
        }
    }
    // When a plate carries a large raft, centre the two rift
    // nucleation sites on that raft rather than the oceanic extremities.
    let mut raft = V::default();
    let mut land = 0;
    for (j, &k) in t.plate.iter().enumerate() {
        if k as usize == id && rock[j].continent() {
            raft = raft + g.p[j];
            land += 1;
        }
    }
    let split_land = land > count / 5 && raft.len() > 1.;
    let center = if split_land {
        raft.unit()
    } else {
        center.unit()
    };
    let key = id + t.splits as usize * 256;
    let axis = (X * (rand(t.seed ^ 161, key) - 0.5)
        + Y * (rand(t.seed ^ 162, key) - 0.5)
        + Z * (rand(t.seed ^ 163, key) - 0.5))
        .tangent(center)
        .unit();
    let score = |j: usize| g.p[j].dot(axis);
    let members = (0..rock.len())
        .filter(|&j| t.plate[j] as usize == id && (!split_land || rock[j].continent()));
    let lo = members
        .clone()
        .min_by(|&a, &b| score(a).total_cmp(&score(b)))
        .unwrap();
    let hi = members
        .max_by(|&a, &b| score(a).total_cmp(&score(b)))
        .unwrap();
    if lo == hi {
        return false;
    }
    let side = partition(g, &t.plate, lo, hi, |j| {
        let f = rock[j];
        1. + (3. * f.weakness + 2. * thermal[j].max(0.) + f.stress.dot(axis).abs()).clamp(0., 8.)
    });
    let second = side.iter().filter(|&&x| x == 1).count();
    if second.min(count - second) < (count / 8).max(3) {
        return false;
    }
    let mut plate = t.plates[id];
    let spin = center.cross(axis) * 1.5;
    let fraction = second as f64 / count as f64;
    plate.omega = plate.omega + spin * (1. - fraction);
    t.plates[id].omega = t.plates[id].omega - spin * fraction;
    if child == t.plates.len() {
        t.plates.push(plate)
    } else {
        t.plates[child] = plate;
    }
    for (k, v) in t.plate.iter_mut().zip(side) {
        if v == 1 {
            *k = child as u8;
        }
    }
    true
}

fn partition(g: &Globe, ids: &[u8], lo: usize, hi: usize, cost: impl Fn(usize) -> f64) -> Vec<u8> {
    let mut side = vec![255; ids.len()];
    let mut dist = vec![u64::MAX; ids.len()];
    let mut q = BinaryHeap::new();
    for (i, k) in [(lo, 0u8), (hi, 1)] {
        dist[i] = 0;
        q.push(Reverse((0u64, i, k)));
    }
    while let Some(Reverse((d, i, k))) = q.pop() {
        if side[i] != 255 {
            continue;
        }
        side[i] = k;
        for (j, &len) in g.adj[i].iter().zip(&g.length[i]) {
            let j = *j as usize;
            if j >= ids.len() || ids[j] != ids[lo] || side[j] != 255 {
                continue;
            }
            let alt = d + (cost(j) * len as f64 * 1e8) as u64;
            if alt < dist[j] {
                dist[j] = alt;
                q.push(Reverse((alt, j, k)));
            }
        }
    }
    side
}

#[cfg(test)]
mod tests {
    use super::*;
    #[test]
    fn pair_impulses_do_not_leak() {
        for reverse in [false, true] {
            let mut events = Events::new();
            let mut edges = [(1, 2, 12.), (1, 3, 1.), (1, 2, 3.)];
            if reverse {
                edges.reverse();
            }
            for (a, b, q) in edges {
                events.contact(a, b, q);
            }
            assert_eq!(events.pairs[SLOTS + 2].current, 15.);
            assert_eq!(events.pairs[SLOTS + 3].current, 1.);
            events.clear(2);
            assert_eq!(events.pairs[SLOTS + 2].current, 0.);
            assert_eq!(events.pairs[SLOTS + 3].current, 1.);
        }
    }
    #[test]
    fn rift_creates_two_connected_regions() {
        let g = Globe::new(4);
        let ids = vec![0; g.p.len()];
        let mut side = partition(&g, &ids, 0, 3, |i| 1. + g.p[i].1.abs());
        assert_eq!(side[0], 0);
        assert_eq!(side[3], 1);
        let original = side.clone();
        super::super::connect::Connectivity::default().repair(&g, &mut side);
        assert_eq!(side, original);
    }
}
