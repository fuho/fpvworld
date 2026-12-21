//! A flowing Atlas reach on the rotated 7.3 grid, independent of legacy report coordinates.
use planet_core::World;
use planet_export::Engine;
use planet_solvers::{FLOW, WATER};
#[test]
fn connected_local_river_at_two_spacings() {
    let mut world = World::parse(include_str!("../../../examples/river.json")).unwrap();
    world.extract.width_m = 256.;
    world.extract.height_m = 256.;
    let mut engine = Engine::new(world, false);
    for _ in 0..4 {
        engine.advance();
    }
    // Locate a real medium-discharge terrestrial reach whose channel fits
    // inside a 256 m × 256 m local extract with exposed banks on both sides.
    let mut candidates: Vec<_> = engine
        .planet
        .reaches
        .iter()
        .copied()
        .filter(|(a, b, q, stage)| {
            (350. ..=1800.).contains(q) && *stage == 0. && {
                let p = (*a + *b).unit();
                let (tri, w) = engine.planet.mesh.locate(p);
                let z = (0..3)
                    .map(|k| engine.planet.z[tri[k]] as f64 * w[k])
                    .sum::<f64>();
                z > 100.
            }
        })
        .collect();
    candidates.sort_by(|x, y| (x.2 - 700.).abs().total_cmp(&(y.2 - 700.).abs()));
    assert!(
        !candidates.is_empty(),
        "expected at least one flowing terrestrial reach"
    );
    // Probe candidate reaches at 2048 m until we snap onto a wet channel pixel (not a bank).
    let mut snapped = None;
    for (a, b, _, _) in candidates.into_iter().take(12) {
        let mid = (a + b).unit();
        let [lat, lon] = mid.ll();
        engine.world.extract.center_lat = lat;
        engine.world.extract.center_lon = lon;
        engine.world.extract.width_m = 2048.;
        engine.world.extract.height_m = 2048.;
        let probe = engine.stripe(5, 64, 64, 0, 64);
        let mut best = None;
        for y in 0..64 {
            for x in 0..64 {
                let v = probe[y * 64 + x].v;
                if v[WATER] > 0.1 && v[FLOW] > 100. {
                    let d2 = (x as isize - 32).pow(2) + (y as isize - 32).pow(2);
                    if best.is_none_or(|(bd, _, _)| d2 < bd) {
                        best = Some((d2, x, y));
                    }
                }
            }
        }
        if let Some((_, x, y)) = best {
            let p = engine.frame().pixel(x as f64, y as f64, 64, 64);
            snapped = Some(p.ll());
            break;
        }
    }
    let [lat, lon] = snapped.expect("expected a wet channel pixel in top 12 terrestrial reaches");
    engine.world.extract.center_lat = lat;
    engine.world.extract.center_lon = lon;
    engine.world.extract.width_m = 256.;
    engine.world.extract.height_m = 256.;
    for n in [64, 256] {
        let samples = engine.stripe(5, n, n, 0, n);
        let center = n * n / 2 + n / 2;
        let wet = |i: usize| samples[i].v[WATER] > 0.1 && samples[i].v[FLOW] > 100.;
        let mut stack = vec![center];
        let mut seen = vec![false; n * n];
        let mut edges = [false; 4];
        let mut connected = 0;
        while let Some(i) = stack.pop() {
            if seen[i] || !wet(i) {
                continue;
            }
            seen[i] = true;
            connected += 1;
            for (edge, next) in [
                (i % n == 0, i.wrapping_sub(1)),
                (i % n == n - 1, i + 1),
                (i < n, i.wrapping_sub(n)),
                (i >= n * n - n, i + n),
            ]
            .into_iter()
            .enumerate()
            {
                if next.0 {
                    edges[edge] = true;
                } else {
                    stack.push(next.1);
                }
            }
        }
        let count = (0..n * n).filter(|&i| wet(i)).count();
        println!(
            "{n} samples/side: connected {connected}/{count}, edges {edges:?}, center {:?}",
            samples[center].v
        );
        assert!(wet(center) && edges.into_iter().filter(|hit| *hit).count() >= 2);
        assert!(count < n * n && connected * 100 >= count * 99);
    }
}

