//! Geographic controls from 5.5. Run with --release -- --ignored --nocapture.
use planet_core::World;
use planet_export::Engine;
use planet_solvers::{Sample, FLOW, WATER};

fn planet() -> Engine {
    let w=World::parse(r#"{"schema_version":2,"master_seed":"55153f910514e59c","overrides":{"planet.ocean_frac":0.4}}"#).unwrap();
    let mut e = Engine::new(w, false);
    for _ in 0..4 {
        e.advance()
    }
    e
}

// Restrict the search to this trunk's valley, so an unrelated connection
// round the rim of the map cannot satisfy the outlet check.
fn chain(e: &Engine, s: &[Sample], w: usize, controls: &[usize]) {
    let frame = e.frame();
    let mut corridor = vec![false; s.len()];
    let mut anchors = vec![];
    for &i in controls {
        let [u, v] = frame.project(e.planet.mesh.p[i]);
        let x = (0.5 + u / frame.width) * w as f64;
        let y = (0.5 - v / frame.height) * w as f64;
        let r = (22_000. * w as f64 / frame.width).ceil() as usize;
        let mut closest = (f64::MAX, 0);
        for b in (y as usize).saturating_sub(r)..=(y as usize + r).min(w - 1) {
            for a in (x as usize).saturating_sub(r)..=(x as usize + r).min(w - 1) {
                let j = b * w + a;
                let d = ((a as f64 + 0.5 - x).powi(2) + (b as f64 + 0.5 - y).powi(2)).sqrt();
                if d <= r as f64 && s[j].v[WATER] > 0.1 {
                    corridor[j] = true;
                    if d < closest.0 && (e.planet.lake[i] > 0. || s[j].v[FLOW] > 10_000.) {
                        closest = (d, j)
                    }
                }
            }
        }
        let (d, j) = closest;
        println!(
            "control {i} distance {d:.2} px at ({},{}) bed {:.2} depth {:.2} Q {:.1}",
            j % w,
            j / w,
            s[j].height(),
            s[j].v[WATER],
            s[j].v[FLOW]
        );
        assert!(d < r as f64);
        let next = e.planet.receiver[i];
        if e.planet.lake[next] > 0. {
            let stage = e.planet.z[next] + e.planet.lake[next];
            // Half-precision intermediate storage and display resampling.
            assert!(
                s[j].height() + s[j].v[WATER] + 0.2 >= stage,
                "inlet below {stage} at {i}"
            );
        }
        anchors.push(j);
    }
    let mut stack = vec![anchors[0]];
    while let Some(i) = stack.pop() {
        let x = i % w;
        let y = i / w;
        for b in y.saturating_sub(1)..=(y + 1).min(w - 1) {
            for a in x.saturating_sub(1)..=(x + 1).min(w - 1) {
                let j = b * w + a;
                if std::mem::take(&mut corridor[j]) {
                    stack.push(j)
                }
            }
        }
    }
    for (&i, j) in controls.iter().zip(anchors) {
        assert!(!corridor[j], "disconnected at {i}")
    }
}

#[test]
#[ignore = "full planetary storage and #38 Continental trunk"]
fn lake_outlet() {
    let mut e = planet();
    let p = &e.planet;
    assert!((p.lake[108935] - 4.643).abs() < 0.01);
    assert!((p.z[27065] + p.lake[27065] - 421.2).abs() < 0.1);
    let mut controls = vec![453442];
    while *controls.last().unwrap() != 112334 {
        let i = *controls.last().unwrap();
        assert_eq!(p.basin[i], 112334);
        assert!(p.q[i] > 14_000. && controls.len() < 30);
        controls.push(p.receiver[i]);
    }
    let x = &mut e.world.extract;
    x.center_lat = 7.8759285;
    x.center_lon = -105.11393;
    x.width_m = 625000.;
    x.height_m = 625000.;
    x.output_resolution_m = 1220.703125;
    let s = e.stripe(2, 512, 512, 0, 512);
    chain(&e, &s, 512, &controls);
    // Re-centre on each storage transition and repeat with the Regional
    // hydraulic solve and the requested 80 km footprint.
    for idx in [3, 10, 15] {
        let c = controls[idx];
        let [lat, lon] = e.planet.mesh.p[c].ll();
        let x = &mut e.world.extract;
        x.center_lat = lat;
        x.center_lon = lon;
        x.width_m = 80_000.;
        x.height_m = 80_000.;
        x.output_resolution_m = 125.;
        let s = e.stripe(3, 640, 640, 0, 640);
        chain(&e, &s, 640, &controls[idx - 1..=idx + 1]);
    }
}

#[test]
#[ignore = "#36 oblique Regional shore with waves on and off"]
fn wave_scarp() {
    let mut e = planet();
    let x = &mut e.world.extract;
    x.center_lat = 32.076168;
    x.center_lon = -38.0895118;
    x.width_m = 5949.;
    x.height_m = 5378.;
    x.output_resolution_m = 10.;
    let with = e.stripe(3, 600, 540, 0, 540);
    e.world.overrides.insert("regional.wave_energy".into(), 0.);
    let without = e.stripe(3, 600, 540, 0, 540);
    let i = 205 * 600 + 406;
    let cut = without[i].height() - with[i].height();
    println!(
        "#36 fixed point bed {:.3}, no waves {:.3}, cut {cut:.3}",
        with[i].height(),
        without[i].height()
    );
    assert!(with[i].height() < 0. && (0.01..5.).contains(&cut));
}

// #34. Compare changes of direction at the same exposed river controls.
// A low average alone cannot tell a confined bend from a mesh artifact.
#[test]
#[ignore = "full planetary river geometry"]
fn valley_turns() {
    let e = planet();
    let p = &e.planet;
    let mut turns = vec![];
    let angle = |a: planet_math::V, b: planet_math::V| {
        a.unit().dot(b.unit()).clamp(-1., 1.).acos().to_degrees()
    };
    for (i, &j) in p.receiver.iter().enumerate() {
        let k = p.receiver[j];
        if i == j || j == k || p.q[i] < 1100. || p.z[i] <= 0. || p.lake[i] > 0. || p.lake[j] > 0. {
            continue;
        }
        let [lat, lon] = p.mesh.p[j].ll();
        if !(31.1..34.4).contains(&lat) || !(-38.5..-36.6).contains(&lon) {
            continue;
        }
        let edge = |v: usize| {
            p.reaches
                .as_chunks::<10>()
                .0
                .iter()
                .filter(|s| s[0].2 == p.q[v])
                .min_by(|a, b| {
                    (a[0].0 - p.mesh.p[v])
                        .len()
                        .total_cmp(&(b[0].0 - p.mesh.p[v]).len())
                })
                .unwrap()
        };
        let a = edge(i);
        let b = edge(j);
        assert!(a[9].1 == b[0].0);
        let original = angle(p.mesh.p[j] - p.mesh.p[i], p.mesh.p[k] - p.mesh.p[j]);
        let refined = angle(a[9].1 - a[0].0, b[9].1 - b[0].0);
        println!("#34 {j} {lat:.3} {lon:.3} receiver {original:.2} deg, refined {refined:.2} deg");
        turns.push((original, refined));
    }
    assert_eq!(turns.len(), 10);
    assert!(turns.iter().all(|(a, b)| a.is_finite() && b.is_finite()));
    let corners: Vec<_> = turns.iter().filter(|(a, _)| *a > 50.).collect();
    assert_eq!(corners.len(), 2);
    assert!(corners.iter().all(|(_, b)| *b < 45.));
}
