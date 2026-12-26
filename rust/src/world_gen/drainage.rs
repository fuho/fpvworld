use super::*;
use std::cmp::{Ordering, Reverse};
use std::collections::BinaryHeap;

#[derive(PartialEq, Debug)]
pub(super) struct Node(pub f32, pub usize);
impl Eq for Node {}
impl Ord for Node {
    fn cmp(&self, b: &Self) -> Ordering {
        self.0.total_cmp(&b.0).then(self.1.cmp(&b.1))
    }
}
impl PartialOrd for Node {
    fn partial_cmp(&self, b: &Self) -> Option<Ordering> {
        Some(self.cmp(b))
    }
}

pub(super) struct Drain {
    pub head: Vec<f32>,
    pub next: Vec<usize>,
    pub order: Vec<usize>,
    pub q: Vec<f32>,
    pub rain: f32,
    pub retained: f32,
}
pub(super) fn flood(h: &[f32], rain: f32, r: &Recipe, rainfall: &[f32]) -> Drain {
    let grid = r.grid;
    let mut head = vec![f32::INFINITY; grid.len()];
    let mut next = vec![0; grid.len()];
    let mut order = Vec::with_capacity(grid.len());
    let mut queue = BinaryHeap::new();
    for i in 0..grid.len() {
        if i % grid.cols() == 0
            || i % grid.cols() == grid.cols() - 1
            || i / grid.cols() == 0
            || i / grid.cols() == grid.rows() - 1
        {
            let outlet = match r.outlet.as_str() {
                "north" => i / grid.cols() == 0,
                "south" => i / grid.cols() == grid.rows() - 1,
                "east" => i % grid.cols() == grid.cols() - 1,
                "west" => i % grid.cols() == 0,
                _ => true,
            };
            if !outlet {
                continue;
            }
            head[i] = h[i].max(r.sea);
            next[i] = i;
            queue.push(Reverse(Node(head[i], i)));
        }
    }
    while let Some(Reverse(Node(z, i))) = queue.pop() {
        order.push(i);
        let mut best = 0.;
        for (j, d) in grid.adjacent(i) {
            if head[j].is_infinite() {
                head[j] = h[j].max(z);
                next[j] = i;
                queue.push(Reverse(Node(head[j], j)));
            }
            // On flats retain the discovery parent. Equal heads are never cycles.
            let slope = (z - head[j]) / d;
            if slope > best && next[i] != i {
                next[i] = j;
                best = slope;
            }
        }
    }
    // Integrate over the physical domain. Boundary samples own half a
    // cell in each boundary direction; one relative unit represents 16 m².
    let mut q = vec![rain * (grid.step() / 4.).powi(2); grid.len()];
    let (mut input, mut retained) = (0f64, 0f64);
    let [dx, dy] = r.wind_dir();
    for (i, v) in q.iter_mut().enumerate() {
        let [x, y] = grid.xy(i);
        let diff = h[i] - h[grid.index([x - 70. * dx, y - 70. * dy])];
        if x.abs() == grid.east() {
            *v *= 0.5;
        }
        if y.abs() == grid.north() {
            *v *= 0.5;
        }
        *v *=
            (1. + r.shadow * (diff / 32.).tanh() + rainfall.get(i).copied().unwrap_or(0.)).max(0.);
        let soil = 0.6 + 0.4 * noise(r.seed, (x - r.origin[0]) / 90., (y - r.origin[1]) / 90.);
        let cover = unit(0.5 + noise(r.seed ^ 853, x / 78., y / 78.));
        let absorbed = *v * r.infiltration * unit(soil * 0.8 + cover * 0.2);
        input += *v as f64;
        retained += absorbed as f64;
        *v -= absorbed;
    }
    for &i in order.iter().rev() {
        if i != next[i] {
            q[next[i]] += q[i];
        }
    }
    Drain {
        rain: input as f32,
        retained: retained as f32,
        head,
        next,
        order,
        q,
    }
}
pub(super) fn incision(capacity: f32, hardness: f32, resistance: f32) -> f32 {
    capacity * (1. - 0.94 * unit(hardness * resistance))
}
impl Genesis {
    pub(super) fn erode(&mut self) {
        let grid = self.r.grid;
        let d = flood(&self.ground, self.r.rain, &self.r, &self.rainfall);
        let mut load = vec![0f32; grid.len()];
        let mut drift = vec![0f32; grid.len()];
        let [wx, wy] = self.r.wind_dir();
        for &i in d.order.iter().rev() {
            let j = d.next[i];
            if i == j {
                continue;
            }
            let drop = (d.head[i] - d.head[j]).max(0.);
            let cap = 0.085 * d.q[i].sqrt() * drop;
            let mut moving = load[i];
            if moving > cap {
                let deposit = (moving - cap) * 0.66;
                self.sed[i] += deposit;
                moving -= deposit;
            } else {
                let demand = ((cap - moving) * (1. + self.erosion[i]))
                    .min(drop * 0.36)
                    .min(1.2);
                let soil = self.sed[i].min(demand);
                self.sed[i] -= soil;
                let cut = incision(demand - soil, self.rock[i], self.r.resistance);
                self.bed[i] -= cut;
                moving += soil + cut;
            }
            load[j] += moving;
            // Double-buffered mass transfer prevents traversal-direction artefacts.
            let mut excess = 0.;
            let mut toe = i;
            for (k, len) in grid.adjacent(i) {
                let e = self.ground[i] - self.ground[k] - len * (0.52 + 0.48 * self.rock[i]);
                if e > excess {
                    toe = k;
                    excess = e;
                }
            }
            let slump = excess * 0.18;
            let loose = slump.min(self.sed[i]);
            self.bed[i] -= slump - loose;
            self.sed[i] -= loose;
            drift[toe] += slump;
            let [x, y] = grid.xy(i);
            let lee = grid.index([x + grid.step() * wx, y + grid.step() * wy]);
            let wind = self.sed[i]
                * self.r.wind
                * 0.022
                * unit(0.55 + (self.ground[i] - self.ground[lee]) * 0.15);
            drift[i] -= wind;
            drift[lee] += wind;
        }
        for (s, m) in self.sed.iter_mut().zip(drift) {
            *s += m;
        }
        self.refresh();
    }
    pub(super) fn channels(&mut self) {
        let grid = self.r.grid;
        self.refresh();
        self.original = self.ground.clone();
        for n in 0..self.r.strokes.len() {
            let stroke = &self.r.strokes[n];
            let name = stroke.layer.as_str();
            if !matches!(
                name,
                "raise" | "lower" | "flatten" | "smooth" | "grade" | "spine" | "valley axis"
            ) || stroke.points.is_empty()
            {
                continue;
            }
            let weights = self.r.mask_for(name, std::slice::from_ref(stroke));
            let start = stroke.points[0];
            let end = *stroke.points.last().unwrap();
            let from = stroke.target.unwrap_or(self.ground[grid.index(start)]);
            let to = stroke.end.unwrap_or(self.ground[grid.index(end)]);
            for (i, w) in weights.into_iter().enumerate() {
                if w == 0. {
                    continue;
                }
                let h = self.ground[i];
                let change = match name {
                    "raise" | "spine" => 6. * w,
                    "lower" | "valley axis" => -6. * w,
                    "flatten" => (from - h) * unit(w),
                    "smooth" => {
                        let mut total = 0.;
                        let mut n = 0.;
                        for (j, _) in grid.adjacent(i) {
                            total += self.ground[j];
                            n += 1.;
                        }
                        (total / n - h) * unit(w)
                    }
                    _ => {
                        let [x, y] = grid.xy(i);
                        let t = unit(
                            ((x - start[0]) * (end[0] - start[0])
                                + (y - start[1]) * (end[1] - start[1]))
                                / distance(start, end).powi(2).max(0.01),
                        );
                        (from + (to - from) * t - h) * unit(w)
                    }
                };
                self.bed[i] += change;
            }
            self.refresh();
        }
        if !self.r.features.water {
            // Keep the dry raster contract for sampling, picking and physics.
            self.water = self.ground.iter().map(|h| h - 1.).collect();
            self.lakes.clone_from(&self.water);
            self.receivers = (0..grid.len() as u32).collect();
            self.flow = vec![0.; grid.len()];
            self.balance = [0.; 5];
            self.rivers.clear();
            return;
        }
        let d = flood(
            &self.ground,
            self.r.flow.unwrap_or(self.r.rain),
            &self.r,
            &self.rainfall,
        );
        self.balance = [
            d.rain,
            d.retained,
            d.next
                .iter()
                .enumerate()
                .filter(|(i, j)| *i == **j)
                .map(|(i, _)| d.q[i])
                .sum(),
            0.,
            0.,
        ];
        self.receivers = d.next.iter().map(|&v| v as u32).collect();
        self.rivers = reaches(&d, &self.ground, grid, self.r.sea);
        self.lakes = d.head.clone();
        let mut bed = self.ground.clone();
        let mut head = d.head;
        for (i, h) in head.iter_mut().enumerate() {
            if *h > self.r.sea && *h > self.ground[i] {
                let spill = *h;
                *h = (*h - self.r.evaporation).max(self.ground[i]);
                self.balance[3] += (*h - self.ground[i]) * grid.step().powi(2);
                self.balance[4] += (spill - *h) * grid.step().powi(2);
                self.lakes[i] = *h;
            }
        }
        // Rasterize the same sub-cell sections as the ribbon. A shoulder of
        // one sample keeps even a narrow stream continuous across diagonals.
        for river in &self.rivers {
            for &[x, y, h, r] in river {
                let reach = r + grid.step();
                let a = grid.index([x - reach, y + reach]);
                let b = grid.index([x + reach, y - reach]);
                for row in a / grid.cols()..=b / grid.cols() {
                    for col in a % grid.cols()..=b % grid.cols() {
                        let j = row * grid.cols() + col;
                        let t = distance(grid.xy(j), [x, y]) / reach;
                        if t >= 1. {
                            continue;
                        }
                        let depth = (0.6 + r * 0.085) * (1. - t * t);
                        let target = h - depth;
                        let cut = (self.ground[j] - target) * smooth((1. - t) * 3.);
                        if cut > self.ground[j] - bed[j] {
                            bed[j] = self.ground[j] - cut;
                            if self.lakes[j] <= self.ground[j] {
                                head[j] = h.min(bed[j] + depth);
                            }
                        }
                    }
                }
            }
        }
        // Pair cut and deposition across bends. Equal cell areas keep the
        // volume balanced, and the receiving point must stay below water.
        if self.r.meander > 0. {
            for river in &self.rivers {
                for w in river.windows(7).step_by(3) {
                    let [x, y, _, radius] = w[3];
                    let (dx, dy) = (w[6][0] - w[0][0], w[6][1] - w[0][1]);
                    let bend = (dx * (y - w[0][1]) - dy * (x - w[0][0])) / dx.hypot(dy).max(0.1);
                    let scale = radius * 0.75 * bend.signum() / dx.hypot(dy).max(0.1);
                    let outer = grid.index([x - dy * scale, y + dx * scale]);
                    let inner = grid.index([x + dy * scale, y - dx * scale]);
                    if inner == outer || head[outer] <= bed[outer] {
                        continue;
                    }
                    let moved = (self.r.meander * bend.abs() * 0.35)
                        .min((head[inner] - bed[inner] - 0.1).max(0.) * 0.3);
                    bed[inner] += moved;
                    bed[outer] -= moved;
                }
            }
        }
        for i in 0..grid.len() {
            let v = self.ground[i] - bed[i];
            let soil = v.min(self.sed[i]);
            self.sed[i] -= soil;
            self.bed[i] -= v - soil;
            // Keep the standing-water mesh separate from the swept channels.
            if self.lakes[i] <= self.ground[i] {
                self.lakes[i] = bed[i] - 0.45;
            }
        }
        self.refresh();
        self.flow = d.q;
        self.water = head;
        for i in 0..grid.len() {
            if self.lakes[i] <= self.ground[i] {
                for (j, _) in grid.adjacent(i) {
                    if self.lakes[j] > self.ground[j] {
                        self.lakes[i] = self.lakes[j].min(self.ground[i] - 0.01);
                        break;
                    }
                }
            }
        }
        // Continue level water under the immediate bank. A dry triangle
        // entirely above its water surface is omitted during the GPU bake.
        for i in 0..grid.len() {
            if self.water[i] > self.ground[i] {
                continue;
            }
            let mut margin = f32::INFINITY;
            for (j, _) in grid.adjacent(i) {
                if self.water[j] > self.ground[j] && self.water[j] <= self.ground[i] {
                    margin = margin.min(self.water[j]);
                }
            }
            self.water[i] = if margin.is_finite() {
                margin.min(self.ground[i] - 0.01)
            } else {
                (self.ground[i] - 0.85).max(self.r.sea).min(self.ground[i])
            };
        }
    }
}

