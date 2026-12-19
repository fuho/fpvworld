//! Same tangent windows for all variants in tests/banks.sh. No database access.
use planet_core::World;
use planet_export::Engine;
fn main() {
    let variant = std::env::args().nth(1).unwrap();
    let descriptor = r#"{"schema_version":3,"master_seed":"f1931832459cc147",
        "overrides":{"geology.folding":2.09,"tectonics.vigor":1.9,
        "planet.age_gyr":10.36,"planet.mass_earth":1.5}}"#;
    let mut e = Engine::new(World::parse(descriptor).unwrap(), false);
    for _ in 0..4 {
        e.advance()
    }
    // South, north, west, east. Use the same angular-to-metre conversion
    // on both axes as the diagnostic that originally identified the bank.
    let m = e.planet.phys.radius_km * 1000. * std::f64::consts::PI / 180.;
    for (id, stage, n, [south, north, west, east]) in [
        (
            3,
            3,
            640,
            [-2.2620693, -2.2620693, -136.6287479, -136.6287479],
        ),
        (
            4,
            3,
            300,
            [
                -2.4620472386448107,
                -2.375039838569348,
                -136.65327200871482,
                -136.5735190708672,
            ],
        ),
        (
            1,
            5,
            240,
            [
                -2.076257185797485,
                -2.069292657944802,
                -136.8665738582643,
                -136.85034135441518,
            ],
        ),
        (
            2,
            5,
            240,
            [
                -2.037143415123284,
                -2.0301089282535223,
                -136.86323456444404,
                -136.8449031204661,
            ],
        ),
    ] {
        let ex = &mut e.world.extract;
        ex.center_lat = (north + south) / 2.;
        ex.center_lon = (west + east) / 2.;
        ex.heading_deg = 0.;
        ex.width_m = if id == 3 { 80000. } else { (east - west) * m };
        ex.height_m = if id == 3 { 80000. } else { (north - south) * m };
        let samples = e.stripe(stage, n, n, 0, n);
        let wet = samples.iter().filter(|s| s.v[3] > 0.1).count();
        let depth = samples.iter().map(|s| s.v[3]).fold(0., f32::max);
        let mut count = 0;
        let mut max = 0f32;
        for row in samples.chunks_exact(n) {
            for pair in row.windows(2) {
                let step = (pair[0].height() - pair[1].height()).abs();
                count += usize::from(step > 100.);
                max = max.max(step);
            }
        }
        println!(
            "#{id} max EW {max:.3} m, above 100 m {count}, wet {:.2}%, depth {depth:.2} m",
            100. * wet as f64 / samples.len() as f64
        );
        let original = variant == "baseline";
        let fraction = wet as f64 / samples.len() as f64;
        match id {
            1 if original => assert!(max > 30.),
            1 => assert!(max < 5.),
            2 if original => assert!((0.5..0.6).contains(&fraction)),
            2 => assert!(fraction > 0.99),
            3 if original => assert!(count > 200 && max > 200.),
            3 => assert!(count == 0 && max < 50.),
            4 if original || variant == "banks" => assert!((0.15..0.18).contains(&fraction)),
            4 => assert!((0.01..0.03).contains(&fraction)),
            _ => unreachable!(),
        }
    }
}
