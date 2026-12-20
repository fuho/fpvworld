//! Standalone deterministic Phase 0 prototype for the WorldBuilder Living World
//! research program (Tracks R1 and R4).
//!
//! Enforces WorldBuilder V6.1 determinism invariants (LW-003):
//! - Pure-Rust `libm` transcendentals only (no std float transcendental methods)
//! - Pure-Rust `blake3` + `SplitMix64` RNG keyed by `(domain, stage, tag, tile_id)`
//! - `BTreeMap` / `BTreeSet` only (zero `HashMap` / `HashSet`)
//! - Total-order priority queue tie-breaking

pub mod atlas_live;
pub mod r1_materials;
pub mod r2_biosphere;
pub mod r3_evolution;
pub mod r4_transport;
pub mod r5a_earthworks;
pub mod r6_morphology;
pub mod r7_grammars;
pub mod r8_realization;
pub mod scale_bridge;
pub mod v7_adapter;

/// Embedded `atlas_planet_land.csv` for deterministic zero-FS WASM parity & timing benchmark.
pub const EMBEDDED_ATLAS_LAND_CSV: &str = include_str!("../fixtures/atlas_planet_land.csv");

#[cfg(target_arch = "wasm32")]
static mut WASM_DIGEST_BUF: [u8; 32] = [0u8; 32];

#[cfg(target_arch = "wasm32")]
fn write_digest_hex(hex: &str) {
    let bytes = hex.as_bytes();
    unsafe {
        let dst = core::ptr::addr_of_mut!(WASM_DIGEST_BUF) as *mut u8;
        for i in 0..32 {
            let hi = (bytes[i * 2] as char).to_digit(16).unwrap_or(0) as u8;
            let lo = (bytes[i * 2 + 1] as char).to_digit(16).unwrap_or(0) as u8;
            dst.add(i).write((hi << 4) | lo);
        }
    }
}

#[cfg(target_arch = "wasm32")]
#[no_mangle]
pub extern "C" fn wasm_digest_ptr() -> *const u8 {
    core::ptr::addr_of!(WASM_DIGEST_BUF) as *const u8
}

#[cfg(target_arch = "wasm32")]
#[no_mangle]
pub extern "C" fn wasm_run_atlas_r3_10kyr() -> u64 {
    let (nodes, _) = r3_evolution::parse_atlas_macro_nodes(EMBEDDED_ATLAS_LAND_CSV);
    let cfg = r3_evolution::EvolutionConfig::default();
    let sim = r3_evolution::simulate_millennia(nodes, 6, 620.0, &cfg);
    write_digest_hex(&sim.blake3_hex);
    libm::floor(sim.final_global_pop * 100.0 + 0.5) as u64
}

#[cfg(target_arch = "wasm32")]
#[no_mangle]
pub extern "C" fn wasm_run_10k_globe_r3_10kyr() -> u64 {
    let sim = r3_evolution::run_10k_globe_benchmark();
    write_digest_hex(&sim.blake3_hex);
    libm::floor(sim.final_global_pop * 100.0 + 0.5) as u64
}

/// Earth standard surface gravity (m/s^2).
pub const EARTH_GRAVITY: f64 = 9.80665;

/// WorldBuilder V6.1 lithology definition (`worldbuilder/crates/solvers/src/global.rs`).
#[derive(Clone, Copy, Debug, PartialEq)]
pub struct Rock {
    pub id: u8,
    pub k: f64,
    pub permeability: f64,
    pub angle: f64,
    pub fertility: f64,
}

/// Exact WorldBuilder V6.1 `rock(id)` table for IDs 0..=5:
/// 0=granite, 1=basalt, 2=sandstone, 3=limestone/karst, 4=shale/mudstone, 5=metamorphic.
pub fn rock(id: u8) -> Rock {
    let [k, permeability, angle, fertility] = [
        [0.24, 0.12, 38.0, 0.30],
        [0.38, 0.45, 39.0, 0.88],
        [0.80, 0.90, 34.0, 0.69],
        [0.68, 0.72, 33.0, 0.40],
        [1.30, 0.05, 30.0, 0.82],
        [0.26, 0.18, 41.0, 0.55],
    ][id as usize];
    Rock {
        id,
        k,
        permeability,
        angle,
        fertility,
    }
}

