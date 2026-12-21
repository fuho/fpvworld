//! Diagnostics on the native sphere. Areas are solid angles times R².
//! All rankings use actual vertices, including across poles and the map cut.
use planet_solvers::Planet;
use planet_topology::ico::Globe;
use serde_json::{json, Value};

#[derive(Default)]
struct Region {
    area: f64,
    volume: f64,
    site: usize,
    cells: usize,
}

fn regions(
    g: &Globe,
    r: f64,
    member: impl Fn(usize) -> bool,
    depth: impl Fn(usize) -> f32,
    linked: impl Fn(usize, usize) -> bool,
) -> Vec<Region> {
    let mut seen = vec![false; g.p.len()];
    let mut out = vec![];
    let mut stack = vec![];
    for start in 0..seen.len() {
        if seen[start] || !member(start) {
            continue;
        }
        stack.push(start);
        seen[start] = true;
        let mut b = Region {
            site: start,
            ..Region::default()
        };
        while let Some(i) = stack.pop() {
            let a = g.area[i] as f64 * r * r;
            b.area += a;
            b.cells += 1;
            b.volume += a * depth(i) as f64 / 1000.;
            if depth(i) > depth(b.site) {
                b.site = i
            }
            for j in g.near(i) {
                if !seen[j] && member(j) && linked(i, j) {
                    seen[j] = true;
                    stack.push(j);
                }
            }
        }
        out.push(b);
    }
    out.sort_by(|x, y| y.area.total_cmp(&x.area).then(x.site.cmp(&y.site)));
    out
}

fn root(parent: &mut [usize], mut i: usize) -> usize {
    while parent[i] != i {
        parent[i] = parent[parent[i]];
        i = parent[i];
    }
    i
}

// Sweep toward sea level. When two growing components meet at a saddle,
// the lower summit's prominence is fixed. Ties use a stable mesh ID.
// Reverse the sign for submerged depressions and their enclosing sills.
fn extrema(g: &Globe, z: &[f32], sign: f32) -> Vec<(usize, f32)> {
    let h = |i: usize| z[i] * sign;
    let mut order: Vec<_> = (0..z.len()).filter(|&i| h(i) > 0.).collect();
    let higher = |&i: &usize, &j: &usize| h(j).total_cmp(&h(i)).then(i.cmp(&j));
    order.sort_unstable_by(higher);
    let mut parent = vec![usize::MAX; z.len()];
    let mut prominence = vec![0.; z.len()];
    for &i in &order {
        parent[i] = i;
        let mut a = i;
        for j in g.near(i) {
            if parent[j] == usize::MAX {
                continue;
            }
            let mut b = root(&mut parent, j);
            if a == b {
                continue;
            }
            if higher(&a, &b).is_gt() {
                std::mem::swap(&mut a, &mut b);
            }
            parent[b] = a;
            prominence[b] = h(b) - h(i);
        }
    }
    order
        .into_iter()
        .filter_map(|i| {
            let p = if parent[i] == i { h(i) } else { prominence[i] };
            (p >= 100.).then_some((i, p))
        })
        .collect()
}

fn fraction(a: f64, b: f64) -> f64 {
    if b > 0. {
        100. * a / b
    } else {
        0.
    }
}
fn location(g: &Globe, i: usize) -> Value {
    let [lat, lon] = g.p[i].ll();
    json!({"lat":lat,"lon":lon})
}
fn features(
    g: &Globe,
    z: &[f32],
    points: &[(usize, f32)],
    accept: impl Fn(usize) -> bool,
) -> Vec<Value> {
    points
        .iter()
        .filter(|&&(i, _)| accept(i))
        .take(10)
        .map(|&(i, p)| json!({"at":location(g,i),"height":z[i],"prominence":p}))
        .collect()
}
fn histogram(values: impl Iterator<Item = f32>) -> [usize; 7] {
    let mut bins = [0; 7];
    for v in values {
        bins[[500., 1000., 2000., 3000., 4000., 6000.].partition_point(|&b| b <= v)] += 1;
    }
    bins
}

