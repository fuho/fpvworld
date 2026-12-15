use super::*;
use drainage::{flood, incision};

fn recipe() -> Recipe {
    serde_json::from_str(r#"{"seed":42,"frame":"valley","scale":1,"uplift":1,"ridge":1,"age":8,"rain":1,"wind":0.3,"direction":45,"resistance":1,"forest":1,"growth":0.8,"sites":[],"strokes":[]}"#).unwrap()
}
fn world() -> Genesis {
    let mut g = Genesis::build(recipe());
    g.advance(g.r.age);
    g.finish();
    g
}
#[test]
fn spillway_is_level_and_reaches_boundary() {
    let mut h = vec![15.; LEN];
    let mid = LEN / 2;
    for v in &mut h[mid..mid + 15] {
        *v = 3.;
    }
    for v in &mut h[mid + 15..=mid + 128] {
        *v = 8.;
    }
    let d = flood(&h, 1.);
    assert_eq!(d.head[mid], 8.);
    let mut i = mid;
    for _ in 0..LEN {
        if d.next[i] == i {
            break;
        }
        i = d.next[i];
    }
    assert_eq!(i, mid + 128);
    assert!(d.q[i] >= 16.);
}
#[test]
fn receiver_is_downhill_or_drains_a_flat_and_all_rain_exits() {
    let g = world();
    let d = flood(&g.ground, 1.);
    let mut seen = vec![false; LEN];
    let mut sum = 0.;
    for &i in &d.order {
        let j = d.next[i];
        if i == j {
            sum += d.q[i];
            assert!(i % N == 0 || i % N == N - 1 || i / N == 0 || i / N == N - 1);
        } else {
            assert!(seen[j]);
            assert!(d.head[j] <= d.head[i]);
            if d.head[i] == g.ground[i] && d.head[i] > 0. {
                assert!(d.head[j] < d.head[i] || adjacent(i).all(|(k, _)| d.head[k] >= d.head[i]));
            }
        }
        seen[i] = true;
    }
    assert_eq!(sum, LEN as f32);
}
#[test]
fn hardness_limits_bed_incision() {
    assert!(incision(0.5, 0.94, 1.) < incision(0.5, 0.18, 1.) * 0.2);
    let mut soft = Genesis::build(recipe());
    let mut hard = Genesis::build(recipe());
    for g in [&mut soft, &mut hard] {
        g.sed.fill(0.);
        g.refresh();
    }
    soft.rock.fill(0.);
    hard.rock.fill(1.);
    soft.advance(1);
    hard.advance(1);
    assert!(
        hard.bed
            .iter()
            .zip(soft.bed)
            .map(|(a, b)| a - b)
            .sum::<f32>()
            > 100.
    );
}
#[test]
fn reproducible_even_with_batched_iterations() {
    let a = world();
    let mut b = Genesis::build(recipe());
    b.advance(3);
    b.advance(5);
    b.finish();
    assert_eq!(a.bed, b.bed);
    assert_eq!(a.water, b.water);
    assert!(a.sed.iter().all(|&h| h >= 0.));
    let first = a.plan(&a.r);
    let other = b.plan(&b.r);
    assert_eq!(first.trees, other.trees);
    assert_eq!(first.cover, other.cover);
    assert_eq!(first.plan, other.plan);
    assert_eq!(first.graded, other.graded);
    let mut r = a.r.clone();
    r.growth = 0.;
    let paused = a.plan(&r);
    assert_ne!(paused.plan, first.plan);
    assert_eq!(a.ground, b.ground);
}
#[test]
fn ocean_is_connected_and_island_has_forest() {
    let mut r = recipe();
    r.frame = "island".into();
    let mut g = Genesis::build(r);
    g.finish();
    assert_eq!(g.water[0], 0.);
    assert!(g.plan(&g.r).trees.len() > 600);
}
#[test]
fn benchmark_default_genesis() {
    let start = std::time::Instant::now();
    let g = world();
    let elapsed = start.elapsed();
    let bake = g.plan(&g.r);
    let plan: serde_json::Value = serde_json::from_str(&bake.plan).unwrap();
    let count = |key: &str| plan[key].as_array().unwrap().len();
    let bridges: usize = plan["roads"]
        .as_array()
        .unwrap()
        .iter()
        .map(|road| road["bridges"].as_array().unwrap().len())
        .sum();
    println!(
        "genesis {:?}, plan {:?}, {} sites, {} houses, {} roads, {} bridges, {} trees",
        elapsed,
        start.elapsed() - elapsed,
        count("sites"),
        count("houses"),
        count("roads"),
        bridges,
        bake.trees.len() / 6
    );
    assert!(count("houses") > 12 && count("roads") >= 4 && bridges > 0);
    for i in 0..LEN {
        if g.water[i] > g.ground[i] {
            assert_eq!(bake.graded[i], g.ground[i]);
        }
    }
}

#[test]
fn raster_contact_follows_rendered_diagonal() {
    let mut t = crate::world::Terrain::flat();
    t.heights[4] = 8.;
    t.surface_h = vec![2.; 9];
    assert_eq!(t.height_at(-0.5, -0.5), 4.);
    assert_eq!(t.height_at(-0.75, -0.5), 2.);
    assert_eq!(t.splash_level_at(-0.5, -0.5), 2.);
}

#[test]
fn no_build_growth_and_bridge_anchors() {
    let g = world();
    let mut r = recipe();
    let first = g.plan(&r);
    let plan: serde_json::Value = serde_json::from_str(&first.plan).unwrap();
    let point = |v: &serde_json::Value| serde_json::from_value::<Point>(v.clone()).unwrap();
    let center = point(&plan["houses"][0]["center"]);
    for road in plan["roads"].as_array().unwrap() {
        for run in road["runs"].as_array().unwrap() {
            for edge in run.as_array().unwrap().windows(2) {
                let a = point(&edge[0]);
                let b = point(&edge[1]);
                let slope =
                    (first.graded[index(a)] - first.graded[index(b)]).abs() / distance(a, b);
                assert!(slope <= 0.112, "road grade {slope}");
            }
        }
        for (n, b) in road["bridges"].as_array().unwrap().iter().enumerate() {
            let a = point(&b["a"]);
            let end = point(&b["b"]);
            assert_eq!(
                point(road["runs"][n].as_array().unwrap().last().unwrap()),
                a
            );
            assert_eq!(point(&road["runs"][n + 1][0]), end);
            let top = b["top"].as_f64().unwrap() as f32;
            for p in [a, end] {
                assert!((first.graded[index(p)] - top).abs() < 0.01);
            }
            let len = (distance(a, end) / STEP).ceil() as usize;
            for k in 1..len {
                let t = k as f32 / len as f32;
                let i = index([a[0] * (1. - t) + end[0] * t, a[1] * (1. - t) + end[1] * t]);
                if g.water[i] > g.ground[i] {
                    assert!(top - g.water[i] >= 3.59);
                }
            }
        }
    }
    r.strokes.push(Stroke {
        layer: "no-build".into(),
        radius: 32.,
        points: vec![center],
    });
    let masked: serde_json::Value = serde_json::from_str(&g.plan(&r).plan).unwrap();
    for h in masked["houses"].as_array().unwrap() {
        assert!(distance(point(&h["center"]), center) > 30.);
    }
    r.growth = 0.;
    let paused: serde_json::Value = serde_json::from_str(&g.plan(&r).plan).unwrap();
    assert!(paused["houses"].as_array().unwrap().is_empty());
    assert!(paused["roads"].as_array().unwrap().is_empty());
}

#[test]
fn wind_moves_cover_without_creating_material() {
    let mut r = recipe();
    r.rain = 0.;
    r.wind = 1.;
    let mut g = Genesis::build(r);
    let before = g.sed.clone();
    let mass = |g: &Genesis| g.sed.iter().chain(&g.bed).map(|&v| v as f64).sum::<f64>();
    let initial = mass(&g);
    g.advance(2);
    assert_ne!(before, g.sed);
    assert!((mass(&g) - initial).abs() < 0.01);
}

#[test]
fn hydraulic_passes_preserve_finite_layers_across_frames() {
    for (i, frame) in ["island", "valley", "continental"].into_iter().enumerate() {
        let mut r = recipe();
        r.frame = frame.into();
        r.seed = u32::MAX - i as u32;
        r.rain = 2.;
        r.scale = 0.4;
        r.uplift = 2.;
        let mut g = Genesis::build(r);
        g.advance(4);
        g.finish();
        let bake = g.plan(&g.r);
        assert!(bake
            .graded
            .iter()
            .chain(&bake.layers)
            .chain(&bake.trees)
            .chain(&g.water)
            .all(|v| v.is_finite()));
        let water = g.water.clone();
        g.finish();
        assert_eq!(g.water, water);
    }
}

#[test]
fn ridge_shortcuts_join_ordered_surface_runs() {
    let mut r = recipe();
    r.frame = "island".into();
    r.seed = 1;
    let mut g = Genesis::build(r);
    g.advance(8);
    g.finish();
    let plan: serde_json::Value = serde_json::from_str(&g.plan(&g.r).plan).unwrap();
    assert!(!plan["tunnels"].as_array().unwrap().is_empty());
    for road in plan["roads"].as_array().unwrap() {
        for run in road["runs"].as_array().unwrap() {
            for edge in run.as_array().unwrap().windows(2) {
                let [a, b]: [Point; 2] =
                    serde_json::from_value(serde_json::Value::Array(edge.to_vec())).unwrap();
                assert!(distance(a, b) <= STEP * 1.415);
            }
        }
    }
}

#[test]
fn spline_reaches_are_continuous_downhill_and_widen() {
    let g = world();
    assert!(g.rivers.iter().any(|r| r.len() > 50));
    for r in g.rivers {
        for p in r.windows(2) {
            assert!(distance([p[0][0], p[0][1]], [p[1][0], p[1][1]]) < 4.);
            assert!(p[1][2] <= p[0][2] + 0.001 && p[1][3] >= p[0][3] - 0.001);
        }
    }
}

#[test]
fn bore_passage_and_roof_landing() {
    use crate::colliders::ColliderSet;
    use glam::DVec3;
    let shapes = ColliderSet::new(
        serde_json::from_str(
            r#"[{"type":"tunnel","entry":[-10,0,0],"exit":[10,0,1],"radius":4.4,"clearance":6.4}]"#,
        )
        .unwrap(),
    );
    let mut terrain = crate::world::Terrain::flat();
    terrain.heights.fill(16.);
    for i in -100..=100 {
        let x = i as f64 / 10.;
        let p = DVec3::new(x, 0., 1.5 + x * 0.05);
        assert_eq!(terrain.contact_ground(&shapes, p), None);
        assert!(shapes.point_hit(p, 0.012).is_none());
        let roof = p.with_z(15.99);
        assert_eq!(terrain.contact_ground(&shapes, roof), Some(16.));
        assert!(shapes.point_hit(roof, 0.012).is_none());
    }
    for (y, z, n) in [
        (0., 0.4, DVec3::Z),
        (4.5, 2., -DVec3::Y),
        (0., 7., -DVec3::Z),
    ] {
        let p = DVec3::new(0., y, z);
        assert!(shapes.point_hit(p, 0.012).unwrap().normal.dot(n) > 0.99);
    }
    assert!(terrain
        .contact_ground(&shapes, DVec3::new(0., 6., 1.))
        .is_some());
}
#[test]
fn sculpt_from_checkpoint_matches_cold_bake_and_undo() {
    let mut g = world();
    let original = g.ground.clone();
    let json = r#"{"seed":42,"frame":"valley","scale":1,"uplift":1,"ridge":1,"age":8,"rain":1,"wind":0.3,"direction":45,"resistance":1,"forest":1,"growth":0.8,"sites":[],"strokes":[{"layer":"lower","radius":22,"points":[[12,24]]}]}"#;
    g.resculpt(json).unwrap();
    let mut cold = Genesis::new(json).unwrap();
    cold.advance(8);
    cold.finish();
    assert_eq!(cold.water, g.water);
    assert_eq!(cold.ground, g.ground);
    g.resculpt(&format!("{}[]}}", json.split("[{").next().unwrap()))
        .unwrap();
    assert_eq!(original, g.ground);
}
