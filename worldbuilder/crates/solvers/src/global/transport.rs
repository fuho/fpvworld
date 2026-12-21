//! Non-diffusive Lagrangian parcel (PIC/FLIP) transport on the fixed icosphere
//! with brittle-over-ductile layered crust (`upper_km`, `lower_km`, `craton`,
//! `felsic`, `strain`, `fracture`). Volumes are in km times steradians
//! (multiply by the planet radius squared to obtain cubic kilometres).
use super::{clean, Plate};
use libm::{cos, exp, floor, sin, sqrt};
use planet_core::{rows, rows2, rows3};
use planet_math::*;
use planet_topology::ico::Globe;

// 1 mm/year = 1 km/Myr. omega carries direction and relative speed.
pub const SPEED: f64 = 52.;
#[derive(Clone, Copy)]
pub struct Spin {
    axis: V,
    s: f64,
    c: f64,
}
impl Spin {
    pub fn new(omega: V, travel: f64) -> Self {
        let angle = omega.len() * travel;
        Self {
            axis: omega.unit(),
            s: sin(angle),
            c: cos(angle),
        }
    }
    pub fn apply(self, p: V) -> V {
        p * self.c + self.axis.cross(p) * self.s + self.axis * (self.axis.dot(p) * (1. - self.c))
    }
}

#[derive(Default, Copy, Clone)]
pub struct Column {
    // Total buoyant crust in excess of a 7 km basaltic layer (upper_km + lower_km).
    pub root: f64,
    // Brittle upper felsic crust (fault-bounded; resists diffuse creep).
    pub upper_km: f64,
    // Ductile lower crust (flows laterally only under hot overthickened orogens).
    pub lower_km: f64,
    // Composition (0.0 mafic basalt -> 1.0 buoyant granitic craton/arc).
    pub felsic: f64,
    // Accumulated brittle orogenic/rift/suture strain (0..3).
    pub strain: f64,
    // Oceanic transform fracture-zone scar (0..1).
    pub fracture: f64,
    // Surface change in metres and a loose sediment tracer.
    pub relief: f64,
    pub soil: f64,
    pub shield: f64,
    pub detail: f64,
    pub age: f64,
    pub base: f64,
    // A material coordinate survives advection cleanly.
    pub origin: V,
    pub weakness: f64,
    pub uplift: f64,
    pub stress: V,
    pub slab: f64,
    // Depleted Archean craton keel maturity (0.0..=1.0).
    pub craton: f64,
}
impl Column {
    pub fn continent(self) -> bool {
        self.root >= 12.
    }
    pub fn ensure_layers(&mut self) {
        if self.upper_km == 0. && self.lower_km == 0. && self.root > 0. {
            self.upper_km = 0.55 * self.root;
            self.lower_km = 0.45 * self.root;
            if self.felsic == 0. {
                self.felsic = (self.root / 26.).clamp(0., 1.);
            }
        }
    }
    pub fn sync_root(&mut self) {
        self.upper_km = self.upper_km.max(0.);
        self.lower_km = self.lower_km.max(0.);
        self.root = self.upper_km + self.lower_km;
    }
    pub fn subsidence(self) -> f64 {
        // Young ocean floor follows half-space cooling. Bound old floor
        // depth as the thermal boundary layer approaches equilibrium.
        let a = self.age;
        if a < 70. {
            350. * sqrt(a)
        } else {
            // Approach a finite plate thickness. Match the young
            // branch and its derivative at the transition.
            let tau = 26.;
            350. * sqrt(70.) + tau * 175. / sqrt(70.) * (1. - exp(-(a - 70.) / tau))
        }
    }
}

#[derive(Clone, Copy)]
struct Parcel {
    pos: V,
    area: f64,
    plate: u8,
    cell: u32,
    tri: u32,
    to: [u32; 3],
    weight: [f64; 3],
    rock: Column,
}

#[derive(Clone, Copy, Default)]
struct Deposit {
    rock: Column,
    area: f64,
    coverage: f64,
    u_mass: f64,
}

#[derive(Clone, Copy, Default)]
struct ExtDelta {
    du_pos: f64,
    du_neg: f64,
    dl_pos: f64,
    dl_neg: f64,
    dc_gain: f64,
    dc_mat: f64,
    dc_loss: f64,
    df_gain: f64,
    df_mat: f64,
    df_loss: f64,
}

#[derive(Clone, Copy, PartialEq, Eq)]
pub enum GridSync {
    None,
    NappeDirty,
    Full,
}

pub struct Transport {
    front: super::front::Front,
    parcels: Vec<Parcel>,
    survivors: Vec<Parcel>,
    last_projected: Vec<Column>,
    last_coverage: Vec<f64>,
    initialized: bool,
    cell_offsets: Vec<u32>,
    cell_counts: Vec<u32>,
    cell_list: Vec<u32>,
    cell_coverage: Vec<f64>,
    nappe_flags: Vec<u8>,
    csr_chunks: Vec<(Vec<Parcel>, f64)>,
    labels: Vec<u8>,
    flux: Vec<f64>,
    lower_flux: Vec<f64>,
    craton_flux: Vec<f64>,
    felsic_flux: Vec<f64>,
    nappe_u_flux: Vec<f64>,
    nappe_l_flux: Vec<f64>,
    nappe_c_flux: Vec<f64>,
    nappe_f_flux: Vec<f64>,
    nappe_hot: Vec<u32>,
    nappe_next: Vec<u32>,
    nappe_touched: Vec<u32>,
    nappe_seen: Vec<u32>,
    nappe_stamp: u32,
    nappe_hot_ready: bool,
    nappe_dirty: Vec<u32>,
    nappe_dirty_seen: Vec<u32>,
    nappe_dirty_stamp: u32,
    snapshot_saved: bool,
    relax_root: Vec<f64>,
    relax_lower: Vec<f64>,
    relax_next_lower: Vec<f64>,
    relax_age_fac: Vec<f64>,
    relax_stiff: Vec<f64>,
    changed_ext: Vec<bool>,
    ext_delta: Vec<ExtDelta>,
    changed_int: Vec<bool>,
    d_int: Vec<Column>,
    // Retained only for API compatibility; always 0.0 (no global volume teleportation).
    pub deep: f64,
    // Strictly local recycled/delaminated/subducted crustal volume (km * steradians).
    pub sunk: f64,
    last: f64,
    dirty: bool,
}

#[inline]
fn argmax3(w: [f64; 3]) -> usize {
    if w[1] > w[0] {
        if w[2] > w[1] {
            2
        } else {
            1
        }
    } else if w[2] > w[0] {
        2
    } else {
        0
    }
}

#[inline]
fn parcel_priority(f: &Column) -> f64 {
    if f.continent() || f.felsic >= 0.25 || f.craton >= 0.15 {
        8.
    } else {
        1. / (1. + f.age.min(200.) * 0.009)
    }
}

#[inline]
fn compute_ext_delta(f: &Column, prev: &Column, area_i: f64, cov_i: f64) -> ExtDelta {
    let d_upper = f.upper_km - prev.upper_km;
    let d_lower = f.lower_km - prev.lower_km;
    let du_pos = if d_upper > 0. {
        d_upper * area_i / cov_i
    } else {
        0.
    };
    let du_neg = if d_upper < 0. && prev.upper_km > 1e-24 {
        (-d_upper / prev.upper_km).clamp(0., 1.)
    } else {
        0.
    };
    let dl_pos = if d_lower > 0. {
        d_lower * area_i / cov_i
    } else {
        0.
    };
    let dl_neg = if d_lower < 0. && prev.lower_km > 1e-24 {
        (-d_lower / prev.lower_km).clamp(0., 1.)
    } else {
        0.
    };
    // Exact adjoint decomposition of upper_km * craton and upper_km * felsic.
    let mut dc_gain = 0.;
    let mut dc_mat = 0.;
    let mut dc_loss = 0.;
    let prev_cv = prev.upper_km * prev.craton;
    let curr_cv = f.upper_km * f.craton;
    let d_cv = curr_cv - prev_cv;
    if d_upper > 0. {
        let added_c = (d_cv / d_upper).clamp(0., 1.);
        dc_gain = added_c;
        let rem = d_cv - d_upper * added_c;
        if rem > 1e-12 && prev.upper_km > 1e-12 {
            dc_mat = (rem / prev.upper_km).clamp(0., 1.);
        } else if rem < -1e-12 && prev_cv > 1e-12 {
            dc_loss = (-rem / prev_cv).clamp(0., 1.);
        }
    } else {
        let scaled_cv = f.upper_km * prev.craton;
        let rem = curr_cv - scaled_cv;
        if rem > 1e-12 && f.upper_km > 1e-12 {
            dc_mat = (rem / f.upper_km).clamp(0., 1.);
        } else if rem < -1e-12 && scaled_cv > 1e-12 {
            dc_loss = (-rem / scaled_cv).clamp(0., 1.);
        }
    }
    let mut df_gain = 0.;
    let mut df_mat = 0.;
    let mut df_loss = 0.;
    let prev_fv = prev.upper_km * prev.felsic;
    let curr_fv = f.upper_km * f.felsic;
    let d_fv = curr_fv - prev_fv;
    if d_upper > 0. {
        let added_f = (d_fv / d_upper).clamp(0., 1.);
        df_gain = added_f;
        let rem = d_fv - d_upper * added_f;
        if rem > 1e-12 && prev.upper_km > 1e-12 {
            df_mat = (rem / prev.upper_km).clamp(0., 1.);
        } else if rem < -1e-12 && prev_fv > 1e-12 {
            df_loss = (-rem / prev_fv).clamp(0., 1.);
        }
    } else {
        let scaled_fv = f.upper_km * prev.felsic;
        let rem = curr_fv - scaled_fv;
        if rem > 1e-12 && f.upper_km > 1e-12 {
            df_mat = (rem / f.upper_km).clamp(0., 1.);
        } else if rem < -1e-12 && scaled_fv > 1e-12 {
            df_loss = (-rem / scaled_fv).clamp(0., 1.);
        }
    }
    ExtDelta {
        du_pos,
        du_neg,
        dl_pos,
        dl_neg,
        dc_gain,
        dc_mat,
        dc_loss,
        df_gain,
        df_mat,
        df_loss,
    }
}

