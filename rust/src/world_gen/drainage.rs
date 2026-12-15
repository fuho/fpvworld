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
}
pub(super) fn flood(h: &[f32], rain: f32) -> Drain {
    let mut head = vec![f32::INFINITY; LEN];
    let mut next = vec![0; LEN];
    let mut order = Vec::with_capacity(LEN);
    let mut queue = BinaryHeap::new();
    for i in 0..LEN {
        if i % N == 0 || i % N == N - 1 || i / N == 0 || i / N == N - 1 {
            head[i] = h[i].max(0.);
            next[i] = i;
            queue.push(Reverse(Node(head[i], i)));
        }
    }
    while let Some(Reverse(Node(z, i))) = queue.pop() {
        order.push(i);
        let mut best = 0.;
        for (j, d) in adjacent(i) {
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
    let mut q = vec![rain; LEN];
    for &i in order.iter().rev() {
        if i != next[i] {
            q[next[i]] += q[i];
        }
    }
    Drain {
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
        let d = flood(&self.ground, self.r.rain);
        let mut load = vec![0f32; LEN];
        let mut drift = vec![0f32; LEN];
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
            for (k, len) in adjacent(i) {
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
            let [x, y] = xy(i);
            let lee = index([x + STEP * wx, y + STEP * wy]);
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
        let raise = self.r.mask("raise");
        let lower = self.r.mask("lower");
        for i in 0..LEN {
            self.bed[i] += 6. * (raise[i] - lower[i]);
        }
        self.refresh();
        let d = flood(&self.ground, self.r.rain);
        self.rivers = reaches(&d, &self.ground);
        self.lakes = d.head.clone();
        let mut bed = self.ground.clone();
        let mut head = d.head;
        // Rasterize the same sub-cell sections as the ribbon. A shoulder of
        // one sample keeps even a narrow stream continuous across diagonals.
        for river in &self.rivers {
            for &[x, y, h, r] in river {
                let reach = r + STEP;
                let a = index([x - reach, y + reach]);
                let b = index([x + reach, y - reach]);
                for row in a / N..=b / N {
                    for col in a % N..=b % N {
                        let j = row * N + col;
                        let t = distance(xy(j), [x, y]) / reach;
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
        for i in 0..LEN {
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
        for i in 0..LEN {
            if self.lakes[i] <= self.ground[i] {
                for (j, _) in adjacent(i) {
                    if self.lakes[j] > self.ground[j] {
                        self.lakes[i] = self.lakes[j].min(self.ground[i] - 0.01);
                        break;
                    }
                }
            }
        }
        // Continue level water under the immediate bank. A dry triangle
        // entirely above its water surface is omitted during the GPU bake.
        for i in 0..LEN {
            if self.water[i] > self.ground[i] {
                continue;
            }
            let mut margin = f32::INFINITY;
            for (j, _) in adjacent(i) {
                if self.water[j] > self.ground[j] && self.water[j] <= self.ground[i] {
                    margin = margin.min(self.water[j]);
                }
            }
            self.water[i] = if margin.is_finite() {
                margin.min(self.ground[i] - 0.01)
            } else {
                (self.ground[i] - 0.85).max(0.).min(self.ground[i])
            };
        }
    }
}

// Follow the largest tributary through each confluence. Retain the exact
// join as a knot in both curves, thinning intermediate D8 steps to ~16 m.
fn reaches(d: &Drain, ground: &[f32]) -> Vec<Vec<[f32; 4]>> {
    let active = |i: usize| d.q[i] >= 420. && d.head[i] > 0. && d.head[i] - ground[i] < 0.35;
    let mut incoming = vec![0; LEN];
    let mut main = vec![LEN; LEN];
    for &i in &d.order {
        let j = d.next[i];
        if i != j && active(i) {
            incoming[j] += 1;
            if main[j] == LEN || d.q[main[j]] < d.q[i] {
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
            if steps % 4 == 0 || incoming[i] > 1 || !active(i) {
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
                xy(knots[k.saturating_sub(1)]),
                xy(a),
                xy(b),
                xy(knots[(k + 2).min(knots.len() - 1)]),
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
