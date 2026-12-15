use super::drainage::Node;
use super::ecology::Habitat;
use super::*;
use crate::terrain_gen::{grade_roads_heights, GradeBridge, GradeInput, GradeRoad};
use std::cmp::Reverse;
use std::collections::BinaryHeap;

#[derive(Serialize, Clone)]
struct Bridge {
    a: Point,
    b: Point,
    top: f32,
}
#[derive(Serialize)]
struct Road {
    runs: Vec<Vec<Point>>,
    bridges: Vec<Bridge>,
    width: f32,
}
#[derive(Serialize)]
struct House {
    center: Point,
    yaw: f32,
    width: f32,
    depth: f32,
    style: String,
    kind: String,
    wealth: f32,
    rural: bool,
    seed: u32,
}
#[derive(Serialize, Default)]
struct Plan {
    rivers: Vec<Vec<[f32; 4]>>,
    sites: Vec<Site>,
    roads: Vec<Road>,
    houses: Vec<House>,
    #[serde(skip)]
    proposals: Vec<(usize, [Point; 2])>,
    tunnels: Vec<Tunnel>,
}

#[derive(Serialize)]
struct Tunnel {
    entry: [f32; 3],
    exit: [f32; 3],
    axis: Point,
    radius: f32,
    clearance: f32,
    approaches: [f32; 2],
    arch_profile: &'static str,
    length: f32,
}

// Validate actual cover after grading. Trim the ends to the ridge and
// bench the open approaches, leaving the central overburden untouched.
fn bores(net: &mut Network, h: &mut [f32], clear: &mut [bool]) {
    for &(road_id, [a, b]) in &net.plan.proposals {
        let (a, b) = (&a, &b);
        let len = distance(*a, *b);
        let dx = (b[0] - a[0]) / len;
        let dy = (b[1] - a[1]) / len;
        let grade = (h[index(*b)] - h[index(*a)]) / len;
        if grade.abs() > 0.07 {
            continue;
        }
        let start = h[index(*a)];
        let at = |s: f32, w: f32| [a[0] + s * dx - w * dy, a[1] + s * dy + w * dx];
        let floor = |s: f32| start + grade * s;
        let covered = |s: f32| h[index(at(s, 0.))] > floor(s) + 7.;
        let ticks = len as i32;
        let Some(first) = (10..ticks - 10).find(|&s| covered(s as f32)) else {
            continue;
        };
        let Some(last) = (10..ticks - 10).rev().find(|&s| covered(s as f32)) else {
            continue;
        };
        if last - first < 30
            || (0..=ticks).any(|s| {
                let i = index(at(s as f32, 0.));
                (net.env[i].wet && h[i] < floor(s as f32) + 9.)
                    || (s > first + 6 && s < last - 6 && h[i] < floor(s as f32) + 4.)
            })
        {
            continue;
        }
        let first = first as f32 - 5.;
        let last = last as f32 + 5.;
        let portal = |s: f32| [at(s, 0.)[0], at(s, 0.)[1], floor(s)];
        // Replace the expensive detour, including any bypassed bridges,
        // by two dry road stubs joined by the bore and its open aprons.
        let road = &mut net.plan.roads[road_id];
        let locate = |p: &Point| {
            road.runs
                .iter()
                .enumerate()
                .find_map(|(i, run)| run.iter().position(|q| q == p).map(|k| (i, k)))
        };
        let (Some((i, k)), Some((j, l))) = (locate(a), locate(b)) else {
            continue;
        };
        let mut tail = road.runs.split_off(j + 1);
        tail.insert(0, road.runs[j][l..].to_vec());
        road.runs.truncate(i + 1);
        road.runs[i].truncate(k + 1);
        let bridges = road.bridges.split_off(j);
        road.bridges.truncate(i);
        let width = road.width;
        net.plan.roads.push(Road {
            runs: tail,
            bridges,
            width,
        });
        net.plan.tunnels.push(Tunnel {
            entry: portal(first),
            exit: portal(last),
            axis: [dx, dy],
            radius: 4.4,
            clearance: 6.4,
            approaches: [first, len - last],
            arch_profile: "semicircle",
            length: last - first,
        });
        for s in 0..=ticks {
            reserve(clear, at(s as f32, 0.), 10.);
        }
        for (i, z) in h.iter_mut().enumerate() {
            let [x, y] = xy(i);
            let u = (x - a[0]) * dx + (y - a[1]) * dy;
            let v = ((x - a[0]) * dy - (y - a[1]) * dx).abs();
            if u < 0. || u > len || v > 13. || net.env[i].wet {
                continue;
            }
            let end = (u - first).min(last - u);
            let target = if end < 5.8 {
                floor(u)
            } else {
                z.max(floor(u) + 8.2)
            };
            *z += (target - *z) * smooth((13. - v) / 6.);
        }
    }
}

