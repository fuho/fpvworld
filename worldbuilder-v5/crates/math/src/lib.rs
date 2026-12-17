use libm::{atan2, cos, floor, sin, sqrt};
use std::ops::{Add, Mul, Neg, Sub};
#[derive(Clone, Copy, Debug, Default, PartialEq)]
pub struct V(pub f64, pub f64, pub f64);
pub const X: V = V(1., 0., 0.);
pub const Y: V = V(0., 1., 0.);
pub const Z: V = V(0., 0., 1.);
impl Add for V {
    type Output = Self;
    fn add(self, b: Self) -> Self {
        Self(self.0 + b.0, self.1 + b.1, self.2 + b.2)
    }
}
impl Sub for V {
    type Output = Self;
    fn sub(self, b: Self) -> Self {
        self + b * (-1.)
    }
}
impl Mul<f64> for V {
    type Output = Self;
    fn mul(self, b: f64) -> Self {
        Self(self.0 * b, self.1 * b, self.2 * b)
    }
}
impl Neg for V {
    type Output = Self;
    fn neg(self) -> Self {
        self * (-1.)
    }
}
impl V {
    pub fn dot(self, b: V) -> f64 {
        self.0 * b.0 + self.1 * b.1 + self.2 * b.2
    }
    pub fn cross(self, b: V) -> V {
        V(
            self.1 * b.2 - self.2 * b.1,
            self.2 * b.0 - self.0 * b.2,
            self.0 * b.1 - self.1 * b.0,
        )
    }
    pub fn len(self) -> f64 {
        sqrt(self.dot(self))
    }
    pub fn unit(self) -> V {
        self * (1. / self.len().max(1e-25))
    }
    pub fn tangent(self, p: V) -> V {
        self - p * self.dot(p)
    }
    pub fn geo(lat: f64, lon: f64) -> V {
        let (a, b) = (lat.to_radians(), lon.to_radians());
        V(cos(a) * cos(b), cos(a) * sin(b), sin(a))
    }
    pub fn ll(self) -> [f64; 2] {
        [
            atan2(self.2, sqrt(self.0 * self.0 + self.1 * self.1)).to_degrees(),
            atan2(self.1, self.0).to_degrees(),
        ]
    }
}
pub fn seed(s: &str, stage: &str, key: &[u32]) -> u64 {
    let mut h = blake3::Hasher::new();
    h.update(s.as_bytes()).update(&[0]).update(stage.as_bytes());
    for x in key {
        h.update(&x.to_le_bytes());
    }
    u64::from_le_bytes(h.finalize().as_bytes()[..8].try_into().unwrap())
}
pub fn mix(mut x: u64) -> u64 {
    x = x.wrapping_add(0x9e3779b97f4a7c15);
    x = (x ^ (x >> 30)).wrapping_mul(0xbf58476d1ce4e5b9);
    x = (x ^ (x >> 27)).wrapping_mul(0x94d049bb133111eb);
    x ^ (x >> 31)
}
pub fn rand(s: u64, i: usize) -> f64 {
    (mix(s ^ (i as u64)) >> 11) as f64 / 9007199254740992.
}
pub fn sat(x: f64) -> f64 {
    x.clamp(0., 1.)
}
pub fn lerp(a: f64, b: f64, t: f64) -> f64 {
    a + (b - a) * t
}
pub fn noise(s: u64, p: V) -> f64 {
    let V(x, y, z) = p;
    let (a, b, c) = (floor(x), floor(y), floor(z));
    let fade = |u: f64| u * u * u * (10. + u * (6. * u - 15.));
    let (x, y, z) = (x - a, y - b, z - c);
    let g = |i: i64, j: i64, k: i64| {
        let h = mix(s
            ^ (a as i64 + i).wrapping_mul(73856093) as u64
            ^ (b as i64 + j).wrapping_mul(19349663) as u64
            ^ (c as i64 + k).wrapping_mul(83492791) as u64)
            & 15;
        let (dx, dy, dz) = (x - i as f64, y - j as f64, z - k as f64);
        let u = if h < 8 { dx } else { dy };
        let v = if h < 4 {
            dy
        } else if h == 12 || h == 14 {
            dx
        } else {
            dz
        };
        (if h & 1 == 0 { u } else { -u }) + (if h & 2 == 0 { v } else { -v })
    };
    let plane = |k| {
        lerp(
            lerp(g(0, 0, k), g(1, 0, k), fade(x)),
            lerp(g(0, 1, k), g(1, 1, k), fade(x)),
            fade(y),
        )
    };
    lerp(plane(0), plane(1), fade(z))
}
pub fn fbm(s: u64, mut p: V, n: usize) -> f64 {
    let mut a = 1.;
    let mut sum = 0.;
    for i in 0..n {
        sum += a * noise(s ^ i as u64, p);
        a *= 0.52;
        p = p * 2.07;
    }
    sum
}
