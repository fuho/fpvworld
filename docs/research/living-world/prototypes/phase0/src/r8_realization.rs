//! Track R8 prototype: Real 3D Mesh Emission, Per-Material GPU Batching,
//! `MapDoc` v2 Exporter, Hybrid 2.5D Cutout Bitmask & Evolution Diff Overlay (`C2 → C3`).
//!
//! Aligns cleanly with `oc_html_fpv_sim` `MapDoc` v2 (read-only) and WorldBuilder V7 (`1154a9f`).
//! Pure-Rust `libm`, pure `blake3`, `BTreeMap` only (zero `HashMap`).

#[cfg(not(target_arch = "wasm32"))]
use crate::atlas_live::load_bin_window;
#[cfg(not(target_arch = "wasm32"))]
use crate::blake3_hex;
#[cfg(not(target_arch = "wasm32"))]
use crate::r3_evolution::{furnace_temp_c, load_atlas_macro_nodes, simulate_millennia, EvolutionConfig};
#[cfg(not(target_arch = "wasm32"))]
use crate::r5a_earthworks::build_r5a_visual_data;
use crate::r5a_earthworks::{CutoutPortalHook, WaterOverrideHook};
#[cfg(not(target_arch = "wasm32"))]
use crate::r6_morphology::{build_r6_visual_data, compile_city_to_r7, generate_city_parcels, CityCoreSpec};
use crate::r6_morphology::ParcelRecord;
use crate::r7_grammars::{
    expand_building_grammar, BuildingGrammarIR, ClimateSite,
    RoofKind, RuinStage, ShapeKind, FLAG_FLYABLE_OPENING,
};
#[cfg(not(target_arch = "wasm32"))]
use crate::r7_grammars::{compile_building, MaterialPrices, ParcelInput};
use crate::EARTH_GRAVITY;
use std::collections::BTreeMap;
#[cfg(not(target_arch = "wasm32"))]
use std::fmt::Write as FmtWrite;

pub const BUNDLE_MAGIC: [u8; 8] = *b"WBLW_V1\0";
pub const BUNDLE_VERSION: u32 = 1;
pub const NUM_PBR_MATERIAL_BATCHES: usize = 11; // 6 rock(0..5) + 5 manufactured tokens

/// Real indexed 3D triangle mesh emitted from `R7::GrammarAST`.
#[derive(Clone, Debug, Default)]
pub struct Mesh3D {
    pub positions: Vec<[f32; 3]>,
    pub normals: Vec<[f32; 3]>,
    pub indices: Vec<u32>,
    /// One PBR material token (`0..=10`) per triangle (`indices.len() / 3`).
    pub material_ids: Vec<u8>,
}

impl Mesh3D {
    pub fn tri_count(&self) -> usize {
        self.indices.len() / 3
    }

    pub fn push_tri(&mut self, a: [f64; 3], b: [f64; 3], c: [f64; 3], mat: u8) {
        let ab = [b[0] - a[0], b[1] - a[1], b[2] - a[2]];
        let ac = [c[0] - a[0], c[1] - a[1], c[2] - a[2]];
        let nx = ab[1] * ac[2] - ab[2] * ac[1];
        let ny = ab[2] * ac[0] - ab[0] * ac[2];
        let nz = ab[0] * ac[1] - ab[1] * ac[0];
        let len = libm::sqrt(nx * nx + ny * ny + nz * nz);
        if len < 1e-8 {
            return;
        }
        let n = [(nx / len) as f32, (ny / len) as f32, (nz / len) as f32];
        let base = self.positions.len() as u32;
        self.positions.push([a[0] as f32, a[1] as f32, a[2] as f32]);
        self.positions.push([b[0] as f32, b[1] as f32, b[2] as f32]);
        self.positions.push([c[0] as f32, c[1] as f32, c[2] as f32]);
        self.normals.push(n);
        self.normals.push(n);
        self.normals.push(n);
        self.indices.push(base);
        self.indices.push(base + 1);
        self.indices.push(base + 2);
        self.material_ids.push(mat.min(10));
    }

    pub fn push_quad(&mut self, a: [f64; 3], b: [f64; 3], c: [f64; 3], d: [f64; 3], mat: u8) {
        self.push_tri(a, b, c, mat);
        self.push_tri(a, c, d, mat);
    }
}

fn rot_y_pt(center: [f64; 3], lx: f64, ly: f64, lz: f64, yaw: f64) -> [f64; 3] {
    let ch = libm::cos(yaw);
    let sh = libm::sin(yaw);
    [
        center[0] + lx * ch - lz * sh,
        center[1] + ly,
        center[2] + lx * sh + lz * ch,
    ]
}

fn push_box(mesh: &mut Mesh3D, center: [f64; 3], size: [f64; 3], yaw: f64, mat: u8) {
    let hx = 0.5 * size[0];
    let hy = 0.5 * size[1];
    let hz = 0.5 * size[2];
    let p = |x: f64, y: f64, z: f64| rot_y_pt(center, x, y, z, yaw);
    let v000 = p(-hx, -hy, -hz);
    let v100 = p(hx, -hy, -hz);
    let v110 = p(hx, hy, -hz);
    let v010 = p(-hx, hy, -hz);
    let v001 = p(-hx, -hy, hz);
    let v101 = p(hx, -hy, hz);
    let v111 = p(hx, hy, hz);
    let v011 = p(-hx, hy, hz);

    mesh.push_quad(v001, v101, v111, v011, mat); // +Z
    mesh.push_quad(v100, v000, v010, v110, mat); // -Z
    mesh.push_quad(v101, v100, v110, v111, mat); // +X
    mesh.push_quad(v000, v001, v011, v010, mat); // -X
    mesh.push_quad(v011, v111, v110, v010, mat); // +Y
    mesh.push_quad(v000, v100, v101, v001, mat); // -Y
}

fn push_gable_prism(mesh: &mut Mesh3D, base_center: [f64; 3], size: [f64; 3], yaw: f64, mat: u8) {
    let hx = 0.5 * size[0];
    let h = size[1].max(0.2);
    let hz = 0.5 * size[2];
    let p = |x: f64, y: f64, z: f64| rot_y_pt(base_center, x, y, z, yaw);
    let bl0 = p(-hx, 0.0, -hz);
    let br0 = p(hx, 0.0, -hz);
    let bl1 = p(-hx, 0.0, hz);
    let br1 = p(hx, 0.0, hz);
    let r0 = p(0.0, h, -hz);
    let r1 = p(0.0, h, hz);

    mesh.push_tri(bl1, br1, r1, mat); // front gable
    mesh.push_tri(br0, bl0, r0, mat); // back gable
    mesh.push_quad(bl0, bl1, r1, r0, mat); // left slope
    mesh.push_quad(br1, br0, r0, r1, mat); // right slope
    mesh.push_quad(bl0, br0, br1, bl1, mat); // soffit
}

fn push_hip_roof(mesh: &mut Mesh3D, base_center: [f64; 3], size: [f64; 3], yaw: f64, mat: u8) {
    let hx = 0.5 * size[0];
    let h = size[1].max(0.25);
    let hz = 0.5 * size[2];
    let ridge_hz = (hz - hx * 0.65).max(0.0);
    let p = |x: f64, y: f64, z: f64| rot_y_pt(base_center, x, y, z, yaw);
    let bl0 = p(-hx, 0.0, -hz);
    let br0 = p(hx, 0.0, -hz);
    let bl1 = p(-hx, 0.0, hz);
    let br1 = p(hx, 0.0, hz);
    let r0 = p(0.0, h, -ridge_hz);
    let r1 = p(0.0, h, ridge_hz);

    mesh.push_tri(bl1, br1, r1, mat);
    mesh.push_tri(br0, bl0, r0, mat);
    mesh.push_quad(bl0, bl1, r1, r0, mat);
    mesh.push_quad(br1, br0, r0, r1, mat);
    mesh.push_quad(bl0, br0, br1, bl1, mat);
}

fn push_dome(mesh: &mut Mesh3D, base_center: [f64; 3], size: [f64; 3], yaw: f64, mat: u8) {
    let rx = 0.5 * size[0];
    let ry = size[1].max(0.5);
    let rz = 0.5 * size[2];
    let segs = 10usize;
    let rings = 4usize;
    for r in 0..rings {
        let ph0 = (r as f64 / rings as f64) * core::f64::consts::FRAC_PI_2;
        let ph1 = ((r + 1) as f64 / rings as f64) * core::f64::consts::FRAC_PI_2;
        let (cr0, sr0) = (libm::cos(ph0), libm::sin(ph0));
        let (cr1, sr1) = (libm::cos(ph1), libm::sin(ph1));
        for s in 0..segs {
            let th0 = (s as f64 / segs as f64) * 2.0 * core::f64::consts::PI;
            let th1 = ((s + 1) as f64 / segs as f64) * 2.0 * core::f64::consts::PI;
            let a = rot_y_pt(base_center, rx * cr0 * libm::cos(th0), ry * sr0, rz * cr0 * libm::sin(th0), yaw);
            let b = rot_y_pt(base_center, rx * cr0 * libm::cos(th1), ry * sr0, rz * cr0 * libm::sin(th1), yaw);
            let c = rot_y_pt(base_center, rx * cr1 * libm::cos(th1), ry * sr1, rz * cr1 * libm::sin(th1), yaw);
            let d = rot_y_pt(base_center, rx * cr1 * libm::cos(th0), ry * sr1, rz * cr1 * libm::sin(th0), yaw);
            if r + 1 == rings {
                mesh.push_tri(a, c, b, mat);
            } else {
                mesh.push_quad(a, d, c, b, mat);
            }
        }
    }
}

fn push_sawtooth(mesh: &mut Mesh3D, base_center: [f64; 3], size: [f64; 3], yaw: f64, mat: u8) {
    let hx = 0.5 * size[0];
    let h = size[1].max(0.4);
    let hz = 0.5 * size[2];
    let p = |x: f64, y: f64, z: f64| rot_y_pt(base_center, x, y, z, yaw);
    let l0 = p(-hx, 0.0, -hz);
    let r0 = p(hx, 0.0, -hz);
    let l1 = p(-hx, 0.0, hz);
    let r1 = p(hx, 0.0, hz);
    let t0 = p(-hx, h, -hz);
    let t1 = p(-hx, h, hz);

    mesh.push_quad(l0, l1, t1, t0, 10); // north-light glazing face
    mesh.push_quad(r1, r0, t0, t1, mat); // sloped roof
    mesh.push_tri(l1, r1, t1, mat);
    mesh.push_tri(r0, l0, t0, mat);
    mesh.push_quad(l0, r0, r1, l1, mat);
}

