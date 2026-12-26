//! Track R8: Realization, `8,192 B` Cutout Mask, `32 B` `KitInstance`, `MapDoc` v2 & FPV Colliders (`LW-006`, `LW-022`).
//!
//! Includes Audit `A4`/`A5` fixes:
//! - Exact `map-doc.js` `ZONE` encoding: `GRASS=0, SAND=1, WATER=2, GRAVEL=3, ROCKS=4`.
//! - Exact North-up convention: `row 0 = north = +half_span`, `py = half_span - wy`, negated physics yaw.

use crate::earthworks::BridgeCrossing;
use crate::grammars::BuildingGrammarIR;
use crate::morphology::ParcelRecord;
use serde::{Deserialize, Serialize};
use serde_json::{json, Value};

pub const ZONE_GRASS: u8 = 0;
pub const ZONE_SAND: u8 = 1;
pub const ZONE_WATER: u8 = 2;
pub const ZONE_GRAVEL: u8 = 3;
pub const ZONE_ROCKS: u8 = 4;

/// Sparse `256 x 256` 1-bit terrain cutout mask (exact size = `8,192 B`, `LW-006`, `LW-022`).
#[repr(C)]
#[derive(Clone)]
pub struct CutoutChunkMask {
    pub bits: [u8; 8192],
}

impl Default for CutoutChunkMask {
    fn default() -> Self {
        Self { bits: [0u8; 8192] }
    }
}

impl CutoutChunkMask {
    pub fn set(&mut self, x: usize, y: usize, val: bool) {
        if x >= 256 || y >= 256 {
            return;
        }
        let idx = y * 256 + x;
        let byte = idx >> 3;
        let mask = 1u8 << (idx & 7);
        if val {
            self.bits[byte] |= mask;
        } else {
            self.bits[byte] &= !mask;
        }
    }

    pub fn get(&self, x: usize, y: usize) -> bool {
        if x >= 256 || y >= 256 {
            return false;
        }
        let idx = y * 256 + x;
        (self.bits[idx >> 3] & (1u8 << (idx & 7))) != 0
    }
}

/// Compact GPU instanced kit record (exact size = `32 B`, `LW-027`).
#[repr(C)]
#[derive(Clone, Copy, Debug, Default, PartialEq)]
pub struct KitInstance {
    pub pos: [f32; 3],
    pub yaw: f32,
    pub scale: [f32; 3],
    pub kit_and_mat: u32,
}

#[derive(Clone, Debug, Serialize, Deserialize)]
#[serde(tag = "type", rename_all = "lowercase")]
pub enum FpvColliderShape {
    Box {
        x: f64,
        y: f64,
        z: f64,
        w: f64,
        d: f64,
        h: f64,
        yaw: f64,
        tag: String,
    },
    Cylinder {
        x: f64,
        y: f64,
        z: f64,
        r: f64,
        h: f64,
        tag: String,
    },
    Tunnel {
        x: f64,
        y: f64,
        z: f64,
        length: f64,
        width: f64,
        height: f64,
        yaw: f64,
        tag: String,
    },
}

