//! V8 Milestone 4 32-world Earth audit across `docs/plates/seeds.txt`.
//! Default mode runs all 32 seeds at k=5 -> k=6 (preview=true, 4.54 Gyr).
//! Pass `--full` to run full-resolution k=7 -> k=8 (preview=false).
//! Filter seeds with `SEEDS=atlas` or comma-separated 1-based indices (`SEEDS=1,3,20`).
use libm::{acos, cos, sin, sqrt};
use planet_core::World;
use planet_solvers::{Planet, GLOBAL};
use std::collections::{BTreeMap, BTreeSet};

struct Row {
    seed: String,
    land_pct: f64,
    median_land_m: f64,
    low_500m_pct: f64,
    high_3000m_pct: f64,
    shelf_200m_pct: f64,
    lakes_pct: f64,
    humid_lakes_pct: f64,
    salt_lakes_pct: f64,
    straight_pct: f64,
    max_straight_km: f64,
    craton_pct: f64,
    fz_pct: f64,
    budget_err: f64,
    water_res: f64,
    mantle_err: f64,
    uphill: usize,
    bad_rank: usize,
    regime: u8,
}

fn print_diag_tectonics(seed: &str, preview: bool, p: &Planet) {
    let g = &p.mesh;
    let n = g.p.len();
    let total_area: f64 = g.area.iter().map(|&a| a as f64).sum();
    let mut land_area = 0.;
    let mut sea_area = 0.;
    let mut land_vals: Vec<(f32, f64)> = Vec::new();
    let mut ocean_bins = [0.0f64; 5]; // [0..-200, -200..-500, -500..-1000, -1000..-2000, <-2000]
    let mut thick_bins = [0.0f64; 5]; // [root<5 (<12), 5..12 (12..19), 12..25 (19..32), 25..38 (32..45), >38 (>45)]
    let mut coast_cells = 0usize;
    let mut coast_slab = 0usize;
    let mut land_stress_sum = 0.;
    for i in 0..n {
        let a = g.area[i] as f64;
        let z = p.z[i];
        let th = p.thickness[i];
        let tb = if th < 12. {
            0
        } else if th < 19. {
            1
        } else if th < 32. {
            2
        } else if th < 45. {
            3
        } else {
            4
        };
        thick_bins[tb] += a;
        if z > 0. {
            land_area += a;
            land_vals.push((z, a));
            land_stress_sum += p.stress[i].len() * a;
        } else {
            sea_area += a;
            let ob = if z >= -200. {
                0
            } else if z >= -500. {
                1
            } else if z >= -1000. {
                2
            } else if z >= -2000. {
                3
            } else {
                4
            };
            ocean_bins[ob] += a;
            if g.near(i).any(|j| p.z[j] > 0.) {
                coast_cells += 1;
                if p.slab[i] > 0. || g.near(i).any(|j| p.slab[j] > 0.) {
                    coast_slab += 1;
                }
            }
        }
    }
    land_vals.sort_unstable_by(|a, b| a.0.total_cmp(&b.0));
    let mut rem = land_area * 0.5;
    let median_land_m = land_vals
        .iter()
        .find(|&&(_, a)| {
            rem -= a;
            rem <= 0.
        })
        .map_or(0., |&(z, _)| z as f64);
    println!(
        "\n[DIAG pass0 tectonics] seed={seed} mode={} n={n}",
        if preview { "k=5" } else { "k=7" }
    );
    println!(
        "  land_pct={:.2}% median_land_m={median_land_m:.1} shelf_200m_pct={:.2}%",
        100. * land_area / total_area.max(1e-12),
        100. * ocean_bins[0] / sea_area.max(1e-12)
    );
    println!(
        "  ocean_depth(%sea): [0..-200]={:.2}% [-200..-500]={:.2}% [-500..-1000]={:.2}% [-1000..-2000]={:.2}% [<-2000]={:.2}%",
        100. * ocean_bins[0] / sea_area.max(1e-12),
        100. * ocean_bins[1] / sea_area.max(1e-12),
        100. * ocean_bins[2] / sea_area.max(1e-12),
        100. * ocean_bins[3] / sea_area.max(1e-12),
        100. * ocean_bins[4] / sea_area.max(1e-12),
    );
    println!(
        "  thickness(%globe): [<12]={:.2}% [12..19]={:.2}% [19..32]={:.2}% [32..45]={:.2}% [>45]={:.2}%",
        100. * thick_bins[0] / total_area.max(1e-12),
        100. * thick_bins[1] / total_area.max(1e-12),
        100. * thick_bins[2] / total_area.max(1e-12),
        100. * thick_bins[3] / total_area.max(1e-12),
        100. * thick_bins[4] / total_area.max(1e-12),
    );
    println!(
        "  coast_slab_frac={:.2}% ({coast_slab}/{coast_cells}) mean_land_stress={:.3}",
        100. * coast_slab as f64 / coast_cells.max(1) as f64,
        land_stress_sum / land_area.max(1e-12),
    );
}