/// Emit real 3D triangle mesh for a building parcel at `lod = 1` or `lod = 2` (from `R7::GrammarAST`).
pub fn build_building_mesh(
    parcel: &ParcelRecord,
    ir: &BuildingGrammarIR,
    ground_corners_z: [f64; 4],
    site: &ClimateSite,
    lod: u8,
) -> Mesh3D {
    let mut mesh = Mesh3D::default();
    let w = (ir.width_dm as f64 * 0.1).max(2.0);
    let d = (ir.depth_dm as f64 * 0.1).max(2.0);
    let h = (ir.floors.max(1) as f64) * 3.1;
    let cx = parcel.x_m();
    let cz = parcel.y_m();
    let yaw = (parcel.heading_deg as f64) * core::f64::consts::PI / 180.0;
    let min_gz = ground_corners_z.iter().copied().fold(f64::INFINITY, f64::min);
    let max_gz = ground_corners_z.iter().copied().fold(f64::NEG_INFINITY, f64::max);

    if lod <= 1 {
        let base_y = min_gz - 0.5;
        let hull_h = (max_gz + h - base_y).max(2.0);
        push_box(&mut mesh, [cx, base_y + 0.5 * hull_h, cz], [w, hull_h, d], yaw, ir.wall_rock_token);
        if ir.ruin_stage != RuinStage::RoofCollapsed as u8 {
            let pitch_r = (ir.roof_pitch_deg as f64).clamp(2.0, 58.0) * core::f64::consts::PI / 180.0;
            let rh = (0.45 * w.min(d) * libm::tan(pitch_r)).clamp(0.4, 7.5);
            let roof_mat = if ir.system == 6 { 10 } else if ir.system == 5 { 9 } else { 7 };
            match ir.roof_kind {
                x if x == RoofKind::Flat as u8 => {
                    push_box(&mut mesh, [cx, max_gz + h + 0.18, cz], [w + 0.1, 0.36, d + 0.1], yaw, roof_mat);
                }
                x if x == RoofKind::DomeVault as u8 => {
                    push_dome(&mut mesh, [cx, max_gz + h, cz], [w * 0.92, (0.4 * w.min(d)).clamp(1.2, 6.5), d * 0.92], yaw, roof_mat);
                }
                x if x == RoofKind::Hip as u8 => {
                    push_hip_roof(&mut mesh, [cx, max_gz + h, cz], [w + 0.3, rh, d + 0.3], yaw, roof_mat);
                }
                x if x == RoofKind::Sawtooth as u8 => {
                    push_sawtooth(&mut mesh, [cx, max_gz + h, cz], [w, (0.28 * w).clamp(1.2, 3.6), d], yaw, roof_mat);
                }
                _ => {
                    push_gable_prism(&mut mesh, [cx, max_gz + h, cz], [w + 0.3, rh, d + 0.3], yaw, roof_mat);
                }
            }
        }
        return mesh;
    }

    // LOD 2: expand full R7 split/CGA GrammarAST directly into triangles
    let ast = expand_building_grammar(ir, [cx, cz], yaw, ground_corners_z, site);
    for sh in &ast.shapes {
        match sh.kind {
            ShapeKind::FoundationSkirt
            | ShapeKind::WallPanel
            | ShapeKind::Cornice
            | ShapeKind::FlatRoof
            | ShapeKind::Chimney
            | ShapeKind::Balcony
            | ShapeKind::RuinWallSegment
            | ShapeKind::DoorOpening
            | ShapeKind::WindowOpening => {
                push_box(&mut mesh, sh.pos, sh.size, sh.rot_y, sh.material_token);
            }
            ShapeKind::FloorVolume => {
                // Only emit consolidated outer shell boxes to keep LOD2 crisp & fast
                push_box(&mut mesh, sh.pos, sh.size, sh.rot_y, sh.material_token);
            }
            ShapeKind::GableRoof => {
                push_gable_prism(&mut mesh, sh.pos, sh.size, sh.rot_y, sh.material_token);
            }
            ShapeKind::HipRoof => {
                let base = [sh.pos[0], sh.pos[1] - 0.5 * sh.size[1], sh.pos[2]];
                push_hip_roof(&mut mesh, base, sh.size, sh.rot_y, sh.material_token);
            }
            ShapeKind::DomeVault => {
                push_dome(&mut mesh, sh.pos, sh.size, sh.rot_y, sh.material_token);
            }
            ShapeKind::SawtoothBay => {
                push_sawtooth(&mut mesh, sh.pos, sh.size, sh.rot_y, sh.material_token);
            }
        }
    }
    mesh
}

#[derive(Clone, Copy, Debug)]
pub struct MeshIntegrityReport {
    pub vertices: usize,
    pub tri_count: usize,
    pub all_finite: bool,
    pub indices_in_bounds: bool,
    pub unit_normals: bool,
    pub degenerate_tris: usize,
    pub min_y: f64,
    pub max_y: f64,
}

pub fn verify_mesh_integrity(mesh: &Mesh3D) -> MeshIntegrityReport {
    let mut all_finite = true;
    let mut unit_normals = true;
    let mut min_y = f64::INFINITY;
    let mut max_y = f64::NEG_INFINITY;
    for p in &mesh.positions {
        if !p[0].is_finite() || !p[1].is_finite() || !p[2].is_finite() {
            all_finite = false;
        }
        min_y = min_y.min(p[1] as f64);
        max_y = max_y.max(p[1] as f64);
    }
    for n in &mesh.normals {
        let len = libm::sqrt((n[0] * n[0] + n[1] * n[1] + n[2] * n[2]) as f64);
        if !len.is_finite() || libm::fabs(len - 1.0) > 1e-3 {
            unit_normals = false;
        }
    }
    let mut indices_in_bounds = true;
    let mut degenerate_tris = 0usize;
    for tri in mesh.indices.as_chunks::<3>().0 {
        let (a, b, c) = (tri[0] as usize, tri[1] as usize, tri[2] as usize);
        if a >= mesh.positions.len() || b >= mesh.positions.len() || c >= mesh.positions.len() {
            indices_in_bounds = false;
            continue;
        }
        let pa = mesh.positions[a];
        let pb = mesh.positions[b];
        let pc = mesh.positions[c];
        let ab = [pb[0] - pa[0], pb[1] - pa[1], pb[2] - pa[2]];
        let ac = [pc[0] - pa[0], pc[1] - pa[1], pc[2] - pa[2]];
        let cx = ab[1] * ac[2] - ab[2] * ac[1];
        let cy = ab[2] * ac[0] - ab[0] * ac[2];
        let cz = ab[0] * ac[1] - ab[1] * ac[0];
        if libm::sqrt((cx * cx + cy * cy + cz * cz) as f64) < 1e-7 {
            degenerate_tris += 1;
        }
    }
    MeshIntegrityReport {
        vertices: mesh.positions.len(),
        tri_count: mesh.tri_count(),
        all_finite,
        indices_in_bounds,
        unit_normals,
        degenerate_tris,
        min_y,
        max_y,
    }
}

#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub enum ColliderKind {
    SolidBuilding,
    HollowRuinWall,
    FoundationSkirt,
}

#[derive(Clone, Copy, Debug)]
pub struct ColliderBox {
    pub kind: ColliderKind,
    pub min: [f64; 3],
    pub max: [f64; 3],
}

#[derive(Clone, Debug)]
pub struct BuildingExpansion {
    pub lod1_tris: u32,
    pub lod2_tris: u32,
    pub foundation_base_z: f64,
    pub open_aperture_m: f64,
    pub colliders: Vec<ColliderBox>,
}

/// Expand a `24 B` parcel + `20 B` R7 IR into **real emitted `Mesh3D` LOD1/LOD2 tri counts**
/// and exact Tier 2 colliders (`Q-R8-03`).
pub fn expand_building_lod(
    parcel: &ParcelRecord,
    ir: &BuildingGrammarIR,
    ground_corners_z: [f64; 4],
) -> BuildingExpansion {
    let default_site = ClimateSite {
        temp_c: 14.0, rain_mm: 800.0, snow_load_kpa: 0.2, wind_m_s: 4.5,
        table_m: 4.0, slope: 0.04, pozzolana: 0.0, rock_id: ir.wall_rock_token.min(5),
        bio: 0.65, gravity_m_s2: EARTH_GRAVITY,
    };
    let m1 = build_building_mesh(parcel, ir, ground_corners_z, &default_site, 1);
    let m2 = build_building_mesh(parcel, ir, ground_corners_z, &default_site, 2);

    let w = ir.width_dm as f64 * 0.1;
    let d = ir.depth_dm as f64 * 0.1;
    let h = (ir.floors as f64) * 3.1;
    let min_gz = ground_corners_z.iter().copied().fold(f64::INFINITY, f64::min);
    let max_gz = ground_corners_z.iter().copied().fold(f64::NEG_INFINITY, f64::max);
    let foundation_base_z = min_gz - 0.5;
    let cx = parcel.x_m();
    let cy = parcel.y_m();
    let hx = 0.5 * w;
    let hy = 0.5 * d;

    let mut colliders = vec![ColliderBox {
        kind: ColliderKind::FoundationSkirt,
        min: [cx - hx, foundation_base_z, cy - hy],
        max: [cx + hx, max_gz, cy + hy],
    }];
    let is_flyable_ruin = (ir.flags & FLAG_FLYABLE_OPENING) != 0;
    let open_aperture_m = if is_flyable_ruin {
        let wall_t = 0.45_f64;
        let ruin_h = (h * 0.65).max(3.5);
        colliders.push(ColliderBox { kind: ColliderKind::HollowRuinWall, min: [cx - hx, max_gz, cy - hy], max: [cx + hx, max_gz + ruin_h, cy - hy + wall_t] });
        colliders.push(ColliderBox { kind: ColliderKind::HollowRuinWall, min: [cx - hx, max_gz, cy + hy - wall_t], max: [cx + hx, max_gz + ruin_h, cy + hy] });
        colliders.push(ColliderBox { kind: ColliderKind::HollowRuinWall, min: [cx - hx, max_gz, cy - hy + wall_t], max: [cx - hx + wall_t, max_gz + ruin_h, cy + hy - wall_t] });
        colliders.push(ColliderBox { kind: ColliderKind::HollowRuinWall, min: [cx + hx - wall_t, max_gz, cy - hy + wall_t], max: [cx + hx, max_gz + ruin_h, cy + hy - wall_t] });
        (w.min(d) - 2.0 * wall_t).max(0.0)
    } else {
        colliders.push(ColliderBox { kind: ColliderKind::SolidBuilding, min: [cx - hx, max_gz, cy - hy], max: [cx + hx, max_gz + h, cy + hy] });
        0.0
    };

    BuildingExpansion {
        lod1_tris: m1.tri_count() as u32,
        lod2_tris: m2.tri_count() as u32,
        foundation_base_z,
        open_aperture_m,
        colliders,
    }
}

/// Real per-material batched GPU stats computed from emitted `atlas_river_local.bin` city meshes.
#[derive(Clone, Debug)]
pub struct LiveCityGpuBatches {
    pub building_count: usize,
    pub draw_calls_lod1: usize,
    pub total_verts_lod1: usize,
    pub total_tris_lod1: usize,
    pub total_verts_lod2: usize,
    pub total_tris_lod2: usize,
    pub vram_lod1_mib: f64,
    pub vram_lod2_mib: f64,
    pub batches_lod1: BTreeMap<u8, Mesh3D>,
}

