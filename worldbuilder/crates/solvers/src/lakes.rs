//! Reconstruct one receiving level on the drainage mesh. The fine bed,
//! not a binary interpolation of water presence, defines its shoreline.
use crate::Planet;
use planet_core::{rows, World};

pub(crate) struct Lake {
    pub level: f32,
    pub margin: f32,
    pub salt: bool,
    // Preserve a submerged corridor between adjacent flooded samples.
    // Outside the corridor allow the refined relief to emerge as islands.
    pub ceiling: f32,
}

impl Planet {
    pub(crate) fn inland(&self, i: usize) -> bool {
        self.z[i] > 0. && self.lake[i] > 0.
    }

    pub(crate) fn storage(&self, idx: [usize; 3], w: [f64; 3]) -> Option<Lake> {
        let mut stage = 0.;
        let mut best = -1.;
        let mut salt = false;
        for (i, a) in idx.into_iter().zip(w) {
            if a > best && self.inland(i) {
                best = a;
                stage = self.z[i] + self.lake[i];
                salt = self.salt[i];
            }
        }
        if stage == 0. {
            return None;
        }
        let mut depth = 0.;
        let mut bank = 0.;
        let mut dry = 0.;
        for (i, a) in idx.into_iter().zip(w) {
            let a = a as f32;
            if self.inland(i) && (self.z[i] + self.lake[i] - stage).abs() < 0.002 {
                depth += a * self.lake[i];
            } else {
                // A lower dry vertex is beyond a divide, not an invitation
                // to flood the next valley or merge two different stages.
                bank += a * (self.z[i] - stage).abs().max(1.);
                dry += a;
            }
        }
        // Exclude the opposite dry edge. Limit extrapolation to a band
        // around the linear shoreline, allowing relief to recess the bank.
        let margin = depth - dry * dry * bank;
        // Permit half the sampled depth to be lost to subgrid relief
        // along wet edges. Relax the constraint continuously towards land.
        let ceiling = stage - depth * 0.5 + dry * (bank + 120. * dry);
        Some(Lake {
            level: stage,
            margin,
            salt,
            ceiling,
        })
    }

