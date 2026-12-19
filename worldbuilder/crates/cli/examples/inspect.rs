//! Inspect real drainage in nested tangent windows without changing the model.
use planet_core::World;
use planet_export::Engine;
fn main() {
    let w = World::parse(include_str!("../../../examples/check.json")).unwrap();
    let mut e = Engine::new(w, false);
    for _ in 0..4 {
        e.advance()
    }
    println!("Water {:?}, LGM {} m", e.planet.water, e.planet.lowstand);
    if std::env::args().any(|a| a == "--river") {
        let p = &e.planet;
        let mut channels: Vec<_> = p
            .reaches
            .iter()
            .filter(|(a, _, q, _)| {
                let (idx, _) = p.mesh.locate(*a);
                *q > 1200. && idx.iter().all(|&i| p.z[i] > 100. && p.lake[i] == 0.)
            })
            .collect();
        channels.sort_by(|a, b| b.2.total_cmp(&a.2));
        let [lat, lon] = channels[channels.len() / 8].0.ll();
        println!(
            "Starting reach {lat} {lon}, Q {}",
            channels[channels.len() / 8].2
        );
        e.world.extract.center_lat = lat;
        e.world.extract.center_lon = lon;
    }
    let fixed = std::env::args().any(|a| a == "--fixed");
    if fixed {
        e.world.extract.center_lat = 21.6919004;
        e.world.extract.center_lon = -49.2137032;
    }
    for (stage, size) in [(2, 625000.), (3, 80000.), (4, 10000.), (5, 1000.)] {
        let start = std::time::Instant::now();
        e.world.extract.width_m = size;
        e.world.extract.height_m = size;
        e.world.extract.heading_deg = 0.;
        let n = 512;
        let data = e.stripe(stage, n, n, 0, n);
        let frame = e.frame();
        let mut curvature = Vec::new();
        for i in n..data.len() - n {
            if i % n == 0 || i % n == n - 1 {
                continue;
            }
            let avg = [i - n, i + n, i - 1, i + 1]
                .into_iter()
                .map(|j| data[j].height())
                .sum::<f32>()
                * 0.25;
            curvature.push((avg - data[i].height()).abs() * n as f32 / size as f32);
        }
        curvature.sort_by(f32::total_cmp);
        println!(
            "Stage {stage} local deviation / spacing (median, p95, p99, max) {:?}",
            [50, 95, 99, 100].map(|p| curvature[(curvature.len() - 1) * p / 100])
        );
        let mean = data.iter().map(|s| s.height() as f64).sum::<f64>() / data.len() as f64;
        let variance = data
            .iter()
            .map(|s| {
                let h = s.height() as f64 - mean;
                h * h
            })
            .sum::<f64>()
            / data.len() as f64;
        println!("Stage {stage} variance {variance:.6} m²");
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
            if !fixed {
                e.world.extract.center_lat = lat;
                e.world.extract.center_lon = lon;
            }
        }
    }
}
