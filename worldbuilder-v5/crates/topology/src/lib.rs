use libm::{atan, sqrt, tan};
use planet_math::*;
use std::f64::consts::FRAC_PI_4 as Q;
pub mod ico;
/// Columns of the planet-fixed rotation, mapping cube to planetary coordinates.
#[derive(Clone, Copy, Debug)]
pub struct Rotation(pub [V; 3]);
impl Default for Rotation {
    fn default() -> Self {
        Self([X, Y, Z])
    }
}
impl Rotation {
    pub fn world(self, p: V) -> V {
        self.0[0] * p.0 + self.0[1] * p.1 + self.0[2] * p.2
    }
    pub fn local(self, p: V) -> V {
        V(self.0[0].dot(p), self.0[1].dot(p), self.0[2].dot(p))
    }
    pub fn at(self, p: V, level: u8) -> (TileId, f64, f64) {
        TileId::at(self.local(p), level)
    }
    pub fn corners(self) -> [V; 8] {
        std::array::from_fn(|i| {
            self.world(
                V(
                    if i & 1 == 0 { 1. } else { -1. },
                    if i & 2 == 0 { 1. } else { -1. },
                    if i & 4 == 0 { 1. } else { -1. },
                )
                .unit(),
            )
        })
    }
    pub fn matrix(self) -> [[f64; 3]; 3] {
        [X, Y, Z].map(|row| self.0.map(|axis| axis.dot(row)))
    }
}

#[derive(Clone, Copy, Debug, Eq, PartialEq, Ord, PartialOrd)]
pub struct TileId {
    pub face: u8,
    pub level: u8,
    pub tx: u32,
    pub ty: u32,
}
pub const ADJ: [[u8; 4]; 6] = [
    [3, 2, 5, 4],
    [2, 3, 5, 4],
    [0, 1, 5, 4],
    [1, 0, 5, 4],
    [3, 2, 0, 1],
    [3, 2, 1, 0],
];
pub fn basis(f: u8) -> [V; 3] {
    match f {
        0 => [X, Y, Z],
        1 => [-X, -Y, Z],
        2 => [Y, -X, Z],
        3 => [-Y, X, Z],
        4 => [Z, Y, -X],
        _ => [-Z, Y, X],
    }
}
pub fn sphere(f: u8, u: f64, v: f64) -> V {
    let [n, a, b] = basis(f);
    (n + a * tan(Q * u) + b * tan(Q * v)).unit()
}
pub fn cube(p: V) -> (u8, f64, f64) {
    let V(x, y, z) = p;
    let f = if x.abs() >= y.abs().max(z.abs()) {
        (x < 0.) as u8
    } else if y.abs() >= z.abs() {
        2 + (y < 0.) as u8
    } else {
        4 + (z < 0.) as u8
    };
    let [n, a, b] = basis(f);
    (
        f,
        atan(p.dot(a) / p.dot(n)) / Q,
        atan(p.dot(b) / p.dot(n)) / Q,
    )
}
pub fn rotate(from: u8, to: u8, [x, y]: [f64; 2]) -> [f64; 2] {
    let [n, a, b] = basis(from);
    let [m, c, d] = basis(to);
    let v = a * x + b * y;
    let w = v - (n + m) * v.dot(m);
    [w.dot(c), w.dot(d)]
}
pub fn corner(a: f64, b: f64, pu: f64, pv: f64) -> f64 {
    if a == 0. && b == 0. {
        (pu + pv) * 0.5
    } else {
        lerp(pu, pv, b * b / (a * a + b * b))
    }
}
impl TileId {
    pub fn at(p: V, level: u8) -> (Self, f64, f64) {
        let (f, u, v) = cube(p);
        let size = 1u32 << level;
        let coord = |a: f64| {
            let x = (a + 1.) * 0.5 * size as f64;
            let i = (x as u32).min(size - 1);
            (i, x - i as f64)
        };
        let (tx, x) = coord(u);
        let (ty, y) = coord(v);
        (
            Self {
                face: f,
                level,
                tx,
                ty,
            },
            x,
            y,
        )
    }
    pub fn uv(self, x: f64, y: f64) -> [f64; 2] {
        let d = 2. / (1 << self.level) as f64;
        [(self.tx as f64 + x) * d - 1., (self.ty as f64 + y) * d - 1.]
    }
    pub fn point(self, x: f64, y: f64) -> V {
        let [u, v] = self.uv(x, y);
        sphere(self.face, u, v)
    }
    pub fn key(self) -> [u32; 4] {
        [self.face as u32, self.level as u32, self.tx, self.ty]
    }
    pub fn metric(self, x: f64, y: f64, r: f64, n: usize) -> Metric {
        self.oriented_metric(x, y, r, n, Rotation::default())
    }
    pub fn oriented_metric(self, x: f64, y: f64, r: f64, n: usize, rotation: Rotation) -> Metric {
        let [u, v] = self.uv(x, y);
        let [norm, a, b] = basis(self.face);
        let (t, s) = (tan(Q * u), tan(Q * v));
        let w = norm + a * t + b * s;
        let p = w.unit();
        let scale = Q * r * 2. / ((1 << self.level) as f64 * n as f64 * w.len());
        let e = a.tangent(p) * (scale * (1. + t * t));
        let f = b.tangent(p) * (scale * (1. + s * s));
        let (l, m, k) = (e.dot(e), f.dot(f), e.dot(f));
        let det = l * m - k * k;
        let north = rotation.local(Z).tangent(p).unit();
        Metric {
            du: sqrt(l),
            dv: sqrt(m),
            shear: k / sqrt(l * m),
            area: sqrt(det),
            inv: [m / det, -k / det, l / det],
            north: [
                (m * e.dot(north) - k * f.dot(north)) / det,
                (l * f.dot(north) - k * e.dot(north)) / det,
            ],
        }
    }
}
#[derive(Clone, Copy, Default, Debug)]
pub struct Metric {
    pub du: f64,
    pub dv: f64,
    pub shear: f64,
    pub area: f64,
    pub inv: [f64; 3],
    pub north: [f64; 2],
}
impl Metric {
    pub fn slope(self, x: f64, y: f64) -> f64 {
        let [a, b, c] = self.inv;
        sqrt((x * x * a + 2. * x * y * b + y * y * c).max(0.))
    }
    pub fn dist(self, x: f64, y: f64) -> f64 {
        let (a, b) = (x * self.du, y * self.dv);
        sqrt(a * a + b * b + 2. * self.shear * a * b)
    }
}
#[test]
fn seams() {
    for f in 0..6 {
        for g in ADJ[f as usize] {
            assert_eq!(rotate(g, f, rotate(f, g, [2., 3.])), [2., 3.]);
        }
        for i in -10..=10 {
            for j in -10..=10 {
                let p = sphere(f, i as f64 / 10., j as f64 / 10.);
                let (g, x, y) = cube(p);
                assert!((sphere(g, x, y) - p).len() < 1e-12);
            }
        }
        for x in [0., 1.] {
            for y in [0., 1.] {
                let m = TileId {
                    face: f,
                    level: 0,
                    tx: 0,
                    ty: 0,
                }
                .metric(x, y, 6371e3, 512);
                assert!((m.shear.abs() - 0.5).abs() < 1e-10);
                assert!((m.slope(m.du, m.shear * m.dv) - 1.).abs() < 1e-12);
                for a in 0..64 {
                    for b in 0..64 {
                        assert!(
                            (corner(a as f64, b as f64, 3., 7.)
                                - corner(b as f64, a as f64, 7., 3.))
                            .abs()
                                < 1e-12
                        );
                    }
                }
            }
        }
    }
}

