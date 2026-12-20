//! Matched terrain interventions at an automatically selected river per world.
use planet_core::{World, ALTERNATES, NAMES};
use planet_export::Engine;
use serde_json::json;
use std::fs;

fn main() {
    let w = World::parse(&fs::read_to_string("recipe.json").unwrap()).unwrap();
    let mut e = Engine::new(w.clone(), false);
    for _ in 0..4 {
        e.advance()
    }
    let follow = match std::env::args().nth(1).as_deref() {
        Some("follow") => true,
        Some(first) => return reach(&mut e, first.parse().unwrap()),
        None => false,
    };
    let p = &e.planet;
    // Keep windows away from tile edges to bound the number of dependencies.
    let site = (0..p.z.len())
        .filter(|&i| {
            let valid = |j: usize| p.z[j] > 0. && p.lake[j] == 0.;
            valid(i)
                && p.temp[i] > 8.
                && p.ice[i] < 1.
                && p.z[i] > 80.
                && p.z[i] < 1400.
                && p.mesh.near(i).all(valid)
                && p.receiver[i] != i
                && p.phys.levels.iter().all(|&l| {
                    let (_, u, v) = p.cube.at(p.mesh.p[i], l);
                    [u, v].iter().all(|x| (0.18..0.82).contains(x))
                })
        })
        .max_by(|&a, &b| p.q[a].total_cmp(&p.q[b]))
        .unwrap();
    let [lat, lon] = p.mesh.p[site].ll();
    let spacing = p.phys.spacing;
    if follow {
        fs::create_dir_all("follow").unwrap();
    }
    let dir = if follow { "follow" } else { "." };
    fs::write(
        format!("{dir}/site.json"),
        json!({"cell":site,"lat":lat,"lon":lon,"q":p.q[site],"height":p.z[site],"spacing":spacing})
            .to_string(),
    )
    .unwrap();
    // Every intervention starts from the same world and uses its own stage key.
    let mut centers = vec![];
    let mut render = |stage: u8, case: &str, param: &str, solver: usize, center: [f64; 2]| {
        let [lat, lon] = center;
        e.world = w.clone();
        let d = spacing[stage as usize - 2];
        e.world.extract.center_lat = lat;
        e.world.extract.center_lon = lon;
        e.world.extract.width_m = d * 128.;
        e.world.extract.height_m = d * 128.;
        e.world.extract.output_resolution_m = d;
        if solver > 0 {
            e.world
                .solvers
                .insert(NAMES[solver].into(), ALTERNATES[solver].into());
        }
        if !param.is_empty() {
            e.world.overrides.insert(param.to_owned(), 0.);
        }
        let out = e.view(stage, 128, 128);
        assert!(out.iter().all(|x| x.is_finite()));
        fs::write(
            format!("{dir}/{stage}-{case}.bin"),
            out.iter().flat_map(|x| x.to_le_bytes()).collect::<Vec<_>>(),
        )
        .unwrap();
        println!("{} {stage} {case}", w.master_seed);
        if follow && case == "base" {
            let frame = e.frame();
            let peak = out
                .as_chunks::<16>()
                .0
                .iter()
                .filter(|s| s[3] >= 0.1)
                .map(|s| s[4])
                .fold(0., f32::max);
            let mut candidates = out
                .as_chunks::<16>()
                .0
                .iter()
                .enumerate()
                .filter(|(_, s)| s[3] >= 0.1 && s[4] >= 0.75 * peak);
            if let Some((i, _)) = candidates.by_ref().min_by_key(|(i, _)| {
                let (x, y) = ((i % 128) as i32 * 2 - 127, (i / 128) as i32 * 2 - 127);
                x * x + y * y
            }) {
                return frame
                    .pixel((i % 128) as f64, (i / 128) as f64, 128, 128)
                    .ll();
            }
        }
        center
    };
    let mut center = [lat, lon];
    for stage in 2..=5 {
        centers.push(center);
        let next = render(stage, "base", "", 0, center);
        match stage {
            2 => {
                render(2, "d8", "", 5, center);
                render(2, "smooth", "watershed.refinement", 0, center);
            }
            3 => {
                render(3, "no_incision", "regional.erosion_k", 0, center);
            }
            4 => {
                render(4, "long_pipe", "", 7, center);
                render(4, "no_hydraulics", "meso.hydraulics", 0, center);
            }
            5 => {
                render(5, "daily_sun", "", 8, center);
                render(5, "no_plants", "detail.colonization", 0, center);
            }
            _ => unreachable!(),
        }
        center = next;
    }
    if follow {
        fs::write("follow/centers.json", json!(centers).to_string()).unwrap();
        return;
    }
    // Hold the already routed globe fixed to isolate the direct lithology effect.
    for f in &mut e.planet.fold {
        f.amplitude = 0.;
    }
    e.world = w;
    e.world.overrides.insert("geology.folding".into(), 0.);
    e.world.extract.center_lat = lat;
    e.world.extract.center_lon = lon;
    e.world.extract.width_m = spacing[0] * 128.;
    e.world.extract.height_m = spacing[0] * 128.;
    e.world.extract.output_resolution_m = spacing[0];
    let out = e.view(2, 128, 128);
    fs::write(
        "2-no_folds.bin",
        out.iter().flat_map(|x| x.to_le_bytes()).collect::<Vec<_>>(),
    )
    .unwrap();
}

