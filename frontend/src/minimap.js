// Corner minimap / radar HUD: a top-down, north-up 2D canvas overlay that
// plots the active drone (with a heading arrow), the other drones, the race
// gates, the launch pad, and the island shore ring. It is purely a view —
// it reads the same world data the renderer draws (window.fpvSim accessors)
// and never touches the physics or the 3D scene.
//
// Frame note: the physics/world frame is x = east, y = north, z = up (see
// renderer.js header and rust/src/world.rs). The minimap is north-up, so
// world +y maps to screen up and world +x maps to screen right.
//
// The map is drone-centered: it always keeps the active craft in the middle
// and scrolls the world under it, like a real OSD radar. A fixed metres-per-
// pixel scale (set so the whole island fits when centered near the middle)
// gives a steady sense of distance.

// World extents the projection needs. The renderer is fed the real terrain
// (size_m) via get_terrain(), so we read it at init; these are only the
// fallback/derived constants. The default island is a 600 m square with the
// shore band ending near r = 290 m (SHORE_END_M in rust/src/world.rs) and
// the sea surface at WATER_LEVEL_M = -1 m.
import { registerWindow, toggleWindow, isWindowOpen } from './window-chrome.js';

export const DEFAULT_WORLD_SIZE_M = 600;
// Radius of the visible shore ring (where the island sinks under the sea).
// Mirrors SHORE_END_M in rust/src/world.rs; that band is not serialized to
// JS, so we keep the constant here. NOTE in report: hard-coded mirror.
export const SHORE_RADIUS_M = 290;

// On-screen size of the square map and how much world it shows across that
// square. VIEW_HALF_EXTENT_M is the world half-width drawn from edge to
// center, chosen so the whole island (shore ring) is comfortably visible.
const MAP_SIZE_PX = 150;
const VIEW_HALF_EXTENT_M = 320;

// Cache the editor heightfield and roads once per venue. Radar movement
// costs one blit even on a map with thousands of road samples.
let radarMap = null;
export function setRadarTerrain(terrain, plan) {
  radarMap = null;
  if (!terrain) return;
  const { width_m, height_m, cols, rows, heights, water_level_m } = terrain;
  const bitmap = document.createElement('canvas');
  bitmap.width = Math.min(cols, 512);
  bitmap.height = Math.min(rows, 512);
  const ctx = bitmap.getContext('2d');
  const pixels = ctx.createImageData(bitmap.width, bitmap.height);
  for (let y = 0; y < bitmap.height; y++) {
    const row = rows - 1 - Math.round(y * (rows - 1) / (bitmap.height - 1));
    for (let x = 0; x < bitmap.width; x++) {
      const col = Math.round(x * (cols - 1) / (bitmap.width - 1));
      const h = heights[row * cols + col];
      pixels.data.set(h < water_level_m ? [30, 107, 163, 225] : [50, 91, 62, 180], (y * bitmap.width + x) * 4);
    }
  }
  ctx.putImageData(pixels, 0, 0);
  ctx.translate(bitmap.width / 2, bitmap.height / 2);
  ctx.scale(bitmap.width / width_m, -bitmap.height / height_m);
  ctx.strokeStyle = '#b9b697';
  for (const road of plan?.roads ?? []) {
    ctx.beginPath();
    ctx.lineWidth = road.width;
    for (const run of road.dryRuns) for (const [x, y] of run) ctx.lineTo(x, y);
    ctx.stroke();
  }
  radarMap = { bitmap, width_m, height_m };
}

// Palette — matches the green-on-dark OSD idiom used by the other HUD bits.
const COLOR_BG = 'rgba(0, 10, 6, 0.55)';
const COLOR_SEA = 'rgba(0, 80, 140, 0.30)';
const COLOR_SHORE = 'rgba(0, 200, 255, 0.55)';
export const COLOR_LAKE = 'rgba(30, 110, 180, 0.55)';
export const COLOR_LAKE_SHORE = 'rgba(60, 180, 255, 0.50)';
export const COLOR_RIVER = 'rgba(60, 140, 210, 0.70)';
export const COLOR_WATERFALL = 'rgba(120, 200, 255, 0.90)';
const COLOR_GATE = 'rgba(255, 170, 0, 0.9)';
const COLOR_GATE_START = 'rgba(255, 230, 120, 1)';
const COLOR_PAD = 'rgba(180, 180, 180, 0.9)';
const COLOR_OTHER = 'rgba(0, 255, 136, 0.55)';
const COLOR_ACTIVE = 'rgba(0, 255, 136, 1)';
const COLOR_NORTH = 'rgba(255, 80, 80, 0.9)';
const COLOR_POI        = 'rgba(255, 200, 60, 0.85)';
const COLOR_POI_LAUNCH = 'rgba(0, 255, 136, 1)';
const COLOR_POI_LABEL  = 'rgba(255, 220, 100, 0.9)';

