//! Sub-grid relief added at the drainage pass has never seen erosion.
//! Integrate a bounded stream-power step on each updated graph. The
//! implicit downstream bed lets a flowing outlet incise its sill.
use super::Planet;
use crate::flood::Flow;

pub(super) fn grade(t: &mut Planet, flow: &Flow, elapsed: f64) {
    let g = &t.mesh;
    let n = g.p.len();
    let mut cut = vec![0.; n];
    let mut sink = vec![0usize; n];
    let mut load = vec![0.; n];
    let mut space = vec![0.; n];
    let mut marine = Vec::new();
    let mut deposit = vec![0.; n];
    let mut is_sill = vec![false; n];
    let area = |i: usize| g.area[i] as f64;
    let depth = |i: usize| t.z[i] as f64;
    // Detect overflowing humid lake sills along the entire trunk path to the sea
    // (~1800 km) so stacked upland lips breach cleanly without stalling on mid-trunk benches.
    let _prof_sw = crate::prof::scope("incision.sill_walk");
    let edge_km = t.phys.radius_km * libm::sqrt(4. * std::f64::consts::PI / n as f64);
    let sill_hops = (libm::round(1800.0 / edge_km) as usize).clamp(8, 72);
    for (i, &j) in flow.receiver.iter().enumerate() {
        if j != i
            && depth(i) > 0.
            && t.lake[i] > 0.
            && !t.salt[i]
            && depth(j) > 0.
            && t.lake[j] == 0.
        {
            let mut cur = j;
            for _ in 0..sill_hops {
                if depth(cur) <= 0. {
                    break;
                }
                if t.lake[cur] == 0. {
                    if is_sill[cur] {
                        break;
                    }
                    is_sill[cur] = true;
                }
                let next = flow.receiver[cur];
                if next == cur {
                    break;
                }
                cur = next;
            }
        }
    }
    drop(_prof_sw);
    let _prof_fc = crate::prof::scope("incision.flow_cut");
    let has_deep_ocean = (0..n).any(|i| depth(i) < -500.);
    for &i in &flow.order {
        let j = flow.receiver[i];
        if depth(i) <= 0. {
            sink[i] = i;
            space[i] = (-depth(i) - 25.).max(0.) * area(i);
            continue;
        }
        if i == j || t.lake[i] > 0. {
            if has_deep_ocean
                && i != j
                && !t.salt[i]
                && depth(i) > 0.
                && t.lake[i] > 0.
                && (flow.line[i] as f64 - depth(i)) < 120.0
                && (t.lake[j] == 0. || cut[j] > 0.)
                && (is_sill[j] || cut[j] > 0.)
            {
                let eff_base = (depth(j) - cut[j]).max(0.);
                if depth(i) > eff_base + 0.01 {
                    sink[i] = sink[j];
                    let length = (g.p[i] - g.p[j]).len() * t.phys.radius_km;
                    let rate =
                        elapsed.min(24.) * 18.0 * libm::sqrt(t.q[i].max(1.) as f64 / 100.) / length;
                    cut[i] = (depth(i) - eff_base).max(0.) * rate / (1. + rate);
                    load[sink[i]] += cut[i] * area(i);
                    continue;
                }
            }
            // Carry sediment across a lake to a common trap. Leave
            // room for the drop in head if its outlet has just incised.
            sink[i] = if t.z[j] > 0. && t.lake[j] > 0. && j != i {
                sink[j]
            } else {
                i
            };
            let k = sink[i];
            let stage = flow.line[k] as f64 - cut[flow.receiver[k]];
            deposit[i] = ((depth(i) + t.lake[i] as f64).min(stage) - depth(i)).max(0.) * area(i);
            space[k] += deposit[i];
            continue;
        }
        sink[i] = sink[j];
        let length = (g.p[i] - g.p[j]).len() * t.phys.radius_km;
        // An effective 1 km/Myr response at Q = 100 m³/s, limited
        // to the most recent 24 Myr of the resolved drainage pattern,
        // with accelerated knickpoint incision on overflowing lake sills.
        let sill_boost = if is_sill[i] { 18.0 } else { 1.0 };
        let rate = elapsed.min(24.) * sill_boost * libm::sqrt(t.q[i] as f64 / 100.) / length;
        let base = (depth(j) + t.lake[j] as f64 - cut[j]).max(0.);
        cut[i] = (depth(i) - base).max(0.) * rate / (1. + rate);
        load[sink[i]] += cut[i] * area(i);
    }
    // Spread deltas onto the adjacent submerged shelf (up to 5 rings / 96 cells)
    // so rivers do not stall on flat prograded shelves at fine mesh levels.
    drop(_prof_fc);
    let _prof_mf = crate::prof::scope("incision.marine_fans");
    let mut fans = vec![0usize; n];
    let mut mouth_fans: Vec<Vec<usize>> = Vec::new();
    let mut seen_stamp = vec![0u32; n];
    let mut cur_stamp = 0u32;
    let mut bfs = std::collections::VecDeque::new();
    for (i, &volume) in load.iter().enumerate() {
        if depth(i) <= 0. && volume > 0. {
            marine.push(i);
            cur_stamp = cur_stamp.wrapping_add(1);
            let mut fan = Vec::new();
            let mut fan_cap = 0.;
            bfs.clear();
            seen_stamp[i] = cur_stamp;
            fan.push(i);
            fan_cap += space[i];
            bfs.push_back((i, 0u8));
            for j in g.near(i) {
                if depth(j) <= 0. && seen_stamp[j] != cur_stamp {
                    seen_stamp[j] = cur_stamp;
                    fan.push(j);
                    fan_cap += space[j];
                    bfs.push_back((j, 1));
                }
            }
            while fan_cap < volume && fan.len() < 96 {
                let Some((u, ring)) = bfs.pop_front() else {
                    break;
                };
                if ring >= 5 {
                    continue;
                }
                for j in g.near(u) {
                    if fan.len() >= 96 {
                        break;
                    }
                    if depth(j) <= 0. && seen_stamp[j] != cur_stamp {
                        seen_stamp[j] = cur_stamp;
                        fan.push(j);
                        fan_cap += space[j];
                        bfs.push_back((j, ring + 1));
                    }
                }
            }
            for &j in &fan {
                fans[j] += 1;
            }
            mouth_fans.push(fan);
        }
    }
    let mut leftover: Vec<(usize, f64, f64)> = Vec::new();
    for (&i, mut fan) in marine.iter().zip(mouth_fans) {
        let orig_load = load[i];
        let mut left = orig_load;
        fan.sort_unstable_by(|&a, &b| t.z[b].total_cmp(&t.z[a]).then(a.cmp(&b)));
        for j in fan {
            let placed = left.min(space[j] / fans[j] as f64);
            deposit[j] += placed;
            left -= placed;
        }
        load[i] = (orig_load - left) / orig_load;
        if left > 1e-12 {
            leftover.push((i, orig_load, left));
        }
    }
    // Distal submarine-canyon turbidite overflow onto deep ocean floor (< -500 m)
    // so fine-mesh shelf saturation never freezes continental sill incision.
    drop(_prof_mf);
    let _prof_tb = crate::prof::scope("incision.turbidite");
    if !leftover.is_empty() {
        let mut deep_cap = 0.0_f64;
        for j in 0..n {
            if depth(j) < -500. {
                deep_cap += (space[j] - deposit[j]).max(0.);
            }
        }
        if deep_cap > 1e-12 {
            let total_left: f64 = leftover.iter().map(|&(_, _, l)| l).sum();
            let frac = (total_left / deep_cap).min(1.);
            let mut absorbed = 0.0_f64;
            for j in 0..n {
                if depth(j) < -500. {
                    let add = (space[j] - deposit[j]).max(0.) * frac;
                    deposit[j] += add;
                    absorbed += add;
                }
            }
            let share = (absorbed / total_left).min(1.);
            for (i, orig_load, left) in leftover {
                load[i] = (orig_load - left * (1. - share)) / orig_load;
            }
        }
    }
    // Limit source erosion to available accommodation. All terms are
    drop(_prof_tb);
    // metres times solid angle, including on the twelve pentagons.
    // Reuse space for the settled fraction, load for the eroded fraction.
    for i in 0..n {
        if depth(i) > 0. {
            // Let trapping decline with remaining accommodation during
            // this finite step. Solving P = load * (1 - P / space)
            // implicitly preserves bed relief even for an overloaded lake.
            // Both fractions move the same volume. Unaccepted sediment
            // stays at its source, just as for a shelf with no space.
            let total = space[i] + load[i];
            if total > 0. {
                (space[i], load[i]) = (load[i] / total, space[i] / total);
            }
        }
    }
    for i in 0..n {
        let k = sink[i];
        if depth(i) > 0. && t.lake[i] > 0. {
            deposit[i] *= space[k];
        }
    }
    for i in 0..n {
        let k = sink[i];
        t.z[i] += (deposit[i] / area(i) - cut[i] * load[k]) as f32;
    }
    // Basin-wide monotone rim-donor playa/pediment grading for shallow closed
    // salt basins (max rim depth <= 220 m; deep tectonic grabens remain preserved).
    // Strictly never mines cells below `spill`, preventing exposed-bank oscillation.
    let _prof_sg = crate::prof::scope("incision.salt_grading");
    if elapsed > 0. {
        use std::collections::BTreeMap;
        struct BasinInfo {
            max_rim_depth: f64,
            spill_line: f32,
            wet_cells: Vec<usize>,
            dry_cells: Vec<usize>,
        }
        impl Default for BasinInfo {
            fn default() -> Self {
                Self {
                    max_rim_depth: 0.,
                    spill_line: f32::NEG_INFINITY,
                    wet_cells: Vec::new(),
                    dry_cells: Vec::new(),
                }
            }
        }
        let scale = (elapsed / 12.).min(1.);
        let mut basins: BTreeMap<u32, BasinInfo> = BTreeMap::new();
        // Pass 1: collect wet cells of closed salt basins.
        for i in 0..n {
            if t.z[i] <= 0. || !t.salt[i] || t.lake[i] <= 0. {
                continue;
            }
            let info = basins.entry(t.basin[i]).or_default();
            let rim_depth = (flow.line[i] - t.z[i]).max(0.) as f64;
            if rim_depth > info.max_rim_depth {
                info.max_rim_depth = rim_depth;
            }
            if flow.line[i] > info.spill_line {
                info.spill_line = flow.line[i];
            }
            info.wet_cells.push(i);
        }
        basins.retain(|_, info| {
            !info.wet_cells.is_empty() && info.max_rim_depth > 0. && info.max_rim_depth <= 220.0
        });
        if !basins.is_empty() {
            // Pass 2: watershed cells strictly above spill are donors; exposed dry pan
            // floor cells below spill are receivers (never mined).
            for j in 0..n {
                if t.z[j] > 0. && t.lake[j] == 0. {
                    if let Some(info) = basins.get_mut(&t.basin[j]) {
                        if t.z[j] > info.spill_line {
                            info.dry_cells.push(j);
                        } else if t.z[j] < info.spill_line {
                            info.wet_cells.push(j);
                        }
                    }
                }
            }
            // Pass 3: add immediate dry rim-divide neighbors strictly above spill.
            seen_stamp.fill(0);
            cur_stamp = 0;
            let mut donor_count = vec![0usize; n];
            for info in basins.values_mut() {
                cur_stamp = cur_stamp.wrapping_add(1);
                for &j in &info.dry_cells {
                    seen_stamp[j] = cur_stamp;
                }
                for &i in &info.wet_cells {
                    for j in g.near(i) {
                        if t.z[j] > info.spill_line && t.lake[j] == 0. && seen_stamp[j] != cur_stamp
                        {
                            seen_stamp[j] = cur_stamp;
                            info.dry_cells.push(j);
                        }
                    }
                }
                for &j in &info.dry_cells {
                    donor_count[j] += 1;
                }
            }
            let mut delta_vol = vec![0.0_f64; n];
            let mut snap_spill: Vec<(usize, f32)> = Vec::new();
            for info in basins.into_values() {
                if info.dry_cells.is_empty() {
                    continue;
                }
                let spill = info.spill_line;
                let mut need_vol = 0.0_f64;
                for &i in &info.wet_cells {
                    need_vol += (spill - t.z[i]).max(0.) as f64 * area(i);
                }
                let mut avail_vol = 0.0_f64;
                let mut donors: Vec<(usize, f64)> = Vec::with_capacity(info.dry_cells.len());
                for j in info.dry_cells {
                    let avail_h = (t.z[j] - spill).max(0.) as f64 * 0.72;
                    let dv_cap = avail_h * scale * area(j) / donor_count[j].max(1) as f64;
                    if dv_cap > 0. {
                        avail_vol += dv_cap;
                        donors.push((j, dv_cap));
                    }
                }
                let moved = need_vol.min(avail_vol);
                if moved > 1e-12 && need_vol > 0. && avail_vol > 0. {
                    let take_frac = moved / avail_vol;
                    let fill_frac = moved / need_vol;
                    let filled_all = moved >= need_vol * (1. - 1e-9);
                    for (j, dv_cap) in donors {
                        delta_vol[j] -= dv_cap * take_frac;
                    }
                    for i in info.wet_cells {
                        delta_vol[i] += ((spill - t.z[i]).max(0.) as f64 * area(i)) * fill_frac;
                        if filled_all {
                            snap_spill.push((i, spill));
                        }
                    }
                }
            }
            for i in 0..n {
                if delta_vol[i] != 0. {
                    t.z[i] += (delta_vol[i] / area(i)) as f32;
                }
            }
            for (i, spill) in snap_spill {
                if delta_vol[i] > 0. {
                    t.z[i] = t.z[i].max(spill);
                }
            }
        }
    }
}