/// Emit canonical North-up `MapDoc` v2 flat JSON compatible with `frontend/src/maps-editor/map-doc.js`.
#[allow(clippy::too_many_arguments)]
pub fn build_mapdoc_v2(
    name: &str,
    span_m: f64,
    grid_n: usize,
    lat_deg: f64,
    lon_deg: f64,
    water_level_m: f64,
    datum_m: f64,
    parcels: &[ParcelRecord],
    grammars: &[BuildingGrammarIR],
    bridge: Option<&BridgeCrossing>,
    heights_m: &[f64],
    zones: &[u8],
) -> Value {
    let n = grid_n.max(8);
    let spacing_m = round3(span_m / (n - 1) as f64).max(0.25);
    let width_m = round3(spacing_m * (n - 1) as f64);
    let half = 0.5 * width_m;
    let mut objects = Vec::with_capacity(parcels.len() + usize::from(bridge.is_some()));

    for (p, ir) in parcels.iter().zip(grammars.iter()) {
        // Exact North-up sign fix (`Audit A5`).
        let px = p.x_m();
        let py = -p.y_m();
        if px.abs() > half || py.abs() > half {
            continue;
        }
        let yaw = -(p.heading_deg as f64).to_radians();
        objects.push(json!({
            "id": format!("lw-bldg-{}", p.id),
            "generator": "living_world_building",
            "seed": (p.id & 0xFFFF_FFFF) as u32,
            "x": round3(px),
            "y": round3(py),
            "z": 0.0,
            "yaw": round4(yaw),
            "scale": 1.0,
            "params": {
                "width_m": round3(p.width_dm as f64 * 0.1),
                "depth_m": round3(p.depth_dm as f64 * 0.1),
                "floors": ir.floors,
                "system": ir.system,
                "roof_kind": ir.roof_kind,
                "roof_pitch_deg": ir.roof_pitch_deg,
                "rock_id": ir.wall_rock_token,
                "wwr_pct": ir.wwr_pct,
                "wall_rock_token": ir.wall_rock_token,
                "ruin_stage": ir.ruin_stage,
                "flyable": (ir.flags & crate::grammars::FLAG_FLYABLE_OPENING) != 0
            }
        }));
    }

    if let Some(br) = bridge {
        let bx = br.center[0];
        let by = -br.center[1];
        objects.push(json!({
            "id": "lw-bridge-main",
            "generator": "living_world_bridge",
            "seed": 0u32,
            "x": round3(bx),
            "y": round3(by),
            "z": round3(br.deck_z_m - datum_m),
            "yaw": round4(-br.yaw_rad),
            "scale": 1.0,
            "params": {
                "span_m": round3(br.span_m),
                "clearance_m": round3(br.clearance_m),
                "perpendicular": true
            }
        }));
    }

    let h_out: Vec<f64> = heights_m.iter().map(|&h| round3(h - datum_m)).collect();
    let z_out: Vec<u8> = zones.iter().copied().map(|z| z.min(ZONE_ROCKS)).collect();

    json!({
        "version": 2,
        "name": name,
        "width_m": width_m,
        "height_m": width_m,
        "spacing_m": spacing_m,
        "cols": n,
        "rows": n,
        "water_level_m": round3(water_level_m - datum_m),
        "datumOffsetM": round3(datum_m),
        "origin": {
            "lat": round5(lat_deg),
            "lon": round5(lon_deg),
            "alt_m": round3(datum_m),
            "x_m": 0.0,
            "y_m": 0.0
        },
        "heights": h_out,
        "zones": z_out,
        "objects": objects
    })
}

/// Emit `oc_html_fpv_sim.colliders.v1` JSON in physics `(x_east, y_north, z_up)` coordinates.
pub fn build_fpv_colliders_json(
    span_m: f64,
    datum_m: f64,
    parcels: &[ParcelRecord],
    grammars: &[BuildingGrammarIR],
    bridge: Option<&BridgeCrossing>,
    trees: &[[f64; 3]],
) -> Value {
    let half = 0.5 * span_m;
    let mut shapes: Vec<FpvColliderShape> = Vec::new();
    for (p, ir) in parcels.iter().zip(grammars.iter()) {
        let px = p.x_m();
        let py = -p.y_m();
        if px.abs() > half || py.abs() > half {
            continue;
        }
        let h = (ir.floors as f64 * 3.4).max(3.2);
        shapes.push(FpvColliderShape::Box {
            x: round3(px),
            y: round3(py),
            z: round3(0.5 * h),
            w: round3(p.width_dm as f64 * 0.1),
            d: round3(p.depth_dm as f64 * 0.1),
            h: round3(h),
            yaw: round4(-(p.heading_deg as f64).to_radians()),
            tag: "building".into(),
        });
    }
    if let Some(br) = bridge {
        shapes.push(FpvColliderShape::Tunnel {
            x: round3(br.center[0]),
            y: round3(-br.center[1]),
            z: round3(br.deck_z_m - datum_m),
            length: round3(br.span_m),
            width: 9.0,
            height: round3(br.clearance_m.max(6.0)),
            yaw: round4(-br.yaw_rad),
            tag: "bridge_clearance".into(),
        });
    }
    for t in trees {
        shapes.push(FpvColliderShape::Cylinder {
            x: round3(t[0]),
            y: round3(t[2]),
            z: round3(t[1] - datum_m + 3.0),
            r: 0.45,
            h: 6.0,
            tag: "tree".into(),
        });
    }
    json!({
        "schema": "oc_html_fpv_sim.colliders.v1",
        "count": shapes.len(),
        "shapes": shapes
    })
}

#[inline]
fn round3(v: f64) -> f64 {
    libm::round(v * 1000.0) / 1000.0
}

#[inline]
fn round4(v: f64) -> f64 {
    libm::round(v * 10_000.0) / 10_000.0
}

#[inline]
fn round5(v: f64) -> f64 {
    libm::round(v * 100_000.0) / 100_000.0
}
