use super::*;

pub(super) struct Habitat {
    pub slope: f32,
    pub moisture: f32,
    pub fertility: f32,
    pub sun: f32,
    pub exposure: f32,
    pub suitability: f32,
    pub cost: f32,
    pub biome: u8,
    pub wet: bool,
    pub blocked: bool,
    pub forest: f32,
}
impl Genesis {
    pub(super) fn habitats(&self, r: &Recipe) -> Vec<Habitat> {
        // Two-pass chamfer approximation in metres.
        let mut dist: Vec<f32> = (0..LEN)
            .map(|i| {
                if self.water[i] > self.ground[i] {
                    0.
                } else {
                    2048.
                }
            })
            .collect();
        for reverse in [false, true] {
            for k in 0..LEN {
                let i = if reverse { LEN - 1 - k } else { k };
                for (j, d) in adjacent(i) {
                    dist[i] = dist[i].min(dist[j] + d);
                }
            }
        }
        let moisture_mask = r.mask("moisture");
        let forest = r.mask("forest");
        let blocked = r.mask("no-build");
        let [wx, wy] = r.wind_dir();
        (0..LEN)
            .map(|i| {
                let [x, y] = xy(i);
                let h = self.ground[i];
                let elev = unit(h / 125.);
                let at = |dx, dy| self.ground[index([x + dx, y + dy])];
                let dx = (at(STEP, 0.) - at(-STEP, 0.)) / (2. * STEP);
                let dy = (at(0., STEP) - at(0., -STEP)) / (2. * STEP);
                let slope = (dx * dx + dy * dy).sqrt();
                let sun = unit((0.72 + 0.38 * dx + 0.58 * dy) / (1. + slope * slope).sqrt());
                let exposure = unit(0.38 + elev * 0.42 + (h - at(-wx * 28., -wy * 28.)) * 0.036);
                let moisture = unit(
                    0.22 * r.rain + 0.47 / (1. + dist[i] * 0.045) + 0.05 * self.flow[i].ln_1p()
                        - 0.15 * sun
                        + moisture_mask[i],
                );
                let fertility = unit(
                    (0.25 + self.sed[i] * 0.45 + moisture * 0.5)
                        * (1. - unit(slope * 1.6))
                        * (1. - 0.65 * elev),
                );
                let wet = dist[i] == 0.;
                let blocked = blocked[i] > 0.;
                let suitability = if wet || blocked || dist[i] < 14. || h < 2. || slope > 0.24 {
                    0.
                } else {
                    unit(
                        (1. - slope * 3.)
                            * (0.2
                                + fertility * 0.34
                                + 0.31 / (1. + dist[i] / 75.)
                                + 0.15 * (1. - exposure))
                            * smooth((h - 2.) / 5.),
                    )
                };
                let cost = 1.
                    + slope * slope * (9. + self.rock[i] * 6.)
                    + 0.45 * moisture
                    + if wet { 12. } else { 0. };
                // 0 bare, 1 meadow, 2 broadleaf, 3 conifer, 4 riparian, 5 coastal scrub
                let biome = if wet || slope > 0.75 || elev > 0.95 {
                    0
                } else if h < 3. {
                    5
                } else if dist[i] < 15. {
                    4
                } else if exposure > 0.63 || elev > 0.38 {
                    3
                } else if fertility > 0.45 && moisture > 0.26 {
                    2
                } else {
                    1
                };
                let patch = smooth(0.55 + noise(r.seed ^ 853, x / 78., y / 78.) * 0.92);
                let density = match biome {
                    0 => 0.,
                    1 => 0.012,
                    2 => 0.27,
                    3 => 0.36,
                    4 => 0.32,
                    _ => 0.09,
                };
                let forest = if biome == 0 {
                    0.
                } else {
                    unit(r.forest * density * patch + 0.6 * forest[i])
                };
                Habitat {
                    slope,
                    moisture,
                    fertility,
                    sun,
                    exposure,
                    suitability,
                    cost,
                    biome,
                    wet,
                    blocked,
                    forest,
                }
            })
            .collect()
    }
}
