//! Stage -1, origins.accretion.v2. Continuous decaying bombardment catalogue
//! spanning 0 → age_myr with exact prefix invariance for young worlds.
use libm::{exp, pow, sqrt};
use planet_core::World;
use planet_math::*;
pub const STEPS: usize = 12;

/// A scheduled impactor in the continuous bombardment chronology.
/// `time_myr` is the exact physical time since disk clearing (`0.0..=age_myr`).
/// `at` mirrors `time_myr` for compatibility with existing observers.
#[derive(Debug, Clone, PartialEq, serde::Serialize)]
pub struct Strike {
    pub at: f64,
    pub time_myr: f64,
    pub point: usize,
    pub radius: f64,
    pub energy: f64,
    pub water_share: f64,
    pub end: usize,
}

pub struct Formation {
    pub strikes: Vec<Strike>,
    pub changes: Vec<i32>,
    pub melt: Vec<f32>,
    pub relief: Vec<i16>,
    pub weakness: Vec<f32>,
}

/// Applies a single cratering impact directly to the live relief (metres) and
/// lithospheric weakness (`0.0..=1.0`) fields. Relief excavation is damped on a
/// molten magma ocean so early impacts relax quickly while late impacts carve
/// crisp multi-ring basins.
pub(crate) fn apply_impact(
    points: &[V],
    strike: &Strike,
    melt_frac: f64,
    relief: &mut [f64],
    weakness: &mut [f64],
) {
    let center = points[strike.point];
    let radius = strike.radius;
    let max_d2 = radius * radius * 4.0;
    let retain = 1.0 - 0.72 * melt_frac.clamp(0.0, 1.0);
    for (i, p) in points.iter().enumerate() {
        let d2 = 2.0 * (1.0 - center.dot(*p)).max(0.0);
        if d2 > max_d2 {
            continue;
        }
        let r = sqrt(d2) / radius;
        let ring = |x: f64| exp(-95.0 * (r - x) * (r - x));
        let dz = radius
            * 9200.0
            * (-exp(-2.8 * r * r) + 0.4 * ring(1.0) + 0.18 * ring(1.48) + 0.16 * ring(0.5));
        relief[i] = (relief[i] + dz * retain).clamp(-18000.0, 18000.0);
        weakness[i] =
            (weakness[i] + (ring(1.0) + 0.4 * ring(1.48)) * (0.4 + 0.6 * retain)).min(1.0);
    }
}

pub fn accrete(w: &World, points: &[V]) -> Formation {
    let base_seed = seed(&w.master_seed, "origins.accretion.v1", &[]);
    let clock_seed = base_seed ^ 0x7d37_f395_cade_a149;
    let impact = w.get("origins.impactor") * w.get("origins.energy");
    let flux = w.get("origins.bombardment");
    let total_myr = w.clock().age;

    if (impact <= 0.0 && flux <= 0.0) || points.is_empty() {
        return Formation {
            strikes: Vec::new(),
            changes: Vec::new(),
            melt: Vec::new(),
            relief: Vec::new(),
            weakness: Vec::new(),
        };
    }

    let n = points.len();
    let mut canonical: Vec<Strike> = Vec::new();

    // Optional early giant/proto-lunar impact shortly after disk clearing.
    if impact > 0.0 {
        let t_giant = 2.0 + 10.0 * rand(clock_seed, 0x10_000);
        let point = (rand(base_seed, 0x10_001) * n as f64) as usize;
        let radius = (0.18 * sqrt(impact * 10.0)).clamp(0.08, 0.30);
        let energy = pow(radius / 0.18, 2.5).clamp(0.15, 2.5);
        canonical.push(Strike {
            at: t_giant,
            time_myr: t_giant,
            point: point.min(n - 1),
            radius,
            energy,
            water_share: 0.0,
            end: 0,
        });
    }

    // Continuous decaying bombardment across 0 → 1400 Myr:
    //  1) Early accretion sweep (tau_1 = 35 Myr)
    //  2) Slow residual clearing tail (tau_2 = 220 Myr)
    //  3) Modest resonant late-heavy wave (~380–620 Myr)
    let early_amp = 0.45 * (impact * 10.0).min(3.0) + 0.35 * flux;
    let mut bin_idx = 0usize;
    let mut t = 0.0;
    while t < 1400.0 {
        let dt_bin = if t < 120.0 { 1.0 } else { 4.0 };
        let t_mid = t + 0.5 * dt_bin;
        let lhb_arg = (t_mid - 490.0) / 110.0;
        let rate = early_amp * exp(-t_mid / 35.0)
            + flux * (0.042 * exp(-t_mid / 220.0) + 0.025 * exp(-lhb_arg * lhb_arg));
        let p_hit = 1.0 - exp(-rate * dt_bin);
        if rand(clock_seed, bin_idx) < p_hit {
            let jitter = rand(clock_seed ^ 0x99a5_1f33, bin_idx);
            let time_myr = t + jitter * dt_bin;
            let point = ((rand(base_seed, bin_idx + 17) * n as f64) as usize).min(n - 1);
            // Slightly larger basin-forming bodies early on, smaller tail later.
            let size_u = rand(base_seed ^ 1, bin_idx + 31);
            let radius = if time_myr < 100.0 {
                0.055 + 0.145 * pow(size_u, 1.35)
            } else {
                0.040 + 0.105 * pow(size_u, 1.45)
            };
            let energy = pow(radius / 0.18, 2.5).clamp(0.03, 2.5);
            canonical.push(Strike {
                at: time_myr,
                time_myr,
                point,
                radius,
                energy,
                water_share: 0.0,
                end: 0,
            });
        }
        t += dt_bin;
        bin_idx += 1;
    }

    canonical.sort_by(|a, b| {
        a.time_myr
            .total_cmp(&b.time_myr)
            .then(a.point.cmp(&b.point))
    });
    // Guarantee strictly increasing timestamps for deterministic replay lookups.
    for i in 1..canonical.len() {
        if canonical[i].time_myr <= canonical[i - 1].time_myr {
            canonical[i].time_myr = canonical[i - 1].time_myr + 1e-4;
        }
        canonical[i].at = canonical[i].time_myr;
    }

    // Normalize water_share against the full canonical sequence so young worlds
    // deliver the exact same absolute water per early impact as mature worlds.
    let total_weight: f64 = canonical
        .iter()
        .map(|s| s.radius * s.radius * s.radius)
        .sum::<f64>()
        .max(1e-18);
    for s in &mut canonical {
        s.water_share = (s.radius * s.radius * s.radius) / total_weight;
    }

    // Exact prefix invariance: keep only strikes that have occurred by total_myr.
    canonical.retain(|s| s.time_myr <= total_myr);

    Formation {
        strikes: canonical,
        changes: Vec::new(),
        melt: Vec::new(),
        relief: Vec::new(),
        weakness: Vec::new(),
    }
}