fn print_diag_drainage(seed: &str, preview: bool, p: &Planet) {
    let g = &p.mesh;
    let n = g.p.len();
    let mut land_area = 0.;
    let mut sea_area = 0.;
    let mut ocean_bins = [0.0f64; 5];
    let mut land_bins = [0.0f64; 5]; // [0..200, 200..500, 500..1000, 1000..2000, >2000]
    let mut land_rain = 0.;
    let mut land_temp = 0.;
    let mut humid_area = 0.;
    let mut humid_rain = 0.;
    let mut humid_temp = 0.;
    let mut salt_area = 0.;
    let mut salt_rain = 0.;
    let mut salt_temp = 0.;
    let mut salt_interior_area = 0.;
    let mut salt_shore_area = 0.;
    let mut salt_depths = [0.0f64; 4]; // (0..10], (10..50], (50..180], >180
    let mut humid_depths = [0.0f64; 4];
    let mut salt_basins: BTreeMap<u32, (f64, f32, f64)> = BTreeMap::new(); // (area, max_lake, rain*area)
    let mut humid_basins: BTreeMap<u32, (f64, f32, f64)> = BTreeMap::new();

    for i in 0..n {
        let a = g.area[i] as f64;
        let z = p.z[i];
        if z <= 0. {
            sea_area += a;
            let ob = if z >= -200. {
                0
            } else if z >= -500. {
                1
            } else if z >= -1000. {
                2
            } else if z >= -2000. {
                3
            } else {
                4
            };
            ocean_bins[ob] += a;
            continue;
        }
        land_area += a;
        land_rain += p.rain[i] as f64 * a;
        land_temp += p.temp[i] as f64 * a;
        let lb = if z < 200. {
            0
        } else if z < 500. {
            1
        } else if z < 1000. {
            2
        } else if z < 2000. {
            3
        } else {
            4
        };
        land_bins[lb] += a;
        let lk = p.lake[i];
        if lk > 0. {
            let db = if lk <= 10. {
                0
            } else if lk <= 50. {
                1
            } else if lk <= 180. {
                2
            } else {
                3
            };
            if p.salt[i] {
                salt_area += a;
                salt_rain += p.rain[i] as f64 * a;
                salt_temp += p.temp[i] as f64 * a;
                salt_depths[db] += a;
                let has_dry_nb = g.near(i).any(|j| p.z[j] > 0. && p.lake[j] == 0.);
                if has_dry_nb {
                    salt_shore_area += a;
                } else {
                    salt_interior_area += a;
                }
                let e = salt_basins.entry(p.basin[i]).or_insert((0., 0., 0.));
                e.0 += a;
                if lk > e.1 {
                    e.1 = lk;
                }
                e.2 += p.rain[i] as f64 * a;
            } else {
                humid_area += a;
                humid_rain += p.rain[i] as f64 * a;
                humid_temp += p.temp[i] as f64 * a;
                humid_depths[db] += a;
                let e = humid_basins.entry(p.basin[i]).or_insert((0., 0., 0.));
                e.0 += a;
                if lk > e.1 {
                    e.1 = lk;
                }
                e.2 += p.rain[i] as f64 * a;
            }
        }
    }

    println!(
        "[DIAG pass3 drainage] seed={seed} mode={} n={n}",
        if preview { "k=5->6" } else { "k=7->8" }
    );
    println!(
        "  ocean_depth(%sea): [0..-200]={:.2}% [-200..-500]={:.2}% [-500..-1000]={:.2}% [-1000..-2000]={:.2}% [<-2000]={:.2}%",
        100. * ocean_bins[0] / sea_area.max(1e-12),
        100. * ocean_bins[1] / sea_area.max(1e-12),
        100. * ocean_bins[2] / sea_area.max(1e-12),
        100. * ocean_bins[3] / sea_area.max(1e-12),
        100. * ocean_bins[4] / sea_area.max(1e-12),
    );
    println!(
        "  land_elev(%land): [0..200]={:.2}% [200..500]={:.2}% [500..1000]={:.2}% [1000..2000]={:.2}% [>2000]={:.2}%",
        100. * land_bins[0] / land_area.max(1e-12),
        100. * land_bins[1] / land_area.max(1e-12),
        100. * land_bins[2] / land_area.max(1e-12),
        100. * land_bins[3] / land_area.max(1e-12),
        100. * land_bins[4] / land_area.max(1e-12),
    );
    println!(
        "  climate: all_land(rain={:.0}mm, temp={:.1}C) humid(rain={:.0}mm, temp={:.1}C) salt(rain={:.0}mm, temp={:.1}C)",
        land_rain / land_area.max(1e-12),
        land_temp / land_area.max(1e-12),
        humid_rain / humid_area.max(1e-12),
        humid_temp / humid_area.max(1e-12),
        salt_rain / salt_area.max(1e-12),
        salt_temp / salt_area.max(1e-12),
    );
    println!(
        "  salt: total={:.2}% basins={} interior_frac={:.2}% shore_frac={:.2}% depths(%land): (0..10]={:.2}% (10..50]={:.2}% (50..180]={:.2}% >180={:.2}%",
        100. * salt_area / land_area.max(1e-12),
        salt_basins.len(),
        100. * salt_interior_area / salt_area.max(1e-12),
        100. * salt_shore_area / salt_area.max(1e-12),
        100. * salt_depths[0] / land_area.max(1e-12),
        100. * salt_depths[1] / land_area.max(1e-12),
        100. * salt_depths[2] / land_area.max(1e-12),
        100. * salt_depths[3] / land_area.max(1e-12),
    );
    let mut salt_top: Vec<_> = salt_basins.into_iter().collect();
    salt_top.sort_by(|a, b| b.1 .0.total_cmp(&a.1 .0));
    let s_str: Vec<String> = salt_top
        .iter()
        .take(5)
        .map(|(id, (a, mx, r))| {
            format!(
                "b{id}:{:.2}%/max={mx:.0}m/rain={:.0}mm",
                100. * a / land_area.max(1e-12),
                r / a.max(1e-12)
            )
        })
        .collect();
    println!("  salt_top5: {}", s_str.join(", "));
    println!(
        "  humid: total={:.2}% basins={} depths(%land): (0..10]={:.2}% (10..50]={:.2}% (50..180]={:.2}% >180={:.2}%",
        100. * humid_area / land_area.max(1e-12),
        humid_basins.len(),
        100. * humid_depths[0] / land_area.max(1e-12),
        100. * humid_depths[1] / land_area.max(1e-12),
        100. * humid_depths[2] / land_area.max(1e-12),
        100. * humid_depths[3] / land_area.max(1e-12),
    );
    let mut humid_top: Vec<_> = humid_basins.into_iter().collect();
    humid_top.sort_by(|a, b| b.1 .0.total_cmp(&a.1 .0));
    let h_str: Vec<String> = humid_top
        .iter()
        .take(5)
        .map(|(id, (a, mx, r))| {
            format!(
                "b{id}:{:.2}%/max={mx:.0}m/rain={:.0}mm",
                100. * a / land_area.max(1e-12),
                r / a.max(1e-12)
            )
        })
        .collect();
    println!("  humid_top5: {}", h_str.join(", "));
}

