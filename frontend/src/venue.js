// Alternate venues replace the island BEFORE installing scenery, gates or drones.
// All heights are metres in the east/north/up physics frame.
export function sceneFromQuery(query) {
  const name = new URLSearchParams(query).get('scene');
  return ['canyon', 'bando', 'alder'].includes(name) ? name : 'island';
}

export function canyonAxis(y) {
  return 11 * Math.sin(y / 19) + 3 * Math.sin(y / 8);
}

function smooth(t) {
  t = Math.max(0, Math.min(1, t));
  return t * t * (3 - 2 * t);
}

export function venueTerrain(scene, size = scene === 'canyon' ? 300 : 400) {
  const spacing = 2, n = size / spacing + 1;
  const heights = [];
  for (let row = 0; row < n; row++) {
    const y = row * spacing - size / 2;
    for (let col = 0; col < n; col++) {
      const x = col * spacing - size / 2;
      const d = Math.max(Math.abs(x), Math.abs(y));
      let h = 0;
      if (scene === 'canyon') {
        const channel = Math.abs(x - canyonAxis(y));
        const bank = channel - 10 + 1.7 * Math.sin(y / 6) + Math.cos(x * 0.6);
        const ledges = 8 * smooth(bank / 6) + 15 * smooth((bank - 7) / 8);
        const ridge = 2.3 * Math.sin(x / 6 + Math.cos(y / 8)) + 4 * Math.cos(y / 9 + Math.sin(x / 11))
          + 5 * Math.sin(x / 14) + 1.6 * Math.cos(y / 3) * Math.sin(x / 4);
        h = 1.4 + 1.1 * Math.sin(y / 13) + 0.14 * Math.cos(x / 3)
          + ledges + ridge * smooth(bank / 10);
        h *= smooth((d - 6) / 15);
      } else {
        // Level yard, backed by rolling hills beyond the perimeter fence.
        h = smooth((d - 58) / 76) * (12 + 6 * Math.sin(x / 17) + 5 * Math.sin(y / 13));
      }
      const edge = smooth((d - size / 2 + 22) / 21);
      heights.push(d <= 4 ? 0.35 : h * (1 - edge) - 12 * edge);
    }
  }
  return { width_m: size, height_m: size, spacing_m: spacing, cols: n, rows: n,
    heights, water_level_m: -4, lakes: [], rivers: [] };
}
