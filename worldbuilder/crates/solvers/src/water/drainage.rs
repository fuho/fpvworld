//! Reconcile the refined bed and the annual lake stages with the liquid
//! inventory. The climate grid owns snow and ice, the drainage grid owns
//! the final shoreline. Depth * solid angle * R² is a volume in m³.
use super::{fill, Budget, Planet};
use crate::flood::{priority, Flow};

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
        self.coarse_coast = Some((self.z[..coarse].to_vec(), reference));
        if elapsed > 0. && reference.ocean_m3 > 0. {
            let (flow, _) = route(self);
            super::incision::grade(self, &flow, elapsed);
        }
        // Extend enclosed sea identity only onto interpolated wet edges.
        for &[a, b] in &self.mesh.parents[coarse..] {
            let (a, b) = (a as usize, b as usize);
            isolated.push((isolated[a] && self.z[a] < 0.) || (isolated[b] && self.z[b] < 0.));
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

fn route(t: &mut Planet) -> (Flow, Vec<f32>) {
    let g = &t.mesh;
    let n = g.p.len();
    let r = t.phys.radius_km * 1000.;
    let mut flow = priority(&t.z, |i| t.z[i] <= 0., |i| g.near(i));
    t.q.resize(n, 0.);
    t.lake.resize(n, 0.);
    t.basin.resize(n, 0);
    t.salt.resize(n, false);
    t.salt.fill(false);
    t.q.fill(0.);
    let mut evap = vec![0.; n];
    let mut root = vec![0; n];
    for &i in &flow.order {
        let a = g.area[i] as f64 * r * r / 31557600.;
        let j = flow.receiver[i];
        if t.z[i] > 0. {
            t.q[i] = (a * t.rain[i] as f64 * 0.00045) as f32
        }
        root[i] = i;
        if flow.line[i] > t.z[i] {
            if flow.line[j] > t.z[j] {
                root[i] = root[j]
            }
            evap[root[i]] += (a * (0.15 + 0.07 * t.temp[i].max(0.) as f64)) as f32;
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
            let loss =
                g.area[i] as f64 * r * r / 31557600. * (0.15 + 0.07 * t.temp[i].max(0.) as f64);
            if budget <= loss {
                let next = cells.get(index + 1).map_or(flow.line[i], |&j| t.z[j]);
                level[k] = t.z[i] + (next - t.z[i]) * (budget / loss) as f32;
                break;
            }
            budget -= loss;
        }
    }
    for &i in &flow.order {
        let j = flow.receiver[i];
        t.basin[i] = if i == j { i as u32 } else { t.basin[j] };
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
    for &i in &flow.order {
        let j = flow.receiver[i];
        let downstream = t.z[j] + t.lake[j];
        if t.z[i] + t.lake[i] < downstream {
            if t.salt[i] || t.water.total_m3 == 0. {
                flow.receiver[i] = i;
            } else {
                t.lake[i] = (downstream - t.z[i]).next_up();
            }
        }
        t.basin[i] = if flow.receiver[i] == i {
            i as u32
        } else {
            t.basin[j]
        };
    }
    (flow, evap)
}