    /// Sparse signed-depth triangles for the globe. Only subdivide faces
    /// incident to standing water. Match the Continental substrate before
    /// channel incision, including the world's relief and seed overrides.
    pub fn lake_mesh(&self, world: &World) -> (Vec<f32>, Vec<u32>) {
        let seed = world.rng(2, &[self.phys.levels[0] as u32]);
        let wavelength = self.phys.spacing[0] * if self.preview { 4. } else { 1. };
        let freq = self.phys.radius_km * 1000. / wavelength;
        let refinement = world.get("watershed.refinement") as f32;
        let faces: Vec<_> = self
            .mesh
            .tris()
            .iter()
            .filter(|tri| tri.iter().any(|&i| self.inland(i as usize)))
            .collect();
        // Keep a common edge subdivision to avoid cracks. Index the triangles
        // instead of transferring three copies of every shoreline vertex.
        let mut n = 12;
        while n > 1 && faces.len() * (n + 1) * (n + 2) / 2 > 3_000_000 {
            n -= 1
        }
        let size = (n + 1) * (n + 2) / 2;
        // xyz, signed head, mean/summer/winter temperatures and sink type.
        const STRIDE: usize = 8;
        let mut vertices = vec![0.; faces.len() * size * STRIDE];
        rows(&mut vertices, size * STRIDE, |face, chunk| {
            let idx = faces[face].map(|i| i as usize);
            let [a, b, c] = idx.map(|i| self.mesh.p[i]);
            let mut cells = chunk.as_chunks_mut::<STRIDE>().0.iter_mut();
            for y in 0..=n {
                for x in 0..=n - y {
                    let w = [n - x - y, x, y].map(|i| i as f64 / n as f64);
                    let pt = (a * w[0] + b * w[1] + c * w[2]).unit();
                    let lake = self.storage(idx, w).unwrap();
                    let mut d = lake.margin;
                    if d > 0. {
                        let z = self.elevation(pt, idx);
                        let (fold, province) = self.fold_at(pt, idx, w);
                        let hard = crate::strata((fold as f32 + z) as f64, province).k as f32;
                        let relief = crate::tile::relief(seed, pt, freq, hard);
                        let bed = z + wavelength as f32
                            * (0.18 * refinement * crate::tile::amplitude(z) * relief);
                        d = d.min(lake.level - bed.min(lake.ceiling));
                    }
                    let air = |field: &[f32]| {
                        (field[idx[0]] as f64 * w[0]
                            + field[idx[1]] as f64 * w[1]
                            + field[idx[2]] as f64 * w[2]) as f32
                    };
                    cells.next().unwrap().copy_from_slice(&[
                        pt.0 as f32,
                        pt.2 as f32,
                        -pt.1 as f32,
                        d,
                        air(&self.temp),
                        air(&self.summer),
                        air(&self.winter),
                        lake.salt as u8 as f32,
                    ]);
                }
            }
        });
        let mut indices = Vec::new();
        let mut used = 0;
        for face in 0..faces.len() {
            let start = face * size;
            let mut active = [false; 91]; // (12+1)*(12+2)/2
            let first = indices.len();
            let mut i = 0;
            let mut push = |tri: [usize; 3]| {
                if tri.iter().any(|&j| vertices[(start + j) * STRIDE + 3] > 0.) {
                    indices.extend(tri.map(|j| {
                        active[j] = true;
                        j as u32
                    }));
                }
            };
            for width in (2..=n + 1).rev() {
                for x in 0..width - 1 {
                    push([i + x, i + x + 1, i + width + x]);
                    if x > 0 {
                        push([i + x, i + width + x, i + width + x - 1]);
                    }
                }
                i += width;
            }
            // Compact in place in ascending order. The destination never
            // overtakes the source, including on the first fully wet face.
            let mut remap = [0; 91];
            for j in 0..size {
                if active[j] {
                    let k = (start + j) * STRIDE;
                    vertices.copy_within(k..k + STRIDE, used * STRIDE);
                    remap[j] = used as u32;
                    used += 1;
                }
            }
            for index in &mut indices[first..] {
                *index = remap[*index as usize];
            }
        }
        vertices.truncate(used * STRIDE);
        (vertices, indices)
    }
}

#[test]
fn separate_stages_and_dry_banks() {
    let w = World::parse(r#"{"schema_version":2,"master_seed":"lake"}"#).unwrap();
    let mut p = Planet::new(&w, true);
    p.z[..3].copy_from_slice(&[80., 95., 300.]);
    p.lake[..3].copy_from_slice(&[20., 5., 0.]);
    let sample = |p: &Planet, w| p.storage([0, 1, 2], w).unwrap();
    let link = sample(&p, [0.25, 0.75, 0.]);
    assert!(link.ceiling < link.level && link.level == 100.);
    assert!(sample(&p, [0.3, 0.3, 0.4]).margin < 0.);
    p.z[2] = 101.;
    assert!(sample(&p, [0.2, 0.2, 0.6]).margin > 0.);
    p.lake[1] = 15.;
    assert_eq!(sample(&p, [0.25, 0.75, 0.]).level, 110.);
    assert_eq!(sample(&p, [0.75, 0.25, 0.]).level, 100.);
}

#[test]
fn globe_mesh_is_repeatable_and_indexed() {
    let w = World::parse(
        r#"{"schema_version":2,"master_seed":"lake","overrides":{"planet.ocean_frac":0.4}}"#,
    )
    .unwrap();
    let mut p = Planet::build(&w, true);
    let (vertices, indices) = p.lake_mesh(&w);
    assert!(!indices.is_empty() && indices.len().is_multiple_of(3));
    assert!(vertices.iter().all(|v| v.is_finite()));
    for tri in indices.as_chunks::<3>().0 {
        assert!(tri.iter().all(|&i| (i as usize) < vertices.len() / 8));
        assert!(tri.iter().any(|&i| vertices[i as usize * 8 + 3] > 0.));
    }
    assert_eq!((vertices, indices), p.lake_mesh(&w));
    p.lake.fill(0.);
    assert_eq!(p.lake_mesh(&w), (vec![], vec![]));
}
