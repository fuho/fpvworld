//! Sphere-fixed impact field. Each radial cube contains at most one
//! projectile. Its entire support (including ejecta) fits in that cube.
use libm::{exp, round};
use planet_math::{mix, rand, V};
pub struct Impacts {
    size: f64,
    seed: u64,
    rate: f64,
    minimum: f64,
}
impl Impacts {
    pub fn new(seed: u64, dx: f64, pressure: f64, wet: f64, flux: f64) -> Self {
        Self {
            seed,
            size: dx * 96.,
            rate: flux * 0.78 * exp(-2.2 * pressure - 9. * wet),
            minimum: pressure * 2200.,
        }
    }
    pub fn relief(&self, p: V) -> f32 {
        if self.size * 0.3 < self.minimum || self.rate < 0.001 {
            return 0.;
        }
        let u = p * (1. / self.size);
        let c = V(round(u.0), round(u.1), round(u.2));
        let hash = |x: f64| mix(x as i64 as u64);
        let s = self.seed ^ hash(c.0) ^ hash(c.1).rotate_left(21) ^ hash(c.2).rotate_left(42);
        if rand(s, 0) > self.rate {
            return 0.;
        }
        let r = 0.075 + 0.075 * rand(s, 1);
        if r * 2. * self.size < self.minimum {
            return 0.;
        }
        let center = c.unit() * u.len();
        if (center - c).len() > 0.19 {
            return 0.;
        }
        let x = (u - center).len() / r;
        if x > 2. {
            return 0.;
        }
        (profile(x, self.size * r > 1500.) * self.size * r * (1. - 0.65 * rand(s, 2))) as f32
    }
}
fn profile(x: f64, complex: bool) -> f64 {
    let peak = if complex {
        0.19 * exp(-x * x * 42.)
    } else {
        0.
    };
    let rim = 0.081 * exp(-110. * (x - 1.) * (x - 1.));
    let ejecta = 0.026 * (2. - x).clamp(0., 1.).powi(2);
    peak + rim + ejecta - 0.31 * (1. - x * x).max(0.)
}
#[test]
fn shielding_and_rims() {
    assert!(profile(0., true) > profile(0.4, true));
    assert!(profile(1., false) > profile(1.3, false) && profile(1.3, false) > 0.);
    let dry = Impacts::new(8, 20., 0.01, 0., 1.);
    let quiet = Impacts::new(8, 20., 0.01, 0., 0.);
    let wet = Impacts::new(8, 20., 1., 0.71, 1.);
    let mut range = [0f32; 2];
    for i in 0..50000 {
        let p = V::geo(14. + i as f64 * 0.00029, i as f64 * 0.0006) * 6371000.;
        assert_eq!(quiet.relief(p), 0.);
        let z = dry.relief(p);
        range = [range[0].min(z), range[1].max(z)];
        assert_eq!(wet.relief(p), 0.);
    }
    assert!(range[0] < -5. && range[1] > 2.);
}