#[cfg(not(target_arch = "wasm32"))]
pub fn build_live_city_gpu_batches() -> LiveCityGpuBatches {
    let vis = build_r6_visual_data();
    let mut batches_lod1: BTreeMap<u8, Mesh3D> = BTreeMap::new();
    let mut total_verts_lod1 = 0usize;
    let mut total_tris_lod1 = 0usize;
    let mut total_verts_lod2 = 0usize;
    let mut total_tris_lod2 = 0usize;

    for (idx, pp) in vis.organized.parcels.iter().enumerate() {
        let mut ir = pp.ir;
        // Turn one prominent building into a showcase hollow flyable ruin
        if idx == vis.organized.parcels.len() / 2 {
            ir.ruin_stage = RuinStage::RoofCollapsed as u8;
            ir.flags |= FLAG_FLYABLE_OPENING;
        }
        let gz = [pp.elev_m - pp.slope * 6.0, pp.elev_m + pp.slope * 6.0, pp.elev_m - pp.slope * 4.0, pp.elev_m + pp.slope * 4.0];
        let site = ClimateSite {
            temp_c: vis.win.temp_c, rain_mm: vis.win.rain_mm, snow_load_kpa: 0.4, wind_m_s: 5.0,
            table_m: pp.table_m, slope: pp.slope, pozzolana: vis.win.ash, rock_id: pp.rock_id,
            bio: 0.6, gravity_m_s2: EARTH_GRAVITY,
        };
        let m1 = build_building_mesh(&pp.rec, &ir, gz, &site, 1);
        let m2 = build_building_mesh(&pp.rec, &ir, gz, &site, 2);
        total_verts_lod1 += m1.positions.len();
        total_tris_lod1 += m1.tri_count();
        total_verts_lod2 += m2.positions.len();
        total_tris_lod2 += m2.tri_count();

        for ti in 0..m1.tri_count() {
            let mat = m1.material_ids[ti];
            let dst = batches_lod1.entry(mat).or_default();
            let i0 = m1.indices[ti * 3] as usize;
            let i1 = m1.indices[ti * 3 + 1] as usize;
            let i2 = m1.indices[ti * 3 + 2] as usize;
            let base = dst.positions.len() as u32;
            dst.positions.push(m1.positions[i0]);
            dst.positions.push(m1.positions[i1]);
            dst.positions.push(m1.positions[i2]);
            dst.normals.push(m1.normals[i0]);
            dst.normals.push(m1.normals[i1]);
            dst.normals.push(m1.normals[i2]);
            dst.indices.push(base);
            dst.indices.push(base + 1);
            dst.indices.push(base + 2);
            dst.material_ids.push(mat);
        }
    }

    // 24 B/vertex (pos f32x3 + norm f32x3) + 4 B/index
    let vram_lod1 = (total_verts_lod1 * 24 + total_tris_lod1 * 12) as f64 / (1024.0 * 1024.0);
    let vram_lod2 = (total_verts_lod2 * 24 + total_tris_lod2 * 12) as f64 / (1024.0 * 1024.0);
    LiveCityGpuBatches {
        building_count: vis.organized.parcels.len(),
        draw_calls_lod1: batches_lod1.len(),
        total_verts_lod1,
        total_tris_lod1,
        total_verts_lod2,
        total_tris_lod2,
        vram_lod1_mib: vram_lod1,
        vram_lod2_mib: vram_lod2,
        batches_lod1,
    }
}

#[derive(Clone, Debug)]
pub struct MapDocExportStats {
    pub cols: usize,
    pub rows: usize,
    pub object_count: usize,
    pub byte_len: usize,
    pub blake3: String,
}

/// Export a real `oc_html_fpv_sim` `MapDoc` v2 JSON combining live `atlas_river_local.bin`,
/// `R5a` stamped valley earthworks, `R6` organized city lots, `R7` IR params, and the bridge.
#[cfg(not(target_arch = "wasm32"))]
pub fn export_live_atlas_mapdoc_v2() -> (String, MapDocExportStats) {
    let win = load_bin_window("atlas_river_local.bin");
    let r5a = build_r5a_visual_data();
    let r6 = build_r6_visual_data();
    let cols = win.w;
    let rows = win.h;
    let spacing_m = win.cell_m;
    let width_m = (cols - 1) as f64 * spacing_m;
    let height_m = (rows - 1) as f64 * spacing_m;

    let mut wet_zs: Vec<f64> = (0..(cols * rows))
        .filter(|&i| win.samples[i].v[3] > 0.05)
        .map(|i| r5a.z_after[i])
        .collect();
    wet_zs.sort_by(|a, b| a.total_cmp(b));
    let water_level_m = if wet_zs.is_empty() { 170.0 } else { wet_zs[wet_zs.len() / 2] };

    let mut json = String::with_capacity(140_000);
    let _ = write!(
        json,
        "{{\"version\":2,\"name\":\"Atlas Living River Valley (V7 1154a9f)\",\"origin\":{{\"lat\":{:.5},\"lon\":{:.5},\"alt_m\":{:.1},\"x_m\":0,\"y_m\":0}},\"width_m\":{:.3},\"height_m\":{:.3},\"spacing_m\":{:.4},\"cols\":{},\"rows\":{},\"water_level_m\":{:.2},\"heights\":[",
        win.lat, win.lon, water_level_m, width_m, height_m, spacing_m, cols, rows, water_level_m
    );
    for (i, z) in r5a.z_after.iter().enumerate() {
        if i > 0 { json.push(','); }
        let _ = write!(json, "{:.2}", z);
    }
    json.push_str("],\"zones\":[");
    for y in 0..rows {
        for x in 0..cols {
            let i = y * cols + x;
            if i > 0 { json.push(','); }
            let dz = libm::fabs(r5a.z_after[i] - r5a.z_before[i]);
            let zone = if win.samples[i].v[3] > 0.05 {
                2 // WATER
            } else if dz > 0.25 {
                3 // GRAVEL (stamped R5a road/cut/fill)
            } else if win.samples[i].rock == 2 && win.samples[i].v[6] < 0.35 {
                1 // SAND
            } else if win.samples[i].v[6] < 0.25 {
                4 // ROCKS
            } else {
                0 // GRASS
            };
            let _ = write!(json, "{}", zone);
        }
    }
    json.push_str("],\"objects\":[");
    let half_w = 0.5 * width_m;
    let half_h = 0.5 * height_m;
    let mut obj_count = 0usize;
    for (idx, pp) in r6.organized.parcels.iter().enumerate() {
        if obj_count > 0 { json.push(','); }
        let wx = (pp.rec.x_m() + r6.anchor_m.0) - half_w;
        let wz = (pp.rec.y_m() + r6.anchor_m.1) - half_h;
        let is_ruin = idx == r6.organized.parcels.len() / 2;
        let _ = write!(
            json,
            "{{\"generator\":\"living_world_building\",\"seed\":{},\"x\":{:.2},\"y\":{:.2},\"z\":{:.2},\"yaw\":{:.4},\"scale\":1.0,\"params\":{{\"system\":{},\"floors\":{},\"roof_kind\":{},\"roof_pitch_deg\":{},\"foundation\":{},\"wall_rock_token\":{},\"width_m\":{:.1},\"depth_m\":{:.1},\"wwr_pct\":{},\"ruin\":{}}}}}",
            pp.ir.seed, wx, pp.elev_m, wz,
            (pp.rec.heading_deg as f64) * core::f64::consts::PI / 180.0,
            pp.ir.system, pp.ir.floors, pp.ir.roof_kind, pp.ir.roof_pitch_deg,
            pp.ir.foundation, pp.ir.wall_rock_token,
            pp.ir.width_dm as f64 * 0.1, pp.ir.depth_dm as f64 * 0.1,
            pp.ir.wwr_pct, if is_ruin { "true" } else { "false" }
        );
        obj_count += 1;
    }
    // Emit the R5a/R7 cross-valley MasonryArch river bridge object
    let bx = (0.5 * (r5a.bridge_x_range.0 + r5a.bridge_x_range.1) as f64 + 0.5) * spacing_m - half_w;
    let bz = (36.5 * spacing_m) - half_h;
    let by = r5a.graded_profile[r5a.bridge_x_range.0.saturating_sub(4)];
    let span_m = ((r5a.bridge_x_range.1 - r5a.bridge_x_range.0 + 1) as f64) * spacing_m;
    let _ = write!(
        json,
        ",{{\"generator\":\"living_world_bridge\",\"seed\":55,\"x\":{:.2},\"y\":{:.2},\"z\":{:.2},\"yaw\":0.0,\"scale\":1.0,\"params\":{{\"kind\":\"MasonryArch\",\"span_m\":{:.1},\"clearance_m\":7.5,\"width_m\":12.0}}}}]}}",
        bx, by, bz, span_m
    );
    obj_count += 1;

    let digest = blake3_hex(blake3::hash(json.as_bytes()).as_bytes());
    let stats = MapDocExportStats {
        cols,
        rows,
        object_count: obj_count,
        byte_len: json.len(),
        blake3: digest,
    };
    (json, stats)
}

/// Sparse `256 × 256` 1-bit-per-cell terrain cutout mask (`exact size = 8,192 B`, `Q-R8-01`, `LW-006`).
#[repr(C)]
#[derive(Clone, Debug, PartialEq, Eq)]
pub struct CutoutChunkMask {
    pub bits: [u8; 8192],
}

impl Default for CutoutChunkMask {
    fn default() -> Self {
        Self { bits: [0u8; 8192] }
    }
}

impl CutoutChunkMask {
    pub fn set_hole(&mut self, x: usize, y: usize, is_hole: bool) {
        if x >= 256 || y >= 256 { return; }
        let bit_idx = y * 256 + x;
        let byte = bit_idx >> 3;
        let mask = 1u8 << (bit_idx & 7);
        if is_hole { self.bits[byte] |= mask; } else { self.bits[byte] &= !mask; }
    }
    pub fn is_hole(&self, x: usize, y: usize) -> bool {
        if x >= 256 || y >= 256 { return false; }
        let bit_idx = y * 256 + x;
        (self.bits[bit_idx >> 3] & (1u8 << (bit_idx & 7))) != 0
    }
    pub fn to_bytes(&self) -> [u8; 8192] { self.bits }
    pub fn from_bytes(bits: [u8; 8192]) -> Self { Self { bits } }
}

pub fn terrain_contact_active(mask: &CutoutChunkMask, x: usize, y: usize) -> bool {
    !mask.is_hole(x, y)
}

/// Additive BLAKE3-verified binary bundle (`WBLW_V1\0`, `LW-022`).
#[derive(Clone, Debug, PartialEq)]
pub struct LivingWorldBundle {
    pub parcels: Vec<ParcelRecord>,
    pub irs: Vec<BuildingGrammarIR>,
    pub water_hooks: Vec<WaterOverrideHook>,
    pub portal_hooks: Vec<CutoutPortalHook>,
}

