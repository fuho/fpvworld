//! Stage -1, origins.accretion.v1. Dimensionless cooling drives the
//! surviving crust. Each frame carries cumulative basin relief in metres.
use libm::{exp, sqrt};
use planet_core::World;
use planet_math::*;
pub const STEPS: usize = 12;
// Exact per-impact chronology within each cooling interval. Times are
// measured in intervals (0..STEPS-1). The sparse changes are pairs of
// vertex index and signed metres, up to the exclusive offset 'end'.
#[derive(Debug, Clone, PartialEq, serde::Serialize)]
pub struct Strike {
    pub at: f64,
    pub point: usize,
    pub radius: f64,
    pub end: usize,
}

pub struct Formation {
    pub strikes: Vec<Strike>,
    pub changes: Vec<i32>,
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
    let mut strikes = Vec::new();
    let mut changes = Vec::new();
    let clock = seed ^ 0x7d37_f395_cade_a149;
    // Build the catalogue on a fixed 100 Myr clock. A short recipe
    // sees a prefix, never a compressed copy of the mature catalogue.
    let elapsed = w.clock().origin / 100.;
    let end = (STEPS - 1) as f64;
    let giant_at = (1.1 + 0.8 * rand(clock, 256)) / end;
    let molten = |t: f64| {
        let hot = exp(-t * 6. / (0.8 + 0.2 * w.get("origins.al26")));
        (hot * (1. - t)
            + if t >= giant_at {
                impact * exp(-9. * (t - giant_at))
            } else {
                0.
            })
        .min(1.)
    };
    for frame in 0..STEPS {
        melt.push(molten(frame as f64 * elapsed / end) as f32);
    }
    let mut previous = 0;
    for k in 2..STEPS {
        // Round the cumulative count so fractional bombardment changes
        // individual intervals instead of adding nine impacts at a time.
        let count = |n: usize| libm::round(flux * 3. * n as f64) as usize;
        let events = if k == 2 {
            usize::from(impact > 0.)
        } else {
            count(k - 2) - count(k - 3)
        };
        for j in 0..events {
            let id = k * 128 + j;
            let date =
                ((k - 1) as f64 + (j as f64 + 0.1 + 0.8 * rand(clock, id)) / events as f64) / end;
            if date > elapsed {
                break;
            }
            // Browser strike times are expressed in cooling sample indices.
            let at = (date * end / elapsed).min(end);
            let frame = libm::ceil(at) as usize;
            while previous < frame {
                let start = previous * points.len();
                relief.copy_within(start..start + points.len(), start + points.len());
                previous += 1;
            }
            let start = frame * points.len();
            let solid = 1. - molten(date);
            let point = (rand(seed, id) * points.len() as f64) as usize;
            let center = points[point];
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
                let before = relief[start + i];
                let after = before.saturating_add((dz * solid) as i16);
                relief[start + i] = after;
                if after != before {
                    changes.extend([i as i32, i32::from(after) - i32::from(before)]);
                }
                weakness[i] = (weakness[i] + (ring(1.) + 0.4 * ring(1.48)) as f32).min(1.);
            }
            strikes.push(Strike {
                at,
                point,
                radius,
                end: changes.len(),
            });
        }
    }
    for frame in previous + 1..STEPS {
        let start = frame * points.len();
        relief.copy_within(start - points.len()..start, start);
    }
    Formation {
        strikes,
        changes,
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

#[test]
fn seeded_impacts_reconstruct_every_cooling_interval() {
    let mut w = World::parse(r#"{"schema_version":3,"master_seed":"atlas"}"#).unwrap();
    let g = planet_topology::ico::Globe::new(4);
    let first = accrete(&w, &g.p);
    let again = accrete(&w, &g.p);
    assert_eq!(first.strikes, again.strikes);
    assert_eq!(first.changes, again.changes);
    assert!(first.strikes.windows(2).all(|s| s[0].at < s[1].at));
    let mut surface = vec![0i32; g.p.len()];
    let mut start = 0;
    for (k, frame) in first.relief.chunks_exact(g.p.len()).enumerate() {
        for hit in first.strikes.iter().filter(|s| s.at.ceil() as usize == k) {
            for pair in first.changes[start..hit.end].as_chunks::<2>().0 {
                surface[pair[0] as usize] += pair[1];
            }
            start = hit.end;
        }
        assert!(surface.iter().zip(frame).all(|(&a, &b)| a == i32::from(b)));
    }
    assert_eq!(start, first.changes.len());
    w.master_seed = "second".into();
    let other = accrete(&w, &g.p);
    assert_ne!(first.strikes[0].at, other.strikes[0].at);
    assert_ne!(first.strikes[0].point, other.strikes[0].point);
    assert_ne!(first.strikes[1].radius, other.strikes[1].radius);
    assert_ne!(first.weakness, other.weakness);
    w.overrides.insert("origins.impactor".into(), 0.);
    w.overrides.insert("origins.bombardment".into(), 0.);
    let quiet = accrete(&w, &g.p);
    assert!(quiet.strikes.is_empty() && quiet.changes.is_empty());
    assert!(quiet.relief.iter().all(|&h| h == 0));
}

#[test]
fn young_world_replays_only_elapsed_impacts() {
    let mut w = World::parse(r#"{"schema_version":3,"master_seed":"atlas"}"#).unwrap();
    let g = planet_topology::ico::Globe::new(4);
    let all = accrete(&w, &g.p);
    assert_eq!(all.strikes.len(), 28);
    for age in [0., 0.02, 0.055, 0.10] {
        w.overrides.insert("planet.age_gyr".into(), age);
        let part = accrete(&w, &g.p);
        let prefix: Vec<_> = all
            .strikes
            .iter()
            .filter(|v| v.at <= age * 10. * (STEPS - 1) as f64)
            .collect();
        assert_eq!(part.strikes.len(), prefix.len());
        for (hit, expected) in part.strikes.iter().zip(prefix) {
            assert_eq!(hit.point, expected.point);
            assert!((hit.at * age * 10. - expected.at).abs() < 1e-10);
        }
        assert_eq!(part.changes, all.changes[..part.changes.len()]);
        if age == 0. {
            assert!(part.melt.iter().all(|&x| x == 1.));
        }
    }
}
