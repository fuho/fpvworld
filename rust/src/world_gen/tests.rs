use super::*;
const GRID: Grid = Grid {
    width: 1024,
    depth: 1024,
    spacing: 4,
};
const N: usize = 257;
const LEN: usize = N * N;
const STEP: f32 = 4.;
fn index(p: Point) -> usize {
    GRID.index(p)
}
fn adjacent(i: usize) -> impl Iterator<Item = (usize, f32)> {
    GRID.adjacent(i)
}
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
    let d = flood(&h, 1., &recipe(), &[]);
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
    let d = flood(&g.ground, 1., &g.r, &[]);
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
    assert_eq!(sum, ((N - 1) * (N - 1)) as f32);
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
        ..Default::default()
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

#[test]
fn rectangular_world_grid_and_grading() {
    for (width, depth, spacing) in [
        (2048, 1024, 4),
        (1024, 2048, 8),
        (1024, 512, 2),
        (256, 256, 8),
        (128, 96, 1),
        (4, 4, 1),
        (5120, 2048, 16),
        (10000, 5000, 25),
        (16384, 8192, 64),
    ] {
        let grid = Grid {
            width,
            depth,
            spacing,
        };
        assert!(grid.valid());
        assert_eq!(grid.xy(0), [-grid.east(), grid.north()]);
        assert_eq!(grid.xy(grid.cols() - 1), [grid.east(), grid.north()]);
        assert_eq!(
            grid.xy(grid.len() - grid.cols()),
            [-grid.east(), -grid.north()]
        );
        assert_eq!(grid.xy(grid.len() - 1), [grid.east(), -grid.north()]);
        for i in 0..grid.len() {
            assert_eq!(grid.index(grid.xy(i)), i);
        }
        let mut r = recipe();
        r.grid = grid;
        let mut g = Genesis::build(r);
        g.advance(2);
        g.finish();
        let b = g.plan(&g.r);
        assert_eq!(b.graded.len(), grid.len());
        assert!(b.graded.iter().all(|v| v.is_finite()));
        assert_eq!(g.water.len(), grid.len());
        for i in 0..grid.len() {
            if g.water[i] > g.ground[i] {
                assert_eq!(b.graded[i], g.ground[i]);
            }
        }
    }
}

#[test]
fn intentional_empty_world_and_order_independent_demand() {
    let g = world();
    let mut r = recipe();
    let initial = g.plan(&r);
    let plan: serde_json::Value = serde_json::from_str(&initial.plan).unwrap();
    r.placement = "manual".into();
    let empty: serde_json::Value = serde_json::from_str(&g.plan(&r).plan).unwrap();
    assert_eq!(empty["sites"], serde_json::json!([]));
    r.sites = serde_json::from_value(plan["sites"].clone()).unwrap();
    r.sites.reverse();
    assert_eq!(g.plan(&r).plan, initial.plan);
    for site in &mut r.sites {
        site.population = 10000.;
    }
    let growth: serde_json::Value = serde_json::from_str(&g.plan(&r).plan).unwrap();
    for h in plan["houses"].as_array().unwrap() {
        assert!(growth["houses"]
            .as_array()
            .unwrap()
            .iter()
            .any(|other| other["center"] == h["center"] && other["owner"] == h["owner"]));
    }
    r.placement = "wilderness".into();
    let empty: serde_json::Value = serde_json::from_str(&g.plan(&r).plan).unwrap();
    assert_eq!(empty["roads"], serde_json::json!([]));
}

#[test]
fn channel_forcing_does_not_change_erosion() {
    let wet = world();
    let mut r = recipe();
    r.flow = Some(0.);
    let mut dry = Genesis::build(r);
    dry.advance(8);
    dry.finish();
    assert_eq!(wet.original, dry.original);
    assert!(dry.rivers.is_empty());
    assert!(dry.receivers.iter().all(|&j| j < LEN as u32));
}

#[test]
fn rain_integrates_area_and_retention_at_every_spacing() {
    for spacing in [2, 4, 8] {
        let mut r = recipe();
        r.grid.spacing = spacing;
        let h = vec![5.; r.grid.len()];
        let d = flood(&h, 1., &r, &[]);
        assert_eq!(d.rain, 65536.);
        r.infiltration = 0.65;
        let d = flood(&h, 1., &r, &[]);
        let exported: f32 = d
            .next
            .iter()
            .enumerate()
            .filter(|(i, j)| *i == **j)
            .map(|(i, _)| d.q[i])
            .sum();
        assert!(d.retained > 0.);
        assert!((d.rain - exported - d.retained).abs() < 2.);
    }
}
#[test]
fn west_anchored_expansion_keeps_seeded_geology() {
    let a = Genesis::build(recipe());
    let mut r = recipe();
    r.grid.width = 2048;
    r.origin = [-512., 0.];
    let b = Genesis::build(r);
    for i in 0..LEN {
        let [x, y] = GRID.xy(i);
        let j = b.r.grid.index([x - 512., y]);
        assert_eq!(a.bed[i], b.bed[j]);
        assert_eq!(a.rock[i], b.rock[j]);
    }
}

