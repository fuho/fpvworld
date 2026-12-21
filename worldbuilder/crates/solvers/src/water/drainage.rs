//! Reconcile the refined bed and the annual lake stages with the liquid
//! inventory. The climate grid owns snow and ice, the drainage grid owns
//! the final shoreline. Depth * solid angle * R² is a volume in m³.
use super::{fill, Budget, Planet};
use crate::flood::{priority_basins, Flow};
use planet_topology::ico::Globe;
use std::cmp::Reverse;
use std::collections::{BinaryHeap, VecDeque};

impl Planet {
    // Restore the exact coarse solution on a climate-only cache hit.
    pub fn restore_coast(&mut self) {
        if let Some((bed, budget)) = self.coarse_coast.take() {
            self.z = bed;
            self.water = budget;
        }
    }

    pub(crate) fn route_water(&mut self, elapsed: f64) -> (Flow, Vec<f32>) {
        if self.reservoir.is_none() {
            return route(self);
        }
        let r2 = (self.phys.radius_km * 1000.).powi(2);
        let reference = self.water;
        let mut isolated = self.storage.isolated.clone();
        let coarse = isolated.len();
        if elapsed > 0. && reference.ocean_m3 > 0. {
            // Multi-step progressive sill-breaching & alluvial basin filling.
            // Recompute spill paths and accommodation as overflowing lake lips incise.
            let mut remaining = elapsed.min(168.);
            while remaining > 0. {
                let (flow, _) = {
                    let _p = crate::prof::scope("drainage.grading_route");
                    route(self)
                };
                let mut land_area = 0.;
                let mut humid_lake_area = 0.;
                let mut salt_lake_area = 0.;
                for i in 0..self.z.len() {
                    if self.z[i] > 0. {
                        let ai = self.mesh.area[i] as f64;
                        land_area += ai;
                        if self.lake[i] > 0. {
                            if self.salt[i] {
                                salt_lake_area += ai;
                            } else {
                                humid_lake_area += ai;
                            }
                        }
                    }
                }
                if land_area > 0.
                    && humid_lake_area / land_area < 0.004
                    && salt_lake_area / land_area < 0.004
                {
                    break;
                }
                let step = remaining.min(12.);
                {
                    let _p = crate::prof::scope("drainage.grading_incision");
                    super::incision::grade(self, &flow, step);
                }
                remaining -= step;
            }
        }
        // Storage uses a local datum for the whole depression, including
        // exposed banks. An interior midpoint must stay in that datum even
        // when both parents are dry. On the rim only extend the wet shore.
        for &[a, b] in &self.mesh.parents[coarse..] {
            let (a, b) = (a as usize, b as usize);
            isolated.push(
                (isolated[a] && isolated[b])
                    || (isolated[a] && self.z[a] < 0.)
                    || (isolated[b] && self.z[b] < 0.),
            );
        }
        let base = self.z.clone();
        let mut sea = base.clone();
        let dry = base.iter().copied().fold(0., f32::max) + 1.;
        let mut enclosed = 0.;
        let mut enclosed_area = 0.;
        let area = self.mesh.area.iter().map(|&a| a as f64).sum::<f64>();
        for (i, h) in sea.iter_mut().enumerate() {
            if isolated[i] {
                if *h < 0. {
                    enclosed -= *h as f64 * self.mesh.area[i] as f64 * r2;
                    enclosed_area += self.mesh.area[i] as f64;
                }
                *h = dry;
            }
        }
        let least = self
            .cycle
            .iter()
            .map(|b| b.ocean_m3)
            .fold(reference.ocean_m3, f64::min);
        // Refinement may change the represented enclosed volume. Never
        // spend water already assigned to peak glacial ice.
        if enclosed > least {
            let scale = least / enclosed;
            for (i, h) in self.z.iter_mut().enumerate() {
                if isolated[i] && *h < 0. {
                    *h = (*h as f64 * scale) as f32;
                }
            }
            enclosed = least;
            if scale == 0. {
                enclosed_area = 0.;
            }
        }
        let capacity = (least - enclosed).max(0.);
        let mut level = 0.;
        let mut pass = 0;
        let _prof_ll = crate::prof::scope("drainage.level_loop");
        let (routing, lakes) = loop {
            let (mut flow, evap) = route(self);
            let lakes = self.limit_lakes(&mut flow, capacity, r2);
            let target = (reference.ocean_m3 - enclosed - lakes).max(0.) / r2;
            let (next, _) = fill(&sea, &self.mesh.area, target, level);
            if (next - level).abs() < 0.0005 || pass == 6 {
                break ((flow, evap), lakes);
            }
            level = next;
            for i in 0..base.len() {
                if !isolated[i] {
                    self.z[i] = (base[i] as f64 - level) as f32;
                }
            }
            pass += 1;
        };
        let update = |b: &mut Budget| {
            b.lake_m3 = lakes;
            b.ocean_m3 = (b.ocean_m3 - lakes).max(0.);
            b.enclosed_m3 = enclosed.min(b.ocean_m3);
            let (height, wet) = fill(
                &sea,
                &self.mesh.area,
                (b.ocean_m3 - b.enclosed_m3) / r2,
                level,
            );
            b.level_m = reference.level_m + height;
            b.coverage = (wet + enclosed_area) / area;
        };
        update(&mut self.water);
        for b in &mut self.cycle {
            update(b);
        }
        if let Some(last) = self.cycle.last() {
            self.lowstand = last.level_m - self.water.level_m;
        }
        routing
    }

