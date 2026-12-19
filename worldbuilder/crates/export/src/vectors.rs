use super::*;
use std::collections::BTreeSet;

// All feature detection runs on the immutable Stage 5 lattice. Retain sparse
// row spans instead of a second full-resolution copy of every tile.
#[derive(Clone, Copy)]
struct Span {
    start: u32,
    end: u32,
    discharge: f32,
    depth: f32,
}
#[derive(Default)]
pub struct Vectors {
    seen: BTreeSet<TileId>,
    rivers: BTreeMap<Node, Water>,
    spans: BTreeMap<(u8, u32), Vec<Span>>,
    springs: BTreeMap<(u8, u32, u32), ([f64; 2], f32)>,
    size: u32,
}
impl Frame {
    pub fn project(&self, p: V) -> [f64; 2] {
        let distance = self.r / self.origin.dot(p);
        [distance * self.u.dot(p), distance * self.v.dot(p)]
    }
    fn in_bounds(&self, [x, y]: [f64; 2]) -> bool {
        x.abs() <= self.width / 2. && y.abs() <= self.height / 2.
    }
    fn clamp(&self, [x, y]: [f64; 2]) -> [f64; 2] {
        [
            x.clamp(-self.width / 2., self.width / 2.),
            y.clamp(-self.height / 2., self.height / 2.),
        ]
    }
}
#[derive(Default)]
struct Reach {
    left: Vec<[f64; 2]>,
    right: Vec<[f64; 2]>,
    center: Vec<[f64; 2]>,
    lake: bool,
    depth: f32,
    q: f32,
    width: f64,
    start: u32,
    end: u32,
}
impl Reach {
    fn finish(self, f: &Frame, planet: &Planet, features: &mut Vec<Value>) {
        if self.center.len() < 2 {
            return;
        }
        let geo = |[x, y]: [f64; 2]| {
            let [lat, lon] = f.point(x, y).ll();
            [lon, lat]
        };
        if self.lake {
            let [x, y] = self.center[self.center.len() / 2];
            let (idx, weights) = planet.mesh.locate(f.point(x, y));
            let salt = idx
                .into_iter()
                .zip(weights)
                .filter(|(i, _)| planet.salt[*i])
                .map(|(_, w)| w)
                .sum::<f64>()
                >= 0.5;
            let ring: Vec<_> = self
                .left
                .iter()
                .chain(self.right.iter().rev())
                .chain(self.left.first())
                .copied()
                .collect();
            let coords: Vec<_> = ring.iter().copied().map(geo).collect();
            features.push(json!({"type":"Feature","properties":{"kind":"lake","water":if salt{"endorheic_saline"}else{"freshwater"},"uv_m":ring},"geometry":{"type":"Polygon","coordinates":[coords]}}))
        } else {
            let width = self.width / self.center.len() as f64;
            let coords: Vec<_> = self.center.iter().copied().map(geo).collect();
            features.push(json!({"type":"Feature","properties":{"kind":"river","width_m":width,"depth_m":self.depth,"discharge_m3s":self.q,"uv_m":self.center},"geometry":{"type":"LineString","coordinates":coords}}))
        }
    }
}
type Node = (u8, u32, u32);
#[derive(Clone, Copy)]
struct Water {
    z: f32,
    q: f32,
    depth: f32,
}
// Neighbor order matches the Zhang-Suen test used to upsample channels.
// Absolute face coordinates join tiles before thinning or tracing.
fn ring((face, y, x): Node, n: u32) -> [Node; 8] {
    [
        (0, -1),
        (1, -1),
        (1, 0),
        (1, 1),
        (0, 1),
        (-1, 1),
        (-1, 0),
        (-1, -1),
    ]
    .map(|(u, v)| {
        let (a, b) = (x.wrapping_add_signed(u), y.wrapping_add_signed(v));
        if a < n && b < n {
            return (face, b, a);
        }
        let axis = |k: f64| 2. * (k + 0.5) / n as f64 - 1.;
        let (f, px, py) = cube(sphere(
            face,
            axis(x as f64 + u as f64),
            axis(y as f64 + v as f64),
        ));
        let index = |k: f64| (((k + 1.) * 0.5 * n as f64) as u32).min(n - 1);
        (f, index(py), index(px))
    })
}
impl Vectors {
    // At coarse raster spacings a feature can be in a tile skipped by all
    // pixel centres. Intersect the actual extract cone with the quadtree.
    // Tile edges and frame edges are great circles, so their half-space
    // tests only require the vertices. Depth-first traversal bounds scratch.
    pub fn complete(&mut self, engine: &mut Engine) {
        let f = engine.frame();
        let n = if engine.planet.preview { 128 } else { 512 };
        let level = engine.planet.phys.levels[3];
        let h = f.width * 0.5;
        let v = f.height * 0.5;
        let corners = [(-h, -v), (h, -v), (h, v), (-h, v)].map(|(x, y)| f.point(x, y));
        let outside = |a: &[V; 4], b: &[V; 4]| {
            (0..4).any(|i| {
                let normal = a[i].cross(a[(i + 1) % 4]);
                let sign = normal.dot(a[(i + 2) % 4]).signum();
                b.iter().all(|q| sign * normal.dot(*q) < -1e-14)
            })
        };
        let mut stack: Vec<_> = (0..6)
            .map(|face| TileId {
                face,
                level: 0,
                tx: 0,
                ty: 0,
            })
            .collect();
        while let Some(id) = stack.pop() {
            if self.seen.contains(&id) {
                continue;
            }
            let tile =
                [(0., 0.), (1., 0.), (1., 1.), (0., 1.)].map(|(u, v)| f.cube.world(id.point(u, v)));
            if outside(&corners, &tile) || outside(&tile, &corners) {
                continue;
            }
            if id.level == level {
                let data = engine.cache.tile(&engine.world, &engine.planet, 5, id);
                self.capture(&f, id, &data, n);
            } else {
                for i in 0..4 {
                    stack.push(TileId {
                        face: id.face,
                        level: id.level + 1,
                        tx: id.tx * 2 + i % 2,
                        ty: id.ty * 2 + i / 2,
                    });
                }
            }
        }
    }

