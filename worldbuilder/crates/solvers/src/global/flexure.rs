//! Physical hydro-isostasy and age-dependent elastic lithosphere flexure.
//! Conserves total area-weighted vertical displacement while producing both
//! flexural moats/foreland troughs and peripheral forebulges around surface loads.
use super::{transport::Column, Planet};
use libm::{pow, sqrt};

const YOUNGS_MODULUS_PA: f64 = 7.0e10;
const POISSON: f64 = 0.25;
const RHO_MANTLE: f64 = 3300.0;
const RHO_CRUST: f64 = 2750.0;
const RHO_BASALT: f64 = 2900.0;
const RHO_ICE: f64 = 917.0;
const RHO_WATER: f64 = 1025.0;

#[inline]
pub(super) fn elastic_thickness_km(f: &Column) -> f64 {
    if f.continent() {
        (14.0 + 48.0 * f.craton.clamp(0., 1.) - 6.0 * f.weakness.clamp(0., 1.)).clamp(8.0, 68.0)
    } else {
        (3.0 + 2.7 * sqrt(f.age.clamp(0., 180.0))).clamp(3.0, 42.0)
    }
}

#[inline]
pub(super) fn flexural_parameter_km(te_km: f64, gravity_g: f64) -> f64 {
    let g = 9.81 * gravity_g.max(0.05);
    let te_m = te_km * 1000.0;
    let d = YOUNGS_MODULUS_PA * te_m * te_m * te_m / (12.0 * (1.0 - POISSON * POISSON));
    pow(4.0 * d / (RHO_MANTLE * g), 0.25) / 1000.0
}

/// Two-stage conservative elastic plate response:
/// 1) 6 explicit area-conserving variable-stiffness smoothing sweeps (flexural wavelength),
/// 2) 1 symmetric area-conserving Laplacian subtraction generating peripheral forebulges.
fn flex_filter(
    g: &planet_topology::ico::Globe,
    w_airy: &[f64],
    alpha_km: &[f64],
    spacing_km: f64,
    forebulge: bool,
    out: &mut [f64],
) {
    let n = g.p.len();
    let mut c = vec![0.; n];
    let mut rate = vec![0.; n];
    let mut b = vec![0.; n];
    for i in 0..n {
        let ratio = alpha_km[i] / spacing_km.max(1e-6);
        let ci = (ratio * ratio).clamp(0.15, 16.0);
        c[i] = ci;
        rate[i] = (ci / 18.0).min(0.14);
        b[i] = 0.08 * (ci.min(6.0) / 6.0);
    }
    let mut u = w_airy.to_vec();
    let mut flux = vec![0.; n];
    for _ in 0..6 {
        flux.fill(0.);
        for i in 0..n {
            let ai = g.area[i] as f64;
            for j in g.near(i) {
                if j <= i {
                    continue;
                }
                let aj = g.area[j] as f64;
                let cond = 0.5 * (rate[i] + rate[j]) * ai.min(aj);
                let ex = (u[j] - u[i]) * cond;
                flux[i] += ex;
                flux[j] -= ex;
            }
        }
        for i in 0..n {
            u[i] += flux[i] / g.area[i] as f64;
        }
    }
    if !forebulge {
        out.copy_from_slice(&u);
        return;
    }
    flux.fill(0.);
    for i in 0..n {
        let ai = g.area[i] as f64;
        for j in g.near(i) {
            if j <= i {
                continue;
            }
            let aj = g.area[j] as f64;
            let w_edge = 0.5 * (b[i] + b[j]) * ai.min(aj);
            let ex = (u[j] - u[i]) * w_edge;
            flux[i] += ex;
            flux[j] -= ex;
        }
    }
    for i in 0..n {
        out[i] = u[i] - flux[i] / g.area[i] as f64;
    }
}

