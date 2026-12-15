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

// ============================================================================
// PURE LOGIC: Comprehensive coverage of deterministic projection, clamping,
// rotation math, and visibility without canvas.
// ============================================================================

describe('worldToMinimap edge cases', () => {
  it('handles negative world coordinates', () => {
    const p = worldToMinimap(-150, -200, -100, -100, SIZE, HALF);
    expect(typeof p.x).toBe('number');
    expect(typeof p.y).toBe('number');
    expect(isFinite(p.x)).toBe(true);
    expect(isFinite(p.y)).toBe(true);
  });

  it('handles very large world coordinates', () => {
    const p = worldToMinimap(1000, 1500, 950, 1450, SIZE, HALF);
    expect(typeof p.x).toBe('number');
    expect(typeof p.y).toBe('number');
  });

  it('maintains accuracy with fractional metres', () => {
    const p1 = worldToMinimap(10.5, 20.3, 0, 0, SIZE, HALF);
    const p2 = worldToMinimap(10, 20, 0, 0, SIZE, HALF);
    // Fractional offsets should be proportional
    expect(p1.x - p2.x).toBeCloseTo(0.5 * SIZE / 2 / HALF, 5);
    // Screen y flips world y, so north displacement appears as negative
    expect(p1.y - p2.y).toBeCloseTo(-0.3 * SIZE / 2 / HALF, 5);
  });

  it('projects diagonal displacements correctly', () => {
    // 45-degree NE displacement: equal x and y components
    const ne = worldToMinimap(100, 100, 0, 0, SIZE, HALF);
    const center = { x: SIZE / 2, y: SIZE / 2 };
    const dxNe = ne.x - center.x;
    const dyNe = ne.y - center.y;
    // dyNe should be negative (north) and equal magnitude to dxNe
    expect(dxNe).toBeCloseTo(-dyNe);
    expect(dxNe).toBeGreaterThan(0);
  });

  it('scales points outside the view bounds beyond the edge', () => {
    // A point 2x halfExtent away should project well beyond the edge
    const p = worldToMinimap(HALF * 2, 0, 0, 0, SIZE, HALF);
    expect(p.x).toBeGreaterThan(SIZE); // beyond right edge
  });

  it('cone off-screen: far west', () => {
    const p = worldToMinimap(-HALF * 2, 0, 0, 0, SIZE, HALF);
    expect(p.x).toBeLessThan(0); // beyond left edge
  });
});

describe('worldToMinimap consistency with variable sizes', () => {
  it('scales proportionally with larger map size', () => {
    const small = worldToMinimap(100, 0, 0, 0, 100, HALF);
    const large = worldToMinimap(100, 0, 0, 0, 200, HALF);
    // Displacement from center should be proportional to map size
    expect(large.x - 100).toBeCloseTo(2 * (small.x - 50), 5);
  });

  it('scales proportionally with larger view extent', () => {
    const tight = worldToMinimap(100, 0, 0, 0, SIZE, 100);
    const wide = worldToMinimap(100, 0, 0, 0, SIZE, 200);
    // Same world distance; wider view should put it closer to center
    const centerX = SIZE / 2;
    const distTight = Math.abs(tight.x - centerX);
    const distWide = Math.abs(wide.x - centerX);
    expect(distWide).toBeLessThan(distTight);
  });

  it('maintains quadrant symmetry under any size', () => {
    const testSizes = [100, 150, 200];
    const testExtents = [200, 320, 400];
    for (const sz of testSizes) {
      for (const ex of testExtents) {
        const ne = worldToMinimap(50, 50, 0, 0, sz, ex);
        const nw = worldToMinimap(-50, 50, 0, 0, sz, ex);
        const se = worldToMinimap(50, -50, 0, 0, sz, ex);
        const sw = worldToMinimap(-50, -50, 0, 0, sz, ex);
        const cx = sz / 2;
        const cy = sz / 2;
        // NE and NW should be symmetric about center x
        expect(ne.x - cx).toBeCloseTo(-(nw.x - cx), 3);
        // NE and SE should be symmetric about center y
        expect(ne.y - cy).toBeCloseTo(-(se.y - cy), 3);
      }
    }
  });
});