#[inline]
fn is_buoyant(f: &Column) -> bool {
    f.root >= 2.0 || f.felsic >= 0.25 || f.craton >= 0.15
}

#[inline]
fn combine_rock(a: &Column, aa: f64, b: &Column, ab: f64, new_area: f64, shorten: bool) -> Column {
    let sum_a = (aa + ab).max(1e-24);
    let inv_sum = 1. / sum_a;
    let inv_new = 1. / new_area.max(1e-24);
    let upper_km = (aa * a.upper_km + ab * b.upper_km) * inv_new;
    let lower_km = (aa * a.lower_km + ab * b.lower_km) * inv_new;
    let pa = aa * parcel_priority(a);
    let pb = ab * parcel_priority(b);
    let inv_p = 1. / (pa + pb).max(1e-24);
    let pa_c = aa * a.upper_km.max(0.01);
    let pb_c = ab * b.upper_km.max(0.01);
    let inv_pc = 1. / (pa_c + pb_c).max(1e-24);
    let strain_bump = if shorten {
        ((sum_a * inv_new) - 1.).max(0.) * 0.65
    } else {
        0.
    };
    Column {
        root: upper_km + lower_km,
        upper_km,
        lower_km,
        felsic: ((pa * a.felsic + pb * b.felsic) * inv_p).clamp(0., 1.),
        strain: ((pa * a.strain + pb * b.strain) * inv_p + strain_bump).clamp(0., 3.),
        fracture: ((pa * a.fracture + pb * b.fracture) * inv_p).clamp(0., 1.),
        relief: (aa * a.relief + ab * b.relief) * inv_sum,
        soil: (aa * a.soil + ab * b.soil) * inv_sum,
        shield: (aa * a.shield + ab * b.shield) * inv_sum,
        detail: (aa * a.detail + ab * b.detail) * inv_sum,
        age: (pa * a.age + pb * b.age) * inv_p,
        base: (pa * a.base + pb * b.base) * inv_p,
        origin: (a.origin * pa + b.origin * pb).unit(),
        weakness: ((pa * a.weakness + pb * b.weakness) * inv_p + 0.25 * strain_bump).clamp(0., 1.),
        uplift: (pa * a.uplift + pb * b.uplift) * inv_p,
        stress: (a.stress * pa + b.stress * pb) * inv_p,
        slab: (pa * a.slab + pb * b.slab) * inv_p,
        craton: ((pa_c * a.craton + pb_c * b.craton) * inv_pc).clamp(0., 1.),
    }
}

fn transform_fracture(g: &Globe, i: usize, id: u8, labels: &[u8], plates: &[Plate]) -> f64 {
    let mut best = 0.;
    let my_omega = plates[id as usize].omega;
    let p = g.p[i];
    for j in g.near(i) {
        let other = labels[j];
        if other == id || other == 255 || other as usize >= plates.len() {
            continue;
        }
        let rel = my_omega - plates[other as usize].omega;
        let len = rel.len();
        if len <= 1e-6 {
            continue;
        }
        let axis = rel * (1. / len);
        let euler_lat = libm::asin(p.dot(axis).clamp(-1., 1.));
        let (lo, hi) = if id < other { (id, other) } else { (other, id) };
        let pair_key = mix(0x9e37_79b9_7f4a_7c15 ^ ((lo as u64) << 8) ^ hi as u64);
        let pair_phase = rand(pair_key, 0);
        let seg_rad = 0.068;
        let seg_coord = euler_lat / seg_rad + pair_phase;
        let phase = seg_coord - floor(seg_coord);
        let d_tf = phase.min(1. - phase);
        let scar = exp(-(d_tf / 0.12).powi(2));
        if scar > best {
            best = scar;
        }
    }
    best
}

