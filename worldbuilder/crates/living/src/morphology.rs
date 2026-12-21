//! Track R6: Multi-Scale Settlement Morphology, City-Core Frame & `24 B` `ParcelRecord` (`LW-020`).
//!
//! Includes flight-test lessons from `test/living-world-fly`:
//! - Real street rights-of-way (orthogonal major + minor avenues)
//! - Emergent central civic plaza/square kept clear of buildings
//! - Hard `>= 6.5 m` inter-building gap enforcement (`MorphologyParams.min_building_gap_m`)

use crate::config::MorphologyParams;
use crate::SplitMix64;

pub const PARCEL_FLAG_WORKSHOP: u8 = 1 << 0;
pub const PARCEL_FLAG_RIVERFRONT: u8 = 1 << 1;

#[derive(Clone, Copy, Debug, PartialEq, Eq)]
#[repr(u8)]
pub enum ZoneKind {
    CivicCore = 0,
    DenseResidential = 1,
    WorkshopIndustrial = 2,
    SuburbanLow = 3,
}

/// Compact canonical parcel record (exact size = `24 B`, align 8, zero padding, `LW-020`).
#[repr(C)]
#[derive(Clone, Copy, Debug, Default, PartialEq, Eq)]
pub struct ParcelRecord {
    pub id: u64,
    pub x_dm: i32,
    pub y_dm: i32,
    pub width_dm: u16,
    pub depth_dm: u16,
    pub heading_deg: u8,
    pub zone: u8,
    pub density_q: u8,
    pub flags: u8,
}

impl ParcelRecord {
    pub fn to_bytes(self) -> [u8; 24] {
        let mut out = [0u8; 24];
        out[0..8].copy_from_slice(&self.id.to_le_bytes());
        out[8..12].copy_from_slice(&self.x_dm.to_le_bytes());
        out[12..16].copy_from_slice(&self.y_dm.to_le_bytes());
        out[16..18].copy_from_slice(&self.width_dm.to_le_bytes());
        out[18..20].copy_from_slice(&self.depth_dm.to_le_bytes());
        out[20] = self.heading_deg;
        out[21] = self.zone;
        out[22] = self.density_q;
        out[23] = self.flags;
        out
    }

    pub fn from_bytes(b: [u8; 24]) -> Self {
        Self {
            id: u64::from_le_bytes([b[0], b[1], b[2], b[3], b[4], b[5], b[6], b[7]]),
            x_dm: i32::from_le_bytes([b[8], b[9], b[10], b[11]]),
            y_dm: i32::from_le_bytes([b[12], b[13], b[14], b[15]]),
            width_dm: u16::from_le_bytes([b[16], b[17]]),
            depth_dm: u16::from_le_bytes([b[18], b[19]]),
            heading_deg: b[20],
            zone: b[21],
            density_q: b[22],
            flags: b[23],
        }
    }

    pub fn x_m(self) -> f64 {
        self.x_dm as f64 * 0.1
    }

    pub fn y_m(self) -> f64 {
        self.y_dm as f64 * 0.1
    }
}

/// Planet-fixed City-Core specification (`LW-016`, `LW-020`).
#[derive(Clone, Copy, Debug)]
pub struct CityCoreSpec {
    pub city_id: u64,
    pub center_x_m: f64,
    pub center_y_m: f64,
    pub radius_m: f64,
    pub road_azimuth_rad: f64,
    pub c_org: f64,
    pub population: f64,
}

/// Period-`pi/2` blended symmetric 2D cross-field street tensor.
pub fn eval_street_tensor(
    x_m: f64,
    y_m: f64,
    r_core_m: f64,
    grad_z: [f64; 2],
    road_azimuth_rad: f64,
    c_org: f64,
) -> f64 {
    let r = libm::sqrt(x_m * x_m + y_m * y_m);
    let core_w = (1.0 - (r / r_core_m.max(10.0))).clamp(0.0, 1.0);
    let slope_mag = libm::sqrt(grad_z[0] * grad_z[0] + grad_z[1] * grad_z[1]);
    let contour_angle = if slope_mag > 0.02 {
        libm::atan2(grad_z[0], -grad_z[1])
    } else {
        road_azimuth_rad
    };
    let w_road = core_w * (0.4 + 0.6 * c_org.clamp(0.0, 1.0));
    let w_topo = (1.0 - w_road) * (slope_mag / 0.18).clamp(0.0, 1.0);
    let w_grid = (1.0 - w_road - w_topo).max(0.0);

    let cx = w_road * libm::cos(4.0 * road_azimuth_rad)
        + w_topo * libm::cos(4.0 * contour_angle)
        + w_grid * libm::cos(4.0 * road_azimuth_rad);
    let sy = w_road * libm::sin(4.0 * road_azimuth_rad)
        + w_topo * libm::sin(4.0 * contour_angle)
        + w_grid * libm::sin(4.0 * road_azimuth_rad);
    0.25 * libm::atan2(sy, cx)
}

