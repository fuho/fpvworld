//! Offline cost experiment. Run cargo run --release -p planet-solvers
//! --example mantle -- 4 12 6 240. No production state or caches are used.
//! Units: shell thickness, thermal diffusion time, imposed temperature drop.
use libm::{cos, sin, sqrt};
use planet_math::{V, X, Y, Z};
use planet_topology::ico::Globe;
use std::f64::consts::PI;
use std::time::Instant;

const DEPTH: f64 = 2.9e6; // metres
const INNER: f64 = 3.471e6 / DEPTH;
const DIFFUSIVITY: f64 = 1e-6; // m^2/s
const MYR: f64 = 1e6 * 365.25 * 86400.;
const DT: f64 = 5. * MYR * DIFFUSIVITY / (DEPTH * DEPTH);
const RA: f64 = 1e5;
const MODES: usize = 4;
type Coeff = [f64; MODES];

// Real spherical harmonics and surface gradients. Factor the associated
// Legendre polynomial into a polynomial in z times Re/Im[(x + iy)^m].
// The constant factor for order m disappears in the normalization.
fn harmonic(p: V, l: usize, m: usize, imag: bool) -> (f64, V) {
    let (mut x, mut y, mut dx, mut dy) = (1., 0., V::default(), V::default());
    for _ in 0..m {
        (dx, dy) = (
            dx * p.0 - dy * p.1 + X * x - Y * y,
            dx * p.1 + dy * p.0 + Y * x + X * y,
        );
        (x, y) = (x * p.0 - y * p.1, x * p.1 + y * p.0);
    }
    let (mut h, mut prev, mut dh, mut last) = (1., 0., 0., 0.);
    for n in m + 1..=l {
        let a = (2 * n - 1) as f64 / (n - m) as f64;
        let b = (n + m - 1) as f64 / (n - m) as f64;
        (dh, last) = (a * (p.2 * dh + h) - b * last, dh);
        (h, prev) = (a * p.2 * h - b * prev, h);
    }
    let (v, d) = if imag { (y, dy) } else { (x, dx) };
    (v * h, (d * h + Z * (v * dh)).tangent(p))
}

// Divergence-free poloidal trial functions, u = f Y e_r + g grad_S Y.
// f vanishes at both boundaries. Tangential stress is a natural boundary
// condition of the weak solve. No imposed surface speed or rigid spin.
#[derive(Clone, Copy)]
struct Basis {
    f: f64,
    df: f64,
    g: f64,
    shear: f64,
}
fn basis(r: f64, lambda: f64, index: usize) -> Basis {
    let k = PI * (index + 1) as f64;
    let f = sin(k * (r - INNER));
    let df = k * cos(k * (r - INNER));
    let g = (2. * f + r * df) / lambda;
    let dg = (3. * df - r * k * k * f) / lambda;
    Basis {
        f,
        df,
        g,
        shear: dg + (f - g) / r,
    }
}