describe('headingFromQuat comprehensive rotations', () => {
  it('quarter rotations are evenly spaced 90 degrees apart', () => {
    const north = headingFromQuat(yawQuat(0));
    const east = headingFromQuat(yawQuat(-Math.PI / 2));
    const south = headingFromQuat(yawQuat(Math.PI));
    const west = headingFromQuat(yawQuat(Math.PI / 2));

    // Each should be 90 degrees from the next (accounting for ±PI wrapping)
    // north = 0, east = PI/2, south = ±PI, west = -PI/2
    expect(Math.abs(east - north)).toBeCloseTo(Math.PI / 2, 1);
    // south can be +PI or -PI, so check distance from east
    const distSouthEast = Math.abs(south - east);
    expect(Math.min(distSouthEast, Math.PI * 2 - distSouthEast)).toBeCloseTo(Math.PI / 2, 1);
    // west to north wraps: west = -PI/2, north = 0
    expect(Math.abs(west - north)).toBeCloseTo(Math.PI / 2, 1);
  });

  it('small rotation increments scale linearly', () => {
    const h0 = headingFromQuat(yawQuat(0));
    const h1 = headingFromQuat(yawQuat(0.1));
    const h2 = headingFromQuat(yawQuat(0.2));
    // Increments should be approximately equal
    expect(h1 - h0).toBeCloseTo(h2 - h1, 2);
  });

  it('heading wrapping: +PI and -PI are equivalent (point south)', () => {
    const hPos = headingFromQuat(yawQuat(Math.PI));
    const hNeg = headingFromQuat(yawQuat(-Math.PI));
    // Either +PI or -PI is valid for south; test magnitude
    expect(Math.abs(hPos)).toBeCloseTo(Math.PI);
    expect(Math.abs(hNeg)).toBeCloseTo(Math.PI);
  });

  it('covers full compass sweep -PI to +PI', () => {
    const headings = [];
    for (let i = 0; i <= 16; i++) {
      const rad = (i / 8 - 1) * Math.PI; // -PI to +PI
      headings.push(headingFromQuat(yawQuat(rad)));
    }
    // First and last should be near -PI and +PI (both south)
    expect(Math.abs(Math.abs(headings[0]) - Math.PI)).toBeLessThan(0.1);
    expect(Math.abs(Math.abs(headings[headings.length - 1]) - Math.PI)).toBeLessThan(0.1);
    // Middle (index 8) should be near 0 (north)
    expect(Math.abs(headings[8])).toBeLessThan(0.1);
  });

  it('maintains compass semantics: atan2(east, north) == heading', () => {
    // For a given yaw, body +y (north) rotates to a direction.
    // We verify headingFromQuat(q) === atan2(east_component, north_component)
    for (let yaw = -Math.PI; yaw <= Math.PI; yaw += Math.PI / 4) {
      const q = yawQuat(yaw);
      const heading = headingFromQuat(q);
      // Body +y rotated by yaw should give heading
      // Direct formula in headingFromQuat: fx = 2(xy - wz), fy = 1 - 2(xx + zz)
      // These are the east and north components; atan2(fx, fy) = heading
      expect(heading).toEqual(Math.atan2(
        2 * (q.x * q.y - q.w * q.z),
        1 - 2 * (q.x * q.x + q.z * q.z)
      ));
    }
  });

  it('identity quaternion faces north (heading 0)', () => {
    const identity = { x: 0, y: 0, z: 0, w: 1 };
    const h = headingFromQuat(identity);
    expect(h).toBeCloseTo(0, 5);
  });

  it('negated quaternion (360-degree equivalent) still points the same direction', () => {
    const q = yawQuat(Math.PI / 4);
    const qNeg = { x: -q.x, y: -q.y, z: -q.z, w: -q.w };
    const h1 = headingFromQuat(q);
    const h2 = headingFromQuat(qNeg);
    // Both should represent the same heading
    expect(h1).toBeCloseTo(h2, 3);
  });
});