impl LivingWorldBundle {
    pub fn encode(&self) -> Vec<u8> {
        let mut buf = Vec::with_capacity(
            36 + self.parcels.len() * 24 + self.irs.len() * 20
                + (self.water_hooks.len() + self.portal_hooks.len()) * 16 + 32,
        );
        buf.extend_from_slice(&BUNDLE_MAGIC);
        buf.extend_from_slice(&BUNDLE_VERSION.to_le_bytes());
        buf.extend_from_slice(&(self.parcels.len() as u32).to_le_bytes());
        buf.extend_from_slice(&(self.irs.len() as u32).to_le_bytes());
        buf.extend_from_slice(&(self.water_hooks.len() as u32).to_le_bytes());
        buf.extend_from_slice(&(self.portal_hooks.len() as u32).to_le_bytes());
        buf.extend_from_slice(&0u32.to_le_bytes());
        buf.extend_from_slice(&0u32.to_le_bytes());
        for p in &self.parcels { buf.extend_from_slice(&p.to_bytes()); }
        for ir in &self.irs { buf.extend_from_slice(&ir.to_bytes()); }
        for wh in &self.water_hooks { buf.extend_from_slice(&wh.to_bytes()); }
        for ph in &self.portal_hooks { buf.extend_from_slice(&ph.to_bytes()); }
        let digest = blake3::hash(&buf);
        buf.extend_from_slice(digest.as_bytes());
        buf
    }

    pub fn verify_and_decode(bytes: &[u8]) -> Result<Self, &'static str> {
        if bytes.len() < 64 { return Err("bundle too short"); }
        let payload_len = bytes.len() - 32;
        let payload = &bytes[..payload_len];
        if blake3::hash(payload).as_bytes() != &bytes[payload_len..] {
            return Err("blake3 checksum mismatch");
        }
        if payload[0..8] != BUNDLE_MAGIC { return Err("invalid bundle magic"); }
        let rd = |o: usize| u32::from_le_bytes([payload[o], payload[o+1], payload[o+2], payload[o+3]]);
        if rd(8) != BUNDLE_VERSION { return Err("unsupported version"); }
        let (np, ni, nw, nq) = (rd(12) as usize, rd(16) as usize, rd(20) as usize, rd(24) as usize);
        if payload.len() != 36 + np * 24 + ni * 20 + (nw + nq) * 16 {
            return Err("payload length mismatch");
        }
        let mut off = 36;
        let mut parcels = Vec::with_capacity(np);
        for _ in 0..np {
            let b = &payload[off..off + 24];
            parcels.push(ParcelRecord {
                id: u64::from_le_bytes(b[0..8].try_into().unwrap()),
                x_dm: i32::from_le_bytes(b[8..12].try_into().unwrap()),
                y_dm: i32::from_le_bytes(b[12..16].try_into().unwrap()),
                width_dm: u16::from_le_bytes(b[16..18].try_into().unwrap()),
                depth_dm: u16::from_le_bytes(b[18..20].try_into().unwrap()),
                heading_deg: b[20], zone: b[21], density_q: b[22], flags: b[23],
            });
            off += 24;
        }
        let mut irs = Vec::with_capacity(ni);
        for _ in 0..ni {
            irs.push(BuildingGrammarIR::from_bytes(payload[off..off + 20].try_into().unwrap()));
            off += 20;
        }
        let mut water_hooks = Vec::with_capacity(nw);
        for _ in 0..nw {
            water_hooks.push(WaterOverrideHook::from_bytes(payload[off..off + 16].try_into().unwrap()));
            off += 16;
        }
        let mut portal_hooks = Vec::with_capacity(nq);
        for _ in 0..nq {
            portal_hooks.push(CutoutPortalHook::from_bytes(payload[off..off + 16].try_into().unwrap()));
            off += 16;
        }
        Ok(Self { parcels, irs, water_hooks, portal_hooks })
    }
}

#[derive(Clone, Copy, Debug)]
pub struct StreamingBudget {
    pub draw_calls: usize,
    pub lod1_vram_mib: f64,
    pub chunk_stream_mib_per_s: f64,
}

pub fn estimate_streaming_budget(building_count: usize, city_span_m: f64, fpv_speed_m_s: f64) -> StreamingBudget {
    let draw_calls = NUM_PBR_MATERIAL_BATCHES * 2 + 4;
    let lod1_bytes = building_count * 64 + NUM_PBR_MATERIAL_BATCHES * 1024;
    let density_per_m2 = building_count as f64 / (city_span_m * city_span_m).max(1.0);
    let bytes_per_s = density_per_m2 * 512.0 * fpv_speed_m_s.max(0.0) * 44.0 + (fpv_speed_m_s / 256.0) * 8192.0;
    StreamingBudget {
        draw_calls,
        lod1_vram_mib: lod1_bytes as f64 / (1024.0 * 1024.0),
        chunk_stream_mib_per_s: bytes_per_s / (1024.0 * 1024.0),
    }
}

#[derive(Debug)]
pub struct EvolutionDiffStats {
    pub changed_nodes: usize,
    pub mean_abs_dt_furnace_c: f64,
    pub diff_blake3: String,
}

#[cfg(not(target_arch = "wasm32"))]
pub fn build_evolution_diff_overlay() -> EvolutionDiffStats {
    let (nodes, _) = load_atlas_macro_nodes();
    let base_cfg = EvolutionConfig::default();
    let alt_cfg = EvolutionConfig { resource_mult: 0.25, ..base_cfg };
    let a = simulate_millennia(nodes.clone(), 6, 750.0, &base_cfg);
    let b = simulate_millennia(nodes, 6, 750.0, &alt_cfg);
    let mut changed = 0usize;
    let mut sum_abs_dt = 0.0f64;
    let mut h = blake3::Hasher::new();
    for (na, nb) in a.nodes.iter().zip(b.nodes.iter()) {
        let dt = furnace_temp_c(na.cap[1]) - furnace_temp_c(nb.cap[1]);
        if libm::fabs(dt) > 5.0 { changed += 1; }
        sum_abs_dt += libm::fabs(dt);
        h.update(&na.id.to_le_bytes());
        h.update(&(libm::round(dt * 10.0) as i32).to_le_bytes());
    }
    EvolutionDiffStats {
        changed_nodes: changed,
        mean_abs_dt_furnace_c: sum_abs_dt / a.nodes.len().max(1) as f64,
        diff_blake3: blake3_hex(h.finalize().as_bytes()),
    }
}

#[derive(Debug)]
pub struct R8Report {
    pub bundle_bytes: usize,
    pub bundle_roundtrip_ok: bool,
    pub sloped_foundation_base_z: f64,
    pub ruin_wall_count: usize,
    pub ruin_aperture_m: f64,
    pub sample_lod1_tris: u32,
    pub sample_lod2_tris: u32,
    pub cutout_mask_bytes: usize,
    pub stream_draw_calls: usize,
    pub stream_vram_mib: f64,
    pub stream_mib_per_s: f64,
    pub live_city_buildings: usize,
    pub live_city_draw_calls: usize,
    pub live_city_lod1_tris: usize,
    pub live_city_lod2_tris: usize,
    pub live_city_vram_lod1_mib: f64,
    pub mapdoc_cols: usize,
    pub mapdoc_rows: usize,
    pub mapdoc_objects: usize,
    pub mapdoc_bytes: usize,
    pub mapdoc_blake3: String,
    pub diff_changed_nodes: usize,
    pub diff_mean_dt_c: f64,
    pub diff_blake3: String,
}

#[cfg(not(target_arch = "wasm32"))]
fn sample_bundle() -> LivingWorldBundle {
    let spec = CityCoreSpec {
        city_id: 2026, radius_m: 1000.0, r_core_m: 380.0, road_azimuth_rad: 0.35,
        cap: [0.82, 0.86, 0.78, 0.82, 0.86], river_y_m: -240.0, river_half_width_m: 26.0,
    };
    let parcels = generate_city_parcels(&spec, 70.0);
    let prices = MaterialPrices {
        earth: 0.50, timber: 0.90, stone: 1.00, lime_brick: 0.85,
        concrete: 0.92, steel: 0.95, glass: 0.85,
    };
    let site = ClimateSite {
        temp_c: 14.0, rain_mm: 820.0, snow_load_kpa: 0.3, wind_m_s: 5.0,
        table_m: 3.5, slope: 0.03, pozzolana: 0.25, rock_id: 3, bio: 0.65,
        gravity_m_s2: EARTH_GRAVITY,
    };
    let compiled = compile_city_to_r7(&parcels, spec.cap, prices, site);
    let irs: Vec<BuildingGrammarIR> = parcels.iter().map(|p| compiled[&p.id]).collect();
    LivingWorldBundle {
        parcels, irs,
        water_hooks: vec![WaterOverrideHook { region_id: 1, water_level_m: 120.0, silt_trap_frac: 0.5, flags: 0 }],
        portal_hooks: vec![CutoutPortalHook { portal_id: 1, entry_x_dm: 100, entry_y_dm: -50, radius_dm: 40, flags: 1 }],
    }
}

#[cfg(not(target_arch = "wasm32"))]
pub fn run_r8_diagnostics() -> R8Report {
    let bundle = sample_bundle();
    let encoded = bundle.encode();
    let roundtrip = LivingWorldBundle::verify_and_decode(&encoded).is_ok();

    let sloped_p = ParcelRecord {
        id: 77, x_dm: 0, y_dm: 0, width_dm: 100, depth_dm: 100,
        heading_deg: 0, zone: 1, density_q: 120, flags: 0,
    };
    let ruin_ir = compile_building(&ParcelInput {
        id: 77, width_m: 10.0, depth_m: 10.0, density_pressure: 0.25,
        cap: [0.5, 0.58, 0.4, 0.4, 0.4], ruin_index: 0.60, workshop: false,
        prices: MaterialPrices { earth: 0.5, timber: 0.9, stone: 0.35, lime_brick: 1.0, concrete: 1.2, steel: 2.0, glass: 1.6 },
        site: ClimateSite { temp_c: 14.0, rain_mm: 800.0, snow_load_kpa: 0.2, wind_m_s: 4.5, table_m: 4.0, slope: 0.22, pozzolana: 0.0, rock_id: 3, bio: 0.65, gravity_m_s2: EARTH_GRAVITY },
    });
    let exp = expand_building_lod(&sloped_p, &ruin_ir, [100.0, 97.8, 100.0, 97.8]);
    let ruin_wall_count = exp.colliders.iter().filter(|c| c.kind == ColliderKind::HollowRuinWall).count();

    let stream = estimate_streaming_budget(50_000, 5_000.0, 40.0);
    let gpu = build_live_city_gpu_batches();
    let (_, md_stats) = export_live_atlas_mapdoc_v2();
    let diff = build_evolution_diff_overlay();

    R8Report {
        bundle_bytes: encoded.len(),
        bundle_roundtrip_ok: roundtrip,
        sloped_foundation_base_z: exp.foundation_base_z,
        ruin_wall_count,
        ruin_aperture_m: exp.open_aperture_m,
        sample_lod1_tris: exp.lod1_tris,
        sample_lod2_tris: exp.lod2_tris,
        cutout_mask_bytes: core::mem::size_of::<CutoutChunkMask>(),
        stream_draw_calls: stream.draw_calls,
        stream_vram_mib: stream.lod1_vram_mib,
        stream_mib_per_s: stream.chunk_stream_mib_per_s,
        live_city_buildings: gpu.building_count,
        live_city_draw_calls: gpu.draw_calls_lod1,
        live_city_lod1_tris: gpu.total_tris_lod1,
        live_city_lod2_tris: gpu.total_tris_lod2,
        live_city_vram_lod1_mib: gpu.vram_lod1_mib,
        mapdoc_cols: md_stats.cols,
        mapdoc_rows: md_stats.rows,
        mapdoc_objects: md_stats.object_count,
        mapdoc_bytes: md_stats.byte_len,
        mapdoc_blake3: md_stats.blake3,
        diff_changed_nodes: diff.changed_nodes,
        diff_mean_dt_c: diff.mean_abs_dt_furnace_c,
        diff_blake3: diff.diff_blake3,
    }
}

