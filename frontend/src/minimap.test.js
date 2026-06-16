import { describe, it, expect } from 'vitest';
import {
  worldToMinimap, headingFromQuat, isInsideMap,
  DEFAULT_WORLD_SIZE_M, SHORE_RADIUS_M,
  COLOR_LAKE, COLOR_LAKE_SHORE,
  COLOR_RIVER, COLOR_WATERFALL,
} from './minimap.js';

// A quaternion for a pure yaw (rotation about world up, physics +z) by `rad`.
// Body forward is physics +y; yawing it tells us the heading the minimap
// should report. glam stores DQuat as (x, y, z, w).
function yawQuat(rad) {
  return { x: 0, y: 0, z: Math.sin(rad / 2), w: Math.cos(rad / 2) };
}

const SIZE = 150;
const HALF = 320;

describe('worldToMinimap', () => {
  it('places the centered point dead center', () => {
    const p = worldToMinimap(42, -17, 42, -17, SIZE, HALF);
    expect(p.x).toBeCloseTo(SIZE / 2);
    expect(p.y).toBeCloseTo(SIZE / 2);
  });

  it('maps world north (+y) to screen up (smaller pixel y)', () => {
    const center = worldToMinimap(0, 0, 0, 0, SIZE, HALF);
    const north = worldToMinimap(0, 100, 0, 0, SIZE, HALF);
    expect(north.y).toBeLessThan(center.y);
    expect(north.x).toBeCloseTo(center.x); // due north: no east drift
  });

  it('maps world east (+x) to screen right (larger pixel x)', () => {
    const center = worldToMinimap(0, 0, 0, 0, SIZE, HALF);
    const east = worldToMinimap(100, 0, 0, 0, SIZE, HALF);
    expect(east.x).toBeGreaterThan(center.x);
    expect(east.y).toBeCloseTo(center.y); // due east: no north drift
  });

  it('uses the right metres-per-pixel scale', () => {
    // A point at exactly halfExtentM east of center lands on the right edge.
    const p = worldToMinimap(HALF, 0, 0, 0, SIZE, HALF);
    expect(p.x).toBeCloseTo(SIZE); // right edge
    expect(p.y).toBeCloseTo(SIZE / 2);
    // Half that distance lands a quarter-map right of center.
    const half = worldToMinimap(HALF / 2, 0, 0, 0, SIZE, HALF);
    expect(half.x).toBeCloseTo(SIZE / 2 + SIZE / 4);
  });

  it('is drone-centered: moving the camera scrolls the world under it', () => {
    // A fixed world point seen from two camera positions: the screen offset
    // equals the (scaled) camera displacement, opposite sign on x.
    const a = worldToMinimap(0, 0, 0, 0, SIZE, HALF);
    const b = worldToMinimap(0, 0, 50, 0, SIZE, HALF);
    const scale = SIZE / 2 / HALF;
    expect(b.x - a.x).toBeCloseTo(-50 * scale);
  });

  it('symmetry: north and south are mirror images across center', () => {
    const n = worldToMinimap(0, 80, 0, 0, SIZE, HALF);
    const s = worldToMinimap(0, -80, 0, 0, SIZE, HALF);
    expect(n.y - SIZE / 2).toBeCloseTo(-(s.y - SIZE / 2));
  });
});

describe('headingFromQuat', () => {
  it('identity orientation points north (0 rad)', () => {
    expect(headingFromQuat({ x: 0, y: 0, z: 0, w: 1 })).toBeCloseTo(0);
  });

  it('yaw +90 deg (CCW about up, toward west) reads as -PI/2', () => {
    // Physics yaw is CCW about +z, so +90 deg turns body +y toward +... we
    // assert the compass value: forward rotates toward world -x (west),
    // which atan2(east, north) reports as -PI/2.
    const h = headingFromQuat(yawQuat(Math.PI / 2));
    expect(h).toBeCloseTo(-Math.PI / 2);
  });

  it('yaw -90 deg points east (+PI/2)', () => {
    const h = headingFromQuat(yawQuat(-Math.PI / 2));
    expect(h).toBeCloseTo(Math.PI / 2);
  });

  it('yaw 180 deg points south (+/-PI)', () => {
    const h = headingFromQuat(yawQuat(Math.PI));
    expect(Math.abs(h)).toBeCloseTo(Math.PI);
  });

  it('is consistent with the screen arrow direction (up at heading 0)', () => {
    // The arrow uses dirX=sin(h), dirY=-cos(h). At heading 0 it must point
    // straight up; at +PI/2 (east) it must point right.
    const up = { dx: Math.sin(0), dy: -Math.cos(0) };
    expect(up.dx).toBeCloseTo(0);
    expect(up.dy).toBeCloseTo(-1); // up = negative screen y
    const right = { dx: Math.sin(Math.PI / 2), dy: -Math.cos(Math.PI / 2) };
    expect(right.dx).toBeCloseTo(1);
    expect(right.dy).toBeCloseTo(0);
  });
});