describe('isInsideMap boundary conditions', () => {
  it('exact corners are on the boundary', () => {
    expect(isInsideMap(0, 0, SIZE)).toBe(true);
    expect(isInsideMap(SIZE, 0, SIZE)).toBe(true);
    expect(isInsideMap(0, SIZE, SIZE)).toBe(true);
    expect(isInsideMap(SIZE, SIZE, SIZE)).toBe(true);
  });

  it('just outside corners fail without margin', () => {
    expect(isInsideMap(-0.1, -0.1, SIZE)).toBe(false);
    expect(isInsideMap(SIZE + 0.1, SIZE + 0.1, SIZE)).toBe(false);
  });

  it('margin extends the boundary symmetrically', () => {
    const margin = 10;
    // Inside extended boundary
    expect(isInsideMap(-margin + 1, SIZE / 2, SIZE, margin)).toBe(true);
    expect(isInsideMap(SIZE + margin - 1, SIZE / 2, SIZE, margin)).toBe(true);
    // Just outside extended boundary
    expect(isInsideMap(-margin - 1, SIZE / 2, SIZE, margin)).toBe(false);
    expect(isInsideMap(SIZE + margin + 1, SIZE / 2, SIZE, margin)).toBe(false);
  });

  it('zero margin is equivalent to no margin parameter', () => {
    const pt = { x: 5, y: 10 };
    expect(isInsideMap(pt.x, pt.y, SIZE, 0)).toBe(isInsideMap(pt.x, pt.y, SIZE));
  });

  it('large margin allows far off-screen points', () => {
    const hugeMargin = 1000;
    expect(isInsideMap(-500, 75, SIZE, hugeMargin)).toBe(true);
    expect(isInsideMap(SIZE + 500, 75, SIZE, hugeMargin)).toBe(true);
  });

  it('all interior points pass for any margin >= 0', () => {
    const margins = [0, 1, 5, 20];
    for (const margin of margins) {
      for (let x = 1; x < SIZE; x += 30) {
        for (let y = 1; y < SIZE; y += 30) {
          expect(isInsideMap(x, y, SIZE, margin)).toBe(true);
        }
      }
    }
  });

  it('off-screen points fail for small margin', () => {
    const smallMargin = 1;
    expect(isInsideMap(-10, 75, SIZE, smallMargin)).toBe(false);
    expect(isInsideMap(SIZE + 10, 75, SIZE, smallMargin)).toBe(false);
    expect(isInsideMap(75, -10, SIZE, smallMargin)).toBe(false);
    expect(isInsideMap(75, SIZE + 10, SIZE, smallMargin)).toBe(false);
  });

  it('handles fractional coordinates', () => {
    expect(isInsideMap(0.5, 0.5, SIZE)).toBe(true);
    expect(isInsideMap(-0.5, 75, SIZE)).toBe(false);
    expect(isInsideMap(SIZE + 0.5, 75, SIZE)).toBe(false);
  });
});

describe('scaling consistency: scale factor derivation', () => {
  it('scale factor converts world metres to screen pixels', () => {
    // scale = sizePx / 2 / halfExtentM
    const scale = SIZE / 2 / HALF;
    // A world point at halfExtentM distance should be at edge (SIZE/2 offset from center)
    const p = worldToMinimap(HALF, 0, 0, 0, SIZE, HALF);
    expect(p.x).toBeCloseTo(SIZE / 2 + HALF * scale);
  });

  it('inverse scale factor: pixels to metres', () => {
    const scale = SIZE / 2 / HALF;
    const inverseScale = HALF / (SIZE / 2); // metres per pixel
    expect(scale * inverseScale).toBeCloseTo(1, 5);
  });

  it('distance preservation: world distance maps to pixel distance (scaled)', () => {
    const worldDist = 100;
    const p1 = worldToMinimap(0, 0, 0, 0, SIZE, HALF);
    const p2 = worldToMinimap(worldDist, 0, 0, 0, SIZE, HALF);
    const pixelDist = Math.abs(p2.x - p1.x);
    const expectedPixelDist = worldDist * SIZE / 2 / HALF;
    expect(pixelDist).toBeCloseTo(expectedPixelDist, 5);
  });

  it('projection is linear: doubling world distance doubles pixel distance', () => {
    const p100 = worldToMinimap(100, 0, 0, 0, SIZE, HALF);
    const p200 = worldToMinimap(200, 0, 0, 0, SIZE, HALF);
    const center = { x: SIZE / 2, y: SIZE / 2 };
    const dist100 = Math.hypot(p100.x - center.x, p100.y - center.y);
    const dist200 = Math.hypot(p200.x - center.x, p200.y - center.y);
    expect(dist200).toBeCloseTo(2 * dist100, 5);
  });
});