/// Common measurements for the relief reference and simulated surfaces.
/// A continent spans at least 1% of the sphere. Lakes on land are included
/// in their surrounding landmass, independent of the drainage resolution.
pub fn topography(g: &Globe, z: &[f32], radius: f64, slab: &[f32]) -> Value {
    assert_eq!(g.p.len(), z.len());
    let a = |i: usize| g.area[i] as f64 * radius * radius;
    let area: f64 = (0..z.len()).map(a).sum();
    let cell = (area / z.len() as f64).sqrt();
    let land = regions(g, radius, |i| z[i] > 0., |i| z[i], |_, _| true);
    let seas = regions(g, radius, |i| z[i] <= 0., |i| -z[i], |_, _| true);
    let land_area = land.iter().map(|b| b.area).sum::<f64>();
    let sea_area = seas.iter().map(|b| b.area).sum::<f64>();
    let continents = land.partition_point(|b| b.area >= area * 0.01);
    let islands = &land[continents..];
    let mut inland = vec![0u8; z.len()];
    let mut queue = std::collections::VecDeque::new();
    let mut heights = vec![];
    let mut low = 0.;
    let mut high = 0.;
    let mut shelf = 0.;
    let mut abyss = 0.;
    let mut deep = 0.;
    let mut coast = 0.;
    let mut cliffs = 0.;
    let mut edge_weight = 0.;
    let mut slope = 0.;
    let mut rugged = 0.;
    for (i, &v) in z.iter().enumerate() {
        if v > 0. {
            heights.push(i);
            if v < 500. {
                low += a(i);
            }
            if v > 3000. {
                high += a(i);
            }
            if g.near(i).any(|j| z[j] <= 0.) {
                inland[i] = 1;
                queue.push_back(i);
            }
        } else {
            deep -= v as f64 * a(i);
            if v >= -200. {
                shelf += a(i);
            }
            if v <= -6000. {
                abyss += a(i);
            }
        }
        for j in g.near(i).filter(|&j| j > i) {
            let span = (g.p[i] - g.p[j]).len() * radius;
            if (v > 0.) != (z[j] > 0.) {
                // Approximate barycentric dual edge, counting each cut once.
                coast += (a(i) + a(j)) / (3. * span);
                if (v - z[j]).abs() > 1500. {
                    cliffs += (a(i) + a(j)) / (3. * span);
                }
            } else if v > 0. {
                let grade = (v - z[j]).abs() as f64 / (span * 1000.);
                edge_weight += 1.;
                slope += grade;
                if grade > 0.02 {
                    rugged += 1.;
                }
            }
        }
    }
    // Approximate distance in rings. Use the same physical target at both mesh levels.
    let rings = (200. / cell).round().clamp(1., 254.) as u8;
    let mut coastal = 0.;
    while let Some(i) = queue.pop_front() {
        coastal += a(i);
        if inland[i] < rings {
            for j in g.near(i) {
                if z[j] > 0. && inland[j] == 0 {
                    inland[j] = inland[i] + 1;
                    queue.push_back(j);
                }
            }
        }
    }
    heights.sort_unstable_by(|&i, &j| z[i].total_cmp(&z[j]).then(i.cmp(&j)));
    let quantile = |p: f64| {
        let mut remaining = land_area * p;
        heights
            .iter()
            .find(|&&i| {
                remaining -= a(i);
                remaining <= 0.
            })
            .map(|&i| z[i])
    };
    let peaks = extrema(g, z, 1.);
    let lows = extrema(g, z, -1.);
    let near_slab = |i: usize| {
        let marked = |j: usize| slab.get(j).is_some_and(|&v| v >= 1.);
        marked(i) || g.near(i).any(marked)
    };
    let top: Vec<_> = land
        .iter()
        .take(10)
        .map(|b| json!({"at":location(g,b.site),"area":b.area,"height":z[b.site]}))
        .collect();
    let mut out = json!({
        "cells":z.len(),"cell_km":cell,"area":area,"land":land_area,"sea":sea_area,
        "land_pct":fraction(land_area,area),"continents":continents,"islands":islands.len(),
        "single_cell_islands":islands.iter().filter(|b|b.cells==1).count(),
        "island_pct":fraction(islands.iter().map(|b|b.area).sum(),land_area),
        "largest_pct":fraction(land.first().map_or(0.,|b|b.area),land_area),
        "landmasses":top,"seas":seas.len(),"main_sea_pct":fraction(seas.first().map_or(0.,|b|b.area),sea_area),
        "coast_km":coast,"coastal_pct":fraction(coastal,land_area),"cliff_pct":fraction(cliffs,coast),
        "shelf_pct":fraction(shelf,sea_area),"abyss_pct":fraction(abyss,sea_area),
        "mean_depth":(sea_area>0.).then(||deep/sea_area),
        "median":quantile(0.5),"p10":quantile(0.1),"p90":quantile(0.9),
        "mean_height":(land_area>0.).then(||land.iter().map(|b|b.volume).sum::<f64>()*1000./land_area),
        "low_pct":fraction(low,land_area),"high_pct":fraction(high,land_area),
        "mean_grade":fraction(slope,edge_weight),"rugged_pct":fraction(rugged,edge_weight)
    });
    out["summits"] = json!(features(g, z, &peaks, |_| true));
    out["depths"] = json!(features(g, z, &lows, |_| true));
    out["trenches"] = json!(features(g, z, &lows, near_slab));
    out["peak_bins"] = json!(histogram(peaks.iter().map(|&(i, _)| z[i])));
    out["peak_count"] = json!(peaks.len());
    out["major_peaks"] = json!(peaks.iter().filter(|x| x.1 >= 1000.).count());
    out["depressions"] = json!(lows.len());
    out
}