impl Transport {
    pub fn new(n: usize) -> Self {
        Self {
            front: super::front::Front::new(n),
            parcels: Vec::with_capacity(n),
            survivors: Vec::with_capacity(n),
            last_projected: Vec::new(),
            last_coverage: vec![0.; n],
            initialized: false,
            cell_offsets: vec![0; n + 1],
            cell_counts: vec![0; n],
            cell_list: Vec::with_capacity(n),
            cell_coverage: vec![0.; n],
            nappe_flags: vec![0; n],
            csr_chunks: Vec::new(),
            labels: vec![0; n],
            flux: vec![0.; n],
            lower_flux: vec![0.; n],
            craton_flux: vec![0.; n],
            felsic_flux: vec![0.; n],
            nappe_u_flux: vec![0.; n],
            nappe_l_flux: vec![0.; n],
            nappe_c_flux: vec![0.; n],
            nappe_f_flux: vec![0.; n],
            nappe_hot: Vec::with_capacity(256),
            nappe_next: Vec::with_capacity(256),
            nappe_touched: Vec::with_capacity(1024),
            nappe_seen: vec![0; n],
            nappe_stamp: 0,
            nappe_hot_ready: false,
            nappe_dirty: Vec::with_capacity(1024),
            nappe_dirty_seen: vec![0; n],
            nappe_dirty_stamp: 0,
            snapshot_saved: false,
            relax_root: vec![0.; n],
            relax_lower: vec![0.; n],
            relax_next_lower: vec![0.; n],
            relax_age_fac: vec![0.; n],
            relax_stiff: vec![0.; n],
            changed_ext: vec![false; n],
            ext_delta: vec![ExtDelta::default(); n],
            changed_int: vec![false; n],
            d_int: vec![Column::default(); n],
            deep: 0.,
            sunk: 0.,
            last: 0.,
            dirty: true,
        }
    }
    pub fn invalidate(&mut self) {
        self.dirty = true;
    }
    /// Reassign every parcel to its host cell's new plate ID after rifting or suturing.
    pub fn sync_plate_labels(&mut self, labels: &[u8]) {
        if !self.initialized {
            return;
        }
        for m in &mut self.parcels {
            let c = m.cell as usize;
            if c < labels.len() {
                m.plate = labels[c];
            }
        }
        self.dirty = true;
    }
    fn build_csr(&mut self, n: usize) {
        self.cell_counts.fill(0);
        for m in &self.parcels {
            self.cell_counts[m.cell as usize] += 1;
        }
        self.cell_offsets[0] = 0;
        for i in 0..n {
            self.cell_offsets[i + 1] = self.cell_offsets[i] + self.cell_counts[i];
        }
        self.cell_list.resize(self.parcels.len(), 0);
        self.cell_counts.fill(0);
        for (idx, m) in self.parcels.iter().enumerate() {
            let c = m.cell as usize;
            let pos = (self.cell_offsets[c] + self.cell_counts[c]) as usize;
            self.cell_list[pos] = idx as u32;
            self.cell_counts[c] += 1;
        }
    }
    fn sync_grid_deltas_nappe(&mut self, g: &Globe, fields: &[Column], labels: &[u8]) {
        let mut any_ext = false;
        let mut spawned = Vec::new();
        for &iu in &self.nappe_dirty {
            let i = iu as usize;
            let f = fields[i];
            let prev = self.last_projected[i];
            let d_upper = f.upper_km - prev.upper_km;
            let d_lower = f.lower_km - prev.lower_km;
            if d_upper != 0. || d_lower != 0. || f.craton != prev.craton || f.felsic != prev.felsic
            {
                let area_i = g.area[i] as f64;
                let cov_i = self.last_coverage[i];
                if cov_i <= 0. {
                    if d_upper > 0. || d_lower > 0. {
                        let (tri, to, w) = g.locate_hint(g.p[i], u32::MAX);
                        let mut weight = w.map(|x| x.max(0.));
                        let sum = weight.iter().sum::<f64>().max(1e-24);
                        for x in &mut weight {
                            *x /= sum;
                        }
                        let mut r = f;
                        r.upper_km = d_upper.max(0.);
                        r.lower_km = d_lower.max(0.);
                        r.sync_root();
                        spawned.push(Parcel {
                            pos: g.p[i],
                            area: area_i,
                            plate: labels[i],
                            cell: i as u32,
                            tri,
                            to: to.map(|j| j as u32),
                            weight,
                            rock: r,
                        });
                    }
                } else {
                    any_ext = true;
                    self.changed_ext[i] = true;
                    self.ext_delta[i] = compute_ext_delta(&f, &prev, area_i, cov_i);
                }
            }
        }
        if any_ext {
            let changed_ext = &self.changed_ext;
            let ext_delta = &self.ext_delta;
            rows(&mut self.parcels, 4096, |_, chunk| {
                for m in chunk.iter_mut() {
                    let c0 = m.to[0] as usize;
                    let c1 = m.to[1] as usize;
                    let c2 = m.to[2] as usize;
                    if !(changed_ext[c0] || changed_ext[c1] || changed_ext[c2]) {
                        continue;
                    }
                    let mut u_gain = 0.;
                    let mut u_loss = 0.;
                    let mut l_gain = 0.;
                    let mut l_loss = 0.;
                    let mut c_gain = 0.;
                    let mut c_mat = 0.;
                    let mut c_loss = 0.;
                    let mut f_gain = 0.;
                    let mut f_mat = 0.;
                    let mut f_loss = 0.;
                    for k in 0..3 {
                        let c = m.to[k] as usize;
                        if !changed_ext[c] {
                            continue;
                        }
                        let w = m.weight[k];
                        let e = ext_delta[c];
                        let gu = w * e.du_pos;
                        u_gain += gu;
                        u_loss += w * e.du_neg;
                        l_gain += w * e.dl_pos;
                        l_loss += w * e.dl_neg;
                        c_gain += gu * e.dc_gain;
                        c_mat += w * e.dc_mat;
                        c_loss += w * e.dc_loss;
                        f_gain += gu * e.df_gain;
                        f_mat += w * e.df_mat;
                        f_loss += w * e.df_loss;
                    }
                    if u_gain != 0.
                        || u_loss != 0.
                        || l_gain != 0.
                        || l_loss != 0.
                        || c_gain != 0.
                        || c_mat != 0.
                        || c_loss != 0.
                        || f_gain != 0.
                        || f_mat != 0.
                        || f_loss != 0.
                    {
                        let r = &mut m.rock;
                        let kept_u = (r.upper_km * (1. - u_loss.clamp(0., 1.))).max(0.);
                        let new_u = (kept_u + u_gain).max(0.);
                        if new_u > 1e-12 {
                            let kept_c =
                                (r.craton * (1. - c_loss.clamp(0., 1.)) + c_mat).clamp(0., 1.);
                            let kept_f =
                                (r.felsic * (1. - f_loss.clamp(0., 1.)) + f_mat).clamp(0., 1.);
                            r.craton = ((kept_u * kept_c + c_gain) / new_u).clamp(0., 1.);
                            r.felsic = ((kept_u * kept_f + f_gain) / new_u).clamp(0., 1.);
                        } else {
                            r.craton = 0.;
                            r.felsic = 0.;
                        }
                        r.upper_km = new_u;
                        r.lower_km = (r.lower_km * (1. - l_loss.clamp(0., 1.)) + l_gain).max(0.);
                        r.sync_root();
                    }
                }
            });
            for &iu in &self.nappe_dirty {
                self.changed_ext[iu as usize] = false;
            }
        }
        if !spawned.is_empty() {
            self.parcels.extend(spawned);
        }
    }
    fn sync_grid_deltas(&mut self, g: &Globe, fields: &[Column], labels: &[u8]) {
        let n = g.p.len();
        self.changed_ext.fill(false);
        self.changed_int.fill(false);
        let mut any_ext = false;
        let mut any_int = false;
        let mut spawned = Vec::new();
        for i in 0..n {
            let f = fields[i];
            let prev = self.last_projected[i];
            let d_upper = f.upper_km - prev.upper_km;
            let d_lower = f.lower_km - prev.lower_km;
            if d_upper != 0. || d_lower != 0. || f.craton != prev.craton || f.felsic != prev.felsic
            {
                let area_i = g.area[i] as f64;
                let cov_i = self.last_coverage[i];
                if cov_i <= 0. {
                    if d_upper > 0. || d_lower > 0. {
                        let (tri, to, w) = g.locate_hint(g.p[i], u32::MAX);
                        let mut weight = w.map(|x| x.max(0.));
                        let sum = weight.iter().sum::<f64>().max(1e-24);
                        for x in &mut weight {
                            *x /= sum;
                        }
                        let mut r = f;
                        r.upper_km = d_upper.max(0.);
                        r.lower_km = d_lower.max(0.);
                        r.sync_root();
                        spawned.push(Parcel {
                            pos: g.p[i],
                            area: area_i,
                            plate: labels[i],
                            cell: i as u32,
                            tri,
                            to: to.map(|j| j as u32),
                            weight,
                            rock: r,
                        });
                    }
                } else {
                    any_ext = true;
                    self.changed_ext[i] = true;
                    self.ext_delta[i] = compute_ext_delta(&f, &prev, area_i, cov_i);
                }
            }
            let d_strain = f.strain - prev.strain;
            let d_fracture = f.fracture - prev.fracture;
            let d_relief = f.relief - prev.relief;
            let d_soil = f.soil - prev.soil;
            let d_shield = f.shield - prev.shield;
            let d_weakness = f.weakness - prev.weakness;
            let d_uplift = f.uplift - prev.uplift;
            let d_slab = f.slab - prev.slab;
            let d_detail = f.detail - prev.detail;
            let d_age = f.age - prev.age;
            let d_stress = f.stress - prev.stress;
            if d_strain != 0.
                || d_fracture != 0.
                || d_relief != 0.
                || d_soil != 0.
                || d_shield != 0.
                || d_weakness != 0.
                || d_uplift != 0.
                || d_slab != 0.
                || d_detail != 0.
                || d_age != 0.
                || d_stress.dot(d_stress) != 0.
            {
                any_int = true;
                self.changed_int[i] = true;
                self.d_int[i] = Column {
                    strain: d_strain,
                    fracture: d_fracture,
                    relief: d_relief,
                    soil: d_soil,
                    shield: d_shield,
                    weakness: d_weakness,
                    uplift: d_uplift,
                    slab: d_slab,
                    detail: d_detail,
                    age: d_age,
                    stress: d_stress,
                    ..Default::default()
                };
            }
        }
        if any_ext || any_int {
            // Exact adjoint pass using each parcel's projection slots `m.to[0..3]`
            // and `m.weight[0..3]`. Conserves upper_km, lower_km, upper_km*craton,
            // and upper_km*felsic to machine precision.
            let changed_ext = &self.changed_ext;
            let ext_delta = &self.ext_delta;
            let changed_int = &self.changed_int;
            let d_int = &self.d_int;
            rows(&mut self.parcels, 4096, |_, chunk| {
                for m in chunk.iter_mut() {
                    let c0 = m.to[0] as usize;
                    let c1 = m.to[1] as usize;
                    let c2 = m.to[2] as usize;
                    let r = &mut m.rock;
                    if any_ext && (changed_ext[c0] || changed_ext[c1] || changed_ext[c2]) {
                        let mut u_gain = 0.;
                        let mut u_loss = 0.;
                        let mut l_gain = 0.;
                        let mut l_loss = 0.;
                        let mut c_gain = 0.;
                        let mut c_mat = 0.;
                        let mut c_loss = 0.;
                        let mut f_gain = 0.;
                        let mut f_mat = 0.;
                        let mut f_loss = 0.;
                        for k in 0..3 {
                            let c = m.to[k] as usize;
                            if !changed_ext[c] {
                                continue;
                            }
                            let w = m.weight[k];
                            let e = ext_delta[c];
                            let gu = w * e.du_pos;
                            u_gain += gu;
                            u_loss += w * e.du_neg;
                            l_gain += w * e.dl_pos;
                            l_loss += w * e.dl_neg;
                            c_gain += gu * e.dc_gain;
                            c_mat += w * e.dc_mat;
                            c_loss += w * e.dc_loss;
                            f_gain += gu * e.df_gain;
                            f_mat += w * e.df_mat;
                            f_loss += w * e.df_loss;
                        }
                        if u_gain != 0.
                            || u_loss != 0.
                            || l_gain != 0.
                            || l_loss != 0.
                            || c_gain != 0.
                            || c_mat != 0.
                            || c_loss != 0.
                            || f_gain != 0.
                            || f_mat != 0.
                            || f_loss != 0.
                        {
                            let kept_u = (r.upper_km * (1. - u_loss.clamp(0., 1.))).max(0.);
                            let new_u = (kept_u + u_gain).max(0.);
                            if new_u > 1e-12 {
                                let kept_c =
                                    (r.craton * (1. - c_loss.clamp(0., 1.)) + c_mat).clamp(0., 1.);
                                let kept_f =
                                    (r.felsic * (1. - f_loss.clamp(0., 1.)) + f_mat).clamp(0., 1.);
                                r.craton = ((kept_u * kept_c + c_gain) / new_u).clamp(0., 1.);
                                r.felsic = ((kept_u * kept_f + f_gain) / new_u).clamp(0., 1.);
                            } else {
                                r.craton = 0.;
                                r.felsic = 0.;
                            }
                            r.upper_km = new_u;
                            r.lower_km =
                                (r.lower_km * (1. - l_loss.clamp(0., 1.)) + l_gain).max(0.);
                            r.sync_root();
                        }
                    }
                    if any_int && (changed_int[c0] || changed_int[c1] || changed_int[c2]) {
                        let mut dst = 0.;
                        let mut dfr = 0.;
                        let mut drel = 0.;
                        let mut dsoil = 0.;
                        let mut dsh = 0.;
                        let mut dwk = 0.;
                        let mut dup = 0.;
                        let mut dsl = 0.;
                        let mut ddet = 0.;
                        let mut dage = 0.;
                        let mut dstr = V::default();
                        for k in 0..3 {
                            let c = m.to[k] as usize;
                            if !changed_int[c] {
                                continue;
                            }
                            let w = m.weight[k];
                            let d = d_int[c];
                            dst += w * d.strain;
                            dfr += w * d.fracture;
                            drel += w * d.relief;
                            dsoil += w * d.soil;
                            dsh += w * d.shield;
                            dwk += w * d.weakness;
                            dup += w * d.uplift;
                            dsl += w * d.slab;
                            ddet += w * d.detail;
                            dage += w * d.age;
                            dstr = dstr + d.stress * w;
                        }
                        if dst != 0. {
                            r.strain = (r.strain + dst).clamp(0., 3.);
                        }
                        if dfr != 0. {
                            r.fracture = (r.fracture + dfr).clamp(0., 1.);
                        }
                        if drel != 0. {
                            r.relief += drel;
                        }
                        if dsoil != 0. {
                            r.soil = (r.soil + dsoil).max(0.);
                        }
                        if dsh != 0. {
                            r.shield = (r.shield + dsh).clamp(0., 1.);
                        }
                        if dwk != 0. {
                            r.weakness = (r.weakness + dwk).clamp(0., 1.);
                        }
                        if dup != 0. {
                            r.uplift = (r.uplift + dup).clamp(-2., 3.);
                        }
                        if dsl != 0. {
                            r.slab = (r.slab + dsl).max(0.);
                        }
                        if ddet != 0. {
                            r.detail += ddet;
                        }
                        if dage != 0. {
                            r.age = (r.age + dage).max(0.);
                        }
                        if dstr.dot(dstr) != 0. {
                            r.stress = r.stress + dstr;
                        }
                    }
                }
            });
            if any_ext {
                // Keep `changed_ext` all-false for subsequent sparse `sync_grid_deltas_nappe`.
                self.changed_ext.fill(false);
            }
        }
        if !spawned.is_empty() {
            self.parcels.extend(spawned);
        }
    }
    #[cfg(test)]
    pub fn advance(
        &mut self,
        g: &Globe,
        fields: &mut [Column],
        labels: &mut [u8],
        plates: &[Plate],
        dt: f64,
        travel: f64,
    ) {
        self.advance_step(g, fields, labels, plates, dt, travel, GridSync::Full, true);
    }
    #[allow(clippy::too_many_arguments)]
    pub fn advance_step(
        &mut self,
        g: &Globe,
        fields: &mut [Column],
        labels: &mut [u8],
        plates: &[Plate],
        dt: f64,
        travel: f64,
        sync: GridSync,
        save_snapshot: bool,
    ) {
        if travel == 0. {
            return;
        }
        let n = g.p.len();
        if !self.initialized || sync == GridSync::Full {
            for f in fields.iter_mut() {
                f.ensure_layers();
                f.sync_root();
            }
        }
        let spins: Vec<_> = plates.iter().map(|p| Spin::new(p.omega, travel)).collect();
        self.dirty = false;
        self.last = travel;

        if !self.initialized {
            self.parcels.clear();
            self.parcels.reserve(n);
            for (i, &f) in fields.iter().enumerate() {
                self.parcels.push(Parcel {
                    pos: g.p[i],
                    area: g.area[i] as f64,
                    plate: labels[i],
                    cell: i as u32,
                    tri: u32::MAX,
                    to: [i as u32; 3],
                    weight: [1., 0., 0.],
                    rock: f,
                });
            }
            self.last_projected = fields.to_vec();
            self.snapshot_saved = true;
            for i in 0..n {
                self.last_coverage[i] = g.area[i] as f64;
            }
            self.initialized = true;
        } else {
            match sync {
                GridSync::Full => {
                    let _p = crate::prof::scope("transport.sync_grid_deltas");
                    self.sync_grid_deltas(g, fields, labels);
                }
                GridSync::NappeDirty => {
                    let _p = crate::prof::scope("transport.sync_grid_deltas");
                    self.sync_grid_deltas_nappe(g, fields, labels);
                }
                GridSync::None => {}
            }
        }

        // Pure rigid-body parcel rotation (zero Eulerian remap diffusion).
        let _prof_rot = crate::prof::scope("transport.rotate_locate");
        let strain_decay = exp(-dt / 650.);
        rows(&mut self.parcels, 2048, |_, chunk| {
            for m in chunk.iter_mut() {
                let spin = spins[m.plate as usize];
                m.pos = spin.apply(m.pos).unit();
                m.rock.stress = spin.apply(m.rock.stress);
                m.rock.age += dt;
                m.rock.strain *= strain_decay;
                let (tri, to, w) = g.locate_hint(m.pos, m.tri);
                m.tri = tri;
                let mut weight = w.map(|x| x.max(0.));
                let sum = weight.iter().sum::<f64>().max(1e-24);
                for x in &mut weight {
                    *x /= sum;
                }
                m.to = to.map(|j| j as u32);
                m.weight = weight;
                m.cell = to[argmax3(weight)] as u32;
            }
        });

        // Sub-cell plate front advancement and parallel CSR 1-ring label gather.
        // The CSR built here is reused directly by `csr_merge` (parcels are unchanged).
        drop(_prof_rot);
        let _prof_fc = crate::prof::scope("transport.front_clean");
        self.build_csr(n);
        self.front.advance(g, labels, fields, &spins);
        {
            let parcels = &self.parcels;
            let cell_offsets = &self.cell_offsets;
            let cell_list = &self.cell_list;
            rows2(
                &mut self.cell_coverage,
                &mut self.labels,
                2048,
                |row, cov_chunk, lbl_chunk| {
                    let base = row * 2048;
                    for col in 0..cov_chunk.len() {
                        let i = base + col;
                        let mut cov = 0.;
                        let mut best_w = 0.;
                        let mut best_id = 0u8;
                        for c in std::iter::once(i).chain(g.near(i)) {
                            let start = cell_offsets[c] as usize;
                            let end = cell_offsets[c + 1] as usize;
                            for &pi in &cell_list[start..end] {
                                let m = &parcels[pi as usize];
                                if m.to[0] as usize != i
                                    && m.to[1] as usize != i
                                    && m.to[2] as usize != i
                                {
                                    continue;
                                }
                                let p = parcel_priority(&m.rock);
                                for k in 0..3 {
                                    if m.to[k] as usize != i {
                                        continue;
                                    }
                                    let a = m.area * m.weight[k];
                                    let w = a * p;
                                    cov += a;
                                    if w > best_w {
                                        best_w = w;
                                        best_id = m.plate;
                                    }
                                }
                            }
                        }
                        cov_chunk[col] = cov;
                        lbl_chunk[col] = if cov <= 0. { 255 } else { best_id };
                    }
                },
            );
        }
        let mut gaps = Vec::new();
        for (i, &id) in self.labels.iter().enumerate() {
            if id == 255 {
                gaps.push(i);
            }
        }
        self.front.resolve(&mut self.labels);
        gaps.retain(|&i| self.labels[i] == 255);
        while !gaps.is_empty() {
            let mut found = Vec::new();
            gaps.retain(|&i| {
                if let Some(j) = g
                    .near(i)
                    .filter(|&j| self.labels[j] != 255)
                    .max_by(|&a, &b| g.p[i].dot(g.p[a]).total_cmp(&g.p[i].dot(g.p[b])))
                {
                    found.push((i, self.labels[j]));
                    false
                } else {
                    true
                }
            });
            for (i, id) in found {
                self.labels[i] = id;
            }
        }
        clean(g, &mut self.labels, labels);

        // Deterministic local boundary physics: subduction, terrane accretion,
        // conservative collisional thickening, and ridge-transform spawning.
        drop(_prof_fc);
        let _prof_csr = crate::prof::scope("transport.csr_merge");
        self.survivors.clear();
        const CSR_CHUNK: usize = 4096;
        let n_chunks = n.div_ceil(CSR_CHUNK);
        self.csr_chunks.resize_with(n_chunks, || (Vec::new(), 0.));
        {
            let parcels = &self.parcels;
            let cell_offsets = &self.cell_offsets;
            let cell_list = &self.cell_list;
            let cell_coverage = &self.cell_coverage;
            let front = &self.front;
            let labels_ref: &[u8] = labels;
            rows(&mut self.csr_chunks, 1, |ci, slot| {
                let (out, local_sunk) = &mut slot[0];
                out.clear();
                *local_sunk = 0.;
                let lo = ci * CSR_CHUNK;
                let hi = (lo + CSR_CHUNK).min(n);
                let mut local_cont: Vec<Parcel> = Vec::with_capacity(8);
                let mut local_ocn: Vec<Parcel> = Vec::with_capacity(8);
                for i in lo..hi {
                    let start = cell_offsets[i] as usize;
                    let end = cell_offsets[i + 1] as usize;
                    let host_id = labels_ref[i];
                    let area_i = g.area[i] as f64;
                    let cov = cell_coverage[i];
                    let count = end - start;

                    // Fast paths for rigid interior cells (single or pair of same-plate parcels
                    // with full coverage): skip neighbor scan, temporary Vecs, and spawn check.
                    if count == 1 && cov >= 0.96 * area_i {
                        let m = parcels[cell_list[start] as usize];
                        if m.plate == host_id {
                            out.push(m);
                            continue;
                        }
                    } else if count == 2 && cov >= 0.96 * area_i {
                        let m0 = parcels[cell_list[start] as usize];
                        let m1 = parcels[cell_list[start + 1] as usize];
                        if m0.plate == host_id && m1.plate == host_id {
                            if !is_buoyant(&m0.rock) && is_buoyant(&m1.rock) {
                                out.push(m1);
                                out.push(m0);
                            } else {
                                out.push(m0);
                                out.push(m1);
                            }
                            continue;
                        }
                    }

                    let mut has_owner_cont = false;
                    let mut best_owner_prio = 0.;
                    let mut multi_plate = false;
                    for &pi in &cell_list[start..end] {
                        let m = &parcels[pi as usize];
                        if m.plate == host_id {
                            if is_buoyant(&m.rock) {
                                has_owner_cont = true;
                            }
                            let pr = parcel_priority(&m.rock);
                            if pr > best_owner_prio {
                                best_owner_prio = pr;
                            }
                        } else {
                            multi_plate = true;
                        }
                    }

                    local_cont.clear();
                    local_ocn.clear();
                    for &pi in &cell_list[start..end] {
                        let mut m = parcels[pi as usize];
                        let buoyant = is_buoyant(&m.rock);
                        if m.plate != host_id {
                            let pr = parcel_priority(&m.rock);
                            // Only mafic oceanic lithosphere subducts; buoyant proto-cratons, arcs,
                            // and microcontinents survive and accrete onto overriding margins.
                            if !buoyant
                                && (cov > 1.05 * area_i || has_owner_cont || best_owner_prio >= pr)
                            {
                                if m.rock.root > 0. {
                                    *local_sunk += m.area * m.rock.root;
                                }
                                continue;
                            }
                            // Terrane accretion: buoyant arcs & microcontinents weld onto overriding continents.
                            if buoyant
                                && m.rock.root < 24.
                                && m.rock.craton < 0.45
                                && has_owner_cont
                            {
                                m.plate = host_id;
                                m.rock.strain = (m.rock.strain + 0.55).min(3.);
                                m.rock.weakness = (m.rock.weakness + 0.40).min(1.);
                            }
                        }
                        if buoyant {
                            local_cont.push(m);
                        } else {
                            local_ocn.push(m);
                        }
                    }

                    let count_here = local_cont.len() + local_ocn.len();
                    let sum_area: f64 = local_cont.iter().chain(&local_ocn).map(|m| m.area).sum();
                    let consolidate = count_here > 2 || (multi_plate && sum_area > 1.48 * area_i);
                    if consolidate {
                        if !local_cont.is_empty() {
                            let mut acc = local_cont[0];
                            let mut total_a = acc.area;
                            for m in &local_cont[1..] {
                                total_a += m.area;
                                // Only compress/thicken crust at genuine multi-plate collisions.
                                // Rigid-interior consolidation preserves exact area and thickness.
                                let target_a = if multi_plate {
                                    total_a.min(area_i)
                                } else {
                                    total_a
                                };
                                let shorten = multi_plate && total_a > area_i * 1.001;
                                acc.pos = (acc.pos * acc.area + m.pos * m.area).unit();
                                acc.rock = combine_rock(
                                    &acc.rock, acc.area, &m.rock, m.area, target_a, shorten,
                                );
                                if m.area > acc.area {
                                    acc.plate = m.plate;
                                }
                                acc.area = target_a;
                            }
                            if local_cont.len() > 1 {
                                let (tri, to, w) = g.locate_hint(acc.pos, acc.tri);
                                acc.tri = tri;
                                let mut weight = w.map(|x| x.max(0.));
                                let sum = weight.iter().sum::<f64>().max(1e-24);
                                for x in &mut weight {
                                    *x /= sum;
                                }
                                acc.to = to.map(|j| j as u32);
                                acc.weight = weight;
                                acc.cell = to[argmax3(weight)] as u32;
                            }
                            out.push(acc);
                        }
                        if !local_ocn.is_empty() {
                            let mut acc = local_ocn[0];
                            let mut total_a = acc.area;
                            for m in &local_ocn[1..] {
                                total_a += m.area;
                                let target_a = if multi_plate {
                                    total_a.min(area_i)
                                } else {
                                    total_a
                                };
                                // Keep oceanic crust thin: any trace crust merged during basin closure is subducted locally.
                                let pre_vol = acc.area * acc.rock.root + m.area * m.rock.root;
                                let new_rock = combine_rock(
                                    &acc.rock, acc.area, &m.rock, m.area, target_a, false,
                                );
                                if new_rock.root > 0. {
                                    let post_vol = target_a * new_rock.root;
                                    if pre_vol > post_vol {
                                        *local_sunk += pre_vol - post_vol;
                                    }
                                }
                                acc.pos = (acc.pos * acc.area + m.pos * m.area).unit();
                                acc.rock = new_rock;
                                if m.area > acc.area || m.plate == host_id {
                                    acc.plate = m.plate;
                                }
                                acc.area = target_a;
                            }
                            if local_ocn.len() > 1 {
                                let (tri, to, w) = g.locate_hint(acc.pos, acc.tri);
                                acc.tri = tri;
                                let mut weight = w.map(|x| x.max(0.));
                                let sum = weight.iter().sum::<f64>().max(1e-24);
                                for x in &mut weight {
                                    *x /= sum;
                                }
                                acc.to = to.map(|j| j as u32);
                                acc.weight = weight;
                                acc.cell = to[argmax3(weight)] as u32;
                            }
                            out.push(acc);
                        }
                    } else {
                        out.extend_from_slice(&local_cont);
                        out.extend_from_slice(&local_ocn);
                    }

                    // Spreading gap spawning with Euler small-circle ridge-transform fracture scars.
                    // Defer plate-border neighbor scan until coverage actually drops below 0.55.
                    if cov < 0.96 * area_i
                        && ((cov < 0.55 * area_i && g.near(i).any(|j| labels_ref[j] != host_id))
                            || front.opening(i))
                    {
                        let spawn_area = (area_i - cov).max(0.05 * area_i);
                        let fracture = transform_fracture(g, i, host_id, labels_ref, plates);
                        out.push(Parcel {
                            pos: g.p[i],
                            area: spawn_area,
                            plate: host_id,
                            cell: i as u32,
                            tri: u32::MAX,
                            to: [i as u32; 3],
                            weight: [1., 0., 0.],
                            rock: Column {
                                origin: g.p[i],
                                fracture,
                                ..Default::default()
                            },
                        });
                    }
                }
            });
        }
        for (buf, sunk) in &self.csr_chunks {
            self.survivors.extend_from_slice(buf);
            self.sunk += *sunk;
        }
        std::mem::swap(&mut self.parcels, &mut self.survivors);

        // Read-only conservative projection back to the icosphere grid via CSR 1-ring gather.
        // Every post-merge parcel satisfies `m.cell in m.to[0..3]`, so scanning `i` and its 1-ring
        // finds every contributing parcel with zero scatter contention and drops the 32 MB `dest`.
        drop(_prof_csr);
        let _prof_proj = crate::prof::scope("transport.project");
        self.build_csr(n);
        {
            let parcels = &self.parcels;
            let cell_offsets = &self.cell_offsets;
            let cell_list = &self.cell_list;
            rows3(
                fields,
                &mut self.last_coverage,
                &mut self.nappe_flags,
                2048,
                |row, f_chunk, cov_chunk, flag_chunk| {
                    let base = row * 2048;
                    for col in 0..f_chunk.len() {
                        let i = base + col;
                        let mut d = Deposit::default();
                        for c in std::iter::once(i).chain(g.near(i)) {
                            let start = cell_offsets[c] as usize;
                            let end = cell_offsets[c + 1] as usize;
                            for &pi in &cell_list[start..end] {
                                let m = &parcels[pi as usize];
                                if m.to[0] as usize != i
                                    && m.to[1] as usize != i
                                    && m.to[2] as usize != i
                                {
                                    continue;
                                }
                                let f = &m.rock;
                                let p = parcel_priority(f);
                                for k in 0..3 {
                                    if m.to[k] as usize != i {
                                        continue;
                                    }
                                    let a = m.area * m.weight[k];
                                    let um = a * f.upper_km;
                                    d.coverage += a;
                                    d.u_mass += um;
                                    d.rock.upper_km += um;
                                    d.rock.lower_km += a * f.lower_km;
                                    d.rock.relief += a * f.relief;
                                    d.rock.soil += a * f.soil;
                                    d.rock.shield += a * f.shield;
                                    d.rock.detail += a * f.detail;
                                    let w = a * p;
                                    d.area += w;
                                    d.rock.age += w * f.age;
                                    d.rock.base += w * f.base;
                                    d.rock.origin = d.rock.origin + f.origin * w;
                                    d.rock.weakness += w * f.weakness;
                                    d.rock.uplift += w * f.uplift;
                                    d.rock.stress = d.rock.stress + f.stress * w;
                                    d.rock.slab += w * f.slab;
                                    d.rock.craton += um * f.craton;
                                    d.rock.felsic += um * f.felsic;
                                    d.rock.strain += w * f.strain;
                                    d.rock.fracture += w * f.fracture;
                                }
                            }
                        }
                        cov_chunk[col] = d.coverage;
                        if d.area <= 0. || d.coverage <= 0. {
                            f_chunk[col] = Column {
                                origin: g.p[i],
                                ..Default::default()
                            };
                            flag_chunk[col] = 0;
                            continue;
                        }
                        let area_i = g.area[i] as f64;
                        let inv = 1. / d.area;
                        let inv_cov = 1. / d.coverage;
                        let inv_u = if d.u_mass > 1e-12 { 1. / d.u_mass } else { 0. };
                        let upper_km = d.rock.upper_km / area_i;
                        let lower_km = d.rock.lower_km / area_i;
                        let root = upper_km + lower_km;
                        f_chunk[col] = Column {
                            root,
                            upper_km,
                            lower_km,
                            felsic: (d.rock.felsic * inv_u).clamp(0., 1.),
                            strain: (d.rock.strain * inv).clamp(0., 3.),
                            fracture: (d.rock.fracture * inv).clamp(0., 1.),
                            relief: d.rock.relief * inv_cov,
                            soil: d.rock.soil * inv_cov,
                            shield: d.rock.shield * inv_cov,
                            detail: d.rock.detail * inv_cov,
                            age: d.rock.age * inv,
                            base: d.rock.base * inv,
                            origin: d.rock.origin.unit(),
                            weakness: (d.rock.weakness * inv).clamp(0., 1.),
                            uplift: d.rock.uplift * inv,
                            stress: d.rock.stress.tangent(g.p[i]) * inv,
                            slab: d.rock.slab * inv,
                            craton: (d.rock.craton * inv_u).clamp(0., 1.),
                        };
                        flag_chunk[col] = u8::from(root > 46.);
                    }
                },
            );
        }
        self.nappe_hot.clear();
        for (i, &flag) in self.nappe_flags.iter().enumerate() {
            if flag != 0 {
                self.nappe_hot.push(i as u32);
            }
        }
        self.nappe_hot_ready = true;
        if save_snapshot {
            self.last_projected.clear();
            self.last_projected.extend_from_slice(fields);
            self.snapshot_saved = true;
        } else {
            self.snapshot_saved = false;
        }
    }

