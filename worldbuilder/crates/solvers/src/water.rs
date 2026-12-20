//! Reservoirs are tracked as cubic metres of liquid water equivalent.
//! A floating ice shelf displaces its own mass and has no separate debit.
mod drainage;
mod incision;
pub(crate) mod storage;
use super::Planet;
use serde::Serialize;

const WATER: f64 = 1000.;
const ICE: f64 = 917.;
const SNOW: f64 = 300.; // settled seasonal snow

#[derive(Default, Debug, Clone, Copy, Serialize)]
pub struct Budget {
    pub total_m3: f64,
    // Sea water includes enclosed seas. Above-datum lake storage is separate.
    pub ocean_m3: f64,
    pub lake_m3: f64,
    pub enclosed_m3: f64,
    pub enclosed_basins: usize,
    pub land_ice_m3: f64,
    pub snow_m3: f64,
    pub level_m: f64,
    pub coverage: f64,
}

impl Budget {
    /// All reservoirs in liquid-equivalent m³. Enclosed seas are part of the ocean.
    pub fn accounted_m3(self) -> f64 {
        self.ocean_m3 + self.lake_m3 + self.land_ice_m3 + self.snow_m3
    }
}

fn basin(z: &[f32], area: &[f32], level: f64) -> (f64, f64) {
    let (mut volume, mut wet) = (0., 0.);
    for (&h, &a) in z.iter().zip(area) {
        let d = level - h as f64;
        if d > 0. {
            volume += d * a as f64;
            wet += a as f64;
        }
    }
    (volume, wet)
}

// The derivative of displaced volume is wetted area. The convex
// volume curve makes each Newton step an upper bound on the root.
pub(crate) fn fill(z: &[f32], area: &[f32], target: f64, guess: f64) -> (f64, f64) {
    if target <= 0. {
        return (z.iter().copied().fold(f32::INFINITY, f32::min) as f64, 0.);
    }
    let mut level = guess;
    for _ in 0..64 {
        let (actual, wet) = basin(z, area, level);
        if (actual - target).abs() <= 1e-10 * target.max(1.) {
            return (level, wet);
        }
        if wet == 0. {
            level = z.iter().copied().fold(f32::NEG_INFINITY, f32::max) as f64 + target;
        } else {
            level += (target - actual) / wet;
        }
    }
    (level, basin(z, area, level).1)
}

impl Planet {
    // Convert the descriptor's initial, ice-free wetted area to one fixed
    // volume. Quantiles are weighted by spherical cell area, not cell count.
    pub(crate) fn set_inventory(&mut self, fraction: f64) {
        let a = &self.mesh.area;
        let mut order: Vec<_> = (0..self.z.len()).collect();
        order.sort_unstable_by(|&i, &j| self.z[i].total_cmp(&self.z[j]).then(i.cmp(&j)));
        let mut remaining = fraction * a.iter().map(|&v| v as f64).sum::<f64>();
        let mut level = self.z[*order.last().unwrap()] as f64 + 1.;
        for i in order {
            remaining -= a[i] as f64;
            if remaining < 0. {
                level = self.z[i] as f64;
                break;
            }
        }
        self.reservoir = Some(basin(&self.z, a, level).0 * (self.phys.radius_km * 1000.).powi(2));
    }

    // Approximate a graded continental profile relative to the provisional
    // ice-free sea, before computing the final water and ice budgets.
    pub(crate) fn grade_margins(&mut self, myr: f64) {
        let volume = self.reservoir.unwrap_or_default();
        if volume <= 0. || myr <= 0. {
            return;
        }
        let area = &self.mesh.area;
        let r2 = (self.phys.radius_km * 1000.).powi(2);
        let (datum, _) = fill(&self.z, area, volume / r2, self.water.level_m);
        let response = 1. - libm::exp(-myr / 80.);
        let mut removed = 0.;
        let mut space = 0.;
        let profile = |h: f64| {
            if h > 0. {
                -response * h * 0.83 / (1. + (h / 3400.).powi(4))
            } else {
                -h * response * 0.91 / (1. + (h / 1450.).powi(4))
            }
        };
        for (&z, &a) in self.z.iter().zip(area) {
            let change = profile(z as f64 - datum) * a as f64;
            removed += (-change).max(0.);
            space += change.max(0.);
        }
        let scale = (removed / space.max(1e-12)).min(1.);
        for z in &mut self.z {
            let h = *z as f64 - datum;
            *z = (datum + h + profile(h) * if h < 0. { scale } else { 1. }) as f32;
        }
    }