// ---------------------------------------------------------------------------
// Pure projection math (unit-tested). All inputs/outputs are plain numbers so
// the geometry can be reasoned about without a canvas.
// ---------------------------------------------------------------------------

/**
 * Project a world point (physics frame: x east, y north) to minimap pixel
 * coordinates, drone-centered and north-up. The map is a square of `sizePx`
 * pixels showing `halfExtentM` metres from its center to each edge.
 *
 * Screen y grows downward, so world north (+y) maps to a smaller pixel y.
 *
 * @param {number} wx     world x (east), metres
 * @param {number} wy     world y (north), metres
 * @param {number} cx     camera/center world x (the active drone), metres
 * @param {number} cy     camera/center world y, metres
 * @param {number} sizePx map square size in pixels
 * @param {number} halfExtentM world half-width shown across half the map
 * @returns {{x:number, y:number}} pixel coords within [0, sizePx] when in view
 */
export function worldToMinimap(wx, wy, cx, cy, sizePx, halfExtentM) {
  const scale = sizePx / 2 / halfExtentM; // px per metre
  const half = sizePx / 2;
  return {
    x: half + (wx - cx) * scale,
    y: half - (wy - cy) * scale, // flip: world north is screen up
  };
}

/**
 * Heading angle (radians) of a drone from its orientation quaternion, in the
 * north-up minimap frame: 0 = pointing north (screen up), increasing
 * clockwise (east = +PI/2), matching a compass.
 *
 * The body forward axis is physics +y; rotating it by the orientation and
 * reading its horizontal (x east, y north) projection gives the heading. We
 * use atan2(east, north) so 0 is north and rotation is clockwise.
 *
 * @param {{x:number,y:number,z:number,w:number}} q orientation quaternion
 * @returns {number} heading radians (0 = north, clockwise positive)
 */
export function headingFromQuat(q) {
  // Rotate body forward (0,1,0) by q. For v = (0,1,0):
  //   fx = 2(xy - wz),  fy = 1 - 2(xx + zz)
  // (the standard quaternion-rotation of the +y basis vector).
  const fx = 2 * (q.x * q.y - q.w * q.z);
  const fy = 1 - 2 * (q.x * q.x + q.z * q.z);
  return Math.atan2(fx, fy); // east vs north -> compass heading
}

/**
 * Whether a pixel point lies within the (square) minimap, with a small margin
 * so glyphs drawn near the edge can be clipped/clamped instead of overflowing.
 */
export function isInsideMap(px, py, sizePx, marginPx = 0) {
  return px >= -marginPx && px <= sizePx + marginPx
    && py >= -marginPx && py <= sizePx + marginPx;
}

// ---------------------------------------------------------------------------
// Rendering (impure). Holds the canvas + a little state; reads the sim each
// frame and redraws. Created lazily so import has no side effects.
// ---------------------------------------------------------------------------

let canvas = null;
let ctx = null;
let visible = false;
let dpr = 1;

/**
 * Create the minimap canvas (once) and attach it to the UI overlay's
 * bottom-left corner. `terrain` is get_terrain()'s value; we read its size
 * only to keep the projection honest if the world ever grows (the on-screen
 * view extent is fixed). Everything dynamic is read live each frame in draw().
 */
export function initMinimap(terrain) {
  if (canvas) return;
  // terrain.size_m is read for completeness/future-proofing; the on-screen
  // VIEW_HALF_EXTENT_M is what governs scale today.
  void (terrain && terrain.size_m);
  dpr = window.devicePixelRatio || 1;

  canvas = document.createElement('canvas');
  canvas.id = 'minimap-canvas';
  canvas.width = MAP_SIZE_PX * dpr;
  canvas.height = MAP_SIZE_PX * dpr;
  Object.assign(canvas.style, {
    display: 'block',
    width: '100%',
    height: '100%',
    background: COLOR_BG,
  });

  // Host the radar in a window-chrome window (id 'minimap') so the menu tracks
  // its open state and it gets the same close / drag / resize / background
  // chrome as every other window. The canvas fills the window body.
  const host = document.createElement('div');
  host.id = 'minimap';
  host.appendChild(canvas);
  const overlay = document.getElementById('ui-overlay') || document.body;
  overlay.appendChild(host);

  ctx = canvas.getContext('2d');
  ctx.scale(dpr, dpr); // draw in CSS pixels; the backing store is hi-dpi

  registerWindow(host, {
    id: 'minimap', title: 'Radar', onClose: () => { visible = false; },
    persistOpen: true, startOpen: false, // eager-registered at boot; stay closed unless saved open

    defaultPos: { left: 340, bottom: 10 }, // clear of the bottom-left controller panel
    defaultSize: { width: MAP_SIZE_PX + 18, height: MAP_SIZE_PX + 36 },
  });
}