    /// Stretch a finite-width belt along resolved divergent contacts.
    /// Cold Archean craton keels resist extension; mass transfers strictly
    /// onto immediate rift shoulders with zero volume loss.
    pub fn stretch(
        &mut self,
        g: &Globe,
        fields: &mut [Column],
        labels: &[u8],
        plates: &[Plate],
        travel: f64,
        radius: f64,
    ) {
        if travel == 0. {
            return;
        }
        for f in fields.iter_mut() {
            f.ensure_layers();
            f.sync_root();
        }
        let width = 380.;
        self.flux.fill(0.);
        self.lower_flux.fill(0.);
        self.craton_flux.fill(0.);
        self.felsic_flux.fill(0.);
        for i in 0..fields.len() {
            if !fields[i].continent() {
                continue;
            }
            let id = labels[i];
            let mut opening = 0.;
            let mut away = V::default();
            for j in g.near(i) {
                let other = labels[j];
                if other == id {
                    continue;
                }
                let dir = (g.p[j] - g.p[i]).unit();
                let rel = (plates[other as usize].omega - plates[id as usize].omega).cross(g.p[i]);
                let rate = rel.dot(dir);
                if rate > opening {
                    opening = rate;
                    away = -dir;
                }
            }
            if opening == 0. {
                continue;
            }
            let weight = |j: usize| {
                if labels[j] == id {
                    (g.p[j] - g.p[i]).unit().dot(away).max(0.)
                } else {
                    0.
                }
            };
            let sum = g.near(i).map(weight).sum::<f64>();
            if sum <= 0. {
                continue;
            }
            let stiffness = 1. - 0.72 * fields[i].craton.clamp(0., 1.);
            let strain = 0.5 * opening * travel * radius / width * stiffness;
            let lost = 1. - exp(-strain);
            let area_i = g.area[i] as f64;
            let amount_u = lost * fields[i].upper_km * area_i;
            let amount_l = lost * fields[i].lower_km * area_i;
            let c_u = amount_u * fields[i].craton;
            let f_u = amount_u * fields[i].felsic;
            self.flux[i] -= amount_u;
            self.lower_flux[i] -= amount_l;
            self.craton_flux[i] -= c_u;
            self.felsic_flux[i] -= f_u;
            fields[i].age *= 1. - lost;
            fields[i].weakness = (fields[i].weakness + lost).min(1.);
            fields[i].strain = (fields[i].strain + lost * 1.4).min(3.);
            for j in g.near(i) {
                let w = weight(j) / sum;
                self.flux[j] += amount_u * w;
                self.lower_flux[j] += amount_l * w;
                self.craton_flux[j] += c_u * w;
                self.felsic_flux[j] += f_u * w;
            }
        }
        for (i, f) in fields.iter_mut().enumerate() {
            let inv = 1. / g.area[i] as f64;
            let old_u = f.upper_km;
            let new_u = (old_u + self.flux[i] * inv).max(0.);
            if new_u > 1e-9 {
                f.craton = ((old_u * f.craton + self.craton_flux[i] * inv) / new_u).clamp(0., 1.);
                f.felsic = ((old_u * f.felsic + self.felsic_flux[i] * inv) / new_u).clamp(0., 1.);
            }
            f.upper_km = new_u;
            f.lower_km = (f.lower_km + self.lower_flux[i] * inv).max(0.);
            f.sync_root();
        }
    }

