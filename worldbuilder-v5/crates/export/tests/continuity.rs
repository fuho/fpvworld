//! Original 5.4 Observatory domains and geographic marks, replayed on the current solver.
//! cargo test --release -p planet-export --test continuity -- --ignored --nocapture
use planet_core::World;
use planet_export::{Engine, Frame};
use planet_math::V;
use planet_solvers::{Sample, TileData, BIO, FLOW, M, WATER};
use planet_topology::TileId;
use serde_json::Value;
use std::sync::Mutex;

fn observation(id: usize) -> Value {
    let v: Value =
        serde_json::from_str(include_str!("../../../docs/terrain-5.5/observations.json")).unwrap();
    v[id.to_string()].clone()
}
fn world(id: usize) -> World {
    World::parse(&observation(id)["world"].to_string()).unwrap()
}
fn solve(id: usize) -> Engine {
    let mut e = Engine::new(world(id), false);
    for _ in 0..4 {
        e.advance()
    }
    e
}
fn mask(id: usize, f: &Frame, w: usize, h: usize) -> Vec<usize> {
    let points: Vec<_> = observation(id)["stroke"]
        .as_array()
        .unwrap()
        .iter()
        .map(|p| {
            let [x, y] = f.project(V::geo(p[0].as_f64().unwrap(), p[1].as_f64().unwrap()));
            (
                (0.5 + x / f.width) * w as f64 - 0.5,
                (0.5 - y / f.height) * h as f64 - 0.5,
            )
        })
        .collect();
    let mut indices = vec![];
    for y in 0..h {
        let mut hits = vec![];
        for (&(a, b), &(u, v)) in points.iter().zip(points.iter().cycle().skip(1)) {
            if (b > y as f64) != (v > y as f64) {
                hits.push(a + (u - a) * (y as f64 - b) / (v - b))
            }
        }
        hits.sort_by(f64::total_cmp);
        for pair in hits.as_chunks::<2>().0 {
            for x in pair[0].ceil() as usize..(pair[1].ceil() as usize).min(w) {
                indices.push(y * w + x)
            }
        }
    }
    assert!(!indices.is_empty());
    indices
}
// Start in the receiving water, then check every wet pixel in the
// annotation. Require flowing samples too, so a drowned map cannot pass.
fn outlet(id: usize, f: &Frame, s: &[Sample], w: usize, min_q: f32) {
    let h = s.len() / w;
    let mark = mask(id, f, w, h);
    let seen = receiving_water(s, w);
    let wet = mark.iter().filter(|&&i| s[i].v[WATER] > 0.1).count();
    let connected = mark.iter().filter(|&&i| seen[i]).count();
    let flowing = mark
        .iter()
        .filter(|&&i| seen[i] && s[i].v[FLOW] > min_q)
        .count();
    println!("#{id} connected {connected}/{wet}, Q > {min_q} at {flowing}");
    assert!(flowing >= 20 && connected * 100 >= wet * 99);
}
fn receiving_water(s: &[Sample], w: usize) -> Vec<bool> {
    let h = s.len() / w;
    let start = s
        .iter()
        .enumerate()
        .min_by(|(_, a), (_, b)| a.height().total_cmp(&b.height()))
        .unwrap()
        .0;
    assert!(s[start].height() < 0. && s[start].v[WATER] > 0.1);
    let mut seen = vec![false; s.len()];
    let mut queue = vec![start];
    seen[start] = true;
    while let Some(i) = queue.pop() {
        let x = i % w;
        let y = i / w;
        for v in y.saturating_sub(1)..=(y + 1).min(h - 1) {
            for u in x.saturating_sub(1)..=(x + 1).min(w - 1) {
                let j = v * w + u;
                if !seen[j] && s[j].v[WATER] > 0.1 {
                    seen[j] = true;
                    queue.push(j)
                }
            }
        }
    }
    seen
}
#[test]
#[ignore = "second seed inlet at three finer scales and in exported geometry"]
fn nested_inlet() {
    let mut e = solve(31);
    // The parent camera supplies the first centre. The next two frames are
    // fixed on the estuary so a shift to an adjacent stream fails the test.
    for (stage, size, lat, lon, strip) in [
        (3, 80000., 4.790056, -21.4183727, false),
        (4, 16000., 4.80476899471282, -21.438762714934047, false),
        (5, 4000., 4.804068356282492, -21.441434507445877, true),
        (5, 4000., 4.804068356282492, -21.441434507445877, false),
    ] {
        e.world = world(31);
        let x = &mut e.world.extract;
        x.center_lat = lat;
        x.center_lon = lon;
        x.width_m = size;
        x.height_m = size;
        x.heading_deg = 0.;
        x.output_resolution_m = size / 512.;
        e.cache.interactive = strip;
        if strip {
            e.world.overrides.insert("detail.epoch_count".into(), 8.);
        }
        let s = e.stripe(stage, 512, 512, 0, 512);
        let seen = receiving_water(&s, 512);
        let mut wet = 0;
        let mut linked = 0;
        for (i, p) in s.iter().enumerate() {
            if p.v[FLOW] > 8000. && p.v[WATER] > 0.1 {
                wet += 1;
                linked += usize::from(seen[i]);
            }
        }
        println!("#31 stage {stage}, strip {strip}, connected {linked}/{wet} wet trunk samples");
        assert!(wet > 200 && linked == wet);
        if stage == 5 && !strip {
            let mut stats = planet_export::Stats::default();
            e.export(0, 512, &mut stats);
            let map = stats.vectors.geojson(&e.frame(), &e.planet);
            let rivers = map["features"].as_array().unwrap().iter().filter(|f| {
                f["properties"]["kind"] == "river"
                    && f["properties"]["discharge_m3s"].as_f64().unwrap() > 8000.
            });
            let points = rivers
                .map(|f| f["geometry"]["coordinates"].as_array().unwrap().len())
                .max()
                .unwrap_or_default();
            println!("#31 longest high-flow line has {points} vertices");
            assert!(points > 20);
        }
    }
}
#[test]
#[ignore = "two full planets and Continental watersheds"]
fn tributaries() {
    for (id, face, tx, ty, x, y) in [(17, 2, 15, 8, 7719, 4315), (31, 0, 4, 9, 2147, 4643)] {
        let mut e = solve(id);
        let s = e.stripe(2, 512, 512, 0, 512);
        outlet(id, &e.frame(), &s, 512, 30.);
        let packed = e.cache.tile(
            &e.world,
            &e.planet,
            2,
            TileId {
                face,
                tx,
                ty,
                level: 4,
            },
        );
        let mut offset = (y % 512) * 512 + x % 512;
        let mut q = 0.;
        for _ in 0..20 {
            let cell = Sample::unpack(&packed[offset * 30..]);
            assert_eq!(cell.weights[3], 1);
            assert!(cell.v[WATER] > 0.1 && cell.v[FLOW] >= 55. && cell.v[FLOW] + 0.01 >= q);
            q = cell.v[FLOW];
            let j = cell.weights[2] as usize;
            offset = offset + j % 3 + 512 * (j / 3) - 513;
        }
    }
}
#[test]
#[ignore = "Regional edge and original 80 km frame"]
fn regional_crossing() {
    static CROSSINGS: Mutex<Vec<(usize, f32, f32)>> = Mutex::new(vec![]);
    fn record(stage: u8, step: usize, t: &TileData) {
        if stage != 3 || step != usize::MAX || t.id.tx != 118 || ![66, 67].contains(&t.id.ty) {
            return;
        }
        let row = (34303 + t.apron - t.id.ty as usize * t.n) * t.side;
        let i = (60375..60453)
            .map(|x| row + x + t.apron - 118 * t.n)
            .max_by(|&a, &b| t.values[FLOW][a].total_cmp(&t.values[FLOW][b]))
            .unwrap();
        CROSSINGS
            .lock()
            .unwrap()
            .push((i % t.side, t.values[FLOW][i], t.values[WATER][i]));
    }
    let mut e = solve(19);
    e.cache.observer = Some(record);
    let s = e.stripe(3, 640, 640, 0, 640);
    let hits = CROSSINGS.lock().unwrap();
    println!("#18 overlapping solves {hits:?}");
    assert_eq!(hits.len(), 2);
    assert_eq!(hits[0].0, hits[1].0);
    assert!(hits[0].1 > 5. && (hits[0].1 - hits[1].1).abs() < 0.01);
    assert!(hits[0].2 > 0.1 && (hits[0].2 - hits[1].2).abs() < 0.001);
    outlet(18, &e.frame(), &s, 640, 5.);
    outlet(19, &e.frame(), &s, 640, 9000.);
}
#[test]
#[ignore = "global evaporative depression"]
fn lake() {
    let e = solve(20);
    let p = &e.planet;
    let mut i = 46586;
    let stage = p.z[i] + p.lake[i];
    let mut count = 0;
    while p.receiver[i] != i {
        assert!(p.salt[i] && p.lake[i] > 0.);
        assert!((p.z[i] + p.lake[i] - stage).abs() < 0.001);
        i = p.receiver[i];
        count += 1;
        assert!(count < 100);
    }
    println!("#20 {count} internal links, level {stage}");
    assert_eq!(count, 19);
}
#[test]
#[ignore = "baked 1 km estuary and coastal free surface"]
fn beach() {
    let mut e = solve(15);
    let s = e.stripe(5, 896, 896, 0, 896);
    outlet(15, &e.frame(), &s, 896, 100.);
    let a = mask(16, &e.frame(), 896, 896);
    let raised = a
        .iter()
        .filter(|&&i| s[i].height() > 0. && s[i].v[WATER] > 0.055)
        .count();
    println!("#16 raised shore samples {raised}");
    assert_eq!(raised, 0);
}
#[test]
#[ignore = "two rotated strips and full bakes"]
fn mouths_and_ecology() {
    let mut e = solve(23);
    for id in [23, 24] {
        let mut preview = vec![];
        for strip in [true, false] {
            e.world = world(id);
            e.cache.interactive = strip;
            if strip {
                e.world.overrides.insert("detail.epoch_count".into(), 8.);
            }
            let s = e.stripe(5, 429, 896, 0, 896);
            outlet(id, &e.frame(), &s, 429, if id == 23 { 10. } else { 1000. });
            if strip {
                preview = s;
                continue;
            }
            if id == 24 {
                for issue in [25, 26] {
                    let a = mask(issue, &e.frame(), 429, 896);
                    for k in [M, BIO] {
                        let err = a
                            .iter()
                            .map(|&i| (s[i].v[k] - preview[i].v[k]).abs() as f64)
                            .sum::<f64>()
                            / a.len() as f64;
                        println!("#{issue} channel {k} mean absolute difference {err:.5}");
                        assert!(err < 0.05)
                    }
                }
            }
        }
    }
}