fn suggest(env: &[Habitat], mut sites: Vec<Site>) -> Vec<Site> {
    for _ in sites.len()..4 {
        let mut best = 0.;
        let mut chosen = None;
        for (i, e) in env.iter().enumerate() {
            let [x, y] = xy(i);
            if e.suitability <= best || x.abs() > 414. || y.abs() > 414. {
                continue;
            }
            if sites
                .iter()
                .any(|s: &Site| distance([s.x, s.y], [x, y]) < 255.)
            {
                continue;
            }
            // Reward benches with enough space for two rows of lots.
            let score =
                e.suitability * adjacent(i).map(|(j, _)| env[j].suitability).sum::<f32>() / 8.;
            if score > best {
                chosen = Some([x, y]);
                best = score;
            }
        }
        if let Some([x, y]) = chosen {
            sites.push(Site {
                x,
                y,
                kind: "village".into(),
                population: 100.,
                speed: 1.,
                locked: false,
                style: default_style(),
                radius: default_radius(),
                reuse: default_bias(),
            });
        }
    }
    sites
}

struct Network<'a> {
    env: &'a [Habitat],
    g: &'a Genesis,
    used: Vec<bool>,
    plan: Plan,
}
impl Network<'_> {
    fn span(&self, i: usize, j: usize) -> Option<Bridge> {
        let a = xy(i);
        let b = xy(j);
        let mut water = 0f32;
        for k in 1..=16 {
            let p = [
                a[0] + (b[0] - a[0]) * k as f32,
                a[1] + (b[1] - a[1]) * k as f32,
            ];
            if p[0].abs() >= HALF || p[1].abs() >= HALF {
                break;
            }
            let end = index(p);
            if self.env[end].wet {
                water = water.max(self.g.water[end]);
                continue;
            }
            let top = (water + 3.6).max(self.g.ground[i]).max(self.g.ground[end]);
            if top - self.g.ground[i].min(self.g.ground[end]) > 5.5 {
                break;
            }
            return Some(Bridge { a, b: p, top });
        }
        None
    }
    fn route(&mut self, start: usize, end: usize, lane: bool, reuse: f32) {
        if start == end || self.env[start].wet || self.env[end].wet {
            return;
        }
        // Exact Dijkstra costs. Diagonal land edges must not cut across
        // a wet corner. Otherwise a narrow river can lose its bridge.
        let mut dist = vec![f32::INFINITY; LEN];
        let mut prev = vec![start; LEN];
        let mut spans = std::collections::HashMap::new();
        let mut heap = BinaryHeap::new();
        dist[start] = 0.;
        heap.push(Reverse(Node(0., start)));
        while let Some(Reverse(Node(cost, i))) = heap.pop() {
            if cost > dist[i] {
                continue;
            }
            if i == end {
                break;
            }
            for (j, len) in adjacent(i) {
                let mut bridge = None;
                let (to, price) = if self.env[j].wet {
                    if lane {
                        continue;
                    }
                    let Some(span) = self.span(i, j) else {
                        continue;
                    };
                    let t = index(span.b);
                    bridge = Some(span.clone());
                    (
                        t,
                        18. + distance(span.a, span.b) * 2.65 + 3. * (span.top - self.g.ground[t]),
                    )
                } else {
                    if len > STEP
                        && (self.env[i / N * N + j % N].wet || self.env[j / N * N + i % N].wet)
                    {
                        continue;
                    }
                    let grade = (self.g.ground[j] - self.g.ground[i]).abs() / len;
                    let earthworks = self.env[j].cost + grade.powi(2) * 35.;
                    (
                        j,
                        len * earthworks
                            * if self.used[j] && !lane {
                                1. - reuse
                            } else {
                                1.
                            },
                    )
                };
                if cost + price < dist[to] {
                    dist[to] = cost + price;
                    prev[to] = i;
                    if let Some(span) = bridge {
                        spans.insert(to, span);
                    } else {
                        spans.remove(&to);
                    }
                    heap.push(Reverse(Node(dist[to], to)));
                }
            }
        }
        if !dist[end].is_finite() {
            return;
        }
        let mut path = vec![end];
        let mut i = end;
        while i != start {
            i = prev[i];
            path.push(i);
        }
        path.reverse();
        let mut runs = Vec::new();
        let mut run = vec![xy(start)];
        let mut bridges = Vec::new();
        for pair in path.windows(2) {
            let (a, b) = (pair[0], pair[1]);
            self.used[a] = true;
            if let Some(span) = spans.remove(&b) {
                bridges.push(span);
                runs.push(std::mem::take(&mut run));
            }
            run.push(xy(b));
        }
        runs.push(run);
        // Evaluate ridge shortcuts before final grading.
        if !lane {
            // Compare a straight, gently graded bore with the cost paid
            // along this route. Only keep the best saving per trunk.
            let mut saving = 0.;
            let mut proposal = None;
            for count in [16, 32, 64] {
                for pair in path.windows(count + 1) {
                    let (a, b) = (pair[0], pair[count]);
                    let [x, y] = xy(a);
                    let [u, v] = xy(b);
                    let length = distance(xy(a), xy(b));
                    if length < 24. || (self.g.ground[a] - self.g.ground[b]).abs() > 0.07 * length {
                        continue;
                    }
                    let mid = index([(x + u) * 0.5, (y + v) * 0.5]);
                    let cover = self.g.ground[mid] - self.g.ground[a].max(self.g.ground[b]);
                    if cover < 6. || self.g.rock[mid] < 0.5 {
                        continue;
                    }
                    let bore_cost = 45. + length * (2.3 + self.g.rock[mid]);
                    let avoided = dist[b] - dist[a] - bore_cost;
                    if avoided > saving
                        && (1..8).all(|k| {
                            let t = k as f32 / 8.;
                            let j = index([x + (u - x) * t, y + (v - y) * t]);
                            !self.env[j].wet
                                && self.g.ground[j]
                                    >= self.g.ground[a] * (1. - t) + self.g.ground[b] * t
                        })
                    {
                        saving = avoided;
                        proposal = Some([xy(a), xy(b)]);
                    }
                }
            }
            if let Some(bore) = proposal {
                if !self
                    .plan
                    .proposals
                    .iter()
                    .any(|&(_, prior)| prior == bore || prior == [bore[1], bore[0]])
                {
                    self.plan.proposals.push((self.plan.roads.len(), bore));
                }
            }
        }
        // Extend straight spans past the first dry centre sample so the
        // full road width is supported even at diagonal wet corners.
        for (i, span) in bridges.iter_mut().enumerate() {
            if self
                .plan
                .proposals
                .last()
                .is_some_and(|(id, _)| *id == self.plan.roads.len())
            {
                break;
            }
            let dx = (span.b[0] - span.a[0]).clamp(-STEP, STEP);
            let dy = (span.b[1] - span.a[1]).clamp(-STEP, STEP);
            for _ in 0..2 {
                let left = &mut runs[i];
                let p = [span.a[0] - dx, span.a[1] - dy];
                if left.len() > 2
                    && left[left.len() - 2] == p
                    && (self.g.ground[index(p)] - span.top).abs() < 5.5
                {
                    span.a = p;
                    left.pop();
                }
                let right = &mut runs[i + 1];
                let p = [span.b[0] + dx, span.b[1] + dy];
                if right.len() > 2
                    && right[1] == p
                    && (self.g.ground[index(p)] - span.top).abs() < 5.5
                {
                    span.b = p;
                    right.remove(0);
                }
            }
        }
        self.plan.roads.push(Road {
            runs,
            bridges,
            width: if lane { 5. } else { 7. },
        });
    }
    fn grade(&mut self) -> Vec<f32> {
        let roads = self
            .plan
            .roads
            .iter()
            .map(|road| GradeRoad {
                width: road.width as f64,
                lane: road.width < 6.,
                dry_runs: road
                    .runs
                    .iter()
                    .map(|r| r.iter().map(|&[x, y]| [x as f64, y as f64]).collect())
                    .collect(),
                bridges: road
                    .bridges
                    .iter()
                    .map(|b| {
                        Some(GradeBridge {
                            deck_top: b.top as f64,
                        })
                    })
                    .collect(),
            })
            .collect();
        let src: Vec<_> = self.g.ground.iter().map(|&v| v as f64).collect();
        let protect: Vec<_> = self.env.iter().map(|e| e.wet as u8).collect();
        let input = GradeInput {
            cols: N,
            rows: N,
            spacing_m: STEP as f64,
            width_m: 1024.,
            height_m: 1024.,
            water_level_m: Some(0.),
            north_first: true,
            roads,
            ceilings: vec![],
        };
        let mut out: Vec<f32> = grade_roads_heights(&src, &protect, &input)
            .into_iter()
            .map(|v| v as f32)
            .collect();
        // One-cell dry runs between spans have no spline segment for
        // grading. Pin each abutment to the deck after profile blending.
        let mut pinned = vec![false; LEN];
        for span in self.plan.roads.iter().flat_map(|road| &road.bridges) {
            for p in [span.a, span.b] {
                let i = index(p);
                out[i] = span.top;
                pinned[i] = true;
            }
        }
        // Raster blends near junctions can steepen the centerline again.
        // Project edge heights back onto the feasible grade interval.
        let edges: Vec<_> = self
            .plan
            .roads
            .iter()
            .flat_map(|r| &r.runs)
            .flat_map(|run| run.windows(2))
            .map(|p| (index(p[0]), index(p[1]), distance(p[0], p[1]) * 0.11))
            .collect();
        // Propagate deck lower bounds across junctions. Raise a lower
        // neighbour when two abutments cannot meet the grade constraint.
        let mut minimum = vec![f32::NEG_INFINITY; LEN];
        let mut heap = BinaryHeap::new();
        let mut neighbours = std::collections::HashMap::<usize, Vec<(usize, f32)>>::new();
        for (a, b, limit) in edges.iter().copied().chain(
            self.plan
                .roads
                .iter()
                .flat_map(|r| &r.bridges)
                .map(|s| (index(s.a), index(s.b), 0.)),
        ) {
            neighbours.entry(a).or_default().push((b, limit));
            neighbours.entry(b).or_default().push((a, limit));
        }
        for span in self.plan.roads.iter().flat_map(|r| &r.bridges) {
            heap.push(Node(span.top, index(span.a)));
        }
        while let Some(Node(z, i)) = heap.pop() {
            if minimum[i] >= z {
                continue;
            }
            minimum[i] = z;
            out[i] = out[i].max(z);
            for &(j, limit) in &neighbours[&i] {
                if minimum[j] < z - limit {
                    heap.push(Node(z - limit, j));
                }
            }
        }
        for span in self.plan.roads.iter_mut().flat_map(|r| &mut r.bridges) {
            span.top = minimum[index(span.a)];
        }
        // Smooth each dry run independently. Fixed abutments constrain
        // both ends, including short approaches between successive decks.
        for _ in 0..4 {
            let prev = out.clone();
            for run in self.plan.roads.iter().flat_map(|road| &road.runs) {
                for w in run.windows(3) {
                    let i = index(w[1]);
                    if !pinned[i] {
                        out[i] = 0.5 * prev[i] + 0.25 * (prev[index(w[0])] + prev[index(w[2])]);
                    }
                }
            }
        }
        for _ in 0..32 {
            let mut changed = false;
            for &(a, b, limit) in edges.iter().chain(edges.iter().rev()) {
                let delta = out[b] - out[a];
                let excess = delta - delta.clamp(-limit, limit);
                if excess.abs() < 0.0001 || (pinned[a] && pinned[b]) {
                    continue;
                }
                changed = true;
                if pinned[a] {
                    out[b] -= excess
                } else if pinned[b] {
                    out[a] += excess
                } else {
                    out[a] += excess * 0.5;
                    out[b] -= excess * 0.5;
                }
            }
            if !changed {
                break;
            }
        }
        // Local smoothing alone converges slowly on long runs. Enforce
        // the lower envelope, then propagate upper limits to convergence.
        for &i in neighbours.keys() {
            out[i] = if pinned[i] {
                minimum[i]
            } else {
                out[i].max(minimum[i])
            };
            heap.push(Node(-out[i], i));
        }
        while let Some(Node(neg, i)) = heap.pop() {
            if -neg > out[i] {
                continue;
            }
            for &(j, limit) in &neighbours[&i] {
                if !pinned[j] && out[j] > out[i] + limit {
                    out[j] = out[i] + limit;
                    heap.push(Node(-out[j], j));
                }
            }
        }
        // Carry the constrained profile out to both wheel tracks. Project
        // samples onto the nearest segment rather than grading only its spine.
        let mut nearest = vec![10.; LEN];
        let mut deck = out.clone();
        for &(i, j, _) in &edges {
            nearest[i] = 0.;
            nearest[j] = 0.;
            let [x, y] = xy(i);
            let [a, b] = xy(j);
            let (dx, dy) = (a - x, b - y);
            for row in (i / N).saturating_sub(3)..=(i / N + 3).min(N - 1) {
                for col in (i % N).saturating_sub(3)..=(i % N + 3).min(N - 1) {
                    let k = row * N + col;
                    if self.env[k].wet || pinned[k] || nearest[k] == 0. {
                        continue;
                    }
                    let [u, v] = xy(k);
                    let t = unit(((u - x) * dx + (v - y) * dy) / (dx * dx + dy * dy));
                    let d = distance([u, v], [x + t * dx, y + t * dy]);
                    if d < nearest[k] {
                        let z = out[i] + (out[j] - out[i]) * t;
                        deck[k] = out[k] + (z - out[k]) * smooth((10. - d) / 4.);
                        nearest[k] = d;
                    }
                }
            }
        }
        for &(i, j, _) in &edges {
            deck[i] = out[i];
            deck[j] = out[j];
        }
        for span in self.plan.roads.iter().flat_map(|road| &road.bridges) {
            let length = distance(span.a, span.b);
            let dx = (span.b[0] - span.a[0]) / length;
            let dy = (span.b[1] - span.a[1]) / length;
            for k in 0..=length.ceil() as usize {
                for w in -5..=5 {
                    let u = k as f32;
                    let v = w as f32;
                    let i = index([span.a[0] + u * dx - v * dy, span.a[1] + u * dy + v * dx]);
                    if !self.env[i].wet && !pinned[i] && nearest[i] > 0. {
                        deck[i] = deck[i].min(span.top);
                    }
                }
            }
        }
        deck
    }
}