    /// Fold-and-thrust nappe lateral escape for extreme collisional stacks (> 46 km).
    /// O(hot_cells) using dedicated always-clean flux buffers and stamp-deduplicated
    /// touched lists. Strictly conserves upper+lower, craton, and felsic volume.
    pub fn relax_nappes(&mut self, g: &Globe, fields: &mut [Column]) -> bool {
        if !self.nappe_hot_ready {
            self.nappe_hot.clear();
            for (i, f) in fields.iter().enumerate() {
                if f.root > 46. {
                    self.nappe_hot.push(i as u32);
                }
            }
        }
        self.nappe_hot_ready = false;
        self.nappe_dirty.clear();
        if self.nappe_hot.is_empty() {
            return false;
        }
        self.nappe_dirty_stamp = self.nappe_dirty_stamp.wrapping_add(1);
        if self.nappe_dirty_stamp == 0 {
            self.nappe_dirty_seen.fill(0);
            self.nappe_dirty_stamp = 1;
        }
        let dirty_stamp = self.nappe_dirty_stamp;
        for _ in 0..6 {
            if self.nappe_hot.is_empty() {
                break;
            }
            self.nappe_stamp = self.nappe_stamp.wrapping_add(1);
            if self.nappe_stamp == 0 {
                self.nappe_seen.fill(0);
                self.nappe_stamp = 1;
            }
            let stamp = self.nappe_stamp;
            self.nappe_touched.clear();
            self.nappe_next.clear();
            for &iu in &self.nappe_hot {
                let i = iu as usize;
                let f = fields[i];
                if f.root <= 46. {
                    continue;
                }
                let excess = f.root - 46.;
                let u_frac = f.upper_km / f.root.max(1e-24);
                let l_frac = 1. - u_frac;
                let mut nbs = [(0usize, 0.0f64); 8];
                let mut nb_len = 0usize;
                let mut has_land_nb = false;
                for j in g.near(i) {
                    let rj = fields[j].root;
                    if rj >= 6.0 {
                        has_land_nb = true;
                    }
                    nbs[nb_len] = (j, rj);
                    nb_len += 1;
                }
                let mut w_sum = 0.;
                for &(.., rj) in &nbs[..nb_len] {
                    w_sum +=
                        (f.root - rj).max(0.1) * if !has_land_nb || rj >= 6.0 { 1.0 } else { 0.35 };
                }
                if w_sum <= 0. {
                    continue;
                }
                if self.nappe_seen[i] != stamp {
                    self.nappe_seen[i] = stamp;
                    self.nappe_touched.push(iu);
                }
                let give = excess * 0.72 * g.area[i] as f64;
                let give_u = give * u_frac;
                let give_c = give_u * f.craton;
                let give_f = give_u * f.felsic;
                self.nappe_u_flux[i] -= give_u;
                self.nappe_c_flux[i] -= give_c;
                self.nappe_f_flux[i] -= give_f;
                self.nappe_l_flux[i] -= give * l_frac;
                for &(j, rj) in &nbs[..nb_len] {
                    if self.nappe_seen[j] != stamp {
                        self.nappe_seen[j] = stamp;
                        self.nappe_touched.push(j as u32);
                    }
                    let w = (f.root - rj).max(0.1)
                        * if !has_land_nb || rj >= 6.0 { 1.0 } else { 0.35 }
                        / w_sum;
                    self.nappe_u_flux[j] += give_u * w;
                    self.nappe_c_flux[j] += give_c * w;
                    self.nappe_f_flux[j] += give_f * w;
                    self.nappe_l_flux[j] += give * l_frac * w;
                }
            }
            if self.nappe_touched.is_empty() {
                break;
            }
            for &iu in &self.nappe_touched {
                let i = iu as usize;
                if self.nappe_dirty_seen[i] != dirty_stamp {
                    self.nappe_dirty_seen[i] = dirty_stamp;
                    self.nappe_dirty.push(iu);
                    if self.initialized && !self.snapshot_saved {
                        self.last_projected[i] = fields[i];
                    }
                }
                let du = self.nappe_u_flux[i];
                let dl = self.nappe_l_flux[i];
                let dc = self.nappe_c_flux[i];
                let df = self.nappe_f_flux[i];
                self.nappe_u_flux[i] = 0.;
                self.nappe_l_flux[i] = 0.;
                self.nappe_c_flux[i] = 0.;
                self.nappe_f_flux[i] = 0.;
                let f = &mut fields[i];
                let inv = 1. / g.area[i] as f64;
                let old_u = f.upper_km;
                let new_u = (old_u + du * inv).max(0.);
                if new_u > 1e-9 {
                    f.craton = ((old_u * f.craton + dc * inv) / new_u).clamp(0., 1.);
                    f.felsic = ((old_u * f.felsic + df * inv) / new_u).clamp(0., 1.);
                }
                f.upper_km = new_u;
                f.lower_km = (f.lower_km + dl * inv).max(0.);
                f.sync_root();
                if f.root > 46. {
                    self.nappe_next.push(iu);
                }
            }
            std::mem::swap(&mut self.nappe_hot, &mut self.nappe_next);
        }
        !self.nappe_dirty.is_empty()
    }

