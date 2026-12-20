//! Track R7 prototype: Generalized Material-, Climate- & Capability-Driven
//! Architecture and Engineering Grammars.
//!
//! Enforces:
//! - Zero baked Earth tech eras (LW-015): unlocked purely by `C = [c_cal, c_therm, c_motive, c_struct, c_org]`
//! - Local material price vector `P_m(x, t)` (LW-004)
//! - Compact 20-byte `BuildingGrammarIR` (Q-R7-01, LW-019): 50,000 buildings = 0.95 MiB
//! - Direct `rock(0..5)` PBR token inheritance (Q-R7-02, V6-20)
//! - Pure-Rust `libm`, pure `blake3`, `BTreeMap` only (LW-003)

#[cfg(not(target_arch = "wasm32"))]
use crate::atlas_live::load_bin_window;
use crate::r3_evolution::furnace_temp_c;
use crate::{blake3_hex, wetted_width, EARTH_GRAVITY};
use std::collections::BTreeMap;

pub const FLAG_FLYABLE_OPENING: u8 = 1 << 0;
pub const FLAG_CHIMNEY: u8 = 1 << 1;
pub const FLAG_BALCONY: u8 = 1 << 2;
pub const FLAG_WORKSHOP: u8 = 1 << 3;

pub const TOKEN_ADOBE_CLAY: u8 = 6;
pub const TOKEN_FIRED_BRICK: u8 = 7;
pub const TOKEN_TIMBER: u8 = 8;
pub const TOKEN_POZZOLANA_CONCRETE: u8 = 9;
pub const TOKEN_STEEL_GLASS: u8 = 10;

#[derive(Clone, Copy, Debug, PartialEq, Eq)]
#[repr(u8)]
pub enum StructuralSystem {
    EarthThatch = 0,
    TimberFrame = 1,
    DryStone = 2,
    MortaredMasonry = 3,
    FiredBrick = 4,
    HydraulicConcrete = 5,
    SteelGlassFrame = 6,
}

#[derive(Clone, Copy, Debug, PartialEq, Eq)]
#[repr(u8)]
pub enum RoofKind {
    Flat = 0,
    Gable = 1,
    Hip = 2,
    DomeVault = 3,
    Sawtooth = 4,
}

#[derive(Clone, Copy, Debug, PartialEq, Eq)]
#[repr(u8)]
pub enum FoundationKind {
    ShallowSpread = 0,
    SteppedRetaining = 1,
    Pilings = 2,
}

#[derive(Clone, Copy, Debug, PartialEq, Eq)]
#[repr(u8)]
pub enum RuinStage {
    Intact = 0,
    Weathered = 1,
    RoofCollapsed = 2,
    OvergrownFoundation = 3,
}

#[derive(Clone, Copy, Debug, PartialEq, Eq)]
#[repr(u8)]
pub enum BridgeKind {
    SteppingStonesOrLog = 0,
    TimberBeamOrTrestle = 1,
    MasonryArch = 2,
    Truss = 3,
    SuspensionOrCableStayed = 4,
}

/// Compact Grammar IR (`exact size = 20 B`, align 4, zero padding, Q-R7-01).
#[repr(C)]
#[derive(Clone, Copy, Debug, Default, PartialEq, Eq)]
pub struct BuildingGrammarIR {
    pub seed: u32,
    pub span_dm: u16,
    pub width_dm: u16,
    pub depth_dm: u16,
    pub system: u8,
    pub floors: u8,
    pub roof_kind: u8,
    pub roof_pitch_deg: u8,
    pub foundation: u8,
    pub wall_rock_token: u8,
    pub wwr_pct: u8,
    pub ruin_stage: u8,
    pub bio_overgrowth: u8,
    pub flags: u8,
}

impl BuildingGrammarIR {
    pub fn to_bytes(self) -> [u8; 20] {
        let s = self.seed.to_le_bytes();
        let sp = self.span_dm.to_le_bytes();
        let w = self.width_dm.to_le_bytes();
        let d = self.depth_dm.to_le_bytes();
        [
            s[0], s[1], s[2], s[3], sp[0], sp[1], w[0], w[1], d[0], d[1], self.system,
            self.floors, self.roof_kind, self.roof_pitch_deg, self.foundation,
            self.wall_rock_token, self.wwr_pct, self.ruin_stage, self.bio_overgrowth, self.flags,
        ]
    }

    pub fn from_bytes(b: [u8; 20]) -> Self {
        Self {
            seed: u32::from_le_bytes([b[0], b[1], b[2], b[3]]),
            span_dm: u16::from_le_bytes([b[4], b[5]]),
            width_dm: u16::from_le_bytes([b[6], b[7]]),
            depth_dm: u16::from_le_bytes([b[8], b[9]]),
            system: b[10],
            floors: b[11],
            roof_kind: b[12],
            roof_pitch_deg: b[13],
            foundation: b[14],
            wall_rock_token: b[15],
            wwr_pct: b[16],
            ruin_stage: b[17],
            bio_overgrowth: b[18],
            flags: b[19],
        }
    }
}

#[derive(Clone, Copy, Debug)]
pub struct MaterialPrices {
    pub earth: f64,
    pub timber: f64,
    pub stone: f64,
    pub lime_brick: f64,
    pub concrete: f64,
    pub steel: f64,
    pub glass: f64,
}

#[derive(Clone, Copy, Debug)]
pub struct ClimateSite {
    pub temp_c: f64,
    pub rain_mm: f64,
    pub snow_load_kpa: f64,
    pub wind_m_s: f64,
    pub table_m: f64,
    pub slope: f64,
    pub pozzolana: f64,
    pub rock_id: u8,
    pub bio: f64,
    pub gravity_m_s2: f64,
}

#[derive(Clone, Copy, Debug)]
pub struct ParcelInput {
    pub id: u64,
    pub width_m: f64,
    pub depth_m: f64,
    pub density_pressure: f64,
    /// Generalized capability vector `[c_cal, c_therm, c_motive, c_struct, c_org]`.
    pub cap: [f64; 5],
    pub ruin_index: f64,
    pub workshop: bool,
    pub prices: MaterialPrices,
    pub site: ClimateSite,
}

#[derive(Clone, Copy, Debug)]
pub struct BridgeGrammarIR {
    pub kind: BridgeKind,
    pub span_m: f64,
    pub pier_count: u8,
    pub clearance_m: f64,
    pub wall_rock_token: u8,
}

/// Engineering material & cross-section properties for each structural system.
#[derive(Clone, Copy, Debug)]
pub struct StructuralMaterialProps {
    pub rho_kg_m3: f64,
    pub sigma_c_mpa: f64,
    pub sigma_b_mpa: f64,
    pub e_gpa: f64,
    pub wall_t_m: f64,
    pub beam_h_m: f64,
    pub beam_b_m: f64,
    pub trib_m: f64,
}

