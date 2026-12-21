//! Track R7: Material-, Climate- & Capability-Driven Architecture Grammars (`LW-015`, `LW-019`).

use crate::config::GrammarParams;
use planet_solvers::tile::wetted_width;

pub const FLAG_FLYABLE_OPENING: u8 = 1 << 0;
pub const FLAG_CHIMNEY: u8 = 1 << 1;
pub const FLAG_BALCONY: u8 = 1 << 2;
pub const FLAG_WORKSHOP: u8 = 1 << 3;

pub const TOKEN_ADOBE_CLAY: u8 = 6;
pub const TOKEN_FIRED_BRICK: u8 = 7;
pub const TOKEN_TIMBER: u8 = 8;
pub const TOKEN_POZZOLANA_CONCRETE: u8 = 9;
pub const TOKEN_STEEL_GLASS: u8 = 10;

/// Process furnace temperature (`°C`) mapped from generalized thermal capability `c_therm`.
#[inline]
pub fn furnace_temp_c(c_therm: f64) -> f64 {
    250.0 + 1650.0 * libm::pow(c_therm.clamp(0.0, 1.0), 1.4)
}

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

/// Compact Grammar IR (exact size = `20 B`, align 4, zero padding, `LW-019`).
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
            s[0],
            s[1],
            s[2],
            s[3],
            sp[0],
            sp[1],
            w[0],
            w[1],
            d[0],
            d[1],
            self.system,
            self.floors,
            self.roof_kind,
            self.roof_pitch_deg,
            self.foundation,
            self.wall_rock_token,
            self.wwr_pct,
            self.ruin_stage,
            self.bio_overgrowth,
            self.flags,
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

/// Landed local prices matching `R4::MaterialClass` ordering.
#[derive(Clone, Copy, Debug)]
pub struct MaterialPrices {
    pub stone: f64,
    pub timber: f64,
    pub clay: f64,
    pub lime: f64,
    pub iron: f64,
    pub concrete: f64,
    pub fuel: f64,
}

impl Default for MaterialPrices {
    fn default() -> Self {
        Self {
            stone: 1.0,
            timber: 1.0,
            clay: 1.0,
            lime: 1.2,
            iron: 2.5,
            concrete: 1.6,
            fuel: 1.4,
        }
    }
}

#[derive(Clone, Copy, Debug)]
pub struct ClimateSite {
    pub temp_c: f64,
    pub rain_mm_yr: f64,
    pub snow_frac: f64,
    pub wind_ms: f64,
    pub slope: f64,
    pub water_table_m: f64,
    pub gravity_g: f64,
    pub rock_id: u8,
    pub pozzolana_01: f64,
}

#[derive(Clone, Copy, Debug)]
pub struct ParcelInput {
    pub seed: u32,
    pub width_m: f64,
    pub depth_m: f64,
    pub density_01: f64,
    pub cap: [f64; 5], // [c_cal, c_therm, c_motive, c_struct, c_org]
    pub ruin_01: f64,
    pub is_workshop: bool,
}