    // At geological cadence, accumulation and melt equilibrate on each
    // exposed cell. The same inventory is used for every sampled age.
    pub(crate) fn equilibrate(&mut self, mean_temp_c: f64, dt: f64) {
        let r2 = (self.phys.radius_km * 1000.).powi(2);
        let a = &self.mesh.area;
        let area: f64 = a.iter().map(|&v| v as f64).sum();
        let initial = *self
            .reservoir
            .get_or_insert_with(|| basin(&self.z, a, 0.).0 * r2);
        let (open, _) = fill(&self.z, a, initial / r2, 0.);
        // Short zonal transport pass. Windward condensation depletes
        // downwind vapour. Snow albedo strengthens local cooling.
        if self.upwind.is_empty() {
            self.upwind = self
                .mesh
                .p
                .iter()
                .enumerate()
                .map(|(i, &p)| {
                    let east = planet_math::Z.cross(p)
                        * if p.2.abs() < 0.45 || p.2.abs() > 0.86 {
                            1.
                        } else {
                            -1.
                        };
                    self.mesh
                        .near(i)
                        .max_by(|&a, &b| {
                            east.dot(self.mesh.p[a])
                                .total_cmp(&east.dot(self.mesh.p[b]))
                        })
                        .unwrap()
                })
                .collect();
        }
        let mut vapor = vec![0.4f32; self.z.len()];
        let mut next = vapor.clone();
        for _ in 0..5 {
            for (i, out) in next.iter_mut().enumerate() {
                let j = self.upwind[i];
                *out = if self.z[i] as f64 <= open {
                    1.
                } else {
                    vapor[j] * 0.91 / (1. + (self.z[i] - self.z[j]).max(0.) * 0.0006)
                };
            }
            std::mem::swap(&mut vapor, &mut next);
        }
        let (mut ice, mut snow) = (0., 0.);
        for (i, p) in self.mesh.p.iter().enumerate() {
            let land = self.z[i] as f64 - open;
            let temp = mean_temp_c + (0.30 - p.2 * p.2) * self.phys.thermal_gradient
                - land.max(0.) * 0.0065 * self.phys.gravity_g;
            let moist = vapor[self.upwind[i]] as f64;
            let cold =
                (-temp + (-temp * 0.15).clamp(0., 3.) * moist).max(0.) * (0.62 + 0.6 * moist);
            let extent = (land / 60.).clamp(0., 1.);
            let thickness = extent * (cold * 35.).min(2800.);
            let pack = extent * ((3. - temp) * 0.22).clamp(0., 4.);
            self.present_ice[i] = thickness as f32;
            self.snow[i] = pack as f32;
            ice += a[i] as f64 * thickness;
            snow += a[i] as f64 * pack;
        }
        let scale = (initial / r2 / ((ice * ICE + snow * SNOW) / WATER).max(1e-20)).min(1.);
        ice *= scale * r2 * ICE / WATER;
        snow *= scale * r2 * SNOW / WATER;
        let liquid = (initial - ice - snow).max(0.);
        let (level, wet, enclosed, enclosed_basins) = self.storage.solve(
            &self.mesh,
            &mut self.z,
            liquid / r2,
            open,
            dt,
            &vapor,
            mean_temp_c,
            self.phys.thermal_gradient,
        );
        for i in 0..self.z.len() {
            self.present_ice[i] *= scale as f32;
            self.snow[i] *= scale as f32;
        }
        self.water = Budget {
            total_m3: initial,
            ocean_m3: liquid,
            lake_m3: 0.,
            enclosed_m3: (enclosed * r2).min(liquid),
            enclosed_basins,
            land_ice_m3: ice,
            snow_m3: snow,
            level_m: level,
            coverage: wet / area,
        };
    }