#[repr(C)]
#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub enum KitKind {
    WindowFrame = 0,
    Doorway = 1,
    Balcony = 2,
    Chimney = 3,
    Cornice = 4,
    RoofTrim = 5,
}

/// Compact GPU instance transform for instanced LOD2 architectural kits (`exact 32 B`).
#[repr(C)]
#[derive(Clone, Copy, Debug)]
pub struct KitInstance {
    pub pos: [f32; 3],
    pub scale: [f32; 3],
    pub yaw_rad: f32,
    pub mat_id: u32,
}

#[derive(Clone, Debug)]
pub struct ArchitecturalKitAtlas {
    pub kit_tris: [usize; 6],
    pub total_unique_tris: usize,
    pub instances_by_kit: [Vec<KitInstance>; 6],
    pub total_instances: usize,
    pub instanced_tris_total: usize,
}

#[derive(Clone, Debug)]
pub struct MegacitySweepBudget {
    pub total_buildings: usize,
    pub lod2_buildings: usize,
    pub lod1_buildings: usize,
    pub lod0_buildings: usize,
    pub visible_draw_calls: usize,
    pub visible_tris: usize,
    pub unique_kit_tris: usize,
    pub gpu_buffer_mib: f64,
}

/// Explicit parameters governing 3-tier LOD streaming sweep (zero hidden magic numbers).
#[derive(Clone, Copy, Debug)]
pub struct LodRingParams {
    pub lod2_radius_m: f64,
    pub lod1_radius_m: f64,
    /// Horizontal camera frustum fraction (`cone_deg / 360°`, e.g. `110° / 360° = 0.306`).
    pub frustum_fraction: f64,
    /// Mean instanced kit pieces attached per LOD2 building.
    pub kits_per_lod2_bldg: usize,
    /// Triangles per LOD0 impostor billboard/box.
    pub lod0_tris_per_bldg: usize,
    /// Triangles per LOD1 procedural-facade massing shell.
    pub lod1_tris_per_bldg: usize,
}

impl Default for LodRingParams {
    fn default() -> Self {
        Self {
            lod2_radius_m: 150.0,
            lod1_radius_m: 600.0,
            frustum_fraction: 110.0 / 360.0,
            kits_per_lod2_bldg: 12,
            lod0_tris_per_bldg: 4,
            lod1_tris_per_bldg: 24,
        }
    }
}

fn push_unit_box(m: &mut Mesh3D, cx: f32, cy: f32, cz: f32, sx: f32, sy: f32, sz: f32) {
    let hx = sx * 0.5;
    let hy = sy * 0.5;
    let hz = sz * 0.5;
    let v = [
        [cx - hx, cy - hy, cz - hz],
        [cx + hx, cy - hy, cz - hz],
        [cx + hx, cy - hy, cz + hz],
        [cx - hx, cy - hy, cz + hz],
        [cx - hx, cy + hy, cz - hz],
        [cx + hx, cy + hy, cz - hz],
        [cx + hx, cy + hy, cz + hz],
        [cx - hx, cy + hy, cz + hz],
    ];
    let faces: [([usize; 4], [f32; 3]); 6] = [
        ([0, 3, 2, 1], [0.0, -1.0, 0.0]),
        ([4, 5, 6, 7], [0.0, 1.0, 0.0]),
        ([3, 7, 6, 2], [0.0, 0.0, 1.0]),
        ([1, 5, 4, 0], [0.0, 0.0, -1.0]),
        ([2, 6, 5, 1], [1.0, 0.0, 0.0]),
        ([0, 4, 7, 3], [-1.0, 0.0, 0.0]),
    ];
    for (f, nrm) in faces {
        let base = m.positions.len() as u32;
        for &vi in &f {
            m.positions.push(v[vi]);
            m.normals.push(nrm);
        }
        m.indices.extend_from_slice(&[base, base + 1, base + 2, base, base + 2, base + 3]);
    }
}

/// Build the 6 **real multi-part base architectural kit meshes** in unit local space.
/// Every triangle count in `ArchitecturalKitAtlas` is derived directly from these meshes!
pub fn build_kit_base_meshes() -> [Mesh3D; 6] {
    // 0: WindowFrame (4 perimeter frame bars + recessed glass pane = 5 boxes = 60 tris)
    let mut win = Mesh3D::default();
    push_unit_box(&mut win, 0.0, 0.45, 0.0, 1.0, 0.10, 1.0);
    push_unit_box(&mut win, 0.0, -0.45, 0.0, 1.0, 0.10, 1.0);
    push_unit_box(&mut win, -0.45, 0.0, 0.0, 0.10, 0.80, 1.0);
    push_unit_box(&mut win, 0.45, 0.0, 0.0, 0.10, 0.80, 1.0);
    push_unit_box(&mut win, 0.0, 0.0, -0.22, 0.80, 0.80, 0.25);

    // 1: Doorway (2 jambs + lintel + recessed door panel = 4 boxes = 48 tris)
    let mut door = Mesh3D::default();
    push_unit_box(&mut door, -0.44, 0.0, 0.0, 0.12, 1.0, 1.0);
    push_unit_box(&mut door, 0.44, 0.0, 0.0, 0.12, 1.0, 1.0);
    push_unit_box(&mut door, 0.0, 0.44, 0.05, 1.0, 0.14, 1.15);
    push_unit_box(&mut door, 0.0, -0.06, -0.20, 0.76, 0.86, 0.35);

    // 2: Balcony (floor slab + front top rail + 2 side rails = 4 boxes = 48 tris)
    let mut balc = Mesh3D::default();
    push_unit_box(&mut balc, 0.0, -0.42, 0.0, 1.0, 0.16, 1.0);
    push_unit_box(&mut balc, 0.0, 0.38, 0.45, 1.0, 0.12, 0.10);
    push_unit_box(&mut balc, -0.46, 0.0, 0.0, 0.08, 0.75, 1.0);
    push_unit_box(&mut balc, 0.46, 0.0, 0.0, 0.08, 0.75, 1.0);

    // 3: Chimney (shaft + projecting crown cap = 2 boxes = 24 tris)
    let mut chim = Mesh3D::default();
    push_unit_box(&mut chim, 0.0, -0.08, 0.0, 0.78, 0.84, 0.78);
    push_unit_box(&mut chim, 0.0, 0.42, 0.0, 1.0, 0.18, 1.0);

    // 4: Cornice (2-step projecting molding = 2 boxes = 24 tris)
    let mut corn = Mesh3D::default();
    push_unit_box(&mut corn, 0.0, -0.22, 0.0, 0.96, 0.48, 0.96);
    push_unit_box(&mut corn, 0.0, 0.22, 0.0, 1.04, 0.52, 1.04);

    // 5: RoofTrim (ridge beam + 2 eave fascias = 3 boxes = 36 tris)
    let mut trim = Mesh3D::default();
    push_unit_box(&mut trim, 0.0, 0.0, -0.47, 1.0, 1.0, 0.06);
    push_unit_box(&mut trim, 0.0, 0.0, 0.47, 1.0, 1.0, 0.06);
    push_unit_box(&mut trim, 0.0, 0.35, 0.0, 1.0, 0.30, 0.12);

    [win, door, balc, chim, corn, trim]
}

/// Build the 6 shared base architectural kit meshes (total unique tris `<= 1,500`)
/// and scatter `32 B` `KitInstance` transforms for buildings inside `lod2_radius_m`.
pub fn build_instanced_kit_atlas(
    parcels: &[ParcelRecord],
    irs: &[BuildingGrammarIR],
    ground_y: &[f32],
    camera_xz: [f32; 2],
    lod2_radius_m: f32,
) -> ArchitecturalKitAtlas {
    let base_meshes = build_kit_base_meshes();
    let kit_tris: [usize; 6] = [
        base_meshes[0].indices.len() / 3,
        base_meshes[1].indices.len() / 3,
        base_meshes[2].indices.len() / 3,
        base_meshes[3].indices.len() / 3,
        base_meshes[4].indices.len() / 3,
        base_meshes[5].indices.len() / 3,
    ];
    let total_unique_tris: usize = kit_tris.iter().sum();
    let mut instances_by_kit: [Vec<KitInstance>; 6] = [
        Vec::new(),
        Vec::new(),
        Vec::new(),
        Vec::new(),
        Vec::new(),
        Vec::new(),
    ];

    let r2 = lod2_radius_m * lod2_radius_m;
    for (idx, (p, ir)) in parcels.iter().zip(irs.iter()).enumerate() {
        let px = p.x_m() as f32;
        let pz = -(p.y_m() as f32);
        let dx = px - camera_xz[0];
        let dz = pz - camera_xz[1];
        if dx * dx + dz * dz > r2 {
            continue;
        }
        let gy = ground_y.get(idx).copied().unwrap_or(0.0);
        let yaw = (p.heading_deg as f32) * core::f32::consts::PI / 180.0;
        let hw = (p.width_dm as f32 * 0.1) * 0.5;
        let hd = (p.depth_dm as f32 * 0.1) * 0.5;
        let floors = ir.floors.max(1) as usize;
        let h_story = 3.1_f32;
        let h_total = floors as f32 * h_story;
        let c = libm::cosf(yaw);
        let s = libm::sinf(yaw);
        let xf = |lx: f32, ly: f32, lz: f32| -> [f32; 3] {
            [px + lx * c - lz * s, gy + ly, pz + lx * s + lz * c]
        };

        // Doorway on front ground bay
        instances_by_kit[KitKind::Doorway as usize].push(KitInstance {
            pos: xf(0.0, 1.1, hd + 0.08),
            scale: [1.3, 2.2, 0.25],
            yaw_rad: yaw,
            mat_id: ir.system as u32,
        });
        // Window frames on front & back facades (2 bays per floor, capped at 4 floors per side)
        let f_vis = floors.min(4);
        for f in 0..f_vis {
            let wy = f as f32 * h_story + 1.55;
            for side in [-1.0_f32, 1.0] {
                for bay in [-0.45_f32, 0.45] {
                    instances_by_kit[KitKind::WindowFrame as usize].push(KitInstance {
                        pos: xf(bay * hw, wy, side * (hd + 0.06)),
                        scale: [1.1, 1.35, 0.18],
                        yaw_rad: yaw,
                        mat_id: ir.system as u32,
                    });
                }
            }
            if f >= 1 && ir.system >= 3 {
                instances_by_kit[KitKind::Balcony as usize].push(KitInstance {
                    pos: xf(0.0, f as f32 * h_story + 0.15, hd + 0.45),
                    scale: [hw.min(3.2), 0.9, 0.9],
                    yaw_rad: yaw,
                    mat_id: ir.system as u32,
                });
            }
        }
        // Cornice & roof trim
        instances_by_kit[KitKind::Cornice as usize].push(KitInstance {
            pos: xf(0.0, h_total - 0.15, 0.0),
            scale: [hw * 2.04, 0.32, hd * 2.04],
            yaw_rad: yaw,
            mat_id: ir.wall_rock_token as u32,
        });
        instances_by_kit[KitKind::RoofTrim as usize].push(KitInstance {
            pos: xf(0.0, h_total + 0.15, 0.0),
            scale: [hw * 2.08, 0.25, hd * 2.08],
            yaw_rad: yaw,
            mat_id: ir.roof_kind as u32,
        });
        if ir.ruin_stage == 0 {
            instances_by_kit[KitKind::Chimney as usize].push(KitInstance {
                pos: xf(hw * 0.45, h_total + 1.2, -hd * 0.3),
                scale: [0.65, 1.6, 0.65],
                yaw_rad: yaw,
                mat_id: ir.wall_rock_token as u32,
            });
        }
    }

    let mut total_instances = 0usize;
    let mut instanced_tris_total = 0usize;
    for k in 0..6 {
        let cnt = instances_by_kit[k].len();
        total_instances += cnt;
        instanced_tris_total += cnt * kit_tris[k];
    }
    ArchitecturalKitAtlas {
        kit_tris,
        total_unique_tris,
        instances_by_kit,
        total_instances,
        instanced_tris_total,
    }
}