/// Generate deterministic city parcels in the canonical City-Core Frame.
/// Enforces central civic plaza exclusion, orthogonal street corridors, and `>= min_building_gap_m`.
pub fn generate_city_parcels<F>(
    spec: &CityCoreSpec,
    cfg: &MorphologyParams,
    is_excluded: F,
) -> Vec<ParcelRecord>
where
    F: Fn(f64, f64) -> bool,
{
    let mut parcels = Vec::new();
    let mut placed_centers: Vec<(f64, f64, f64)> = Vec::new(); // (x, y, half_diag)
    let gap = cfg.min_building_gap_m.max(6.5);
    let block_pitch = (cfg.obb_min_width_m + gap).max(20.0);
    let ca = libm::cos(spec.road_azimuth_rad);
    let sa = libm::sin(spec.road_azimuth_rad);
    let plaza_r = cfg.plaza_radius_m.max(20.0);
    let n_rings = libm::ceil(spec.radius_m / block_pitch) as i32;
    let heading_deg = ((spec.road_azimuth_rad.to_degrees()).rem_euclid(180.0)) as u8;

    for gx in -n_rings..=n_rings {
        for gy in -n_rings..=n_rings {
            // Reserve cardinal avenues (`gx == 0` / `gy == 0`) as real street rights-of-way.
            if gx == 0 || gy == 0 {
                continue;
            }
            let lx = gx as f64 * block_pitch;
            let ly = gy as f64 * block_pitch;
            let dist = libm::sqrt(lx * lx + ly * ly);
            if dist > spec.radius_m || dist < plaza_r {
                continue;
            }
            let wx = spec.center_x_m + lx * ca - ly * sa;
            let wy = spec.center_y_m + lx * sa + ly * ca;
            if is_excluded(wx, wy) {
                continue;
            }

            let mut rng = SplitMix64::keyed(
                spec.city_id,
                ((gx + 1024) as u64) << 16 | ((gy + 1024) as u64),
                0x5236,
            );
            let w_m = cfg.obb_min_width_m + 6.0 * rng.next_f64();
            let d_m = cfg.obb_min_depth_m + 6.0 * rng.next_f64();
            let radius = 0.5 * libm::sqrt(w_m * w_m + d_m * d_m);

            // Guarantee `>= min_building_gap_m` clearance against every previously placed lot.
            let mut overlaps = false;
            for &(px, py, pr) in &placed_centers {
                let dx = wx - px;
                let dy = wy - py;
                if libm::sqrt(dx * dx + dy * dy) < pr + radius + gap {
                    overlaps = true;
                    break;
                }
            }
            if overlaps {
                continue;
            }

            let rel_r = (dist / spec.radius_m.max(1.0)).clamp(0.0, 1.0);
            let density = (1.0 - 0.72 * rel_r).clamp(0.1, 1.0);
            let (zone, flags) = if rel_r < 0.28 {
                (ZoneKind::CivicCore, 0)
            } else if rel_r < 0.62 {
                (ZoneKind::DenseResidential, 0)
            } else if rng.next_f64() < 0.24 {
                (ZoneKind::WorkshopIndustrial, PARCEL_FLAG_WORKSHOP)
            } else {
                (ZoneKind::SuburbanLow, 0)
            };

            let mut hasher = blake3::Hasher::new();
            hasher.update(&spec.city_id.to_le_bytes());
            hasher.update(&gx.to_le_bytes());
            hasher.update(&gy.to_le_bytes());
            let hash = hasher.finalize();
            let id = u64::from_le_bytes(hash.as_bytes()[0..8].try_into().unwrap());

            parcels.push(ParcelRecord {
                id,
                x_dm: libm::round(wx * 10.0) as i32,
                y_dm: libm::round(wy * 10.0) as i32,
                width_dm: libm::round(w_m * 10.0) as u16,
                depth_dm: libm::round(d_m * 10.0) as u16,
                heading_deg,
                zone: zone as u8,
                density_q: libm::round(density * 255.0) as u8,
                flags,
            });
            placed_centers.push((wx, wy, radius));
        }
    }
    parcels.sort_unstable_by_key(|p| p.id);
    parcels
}

/// Clip canonical City-Core parcels strictly to `[min_x, max_x) x [min_y, max_y)` (zero seams, `LW-020`).
pub fn clip_city_to_tile(
    parcels: &[ParcelRecord],
    min_x: f64,
    max_x: f64,
    min_y: f64,
    max_y: f64,
) -> Vec<ParcelRecord> {
    let mut out: Vec<ParcelRecord> = parcels
        .iter()
        .copied()
        .filter(|p| {
            let x = p.x_m();
            let y = p.y_m();
            x >= min_x && x < max_x && y >= min_y && y < max_y
        })
        .collect();
    out.sort_unstable_by_key(|p| p.id);
    out
}
