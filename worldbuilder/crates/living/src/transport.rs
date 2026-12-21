//! Track R4: Anisotropic Transport, Fixed-Point Routing & Material Price Tensor (`LW-004`, `LW-008`, `LW-009`).

use crate::config::TransportParams;
use std::cmp::Reverse;
use std::collections::BinaryHeap;

/// Fixed-point cost quantization factor (`0.0001` precision).
pub const COST_SCALE: f64 = 10_000.0;
pub const INF_COST: u64 = u64::MAX / 4;

#[derive(Clone, Copy, Debug, PartialEq, Eq, PartialOrd, Ord)]
#[repr(u8)]
pub enum MaterialClass {
    Stone = 0,
    Timber = 1,
    Clay = 2,
    Lime = 3,
    Iron = 4,
    HydraulicConcrete = 5,
    Fuel = 6,
}

impl MaterialClass {
    pub const ALL: [Self; 7] = [
        Self::Stone,
        Self::Timber,
        Self::Clay,
        Self::Lime,
        Self::Iron,
        Self::HydraulicConcrete,
        Self::Fuel,
    ];

    pub fn from_u8(id: u8) -> Self {
        match id {
            0 => Self::Stone,
            1 => Self::Timber,
            2 => Self::Clay,
            3 => Self::Lime,
            4 => Self::Iron,
            5 => Self::HydraulicConcrete,
            _ => Self::Fuel,
        }
    }

    pub fn base_alpha(self) -> f64 {
        match self {
            Self::Stone => 0.95,
            Self::Timber => 0.72,
            Self::Clay => 0.85,
            Self::Lime => 0.60,
            Self::Iron => 0.22,
            Self::HydraulicConcrete => 0.50,
            Self::Fuel => 0.34,
        }
    }
}

#[derive(Clone, Copy, Debug, PartialEq, Eq)]
#[repr(u8)]
pub enum TransportMode {
    Foot = 0,
    Cart = 1,
    Paved = 2,
    Highway = 3,
    Rail = 4,
    River = 5,
    Sea = 6,
}

pub fn tobler_speed_m_s(slope: f64) -> f64 {
    (6.0 / 3.6) * libm::exp(-3.5 * libm::fabs(slope + 0.05))
}

pub fn mode_phi(mode: TransportMode, cfg: &TransportParams) -> f64 {
    match mode {
        TransportMode::Foot => cfg.foot_phi,
        TransportMode::Cart => cfg.cart_phi,
        TransportMode::Paved => cfg.paved_phi,
        TransportMode::Highway => cfg.highway_phi,
        TransportMode::Rail => cfg.rail_phi,
        TransportMode::River => cfg.river_phi,
        TransportMode::Sea => cfg.sea_phi,
    }
}

/// Soft linear reserve-depletion guard inside `C_extract(s, t)` (`LW-009`).
#[inline]
pub fn depleted_extract_cost(base_cost: f64, extracted: f64, reserve: f64, lambda_dep: f64) -> f64 {
    let frac = (extracted.max(0.0) / reserve.max(1e-6)).clamp(0.0, 2.0);
    base_cost * (1.0 + lambda_dep * frac)
}

#[inline]
pub fn quantize_cost(cost: f64, scale: f64) -> u64 {
    let q = libm::round((cost.max(0.0)) * scale.max(1.0));
    if q <= 1.0 {
        1
    } else if q >= INF_COST as f64 {
        INF_COST
    } else {
        q as u64
    }
}

/// Multi-source deterministic Dijkstra over an arbitrary undirected/directed macro graph.
/// Uses canonical `(cost_q: u64, node_idx: u32)` ordering for bit-exact parity (`LW-008`).
pub fn multi_source_price_dijkstra(
    node_count: usize,
    adj: &[Vec<(u32, u64)>],
    sources: &[(u32, u64)],
    alpha_scale: f64,
    cost_scale: f64,
) -> Vec<f64> {
    let mut dist = vec![INF_COST; node_count];
    let mut heap = BinaryHeap::<Reverse<(u64, u32)>>::new();

    let mut sorted_sources = sources.to_vec();
    sorted_sources.sort_unstable_by_key(|&(id, c)| (c, id));
    for (id, base_c) in sorted_sources {
        let idx = id as usize;
        if idx < node_count && base_c < dist[idx] {
            dist[idx] = base_c;
            heap.push(Reverse((base_c, id)));
        }
    }

    while let Some(Reverse((d, u))) = heap.pop() {
        let uu = u as usize;
        if d > dist[uu] {
            continue;
        }
        for &(v, edge_q) in &adj[uu] {
            let vv = v as usize;
            let scaled = libm::round(edge_q as f64 * alpha_scale.max(0.01)).max(1.0) as u64;
            let nd = d.saturating_add(scaled).min(INF_COST);
            if nd < dist[vv] {
                dist[vv] = nd;
                heap.push(Reverse((nd, v)));
            }
        }
    }

    let inv = 1.0 / cost_scale.max(1.0);
    dist.into_iter()
        .map(|q| {
            if q >= INF_COST {
                f64::INFINITY
            } else {
                q as f64 * inv
            }
        })
        .collect()
}