/** Toggle the radar window on/off (bound to the radar key / mappable role). */
export function toggleMinimap() {
  visible = toggleWindow('minimap');
  return visible;
}

export function isMinimapVisible() {
  return isWindowOpen('minimap');
}

// Read x/y out of a position that may be a glam DVec3 serialized as an array
// [x, y, z] (gates) or as an {x, y, z} object (drone state). Returns [x, y].
function xyOf(p) {
  return Array.isArray(p) ? [p[0], p[1]] : [p.x, p.y];
}

// Draw a small filled triangle pointing along `heading` (north-up radians) at
// pixel (px, py): the active drone's nose arrow.
function drawHeadingArrow(px, py, heading, size, color) {
  // In screen space, heading 0 = up. dx = sin(h), dy = -cos(h).
  const dirX = Math.sin(heading);
  const dirY = -Math.cos(heading);
  // Perpendicular for the arrow base.
  const perpX = -dirY;
  const perpY = dirX;
  ctx.beginPath();
  ctx.moveTo(px + dirX * size, py + dirY * size);
  ctx.lineTo(px - dirX * size * 0.6 + perpX * size * 0.6,
             py - dirY * size * 0.6 + perpY * size * 0.6);
  ctx.lineTo(px - dirX * size * 0.6 - perpX * size * 0.6,
             py - dirY * size * 0.6 - perpY * size * 0.6);
  ctx.closePath();
  ctx.fillStyle = color;
  ctx.fill();
}

/**
 * Redraw the minimap. No-op while hidden. `sim` is window.fpvSim; we read the
 * active drone and every drone live each frame so the map reflects spawns/
 * removals without extra wiring. Gates and pad are static, so the caller
 * passes the cached get_gates()/get_launch_pad() values in.
 *
 * @param {object} sim window.fpvSim
 * @param {number} activeId active drone id (centered)
 * @param {Array}  gates cached get_gates() value (static; pass once)
 * @param {object} pad cached get_launch_pad() value (static; pass once)
 * @param {Array}  pois array of POI objects {id, label, x, y}
 * @param {Array}  lakes array of lake objects {cx, cy, radius_m} (default [])
 * @param {object} riverData optional river data: {pts: [[x,y],...], waterfalls: [{x,y},...]}
 */
