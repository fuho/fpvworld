//! Recipe-space rasters are north first, all positions in east/north metres.
use serde::{Deserialize, Serialize};
use wasm_bindgen::prelude::*;
mod drainage;
mod ecology;
mod planning;
#[cfg(test)]
mod tests;

type Point = [f32; 2];
fn extent() -> usize {
    1024
}
fn spacing() -> usize {
    4
}
#[derive(Clone, Copy, Deserialize, PartialEq, Debug)]
struct Grid {
    #[serde(default = "extent")]
    width: usize,
    #[serde(default = "extent")]
    depth: usize,
    #[serde(default = "spacing")]
    spacing: usize,
}
impl Grid {
    fn valid(self) -> bool {
        // Match gridSpec in recipe.js. Bound texture axes and allocations
        // before multiplying dimensions, even for an untrusted WASM call.
        (1..=64).contains(&self.spacing)
            && [self.width, self.depth]
                .into_iter()
                .all(|v| v % self.spacing == 0 && (4..4096).contains(&(v / self.spacing)))
            && self.len() <= 1_100_000
    }
    fn cols(self) -> usize {
        self.width / self.spacing + 1
    }
    fn rows(self) -> usize {
        self.depth / self.spacing + 1
    }
    fn len(self) -> usize {
        self.cols() * self.rows()
    }
    fn step(self) -> f32 {
        self.spacing as f32
    }
    fn east(self) -> f32 {
        self.width as f32 * 0.5
    }
    fn north(self) -> f32 {
        self.depth as f32 * 0.5
    }
    fn xy(self, i: usize) -> Point {
        [
            (i % self.cols()) as f32 * self.step() - self.east(),
            self.north() - (i / self.cols()) as f32 * self.step(),
        ]
    }
    fn index(self, [x, y]: Point) -> usize {
        let cell = |v: f32, half: f32| {
            ((half + v) / self.step())
                .round()
                .clamp(0., 2. * half / self.step()) as usize
        };
        cell(x, self.east()) + self.cols() * cell(-y, self.north())
    }
    fn adjacent(self, i: usize) -> impl Iterator<Item = (usize, f32)> {
        let (x, y) = (i % self.cols(), i / self.cols());
        (y.saturating_sub(1)..=(y + 1).min(self.rows() - 1)).flat_map(move |r| {
            (x.saturating_sub(1)..=(x + 1).min(self.cols() - 1)).filter_map(move |c| {
                let j = c + r * self.cols();
                (i != j).then_some((
                    j,
                    if x == c || y == r {
                        self.step()
                    } else {
                        self.step() * std::f32::consts::SQRT_2
                    },
                ))
            })
        })
    }
}
fn distance([x, y]: Point, [a, b]: Point) -> f32 {
    ((x - a).powi(2) + (y - b).powi(2)).sqrt()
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

#[derive(Deserialize, Clone, Default)]
struct Stroke {
    layer: String,
    radius: f32,
    points: Vec<Point>,
    #[serde(default)]
    strength: Option<f32>,
    #[serde(default)]
    falloff: Option<f32>,
    #[serde(default)]
    subtract: bool,
    #[serde(default)]
    target: Option<f32>,
    #[serde(default)]
    end: Option<f32>,
}
#[derive(Deserialize, Clone, Serialize, Debug)]
struct Site {
    #[serde(default)]
    id: String,
    #[serde(default)]
    priority: i32,
    #[serde(default)]
    prosperity: Option<f32>,
    #[serde(default)]
    units: Option<u32>,
    #[serde(default)]
    expansion: bool,
    #[serde(default)]
    via: Vec<Point>,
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
#[serde(default)]
struct Features {
    water: bool,
    roads: bool,
    buildings: bool,
    trees: bool,
    cover: bool,
}
impl Default for Features {
    fn default() -> Self {
        Self {
            water: true,
            roads: true,
            buildings: true,
            trees: true,
            cover: true,
        }
    }
}

#[derive(Deserialize, Clone)]
struct Recipe {
    #[serde(default)]
    features: Features,
    #[serde(flatten)]
    grid: Grid,
    #[serde(default)]
    placement: String,
    #[serde(default)]
    origin: Point,
    #[serde(default)]
    island_radius: Option<f32>,
    #[serde(default)]
    high_flow: Option<f32>,
    #[serde(default)]
    population_total: Option<u32>,
    #[serde(default)]
    flood_bias: f32,
    #[serde(default)]
    transition: f32,
    #[serde(default)]
    meander: f32,
    #[serde(default)]
    count: Option<usize>,
    #[serde(default)]
    flow: Option<f32>,
    #[serde(default)]
    sea: f32,
    #[serde(default)]
    floor: Option<f32>,
    #[serde(default)]
    wall: Option<f32>,
    #[serde(default)]
    gradient: Option<f32>,
    #[serde(default)]
    aspect: Option<f32>,
    #[serde(default)]
    coast: Option<f32>,
    #[serde(default)]
    shelf: Option<f32>,
    #[serde(default)]
    basin: Option<f32>,
    #[serde(default)]
    basin_east: f32,
    #[serde(default)]
    basin_north: Option<f32>,
    #[serde(default)]
    basin_size: Option<f32>,
    #[serde(default)]
    settlement_seed: u32,
    #[serde(default)]
    connection: String,
    #[serde(default)]
    site_density: Option<f32>,
    #[serde(default)]
    sill: f32,
    #[serde(default)]
    band: Option<f32>,
    #[serde(default)]
    dip: Option<f32>,
    #[serde(default)]
    relief: Option<f32>,
    #[serde(default)]
    household: Option<f32>,
    #[serde(default)]
    vacancy: Option<f32>,
    #[serde(default)]
    temperature: f32,
    #[serde(default)]
    regrowth: Option<f32>,
    #[serde(default)]
    shadow: f32,
    #[serde(default)]
    infiltration: f32,
    #[serde(default)]
    evaporation: f32,
    #[serde(default)]
    outlet: String,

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
        if !r.grid.valid()
            || r.count.unwrap_or(4) > 12
            || r.site_density.is_some_and(|v| !(0.25..=3.).contains(&v))
            || r.basin_size.is_some_and(|v| !(0.25..=10.).contains(&v))
            || r.origin.iter().any(|v| v.abs() > 262144.)
            || r.island_radius
                .is_some_and(|v| !(1. ..=131072.).contains(&v))
            || r.population_total.unwrap_or(0) > 120000
            || r.sites.iter().any(|s| {
                !(0. ..=10000.).contains(&s.population)
                    || s.units.is_some_and(|u| !(1..=12).contains(&u))
                    || s.via.len() > 16
            })
            || r.strokes.iter().map(|s| s.points.len()).sum::<usize>() > 50000
            || r.household.is_some_and(|v| !(1. ..=6.).contains(&v))
            || r.vacancy.is_some_and(|v| !(0. ..=0.5).contains(&v))
            || r.flow.is_some_and(|v| !(0. ..=3.).contains(&v))
            || !(0. ..=1.).contains(&r.flood_bias)
            || !(0. ..=1.).contains(&r.infiltration)
            || r.band.is_some_and(|v| v <= 0.)
            || r.aspect.is_some_and(|v| v <= 0.)
            || r.wall.is_some_and(|v| v <= 0.)
            || r.shelf.is_some_and(|v| v <= 0.)
            || r.relief.is_some_and(|v| !(0. ..=1000.).contains(&v))
            || r.age > 48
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
        self.mask_for(name, &self.strokes)
    }
    fn mask_for(&self, name: &str, strokes: &[Stroke]) -> Vec<f32> {
        let grid = self.grid;
        let mut out = vec![0f32; grid.len()];
        for s in strokes.iter().filter(|s| s.layer == name) {
            let mut coverage = vec![0f32; grid.len()];
            for &[x, y] in &s.points {
                let a = grid.index([x - s.radius, y + s.radius]);
                let b = grid.index([x + s.radius, y - s.radius]);
                for row in a / grid.cols()..=b / grid.cols() {
                    for col in a % grid.cols()..=b % grid.cols() {
                        let i = row * grid.cols() + col;
                        coverage[i] =
                            coverage[i].max(smooth(1. - distance(grid.xy(i), [x, y]) / s.radius));
                    }
                }
            }
            for (v, c) in out.iter_mut().zip(coverage) {
                let amount = c.powf(s.falloff.unwrap_or(1.)) * s.strength.unwrap_or(1.);
                *v = if s.subtract {
                    (*v - amount).max(0.)
                } else {
                    *v + amount
                };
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
    rainfall: Vec<f32>,
    ground: Vec<f32>,
    water: Vec<f32>,
    flow: Vec<f32>,
    receivers: Vec<u32>,
    balance: [f32; 5],
    original: Vec<f32>,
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
        if !self.r.features.water || !self.water.is_empty() {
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
        if self.r.grid != r.grid {
            return Err(JsError::new("Grid mismatch"));
        }
        self.r = r;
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
    pub fn balance(&self) -> Vec<f32> {
        self.balance.to_vec()
    }
    pub fn receivers(&self) -> Vec<u32> {
        self.receivers.clone()
    }
    pub fn original(&self) -> Vec<f32> {
        self.original.clone()
    }
    pub fn runoff(&self) -> Vec<f32> {
        self.flow.clone()
    }
    /// Habitat fields before roads, parcels or vegetation instances.
    pub fn preview_ecology(&self, json: &str, field: &str) -> Result<Vec<f32>, JsError> {
        let r = self.checked_recipe(json)?;
        Ok(self
            .habitats(&r)
            .iter()
            .map(|h| match field {
                "flood" => h.flood,
                "suitability" => h.suitability,
                _ => h.forest,
            })
            .collect())
    }

    /// The actual settlement plan without ground cover or tree placement.
    pub fn preview_towns(&self, json: &str) -> Result<Bake, JsError> {
        let r = self.checked_recipe(json)?;
        Ok(self.plan_until(&r, false))
    }

    pub fn settle(&self, json: &str) -> Result<Bake, JsError> {
        Ok(self.plan(&self.checked_recipe(json)?))
    }
}
impl Genesis {
    fn checked_recipe(&self, json: &str) -> Result<Recipe, JsError> {
        if self.water.is_empty() {
            return Err(JsError::new("Finish hydrology before settlement"));
        }
        let r = Recipe::parse(json)?;
        if self.r.grid != r.grid {
            return Err(JsError::new("Grid mismatch"));
        }
        Ok(r)
    }
}
impl Genesis {
    fn build(r: Recipe) -> Self {
        let grid = r.grid;
        let mut bed = Vec::with_capacity(grid.len());
        let mut sed = Vec::with_capacity(grid.len());
        let lift = r.mask("uplift");
        for (i, m) in lift.into_iter().enumerate() {
            let [x, y] = grid.xy(i);
            let (x, y) = (x - r.origin[0], y - r.origin[1]);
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
                    let inland = 1.
                        - ((x / r.aspect.unwrap_or(1.)).powi(2) + y * y).sqrt()
                            / r.island_radius.unwrap_or(
                                grid.north().min(grid.east() / r.aspect.unwrap_or(1.)) * 475.
                                    / 512.,
                            )
                        + n(19, 155.) * r.coast.unwrap_or(0.15);
                    inland
                        * if inland < 0. {
                            34. / r.shelf.unwrap_or(1.)
                        } else {
                            34.
                        }
                        - 5.
                        + smooth(inland * 1.7) * relief
                }
                "continental" => 19. + 28. * hill + smooth((d - 85.) / 420.) * relief + y * 0.022,
                _ => {
                    let bank = smooth(d / 62.);
                    // A tilted trough, with a glacial basin behind a rock sill.
                    let size = r.basin_size.unwrap_or(1.);
                    let basin = unit(
                        1. - ((x - bend * 0.6 - r.basin_east) / (115. * size)).powi(2)
                            - ((y - r.basin_north.unwrap_or(162.)) / (112. * size)).powi(2),
                    );
                    9. + r.gradient.unwrap_or(0.031) * y
                        + bank * (5. + hill * 13.)
                        + smooth((d - r.floor.unwrap_or(99.)) / r.wall.unwrap_or(360.)) * relief
                        - r.basin.unwrap_or(12.) * basin * basin
                        + r.sill * smooth(1. - (y - 55.).abs() / 35.) * smooth(1. - d / 110.)
                }
            };
            bed.push(h + detail + 18. * m - 1.);
            sed.push(1. + 0.52 * n(25, 84.));
        }
        if let Some(target) = r.relief.filter(|v| *v > 0.) {
            let min = bed.iter().copied().fold(f32::INFINITY, f32::min);
            let max = bed.iter().copied().fold(f32::NEG_INFINITY, f32::max);
            for h in &mut bed {
                *h = min + (*h - min) * target / (max - min).max(0.01);
            }
        }
        let (erosion, rainfall) = if r.features.water {
            (r.mask("erosion"), r.mask("rainfall"))
        } else {
            (Vec::new(), Vec::new())
        };
        let mut g = Self {
            rainfall,
            r,
            bed,
            sed,
            erosion,
            rock: vec![0.; grid.len()],
            ground: vec![0.; grid.len()],
            water: vec![],
            flow: vec![],
            receivers: vec![],
            balance: [0.; 5],
            original: vec![],
            rivers: vec![],
            lakes: vec![],
            checkpoint: None,
        };
        g.refresh();
        g
    }
    fn refresh(&mut self) {
        let grid = self.r.grid;
        for i in 0..grid.len() {
            let [x, y] = grid.xy(i);
            let (x, y) = (x - self.r.origin[0], y - self.r.origin[1]);
            self.ground[i] = self.bed[i] + self.sed[i];
            // Dipping sequences of shale, sandstone and resistant caprock.
            let band = (self.bed[i] + self.r.dip.unwrap_or(0.065) * x + 0.028 * y)
                .rem_euclid(self.r.band.unwrap_or(28.))
                * 28.
                / self.r.band.unwrap_or(28.);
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
#[derive(Default)]
pub struct Bake {
    reasons: Vec<u8>,
    risk: Vec<f32>,
    graded: Vec<f32>,
    layers: Vec<f32>,
    trees: Vec<f32>,
    cover: Vec<f32>,
    plan: String,
}
#[wasm_bindgen]
impl Bake {
    pub fn reasons(&self) -> Vec<u8> {
        self.reasons.clone()
    }
    pub fn risk(&self) -> Vec<f32> {
        self.risk.clone()
    }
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
