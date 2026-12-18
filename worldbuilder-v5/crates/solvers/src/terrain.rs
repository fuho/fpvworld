use crate::{
    flood::{priority, Flow},
    tile::*,
    Pass,
};
use libm::{cosf, expf, powf, sinf, sqrtf, tanf};
use planet_core::*;
use planet_math::*;
pub const LOCAL: [Pass<TileData>; 4] = [
    Pass {
        index: 5,
        input: &["drainage", "ice"],
        output: &["watershed"],
        solve: watershed,
    },
    Pass {
        index: 6,
        input: &["watershed", "geology"],
        output: &["regional"],
        solve: regional,
    },
    Pass {
        index: 7,
        input: &["regional", "climate"],
        output: &["meso"],
        solve: meso,
    },
    Pass {
        index: 8,
        input: &["meso", "climate"],
        output: &["ecology"],
        solve: detail,
    },
];
fn clamp(v: f32) -> f32 {
    v.clamp(0., 1.)
}
fn offsets(n: usize) -> [isize; 8] {
    let a = n as isize;
    [-1, 1, -a, a, -a - 1, -a + 1, a - 1, a + 1]
}
fn route(t: &mut TileData, sea: f32, d8: bool) -> Flow {
    let n = t.side;
    let z: Vec<_> = (0..n * n).map(|i| t.z(i)).collect();
    let edge = |i: usize| i < n || i >= n * n - n || i.is_multiple_of(n) || i % n == n - 1;
    let flow = priority(
        &z,
        |i| edge(i) || z[i] < sea,
        |i| {
            offsets(n)
                .into_iter()
                .map(move |d| i.wrapping_add_signed(d))
                .filter(move |&j| j < n * n && (j % n).abs_diff(i % n) <= 1)
        },
    );
    let mut q = vec![0.; n * n];
    for &i in flow.order.iter().rev() {
        let j = flow.receiver[i];
        if edge(i) || z[i] <= sea {
            continue;
        }
        let met = t.metric(i);
        q[i] += t.climate[i].rain * met.area as f32 * 1.4e-11;
        // Parent discharge at inflow is a boundary value, not additional rainfall.
        if i % n == 1 || i % n == n - 2 || i / n == 1 || i / n == n - 2 {
            q[i] = q[i].max(t.guide[i] * 0.22)
        }
        // Carbonate conduits take a share of surface flow into the aquifer.
        if t.material(i).id == 3 && t.climate[i].rain > 350. {
            let fraction = clamp(t.climate[i].rain / 2600.);
            q[i] *= 1. - fraction;
            t.guide[i] *= 1. - fraction;
            if flow.line[i] > z[i] {
                t.values[B][i] -= t.dx * 0.036 * fraction;
            }
        }
        let mut sum = 0.;
        let mut weights = [0.; 8];
        for (k, d) in offsets(n).into_iter().enumerate() {
            let l = i.wrapping_add_signed(d);
            let dist = met.dist(
                (l % n) as f64 - (i % n) as f64,
                (l / n) as f64 - (i / n) as f64,
            ) as f32;
            weights[k] = ((flow.line[i] - flow.line[l]) / dist).max(0.);
            sum += weights[k];
        }
        if q[i] > 4. && i != j {
            // Concentrate established channels on the continuous spill graph.
            q[j] += q[i]
        } else if d8 && sum > 0. {
            let k = (0..8)
                .max_by(|&a, &b| weights[a].total_cmp(&weights[b]))
                .unwrap();
            q[i.wrapping_add_signed(offsets(n)[k])] += q[i]
        } else if sum > 0. {
            for (k, d) in offsets(n).into_iter().enumerate() {
                q[i.wrapping_add_signed(d)] += q[i] * weights[k] / sum
            }
        } else if j != i {
            q[j] += q[i]
        }
        // Effective relief below the spill point after sediment infill.
        // Small closed hollows disappear as alluvium accumulates. Deep
        // depressions, unlike ephemeral runoff, can support standing water.
        let depth = (flow.line[i] - z[i]).max(0.);
        let infill = (t.dx * 0.095).min(depth);
        t.values[S][i] += infill;
        t.values[WATER][i] = if t.material(i).id == 3 && t.climate[i].rain > 350. {
            0.
        } else {
            (depth - infill).max(0.)
        };
        if z[i] < 0. {
            t.values[WATER][i] = (-t.z(i)).max(0.);
        }
    }
    t.values[FLOW] = q;
    flow
}
fn watershed(w: &World, t: &mut TileData) {
    let bias = w.get("watershed.bias") as f32;
    let evaporation = w.get("watershed.evaporation") as f32;
    for i in t.inside() {
        let [u, v] = t.climate[i].wind;
        let (x, y, _) = t.slope(i);
        t.climate[i].rain *= (1. + (u * x + v * y) * 2. / t.dx).clamp(0.35, 2.);
        t.guide[i] *= bias;
    }
    let f = route(t, 0., w.solver(5) == ALTERNATES[5]);
    if let Some(send) = t.observer {
        send(2, 1, t)
    }
    for i in t.inside() {
        if t.z(i) > 0. && f.line[i] > t.z(i) {
            let loss =
                evaporation * t.metric(i).area as f32 * (0.15 + 0.07 * t.climate[i].temp.max(0.))
                    / 31557600.;
            t.values[WATER][i] *= clamp(t.values[FLOW][i] / loss.max(1e-8));
        }
    }
}
// Excavate broad sliding beds and pluck the concave side of a
// freeze-thaw headwall. Adjacent cirques leave a narrow shared divide.
// Transfer all debris to a lateral margin or down-glacier runout.
fn quarry(t: &mut TileData, ice: &[f32], slide: &[f32], strength: f32) {
    let n = t.side;
    let mut till = vec![0.; n * n];
    let mut cut = vec![0.; n * n];
    for i in t.inside() {
        if ice[i] < 2. || t.z(i) < t.low - 500. {
            continue;
        }
        let near = [i - 1, i + 1, i - n, i + n];
        let lip = near.iter().map(|&j| t.z(j) - t.z(i)).fold(0., f32::max);
        let thaw = clamp(1. - t.climate[i].temp.abs() / 15.);
        let head = thaw * lip.min(t.dx) * 0.14;
        let basal =
            clamp(ice[i] / 95.) * (0.036 * t.dx + 0.12 * slide[i] + 0.05 * t.climate[i].velocity);
        // Unloading returns part of the depression as elastic rebound.
        let rebound = 0.24 * clamp((t.climate[i].temp + 3.) / 8.);
        let amount = strength * (basal + head).min(0.38 * t.dx) * (1. - rebound);
        cut[i] = amount;
        let mut j = i;
        for _ in 0..10 {
            if j % n == 0 || j % n == n - 1 || j < n || j >= n * n - n || ice[j] < 2. {
                break;
            }
            let k = [j - 1, j + 1, j - n, j + n]
                .into_iter()
                .min_by(|&a, &b| (ice[a] + t.z(a)).total_cmp(&(ice[b] + t.z(b))))
                .unwrap();
            if ice[k] + t.z(k) >= ice[j] + t.z(j) {
                break;
            }
            j = k;
        }
        let side = near
            .into_iter()
            .min_by(|&a, &b| ice[a].total_cmp(&ice[b]))
            .unwrap();
        let lateral = amount * 0.38 * clamp(1. - ice[side] / ice[i]);
        till[side] += lateral;
        // Transport trapped beneath the ice to the edge of the resolved
        // flow path, spreading the load rather than stacking it in a pit.
        if j == i {
            j = side
        }
        till[j] += amount - lateral;
    }
    for i in 0..n * n {
        t.values[B][i] -= cut[i];
        t.values[S][i] += till[i]
    }
}