fn reserve(map: &mut [bool], [x, y]: Point, r: f32) {
    let a = index([x - r, y + r]);
    let b = index([x + r, y - r]);
    for row in a / N..=b / N {
        for col in a % N..=b % N {
            let i = row * N + col;
            if distance([x, y], xy(i)) <= r {
                map[i] = true;
            }
        }
    }
}
impl Genesis {
    pub(super) fn plan(&self, r: &Recipe) -> Bake {
        let env = self.habitats(r);
        let sites = if r.sites.is_empty() || r.suggest {
            suggest(&env, r.sites.clone())
        } else {
            r.sites.clone()
        };
        let mut net = Network {
            env: &env,
            g: self,
            used: vec![false; LEN],
            plan: Plan::default(),
        };
        let mut demands = vec![];
        for (n, s) in sites.iter().enumerate() {
            let p = [s.x, s.y];
            let center = index(p);
            let e = &env[center];
            if e.wet || e.blocked || r.growth == 0.0 {
                demands.push(0);
                continue;
            }
            if let Some(near) = sites[..n]
                .iter()
                .filter(|s| {
                    let h = &env[index([s.x, s.y])];
                    !h.wet && !h.blocked
                })
                .min_by(|a, b| distance([a.x, a.y], p).total_cmp(&distance([b.x, b.y], p)))
            {
                net.route(center, index([near.x, near.y]), false, s.reuse);
            }
            let factor = match s.kind.as_str() {
                "hamlet" => 0.65,
                "outpost" => 0.45,
                "harbor" if self.ground[center] < 12. && e.moisture > 0.3 => 1.15,
                "yard" => 0.8,
                _ => 1.,
            };
            let demand =
                (s.population * factor * unit(s.speed * r.growth * (0.32 + e.suitability)) * 0.22)
                    as usize;
            demands.push(demand);
            if demand == 0 {
                continue;
            }
            // Extend the main street along the gentlest local axis.
            let length = (22. + demand as f32 * 3.).min(s.radius - 4.);
            let mut best = f32::INFINITY;
            let mut axis = [1., 0.];
            for k in 0..8 {
                let (dy, dx) = (k as f32 * std::f32::consts::PI / 8.).sin_cos();
                let mut score = 0.;
                for t in -6..=6 {
                    let d = t as f32 * length / 6.;
                    score += env[index([s.x + dx * d, s.y + dy * d])].cost;
                }
                if score < best {
                    best = score;
                    axis = [dx, dy];
                }
            }
            for sign in [-1., 1.] {
                let target = index([s.x + axis[0] * length * sign, s.y + axis[1] * length * sign]);
                net.route(center, target, true, s.reuse);
            }
        }
        let mut graded = net.grade();
        let mut clear = vec![false; LEN];
        bores(&mut net, &mut graded, &mut clear);
        let mut pavement = vec![false; LEN];
        for road in &net.plan.roads {
            for span in &road.bridges {
                let steps = (distance(span.a, span.b) / STEP).ceil() as usize;
                for k in 0..=steps {
                    let t = k as f32 / steps as f32;
                    let p = [
                        span.a[0] * (1. - t) + span.b[0] * t,
                        span.a[1] * (1. - t) + span.b[1] * t,
                    ];
                    reserve(&mut clear, p, 7.);
                    reserve(&mut pavement, p, 5.);
                }
            }
            for &p in road.runs.iter().flatten() {
                reserve(&mut clear, p, 7.);
                reserve(&mut pavement, p, road.width * 0.5 + 1.);
            }
        }
        for road in net.plan.roads.iter().rev() {
            for run in &road.runs {
                for win in run.windows(3) {
                    let [x, y] = win[1];
                    let d = distance(win[0], win[2]);
                    let dx = (win[2][0] - win[0][0]) / d;
                    let dy = (win[2][1] - win[0][1]) / d;
                    for side in [-1., 1.] {
                        let p = [x - dy * 12. * side, y + dx * 12. * side];
                        let Some((n, s)) = sites.iter().enumerate().min_by(|(_, a), (_, b)| {
                            distance(p, [a.x, a.y]).total_cmp(&distance(p, [b.x, b.y]))
                        }) else {
                            continue;
                        };
                        if demands[n] == 0
                            || distance(p, [s.x, s.y]) > s.radius
                            || p[0].abs() > 500.
                            || p[1].abs() > 500.
                        {
                            continue;
                        }
                        let i = index(p);
                        if clear[i]
                            || env[i].suitability == 0.
                            || adjacent(i).any(|(j, _)| {
                                pavement[j]
                                    || env[j].blocked
                                    || env[j].wet
                                    || (graded[j] - graded[i]).abs() > 1.35
                            })
                        {
                            continue;
                        }
                        let seed = r.seed ^ (i as u32);
                        let w = 7. + hash(seed, 1) * 4.;
                        let depth = 5.5 + hash(seed, 2) * 2.5;
                        // Ease the lot into a small level terrace, preserving
                        // the road, wet margins and the next parcel.
                        let base = graded[i];
                        for row in i / N - 2..=i / N + 2 {
                            for col in i % N - 2..=i % N + 2 {
                                let j = row * N + col;
                                if !pavement[j] && !env[j].wet {
                                    graded[j] +=
                                        (base - graded[j]) * smooth((9. - distance(xy(j), p)) / 4.);
                                }
                            }
                        }
                        reserve(&mut clear, p, 15.);
                        net.plan.houses.push(House {
                            center: p,
                            yaw: (dy * side).atan2(dx * side),
                            width: w,
                            depth,
                            kind: s.kind.clone(),
                            wealth: unit(s.population / 180. + hash(seed, 7) * 0.4),
                            rural: distance(p, [s.x, s.y]) > s.radius * 0.52,
                            style: s.style.clone(),
                            seed,
                        });
                        demands[n] -= 1;
                    }
                }
            }
        }
        // Herbaceous cover is independent of canopy competition. Keep
        // access paths and lots clear. Wet margins get taller reed clumps.
        let mut cover = Vec::new();
        for (i, e) in env.iter().enumerate() {
            if clear[i] || e.biome == 0 || e.biome == 5 || e.slope > 0.54 {
                continue;
            }
            let [x, y] = xy(i);
            let density = if e.biome == 4 {
                0.72
            } else {
                e.fertility * 0.52
            };
            if hash(r.seed ^ 103, i) > density || x.abs() > 508. || y.abs() > 508. {
                continue;
            }
            let h = (0.24 + hash(r.seed ^ 201, i) * 0.27) * if e.biome == 4 { 2.35 } else { 1. };
            cover.extend([
                x + 3.4 * (hash(r.seed ^ 202, i) - 0.5),
                y + 3.4 * (hash(r.seed ^ 203, i) - 0.5),
                h,
                hash(r.seed ^ 204, i),
            ]);
        }
        let mut trees = Vec::new();
        let mut layers = Vec::with_capacity(LEN * 8);
        for (i, e) in env.iter().enumerate() {
            layers.extend([
                e.moisture,
                e.fertility,
                e.sun,
                e.exposure,
                e.suitability,
                e.cost,
                e.slope,
                e.biome as f32,
            ]);
            if clear[i] || hash(r.seed ^ 98, i) >= e.forest {
                continue;
            }
            let [x, y] = xy(i);
            let p = [
                x + 2.6 * (hash(r.seed ^ 33, i) - 0.5),
                y + 2.6 * (hash(r.seed ^ 79, i) - 0.5),
            ];
            if p[0].abs() > 509. || p[1].abs() > 509. {
                continue;
            }
            reserve(&mut clear, p, 5.);
            trees.extend([
                p[0],
                p[1],
                e.biome as f32,
                hash(r.seed ^ 76, i),
                e.exposure,
                e.fertility,
            ]);
        }
        net.plan.sites = sites;
        net.plan.rivers = self.rivers.clone();
        Bake {
            graded,
            layers,
            trees,
            cover,
            plan: serde_json::to_string(&net.plan).unwrap(),
        }
    }
}
