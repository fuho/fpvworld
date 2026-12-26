use super::drainage::Node;
use super::ecology::Habitat;
use super::*;
use crate::terrain_gen::{grade_roads_heights, GradeBridge, GradeInput, GradeRoad};
use std::cmp::Reverse;
use std::collections::{BinaryHeap, HashMap};

#[derive(Serialize, Clone)]
struct Bridge {
    a: Point,
    b: Point,
    top: f32,
}
#[derive(Serialize)]
struct Road {
    spec: RoadSpec,
    runs: Vec<Vec<Point>>,
    bridges: Vec<Bridge>,
    width: f32,
    class: &'static str,
}
#[derive(Serialize)]
pub(super) struct Culvert {
    a: Point,
    b: Point,
    invert: f32,
    radius: f32,
    flow: f32,
}
#[derive(Serialize)]
struct Wall {
    a: Point,
    b: Point,
    base: f32,
    top: f32,
    side: &'static str,
}
#[derive(Serialize, Default)]
pub(super) struct DrainageAudit {
    pub(super) checked: usize,
    pub(super) culverts: usize,
    pub(super) rerouted: usize,
    pub(super) blocked: Vec<Point>,
}
#[derive(Serialize)]
struct Redeveloped {
    owner: String,
    center: Point,
    reason: &'static str,
}
#[derive(Serialize)]
struct House {
    owner: String,
    parcel: [Point; 4],
    access: [Point; 2],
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
pub(super) struct Plan {
    routes: Vec<RouteStats>,
    links: Vec<[usize; 2]>,
    alternatives: Vec<Vec<(usize, f32)>>,