#[test]
fn overloaded_shallow_lake_preserves_relief_and_sediment() {
    let w = planet_core::World::parse(r#"{"schema_version":3,"master_seed":"silt"}"#).unwrap();
    let mut t = Planet::new(&w, true);
    t.z.fill(-20.);
    for j in t.mesh.near(0) {
        for k in t.mesh.near(j) {
            t.z[k] = 100.;
        }
    }
    let bed: Vec<_> = t.mesh.near(0).collect();
    for (offset, &j) in bed.iter().enumerate() {
        t.z[j] = 94. + offset as f32;
    }
    t.z[0] = 1500.;
    t.q[0] = 10000.;
    let flow = crate::flood::priority(&t.z, |i| t.z[i] <= 0., |i| t.mesh.near(i));
    t.lake = flow.line.iter().zip(&t.z).map(|(h, z)| h - z).collect();
    let before = t.z.clone();
    grade(&mut t, &flow, 10.);
    assert!(bed.iter().all(|&i| t.z[i] > before[i] && t.z[i] < 100.));
    assert!(bed.windows(2).all(|p| t.z[p[0]] < t.z[p[1]]));
    let change = |i: usize| (t.z[i] - before[i]) as f64 * t.mesh.area[i] as f64;
    let settled: f64 = bed.into_iter().map(change).sum();
    assert!((settled + change(0)).abs() < 1e-5 * settled);
}

#[test]
fn incision_obeys_storage_and_conserves_solid_volume() {
    use planet_core::World;
    let w = World::parse(r#"{"schema_version":3,"master_seed":"fan"}"#).unwrap();
    let mut t = Planet::new(&w, true);
    for sea in [-20., -1400.] {
        t.z.fill(sea);
        // A central hill sheds material into a ring lake behind
        // a higher rim, which drains into the surrounding ocean.
        for j in t.mesh.near(0) {
            for k in t.mesh.near(j) {
                t.z[k] = 380.;
            }
        }
        for j in t.mesh.near(0) {
            t.z[j] = 15.;
        }
        t.z[0] = 600.;
        let flow = crate::flood::priority(&t.z, |i| t.z[i] <= 0., |i| t.mesh.near(i));
        t.q = vec![1200.; t.z.len()];
        t.lake = flow.line.iter().zip(&t.z).map(|(h, z)| h - z).collect();
        let before = t.z.clone();
        grade(&mut t, &flow, 0.);
        assert_eq!(before, t.z);
        grade(&mut t, &flow, 10.);
        let mut delta = 0.;
        let mut moved = 0.;
        for (i, &z) in before.iter().enumerate() {
            if z < 0. {
                assert!(t.z[i] <= z.max(-25.));
            }
            let change = (t.z[i] as f64 - z as f64) * t.mesh.area[i] as f64;
            delta += change;
            moved += change.abs();
        }
        assert!(delta.abs() < 1e-6 * moved, "{delta} of {moved}");
        assert!(t.z[0] < before[0]);
        assert!(t
            .mesh
            .near(0)
            .any(|i| t.z[i] > before[i] && t.z[i] <= flow.line[i]));
        if sea < -25. {
            assert!(t.z.iter().any(|&v| v > sea && v < 0.));
        }
    }
}