    // A very dry world may not have enough water to sustain all potential
    // spill stages. Lower each lake surface by the same head until the
    // combined storage fits. Preserve a flat surface within each basin.
    fn limit_lakes(&mut self, flow: &mut Flow, capacity: f64, r2: f64) -> f64 {
        let volume = |lake: &[f32]| {
            lake.iter()
                .enumerate()
                .filter(|(i, _)| self.z[*i] > 0.)
                .map(|(i, &h)| h as f64 * self.mesh.area[i] as f64 * r2)
                .sum::<f64>()
        };
        let wanted = volume(&self.lake);
        if wanted <= capacity {
            return wanted;
        }
        let mut floor = Vec::new();
        let mut weights = Vec::new();
        for (i, &h) in self.lake.iter().enumerate() {
            if self.z[i] > 0. && h > 0. {
                floor.push(-h);
                weights.push(self.mesh.area[i]);
            }
        }
        let drop = fill(&floor, &weights, capacity / r2, 0.).0 as f32;
        for (i, h) in self.lake.iter_mut().enumerate() {
            if self.z[i] > 0. && *h > 0. {
                *h = (*h + drop.next_down()).max(0.);
                self.salt[i] = true;
            }
        }
        for &i in &flow.order {
            let j = flow.receiver[i];
            if self.z[i] + self.lake[i] < self.z[j] + self.lake[j] {
                flow.receiver[i] = i;
            }
            self.basin[i] = if flow.receiver[i] == i {
                i as u32
            } else {
                self.basin[j]
            };
        }
        volume(&self.lake).min(capacity)
    }
}

// After evaporation only reroute within the same closed water budget.
struct Drawdown<'a> {
    root: &'a [usize],
    salt: &'a [bool],
    lake: &'a [f32],
}