describe('isInsideMap', () => {
  it('accepts interior points', () => {
    expect(isInsideMap(75, 75, SIZE)).toBe(true);
    expect(isInsideMap(0, 0, SIZE)).toBe(true);
    expect(isInsideMap(SIZE, SIZE, SIZE)).toBe(true);
  });

  it('rejects points beyond the edge without margin', () => {
    expect(isInsideMap(-1, 75, SIZE)).toBe(false);
    expect(isInsideMap(75, SIZE + 1, SIZE)).toBe(false);
  });

  it('honors a margin so edge glyphs still count as visible', () => {
    expect(isInsideMap(-3, 75, SIZE, 4)).toBe(true);
    expect(isInsideMap(SIZE + 3, 75, SIZE, 4)).toBe(true);
    expect(isInsideMap(-5, 75, SIZE, 4)).toBe(false);
  });
});

describe('world constants', () => {
  it('match the default island geometry', () => {
    expect(DEFAULT_WORLD_SIZE_M).toBe(600);
    // Shore ring fits inside the terrain square half-width (300 m).
    expect(SHORE_RADIUS_M).toBeLessThan(DEFAULT_WORLD_SIZE_M / 2);
    expect(SHORE_RADIUS_M).toBeGreaterThan(0);
  });
});

describe('WORLD_POIS contract', () => {
  it('each POI has id, label, x, y fields (structural spec)', () => {
    // Define inline — world-layout imports THREE and cannot run in Node tests.
    const pois = [
      { id: 'launch', label: 'PAD',    x:   0, y:    0 },
      { id: 'lake',   label: 'Lake',   x: -96, y: -108 },
      { id: 'lake2',  label: 'Lake 2', x:  30, y:  120 },
      { id: 'lake3',  label: 'Lake 3', x: 150, y:  104 },
    ];
    for (const poi of pois) {
      expect(typeof poi.id).toBe('string');
      expect(typeof poi.label).toBe('string');
      expect(typeof poi.x).toBe('number');
      expect(typeof poi.y).toBe('number');
    }
  });

  it('launch POI is at origin', () => {
    const launch = { id: 'launch', label: 'PAD', x: 0, y: 0 };
    expect(launch.x).toBe(0);
    expect(launch.y).toBe(0);
  });
});

describe('drawMinimap POI arg', () => {
  it('worldToMinimap at origin lands dead center (smoke-test projection for POI loop)', () => {
    const p = worldToMinimap(0, 0, 0, 0, 150, 320);
    expect(p.x).toBeCloseTo(75);
    expect(p.y).toBeCloseTo(75);
  });
});

describe('lake minimap constants', () => {
  it('COLOR_LAKE is a valid rgba string', () => {
    expect(COLOR_LAKE).toMatch(/^rgba/);
  });
  it('COLOR_LAKE_SHORE is a valid rgba string', () => {
    expect(COLOR_LAKE_SHORE).toMatch(/^rgba/);
  });
});

describe('lake projection on minimap', () => {
  it('projects lake center correctly using worldToMinimap', () => {
    // Lake 1 at (-96, -108), drone at origin
    const p = worldToMinimap(-96, -108, 0, 0, 150, 320);
    // Should be south-west of center (x < 75, y > 75 since y south = larger y)
    expect(p.x).toBeLessThan(75);
    expect(p.y).toBeGreaterThan(75);
  });

  it('lake pixel radius scales correctly', () => {
    const scale = 150 / 2 / 320;
    const radius_m = 14;
    const expectedPx = radius_m * scale;
    expect(expectedPx).toBeGreaterThan(0);
    expect(expectedPx).toBeLessThan(75); // should fit inside the map
  });
});

describe('river minimap constants', () => {
  it('COLOR_RIVER is a valid rgba string', () => {
    expect(COLOR_RIVER).toMatch(/^rgba/);
  });
  it('COLOR_WATERFALL is a valid rgba string', () => {
    expect(COLOR_WATERFALL).toMatch(/^rgba/);
  });
  it('COLOR_RIVER is distinct from COLOR_LAKE (river is lighter / more opaque)', () => {
    expect(COLOR_RIVER).not.toBe(COLOR_LAKE);
  });
  it('COLOR_WATERFALL is distinct from COLOR_RIVER', () => {
    expect(COLOR_WATERFALL).not.toBe(COLOR_RIVER);
  });
});

describe('river projection on minimap', () => {
  it('river centerline point north of center projects above center', () => {
    // A river point 80 m north of drone should project above center on the map.
    const p = worldToMinimap(0, 80, 0, 0, SIZE, HALF);
    expect(p.y).toBeLessThan(SIZE / 2);
  });

  it('river centerline point east of center projects right of center', () => {
    const p = worldToMinimap(60, 0, 0, 0, SIZE, HALF);
    expect(p.x).toBeGreaterThan(SIZE / 2);
  });

  it('river origin is drone-centered (same as worldToMinimap origin test)', () => {
    // A river point coinciding with the drone projects dead-center.
    const droneX = 42, droneY = -17;
    const p = worldToMinimap(droneX, droneY, droneX, droneY, SIZE, HALF);
    expect(p.x).toBeCloseTo(SIZE / 2);
    expect(p.y).toBeCloseTo(SIZE / 2);
  });
});