/// The completed drainage mesh is the only global snapshot with lake depths.
pub fn statistics(p: &Planet) -> Value {
    let g = &p.mesh;
    let r = p.phys.radius_km;
    let mut result = topography(g, &p.z, r, &p.slab);
    let wet = |i: usize| p.z[i] > 0. && p.lake[i] > 0.;
    // Match the drainage renderer's two-millimetre water-level tolerance.
    // Flooded cells on opposite sides of a step belong to different lakes.
    let level = |i: usize| p.z[i] + p.lake[i];
    let lakes = regions(
        g,
        r,
        wet,
        |i| p.lake[i],
        |i, j| (level(i) - level(j)).abs() < 0.002,
    );
    let roots = regions(
        g,
        r,
        |i| p.thickness[i] > 19.,
        |i| p.thickness[i],
        |_, _| true,
    );
    let ranked: Vec<_> = lakes
        .iter()
        .take(10)
        .map(|b| {
            json!({"at":location(g,b.site),
        "area":b.area,"volume":b.volume,"depth":p.lake[b.site],"closed":p.salt[b.site]})
        })
        .collect();
    let mut plates = [0.; 256];
    let mut frozen = 0.;
    let mut rain = 0.;
    let mut dry = 0.;
    let mut cold = 0.;
    let mut warmth = 0.;
    let mut thick = 0.;
    let mut discharge = 0f32;
    let mut speed = 0.;
    let mut humid = 0.;
    let mut channel = 0.;
    let mut mountain = 0.;
    let mut relief = 0.;
    for (i, &z) in p.z.iter().enumerate() {
        let a = g.area[i] as f64 * r * r;
        let id = p.plate[i] as usize;
        plates[id] += a;
        speed += p.plates[id].omega.cross(g.p[i]).len() * p.spin_per_myr * r * a;
        warmth += p.temp[i] as f64 * a;
        if p.thickness[i] > 19. {
            thick += a;
        }
        if z > 0. {
            relief += a;
            rain += p.rain[i] as f64 * a;
            if p.temp[i] < 0. {
                cold += a;
            }
            if p.rain[i] < 250. {
                dry += a;
            }
            if p.rain[i] > 2000. {
                humid += a;
            }
            if p.ice[i] > 1. {
                frozen += a;
            }
            if !wet(i) && p.q[i] > 100. {
                let j = p.receiver[i];
                channel += (g.p[i] - g.p[j]).len() * r;
            }
            if !wet(i) {
                discharge = discharge.max(p.q[i]);
            }
            if p.thickness[i] > 40. {
                mountain += a;
            }
        }
    }
    let area = plates.iter().sum::<f64>();
    result["lakes"] = json!(ranked);
    result["water"] = json!({
        "total_km3":p.water.total_m3/1e9,"ocean_km3":p.water.ocean_m3/1e9,
        "steam_km3":p.water.steam_m3/1e9,
        "lake_pct":fraction(p.water.lake_m3,p.water.total_m3),
        "geometry_error_pct":fraction((p.water.ocean_m3-result["mean_depth"].as_f64().unwrap_or(0.)*result["sea"].as_f64().unwrap_or(0.)*1e6).abs(),p.water.total_m3),
        "lake_count":lakes.len(),"lake_area":lakes.iter().map(|b|b.area).sum::<f64>(),
        "lake_volume":lakes.iter().map(|b|b.volume).sum::<f64>(),
        "closed":lakes.iter().filter(|b|p.salt[b.site]).count(),
        "deepest_lake":lakes.iter().map(|b|p.lake[b.site]).reduce(f32::max),
        "channel_km":channel,"peak_flow":discharge,
        "isolated_pct":fraction(p.water.enclosed_m3,p.water.ocean_m3),
        "ice_pct":fraction(p.water.land_ice_m3+p.water.snow_m3,p.water.total_m3),
        "drawdown":-p.lowstand
    });
    result["climate"] = json!({
        "mean_temp":warmth/area,"rain":(relief>0.).then(||rain/relief),
        "arid_pct":fraction(dry,relief),"humid_pct":fraction(humid,relief),
        "cold_pct":fraction(cold,relief),"icy_pct":fraction(frozen,relief)
    });
    result["tectonics"] = json!({
        "plates":plates.iter().filter(|&&a|a>0.).count(),
        "dominant_pct":fraction(plates.iter().copied().fold(0.,f64::max),area),
        "speed":speed/area,"splits":p.splits,"mergers":p.sutures,
        "thick_pct":fraction(thick,area),"mountain_pct":fraction(mountain,relief),
        "largest_thick_pct":fraction(roots.first().map_or(0.,|b|b.area),thick),
        "basin_age_myr":p.basin_age_myr,
        "max_root":p.history.max_root_km,"deep_pct":fraction(p.history.deep_crust_km3,p.continental_km3),
        "steps":p.history.transport_steps,"correction":p.history.remap_correction_m,
        "surface_change":p.history.mean_surface_change_m,"impacts":p.formation.strikes.len(),
        "magma_solid_myr":p.history.magma_solid_myr,
        "ocean_rainout_myr":p.history.ocean_rainout_myr,
        "tectonic_onset_myr":p.history.tectonic_onset_myr,
        "tectonic_regime":p.history.tectonic_regime,
        "craton_area_frac":p.history.craton_area_frac,
        "late_impacts":p.history.late_impacts,
        "core_progress":p.history.core_progress,
        "arc_growth_km3":p.history.arc_growth_km3,
        "fracture_area_frac":p.history.fracture_area_frac,
        "plumes":p.hotspots.len(),"age":p.history.age_myr
    });
    result
}