    fn trace(&self, f: &Frame, planet: &Planet, features: &mut Vec<Value>) {
        let mut wet: BTreeSet<_> = self.rivers.keys().copied().collect();
        loop {
            let before = wet.len();
            for pass in 0..2 {
                let trim: Vec<_> = wet
                    .iter()
                    .copied()
                    .filter(|&p| thin_pixel(ring(p, self.size).map(|k| wet.contains(&k)), pass))
                    .collect();
                for k in trim {
                    wet.remove(&k);
                }
            }
            if wet.len() == before {
                break;
            }
        }
        let mut graph = BTreeMap::<Node, BTreeSet<Node>>::new();
        for &p in &wet {
            let r = ring(p, self.size);
            for (i, &k) in r.iter().enumerate() {
                // Suppress diagonal corner shortcuts on stair steps.
                if i % 2 == 1 && (wet.contains(&r[i - 1]) || wet.contains(&r[(i + 1) % 8])) {
                    continue;
                }
                if k != p && wet.contains(&k) {
                    graph.entry(p).or_default().insert(k);
                    graph.entry(k).or_default().insert(p);
                }
            }
        }
        let mut visited = BTreeSet::new();
        let edge = |a: Node, b: Node| (a.min(b), a.max(b));
        // Resolve tributaries first, then any closed oxbow cycles.
        for cycles in [false, true] {
            for (&start, neighbors) in &graph {
                if (neighbors.len() == 2) != cycles {
                    continue;
                }
                for &next in neighbors {
                    if !visited.insert(edge(start, next)) {
                        continue;
                    }
                    let mut line = vec![start, next];
                    let (mut prev, mut end) = (start, next);
                    while graph[&end].len() == 2 {
                        let k = *graph[&end].iter().find(|&&k| k != prev).unwrap();
                        if !visited.insert(edge(end, k)) {
                            break;
                        }
                        line.push(k);
                        (prev, end) = (end, k);
                    }
                    let (a, b) = (self.rivers[&start], self.rivers[&end]);
                    if a.z < b.z || (a.z == b.z && a.q > b.q) {
                        line.reverse()
                    }
                    let mut reach = Reach::default();
                    for k in line {
                        let water = self.rivers[&k];
                        let axis = |i: u32| 2. * (i as f64 + 0.5) / self.size as f64 - 1.;
                        reach.center.push(f.project(f.cube.world(sphere(
                            k.0,
                            axis(k.2),
                            axis(k.1),
                        ))));
                        reach.width += planet_solvers::wetted_width(water.q) as f64;
                        reach.q = reach.q.max(water.q);
                        reach.depth = reach.depth.max(water.depth);
                    }
                    reach.finish(f, planet, features);
                }
            }
        }
    }

