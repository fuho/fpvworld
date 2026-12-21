//! Cross-scale bridge (`k=5/k=6 -> L4 -> L12`): Zipf settlement spawning & 12-edge/8-corner
//! cubed-sphere seam utilities (`LW-016`, `LW-026`).

use crate::SplitMix64;
use planet_math::V;
use planet_topology::{cube, sphere};

#[derive(Clone, Copy, Debug)]
pub struct SpawnedSettlement {
    pub settlement_id: u64,
    pub tier: u8, // 0=capital, 1=town, 2=village
    pub population: f64,
    pub offset_m: [f64; 2],
}

/// Top-down Zipf decomposition of a macro node's population into capital/towns/villages
/// (`sum(pop) == total_pop` within `< 1e-6`, `LW-016`).
pub fn spawn_macro_settlements(
    node_seed: u64,
    total_pop: f64,
    radius_m: f64,
    count: usize,
) -> Vec<SpawnedSettlement> {
    let k = count.clamp(1, 16);
    let weights: Vec<f64> = (0..k).map(|i| 1.0 / (i as f64 + 1.0)).collect();
    let w_sum: f64 = weights.iter().sum();
    let mut rng = SplitMix64::keyed(node_seed, 0x5342_0001, k as u64);
    let mut out = Vec::with_capacity(k);
    for (i, w) in weights.iter().enumerate() {
        let ang = rng.next_f64() * core::f64::consts::TAU;
        let rad = if i == 0 {
            0.0
        } else {
            (0.25 + 0.65 * rng.next_f64()) * radius_m
        };
        let tier = if i == 0 {
            0
        } else if i < 3 {
            1
        } else {
            2
        };
        out.push(SpawnedSettlement {
            settlement_id: rng.next_u64(),
            tier,
            population: total_pop.max(0.0) * (*w / w_sum),
            offset_m: [rad * libm::cos(ang), rad * libm::sin(ang)],
        });
    }
    out
}

/// Enumerate all 12 canonical undirected cube edges as `(face_a, face_b, midpoint)`.
pub fn all_12_cube_edges() -> [(u8, u8, V); 12] {
    let mut seen = std::collections::BTreeMap::<(u8, u8), V>::new();
    for f in 0..6u8 {
        for &(u, v) in &[(-1.0, 0.0), (1.0, 0.0), (0.0, -1.0), (0.0, 1.0)] {
            let mid = sphere(f, u, v);
            let eps = 1e-4;
            for pr in [
                sphere(f, u - eps, v),
                sphere(f, u + eps, v),
                sphere(f, u, v - eps),
                sphere(f, u, v + eps),
            ] {
                let (pf, _, _) = cube(pr);
                if pf != f {
                    seen.entry((f.min(pf), f.max(pf))).or_insert(mid);
                    break;
                }
            }
        }
    }
    seen.into_iter()
        .map(|((a, b), m)| (a, b, m))
        .collect::<Vec<_>>()
        .try_into()
        .expect("cube has 12 unique edges")
}

/// Enumerate all 8 cube corners as `(unit_dir, [face0, face1, face2])`.
pub fn all_8_cube_corners() -> [(V, [u8; 3]); 8] {
    std::array::from_fn(|idx| {
        let sx = if idx & 1 == 0 { 1.0 } else { -1.0 };
        let sy = if idx & 2 == 0 { 1.0 } else { -1.0 };
        let sz = if idx & 4 == 0 { 1.0 } else { -1.0 };
        let dir = V(sx, sy, sz).unit();
        (
            dir,
            [
                u8::from(sx < 0.0),
                2 + u8::from(sy < 0.0),
                4 + u8::from(sz < 0.0),
            ],
        )
    })
}