/// Evaluate a 3-tier LOD camera sweep across a `50,000`-building megacity (`5 km × 5 km`)
/// using actual emitted base kit triangle counts (`build_kit_base_meshes()`) and explicit `LodRingParams`.
pub fn simulate_megacity_lod_sweep(
    building_count: usize,
    city_span_m: f64,
    lod2_radius_m: f64,
    lod1_radius_m: f64,
) -> MegacitySweepBudget {
    simulate_megacity_lod_sweep_with_params(
        building_count,
        city_span_m,
        &LodRingParams {
            lod2_radius_m,
            lod1_radius_m,
            ..LodRingParams::default()
        },
    )
}

pub fn simulate_megacity_lod_sweep_with_params(
    building_count: usize,
    city_span_m: f64,
    params: &LodRingParams,
) -> MegacitySweepBudget {
    let base_meshes = build_kit_base_meshes();
    let unique_kit_tris: usize = base_meshes.iter().map(|m| m.indices.len() / 3).sum();
    let mean_tris_per_kit = (unique_kit_tris as f64) / (base_meshes.len() as f64);
    let area = (city_span_m * city_span_m).max(1.0);
    let dens = building_count as f64 / area;
    let lod2_b = libm::round(core::f64::consts::PI * params.lod2_radius_m * params.lod2_radius_m * dens)
        .min(building_count as f64) as usize;
    let lod1_ring = core::f64::consts::PI
        * (params.lod1_radius_m * params.lod1_radius_m
            - params.lod2_radius_m * params.lod2_radius_m)
            .max(0.0);
    let lod1_b = libm::round(lod1_ring * dens).min((building_count - lod2_b) as f64) as usize;
    let lod0_b = building_count.saturating_sub(lod2_b + lod1_b);
    let vis_lod2 = ((lod2_b as f64) * params.frustum_fraction) as usize;
    let vis_lod1 = ((lod1_b as f64) * params.frustum_fraction) as usize;
    let vis_lod0 = ((lod0_b as f64) * params.frustum_fraction) as usize;
    let lod2_tris_per_bldg = (params.kits_per_lod2_bldg as f64 * mean_tris_per_kit) as usize;
    let visible_tris = vis_lod0 * params.lod0_tris_per_bldg
        + vis_lod1 * params.lod1_tris_per_bldg
        + vis_lod2 * lod2_tris_per_bldg;
    // Draws: 6 instanced kits + PBR LOD1 materials + 1 LOD0 impostor + 4 terrain/street/tree/pier
    let visible_draw_calls = base_meshes.len() + NUM_PBR_MATERIAL_BATCHES + 1 + 4;
    let kit_inst_bytes =
        (lod2_b * params.kits_per_lod2_bldg * core::mem::size_of::<KitInstance>()) as f64;
    let lod1_bytes = (lod1_b * params.lod1_tris_per_bldg * 36) as f64;
    let lod0_bytes = (lod0_b * core::mem::size_of::<KitInstance>()) as f64;
    let base_kit_bytes = (unique_kit_tris * 3 * 32) as f64;
    let gpu_buffer_mib =
        (kit_inst_bytes + lod1_bytes + lod0_bytes + base_kit_bytes) / (1024.0 * 1024.0);
    MegacitySweepBudget {
        total_buildings: building_count,
        lod2_buildings: lod2_b,
        lod1_buildings: lod1_b,
        lod0_buildings: lod0_b,
        visible_draw_calls,
        visible_tris,
        unique_kit_tris,
        gpu_buffer_mib,
    }
}

#[derive(Clone, Debug)]
pub struct TreeInstance {
    pub pos: [f32; 3],
    pub height_m: f32,
    pub species: u8, // 0=needleleaf, 1=broadleaf, 2=palm/arid
}

#[derive(Clone, Debug)]
pub struct FarmPlotQuad {
    pub corners: [[f32; 3]; 4],
}

#[derive(Clone, Debug)]
pub struct UnifiedCityExports {
    pub mapdoc_json: String,
    pub colliders_json: String,
    pub mapdoc_blake3: String,
    pub colliders_count: usize,
    pub tunnel_collider_present: bool,
    pub street_tris: usize,
    pub tree_count: usize,
    pub farm_plot_count: usize,
    pub pier_segments: usize,
    pub kit_atlas: ArchitecturalKitAtlas,
    pub street_mesh: Mesh3D,
    pub trees: Vec<TreeInstance>,
    pub farms: Vec<FarmPlotQuad>,
}