// Follow the largest tributary through each confluence. Retain the exact
// join as a knot in both curves, thinning intermediate D8 steps to ~16 m.
fn reaches(d: &Drain, ground: &[f32], grid: Grid, sea: f32) -> Vec<Vec<[f32; 4]>> {
    let active = |i: usize| d.q[i] >= 420. && d.head[i] > sea && d.head[i] - ground[i] < 0.35;
    let mut incoming = vec![0; grid.len()];
    let mut main = vec![grid.len(); grid.len()];
    for &i in &d.order {
        let j = d.next[i];
        if i != j && active(i) {
            incoming[j] += 1;
            if main[j] == grid.len() || d.q[main[j]] < d.q[i] {
                main[j] = i;
            }
        }
    }
    let mut out = vec![];
    for &start in &d.order {
        if !active(start) || incoming[start] != 0 {
            continue;
        }
        let mut i = start;
        let mut knots = vec![start];
        let mut steps = 0;
        while d.next[i] != i {
            let prev = i;
            i = d.next[i];
            steps += 1;
            if steps % (16 / grid.spacing).max(1) == 0 || incoming[i] > 1 || !active(i) {
                knots.push(i);
            }
            if !active(i) || main[i] != prev {
                break;
            }
        }
        if *knots.last().unwrap() != i {
            knots.push(i);
        }
        if steps < 2 {
            continue;
        }
        let mut strip = Vec::new();
        for k in 0..knots.len() - 1 {
            let (a, b) = (knots[k], knots[k + 1]);
            let (p, q, r, s) = (
                grid.xy(knots[k.saturating_sub(1)]),
                grid.xy(a),
                grid.xy(b),
                grid.xy(knots[(k + 2).min(knots.len() - 1)]),
            );
            let n = (distance(q, r) / 1.4).ceil().max(1.) as usize;
            for step in (if k == 0 { 0 } else { 1 })..=n {
                let t = step as f32 / n as f32;
                let spline = |j: usize| {
                    q[j] + 0.5
                        * t
                        * ((r[j] - p[j])
                            + t * ((2. * p[j] - 5. * q[j] + 4. * r[j] - s[j])
                                + t * (3. * (q[j] - r[j]) + s[j] - p[j])))
                };
                let lerp = |u: f32, v: f32| u + (v - u) * t;
                let radius = (0.085 * lerp(d.q[a].sqrt(), d.q[b].sqrt())).clamp(2., 14.);
                strip.push([spline(0), spline(1), lerp(d.head[a], d.head[b]), radius]);
            }
        }
        out.push(strip);
    }
    out
}
