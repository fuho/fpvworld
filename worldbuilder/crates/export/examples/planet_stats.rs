//! Emit the same statistics as the browser for a recipe or a surveyed seed.
//! A raw 2161x1081 north-first f32 grid can be sampled on the same sphere.
use planet_core::World;
use planet_export::statistics::{statistics, topography};
use planet_solvers::Planet;
use planet_topology::ico::Globe;
fn main() {
    let arg = std::env::args()
        .nth(1)
        .expect("recipe.json, survey index or --earth");
    if arg == "--earth" {
        let source = std::fs::read(std::env::args().nth(2).unwrap()).unwrap();
        let z: Vec<_> = source
            .as_chunks::<4>()
            .0
            .iter()
            .map(|b| f32::from_le_bytes(*b))
            .collect();
        assert_eq!(z.len(), 2161 * 1081);
        let g = Globe::new(8);
        let heights: Vec<_> =
            g.p.iter()
                .map(|p| {
                    let [lat, lon] = p.ll();
                    let x = (lon + 180.) * 6.;
                    let y = (90. - lat) * 6.;
                    let j = (x as usize).min(2159);
                    let i = (y as usize).min(1079);
                    let u = x as f32 - j as f32;
                    let v = y as f32 - i as f32;
                    let row = |k: usize| z[k * 2161 + j] * (1. - u) + z[k * 2161 + j + 1] * u;
                    row(i) * (1. - v) + row(i + 1) * v
                })
                .collect();
        println!("{}", topography(&g, &heights, 6371., &[]));
        return;
    }
    let w = if let Ok(id) = arg.parse::<usize>() {
        let seed = include_str!("../../../docs/plates/seeds.txt")
            .lines()
            .nth(id - 1)
            .unwrap();
        let mut recipe = World::parse(
            r#"{"schema_version":3,"master_seed":"atlas","overrides":{"planet.age_gyr":1}}"#,
        )
        .unwrap();
        recipe.master_seed = seed.into();
        recipe
    } else {
        World::parse(&std::fs::read_to_string(arg).unwrap()).unwrap()
    };
    let p = Planet::build(&w, false);
    let mut result = statistics(&p);
    result["seed"] = w.master_seed.into();
    println!("{result}");
}