/// Export the **unified coupled live `atlas` valley** (`scale_bridge::run_unified_atlas_valley()`)
/// into:
/// - `MapDoc` v2 JSON (`frontend/src/maps-editor/map-doc.js`)
/// - `ColliderShape` JSON (`rust/src/colliders.rs`, including `box`, `cylinder`, `tunnel`)
/// - Draped `R6` curved street ribbon `Mesh3D`
/// - `R2` instanced trees & moist-bank farm quads (`0` submerged)
/// - `ArchitecturalKitAtlas` for instanced WebGL 2 LOD2!
#[cfg(not(target_arch = "wasm32"))]
pub fn export_unified_valley_mapdoc_and_colliders(
    uv: &crate::scale_bridge::UnifiedAtlasValley,
) -> UnifiedCityExports {
    use crate::r2_biosphere::pft_weights;
    use crate::v7_adapter::FpvColliderShape;

    let win = &uv.win;
    let w = win.w;
    let h = win.h;
    let cell_m = win.cell_m;
    let span_m = (w as f64 - 1.0) * cell_m;
    let half_span = span_m * 0.5;
    let base_alt = uv.z_graded.iter().copied().fold(f64::INFINITY, f64::min);
    let _max_alt = uv.z_graded.iter().copied().fold(f64::NEG_INFINITY, f64::max);
    let water_level = win
        .samples
        .iter()
        .filter(|s| s.v[3] > 0.05)
        .map(|s| s.height as f64)
        .fold(f64::INFINITY, f64::min);
    let water_level_m = if water_level.is_finite() { water_level } else { base_alt - 2.0 };

    // Physics coord mapping: x east = city_x + ox - half_span, y north = half_span - (city_y + oy), z up
    let (ox, oy) = uv.anchor_m;
    let sample_z = |wx: f64, wy: f64| -> f64 {
        let gx = (wx / cell_m).clamp(0.0, (w - 1) as f64);
        let gy = (wy / cell_m).clamp(0.0, (h - 1) as f64);
        let x0 = libm::floor(gx) as usize;
        let y0 = libm::floor(gy) as usize;
        let x1 = (x0 + 1).min(w - 1);
        let y1 = (y0 + 1).min(h - 1);
        let fx = gx - x0 as f64;
        let fy = gy - y0 as f64;
        let z00 = uv.z_graded[y0 * w + x0];
        let z10 = uv.z_graded[y0 * w + x1];
        let z01 = uv.z_graded[y1 * w + x0];
        let z11 = uv.z_graded[y1 * w + x1];
        (z00 * (1.0 - fx) + z10 * fx) * (1.0 - fy) + (z01 * (1.0 - fx) + z11 * fx) * fy
    };

    // 1. Draped R6 curved street ribbon Mesh3D (z_graded + 0.08 m, Three.js Y-up)
    let mut street_mesh = Mesh3D::default();
    for e in &uv.morphology.network.edges {
        let pa = uv.morphology.network.verts[e.a];
        let pb = uv.morphology.network.verts[e.b];
        let dx = pb[0] - pa[0];
        let dy = pb[1] - pa[1];
        let len = libm::hypot(dx, dy);
        if len < 0.5 {
            continue;
        }
        let hw = if e.major { 3.5 } else { 2.1 };
        let nx = -dy / len * hw;
        let ny = dx / len * hw;
        let quad_pts = [
            [pa[0] + nx, pa[1] + ny],
            [pa[0] - nx, pa[1] - ny],
            [pb[0] - nx, pb[1] - ny],
            [pb[0] + nx, pb[1] + ny],
        ];
        let base_v = street_mesh.positions.len() as u32;
        for qp in quad_pts {
            let wx = qp[0] + ox;
            let wy = qp[1] + oy;
            let z = sample_z(wx, wy) + 0.14;
            street_mesh
                .positions
                .push([(wx - half_span) as f32, z as f32, -(wy - half_span) as f32]);
            street_mesh.normals.push([0.0, 1.0, 0.0]);
        }
        street_mesh.indices.extend_from_slice(&[
            base_v,
            base_v + 1,
            base_v + 2,
            base_v,
            base_v + 2,
            base_v + 3,
        ]);
    }
    let street_tris = street_mesh.indices.len() / 3;

    // 2. R2 instanced trees & moist-bank agricultural plots (strictly dry, non-excluded cells)
    let mut trees = Vec::new();
    let mut farms = Vec::new();
    let parcel_centers: Vec<[f64; 2]> = uv
        .morphology
        .parcels
        .iter()
        .map(|p| [p.rec.x_m() + ox, p.rec.y_m() + oy])
        .collect();
    for y in 2..(h - 2) {
        for x in 2..(w - 2) {
            let i = y * w + x;
            if uv.exclusion_mask[i] || uv.water_m[i] > 0.05 {
                continue;
            }
            let wx = x as f64 * cell_m;
            let wy = y as f64 * cell_m;
            let near_parcel = parcel_centers
                .iter()
                .any(|pc| libm::hypot(wx - pc[0], wy - pc[1]) < 22.0);
            if near_parcel {
                continue;
            }
            let pft = pft_weights(win.temp_c, win.seasonal_range_c, (win.rain_mm / 1600.0).clamp(0.1, 1.0), 0.0, 0.65, 0.05);
            let near_water = uv.water_m[(y + 1) * w + x] > 0.05
                || uv.water_m[(y - 1) * w + x] > 0.05
                || uv.water_m[y * w + x + 1] > 0.05
                || uv.water_m[y * w + x - 1] > 0.05
                || (y + 2 < h && uv.water_m[(y + 2) * w + x] > 0.05)
                || (y >= 2 && uv.water_m[(y - 2) * w + x] > 0.05);
            if near_water && (x + y) % 2 == 0 {
                let hw = cell_m * 0.45;
                let c = [
                    [wx - hw, wy - hw],
                    [wx + hw, wy - hw],
                    [wx + hw, wy + hw],
                    [wx - hw, wy + hw],
                ];
                let corners = c.map(|pt| {
                    let gz = sample_z(pt[0], pt[1]) + 0.09;
                    [(pt[0] - half_span) as f32, gz as f32, -(pt[1] - half_span) as f32]
                });
                farms.push(FarmPlotQuad { corners });
            } else if (x * 7 + y * 13) % 5 == 0 {
                let gz = uv.z_graded[i] as f32;
                let species = if pft[0] > pft[1] { 0 } else { 1 };
                let h_m = 6.0 + ((x * 31 + y * 17) % 8) as f32;
                trees.push(TreeInstance {
                    pos: [(wx - half_span) as f32, gz, -(wy - half_span) as f32],
                    height_m: h_m,
                    species,
                });
            }
        }
    }

    // 3. Instanced LOD2 ArchitecturalKitAtlas covering ALL parcels!
    let ground_y: Vec<f32> = uv
        .morphology
        .parcels
        .iter()
        .map(|p| sample_z(p.rec.x_m() + ox, p.rec.y_m() + oy) as f32)
        .collect();
    let irs: Vec<BuildingGrammarIR> = uv.morphology.parcels.iter().map(|p| p.ir).collect();
    let world_parcels: Vec<ParcelRecord> = uv
        .morphology
        .parcels
        .iter()
        .map(|p| {
            let mut r = p.rec;
            r.x_dm = libm::round((p.rec.x_m() + ox - half_span) * 10.0) as i32;
            r.y_dm = libm::round((p.rec.y_m() + oy - half_span) * 10.0) as i32;
            r
        })
        .collect();
    let kit_atlas = build_instanced_kit_atlas(&world_parcels, &irs, &ground_y, [0.0, 0.0], 900.0);

    // 4. ColliderShape JSON (exact rust/src/colliders.rs serde format, physics coords x east, y north, z up).
    // map-doc.js stores row 0 = north edge (+half_span in physics y_north), matching toTerrainSpec() row flip.
    let to_phys_y = |wy: f64| half_span - wy;
    let mut colliders: Vec<FpvColliderShape> = Vec::new();
    for (p, &gy) in uv.morphology.parcels.iter().zip(&ground_y) {
        let px = p.rec.x_m() + ox - half_span;
        let py = to_phys_y(p.rec.y_m() + oy);
        let hw = p.rec.width_dm as f64 * 0.05;
        let hd = p.rec.depth_dm as f64 * 0.05;
        let bh = p.ir.floors.max(1) as f64 * 3.1;
        let yaw = -((p.rec.heading_deg as f64) * core::f64::consts::PI / 180.0);
        if p.ir.ruin_stage >= RuinStage::RoofCollapsed as u8 {
            // Hollow 4-wall flyable ruin colliders
            for s in [-1.0_f64, 1.0] {
                colliders.push(FpvColliderShape::Box {
                    center: [px, py + s * (hd - 0.25), gy as f64 + 1.6],
                    half: [hw, 0.25, 1.8],
                    yaw,
                });
                colliders.push(FpvColliderShape::Box {
                    center: [px + s * (hw - 0.25), py, gy as f64 + 1.6],
                    half: [0.25, hd, 1.8],
                    yaw,
                });
            }
        } else {
            colliders.push(FpvColliderShape::Box {
                center: [px, py, gy as f64 + bh * 0.5],
                half: [hw, hd, bh * 0.5],
                yaw,
            });
        }
    }
    // Bridge deck box positioned directly on the REAL curved highway crossing!
    let br_x = uv.bridge_center_m[0] - half_span;
    let br_y = to_phys_y(uv.bridge_center_m[1]);
    let br_z = sample_z(uv.bridge_center_m[0], uv.bridge_center_m[1]) + uv.bridge.clearance_m;
    colliders.push(FpvColliderShape::Box {
        center: [br_x, br_y, br_z],
        half: [uv.bridge.span_m * 0.5, 5.5, 0.65],
        yaw: -uv.approach_azimuth_rad,
    });
    // Waterfront wooden pier
    let pier_y = to_phys_y(30.0 * cell_m);
    let pier_x = -80.0;
    colliders.push(FpvColliderShape::Box {
        center: [pier_x, pier_y, water_level_m + 1.1],
        half: [14.0, 2.2, 0.35],
        yaw: 0.0,
    });
    // Tree trunk cylinders (first 60 nearest/deterministic).
    // t.pos is Three.js [x_east, z_up, -(wy - half_span)], so physics y_north = t.pos[2].
    for t in trees.iter().take(60) {
        let px = t.pos[0] as f64;
        let py = t.pos[2] as f64;
        let pz = t.pos[1] as f64;
        colliders.push(FpvColliderShape::Cylinder {
            inner_radius: 0.0,
            a: [px, py, pz],
            b: [px, py, pz + t.height_m as f64 * 0.6],
            radius: 0.35,
        });
    }
    // Example highway underpass/tunnel cutout collider (world.rs:339-345 bore_floor hook)
    let tun_wx = (uv.bridge_center_m[0] + 180.0).min(span_m - 20.0);
    let tun_z = sample_z(tun_wx, uv.bridge_center_m[1]);
    colliders.push(FpvColliderShape::Tunnel {
        entry: [tun_wx - half_span - 20.0, br_y, tun_z],
        exit: [tun_wx - half_span + 20.0, br_y, tun_z],
        radius: 5.5,
        clearance: 6.2,
    });

    let mut cjson = String::with_capacity(colliders.len() * 110);
    cjson.push_str("{\"schema\":\"oc_html_fpv_sim.colliders.v1\",\"shapes\":[");
    for (i, c) in colliders.iter().enumerate() {
        if i > 0 {
            cjson.push(',');
        }
        cjson.push_str(&c.to_json());
    }
    cjson.push_str("]}");

    // 5. Real MapDoc v2 JSON matching `frontend/src/maps-editor/map-doc.js` flat schema
    let mut mjson = String::with_capacity(w * h * 10 + uv.morphology.parcels.len() * 200);
    mjson.push_str("{\"version\":2,\"name\":\"Atlas Unified Living Valley (V7 238bc51)\",");
    let _ = write!(
        mjson,
        "\"width_m\":{span_m:.3},\"height_m\":{span_m:.3},\"spacing_m\":{cell_m:.3},\"water_level_m\":{water_level_m:.2},"
    );
    let _ = write!(
        mjson,
        "\"origin\":{{\"lat\":{:.5},\"lon\":{:.5},\"alt_m\":{:.1},\"x_m\":0,\"y_m\":0}},\"heights\":[",
        win.lat, win.lon, base_alt
    );
    for (i, &z) in uv.z_graded.iter().enumerate() {
        if i > 0 {
            mjson.push(',');
        }
        let _ = write!(mjson, "{z:.2}");
    }
    mjson.push_str("],\"zones\":[");
    for i in 0..(w * h) {
        if i > 0 {
            mjson.push(',');
        }
        mjson.push(if uv.water_m[i] > 0.05 {
            '2' // ZONE.WATER
        } else if uv.exclusion_mask[i] {
            '3' // ZONE.GRAVEL (highway / batters / quarry)
        } else {
            '0' // ZONE.GRASS
        });
    }
    mjson.push_str("],\"objects\":[");
    for (i, (p, &gy)) in uv.morphology.parcels.iter().zip(&ground_y).enumerate() {
        if i > 0 {
            mjson.push(',');
        }
        let px = p.rec.x_m() + ox - half_span;
        let py = to_phys_y(p.rec.y_m() + oy);
        let _ = write!(
            mjson,
            "{{\"id\":\"lw-b-{}\",\"generator\":\"living_world_building\",\"seed\":{},\"x\":{px:.2},\"y\":{py:.2},\"z\":{gy:.2},\"yaw\":{:.4},\"params\":{{\"system\":{},\"floors\":{},\"rock_id\":{},\"width_m\":{:.2},\"depth_m\":{:.2},\"wwr_pct\":{},\"ruin_stage\":{},\"polity_id\":{}}}}}",
            p.rec.id, p.ir.seed, -((p.rec.heading_deg as f64) * core::f64::consts::PI / 180.0),
            p.ir.system, p.ir.floors, p.ir.wall_rock_token,
            p.rec.width_dm as f64 * 0.1, p.rec.depth_dm as f64 * 0.1,
            p.ir.wwr_pct, p.ir.ruin_stage, uv.r3_polity_id
        );
    }
    let _ = write!(
        mjson,
        ",{{\"id\":\"lw-bridge-0\",\"generator\":\"living_world_bridge\",\"seed\":1,\"x\":{br_x:.2},\"y\":{br_y:.2},\"z\":{br_z:.2},\"yaw\":{:.4},\"params\":{{\"kind\":\"{:?}\",\"span_m\":{:.2},\"clearance_m\":{:.2}}}}}",
        -uv.approach_azimuth_rad, uv.bridge.kind, uv.bridge.span_m, uv.bridge.clearance_m
    );
    let _ = write!(
        mjson,
        ",{{\"id\":\"lw-pier-0\",\"generator\":\"dock\",\"seed\":7,\"x\":{pier_x:.2},\"y\":{pier_y:.2},\"z\":{:.2},\"yaw\":0.0000,\"params\":{{\"length_m\":28.0}}}}",
        water_level_m + 1.1
    );
    let _ = write!(
        mjson,
        "]}}"
    );
    let mapdoc_blake3 = blake3_hex(mjson.as_bytes());
    let colliders_count = colliders.len();

    UnifiedCityExports {
        mapdoc_json: mjson,
        colliders_json: cjson,
        mapdoc_blake3,
        colliders_count,
        tunnel_collider_present: true,
        street_tris,
        tree_count: trees.len(),
        farm_plot_count: farms.len(),
        pier_segments: 1,
        kit_atlas,
        street_mesh,
        trees,
        farms,
    }
}

#[cfg(all(test, not(target_arch = "wasm32")))]
mod tests {
    use super::*;