/// Compile a parcel into a deterministic `20 B` `BuildingGrammarIR` via physics & landed prices.
pub fn compile_building(
    parcel: &ParcelInput,
    site: &ClimateSite,
    prices: &MaterialPrices,
    cfg: &GrammarParams,
) -> BuildingGrammarIR {
    let t_furnace = furnace_temp_c(parcel.cap[1]);
    let c_struct = parcel.cap[3].clamp(0.0, 1.0);
    let g_rel = site.gravity_g.max(0.2);

    // Physical unlock thresholds — zero hardcoded Earth eras (`LW-015`).
    let mut best_sys = StructuralSystem::EarthThatch;
    let mut best_cost = prices.clay * 1.15 + 0.15;

    let candidates: [(StructuralSystem, bool, f64); 6] = [
        (
            StructuralSystem::TimberFrame,
            true,
            prices.timber * 0.95 + 0.12,
        ),
        (StructuralSystem::DryStone, true, prices.stone * 1.05 + 0.25),
        (
            StructuralSystem::MortaredMasonry,
            t_furnace >= 720.0 && c_struct >= 0.24,
            0.55 * prices.stone + 0.45 * prices.lime + 0.18,
        ),
        (
            StructuralSystem::FiredBrick,
            t_furnace >= 920.0 && c_struct >= 0.30,
            0.60 * prices.clay + 0.35 * prices.fuel + 0.20,
        ),
        (
            StructuralSystem::HydraulicConcrete,
            t_furnace >= 780.0
                && (site.pozzolana_01 > 0.25 || t_furnace >= 1350.0)
                && c_struct >= 0.38,
            0.65 * prices.concrete + 0.20 * prices.lime + 0.16,
        ),
        (
            StructuralSystem::SteelGlassFrame,
            t_furnace >= 1450.0 && c_struct >= 0.72,
            0.70 * prices.iron + 0.25 * prices.fuel + 0.12,
        ),
    ];

    for (sys, unlocked, cost) in candidates {
        if unlocked && cost < best_cost {
            best_cost = cost;
            best_sys = sys;
        }
    }

    let max_floors = match best_sys {
        StructuralSystem::EarthThatch => 2.0,
        StructuralSystem::TimberFrame => 4.0,
        StructuralSystem::DryStone => 3.0,
        StructuralSystem::MortaredMasonry => (6.0 * cfg.masonry_compressive_mpa / 14.0) / g_rel,
        StructuralSystem::FiredBrick => (8.0 * cfg.brick_compressive_mpa / 18.0) / g_rel,
        StructuralSystem::HydraulicConcrete => (18.0 * cfg.concrete_compressive_mpa / 32.0) / g_rel,
        StructuralSystem::SteelGlassFrame => (48.0 * cfg.steel_yield_mpa / 250.0) / g_rel,
    }
    .clamp(1.0, 96.0);

    let target_floors = 1.0
        + parcel.density_01.clamp(0.0, 1.0) * (max_floors - 1.0) * (0.35 + 0.65 * parcel.cap[4]);
    let floors = libm::floor(target_floors).clamp(1.0, max_floors) as u8;

    let roof_kind = if parcel.is_workshop && t_furnace >= 1100.0 {
        RoofKind::Sawtooth
    } else if site.rain_mm_yr < 280.0 && site.snow_frac < 0.08 {
        RoofKind::Flat
    } else if best_sys == StructuralSystem::HydraulicConcrete
        || (best_sys == StructuralSystem::MortaredMasonry && parcel.density_01 > 0.72)
    {
        RoofKind::DomeVault
    } else if site.wind_ms > 8.5 {
        RoofKind::Hip
    } else {
        RoofKind::Gable
    };

    let pitch = match roof_kind {
        RoofKind::Flat => 4.0,
        RoofKind::DomeVault => 28.0,
        RoofKind::Sawtooth => 24.0,
        RoofKind::Gable | RoofKind::Hip => (14.0
            + 18.0 * (site.rain_mm_yr / 2200.0).clamp(0.0, 1.0)
            + 26.0 * site.snow_frac.clamp(0.0, 1.0) * cfg.snow_load_factor)
            .clamp(12.0, 56.0),
    } as u8;

    let foundation = if site.water_table_m < 0.45 {
        FoundationKind::Pilings
    } else if site.slope > 0.14 {
        FoundationKind::SteppedRetaining
    } else {
        FoundationKind::ShallowSpread
    };

    let wall_rock_token = match best_sys {
        StructuralSystem::EarthThatch => TOKEN_ADOBE_CLAY,
        StructuralSystem::TimberFrame => TOKEN_TIMBER,
        StructuralSystem::DryStone | StructuralSystem::MortaredMasonry => site.rock_id.min(5),
        StructuralSystem::FiredBrick => TOKEN_FIRED_BRICK,
        StructuralSystem::HydraulicConcrete => TOKEN_POZZOLANA_CONCRETE,
        StructuralSystem::SteelGlassFrame => TOKEN_STEEL_GLASS,
    };

    let ruin_stage = if parcel.ruin_01 >= 0.72 {
        RuinStage::OvergrownFoundation
    } else if parcel.ruin_01 >= 0.35 {
        RuinStage::RoofCollapsed
    } else if parcel.ruin_01 >= 0.15 {
        RuinStage::Weathered
    } else {
        RuinStage::Intact
    };

    let mut flags = 0u8;
    // Collapsed stone ruins expose hollow 4-wall flyable interiors (`test/living-world-fly` lesson).
    if ruin_stage == RuinStage::RoofCollapsed || best_sys == StructuralSystem::SteelGlassFrame {
        flags |= FLAG_FLYABLE_OPENING;
    }
    if site.temp_c < 11.0 || parcel.is_workshop {
        flags |= FLAG_CHIMNEY;
    }
    if site.temp_c > 20.0 && floors >= 2 {
        flags |= FLAG_BALCONY;
    }
    if parcel.is_workshop {
        flags |= FLAG_WORKSHOP;
    }

    let wwr = match best_sys {
        StructuralSystem::SteelGlassFrame => 68,
        StructuralSystem::HydraulicConcrete => 36,
        StructuralSystem::FiredBrick | StructuralSystem::MortaredMasonry => 24,
        StructuralSystem::TimberFrame => 22,
        StructuralSystem::DryStone => 14,
        StructuralSystem::EarthThatch => 12,
    };

    BuildingGrammarIR {
        seed: parcel.seed,
        span_dm: libm::round((parcel.width_m.min(parcel.depth_m).max(2.0)) * 10.0) as u16,
        width_dm: libm::round((parcel.width_m.max(2.0)) * 10.0) as u16,
        depth_dm: libm::round((parcel.depth_m.max(2.0)) * 10.0) as u16,
        system: best_sys as u8,
        floors,
        roof_kind: roof_kind as u8,
        roof_pitch_deg: pitch,
        foundation: foundation as u8,
        wall_rock_token,
        wwr_pct: wwr,
        ruin_stage: ruin_stage as u8,
        bio_overgrowth: libm::round((parcel.ruin_01.clamp(0.0, 1.0)) * 255.0) as u8,
        flags,
    }
}

pub fn compile_bridge(q_m3_s: f64, c_struct: f64, c_therm: f64) -> (BridgeKind, f64) {
    let width = wetted_width(q_m3_s.max(1.0) as f32) as f64;
    let t_f = furnace_temp_c(c_therm);
    let kind = if width <= 10.0 {
        BridgeKind::SteppingStonesOrLog
    } else if width <= 28.0 && c_struct < 0.35 {
        BridgeKind::TimberBeamOrTrestle
    } else if width <= 65.0 && t_f >= 720.0 && c_struct < 0.65 {
        BridgeKind::MasonryArch
    } else if width <= 160.0 && t_f >= 1400.0 {
        BridgeKind::Truss
    } else if t_f >= 1450.0 {
        BridgeKind::SuspensionOrCableStayed
    } else {
        BridgeKind::MasonryArch
    };
    (kind, width)
}
