//! Coarse global surface running on the same clock as crust and mantle.
//! Rates between geological steps are time averages. Resolve the last Myr
//! more closely so the same dated climate can drive local refinements.
use crate::{flood::priority, mantle::Ledger};
use libm::{cos, exp, sqrt};
use planet_core::{Physics, World};
use planet_topology::ico::Globe;
use serde::Serialize;

#[derive(Default, Debug, Serialize)]
pub struct History {
    pub age_myr: f64,
    pub mantle: Ledger,
    pub activity: f64,
    pub magma_solid_myr: Option<f64>,
    pub ocean_rainout_myr: Option<f64>,
    pub tectonic_onset_myr: Option<f64>,
    pub tectonic_regime: u8,
    pub melt_frac: f64,
    pub liquid_frac: f64,
    pub core_progress: f64,
    pub plate_mobility: f64,
    pub craton_growth_km3: f64,
    pub craton_area_frac: f64,
    pub arc_growth_km3: f64,
    pub fracture_area_frac: f64,
    pub water_delivered_m3: f64,
    pub late_impacts: u32,
    pub surface_steps: u32,
    pub deep_crust_km3: f64,
    pub recycled_km3: f64,
    pub max_root_km: f64,
    pub transport_steps: u64,
    pub rock_m3: f64,
    pub deposited_m3: f64,
    pub frozen_m3: f64,
    pub water_residual: f64,
    pub remap_correction_m: f64,
    pub mean_surface_change_m: f64,
    pub runoff_m3_s: f64,
    pub cover: f64,
    pub torque: f64,
}
#[derive(Clone, Copy, Debug, Serialize, Default)]
pub struct ClimatePoint {
    pub before_yr: f64,
    pub ice: f64,
    pub rain: f64,
    pub cover: f64,
    pub frozen_m3: f64,
}
pub fn sample(records: &[ClimatePoint], before_yr: f64) -> ClimatePoint {
    if records.is_empty() {
        return ClimatePoint {
            rain: 1.,
            ..Default::default()
        };
    }
    let k = records.partition_point(|p| p.before_yr > before_yr);
    let a = records[k.saturating_sub(1)];
    let b = records[k.min(records.len() - 1)];
    let f = ((a.before_yr - before_yr) / (a.before_yr - b.before_yr).max(1e-12)).clamp(0., 1.);
    let mix = |a: f64, b: f64| a + (b - a) * f;
    ClimatePoint {
        before_yr,
        ice: mix(a.ice, b.ice),
        rain: mix(a.rain, b.rain),
        cover: mix(a.cover, b.cover),
        frozen_m3: mix(a.frozen_m3, b.frozen_m3),
    }
}
pub(crate) struct Surface {
    ice: Vec<f64>,
    cover: Vec<f64>,
    pub soil: Vec<f64>,
    pub relief: Vec<f64>,
    humid: Vec<f64>,
    q: Vec<f64>,
    prev: Vec<f32>,
    rain: Vec<f32>,
    pub archive: Vec<[f32; 3]>,
    next: Vec<f32>,