// Priority flood finds spill heights, but its first visitor on a flat
// depends on queue order. Route exposed flats toward actual lower edges.
// Never cut across a submerged cell or invent a new outlet for a sink.
fn drain_flats(g: &Globe, z: &[f32], flow: &mut Flow, drawdown: Option<Drawdown<'_>>) -> bool {
    let dry = |i: usize| match &drawdown {
        None => z[i] > 0. && z[i] == flow.line[i],
        Some(d) => d.salt[i] && d.lake[i] == 0.,
    };
    let connected = |i: usize, j: usize| drawdown.as_ref().is_none_or(|d| d.root[i] == d.root[j]);
    let same = |i: usize, j: usize| dry(j) && z[j] == z[i] && connected(i, j);
    if !flow
        .receiver
        .iter()
        .enumerate()
        .any(|(i, &j)| i != j && dry(i) && same(i, j))
    {
        return false;
    }

    let mut banks = VecDeque::new();
    let mut clearance = vec![u32::MAX; z.len()];
    let mut exits = BinaryHeap::new();
    let mut cost = vec![f64::INFINITY; z.len()];
    for i in 0..z.len() {
        if !dry(i) || !g.near(i).any(|j| same(i, j)) {
            continue;
        }
        if g.near(i).any(|j| z[j] > z[i]) {
            clearance[i] = 0;
            banks.push_back(i);
        }
        // Within a closed pool a lower bed is either exposed downhill
        // or submerged at/below this bank. Prefer the steepest entry.
        let bed = |j: usize| {
            if drawdown.is_some() {
                z[j]
            } else {
                flow.line[j]
            }
        };
        let slope = |j: usize| (z[i] - bed(j)) as f64 / (g.p[i] - g.p[j]).len();
        if let Some(j) = g
            .near(i)
            .filter(|&j| connected(i, j) && bed(j) < z[i])
            .max_by(|&a, &b| slope(a).total_cmp(&slope(b)).then(b.cmp(&a)))
        {
            flow.receiver[i] = j;
            cost[i] = 0.;
            exits.push(Reverse((0u64, i)));
        }
    }
    if exits.is_empty() {
        return false;
    }
    // Measure distance from the high rim in mesh rings. A path along
    // the bank costs twice its length, tending to unit cost inland.
    while let Some(i) = banks.pop_front() {
        for j in g.near(i) {
            if same(i, j) && clearance[j] == u32::MAX {
                clearance[j] = clearance[i] + 1;
                banks.push_back(j);
            }
        }
    }
    let resistance = |i: usize| 1. + 1. / (1. + clearance[i] as f64);
    let length =
        |i: usize, j: usize| (g.p[i] - g.p[j]).len() * (resistance(i) + resistance(j)) * 0.5;
    let mut settled = Vec::new();
    // Nonnegative distances sort in IEEE bit order. Each new link
    // strictly decreases cost within its flat, then drops in elevation.
    while let Some(Reverse((bits, i))) = exits.pop() {
        if bits != cost[i].to_bits() {
            continue;
        }
        settled.push(i);
        for j in g.near(i) {
            if !same(i, j) {
                continue;
            }
            let next = cost[i] + length(i, j);
            if next < cost[j] {
                cost[j] = next;
                exits.push(Reverse((next.to_bits(), j)));
            }
        }
    }
    // Shortest paths alone form parallel tracks on a broad plain.
    // Prefer joining a nearby channel as its contributing area grows.
    // Discount only the entry edge, never the gradient to the outlet.
    let mut area = g.area.clone();
    for &i in settled.iter().rev() {
        if cost[i] == 0. {
            continue;
        }
        let path = |j: usize| cost[j] + length(i, j) * libm::sqrt((g.area[j] / area[j]) as f64);
        let j = g
            .near(i)
            .filter(|&j| same(i, j) && cost[j] < cost[i])
            .min_by(|&a, &b| path(a).total_cmp(&path(b)).then(a.cmp(&b)))
            .expect("a settled interior cell has a lower-cost predecessor");
        flow.receiver[i] = j;
        area[j] += area[i];
    }
    // A rerouted link can point later in the original pop order.
    // Emit its downstream chain first, preserving other branch order.
    let mut seen = vec![false; z.len()];
    let mut order = Vec::with_capacity(z.len());
    for &start in &flow.order {
        let first = order.len();
        let mut i = start;
        while !seen[i] {
            seen[i] = true;
            order.push(i);
            i = flow.receiver[i];
        }
        order[first..].reverse();
    }
    flow.order = order;
    true
}

