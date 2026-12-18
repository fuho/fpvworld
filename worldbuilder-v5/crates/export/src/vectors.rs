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
            // Row spans measure the intersection along the raster axis.
            // Use the modeled width perpendicular to flow, even when the
            // reach runs along a row or leaves the extract.
            let width = wetted_width(self.q);
            let coords: Vec<_> = self.center.iter().copied().map(geo).collect();
            features.push(json!({"type":"Feature","properties":{"kind":"river","width_m":width,"depth_m":self.depth,"discharge_m3s":self.q,"uv_m":self.center},"geometry":{"type":"LineString","coordinates":coords}}))
        }
    }
}
impl Vectors {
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
                        // Tidal channel beds may lie below datum. Keep
                        // their flowing spans, but exclude the open sea.
                        if sample.height() > 0. || sample.v[FLOW] >= 0.45 {
                            let uv = frame.project(
                                id.point((x as f64 + 0.5) / n as f64, (y as f64 + 0.5) / n as f64),
                            );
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
                                if depth >= 0.08 {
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
                let point =
                    |x: f64| f.clamp(f.project(sphere(face, axis(x), axis(y as f64 + 0.5))));
                let l = point(span.start as f64);
                let r = point(span.end as f64);
                let width = libm::hypot(l[0] - r[0], l[1] - r[1]);
                let lake = span.depth > 3. && width > 25. && span.discharge < 1.;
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
    let mut a = Stats::default();
    e.export(0, 512, &mut a);
    e.world.extract.output_resolution_m = 4.;
    let mut b = Stats::default();
    e.export(0, 128, &mut b);
    assert_eq!(
        a.vectors.geojson(&e.frame(), &e.planet),
        b.vectors.geojson(&e.frame(), &e.planet)
    );
}