    phase: f64,
}
impl Surface {
    pub fn new(n: usize) -> Self {
        Self {
            ice: vec![0.; n],
            cover: vec![0.; n],
            soil: vec![0.; n],
            relief: vec![0.; n],
            humid: vec![0.; n],
            q: vec![0.; n],
            prev: vec![],
            rain: vec![0.; n],
            archive: vec![],
            next: vec![0.; n],

            phase: 0.,
        }
    }
    pub fn field(&self, i: usize) -> [f64; 4] {
        [
            self.rain[i] as f64 / 2.5,
            self.cover[i],
            self.ice[i] / 3200.,
            self.humid[i],
        ]
    }
    pub fn inheritance(&self) -> Vec<f32> {
        self.soil
            .iter()
            .zip(&self.cover)
            .map(|(s, c)| (0.6 * c + 0.4 * s / (s + 2.)) as f32)
            .collect()
    }
    #[allow(clippy::too_many_arguments)]
    pub fn advance(
        &mut self,
        w: &World,
        phys: &Physics,
        mesh: &Globe,
        z: &[f32],
        inventory: f64,
        from: f64,
        to: f64,
        temp_offset_c: f64,
        log: &mut History,
        recent: &mut Vec<ClimatePoint>,
    ) {
        let n = mesh.p.len();
        let r2 = (phys.radius_km * 1000.).powi(2);
        if self.prev.is_empty() {
            self.prev = z.to_vec();
        }
        let mut time = from;
        let mut h = vec![0f32; n];
        let intensity = w.get("climate.glacial_intensity");
        let ecc = w.get("orbit.eccentricity");
        let orbit = (phys.year_days / 365.25).clamp(0.35, 3.);
        let window = w.clock().age.min(1.);
        self.relief.fill(0.);
        let mut tree = vec![0; n];
        let mut order = Vec::new();
        loop {
            let end = if time > window {
                (time - 0.25).max(window).max(to)
            } else {
                (time - 0.001).max(to)
            };
            let dt = time - end;
            let f = if from > to {
                (from - end) / (from - to)
            } else {
                1.
            };
            let [_, epoch_mean] = phys.epoch(w, end);
            let mean = epoch_mean + temp_offset_c;
            // Three idealized orbital bands. Long steps integrate the
            // cycle mean instead of aliasing it into slow plate motion.
            let phase = |period: f64| {
                if dt > 0.02 {
                    0.5
                } else {
                    0.5 - 0.5 * cos(std::f64::consts::TAU * end / (period * orbit))
                }
            };
            let ob = phys.season_factor;
            let forcing =
                (phase(0.100) * (0.6 + ecc) + phase(0.041) * 0.27 * ob + phase(0.023) * 0.13)
                    / (0.73 + ecc + 0.27 * ob);
            let lag = if forcing > self.phase { 0.012 } else { 0.003 };
            self.phase += (forcing - self.phase) * (1. - exp(-dt / lag));
            let cool = self.phase * 6. * intensity * (0.7 + 0.25 * ob + 3. * ecc);
            for (i, v) in h.iter_mut().enumerate() {
                *v = (self.prev[i] as f64 * (1. - f) + z[i] as f64 * f + (1. - f) * self.relief[i])
                    as f32;
            }
            // Interpolate signed clearance. The fine solve already includes
            // water storage, flexure and thermal relief at both endpoints.
            let sea = 0.;
            if order.is_empty() || dt > 0.01 {
                let drainage = priority(&h, |i| h[i] as f64 <= sea, |i| mesh.near(i));
                tree = drainage.receiver;
                order = drainage.order;
            }
            let (mut frozen, mut rain, mut biomass, mut area) = (0., 0., 0., 0.);
            let mut runoff = 0.;
            for (i, p) in mesh.p.iter().enumerate() {
                let a = mesh.area[i] as f64 * r2;
                let land = h[i] as f64 - sea;
                let t = mean - cool + (0.30 - p.2 * p.2) * phys.thermal_gradient
                    - land.max(0.) * 0.0065 * phys.gravity_g;
                let up = mesh
                    .near(i)
                    .map(|j| self.humid[j] / (1. + (h[i] - h[j]).max(0.) as f64 * 0.0007))
                    .sum::<f64>()
                    / mesh.near(i).count() as f64;
                let supply = if inventory == 0. {
                    0.
                } else if land <= 0. {
                    1.
                } else {
                    (0.06 + up * 0.89 + 0.04 * self.cover[i]).min(1.)
                };
                self.next[i] = supply as f32;
                let precip = supply * exp(((t - 12.) * 0.025).clamp(-3., 1.));
                self.rain[i] = precip as f32;
                let ice = (-t * 43.).clamp(0., 3200.) * (0.3 + 0.7 * supply);
                let growth = if mean > 95.0 {
                    0.
                } else {
                    (1. - ((t - 19.) / 30.).powi(2)).max(0.) * (precip * 2.).min(1.)
                };
                if land > 0. && inventory > 0. {
                    self.ice[i] += (ice - self.ice[i])
                        * (1. - exp(-dt / if ice > self.ice[i] { 0.009 } else { 0.003 }));
                    let cover = growth / (1. + self.ice[i]);
                    // Establishment takes sustained favourable conditions.
                    // Submergence and glaciation can clear a site quickly.
                    let lag = if cover > self.cover[i] {
                        45. / (0.25 + growth)
                    } else {
                        0.004
                    };
                    self.cover[i] += (cover - self.cover[i]) * (1. - exp(-dt / lag));
                    area += a;
                    biomass += self.cover[i] * a;
                    rain += precip * a;
                } else {
                    self.ice[i] = 0.;
                    self.cover[i] = 0.;
                }
                frozen += self.ice[i] * 0.917 * a;
                self.q[i] = if land > 0. {
                    a * precip * (0.58 - 0.3 * self.cover[i]) / 31557600.
                } else {
                    0.
                };
                runoff += self.q[i];
            }
            if frozen > inventory {
                for v in &mut self.ice {
                    *v *= inventory / frozen;
                }
                frozen = inventory;
            }

            for (i, v) in self.humid.iter_mut().enumerate() {
                *v = self.next[i] as f64;
            }
            for &i in order.iter().rev() {
                let j = tree[i];
                if j == i {
                    continue;
                }
                let drop = (h[i] - h[j]).max(0.) as f64;
                let power = sqrt(self.q[i] / 10000.) + self.ice[i] / 800.;
                // Integrated runoff pulses and glacial abrasion. Remove loose
                // sediment first, deliver the same volume to the receiver.
                let dz = (dt * power * 0.0015 * drop / (1. + self.cover[i]))
                    .min(0.08 * drop)
                    .min(6. * dt);
                self.q[j] += self.q[i];
                self.soil[i] = (self.soil[i] - dz).max(0.);
                self.relief[i] -= dz;
                let deposit = dz * mesh.area[i] as f64 / mesh.area[j] as f64;
                self.relief[j] += deposit;
                self.soil[j] += deposit;
                log.rock_m3 += dz * mesh.area[i] as f64 * r2;
                log.deposited_m3 += deposit * mesh.area[j] as f64 * r2;
            }
            log.surface_steps += 1;
            log.frozen_m3 = frozen;

            log.cover = biomass / area.max(1.);
            log.runoff_m3_s = runoff;
            if end <= window && recent.last().is_none_or(|p| p.before_yr > end * 1e6) {
                for i in 0..n {
                    self.archive
                        .push([self.rain[i], self.cover[i] as f32, self.ice[i] as f32]);
                }
                recent.push(ClimatePoint {
                    before_yr: end * 1e6,
                    ice: self.phase,
                    rain: rain / area.max(1.),
                    cover: log.cover,
                    frozen_m3: frozen,
                });
            }
            if end <= to {
                break;
            }
            time = end;
        }
        self.prev.copy_from_slice(z);
    }
}