/// Tarboton (1997) D∞ continuous steepest-descent flow routing on spherical
/// icosahedron facets. Breaks 6-neighbor hex-edge bias while strictly preserving
/// a cycle-free DAG (every reassigned link strictly lowers `flow.line`).
fn dinf_route(g: &Globe, z: &[f32], flow: &mut Flow) {
    let n = z.len();
    let mut best_slope = vec![0.; n];
    let mut best_dir = vec![planet_math::V::default(); n];
    let mut best_pair = vec![(0usize, 0usize); n];
    let mut best_frac = vec![0.; n];
    let mut best_step = vec![0.; n];
    let mut best_key = vec![(usize::MAX, usize::MAX); n];

    for &[u, v, w] in g.tris() {
        let corners = [
            (u as usize, v as usize, w as usize),
            (v as usize, w as usize, u as usize),
            (w as usize, u as usize, v as usize),
        ];
        for (i, a, b) in corners {
            if z[i] <= 0. || flow.line[i] > z[i] {
                continue;
            }
            let pi = g.p[i];
            let ea = g.p[a] - pi;
            let eb = g.p[b] - pi;
            let la = ea.len();
            let lb = eb.len();
            if la <= 1e-12 || lb <= 1e-12 {
                continue;
            }
            let eu = ea * (1. / la);
            let proj = eb.dot(eu);
            let v_vec = eb - eu * proj;
            let vy = v_vec.len();
            if vy <= 1e-12 {
                continue;
            }
            let ev = v_vec * (1. / vy);
            let hi = flow.line[i] as f64;
            let ha = flow.line[a] as f64;
            let hb = flow.line[b] as f64;
            let da = hi - ha;
            let db = hi - hb;
            let s1 = da / la;
            let s2 = (db - s1 * proj) / vy;
            let ac = libm::atan2(vy, proj);
            let rg = libm::atan2(s2, s1);
            let (slope, frac, dir) = if rg > 0. && rg < ac && ac > 1e-9 {
                let sl = libm::sqrt(s1 * s1 + s2 * s2);
                if sl > 0. {
                    (sl, rg / ac, (eu * (s1 / sl) + ev * (s2 / sl)).unit())
                } else {
                    (0., 0., planet_math::V::default())
                }
            } else {
                let sa = da / la;
                let sb = db / lb;
                if sa >= sb {
                    (sa, 0., eu)
                } else {
                    (sb, 1., eb * (1. / lb))
                }
            };
            if slope <= 0. {
                continue;
            }
            let key = (a.min(b), a.max(b));
            if slope > best_slope[i] + 1e-12
                || ((slope - best_slope[i]).abs() <= 1e-12 && key < best_key[i])
            {
                best_slope[i] = slope;
                best_dir[i] = dir;
                best_pair[i] = (a, b);
                best_frac[i] = frac;
                best_step[i] = 0.5 * (la + lb);
                best_key[i] = key;
            }
        }
    }

    let mut changed = false;
    for i in 0..n {
        if z[i] <= 0. || flow.line[i] > z[i] || best_slope[i] <= 0. {
            continue;
        }
        let (a, b) = best_pair[i];
        let a_ok = flow.line[a] < flow.line[i];
        let b_ok = flow.line[b] < flow.line[i];
        if !a_ok && !b_ok {
            continue;
        }
        let chosen = if a_ok && !b_ok {
            a
        } else if b_ok && !a_ok {
            b
        } else {
            let frac = best_frac[i];
            if frac <= 0. {
                a
            } else if frac >= 1. {
                b
            } else {
                let pi = g.p[i];
                let dir = best_dir[i];
                let mut side = pi.cross(dir).unit();
                if (g.p[b] - g.p[a]).dot(side) < 0. {
                    side = side * -1.;
                }
                let s = pi.dot(side) / (best_step[i] * 1.15);
                let u = s - libm::floor(s);
                if u < frac {
                    b
                } else {
                    a
                }
            }
        };
        if flow.receiver[i] != chosen {
            flow.receiver[i] = chosen;
            changed = true;
        }
    }

    if changed {
        let mut seen = vec![false; n];
        let mut order = Vec::with_capacity(n);
        for &start in &flow.order {
            let first = order.len();
            let mut i = start;
            while !seen[i] {
                seen[i] = true;
                order.push(i);
                i = flow.receiver[i];
            }
            order[first..].reverse();
        }
        flow.order = order;
    }
    flow.dinf_dir = best_dir;
}