#[test]
fn continuous_bombardment_is_deterministic_and_extends_past_100_myr() {
    let mut w = World::parse(r#"{"schema_version":3,"master_seed":"atlas"}"#).unwrap();
    let g = planet_topology::ico::Globe::new(4);
    let first = accrete(&w, &g.p);
    let again = accrete(&w, &g.p);
    assert_eq!(first.strikes, again.strikes);
    assert!(first.strikes.len() >= 20, "len={}", first.strikes.len());
    assert!(first
        .strikes
        .windows(2)
        .all(|s| s[0].time_myr < s[1].time_myr && s[0].at == s[0].time_myr));
    let late = first.strikes.iter().filter(|s| s.time_myr > 100.0).count();
    assert!(
        late >= 6,
        "expected >= 6 late strikes after 100 Myr, got {late}"
    );
    let water_sum: f64 = first.strikes.iter().map(|s| s.water_share).sum();
    assert!((water_sum - 1.0).abs() < 1e-9, "water_sum={water_sum}");

    // Seed sensitivity.
    w.master_seed = "second".into();
    let other = accrete(&w, &g.p);
    assert_ne!(first.strikes[0].time_myr, other.strikes[0].time_myr);
    assert_ne!(first.strikes[0].point, other.strikes[0].point);

    // Zero bombardment & impactor yields zero strikes.
    w.overrides.insert("origins.impactor".into(), 0.);
    w.overrides.insert("origins.bombardment".into(), 0.);
    let quiet = accrete(&w, &g.p);
    assert!(quiet.strikes.is_empty() && quiet.changes.is_empty());
}

#[test]
fn apply_impact_damps_relief_on_magma_ocean() {
    let g = planet_topology::ico::Globe::new(5);
    let strike = Strike {
        at: 10.0,
        time_myr: 10.0,
        point: 0,
        radius: 0.16,
        energy: 0.8,
        water_share: 1.0,
        end: 0,
    };
    let (mut r_hot, mut w_hot) = (vec![0.0; g.p.len()], vec![0.0; g.p.len()]);
    let (mut r_cold, mut w_cold) = (vec![0.0; g.p.len()], vec![0.0; g.p.len()]);
    apply_impact(&g.p, &strike, 1.0, &mut r_hot, &mut w_hot);
    apply_impact(&g.p, &strike, 0.0, &mut r_cold, &mut w_cold);
    assert!(r_cold[0] < r_hot[0] * 2.0 && r_cold[0] < -500.0);
    assert!(w_cold.iter().any(|&v| v > 0.5));
}

#[test]
fn young_world_replays_exact_strike_prefix() {
    let mut w = World::parse(r#"{"schema_version":3,"master_seed":"atlas"}"#).unwrap();
    let g = planet_topology::ico::Globe::new(4);
    let all = accrete(&w, &g.p);
    for age in [0., 0.02, 0.10, 0.50] {
        w.overrides.insert("planet.age_gyr".into(), age);
        let part = accrete(&w, &g.p);
        let prefix: Vec<_> = all
            .strikes
            .iter()
            .filter(|v| v.time_myr <= age * 1000.0)
            .cloned()
            .collect();
        assert_eq!(part.strikes, prefix);
    }
}