pub fn structural_material_props(sys: StructuralSystem) -> StructuralMaterialProps {
    match sys {
        StructuralSystem::EarthThatch => StructuralMaterialProps {
            rho_kg_m3: 1700.0,
            sigma_c_mpa: 0.45,
            sigma_b_mpa: 1.5,
            e_gpa: 0.65,
            wall_t_m: 0.42,
            beam_h_m: 0.22,
            beam_b_m: 0.14,
            trib_m: 1.4,
        },
        StructuralSystem::TimberFrame => StructuralMaterialProps {
            rho_kg_m3: 620.0,
            sigma_c_mpa: 8.5,
            sigma_b_mpa: 14.0,
            e_gpa: 10.5,
            wall_t_m: 0.22,
            beam_h_m: 0.30,
            beam_b_m: 0.16,
            trib_m: 1.8,
        },
        StructuralSystem::DryStone => StructuralMaterialProps {
            rho_kg_m3: 2450.0,
            sigma_c_mpa: 2.2,
            sigma_b_mpa: 3.0,
            e_gpa: 12.0,
            wall_t_m: 0.55,
            beam_h_m: 0.32,
            beam_b_m: 0.24,
            trib_m: 1.8,
        },
        StructuralSystem::MortaredMasonry => StructuralMaterialProps {
            rho_kg_m3: 2350.0,
            sigma_c_mpa: 4.8,
            sigma_b_mpa: 8.0,
            e_gpa: 18.0,
            wall_t_m: 0.48,
            beam_h_m: 0.38,
            beam_b_m: 0.24,
            trib_m: 2.4,
        },
        StructuralSystem::FiredBrick => StructuralMaterialProps {
            rho_kg_m3: 1850.0,
            sigma_c_mpa: 3.8,
            sigma_b_mpa: 6.5,
            e_gpa: 13.5,
            wall_t_m: 0.38,
            beam_h_m: 0.34,
            beam_b_m: 0.20,
            trib_m: 2.2,
        },
        StructuralSystem::HydraulicConcrete => StructuralMaterialProps {
            rho_kg_m3: 2400.0,
            sigma_c_mpa: 24.0,
            sigma_b_mpa: 28.0,
            e_gpa: 30.0,
            wall_t_m: 0.36,
            beam_h_m: 0.52,
            beam_b_m: 0.30,
            trib_m: 3.0,
        },
        StructuralSystem::SteelGlassFrame => StructuralMaterialProps {
            rho_kg_m3: 1150.0, // effective frame tributary mass density
            sigma_c_mpa: 165.0,
            sigma_b_mpa: 210.0,
            e_gpa: 200.0,
            wall_t_m: 0.32,
            beam_h_m: 0.72,
            beam_b_m: 0.36,
            trib_m: 3.2,
        },
    }
}

/// Real structural mechanics verification result (`R7` C3 solver).
#[derive(Clone, Copy, Debug)]
pub struct StructuralCheck {
    pub sf_compression: f64,
    pub sf_buckling: f64,
    pub sf_bending: f64,
    pub deflection_ratio: f64,
    pub arch_thrust_ratio: f64,
    pub f_max_phys: u8,
    pub l_max_phys: f64,
    pub passes: bool,
}

/// Evaluate compressive stress, Euler buckling, beam bending, `L/300` deflection,
/// and masonry arch thrust for a structural system under local gravity and snow load.
pub fn eval_structural_mechanics(
    sys: StructuralSystem,
    floors: u8,
    span_m: f64,
    gravity_m_s2: f64,
    snow_load_kpa: f64,
) -> StructuralCheck {
    let mp = structural_material_props(sys);
    let g = gravity_m_s2.max(0.5);
    let g_ratio = g / EARTH_GRAVITY;
    let h_story = 3.1_f64;
    let q_live = 2400.0_f64; // Pa live + slab dead load per story at 1 g
    let l = span_m.max(1.5);
    let snow_pa = snow_load_kpa.max(0.0) * 1000.0;
    let tw = mp.wall_t_m;

    let wall_self_per_floor = mp.rho_kg_m3 * tw * h_story * g;
    let load_for_floors = |nf: u8| -> f64 {
        (nf as f64) * (wall_self_per_floor + q_live * (0.5 * l) * g_ratio)
            + snow_pa * (0.5 * l)
    };
    let w_base = load_for_floors(floors.max(1)).max(1.0);
    let sigma_base = w_base / tw;
    let sf_compression = (mp.sigma_c_mpa * 1.0e6) / sigma_base;

    // Euler critical buckling load per unit wall length (story height H = 3.1 m, I = tw^3 / 12)
    let i_wall = (tw * tw * tw) / 12.0;
    let p_cr = (core::f64::consts::PI * core::f64::consts::PI * (mp.e_gpa * 1.0e9) * i_wall)
        / (h_story * h_story);
    let sf_buckling = p_cr / w_base;

    // Floor/roof beam bending & L/300 serviceability deflection
    let w_line = (q_live * g_ratio + snow_pa) * mp.trib_m;
    let s_mod = (mp.beam_b_m * mp.beam_h_m * mp.beam_h_m) / 6.0;
    let i_beam = (mp.beam_b_m * mp.beam_h_m * mp.beam_h_m * mp.beam_h_m) / 12.0;
    let sigma_bend = (w_line * l * l) / (8.0 * s_mod).max(1e-9);
    let sf_bending = (mp.sigma_b_mpa * 1.0e6) / sigma_bend.max(1.0);
    let delta = (5.0 * w_line * l * l * l * l) / (384.0 * (mp.e_gpa * 1.0e9) * i_beam).max(1e-9);
    let deflection_ratio = delta / l;

    // Masonry/dome arch thrust ratio (rise = 0.28 * span)
    let rise = 0.28 * l;
    let h_thrust = (w_line * l * l) / (8.0 * rise);
    let v_react = 0.5 * w_line * l;
    let arch_thrust_ratio = h_thrust / v_react.max(1.0);

    // Derive physics-bounded floor & span ceilings (generous search cap so gravity scaling isn't clipped)
    let sys_cap = match sys {
        StructuralSystem::EarthThatch => 24u8,
        StructuralSystem::TimberFrame => 48u8,
        StructuralSystem::DryStone => 32u8,
        StructuralSystem::MortaredMasonry => 80u8,
        StructuralSystem::FiredBrick => 80u8,
        StructuralSystem::HydraulicConcrete => 220u8,
        StructuralSystem::SteelGlassFrame => 250u8,
    };
    let mut f_max_phys = 1u8;
    for nf in 1..=sys_cap {
        let w = load_for_floors(nf).max(1.0);
        let sfc = (mp.sigma_c_mpa * 1.0e6) / (w / tw);
        let sfb = p_cr / w;
        if sfc >= 2.0 && sfb >= 2.0 {
            f_max_phys = nf;
        } else {
            break;
        }
    }

    let mut l_max_phys = 2.5_f64;
    let mut test_l = 2.5_f64;
    while test_l <= 40.0 {
        let sb = (w_line * test_l * test_l) / (8.0 * s_mod).max(1e-9);
        let sfbend = (mp.sigma_b_mpa * 1.0e6) / sb.max(1.0);
        let dl = (5.0 * w_line * test_l * test_l * test_l * test_l)
            / (384.0 * (mp.e_gpa * 1.0e9) * i_beam).max(1e-9);
        if sfbend >= 2.0 && (dl / test_l) <= (1.0 / 300.0) {
            l_max_phys = test_l;
            test_l += 0.5;
        } else {
            break;
        }
    }

    let passes = sf_compression >= 2.0 && sf_buckling >= 2.0 && sf_bending >= 2.0 && deflection_ratio <= (1.0 / 300.0);
    StructuralCheck {
        sf_compression,
        sf_buckling,
        sf_bending,
        deflection_ratio,
        arch_thrust_ratio,
        f_max_phys,
        l_max_phys,
        passes,
    }
}

/// Explicit split/CGA architecture grammar shape kinds (`R7` C3 AST).
#[derive(Clone, Copy, Debug, PartialEq, Eq)]
#[repr(u8)]
pub enum ShapeKind {
    FoundationSkirt = 0,
    FloorVolume = 1,
    WallPanel = 2,
    WindowOpening = 3,
    DoorOpening = 4,
    Cornice = 5,
    GableRoof = 6,
    HipRoof = 7,
    FlatRoof = 8,
    DomeVault = 9,
    SawtoothBay = 10,
    Chimney = 11,
    Balcony = 12,
    RuinWallSegment = 13,
}