/// Apply coupled hydro-isostatic water loading and age-dependent elastic flexure
/// (volcanic edifices, orogenic thrust loads, grounded ice, and ocean water load).
pub(super) fn apply_flexure(t: &mut Planet, rock: &[Column], liquid_budget: f64) {
    let g = &t.mesh;
    let n = g.p.len();
    if n == 0 {
        return;
    }
    let grav = t.phys.gravity_g.max(0.05);
    let r_km = t.phys.radius_km;
    let r2_m2 = (r_km * 1000.0).powi(2);
    let spacing_km = r_km * sqrt(4.0 * std::f64::consts::PI / n as f64);

    let datum = if liquid_budget > 0. {
        Some(crate::water::fill(&t.z, &g.area, liquid_budget / r2_m2, t.water.level_m).0)
    } else {
        None
    };

    let mut alpha_km = vec![0.; n];
    let mut local_airy = vec![0.; n];
    let mut water_airy = vec![0.; n];
    let mut has_local = false;
    let mut has_water = false;
    for (i, f) in rock.iter().enumerate() {
        let te = elastic_thickness_km(f);
        alpha_km[i] = flexural_parameter_km(te, grav);
        let shield_m = t.shield.get(i).copied().unwrap_or(0.) as f64 * 1900.0;
        let volcanic_load = (RHO_BASALT / RHO_MANTLE) * 0.38 * shield_m;
        let orogen_m = (f.root - 30.0).max(0.) * 115.0 + f.uplift.max(0.) * 420.0;
        let orogen_load = (RHO_CRUST / RHO_MANTLE) * 0.28 * orogen_m;
        let ice_m = t.present_ice.get(i).copied().unwrap_or(0.) as f64;
        let ice_load = (RHO_ICE / RHO_MANTLE) * ice_m;
        let water_load = if let Some(level) = datum {
            let depth = (level - t.z[i] as f64).max(0.);
            (RHO_WATER / RHO_MANTLE) * 0.92 * depth
        } else {
            0.
        };
        let local = volcanic_load + orogen_load + ice_load;
        if local != 0. {
            has_local = true;
        }
        if water_load != 0. {
            has_water = true;
        }
        local_airy[i] = local;
        water_airy[i] = water_load;
    }
    if !has_local && !has_water {
        return;
    }
    let mut local_defl = vec![0.; n];
    let mut water_defl = vec![0.; n];
    if has_local {
        flex_filter(g, &local_airy, &alpha_km, spacing_km, true, &mut local_defl);
    }
    if has_water {
        flex_filter(
            g,
            &water_airy,
            &alpha_km,
            spacing_km,
            false,
            &mut water_defl,
        );
    }
    for i in 0..n {
        let w = local_defl[i] + water_defl[i];
        t.z[i] = (t.z[i] as f64 - w / grav).clamp(-30000., 30000.) as f32;
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use planet_core::World;
    use planet_topology::ico::Globe;

    #[test]
    fn volcanic_edifice_creates_moat_and_peripheral_forebulge() {
        let g = Globe::new(4);
        let n = g.p.len();
        let mut w_airy = vec![0.; n];
        w_airy[0] = 600.;
        let alpha_km = vec![80.; n];
        let spacing_km = 6371. * sqrt(4. * std::f64::consts::PI / n as f64);
        let mut defl = vec![0.; n];
        flex_filter(&g, &w_airy, &alpha_km, spacing_km, true, &mut defl);
        assert!(defl[0] > 0. && defl[0] < 600.);
        let near_sum: f64 = g.near(0).map(|j| defl[j]).sum();
        assert!(near_sum > 0., "adjacent moat must subside");
        let min_defl = defl.iter().copied().fold(f64::INFINITY, f64::min);
        assert!(
            min_defl < 0.,
            "expected upward peripheral forebulge (w < 0), got min={min_defl}"
        );
        let in_vol: f64 = w_airy
            .iter()
            .zip(&g.area)
            .map(|(&w, &a)| w * a as f64)
            .sum();
        let out_vol: f64 = defl.iter().zip(&g.area).map(|(&w, &a)| w * a as f64).sum();
        assert!(
            (out_vol - in_vol).abs() < 1e-12 * in_vol,
            "load conservation failed: in={in_vol} out={out_vol}"
        );
    }

    #[test]
    fn older_lithosphere_flexes_wider_than_young_ridge() {
        let g = Globe::new(4);
        let n = g.p.len();
        let mut w_airy = vec![0.; n];
        w_airy[0] = 1000.;
        // Use planetary k=7 spacing (~55 km) so oceanic elastic thickness (3..42 km) is resolved.
        let spacing_km = 55.;
        let young_alpha = vec![
            flexural_parameter_km(
                elastic_thickness_km(&Column {
                    age: 2.,
                    ..Default::default()
                }),
                1.0,
            );
            n
        ];
        let old_alpha = vec![
            flexural_parameter_km(
                elastic_thickness_km(&Column {
                    age: 140.,
                    ..Default::default()
                }),
                1.0,
            );
            n
        ];
        assert!(old_alpha[0] > young_alpha[0] * 1.5);
        let mut d_young = vec![0.; n];
        let mut d_old = vec![0.; n];
        flex_filter(&g, &w_airy, &young_alpha, spacing_km, true, &mut d_young);
        flex_filter(&g, &w_airy, &old_alpha, spacing_km, true, &mut d_old);
        assert!(
            d_old[0] < d_young[0],
            "stiffer old lithosphere must distribute central load wider: old={} young={}",
            d_old[0],
            d_young[0]
        );
    }

    #[test]
    fn hydro_isostasy_deepens_wet_basins_without_affecting_dry_worlds() {
        let w = World::parse(r#"{"schema_version":3,"master_seed":"atlas"}"#).unwrap();
        let mut wet = Planet::new(&w, true);
        let mut dry = Planet::new(&w, true);
        for (i, &p) in wet.mesh.p.iter().enumerate() {
            let h = (p.0 * 2400.) as f32;
            wet.z[i] = h;
            dry.z[i] = h;
        }
        let rock = vec![
            Column {
                age: 60.,
                ..Default::default()
            };
            wet.mesh.p.len()
        ];
        let r2 = (wet.phys.radius_km * 1000.).powi(2);
        let ocean_vol = 2000. * 4. * std::f64::consts::PI * r2;
        let dry_before = dry.z.clone();
        apply_flexure(&mut dry, &rock, 0.);
        assert_eq!(dry.z, dry_before);
        let wet_before = wet.z.clone();
        apply_flexure(&mut wet, &rock, ocean_vol);
        let deepest = (0..wet.z.len())
            .min_by(|&a, &b| wet_before[a].total_cmp(&wet_before[b]))
            .unwrap();
        assert!(
            wet.z[deepest] < wet_before[deepest] - 300.,
            "expected ocean water load to deepen basin by >300 m, got {} -> {}",
            wet_before[deepest],
            wet.z[deepest]
        );
    }
}