struct Block {
    shape: Vec<[Basis; MODES]>,
    factor: [Coeff; MODES],
}
impl Block {
    fn new(l: usize, levels: usize) -> Self {
        let d = (l * (l + 1)) as f64;
        let shape = (0..=levels)
            .map(|k| {
                let r = INNER + k as f64 / levels as f64;
                std::array::from_fn(|i| basis(r, d, i))
            })
            .collect();
        // Galerkin matrix of 2 integral strain(u):strain(v). Integrate
        // angles analytically using integral |Hess_S Y|^2 = d(d-1).
        let mut a = [[0.; MODES]; MODES];
        for k in 0..128 {
            let r = INNER + (k as f64 + 0.5) / 128.;
            for (i, row) in a.iter_mut().enumerate() {
                let u = basis(r, d, i);
                for (j, entry) in row.iter_mut().enumerate() {
                    let v = basis(r, d, j);
                    *entry += (r * r * (2. * u.df * v.df + d * u.shear * v.shear)
                        + 2. * (2. * u.f * v.f - d * (u.f * v.g + v.f * u.g)
                            + d * (d - 1.) * u.g * v.g))
                        / 128.;
                }
            }
        }
        // Factor once per angular degree, reuse across all orders and steps.
        for i in 0..MODES {
            for j in 0..=i {
                let x = a[i][j] - (0..j).map(|k| a[i][k] * a[j][k]).sum::<f64>();
                if i == j {
                    assert!(x > 0.);
                    a[i][i] = sqrt(x);
                } else {
                    a[i][j] = x / a[j][j];
                }
            }
        }
        Self { shape, factor: a }
    }
    fn solve(&self, mut b: Coeff) -> Coeff {
        for i in 0..MODES {
            b[i] =
                (b[i] - (0..i).map(|j| self.factor[i][j] * b[j]).sum::<f64>()) / self.factor[i][i];
        }
        for i in (0..MODES).rev() {
            b[i] = (b[i]
                - (i + 1..MODES)
                    .map(|j| self.factor[j][i] * b[j])
                    .sum::<f64>())
                / self.factor[i][i];
        }
        b
    }
}
struct Mode {
    degree: usize,
    samples: Vec<(f64, V)>,
}
struct Shell {
    mesh: Globe,
    levels: usize,
    modes: Vec<Mode>,
    blocks: Vec<Block>,
    heat: Vec<f64>,
    scratch: Vec<f64>,
    flow: Vec<V>,
}
fn conductive(r: f64) -> f64 {
    INNER * (INNER + 1. - r) / r
}
impl Shell {
    fn new(k: u8, levels: usize, degree: usize, amplitude: f64) -> Self {
        let mesh = Globe::new(k);
        let mut modes = Vec::new();
        let mut blocks = Vec::new();
        for l in 1..=degree {
            blocks.push(Block::new(l, levels));
            for j in 0..=2 * l {
                let mut samples: Vec<_> = mesh
                    .p
                    .iter()
                    .map(|&p| harmonic(p, l, j.div_ceil(2), j % 2 == 1))
                    .collect();
                let norm = sqrt(
                    samples
                        .iter()
                        .zip(&mesh.area)
                        .map(|((v, _), a)| v * v * f64::from(*a))
                        .sum(),
                );
                assert!(norm.is_finite() && norm > 0.);
                for (v, g) in &mut samples {
                    *v /= norm;
                    *g = *g * (1. / norm);
                }
                modes.push(Mode { degree: l, samples });
            }
        }
        let mut heat = Vec::new();
        for i in 0..=levels {
            let s = i as f64 / levels as f64;
            for p in &mesh.p {
                let pattern = p.0 * p.1 + 2. * p.0 * p.1 * p.2 + 0.3 * (3. * p.2 * p.2 - 1.);
                heat.push(conductive(INNER + s) + amplitude * sin(PI * s) * pattern);
            }
        }
        let n = heat.len();
        Self {
            mesh,
            levels,
            modes,
            blocks,
            heat,
            scratch: vec![0.; n],
            flow: vec![V::default(); n],
        }
    }
    fn stokes(&mut self) {
        self.flow.fill(V::default());
        let n = self.mesh.p.len();
        let ds = 1. / self.levels as f64;
        // Remove the radial component supported by hydrostatic pressure.
        let mut anomaly = vec![0.; self.heat.len()];
        let area = self.mesh.area.iter().map(|a| f64::from(*a)).sum::<f64>();
        for (src, out) in self.heat.chunks_exact(n).zip(anomaly.chunks_exact_mut(n)) {
            let mean = src
                .iter()
                .zip(&self.mesh.area)
                .map(|(x, a)| x * f64::from(*a))
                .sum::<f64>()
                / area;
            for ((x, y), a) in src.iter().zip(out).zip(&self.mesh.area) {
                *y = (x - mean) * f64::from(*a);
            }
        }
        for mode in &self.modes {
            let block = &self.blocks[mode.degree - 1];
            let mut rhs = [0.; MODES];
            for (k, layer) in anomaly
                .chunks_exact(n)
                .enumerate()
                .take(self.levels)
                .skip(1)
            {
                let r = INNER + k as f64 * ds;
                let b = layer
                    .iter()
                    .zip(&mode.samples)
                    .map(|(t, (h, _))| t * h)
                    .sum::<f64>()
                    * RA
                    * ds
                    * r
                    * r;
                for (value, basis) in rhs.iter_mut().zip(block.shape[k]) {
                    *value += b * basis.f;
                }
            }
            let coeff = block.solve(rhs);
            for (k, layer) in self.flow.chunks_exact_mut(n).enumerate() {
                let (mut f, mut g) = (0., 0.);
                for (c, b) in coeff.iter().zip(block.shape[k]) {
                    f += c * b.f;
                    g += c * b.g;
                }
                for ((v, (y, grad)), p) in layer.iter_mut().zip(&mode.samples).zip(&self.mesh.p) {
                    *v = *v + *p * (f * y) + *grad * g;
                }
            }
        }
    }
    // First-order semi-Lagrangian temperature, explicit diffusion. The
    // horizontal graph Laplacian is an approximation on the icosphere.
    // Backtracing is dissipative and does not guarantee conserved heat.
    fn thermal(&mut self) {
        let n = self.mesh.p.len();
        let levels = self.levels;
        let ds = 1. / levels as f64;
        for (j, out) in self.scratch.iter_mut().enumerate() {
            let (k, i) = (j / n, j % n);
            if k == 0 || k == levels {
                *out = if k == 0 { 1. } else { 0. };
                continue;
            }
            let r = INNER + k as f64 * ds;
            let p = self.mesh.p[i];
            let past = p * r - self.flow[j] * DT;
            let z = ((past.len() - INNER) / ds).clamp(0., levels as f64);
            let lo = (z as usize).min(levels - 1);
            let t = z - lo as f64;
            let (ids, w) = self.mesh.locate(past.unit());
            let mut advected = 0.;
            for (id, weight) in ids.into_iter().zip(w) {
                let a = lo * n + id;
                advected += weight * ((1. - t) * self.heat[a] + t * self.heat[a + n]);
            }
            let mut diff = 0.;
            let mut length2 = 0.;
            for neighbor in self.mesh.near(i) {
                diff += self.heat[k * n + neighbor] - self.heat[j];
                length2 += 2. * (1. - p.dot(self.mesh.p[neighbor]));
            }
            let radial = ((r + ds) * self.heat[j + n] - 2. * r * self.heat[j]
                + (r - ds) * self.heat[j - n])
                / (ds * ds * r);
            *out = advected + DT * (radial + 4. * diff / (length2 * r * r));
            assert!((-1e-8..=1.00000001).contains(out));
        }
        std::mem::swap(&mut self.heat, &mut self.scratch);
    }
    fn rms(&self) -> f64 {
        sqrt(self.flow.iter().map(|u| u.dot(*u)).sum::<f64>() / self.flow.len() as f64)
    }
}
fn main() {
    let mut args = std::env::args().skip(1);
    let mut input = |default| {
        args.next()
            .map(|s| s.parse::<usize>().unwrap())
            .unwrap_or(default)
    };
    let (k, z, l, steps) = (input(4), input(12), input(6), input(240));
    assert!((2..=5).contains(&k) && (8..=32).contains(&z) && (1..=12).contains(&l) && steps > 0);
    let start = Instant::now();
    let mut shell = Shell::new(k as u8, z, l, 0.12);
    let mut s = 0.;
    let mut t = 0.;
    let mut initial = 0.;
    let mut max_step: f64 = 0.;
    for i in 0..steps {
        let now = Instant::now();
        shell.stokes();
        s += now.elapsed().as_secs_f64();
        if i == 0 {
            initial = shell.rms();
        }
        for u in &shell.flow {
            max_step = max_step.max(u.len() * DT * z as f64);
        }
        let now = Instant::now();
        shell.thermal();
        t += now.elapsed().as_secs_f64();
    }
    let elapsed = start.elapsed().as_secs_f64();
    let speed = DIFFUSIVITY / DEPTH * MYR / 1e3;
    let field_bytes = shell.heat.len() * 40 + shell.modes.len() * shell.mesh.p.len() * 32;
    println!("k={k} radial intervals={z} L={l} points={} Stokes coefficients={} steps={steps} field bytes={field_bytes}",
        shell.heat.len(),shell.modes.len()*MODES);
    println!("RMS {:.3} -> {:.3} mm/year; max step {:.3} radial spacings; Stokes {s:.3} s, heat {t:.3} s, elapsed {elapsed:.3} s",initial*speed,shell.rms()*speed,max_step);
}

