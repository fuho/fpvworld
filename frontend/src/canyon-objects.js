import { canyonAxis } from './venue.js';
import { makeGroundHSampler } from './world-layout-math.js';

// The editor and the flying scene share the same placements and seeds.
export function canyonObjects(terrain) {
  const ground = terrain ? makeGroundHSampler(terrain) : () => 0;
  const objects = [];
  function put(generator, seed, params, x, y, yaw = 0, scale = 1) {
    objects.push({ generator, seed, params, x, y, z: ground(x, y), yaw, scale });
  }

  // Flag pylons marking corridor edges
  const leftEdge = [];
  const rightEdge = [];
  for (let i = 0; i < 12; i++) {
    const py = -90 + i * 15;
    leftEdge.push({ px: canyonAxis(py) - 8, py, seed: 10 + i });
    rightEdge.push({ px: canyonAxis(py) + 8, py, seed: 26 + i });
  }
  leftEdge.forEach((f) => put('flag_pylon', f.seed, { scenery: true }, f.px, f.py));
  rightEdge.forEach((f) => put('flag_pylon', f.seed, { scenery: true }, f.px, f.py));

  // Tree groves (golden-ratio scatter)
  const groves = [
    { cx: -30, cy: -60, count: 20, radius: 25, seedBase: 100, scale: 0.8 },
    { cx: 30, cy: -40, count: 20, radius: 22, seedBase: 200, scale: 1.0 },
    { cx: -25, cy: 20, count: 15, radius: 18, seedBase: 300, scale: 0.95 },
    { cx: 25, cy: 50, count: 15, radius: 20, seedBase: 400, scale: 1.0 },
    { cx: 0, cy: 90, count: 18, radius: 22, seedBase: 500, scale: 0.9 },
    { cx: 0, cy: -100, count: 18, radius: 20, seedBase: 600, scale: 0.95 },
    { cx: -60, cy: 10, count: 12, radius: 16, seedBase: 700, scale: 0.85 },
    { cx: 60, cy: -30, count: 12, radius: 14, seedBase: 800, scale: 0.9 },
  ];

  groves.forEach((grove) => {
    for (let i = 0; i < grove.count; i++) {
      const a = i * 2.39996;
      const r = Math.sqrt((i + 0.5) / grove.count) * grove.radius;
      const px = grove.cx + Math.cos(a) * r;
      const py = grove.cy + Math.sin(a) * r;
      if (Math.abs(px - canyonAxis(py)) < 9) continue;
      const scale = grove.scale + (i % 3) * 0.15;
      put('tree', grove.seedBase + i, { pine: true }, px, py, a * 0.3, scale);
    }
  });

  // Rock formations along corridor
  const rocks = [
    { px: -15, py: -70, seed: 1000, count: 5, maxR: 2.5 },
    { px: 20, py: -55, seed: 1001, count: 4, maxR: 2.0 },
    { px: -20, py: -10, seed: 1002, count: 6, maxR: 3.0 },
    { px: 15, py: 25, seed: 1003, count: 5, maxR: 2.2 },
    { px: -18, py: 60, seed: 1004, count: 4, maxR: 1.8 },
    { px: 22, py: 75, seed: 1005, count: 5, maxR: 2.5 },
    { px: -40, py: 50, seed: 1010, count: 4, maxR: 2.3 },
    { px: 40, py: 50, seed: 1011, count: 4, maxR: 2.3 },
    { px: -40, py: -50, seed: 1012, count: 4, maxR: 2.1 },
    { px: 40, py: -50, seed: 1013, count: 4, maxR: 2.1 },
  ];
  for (const { px, py, seed, count, maxR } of rocks) {
    const x = canyonAxis(py) + Math.sign(px) * 13;
    put('rocks', seed, { count, maxR, moss: false, palette: 'desert' }, x, py);
  }

  // Break up the canyon rim silhouettes with spaced pine clusters and bold
  // layered sandstone buttes/spires marking each bend and bridge approach.
  for (let i = 0; i < 90; i++) {
    // Open rock-wall gaps every few intervals so layered cliff strata & spires
    // punctuate the skyline instead of a continuous hedge of identical firs.
    if (i % 5 === 1 || i % 7 === 3) continue;
    const y = -118 + i * 2.65;
    const x = canyonAxis(y) + (i % 2 ? -1 : 1) * (27 + 9 * Math.sin(i * 2.4));
    put('tree', 4000 + i, { pine: i % 4 !== 0, height: 7.5 + 3.5 * Math.cos(i * 7) }, x, y);
  }

  // Distinct layered sandstone strata formations framing the canyon bends,
  // overpass approaches, and rim skylines (kept >= 17 m off the ravine floor).
  const strataFormations = [
    { y: -88, side: -1, offset: 20, height: 11.5, radius: 3.6, style: 'butte', seed: 4501 },
    { y: -72, side:  1, offset: 22, height: 13.0, radius: 3.1, style: 'spire', seed: 4502 },
    { y: -50, side: -1, offset: 19, height:  9.5, radius: 3.8, style: 'ledge', seed: 4503 },
    { y: -32, side:  1, offset: 21, height: 12.0, radius: 3.5, style: 'butte', seed: 4504 },
    { y: -14, side: -1, offset: 22, height: 14.0, radius: 3.0, style: 'spire', seed: 4505 },
    { y:   6, side:  1, offset: 19, height: 10.5, radius: 3.6, style: 'ledge', seed: 4506 },
    { y:  18, side: -1, offset: 24, height: 12.5, radius: 3.4, style: 'butte', seed: 4507 },
    { y:  42, side:  1, offset: 23, height: 14.5, radius: 3.2, style: 'spire', seed: 4508 },
    { y:  54, side: -1, offset: 19, height: 10.0, radius: 3.9, style: 'ledge', seed: 4509 },
    { y:  74, side:  1, offset: 21, height: 13.5, radius: 3.4, style: 'butte', seed: 4510 },
    { y:  92, side: -1, offset: 22, height: 11.8, radius: 3.1, style: 'spire', seed: 4511 },
    { y: 106, side:  1, offset: 24, height: 12.0, radius: 3.8, style: 'butte', seed: 4512 },
  ];
  for (const f of strataFormations) {
    put('rock_strata', f.seed, { height: f.height, radius: f.radius, style: f.style },
      canyonAxis(f.y) + f.side * f.offset, f.y);
  }

  // Optional dive beside the main line.
  put('dive_tube', 50, {}, canyonAxis(-35) + 6, -35, Math.PI / 2);

  // Concrete columns (ruined structure)
  put('concrete_column', 2000, { height: 6 }, -5, -5);
  put('concrete_column', 2001, { height: 6 }, 5, -5);
  put('concrete_column', 2002, { height: 6 }, -5, 5);
  put('concrete_column', 2003, { height: 6 }, 5, 5);

  // Debris scatter
  put('debris_pile', 3000, {}, -8, 8);
  put('debris_pile', 3001, {}, 8, -8);

  // High canyon overpass bridge spanning the ravine cleanly ABOVE Ravine Sprint gates
  // (deck at ~13.5 m above canyon floor vs gate height ~5.6 m: race under, power-loop over!)
  const brY = 30;
  put('bridge', 3100, { span: 28, deckH: 13.5, width: 4.2 }, canyonAxis(brY), brY, 0);

  // Rim landmarks framing the canyon skyline for long-range orientation & dives
  put('antenna_tower', 3200, { height: 22 }, canyonAxis(-62) - 24, -62, 0.3);
  put('water_tower', 3201, { height: 14, tankR: 2.8 }, canyonAxis(64) + 24, 64, 0);
  // Park heavy equipment & service car on flat canyon-floor turnouts (slope < 4 deg)
  put('excavator', 3202, {}, canyonAxis(-20) - 5.5, -20, 0.7);
  put('car', 3203, {}, canyonAxis(66) - 6.2, 66, -0.2);

  return objects;
}