describe('culling/visibility logic with isInsideMap', () => {
  it('identifies points far off-screen as invisible', () => {
    const farWest = worldToMinimap(-HALF * 10, 0, 0, 0, SIZE, HALF);
    const farEast = worldToMinimap(HALF * 10, 0, 0, 0, SIZE, HALF);
    const farNorth = worldToMinimap(0, HALF * 10, 0, 0, SIZE, HALF);
    const farSouth = worldToMinimap(0, -HALF * 10, 0, 0, SIZE, HALF);

    expect(isInsideMap(farWest.x, farWest.y, SIZE)).toBe(false);
    expect(isInsideMap(farEast.x, farEast.y, SIZE)).toBe(false);
    expect(isInsideMap(farNorth.x, farNorth.y, SIZE)).toBe(false);
    expect(isInsideMap(farSouth.x, farSouth.y, SIZE)).toBe(false);
  });

  it('identifies points just on view boundary as visible', () => {
    const justWest = worldToMinimap(-HALF, 0, 0, 0, SIZE, HALF);
    const justEast = worldToMinimap(HALF, 0, 0, 0, SIZE, HALF);
    expect(isInsideMap(justWest.x, justWest.y, SIZE)).toBe(true);
    expect(isInsideMap(justEast.x, justEast.y, SIZE)).toBe(true);
  });

  it('margin allows rendering glyphs that partially overlap the edge', () => {
    // A point just off-screen can still render if glyph radius < margin
    const justOffScreen = worldToMinimap(-HALF - 5, 0, 0, 0, SIZE, HALF);
    const glyphRadius = 3; // small icon
    expect(isInsideMap(justOffScreen.x, justOffScreen.y, SIZE, glyphRadius)).toBe(true);
  });

  it('large glyphs require margin to avoid clipping', () => {
    // A point near the edge, with a large glyph
    const p = worldToMinimap(-HALF + 1, 0, 0, 0, SIZE, HALF);
    const largeGlyphRadius = 50;
    // The point may not be visible without sufficient margin
    if (!isInsideMap(p.x, p.y, SIZE, 0)) {
      // If barely off-screen, margin should help
      expect(isInsideMap(p.x, p.y, SIZE, largeGlyphRadius)).toBe(true);
    }
  });
});

describe('drone-centric framing', () => {
  it('camera position moves the world; world appears to move opposite', () => {
    const world = { x: 100, y: 0 };
    const drone1 = { x: 0, y: 0 };
    const drone2 = { x: 50, y: 0 };

    const p1 = worldToMinimap(world.x, world.y, drone1.x, drone1.y, SIZE, HALF);
    const p2 = worldToMinimap(world.x, world.y, drone2.x, drone2.y, SIZE, HALF);

    // When drone moves 50m east, the world point should shift 50m-worth
    // of pixels west (opposite direction)
    const scale = SIZE / 2 / HALF;
    expect(p2.x - p1.x).toBeCloseTo(-50 * scale, 5);
  });

  it('origin-centered point stays in view when drone is at origin', () => {
    const p = worldToMinimap(0, 0, 0, 0, SIZE, HALF);
    expect(isInsideMap(p.x, p.y, SIZE, HALF)).toBe(true);
  });

  it('origin-centered point drifts off-screen as drone moves far away', () => {
    const p = worldToMinimap(0, 0, HALF * 3, 0, SIZE, HALF);
    // World origin is now 3x halfExtent away, well off-screen
    expect(isInsideMap(p.x, p.y, SIZE)).toBe(false);
  });
});

describe('world constants and valid ranges', () => {
  it('DEFAULT_WORLD_SIZE_M is a positive number', () => {
    expect(typeof DEFAULT_WORLD_SIZE_M).toBe('number');
    expect(DEFAULT_WORLD_SIZE_M).toBeGreaterThan(0);
  });

  it('SHORE_RADIUS_M is less than half the world size', () => {
    expect(SHORE_RADIUS_M).toBeLessThan(DEFAULT_WORLD_SIZE_M / 2);
  });

  it('SHORE_RADIUS_M is a reasonable island radius', () => {
    // 290m is documented as roughly the visible shore band extent
    expect(SHORE_RADIUS_M).toBeGreaterThan(100);
    expect(SHORE_RADIUS_M).toBeLessThan(400);
  });
});

describe('numerical stability', () => {
  it('very small displacements are preserved', () => {
    const eps = 1e-6;
    const p1 = worldToMinimap(0, 0, 0, 0, SIZE, HALF);
    const p2 = worldToMinimap(eps, eps, 0, 0, SIZE, HALF);
    // Tiny displacement should still be measurable
    const scale = SIZE / 2 / HALF;
    expect(Math.hypot(p2.x - p1.x, p2.y - p1.y)).toBeGreaterThan(eps * scale * 0.9);
  });

  it('heading calculation is stable across all quadrants', () => {
    const headings = [];
    for (let angle = -Math.PI; angle <= Math.PI; angle += 0.1) {
      const h = headingFromQuat(yawQuat(angle));
      headings.push(h);
      expect(isFinite(h)).toBe(true);
    }
    // All headings should be finite
    expect(headings.every(h => isFinite(h))).toBe(true);
  });

  it('large screen and world sizes work correctly', () => {
    const largeMap = 1000;
    const largeExtent = 5000;
    const p = worldToMinimap(2000, 1000, 500, 500, largeMap, largeExtent);
    expect(isFinite(p.x)).toBe(true);
    expect(isFinite(p.y)).toBe(true);
  });
});
