//! Sub-grid relief added at the drainage pass has never seen erosion.
//! Integrate a bounded stream-power step on each updated graph. The
//! implicit downstream bed lets a flowing outlet incise its sill.
use super::Planet;
use crate::flood::Flow;

pub(super) fn grade(t: &mut Planet, flow: &Flow, elapsed: f64) {
    let g = &t.mesh;
    let n = g.p.len();
    let mut cut = vec![0.; n];
    let mut sink = vec![0usize; n];
    let mut load = vec![0.; n];
    let mut space = vec![0.; n];
    let mut marine = Vec::new();
    let mut deposit = vec![0.; n];
    let area = |i: usize| g.area[i] as f64;
    let depth = |i: usize| t.z[i] as f64;
    for &i in &flow.order {
        let j = flow.receiver[i];
        if depth(i) <= 0. {
            sink[i] = i;
            space[i] = (-depth(i) - 25.).max(0.) * area(i);
            continue;
        }
        if i == j || t.lake[i] > 0. {
            // Carry sediment across a lake to a common trap. Leave
            // room for the drop in head if its outlet has just incised.
            sink[i] = if t.z[j] > 0. && t.lake[j] > 0. && j != i {
                sink[j]
            } else {
                i
            };
            let k = sink[i];
            let stage = flow.line[k] as f64 - cut[flow.receiver[k]];
            deposit[i] = ((depth(i) + t.lake[i] as f64).min(stage) - depth(i)).max(0.) * area(i);
            space[k] += deposit[i];
            continue;
        }
        sink[i] = sink[j];
        let length = (g.p[i] - g.p[j]).len() * t.phys.radius_km;
        // An effective 1 km/Myr response at Q = 100 m³/s, limited
        // to the most recent 10 Myr of the resolved drainage pattern.
        let rate = elapsed.min(10.) * libm::sqrt(t.q[i] as f64 / 100.) / length;
        let base = (depth(j) + t.lake[j] as f64 - cut[j]).max(0.);
        cut[i] = (depth(i) - base).max(0.) * rate / (1. + rate);
        load[sink[i]] += cut[i] * area(i);
    }
    // Spread deltas onto the adjacent submerged shelf. Each destination
    // shares its available volume equally among overlapping fans.
    let mut fans = vec![0usize; n];
    for (i, &volume) in load.iter().enumerate() {
        if depth(i) <= 0. && volume > 0. {
            marine.push(i);
            for j in g.near(i).chain([i]) {
                if depth(j) <= 0. {
                    fans[j] += 1;
                }
            }
        }
    }
    for &i in &marine {
        let mut left = load[i];
        let mut fan: Vec<_> = g.near(i).chain([i]).filter(|&j| depth(j) <= 0.).collect();
        fan.sort_unstable_by(|&a, &b| t.z[b].total_cmp(&t.z[a]));
        for j in fan {
            let placed = left.min(space[j] / fans[j] as f64);
            deposit[j] += placed;
            left -= placed;
        }
        load[i] = (load[i] - left) / load[i];
    }
    // Limit source erosion to available accommodation. All terms are
    // metres times solid angle, including on the twelve pentagons.
    // Reuse space for the settled fraction, load for the eroded fraction.
    for i in 0..n {
        if depth(i) > 0. {
            // Let trapping decline with remaining accommodation during
            // this finite step. Solving P = load * (1 - P / space)
            // implicitly preserves bed relief even for an overloaded lake.
            // Both fractions move the same volume. Unaccepted sediment
            // stays at its source, just as for a shelf with no space.
            let total = space[i] + load[i];
            if total > 0. {
                (space[i], load[i]) = (load[i] / total, space[i] / total);
            }
        }
    }
    for i in 0..n {
        let k = sink[i];
        if depth(i) > 0. && t.lake[i] > 0. {
            deposit[i] *= space[k];
        }
    }
    for i in 0..n {
        let k = sink[i];
        t.z[i] += (deposit[i] / area(i) - cut[i] * load[k]) as f32;
    }
}

#[test]
fn overloaded_shallow_lake_preserves_relief_and_sediment() {
    let w = planet_core::World::parse(r#"{"schema_version":3,"master_seed":"silt"}"#).unwrap();
    let mut t = Planet::new(&w, true);
    t.z.fill(-20.);
    for j in t.mesh.near(0) {
        for k in t.mesh.near(j) {
            t.z[k] = 100.;
        }
    }
    let bed: Vec<_> = t.mesh.near(0).collect();
    for (offset, &j) in bed.iter().enumerate() {
        t.z[j] = 94. + offset as f32;
    }
    t.z[0] = 1500.;
    t.q[0] = 10000.;
    let flow = crate::flood::priority(&t.z, |i| t.z[i] <= 0., |i| t.mesh.near(i));
    t.lake = flow.line.iter().zip(&t.z).map(|(h, z)| h - z).collect();
    let before = t.z.clone();
    grade(&mut t, &flow, 10.);
    assert!(bed.iter().all(|&i| t.z[i] > before[i] && t.z[i] < 100.));
    assert!(bed.windows(2).all(|p| t.z[p[0]] < t.z[p[1]]));
    let change = |i: usize| (t.z[i] - before[i]) as f64 * t.mesh.area[i] as f64;
    let settled: f64 = bed.into_iter().map(change).sum();
    assert!((settled + change(0)).abs() < 1e-5 * settled);
}

#[test]
fn incision_obeys_storage_and_conserves_solid_volume() {
    use planet_core::World;
    let w = World::parse(r#"{"schema_version":3,"master_seed":"fan"}"#).unwrap();
    let mut t = Planet::new(&w, true);
    for sea in [-20., -1400.] {
        t.z.fill(sea);
        // A central hill sheds material into a ring lake behind
        // a higher rim, which drains into the surrounding ocean.
        for j in t.mesh.near(0) {
            for k in t.mesh.near(j) {
                t.z[k] = 380.;
            }
        }
        for j in t.mesh.near(0) {
            t.z[j] = 15.;
        }
        t.z[0] = 600.;
        let flow = crate::flood::priority(&t.z, |i| t.z[i] <= 0., |i| t.mesh.near(i));
        t.q = vec![1200.; t.z.len()];
        t.lake = flow.line.iter().zip(&t.z).map(|(h, z)| h - z).collect();
        let before = t.z.clone();
        grade(&mut t, &flow, 0.);
        assert_eq!(before, t.z);
        grade(&mut t, &flow, 10.);
        let mut delta = 0.;
        let mut moved = 0.;
        for (i, &z) in before.iter().enumerate() {
            if z < 0. {
                assert!(t.z[i] <= z.max(-25.));
            }
            let change = (t.z[i] as f64 - z as f64) * t.mesh.area[i] as f64;
            delta += change;
            moved += change.abs();
        }
        assert!(delta.abs() < 1e-6 * moved, "{delta} of {moved}");
        assert!(t.z[0] < before[0]);
        assert!(t
            .mesh
            .near(0)
            .any(|i| t.z[i] > before[i] && t.z[i] <= flow.line[i]));
        if sea < -25. {
            assert!(t.z.iter().any(|&v| v > sea && v < 0.));
        }
    }
}