#[test]
fn river_geometry_respects_receiving_lakes() {
    // The dry #38 regression still has inlets but no exposed spills at
    // 250 m³/s. Exercise the full set of transitions on survey world 1.
    let dry = World::parse(r#"{"schema_version":2,"master_seed":"55153f910514e59c","overrides":{"planet.ocean_frac":0.4}}"#).unwrap();
    check_rivers(dry);
    let wet = World::parse(
        r#"{"schema_version":3,"master_seed":"c70c5b1604a56c1c","overrides":{"planet.age_gyr":1}}"#,
    )
    .unwrap();
    assert!(check_rivers(wet) > 0);
}

fn check_rivers(world: World) -> usize {
    use planet_math::V;
    use std::collections::BTreeMap;
    let mut engine = Engine::new(world, false);
    for _ in 0..4 {
        engine.advance();
    }
    let p = &engine.planet;
    let vertex = |v: V| [v.0.to_bits(), v.1.to_bits(), v.2.to_bits()];
    let inland = |i: usize| p.z[i] > 0. && p.lake[i] > 0.;
    let head = |i: usize| p.z[i] + p.lake[i];
    let storage: BTreeMap<_, _> = p
        .mesh
        .p
        .iter()
        .enumerate()
        .filter(|(i, _)| inland(*i))
        .map(|(i, &point)| (vertex(point), i))
        .collect();
    let (mut inlets, mut spills, mut internal) = (0, 0, 0);
    let mut starts = BTreeMap::new();
    let (arcs, remainder) = p.reaches.as_chunks::<10>();
    assert!(remainder.is_empty());
    for arc in arcs {
        for pair in arc.windows(2) {
            assert_eq!(pair[0].1, pair[1].0);
            assert_eq!(pair[0].2, pair[1].2);
            assert_eq!(pair[0].3, pair[1].3);
        }
        let a = vertex(arc[0].0);
        let b = vertex(arc[9].1);
        assert!(starts.insert(a, b).is_none());
        if let Some(&j) = storage.get(&b) {
            assert_eq!(arc[0].3, head(j));
            inlets += 1;
        }
        if let Some(&i) = storage.get(&a) {
            let j = p.receiver[i];
            assert!(!p.salt[i] && i != j);
            assert!(!inland(j) || head(i) - head(j) >= 0.002);
            spills += 1;
        }
    }
    for (&key, &i) in &storage {
        let j = p.receiver[i];
        if i != j && inland(j) && (head(i) - head(j)).abs() < 0.001 {
            assert!(!starts.contains_key(&key));
            internal += 1;
        }
    }
    // Compare the same consecutive links on the routed mesh and on
    // the fitted, shared reach controls. Exclude submerged endpoints.
    let site = |point: V| {
        let (tri, w) = p.mesh.locate(point);
        tri[(0..3).max_by(|&a, &b| w[a].total_cmp(&w[b])).unwrap()]
    };
    let mut angles = Vec::new();
    for arc in arcs {
        let (a, b) = (arc[0].0, arc[9].1);
        let Some(&next) = starts.get(&vertex(b)) else {
            continue;
        };
        if arc[0].2 < 1100. {
            continue;
        }
        let c = V(
            f64::from_bits(next[0]),
            f64::from_bits(next[1]),
            f64::from_bits(next[2]),
        );
        let [i, j, k] = [a, b, c].map(site);
        if p.receiver[i] != j
            || p.receiver[j] != k
            || [i, j, k].iter().any(|&v| p.z[v] <= 0. || inland(v))
        {
            continue;
        }
        let turn = |x: V, y: V, z: V| {
            (y - x)
                .unit()
                .dot((z - y).unit())
                .clamp(-1., 1.)
                .acos()
                .to_degrees()
        };
        let raw = turn(p.mesh.p[i], p.mesh.p[j], p.mesh.p[k]);
        if raw > 50. {
            angles.push((raw, turn(a, b, c)));
        }
    }
    assert!(angles.len() > 20);
    let sum = angles
        .iter()
        .fold((0., 0.), |(x, y), (a, b)| (x + a, y + b));
    println!(
        "Exposed bends {} mean {:.2}° -> {:.2}°",
        angles.len(),
        sum.0 / angles.len() as f64,
        sum.1 / angles.len() as f64
    );
    assert!(sum.1 < sum.0 * 0.85);
    println!("Lake transitions: {inlets} inlets, {spills} spills, {internal} submerged links");
    assert!(inlets > 0 && internal > 0);
    spills
}

#[test]
fn parent_previews_preserve_terrain() {
    use std::sync::atomic::{AtomicUsize, Ordering};
    static FRAMES: AtomicUsize = AtomicUsize::new(0);
    let mut world = World::parse(include_str!("../../../examples/river.json")).unwrap();
    world.overrides.insert("planet.age_gyr".into(), 0.25);
    let mut engine = Engine::new(world, true);
    for _ in 0..4 {
        engine.advance();
    }
    let expected = engine.view(3, 32, 32);
    engine.cache = Default::default();
    engine.cache.parent_observer = Some(|_, _, _| {
        FRAMES.fetch_add(1, Ordering::Relaxed);
    });
    let observed = engine.view(3, 32, 32);
    assert!(FRAMES.load(Ordering::Relaxed) > 0);
    assert_eq!(expected, observed);
}
