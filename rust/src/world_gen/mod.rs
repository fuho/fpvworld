//! Recipe-space rasters are north first, all positions in east/north metres.
use serde::{Deserialize, Serialize};
use wasm_bindgen::prelude::*;
mod drainage;
mod ecology;
mod planning;
#[cfg(test)]
mod tests;

const N: usize = 257;
const LEN: usize = N * N;
const STEP: f32 = 4.;
const HALF: f32 = 512.;
type Point = [f32; 2];
fn xy(i: usize) -> Point {
    [(i % N) as f32 * STEP - HALF, HALF - (i / N) as f32 * STEP]
}
fn index([x, y]: Point) -> usize {
    let cell = |v: f32| ((HALF + v) / STEP).round().clamp(0., (N - 1) as f32) as usize;
    cell(x) + N * cell(-y)
}
fn distance([x, y]: Point, [a, b]: Point) -> f32 {
    ((x - a).powi(2) + (y - b).powi(2)).sqrt()
}
fn adjacent(i: usize) -> impl Iterator<Item = (usize, f32)> {
    let (x, y) = (i % N, i / N);
    (y.saturating_sub(1)..=(y + 1).min(N - 1)).flat_map(move |r| {
        (x.saturating_sub(1)..=(x + 1).min(N - 1)).filter_map(move |c| {
            let j = c + r * N;
            (i != j).then_some((
                j,
                if x == c || y == r {
                    STEP
                } else {
                    STEP * std::f32::consts::SQRT_2
                },
            ))
        })
    })
}
fn unit(v: f32) -> f32 {
    v.clamp(0., 1.)
}
fn smooth(v: f32) -> f32 {
    let v = unit(v);
    v * v * (3. - 2. * v)
}
fn hash(seed: u32, i: usize) -> f32 {
    let mut v = (i as u32).wrapping_mul(0x9e3779b9) ^ seed;
    v = (v ^ (v >> 16)).wrapping_mul(0x7feb352d);
    v = (v ^ (v >> 15)).wrapping_mul(0x846ca68b);
    ((v ^ (v >> 16)) >> 8) as f32 / 16777216.
}
fn noise(seed: u32, x: f32, y: f32) -> f32 {
    let (a, b) = (x.floor(), y.floor());
    let (tx, ty) = (smooth(x - a), smooth(y - b));
    let val =
        |i: i32, j: i32| hash(seed, ((b as i32 + j) * 65536 + a as i32 + i) as usize) * 2. - 1.;
    let row = |j| val(0, j) * (1. - tx) + val(1, j) * tx;
    row(0) * (1. - ty) + row(1) * ty
}

#[derive(Deserialize, Clone)]
struct Stroke {
    layer: String,
    radius: f32,
    points: Vec<Point>,
}
#[derive(Deserialize, Clone, Serialize, Debug)]
struct Site {
    x: f32,
    y: f32,
    kind: String,
    population: f32,
    speed: f32,
    locked: bool,
    #[serde(default = "default_radius")]
    radius: f32,
    #[serde(default = "default_bias")]
    reuse: f32,
    #[serde(default = "default_style")]
    style: String,
}
fn default_radius() -> f32 {
    130.
}
fn default_bias() -> f32 {
    0.55
}
fn default_style() -> String {
    "local".into()
}
#[derive(Deserialize, Clone)]
struct Recipe {
    seed: u32,
    frame: String,
    scale: f32,
    uplift: f32,
    ridge: f32,
    age: u32,
    rain: f32,
    resistance: f32,
    wind: f32,
    direction: f32,
    forest: f32,
    growth: f32,
    #[serde(default)]
    suggest: bool,
    sites: Vec<Site>,
    strokes: Vec<Stroke>,
}
impl Recipe {
    fn parse(json: &str) -> Result<Self, JsError> {
        let r: Self = serde_json::from_str(json)?;
        if r.age > 48
            || r.sites.len() > 12
            || r.sites
                .iter()
                .any(|s| !(0. ..=0.9).contains(&s.reuse) || !(30. ..=220.).contains(&s.radius))
            || !(0. ..=2.).contains(&r.rain)
            || !(0. ..=2.).contains(&r.wind)
            || r.strokes.len() > 1024
            || !(0.4..=3.).contains(&r.scale)
            || r.strokes.iter().any(|s| !(1.0..=96.).contains(&s.radius))
        {
            return Err(JsError::new("Invalid recipe limits"));
        }
        Ok(r)
    }
    // Maximum coverage within a stroke keeps strength independent of pointer event rate.
    fn mask(&self, name: &str) -> Vec<f32> {
        let mut out = vec![0f32; LEN];
        for s in self.strokes.iter().filter(|s| s.layer == name) {
            let mut coverage = vec![0f32; LEN];
            for &[x, y] in &s.points {
                let a = index([x - s.radius, y + s.radius]);
                let b = index([x + s.radius, y - s.radius]);
                for row in a / N..=b / N {
                    for col in a % N..=b % N {
                        let i = row * N + col;
                        coverage[i] =
                            coverage[i].max(smooth(1. - distance(xy(i), [x, y]) / s.radius));
                    }
                }
            }
            for (v, c) in out.iter_mut().zip(coverage) {
                *v += c;
            }
        }
        out
    }
    fn wind_dir(&self) -> Point {
        let (s, c) = self.direction.to_radians().sin_cos();
        [c, s]
    }
}

