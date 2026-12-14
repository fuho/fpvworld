import { createMap, ZONE } from './map-doc.js';
import { LAND, planInfrastructure, editorGround } from './land-plan.js';

// A small, editable example. The river is carved into the actual physical
// terrain so the editor, Test Fly and a saved race share the same shoreline.
export function alderValley() {
  const doc = createMap({ name: 'Alder Valley', width_m: 384, height_m: 288, spacing_m: 2 });
  const districts = [
    [LAND.VILLAGE, -103, -59, 40, 32, 0.3],
    [LAND.FARM, -87, 62, 39, 27, -0.56],
    [LAND.VILLAGE, 88, 42, 34, 39, 0.32],
    [LAND.DEPOT, 113, -77, 33, 28, 0],
    [LAND.WOODS, -144, 65, 19, 61, -0.37],
    [LAND.WOODS, 136, 85, 46, 22, 0.79],
    [LAND.WOODS, 61, -105, 28, 13, 0.3],
    [LAND.WOODS, -69, -104, 51, 16, 0.45],
    // Small riparian stands break up the banks between the race turns.
    [LAND.WOODS, -13, -31, 5, 18, 0.22],
    [LAND.WOODS, 25, 18, 6, 14, 0.13],
    [LAND.WOODS, 0, 43, 5, 15, -0.25],
    [LAND.WOODS, -27, 80, 16, 9, 0.3],
    [LAND.WOODS, -32, -99, 17, 6, -0.34],
    [LAND.RESERVE, -14, 4, 41, 21, -0.55],
  ];
  for (let row = 0; row < doc.rows; row++) for (let col = 0; col < doc.cols; col++) {
    const x = col * 2 - 192, y = 144 - row * 2, i = row * doc.cols + col;
    const channel = Math.abs(x - 14 * Math.sin(y / 28) - 6 * Math.cos(y / 16));
    const bank = channel - 5.6 - 1.5 * Math.cos(y / 17);
    const edge = Math.max(0, Math.abs(x) - 124, Math.abs(y) - 95 - 19 * Math.exp(-((x / 52) ** 2)));
    const ridge = 13 * Math.exp(-((x + 96) ** 2 / 740 + (y - 7) ** 2 / 610)) +
      9 * Math.exp(-((x - 98) ** 2 / 600 + (y + 12) ** 2 / 380));
    const base = 1.9 + 0.55 * Math.sin((x + y) / 24) + 0.35 * Math.sin(y / 19);
    // Ease the bank into the floodplain. A hard min creates a sharp
    // longitudinal kink wherever a road climbs away from the river.
    const bed = Math.max(-2.4, bank * 0.25);
    const land = base + ridge + 0.006 * edge ** 2 * (1 + 0.27 * Math.sin((x - y) / 16));
    const h = Math.min(bed, land) - Math.max(0, 1 - Math.abs(land - bed)) ** 2 * 0.25;
    doc.heights[i] = h;
    doc.zones[i] = h < 0 ? ZONE.WATER : h < 0.65 ? ZONE.SAND : h > 12 ? ZONE.ROCKS : ZONE.GRASS;
    for (const [type, cx, cy, a, b, angle] of districts) {
      const u = (x - cx) * Math.cos(angle) + (y - cy) * Math.sin(angle);
      const v = (y - cy) * Math.cos(angle) - (x - cx) * Math.sin(angle);
      if ((u / a) ** 2 + (v / b) ** 2 > 1 + 0.11 * Math.sin((x + y) / 8)) continue;
      doc.landUse[i] = type;
      if (type === LAND.DEPOT) doc.zones[i] = ZONE.GRAVEL;
      break;
    }
  }

  // Follow the water north, climb over the crossing and return along the
  // eastern bank. Gate headings bisect the entry and exit directions.
  const route = [
    [-38, -58, 4.5], [-34, -21, 4], [-11, 6, 4.2], [5, 37, 8],
    [-8, 71, 9], [7, 93, 6], [39, 76, 5], [49, 35, 7],
    [40, 4, 4.5], [15, -26, 3.8], [33, -62, 5], [10, -86, 4.5], [-25, -86, 4.5],
  ];
  const ground = editorGround(doc);
  doc.objects = route.map(([x, y, height], i) => {
    const prev = route[(i + route.length - 1) % route.length], next = route[(i + 1) % route.length];
    return {
      generator: 'race_frame', seed: i, x, y, z: Math.max(0, ground(x, y)) + height,
      yaw: -Math.atan2(next[0] - prev[0], next[1] - prev[1]), scale: 1,
      params: { type: i % 3 === 1 ? 'round' : 'square', radius_m: 2.3, tube_radius_m: 0.1 },
    };
  });
  doc.planning = { seed: 219, style: 0.25, density: 1, power: true };
  doc.infrastructure = planInfrastructure(doc);
  return doc;
}