fn delta(t: &mut TileData, i: usize, j: usize, q: f32) {
    let n = t.side as isize;
    let (u, v) = (
        (j as isize % n) - (i as isize % n),
        (j as isize / n) - (i as isize / n),
    );
    for r in 1..=7 {
        let spread = r / 2;
        for b in -spread..=spread {
            let x = i as isize % n + u * r - v * b;
            let y = i as isize / n + v * r + u * b;
            if x < 0 || y < 0 || x >= n || y >= n {
                continue;
            }
            let k = (y * n + x) as usize;
            if t.z(k) < 0. {
                t.values[S][k] += libm::log1pf(q) * 0.058 * t.dx * (1. - r as f32 / 8.)
                    / (1. + 0.5 * b.abs() as f32);
            }
        }
    }
}
fn retreat(k: f32, drop: f32, dx: f32) -> f32 {
    let weak = clamp((k - 0.4) * 1.5);
    weak * drop.min(dx * 0.6) * 0.095
}
fn regional(w: &World, t: &mut TileData) {
    let n = t.side;
    let strength = w.get("regional.glacial_strength") as f32;
    let mut ice: Vec<_> = t.climate.iter().map(|c| c.ice).collect();
    let mut slide = vec![0.; n * n];
    let uplift = w.get("regional.uplift") as f32;
    let waves = w.get("regional.wave_energy") as f32;
    let lowstand = w.get("regional.lowstand") as f32;
    for pass in 0..4 {
        let mut next = ice.clone();
        for i in t.inside() {
            if ice[i] < 1. {
                continue;
            }
            let h = ice[i] + t.z(i);
            for j in [i - 1, i + 1, i - n, i + n] {
                let slope = ((h - t.z(j) - ice[j]) / t.dx).max(0.);
                let flux =
                    (powf(ice[i] / 500., 5.) * slope * slope * slope * 65.).min(ice[i] * 0.18);
                next[i] -= flux;
                next[j] += flux;
                slide[i] += flux;
            }
        }
        // Apply surface mass balance only after all neighbours sent ice.
        // Mixing these operations made melt depend on traversal order.
        for i in t.inside() {
            if next[i] > 0. {
                next[i] = (next[i] - t.climate[i].temp * 0.25).max(0.);
            }
        }
        quarry(t, &next, &slide, strength);
        ice = next;
        for i in t.inside() {
            t.values[B][i] += uplift * (t.z(i) / 1400.).clamp(0., 2.) * 1.6;
            slide[i] = 0.;
            if t.z(i) < 0. {
                t.values[WATER][i] = (t.low - t.z(i)).max(0.);
            }
        }
        if let Some(send) = t.observer {
            send(3, pass + 1, t)
        }
    }
    let (m, k, p) = (
        w.get("fluvial.stream_m") as f32,
        w.get("regional.erosion_k") as f32,
        w.get("fluvial.stream_n") as f32,
    );
    for (phase, sea) in [t.low, 0.].into_iter().enumerate() {
        let duration = if phase == 0 { lowstand } else { 1. - lowstand };
        let f = route(t, sea, false);
        for iter in 0..4 {
            for &i in &f.order {
                let j = f.receiver[i];
                if i == j {
                    continue;
                }
                let down = t.z(j).max(sea);
                let diff = (t.z(i) - down).max(0.);
                let material = t.material(i).k as f32;
                let rate = k
                    * material
                    * material
                    * powf(t.values[FLOW][i].max(0.), m)
                    * 0.0325
                    * duration
                    * powf((diff / t.dx).max(0.01), p - 1.);
                t.values[B][i] -=
                    (diff * rate / (1. + rate)).min(t.dx * 1.25) + retreat(material, diff, t.dx);
                if phase == 1 && iter == 3 && down == 0. && t.z(i) > 0. && t.values[FLOW][i] > 10. {
                    delta(t, i, j, t.values[FLOW][i])
                }
            }
            let datum = if phase == 0 {
                sea
            } else {
                t.low * (3 - iter) as f32 / 4.
            };
            for i in t.inside() {
                if t.z(i) < 0. {
                    t.values[WATER][i] = (datum - t.z(i)).max(0.);
                }
            }
            if let Some(send) = t.observer {
                send(3, 5 + phase * 4 + iter, t)
            }
        }
    }
    let h: Vec<_> = (0..n * n).map(|i| t.z(i)).collect();
    for i in t.inside() {
        if h[i].abs() < t.dx * 1.4 {
            let [u, v] = t.climate[i].wind;
            let mut fetch = 0.;
            for k in 1..=16 {
                let x = (i % n) as i32 - libm::roundf(u * k as f32) as i32;
                let y = (i / n) as i32 - libm::roundf(v * k as f32) as i32;
                if x < 0
                    || y < 0
                    || x >= n as i32
                    || y >= n as i32
                    || h[y as usize * n + x as usize] > 0.
                {
                    break;
                }
                fetch += 1. / 16.;
            }
            let beach = expf(-h[i].abs() / t.dx);
            t.values[B][i] -= waves * fetch * beach * t.material(i).k as f32 * t.dx * 0.24;
            t.values[S][i] += beach * (1. - fetch) * 0.06 * t.dx
                + waves * fetch * t.dx * 0.23 * expf(-((h[i] / t.dx + 0.13) * 14.).powi(2));
        }
        t.values[WATER][i] = (-t.z(i)).max(if t.z(i) > 0. { t.values[WATER][i] } else { 0. });
    }
}
fn meso(w: &World, t: &mut TileData) {
    let freq = w.get("meso.catastrophe_freq");
    let hydraulics = w.get("meso.hydraulics") as f32;
    let dune = w.get("meso.wind") as f32;
    let s = w.rng(4, &t.id.key());
    let flood = if rand(s, 0) < freq {
        4. + 2. * rand(s, 1) as f32
    } else {
        1.
    };
    let quake = rand(s, 2) < freq;
    let n = t.side;
    for i in t.inside() {
        let c = t.climate[i];
        let slope = t.slope(i).2;
        t.values[BIO][i] = clamp(c.rain / 1100.) * clamp((c.temp + 6.) / 19.) * clamp(1. - slope);
        t.values[FLOW][i] = t.guide[i];
        t.values[WATER][i] =
            t.values[WATER][i].max((libm::log1pf(t.guide[i]) * 0.35 - 0.18).max(0.));
        if quake && c.stress > 0. && slope > 0.85 * tanf(t.material(i).angle.to_radians() as f32) {
            let depth = t.dx * 0.15;
            let mut toe = i;
            for _ in 0..8 {
                if toe < n || toe >= n * n - n || toe % n == 0 || toe % n == n - 1 {
                    break;
                }
                let j = [toe - 1, toe + 1, toe - n, toe + n]
                    .into_iter()
                    .min_by(|&a, &b| t.z(a).total_cmp(&t.z(b)))
                    .unwrap();
                if t.z(j) >= t.z(toe) {
                    break;
                }
                toe = j;
            }
            t.values[S][toe] += depth;
            t.flags[toe] |= 8;
            t.values[B][i] -= depth;
        }
    }
    let mut pipes = vec![[0.; 4]; n * n];
    let mut load = vec![0.; n * n];
    for i in t.inside() {
        if i % n == 1 || i % n == n - 2 || i / n == 1 || i / n == n - 2 {
            load[i] = t.guide[i] * 0.00006 * (1. - t.values[BIO][i]);
        }
    }
    let angle = w.get("meso.talus_angle_deg") as f32;
    for pass in 0..if t.preview {
        3
    } else if w.solver(7) == ALTERNATES[7] {
        18
    } else {
        12
    } {
        let mut water = t.values[WATER].clone();
        let mut sediment = load.clone();
        let mut soil = t.values[S].clone();
        let mut bed = t.values[B].clone();
        for i in t.inside() {
            if t.z(i) < -1. {
                continue;
            }
            // Replenish incoming alluvium from the shared parent lattice at
            // each substep, tapering to zero before the active core.
            let margin = (i % n).min(n - 1 - i % n).min(i / n).min(n - 1 - i / n);
            let blend = clamp(1. - margin as f32 / t.apron.max(1) as f32);
            let inflow = blend * t.guide[i].min(500.) * 0.00012;
            sediment[i] += inflow * (0.01 + t.values[S][i].min(2.) * 0.02);
            let input = if pass == 1 { flood } else { 1. };
            let rainfall = 0.002 * (t.climate[i].rain / 1000.).clamp(0., 4.);
            let h = t.values[WATER][i] + inflow + rainfall + (t.guide[i] * input * 0.0004).min(0.5);
            let mut sum = 0.;
            let neighbors = [i - 1, i + 1, i - n, i + n];
            for (k, j) in neighbors.into_iter().enumerate() {
                let dh = t.z(i) + h - t.z(j) - t.values[WATER][j];
                let f = (pipes[i][k] * 0.7 + dh * t.gravity * 0.18).max(0.);
                pipes[i][k] = f;
                sum += f
            }
            let scale = (h / sum.max(1e-8)).min(1.);
            let speed = sum * scale / h.max(1e-8);
            let slope = t.slope(i).2;
            let rock = t.material(i);
            let cap = hydraulics * t.gravity * slope / sqrtf(1. + slope * slope) * speed * h * 0.48;
            let change = (cap - load[i]) * 0.36;
            let loose = change.min(t.values[S][i]);
            let hard = (change - loose) * rock.k as f32 * expf(-3. * t.values[BIO][i]) * 0.32;
            soil[i] -= loose;
            bed[i] -= hard;
            sediment[i] += loose + hard;
            water[i] += h - t.values[WATER][i];
            for (k, j) in neighbors.into_iter().enumerate() {
                let flux = pipes[i][k] * scale;
                pipes[i][k] = flux;
                water[i] -= flux;
                water[j] += flux;
                let mass = (load[i] + loose + hard).max(0.) * flux / h.max(1e-8);
                sediment[i] -= mass;
                sediment[j] += mass;
            }
            let arid = t.values[BIO][i] < 0.15 && t.climate[i].rain < 500.;
            let critical = if arid {
                angle
            } else {
                rock.angle as f32 + angle - 33.
            };
            let j = *neighbors
                .iter()
                .min_by(|&&a, &&b| t.z(a).total_cmp(&t.z(b)))
                .unwrap();
            let excess =
                (t.z(i) - t.z(j) - t.dx * tanf(critical.clamp(1., 89.).to_radians())).max(0.);
            let move_soil = (excess * 0.2).min((t.values[S][i] - loose).max(0.) * 0.5);
            let weather = excess * 0.018;
            bed[i] -= weather;
            soil[i] -= move_soil;
            soil[j] += move_soil + weather;
            if excess > 0. {
                t.flags[j] |= 8
            }
            if arid {
                let [u, v] = t.climate[i].wind;
                let j = if u.abs() > v.abs() {
                    if u > 0. {
                        i + 1
                    } else {
                        i - 1
                    }
                } else if v > 0. {
                    i + n
                } else {
                    i - n
                };
                let sand = (dune * t.density * 0.04).min((t.values[S][i] - loose).max(0.) * 0.25);
                soil[i] -= sand;
                soil[j] += sand;
            }
        }
        for i in t.inside() {
            water[i] = water[i].max(0.) * 0.97;
            sediment[i] = sediment[i].max(0.);
            bed[i] += 0.00055 * (t.anchor[i] - bed[i] - soil[i]).clamp(-t.dx, t.dx);
        }
        t.values[WATER] = water;
        t.values[B] = bed;
        t.values[S] = soil;
        load = sediment;
        if let Some(send) = t.observer {
            send(4, pass + 1, t)
        }
    }
    for i in t.inside() {
        t.values[S][i] += load[i];
        t.values[WATER][i] = if t.z(i) < 0. {
            -t.z(i)
        } else {
            (t.values[WATER][i] - 0.02).max(0.)
        }
    }
}
#[cfg(test)]
mod tests {
    use super::*;
    use crate::Planet;