#[test]
fn embankment_crossing_stream_emits_culvert() {
    let mut g2 = Genesis::build(recipe());
    g2.bed.fill(20.);
    g2.sed.fill(0.);
    for row in 0..N {
        for col in 0..N {
            let i = row * N + col;
            let [x, y] = GRID.xy(i);
            g2.bed[i] = 12. + y * 0.015 + x.abs() * 0.12;
        }
    }
    g2.refresh();
    g2.finish();
    let mut r2 = recipe();
    r2.placement = "manual".into();
    r2.sites = vec![
        Site {
            id: "west".into(),
            x: -60.,
            y: 0.,
            kind: "village".into(),
            population: 50.,
            speed: 1.,
            locked: false,
            priority: 0,
            prosperity: Some(0.5),
            units: Some(2),
            expansion: false,
            via: vec![],
            radius: 130.,
            reuse: 0.55,
            style: "local".into(),
        },
        Site {
            id: "east".into(),
            x: 60.,
            y: 0.,
            kind: "village".into(),
            population: 50.,
            speed: 1.,
            locked: false,
            priority: 0,
            prosperity: Some(0.5),
            units: Some(2),
            expansion: false,
            via: vec![],
            radius: 130.,
            reuse: 0.55,
            style: "local".into(),
        },
    ];
    let bake = g2.plan(&r2);
    let stream_i = g2
        .flow
        .iter()
        .enumerate()
        .filter(|(i, &f)| f >= 420. && g2.receivers[*i] as usize != *i)
        .max_by(|a, b| a.1.total_cmp(b.1))
        .unwrap()
        .0;
    let recv_j = g2.receivers[stream_i] as usize;
    let mut graded = bake.graded.clone();
    graded[recv_j] = g2.ground[stream_i] + 1.5;
    let plan_val: serde_json::Value = serde_json::from_str(&bake.plan).unwrap();
    assert!(plan_val["drainage"]["checked"].as_u64().unwrap() > 0);
    let env = g2.habitats(&r2);
    let mut p = planning::Plan::default();
    planning::audit_drainage(&g2, &r2, &env, &graded, &mut p);
    assert!(!p.culverts.is_empty());
    assert_eq!(p.drainage.culverts, p.culverts.len());
}

#[test]
fn growing_district_adds_collector_streets_and_houses() {
    let g = world();
    let base_plan: serde_json::Value = serde_json::from_str(&g.plan(&g.r).plan).unwrap();
    let mut site: Site = serde_json::from_value(base_plan["sites"][0].clone()).unwrap();
    let mut r100 = recipe();
    r100.placement = "manual".into();
    site.population = 100.;
    site.expansion = false;
    r100.sites = vec![site.clone()];
    let p100: serde_json::Value = serde_json::from_str(&g.plan(&r100).plan).unwrap();

    let mut r600 = r100.clone();
    r600.sites[0].population = 600.;
    let p600: serde_json::Value = serde_json::from_str(&g.plan(&r600).plan).unwrap();

    let h100 = p100["houses"].as_array().unwrap().len();
    let h600 = p600["houses"].as_array().unwrap().len();
    assert!(
        h600 > h100,
        "expected more houses at pop 600 ({h600} vs {h100})"
    );
    assert!(p600["roads"]
        .as_array()
        .unwrap()
        .iter()
        .any(|road| road["class"] == "collector" || road["class"] == "service"));
}

#[test]
fn rain_shadow_reverses_with_wind_direction() {
    let mut r = recipe();
    r.shadow = 0.85;
    let mut h = vec![10.; LEN];
    for i in 0..LEN {
        let [x, _] = GRID.xy(i);
        h[i] = (80. - x.abs() * 0.4).max(0.);
    }
    r.direction = 0.; // West -> East wind: West slope is windward, East is sheltered
    let west_wind = flood(&h, 1., &r, &[]);
    r.direction = 180.; // East -> West wind: East slope is windward, West is sheltered
    let east_wind = flood(&h, 1., &r, &[]);

    let west_mid = index([-40., 0.]);
    let east_mid = index([40., 0.]);
    assert!(west_wind.q[west_mid] > east_wind.q[west_mid]);
    assert!(east_wind.q[east_mid] > west_wind.q[east_mid]);
}