#[derive(Clone, Copy, Debug)]
pub struct GrammarShape {
    pub kind: ShapeKind,
    /// Local/world center `[x, y, z]` (`y` is elevation up).
    pub pos: [f64; 3],
    /// Dimensions `[width, height, depth]`.
    pub size: [f64; 3],
    pub rot_y: f64,
    pub pitch_deg: f64,
    pub material_token: u8,
}

#[derive(Clone, Debug)]
pub struct GrammarAST {
    pub shapes: Vec<GrammarShape>,
    pub floor_count: u8,
    pub window_count: usize,
    pub door_count: usize,
    pub actual_wwr: f64,
    pub structural: StructuralCheck,
    pub ast_blake3: String,
}

fn sys_from_u8(v: u8) -> StructuralSystem {
    match v {
        1 => StructuralSystem::TimberFrame,
        2 => StructuralSystem::DryStone,
        3 => StructuralSystem::MortaredMasonry,
        4 => StructuralSystem::FiredBrick,
        5 => StructuralSystem::HydraulicConcrete,
        6 => StructuralSystem::SteelGlassFrame,
        _ => StructuralSystem::EarthThatch,
    }
}

/// Expand a `20 B` `BuildingGrammarIR` into a deterministic split/CGA `GrammarAST`
/// with real structural mechanics checks, facade bay splits, openings, roof, chimney/balcony,
/// or hollow 4-wall `RoofCollapsed` ruins.
pub fn expand_building_grammar(
    ir: &BuildingGrammarIR,
    center_xz: [f64; 2],
    heading_rad: f64,
    ground_corners_z: [f64; 4],
    site: &ClimateSite,
) -> GrammarAST {
    let w = (ir.width_dm as f64 * 0.1).max(2.0);
    let d = (ir.depth_dm as f64 * 0.1).max(2.0);
    let h_story = 3.1_f64;
    let total_h = (ir.floors.max(1) as f64) * h_story;
    let min_gz = ground_corners_z.iter().copied().fold(f64::INFINITY, f64::min);
    let max_gz = ground_corners_z.iter().copied().fold(f64::NEG_INFINITY, f64::max);
    let cx = center_xz[0];
    let cz = center_xz[1];
    let cos_h = libm::cos(heading_rad);
    let sin_h = libm::sin(heading_rad);
    let to_world = |lx: f64, ly: f64, lz: f64| -> [f64; 3] {
        [cx + lx * cos_h - lz * sin_h, ly, cz + lx * sin_h + lz * cos_h]
    };

    let sys = sys_from_u8(ir.system);
    let structural = eval_structural_mechanics(
        sys,
        ir.floors,
        ir.span_dm as f64 * 0.1,
        site.gravity_m_s2,
        site.snow_load_kpa,
    );

    let mut shapes = Vec::new();
    let skirt_h = (max_gz - (min_gz - 0.5)).max(0.5);
    shapes.push(GrammarShape {
        kind: ShapeKind::FoundationSkirt,
        pos: to_world(0.0, min_gz - 0.5 + 0.5 * skirt_h, 0.0),
        size: [w, skirt_h, d],
        rot_y: heading_rad,
        pitch_deg: 0.0,
        material_token: site.rock_id.min(5),
    });

    let mut window_count = 0usize;
    let mut door_count = 0usize;
    let mut win_area_sum = 0.0_f64;
    let mut wall_area_sum = 0.0_f64;

    if ir.ruin_stage == RuinStage::RoofCollapsed as u8 {
        // Hollow 4-wall ruin with deterministic broken wall heights (NO roof, NO interior slabs!)
        let wt = 0.45_f64;
        let base_rh = (total_h * 0.65).max(3.5);
        let hf = |salt: u32| -> f64 {
            let mut hasher = blake3::Hasher::new();
            hasher.update(&ir.seed.to_le_bytes());
            hasher.update(&salt.to_le_bytes());
            let b = hasher.finalize();
            0.70 + 0.45 * (b.as_bytes()[0] as f64 / 255.0)
        };
        let walls = [
            ([0.0, -0.5 * d + 0.5 * wt], [w, wt], 1),
            ([0.0, 0.5 * d - 0.5 * wt], [w, wt], 2),
            ([-0.5 * w + 0.5 * wt, 0.0], [wt, (d - 2.0 * wt).max(0.5)], 3),
            ([0.5 * w - 0.5 * wt, 0.0], [wt, (d - 2.0 * wt).max(0.5)], 4),
        ];
        for (off, sz, salt) in walls {
            let wh = (base_rh * hf(salt)).max(2.6);
            shapes.push(GrammarShape {
                kind: ShapeKind::RuinWallSegment,
                pos: to_world(off[0], max_gz + 0.5 * wh, off[1]),
                size: [sz[0], wh, sz[1]],
                rot_y: heading_rad,
                pitch_deg: 0.0,
                material_token: ir.wall_rock_token,
            });
        }
    } else {
        let floors = ir.floors.max(1);
        let bay_target = (ir.span_dm as f64 * 0.1).clamp(2.6, 5.2);
        let bays_x = libm::floor((w / bay_target).max(1.0) + 0.5).clamp(1.0, 8.0) as usize;
        let bays_z = libm::floor((d / bay_target).max(1.0) + 0.5).clamp(1.0, 8.0) as usize;
        let bay_w = w / (bays_x as f64);
        let bay_d = d / (bays_z as f64);
        let target_wwr = (ir.wwr_pct as f64 / 100.0).clamp(0.06, 0.72);
        // Size window rect to match target_wwr accurately
        let win_frac = libm::sqrt(target_wwr).clamp(0.22, 0.85);

        for f in 0..floors {
            let y0 = max_gz + (f as f64) * h_story;
            let yc = y0 + 0.5 * h_story;
            shapes.push(GrammarShape {
                kind: ShapeKind::FloorVolume,
                pos: to_world(0.0, yc, 0.0),
                size: [w, h_story, d],
                rot_y: heading_rad,
                pitch_deg: 0.0,
                material_token: ir.wall_rock_token,
            });
            wall_area_sum += 2.0 * (w + d) * h_story;

            // Front & back facade splits (z = +/- d/2)
            for side in [-1.0_f64, 1.0_f64] {
                for bx in 0..bays_x {
                    let lx = -0.5 * w + (bx as f64 + 0.5) * bay_w;
                    let lz = side * (0.5 * d + 0.04);
                    if f == 0 && side > 0.0 && bx == bays_x / 2 {
                        shapes.push(GrammarShape {
                            kind: ShapeKind::DoorOpening,
                            pos: to_world(lx, y0 + 1.1, lz),
                            size: [(bay_w * 0.42).clamp(0.95, 2.0), 2.2, 0.12],
                            rot_y: heading_rad,
                            pitch_deg: 0.0,
                            material_token: TOKEN_TIMBER,
                        });
                        door_count += 1;
                    } else {
                        let ww = bay_w * win_frac;
                        let wh = h_story * win_frac;
                        shapes.push(GrammarShape {
                            kind: ShapeKind::WindowOpening,
                            pos: to_world(lx, yc, lz),
                            size: [ww, wh, 0.10],
                            rot_y: heading_rad,
                            pitch_deg: 0.0,
                            material_token: TOKEN_STEEL_GLASS,
                        });
                        window_count += 1;
                        win_area_sum += ww * wh;
                    }
                }
            }
            // Left & right side facade splits (x = +/- w/2)
            for side in [-1.0_f64, 1.0_f64] {
                for bz in 0..bays_z {
                    let lx = side * (0.5 * w + 0.04);
                    let lz = -0.5 * d + (bz as f64 + 0.5) * bay_d;
                    let ww = bay_d * win_frac;
                    let wh = h_story * win_frac;
                    shapes.push(GrammarShape {
                        kind: ShapeKind::WindowOpening,
                        pos: to_world(lx, yc, lz),
                        size: [0.10, wh, ww],
                        rot_y: heading_rad,
                        pitch_deg: 0.0,
                        material_token: TOKEN_STEEL_GLASS,
                    });
                    window_count += 1;
                    win_area_sum += ww * wh;
                }
            }
            if (ir.flags & FLAG_BALCONY) != 0 && f == 1 {
                shapes.push(GrammarShape {
                    kind: ShapeKind::Balcony,
                    pos: to_world(0.0, y0 + 0.18, 0.5 * d + 0.55),
                    size: [(w * 0.48).max(2.0), 0.36, 1.1],
                    rot_y: heading_rad,
                    pitch_deg: 0.0,
                    material_token: ir.wall_rock_token,
                });
            }
        }

        // Cornice + typed roof
        let y_top = max_gz + total_h;
        shapes.push(GrammarShape {
            kind: ShapeKind::Cornice,
            pos: to_world(0.0, y_top + 0.15, 0.0),
            size: [w + 0.35, 0.30, d + 0.35],
            rot_y: heading_rad,
            pitch_deg: 0.0,
            material_token: ir.wall_rock_token,
        });
        let pitch_rad = (ir.roof_pitch_deg as f64).clamp(2.0, 58.0) * core::f64::consts::PI / 180.0;
        let roof_h = (0.5 * w.min(d) * libm::tan(pitch_rad)).clamp(0.4, 8.5);
        let roof_mat = if ir.system == StructuralSystem::SteelGlassFrame as u8 {
            TOKEN_STEEL_GLASS
        } else if ir.system == StructuralSystem::HydraulicConcrete as u8 {
            TOKEN_POZZOLANA_CONCRETE
        } else {
            TOKEN_FIRED_BRICK
        };
        match ir.roof_kind {
            x if x == RoofKind::Flat as u8 => {
                shapes.push(GrammarShape {
                    kind: ShapeKind::FlatRoof,
                    pos: to_world(0.0, y_top + 0.42, 0.0),
                    size: [w + 0.1, 0.32, d + 0.1],
                    rot_y: heading_rad,
                    pitch_deg: ir.roof_pitch_deg as f64,
                    material_token: roof_mat,
                });
            }
            x if x == RoofKind::Hip as u8 => {
                shapes.push(GrammarShape {
                    kind: ShapeKind::HipRoof,
                    pos: to_world(0.0, y_top + 0.25 + 0.5 * roof_h, 0.0),
                    size: [w + 0.4, roof_h, d + 0.4],
                    rot_y: heading_rad,
                    pitch_deg: ir.roof_pitch_deg as f64,
                    material_token: roof_mat,
                });
            }
            x if x == RoofKind::DomeVault as u8 => {
                let dh = (0.42 * w.min(d)).clamp(1.6, 8.0);
                shapes.push(GrammarShape {
                    kind: ShapeKind::DomeVault,
                    pos: to_world(0.0, y_top + 0.25, 0.0),
                    size: [w * 0.92, dh, d * 0.92],
                    rot_y: heading_rad,
                    pitch_deg: ir.roof_pitch_deg as f64,
                    material_token: roof_mat,
                });
            }
            x if x == RoofKind::Sawtooth as u8 => {
                let nb = libm::floor((w / 5.5).max(2.0)).clamp(2.0, 5.0) as usize;
                let bw = w / (nb as f64);
                let sh = (bw * 0.48).clamp(1.2, 3.8);
                for k in 0..nb {
                    let lx = -0.5 * w + (k as f64 + 0.5) * bw;
                    shapes.push(GrammarShape {
                        kind: ShapeKind::SawtoothBay,
                        pos: to_world(lx, y_top + 0.25, 0.0),
                        size: [bw, sh, d + 0.2],
                        rot_y: heading_rad,
                        pitch_deg: ir.roof_pitch_deg as f64,
                        material_token: roof_mat,
                    });
                }
            }
            _ => {
                shapes.push(GrammarShape {
                    kind: ShapeKind::GableRoof,
                    pos: to_world(0.0, y_top + 0.25, 0.0),
                    size: [w + 0.4, roof_h, d + 0.4],
                    rot_y: heading_rad,
                    pitch_deg: ir.roof_pitch_deg as f64,
                    material_token: roof_mat,
                });
            }
        }
        if (ir.flags & FLAG_CHIMNEY) != 0 {
            shapes.push(GrammarShape {
                kind: ShapeKind::Chimney,
                pos: to_world(0.32 * w, y_top + 0.65 * roof_h + 0.9, -0.28 * d),
                size: [0.85, 2.2, 0.85],
                rot_y: heading_rad,
                pitch_deg: 0.0,
                material_token: TOKEN_FIRED_BRICK,
            });
        }
    }

    let actual_wwr = if wall_area_sum > 1e-6 {
        win_area_sum / wall_area_sum
    } else {
        0.0
    };
    let mut h = blake3::Hasher::new();
    for sh in &shapes {
        h.update(&[sh.kind as u8, sh.material_token]);
        for v in sh.pos {
            h.update(&(libm::round(v * 100.0) as i64).to_le_bytes());
        }
        for v in sh.size {
            h.update(&(libm::round(v * 100.0) as i64).to_le_bytes());
        }
    }
    GrammarAST {
        shapes,
        floor_count: ir.floors,
        window_count,
        door_count,
        actual_wwr,
        structural,
        ast_blake3: blake3_hex(h.finalize().as_bytes()),
    }
}

