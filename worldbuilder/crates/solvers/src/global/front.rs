//! A narrow-band signed distance field for moving plate contacts. The
//! conservative remap carries rock. It cannot resolve sub-cell interface
//! motion from the winning deposit alone.
use super::transport::{Column, Spin};
use planet_math::V;
use planet_topology::ico::Globe;

#[derive(Clone, Copy)]
struct Sample {
    distance: f64,
    opening: bool,
    side: u8,
    other: u8,
}
const EMPTY: Sample = Sample {
    distance: f64::INFINITY,
    opening: false,
    side: 255,
    other: 255,
};

pub(super) struct Front {
    old: Vec<Sample>,
    next: Vec<Sample>,
    old_touched: Vec<u32>,
    next_touched: Vec<u32>,
    chunks: Vec<Vec<(u32, Sample)>>,
}
// Use distances only where both endpoints still belong to this pair.
// New rifts and triple junctions start at half an edge.
#[inline]
fn crossing(old: &[Sample], g: &Globe, ids: &[u8], i: usize, j: usize) -> V {
    let (a, b) = (old[i], old[j]);
    let f = if (a.side, a.other) == (ids[i], ids[j]) && (b.side, b.other) == (ids[j], ids[i]) {
        a.distance / (a.distance + b.distance).max(1e-20)
    } else {
        0.5
    };
    g.p[i] + (g.p[j] - g.p[i]) * f.clamp(1e-5, 1. - 1e-5)
}
impl Front {
    pub fn new(n: usize) -> Self {
        Self {
            old: vec![EMPTY; n],
            next: vec![EMPTY; n],
            old_touched: Vec::with_capacity(n / 16),
            next_touched: Vec::with_capacity(n / 16),
            chunks: Vec::new(),
        }
    }
    pub fn advance(&mut self, g: &Globe, ids: &[u8], rock: &[Column], spins: &[Spin]) {
        for &v in &self.next_touched {
            self.next[v as usize] = EMPTY;
        }
        self.next_touched.clear();
        const TRI_CHUNK: usize = 20480;
        let tris = g.tris();
        let n_chunks = tris.len().div_ceil(TRI_CHUNK);
        self.chunks.resize_with(n_chunks, Vec::new);
        {
            let old = &self.old;
            planet_core::rows(&mut self.chunks, 1, |ci, slot| {
                let out = &mut slot[0];
                out.clear();
                let lo = ci * TRI_CHUNK;
                let hi = (lo + TRI_CHUNK).min(tris.len());
                for &face in &tris[lo..hi] {
                    let [a, b, c] = face.map(|v| v as usize);
                    let (i, j, k) = if ids[a] == ids[b] {
                        if ids[b] == ids[c] {
                            continue;
                        }
                        (c, a, b)
                    } else if ids[a] == ids[c] {
                        (b, c, a)
                    } else if ids[b] == ids[c] {
                        (a, b, c)
                    } else {
                        continue;
                    };
                    let left = ids[i];
                    let right = ids[j];
                    let l = spins[left as usize];
                    let r = spins[right as usize];
                    // Half spreading rates at a ridge. At a trench the front
                    // follows the more buoyant overriding plate preferentially.
                    let p = g.p[i];
                    let drift = l.apply(p) - r.apply(p);
                    let approach = drift.dot((g.p[j] + g.p[k]) * 0.5 - p);
                    let converging = approach > 0.;
                    let bias = if converging {
                        let buoyancy =
                            |n: usize| rock[n].root.min(30.) - rock[n].age.min(200.) * 0.05;
                        ((buoyancy(i) - (buoyancy(j) + buoyancy(k)) * 0.5) * 0.024).clamp(-0.4, 0.4)
                    } else {
                        0.
                    };
                    let move_point =
                        |x: V| (l.apply(x) * (0.5 + bias) + r.apply(x) * (0.5 - bias)).unit();
                    let start = move_point(crossing(old, g, ids, i, j));
                    let end = move_point(crossing(old, g, ids, i, k));
                    let delta = end - start;
                    let inv = 1. / delta.dot(delta).max(1e-24);
                    let center = (start + end) * 0.5;
                    let mut normal = start.cross(end);
                    if normal.dot(move_point(p)) < 0. {
                        normal = -normal;
                    }
                    // Walk from the source rather than repeating an icosphere
                    // hierarchy search. Only the nearest ring needs distances.
                    let mut near = i;
                    loop {
                        let mut best = near;
                        let mut score = center.dot(g.p[near]);
                        for v in g.near(near) {
                            let cosine = center.dot(g.p[v]);
                            if cosine > score {
                                score = cosine;
                                best = v;
                            }
                        }
                        if best == near {
                            break;
                        }
                        near = best;
                    }
                    for v in std::iter::once(near).chain(g.near(near)) {
                        let d = g.p[v] - start;
                        let off = d - delta * (d.dot(delta) * inv).clamp(0., 1.);
                        let distance = off.dot(off);
                        let (side, other) = if normal.dot(d) >= 0. {
                            (left, right)
                        } else {
                            (right, left)
                        };
                        out.push((
                            v as u32,
                            Sample {
                                distance,
                                opening: approach < 0.,
                                side,
                                other,
                            },
                        ));
                    }
                }
            });
        }
        // Merge in strict ascending chunk order for bit-exact parity with serial scan.
        for chunk in &self.chunks {
            for &(vu, sample) in chunk {
                let v = vu as usize;
                if sample.distance < self.next[v].distance {
                    if self.next[v].side == 255 {
                        self.next_touched.push(vu);
                    }
                    self.next[v] = sample;
                }
            }
        }
        std::mem::swap(&mut self.next, &mut self.old);
        std::mem::swap(&mut self.next_touched, &mut self.old_touched);
    }
    pub(super) fn opening(&self, i: usize) -> bool {
        self.old[i].opening
    }
    pub fn resolve(&mut self, labels: &mut [u8]) {
        for &vu in &self.old_touched {
            let v = vu as usize;
            let f = &mut self.old[v];
            if f.side == 255 {
                continue;
            }
            f.distance = libm::sqrt(f.distance);
            let id = &mut labels[v];
            if *id == 255 || *id == f.side || *id == f.other {
                *id = f.side;
            }
        }
    }
}

#[test]
fn repeated_subcell_drift_moves_the_contact() {
    use planet_math::Z;
    let g = Globe::new(4);
    let mut ids: Vec<_> = g.p.iter().map(|p| u8::from(p.1 < 0.)).collect();
    let initial = ids.clone();
    let mut f = Front::new(ids.len());
    let rock = vec![Column::default(); ids.len()];
    let spins = [Spin::new(Z, 0.008); 2];
    for _ in 0..30 {
        f.advance(&g, &ids, &rock, &spins);
        let mut next = ids.clone();
        f.resolve(&mut next);
        ids = next;
    }
    let mut mismatches = 0;
    for (i, &p) in g.p.iter().enumerate() {
        let y = Spin::new(Z, -0.24).apply(p).1;
        if y.abs() > 0.08 && ids[i] != u8::from(y < 0.) {
            mismatches += 1;
        }
    }
    assert!(ids.iter().zip(initial).filter(|(a, b)| **a != *b).count() > 130);
    assert!(mismatches < 5, "{mismatches} mismatches outside one cell");
}