    /// Brittle-over-ductile lower-crustal relaxation. Brittle `upper_km` never
    /// diffuses here. Global `self.deep` volume teleportation is removed:
    /// eclogitized lower crust above 58 km detaches strictly locally into the mantle.
    pub fn relax(&mut self, g: &Globe, fields: &mut [Column], _arc: &[f32], radius: f64, dt: f64) {
        self.deep = 0.;
        if dt <= 0. {
            return;
        }
        let n = fields.len();
        let mut any_hot = false;
        for (i, f) in fields.iter_mut().enumerate() {
            f.ensure_layers();
            f.sync_root();
            let stiff = 1. - 0.85 * f.craton.clamp(0., 1.);
            self.relax_root[i] = f.root;
            self.relax_lower[i] = f.lower_km;
            self.relax_age_fac[i] = (f.age / 40.).clamp(0.04, 1.);
            self.relax_stiff[i] = stiff;
            if f.root > 34. && f.lower_km > 0. && stiff > 0.01 {
                any_hot = true;
            }
        }
        let spacing2 = 4. * std::f64::consts::PI * radius * radius / n as f64;
        let rate = dt * 9500. / spacing2;
        let steps = (libm::ceil(rate) as usize).clamp(1, 24);
        let fraction = (rate / steps as f64).min(1.) / 7.;
        // Phase 1: lateral ductile lower-crustal flow under hot overthickened orogens (> 34 km).
        // Brittle upper crust stays locked below 46 km so cratons and coastlines remain razor-sharp.
        // Deterministic parallel-gather via `rows`: transfer(j -> i) at i is bit-identical to
        // transfer(i -> j) at j, guaranteeing exact 1-thread == parallel parity and ~1e-16 conservation.
        if any_hot {
            for _ in 0..steps {
                {
                    let root = &self.relax_root;
                    let lower = &self.relax_lower;
                    let age_fac = &self.relax_age_fac;
                    let stiff = &self.relax_stiff;
                    rows(&mut self.relax_next_lower, 2048, |row, chunk| {
                        let base = row * 2048;
                        for (col, out) in chunk.iter_mut().enumerate() {
                            let i = base + col;
                            let root_i = root[i];
                            let lower_i = lower[i];
                            let stiff_i = stiff[i];
                            let age_i = age_fac[i];
                            let area_i = g.area[i] as f64;
                            let mut df = 0.;
                            if root_i > 34. && lower_i > 0. && stiff_i > 0.01 {
                                let excess_i = (root_i - 34.).min(lower_i);
                                for j in g.near(i) {
                                    let mobility = (root[j] / 12.).clamp(0., 1.).powi(2)
                                        * age_fac[j]
                                        * stiff_i;
                                    let transfer = excess_i.min((root_i - root[j]).max(0.))
                                        * area_i
                                        * fraction
                                        * mobility;
                                    df -= transfer;
                                }
                            }
                            let mob_to_i = (root_i / 12.).clamp(0., 1.).powi(2) * age_i;
                            for j in g.near(i) {
                                let root_j = root[j];
                                let lower_j = lower[j];
                                let stiff_j = stiff[j];
                                if root_j > 34. && lower_j > 0. && stiff_j > 0.01 {
                                    let excess_j = (root_j - 34.).min(lower_j);
                                    let mobility = mob_to_i * stiff_j;
                                    let transfer = excess_j.min((root_j - root_i).max(0.))
                                        * g.area[j] as f64
                                        * fraction
                                        * mobility;
                                    df += transfer;
                                }
                            }
                            *out = (lower_i + df / area_i).max(0.);
                        }
                    });
                }
                std::mem::swap(&mut self.relax_lower, &mut self.relax_next_lower);
                let lower = &self.relax_lower;
                let fields_ref: &[Column] = fields;
                rows(&mut self.relax_root, 2048, |row, chunk| {
                    let base = row * 2048;
                    for (col, out) in chunk.iter_mut().enumerate() {
                        let i = base + col;
                        *out = fields_ref[i].upper_km + lower[i];
                    }
                });
            }
            let lower = &self.relax_lower;
            let root = &self.relax_root;
            rows(fields, 2048, |row, chunk| {
                let base = row * 2048;
                for (col, f) in chunk.iter_mut().enumerate() {
                    let i = base + col;
                    f.lower_km = lower[i];
                    f.root = root[i];
                }
            });
        }
        // Phase 2: fold-and-thrust nappe lateral escape for extreme collisional stacks (> 46 km).
        self.nappe_hot_ready = false;
        self.relax_nappes(g, fields);
        // Phase 3: strictly local eclogite delamination of dense non-cratonic lower crust.
        // Buoyant granitic upper crust and depleted Archean craton keels never delaminate.
        let detach = 1. - exp(-dt / 320.);
        for (i, f) in fields.iter_mut().enumerate() {
            let area = g.area[i] as f64;
            let craton_guard = 1. - 0.85 * f.craton.clamp(0., 1.);
            let excess = ((f.root - 64.).max((f.root - 58.).max(0.) * detach) * craton_guard)
                .min(f.lower_km);
            if excess > 0. {
                f.lower_km -= excess;
                self.sunk += area * excess;
                f.sync_root();
            }
        }
    }
}