// Inspect the fitted channel and the actual Continental raster on a
// long exposed run, separately from the discrete receiver graph.
fn reach(e: &mut Engine, first: usize) {
    let p = &e.planet;
    let v = &p.mesh.p;
    let mut ids = vec![first];
    let mut points = vec![];
    let mut last = None;
    let mut i = first;
    loop {
        let j = p.receiver[i];
        if i == j || p.q[i] < 250. || p.z[j] <= 0. || p.lake[j] > 0. {
            break;
        }
        if ids.len() > 1
            && (v[i] - v[ids[ids.len() - 2]])
                .unit()
                .dot((v[j] - v[i]).unit())
                < 5f64.to_radians().cos()
        {
            break;
        }
        let arc = p
            .reaches
            .as_chunks::<10>()
            .0
            .iter()
            .filter(|a| a[0].2 == p.q[i])
            .min_by(|a, b| (a[0].0 - v[i]).len().total_cmp(&(b[0].0 - v[i]).len()))
            .unwrap();
        assert!((arc[0].0 - v[i]).len() < (v[j] - v[i]).len() * 0.5);
        assert!((arc[9].1 - v[j]).len() < (v[j] - v[i]).len() * 0.5);
        if let Some(prev) = last {
            assert_eq!(prev, arc[0].0)
        }
        last = Some(arc[9].1);
        points.extend(arc.iter().map(|a| a.0));
        ids.push(j);
        i = j;
    }
    points.push(last.unwrap());
    let [lat, lon] = (v[first] + v[i]).unit().ll();
    let width = (v[i] - v[first]).len() * p.phys.radius_km * 1200.;
    let d = &mut e.world.extract;
    d.center_lat = lat;
    d.center_lon = lon;
    d.width_m = width;
    d.height_m = width;
    d.output_resolution_m = width / 512.;
    let f = e.frame();
    let xy: Vec<_> = points.into_iter().map(|x| f.project(x)).collect();
    let raw: Vec<_> = ids.iter().map(|&i| f.project(v[i])).collect();
    let mut warm = 0.;
    let mut max = 0f32;
    for (j, &h) in p.present_ice.iter().enumerate() {
        if p.z[j] > 0. && p.temp[j] > 10. && h > 1. {
            warm += p.mesh.area[j] as f64;
            max = max.max(h);
        }
    }
    fs::write("reach.json",json!({"raw":raw,"fit":xy,"nodes":ids,"recipe":e.world,"warm_present_km2":warm*p.phys.radius_km.powi(2),"warm_present_max_m":max}).to_string()).unwrap();
    let a = e.stripe(2, 512, 512, 0, 512);
    fs::write(
        "reach.bin",
        a.iter()
            .flat_map(|x| {
                [x.height(), x.v[3], x.v[4]]
                    .into_iter()
                    .flat_map(f32::to_le_bytes)
            })
            .collect::<Vec<_>>(),
    )
    .unwrap();
}
