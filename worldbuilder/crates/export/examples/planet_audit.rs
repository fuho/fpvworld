//! One full-resolution audit per process. See docs/planet-audit.
use planet_core::World;
use planet_export::{
    statistics::{statistics, topography},
    Engine,
};
use planet_solvers::Planet;
use serde_json::{json, Value};
use std::{cell::RefCell, fs, path::Path};

#[derive(Default)]
struct Track {
    count: usize,
    mass: f64,
    errors: [f64; 3],
    samples: Vec<Value>,
}
thread_local! { static TRACK: RefCell<Track> = RefCell::default(); }
fn water(p: &Planet) -> [f64; 2] {
    let b = p.water;
    let r2 = (p.phys.radius_km * 1000.).powi(2);
    let ocean =
        p.z.iter()
            .zip(&p.mesh.area)
            .map(|(&z, &a)| (-z as f64).max(0.) * a as f64)
            .sum::<f64>()
            * r2;
    [
        (b.accounted_m3() - b.total_m3).abs() / b.total_m3.max(1.),
        (ocean - b.ocean_m3).abs() / b.total_m3.max(1.),
    ]
}
fn record(p: &Planet, _: f64, bytes: &[u8]) {
    TRACK.with(|state| {
        let mut t = state.borrow_mut();
        if t.count == 0 {
            t.mass = p.continental_km3
        }
        let [w, o] = water(p);
        let change = (p.continental_km3 / t.mass - 1.).abs();
        for (v, error) in t.errors.iter_mut().zip([change, w, o]) {
            *v = v.max(error)
        }
        let k = t.count;
        t.count += 1;
        if ![0, 22, 49, 77, 99].contains(&k) {
            return;
        }
        let h = &p.history;
        let mut row = topography(&p.mesh, &p.z, p.phys.radius_km, &p.slab);
        row["age"] = json!(h.age_myr);
        row["splits"] = json!(p.splits);
        row["mergers"] = json!(p.sutures);
        row["cover"] = json!(h.cover);
        row["surface_change"] = json!(h.mean_surface_change_m);
        row["ice_pct"] = json!(100. * (p.water.land_ice_m3 + p.water.snow_m3) / p.water.total_m3);
        row["forcing_c"] = json!(p.epoch[1]);
        row["level"] = json!(p.water.level_m);
        row["plates"] = json!(p
            .plate
            .iter()
            .collect::<std::collections::BTreeSet<_>>()
            .len());
        assert!(p.z.iter().all(|z| z.is_finite()));
        // Preserve actual dated plate data, separate from the final mesh.
        fs::write(format!("epoch-{k}.bin"), bytes).unwrap();
        t.samples.push(row);
    });
}
fn save(p: &Planet) {
    let mut raw = Vec::with_capacity(p.z.len() * 32);
    for (i, &z) in p.z.iter().enumerate() {
        for x in [
            z,
            p.lake[i],
            p.q[i],
            p.temp[i],
            p.rain[i],
            p.ice[i],
            p.thickness[i],
            p.receiver[i] as f32,
        ] {
            raw.extend(x.to_le_bytes());
        }
    }
    fs::write("final.bin", raw).unwrap();
}
fn main() {
    if std::env::args().nth(1).as_deref() == Some("--lookup") {
        let g = planet_topology::ico::Globe::new(8);
        let mut bytes = Vec::new();
        for level in [7, 8] {
            for y in 0..320 {
                for x in 0..640 {
                    let p = planet_math::V::geo(
                        90. - (y as f64 + 0.5) * 180. / 320.,
                        (x as f64 + 0.5) * 360. / 640. - 180.,
                    );
                    let (tri, weights) = g.locate_level(p, level);
                    let k = (0..3)
                        .max_by(|&a, &b| weights[a].total_cmp(&weights[b]))
                        .unwrap();
                    bytes.extend((tri[k] as u32).to_le_bytes());
                }
            }
        }
        fs::write("lookup.bin", bytes).unwrap();
        return;
    }
    let w = World::parse(&fs::read_to_string("recipe.json").unwrap()).unwrap();
    let mut e = Engine::new(w, false);
    e.planet.observer = Some(record);
    for _ in 0..4 {
        e.advance()
    }
    let p = &e.planet;
    if Path::new("mesh").exists() {
        let mut raw = Vec::new();
        for (i, &pt) in p.mesh.p.iter().enumerate() {
            let [lat, lon] = pt.ll();
            for x in [lat as f32, lon as f32, p.mesh.area[i]] {
                raw.extend(x.to_le_bytes());
            }
            for j in p.mesh.adj[i] {
                raw.extend(j.to_le_bytes());
            }
        }
        fs::write("mesh.bin", raw).unwrap();
    }
    save(p);
    let mut uphill = 0;
    let mut bad_rank = 0;
    let mut lake_volume = 0.;
    let mut flat = 0;
    let mut links = 0;
    let mut repeat = 0;
    for (i, &j) in p.receiver.iter().enumerate() {
        let z = p.z[i];
        let h = p.lake[i];
        assert!([z, h, p.q[i], p.temp[i], p.rain[i], p.ice[i]]
            .iter()
            .all(|x| x.is_finite()));
        assert!(h >= 0. && p.q[i] >= 0. && p.rain[i] >= 0.);
        if z > 0. {
            lake_volume += h as f64 * p.mesh.area[i] as f64 * (p.phys.radius_km * 1000.).powi(2);
        }
        if i >= 163842 && h > 0. && z > 0. {
            let [a, b] = p.mesh.parents[i].map(|x| x as usize);
            if p.lake[a] == 0.
                && p.lake[b] == 0.
                && (p.z[a] - p.z[b]).abs() < 0.001
                && (p.z[a] - z - h).abs() < 0.001
            {
                repeat += 1;
            }
        }
        if i == j {
            continue;
        }
        if p.drainage_rank[i] <= p.drainage_rank[j] {
            bad_rank += 1;
        }
        if z + h + 0.002 < p.z[j] + p.lake[j] {
            uphill += 1;
        }
        if p.q[i] >= 250. && z > 0. && h == 0. {
            links += 1;
            if (z - p.z[j]).abs() < 0.001 {
                flat += 1;
            }
        }
    }
    let mut result = statistics(p);
    let err = (lake_volume - p.water.lake_m3).abs() / p.water.total_m3.max(1.);
    result["checks"] = json!({"water":water(p),"lake":err,"uphill":uphill,"bad_rank":bad_rank,"flat":flat,"links":links,"wet_midpoints":repeat});
    result["climate_convergence"] = json!(p.climate_convergence);
    result["key"] = json!(e.world.key(1, false, None));
    result["recipe"] = json!(e.world);
    result["formation"] = json!(e.world.formation());
    result["radius"] = json!(p.phys.radius_km);
    TRACK.with(|state| {
        let t = state.borrow();
        assert_eq!(t.count, 100);
        result["history"] = json!(t.samples);
        result["max_history_errors"] = json!(t.errors);
    });
    fs::write("stats.json", serde_json::to_vec(&result).unwrap()).unwrap();
}