pub fn max_floors_for_gravity(base_earth: u8, gravity_m_s2: f64) -> u8 {
    let ratio = EARTH_GRAVITY / gravity_m_s2.max(0.5);
    let scaled = libm::floor((base_earth as f64) * libm::pow(ratio, 0.7));
    (scaled as i32).clamp(1, 96) as u8
}

pub fn max_span_for_gravity(base_m: f64, gravity_m_s2: f64) -> f64 {
    let ratio = EARTH_GRAVITY / gravity_m_s2.max(0.5);
    base_m * libm::pow(ratio, 0.5)
}

fn system_durability(sys: StructuralSystem) -> f64 {
    match sys {
        StructuralSystem::EarthThatch => 0.20,
        StructuralSystem::TimberFrame => 0.42,
        StructuralSystem::DryStone => 0.72,
        StructuralSystem::FiredBrick => 0.78,
        StructuralSystem::MortaredMasonry => 0.88,
        StructuralSystem::HydraulicConcrete => 0.96,
        StructuralSystem::SteelGlassFrame => 0.82,
    }
}

pub fn effective_ruin(ruin_index: f64, sys: StructuralSystem) -> f64 {
    (ruin_index.clamp(0.0, 1.0) * (1.25 - 0.55 * system_durability(sys))).clamp(0.0, 1.0)
}

fn classify_ruin(eff: f64) -> RuinStage {
    if eff < 0.15 {
        RuinStage::Intact
    } else if eff < 0.40 {
        RuinStage::Weathered
    } else if eff < 0.70 {
        RuinStage::RoofCollapsed
    } else {
        RuinStage::OvergrownFoundation
    }
}