    pub fn capture(&mut self, frame: &Frame, id: TileId, data: &[u8], n: u32) {
        if !self.seen.insert(id) {
            return;
        }
        self.size = n << id.level;
        let x0 = id.tx * n;
        for y in 0..n {
            let row = id.ty * n + y;
            let mut open: Option<Span> = None;
            for x in 0..=n {
                if x < n {
                    let base = ((y * n + x) * 30) as usize;
                    let b = &data[base..base + 30];
                    // Positive half-floats are ordered by their bit pattern.
                    if b[29] & 2 != 0
                        || u16::from_le_bytes([b[8], b[9]]) >= f16::from_f32(0.08).to_bits()
                    {
                        let sample = Sample::unpack(b);
                        if sample.height() > 0. || sample.v[FLOW] >= 0.45 {
                            let uv = frame.project(frame.cube.world(
                                id.point((x as f64 + 0.5) / n as f64, (y as f64 + 0.5) / n as f64),
                            ));
                            if frame.in_bounds(uv) {
                                let q = sample.v[FLOW];
                                let depth = sample.v[WATER];
                                if sample.flags & 2 != 0 {
                                    let spring = self
                                        .springs
                                        .entry((id.face, row / 16, (x + x0) / 16))
                                        .or_insert((uv, q));
                                    if q > spring.1 {
                                        *spring = (uv, q)
                                    }
                                }
                                if depth >= 0.08 && q >= 0.05 {
                                    self.rivers.insert(
                                        (id.face, row, x + x0),
                                        Water {
                                            z: sample.height() + depth,
                                            q,
                                            depth,
                                        },
                                    );
                                } else if depth > 3. {
                                    let span = open.get_or_insert(Span {
                                        start: x0 + x,
                                        end: 0,
                                        depth,
                                        discharge: q,
                                    });
                                    span.end = x0 + x + 1;
                                    span.depth = span.depth.max(depth);
                                    span.discharge = span.discharge.max(q);
                                    continue;
                                }
                            }
                        }
                    }
                }
                if let Some(span) = open.take() {
                    self.spans.entry((id.face, row)).or_default().push(span)
                }
            }
        }
    }
    pub fn geojson(&self, f: &Frame, planet: &Planet) -> Value {
        let mut features = vec![];
        self.trace(f, planet, &mut features);
        for &(uv, q) in self.springs.values() {
            let [lat, lon] = f.point(uv[0], uv[1]).ll();
            features.push(json!({"type":"Feature","properties":{"kind":"spring_head","uv_m":uv,"discharge_m3s":q},"geometry":{"type":"Point","coordinates":[lon,lat]}}))
        }
        let mut active = Vec::<Reach>::new();
        let mut previous = None;
        let axis = |x: f64| 2. * x / self.size as f64 - 1.;
        for (&(face, y), spans) in &self.spans {
            let same = previous == Some((face, y));
            previous = Some((face, y + 1));
            let mut sorted = spans.clone();
            sorted.sort_by_key(|s| s.start);
            let mut next = Vec::new();
            let mut iter = sorted.into_iter().peekable();
            while let Some(mut span) = iter.next() {
                while iter.peek().is_some_and(|s| s.start == span.end) {
                    let more = iter.next().unwrap();
                    span.end = more.end;
                    span.discharge = span.discharge.max(more.discharge);
                    span.depth = span.depth.max(more.depth);
                }
                let point = |x: f64| {
                    f.clamp(f.project(f.cube.world(sphere(face, axis(x), axis(y as f64 + 0.5)))))
                };
                let l = point(span.start as f64);
                let r = point(span.end as f64);
                let width = libm::hypot(l[0] - r[0], l[1] - r[1]);
                if width <= 25. {
                    continue;
                }
                let lake = true;
                let mut a = match active.iter().position(|a| {
                    same && a.lake == lake && a.start <= span.end && a.end >= span.start
                }) {
                    Some(i) => active.remove(i),
                    None => Reach {
                        lake,
                        ..Default::default()
                    },
                };
                a.start = span.start;
                a.end = span.end;
                a.width += width;
                a.left.push(l);
                a.right.push(r);
                a.center.push(point((a.start as f64 + a.end as f64) * 0.5));
                a.depth = a.depth.max(span.depth);
                a.q = a.q.max(span.discharge);
                next.push(a);
            }
            for a in active.drain(..) {
                a.finish(f, planet, &mut features)
            }
            active = next;
        }
        for a in active {
            a.finish(f, planet, &mut features)
        }
        json!({"type":"FeatureCollection","features":features})
    }
}