#[test]
fn meander_creates_asymmetric_bend_and_conserves_bed_volume() {
    let straight = world();
    let mut r = recipe();
    r.meander = 0.8;
    let mut curved = Genesis::build(r);
    curved.advance(curved.r.age);
    curved.finish();

    let diff: f32 = straight
        .bed
        .iter()
        .zip(&curved.bed)
        .map(|(a, b)| (a - b).abs())
        .sum();
    assert!(diff > 0.1, "expected meander to reshape channel bends");
    let sum_a: f64 = straight.ground.iter().map(|&v| v as f64).sum();
    let sum_b: f64 = curved.ground.iter().map(|&v| v as f64).sum();
    assert!(
        (sum_a - sum_b).abs() < 0.05,
        "total ground volume drifted by {}",
        sum_a - sum_b
    );
}

#[test]
fn cover_jitter_stays_dry_and_off_pavement() {
    let g = world();
    let bake = g.plan(&g.r);
    for c in bake.cover.chunks_exact(4) {
        let i = GRID.index([c[0], c[1]]);
        assert!(
            g.water[i] <= g.ground[i],
            "cover landed on wet cell at {:?}",
            &c[..2]
        );
    }
}

#[test]
fn preview_paths_keep_final_planning_and_skip_later_stages() {
    let g = world();
    let preview = g.plan_until(&g.r, false);
    let full = g.plan(&g.r);
    assert_eq!(preview.graded, full.graded);
    assert!(preview.trees.is_empty() && preview.layers.is_empty() && preview.cover.is_empty());
    let a: serde_json::Value = serde_json::from_str(&preview.plan).unwrap();
    let b: serde_json::Value = serde_json::from_str(&full.plan).unwrap();
    for key in ["roads", "houses", "sites"] {
        assert_eq!(a[key], b[key]);
    }
    let mut r = recipe();
    r.forest = 0.;
    assert!(g.habitats(&r).iter().all(|env| env.forest == 0.));
}

#[test]
fn grid_validation_bounds_allocations_independently_of_land_area() {
    let grid = Grid {
        width: 4096,
        depth: 4096,
        spacing: 4,
    };
    assert!(grid.valid());
    assert!(!Grid { spacing: 2, ..grid }.valid());
    assert!(!Grid { spacing: 0, ..grid }.valid());
    assert!(!Grid {
        width: usize::MAX - 3,
        ..grid
    }
    .valid());
    assert!(!Grid {
        width: 4095,
        ..grid
    }
    .valid());
}

#[test]
fn basin_moves_and_temperature_does_not_flip_the_highlands() {
    let mut r = recipe();
    r.basin_east = 256.;
    r.basin_north = Some(-200.);
    r.basin = Some(60.);
    let mut g = Genesis::build(r.clone());
    r.basin = Some(0.);
    let plain = Genesis::build(r.clone());
    let drop = |p| plain.bed[index(p)] - g.bed[index(p)];
    assert!(drop([256., -200.]) > 12.);
    assert_eq!(drop([0., 162.]), 0.);
    g.finish();
    g.ground.fill(155.);
    g.water.fill(0.);
    for t in [2., 3.] {
        r.temperature = t;
        assert_eq!(g.habitats(&r)[LEN / 2].biome, 0);
    }
}

#[test]
fn tree_spacing_is_metric_and_suggestions_have_an_independent_seed() {
    let g = world();
    let a = g.plan(&g.r);
    let mut r = g.r.clone();
    r.settlement_seed = 97;
    let sites =
        |b: &Bake| serde_json::from_str::<serde_json::Value>(&b.plan).unwrap()["sites"].clone();
    assert_ne!(sites(&a), sites(&g.plan(&r)));
    let mut bins = std::collections::HashMap::<(i32, i32), Vec<Point>>::new();
    for t in a.trees.chunks_exact(6) {
        let p = [t[0], t[1]];
        let (x, y) = ((p[0] / 5.).floor() as i32, (p[1] / 5.).floor() as i32);
        for i in x - 1..=x + 1 {
            for j in y - 1..=y + 1 {
                assert!(bins
                    .get(&(i, j))
                    .into_iter()
                    .flatten()
                    .all(|&q| distance(p, q) >= 5.));
            }
        }
        bins.entry((x, y)).or_default().push(p);
    }
}

