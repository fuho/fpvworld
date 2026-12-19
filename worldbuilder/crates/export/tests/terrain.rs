//! Full-resolution Observatory checks. Run with --release -- --ignored --nocapture.
use planet_core::World;
use planet_export::Engine;
use planet_math::V;
use planet_solvers::{Cache, TileData, BIO, FLOW, WATER};
use planet_topology::TileId;
use serde_json::Value;
use std::sync::Mutex;

fn report(id: &str) -> Value {
    let captures: Value =
        serde_json::from_str(include_str!("../../../docs/terrain-5.3/cases.json")).unwrap();
    captures["reports"][id].clone()
}
fn engine(src: &str) -> Engine {
    let mut e = Engine::new(World::parse(src).unwrap(), false);
    for _ in 0..4 {
        e.advance()
    }
    e
}

#[test]
#[ignore = "full Continental tiles, both orders"]
fn shared_spill() {
    static CELLS: Mutex<Vec<[f32; 3]>> = Mutex::new(Vec::new());
    fn record(stage: u8, step: usize, t: &TileData) {
        if stage != 2 || step != usize::MAX {
            return;
        }
        let x = 2560 + t.apron - t.id.tx as usize * t.n;
        let y = 4068 + t.apron - t.id.ty as usize * t.n;
        let i = y * t.side + x;
        CELLS
            .lock()
            .unwrap()
            .push([t.z(i), t.values[WATER][i], t.values[FLOW][i]]);
    }
    let mut e = engine(&report("13")["world"].to_string());
    for (order, apron) in [([4, 5], 0.), ([5, 4], 0.), ([4, 5], 64.), ([4, 5], 112.)] {
        e.cache = Cache::default();
        e.cache.observer = Some(record);
        if apron > 0. {
            e.world
                .overrides
                .insert("topology.apron_radius_px".into(), apron);
        }
        for tx in order {
            e.cache.tile(
                &e.world,
                &e.planet,
                2,
                TileId {
                    face: 3,
                    level: 4,
                    tx,
                    ty: 7,
                },
            );
        }
    }
    let cells = CELLS.lock().unwrap();
    println!("seam z, depth, Q {:?}", cells[0]);
    assert_eq!(cells.len(), 8);
    assert!(cells[0][1] > 0.1 && cells[0][2] > 55.);
    assert!(cells.iter().all(|c| *c == cells[0]));
}

#[test]
#[ignore = "baked diagonal"]
fn diagonal() {
    let mut e = engine(include_str!("../../../examples/diagonal.json"));
    let a = e.stripe(5, 896, 881, 0, 881);
    let mut center = Vec::new();
    for x in 0..896 {
        let rows: Vec<_> = (0..881).filter(|y| a[y * 896 + x].v[WATER] > 0.1).collect();
        assert!(!rows.is_empty(), "dry column {x}");
        center.push(rows.iter().sum::<usize>() as f64 / rows.len() as f64);
    }
    let slopes: Vec<_> = center.windows(81).map(|p| (p[0] - p[80]) / 80.).collect();
    let range = (
        slopes.iter().copied().fold(f64::MAX, f64::min),
        slopes.iter().copied().fold(f64::MIN, f64::max),
    );
    println!("80-pixel cross-section slopes {range:?}");
    assert!(range.0 > 0.1 && range.1 < 2.);
}

#[test]
#[ignore = "full-detail fire intervention"]
fn burn_control() {
    let mut e = engine(&report("11")["world"].to_string());
    let on = e.stripe(5, 896, 881, 0, 881);
    e.world.overrides.insert("detail.wildfire_freq".into(), 0.);
    let off = e.stripe(5, 896, 881, 0, 881);
    // A dated fire may have had thousands of years to regrow by
    // the end of the last epoch. Measure the effect on the same dry
    // ground against a no-fire control, including partially recovered sites.
    let mut depleted = 0;
    let mut restored = 0;
    let mut dry = 0;
    for (a, b) in on.iter().zip(off) {
        if a.v[WATER] < 0.01 && b.v[WATER] < 0.01 {
            dry += 1;
            if a.v[BIO] < 0.2 {
                depleted += 1;
                restored += usize::from(b.v[BIO] > 0.2 && b.v[BIO] - a.v[BIO] > 0.1);
            }
        }
    }
    println!("dry {dry}, depleted {depleted}, restored with fire disabled {restored}");
    assert!(depleted > 100 && restored * 10 > depleted * 9);
}

