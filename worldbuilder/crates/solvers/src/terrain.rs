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
// All windows use identical global cell coordinates and metrics. A boundary
// window is shared by the two tiles, a corner by all four. Compute a
// complete receiver graph and its runoff before selecting the crossings.
fn catchment(
    t: &TileData,
    sea: f32,
    d8: bool,
    x: usize,
    y: usize,
    n: usize,
    h: usize,
) -> (Flow, Vec<f32>) {
    let index = |i: usize| (i / n + y) * t.side + x + i % n;
    let z: Vec<_> = (0..n * h).map(|i| t.z(index(i))).collect();
    let edge = |i: usize| i < n || i >= n * (h - 1) || i.is_multiple_of(n) || i % n == n - 1;
    let flow = priority(
        &z,
        |i| edge(i) || z[i] < sea,
        |i| {
            offsets(n)
                .into_iter()
                .map(move |d| i.wrapping_add_signed(d))
                .filter(move |&j| j < n * h && (j % n).abs_diff(i % n) <= 1)
        },
    );
    let mut q = vec![0.; n * h];
    for &i in flow.order.iter().rev() {
        let j = flow.receiver[i];
        if edge(i) || z[i] <= sea {
            continue;
        }
        let met = t.metric(index(i));
        q[i] += t.climate[index(i)].rain * met.area as f32 * 1.4e-11;
        // The parent already accumulated runoff through these reaches.
        // End local tributaries here instead of injecting the same upstream
        // catchment at every wetted cell or diverting it to a second outlet.
        let source = index(i);
        let inherited = t.guide[source] > 0.;
        // Infiltration affects the local catchment. A per-cell loss on the
        // prescribed upstream discharge would make the trunk disappear
        // over soluble rock and reappear at the next material boundary.
        if t.material(source).id == 3 && t.climate[source].rain > 350. {
            q[i] *= 1. - clamp(t.climate[source].rain / 2600.);
        }
        if inherited {
            q[i] = q[i].max(t.guide[source]);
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
        if inherited {
            // Flux continues on the parent network.
        } else if q[i] > 4. && i != j {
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
    }
    (flow, q)
}
fn fill(t: &mut TileData, i: usize, level: f32, dx: f32) {
    let z = t.z(i);
    // Lake storage is already committed to the global spill budget.
    // Filling it with the generic alluvial blanket can bury the outlet.
    if t.lake_level[i] > z && z > 0. {
        t.values[WATER][i] = t.lake_level[i] - z;
        return;
    }
    let depth = (level - z).max(0.);
    let infill = (dx * 0.095).min(depth);
    t.values[S][i] += infill;
    t.values[WATER][i] = if z < 0. {
        (-t.z(i)).max(0.)
    } else if t.material(i).id == 3 && t.climate[i].rain > 350. {
        0.
    } else {
        depth - infill
    };
}
// A crossing has a single receiver and discharge from a shared spill
// window. Never cross-fade accumulated Q. Those quantities already include
// upstream area, and a moving blend introduces a fictitious sink.
fn shared_flow(t: &TileData, sea: f32, d8: bool) -> (Flow, Vec<f32>) {
    let n = t.side;
    let (mut f, mut q) = catchment(t, sea, d8, 0, 0, n, n);
    let r = if t.apron > t.n * 3 / 8 {
        t.n * 3 / 8
    } else {
        t.n / 4
    };
    if r < 8 || t.apron <= r {
        return (f, q);
    }
    let a = t.apron;
    let windows = [(a - r, r * 2), (0, n), (n - a - r, r * 2)];
    // Use the common solution through the seam, including a guard band
    // for the next erosion stencil. Interior catchments supply their own
    // donors. Crossing inflow replaces the truncated upstream estimate.
    let band = (r / 8).max(2);
    let zone = |x: usize| {
        if x.abs_diff(a) < band {
            0
        } else if x.abs_diff(n - a) < band {
            2
        } else {
            1
        }
    };
    for (v, &(y, h)) in windows.iter().enumerate() {
        for (u, &(x, b)) in windows.iter().enumerate() {
            if v == 1 && u == 1 {
                continue;
            }
            let (g, flow) = catchment(t, sea, d8, x, y, b, h);
            for j in 0..h {
                if zone(y + j) != v {
                    continue;
                }
                for k in 0..b {
                    if zone(x + k) != u {
                        continue;
                    }
                    let i = (j + y) * n + k + x;
                    let l = j * b + k;
                    let to = g.receiver[l];
                    f.line[i] = g.line[l];
                    f.receiver[i] = (to / b + y) * n + x + to % b;
                    q[i] = flow[l];
                }
            }
        }
    }
    // A tile can receive a larger incoming tributary than its interior
    // support predicted. Carry that additional inflow once, in graph
    // order, rather than adding the full upstream catchment twice.
    let mut donors = vec![0u8; n * n];
    for (i, &j) in f.receiver.iter().enumerate() {
        if i != j {
            donors[j] += 1
        }
    }
    let mut order = Vec::with_capacity(n * n);
    for (i, &d) in donors.iter().enumerate() {
        if d == 0 {
            order.push(i)
        }
    }
    let mut head = 0;
    let mut incoming = vec![0f32; n * n];
    while head < order.len() {
        let i = order[head];
        head += 1;
        let j = f.receiver[i];
        let interior = zone(i % n) == 1 && zone(i / n) == 1;
        if interior && t.guide[i] == 0. {
            q[i] = q[i].max(incoming[i]);
        }
        if i == j {
            continue;
        }
        if q[i] > 4. && t.guide[i] == 0. {
            incoming[j] += q[i];
        }
        donors[j] -= 1;
        if donors[j] == 0 {
            order.push(j);
        }
    }
    // A flat spanning two domains can have opposed tie choices. Terminate
    // each residual cycle at the lowest bed instead of counting runoff twice.
    for i in 0..n * n {
        if donors[i] == 0 {
            continue;
        }
        let mut j = i;
        let mut sink = i;
        loop {
            donors[j] = 0;
            if t.z(j) < t.z(sink) {
                sink = j
            }
            j = f.receiver[j];
            if j == i {
                break;
            }
        }
        let mut j = f.receiver[sink];
        f.receiver[sink] = sink;
        while j != sink {
            order.push(j);
            j = f.receiver[j];
        }
        order.push(sink);
    }
    // A crossing is a boundary condition on its upstream subcatchment.
    // Allocate its capacity among tributaries in proportion to their
    // support, walking receiver-first. This prevents a second source or
    // a drop when moving from the larger solve to a bounded crossing.
    order.reverse();
    incoming.fill(0.);
    for &i in &order {
        let j = f.receiver[i];
        if i != j && q[i] > 4. && t.guide[i] == 0. {
            incoming[j] += q[i];
        }
    }
    for &i in &order {
        let j = f.receiver[i];
        if i != j
            && t.guide[i] == 0.
            && t.guide[j] == 0.
            && q[i] > 4.
            && incoming[j] > q[j]
            && t.z(j) > sea
            && f.receiver[j] != j
            && (zone(i % n) == 1 || zone(i / n) == 1)
        {
            q[i] *= q[j] / incoming[j];
        }
    }
    f.order = order;
    (f, q)
}

fn route(t: &mut TileData, sea: f32, d8: bool) -> Flow {
    let (flow, q) = shared_flow(t, sea, d8);
    t.values[FLOW] = q;
    for i in t.inside() {
        if t.z(i) > sea {
            // Apply dissolution once, after all overlapping catchments agree.
            if t.material(i).id == 3 && t.climate[i].rain > 350. {
                let fraction = clamp(t.climate[i].rain / 2600.);
                if flow.line[i] > t.z(i) {
                    t.values[B][i] -= t.dx * 0.036 * fraction;
                }
            }
            fill(t, i, flow.line[i], sqrtf(t.metric(i).area as f32))
        }
    }
    flow
}

// Record downstream geometry through the last dry cell and its receiving
// cell. A terminal point must survive even when its centre is submerged.
fn directions(t: &mut TileData, f: &Flow, cutoff: f32) {
    let n = t.side;
    for i in t.inside() {
        if t.guide[i] > 0. {
            continue;
        }
        let j = f.receiver[i];
        if j != i && t.values[FLOW][i] >= cutoff {
            t.weights[i] = reach_direction(j % n, i % n, j / n, i / n);
            if t.z(j) <= 0. && t.guide[j] == 0. {
                t.weights[j] = reach_direction(j % n, j % n, j / n, j / n);
                t.values[FLOW][j] = t.values[FLOW][j].max(t.values[FLOW][i]);
            }
        }
    }
}

fn watershed(w: &World, t: &mut TileData) {
    // Integrated climate over the continental refinement window.
    let present = crate::history::sample(&t.recent, 0.);
    let wet = (0..20)
        .map(|i| crate::history::sample(&t.recent, 2500. + i as f64 * 5000.).rain)
        .sum::<f64>()
        / 20.;
    let runoff = ((wet + 0.01) / (present.rain + 0.01)).clamp(0.5, 1.5) as f32;
    let bias = w.get("watershed.bias") as f32;
    let evaporation = w.get("watershed.evaporation") as f32;
    for i in t.inside() {
        let [u, v] = t.climate[i].wind;
        let (x, y, _) = t.slope(i);
        t.climate[i].rain *=
            runoff * (1. + (u * x + v * y) * 2. / sqrtf(t.metric(i).area as f32)).clamp(0.35, 2.);
        t.guide[i] *= bias;
    }
    let f = route(t, 0., w.solver(5) == ALTERNATES[5]);
    if let Some(send) = t.observer {
        send(2, 1, t)
    }
    directions(t, &f, 55.);
    for i in t.inside() {
        let area = t.metric(i).area as f32;
        if t.z(i) > 0. && t.values[WATER][i] > 0. {
            let loss = evaporation * area * (0.15 + 0.07 * t.climate[i].temp.max(0.)) / 31557600.;
            t.values[WATER][i] *= clamp(t.values[FLOW][i] / loss.max(1e-8));
        }
    }
}
// Excavate broad sliding beds and pluck the concave side of a
// freeze-thaw headwall. Adjacent cirques leave a narrow shared divide.
// Fresh till travels with the ice. Keep a mobile thickness on the grid
// and transfer volumes, so converging streams cannot each dump a whole
// flow path at the same endpoint. Settled till stays put until reworked.
fn quarry(t: &mut TileData, ice: &[f32], slide: &[f32], strength: f32) {
    if strength <= 0. || !ice.iter().any(|&v| v >= 2.) {
        return;
    }
    let n = t.side;
    let dirs = offsets(n);
    let mut till = vec![0.; n * n];
    let mut mobile = vec![0.; n * n];
    let mut flow = vec![[0f32; 8]; n * n];
    for i in t.inside() {
        if ice[i] < 2. || t.z(i) < t.low - 500. {
            continue;
        }
        let dx = sqrtf(t.metric(i).area as f32);
        let lip = [i - 1, i + 1, i - n, i + n]
            .iter()
            .map(|&j| t.z(j) - t.z(i))
            .fold(0., f32::max);
        let thaw = clamp(1. - t.climate[i].temp.abs() / 15.);
        let head = thaw * lip.min(dx) * 0.14;
        // Saturate wear with sliding speed. A thick but nearly stagnant
        // ice sheet should not excavate a fresh trench every pass.
        let sliding = slide[i] / (slide[i] + 0.15 * dx);
        let basal =
            clamp(ice[i] / 95.) * (0.012 * dx + 0.07 * dx * sliding + 0.05 * t.climate[i].velocity);
        let rebound = 0.24 * clamp((t.climate[i].temp + 3.) / 8.);
        let cut = strength * (basal + head).min(0.18 * dx) * (1. - rebound);
        mobile[i] = cut as f64;
        let mut sum = 0.;
        let mut steepest = 0f32;
        for (k, &d) in dirs.iter().enumerate() {
            let j = i.wrapping_add_signed(d);
            let run = t.metric(i).dist(
                (j % n) as f64 - (i % n) as f64,
                (j / n) as f64 - (i / n) as f64,
            ) as f32;
            let slope = ((t.z(i) - t.z(j) + ice[i] - ice[j]) / run).max(0.);
            steepest = steepest.max(slope);
            // Distributed flow resists grid alignment and singular sinks.
            flow[i][k] = slope / (0.08 + slope) * dx / run;
            sum += flow[i][k];
        }
        let carry = (0.86 + 0.13 * sliding) * clamp(ice[i] / 30.) * steepest / (0.002 + steepest);
        for weight in &mut flow[i] {
            *weight *= carry / sum.max(1e-8);
        }
    }
    for (bed, cut) in t.values[B].iter_mut().zip(&mobile) {
        *bed -= *cut as f32;
    }
    let mut next = vec![0.; n * n];
    for _ in 0..11 {
        next.fill(0.);
        for (i, &load) in mobile.iter().enumerate() {
            if load == 0. {
                continue;
            }
            // Limit how much debris a convergent cell can carry onward.
            let capacity = (ice[i] as f64 * 0.09).min(t.dx as f64 * 0.25);
            let mut settled = load;
            for (k, &weight) in flow[i].iter().enumerate() {
                if weight <= 0. {
                    continue;
                }
                let j = i.wrapping_add_signed(dirs[k]);
                let flux = load.min(capacity) * weight as f64;
                settled -= flux;
                next[j] += flux * t.metric(i).area / t.metric(j).area;
            }
            till[i] += settled;
        }
        std::mem::swap(&mut mobile, &mut next);
    }
    for (v, last) in till.iter_mut().zip(mobile) {
        *v += last;
    }
    spread_till(t, till);
}

// Many ice paths can terminate in the same cell. Transfer the fresh
// deposit above a repose slope to lower neighbours simultaneously.
// Volumes, rather than equal thicknesses, cross cell boundaries.
fn spread_till(t: &mut TileData, mut loose: Vec<f64>) {
    let n = t.side;
    let mut next = vec![0.; n * n];
    let dirs = offsets(n);
    for _ in 0..12 {
        next.copy_from_slice(&loose);
        let mut moved = false;
        for i in t.inside() {
            // Preserve a thin basal drape against existing valley walls.
            let mobile = loose[i] - 0.005 * t.dx as f64;
            if mobile <= 1e-6 {
                continue;
            }
            let z = t.z(i) as f64 + loose[i];
            let mut flux = [0.; 8];
            let mut total = 0.;
            for (k, d) in dirs.iter().enumerate() {
                let j = i.wrapping_add_signed(*d);
                let reach = if k < 4 { 1. } else { std::f64::consts::SQRT_2 };
                // Relax sharp gradients in the new deposit, without
                // smoothing inherited bedrock ridges or moving till uphill.
                let drop = z - (t.z(j) as f64 + loose[j]);
                let excess = (drop - 0.55 * t.dx as f64 * reach)
                    .max((loose[i] - loose[j] - 0.008 * t.dx as f64 * reach).min(drop));
                flux[k] = excess.max(0.) * 0.1;
                total += flux[k];
            }
            if total < 1e-6 {
                continue;
            }
            moved = true;
            let share = (mobile / total).min(1.);
            next[i] -= share * total;
            for (k, d) in dirs.iter().enumerate() {
                if flux[k] > 0. {
                    let j = i.wrapping_add_signed(*d);
                    next[j] += share * flux[k] * t.metric(i).area / t.metric(j).area;
                }
            }
        }
        if !moved {
            break;
        }
        std::mem::swap(&mut loose, &mut next);
    }
    for (s, depth) in t.values[S].iter_mut().zip(loose) {
        *s += depth as f32;
    }
}

fn retreat(k: f32, drop: f32, dx: f32) -> f32 {
    let weak = clamp((k - 0.4) * 1.5);
    weak * drop.min(dx * 0.6) * 0.095
}
// Accumulate the volume actually cut from the bed. The sheltered
// fraction settles on the downstream shelf. Deep-water bypass and the
// fraction kept in suspension leave this window. A shoal cannot grow
// above the receiving stage or obstruct the active thalweg.
fn settle_mouths(t: &mut TileData, f: &Flow, load: &mut [f64], waves: f32) -> f64 {
    let n = t.side;
    let mut deposited = 0.;
    let mut targets = Vec::new();
    for &i in f.order.iter().rev() {
        let j = f.receiver[i];
        if i == j || load[i] <= 0. {
            continue;
        }
        if t.z(j) > 0. {
            load[j] += load[i];
            continue;
        }
        let q = t.values[FLOW][i];
        if q < 5. {
            continue;
        }
        let (x, y) = (j % n, j / n);
        let (u, v) = (x as isize - (i % n) as isize, y as isize - (i / n) as isize);
        let dx = sqrtf(t.metric(j).area as f32);
        let radius = (wetted_width(q) * 3. / dx).ceil().clamp(2., 12.) as isize;
        if x.min(y).min(n - 1 - x).min(n - 1 - y) < radius as usize {
            continue;
        }
        targets.clear();
        let mut sum = 0.;
        for dy in -radius..=radius {
            for dx in -radius..=radius {
                let along = dx * u + dy * v;
                let distance = dx * dx + dy * dy;
                if along <= 0 || distance > radius * radius {
                    continue;
                }
                let k = j.wrapping_add_signed(dy * n as isize + dx);
                if t.z(k) >= 0. || t.guide[k] > 0. || t.values[FLOW][k] >= 5. {
                    continue;
                }
                let weight = along as f64 / (1. + distance as f64);
                sum += weight;
                targets.push((k, weight));
            }
        }
        let available = load[i] * 0.25 / (1. + waves as f64);
        for &(k, weight) in &targets {
            let area = t.metric(k).area;
            let depth = (available * weight / sum / area).min(-t.z(k) as f64 * 0.5);
            t.values[S][k] += depth as f32;
            deposited += depth * area;
        }
    }
    deposited
}

// Upwind open water in a 2.4 km sector. The fraction of a ray blocked
// by shore attenuates all farther contributions. Bilinear bed samples
// preserve the direction of oblique winds on the cubed sphere.
fn wave_fetch(
    h: &[f32],
    n: usize,
    i: usize,
    metric: planet_topology::Metric,
    wind: [f32; 2],
) -> f32 {
    let [u, v] = wind;
    let speed = sqrtf(u * u + v * v);
    if speed < 1e-5 {
        return 0.;
    }
    let mut fetch = 0.;
    // A very fine or narrow window may supply less than the full fetch.
    // Sample its available distance rather than jumping over the shore.
    let reach = (32. * metric.du.min(metric.dv)).min(2400.);
    let steps = ((reach / metric.du.min(metric.dv)).ceil() as usize).clamp(1, 32);
    for (angle, weight) in [(-0.45, 0.25), (0., 0.5), (0.45, 0.25)] {
        let (a, b) = (cosf(angle), sinf(angle));
        let x = (u * a - v * b) as f64 / metric.du;
        let y = (u * b + v * a) as f64 / metric.dv;
        let step = reach / (steps as f64 * metric.dist(x, y));
        let mut open = 1.;
        for k in 1..=steps {
            let px = (i % n) as f64 - x * step * k as f64;
            let py = (i / n) as f64 - y * step * k as f64;
            if px < 0. || py < 0. || px >= (n - 1) as f64 || py >= (n - 1) as f64 {
                break;
            }
            let j = py as usize * n + px as usize;
            let (fx, fy) = (px.fract() as f32, py.fract() as f32);
            let row = |j| h[j] * (1. - fx) + h[j + 1] * fx;
            let z = row(j) * (1. - fy) + row(j + n) * fy;
            // Resolve partial exposure across a four metre surf zone.
            open *= clamp(0.5 - z * 0.25);
            fetch += weight * open;
            if open < 0.001 {
                break;
            }
        }
    }
    fetch / steps as f32 * speed.min(1.) * (reach / 2400.) as f32
}

fn regional(w: &World, t: &mut TileData) {
    let n = t.side;
    let strength = w.get("regional.glacial_strength") as f32;
    let mut ice: Vec<_> = t.climate.iter().map(|c| c.ice).collect();
    let mut slide = vec![0.; n * n];
    let uplift = w.get("regional.uplift") as f32;
    let waves = w.get("regional.wave_energy") as f32;
    let lowstand = w.get("regional.lowstand") as f32;
    // The local relief inherits accumulated ice carving. Its recent
    // evolution uses the dated retreat / advance, including non-monotone
    // changes. The original maximum is only a scale for the response.
    let record =
        |k: usize| crate::history::sample(&t.recent, 10000. * (1. - k as f64 / 12.)).ice as f32;
    let track: [f32; 13] = std::array::from_fn(record);
    let dated = !t.recent.is_empty();
    if dated {
        for h in &mut ice {
            *h *= track[0];
        }
    }
    for pass in 0..4 {
        let mut next = ice.clone();
        for i in t.inside() {
            if ice[i] < 1. {
                continue;
            }
            let h = ice[i] + t.z(i);
            for j in [i - 1, i + 1, i - n, i + n] {
                let slope = ((h - t.z(j) - ice[j]) / sqrtf(t.metric(i).area as f32)).max(0.);
                let flux = (powf(ice[i] / 500., 5.) * slope * slope * slope * 65.)
                    .min(ice[i] * 0.18)
                    .min(0.12 * (h - t.z(j) - ice[j]).max(0.));
                next[i] -= flux;
                next[j] += flux * (t.metric(i).area / t.metric(j).area) as f32;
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
        if dated {
            for i in t.inside() {
                next[i] = (next[i] + (track[pass + 1] - track[pass]) * t.climate[i].ice).max(0.);
            }
        }
        quarry(t, &next, &slide, strength);
        ice = next;
        for i in t.inside() {
            t.values[B][i] += uplift * (t.z(i) / 1400.).clamp(0., 2.) * 1.6;
            slide[i] = 0.;
            if t.z(i) < 0. {
                let sea = if dated {
                    track[pass + 1] * t.low
                } else {
                    t.low
                };
                t.values[WATER][i] = (sea - t.z(i)).max(0.);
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
    let mut load = vec![0.; n * n];
    for (phase, sea) in [t.low, 0.].into_iter().enumerate() {
        let sea = if dated {
            t.low * track[phase * 4 + 4]
        } else {
            sea
        };
        let duration = if phase == 0 { lowstand } else { 1. - lowstand };
        let f = route(t, sea, false);
        for iter in 0..4 {
            for &i in &f.order {
                let j = f.receiver[i];
                if i == j {
                    continue;
                }
                let dx = sqrtf(t.metric(i).area as f32);
                let down = t.z(j).max(sea);
                let diff = (t.z(i) - down).max(0.);
                let material = t.material(i).k as f32;
                let rate = k
                    * material
                    * material
                    * powf(t.values[FLOW][i].max(0.), m)
                    * 0.0325
                    * duration
                    * powf((diff / dx).max(0.01), p - 1.);
                let cut = (diff * rate / (1. + rate)).min(dx * 1.25) + retreat(material, diff, dx);
                t.values[B][i] -= cut;
                if phase == 1 {
                    load[i] += cut as f64 * t.metric(i).area;
                }
            }
            let datum = if dated {
                t.low * track[phase * 4 + 5 + iter]
            } else if phase == 0 {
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
        if phase == 1 {
            settle_mouths(t, &f, &mut load, waves);
        }
    }
    let h: Vec<_> = (0..n * n).map(|i| t.z(i)).collect();
    for i in t.inside() {
        if waves > 0. && h[i].abs() < 60. && t.lake_level[i] == 0. {
            let fetch = wave_fetch(&h, n, i, t.metric(i), t.climate[i].wind);
            // Integrated abrasion potential in metres, independent of
            // lattice spacing. Attenuate below wave base and above runup.
            let band = if h[i] < 0. { 8. } else { 3. };
            let beach = expf(-h[i].abs() / band);
            let exposure = fetch / (1. + t.guide[i] / 55.);
            let eroded = waves * exposure * beach * t.material(i).k as f32 * 4.;
            let loose = eroded.min(t.values[S][i]);
            t.values[S][i] -= loose;
            t.values[B][i] -= eroded - loose;
        }
        t.values[WATER][i] = (-t.z(i)).max(0.);
    }
    // Wave action and fluvial transport can change the receiving coast.
    // Recompute present flow on this bed before deriving child guides.
    let f = route(t, 0., false);
    directions(t, &f, 5.);
}
fn meso(w: &World, t: &mut TileData) {
    let freq = w.get("meso.catastrophe_freq");
    let present = crate::history::sample(&t.recent, 0.);
    let start = crate::history::sample(&t.recent, 1000.);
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
        t.values[BIO][i] = (if t.recent.is_empty() {
            1.
        } else {
            0.78 + 0.22 * start.cover as f32
        }) * clamp(c.rain / 1100.)
            * clamp((c.temp + 6.) / 19.)
            * clamp(1. - slope);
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
    let passes = if t.preview {
        3
    } else if w.solver(7) == ALTERNATES[7] {
        18
    } else {
        12
    };
    for pass in 0..passes {
        let age = 1000. * (1. - (pass as f64 + 0.5) / passes as f64);
        let weather = crate::history::sample(&t.recent, age);
        let rain_scale = ((weather.rain + 0.01) / (present.rain + 0.01)).clamp(0.35, 2.) as f32;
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
            let rainfall = 0.002 * rain_scale * (t.climate[i].rain / 1000.).clamp(0., 4.);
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
    bank_exchange(t, hydraulics);
    for i in t.inside() {
        t.values[S][i] += load[i];
        t.values[WATER][i] = if t.z(i) < 0. {
            -t.z(i)
        } else {
            (t.values[WATER][i] - 0.02).max(0.)
        }
    }
}
// Approximate the inside of a bend from the two arms crossing a
// circular stencil. Reject heads and junctions. Only move available
// alluvium from the cut bank to the point bar, in equal-area columns.
fn bank_exchange(t: &mut TileData, strength: f32) {
    if strength <= 0. {
        return;
    }
    let n = t.side;
    let mut delta = vec![0f32; n * n];
    for i in t.inside() {
        let q = t.guide[i];
        if q < 5. || t.z(i) <= 0. {
            continue;
        }
        let radius = (wetted_width(q) * 0.55 / t.dx).ceil().max(1.) as isize;
        if radius > 16 {
            continue;
        }
        let stencil = (radius + 2).max(5);
        let margin = stencil as usize;
        if i % n < margin || i % n >= n - margin || i / n < margin || i / n >= n - margin {
            continue;
        }
        let mut arms = [(0., 0., 0.); 2];
        let mut junction = false;
        for y in -stencil..=stencil {
            for x in -stencil..=stencil {
                let d = x * x + y * y;
                if d < (stencil - 1).pow(2) || d > stencil * stencil {
                    continue;
                }
                let j = i.wrapping_add_signed(y * n as isize + x);
                if t.guide[j] < 0.35 * q {
                    continue;
                }
                let (u, v) = reach_offset(t.weights[j]);
                let (u, v) = (x as f64 + u, y as f64 + v);
                let k = usize::from(arms[0].0 * u + arms[0].1 * v < 0.);
                let a = &mut arms[k];
                if a.2 > 0. && a.0 * u + a.1 * v < 0.45 * a.2 * d as f64 {
                    junction = true
                }
                a.0 += u;
                a.1 += v;
                a.2 += 1.;
            }
        }
        let [a, b] = arms;
        if junction || a.2 == 0. || b.2 == 0. {
            continue;
        }
        let (x, y) = reach_offset(t.weights[i]);
        let (u, v) = (
            0.5 * (a.0 / a.2 + b.0 / b.2) - x,
            0.5 * (a.1 / a.2 + b.1 / b.2) - y,
        );
        let bend = libm::sqrt(u * u + v * v);
        if bend < 0.4 {
            continue;
        }
        let step = |d: f64| libm::round(d * radius as f64 / bend) as isize;
        let offset = step(u) + step(v) * n as isize;
        let outer = i.wrapping_add_signed(-offset);
        let inner = i.wrapping_add_signed(offset);
        if t.guide[outer] > 0. || t.guide[inner] > 0. || t.z(inner) < 0. || t.z(outer) < 0. {
            continue;
        }
        let mobility = strength * t.material(outer).k as f32 * (bend / stencil as f64) as f32;
        let moved =
            (mobility * sqrtf(q) * 0.02).min((t.values[S][outer] + delta[outer]).max(0.) * 0.25);
        delta[outer] -= moved;
        delta[inner] += moved;
    }
    for (soil, d) in t.values[S].iter_mut().zip(delta) {
        *soil += d;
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
    rain_depth: f32,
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
// Each transfer is debited and credited exactly once on this constant-area
// grid. Four neighbours together can neither overdraw a donor nor raise a
// receiver past the largest incident head. Closed outer edge, open sea cells.
fn redistribute(
    n: usize,
    bed: &[f32],
    water: &mut [f32],
    next: &mut [f32],
    out: &mut [f32],
    alpha: f32,
    g_over_dx2: f32,
) {
    next.copy_from_slice(water);
    for y in 1..n - 1 {
        for i in y * n + 1..(y + 1) * n - 1 {
            out[i] = 0.;
            if water[i] <= 0. || bed[i] < 0. {
                continue;
            }
            let stage = bed[i] + water[i];
            let mobility = (0.14 * alpha * sqrtf(9.81 * g_over_dx2 * water[i])).min(0.20);
            for j in [i - 1, i + 1, i - n, i + n] {
                let dh = stage - (bed[j] + water[j]);
                if dh > 0. {
                    let amount = mobility * dh.min(water[i]);
                    out[i] += amount;
                    next[j] += amount;
                }
            }
            next[i] -= out[i];
        }
    }
    water.copy_from_slice(next);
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

// A seed chooses a continuous disturbance footprint in Earth-fixed metres.
// Nearby ignitions can overlap. A physical-time event
// belongs to only one epoch regardless of the number of ecology iterations.
#[derive(Clone, Copy, Default)]
struct FireField {
    zone: u64,
    phase: f32,
    exposure: f32,
}
impl FireField {
    fn new(t: &TileData, w: &World, years: f32) -> Vec<[Self; 3]> {
        if years <= 0.
            || w.get("detail.wildfire_freq") == 0.
            || w.get("detail.colonization") == 0.
            || w.get("planet.ocean_frac") == 0.
        {
            return Vec::new();
        }
        let mut field = vec![[Self::default(); 3]; t.side * t.side];
        let seed = w.rng(5, &[]);
        let radius = planet_core::Physics::new(w).radius_km * 1000.;
        rows(&mut field, t.side, |y, row| {
            for (x, f) in row.iter_mut().enumerate() {
                let i = y * t.side + x;
                let pos = |i: usize| (i as f64 + 0.5 - t.apron as f64) / t.n as f64;
                let p = t.id.point(pos(x), pos(y)) * radius;
                let [_, u, v] = planet_topology::basis(t.id.face);
                let [a, b] = t.climate[i].wind;
                *f = Self::at(seed, p, u * a as f64 + v * b as f64);
            }
        });
        field
    }
    fn at(seed: u64, p: planet_math::V, wind: planet_math::V) -> [Self; 3] {
        use planet_math::{mix, V};
        // Perturb the distance to ignition with a fixed fuel field. Squared
        // distance in the tangent plane is reduced along the prevailing wind.
        let jitter = fbm(seed ^ 422, p * (1. / 52.), 3);
        let V(x, y, z) = p * (1. / 110.);
        let mut fires = [Self::default(); 3];
        let axis = wind.tangent(p.unit()).unit();
        let mut weakest = 0;
        let cell = |a: f64| libm::floor(a) as i64;
        for k in cell(z) - 1..=cell(z) + 1 {
            for j in cell(y) - 1..=cell(y) + 1 {
                for i in cell(x) - 1..=cell(x) + 1 {
                    let key = mix(seed
                        ^ mix(i as u64)
                        ^ mix(j as u64).rotate_left(21)
                        ^ mix(k as u64).rotate_left(42));
                    let d = V(
                        i as f64 + rand(key, 0) - x,
                        j as f64 + rand(key, 1) - y,
                        k as f64 + rand(key, 2) - z,
                    );
                    let r = d.dot(d) - 0.45 * d.dot(axis).powi(2);
                    // Even downwind the support fits within one lattice cell.
                    // Keep the three largest overlapping footprints. Their
                    // clocks are independent of which ignition is nearest.
                    let radius =
                        (0.27 + 0.29 * jitter + 0.14 * (rand(key, 3) - 0.5)).clamp(0.08, 0.53);
                    let exposure = clamp(((radius - r) * 7.) as f32);
                    if exposure > fires[weakest].exposure {
                        fires[weakest] = Self {
                            zone: key,
                            phase: rand(key, 4) as f32,
                            exposure,
                        };
                        weakest = if fires[0].exposure < fires[1].exposure {
                            0
                        } else {
                            1
                        };
                        if fires[2].exposure < fires[weakest].exposure {
                            weakest = 2;
                        }
                    }
                }
            }
        }
        fires.sort_by(|a, b| a.phase.total_cmp(&b.phase).then(a.zone.cmp(&b.zone)));
        fires
    }
    fn event(self, seed: u64, prob: f64, tick: usize) -> bool {
        self.exposure > 0. && rand(seed ^ self.zone, tick + 16) < prob
    }
}

// Closed form of dB/dt = k (C - B) (B + 0.18), holding capacity
// constant between disturbances. Subdividing time introduces no extra
// growth or recovery for a patch with fixed growing conditions.
fn recover(b: f32, c: f32, years: f32) -> f32 {
    if years <= 0. {
        return b;
    }
    let residual = (c - b) * expf(-0.00032 * (c + 0.18) * years);
    ((c * (b + 0.18) - 0.18 * residual) / (b + 0.18 + residual)).max(0.)
}
fn succession(
    b: f32,
    capacity: f32,
    events: &[FireField],
    seed: u64,
    prob: f64,
    start: f32,
    end: f32,
) -> (f32, f32) {
    let (mut growth, mut ash, mut last) = (b, 0., start);
    if b.max(capacity) > 0.24 && !events.is_empty() {
        for k in (start / 4000.) as usize..libm::ceilf(end / 4000.) as usize {
            for &f in events {
                let time = (k as f32 + f.phase) * 4000.;
                if time < start || time >= end || !f.event(seed, prob, k) {
                    continue;
                }
                growth = recover(growth, capacity, time - last);
                last = time;
                if growth > 0.24 {
                    ash += growth * f.exposure * 0.38;
                    growth *= 1. - f.exposure;
                }
            }
        }
    }
    (recover(growth, capacity, end - last), ash)
}

fn detail(w: &World, t: &mut TileData) {
    let n = t.side;
    let layers = n * n;
    let epochs = (w.get("detail.epoch_count") as usize).min(if t.preview { 5 } else { 200 });
    let years = w.get("detail.ecology_sim_years").min(w.clock().solid * 1e6) as f32;
    let dt = years / epochs as f32;
    let alpha = w.get("detail.erosion_ecology_ratio") as f32;
    let armor = w.get("detail.root_armor_strength") as f32;
    let wash = w.get("detail.fertility_wash_rate") as f32;
    let recharge_rate = w.get("detail.recharge") as f32;
    let fire = w.get("detail.wildfire_freq");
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
    let mut next_wt = vec![0.; layers];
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
    let mut transport = vec![0.; layers];
    let present = crate::history::sample(&t.recent, 0.);
    let cooling = (6.
        * w.get("climate.glacial_intensity")
        * (0.7
            + 0.25 * planet_core::Physics::new(w).season_factor
            + 3. * w.get("orbit.eccentricity"))) as f32;
    // A fixed representative runoff event per 4 kyr of ecology, bounded for
    // long histories. Epoch subdivision changes the coupling, not event count.
    let pulses = libm::ceilf(years / 4000.).min(64.) as usize;
    let fire_field = FireField::new(t, w, years);
    let seed = w.rng(5, &[]);

    let retain = powf(0.75, dt / 4000.);
    for e in 0..epochs {
        #[cfg(test)]
        let before = column_budget(t, &steps).0;
        let _mineral = carve_epoch(t, &banks, alpha / epochs as f32, armor);
        let runs = (e + 1) * pulses / epochs - e * pulses / epochs;
        for (i, h) in surface.iter_mut().enumerate() {
            *h = t.z(i)
        }
        // Recharge and drainage are rates per 4 kyr, independent
        // of the requested ecological epochs. Four-face diffusion uses a physical length
        // scale and a bounded explicit step, with no row-order feedback.
        let start = dt * e as f32;
        let end = if e + 1 == epochs {
            years
        } else {
            dt * (e + 1) as f32
        };
        let past = crate::history::sample(&t.recent, (years - (start + end) * 0.5) as f64);
        let precipitation = ((past.rain + 0.01) / (present.rain + 0.01)).clamp(0.35, 2.) as f32;
        let duration = dt / 4000.;
        let diff = 0.45 * (1.2 / t.dx).powi(2);
        let substeps = libm::ceilf(duration * diff / 0.8).clamp(1., 64.) as usize;
        let fraction = duration / substeps as f32;
        let exchange = (fraction * diff).min(0.8);
        for _ in 0..substeps {
            next_wt.copy_from_slice(&wt);
            rows(&mut next_wt, n, |y, row| {
                if y == 0 || y + 1 == n {
                    return;
                }
                for (x, out) in row.iter_mut().enumerate().take(n - 1).skip(1) {
                    let i = y * n + x;
                    let z = surface[i];
                    if z < 0. {
                        *out = 0.;
                        continue;
                    }
                    if t.values[WATER][i] > 0.01 {
                        *out = z + t.values[WATER][i];
                        continue;
                    }
                    let rock = t.material(i);
                    let rain = clamp(precipitation * t.climate[i].rain / 1300.);
                    let recharge = recharge_rate * rain * rock.permeability as f32;
                    let avg = (wt[i - 1] + wt[i + 1] + wt[i - n] + wt[i + n]) * 0.25;
                    *out =
                        (wt[i] + exchange * (avg - wt[i]) + fraction * (recharge * 0.08 - 0.032))
                            .max(z - 2. - rock.permeability as f32 * 10.);
                }
            });
            std::mem::swap(&mut wt, &mut next_wt);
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
                let mut c = t.climate[i];
                c.rain *= precipitation;
                c.temp -= cooling * past.ice as f32;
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
                let rain = clamp(c.rain / 1300.);
                let table = wt[i];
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
                        0.12 + 0.15 * clamp(t.guide[i] / 3.)
                            + rain * 0.74
                            + 0.58 * expf(-(z - table).max(0.) / 1.6)
                            + h * 0.22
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
                let events: &[FireField] = if moist < 0.55 && !fire_field.is_empty() {
                    &fire_field[i]
                } else {
                    &[]
                };
                let (growth, ash) = if aeration == 0. || dry || colonization == 0. {
                    (0., 0.)
                } else {
                    succession(biomass, capacity, events, seed, fire, start, end)
                };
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
                let stream = t.values[WATER][i];
                let steep = drop / t.dx;
                let velocity = sqrtf(t.gravity * 9.81 * drop.min(t.dx));
                let runoff = rain * 0.01 + stream.min(2.) + transport[i];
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
                if (runoff > 0.04 && slope < 0.15) || t.guide[i].max(t.values[FLOW][i]) > 3. {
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
                    rain_depth: rain * 0.0008,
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
            t.flags[i] = a.flags;
        }
        for i in t.inside() {
            let a = steps[i];
            let j = a.into;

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
        // Use the post-transport bed. One representative second per pulse.
        if runs > 0 {
            for i in t.inside() {
                surface[i] = t.z(i);
            }
        }
        for _ in 0..runs {
            for i in t.inside() {
                let a = steps[i];
                t.values[WATER][i] =
                    t.values[WATER][i] * 0.92 + supply[i] * 0.08 + a.spring + a.rain_depth;
            }
            redistribute(
                n,
                &surface,
                &mut t.values[WATER],
                &mut next_water,
                &mut transport,
                alpha,
                t.gravity / (t.dx * t.dx),
            );
        }
        for i in t.inside() {
            if runs > 0 {
                t.values[FLOW][i] =
                    t.guide[i] + (steps[i].spring + transport[i]) * t.metric(i).area as f32;
            }
            let c = t.climate[i];
            let moisture = t.values[M][i];
            let h = t.values[H][i];
            t.values[F][i] = clamp(
                t.values[F][i] * retain
                    + (1. - retain)
                        * (0.64 * clamp(2. * h)
                            + 0.34 * t.material(i).fertility as f32
                            + 0.5 * c.ash)
                    + steps[i].ash,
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
fn fire_clock_subdivision() {
    let f = FireField {
        zone: 72,
        phase: 0.75,
        exposure: 0.7,
    };
    let fires = [
        f,
        FireField {
            zone: 73,
            phase: 0.9,
            exposure: 0.5,
        },
    ];
    for seed in 0..100 {
        let run = |n: usize| {
            (0..n).fold(0.7, |growth, k| {
                let dt = 100000. / n as f32;
                succession(
                    growth,
                    0.68,
                    &fires,
                    seed,
                    0.26,
                    k as f32 * dt,
                    (k + 1) as f32 * dt,
                )
                .0
            })
        };
        assert!((run(8) - run(25)).abs() < 1e-5);
        assert!((run(50) - run(25)).abs() < 1e-5);
    }
    assert!(succession(0.7, 0.7, &fires, 1, 1., 0., 3000.).0 > 0.69);
    assert!(succession(0.7, 0.7, &fires, 1, 1., 3000., 4000.).0 < 0.4);
}
#[test]
fn level_lake_and_four_inlets() {
    let bed: Vec<_> = (0..49).map(|i| (i % 4) as f32).collect();
    let mut water: Vec<_> = bed.iter().map(|b| 4. - b).collect();
    let mut next = [0.; 49];
    let mut out = [0.; 49];
    let initial = water.clone();
    redistribute(7, &bed, &mut water, &mut next, &mut out, 1., 1.);
    assert_eq!(water, initial);
    water.fill(0.);
    for i in [17, 23, 25, 31] {
        water[i] = 10.;
    }
    for _ in 0..40 {
        redistribute(7, &[0.; 49], &mut water, &mut next, &mut out, 1., 1.);
        assert!(water.iter().all(|d| (0. ..=10.).contains(d)));
        assert!((water.iter().sum::<f32>() - 40.).abs() < 0.0001);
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
            recent: vec![],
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
            lake_level: vec![0.; count],
            receiving_level: vec![0.; count],
            guide: vec![0.; count],
        };
        tile.values[B].fill(32.);
        tile.values[S].fill(0.2);
        tile
    }
    #[test]
    fn converging_glaciers_do_not_stack_a_spire() {
        let mut t = field();
        t.dx = 75.;
        let n = t.side;
        let i = (n * n + n) / 2;
        let mut till = vec![0.; n * n];
        till[i] = 900.;
        t.metrics = vec![t.metrics[0]; n * n];
        t.metrics[i].area *= 1.15;
        let incoming = till[i] * t.metric(i).area;
        spread_till(&mut t, till);
        let stored: f64 = (0..n * n)
            .map(|k| (t.values[S][k] - 0.2) as f64 * t.metric(k).area)
            .sum();
        assert!((stored / incoming - 1.).abs() < 2e-7);
        assert!(t.values[S][i] < 160.);
        assert!(t.values[S][i + 1] > 10.);
    }
    #[test]
    fn infiltration_cannot_delete_a_prescribed_river() {
        let mut t = field();
        let i = t.side / 2 * t.side + t.side / 2;
        for j in [i, i + 1] {
            t.climate[j].province = 2;
            t.climate[j].rain = 4000.;
            assert_eq!(t.material(j).id, 3);
        }
        t.guide[i] = 450.;
        route(&mut t, 0., false);
        assert_eq!(t.guide[i], 450.);
        assert!(t.values[FLOW][i] >= 450.);
        assert_eq!(t.values[FLOW][i + 1], 0.);
    }

    #[test]
    fn glacial_trough_and_moraine() {
        let mut t = field();
        let n = t.side;
        let at = |x: usize, y: usize| y * n + x;
        t.dx = 75.;
        t.metrics[0] = t.id.metric(0.5, 0.5, 75. * 512. * 8192., 512);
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
        t.values[S].fill(0.);
        t.values[B].fill(-0.9);
        t.values[B][i] = 1.;
        t.dx = 75.;
        let n = t.side;
        let mut f = Flow {
            order: vec![i + 1, i],
            line: vec![0.; n * n],
            receiver: (0..n * n).collect(),
            dinf_dir: Vec::new(),
        };
        f.receiver[i] = i + 1;
        t.values[FLOW][i] = 350.;
        let mut load = vec![0.; n * n];
        load[i] = 5000.;
        let deposited = settle_mouths(&mut t, &f, &mut load, 0.);
        // Shoaling fans out downstream. Preserve the active mouth and
        // keep the fan submerged, even if the entire load cannot settle.
        assert!(deposited > 0. && deposited <= load[i] * 0.25);
        assert!(t.z(i + 2) > -0.9 && t.z(i + 2 + n) > -0.9);
        assert_eq!(t.z(i + 1), -0.9);
        assert_eq!(t.z(i - 1), -0.9);
        assert!(t.inside().all(|k| k == i || t.z(k) < 0.));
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
    fn mixing_requires_three_distinct_arms() {
        let mut t = field();
        let center = 48 * t.side + 48;
        for j in 0..20 {
            t.guide[center + j] = 16.;
            t.guide[center + j * t.side] = 16.;
        }
        assert_eq!(junction_mixing(&t, center, 20.), 0.);
        for j in 1..20 {
            t.guide[center - j] = 16.;
        }
        assert_eq!(junction_mixing(&t, center, 20.), 1.);
        for j in 1..20 {
            t.guide[center - j] = 4.;
        }
        assert_eq!(junction_mixing(&t, center, 20.), 0.5);
    }
    #[test]
    fn cut_bank_supplies_the_point_bar() {
        let mut t = field();
        t.dx = 5.;
        let center = 48 * t.side + 48;
        for x in -8isize..=8 {
            let y = libm::round(0.10 * (x * x) as f64) as isize;
            t.guide[center.wrapping_add_signed(x + y * t.side as isize)] = 16.;
        }
        let start = t.values[S].clone();
        bank_exchange(&mut t, 0.);
        assert_eq!(start, t.values[S]);
        bank_exchange(&mut t, 1.);
        assert!(t.values[S][center - 3 * t.side] < 0.2);
        assert!(t.values[S][center + 3 * t.side] > 0.2);
        let net: f64 = t.values[S]
            .iter()
            .zip(start)
            .map(|(a, b)| (a - b) as f64)
            .sum();
        assert!(net.abs() < 1e-6);
    }
    #[test]
    fn ecology_limits() {
        assert!(growing_season(19., 4.) > growing_season(19., 80.));
        assert_eq!(growing_season(-40., 15.), 0.);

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
    fn sediment_delivery_requires_supply_and_respects_the_mouth() {
        let mut t = field();
        let n = t.side;
        let i = 48 * n + 47;
        let j = i + 1;
        for (k, bed) in t.values[B].iter_mut().enumerate() {
            *bed = if k % n < 48 { 1. } else { -10. };
        }
        let mut f = Flow {
            order: vec![j, i],
            line: vec![0.; n * n],
            receiver: (0..n * n).collect(),
            dinf_dir: Vec::new(),
        };
        f.receiver[i] = j;
        t.values[FLOW][i] = 50.;
        let mut load = vec![0.; n * n];
        let before = t.values[S].clone();
        assert_eq!(settle_mouths(&mut t, &f, &mut load, 0.), 0.);
        load[i] = 10.;
        let v = settle_mouths(&mut t, &f, &mut load, 0.);
        let stored: f64 = t
            .inside()
            .map(|k| (t.values[S][k] - before[k]) as f64 * t.metric(k).area)
            .sum();
        assert!((stored - v).abs() < 1e-4 && v > 0. && v <= 10.);
        assert_eq!(before[j], t.values[S][j]);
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
    fn lake_stage_limits_inlet_excavation() {
        let mut t = field();
        let i = 48 * t.side + 48;
        t.values[B].fill(280.);
        let bed = t.z(i);
        t.guide[i] = 19_000.;
        t.receiving_level[i] = 303.65;
        channels(&mut t, 3);
        assert_eq!(t.z(i), bed);
        assert!((t.z(i) + t.values[WATER][i] - 303.65).abs() < 0.001);
        assert_eq!(t.values[FLOW][i], 19_000.);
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
    fn wetted_width_tracks_discharge_beyond_32_cells() {
        for q in [4., 16., 256.] {
            let mut t = field();
            let i = 48 * t.side + 48;
            t.guide[i] = q;
            channels(&mut t, 5);
            let width = (i - 47..=i + 47)
                .filter(|&j| t.values[WATER][j] > 0.)
                .count();
            let cell = t.metric(i).du as f32;
            assert!((width as f32 * cell - 5. * sqrtf(q)).abs() <= cell);
            assert_eq!(t.values[FLOW][i + width / 2], q);
            if q == 256. {
                assert!(width > 65);
            }
        }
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
// Estimate lateral mixing only at a resolved confluence. Sample guide
// crossings on a ring, merging adjacent directions. Two arms are a reach
// or an elbow, even if the fitted bend has very high curvature.
fn junction_mixing(t: &TileData, i: usize, width: f32) -> f32 {
    let n = t.side;
    let cells = width / t.dx;
    if cells < 5. || t.guide[i] <= 0. {
        return 0.;
    }
    let r = (0.65 * cells).round().clamp(5., 18.) as usize;
    if i % n < r || i % n >= n - r || i / n < r || i / n >= n - r {
        return 0.;
    }
    let mut occupied = 0u32;
    let mut flux = [0f32; 32];
    let r = r as isize;
    for y in -r..=r {
        for x in -r..=r {
            let d = x * x + y * y;
            if d > r * r || d < (r - 2) * (r - 2) {
                continue;
            }
            let j = i.wrapping_add_signed(x + n as isize * y);
            let q = t.guide[j];
            if q < t.guide[i] * 0.10 {
                continue;
            }
            let angle = libm::atan2(y as f64, x as f64);
            let k = ((libm::round(angle * 16. / std::f64::consts::PI) as i32 + 16) % 32) as usize;
            occupied |= 1 << k;
            flux[k] = flux[k].max(q);
        }
    }
    // Bridge single-bin sampling gaps, then count connected sectors.
    let mask = occupied | occupied.rotate_left(1);
    let starts = mask & !mask.rotate_left(1);
    if starts.count_ones() != 3 {
        return 0.;
    }
    let mut low = f32::MAX;
    let mut high = 0f32;
    let mut angle = 32;
    for k in 0..32 {
        if starts & (1 << k) == 0 {
            continue;
        }
        let mut q = 0f32;
        let mut span = 0;
        while mask & (1 << ((k + span) % 32)) != 0 {
            q = q.max(flux[(k + span) % 32]);
            span += 1;
        }
        angle = angle.min((starts.rotate_right(k as u32) >> 1).trailing_zeros() + 1);
        low = low.min(q);
        high = high.max(q);
    }
    clamp((angle as f32 - 3.) / 5.) * sqrtf(low / high)
}

// Tidal backwater ends where the receiving column is deeper than
// the bank-full section. Keep the inlet stage at datum through this
// transition, even when the channel bed has already been eroded.
pub(crate) fn mouth_depth(q: f32, gravity: f32) -> f32 {
    2. * q / (wetted_width(q) * 0.7 * powf(q, 0.15) * powf(gravity, 0.2))
}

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
    let mut discharge = vec![0f32; n * n];
    let mut surface = vec![f32::INFINITY; n * n];
    let gravity = powf(t.gravity, -0.2);
    for i in t.inside() {
        let tidal = t.z(i) < 0.;
        let q = if tidal {
            if t.guide[i] > 0. {
                t.guide[i]
            } else if t.weights[i][3] == 1 {
                t.values[FLOW][i]
            } else {
                continue;
            }
        } else if stage == 2 {
            t.values[FLOW][i]
        } else {
            t.values[FLOW][i].max(t.guide[i])
        };
        if tidal && (q < threshold || -t.z(i) > mouth_depth(q, t.gravity)) {
            // Keep the receiver's Q until the terminal transfer is packed.
            continue;
        }
        t.values[FLOW][i] = q;
        if q < threshold {
            continue;
        }
        if stage >= 4 && t.guide[i] == 0. && t.flags[i] & 2 == 0 {
            continue;
        }
        // Hydraulic geometry in SI units. Assume mean speed increases
        // slowly with discharge and gravity. For a parabolic wetted profile
        // Q = velocity * wetted width * 2/3 * maximum water depth.
        let base = wetted_width(q);
        // Empirical expansion and scour at the merge. A loss of axial
        // velocity pays for the extra section area at unchanged Q. Never
        // sum adjacent samples of the same inherited discharge.
        let mixing = if stage == 4 {
            junction_mixing(t, i, base)
        } else {
            0.
        };
        let expansion = 1. + 0.28 * mixing;
        let wetted = base * expansion;
        let speed = 0.7 * powf(q, 0.15) / (gravity * expansion * (1. + 0.12 * mixing));
        let width = wetted / sqrtf(0.75);
        let d = 2. * q / (wetted * speed);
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
        let (ox, oy) = reach_offset(t.weights[i]);
        let r = ((width * 0.5 / met.du.min(met.dv) as f32) as isize + 1).min(n as isize);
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
                // Below one sample of width retain a connected thalweg.
                let resolved = (wetted / met.du.max(met.dv) as f32 - 1.).clamp(0., 1.) as f64;
                let u = 2. * met.dist(x as f64 - ox * resolved, y as f64 - oy * resolved) as f32
                    / width;
                let inner = (bend[0] * x as f32 + bend[1] * y as f32) / norm / (r.max(1) as f32);
                let cut = d * (1. - u * u) * (1. - 0.22 * inner.clamp(-1., 1.));
                if cut > incise[j] {
                    incise[j] = cut;
                    let shift = |d: f32| libm::roundf(d / norm * r as f32 * 0.45) as isize;
                    let bx = (i % n) as isize - x + shift(bend[0]);
                    let by = (i / n) as isize - y + shift(bend[1]);
                    let bar = by.clamp(1, n as isize - 2) as usize * n
                        + bx.clamp(1, n as isize - 2) as usize;
                    bars[j] = if bar == j { j + 1 } else { bar };
                    depth[j] = (cut - 0.25 * d).max(0.);
                    // Do not excavate a second trough below the receiving
                    // lake. A pre-existing low bed fills to its backwater.
                    surface[j] = (t.z(i) - 0.25 * d).max(t.receiving_level[i]);
                    discharge[j] = q;
                }
            }
        }
    }
    let mut plan = Vec::new();
    for i in t.inside() {
        let cut = if depth[i] > 0. {
            (t.z(i) - surface[i] + depth[i])
                .clamp(0., incise[i] + sqrtf(t.metric(i).area as f32) * 0.35)
        } else {
            incise[i]
        };
        if (stage == 4 || (stage == 5 && incise[i] > 0.)) && t.z(i) > 0. && t.values[WATER][i] < 1.5
        {
            t.values[WATER][i] = 0.;
        }
        if incise[i] > 0. {
            if depth[i] > 0. && stage >= 4 {
                t.values[FLOW][i] = discharge[i];
            }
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