#[test]
fn road_classes_reach_the_bake_with_off_grid_curves_and_fixed_decks() {
    let g = world();
    for (class, width, speed) in [
        ("highway", 9., 100),
        ("major", 7., 70),
        ("minor", 5., 30),
        ("dirt", 3.5, 20),
        ("track", 1.8, 8),
    ] {
        let mut r = g.r.clone();
        r.connection = class.into();
        let b = g.plan(&r);
        let plan: serde_json::Value = serde_json::from_str(&b.plan).unwrap();
        let roads = plan["roads"].as_array().unwrap();
        let matching: Vec<_> = roads
            .iter()
            .filter(|road| road["spec"]["speed_kmh"] == speed)
            .collect();
        assert!(!matching.is_empty(), "{class}");
        let mut free_angle = false;
        for road in matching {
            assert_eq!(road["width"], width);
            let runs: Vec<Vec<Point>> = serde_json::from_value(road["runs"].clone()).unwrap();
            for run in &runs {
                for edge in run.windows(2) {
                    let [a, b] = [edge[0], edge[1]];
                    let dx = (a[0] - b[0]).abs();
                    let dy = (a[1] - b[1]).abs();
                    free_angle |= dx.min(dy) > 0.1 && (dx - dy).abs() > 0.1;
                }
            }
            for (i, span) in road["bridges"].as_array().unwrap().iter().enumerate() {
                assert_eq!(
                    serde_json::to_value(runs[i].last().unwrap()).unwrap(),
                    span["a"]
                );
                assert_eq!(serde_json::to_value(runs[i + 1][0]).unwrap(), span["b"]);
            }
        }
        assert!(free_angle, "{class} stayed on the lattice");
    }
}

#[test]
fn shared_bridge_joints_do_not_raise_single_vertex_spires() {
    let mut r = recipe();
    r.relief = Some(1000.);
    let mut g = Genesis::build(r);
    g.advance(g.r.age);
    g.finish();
    let bake = g.plan(&g.r);
    let p = index([-144., -204.]);
    // The old connected-grade solve raised this dry sample by 647 metres.
    assert_eq!(bake.graded[p], g.ground[p]);
    let plan: serde_json::Value = serde_json::from_str(&bake.plan).unwrap();
    let mut joints = Vec::new();
    for road in plan["roads"].as_array().unwrap() {
        for bridge in road["bridges"].as_array().unwrap() {
            let top = bridge["top"].as_f64().unwrap() as f32;
            for key in ["a", "b"] {
                let i = index(serde_json::from_value(bridge[key].clone()).unwrap());
                assert!(top <= g.ground[i] + 10.001);
                if i == p {
                    joints.push(top);
                }
            }
        }
    }
    assert!(joints.len() >= 2 && joints.iter().all(|z| *z == joints[0]));
    assert!(bake
        .graded
        .iter()
        .zip(&g.ground)
        .all(|(z, h)| (z - h).abs() <= 14.001));
}

#[test]
fn disabled_features_skip_earthworks_and_scatter() {
    let g = world();
    let mut r = g.r.clone();
    r.features.roads = false;
    let bake = g.plan(&r);
    let plan: serde_json::Value = serde_json::from_str(&bake.plan).unwrap();
    for key in [
        "roads", "houses", "sites", "tunnels", "culverts", "walls", "routes",
    ] {
        assert_eq!(plan[key], serde_json::json!([]));
    }
    assert_eq!(bake.graded, g.ground);
    assert_eq!(g.plan_until(&r, false).graded, g.ground);
    let mut wild = recipe();
    wild.placement = "wilderness".into();
    let other = g.plan(&wild);
    assert_eq!(bake.trees, other.trees);
    assert_eq!(bake.cover, other.cover);
    r.features.roads = true;
    r.features.buildings = false;
    r.features.trees = false;
    r.features.cover = false;
    let bare = g.plan(&r);
    let plan: serde_json::Value = serde_json::from_str(&bare.plan).unwrap();
    assert!(bare.trees.is_empty() && bare.cover.is_empty());
    assert!(!plan["roads"].as_array().unwrap().is_empty());
    assert!(plan["houses"].as_array().unwrap().is_empty());
    assert!(plan["rejects"].as_array().unwrap().is_empty());
}

#[test]
fn dry_generation_skips_erosion_and_channels_but_keeps_sculpting() {
    let mut r = recipe();
    r.features.water = false;
    r.sea = 100.;
    r.strokes.push(Stroke {
        layer: "raise".into(),
        points: vec![[0., 0.]],
        radius: 10.,
        ..Default::default()
    });
    let mut g = Genesis::build(r);
    let h = g.heights();
    g.advance(8);
    g.finish();
    assert_eq!(h, g.original);
    assert!((g.ground[LEN / 2] - h[LEN / 2] - 6.).abs() < 0.001);
    assert!(g.rivers.is_empty() && g.flow.iter().all(|v| *v == 0.));
    assert!(g.habitats(&g.r).iter().all(|e| !e.wet && e.flood == 0.));
}