#[cfg(test)]
mod tests {
    use super::*;
    #[test]
    fn hydrostatic_conduction_is_stationary() {
        let mut shell = Shell::new(3, 12, 4, 0.);
        let initial = shell.heat.clone();
        shell.stokes();
        assert!(shell.rms() < 1e-9);
        shell.thermal();
        for (a, b) in shell.heat.iter().zip(initial) {
            assert!((a - b).abs() < 1e-12);
        }
    }
    #[test]
    fn buoyancy_does_positive_work_and_boundaries_are_impermeable() {
        let mut shell = Shell::new(3, 12, 4, 0.12);
        shell.stokes();
        let n = shell.mesh.p.len();
        let mut work = 0.;
        for (j, velocity) in shell.flow.iter().enumerate() {
            let k = j / n;
            let r = INNER + k as f64 / shell.levels as f64;
            let ur = velocity.dot(shell.mesh.p[j % n]);
            if k == 0 || k == shell.levels {
                assert!(ur.abs() < 1e-9);
            }
            work += ur * (shell.heat[j] - conductive(r)) * r * r * shell.mesh.area[j % n] as f64;
        }
        assert!(work > 0.);
        let old = shell.flow.clone();
        shell.thermal();
        shell.stokes();
        assert!(shell.rms() > 1e-4);
        assert!(old
            .iter()
            .zip(shell.flow)
            .any(|(&a, b)| (a - b).len() > 1e-4));
    }
    #[test]
    fn manufactured_stokes_response() {
        // Independent strong-form check. Choose r*u_r = F(r)*Y with
        // F = sin(pi*(r-ri)), so F and F'' vanish on both walls.
        // Eliminating pressure from -laplacian(u)+grad(p)=B Y e_r
        // gives B=(r F''''+4 F''')/d - 2 F''/r + (d-2) F/r^3.
        // Project that known load, then measure radial velocity error.
        for degree in [2, 4, 6] {
            let d = (degree * (degree + 1)) as f64;
            let block = Block::new(degree, 128);
            let mut rhs = [0.; MODES];
            for i in 1..128 {
                let r = INNER + i as f64 / 128.;
                let x = PI * (r - INNER);
                let force = (r * PI.powi(4) * sin(x) - 4. * PI.powi(3) * cos(x)) / d
                    + 2. * PI.powi(2) * sin(x) / r
                    + (d - 2.) * sin(x) / (r * r * r);
                for (value, b) in rhs.iter_mut().zip(block.shape[i]) {
                    *value += force * b.f * r * r / 128.;
                }
            }
            let coeff = block.solve(rhs);
            let (mut error, mut reference) = (0., 0.);
            for i in 1..128 {
                let r = INNER + i as f64 / 128.;
                let exact = sin(PI * (r - INNER)) / r;
                let approx = coeff
                    .iter()
                    .zip(block.shape[i])
                    .map(|(c, b)| c * b.f)
                    .sum::<f64>();
                error += (approx - exact).powi(2) * r * r;
                reference += exact * exact * r * r;
            }
            let relative = sqrt(error / reference);
            println!("degree {degree} relative radial L2 error {relative:.6}");
            assert!(relative < 0.03);
        }
    }

    #[test]
    fn basis_is_solenoidal() {
        for i in 0..MODES {
            let d = 12.;
            let r = INNER + 0.37;
            let b = basis(r, d, i);
            let flux = |r| r * r * basis(r, d, i).f;
            let derivative = (flux(r + 1e-6) - flux(r - 1e-6)) / 2e-6;
            assert!((derivative - r * d * b.g).abs() < 1e-7);
        }
    }
}