// Resolve the local traction into a torque about the planet centre.
// Slab pull strengthens with cooling. A ridge pushes both plates apart.
// Remove mean spin so a shared rotation cannot masquerade as drift.
pub struct Torque {
    force: [V; 256],
    length: [f64; 256],
    resistance: [V; 256],
    contacts: [usize; 256],
}
impl Torque {
    pub fn new() -> Self {
        Self {
            force: [V::default(); 256],
            length: [0.; 256],
            resistance: [V::default(); 256],
            contacts: [0; 256],
        }
    }
    pub fn add(&mut self, id: u8, p: V, dir: V, pull: f64) {
        let k = id as usize;
        self.force[k] = self.force[k] + p.cross(dir) * pull;
        self.length[k] += 1.;
    }
    // A buoyant collision resists the closing component of motion
    // even if most of the same plate boundary is oceanic.
    pub fn resist(&mut self, id: u8, p: V, normal: V, closing: f64) {
        let k = id as usize;
        self.resistance[k] = self.resistance[k] - p.cross(normal) * closing;
        self.contacts[k] += 1;
    }
    pub fn balance(&mut self, g: &Globe, labels: &[u8], plates: &mut [Plate]) {
        let mut area = [0.; 256];
        for (i, &id) in labels.iter().enumerate() {
            area[id as usize] += g.area[i] as f64;
        }
        let mut mean = V::default();
        for (i, plate) in plates.iter_mut().enumerate() {
            if self.length[i] > 0. {
                let traction = self.force[i] * (1. / self.length[i]);
                let drag =
                    self.resistance[i] * (1.35 / (self.contacts[i] as f64 + self.length[i] * 0.04));
                plate.omega = plate.omega * 0.94 + traction * 0.28 + drag;
                let speed = plate.omega.len();
                if speed > 1.45 {
                    plate.omega = plate.omega * (1.45 / speed);
                }
            }
            mean = mean + plate.omega * area[i];
        }
        let total = area.iter().sum::<f64>();
        for plate in plates {
            plate.omega = plate.omega - mean * (1. / total);
        }
        *self = Self::new();
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    #[test]
    fn cooling_is_continuous_and_flattens_on_old_floor() {
        let depth = |age| {
            2500.
                + Column {
                    age,
                    ..Default::default()
                }
                .subsidence()
        };
        assert_eq!(depth(0.), 2500.);
        assert!((depth(70.) - depth(69.9999)).abs() < 0.01);
        assert!(depth(200.) > depth(70.) && depth(4500.) < 6000.);
        assert!(depth(4500.) - depth(200.) < 5.);
    }

    #[test]
    fn ductile_exchange_requires_a_receiving_root_and_spares_brittle_upper() {
        let g = Globe::new(3);
        let mut t = Transport::new(g.p.len());
        let mut crust = vec![
            Column {
                age: 100.,
                ..Default::default()
            };
            g.p.len()
        ];
        crust[0].root = 44.;
        crust[0].ensure_layers();
        let initial_upper = crust[0].upper_km;
        let mut ring = g.near(0);
        let ocean = ring.next().unwrap();
        let shelf = ring.next().unwrap();
        let thick = ring.next().unwrap();
        crust[shelf].root = 6.;
        crust[shelf].ensure_layers();
        crust[thick].root = 12.;
        crust[thick].ensure_layers();
        t.relax(&g, &mut crust, &vec![0.; g.p.len()], 6371., 5.);
        assert_eq!(crust[0].upper_km, initial_upper);
        assert_eq!(crust[ocean].root, 0.);
        assert!(crust[shelf].root > 6.);
        assert!(crust[thick].root - 12. > crust[shelf].root - 6.);
        assert_eq!(t.deep, 0.);
    }

    #[test]
    fn no_global_deep_teleportation_or_passive_margin_inflation() {
        let g = Globe::new(3);
        let n = g.p.len();
        let mut fields = vec![
            Column {
                root: 22.,
                age: 100.,
                ..Default::default()
            };
            n
        ];
        for (i, f) in fields.iter_mut().enumerate() {
            if g.p[i].0 > 0.25 {
                f.root = 120.;
                f.upper_km = 0.;
                f.lower_km = 0.;
                f.ensure_layers();
            }
        }
        let distant = fields.len() - 1;
        // Pick a vertex strictly in the opposite hemisphere.
        let distant = (0..n).find(|&i| g.p[i].0 < -0.5).unwrap_or(distant);
        fields[distant].root = 8.;
        fields[distant].age = 150.;
        let mut t = Transport::new(n);
        let volume = |f: &[Column]| {
            f.iter()
                .zip(&g.area)
                .map(|(c, a)| c.root * *a as f64)
                .sum::<f64>()
        };
        let original = volume(&fields);
        for _ in 0..3 {
            t.relax(&g, &mut fields, &vec![0.; n], 6371., 5.);
            assert_eq!(t.deep, 0.);
            assert_eq!(fields[distant].root, 8.);
            assert!(((volume(&fields) + t.sunk) / original - 1.).abs() < 1e-12);
        }
        assert!(t.sunk > 0.);
    }

    #[test]
    fn only_extension_thins_the_contact_and_retains_volume() {
        let g = Globe::new(4);
        let ids: Vec<_> = g.p.iter().map(|p| u8::from(p.1 > 0.)).collect();
        let initial = vec![
            Column {
                root: 27.,
                age: 100.,
                ..Default::default()
            };
            ids.len()
        ];
        let mut t = Transport::new(ids.len());
        let run = |t: &mut Transport, spin: V| {
            let mut cells = initial.clone();
            let plates = [
                Plate::default(),
                Plate {
                    omega: spin,
                    ..Plate::default()
                },
            ];
            t.stretch(&g, &mut cells, &ids, &plates, 0.05, 6371.);
            cells
        };
        let open = run(&mut t, Z);
        let closed = run(&mut t, Z * (-1.));
        assert!(open
            .iter()
            .zip(&g.p)
            .any(|(f, p)| p.0 > 0.95 && f.root < 25.));
        assert!(closed
            .iter()
            .zip(&g.p)
            .all(|(f, p)| p.0 < 0.95 || f.root == 27.));
        let residual: f64 = open
            .iter()
            .zip(g.area.iter())
            .map(|(f, a)| (f.root - 27.) * (*a as f64))
            .sum();
        assert!(residual.abs() < 1e-10);
    }

    #[test]
    fn half_turn_carries_a_continent() {
        let g = Globe::new(4);
        let mut labels = vec![0; g.p.len()];
        let mut cells: Vec<_> =
            g.p.iter()
                .map(|p| {
                    let land = p.0 > 0.85;
                    let mut c = Column {
                        origin: *p,
                        root: if land { 28. } else { 0. },
                        base: if land { 1. } else { -1. },
                        shield: if land { 1. } else { 0. },
                        weakness: if land { 1. } else { 0. },
                        age: 32.,
                        craton: if land { 1. } else { 0. },
                        ..Default::default()
                    };
                    c.ensure_layers();
                    c
                })
                .collect();
        let volume = |c: &[Column]| {
            c.iter()
                .zip(&g.area)
                .map(|(f, &a)| f.root * a as f64)
                .sum::<f64>()
        };
        let v = volume(&cells);
        let mut t = Transport::new(g.p.len());
        let pole = Plate {
            omega: Z,
            ..Default::default()
        };
        for _ in 0..24 {
            t.advance(
                &g,
                &mut cells,
                &mut labels,
                &[pole],
                5.,
                std::f64::consts::PI / 24.,
            );
            assert!((volume(&cells) / v - 1.).abs() < 1e-12);
        }
        let mut checked = 0;
        for (&p, c) in g.p.iter().zip(cells) {
            let dot = c.origin.dot(V(-p.0, -p.1, p.2));
            assert!(
                dot > 0.985,
                "p=({:.3},{:.3},{:.3}) origin=({:.3},{:.3},{:.3}) dot={dot:.4} root={:.2}",
                p.0,
                p.1,
                p.2,
                c.origin.0,
                c.origin.1,
                c.origin.2,
                c.root
            );
            checked += 1;
            if p.0 < -0.95 {
                assert!(c.shield > 0.8);
                assert!(c.root > 24. && c.base > 0.5 && c.weakness > 0.7);
            }
            if p.0 > 0.98 {
                assert!(c.root < 1. && c.base < 0.);
            }
            assert!((c.age - 152.).abs() < 1e-6);
        }
        assert_eq!(checked, g.p.len());
    }

    #[test]
    fn lagrangian_transport_preserves_sharp_cratons_over_long_drift() {
        let g = Globe::new(4);
        let mut labels = vec![0; g.p.len()];
        let mut cells: Vec<_> =
            g.p.iter()
                .map(|p| {
                    let land = p.0 > 0.65;
                    let mut c = Column {
                        origin: *p,
                        root: if land { 30. } else { 0. },
                        craton: if land { 1. } else { 0. },
                        felsic: if land { 1. } else { 0. },
                        age: 50.,
                        ..Default::default()
                    };
                    c.ensure_layers();
                    c
                })
                .collect();
        let volume = |c: &[Column]| {
            c.iter()
                .zip(&g.area)
                .map(|(f, &a)| f.root * a as f64)
                .sum::<f64>()
        };
        let peak_grad = |c: &[Column]| {
            let mut m = 0.0f64;
            for i in 0..g.p.len() {
                for j in g.near(i) {
                    m = m.max((c[i].root - c[j].root).abs());
                }
            }
            m
        };
        let v0 = volume(&cells);
        let g0 = peak_grad(&cells);
        let mut t = Transport::new(g.p.len());
        let pole = Plate {
            omega: Z,
            ..Default::default()
        };
        // Two full revolutions across 60 advection steps.
        for _ in 0..60 {
            t.advance(
                &g,
                &mut cells,
                &mut labels,
                &[pole],
                5.,
                std::f64::consts::TAU / 30.,
            );
            assert!((volume(&cells) / v0 - 1.).abs() < 1e-12);
        }
        let g1 = peak_grad(&cells);
        assert!(g1 > g0 * 0.85, "sharpness degraded: {g0:.2} -> {g1:.2}");
    }

    #[test]
    fn small_opening_preserves_part_of_the_old_floor() {
        let g = Globe::new(4);
        let mut ids: Vec<_> = g.p.iter().map(|p| u8::from(p.1 < 0.)).collect();
        let mut cols = vec![
            Column {
                age: 100.,
                ..Default::default()
            };
            ids.len()
        ];
        let poles = [Z, -Z].map(|omega| Plate {
            omega,
            ..Default::default()
        });
        Transport::new(ids.len()).advance(&g, &mut cols, &mut ids, &poles, 1., 0.015);
        assert!(cols.iter().all(|c| c.age > 0.));
        assert!(cols.iter().zip(&g.p).any(|(c, p)| p.0 > 0.9 && c.age < 99.));
        assert!(cols
            .iter()
            .zip(&g.p)
            .all(|(c, p)| p.0 > -0.9 || (c.age - 101.).abs() < 1e-8));
    }

    #[test]
    fn ridge_replenishes_and_collision_thickens() {
        let g = Globe::new(4);
        let mut labels: Vec<_> = g.p.iter().map(|p| u8::from(p.1 < 0.)).collect();
        let mut cells = vec![
            Column {
                root: 28.,
                age: 75.,
                ..Default::default()
            };
            g.p.len()
        ];
        let mut t = Transport::new(g.p.len());
        let plates = [
            Plate {
                omega: Z,
                ..Default::default()
            },
            Plate {
                omega: -Z,
                ..Default::default()
            },
        ];
        t.advance(&g, &mut cells, &mut labels, &plates, 5., 0.);
        assert!(cells.iter().all(|c| c.age == 75. && c.root == 28.));
        t.advance(&g, &mut cells, &mut labels, &plates, 5., 0.18);
        let sample = |p| cells[g.locate(p).0[0]];
        assert_eq!(sample(X).age, 0.);
        assert_eq!(sample(X).root, 0.);
        assert!(sample(-X).root > 35.);
        assert!(sample(X).subsidence() < sample(-X).subsidence());
    }
}