#[cfg(test)]
mod tests {
    use super::*;
    #[test]
    fn saddle_and_plateau_are_counted_once() {
        let g = Globe::new(3);
        let mut h = vec![-500.; g.p.len()];
        let l = 0;
        let mid = g.near(l).next().unwrap();
        let other = g
            .near(mid)
            .find(|&j| j != l && !g.near(l).any(|i| i == j))
            .unwrap();
        h[l] = 900.;
        h[mid] = 580.;
        h[other] = 700.;
        assert_eq!(extrema(&g, &h, 1.), vec![(l, 900.), (other, 120.)]);
        h[mid] = 700.;
        assert_eq!(extrema(&g, &h, 1.), vec![(l, 900.)]);
        let inverted: Vec<_> = h.iter().map(|v| -v).collect();
        assert_eq!(extrema(&g, &inverted, -1.), vec![(l, 900.)]);
    }
    #[test]
    fn wraps_the_date_line_and_handles_missing_domains() {
        let g = Globe::new(4);
        let mut h: Vec<_> =
            g.p.iter()
                .map(|v| if v.0 < -0.75 { 600. } else { -3000. })
                .collect();
        let s = topography(&g, &h, 6371., &[]);
        assert_eq!(s["continents"], 1);
        assert_eq!(s["islands"], 0);
        assert_eq!(s["peak_count"], 1);
        assert_eq!(s["trenches"], json!([]));
        assert_eq!(s["depths"].as_array().unwrap().len(), 1);
        h.fill(-2000.);
        let sea = topography(&g, &h, 6371., &[]);
        assert_eq!(sea["land_pct"], 0.);
        assert!(sea["median"].is_null());
        h.fill(200.);
        let land = topography(&g, &h, 6371., &[]);
        assert_eq!(land["seas"], 0);
        assert!(land["mean_depth"].is_null());
    }
    #[test]
    fn adjacent_lake_stages_are_distinct() {
        let g = Globe::new(3);
        let mut h = vec![0.; g.p.len()];
        let a = g.near(0).next().unwrap();
        let b = g.near(a).find(|&j| j != 0).unwrap();
        h[0] = 10.;
        h[a] = 10.001;
        h[b] = 100.;
        let lakes = regions(
            &g,
            6371.,
            |i| h[i] > 0.,
            |i| h[i],
            |i, j| (h[i] - h[j]).abs() < 0.002,
        );
        assert_eq!(lakes.len(), 2);
        assert_eq!(lakes.iter().map(|b| b.cells).sum::<usize>(), 3);
    }
    #[test]
    fn drainage_totals_are_stable() {
        let w = planet_core::World::parse(
            r#"{"schema_version":3,"master_seed":"atlas","overrides":{"planet.age_gyr":0.2}}"#,
        )
        .unwrap();
        let p = Planet::build(&w, true);
        let s = statistics(&p);
        assert_eq!(s, statistics(&p));
        let n: u64 = s["peak_bins"]
            .as_array()
            .unwrap()
            .iter()
            .map(|v| v.as_u64().unwrap())
            .sum();
        assert_eq!(n, s["peak_count"].as_u64().unwrap());
        assert_eq!(s["cells"], p.mesh.p.len());
        let lakes = s["lakes"].as_array().unwrap();
        assert!(!lakes.is_empty() && lakes.len() <= 10);
        assert!(lakes
            .windows(2)
            .all(|p| p[0]["area"].as_f64() >= p[1]["area"].as_f64()));
        let water: f64 = p
            .lake
            .iter()
            .enumerate()
            .filter(|(i, d)| p.z[*i] > 0. && **d > 0.)
            .map(|(i, d)| p.mesh.area[i] as f64 * p.phys.radius_km.powi(2) * (*d as f64) / 1000.)
            .sum();
        assert!((water / s["water"]["lake_volume"].as_f64().unwrap() - 1.).abs() < 1e-10);
    }
}