#[wasm_bindgen]
pub struct Genesis {
    r: Recipe,
    bed: Vec<f32>,
    sed: Vec<f32>,
    rock: Vec<f32>,
    erosion: Vec<f32>,
    ground: Vec<f32>,
    water: Vec<f32>,
    flow: Vec<f32>,
    rivers: Vec<Vec<[f32; 4]>>,
    lakes: Vec<f32>,
    checkpoint: Option<(Vec<f32>, Vec<f32>)>,
}
#[wasm_bindgen]
impl Genesis {
    #[wasm_bindgen(constructor)]
    pub fn new(json: &str) -> Result<Genesis, JsError> {
        Ok(Self::build(Recipe::parse(json)?))
    }
    pub fn advance(&mut self, steps: u32) {
        if !self.water.is_empty() {
            return;
        }
        for _ in 0..steps.min(48) {
            self.erode();
        }
    }
    pub fn finish(&mut self) {
        if self.water.is_empty() {
            self.checkpoint = Some((self.bed.clone(), self.sed.clone()));
            self.channels();
        }
    }
    pub fn resculpt(&mut self, json: &str) -> Result<(), JsError> {
        let r = Recipe::parse(json)?;
        let Some((bed, sed)) = &self.checkpoint else {
            return Err(JsError::new("No erosion checkpoint"));
        };
        self.bed.clone_from(bed);
        self.sed.clone_from(sed);
        self.r.strokes = r.strokes;
        self.channels();
        Ok(())
    }
    pub fn heights(&self) -> Vec<f32> {
        self.ground.clone()
    }
    pub fn surface(&self) -> Vec<f32> {
        self.water.clone()
    }
    pub fn hardness(&self) -> Vec<f32> {
        self.rock.clone()
    }
    pub fn lakes(&self) -> Vec<f32> {
        self.lakes.clone()
    }
    pub fn runoff(&self) -> Vec<f32> {
        self.flow.clone()
    }
    pub fn settle(&self, json: &str) -> Result<Bake, JsError> {
        if self.water.is_empty() {
            return Err(JsError::new("Finish hydrology before settlement"));
        }
        Ok(self.plan(&Recipe::parse(json)?))
    }
}
impl Genesis {
    fn build(r: Recipe) -> Self {
        let mut bed = Vec::with_capacity(LEN);
        let mut sed = Vec::with_capacity(LEN);
        let lift = r.mask("uplift");
        for (i, m) in lift.into_iter().enumerate() {
            let [x, y] = xy(i);
            let n = |k, f: f32| {
                noise(
                    r.seed ^ k,
                    x / (f * r.scale) + 4.52,
                    y / (f * r.scale) - 2.15,
                )
            };
            let bend = 92. * (y / 126. + n(11, 330.)).sin() + 38. * n(12, 180.);
            let d = (x - bend).abs();
            let hill = 0.6 * n(31, 225.) + 0.28 * n(32, 105.) + 0.12 * n(33, 46.);
            let folds = (1. - n(42, 185.).abs()).powi(3) * r.ridge;
            let detail = 1.6 * n(93, 56.) + 0.45 * n(92, 23.);
            let relief = r.uplift * (78. + 94. * hill + 54. * folds);
            let h = match r.frame.as_str() {
                "island" => {
                    let inland = 1. - (x * x + y * y).sqrt() / 475. + n(19, 155.) * 0.15;
                    inland * 34. - 5. + smooth(inland * 1.7) * relief
                }
                "continental" => 19. + 28. * hill + smooth((d - 85.) / 420.) * relief + y * 0.022,
                _ => {
                    let bank = smooth(d / 62.);
                    // A tilted trough, with a glacial basin behind a rock sill.
                    let basin =
                        unit(1. - ((x - bend * 0.6) / 115.).powi(2) - ((y - 162.) / 112.).powi(2));
                    9. + 0.031 * y + bank * (5. + hill * 13.) + smooth((d - 99.) / 360.) * relief
                        - 12. * basin * basin
                }
            };
            bed.push(h + detail + 18. * m - 1.);
            sed.push(1. + 0.52 * n(25, 84.));
        }
        let erosion = r.mask("erosion");
        let mut g = Self {
            r,
            bed,
            sed,
            erosion,
            rock: vec![0.; LEN],
            ground: vec![0.; LEN],
            water: vec![],
            flow: vec![],
            rivers: vec![],
            lakes: vec![],
            checkpoint: None,
        };
        g.refresh();
        g
    }
    fn refresh(&mut self) {
        for i in 0..LEN {
            let [x, y] = xy(i);
            self.ground[i] = self.bed[i] + self.sed[i];
            // Dipping sequences of shale, sandstone and resistant caprock.
            let band = (self.bed[i] + 0.065 * x + 0.028 * y).rem_euclid(28.);
            self.rock[i] = if band < 10. {
                0.18
            } else if band < 21. {
                0.53
            } else {
                0.94
            };
        }
    }
}

#[wasm_bindgen]
pub struct Bake {
    graded: Vec<f32>,
    layers: Vec<f32>,
    trees: Vec<f32>,
    cover: Vec<f32>,
    plan: String,
}
#[wasm_bindgen]
impl Bake {
    pub fn graded(&self) -> Vec<f32> {
        self.graded.clone()
    }
    pub fn layers(&self) -> Vec<f32> {
        self.layers.clone()
    }
    pub fn trees(&self) -> Vec<f32> {
        self.trees.clone()
    }
    pub fn cover(&self) -> Vec<f32> {
        self.cover.clone()
    }
    pub fn layout(&self) -> String {
        self.plan.clone()
    }
}
