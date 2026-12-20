//! Reproduce docs/plates/seeds.txt at 1 Gyr. One CSV row per solver
//! checkpoint and seed. Optional argument is a directory for raw maps.
use planet_core::{StageSolver, World};
use planet_solvers::{Planet, GLOBAL};
use std::cell::RefCell;
use std::path::PathBuf;
thread_local! {
    static RUN:RefCell<(String,Option<PathBuf>,f64)>=RefCell::default();
}
fn observe(p: &Planet, t: f64, bytes: &[u8]) {
    let age = p.history.age_myr as usize;
    RUN.with(|state| {
        let mut r = state.borrow_mut();
        if t == 0. {
            r.2 = p.continental_km3;
        }
        let mass_error = (p.continental_km3 / r.2 - 1.).abs();
        let b = p.water;
        let water_error =
            (b.ocean_m3 + b.land_ice_m3 + b.snow_m3 - b.total_m3).abs() / b.total_m3.max(1.);
        assert!(mass_error < 1e-10 && water_error < 1e-9);
        let geometry = p.z.iter().zip(&p.mesh.area).map(|(&z,&a)|(-z as f64).max(0.)*a as f64).sum::<f64>()*(p.phys.radius_km*1000.).powi(2);
        let depth_error=(geometry-b.ocean_m3).abs()/b.total_m3.max(1.);
        assert!(depth_error<1e-6,"{age} Myr liquid volume error {depth_error}");
        if ![100, 300, 550, 800, 1000].contains(&age) {
            return;
        }
        let area = &p.mesh.area;
        let total: f64 = area.iter().map(|&a| a as f64).sum();
        let mut land = Vec::new();
        let mut exposed = 0.;
        let mut high = 0.;
        let mut low = 0.;
        let mut thick = 0.;
        let mut ids = [false; 256];
        let mut visited=vec![false;p.z.len()];
        let mut stack=Vec::new();
        for (i,&id) in p.plate.iter().enumerate(){
            if visited[i]{continue}
            assert!(!ids[id as usize],"disconnected plate {id} at {age} Myr");
            ids[id as usize]=true;
            stack.push(i);
            visited[i]=true;
            while let Some(k)=stack.pop(){
                for j in p.mesh.near(k) {
                    if !visited[j] && p.plate[j]==id {
                        visited[j]=true;
                        stack.push(j);
                    }
                }
            }
        }
        for (i, &z) in p.z.iter().enumerate() {
            let a = area[i] as f64;

            if p.thickness[i] > 19. {
                thick += a;
            }
            if z > 0. {
                exposed += a;
                land.push((z, a));
                if z > 3000. {
                    high += a;
                }
                if z < 500. {
                    low += a;
                }
            }
        }
        land.sort_unstable_by(|a, b| a.0.total_cmp(&b.0));
        let mut remain = exposed * 0.5;
        let median = land
            .iter()
            .find(|f| {
                remain -= f.1;
                remain <= 0.
            })
            .map_or(0., |f| f.0);
        let h = &p.history;
        println!(
            "{},{age},{},{},{},{},{},{},{},{},{},{},{mass_error},{water_error},{},{depth_error},{},{},{},{}",
            r.0,
            exposed * 100. / total,
            thick * 100. / total,
            median,
            high * 100. / exposed.max(1e-12),
            low * 100. / exposed.max(1e-12),
            ids.iter().filter(|&&b| b).count(),
            p.splits,
            p.sutures,
            h.max_root_km,
            h.deep_crust_km3 * 100. / p.continental_km3,
            h.transport_steps,
            b.enclosed_m3*100./b.ocean_m3.max(1.),
            h.mean_surface_change_m,
            h.cover,
            h.remap_correction_m
        );
        if let Some(dir) = &r.1 {
            let path = dir.join(&r.0);
            std::fs::create_dir_all(&path).unwrap();
            std::fs::write(path.join(format!("{age}.bin")), bytes).unwrap();
            std::fs::write(path.join(format!("{age}.env")), &p.environment).unwrap();
        }
    })
}
fn main() {
    let out = std::env::args_os().nth(1).map(PathBuf::from);
    let list = include_str!("../../../docs/plates/seeds.txt");
    let filter = std::env::var("SEEDS").unwrap_or_default();
    println!("seed,age_myr,land_pct,thick_pct,median_land_m,high_pct,low_pct,plates,splits,joins,max_root_km,deep_pct,rock_error,water_error,transport_steps,depth_error,enclosed_pct,surface_change_m,cover,remap_correction_m");
    for (index, seed) in list.lines().enumerate() {
        if !filter.is_empty()
            && !filter
                .split(',')
                .any(|v| v.parse::<usize>() == Ok(index + 1))
        {
            continue;
        }
        let mut w = World::parse(
            r#"{"schema_version":3,"master_seed":"atlas","overrides":{"planet.age_gyr":1}}"#,
        )
        .unwrap();
        w.master_seed = seed.into();
        let mut p = Planet::new(&w, false);
        RUN.with(|r| *r.borrow_mut() = (seed.into(), out.clone(), 0.));
        p.observer = Some(observe);
        GLOBAL[0].run(&w, &mut p);
    }
}