fn route(t: &mut Planet) -> (Flow, Vec<f32>) {
    let g = &t.mesh;
    let n = g.p.len();
    let r = t.phys.radius_km * 1000.;
    let mut flow = {
        let _p = crate::prof::scope("route.priority_basins");
        priority_basins(&t.z, |i| t.z[i] <= 0., |i| g.near(i))
    };
    {
        let _p = crate::prof::scope("route.drain_flats");
        drain_flats(g, &t.z, &mut flow, None);
    }
    {
        let _p = crate::prof::scope("route.dinf_route");
        dinf_route(g, &t.z, &mut flow);
    }
    let _prof_es = crate::prof::scope("route.evap_salt");
    t.q.resize(n, 0.);
    t.lake.resize(n, 0.);
    t.basin.resize(n, 0);
    t.salt.resize(n, false);
    t.salt.fill(false);
    let mut evap = vec![0.; n];
    let mut root = vec![0; n];
    let annual_area = |i: usize| g.area[i] as f64 * r * r / 31557600.;
    let runoff = |i: usize| {
        if t.z[i] > 0. {
            (annual_area(i) * t.rain[i] as f64 * 0.00045) as f32
        } else {
            0.
        }
    };
    // The inflow above already counts 45% of local rain as runoff.
    // Once flooded, the other 55% falls directly on open water. The
    // resulting net loss can be negative in a humid catchment.
    let net_loss = |i: usize| {
        annual_area(i) * (0.15 + 0.07 * t.temp[i].max(0.) as f64 - 0.00055 * t.rain[i] as f64)
    };
    for &i in &flow.order {
        let j = flow.receiver[i];
        t.q[i] = runoff(i);
        root[i] = i;
        if flow.line[i] > t.z[i] {
            if flow.line[j] > t.z[j] {
                root[i] = root[j]
            }
            evap[root[i]] += net_loss(i) as f32;
        }
    }
    for &i in flow.order.iter().rev() {
        let j = flow.receiver[i];
        if evap[i] > 0. && t.q[i] <= evap[i] {
            t.salt[i] = true;
            flow.receiver[i] = i;
        } else if i != j {
            t.q[j] += (t.q[i] - evap[i]).max(0.);
        }
    }
    // A closed depression has one water surface. Count the evaporation
    // of progressively higher inundated cells until it balances inflow.
    // The last cell is fractionally wet. Spill links within this storage
    // remain in the routing graph, not in the open channel geometry.
    let mut closed: Vec<_> = (0..n)
        .filter(|&i| t.salt[root[i]] && flow.line[i] > t.z[i])
        .collect();
    closed.sort_unstable_by(|&a, &b| {
        root[a]
            .cmp(&root[b])
            .then(t.z[a].total_cmp(&t.z[b]))
            .then(a.cmp(&b))
    });
    let mut level = flow.line.clone();
    for cells in closed.chunk_by(|&i, &j| root[i] == root[j]) {
        let k = root[cells[0]];
        let mut budget = t.q[k] as f64;
        for (index, &i) in cells.iter().enumerate() {
            let loss = net_loss(i);
            if loss > 0. && budget <= loss {
                let next = cells.get(index + 1).map_or(flow.line[i], |&j| t.z[j]);
                level[k] = t.z[i] + (next - t.z[i]) * (budget / loss) as f32;
                break;
            }
            budget -= loss;
        }
    }
    for &i in &flow.order {
        let k = root[i];
        t.salt[i] = t.salt[k];
        t.lake[i] = if t.z[i] <= 0. {
            -t.z[i]
        } else {
            (level[k] - t.z[i]).max(0.)
        };
    }
    // A partially evaporated lake can expose an uphill spill path.
    // End the reach in that closed depression. Wet spill surfaces are
    // rounded upward by one ULP if f32 subtraction reversed their order.
    let mut changed = false;
    for &i in &flow.order {
        let j = flow.receiver[i];
        let downstream = t.z[j] + t.lake[j];
        let uphill = t.z[i] + t.lake[i] < downstream;
        // A closed lake cannot discharge back onto its exposed bank,
        // even if the two heads tie at the waterline.
        if (t.salt[i] && t.lake[i] > 0. && t.lake[j] == 0.)
            || (uphill && (t.salt[i] || t.water.total_m3 == 0.))
        {
            flow.receiver[i] = i;
            changed = true;
        } else if uphill {
            t.lake[i] = (downstream - t.z[i]).next_up();
        }
    }
    // The spill surface can conceal a dry floodplain until the evaporative
    // balance is known. Re-accumulate on the new paths without changing
    // the total supply or stage of any closed pool.
    if !closed.is_empty() {
        let pools = Drawdown {
            root: &root,
            salt: &t.salt,
            lake: &t.lake,
        };
        changed |= drain_flats(g, &t.z, &mut flow, Some(pools));
    }
    if changed {
        for &i in &flow.order {
            t.q[i] = runoff(i);
        }
        for &i in flow.order.iter().rev() {
            let j = flow.receiver[i];
            if t.salt[i] {
                evap[i] = if i == j { t.q[i] } else { 0. };
            }
            if i != j {
                t.q[j] += (t.q[i] - evap[i]).max(0.);
            }
        }
    }
    for &i in &flow.order {
        let j = flow.receiver[i];
        t.basin[i] = if j == i { i as u32 } else { t.basin[j] };
    }
    (flow, evap)
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn dry_basin_interior_keeps_one_datum_after_refinement() {
        let w = planet_core::World::parse(r#"{"schema_version":3,"master_seed":"bank"}"#).unwrap();
        let mut p = Planet::new(&w, true);
        p.mesh = Globe::new(1);
        let coarse = p.mesh.p.len();
        p.storage.isolated = vec![false; coarse];
        p.mesh.refine();
        let [a, b] = p.mesh.parents[coarse].map(|i| i as usize);
        p.storage.isolated[a] = true;
        p.storage.isolated[b] = true;
        p.z = vec![-100.; p.mesh.p.len()];
        p.z[a] = 72.;
        p.z[b] = 72.;
        p.z[coarse] = 72.;
        let r2 = (p.phys.radius_km * 1000.).powi(2);
        let volume = p
            .mesh
            .area
            .iter()
            .zip(&p.z)
            .filter(|&(_, &z)| z < 0.)
            .map(|(&area, _)| area as f64 * r2 * 103.)
            .sum();
        p.reservoir = Some(volume);
        p.water.total_m3 = volume;
        p.water.ocean_m3 = volume;
        p.route_water(0.);
        assert!((p.water.level_m - 3.).abs() < 1e-5);
        assert_eq!([a, coarse, b].map(|i| p.z[i]), [72.; 3]);
        assert_eq!(p.z[coarse + 1], -103.);
    }

    #[test]
    fn direct_rain_over_lake_is_counted_once() {
        let w = planet_core::World::parse(r#"{"schema_version":3,"master_seed":"lake"}"#).unwrap();
        let mut p = Planet::new(&w, true);
        p.z.fill(-10.);
        for i in p.mesh.near(0) {
            p.z[i] = 30.;
        }
        p.z[0] = 10.;
        p.temp.fill(0.);
        p.rain.fill(0.);
        p.rain[0] = 200.;
        // The lake gets the full 200 mm, loses 150 and spills 50.
        // Treating it as land would yield only 90 mm and close it.
        let (flow, loss) = route(&mut p);
        assert!(!p.salt[0] && p.lake[0] == 20.);
        let expected =
            0.05 * p.mesh.area[0] as f64 * (p.phys.radius_km * 1000.).powi(2) / 31557600.;
        assert!(((p.q[0] - loss[0]) as f64 / expected - 1.).abs() < 1e-5);
        assert_eq!(p.q[flow.receiver[0]], p.q[0] - loss[0]);
    }

    #[test]
    fn evaporating_basin_drains_exposed_shelf_into_remaining_water() {
        let w = planet_core::World::parse(r#"{"schema_version":3,"master_seed":"shelf"}"#).unwrap();
        let mut p = Planet::new(&w, true);
        p.mesh = Globe::new(4);
        // A closed bowl with a broad shelf. The flood fills it to the
        // rim, but the annual water supply only reaches the shelf.
        p.z = p
            .mesh
            .p
            .iter()
            .map(|v| {
                if v.2 > 0.96 {
                    10.
                } else if v.2 > 0.6 {
                    40.
                } else if v.2 > 0.4 {
                    90.
                } else {
                    -10.
                }
            })
            .collect();
        p.rain.fill(700.);
        p.temp.fill(20.);
        let (flow, evap) = route(&mut p);
        let mut shelf = 0;
        let mut incoming = 0.;
        let mut loss = 0.;
        for &i in &flow.order {
            if p.basin[i] as usize == i {
                loss += evap[i] as f64;
            }
            if p.salt[p.basin[i] as usize] {
                incoming += p.mesh.area[i] as f64 * (p.phys.radius_km * 1000.).powi(2) / 31557600.
                    * 700.
                    * 0.00045;
            }
            if p.z[i] == 40. {
                shelf += 1;
                assert!(flow.line[i] > 40. && p.lake[i] == 0.);
                assert!(p.lake[p.basin[i] as usize] > 0.);
            }
        }
        assert!(shelf > 100 && loss > 0.);
        assert!((loss / incoming - 1.).abs() < 1e-5);
    }

    #[test]
    fn exposed_flat_drains_to_both_exits_independent_of_neighbor_order() {
        let g = Globe::new(3);
        let mut z = vec![40.; g.p.len()];
        z[0] = -1.;
        z[3] = -1.;
        // A high rim on one side of the plateau.
        for (i, p) in g.p.iter().enumerate() {
            if p.2 > 0.6 {
                z[i] = 90. + p.2 as f32;
            }
        }
        let mut forward = priority_basins(&z, |i| z[i] < 0., |i| g.near(i));
        let mut backward = priority_basins(
            &z,
            |i| z[i] < 0.,
            |i| g.near(i).collect::<Vec<_>>().into_iter().rev(),
        );
        let original = forward.receiver.clone();
        drain_flats(&g, &z, &mut forward, None);
        drain_flats(&g, &z, &mut backward, None);
        assert_ne!(original, forward.receiver);
        assert_eq!(forward.line, z);
        let mut seen = vec![false; z.len()];
        for &i in &forward.order {
            let j = forward.receiver[i];
            assert!(!seen[i] && (seen[j] || (i == j && z[i] < 0.)));
            seen[i] = true;
            if z[i] == 40. {
                assert_eq!(j, backward.receiver[i]);
                assert!(z[j] <= z[i]);
                if g.near(i).any(|k| z[k] < z[i]) {
                    assert!(z[j] < z[i]);
                }
            }
        }
        assert!(seen.into_iter().all(|v| v));
    }

    #[test]
    fn dinf_breaks_hex_lattice_bias_on_oblique_slope() {
        let g = Globe::new(4);
        let n = g.p.len();
        // Oblique tilted plane whose true gradient does not align with any icosphere edge.
        let dir = planet_math::V(0.62, 0.37, 0.69).unit();
        let z: Vec<f32> =
            g.p.iter()
                .map(|&p| (p.dot(dir) * 2000. + 200.) as f32)
                .collect();
        let mut flow = priority_basins(&z, |i| z[i] <= 0., |i| g.near(i));
        drain_flats(&g, &z, &mut flow, None);
        dinf_route(&g, &z, &mut flow);
        assert_eq!(flow.dinf_dir.len(), n);
        // Verify cycle-free DAG order and strict water-surface descent on reassigned links.
        let mut rank = vec![0usize; n];
        for (idx, &i) in flow.order.iter().enumerate() {
            rank[i] = idx;
        }
        let mut oblique_hits = 0usize;
        let mut pairs = 0usize;
        for i in 0..n {
            let j = flow.receiver[i];
            assert!(i == j || rank[j] < rank[i], "cycle detected at {i} -> {j}");
            if z[i] > 0. && flow.line[i] == z[i] && flow.dinf_dir[i].len() > 0.5 {
                let target = (dir * -1.).tangent(g.p[i]).unit();
                if flow.dinf_dir[i].dot(target) > 0.99 {
                    oblique_hits += 1;
                }
                pairs += 1;
            }
        }
        assert!(
            pairs > 100 && oblique_hits * 100 / pairs >= 95,
            "expected continuous D∞ gradient alignment >= 95%, got {oblique_hits}/{pairs}"
        );
    }

    #[test]
    fn multi_step_sill_breaching_drains_shallow_pits_and_keeps_deep_sinks() {
        let w = planet_core::World::parse(r#"{"schema_version":3,"master_seed":"sill"}"#).unwrap();
        let mut p = Planet::new(&w, true);
        p.mesh = Globe::new(4);
        let n = p.mesh.p.len();
        p.storage.isolated = vec![false; n];
        p.z = vec![-200.; n];
        p.rain = vec![1400.; n];
        p.temp = vec![12.; n];
        // Island with a shallow overflowing basin (1-ring around vertex 0) behind a 175 m sill lip,
        // sloping smoothly down to the surrounding ocean outside the rim.
        let mut ring1 = vec![false; n];
        let mut ring2 = vec![false; n];
        ring1[0] = true;
        for j in p.mesh.near(0) {
            ring1[j] = true;
        }
        for i in 0..n {
            if ring1[i] {
                for j in p.mesh.near(i) {
                    if !ring1[j] {
                        ring2[j] = true;
                    }
                }
            }
        }
        let center = p.mesh.p[0];
        for (i, &pt) in p.mesh.p.iter().enumerate() {
            let dot = pt.dot(center);
            if ring1[i] {
                p.z[i] = 150.;
            } else if ring2[i] {
                p.z[i] = 175.;
            } else if dot > 0.65 {
                p.z[i] = (40. + (dot - 0.65) * 380.) as f32;
            }
        }
        let shallow = 0usize;
        p.rain.fill(2400.);
        let r2 = (p.phys.radius_km * 1000.).powi(2);
        let vol = p
            .mesh
            .area
            .iter()
            .zip(&p.z)
            .map(|(&a, &z)| (-z as f64).max(0.) * a as f64 * r2)
            .sum();
        p.reservoir = Some(vol);
        p.water.total_m3 = vol;
        p.water.ocean_m3 = vol;
        let _ = route(&mut p);
        let initial_depth = p.lake[shallow];
        assert!(initial_depth > 5., "expected initial shallow lake > 5 m");
        let _ = p.route_water(64.);
        assert!(
            p.lake[shallow] < initial_depth * 0.5,
            "expected multi-step sill breaching to lower shallow lake: {initial_depth} -> {}",
            p.lake[shallow]
        );
    }
}
