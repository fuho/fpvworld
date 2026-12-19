//! Run with cargo run --release -p planet-solvers --example drift -- atlas 1 1200.
//! Arguments are seed, tectonic activity and history in Myr.
//! Speed, label and wet changes are unweighted k=7 vertex statistics.
//! The area switching sides of 19 km thickness and volumes integrate the individual spherical areas.
use planet_core::{StageSolver, World};
use planet_solvers::{Planet, GLOBAL};
use std::cell::RefCell;
#[derive(Default)]
struct State {
    ids: Vec<u8>,
    wet: Vec<bool>,
    thick: Vec<bool>,
    duration: f64,
    volume: f64,
    water: f64,
    peak_rock: f64,
    peak_water: f64,
    frames: usize,
}
thread_local! { static FIRST: RefCell<State> = RefCell::default(); }
fn observe(p: &Planet, t: f64, _: &[u8]) {
    FIRST.with(|s| check(p, t, &mut s.borrow_mut()));
}
fn check(p: &Planet, t: f64, first: &mut State) {
    if t == 0. {
        first.ids = p.plate.clone();
        first.wet = p.z.iter().map(|&z| z <= 0.).collect();
        first.thick = p.thickness.iter().map(|&h| h > 19.).collect();
        first.volume = p.continental_km3;
        first.water = p.water.total_m3;
    }
    let err = (p.continental_km3 - first.volume).abs() / first.volume.max(1.);
    assert!(err < 1e-10, "crust error {err}");
    let b = p.water;
    let water_err =
        (b.ocean_m3 + b.snow_m3 + b.land_ice_m3 - first.water).abs() / first.water.max(1.);
    assert!(water_err < 1e-9, "water error {water_err}");
    first.peak_water = first.peak_water.max(water_err);
    first.peak_rock = first.peak_rock.max(err);
    first.frames += 1;
    if t != 0. && t < first.duration && t % 100. > 5. && t % 100. < 95. {
        return;
    }
    let mut crust_changed = 0.;
    let mut area = 0.;
    let mut owners = [0usize; 256];
    let (mut speed, mut labels, mut wet, mut land) = (0., 0, 0, 0);
    for (i, &id) in p.plate.iter().enumerate() {
        owners[id as usize] += 1;
        speed += p.plates[id as usize].omega.cross(p.mesh.p[i]).len()
            * p.spin_per_myr
            * p.phys.radius_km;
        if first.ids[i] != id {
            labels += 1;
        }
        if first.wet[i] != (p.z[i] <= 0.) {
            wet += 1;
        }
        area += p.mesh.area[i] as f64;
        if first.thick[i] != (p.thickness[i] > 19.) {
            crust_changed += p.mesh.area[i] as f64;
        }
        if p.thickness[i] > 19. {
            land += 1;
        }
    }
    let n = p.z.len() as f64;
    let mut zs = p.z.clone();
    zs.sort_unstable_by(f32::total_cmp);
    let quantiles = [0., 0.5, 0.9, 0.99, 1.].map(|f| zs[((n - 1.) * f) as usize] as i32);
    println!(
        "{t:.0} Myr {:.1} mm/y plates {} max {:.0}% ownershipΔ {:.1}% wetΔ {:.1}% \
         ocean {:.2} thick {:.2} thick_areaΔ {:.2}% basin {:.1} z {quantiles:?} rock {:.2e} \
         err {err:.1e} splits {} joins {}",
        speed / n,
        owners.iter().filter(|&&a| a > 0).count(),
        *owners.iter().max().unwrap() as f64 * 100. / n,
        labels as f64 * 100. / n,
        wet as f64 * 100. / n,
        b.coverage,
        land as f64 / n,
        crust_changed * 100. / area,
        p.basin_age_myr,
        p.continental_km3,
        p.splits,
        p.sutures
    );
}
fn main() {
    let mut args = std::env::args().skip(1);
    let seed = args.next().unwrap_or_else(|| "atlas".to_string());
    let activity = args.next().map(|v| v.parse::<f64>().unwrap()).unwrap_or(1.);
    let duration = args
        .next()
        .map(|v| v.parse::<f64>().unwrap())
        .unwrap_or(1200.);
    let mut w=World::parse(&format!(
        r#"{{"master_seed":"atlas","schema_version":3,"overrides":{{"tectonics.vigor":{activity},"tectonics.age_myr":{duration}}}}}"#
    )).unwrap();
    w.master_seed = seed;
    FIRST.with(|s| s.borrow_mut().duration = duration);
    let mut p = Planet::new(&w, false);
    p.observer = Some(observe);
    GLOBAL[0].run(&w, &mut p);
    FIRST.with(|s| {
        let f = s.borrow();
        println!(
            "{} frames, peak relative error rock {:.2e}, water {:.2e}",
            f.frames, f.peak_rock, f.peak_water
        );
    });
}