    #[test]
    fn cascade() {
        let w = World::parse(r#"{"schema_version":1,"master_seed":"atlas"}"#).unwrap();
        let p = Planet::build(&w, true);
        let mut cache = Cache::default();
        let point = p.mesh.p[p.z.iter().position(|&h| h > 500.).unwrap()];
        for stage in 2..=4 {
            let id = p.cube.at(point, p.phys.levels[stage - 2]).0;
            let data = cache.tile(&w, &p, stage as u8, id);
            assert_eq!(data.len(), 128 * 128 * 30);
            for chunk in data.chunks(30) {
                let s = Sample::unpack(chunk);
                assert!(s.v.iter().all(|v| v.is_finite()));
                assert!(s.v[1..].iter().all(|&x| x >= 0.));
            }
            println!("stage {stage} cache {:?}", cache.misses);
        }
    }
}
fn light(lat: f32, tilt: f32, north: f32, slope: f32, shade: f32) -> f32 {
    let mut value = 0.;
    for decl in [-tilt, 0., tilt] {
        value += (cosf(lat - decl) + north * sinf(lat - decl)).max(0.);
    }
    clamp(value / (3. * sqrtf(1. + slope * slope)) * (1. - shade))
}
#[derive(Clone, Copy, Default)]
struct Step {
    light: f32,
    wt: f32,
    moist: f32,
    growth: f32,
    weather: f32,
    humus: f32,
    ash: f32,
    soil: f32,
    organic: f32,
    into: usize,
    flags: u8,
    spring: f32,
    stream: f32,
    moved: f32,
}
// Use the active core as the control volume. Count material entering/leaving
// through the apron separately from the biological exchange with the atmosphere.
#[cfg(test)]
fn column_budget(t: &TileData, steps: &[Step]) -> (f64, f64, f64) {
    let in_core = |i: usize| {
        let span = t.apron..t.apron + t.n;
        span.contains(&(i % t.side)) && span.contains(&(i / t.side))
    };
    let (mut stored, mut exchange, mut transport) = (0., 0., 0.);
    for i in t.inside() {
        let a = steps[i];
        let here = in_core(i);
        if here {
            stored += t.values[B][i] as f64 + t.values[S][i] as f64 + t.values[H][i] as f64;
            exchange += a.humus as f64 - t.values[H][i] as f64;
        }
        let there = in_core(a.into);
        if here != there {
            transport += (if here { -1. } else { 1. }) * (a.soil as f64 + a.organic as f64)
        }
    }
    (stored, exchange, transport)
}
// Four seasonal samples of a bounded terrestrial productivity response.
fn growing_season(mean: f32, range: f32) -> f32 {
    let thermal = |t: f32| clamp((t + 4.) / 20.) * clamp((49. - t) / 18.);
    (thermal(mean - range * 0.5) + 2. * thermal(mean) + thermal(mean + range * 0.5)) * 0.25
}
fn fire_risk(reference: f64, years: f32) -> f64 {
    if years == 0. {
        return 0.;
    }
    1. - libm::pow(1. - reference, years as f64 / 4000.)
}
// Nested head relaxation. L10 captures broad hills, L12 refines them
// with stream Dirichlet boundaries before metre-scale ecology starts.
pub fn phreatic(t: &mut TileData) {
    let n = t.side;
    let mut h: Vec<_> = (0..n * n)
        .map(|i| {
            let depth = t.values[TABLE][i].max(0.35 + 6. * (1. - clamp(t.climate[i].rain / 1400.)));
            if t.guide[i] > 0. || t.values[WATER][i] > 0.05 {
                t.z(i)
            } else {
                t.z(i) - depth
            }
        })
        .collect();
    for r in [16, 8, 4, 2, 1] {
        let mut next = h.clone();
        for y in r..n - r {
            for i in y * n + r..(y + 1) * n - r {
                if t.guide[i] > 0. || t.values[WATER][i] > 0.05 {
                    continue;
                }
                let avg = (h[i - r] + h[i + r] + h[i - r * n] + h[i + r * n]) * 0.25;
                next[i] = (0.4 * h[i] + 0.6 * avg).clamp(t.z(i) - 32., t.z(i));
            }
        }
        h = next;
    }
    for i in t.inside() {
        t.values[TABLE][i] = (t.z(i) - h[i]).max(0.);
    }
}
fn detail(w: &World, t: &mut TileData) {
    let n = t.side;
    let layers = n * n;
    let epochs = (w.get("detail.epoch_count") as usize).min(if t.preview { 5 } else { 200 });
    let dt = w.get("detail.ecology_sim_years") as f32 / epochs as f32;
    let alpha = w.get("detail.erosion_ecology_ratio") as f32;
    let armor = w.get("detail.root_armor_strength") as f32;
    let wash = w.get("detail.fertility_wash_rate") as f32;
    let recharge_rate = w.get("detail.recharge") as f32;
    let fire = fire_risk(w.get("detail.wildfire_freq"), dt);
    let colonization = w.get("detail.colonization") as f32;
    let tolerance = w.get("detail.flood_tolerance_m") as f32;
    let flux = (planet_core::Physics::new(w).flux / 1361.) as f32;
    let dry = w.get("planet.ocean_frac") == 0.;
    let decay = w.get("detail.humus_decay_halflife_yr") as f32;
    let tilt = w.obliquity() as f32;
    let daily = w.solver(8) == ALTERNATES[8];
    let banks = if alpha > 0. {
        channel_plan(t, 5)
    } else {
        vec![]
    };
    let mut steps = vec![Step::default(); layers];
    let mut wt = vec![0.; layers];
    let mut shade = vec![0.; layers];
    let mut surface = vec![0.; layers];
    for i in 0..layers {
        let c = t.climate[i];
        let wet = clamp(c.rain / 1400.);
        t.values[BIO][i] *= if dry {
            0.
        } else {
            colonization * growing_season(c.temp, c.seasonal_range)
        };
        let depth = t.values[TABLE][i];
        wt[i] = t.z(i)
            - if depth > 0. {
                depth
            } else {
                8. * (1. - wet) + 0.25
            };
        t.values[F][i] = clamp(t.material(i).fertility as f32 * 0.4 + c.ash * 0.45);
    }
    let supply = t.values[WATER].clone();
    let mut next_water = vec![0.; layers];
    for e in 0..epochs {
        #[cfg(test)]
        let before = column_budget(t, &steps).0;
        let _mineral = carve_epoch(t, &banks, alpha / epochs as f32, armor);
        let mut key = t.id.key().to_vec();
        key.push(e as u32);
        let s = w.rng(5, &key);
        for (i, h) in surface.iter_mut().enumerate() {
            *h = t.z(i)
        }
        if e % 5 == 0 {
            rows(&mut shade, n, |y, row| {
                if y < 5 || y >= n - 5 {
                    return;
                }
                for (x, cell) in row.iter_mut().enumerate().take(n - 5).skip(5) {
                    let i = y * n + x;
                    let mut total = 0.;
                    for d in offsets(n) {
                        let mut horizon = 0f32;
                        for r in [1, 2, 4] {
                            let j = i.wrapping_add_signed(d * r);
                            horizon = horizon.max((surface[j] - surface[i]) / (t.dx * r as f32));
                        }
                        total += horizon.min(1.);
                    }
                    *cell = total * 0.075;
                }
            });
        }
        rows(&mut steps, n, |y, row| {
            if y == 0 || y == n - 1 {
                return;
            }
            for (x, out) in row.iter_mut().enumerate().take(n - 1).skip(1) {
                let i = y * n + x;
                let z = surface[i];
                if z < 0. {
                    *out = Step {
                        wt: 0.,
                        into: i,
                        ..Step::default()
                    };
                    continue;
                }
                let met = t.metric(i);
                let (gx, gy, slope) = t.slope(i);
                let c = t.climate[i];
                let rock = t.material(i);
                let north = gx * met.north[0] as f32 + gy * met.north[1] as f32;
                let exposure = if daily {
                    let east = sqrtf((slope * slope - north * north).max(0.));
                    let mut sum = 0.;
                    for d in [-tilt, 0., tilt] {
                        for hour in -6..=6 {
                            let a = hour as f32 * std::f32::consts::PI / 12.;
                            let up = sinf(c.lat) * sinf(d) + cosf(c.lat) * cosf(d) * cosf(a);
                            let ns = cosf(c.lat) * sinf(d) - sinf(c.lat) * cosf(d) * cosf(a);
                            if up > 0. {
                                sum += (up - north * ns - east * cosf(d) * sinf(a)).max(0.)
                            }
                        }
                    }
                    clamp(sum * (1. - shade[i]) / (23. * sqrtf(1. + slope * slope)))
                } else {
                    light(c.lat, tilt, north, slope, shade[i])
                };
                let sun = clamp(exposure * flux);
                let neighbors = [i - 1, i + 1, i - n, i + n];
                let avg = (wt[i - 1] + wt[i + 1] + wt[i - n] + wt[i + n]) * 0.25;
                let rain = clamp(c.rain / 1300.);
                let recharge = recharge_rate * rain * rock.permeability as f32;
                let table = if t.values[WATER][i] > 0.01 {
                    z + t.values[WATER][i]
                } else {
                    (wt[i] * 0.55 + avg * 0.45 + recharge * 0.08 - 0.032)
                        .max(z - 2. - rock.permeability as f32 * 10.)
                };
                let spring = if t.values[WATER][i] <= 0.01 {
                    (table - z).max(0.)
                } else {
                    0.
                };
                let h = t.values[H][i];
                let soil = t.values[S][i];
                let biomass = t.values[BIO][i];
                let moist = if dry {
                    0.
                } else {
                    clamp(
                        0.12 + rain * 0.74 + 0.58 * expf(-(z - table).max(0.) / 1.6) + h * 0.22
                            - sun * clamp((c.temp + 8.) / 55.),
                    )
                };
                let weather = alpha * dt * 0.000024 * rock.k as f32 * moist * expf(-soil / 1.5);
                let oxygen = clamp(1. - t.values[WATER][i] / tolerance);
                let aeration = oxygen * oxygen * (3. - 2. * oxygen);
                let capacity = colonization
                    * growing_season(c.temp, c.seasonal_range)
                    * aeration
                    * clamp((moist - 0.06) * 1.9)
                    * (0.35 + 0.65 * t.values[F][i])
                    * clamp(sun * 2.5)
                    * clamp(1.3 - slope)
                    * clamp(0.35 + soil + weather + h);
                let mut growth =
                    biomass + (capacity - biomass) * (1. - expf(-dt * 0.00032 * (0.18 + biomass)));
                growth *= 1. - (1. - aeration) * (1. - expf(-dt * 0.012));
                if aeration == 0. || dry {
                    growth = 0.;
                }
                let mut ash = 0.;
                if dt > 0. && growth > 0.24 && moist < 0.55 && rand(s, (y / 12) * n + x / 12) < fire
                {
                    ash = growth * 0.38;
                    growth = 0.
                }
                let loss = std::f32::consts::LN_2 * dt / decay
                    * clamp((c.temp + 19.) / 35.)
                    * (1.1 - moist * 0.83);
                // Integrate first-order decay with continuous litter input.
                let kept = expf(-loss);
                let litter = if loss < 1e-4 {
                    1. - loss * 0.5
                } else {
                    (1. - kept) / loss
                };
                let humus = (h * kept + 0.000038 * growth * dt * litter).min(3.);
                let mut j = i;
                for k in neighbors {
                    if surface[k] + t.values[WATER][k] < surface[j] + t.values[WATER][j] {
                        j = k
                    }
                }
                let drop = (z - surface[j]).max(0.);
                // One bounded virtual-pipe transport step. A cell cannot discharge
                // more than its current column, including rain and exfiltration.
                let head = (z + t.values[WATER][i] - surface[j] - t.values[WATER][j]).max(0.);
                let stream =
                    (t.values[WATER][i] * 0.92 + supply[i] * 0.08 + spring + rain * 0.0008).max(0.);
                let moved =
                    (sqrtf(2. * 9.81 * t.gravity * head) * 0.14 / t.dx).min(0.7) * stream * alpha;
                let steep = drop / t.dx;
                let velocity = sqrtf(t.gravity * 9.81 * drop.min(t.dx));
                let runoff = rain * 0.01 + stream.min(2.) + moved;
                let transfer = alpha * clamp(dt / 4000.) * expf(-armor * growth);
                let talus = (steep - tanf(rock.angle.to_radians() as f32)).max(0.) * t.dx * 0.14;
                // Even if all four neighbours drain into one cell, sediment
                // transport cannot invert the steepest donor gradient.
                let flux = (transfer
                    * (talus + velocity * runoff * steep * 0.014 + rain * drop * 0.002))
                    .min(drop * 0.16);
                let mut flags = t.flags[i] & 8;
                if spring > 0.001 {
                    flags |= 2
                }
                if slope > 1. {
                    flags |= 4
                }
                if talus > 0. {
                    flags |= 8
                }
                if (runoff > 0.04 || t.values[FLOW][i] > 3.) && slope < 0.15 {
                    flags |= 1
                }
                *out = Step {
                    light: sun,
                    wt: table.min(z),
                    moist,
                    growth,
                    weather,
                    humus,
                    ash,
                    soil: flux.min(soil + weather),
                    organic: (wash * flux).min(humus),
                    into: j,
                    flags,
                    spring,
                    stream,
                    moved,
                };
            }
        });
        #[cfg(test)]
        let (_, exchange, flux) = column_budget(t, &steps);
        for i in t.inside() {
            let a = steps[i];
            wt[i] = a.wt;
            t.values[TABLE][i] = (surface[i] - a.wt).max(0.);
            t.values[SUN][i] = a.light;
            t.values[M][i] = a.moist;
            t.values[BIO][i] = a.growth;
            t.values[B][i] -= a.weather;
            t.values[S][i] += a.weather - a.soil;
            t.values[H][i] = a.humus - a.organic;
            t.values[FLOW][i] = t.guide[i] + (a.spring + a.moved) * t.metric(i).area as f32;
            next_water[i] = a.stream - a.moved;
            t.flags[i] = a.flags;
        }
        for i in t.inside() {
            let a = steps[i];
            let j = a.into;
            next_water[j] += a.moved;
            if a.flags & 4 != 0 {
                t.flags[j] |= 4
            }
            t.values[S][j] += a.soil;
            t.values[H][j] += a.organic;
            t.values[F][j] += a.organic * 2. + wash * a.soil;
        }
        #[cfg(test)]
        {
            let after = column_budget(t, &steps).0;
            let residual = after - before - exchange - flux - _mineral;
            assert!(
                residual.abs() <= before.abs().max((t.n * t.n) as f64) * 2e-7,
                "epoch {e} mass residual {residual}"
            );
        }
        for i in t.inside() {
            t.values[WATER][i] = next_water[i];
            let c = t.climate[i];
            let moisture = t.values[M][i];
            let h = t.values[H][i];
            t.values[F][i] = clamp(
                t.values[F][i] * 0.75
                    + 0.16 * clamp(2. * h)
                    + 0.085 * t.material(i).fertility as f32
                    + steps[i].ash
                    + 0.125 * c.ash,
            );
            let weights = [
                1. - moisture,
                clamp((c.temp - 4.) / 14.) * moisture,
                clamp((19. - c.temp) / 15.) * moisture,
                clamp((moisture - 0.7) * 3.),
            ];
            let total = weights.iter().sum::<f32>().max(1e-6);
            let mut sum = 0;
            for (k, v) in weights.iter().enumerate().take(3) {
                let b = (v / total * 255.) as u8;
                t.weights[i][k] = b;
                sum += b as u16;
            }
            t.weights[i][3] = 255u16.saturating_sub(sum) as u8;
            if t.z(i) < 0. {
                t.values[WATER][i] = -t.z(i);
                t.values[F][i] = 0.;
            }
        }
        if let Some(send) = t.observer {
            send(5, e + 1, t)
        }
    }
}
#[test]
fn aspect() {
    assert!(light(0.7, 0.41, 0.5, 0.5, 0.) > light(0.7, 0.41, -0.5, 0.5, 0.))
}
#[test]
fn pure_ecology() {
    use crate::Planet;

    let mut w=World::parse(r#"{"schema_version":1,"master_seed":"atlas","overrides":{"detail.erosion_ecology_ratio":0}}"#).unwrap();
    let p = Planet::build(&w, true);
    let mut cache = Cache::default();
    let point = p.mesh.p[(0..p.z.len())
        .find(|&i| p.z[i] > 500. && p.temp[i] > 10. && p.rain[i] > 500.)
        .unwrap()];
    let id = p.cube.at(point, p.phys.levels[3]).0;
    let first = cache.tile(&w, &p, 5, id);
    let misses = cache.misses;
    w.overrides.insert("detail.ecology_sim_years".into(), 0.);
    let second = cache.tile(&w, &p, 5, id);
    assert_eq!(misses[..5], cache.misses[..5]);
    let mut diff = 0.;
    for (a, b) in first.chunks(30).zip(second.chunks(30)) {
        let (a, b) = (Sample::unpack(a), Sample::unpack(b));
        assert_eq!(a.v[B], b.v[B]);
        diff += a.v[H] - b.v[H];
        assert!(a.v.iter().all(|v| v.is_finite()));
    }
    assert!(diff > 0.);
}

#[cfg(test)]
mod fixtures {
    use super::*;
    use planet_topology::TileId;

    fn world() -> World {
        World::parse(r#"{"schema_version":1,"master_seed":"fixture"}"#).unwrap()
    }
    fn field() -> TileData {
        let n = 96;
        let count = n * n;
        let id = TileId {
            face: 0,
            level: 14,
            tx: 8192,
            ty: 8192,
        };
        let mut tile = TileData {
            observer: None,
            id,
            n: n - 32,
            apron: 16,
            side: n,
            dx: 1.,
            preview: false,
            low: -120.,
            gravity: 1.,
            density: 1.2,
            values: std::array::from_fn(|_| vec![0.; count]),
            climate: vec![
                Climate {
                    temp: 15.,
                    rain: 950.,
                    lat: 0.76,
                    wind: [1., 0.],
                    province: 2,
                    ..Default::default()
                };
                count
            ],
            metrics: vec![id.metric(0.5, 0.5, 5300000., 512)],
            weights: vec![[0; 4]; count],
            flags: vec![0; count],
            anchor: vec![0.; count],
            guide: vec![0.; count],
        };
        tile.values[B].fill(32.);
        tile.values[S].fill(0.2);
        tile
    }
    #[test]
    fn glacial_trough_and_moraine() {
        let mut t = field();
        let n = t.side;
        let at = |x: usize, y: usize| y * n + x;
        t.dx = 75.;
        let mut ice = vec![0.; n * n];
        for i in t.inside() {
            let x = (i % n).abs_diff(48);
            t.values[B][i] =
                1000. - (i / n) as f32 * 4. + if x > 6 || i / n < 36 { 80. } else { 0. };
            t.climate[i].temp = 0.;
            if x <= 6 && (36..=60).contains(&(i / n)) {
                ice[i] = 150.;
            }
        }
        let mass = |t: &TileData| {
            (0..n * n)
                .map(|i| t.values[B][i] as f64 + t.values[S][i] as f64)
                .sum::<f64>()
        };
        let m = mass(&t);
        quarry(&mut t, &ice, &vec![12.; n * n], 1.);
        assert!((m - mass(&t)).abs() < m * 2e-7);
        assert!(t.values[S][at(48, 61)] > 5. && t.values[S][at(55, 43)] > 0.5);
        assert!(t.values[B][at(48, 36)] < t.values[B][at(48, 37)]);
        assert!(t.z(at(48, 44)) < 824. && (t.z(at(48, 44)) - t.z(at(51, 44))).abs() < 0.1);
    }
    #[test]
    fn delta_and_benches() {
        let mut t = field();
        let i = 48 * t.side + 48;
        t.values[B].fill(-0.9);
        t.values[B][i] = 1.;
        t.dx = 75.;
        delta(&mut t, i, i + 1, 350.);
        assert!(t.z(i + 4) > 0. && t.z(i + 4 + t.side) > 0. && t.z(i + 9) < 0.);
        let mut h: Vec<_> = (0..96).map(|i| 64. - i as f32 * 0.25).collect();
        for _ in 0..50 {
            for i in 0..95 {
                let k = crate::strata(if i % 16 < 8 { 0. } else { 32. }, 1).k;
                h[i] -= retreat(k as f32, h[i] - h[i + 1], 1.);
            }
        }
        let slopes: Vec<_> = h.windows(2).map(|p| p[0] - p[1]).collect();
        assert!(
            slopes.iter().filter(|&&s| s < 0.05).count() >= 5
                && slopes.iter().filter(|&&s| s > 0.6).count() >= 5
        );
    }
    #[test]
    fn phreatic_gradient_and_ash() {
        let mut t = field();
        t.dx = 5.;
        for i in t.inside() {
            let x = (i % t.side).abs_diff(48);
            t.values[B][i] += x as f32 * 0.45;
            if x == 0 {
                t.guide[i] = 12.;
            }
        }
        phreatic(&mut t);
        let c = 48 * t.side + 48;
        assert!(t.values[TABLE][c + 25] > t.values[TABLE][c] + 1.);
        let mut t = field();
        for i in t.inside() {
            if i % t.side > 48 {
                t.climate[i].ash = 0.5
            }
        }
        detail(&world(), &mut t);
        assert!(t.values[F][c + 16] > t.values[F][c - 16] + 0.1);
    }
    #[test]
    fn ecology_limits() {
        assert!(growing_season(19., 4.) > growing_season(19., 80.));
        assert_eq!(growing_season(-40., 15.), 0.);
        assert!(((1. - fire_risk(0.3, 2000.)).powi(2) - 0.7).abs() < 1e-10);
        assert_eq!(fire_risk(1., 0.), 0.);
        for key in ["detail.colonization", "planet.ocean_frac"] {
            let mut t = field();
            t.values[BIO].fill(0.8);
            let mut w = world();
            w.overrides.insert(key.into(), 0.);
            detail(&w, &mut t);
            assert!(t
                .inside()
                .all(|i| t.values[BIO][i] == 0. && t.values[H][i] == 0.));
        }
        let mut t = field();
        t.values[WATER].fill(1.);
        detail(&world(), &mut t);
        assert_eq!(t.values[BIO][48 * t.side + 48], 0.);
    }
    #[test]
    fn floodplains() {
        let mut t = field();
        let n = t.side;
        for i in 0..n * n {
            let x = (i % n) as f32 - 48.;
            t.values[B][i] += x * x * 0.025;
            if x.abs() < 3. {
                t.values[WATER][i] = 0.13;
                t.guide[i] = 12.;
            }
        }
        detail(&world(), &mut t);
        let valley = 48 * n + 48;
        let ridge = 48 * n + 76;
        for k in [F, H, M] {
            assert!(
                t.values[k][valley] > t.values[k][ridge],
                "channel {k}: {} vs {}",
                t.values[k][valley],
                t.values[k][ridge]
            );
        }
        assert_ne!(t.flags[valley] & 1, 0);
        assert!(t.weights[valley].iter().map(|&v| v as usize).sum::<usize>() == 255)
    }
    #[test]
    fn total_budget_across_apron() {
        let mut t = field();
        for i in 0..t.side * t.side {
            let x = (i % t.side) as f32;
            t.values[B][i] += x * 0.9;
            t.values[H][i] = 0.13;
            t.values[WATER][i] = 0.14;
        }
        let before = t.values[H].clone();
        detail(&world(), &mut t);
        assert_ne!(before, t.values[H]);
    }
    #[test]
    fn soil_flux() {
        let mut t = field();
        for i in 0..t.side * t.side {
            t.values[B][i] += ((i % t.side) as f32 - 48.).abs() * 0.8;
        }
        let mineral = |t: &TileData| {
            t.values[B]
                .iter()
                .zip(&t.values[S])
                .map(|(&b, &s)| b as f64 + s as f64)
                .sum::<f64>()
        };
        let before = mineral(&t);
        detail(&world(), &mut t);
        let after = mineral(&t);
        assert!((before - after).abs() / before < 1e-6);
    }
    #[test]
    fn coast() {
        let mut t = field();
        let n = t.side;
        for (i, b) in t.values[B].iter_mut().enumerate() {
            *b = (i % n) as f32 - 47.9;
        }
        let before = t.z(48 * n + 48);
        regional(&world(), &mut t);
        assert!(t.z(48 * n + 48) < before);
        assert!(t.values[WATER][48 * n + 46] > 0.);
    }
    #[test]
    fn preexisting_trough_fills_without_excavation() {
        let mut t = field();
        let i = 48 * t.side + 48;
        t.values[B].fill(100.);
        t.values[B][i + 1] = 95.;
        t.guide[i] = 400.;
        let before = t.z(i + 1);
        channels(&mut t, 5);
        assert_eq!(t.z(i + 1), before);
        assert!(t.values[WATER][i + 1] > 0.);
        assert!((t.z(i) + t.values[WATER][i] - t.z(i + 1) - t.values[WATER][i + 1]).abs() < 1e-4);
    }
    #[test]
    fn channel() {
        let mut t = field();
        let n = t.side;
        for i in 0..n * n {
            let x = (i % n) as f32 - 48.;
            let y = (i / n) as f32;
            t.values[B][i] = 100. - y * 0.08 + x.abs() * 0.36;
            t.anchor[i] = t.z(i);
            if x == 0. {
                t.guide[i] = 100.;
            }
        }
        meso(&world(), &mut t);
        for y in 16..80 {
            let i = y * n + 48;
            assert!(t.z(i) > t.z(i + n));
            assert!(t.values[WATER][i] > 0.);
        }
    }
}

// Burn channels in physical units. A channel narrower than a pixel keeps
// a wetted center sample for sub-pixel rendering at the next level.
struct Bank {
    i: usize,
    bar: usize,
    cut: f32,
    water: f32,
}
fn carve_epoch(t: &mut TileData, banks: &[Bank], fraction: f32, armor: f32) -> f64 {
    let mut exchange = 0.;
    let n = t.side;
    let core = |i: usize| {
        (t.apron..t.apron + t.n).contains(&(i % n)) && (t.apron..t.apron + t.n).contains(&(i / n))
    };
    for b in banks {
        let i = b.i;
        let incise = b.cut
            * fraction
            * (0.6 + 0.85 * t.material(i).k as f32)
            * expf(-armor * t.values[BIO][i]);
        let loose = incise.min(t.values[S][i]);
        t.values[S][i] -= loose;
        t.values[B][i] -= incise - loose;
        t.values[S][b.bar] += incise;
        if core(i) != core(b.bar) {
            exchange += if core(i) {
                -incise as f64
            } else {
                incise as f64
            }
        }
        if b.water.is_finite() {
            t.values[WATER][i] = t.values[WATER][i].max(b.water - t.z(i));
        }
    }
    for i in t.inside() {
        let uplift = fraction * 0.08 * clamp(t.climate[i].stress / 200.);
        t.values[B][i] += uplift;
        if core(i) {
            exchange += uplift as f64
        }
    }
    exchange
}
fn channel_plan(t: &mut TileData, stage: u8) -> Vec<Bank> {
    let threshold = [0., 0., 55., 5., 0.45, 0.05][stage as usize];
    let n = t.side;
    let mut bars = vec![0; n * n];
    let mut incise = vec![0f32; n * n];
    let mut depth = vec![0f32; n * n];
    let mut surface = vec![f32::INFINITY; n * n];
    let gravity = powf(t.gravity, -0.2);
    for i in t.inside() {
        if t.z(i) < 0. {
            continue;
        }
        let q = if stage == 2 {
            t.values[FLOW][i]
        } else {
            t.values[FLOW][i].max(t.guide[i])
        };
        t.values[FLOW][i] = q;
        if q < threshold {
            continue;
        }
        if stage >= 4 && t.guide[i] == 0. && t.flags[i] & 2 == 0 {
            continue;
        }
        let width = 3.7 * sqrtf(q);
        let d = (0.32 * powf(q, 0.4) * gravity).min(16.);
        let met = t.metric(i);
        // Second moment of nearby wet points points to the inside of a bend.
        let mut bend = [0f32; 2];
        for d in offsets(n) {
            for l in [1, 2, 3] {
                let k = i.wrapping_add_signed(d * l);
                if k < n * n && (k % n).abs_diff(i % n) <= 3 && t.guide[k] >= threshold {
                    bend[0] += k as f32 % n as f32 - (i % n) as f32;
                    bend[1] += (k / n) as f32 - (i / n) as f32;
                }
            }
        }
        let norm = sqrtf(bend[0] * bend[0] + bend[1] * bend[1]).max(1.);
        let r = ((width * 0.5 / met.du.min(met.dv) as f32) as isize).min(32);
        for y in -r..=r {
            let row = i / n;
            if row.wrapping_add_signed(y) >= n {
                continue;
            }
            for x in -r..=r {
                if (i % n).wrapping_add_signed(x) >= n {
                    continue;
                }
                let j = i.wrapping_add_signed(y * n as isize + x);
                let u = 2. * met.dist(x as f64, y as f64) as f32 / width;
                let inner = (bend[0] * x as f32 + bend[1] * y as f32) / norm / (r.max(1) as f32);
                let cut = d * (1. - u * u) * (1. - 0.47 * inner);
                if cut > incise[j] {
                    incise[j] = cut;
                    let shift = |d: f32| libm::roundf(d / norm * r as f32 * 0.45) as isize;
                    let bx = (i % n) as isize - x + shift(bend[0]);
                    let by = (i / n) as isize - y + shift(bend[1]);
                    let bar = by.clamp(1, n as isize - 2) as usize * n
                        + bx.clamp(1, n as isize - 2) as usize;
                    bars[j] = if bar == j { j + 1 } else { bar };
                    depth[j] = (cut - 0.25 * d).max(0.);
                    surface[j] = t.z(i) - 0.25 * d;
                }
            }
        }
    }
    let mut plan = Vec::new();
    for i in t.inside() {
        let cut = if depth[i] > 0. {
            (t.z(i) - surface[i] + depth[i]).clamp(0., incise[i] + t.dx * 0.35)
        } else {
            incise[i]
        };
        if (stage == 4 || (stage == 5 && incise[i] > 0.)) && t.z(i) > 0. && t.values[WATER][i] < 1.5
        {
            t.values[WATER][i] = 0.;
        }
        if incise[i] > 0. {
            plan.push(Bank {
                i,
                bar: bars[i],
                cut,
                water: if depth[i] > 0. {
                    surface[i]
                } else {
                    f32::NEG_INFINITY
                },
            });
        }
    }
    plan
}
pub fn channels(t: &mut TileData, stage: u8) {
    let plan = channel_plan(t, stage);
    if stage == 2 {
        if let Some(send) = t.observer {
            send(stage, 2, t);
            // Reconstruct progress along the same incision from the solved
            // profile. Restore original columns before applying the final cut.
            let initial: Vec<_> = plan
                .iter()
                .map(|b| [t.values[B][b.i], t.values[S][b.i], t.values[WATER][b.i]])
                .collect();
            for frame in 1..=5 {
                for (b, &[base, soil, water]) in plan.iter().zip(&initial) {
                    let cut = b.cut * frame as f32 / 6.;
                    let loose = cut.min(soil);
                    t.values[B][b.i] = base - (cut - loose);
                    t.values[S][b.i] = soil - loose;
                    t.values[WATER][b.i] = water.max(b.water - t.z(b.i)).max(-t.z(b.i));
                }
                send(stage, 2 + frame, t);
            }
            for (b, &[base, soil, water]) in plan.iter().zip(&initial) {
                t.values[B][b.i] = base;
                t.values[S][b.i] = soil;
                t.values[WATER][b.i] = water;
            }
        }
    }
    for b in plan {
        let i = b.i;
        let loose = b.cut.min(t.values[S][i]);
        t.values[S][i] -= loose;
        t.values[B][i] -= b.cut - loose;
        t.values[WATER][i] = t.values[WATER][i].max(b.water - t.z(i)).max(-t.z(i));
    }
}