#[test]
#[ignore = "two Local resolutions and two epoch counts"]
fn junction() {
    let r = report("7");
    let mut e = engine(&r["world"].to_string());
    let frame = e.frame();
    // Project the original pen stroke into the original 671 by 896 frame.
    let polygon: Vec<_> = r["strokeLatLon"]
        .as_array()
        .unwrap()
        .iter()
        .map(|p| {
            let [x, y] = frame.project(V::geo(p[0].as_f64().unwrap(), p[1].as_f64().unwrap()));
            (335. + x * 896. / 3473., 447.5 - y * 896. / 3473.)
        })
        .collect();
    let mut mask = vec![];
    for y in 0..896 {
        let v = y as f64;
        let mut hits = vec![];
        for (&(x, a), &(u, b)) in polygon.iter().zip(polygon.iter().cycle().skip(1)) {
            if (a > v) != (b > v) {
                hits.push(x + (u - x) * (v - a) / (b - a));
            }
        }
        hits.sort_by(f64::total_cmp);
        for pair in hits.as_chunks::<2>().0 {
            for x in pair[0].ceil() as usize..(pair[1].ceil() as usize).min(671) {
                mask.push(671 * y + x)
            }
        }
    }
    assert!(!mask.is_empty());
    let start = mask[0] / 671;
    let count = mask.last().unwrap() / 671 + 1 - start;
    let mut reference = vec![];
    for (strip, epochs) in [(false, 25), (true, 25), (false, 8), (true, 8)] {
        e.cache.interactive = strip;
        if epochs == 8 {
            e.world.overrides.insert("detail.epoch_count".into(), 8.);
        }
        let samples = e.stripe(5, 671, 896, start, count);
        let depths: Vec<f32> = mask
            .iter()
            .map(|&i| samples[i - start * 671].v[WATER])
            .collect();
        if reference.is_empty() {
            reference = depths.clone();
        }
        let (mut common, mut union) = (0, 0);
        let mut diff = vec![];
        for (&a, b) in reference.iter().zip(depths) {
            if a > 0.1 {
                diff.push((a - b).abs());
            }
            common += usize::from(a > 0.1 && b > 0.1);
            union += usize::from(a > 0.1 || b > 0.1);
        }
        diff.sort_by(f32::total_cmp);
        let overlap = common as f64 / union as f64;
        assert!(
            diff.len() > 1000,
            "ensure the river still intersects the stroke"
        );
        let max = *diff.last().unwrap();
        println!(
            "strip {strip} epochs {epochs} wet {} overlap {overlap:.5} median {:.3} max {max:.3}",
            diff.len(),
            diff[diff.len() / 2]
        );
        assert!(overlap > 0.98 && max < 1.);
    }
}

// Check actual Continental heights, with only added relief disabled.
// A linear height interpolant has a large derivative jump on these edges.
#[test]
#[ignore = "full-resolution inland mountain"]
fn ridge() {
    let r = report("10");
    let mut w = World::parse(&r["world"].to_string()).unwrap();
    w.extract = serde_json::from_value(r["domain"].clone()).unwrap();
    w.overrides.insert("watershed.refinement".into(), 0.);
    let mut e = Engine::new(w, false);
    for _ in 0..3 {
        e.advance()
    }
    let frame = e.frame();
    let pixel = |v| {
        let [x, y] = frame.project(v);
        (255.5 + x * 512. / 625000., 255.5 - y * 512. / 625000.)
    };
    let stroke: Vec<_> = r["strokeLatLon"]
        .as_array()
        .unwrap()
        .iter()
        .map(|p| pixel(V::geo(p[0].as_f64().unwrap(), p[1].as_f64().unwrap())))
        .collect();
    let inside = |x: f64, y: f64| {
        let (x, y) = (x.round(), y.round());
        let mut hit = false;
        for (&(a, b), &(c, d)) in stroke.iter().zip(stroke.iter().cycle().skip(1)) {
            if (b > y) != (d > y) && x < a + (c - a) * (y - b) / (d - b) {
                hit = !hit;
            }
        }
        hit
    };
    let g = &e.planet.mesh;
    let mut profiles = vec![];
    for (i, &p) in g.p.iter().enumerate() {
        if p.dot(frame.origin) < 0.99 {
            continue;
        }
        let (x, y) = pixel(p);
        for j in g.near(i) {
            if j <= i || e.planet.plate[i] != e.planet.plate[j] {
                continue;
            }
            let (u, v) = pixel(g.p[j]);
            let (dx, dy) = (u - x, v - y);
            let len = dx.hypot(dy);
            let (nx, ny) = (-dy / len, dx / len);
            if !inside(x + 0.5 * dx, y + 0.5 * dy) {
                continue;
            }
            for k in [0.4, 0.5, 0.6] {
                let (a, b) = (x + k * dx, y + k * dy);
                if [-13., 0., 13.]
                    .iter()
                    .all(|t| inside(a + t * nx, b + t * ny))
                {
                    profiles.push((a, b, nx, ny));
                }
            }
        }
    }
    e.advance();
    let raster = e.stripe(2, 512, 512, 0, 512);
    let mut sum = 0.;
    for &(a, b, nx, ny) in &profiles {
        let z = |d: f64| {
            let (x, y) = (a + d * nx, b + d * ny);
            let i = y as usize * 512 + x as usize;
            let (u, v) = (x.fract(), y.fract());
            let row =
                |k: usize| (1. - u) * raster[k].height() as f64 + u * raster[k + 1].height() as f64;
            row(i) * (1. - v) + row(i + 512) * v
        };
        sum += (z(-3.) - 2. * z(0.) + z(3.)).abs();
    }
    let mean = sum / profiles.len() as f64;
    println!("{} same-plate profiles, mean {mean:.3} m", profiles.len());
    assert!(profiles.len() > 200 && mean < 10.);
}
