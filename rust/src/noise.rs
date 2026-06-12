// Seeded 2D value noise and fBm for terrain generation. Everything here is
// built on an integer avalanche hash (no trig, no tables), so the output is
// bit-exact across platforms and wasm — the same seed always yields the same
// terrain, and physics and visuals stay in lockstep.

/// Terrain master seed; each noise channel offsets it so the channels are
/// uncorrelated.
pub const TERRAIN_SEED: u32 = 0xF9D7_5EED;

/// fmix32-style avalanche hash of a lattice point, mapped to [-1, 1].
fn lattice(ix: i32, iy: i32, seed: u32) -> f64 {
    let mut h = (ix as u32)
        .wrapping_mul(0x9E37_79B1)
        ^ (iy as u32).wrapping_mul(0x85EB_CA77)
        ^ seed.wrapping_mul(0xC2B2_AE3D);
    h ^= h >> 16;
    h = h.wrapping_mul(0x85EB_CA6B);
    h ^= h >> 13;
    h = h.wrapping_mul(0xC2B2_AE35);
    h ^= h >> 16;
    (h as f64 / u32::MAX as f64) * 2.0 - 1.0
}

/// Quintic fade: zero first and second derivative at the cell edges, so
/// terrain normals stay smooth across lattice lines.
fn fade(t: f64) -> f64 {
    t * t * t * (t * (t * 6.0 - 15.0) + 10.0)
}

/// Smooth value noise in [-1, 1]; `x`/`y` in lattice cells (wavelength 1).
pub fn value_noise2(x: f64, y: f64, seed: u32) -> f64 {
    let fx = x.floor();
    let fy = y.floor();
    let ix = fx as i64 as i32;
    let iy = fy as i64 as i32;
    let tx = fade(x - fx);
    let ty = fade(y - fy);
    let n00 = lattice(ix, iy, seed);
    let n10 = lattice(ix.wrapping_add(1), iy, seed);
    let n01 = lattice(ix, iy.wrapping_add(1), seed);
    let n11 = lattice(ix.wrapping_add(1), iy.wrapping_add(1), seed);
    let nx0 = n00 + (n10 - n00) * tx;
    let nx1 = n01 + (n11 - n01) * tx;
    nx0 + (nx1 - nx0) * ty
}

/// Fractal Brownian motion: `octaves` layers of value noise, each at double
/// frequency and half amplitude, normalized back to [-1, 1].
pub fn fbm2(x: f64, y: f64, octaves: u32, seed: u32) -> f64 {
    let mut sum = 0.0;
    let mut amp = 1.0;
    let mut norm = 0.0;
    let mut fx = x;
    let mut fy = y;
    for octave in 0..octaves {
        sum += amp * value_noise2(fx, fy, seed.wrapping_add(octave));
        norm += amp;
        amp *= 0.5;
        fx *= 2.0;
        fy *= 2.0;
    }
    sum / norm
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn test_noise_is_deterministic() {
        for &(x, y) in &[(0.3, 0.7), (-12.4, 88.1), (199.9, -200.0)] {
            assert_eq!(
                fbm2(x, y, 5, TERRAIN_SEED).to_bits(),
                fbm2(x, y, 5, TERRAIN_SEED).to_bits(),
                "({x},{y}) must hash identically every call"
            );
        }
    }

    #[test]
    fn test_noise_stays_in_range() {
        for iy in -50..50 {
            for ix in -50..50 {
                let v = fbm2(ix as f64 * 0.37, iy as f64 * 0.41, 6, TERRAIN_SEED);
                assert!((-1.0..=1.0).contains(&v), "fbm out of range: {v}");
            }
        }
    }

    #[test]
    fn test_noise_is_continuous() {
        // Steps of 1e-3 lattice cells move the value by a hair, including
        // across cell boundaries and into negative coordinates.
        let mut prev = value_noise2(-2.05, 1.3, TERRAIN_SEED);
        let mut i = 1;
        while i <= 4100 {
            let v = value_noise2(-2.05 + i as f64 * 1e-3, 1.3, TERRAIN_SEED);
            assert!((v - prev).abs() < 0.02, "jump at step {i}: {prev} -> {v}");
            prev = v;
            i += 1;
        }
    }

    #[test]
    fn test_noise_varies_with_seed_and_position() {
        let a = value_noise2(0.5, 0.5, TERRAIN_SEED);
        let b = value_noise2(0.5, 0.5, TERRAIN_SEED + 1);
        let c = value_noise2(7.5, -3.5, TERRAIN_SEED);
        assert_ne!(a.to_bits(), b.to_bits(), "seed must change the field");
        assert_ne!(a.to_bits(), c.to_bits(), "position must change the value");
    }
}