    rejected: Vec<std::collections::BTreeMap<&'static str, usize>>,
    rejects: Vec<f32>,
    failures: Vec<[Point; 2]>,
    #[serde(rename = "failureReasons")]
    failure_reasons: Vec<&'static str>,
    demand: Vec<usize>,
    rivers: Vec<Vec<[f32; 4]>>,
    sites: Vec<Site>,
    roads: Vec<Road>,
    houses: Vec<House>,
    pub(super) culverts: Vec<Culvert>,
    walls: Vec<Wall>,
    pub(super) drainage: DrainageAudit,
    redeveloped: Vec<Redeveloped>,
    #[serde(skip)]
    proposals: Vec<(usize, [Point; 2])>,
    tunnels: Vec<Tunnel>,
}

#[derive(Clone, Copy, Serialize)]
struct RoadSpec {
    name: &'static str,
    speed_kmh: u16,
    surface: &'static str,
    width: f32,
    markings: &'static str,
    edge: &'static str,
    bridge: &'static str,
    radius: f32,
    grade: f32,
}
fn road_spec(class: &str) -> RoadSpec {
    let (name, speed_kmh, surface, width, markings, edge, bridge, radius, grade) = match class {
        "highway" => (
            "Highway", 100, "asphalt", 9., "double", "shoulder", "girder", 65., 0.07,
        ),
        "trunk" => (
            "Major", 70, "asphalt", 7., "dashed", "verge", "truss", 28., 0.11,
        ),
        "collector" => (
            "Collector",
            50,
            "asphalt",
            6.,
            "dashed",
            "curb",
            "beam",
            16.,
            0.11,
        ),
        "local" => ("Minor", 30, "asphalt", 5., "none", "curb", "beam", 8., 0.11),
        "service" => (
            "Dirt", 20, "gravel", 3.5, "none", "soft", "timber", 5., 0.14,
        ),
        _ => (
            "Track",
            8,
            "earth",
            1.8,
            "none",
            "soft",
            "footbridge",
            2.,
            0.2,
        ),
    };
    RoadSpec {
        name,
        speed_kmh,
        surface,
        width,
        markings,
        edge,
        bridge,
        radius,
        grade,
    }
}

fn between(a: Point, b: Point, t: f32) -> Point {
    [a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t]
}

// Search line-of-sight links inside a least-cost raster corridor, then
// round bends with tangent circular arcs. Resample before grading and lots.
fn alignment(
    run: &[Point],
    grid: Grid,
    env: &[Habitat],
    avoid: &[bool],
    radius: f32,
) -> Vec<Point> {
    if run.len() < 3 {
        return run.to_vec();
    }
    let price = |p| {
        let i = grid.index(p);
        if env[i].wet || env[i].forbidden || avoid[i] {
            f32::INFINITY
        } else {
            env[i].cost
        }
    };
    let mut knots = vec![run[0]];
    let mut start = 0;
    while start + 1 < run.len() {
        let mut best = start + 1;
        let mut budget = 0.;
        let a = run[start];
        for j in start + 1..=(start + 48).min(run.len() - 1) {
            let b = run[j];
            budget += distance(run[j - 1], b) * price(b);
            let length = distance(a, b);
            let n = (length * 3. / grid.step()).ceil().max(1.) as usize;
            let cost = (1..=n)
                .map(|k| price(between(a, b, k as f32 / n as f32)))
                .sum::<f32>()
                * length
                / n as f32;
            if cost.is_finite() && cost <= budget * 1.08 {
                best = j;
            }
        }
        knots.push(run[best]);
        start = best;
    }
    let mut result = vec![run[0]];
    let step = grid.step().min(4.);
    let line = |out: &mut Vec<Point>, p| {
        let from = *out.last().unwrap();
        let n = (distance(from, p) / step).ceil() as usize;
        for i in 1..n {
            out.push(between(from, p, i as f32 / n as f32));
        }
        if n > 0 {
            out.push(p);
        }
    };
    for w in knots.windows(3) {
        let (a, b, c) = (w[0], w[1], w[2]);
        let angle = |p: Point, q: Point| (q[1] - p[1]).atan2(q[0] - p[0]);
        let dir = angle(a, b);
        let turn = angle(b, c) - dir;
        let turn = turn.sin().atan2(turn.cos());
        if turn.abs() < 0.001 {
            line(&mut result, b);
            continue;
        }
        let tangent = (turn.abs() / 2.).tan().abs();
        let trim = (radius * tangent).min(0.48 * distance(a, b).min(distance(b, c)));
        let r = trim / tangent;
        let entry = between(b, a, trim / distance(a, b));
        let n = ((turn.abs() * r / step).max(turn.abs() * 5.)).ceil() as usize;
        let arc: Vec<_> = (0..=n)
            .map(|i| {
                let t = dir + turn * i as f32 / n as f32;
                let d = turn.signum() * r;
                [
                    entry[0] + d * (t.sin() - dir.sin()),
                    entry[1] - d * (t.cos() - dir.cos()),
                ]
            })
            .collect();
        if arc.iter().all(|&p| price(p).is_finite()) {
            for p in arc {
                line(&mut result, p);
            }
        } else {
            line(&mut result, b);
        }
    }
    line(&mut result, *run.last().unwrap());
    result
}

fn reject_code(reason: &str) -> f32 {
    match reason {
        "radius" => 0.,
        "collision" => 1.,
        "exclusion" => 2.,
        "water" => 3.,
        "slope" => 4.,
        "shoreline or elevation" => 5.,
        "setback" => 6.,
        "road" => 7.,
        "plinth" => 8.,
        "access" => 9.,
        _ => 0.,
    }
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
    let grid = net.g.r.grid;
    for &(road_id, [a, b]) in &net.plan.proposals {
        let (a, b) = (&a, &b);
        let len = distance(*a, *b);
        let dx = (b[0] - a[0]) / len;
        let dy = (b[1] - a[1]) / len;
        let grade = (h[grid.index(*b)] - h[grid.index(*a)]) / len;
        if grade.abs() > 0.07 {
            continue;
        }
        let start = h[grid.index(*a)];
        let at = |s: f32, w: f32| [a[0] + s * dx - w * dy, a[1] + s * dy + w * dx];
        let floor = |s: f32| start + grade * s;
        let covered = |s: f32| h[grid.index(at(s, 0.))] > floor(s) + 7.;
        let ticks = len as i32;
        let Some(first) = (10..ticks - 10).find(|&s| covered(s as f32)) else {
            continue;
        };
        let Some(last) = (10..ticks - 10).rev().find(|&s| covered(s as f32)) else {
            continue;
        };
        if last - first < 30
            || (0..=ticks).any(|s| {
                (-4..=4).any(|lateral| {
                    let i = grid.index(at(s as f32, lateral as f32));
                    // Curved roof, with 2.6 m of cover under wet ground.
                    let roof = 2. + (4.4f32.powi(2) - (lateral as f32).powi(2)).sqrt();
                    net.env[i].forbidden
                        || (net.env[i].wet && h[i] < floor(s as f32) + roof + 2.6)
                        || (s > first + 6 && s < last - 6 && h[i] < floor(s as f32) + 4.)
                })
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
        let class = road.class;
        net.plan.roads.push(Road {
            spec: road_spec(class),
            runs: tail,
            bridges,
            width,
            class,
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
            reserve(grid, clear, at(s as f32, 0.), 10.);
        }
        for (i, z) in h.iter_mut().enumerate() {
            let [x, y] = grid.xy(i);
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

fn suggest(env: &[Habitat], mut sites: Vec<Site>, r: &Recipe) -> Vec<Site> {
    let grid = r.grid;
    let count = r.count.unwrap_or(4);
    let spacing = (255.
        * (grid.width as f32 * grid.depth as f32 / 1048576. * 4. / count.max(1) as f32).sqrt())
    .clamp(72., 360.)
        / r.site_density.unwrap_or(1.).sqrt();
    let fixed = sites.len();
    let remaining = r
        .population_total
        .unwrap_or(0)
        .saturating_sub(sites.iter().map(|s| s.population as u32).sum());
    for _ in sites.len()..count {
        let mut best = 0.;
        let mut chosen = None;
        for (i, e) in env.iter().enumerate() {
            let [x, y] = grid.xy(i);
            if e.suitability <= best
                || x.abs() > grid.east() * 0.81
                || y.abs() > grid.north() * 0.81
            {
                continue;
            }
            if sites
                .iter()
                .any(|s: &Site| distance([s.x, s.y], [x, y]) < spacing)
            {
                continue;
            }
            // Reward benches with enough space for two rows of lots.
            let variation = if r.settlement_seed == 0 {
                1.
            } else {
                0.6 + 0.4 * hash(r.settlement_seed, i)
            };
            let score = e.suitability
                * variation
                * grid
                    .adjacent(i)
                    .map(|(j, _)| env[j].suitability)
                    .sum::<f32>()
                / 8.;
            if score > best {
                chosen = Some([x, y]);
                best = score;
            }
        }
        if let Some([x, y]) = chosen {
            sites.push(Site {
                id: format!("auto-{:02}-{}-{}", sites.len(), x, y),
                priority: 0,
                prosperity: Some(0.5),
                units: Some(2),
                expansion: false,
                via: vec![],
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
    if r.population_total.unwrap_or(0) > 0 && sites.len() > fixed {
        let n = (sites.len() - fixed) as u32;
        for (i, s) in sites[fixed..].iter_mut().enumerate() {
            s.population =
                (remaining / n + u32::from((i as u32) < remaining % n)).min(10000) as f32;
        }
    }
    sites
}

#[derive(Serialize, Default)]
struct RouteStats {
    class: &'static str,
    distance: f32,
    land: f32,
    grade: f32,
    crossing: f32,
    reuse: f32,
    total: f32,
}
struct Network<'a> {
    env: &'a [Habitat],
    g: &'a Genesis,
    connecting: bool,
    used: Vec<bool>,
    avoid: Vec<bool>,
    plan: Plan,
}
// Match the approach tangent to the deck, then ease back to the
// cost-selected line. Do not bend either abutment or the opposite end.
fn approach(
    curve: &mut Vec<Point>,
    bridge: &Bridge,
    entry: bool,
    grid: Grid,
    env: &[Habitat],
    radius: f32,
) {
    if curve.len() < 4 {
        return;
    }
    if !entry {
        curve.reverse();
    }
    let p = curve[0];
    let span = distance(bridge.a, bridge.b);
    let direction = if entry { 1. } else { -1. };
    let axis = [
        direction * (bridge.b[0] - bridge.a[0]) / span,
        direction * (bridge.b[1] - bridge.a[1]) / span,
    ];
    let mut along = 0.;
    let mut end = 0;
    for i in 1..=curve.len() / 2 {
        along += distance(curve[i - 1], curve[i]);
        end = i;
        if along >= radius * 1.6 {
            break;
        }
    }
    let q = curve[end];
    let length = distance(p, q);
    let next = curve[end + 1];
    let tail = distance(next, q);
    if length > grid.step() && tail > 0.01 {
        let a = [p[0] + axis[0] * length * 0.4, p[1] + axis[1] * length * 0.4];
        let b = between(q, next, -length * 0.34 / tail);
        let count = (length * 1.6 / grid.step().min(4.)).ceil() as usize;
        let points: Vec<_> = (1..count)
            .map(|k| {
                let t = k as f32 / count as f32;
                let mid = between(a, b, t);
                between(
                    between(between(p, a, t), mid, t),
                    between(mid, between(b, q, t), t),
                    t,
                )
            })
            .collect();
        if points.iter().all(|&pt| {
            let e = &env[grid.index(pt)];
            !e.wet && !e.forbidden && pt[0].abs() < grid.east() && pt[1].abs() < grid.north()
        }) {
            curve.splice(1..end, points);
        }
    }
    if !entry {
        curve.reverse();
    }
}

// Banks need room for the original 5.5 m deck step and for blending
// local approaches. Keep both budgets inside the road grading footprint.
const MAX_BANK_FILL: f32 = 10.;
const MAX_EARTHWORK: f32 = 14.;

impl Network<'_> {
    // Adjacent spans can share a single dry sample. All such decks must
    // clear the highest crossing without exceeding the lowest bank's fill
    // budget. Work on the sparse bridge graph, not the entire terrain.
    fn deck_limits(&self, extra: &[Bridge]) -> Option<HashMap<usize, f32>> {
        let grid = self.g.r.grid;
        let mut links = HashMap::<usize, Vec<(usize, f32)>>::new();
        for span in self.plan.roads.iter().flat_map(|r| &r.bridges).chain(extra) {
            let (a, b) = (grid.index(span.a), grid.index(span.b));
            links.entry(a).or_default().push((b, span.top));
            links.entry(b).or_default().push((a, span.top));
        }
        let mut limits = HashMap::new();
        for &start in links.keys() {
            if limits.contains_key(&start) {
                continue;
            }
            let mut component = vec![start];
            let mut ceiling = f32::INFINITY;
            let mut required = f32::NEG_INFINITY;
            limits.insert(start, 0.);
            let mut k = 0;
            while k < component.len() {
                let i = component[k];
                k += 1;
                ceiling = ceiling.min(self.g.ground[i] + MAX_BANK_FILL);
                for &(j, top) in &links[&i] {
                    required = required.max(top);
                    if let std::collections::hash_map::Entry::Vacant(slot) = limits.entry(j) {
                        slot.insert(0.);
                        component.push(j);
                    }
                }
            }
            if required > ceiling {
                return None;
            }
            for i in component {
                limits.insert(i, ceiling);
            }
        }
        Some(limits)
    }

    fn span(&self, i: usize, j: usize) -> Result<Bridge, &'static str> {
        let grid = self.g.r.grid;
        let a = grid.xy(i);
        let b = grid.xy(j);
        let mut water = self.g.r.sea;
        let mut reason = "span over 64 m";
        for k in 1..=(64 / grid.spacing) {
            let p = [
                a[0] + (b[0] - a[0]) * k as f32,
                a[1] + (b[1] - a[1]) * k as f32,
            ];
            if p[0].abs() >= grid.east() || p[1].abs() >= grid.north() {
                reason = "span over 64 m";
                break;
            }
            let end = grid.index(p);
            if self.env[end].forbidden {
                reason = "protected corridor";
                break;
            }
            if self.env[end].wet {
                water = water.max(self.g.water[end]);
                continue;
            }
            let top = (water + 3.6).max(self.g.ground[i]).max(self.g.ground[end]);
            if top - self.g.ground[i].min(self.g.ground[end]) > 5.5 {
                reason = "deck step over 5.5 m";
                break;
            }
            return Ok(Bridge { a, b: p, top });
        }
        Err(reason)
    }
    fn route(&mut self, start: usize, end: usize, class: &'static str, reuse: f32) {
        let grid = self.g.r.grid;
        if start == end {
            return;
        }
        if self.env[start].forbidden
            || self.env[end].forbidden
            || self.env[start].wet
            || self.env[end].wet
        {
            self.plan.failures.push([grid.xy(start), grid.xy(end)]);
            self.plan.failure_reasons.push("wet or protected endpoint");
            return;
        }
        let RoadSpec {
            width,
            grade: max_grade,
            ..
        } = road_spec(class);
        let lane = !matches!(class, "trunk" | "highway");
        // Exact Dijkstra costs. Diagonal land edges must not cut across
        // a wet corner. Otherwise a narrow river can lose its bridge.
        let mut dist = vec![f32::INFINITY; grid.len()];
        let mut prev = vec![start; grid.len()];
        let mut spans = std::collections::HashMap::new();
        let mut heap = BinaryHeap::new();
        let mut saw_forbidden = false;
        let mut saw_wide_water = false;
        let mut saw_steep_bank = false;
        dist[start] = 0.;
        heap.push(Reverse(Node(0., start)));
        while let Some(Reverse(Node(cost, i))) = heap.pop() {
            if cost > dist[i] {
                continue;
            }
            if i == end {
                break;
            }
            for (j, len) in grid.adjacent(i) {
                if self.env[j].forbidden {
                    saw_forbidden = true;
                    continue;
                }
                let mut bridge = None;
                let (to, price) = if self.env[j].wet {
                    if lane && !self.connecting {
                        continue;
                    }
                    match self.span(i, j) {
                        Ok(span) => {
                            let t = grid.index(span.b);
                            bridge = Some(span.clone());
                            (
                                t,
                                18. + distance(span.a, span.b) * 2.65
                                    + 3. * (span.top - self.g.ground[t]),
                            )
                        }
                        Err("protected corridor") => {
                            saw_forbidden = true;
                            continue;
                        }
                        Err("deck step over 5.5 m") => {
                            saw_steep_bank = true;
                            continue;
                        }
                        Err(_) => {
                            saw_wide_water = true;
                            continue;
                        }
                    }
                } else {
                    if len > grid.step()
                        && (self.env[i / grid.cols() * grid.cols() + j % grid.cols()].wet
                            || self.env[j / grid.cols() * grid.cols() + i % grid.cols()].wet)
                    {
                        continue;
                    }
                    let grade = (self.g.ground[j] - self.g.ground[i]).abs() / len;
                    let grade_pen = if lane && grade > max_grade {
                        (grade - max_grade) * 80.
                    } else {
                        0.
                    };
                    let turn_pen = if lane && i != start && prev[i] != i {
                        let p0 = grid.xy(prev[i]);
                        let p1 = grid.xy(i);
                        let p2 = grid.xy(j);
                        let d1 = distance(p0, p1);
                        let d2 = distance(p1, p2);
                        if d1 > 0.1 && d2 > 0.1 {
                            let dot = ((p1[0] - p0[0]) * (p2[0] - p1[0])
                                + (p1[1] - p0[1]) * (p2[1] - p1[1]))
                                / (d1 * d2);
                            if dot < 0.2 {
                                (0.2 - dot) * 4.5
                            } else {
                                0.
                            }
                        } else {
                            0.
                        }
                    } else {
                        0.
                    };
                    let avoid_pen = if self.avoid[j] { 800. } else { 0. };
                    let earthworks =
                        self.env[j].cost + grade.powi(2) * 35. + grade_pen + turn_pen + avoid_pen;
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
            self.plan.failures.push([grid.xy(start), grid.xy(end)]);
            self.plan.failure_reasons.push(if saw_wide_water {
                "span over 64 m"
            } else if saw_steep_bank {
                "deck step over 5.5 m"
            } else if saw_forbidden {
                "protected corridor"
            } else {
                "no land path"
            });
            return;
        }
        let mut path = vec![end];
        let mut i = end;
        while i != start {
            i = prev[i];
            path.push(i);
        }
        path.reverse();
        let mut costs = RouteStats {
            class,
            total: dist[end],
            ..Default::default()
        };
        for pair in path.windows(2) {
            let [a, b] = [pair[0], pair[1]];
            let len = distance(grid.xy(a), grid.xy(b));
            costs.distance += len;
            if spans.contains_key(&b) {
                costs.crossing += dist[b] - dist[a];
                continue;
            }
            let grade = (self.g.ground[b] - self.g.ground[a]) / len;
            let earth = grade * grade * 35.;
            costs.land += len * self.env[b].cost;
            costs.grade += len * earth;
            if self.used[b] && !lane {
                costs.reuse += len * (self.env[b].cost + earth) * reuse;
            }
        }
        let mut runs = Vec::new();
        let mut run = vec![grid.xy(start)];
        let mut bridges = Vec::new();
        for pair in path.windows(2) {
            let b = pair[1];
            if let Some(span) = spans.remove(&b) {
                bridges.push(span);
                runs.push(std::mem::take(&mut run));
            }
            run.push(grid.xy(b));
        }
        runs.push(run);
        // Evaluate ridge shortcuts before final grading.
        if !lane {
            // Compare a straight, gently graded bore with the cost paid
            // along this route. Only keep the best saving per trunk.
            let mut saving = 0.;
            let mut proposal = None;
            for count in [64, 128, 256].map(|d| d / grid.spacing) {
                for pair in path.windows(count + 1) {
                    let (a, b) = (pair[0], pair[count]);
                    let [x, y] = grid.xy(a);
                    let [u, v] = grid.xy(b);
                    let length = distance(grid.xy(a), grid.xy(b));
                    if length < 24. || (self.g.ground[a] - self.g.ground[b]).abs() > 0.07 * length {
                        continue;
                    }
                    let mid = grid.index([(x + u) * 0.5, (y + v) * 0.5]);
                    let cover = self.g.ground[mid] - self.g.ground[a].max(self.g.ground[b]);
                    if cover < 6. || self.g.rock[mid] < 0.5 {
                        continue;
                    }
                    let bore_cost = 45. + length * (2.3 + self.g.rock[mid]);
                    let avoided = dist[b] - dist[a] - bore_cost;
                    if avoided > saving
                        && (1..8).all(|k| {
                            let t = k as f32 / 8.;
                            let j = grid.index([x + (u - x) * t, y + (v - y) * t]);
                            !self.env[j].wet
                                && !self.env[j].forbidden
                                && self.g.ground[j]
                                    >= self.g.ground[a] * (1. - t) + self.g.ground[b] * t
                        })
                    {
                        saving = avoided;
                        proposal = Some([grid.xy(a), grid.xy(b)]);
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
            let dx = (span.b[0] - span.a[0]).clamp(-grid.step(), grid.step());
            let dy = (span.b[1] - span.a[1]).clamp(-grid.step(), grid.step());
            for _ in 0..2 {
                let left = &mut runs[i];
                let p = [span.a[0] - dx, span.a[1] - dy];
                if left.len() > 2
                    && left[left.len() - 2] == p
                    && (self.g.ground[grid.index(p)] - span.top).abs() < 5.5
                {
                    span.a = p;
                    left.pop();
                }
                let right = &mut runs[i + 1];
                let p = [span.b[0] + dx, span.b[1] + dy];
                if right.len() > 2
                    && right[1] == p
                    && (self.g.ground[grid.index(p)] - span.top).abs() < 5.5
                {
                    span.b = p;
                    right.remove(0);
                }
            }
        }
        if !bridges.is_empty() && self.deck_limits(&bridges).is_none() {
            self.plan
                .proposals
                .retain(|(id, _)| *id != self.plan.roads.len());
            self.plan.failures.push([grid.xy(start), grid.xy(end)]);
            self.plan
                .failure_reasons
                .push("incompatible bridge elevations");
            return;
        }
        for &i in &path[..path.len() - 1] {
            self.used[i] = true;
        }
        self.plan.routes.push(costs);
        self.plan.roads.push(Road {
            spec: road_spec(class),
            runs,
            bridges,
            width,
            class,
        });
    }
    fn align(&mut self, start: usize) {
        let grid = self.g.r.grid;
        for road in &mut self.plan.roads[start..] {
            for (i, run) in road.runs.iter_mut().enumerate() {
                let mut curve = alignment(run, grid, self.env, &self.avoid, road.spec.radius);
                if i > 0 {
                    approach(
                        &mut curve,
                        &road.bridges[i - 1],
                        true,
                        grid,
                        self.env,
                        road.spec.radius,
                    );
                }
                if let Some(deck) = road.bridges.get(i) {
                    approach(&mut curve, deck, false, grid, self.env, road.spec.radius);
                }
                if curve.iter().all(|&p| {
                    let e = &self.env[grid.index(p)];
                    !e.wet && !e.forbidden
                }) {
                    *run = curve;
                }
            }
        }
    }
    fn grade(&mut self) -> Vec<f32> {
        let grid = self.g.r.grid;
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
            cols: grid.cols(),
            rows: grid.rows(),
            spacing_m: grid.step() as f64,
            width_m: grid.width as f64,
            height_m: grid.depth as f64,
            water_level_m: self.g.r.features.water.then_some(self.g.r.sea as f64),
            north_first: true,
            roads,
            ceilings: vec![],
        };
        let mut out: Vec<f32> = grade_roads_heights(&src, &protect, &input)
            .into_iter()
            .map(|v| v as f32)
            .collect();
        // Pin the profile at each abutment. Shared joints stay level
        // even when there is no intervening dry segment to grade.
        let mut pinned = vec![false; grid.len()];
        for span in self.plan.roads.iter().flat_map(|road| &road.bridges) {
            for p in [span.a, span.b] {
                let i = grid.index(p);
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
            .flat_map(|r| {
                let max_grade = r.spec.grade;
                r.runs.iter().flat_map(move |run| {
                    run.windows(2).map(move |p| {
                        (
                            grid.index(p[0]),
                            grid.index(p[1]),
                            distance(p[0], p[1]) * max_grade,
                        )
                    })
                })
            })
            .collect();
        // A remote high bridge must not lift a valley to meet a design
        // grade. Bound cut and fill within the graded corridor.
        // On infeasible slopes the road follows the terrain more steeply.
        let terrain = &self.g.ground;
        let ceilings = self.deck_limits(&[]).expect("validated bridge chain");
        let mut minimum = vec![f32::NEG_INFINITY; grid.len()];
        let mut heap = BinaryHeap::new();
        let mut neighbours = HashMap::<usize, Vec<(usize, f32)>>::new();
        for (a, b, limit) in edges.iter().copied().chain(
            self.plan
                .roads
                .iter()
                .flat_map(|r| &r.bridges)
                .map(|s| (grid.index(s.a), grid.index(s.b), 0.)),
        ) {
            neighbours.entry(a).or_default().push((b, limit));
            neighbours.entry(b).or_default().push((a, limit));
        }
        for span in self.plan.roads.iter().flat_map(|r| &r.bridges) {
            heap.push(Node(span.top, grid.index(span.a)));
        }
        while let Some(Node(z, i)) = heap.pop() {
            if minimum[i] >= z {
                continue;
            }
            minimum[i] = z;
            out[i] = out[i].max(z);
            for &(j, limit) in &neighbours[&i] {
                let ceiling = ceilings
                    .get(&j)
                    .copied()
                    .unwrap_or(terrain[j] + MAX_EARTHWORK);
                let next = (z - limit).min(ceiling);
                if minimum[j] < next {
                    heap.push(Node(next, j));
                }
            }
        }
        for span in self.plan.roads.iter_mut().flat_map(|r| &mut r.bridges) {
            span.top = minimum[grid.index(span.a)];
        }
        // Smooth each dry run independently. Fixed abutments constrain
        // both ends, including short approaches between successive decks.
        for _ in 0..4 {
            let prev = out.clone();
            for run in self.plan.roads.iter().flat_map(|road| &road.runs) {
                for w in run.windows(3) {
                    let i = grid.index(w[1]);
                    if !pinned[i] {
                        out[i] = 0.5 * prev[i]
                            + 0.25 * (prev[grid.index(w[0])] + prev[grid.index(w[2])]);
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
                out[i]
                    .clamp(terrain[i] - MAX_EARTHWORK, terrain[i] + MAX_EARTHWORK)
                    .max(minimum[i])
            };
            heap.push(Node(-out[i], i));
        }
        while let Some(Node(neg, i)) = heap.pop() {
            if -neg > out[i] {
                continue;
            }
            for &(j, limit) in &neighbours[&i] {
                let next = (out[i] + limit)
                    .max(terrain[j] - MAX_EARTHWORK)
                    .max(minimum[j]);
                if !pinned[j] && out[j] > next {
                    out[j] = next;
                    heap.push(Node(-out[j], j));
                }
            }
        }
        // Carry the constrained profile out to both wheel tracks. Project
        // samples onto the nearest segment rather than grading only its spine.
        let mut nearest = vec![10.; grid.len()];
        let mut deck = out.clone();
        for &(i, j, _) in &edges {
            if i == j {
                continue;
            }
            nearest[i] = 0.;
            nearest[j] = 0.;
            let [x, y] = grid.xy(i);
            let [a, b] = grid.xy(j);
            let (dx, dy) = (a - x, b - y);
            for row in (i / grid.cols()).saturating_sub(12 / grid.spacing)
                ..=(i / grid.cols() + 12 / grid.spacing).min(grid.rows() - 1)
            {
                for col in (i % grid.cols()).saturating_sub(12 / grid.spacing)
                    ..=(i % grid.cols() + 12 / grid.spacing).min(grid.cols() - 1)
                {
                    let k = row * grid.cols() + col;
                    if self.env[k].wet || pinned[k] || nearest[k] == 0. {
                        continue;
                    }
                    let [u, v] = grid.xy(k);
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
                    let i = grid.index([span.a[0] + u * dx - v * dy, span.a[1] + u * dy + v * dx]);
                    if !self.env[i].wet && !pinned[i] && nearest[i] > 0. {
                        deck[i] = deck[i].min(span.top);
                    }
                }
            }
        }
        // The preliminary spline raster also extends beyond the graph.
        for (i, h) in deck.iter_mut().enumerate() {
            if !pinned[i] {
                *h = h.clamp(terrain[i] - MAX_EARTHWORK, terrain[i] + MAX_EARTHWORK);
            } else if nearest[i] > 0. {
                // A deck joint without a dry approach needs a pier. Raising
                // this single vertex would form a needle in the riverbed.
                *h = terrain[i].min(*h);
            }
        }
        deck
    }
}

fn reserve(grid: Grid, map: &mut [bool], [x, y]: Point, r: f32) {
    let a = grid.index([x - r, y + r]);
    let b = grid.index([x + r, y - r]);
    for row in a / grid.cols()..=b / grid.cols() {
        for col in a % grid.cols()..=b % grid.cols() {
            let i = row * grid.cols() + col;
            if distance([x, y], grid.xy(i)) <= r {
                map[i] = true;
            }
        }
    }
}
// Separating axes for convex, rotated frontage parcels.
fn overlap(a: &[Point; 4], b: &[Point; 4]) -> bool {
    [a, b].into_iter().all(|points| {
        points.windows(2).take(2).all(|e| {
            let axis = [e[1][1] - e[0][1], e[0][0] - e[1][0]];
            let range = |poly: &[Point; 4]| {
                poly.iter()
                    .map(|p| p[0] * axis[0] + p[1] * axis[1])
                    .fold((f32::INFINITY, f32::NEG_INFINITY), |(lo, hi), v| {
                        (lo.min(v), hi.max(v))
                    })
            };
            let (x, y) = range(a);
            let (u, v) = range(b);
            x < v && u < y
        })
    })
}
fn reapply_tunnels(grid: Grid, env: &[Habitat], tunnels: &[Tunnel], h: &mut [f32]) {
    for t in tunnels {
        let [dx, dy] = t.axis;
        let a = [
            t.entry[0] - dx * t.approaches[0],
            t.entry[1] - dy * t.approaches[0],
        ];
        let first = t.approaches[0];
        let last = first + t.length;
        let len = last + t.approaches[1];
        let grade = (t.exit[2] - t.entry[2]) / t.length.max(0.1);
        for (i, z) in h.iter_mut().enumerate() {
            let [x, y] = grid.xy(i);
            let u = (x - a[0]) * dx + (y - a[1]) * dy;
            let v = ((x - a[0]) * dy - (y - a[1]) * dx).abs();
            if u < 0. || u > len || v > 13. || env[i].wet {
                continue;
            }
            let end = (u - first).min(last - u);
            let floor_z = t.entry[2] + (u - first) * grade;
            let target = if end < 5.8 {
                floor_z
            } else {
                z.max(floor_z + 8.2)
            };
            *z += (target - *z) * smooth((13. - v) / 6.);
        }
    }
}

fn mark_roads(
    grid: Grid,
    roads: &[Road],
    tunnels: &[Tunnel],
    clear: &mut [bool],
    pavement: &mut [bool],
) {
    for t in tunnels {
        let [dx, dy] = t.axis;
        let a = [
            t.entry[0] - dx * t.approaches[0],
            t.entry[1] - dy * t.approaches[0],
        ];
        let len = t.approaches[0] + t.length + t.approaches[1];
        let ticks = len.ceil() as i32;
        for s in 0..=ticks {
            reserve(
                grid,
                clear,
                [a[0] + s as f32 * dx, a[1] + s as f32 * dy],
                10.,
            );
        }
    }
    for road in roads {
        for span in &road.bridges {
            let steps = (distance(span.a, span.b) / grid.step()).ceil() as usize;
            for k in 0..=steps {
                let t = k as f32 / steps as f32;
                let p = [
                    span.a[0] * (1. - t) + span.b[0] * t,
                    span.a[1] * (1. - t) + span.b[1] * t,
                ];
                reserve(grid, clear, p, 7.);
                reserve(grid, pavement, p, 5.);
            }
        }
        for &p in road.runs.iter().flatten() {
            reserve(grid, clear, p, 7.);
            reserve(grid, pavement, p, road.width * 0.5 + 1.);
        }
    }
}

#[allow(clippy::too_many_arguments)]
fn place_frontage(
    road_indices: std::ops::Range<usize>,
    grid: Grid,
    r: &Recipe,
    env: &[Habitat],
    sites: &[Site],
    demands: &mut [usize],
    graded: &mut [f32],
    clear: &mut [bool],
    pavement: &[bool],
    parcels: &mut Vec<[Point; 4]>,
    plan: &mut Plan,
) {
    for idx in road_indices.rev() {
        for run in &plan.roads[idx].runs {
            for win in run.windows(3) {
                let [x, y] = win[1];
                let d = distance(win[0], win[2]);
                if d < 0.01 {
                    continue;
                }
                let dx = (win[2][0] - win[0][0]) / d;
                let dy = (win[2][1] - win[0][1]) / d;
                for side in [-1., 1.] {
                    let p = [x - dy * 12. * side, y + dx * 12. * side];
                    let Some((n, s)) = sites.iter().enumerate().min_by(|(_, a), (_, b)| {
                        distance(p, [a.x, a.y]).total_cmp(&distance(p, [b.x, b.y]))
                    }) else {
                        continue;
                    };
                    if demands[n] == 0 {
                        continue;
                    }
                    let mut reject = |reason: &'static str| {
                        *plan.rejected[n].entry(reason).or_default() += 1;
                        if plan.rejects.len() < 6000 {
                            plan.rejects.extend([p[0], p[1], reject_code(reason)]);
                        }
                    };
                    if distance(p, [s.x, s.y]) > s.radius
                        || p[0].abs() > grid.east() - 13.
                        || p[1].abs() > grid.north() - 13.
                    {
                        reject("radius");
                        continue;
                    }
                    let i = grid.index(p);
                    if clear[i] {
                        reject("collision");
                        continue;
                    }
                    if env[i].suitability == 0. {
                        reject(if env[i].blocked {
                            "exclusion"
                        } else if env[i].wet {
                            "water"
                        } else if env[i].slope > 0.24 {
                            "slope"
                        } else {
                            "shoreline or elevation"
                        });
                        continue;
                    }
                    let seed = r.seed ^ (i as u32);
                    let w = 7. + hash(seed, 1) * 4.;
                    let depth = 5.5 + hash(seed, 2) * 2.5;
                    let local = |u: f32, v: f32| {
                        [
                            p[0] + (dx * u + dy * v) * side,
                            p[1] + (dy * u - dx * v) * side,
                        ]
                    };
                    let parcel = [
                        local(-7., -9.),
                        local(7., -9.),
                        local(7., 7.),
                        local(-7., 7.),
                    ];
                    if parcels.iter().any(|other| overlap(other, &parcel)) {
                        reject("setback");
                        continue;
                    }
                    let mut reason = None;
                    for u in -7..=7 {
                        for v in -9..=7 {
                            let j = grid.index(local(u as f32, v as f32));
                            if env[j].blocked || env[j].wet {
                                reason = Some("exclusion");
                            } else if pavement[j] && v < 5 {
                                reason = Some("road");
                            } else if (graded[j] - graded[i]).abs() > 2.2 {
                                reason = Some("plinth");
                            }
                        }
                    }
                    let mut last = graded[i];
                    for v in 4..=12 {
                        let j = grid.index(local(0., v as f32));
                        if env[j].wet || env[j].blocked || (graded[j] - last).abs() > 1.4 {
                            reason = Some("access");
                        }
                        last = graded[j];
                    }
                    if let Some(reason) = reason {
                        reject(reason);
                        continue;
                    }
                    parcels.push(parcel);
                    // Ease the lot into a small level terrace, preserving
                    // the road, wet margins and the next parcel.
                    let base = graded[i];
                    for row in (i / grid.cols()).saturating_sub(8 / grid.spacing)
                        ..=(i / grid.cols() + 8 / grid.spacing).min(grid.rows() - 1)
                    {
                        for col in (i % grid.cols()).saturating_sub(8 / grid.spacing)
                            ..=(i % grid.cols() + 8 / grid.spacing).min(grid.cols() - 1)
                        {
                            let j = row * grid.cols() + col;
                            if !pavement[j] && !env[j].wet {
                                graded[j] += (base - graded[j])
                                    * smooth((9. - distance(grid.xy(j), p)) / 4.);
                            }
                        }
                    }
                    reserve(grid, clear, p, 15.);
                    plan.houses.push(House {
                        owner: s.id.clone(),
                        parcel,
                        access: [local(0., depth / 2.), [x, y]],
                        center: p,
                        yaw: (dy * side).atan2(dx * side),
                        width: w,
                        depth,
                        kind: s.kind.clone(),
                        wealth: unit(s.prosperity.unwrap_or(0.5) + hash(seed, 7) * 0.4),
                        rural: distance(p, [s.x, s.y]) > s.radius * 0.52,
                        style: s.style.clone(),
                        seed,
                    });
                    demands[n] -= 1;
                }
            }
        }
    }
}

pub(super) fn audit_drainage(
    g: &Genesis,
    r: &Recipe,
    env: &[Habitat],
    graded: &[f32],
    plan: &mut Plan,
) {
    let grid = r.grid;
    let mut bridged = vec![false; grid.len()];
    for span in plan.roads.iter().flat_map(|road| &road.bridges) {
        let steps = (distance(span.a, span.b) / grid.step()).ceil() as usize;
        for k in 0..=steps {
            let t = k as f32 / steps as f32;
            reserve(
                grid,
                &mut bridged,
                [
                    span.a[0] + (span.b[0] - span.a[0]) * t,
                    span.a[1] + (span.b[1] - span.a[1]) * t,
                ],
                grid.step() * 1.5,
            );
        }
    }
    let post = drainage::flood(graded, r.flow.unwrap_or(r.rain), r, &g.rainfall);
    let max_steps = (28. / grid.step()).ceil() as usize;
    let mut checked = 0usize;
    let mut blocked = Vec::new();
    for i in 0..grid.len() {
        if g.flow[i] < 420. || bridged[i] {
            continue;
        }
        checked += 1;
        let j = g.receivers[i] as usize;
        if j == i || bridged[j] {
            continue;
        }
        let obstructed = (graded[j] > graded[i] + 0.1 && graded[j] > g.ground[j] + 0.1)
            || (post.head[i] > graded[i] + 0.25 && graded[j] > g.ground[j] + 0.15);
        if !obstructed {
            continue;
        }
        let mut cur = j;
        let mut outlet = None;
        for _ in 0..max_steps {
            let next = g.receivers[cur] as usize;
            if graded[cur] <= g.ground[i] + 0.05 || env[cur].wet {
                outlet = Some(cur);
                break;
            }
            if next == cur {
                break;
            }
            cur = next;
        }
        let a = grid.xy(i);
        if let Some(k) = outlet {
            let b = grid.xy(k);
            let mid = [(a[0] + b[0]) * 0.5, (a[1] + b[1]) * 0.5];
            let dup = plan
                .culverts
                .iter()
                .any(|c| distance([(c.a[0] + c.b[0]) * 0.5, (c.a[1] + c.b[1]) * 0.5], mid) < 12.);
            if !dup && distance(a, b) >= grid.step() * 0.5 {
                plan.culverts.push(Culvert {
                    a,
                    b,
                    invert: g.ground[i].min(g.ground[k]),
                    radius: (0.35 + (g.flow[i] / 2400.).sqrt() * 0.45).clamp(0.4, 1.4),
                    flow: g.flow[i],
                });
            }
        } else if !blocked.iter().any(|&p| distance(p, a) < 12.) {
            blocked.push(a);
        }
    }
    plan.drainage = DrainageAudit {
        checked,
        culverts: plan.culverts.len(),
        rerouted: 0,
        blocked,
    };
}

fn extract_walls(grid: Grid, env: &[Habitat], orig: &[f32], graded: &[f32], plan: &mut Plan) {
    let in_bore = |p: Point| {
        plan.tunnels.iter().any(|t| {
            let u = (p[0] - t.entry[0]) * t.axis[0] + (p[1] - t.entry[1]) * t.axis[1];
            let v = ((p[0] - t.entry[0]) * t.axis[1] - (p[1] - t.entry[1]) * t.axis[0]).abs();
            u >= -6. && u <= t.length + 6. && v < 12.
        })
    };
    let near_bridge = |p: Point| {
        plan.roads
            .iter()
            .flat_map(|r| &r.bridges)
            .any(|br| distance(p, br.a) < 8. || distance(p, br.b) < 8.)
    };
    let mut walls: Vec<Wall> = Vec::new();
    for road in &plan.roads {
        let half = road.width * 0.5;
        for run in &road.runs {
            for sign in [-1f32, 1f32] {
                let mut open: Option<Wall> = None;
                for edge in run.windows(2) {
                    let [a, b] = [edge[0], edge[1]];
                    let len = distance(a, b);
                    if len < 0.5 {
                        continue;
                    }
                    let dir = [(b[0] - a[0]) / len, (b[1] - a[1]) / len];
                    let nx = -dir[1] * sign;
                    let ny = dir[0] * sign;
                    let mid = [(a[0] + b[0]) * 0.5, (a[1] + b[1]) * 0.5];
                    let pe = [mid[0] + nx * (half + 0.5), mid[1] + ny * (half + 0.5)];
                    let pt = [mid[0] + nx * (half + 3.5), mid[1] + ny * (half + 3.5)];
                    let ie = grid.index(pe);
                    let it = grid.index(pt);
                    let diff = graded[it] - graded[ie];
                    let graded_delta = (graded[ie] - orig[ie]).abs();
                    if diff.abs() < 1.2
                        || graded_delta < 0.6
                        || env[ie].wet
                        || env[it].wet
                        || in_bore(mid)
                        || near_bridge(mid)
                    {
                        if let Some(w) = open.take() {
                            walls.push(w);
                        }
                        continue;
                    }
                    let side = if diff > 0. { "cut" } else { "fill" };
                    let wa = [a[0] + nx * (half + 0.8), a[1] + ny * (half + 0.8)];
                    let wb = [b[0] + nx * (half + 0.8), b[1] + ny * (half + 0.8)];
                    let base = graded[ie].min(graded[it]);
                    let top = (base + (graded[ie].max(graded[it]) - base).min(4.5)).max(base + 1.2);
                    let can_merge = open.as_ref().is_some_and(|w| {
                        let wl = distance(w.a, w.b).max(0.01);
                        let wdir = [(w.b[0] - w.a[0]) / wl, (w.b[1] - w.a[1]) / wl];
                        w.side == side
                            && distance(w.b, wa) < 1.5
                            && (wdir[0] * dir[0] + wdir[1] * dir[1]) > 0.97
                            && (w.base - base).abs() < 1.0
                            && (w.top - top).abs() < 1.0
                    });
                    if can_merge {
                        let w = open.as_mut().unwrap();
                        w.b = wb;
                        w.base = (w.base + base) * 0.5;
                        w.top = (w.top + top) * 0.5;
                    } else {
                        if let Some(w) = open.take() {
                            walls.push(w);
                        }
                        open = Some(Wall {
                            a: wa,
                            b: wb,
                            base,
                            top,
                            side,
                        });
                    }
                }
                if let Some(w) = open.take() {
                    walls.push(w);
                }
            }
        }
    }
    walls.truncate(400);
    plan.walls = walls;
}

impl Genesis {
    pub(super) fn plan(&self, r: &Recipe) -> Bake {
        self.plan_until(r, true)
    }

    fn settlements(
        &self,
        r: &Recipe,
        env: &[Habitat],
        clear: &mut [bool],
        pavement: &mut [bool],
    ) -> (Plan, Vec<f32>) {
        let grid = r.grid;
        if !r.features.roads || r.placement == "wilderness" {
            return (Plan::default(), self.ground.clone());
        }
        let mut sites = if (r.placement != "manual" && r.sites.is_empty()) || r.suggest {
            suggest(env, r.sites.clone(), r)
        } else {
            r.sites.clone()
        };
        for s in &mut sites {
            if s.id.is_empty() {
                s.id = format!("site-{}-{}", s.x, s.y);
            }
        }
        sites.sort_by(|a, b| {
            b.priority
                .cmp(&a.priority)
                .then(a.id.cmp(&b.id))
                .then(a.x.total_cmp(&b.x))
                .then(a.y.total_cmp(&b.y))
        });
        let mut net = Network {
            env,
            g: self,
            connecting: false,
            used: vec![false; grid.len()],
            avoid: vec![false; grid.len()],
            plan: Plan::default(),
        };
        net.plan.rejected = vec![Default::default(); sites.len()];
        net.plan.alternatives = vec![vec![]; sites.len()];
        let mut demands = vec![];
        let mut axes = vec![[1., 0.]; sites.len()];
        for (n, s) in sites.iter().enumerate() {
            let p = [s.x, s.y];
            let center = grid.index(p);
            let e = &env[center];
            if e.wet
                || e.blocked
                || r.growth == 0.0
                || s.population == 0.
                || (s.kind == "harbor"
                    && !(0..16).any(|k| {
                        let (dy, dx) = (k as f32 * std::f32::consts::PI / 8.).sin_cos();
                        (1..=10).any(|d| {
                            env[grid.index([s.x + dx * d as f32 * 6., s.y + dy * d as f32 * 6.])]
                                .wet
                        })
                    }))
            {
                net.plan.rejected[n].insert(
                    if e.wet {
                        "wet center"
                    } else if e.blocked {
                        "protected center"
                    } else if s.population == 0. || r.growth == 0. {
                        "inactive"
                    } else {
                        "inland harbor · move within 60 m of water"
                    },
                    1,
                );
                demands.push(0);
                continue;
            }
            // Rank potential parents by a sampled corridor cost. Only accepted
            // connections may contribute to reuse and the connectivity report.
            let mut candidates: Vec<_> = sites[..n]
                .iter()
                .enumerate()
                .filter(|(k, _)| demands[*k] > 0)
                .map(|(k, other)| {
                    let q = [other.x, other.y];
                    let mut score = 0.;
                    for step in 1..=16 {
                        let t = step as f32 / 16.;
                        let h =
                            &env[grid.index([p[0] + (q[0] - p[0]) * t, p[1] + (q[1] - p[1]) * t])];
                        score += if h.forbidden { 50. } else { h.cost.min(12.) };
                    }
                    (k, distance(p, q) * (1. + score / 320.))
                })
                .collect();
            candidates.sort_by(|a, b| a.1.total_cmp(&b.1).then(a.0.cmp(&b.0)));
            net.plan.alternatives[n] = candidates.clone();
            net.connecting = true;
            for (k, _) in candidates {
                let near = &sites[k];
                let mut last = center;
                let start_failures = net.plan.failures.len();
                for via in s.via.iter().copied().chain([[near.x, near.y]]) {
                    let class = match r.connection.as_str() {
                        "highway" => "highway",
                        "minor" => "local",
                        "dirt" => "service",
                        "track" => "track",
                        _ => "trunk",
                    };
                    net.route(last, grid.index(via), class, s.reuse);
                    if net.plan.failures.len() != start_failures {
                        break;
                    }
                    last = grid.index(via);
                }
                if net.plan.failures.len() == start_failures {
                    net.plan.links.push([n, k]);
                    break;
                }
                if !s.via.is_empty() {
                    break;
                }
            }
            net.connecting = false;
            let units = (s.population / r.household.unwrap_or(2.5)).ceil()
                / (1. - r.vacancy.unwrap_or(0.05));
            let demand = (units.ceil() / s.units.unwrap_or(2) as f32).ceil() as usize;
            let demand =
                (demand as f32 * unit(s.speed * r.growth * (0.32 + e.suitability))).ceil() as usize;
            demands.push(demand);
            if demand == 0 {
                continue;
            }
            // Extend the main street along the gentlest local axis.
            let length = 78f32.min(s.radius - 4.);
            let mut best = f32::INFINITY;
            let mut axis = [1., 0.];
            for k in 0..8 {
                let (dy, dx) = (k as f32 * std::f32::consts::PI / 8.).sin_cos();
                let mut score = 0.;
                for t in -6..=6 {
                    let d = t as f32 * length / 6.;
                    score += env[grid.index([s.x + dx * d, s.y + dy * d])].cost;
                }
                if score < best {
                    best = score;
                    axis = [dx, dy];
                }
            }
            axes[n] = axis;
            if s.expansion {
                for sign in [-1., 1.] {
                    let lateral = [-axis[1] * sign, axis[0] * sign];
                    let side = grid.index([
                        s.x + lateral[0] * length * 0.65,
                        s.y + lateral[1] * length * 0.65,
                    ]);
                    net.route(center, side, "collector", s.reuse);
                    for dir in [-1., 1.] {
                        let corner = grid.index([
                            s.x + lateral[0] * length * 0.65 + dir * axis[0] * length,
                            s.y + lateral[1] * length * 0.65 + dir * axis[1] * length,
                        ]);
                        net.route(side, corner, "local", s.reuse);
                        net.route(
                            corner,
                            grid.index([
                                s.x + dir * axis[0] * length,
                                s.y + dir * axis[1] * length,
                            ]),
                            "local",
                            s.reuse,
                        );
                    }
                }
            }
            for sign in [-1., 1.] {
                let target =
                    grid.index([s.x + axis[0] * length * sign, s.y + axis[1] * length * sign]);
                let class = match s.kind.as_str() {
                    "outpost" => "track",
                    "yard" => "service",
                    _ => "local",
                };
                net.route(center, target, class, s.reuse);
            }
        }
        net.plan.demand = demands.clone();
        let mut graded = if net.plan.proposals.is_empty() {
            vec![]
        } else {
            net.grade()
        };

        bores(&mut net, &mut graded, clear);
        net.plan.proposals.clear();
        net.align(0);
        graded = net.grade();
        reapply_tunnels(grid, env, &net.plan.tunnels, &mut graded);

        mark_roads(grid, &net.plan.roads, &net.plan.tunnels, clear, pavement);
        if !r.features.buildings {
            net.plan.sites = sites;
            return (net.plan, graded);
        }
        let mut parcels: Vec<[Point; 4]> = vec![];
        let initial_roads = net.plan.roads.len();
        place_frontage(
            0..initial_roads,
            grid,
            r,
            env,
            &sites,
            &mut demands,
            &mut graded,
            clear,
            pavement,
            &mut parcels,
            &mut net.plan,
        );

        // Demand-driven collector & service loop expansion for growing districts (#73, #67).
        for round in 0..2 {
            net.avoid.fill(false);
            for h in &net.plan.houses {
                reserve(grid, &mut net.avoid, h.center, 15.);
            }
            let start_roads = net.plan.roads.len();
            let class = if round == 0 { "collector" } else { "service" };
            for (n, s) in sites.iter().enumerate() {
                if demands[n] == 0
                    || s.population <= 120.
                    || r.placement == "wilderness"
                    || r.growth == 0.
                {
                    continue;
                }
                let axis = axes[n];
                let length = (s.radius - 8.).min(if round == 0 { 94. } else { 116. });
                let offset = if round == 0 { 0.55 } else { 0.85 };
                for sign in [-1., 1.] {
                    let lateral = [-axis[1] * sign, axis[0] * sign];
                    let side_pt = [
                        s.x + lateral[0] * length * offset,
                        s.y + lateral[1] * length * offset,
                    ];
                    let side = grid.index(side_pt);
                    for dir in [-1., 1.] {
                        let end_pt = grid
                            .index([s.x + dir * axis[0] * length, s.y + dir * axis[1] * length]);
                        let corner = grid.index([
                            side_pt[0] + dir * axis[0] * length,
                            side_pt[1] + dir * axis[1] * length,
                        ]);
                        if round == 0 {
                            net.route(end_pt, corner, class, s.reuse);
                        }
                        net.route(side, corner, class, s.reuse);
                    }
                }
            }
            if net.plan.roads.len() == start_roads {
                break;
            }
            net.align(start_roads);
            graded = net.grade();
            reapply_tunnels(grid, env, &net.plan.tunnels, &mut graded);
            clear.fill(false);
            pavement.fill(false);
            mark_roads(grid, &net.plan.roads, &net.plan.tunnels, clear, pavement);
            let mut keep_houses = Vec::with_capacity(net.plan.houses.len());
            let mut keep_parcels = Vec::with_capacity(parcels.len());
            for (house, parcel) in net.plan.houses.drain(..).zip(parcels.drain(..)) {
                let hi = grid.index(house.center);
                if pavement[hi] {
                    net.plan.redeveloped.push(Redeveloped {
                        owner: house.owner,
                        center: house.center,
                        reason: "collector street",
                    });
                } else {
                    reserve(grid, clear, house.center, 15.);
                    let base = graded[hi];
                    for row in (hi / grid.cols()).saturating_sub(8 / grid.spacing)
                        ..=(hi / grid.cols() + 8 / grid.spacing).min(grid.rows() - 1)
                    {
                        for col in (hi % grid.cols()).saturating_sub(8 / grid.spacing)
                            ..=(hi % grid.cols() + 8 / grid.spacing).min(grid.cols() - 1)
                        {
                            let j = row * grid.cols() + col;
                            if !pavement[j] && !env[j].wet {
                                graded[j] += (base - graded[j])
                                    * smooth((9. - distance(grid.xy(j), house.center)) / 4.);
                            }
                        }
                    }
                    keep_houses.push(house);
                    keep_parcels.push(parcel);
                }
            }
            net.plan.houses = keep_houses;
            parcels = keep_parcels;
            place_frontage(
                start_roads..net.plan.roads.len(),
                grid,
                r,
                env,
                &sites,
                &mut demands,
                &mut graded,
                clear,
                pavement,
                &mut parcels,
                &mut net.plan,
            );
        }

        net.plan.sites = sites;
        (net.plan, graded)
    }

    pub(super) fn plan_until(&self, r: &Recipe, vegetation: bool) -> Bake {
        let grid = r.grid;
        let env = self.habitats(r);
        let mut clear = vec![false; grid.len()];
        let mut pavement = vec![false; grid.len()];
        let (mut plan, graded) = self.settlements(r, &env, &mut clear, &mut pavement);
        if !vegetation {
            return Bake {
                graded,
                plan: serde_json::to_string(&plan).unwrap(),
                ..Bake::default()
            };
        }
        if !plan.roads.is_empty() {
            if r.features.water {
                audit_drainage(self, r, &env, &graded, &mut plan);
            }
            extract_walls(grid, &env, &self.ground, &graded, &mut plan);
        }

        // Herbaceous cover is independent of canopy competition. Keep
        // access paths and lots clear. Wet margins get taller reed clumps.
        let mut cover = Vec::new();
        let candidates = |salt: u32| {
            (0..grid.len()).map(move |k| {
                let p = [
                    (hash(r.seed ^ salt, k) - 0.5) * grid.width as f32,
                    (hash(r.seed ^ (salt + 1), k) - 0.5) * grid.depth as f32,
                ];
                (k, p, grid.index(p))
            })
        };
        if r.features.cover {
            let mut tufts = Scatter::default();
            for (k, [x, y], i) in candidates(202) {
                let e = &env[i];
                if clear[i] || pavement[i] || matches!(e.biome, 0 | 5) || e.slope > 0.54 {
                    continue;
                }
                let density = if e.biome == 4 {
                    0.72
                } else {
                    e.fertility * 0.52
                };
                if hash(r.seed ^ 103, k) > density * (grid.step() / 4.).powi(2)
                    || !tufts.accept([x, y], 1.6)
                {
                    continue;
                }
                let h =
                    (0.24 + hash(r.seed ^ 201, k) * 0.27) * if e.biome == 4 { 2.35 } else { 1. };
                cover.extend([x, y, h, hash(r.seed ^ 204, k)]);
            }
        }
        let mut trees = Vec::new();
        let mut risk = Vec::new();
        let mut layers = Vec::with_capacity(grid.len() * 8);
        for e in &env {
            risk.push(e.flood);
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
        }
        if r.features.trees {
            let mut canopy = Scatter::default();
            for (k, p, trunk) in candidates(33) {
                let e = &env[trunk];
                if hash(r.seed ^ 98, k) >= e.forest {
                    continue;
                }
                if env[trunk].wet
                    || clear[trunk]
                    || pavement[trunk]
                    || env[trunk].forest == 0.
                    || p[0].abs() > grid.east() - 3.
                    || p[1].abs() > grid.north() - 3.
                    || (0..8).any(|k| {
                        let (dy, dx) = (k as f32 * std::f32::consts::FRAC_PI_4).sin_cos();
                        let j = grid.index([p[0] + dx * 2.5, p[1] + dy * 2.5]);
                        env[j].wet || pavement[j]
                    })
                {
                    continue;
                }
                if !canopy.accept(p, 5.) {
                    continue;
                }
                trees.extend([
                    p[0],
                    p[1],
                    e.biome as f32,
                    hash(r.seed ^ 76, k),
                    e.exposure,
                    e.fertility,
                ]);
            }
        }
        plan.rivers = self.rivers.clone();
        Bake {
            reasons: env.iter().map(|e| e.reasons).collect(),
            risk,
            graded,
            layers,
            trees,
            cover,
            plan: serde_json::to_string(&plan).unwrap(),
        }
    }
}

// Seeded dart throwing. Buckets accelerate metric distance checks only,
// so changing terrain sample spacing cannot align trunks with grid lines.
#[derive(Default)]
struct Scatter(std::collections::HashMap<(i32, i32), Vec<Point>>);
impl Scatter {
    fn accept(&mut self, p: Point, radius: f32) -> bool {
        let x = (p[0] / radius).floor() as i32;
        let y = (p[1] / radius).floor() as i32;
        for i in x - 1..=x + 1 {
            for j in y - 1..=y + 1 {
                if self
                    .0
                    .get(&(i, j))
                    .into_iter()
                    .flatten()
                    .any(|&q| distance(p, q) < radius)
                {
                    return false;
                }
            }
        }
        self.0.entry((x, y)).or_default().push(p);
        true
    }
}