/// Compile a single building deterministically from generalized capability, prices, and climate.
pub fn compile_building(p: &ParcelInput) -> BuildingGrammarIR {
    let t_furn = furnace_temp_c(p.cap[1]);
    let c_motive = p.cap[2];
    let c_struct = p.cap[3];
    let dp = p.density_pressure.clamp(0.0, 1.0);
    let rain = p.site.rain_mm.max(0.0);
    let snow = p.site.snow_load_kpa.max(0.0);
    let wet_site = p.site.table_m < 1.2;

    // Candidate systems: (sys, unlocked, base_floors, base_span_m, base_mat_cost, rain_mult)
    let candidates = [
        (
            StructuralSystem::EarthThatch,
            true,
            2u8,
            4.0,
            p.prices.earth,
            1.0 + 1.8 * ((rain - 700.0).max(0.0) / 1000.0) + if wet_site { 0.8 } else { 0.0 },
        ),
        (
            StructuralSystem::TimberFrame,
            true,
            4u8,
            7.5,
            p.prices.timber,
            1.0 + 0.18 * (rain / 2000.0),
        ),
        (
            StructuralSystem::DryStone,
            true,
            2u8,
            4.5,
            p.prices.stone * 1.15,
            0.92,
        ),
        (
            StructuralSystem::MortaredMasonry,
            t_furn >= 850.0 && c_struct >= 0.30,
            6u8,
            11.0,
            0.65 * p.prices.stone + 0.35 * p.prices.lime_brick,
            0.88,
        ),
        (
            StructuralSystem::FiredBrick,
            t_furn >= 850.0 && c_struct >= 0.28,
            6u8,
            9.0,
            p.prices.lime_brick * 0.92,
            0.86,
        ),
        (
            StructuralSystem::HydraulicConcrete,
            ((p.site.pozzolana > 0.45 && t_furn >= 850.0) || t_furn >= 1450.0) && c_struct >= 0.45,
            if t_furn >= 1450.0 { 24u8 } else { 10u8 },
            18.0,
            p.prices.concrete * if p.site.pozzolana > 0.45 { 0.72 } else { 1.0 },
            if wet_site { 0.72 } else { 0.84 },
        ),
        (
            StructuralSystem::SteelGlassFrame,
            t_furn >= 1450.0 && c_struct >= 0.72 && c_motive >= 0.65,
            48u8,
            32.0,
            0.65 * p.prices.steel + 0.35 * p.prices.glass,
            0.82,
        ),
    ];

    let mut best_sys = StructuralSystem::EarthThatch;
    let mut best_floors = 1u8;
    let mut best_span = 4.0;
    let mut best_score = f64::INFINITY;

    for (sys, unlocked, base_f, base_span, mat_cost, rain_mult) in candidates {
        if !unlocked {
            continue;
        }
        let f_grav = max_floors_for_gravity(base_f, p.site.gravity_m_s2);
        let l_grav = max_span_for_gravity(base_span, p.site.gravity_m_s2);
        let mech = eval_structural_mechanics(sys, f_grav, l_grav, p.site.gravity_m_s2, p.site.snow_load_kpa);
        let f_max = f_grav.min(mech.f_max_phys.max(1));
        let desired_f = libm::ceil(1.0 + dp * 22.0) as u8;
        let floors = desired_f.clamp(1, f_max);
        let height_reward = 1.0 + 1.85 * dp * libm::log1p(floors as f64);
        let score = (mat_cost.max(0.05) * rain_mult) / height_reward;
        if score < best_score {
            best_score = score;
            best_sys = sys;
            best_floors = floors;
            best_span = l_grav.min(mech.l_max_phys.max(2.5));
        }
    }

    // Foundation selection
    let foundation = if p.site.slope > 0.14 {
        FoundationKind::SteppedRetaining
    } else if wet_site {
        FoundationKind::Pilings
    } else {
        FoundationKind::ShallowSpread
    };

    // Roof pitch & typology
    let mut pitch = 4.0
        + 18.0 * (rain / 1600.0).clamp(0.0, 1.0)
        + 28.0 * (snow / 2.5).clamp(0.0, 1.0);
    let roof_kind = if p.workshop && c_motive >= 0.55 && snow < 1.2 {
        pitch = pitch.clamp(12.0, 26.0);
        RoofKind::Sawtooth
    } else if best_sys == StructuralSystem::HydraulicConcrete && snow < 0.8 {
        pitch = pitch.clamp(6.0, 18.0);
        RoofKind::DomeVault
    } else if rain < 220.0 && snow < 0.15 {
        pitch = pitch.clamp(2.0, 7.0);
        RoofKind::Flat
    } else if best_floors >= 3 && p.site.wind_m_s > 7.5 {
        RoofKind::Hip
    } else {
        RoofKind::Gable
    };
    let roof_pitch_deg = libm::floor(pitch.clamp(2.0, 58.0) + 0.5) as u8;

    // Window-to-wall ratio gated by glass capability & climate extremes
    let raw_wwr = if best_sys == StructuralSystem::SteelGlassFrame {
        0.58
    } else if t_furn >= 1100.0 {
        (0.36 / (0.6 + 0.4 * p.prices.glass.max(0.2))).clamp(0.18, 0.42)
    } else {
        0.12
    };
    let climate_mod = if p.site.temp_c < 2.0 || p.site.temp_c > 32.0 {
        0.78
    } else {
        1.0
    };
    let wwr_pct = libm::floor((raw_wwr * climate_mod).clamp(0.06, 0.72) * 100.0 + 0.5) as u8;

    // PBR wall rock token (Q-R7-02): DryStone / MortaredMasonry inherit WorldBuilder V6-20 rock(0..5)!
    let wall_rock_token = match best_sys {
        StructuralSystem::DryStone | StructuralSystem::MortaredMasonry => p.site.rock_id.min(5),
        StructuralSystem::EarthThatch => TOKEN_ADOBE_CLAY,
        StructuralSystem::FiredBrick => TOKEN_FIRED_BRICK,
        StructuralSystem::TimberFrame => TOKEN_TIMBER,
        StructuralSystem::HydraulicConcrete => TOKEN_POZZOLANA_CONCRETE,
        StructuralSystem::SteelGlassFrame => TOKEN_STEEL_GLASS,
    };

    // Material-weighted ruin decay
    let eff_r = effective_ruin(p.ruin_index, best_sys);
    let ruin_stage = classify_ruin(eff_r);
    let bio_overgrowth = libm::floor((eff_r * p.site.bio.clamp(0.0, 1.0)).clamp(0.0, 1.0) * 255.0 + 0.5) as u8;

    let mut flags = 0u8;
    if ruin_stage == RuinStage::RoofCollapsed {
        flags |= FLAG_FLYABLE_OPENING;
    }
    if p.site.temp_c < 14.0 && best_sys != StructuralSystem::SteelGlassFrame {
        flags |= FLAG_CHIMNEY;
    }
    if best_floors >= 2 && p.site.temp_c > 12.0 && p.site.rain_mm < 1500.0 {
        flags |= FLAG_BALCONY;
    }
    if p.workshop {
        flags |= FLAG_WORKSHOP;
    }

    let seed_bytes = blake3::hash(&p.id.to_le_bytes());
    let sb = seed_bytes.as_bytes();
    let seed = u32::from_le_bytes([sb[0], sb[1], sb[2], sb[3]]);

    BuildingGrammarIR {
        seed,
        span_dm: libm::floor((best_span * 10.0).clamp(10.0, 65535.0) + 0.5) as u16,
        width_dm: libm::floor((p.width_m * 10.0).clamp(20.0, 65535.0) + 0.5) as u16,
        depth_dm: libm::floor((p.depth_m * 10.0).clamp(20.0, 65535.0) + 0.5) as u16,
        system: best_sys as u8,
        floors: best_floors,
        roof_kind: roof_kind as u8,
        roof_pitch_deg,
        foundation: foundation as u8,
        wall_rock_token,
        wwr_pct,
        ruin_stage: ruin_stage as u8,
        bio_overgrowth,
        flags,
    }
}

