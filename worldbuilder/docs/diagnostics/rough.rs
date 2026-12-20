use planet_core::World;
use planet_export::Engine;
fn main() {
    let option = std::env::args().nth(1);
    let deposition = option.as_deref() == Some("deposition");
    let repeat = option.as_deref() == Some("repeat");
    let ice = option.as_deref() == Some("ice");
    let summit = deposition || repeat || ice || option.as_deref() == Some("summit");
    let display = summit || option.as_deref() == Some("display");
    let w = World::parse(if display {
        r#"{"schema_version":3,"master_seed":"atlas"}"#
    } else {
        include_str!("../../../examples/river.json")
    })
    .unwrap();
    let mut e = Engine::new(w, false);
    for _ in 0..4 {
        e.advance();
    }
    let p = &e.planet;
    let mut sites = vec![("bank", [12.7179859, 116.7427424])];
    for (key, lo, hi) in [
        ("plain", 100., 400.),
        ("hill", 850., 1400.),
        ("high", 2600., 4000.),
    ] {
        let mut v = (0..p.z.len())
            .filter(|&i| {
                p.z[i] > lo
                    && p.z[i] < hi
                    && p.lake[i] == 0.
                    && p.ice[i] < 1.
                    && p.mesh.near(i).all(|j| p.z[j] > 0. && p.lake[j] == 0.)
            })
            .collect::<Vec<_>>();
        v.sort_by(|&a, &b| p.z[a].total_cmp(&p.z[b]));
        if !v.is_empty() {
            sites.push((key, p.mesh.p[v[v.len() / 2]].ll()))
        }
    }
    if summit {
        sites = vec![("summit", [24.1301074, 44.9490556])];
    }
    if repeat {
        sites.extend([
            ("peak2", [25.7589353, 43.4661008]),
            ("peak5", [-27.7606633, 25.0290260]),
            ("peak10", [29.5369333, 53.2735651]),
        ]);
    }
    println!("{:?} {:?}", sites, e.planet.phys.spacing);
    for mode in [
        "base",
        "no_grain",
        "no_process",
        "fixed_hardness",
        "no_burn",
        "no_channels",
        "no_regional",
        "no_quarry",
        "limited_flux",
        "no_talus",
        "path",
        "uniform",
        "export_till",
    ] {
        if deposition != matches!(mode, "path" | "uniform" | "export_till") {
            continue;
        }
        if repeat && !matches!(mode, "base" | "limited_flux" | "no_quarry") {
            continue;
        }
        if !deposition
            && !repeat
            && ice != matches!(mode, "no_quarry" | "limited_flux" | "no_talus")
        {
            continue;
        }
        if !summit && matches!(mode, "no_regional" | "no_channels") {
            continue;
        }
        if display && !summit && !matches!(mode, "base" | "no_grain") {
            continue;
        }
        std::env::set_var("PROBE", mode);
        e.cache = Default::default();
        for &(site, [lat, lon]) in &sites {
            e.world.extract.center_lat = lat;
            e.world.extract.center_lon = lon;
            for stage in [4, 5] {
                if repeat {
                    if site == "summit" && (stage == 4 || mode == "base") {
                        continue;
                    }
                    if site != "summit" && stage == 5 {
                        continue;
                    }
                }
                if !repeat
                    && summit
                    && stage == 5
                    && !matches!(mode, "base" | "no_grain" | "no_process")
                {
                    continue;
                }
                let (n, width) = if display {
                    if stage == 4 {
                        (768, 10000.)
                    } else {
                        (896, 1000.)
                    }
                } else {
                    (192, e.planet.phys.spacing[stage - 2] * 192.)
                };
                e.world.extract.width_m = width;
                e.world.extract.height_m = width;
                let v = e.stripe(stage as u8, n, n, 0, n);
                let bytes: Vec<_> = v
                    .iter()
                    .flat_map(|x| {
                        [x.height(), x.v[0], x.v[1], x.v[2], x.v[3], x.v[4]]
                            .into_iter()
                            .flat_map(|a| a.to_le_bytes())
                    })
                    .collect();
                std::fs::write(format!("maps/{site}-{stage}-{mode}.raw"), bytes).unwrap();
                println!("{mode} {site} {stage} {width}");
            }
        }
    }
}