/// Exact WorldBuilder V6.1 `STACKS` table (`5 provinces x 8 stratigraphic layers`).
/// 0=craton/shield, 1=orogenic belt, 2=sedimentary basin, 3=volcanic arc/rift, 4=oceanic/flood basalt.
pub const STACKS: [[u8; 8]; 5] = [
    [0, 0, 5, 0, 5, 0, 0, 3],
    [5, 4, 3, 2, 5, 3, 4, 0],
    [4, 3, 4, 2, 3, 2, 4, 3],
    [1, 1, 3, 1, 0, 1, 4, 1],
    [1; 8],
];

/// Lookup rock at `depth_m` in `province` matching WorldBuilder V6.1 `strata()`.
pub fn strata(depth_m: f64, province: u8) -> Rock {
    let i = (libm::floor(depth_m / 32.0) as i64).rem_euclid(8) as usize;
    rock(STACKS[province as usize][i])
}

/// Empirical hydraulic width (m) for discharge `q` (m^3/s), matching WorldBuilder V6.1 `wetted_width()`.
pub fn wetted_width(q: f64) -> f64 {
    5.0 * libm::sqrt(q.max(0.0))
}

/// Compute lowercase hex BLAKE3 digest of `bytes`.
pub fn blake3_hex(bytes: &[u8]) -> String {
    let hash = blake3::hash(bytes);
    let mut out = String::with_capacity(64);
    const HEX: &[u8; 16] = b"0123456789abcdef";
    for b in hash.as_bytes() {
        out.push(HEX[(b >> 4) as usize] as char);
        out.push(HEX[(b & 0x0f) as usize] as char);
    }
    out
}

/// Deterministic SplitMix64 PRNG seeded from BLAKE3, mirroring WorldBuilder's `(stage, TileId)` keying.
#[derive(Clone, Debug)]
pub struct SplitMix64 {
    state: u64,
}

impl SplitMix64 {
    pub fn from_seed(state: u64) -> Self {
        Self { state }
    }

    pub fn from_key(domain: &str, stage: u8, tag: u32, tile_id: u64) -> Self {
        let mut hasher = blake3::Hasher::new();
        hasher.update(domain.as_bytes());
        hasher.update(&[stage]);
        hasher.update(&tag.to_le_bytes());
        hasher.update(&tile_id.to_le_bytes());
        let digest = hasher.finalize();
        let bytes = digest.as_bytes();
        let state = u64::from_le_bytes([
            bytes[0], bytes[1], bytes[2], bytes[3], bytes[4], bytes[5], bytes[6], bytes[7],
        ]);
        Self { state }
    }

    pub fn next_u64(&mut self) -> u64 {
        self.state = self.state.wrapping_add(0x9e37_79b9_7f4a_7c15);
        let mut z = self.state;
        z = (z ^ (z >> 30)).wrapping_mul(0xbf58_476d_1ce4_e5b9);
        z = (z ^ (z >> 27)).wrapping_mul(0x94d0_49bb_1331_11eb);
        z ^ (z >> 31)
    }

    /// Uniform `f64` in `[0, 1)`.
    pub fn next_f64(&mut self) -> f64 {
        ((self.next_u64() >> 11) as f64) * (1.0 / ((1u64 << 53) as f64))
    }

    /// Exact Knuth Poisson sampler using pure-Rust `libm::exp`.
    /// For large `lambda > 30.0`, splits into chunks so `exp(-lambda)` never underflows.
    pub fn poisson(&mut self, lambda: f64) -> u32 {
        if !lambda.is_finite() || lambda <= 0.0 {
            return 0;
        }
        let mut remaining = lambda;
        let mut total: u32 = 0;
        while remaining > 0.0 {
            let chunk = remaining.min(25.0);
            remaining -= chunk;
            let limit = libm::exp(-chunk);
            let mut k: u32 = 0;
            let mut p = 1.0_f64;
            loop {
                k = k.saturating_add(1);
                let u = self.next_f64().max(1e-16);
                p *= u;
                if p <= limit {
                    break;
                }
            }
            total = total.saturating_add(k - 1);
        }
        total
    }

    /// Log-normal sample via Box-Muller using pure-Rust `libm`.
    pub fn log_normal(&mut self, mu: f64, sigma: f64) -> f64 {
        let u1 = self.next_f64().max(1e-15);
        let u2 = self.next_f64();
        let z0 = libm::sqrt(-2.0 * libm::log(u1)) * libm::cos(2.0 * core::f64::consts::PI * u2);
        libm::exp(mu + sigma * z0)
    }
}