    // Only the extra grounded mass relative to today changes the ocean
    // volume. Advected floating ice is already accounted for by displacement.
    pub(crate) fn glacial_budget(&mut self) {
        let a = &self.mesh.area;
        let r2 = (self.phys.radius_km * 1000.).powi(2);
        let area: f64 = a.iter().map(|&v| v as f64).sum();
        let mut extra = 0.;
        for (i, h) in self.ice.iter_mut().enumerate() {
            *h = if self.z[i] > 0. {
                h.max(self.present_ice[i])
            } else {
                0.
            };
            extra += (*h - self.present_ice[i]) as f64 * a[i] as f64;
        }
        extra *= r2 * ICE / WATER;
        let open_water = self.water.ocean_m3 - self.water.enclosed_m3;
        let scale = (open_water / extra.max(1e-20)).min(1.);
        let mut ocean = self.z.clone();
        let mut isolated_area = 0.;
        for (i, &isolated) in self.storage.isolated.iter().enumerate() {
            if isolated {
                if ocean[i] < 0. {
                    isolated_area += a[i] as f64;
                }
                ocean[i] = 0.;
            }
        }
        for (i, h) in self.ice.iter_mut().enumerate() {
            *h = self.present_ice[i] + (*h - self.present_ice[i]) * scale as f32;
        }
        self.cycle.clear();
        self.ice_frames.clear();
        let mut state = vec![0.; self.z.len()];
        let mut moved = state.clone();
        for k in 0..12 {
            let f = phase(k);
            let mut b = self.water;
            // Solve each intermediate mass balance using local freezing
            // threshold, snow supply, ice-albedo response and basal transport.
            for (i, h) in state.iter_mut().enumerate() {
                let available = (self.ice[i] - self.present_ice[i]).max(0.) as f64;
                let mut ice = 0.;
                for _ in 0..4 {
                    let freeze =
                        ((-self.temp[i] as f64 + 6. * f + ice * 0.001 + 2.) / 12.).clamp(0., 1.);
                    let supply = (self.lgm_rain[i] as f64 / 1500.).min(1.);
                    let rate = 0.1 + freeze * 0.7 + supply * 0.2;
                    ice = available * rate * f / (1. - f + rate * f);
                }
                *h = ice;
            }
            moved.copy_from_slice(&state);
            if k > 0 && k < 11 {
                for (i, &h) in state.iter().enumerate() {
                    if h <= 0. {
                        continue;
                    }
                    for j in self.mesh.near(i) {
                        if self.z[j] <= 0. {
                            continue;
                        }
                        let head = (self.z[i] - self.z[j]) as f64 + h - state[j];
                        let transfer = (0.012 * head.max(0.)).min(0.08 * h) * a[i] as f64;
                        moved[i] -= transfer / a[i] as f64;
                        moved[j] += transfer / a[j] as f64;
                    }
                }
            }
            let frozen = (moved
                .iter()
                .zip(a)
                .map(|(&h, &area)| h * area as f64)
                .sum::<f64>()
                * r2
                * ICE
                / WATER)
                .min(open_water);
            self.ice_frames.extend(
                moved
                    .iter()
                    .enumerate()
                    .map(|(i, &h)| (h + self.present_ice[i] as f64 + self.snow[i] as f64) as u16),
            );
            b.land_ice_m3 += frozen;
            b.ocean_m3 = (b.ocean_m3 - frozen).max(0.);
            // Height samples are f32 relative to today's zero datum.
            // Use the same discretization on both sides of the balance.
            if frozen > 0. {
                let (level, wet) = fill(&ocean, a, (b.ocean_m3 - b.enclosed_m3) / r2, 0.);
                b.level_m += level.min(0.);
                b.coverage = (wet + isolated_area) / area;
            }
            self.cycle.push(b);
        }
        self.lowstand = self.cycle[11].level_m - self.water.level_m;
    }
}

pub fn phase(k: usize) -> f64 {
    let t = k as f64 / 11.;
    t * t * (3. - 2. * t)
}