fn run_seed(seed: &str, preview: bool, diag: bool) -> Row {
    let mut w = World::parse(r#"{"schema_version":3,"master_seed":"atlas"}"#).unwrap();
    w.master_seed = seed.into();
    let mut p = Planet::new(&w, preview);
    for (idx, pass) in GLOBAL.iter().enumerate() {
        (pass.solve)(&w, &mut p);
        if diag && idx == 0 {
            print_diag_tectonics(seed, preview, &p);
        }
        if diag && idx == 3 {
            print_diag_drainage(seed, preview, &p);
        }
    }
    let g = &p.mesh;
    let n = g.p.len();
    let total_area: f64 = g.area.iter().map(|&a| a as f64).sum();
    let mut land_area = 0.;
    let mut sea_area = 0.;
    let mut low_area = 0.;
    let mut high_area = 0.;
    let mut shelf_area = 0.;
    let mut lake_area = 0.;
    let mut humid_lake_area = 0.;
    let mut salt_lake_area = 0.;
    let mut land_vals: Vec<(f32, f64)> = Vec::new();
    let mut uphill = 0usize;
    let mut bad_rank = 0usize;
    let cos5 = cos(5.0_f64.to_radians());
    let _ = (acos(1.0), sin(0.0));

    for i in 0..n {
        let a = g.area[i] as f64;
        let z = p.z[i];
        if z > 0. {
            land_area += a;
            land_vals.push((z, a));
            if z < 500. {
                low_area += a;
            }
            if z > 3000. {
                high_area += a;
            }
            if p.lake[i] > 0. {
                lake_area += a;
                if p.salt[i] {
                    salt_lake_area += a;
                } else {
                    humid_lake_area += a;
                }
            }
        } else {
            sea_area += a;
            if z >= -200. {
                shelf_area += a;
            }
        }
        let j = p.receiver[i];
        if j != i {
            if p.drainage_rank[i] <= p.drainage_rank[j] {
                bad_rank += 1;
            }
            let hi = p.z[i] + p.lake[i];
            let hj = p.z[j] + p.lake[j];
            if hi + 0.002 < hj {
                uphill += 1;
            }
        }
    }
    land_vals.sort_unstable_by(|a, b| a.0.total_cmp(&b.0));
    let mut rem = land_area * 0.5;
    let median_land_m = land_vals
        .iter()
        .find(|&&(_, a)| {
            rem -= a;
            rem <= 0.
        })
        .map_or(0., |&(z, _)| z as f64);

    // Measure straight continuation (<5 deg turn) across flowing exposed land edges (q >= 250).
    let mut flow_edges = 0usize;
    let mut straight_edges = 0usize;
    let mut chain_len = vec![0.0f64; n];
    let mut is_active = vec![false; n];
    let mut dir_vec = vec![planet_math::V::default(); n];
    let mut edge_km = vec![0.0f64; n];
    for i in 0..n {
        let j = p.receiver[i];
        if j != i && p.z[i] > 0. && p.z[j] > 0. && p.lake[i] == 0. && p.q[i] >= 250. {
            let d = g.p[j] - g.p[i];
            let len = d.len();
            if len > 0. {
                is_active[i] = true;
                dir_vec[i] = d * (1. / len);
                edge_km[i] = len * p.phys.radius_km;
            }
        }
    }
    let mut is_straight = vec![false; n];
    for i in 0..n {
        if !is_active[i] {
            continue;
        }
        flow_edges += 1;
        let j = p.receiver[i];
        if is_active[j] && dir_vec[i].dot(dir_vec[j]) > cos5 {
            is_straight[i] = true;
            straight_edges += 1;
        }
    }
    let mut order: Vec<usize> = (0..n).filter(|&i| is_active[i]).collect();
    order.sort_unstable_by_key(|&i| p.drainage_rank[i]);
    let mut max_straight_km = 0.0f64;
    for i in order {
        let j = p.receiver[i];
        chain_len[i] = if is_straight[i] {
            edge_km[i] + chain_len[j]
        } else {
            edge_km[i]
        };
        if chain_len[i] > max_straight_km {
            max_straight_km = chain_len[i];
        }
    }

    let h = &p.history;
    let input_vol = h.craton_growth_km3 + h.arc_growth_km3;
    let total_vol = p.continental_km3 + h.recycled_km3;
    let budget_err = if input_vol > 0. {
        (input_vol / total_vol - 1.).abs()
    } else {
        0.
    };
    let _ = sqrt(1.0);
    Row {
        seed: seed.into(),
        land_pct: 100. * land_area / total_area.max(1e-12),
        median_land_m,
        low_500m_pct: 100. * low_area / land_area.max(1e-12),
        high_3000m_pct: 100. * high_area / land_area.max(1e-12),
        shelf_200m_pct: 100. * shelf_area / sea_area.max(1e-12),
        lakes_pct: 100. * lake_area / land_area.max(1e-12),
        humid_lakes_pct: 100. * humid_lake_area / land_area.max(1e-12),
        salt_lakes_pct: 100. * salt_lake_area / land_area.max(1e-12),
        straight_pct: if flow_edges > 0 {
            100. * straight_edges as f64 / flow_edges as f64
        } else {
            0.
        },
        max_straight_km,
        craton_pct: 100. * h.craton_area_frac,
        fz_pct: 100. * h.fracture_area_frac,
        budget_err,
        water_res: h.water_residual,
        mantle_err: h.mantle.max_relative_error,
        uphill,
        bad_rank,
        regime: h.tectonic_regime,
    }
}

fn stats(vals: &mut [f64]) -> (f64, f64, f64) {
    vals.sort_by(f64::total_cmp);
    let n = vals.len();
    let med = if n % 2 == 1 {
        vals[n / 2]
    } else {
        0.5 * (vals[n / 2 - 1] + vals[n / 2])
    };
    (vals[0], med, vals[n - 1])
}

fn main() {
    let full = std::env::args().any(|a| a == "--full");
    let diag = std::env::args().any(|a| a == "--diag");
    let preview = !full;
    let list = include_str!("../../../docs/plates/seeds.txt");
    let filter = std::env::var("SEEDS").unwrap_or_default();
    let mut seeds: Vec<String> = Vec::new();
    if !filter.is_empty() {
        let wanted: BTreeSet<&str> = filter.split(',').map(str::trim).collect();
        for tok in wanted {
            if let Ok(idx) = tok.parse::<usize>() {
                if let Some(s) = list.lines().nth(idx.saturating_sub(1)) {
                    seeds.push(s.to_string());
                }
            } else if !tok.is_empty() {
                seeds.push(tok.to_string());
            }
        }
    } else if full {
        seeds.push("atlas".into());
    } else {
        seeds.extend(list.lines().map(str::to_string));
    }

    let threads = std::thread::available_parallelism()
        .map(|n| n.get())
        .unwrap_or(4)
        .min(seeds.len().max(1));
    let mut rows: Vec<Row> = Vec::with_capacity(seeds.len());
    std::thread::scope(|s| {
        let chunk = seeds.len().div_ceil(threads);
        let handles: Vec<_> = seeds
            .chunks(chunk)
            .map(|slice| {
                s.spawn(move || {
                    slice
                        .iter()
                        .map(|seed| run_seed(seed, preview, diag))
                        .collect::<Vec<_>>()
                })
            })
            .collect();
        for h in handles {
            rows.extend(h.join().unwrap());
        }
    });

    println!(
        "seed,land_pct,median_land_m,low_500m_pct,high_3000m_pct,shelf_200m_pct,lakes_pct,straight_pct,max_straight_km,craton_pct,fz_pct,budget_err,water_res,mantle_err,uphill,bad_rank,regime"
    );
    for r in &rows {
        println!(
            "{},{:.2},{:.1},{:.2},{:.2},{:.2},{:.2},{:.2},{:.1},{:.2},{:.2},{:.2e},{:.2e},{:.2e},{},{},{}",
            r.seed,
            r.land_pct,
            r.median_land_m,
            r.low_500m_pct,
            r.high_3000m_pct,
            r.shelf_200m_pct,
            r.lakes_pct,
            r.straight_pct,
            r.max_straight_km,
            r.craton_pct,
            r.fz_pct,
            r.budget_err,
            r.water_res,
            r.mantle_err,
            r.uphill,
            r.bad_rank,
            r.regime
        );
    }

    let mut land: Vec<_> = rows.iter().map(|r| r.land_pct).collect();
    let mut med_z: Vec<_> = rows.iter().map(|r| r.median_land_m).collect();
    let mut low: Vec<_> = rows.iter().map(|r| r.low_500m_pct).collect();
    let mut shelf: Vec<_> = rows.iter().map(|r| r.shelf_200m_pct).collect();
    let mut lakes: Vec<_> = rows.iter().map(|r| r.lakes_pct).collect();
    let mut humid_lakes: Vec<_> = rows.iter().map(|r| r.humid_lakes_pct).collect();
    let mut salt_lakes: Vec<_> = rows.iter().map(|r| r.salt_lakes_pct).collect();
    let mut straight: Vec<_> = rows.iter().map(|r| r.straight_pct).collect();
    let mut max_st: Vec<_> = rows.iter().map(|r| r.max_straight_km).collect();
    let mut craton: Vec<_> = rows.iter().map(|r| r.craton_pct).collect();
    let max_budget = rows.iter().map(|r| r.budget_err).fold(0., f64::max);
    let max_water = rows.iter().map(|r| r.water_res).fold(0., f64::max);
    let max_mantle = rows.iter().map(|r| r.mantle_err).fold(0., f64::max);
    let sum_uphill: usize = rows.iter().map(|r| r.uphill).sum();
    let sum_rank: usize = rows.iter().map(|r| r.bad_rank).sum();
    let mobile = rows.iter().filter(|r| r.regime == 3).count();

    println!(
        "\nSUMMARY ({} worlds, mode={}):",
        rows.len(),
        if full {
            "full k=7->8"
        } else {
            "preview k=5->6"
        }
    );
    for (name, v) in [
        ("land_pct", stats(&mut land)),
        ("median_land_m", stats(&mut med_z)),
        ("low_500m_pct", stats(&mut low)),
        ("shelf_200m_pct", stats(&mut shelf)),
        ("lakes_pct", stats(&mut lakes)),
        ("humid_lakes_pct", stats(&mut humid_lakes)),
        ("salt_lakes_pct", stats(&mut salt_lakes)),
        ("straight_pct", stats(&mut straight)),
        ("max_straight_km", stats(&mut max_st)),
        ("craton_pct", stats(&mut craton)),
    ] {
        println!(
            "  {name:16} min={:8.2}  med={:8.2}  max={:8.2}",
            v.0, v.1, v.2
        );
    }
    println!(
        "  max_budget_err={max_budget:.2e}  max_water_res={max_water:.2e}  max_mantle_err={max_mantle:.2e}"
    );
    println!(
        "  uphill={sum_uphill}  bad_rank={sum_rank}  mobile_lid={mobile}/{}",
        rows.len()
    );
}
