//! Stage -1, origins.accretion.v1. Dimensionless cooling drives the
//! surviving crust. Each frame carries cumulative basin relief in metres.
use libm::{exp, sqrt};
use planet_core::World;
use planet_math::*;
pub const STEPS: usize = 12;
pub struct Formation {
    pub melt: Vec<f32>,
    pub relief: Vec<i16>,
    pub weakness: Vec<f32>,
}
pub fn accrete(w: &World, points: &[V]) -> Formation {
    let seed = seed(&w.master_seed, "origins.accretion.v1", &[]);
    let impact = w.get("origins.impactor") * w.get("origins.energy");
    let flux = w.get("origins.bombardment");
    let mut relief = vec![0i16; points.len() * STEPS];
    let mut weakness = vec![0f32; points.len()];
    let mut melt = Vec::new();
    for k in 0..STEPS {
        let t = k as f64 / (STEPS - 1) as f64;
        let hot = exp(-t * 6. / (0.8 + 0.2 * w.get("origins.al26")));
        melt.push(
            (hot * (1. - t)
                + if k >= 2 {
                    impact * exp(-9. * (t - 0.18))
                } else {
                    0.
                })
            .min(1.) as f32,
        );
        let start = k * points.len();
        if k > 0 {
            relief.copy_within(start - points.len()..start, start)
        }
        let events = if k == 2 {
            usize::from(impact > 0.)
        } else if k > 2 {
            (flux * 3.) as usize
        } else {
            0
        };
        for j in 0..events {
            let id = k * 128 + j;
            let center = points[(rand(seed, id) * points.len() as f64) as usize];
            let radius = if k == 2 {
                0.22 * sqrt(impact * 10.)
            } else {
                0.035 + 0.09 * rand(seed ^ 1, id)
            };
            for (i, p) in points.iter().enumerate() {
                let d2 = 2. * (1. - center.dot(*p)).max(0.);
                if d2 > radius * radius * 4. {
                    continue;
                }
                let r = sqrt(d2) / radius;
                let ring = |x: f64| exp(-95. * (r - x) * (r - x));
                let dz = radius
                    * 9200.
                    * (-exp(-2.8 * r * r) + 0.4 * ring(1.) + 0.18 * ring(1.48) + 0.16 * ring(0.5));
                relief[start + i] =
                    relief[start + i].saturating_add((dz * (1. - melt[k] as f64)) as i16);
                weakness[i] = (weakness[i] + (ring(1.) + 0.4 * ring(1.48)) as f32).min(1.);
            }
        }
    }
    Formation {
        melt,
        relief,
        weakness,
    }
}
#[test]
fn cooling_and_bombardment() {
    let w = World::parse(r#"{"schema_version":3,"master_seed":"basins"}"#).unwrap();
    let g = planet_topology::ico::Globe::new(4);
    let f = accrete(&w, &g.p);
    assert_eq!(f.relief, accrete(&w, &g.p).relief);
    assert!(f.melt[0] > 0.99 && f.melt[STEPS - 1] < 0.01);
    assert!(f.relief.iter().any(|&v| v < -500) && f.weakness.iter().any(|&v| v > 0.5));
}