#[test]
fn vectors_are_independent_of_raster_spacing() {
    let mut e = Engine::new(
        World::parse(include_str!("../../../examples/check.json")).unwrap(),
        true,
    );
    for _ in 0..4 {
        e.advance()
    }
    e.world.extract.width_m = 512.;
    e.world.extract.height_m = 512.;
    let mut original = Stats::default();
    e.export(0, 512, &mut original);
    e.world.extract.output_resolution_m = 4.;
    let mut coarse = Stats::default();
    e.export(0, 128, &mut coarse);
    assert_eq!(
        original.vectors.geojson(&e.frame(), &e.planet),
        coarse.vectors.geojson(&e.frame(), &e.planet)
    );
    e.world.extract.output_resolution_m = 1.;
    // Centre on a tile junction and include a one-pixel raster. Even if
    // no channel happens to cross it all four cores must be inspected.
    let f = e.frame();
    let level = e.planet.phys.levels[3];
    let id = f.cube.at(f.origin, level).0;
    let [lat, lon] = f.cube.world(id.point(0., 0.)).ll();
    e.world.extract.center_lat = lat;
    e.world.extract.center_lon = lon;
    let mut a = Stats::default();
    e.export(0, 512, &mut a);
    e.world.extract.output_resolution_m = 4.;
    let mut b = Stats::default();
    e.export(0, 128, &mut b);
    e.world.extract.output_resolution_m = 512.;
    let mut c = Stats::default();
    e.export(0, 1, &mut c);
    assert!(c.vectors.seen.len() >= 4);
    assert_eq!(
        a.vectors.geojson(&e.frame(), &e.planet),
        c.vectors.geojson(&e.frame(), &e.planet)
    );
    assert_eq!(
        a.vectors.geojson(&e.frame(), &e.planet),
        b.vectors.geojson(&e.frame(), &e.planet)
    );
}

#[test]
fn east_west_meander() {
    let e = Engine::new(
        World::parse(include_str!("../../../examples/check.json")).unwrap(),
        true,
    );
    let mut v = Vectors {
        size: 1024,
        ..Default::default()
    };
    let f = Frame::new(
        &World::parse(r#"{"schema_version":3,"master_seed":"bend"}"#)
            .unwrap()
            .extract,
        &e.planet.phys,
    );
    for x in 460u32..565 {
        let y = 510 + (x % 24).abs_diff(12) / 2;
        for dy in 0..3 {
            v.rivers.insert(
                (0, y + dy, x),
                Water {
                    z: x as f32,
                    q: 8.,
                    depth: 1.,
                },
            );
        }
    }
    let out = v.geojson(&f, &e.planet);
    let lines = out["features"].as_array().unwrap();
    assert_eq!(lines.len(), 1);
    let line = &lines[0]["geometry"];
    assert_eq!(line["type"], "LineString");
    let coords = line["coordinates"].as_array().unwrap();
    assert!(coords.len() > 96);
    assert!(coords[0][0].as_f64() > coords.last().unwrap()[0].as_f64())
}