impl TileId {
    // Each missing quadrant exists only when both axes leave the cube face.
    // The returned indices point to in-frame edge-apron samples, already expressed
    // in the requesting face's basis. Pixel centers are half a cell from the vertex.
    pub fn missing_corners(
        self,
        n: usize,
        a: usize,
        mut write: impl FnMut(usize, usize, usize, f64),
    ) {
        let last = (1u32 << self.level) - 1;
        let size = n + 2 * a;
        for (x, dx) in [(0, -1isize), (last, 1)] {
            if self.tx != x {
                continue;
            }
            for (y, dy) in [(0, -1isize), (last, 1)] {
                if self.ty != y {
                    continue;
                }
                let u = if dx < 0 { a } else { a + n - 1 };
                let v = if dy < 0 { a } else { a + n - 1 };
                for j in 0..a {
                    for i in 0..a {
                        let col = u.wrapping_add_signed(dx * (i + 1) as isize);
                        let row = v.wrapping_add_signed(dy * (j + 1) as isize);
                        write(
                            row * size + col,
                            v * size + col,
                            row * size + u,
                            corner(i as f64 + 0.5, j as f64 + 0.5, 0., 1.),
                        );
                    }
                }
            }
        }
    }
}
#[test]
fn three_face_aprons() {
    for face in 0..6 {
        for tx in [0, 15] {
            for ty in [0, 15] {
                let id = TileId {
                    face,
                    level: 4,
                    tx,
                    ty,
                };
                let mut count = 0;
                id.missing_corners(512, 64, |i, j, k, w| {
                    assert!(i < 640 * 640 && j < 640 * 640 && k < 640 * 640);
                    assert!(w > 0. && w < 1.);
                    count += 1;
                });
                assert_eq!(count, 4096)
            }
        }
    }
}
