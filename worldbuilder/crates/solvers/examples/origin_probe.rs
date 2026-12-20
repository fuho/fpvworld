//! Hold the recipe and inventory controls fixed. Suppress individual links
//! between the end of formation and Plates without re-deriving any parameters.
use planet_core::{StageSolver, World};
use planet_solvers::{Planet, GLOBAL};
use std::cell::RefCell;
thread_local! {
    static SNAPSHOTS: RefCell<Vec<(Vec<f32>,Vec<u8>,f64)>>=RefCell::default();
}
fn save(p: &Planet, _: f64, _: &[u8]) {
    if [100., 300., 1000.].contains(&p.history.age_myr) {
        SNAPSHOTS.with(|s| {
            s.borrow_mut()
                .push((p.z.clone(), p.plate.clone(), p.water.total_m3))
        });
    }
}
fn main() {
    let index = std::env::args().nth(1).unwrap().parse::<usize>().unwrap();
    let seed = include_str!("../../../docs/plates/seeds.txt")
        .lines()
        .nth(index - 1)
        .unwrap();
    let mut w = World::parse(
        r#"{"schema_version":3,"master_seed":"atlas","overrides":{"planet.age_gyr":1}}"#,
    )
    .unwrap();
    w.master_seed = seed.into();
    let mut reference = Vec::new();
    for mode in ["base", "no_relief", "no_weakness", "no_impact_heat", "none"] {
        let mut p = Planet::new(&w, false);
        if mode == "none" || mode == "no_relief" {
            p.formation.relief.fill(0);
        }
        if mode == "none" || mode == "no_weakness" {
            p.formation.weakness.fill(0.);
        }
        if mode == "none" || mode == "no_impact_heat" {
            // Retain the integration boundaries even without depositing heat.
            for strike in &mut p.formation.strikes {
                strike.radius = 0.;
            }
        }
        p.observer = Some(save);
        GLOBAL[0].run(&w, &mut p);
        let samples = SNAPSHOTS.with(|s| s.take());
        assert_eq!(samples.len(), 3);
        if mode == "base" {
            reference = samples;
            continue;
        }
        for ((age, (z, id, b)), (z0, id0, b0)) in
            [100, 300, 1000].into_iter().zip(samples).zip(&reference)
        {
            let mut diff = [0.; 3];
            let mut area = 0.;
            for (i, &a) in p.mesh.area.iter().enumerate() {
                let a = a as f64;
                area += a;
                diff[0] += a * (z[i] - z0[i]).abs() as f64;
                if (z[i] > 0.) != (z0[i] > 0.) {
                    diff[1] += a * 100.;
                }
                if id[i] != id0[i] {
                    diff[2] += a * 100.;
                }
            }
            println!(
                "{index},{mode},{age},{:.4},{:.5},{:.5},{:.6}",
                diff[0] / area,
                diff[1] / area,
                diff[2] / area,
                100. * (b / b0 - 1.)
            );
        }
    }
}
