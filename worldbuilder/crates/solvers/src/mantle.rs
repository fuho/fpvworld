//! Shared spectral Stokes kernel for the planetary clock and convergence experiment.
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
pub fn benchmark() {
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
            for (i, &shape) in block.shape.iter().enumerate().take(128).skip(1) {
                let r = INNER + i as f64 / 128.;
                let x = PI * (r - INNER);
                let force = (r * PI.powi(4) * sin(x) - 4. * PI.powi(3) * cos(x)) / d
                    + 2. * PI.powi(2) * sin(x) / r
                    + (d - 2.) * sin(x) / (r * r * r);
                for (value, b) in rhs.iter_mut().zip(shape) {
                    *value += force * b.f * r * r / 128.;
                }
            }
            let coeff = block.solve(rhs);
            let (mut error, mut reference) = (0., 0.);
            for (i, &shape) in block.shape.iter().enumerate().take(128).skip(1) {
                let r = INNER + i as f64 / 128.;
                let exact = sin(PI * (r - INNER)) / r;
                let approx = coeff.iter().zip(shape).map(|(c, b)| c * b.f).sum::<f64>();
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

// Production shell. The conserved scalar is the volume integral of dimensionless
// potential temperature over the interior control volumes. The two fixed
// boundary temperatures are reservoirs, excluded from the integral.
pub(crate) struct Mantle {
    shell: Shell,
    volume: Vec<f64>,
    pub ledger: Ledger,
    pub basal: Vec<V>,
    pub anomaly: Vec<f64>,
    pub activity: f64,
    pub core_progress: f64,
    pub inner_core_frac: f64,
    pub sink: Vec<f64>,
    sample: Vec<([usize; 3], [f64; 3])>,
}
#[derive(Clone, Copy, Debug)]
pub struct MantleForcing {
    pub heat_mult: f64,
    pub al26: f64,
    pub uthk: f64,
    pub core_iron_frac: f64,
    pub tides: f64,
    pub eccentricity: f64,
    pub melt_frac: f64,
    pub plate_mobility: f64,
}
impl Default for MantleForcing {
    fn default() -> Self {
        Self {
            heat_mult: 1.0,
            al26: 1.0,
            uthk: 1.0,
            core_iron_frac: 0.32,
            tides: 1.0,
            eccentricity: 0.017,
            melt_frac: 0.0,
            plate_mobility: 1.0,
        }
    }
}
#[derive(Default, Debug, Clone, Copy, serde::Serialize)]
pub struct Ledger {
    pub initial: f64,
    pub heat: f64,
    pub core: f64,
    pub surface: f64,
    pub impacts: f64,
    pub slabs: f64,
    pub radiogenic: f64,
    pub differentiation: f64,
    pub tidal: f64,
    pub remap_correction: f64,
    pub max_relative_error: f64,
    pub steps: u32,
    pub rms_mm_yr: f64,
}
impl Mantle {
    pub fn mesh(&self) -> &Globe {
        &self.shell.mesh
    }
    pub fn new(seed: u64) -> Self {
        let mut shell = Shell::new(3, 12, 5, 0.);
        let n = shell.mesh.p.len();
        let mut volume = vec![0.; shell.heat.len()];
        for k in 1..shell.levels {
            let z = k as f64 / shell.levels as f64;
            for (i, &p) in shell.mesh.p.iter().enumerate() {
                let j = k * n + i;
                shell.heat[j] +=
                    sin(PI * z) * (0.12 + 0.125 * planet_math::noise(seed ^ 0x7ab1, p * 2.7));
                volume[j] =
                    f64::from(shell.mesh.area[i]) * (INNER + z).powi(2) / shell.levels as f64;
            }
        }
        let initial = energy(&shell.heat, &volume);
        // Texture coordinates follow the same E, N and up basis as the globe.
        let sample = (0..32 * 16)
            .map(|i| {
                let lon = ((i % 32) as f64 + 0.5) * 360. / 32. - 180.;
                let lat = ((i / 32) as f64 + 0.5) * 180. / 16. - 90.;
                shell.mesh.locate(V::geo(lat, lon))
            })
            .collect();
        Self {
            shell,
            volume,
            ledger: Ledger {
                initial,
                heat: initial,
                ..Default::default()
            },
            basal: vec![V::default(); n],
            anomaly: vec![0.; n],
            sink: vec![0.; n],
            activity: 1.,
            core_progress: 0.35,
            inner_core_frac: 0.0,
            sample,
        }
    }
    pub fn impact(&mut self, center: V, radius: f64) {
        let s = &mut self.shell;
        let n = s.mesh.p.len();
        for (i, p) in s.mesh.p.iter().enumerate() {
            let d = libm::exp(-2. * (1. - p.dot(center)).max(0.) / radius.powi(2).max(0.001));
            for k in 7..s.levels {
                let j = k * n + i;
                let gain = (1. - s.heat[j]) * d * radius.min(0.6) * (k - 6) as f64 / 5.;
                self.ledger.impacts += self.volume[j] * gain;
                s.heat[j] += gain;
            }
        }
    }
    #[cfg(test)]
    pub fn advance(&mut self, mut dt: f64, age: f64, heat: f64) {
        while dt > 0. {
            let step = dt.min(5.);
            dt -= step;
            self.step(step, age - dt, heat, None);
        }
        self.sink.fill(0.);
    }
    pub fn advance_continuous(&mut self, mut dt: f64, age: f64, forcing: MantleForcing) {
        while dt > 0. {
            let step = dt.min(5.);
            dt -= step;
            self.step(step, age - dt, forcing.heat_mult, Some(forcing));
        }
        self.sink.fill(0.);
    }
    fn step(&mut self, step: f64, age: f64, heat: f64, continuous: Option<MantleForcing>) {
        let s = &mut self.shell;
        let l = &mut self.ledger;
        let n = s.mesh.p.len();
        let dz = 1. / s.levels as f64;
        let dt = DT * step / 5.;
        s.stokes();
        // Characteristic advection with a bounded global volume correction.
        // Record its size separately from all physical heat exchanges.
        for j in n..s.levels * n {
            let (k, i) = (j / n, j % n);
            let back = s.mesh.p[i] * (INNER + k as f64 * dz) - s.flow[j] * dt;
            let z = ((back.len() - INNER) / dz).clamp(0., s.levels as f64);
            let lo = (z as usize).min(s.levels - 1);
            let f = z - lo as f64;
            let (ids, w) = s.mesh.locate(back.unit());
            s.scratch[j] = ids
                .into_iter()
                .zip(w)
                .map(|(id, w)| {
                    let b = lo * n + id;
                    w * (s.heat[b] * (1. - f) + s.heat[b + n] * f)
                })
                .sum::<f64>()
                .clamp(0., 1.);
        }
        let missing = energy(&s.heat, &self.volume) - energy(&s.scratch, &self.volume);
        let capacity = |v: f64| if missing > 0. { 1. - v } else { v };
        let space = s
            .scratch
            .iter()
            .zip(&self.volume)
            .map(|(&v, &w)| capacity(v) * w)
            .sum::<f64>();
        l.remap_correction += missing.abs();
        for j in n..s.levels * n {
            s.scratch[j] += missing * capacity(s.scratch[j]) / space.max(1e-20);
            s.heat[j] = s.scratch[j];
        }
        let (production, diff_rate, tidal_rate, cool_mult) = if let Some(f) = continuous {
            let tau_core = 28.0 / (0.6 + 0.8 * f.melt_frac.clamp(0.0, 1.0));
            let delta_core = (1.0 - self.core_progress) * (1.0 - libm::exp(-step / tau_core));
            self.core_progress = (self.core_progress + delta_core).clamp(0.0, 1.0);
            let iron_scale = (f.core_iron_frac / 0.32).clamp(0.2, 2.5);
            let diff_rate = delta_core * iron_scale * 0.085;
            let al_heat = f.al26 * 0.00018 * libm::exp(-age / 18.0);
            let uthk_heat = f.uthk * 0.000024 * libm::exp(-age / 3200.0);
            let production = step * f.heat_mult.min(4.0) * (al_heat + uthk_heat);
            let tidal_rate =
                step * f.tides * (0.0000012 + 0.000035 * f.eccentricity * f.eccentricity);
            let melt_blend = f.melt_frac.clamp(0.0, 1.0);
            let mob_blend = f.plate_mobility.clamp(0.0, 1.0);
            let solid_cool = 0.62 + 0.38 * mob_blend;
            let cool_mult = if melt_blend > 0.05 {
                solid_cool + (2.8 - solid_cool) * ((melt_blend - 0.05) / 0.95).clamp(0.0, 1.0)
            } else {
                solid_cool
            };
            (production, diff_rate, tidal_rate, cool_mult)
        } else {
            (
                step * heat.min(4.) * 0.000022 * libm::exp(-age / 3700.),
                0.0,
                0.0,
                1.0,
            )
        };
        let lower_cap = s.levels / 2;
        for k in 1..s.levels {
            let r = INNER + k as f64 * dz;
            for i in 0..n {
                let j = k * n + i;
                let a = f64::from(s.mesh.area[i]);
                let vol = self.volume[j];
                let t = s.scratch[j];
                for b in s.mesh.near(i).filter(|&b| b > i) {
                    let h = k * n + b;
                    let exchange = dt * dz * (s.scratch[h] - t) / sqrt(3.);
                    s.heat[j] += exchange / vol;
                    s.heat[h] -= exchange / self.volume[h];
                }
                if k == 1 {
                    let gain = dt * a * (r - 0.5 * dz).powi(2) * (1. - t) / dz;
                    l.core += gain;
                    s.heat[j] += gain / vol;
                }
                let raw_flux = dt
                    * a
                    * (r + 0.5 * dz).powi(2)
                    * (t - if k + 1 == s.levels {
                        0.
                    } else {
                        s.scratch[j + n]
                    })
                    / dz;
                let flux = if k + 1 == s.levels {
                    (raw_flux * cool_mult).min(t * 0.45 * vol)
                } else {
                    raw_flux
                };
                s.heat[j] -= flux / vol;
                if k + 1 == s.levels {
                    l.surface += flux;
                } else {
                    s.heat[j + n] += flux / self.volume[j + n];
                }
                // Local cold input in the upper ~700 km. Sinking below
                // this depth follows the resolved buoyancy-driven flow.
                let debit = if k + 3 >= s.levels {
                    self.sink[i].min(1.) * step * 0.012 * t
                } else {
                    0.
                };
                let gain = production * (1. - t);
                let diff_gain = if k < lower_cap {
                    diff_rate * (1. - t)
                } else {
                    0.
                };
                let tidal_gain = if k < lower_cap {
                    tidal_rate * (1. - t)
                } else {
                    0.
                };
                s.heat[j] += gain + diff_gain + tidal_gain - debit;
                l.slabs += vol * debit;
                l.radiogenic += vol * gain;
                l.differentiation += vol * diff_gain;
                l.tidal += vol * tidal_gain;
            }
        }
        l.heat = energy(&s.heat, &self.volume);
        let expected = l.initial + l.impacts + l.core + l.radiogenic + l.differentiation + l.tidal
            - l.surface
            - l.slabs;
        l.max_relative_error = l
            .max_relative_error
            .max((l.heat - expected).abs() / l.initial);
        l.steps += 1;
        l.rms_mm_yr = s.rms() * DIFFUSIVITY / DEPTH * MYR / 1e3;
        if continuous.is_some() && age > 1500.0 {
            let cool = (1.15 - l.heat / l.initial).clamp(0.0, 1.0);
            let target_inner = ((age - 1500.0) / 3000.0).clamp(0.0, 1.0) * (0.4 + 0.6 * cool);
            self.inner_core_frac = self.inner_core_frac.max(target_inner).min(1.0);
        }
        let top = (s.levels - 1) * n;
        let mean = s.heat[top..top + n].iter().sum::<f64>() / n as f64;
        self.activity =
            heat * (l.heat / l.initial).clamp(0.4, 1.5) * (1. + 0.5 * libm::exp(-age / 1700.));
        for (i, &p) in s.mesh.p.iter().enumerate() {
            self.basal[i] = s.flow[top + i].tangent(p) * (DIFFUSIVITY / DEPTH * MYR / 1e3);
            self.anomaly[i] = (s.heat[top + i] - mean).clamp(-0.4, 0.4);
        }
    }
    pub fn surface(&self, land: &crate::history::Surface) -> Vec<u8> {
        let mut data = Vec::with_capacity(self.sample.len() * 4);
        for &(idx, w) in &self.sample {
            let fields = idx.map(|i| land.field(i));
            for (k, _) in fields[0].iter().enumerate() {
                let x = (0..3).map(|i| w[i] * fields[i][k]).sum::<f64>();
                data.push((255. * x).clamp(0., 255.) as u8);
            }
        }
        data
    }
    pub fn texture(&self) -> Vec<u8> {
        let s = &self.shell;
        let mut data = Vec::with_capacity(32 * 16 * 11);
        for layer in s
            .heat
            .chunks_exact(s.mesh.p.len())
            .skip(1)
            .take(s.levels - 1)
        {
            let mean = layer.iter().sum::<f64>() / layer.len() as f64;
            for &(idx, w) in &self.sample {
                let t = idx
                    .into_iter()
                    .zip(w)
                    .map(|(i, f)| layer[i] * f)
                    .sum::<f64>();
                data.push((128. + (t - mean) * 930.).clamp(0., 255.) as u8);
            }
        }
        data
    }
}
fn energy(t: &[f64], v: &[f64]) -> f64 {
    t.iter().zip(v).map(|(a, b)| a * b).sum()
}
#[test]
fn descending_slab_changes_flow_and_closes_heat_ledger() {
    let mut hot = Mantle::new(12);
    let mut cold = Mantle::new(12);
    for step in 1..=908 {
        cold.sink[32] = 0.5;
        cold.advance(5., step as f64 * 5., 1.);
        hot.advance(5., step as f64 * 5., 1.);
        assert!(cold
            .shell
            .heat
            .iter()
            .all(|x| (-0.00001..=1.00001).contains(x)));
    }
    println!("cold {:?} free {:?}", cold.ledger, hot.ledger);
    assert!(cold.ledger.slabs > 0. && cold.ledger.max_relative_error < 1e-9);
    assert!((cold.basal[32] - hot.basal[32]).len() > 0.01);
}

#[test]
fn continuous_mantle_differentiation_and_closed_ledger() {
    let mut m = Mantle::new(7);
    let forcing_hot = MantleForcing {
        melt_frac: 0.9,
        plate_mobility: 0.0,
        ..Default::default()
    };
    let forcing_solid = MantleForcing {
        melt_frac: 0.0,
        plate_mobility: 1.0,
        ..Default::default()
    };
    for step in 1..=908 {
        let age = step as f64 * 5.0;
        let f = if age < 60.0 {
            forcing_hot
        } else {
            forcing_solid
        };
        m.advance_continuous(5.0, age, f);
        assert!(m
            .shell
            .heat
            .iter()
            .all(|x| (-0.00001..=1.00001).contains(x)));
    }
    assert!(m.core_progress > 0.99, "core_progress={}", m.core_progress);
    assert!(m.inner_core_frac > 0.1, "inner={}", m.inner_core_frac);
    assert!(m.ledger.differentiation > 0.0);
    assert!(m.ledger.tidal > 0.0);
    assert!(
        m.ledger.max_relative_error < 1e-9,
        "err={}",
        m.ledger.max_relative_error
    );
}