/// Compile civil bridge typology from river discharge `q_m3s`, capability `cap`, and prices.
pub fn compile_bridge(q_m3s: f64, cap: [f64; 5], rock_id: u8) -> BridgeGrammarIR {
    let span_m = wetted_width(q_m3s).max(2.0);
    let t_furn = furnace_temp_c(cap[1]);
    let c_struct = cap[3];

    let (kind, max_clear_span, clearance_m, wall_rock_token) = if span_m <= 8.0 {
        (BridgeKind::SteppingStonesOrLog, 8.0, 1.8, TOKEN_TIMBER)
    } else if span_m <= 24.0 || t_furn < 850.0 {
        (BridgeKind::TimberBeamOrTrestle, 14.0, 3.8, TOKEN_TIMBER)
    } else if span_m <= 65.0 && c_struct >= 0.30 {
        (BridgeKind::MasonryArch, 22.0, 7.5, rock_id.min(5))
    } else if span_m <= 160.0 && t_furn >= 1450.0 && c_struct >= 0.65 {
        (BridgeKind::Truss, 60.0, 14.0, TOKEN_STEEL_GLASS)
    } else if t_furn >= 1450.0 && c_struct >= 0.78 {
        (BridgeKind::SuspensionOrCableStayed, 450.0, 28.0, TOKEN_STEEL_GLASS)
    } else {
        (BridgeKind::MasonryArch, 22.0, 7.5, rock_id.min(5))
    };

    let spans = libm::ceil(span_m / max_clear_span).max(1.0);
    let pier_count = (spans - 1.0).clamp(0.0, 255.0) as u8;
    BridgeGrammarIR {
        kind,
        span_m,
        pier_count,
        clearance_m,
        wall_rock_token,
    }
}

/// Compile a settlement batch canonically sorted by parcel ID (`LW-003`).
pub fn compile_settlement_batch(parcels: &[ParcelInput]) -> (BTreeMap<u64, BuildingGrammarIR>, String) {
    let mut map = BTreeMap::new();
    for p in parcels {
        map.insert(p.id, compile_building(p));
    }
    let mut hasher = blake3::Hasher::new();
    for (id, ir) in &map {
        hasher.update(&id.to_le_bytes());
        hasher.update(&ir.to_bytes());
    }
    (map, blake3_hex(hasher.finalize().as_bytes()))
}

#[cfg(not(target_arch = "wasm32"))]
fn base_prices() -> MaterialPrices {
    MaterialPrices {
        earth: 0.45,
        timber: 0.90,
        stone: 1.05,
        lime_brick: 1.00,
        concrete: 1.25,
        steel: 2.20,
        glass: 1.80,
    }
}

#[cfg(not(target_arch = "wasm32"))]
fn base_site() -> ClimateSite {
    ClimateSite {
        temp_c: 14.0,
        rain_mm: 800.0,
        snow_load_kpa: 0.2,
        wind_m_s: 4.5,
        table_m: 4.0,
        slope: 0.04,
        pozzolana: 0.0,
        rock_id: 3,
        bio: 0.65,
        gravity_m_s2: EARTH_GRAVITY,
    }
}

#[derive(Debug)]
pub struct R7Report {
    pub boreal_ir: BuildingGrammarIR,
    pub brick_flood_ir: BuildingGrammarIR,
    pub arid_ir: BuildingGrammarIR,
    pub pozzolana_ir: BuildingGrammarIR,
    pub modern_ir: BuildingGrammarIR,
    pub gravity_floors_04_10_20: [u8; 3],
    pub bridge_kinds: [BridgeKind; 5],
    pub ruin_concrete_vs_earth: (f64, f64),
    pub ir_bytes: usize,
    pub megacity_50k_mib: f64,
    pub atlas_live_pitch_deg: u8,
    pub tilted_live_pitch_deg: u8,
    pub batch_blake3: String,
}

