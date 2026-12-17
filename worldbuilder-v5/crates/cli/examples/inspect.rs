//! Inspect real drainage in nested tangent windows without changing the model.
use planet_core::World;
use planet_export::Engine;
fn main() {
    let w = World::parse(include_str!("../../../examples/check.json")).unwrap();
    let mut e = Engine::new(w, false);
    for _ in 0..4 {
        e.advance()
    }
    for (stage, size) in [(2, 625000.), (3, 80000.), (4, 10000.), (5, 1000.)] {
        let start = std::time::Instant::now();
        e.world.extract.width_m = size;
        e.world.extract.height_m = size;
        e.world.extract.heading_deg = 0.;
        let n = 512;
        let data = e.stripe(stage, n, n, 0, n);
        let frame = e.frame();
        let mut ranked = vec![];
        for (i, p) in data.iter().enumerate() {
            let x = i % n;
            let y = i / n;
            if x < 80
                || y < 80
                || x > n - 80
                || y > n - 80
                || p.height() < 40.
                || p.v[3] < 0.15
                || p.v[4] < 1.
            {
                continue;
            }
            let [lat, lon] = frame.pixel(x as f64, y as f64, n, n).ll();
            let dist = (x.abs_diff(256) + y.abs_diff(256)) as f32;
            let score = p.v[4].min(220.) / (1. + dist * 0.025);
            ranked.push((score, lat, lon, p.v[3], p.v[4], p.height()));
        }
        ranked.sort_by(|a, b| b.0.total_cmp(&a.0));
        println!(
            "Stage {stage} {:.2?}, wet {:.3}, {} channel samples, tiles {:?}",
            start.elapsed(),
            data.iter().filter(|p| p.v[3] > 0.05).count() as f32 / data.len() as f32,
            ranked.len(),
            e.cache.misses
        );
        println!("Center {:?}", data[n * (n / 2) + n / 2].v);
        if let Some(&(_, lat, lon, depth, q, h)) = ranked.first() {
            println!("Candidate at {lat:.7}, {lon:.7}. Depth {depth:.2}, Q {q:.2}, height {h:.2}");
            if stage >= 3 {
                e.world.extract.center_lat = lat;
                e.world.extract.center_lon = lon;
            }
        }
    }
}
