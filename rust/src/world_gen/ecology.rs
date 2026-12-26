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
    pub reasons: u8,
    pub forbidden: bool,
    pub flood: f32,
    pub forest: f32,
}
impl Genesis {
    pub(super) fn habitats(&self, r: &Recipe) -> Vec<Habitat> {
        let grid = r.grid;
        // Two-pass chamfer approximation in metres.
        let mut dist = vec![2048f32; grid.len()];
        if r.features.water {
            for (i, d) in dist.iter_mut().enumerate() {
                if self.water[i] > self.ground[i] {
                    *d = 0.;
                }
            }
            for reverse in [false, true] {
                for k in 0..grid.len() {
                    let i = if reverse { grid.len() - 1 - k } else { k };
                    for (j, d) in grid.adjacent(i) {
                        dist[i] = dist[i].min(dist[j] + d);
                    }
                }
            }
        }
        // High-flow scenario uses the same receivers. Additional channel
        // cells start carrying floodwater at the stream initiation threshold.
        let flood_distance = r.features.water.then(|| {
            let mut flood_distance = dist.clone();
            let ratio = r.high_flow.unwrap_or(2.) / r.flow.unwrap_or(r.rain).max(0.01);
            for (i, d) in flood_distance.iter_mut().enumerate() {
                if self.flow[i] * ratio >= 420. {
                    *d = 0.;
                }
            }
            for reverse in [false, true] {
                for k in 0..grid.len() {
                    let i = if reverse { grid.len() - 1 - k } else { k };
                    for (j, d) in grid.adjacent(i) {
                        let climb = (self.ground[i] - self.ground[j]).max(0.);
                        flood_distance[i] =
                            flood_distance[i].min(flood_distance[j] + d + 10. * climb);
                    }
                }
            }
            flood_distance
        });
        let sea = if r.features.water {
            r.sea
        } else {
            f32::NEG_INFINITY
        };
        let moisture_mask = r.mask("moisture");
        let forest = r.features.trees.then(|| r.mask("forest"));
        let blocked = r.mask("no-build");
        let preserve = r.mask("preserve");
        let exclude = r.mask("exclude");

        // Expand the protected mask by the half-width of the wider road before
        // route search. Sampled points on a diagonal also need a shoulder.
        let mut forbidden = vec![false; grid.len()];
        if r.features.roads {
            let roads = r.mask("no-roads");
            for i in 0..grid.len() {
                if roads[i] + preserve[i] + exclude[i] <= 0. {
                    continue;
                }
                let [x, y] = grid.xy(i);
                let buffer = 4.5 + grid.step() * 0.5;
                let lo = grid.index([x - buffer, y + buffer]);
                let hi = grid.index([x + buffer, y - buffer]);
                for row in lo / grid.cols()..=hi / grid.cols() {
                    for col in lo % grid.cols()..=hi % grid.cols() {
                        let j = row * grid.cols() + col;
                        if distance(grid.xy(j), [x, y]) <= buffer {
                            forbidden[j] = true;
                        }
                    }
                }
            }
        }
        let clearing = r.features.trees.then(|| r.mask("clearing"));
        let corridor = r.features.roads.then(|| r.mask("corridor"));
        let [wx, wy] = r.wind_dir();
        (0..grid.len())
            .map(|i| {
                let [x, y] = grid.xy(i);
                let h = self.ground[i];
                let elev = unit(h / 125.);
                let at = |dx, dy| self.ground[grid.index([x + dx, y + dy])];
                let dx = (at(grid.step(), 0.) - at(-grid.step(), 0.)) / (2. * grid.step());
                let dy = (at(0., grid.step()) - at(0., -grid.step())) / (2. * grid.step());
                let slope = (dx * dx + dy * dy).sqrt();
                let sun = unit((0.72 + 0.38 * dx + 0.58 * dy) / (1. + slope * slope).sqrt());
                let exposure = unit(0.38 + elev * 0.42 + (h - at(-wx * 28., -wy * 28.)) * 0.036);
                let moisture = unit(
                    (if r.features.water {
                        0.22 * r.rain + 0.47 / (1. + dist[i] * 0.045) + 0.05 * self.flow[i].ln_1p()
                    } else {
                        0.
                    }) - 0.15 * sun
                        + moisture_mask[i],
                );
                let fertility = unit(
                    (0.25 + self.sed[i] * 0.45 + moisture * 0.5)
                        * (1. - unit(slope * 1.6))
                        * (1. - 0.65 * elev),
                );
                let wet = dist[i] == 0.;
                let forbidden = forbidden[i];
                let blocked = blocked[i] + preserve[i] + exclude[i] > 0.;
                let flood = flood_distance.as_ref().map_or(0., |dist| {
                    unit(1. - dist[i] / (15. * r.high_flow.unwrap_or(2.)))
                        * unit(1. - slope * 5.)
                        * unit(0.5 + r.flow.unwrap_or(r.rain) * 0.5)
                });
                let reasons = wet as u8
                    | ((blocked as u8) << 1)
                    | (((dist[i] < 14.) as u8) << 2)
                    | (((h < sea + 2.) as u8) << 3)
                    | (((slope > 0.24) as u8) << 4)
                    | ((forbidden as u8) << 5);
                let suitability = if reasons & 31 != 0 {
                    0.
                } else {
                    unit(
                        (1. - slope * 3.)
                            * (0.2
                                + fertility * 0.34
                                + 0.31 / (1. + dist[i] / 75.)
                                + 0.15 * (1. - exposure))
                            * smooth((h - sea - 2.) / 5.),
                    )
                };
                let suitability = suitability * (1. - r.flood_bias * flood);
                let cost = if let Some(corridor) = &corridor {
                    1. - 0.5 * unit(corridor[i])
                        + r.flood_bias * flood * 4.
                        + slope * slope * (9. + self.rock[i] * 6.)
                        + 0.45 * moisture
                        + if wet { 12. } else { 0. }
                } else {
                    0.
                };
                // 0 bare, 1 meadow, 2 broadleaf, 3 conifer, 4 riparian, 5 coastal scrub
                let transition = (hash(r.seed ^ 2103, i) - 0.5) * r.transition;
                // Only exposure and fertility saturate. Preserve the lapse rate above 125 m.
                let elev = h / 125. - r.temperature / 60. + transition * 0.24;
                let biome = if wet || slope > 0.75 || elev > 0.95 {
                    0
                } else if h < 3. {
                    5
                } else if dist[i] < 15. {
                    4
                } else if exposure > 0.63 || elev > 0.38 {
                    3
                } else if fertility + transition * 0.15 > 0.45
                    && moisture + transition * 0.08 > 0.26
                {
                    2
                } else {
                    1
                };
                let forest = if let (Some(forest), Some(clearing)) = (&forest, &clearing) {
                    let patch = smooth(
                        0.55 + noise(
                            r.seed ^ 853,
                            (x - r.origin[0]) / 78.,
                            (y - r.origin[1]) / 78.,
                        ) * 0.92,
                    );
                    let density = match biome {
                        0 => 0.,
                        1 => 0.012,
                        2 => 0.27,
                        3 => 0.36,
                        4 => 0.32,
                        _ => 0.09,
                    };
                    if biome == 0 || clearing[i] > 0. || exclude[i] > 0. {
                        0.
                    } else {
                        unit(
                            (r.forest * density * patch + 0.6 * forest[i])
                                * r.regrowth.unwrap_or(1.)
                                * (grid.step() / 4.).powi(2),
                        )
                    }
                } else {
                    0.
                };
                Habitat {
                    reasons,
                    forbidden,
                    flood,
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