#[cfg(not(target_arch = "wasm32"))]
pub fn run_r7_diagnostics() -> R7Report {
    let bp = base_prices();
    let bs = base_site();

    let boreal = compile_building(&ParcelInput {
        id: 1,
        width_m: 10.0,
        depth_m: 12.0,
        density_pressure: 0.15,
        cap: [0.4, 0.25, 0.2, 0.2, 0.3],
        ruin_index: 0.0,
        workshop: false,
        prices: MaterialPrices { timber: 0.35, stone: 1.8, earth: 1.2, ..bp },
        site: ClimateSite { temp_c: 2.0, rain_mm: 950.0, snow_load_kpa: 2.4, ..bs },
    });
    let brick_flood = compile_building(&ParcelInput {
        id: 2,
        width_m: 9.0,
        depth_m: 14.0,
        density_pressure: 0.35,
        cap: [0.55, 0.60, 0.45, 0.45, 0.50],
        ruin_index: 0.0,
        workshop: false,
        prices: MaterialPrices { lime_brick: 0.42, timber: 1.35, stone: 1.9, ..bp },
        site: ClimateSite { temp_c: 15.0, rain_mm: 1100.0, table_m: 0.7, ..bs },
    });
    let arid = compile_building(&ParcelInput {
        id: 3,
        width_m: 8.0,
        depth_m: 9.0,
        density_pressure: 0.10,
        cap: [0.35, 0.15, 0.15, 0.15, 0.25],
        ruin_index: 0.0,
        workshop: false,
        prices: MaterialPrices { earth: 0.22, timber: 2.6, stone: 1.3, ..bp },
        site: ClimateSite { temp_c: 28.0, rain_mm: 75.0, snow_load_kpa: 0.0, ..bs },
    });
    let pozzolana = compile_building(&ParcelInput {
        id: 4,
        width_m: 14.0,
        depth_m: 14.0,
        density_pressure: 0.45,
        cap: [0.55, 0.60, 0.40, 0.65, 0.55], // ~950°C, NO coal/steel!
        ruin_index: 0.0,
        workshop: false,
        prices: MaterialPrices { concrete: 0.72, timber: 2.2, lime_brick: 1.2, stone: 1.1, ..bp },
        site: ClimateSite { temp_c: 18.0, rain_mm: 700.0, pozzolana: 0.85, ..bs },
    });
    let modern = compile_building(&ParcelInput {
        id: 5,
        width_m: 28.0,
        depth_m: 28.0,
        density_pressure: 0.95,
        cap: [0.85, 0.88, 0.82, 0.86, 0.90], // >1500°C
        ruin_index: 0.0,
        workshop: false,
        prices: MaterialPrices { steel: 0.85, glass: 0.75, concrete: 1.05, ..bp },
        site: bs,
    });

    let g_floors = [
        max_floors_for_gravity(48, EARTH_GRAVITY * 0.4),
        max_floors_for_gravity(48, EARTH_GRAVITY * 1.0),
        max_floors_for_gravity(48, EARTH_GRAVITY * 2.0),
    ];

    let b_cap_high = [0.85, 0.88, 0.82, 0.86, 0.90];
    let bridges = [
        compile_bridge(1.0, [0.3, 0.2, 0.2, 0.2, 0.2], 3).kind,
        compile_bridge(12.0, [0.4, 0.3, 0.2, 0.2, 0.3], 3).kind,
        compile_bridge(55.0, [0.55, 0.58, 0.4, 0.45, 0.5], 3).kind,
        compile_bridge(350.0, b_cap_high, 3).kind,
        compile_bridge(1400.0, b_cap_high, 3).kind,
    ];

    let ruin_conc = effective_ruin(0.65, StructuralSystem::HydraulicConcrete);
    let ruin_earth = effective_ruin(0.65, StructuralSystem::EarthThatch);

    // Live WorldBuilder V7 (`1154a9f`) comparison: atlas vs. 75° tilted-river
    let aw = load_bin_window("atlas_river_local.bin");
    let tw = load_bin_window("tilted_river_local.bin");
    let a_center = &aw.samples[(aw.h / 2) * aw.w + (aw.w / 2)];
    let t_center = &tw.samples[(tw.h / 2) * tw.w + (tw.w / 2)];
    let atlas_live = compile_building(&ParcelInput {
        id: 500,
        width_m: 11.0,
        depth_m: 11.0,
        density_pressure: 0.25,
        cap: [0.45, 0.30, 0.30, 0.32, 0.40], // R3 baseline Atlas ~556°C
        ruin_index: 0.0,
        workshop: false,
        prices: bp,
        site: ClimateSite {
            temp_c: aw.temp_c,
            rain_mm: aw.rain_mm,
            snow_load_kpa: if aw.temp_c < 6.0 { 1.8 } else { 0.0 },
            wind_m_s: 5.0,
            table_m: (a_center.v[5] as f64).max(0.5),
            slope: 0.05,
            pozzolana: aw.ash,
            rock_id: a_center.rock,
            bio: a_center.v[9] as f64,
            gravity_m_s2: EARTH_GRAVITY,
        },
    });
    let tilted_live = compile_building(&ParcelInput {
        id: 501,
        width_m: 11.0,
        depth_m: 11.0,
        density_pressure: 0.25,
        cap: [0.45, 0.30, 0.30, 0.32, 0.40],
        ruin_index: 0.0,
        workshop: false,
        prices: bp,
        site: ClimateSite {
            temp_c: tw.temp_c,
            rain_mm: tw.rain_mm,
            snow_load_kpa: if tw.temp_c < 6.0 { 2.0 } else { 0.0 },
            wind_m_s: 6.5,
            table_m: (t_center.v[5] as f64).max(0.5),
            slope: 0.05,
            pozzolana: tw.ash,
            rock_id: t_center.rock,
            bio: t_center.v[9] as f64,
            gravity_m_s2: EARTH_GRAVITY,
        },
    });

    let batch = vec![
        ParcelInput {
            id: 10,
            width_m: 10.0,
            depth_m: 10.0,
            density_pressure: 0.2,
            cap: [0.5, 0.58, 0.4, 0.4, 0.4],
            ruin_index: 0.0,
            workshop: false,
            prices: MaterialPrices { stone: 0.35, ..bp },
            site: ClimateSite { rock_id: 2, ..bs },
        },
        ParcelInput {
            id: 20,
            width_m: 12.0,
            depth_m: 10.0,
            density_pressure: 0.3,
            cap: [0.5, 0.58, 0.4, 0.4, 0.4],
            ruin_index: 0.60,
            workshop: false,
            prices: MaterialPrices { stone: 0.35, ..bp },
            site: ClimateSite { rock_id: 5, ..bs },
        },
    ];
    let (_, hash) = compile_settlement_batch(&batch);
    let ir_bytes = core::mem::size_of::<BuildingGrammarIR>();
    let megacity_50k_mib = (50_000usize * ir_bytes) as f64 / (1024.0 * 1024.0);

    R7Report {
        boreal_ir: boreal,
        brick_flood_ir: brick_flood,
        arid_ir: arid,
        pozzolana_ir: pozzolana,
        modern_ir: modern,
        gravity_floors_04_10_20: g_floors,
        bridge_kinds: bridges,
        ruin_concrete_vs_earth: (ruin_conc, ruin_earth),
        ir_bytes,
        megacity_50k_mib,
        atlas_live_pitch_deg: atlas_live.roof_pitch_deg,
        tilted_live_pitch_deg: tilted_live.roof_pitch_deg,
        batch_blake3: hash,
    }
}

#[cfg(all(test, not(target_arch = "wasm32")))]
mod tests {
    use super::*;

    #[test]
    fn gate_r7_a_vernacular_and_capability_divergence() {
        let rep = run_r7_diagnostics();
        assert_eq!(rep.boreal_ir.system, StructuralSystem::TimberFrame as u8);
        assert!(rep.boreal_ir.roof_pitch_deg > 35);
        assert_eq!(rep.brick_flood_ir.system, StructuralSystem::FiredBrick as u8);
        assert_eq!(rep.brick_flood_ir.foundation, FoundationKind::Pilings as u8);
        assert_eq!(rep.arid_ir.system, StructuralSystem::EarthThatch as u8);
        assert!(rep.arid_ir.roof_pitch_deg < 10);
        assert_eq!(rep.pozzolana_ir.system, StructuralSystem::HydraulicConcrete as u8);
        assert_eq!(rep.pozzolana_ir.roof_kind, RoofKind::DomeVault as u8);
        assert_eq!(rep.modern_ir.system, StructuralSystem::SteelGlassFrame as u8);
        assert!(rep.modern_ir.floors >= 12);
        assert!(rep.modern_ir.wwr_pct >= 45);
        assert!(
            rep.gravity_floors_04_10_20[0] > rep.gravity_floors_04_10_20[1]
                && rep.gravity_floors_04_10_20[1] > rep.gravity_floors_04_10_20[2]
        );
    }

    #[test]
    fn gate_r7_b_climate_and_foundation_adaptation() {
        let bp = base_prices();
        let bs = base_site();
        let steep = compile_building(&ParcelInput {
            id: 100, width_m: 9.0, depth_m: 9.0, density_pressure: 0.2,
            cap: [0.4, 0.3, 0.2, 0.2, 0.2], ruin_index: 0.0, workshop: false,
            prices: bp, site: ClimateSite { slope: 0.22, ..bs },
        });
        let wet = compile_building(&ParcelInput {
            id: 101, width_m: 9.0, depth_m: 9.0, density_pressure: 0.2,
            cap: [0.4, 0.3, 0.2, 0.2, 0.2], ruin_index: 0.0, workshop: false,
            prices: bp, site: ClimateSite { table_m: 0.5, ..bs },
        });
        let dry_flat = compile_building(&ParcelInput {
            id: 102, width_m: 9.0, depth_m: 9.0, density_pressure: 0.2,
            cap: [0.4, 0.3, 0.2, 0.2, 0.2], ruin_index: 0.0, workshop: false,
            prices: bp, site: ClimateSite { slope: 0.02, table_m: 5.0, ..bs },
        });
        assert_eq!(steep.foundation, FoundationKind::SteppedRetaining as u8);
        assert_eq!(wet.foundation, FoundationKind::Pilings as u8);
        assert_eq!(dry_flat.foundation, FoundationKind::ShallowSpread as u8);
    }

    #[test]
    fn gate_r7_c_bridge_typology_ladder() {
        let rep = run_r7_diagnostics();
        assert_eq!(
            rep.bridge_kinds,
            [
                BridgeKind::SteppingStonesOrLog,
                BridgeKind::TimberBeamOrTrestle,
                BridgeKind::MasonryArch,
                BridgeKind::Truss,
                BridgeKind::SuspensionOrCableStayed,
            ]
        );
        let b = compile_bridge(55.0, [0.55, 0.58, 0.4, 0.45, 0.5], 3);
        assert!(b.clearance_m >= 5.0);
    }