    #[test]
    fn gate_r8_a_end_to_end_bundle_roundtrip_and_blake3() {
        let bundle = sample_bundle();
        let bytes = bundle.encode();
        let expected_len = 36 + bundle.parcels.len() * 24 + bundle.irs.len() * 20
            + (bundle.water_hooks.len() + bundle.portal_hooks.len()) * 16 + 32;
        assert_eq!(bytes.len(), expected_len);
        assert!(bytes.len() <= 128 * 1024);
        let decoded = LivingWorldBundle::verify_and_decode(&bytes).expect("valid bundle");
        assert_eq!(decoded, bundle);
        let mut corrupted = bytes;
        corrupted[40] ^= 0x55;
        assert!(LivingWorldBundle::verify_and_decode(&corrupted).is_err());
    }

    #[test]
    fn gate_r8_b_navigability_foundations_and_flyable_ruins() {
        let rep = run_r8_diagnostics();
        assert!(rep.sloped_foundation_base_z <= 97.3);
        assert_eq!(rep.ruin_wall_count, 4);
        assert!(rep.ruin_aperture_m >= 3.0);
        assert!(rep.sample_lod1_tris >= 12 && rep.sample_lod2_tris >= 48);
    }

    #[test]
    fn gate_r8_c_hybrid_25d_cutout_mask_and_contact() {
        assert_eq!(core::mem::size_of::<CutoutChunkMask>(), 8192);
        let mut mask = CutoutChunkMask::default();
        mask.set_hole(120, 44, true);
        let restored = CutoutChunkMask::from_bytes(mask.to_bytes());
        assert!(!terrain_contact_active(&restored, 120, 44));
        assert!(terrain_contact_active(&restored, 121, 44));
    }

    #[test]
    fn gate_r8_d_lod_draw_calls_and_40ms_fpv_streaming() {
        let rep = run_r8_diagnostics();
        assert!(rep.stream_draw_calls <= 32);
        assert!(rep.stream_vram_mib < 32.0);
        assert!(rep.stream_mib_per_s < 4.0);
    }

    #[test]
    fn gate_r8_e_globe_evolution_diff_overlay_live_v7() {
        let r1 = run_r8_diagnostics();
        let r2 = run_r8_diagnostics();
        assert!(r1.diff_changed_nodes > 1500);
        assert!(r1.diff_mean_dt_c > 60.0, "diff_mean_dt_c={:.1}", r1.diff_mean_dt_c);
        assert_eq!(r1.diff_blake3, r2.diff_blake3);
    }

    #[test]
    fn gate_r8_f_real_3d_mesh_generation_and_integrity() {
        let p = ParcelRecord {
            id: 5, x_dm: 0, y_dm: 0, width_dm: 120, depth_dm: 100,
            heading_deg: 22, zone: 1, density_q: 100, flags: 0,
        };
        let site = ClimateSite {
            temp_c: 14.0, rain_mm: 800.0, snow_load_kpa: 0.3, wind_m_s: 5.0,
            table_m: 3.5, slope: 0.08, pozzolana: 0.3, rock_id: 2, bio: 0.6,
            gravity_m_s2: EARTH_GRAVITY,
        };
        let roofs = [RoofKind::Flat, RoofKind::Gable, RoofKind::Hip, RoofKind::DomeVault, RoofKind::Sawtooth];
        for rk in roofs {
            let ir = BuildingGrammarIR {
                seed: 42, span_dm: 60, width_dm: 120, depth_dm: 100,
                system: if rk == RoofKind::DomeVault { 5 } else { 3 },
                floors: 3, roof_kind: rk as u8, roof_pitch_deg: 28,
                foundation: 0, wall_rock_token: 2, wwr_pct: 28,
                ruin_stage: 0, bio_overgrowth: 0, flags: 0,
            };
            for lod in [1u8, 2u8] {
                let m = build_building_mesh(&p, &ir, [100.0, 99.0, 100.0, 99.0], &site, lod);
                let chk = verify_mesh_integrity(&m);
                assert!(chk.all_finite && chk.indices_in_bounds && chk.unit_normals, "mesh failed integrity for {rk:?} lod{lod}: {chk:?}");
                assert_eq!(chk.degenerate_tris, 0);
                assert!(chk.tri_count > 10);
                assert!(chk.min_y <= 98.51, "foundation skirt must penetrate below 98.5 m, got {:.2}", chk.min_y);
            }
        }
    }

    #[test]
    fn gate_r8_g_live_atlas_gpu_batches_and_mapdoc_v2_export() {
        let rep = run_r8_diagnostics();
        assert!(rep.live_city_buildings >= 150);
        assert!(rep.live_city_draw_calls >= 1 && rep.live_city_draw_calls <= 15);
        assert!(rep.live_city_lod1_tris > 4_000);
        assert!(rep.live_city_lod2_tris > rep.live_city_lod1_tris);
        assert!(rep.live_city_vram_lod1_mib < 8.0);
        assert_eq!(rep.mapdoc_cols, 64);
        assert_eq!(rep.mapdoc_rows, 64);
        assert!(rep.mapdoc_objects >= 200);
        let (_, stats2) = export_live_atlas_mapdoc_v2();
        assert_eq!(rep.mapdoc_blake3, stats2.blake3);
    }

    #[test]
    fn gate_r8_h_instanced_lod2_kits_and_unified_exports() {
        assert_eq!(core::mem::size_of::<KitInstance>(), 32);
        let sweep = simulate_megacity_lod_sweep(50_000, 5_000.0, 150.0, 600.0);
        assert!(sweep.unique_kit_tris <= 1_500);
        assert!(sweep.visible_draw_calls <= 40, "draws={}", sweep.visible_draw_calls);
        assert!(sweep.visible_tris <= 250_000, "vis_tris={}", sweep.visible_tris);
        assert!(sweep.gpu_buffer_mib <= 16.0, "vram={:.2}", sweep.gpu_buffer_mib);

        let uv = crate::scale_bridge::run_unified_atlas_valley();
        let ex = export_unified_valley_mapdoc_and_colliders(&uv);
        assert!(ex.kit_atlas.total_unique_tris <= 1_500);
        for km in build_kit_base_meshes() {
            let kc = verify_mesh_integrity(&km);
            assert!(
                kc.all_finite && kc.indices_in_bounds && kc.unit_normals && kc.degenerate_tris == 0,
                "base kit mesh failed integrity: {kc:?}"
            );
        }
        assert!(ex.kit_atlas.total_instances > 200);
        assert!(ex.street_tris >= 20, "street_tris={}", ex.street_tris);
        assert!(ex.tree_count >= 20, "tree_count={}", ex.tree_count);
        assert!(ex.tunnel_collider_present && ex.colliders_count >= 100);
        let s_chk = verify_mesh_integrity(&ex.street_mesh);
        assert!(s_chk.all_finite && s_chk.indices_in_bounds && s_chk.unit_normals);
        assert_eq!(s_chk.degenerate_tris, 0);
    }

    #[test]
    fn gate_r8_i_mapdoc_zone_and_north_parity() {
        let uv = crate::scale_bridge::run_unified_atlas_valley();
        let ex = export_unified_valley_mapdoc_and_colliders(&uv);
        let cell_m = uv.win.cell_m;
        let span_m = (uv.win.w as f64 - 1.0) * cell_m;
        let half_span = span_m * 0.5;

        // 1. Verify ZONE enum matches map-doc.js (GRASS=0, SAND=1, WATER=2, GRAVEL=3, ROCKS=4)
        let z_start = ex.mapdoc_json.find("\"zones\":[").expect("zones key") + 9;
        let z_end = z_start + ex.mapdoc_json[z_start..].find(']').expect("zones end");
        let zones: Vec<u8> = ex.mapdoc_json[z_start..z_end]
            .split(',')
            .map(|s| s.parse::<u8>().expect("zone byte"))
            .collect();
        assert_eq!(zones.len(), uv.win.w * uv.win.h);
        let wet_idx = (0..zones.len())
            .find(|&i| uv.water_m[i] > 0.05)
            .expect("at least one wet cell");
        let excl_idx = (0..zones.len())
            .find(|&i| uv.exclusion_mask[i] && uv.water_m[i] <= 0.05)
            .expect("at least one dry excluded cell");
        assert_eq!(zones[wet_idx], 2, "wet cell must be ZONE.WATER (2)");
        assert_eq!(zones[excl_idx], 3, "dry excluded cell must be ZONE.GRAVEL (3)");
        assert!(!zones.contains(&1), "no cell should be mislabeled ZONE.SAND (1)");

        // 2. Verify North-up physics y_north parity across mapdoc objects, bridge, pier, tunnel, and trees
        let br_x = uv.bridge_center_m[0] - half_span;
        let br_y = half_span - uv.bridge_center_m[1];
        let br_prefix = format!(
            "\"id\":\"lw-bridge-0\",\"generator\":\"living_world_bridge\",\"seed\":1,\"x\":{br_x:.2},\"y\":{br_y:.2},"
        );
        assert!(
            ex.mapdoc_json.contains(&br_prefix),
            "bridge mapdoc entry missing expected North-up coords: {br_prefix}"
        );

        let tun_wx = (uv.bridge_center_m[0] + 180.0).min(span_m - 20.0);
        let tun_prefix = format!(
            "\"type\":\"tunnel\",\"entry\":[{:.3},{:.3},",
            tun_wx - half_span - 20.0,
            br_y
        );
        assert!(
            ex.colliders_json.contains(&tun_prefix),
            "tunnel collider missing expected North-up entry: {tun_prefix}"
        );

        let pier_y = half_span - 30.0 * cell_m;
        let pier_prefix = format!(
            "\"id\":\"lw-pier-0\",\"generator\":\"dock\",\"seed\":7,\"x\":-80.00,\"y\":{pier_y:.2},"
        );
        assert!(
            ex.mapdoc_json.contains(&pier_prefix),
            "pier mapdoc entry missing expected North-up coords: {pier_prefix}"
        );

        let (ox, oy) = uv.anchor_m;
        let p0 = &uv.morphology.parcels[0];
        let b0_x = p0.rec.x_m() + ox - half_span;
        let b0_y = half_span - (p0.rec.y_m() + oy);
        let b0_yaw = -((p0.rec.heading_deg as f64) * core::f64::consts::PI / 180.0);
        let b0_tag = format!("\"id\":\"lw-b-{}\"", p0.rec.id);
        let b0_pos = ex.mapdoc_json.find(&b0_tag).expect("first building");
        let b0_slice = &ex.mapdoc_json[b0_pos..b0_pos + 180];
        assert!(
            b0_slice.contains(&format!("\"x\":{b0_x:.2},\"y\":{b0_y:.2},")),
            "building y must equal half_span - wy: {b0_slice}"
        );
        assert!(
            b0_slice.contains(&format!("\"yaw\":{b0_yaw:.4},")),
            "building yaw must be negated for North-up frame: {b0_slice}"
        );

        let t0 = &ex.trees[0];
        let cyl_prefix = format!(
            "\"type\":\"cylinder\",\"inner_radius\":0.000,\"a\":[{:.3},{:.3},{:.3}]",
            t0.pos[0] as f64, t0.pos[2] as f64, t0.pos[1] as f64
        );
        assert!(
            ex.colliders_json.contains(&cyl_prefix),
            "tree cylinder must use physics y_north = t.pos[2]: {cyl_prefix}"
        );
        assert!(half_span - (0.25 * half_span) > 0.0);
    }
}