export function drawMinimap(sim, activeId, gates, pad, pois, lakes = [], riverData = null) {
  if (!visible || !ctx) return;

  // Center on the active drone; fall back to the origin if it is gone.
  let cx = 0;
  let cy = 0;
  let activeHeading = 0;
  let activeState = null;
  try {
    activeState = sim.get_drone_state(activeId);
  } catch (_) { /* drone removed mid-frame; center on origin */ }
  if (activeState) {
    cx = activeState.position.x;
    cy = activeState.position.y;
    activeHeading = headingFromQuat(activeState.orientation);
  }

  const project = (wx, wy) =>
    worldToMinimap(wx, wy, cx, cy, MAP_SIZE_PX, VIEW_HALF_EXTENT_M);
  const scale = MAP_SIZE_PX / 2 / VIEW_HALF_EXTENT_M;

  ctx.clearRect(0, 0, MAP_SIZE_PX, MAP_SIZE_PX);

  // Sea wash + shore ring: the island is a disc of radius SHORE_RADIUS_M
  // centered on the world origin (0,0). We flood the map with sea, punch the
  // island disc back out, then stroke the shoreline.
  const origin = project(0, 0);
  if (radarMap) {
    const { bitmap, width_m, height_m } = radarMap;
    ctx.drawImage(bitmap, origin.x - width_m * scale / 2, origin.y - height_m * scale / 2,
      width_m * scale, height_m * scale);
  } else {
    ctx.fillStyle = COLOR_SEA;
    ctx.fillRect(0, 0, MAP_SIZE_PX, MAP_SIZE_PX);
    ctx.beginPath();
    ctx.arc(origin.x, origin.y, SHORE_RADIUS_M * scale, 0, Math.PI * 2);
    ctx.save();
    ctx.globalCompositeOperation = 'destination-out';
    ctx.fill();
    ctx.restore();
    ctx.lineWidth = 1.5;
    ctx.strokeStyle = COLOR_SHORE;
    ctx.stroke();
  }

  // Inland lakes: filled disks in water palette, distinct from sea.
  if (Array.isArray(lakes)) {
    for (const lake of lakes) {
      const lp = project(lake.cx, lake.cy);
      const lrPx = lake.radius_m * scale;
      if (!isInsideMap(lp.x, lp.y, MAP_SIZE_PX, lrPx)) continue;
      ctx.beginPath();
      ctx.arc(lp.x, lp.y, lrPx, 0, Math.PI * 2);
      ctx.fillStyle = COLOR_LAKE;
      ctx.fill();
      ctx.strokeStyle = COLOR_LAKE_SHORE;
      ctx.lineWidth = 1.2;
      ctx.stroke();
    }
  }

  // River centerline and waterfall markers.
  if (riverData && Array.isArray(riverData.pts) && riverData.pts.length >= 2) {
    ctx.beginPath();
    const first = project(riverData.pts[0][0], riverData.pts[0][1]);
    ctx.moveTo(first.x, first.y);
    for (let i = 1; i < riverData.pts.length; i++) {
      const p = project(riverData.pts[i][0], riverData.pts[i][1]);
      ctx.lineTo(p.x, p.y);
    }
    ctx.strokeStyle = COLOR_RIVER;
    ctx.lineWidth = 2.0;
    ctx.stroke();

    // Waterfall markers: a short perpendicular tick on the centerline.
    if (Array.isArray(riverData.waterfalls)) {
      for (const wf of riverData.waterfalls) {
        const p = project(wf.x, wf.y);
        if (!isInsideMap(p.x, p.y, MAP_SIZE_PX, 4)) continue;
        ctx.beginPath();
        ctx.arc(p.x, p.y, 3, 0, Math.PI * 2);
        ctx.fillStyle = COLOR_WATERFALL;
        ctx.fill();
      }
    }
  }

  // Gates: small rings. The start gate (index 0) is brightened as a course
  // anchor so the loop's beginning is easy to find.
  if (Array.isArray(gates)) {
    for (let i = 0; i < gates.length; i++) {
      const [gx, gy] = xyOf(gates[i].center);
      const p = project(gx, gy);
      if (!isInsideMap(p.x, p.y, MAP_SIZE_PX, 4)) continue;
      ctx.beginPath();
      ctx.arc(p.x, p.y, 2.2, 0, Math.PI * 2);
      ctx.strokeStyle = i === 0 ? COLOR_GATE_START : COLOR_GATE;
      ctx.lineWidth = 1.2;
      ctx.stroke();
    }
  }

  // Launch pad: a small square at the origin sized from its half extent.
  if (pad) {
    const padPx = Math.max(3, pad.half_extent_m * 2 * scale);
    ctx.fillStyle = COLOR_PAD;
    ctx.fillRect(origin.x - padPx / 2, origin.y - padPx / 2, padPx, padPx);
  }

  // POIs: labeled dots on the minimap.
  if (Array.isArray(pois)) {
    ctx.font = '6px monospace';
    ctx.textAlign = 'center';
    for (const poi of pois) {
      const p = project(poi.x, poi.y);
      if (!isInsideMap(p.x, p.y, MAP_SIZE_PX, 8)) continue;
      const isLaunch = poi.id === 'launch';
      ctx.beginPath();
      ctx.arc(p.x, p.y, isLaunch ? 3.5 : 2.5, 0, Math.PI * 2);
      ctx.fillStyle = isLaunch ? COLOR_POI_LAUNCH : COLOR_POI;
      ctx.fill();
      if (poi.label) {
        ctx.fillStyle = COLOR_POI_LABEL;
        ctx.fillText(poi.label, p.x, p.y - 5);
      }
    }
  }

  // Other drones: small dots. The active one gets the heading arrow last so
  // it stays on top.
  let droneIds = [];
  try {
    droneIds = sim.list_drones();
  } catch (_) { /* sim torn down */ }
  for (const id of droneIds) {
    if (id === activeId) continue;
    let s;
    try {
      s = sim.get_drone_state(id);
    } catch (_) { continue; }
    if (!s) continue;
    const p = project(s.position.x, s.position.y);
    if (!isInsideMap(p.x, p.y, MAP_SIZE_PX, 2)) continue;
    ctx.beginPath();
    ctx.arc(p.x, p.y, 1.8, 0, Math.PI * 2);
    ctx.fillStyle = COLOR_OTHER;
    ctx.fill();
  }

  // North indicator: a short red tick at the top edge (the map is north-up,
  // so this is always straight up — a fixed reference, not the drone's nose).
  ctx.beginPath();
  ctx.moveTo(MAP_SIZE_PX / 2, 3);
  ctx.lineTo(MAP_SIZE_PX / 2, 9);
  ctx.strokeStyle = COLOR_NORTH;
  ctx.lineWidth = 1.5;
  ctx.stroke();
  ctx.fillStyle = COLOR_NORTH;
  ctx.font = '7px monospace';
  ctx.textAlign = 'center';
  ctx.fillText('N', MAP_SIZE_PX / 2, 16);

  // Active drone: always dead center, with a heading arrow.
  drawHeadingArrow(MAP_SIZE_PX / 2, MAP_SIZE_PX / 2, activeHeading, 6, COLOR_ACTIVE);
}