    #[test]
    fn gate_r7_d_ruin_decay_and_material_durability() {
        let rep = run_r7_diagnostics();
        assert!(
            rep.ruin_concrete_vs_earth.0 < rep.ruin_concrete_vs_earth.1,
            "hydraulic concrete must survive longer than earth: {:?}",
            rep.ruin_concrete_vs_earth
        );
        let collapsed = compile_building(&ParcelInput {
            id: 200,
            width_m: 10.0,
            depth_m: 10.0,
            density_pressure: 0.2,
            cap: [0.5, 0.58, 0.4, 0.4, 0.4],
            ruin_index: 0.60,
            workshop: false,
            prices: MaterialPrices { stone: 0.35, ..base_prices() },
            site: base_site(),
        });
        assert_eq!(collapsed.ruin_stage, RuinStage::RoofCollapsed as u8);
        assert_ne!(collapsed.flags & FLAG_FLYABLE_OPENING, 0);
    }

    #[test]
    fn gate_r7_e_ir_compactness_pbr_live_atlas_and_determinism() {
        assert_eq!(core::mem::size_of::<BuildingGrammarIR>(), 20);
        let rep = run_r7_diagnostics();
        assert!(rep.megacity_50k_mib < 1.0, "50k buildings should fit < 1 MiB: {:.3}", rep.megacity_50k_mib);
        assert!(rep.tilted_live_pitch_deg > rep.atlas_live_pitch_deg);

        // Verify PBR rock(0..5) token inheritance (Q-R7-02)
        let bp = MaterialPrices { stone: 0.30, ..base_prices() };
        let b1 = ParcelInput {
            id: 10, width_m: 10.0, depth_m: 10.0, density_pressure: 0.2,
            cap: [0.5, 0.58, 0.4, 0.4, 0.4], ruin_index: 0.0, workshop: false,
            prices: bp, site: ClimateSite { rock_id: 2, ..base_site() },
        };
        let b2 = ParcelInput {
            id: 20, width_m: 10.0, depth_m: 10.0, density_pressure: 0.2,
            cap: [0.5, 0.58, 0.4, 0.4, 0.4], ruin_index: 0.0, workshop: false,
            prices: bp, site: ClimateSite { rock_id: 5, ..base_site() },
        };
        let (m1, h1) = compile_settlement_batch(&[b1, b2]);
        let (m2, h2) = compile_settlement_batch(&[b2, b1]);
        assert_eq!(h1, h2);
        assert_eq!(m1[&10].wall_rock_token, 2);
        assert_eq!(m1[&20].wall_rock_token, 5);
        assert_eq!(BuildingGrammarIR::from_bytes(m1[&10].to_bytes()), m1[&10]);
        assert_eq!(m1, m2);
    }
    #[test]
    fn gate_r7_f_structural_mechanics_stress_buckling_and_arch_thrust() {
        let chk_steel = eval_structural_mechanics(StructuralSystem::SteelGlassFrame, 22, 6.0, EARTH_GRAVITY, 0.2);
        assert!(chk_steel.passes, "22-floor steel frame should pass mechanics: {:?}", chk_steel);
        assert!(chk_steel.sf_compression >= 2.0 && chk_steel.sf_buckling >= 2.0);
        assert!(chk_steel.deflection_ratio <= 1.0 / 300.0);

        let chk_low = eval_structural_mechanics(StructuralSystem::MortaredMasonry, 8, 8.0, EARTH_GRAVITY * 0.4, 0.2);
        let chk_1g = eval_structural_mechanics(StructuralSystem::MortaredMasonry, 8, 8.0, EARTH_GRAVITY, 0.2);
        let chk_hi = eval_structural_mechanics(StructuralSystem::MortaredMasonry, 8, 8.0, EARTH_GRAVITY * 2.0, 0.2);
        assert!(
            chk_low.f_max_phys > chk_1g.f_max_phys && chk_1g.f_max_phys > chk_hi.f_max_phys,
            "physics-derived masonry floor ceiling must decrease strictly with gravity: low={} 1g={} hi={}",
            chk_low.f_max_phys,
            chk_1g.f_max_phys,
            chk_hi.f_max_phys
        );

        let t_light = eval_structural_mechanics(StructuralSystem::TimberFrame, 2, 4.0, EARTH_GRAVITY, 0.2);
        let t_snow = eval_structural_mechanics(StructuralSystem::TimberFrame, 2, 4.0, EARTH_GRAVITY, 3.0);
        assert!(
            t_snow.l_max_phys < t_light.l_max_phys,
            "heavy snow must reduce timber clear span: light={:.1} vs snow={:.1}",
            t_light.l_max_phys,
            t_snow.l_max_phys
        );
        let vault = eval_structural_mechanics(StructuralSystem::MortaredMasonry, 4, 8.0, EARTH_GRAVITY, 0.2);
        assert!(vault.arch_thrust_ratio > 0.0 && vault.arch_thrust_ratio <= 1.0);
    }

    #[test]
    fn gate_r7_g_split_grammar_ast_and_wwr_consistency() {
        let rep = run_r7_diagnostics();
        let bs = base_site();
        let ast_modern = expand_building_grammar(&rep.modern_ir, [0.0, 0.0], 0.2, [10.0, 10.0, 10.0, 10.0], &bs);
        let ast_modern2 = expand_building_grammar(&rep.modern_ir, [0.0, 0.0], 0.2, [10.0, 10.0, 10.0, 10.0], &bs);
        assert_eq!(ast_modern.ast_blake3, ast_modern2.ast_blake3);
        assert_eq!(ast_modern.floor_count, rep.modern_ir.floors);
        assert!(ast_modern.door_count >= 1 && ast_modern.window_count >= 20);
        let target_wwr = rep.modern_ir.wwr_pct as f64 / 100.0;
        assert!(
            (ast_modern.actual_wwr - target_wwr).abs() <= 0.14,
            "actual_wwr {:.3} drifted too far from IR {:.3}",
            ast_modern.actual_wwr,
            target_wwr
        );

        let ast_pozz = expand_building_grammar(&rep.pozzolana_ir, [0.0, 0.0], 0.0, [0.0; 4], &bs);
        assert!(ast_pozz.shapes.iter().any(|s| s.kind == ShapeKind::DomeVault));

        let ast_boreal = expand_building_grammar(&rep.boreal_ir, [0.0, 0.0], 0.0, [0.0; 4], &bs);
        assert!(ast_boreal.shapes.iter().any(|s| s.kind == ShapeKind::GableRoof));

        let ast_arid = expand_building_grammar(&rep.arid_ir, [0.0, 0.0], 0.0, [0.0; 4], &bs);
        assert!(ast_arid.shapes.iter().any(|s| s.kind == ShapeKind::FlatRoof));

        let mut ruin_ir = rep.boreal_ir;
        ruin_ir.ruin_stage = RuinStage::RoofCollapsed as u8;
        let ast_ruin = expand_building_grammar(&ruin_ir, [0.0, 0.0], 0.0, [0.0; 4], &bs);
        let wall_segs = ast_ruin.shapes.iter().filter(|s| s.kind == ShapeKind::RuinWallSegment).count();
        assert_eq!(wall_segs, 4);
        assert!(!ast_ruin.shapes.iter().any(|s| matches!(
            s.kind,
            ShapeKind::GableRoof | ShapeKind::HipRoof | ShapeKind::FlatRoof | ShapeKind::DomeVault | ShapeKind::SawtoothBay
        )));
    }
}