#[cfg(test)]
mod tests {
    use super::*;
    use planet_core::World;
    #[test]
    fn glacial_drawdown_only_uses_connected_sea() {
        let w = World::parse(r#"{"schema_version":3,"master_seed":"ice-rim"}"#).unwrap();
        let mut p = Planet::new(&w, true);
        p.z.fill(-100.);
        for i in p.mesh.near(0) {
            p.z[i] = 50.;
        }
        p.equilibrate(90., 0.);
        assert_eq!(p.water.enclosed_basins, 1);
        assert!(p.water.enclosed_m3 > 0.);
        p.ice.fill(200.);
        p.glacial_budget();
        let r2 = (p.phys.radius_km * 1000.).powi(2);
        for b in &p.cycle {
            assert_eq!(b.enclosed_m3, p.water.enclosed_m3);
            let liquid =
                p.z.iter()
                    .zip(&p.mesh.area)
                    .enumerate()
                    .map(|(i, (&h, &a))| {
                        let fall = if i == 0 {
                            0.
                        } else {
                            b.level_m - p.water.level_m
                        };
                        (fall - h as f64).max(0.) * a as f64
                    })
                    .sum::<f64>()
                    * r2;
            assert!((liquid / b.ocean_m3 - 1.).abs() < 1e-8);
        }
        assert!(p.lowstand < 0.);
    }

    #[test]
    fn intermediate_sheets_are_solved() {
        let w = World::parse(r#"{"schema_version":3,"master_seed":"atlas"}"#).unwrap();
        let p = Planet::build(&w, true);
        let n = p.z.len();
        assert_eq!(p.ice_frames.len(), 12 * n);
        assert!((0..n).any(|i| (p.ice_frames[5 * n + i] as f64
            - (p.ice_frames[i] as f64 * (1. - phase(5))
                + p.ice_frames[11 * n + i] as f64 * phase(5)))
        .abs()
            > 1.));
        for b in &p.cycle {
            assert!((b.accounted_m3() / b.total_m3 - 1.).abs() < 1e-9);
        }
    }
    #[test]
    fn faint_star_changes_ice_at_fixed_water_mass() {
        let mut w = World::parse(r#"{"schema_version":2,"master_seed":"faint"}"#).unwrap();
        let mut p = Planet::new(&w, true);
        let z: Vec<_> = p.mesh.p.iter().map(|v| (v.0 * 1800.) as f32).collect();
        let [flux, temp] = p.phys.epoch(&w, 4540.);
        assert!((flux / p.phys.flux - 0.7).abs() < 1e-10);
        assert_eq!(p.phys.epoch(&w, 10000.), [flux, temp]);
        p.z.clone_from(&z);
        p.equilibrate(temp, 0.);
        let early = p.water;
        p.z = z;
        p.equilibrate(p.phys.mean_temp_c, 0.);
        assert_eq!(early.total_m3, p.water.total_m3);
        assert!(early.land_ice_m3 > p.water.land_ice_m3);
        assert!(early.level_m < p.water.level_m);
        w.overrides.insert("star.early_fraction".into(), 1.);
        assert_eq!(p.phys.epoch(&w, 4540.), p.phys.epoch(&w, 0.));
        w.overrides.insert("star.early_fraction".into(), 0.3);
        w.overrides.insert("override.flux".into(), 500.);
        let c = planet_core::Physics::new(&w);
        assert_eq!(c.epoch(&w, 4540.), [500., c.mean_temp_c]);
    }
    #[test]
    fn changing_basins_freeze_and_thaw() {
        let w = World::parse(r#"{"schema_version":2,"master_seed":"water"}"#).unwrap();
        let mut p = Planet::new(&w, true);
        let z: Vec<_> = p.mesh.p.iter().map(|v| (v.0 * 1700.) as f32).collect();
        let mut total = 0.;
        for (k, c) in [70., -10., 70.].into_iter().enumerate() {
            p.phys.mean_temp_c = c;
            p.z.clone_from(&z);
            p.equilibrate(p.phys.mean_temp_c, 0.);
            let b = p.water;
            if k == 0 {
                total = b.total_m3;
            }
            let r2 = (p.phys.radius_km * 1000.).powi(2);
            let volume = |h: &[f32]| {
                h.iter()
                    .zip(&p.mesh.area)
                    .map(|(&v, &a)| v as f64 * a as f64 * r2)
                    .sum::<f64>()
            };
            let mass = basin(&p.z, &p.mesh.area, 0.).0 * r2 * WATER
                + volume(&p.present_ice) * ICE
                + volume(&p.snow) * SNOW;
            assert!((mass / total / WATER - 1.).abs() < 1e-6);
            if k == 1 {
                assert!(b.level_m < 0. && b.snow_m3 > 0. && b.land_ice_m3 > 0.);
            } else {
                assert!((b.ocean_m3 - total).abs() < total * 1e-8);
            }
        }
        p.z = z.iter().map(|&h| h * 1.5).collect();
        p.equilibrate(p.phys.mean_temp_c, 0.);
        assert!(p.water.coverage < 0.5 && p.water.level_m < 0.);
        p.ice.fill(500.);
        p.glacial_budget();
        assert!(p.lowstand < 0.);
        for b in &p.cycle {
            assert!((b.accounted_m3() - total).abs() < total * 1e-9);
        }
    }
}
