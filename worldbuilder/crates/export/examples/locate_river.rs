//! Locate a temperate channel for the bundled Atlas presets after solver changes.
use planet_core::World;
use planet_export::Engine;
use planet_solvers::{FLOW, WATER};
fn main() {
    let w = World::parse(include_str!("../../../examples/river.json")).unwrap();
    let mut e = Engine::new(w, false);
    for _ in 0..4 {
        e.advance()
    }
    let p = &e.planet;
    let mut sites = Vec::new();
    for arc in p.reaches.as_chunks::<10>().0 {
        let v = arc[5].0;
        let q = arc[5].2;
        if !(450. ..1150.).contains(&q) {
            continue;
        }
        let (tri, _) = p.mesh.locate(v);
        if tri.iter().any(|&i| {
            p.temp[i] < 12. || p.z[i] < 60. || p.z[i] > 1200. || p.lake[i] > 0. || p.ice[i] > 0.
        }) {
            continue;
        }
        let edge = p
            .phys
            .levels
            .iter()
            .map(|&level| {
                let (_, u, v) = p.cube.at(v, level);
                (u - 0.5).abs().max((v - 0.5).abs())
            })
            .fold(0., f64::max);
        sites.push((edge, v.ll(), q));
    }
    sites.sort_by(|a, b| a.0.total_cmp(&b.0));
    for (edge, [mut lat, mut lon], q) in sites.into_iter().take(12) {
        println!("try {lat} {lon} {q} {edge}");
        for (stage, width) in [(3, 6000.), (4, 2400.), (5, 1000.), (5, 256.)] {
            let d = &mut e.world.extract;
            d.center_lat = lat;
            d.center_lon = lon;
            d.width_m = width;
            d.height_m = width;
            let f = e.frame();
            let a = e.stripe(stage, 128, 128, 0, 128);
            let wet = |i: usize| a[i].v[FLOW] > 100. && a[i].v[WATER] > 0.1;
            let cells: Vec<_> = (0..a.len()).filter(|&i| wet(i)).collect();
            println!("stage {stage} width {width} wet {}", cells.len());
            if width == 256. {
                if wet(64 * 128 + 64) && cells.len() > 200 && cells.len() < 14500 {
                    println!("preset {lat:.8} {lon:.8}");
                    return;
                }
                break;
            }
            let Some(&i) = cells.iter().min_by_key(|&&i| {
                let x = (i % 128) as i32 - 64;
                let y = (i / 128) as i32 - 64;
                x * x + y * y
            }) else {
                break;
            };
            let mut x = i % 128;
            let mut end = x;
            while x > 0 && wet(i - i % 128 + x - 1) {
                x -= 1
            }
            while end < 127 && wet(i - i % 128 + end + 1) {
                end += 1
            }
            [lat, lon] = f
                .pixel((x + end) as f64 / 2., (i / 128) as f64, 128, 128)
                .ll();
        }
    }
    panic!("No river crossing found")
}
