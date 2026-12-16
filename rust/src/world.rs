use std::rc::Rc;

use glam::DVec3;
use serde::{Deserialize, Serialize};

use crate::drone::DroneState;
use crate::noise::{fbm2, TERRAIN_SEED};

/// Fraction of an impact's normal speed kept after bouncing off a gate.
const GATE_RESTITUTION: f64 = 0.35;
/// Tangential speed kept while scraping along the gate tube.
const GATE_TANGENTIAL_KEEP: f64 = 0.6;
/// Normal impact speed against a gate that counts as a crash.
const GATE_CRASH_SPEED: f64 = 3.0;

/// Names match the shape keys passed by the JS renderer. Legacy tracks
/// without an explicit type use the same square opening as the editor.
#[derive(Debug, Clone, Copy, Default, Serialize, Deserialize)]
#[serde(rename_all = "lowercase")]
pub enum GateShape {
    #[default]
    #[serde(alias = "champ", alias = "finish", alias = "whoop")]
    Square,
    #[serde(alias = "hoop", alias = "whoop_hoop")]
    Round,
    Tri,
    Penta,
    Hexa,
    Octa,
}

/// A race gate in the physics frame (x east, y north, z up).
/// With `yaw_rad = 0` (and pitch/roll 0) the opening faces +y; the ring lies in
/// the x-z plane. Orientation is the SAME intrinsic yaw→pitch→roll Euler the
/// frontend uses (gate-types.js `gateNormal` / gate-mesh-factory.js
/// `applyGateOrientation`): yaw about world +z, then pitch about the gate's
/// local right axis (tilt the opening up/down), then roll about the forward
/// axis (bank — leaves the opening normal unchanged but spins the ring frame).
/// So a banked / dived / launch gate collides exactly as it renders & scores.
#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct Gate {
    #[serde(default, rename = "type")]
    pub shape: GateShape,
    pub center: DVec3,
    pub yaw_rad: f64,
    /// Tilt of the opening up (+) / down (−) about the gate's local right axis.
    /// Defaults to 0 so legacy yaw-only gates (and older serialized data)
    /// deserialize unchanged.
    #[serde(default)]
    pub pitch_rad: f64,
    /// Bank about the forward (opening) axis. Defaults to 0.
    #[serde(default)]
    pub roll_rad: f64,
    /// Major radius: gate center to the middle of the tube.
    pub radius_m: f64,
    /// Minor radius: thickness of the tube itself.
    pub tube_radius_m: f64,
}

impl Gate {
    // Nearest point on the frame centerline in the gate's own plane.
    // Squares use the half-width. Other polygons use the circumradius
    // and begin at +X, just like the rendered geometry.
    fn rail(&self, x: f64, y: f64) -> (f64, f64) {
        use std::f64::consts::TAU;
        let r = self.radius_m;
        let sides = match self.shape {
            GateShape::Square => {
                if x.abs() >= y.abs() {
                    return (r.copysign(x), y.clamp(-r, r));
                }
                return (x.clamp(-r, r), r.copysign(y));
            }
            GateShape::Round => {
                let d = x.hypot(y);
                return if d > 1e-9 { (r * x / d, r * y / d) } else { (r, 0.0) };
            }
            GateShape::Tri => 3,
            GateShape::Penta => 5,
            GateShape::Hexa => 6,
            GateShape::Octa => 8,
        };
        // Project onto the edge in this angular sector, clamping at its vertices.
        let step = TAU / sides as f64;
        let (s, c) = (step * ((y.atan2(x) / step).floor() + 0.5)).sin_cos();
        let (half, apothem) = (step * 0.5).sin_cos();
        let t = (y * c - x * s).clamp(-half * r, half * r);
        (c * apothem * r - s * t, s * apothem * r + c * t)
    }

    /// The gate's orthonormal frame in the physics frame, built with the same
    /// intrinsic yaw→pitch→roll convention as the renderer/scorer:
    /// returns (right, up, forward) where `forward` is the opening normal and
    /// the ring lies in the plane spanned by (right, up).
    fn basis(&self) -> (DVec3, DVec3, DVec3) {
        let (sy, cy) = (self.yaw_rad.sin(), self.yaw_rad.cos());
        // After yaw: forward=(sy,cy,0), right=(cy,-sy,0), up=(0,0,1).
        let mut f = DVec3::new(sy, cy, 0.0);
        let mut r = DVec3::new(cy, -sy, 0.0);
        let mut u = DVec3::new(0.0, 0.0, 1.0);
        // Pitch about the local right axis r.
        let (sp, cp) = (self.pitch_rad.sin(), self.pitch_rad.cos());
        let nf = f * cp + u * sp;
        let nu = -f * sp + u * cp;
        f = nf;
        u = nu;
        // Roll about the (tilted) forward axis f; forward is unchanged.
        let (sr, cr) = (self.roll_rad.sin(), self.roll_rad.cos());
        let nr = r * cr + u * sr;
        let nu2 = -r * sr + u * cr;
        r = nr;
        u = nu2;
        (r, u, f)
    }
}

// The world is an island: a gentle spawn meadow, rolling fBm hills lifted a
// few meters above sea level (deep valleys flood into lakes), a warped ring
// of rim mountains, and beyond the ridge everything drops under the sea.
// The heightfield edge is open water floor, so the bilinear clamp outside
// the grid continues seafloor forever: there is no invisible wall anywhere —
// you either climb a visible mountain or splash into visible water.

/// Sea surface height; the renderer draws the water plane here and the
/// physics counts any touchdown below it as a splash (crash).
pub const WATER_LEVEL_M: f64 = -1.0;
/// Open-sea terrain floor beyond the island shore. Sits well below the surface
/// (a ~24 m water column) on purpose: the sea plane is transparent, so a
/// shallow floor sits within the depth buffer's resolution at altitude and
/// z-fights the surface into a shimmer. A deep floor keeps the two surfaces
/// far enough apart in depth to never fight, and reads as real ocean depth.
const SEA_FLOOR_M: f64 = -25.0;
/// Rolling-hill noise amplitude; slopes stay mostly under ~30 deg so
/// friction can hold a landed quad.
const HILL_AMP_M: f64 = 16.0;
/// Base wavelength of the largest hill octave, meters. Short enough that
/// several swells fit inside the rim ring.
const HILL_WAVELENGTH_M: f64 = 120.0;
/// Constant offset into the noise field: picks a patch with character
/// around the spawn instead of whatever happens to sit at the origin.
const HILL_OFFSET_M: (f64, f64) = (700.0, 1300.0);
/// The island interior sits this far above the sea on average, so only the
/// deepest valleys flood into lakes.
const HILL_LIFT_M: f64 = 2.0;
/// Domain-warp strength/scale: bends the noise lattice so hills and the rim
/// ring don't read as a geometric figure.
const WARP_AMP_M: f64 = 40.0;
const WARP_WAVELENGTH_M: f64 = 400.0;
/// Hills fade to a few percent near the spawn pad and reach full height by
/// this radius.
const CENTER_GENTLE_RADIUS_M: f64 = 12.0;
const CENTER_FULL_RADIUS_M: f64 = 70.0;
/// Rim mountains: foothills start at the foot radius (warped), the ridge
/// crests near the crest radius, height RIM_BASE_M +- RIM_VAR_M.
const RIM_FOOT_M: f64 = 170.0;
const RIM_CREST_M: f64 = 230.0;
const RIM_BASE_M: f64 = 30.0;
const RIM_VAR_M: f64 = 14.0;
const RIM_WAVELENGTH_M: f64 = 110.0;
/// Past the ridge the island falls into the sea (unwarped radius, so the
/// grid edge is guaranteed to be open water).
const SHORE_START_M: f64 = 235.0;
const SHORE_END_M: f64 = 290.0;

/// Concrete launch slab at the origin: its top is the spawn surface, baked
/// into the heightfield as an exact plateau (it aligns with the 2 m grid).
#[derive(Debug, Clone, Serialize)]
pub struct LaunchPad {
    /// Half edge length of the square slab, meters.
    pub half_extent_m: f64,
    /// Height of the slab surface above z = 0.
    pub top_m: f64,
    /// Visual thickness; the box sinks below grade to hide the terrain seam.
    pub thickness_m: f64,
}

impl LaunchPad {
    pub fn standard() -> Self {
        Self { half_extent_m: 4.0, top_m: 0.35, thickness_m: 0.5 }
    }
}

/// An inland lake sitting at its own surface height, independent of the global
/// ocean level. The lake occupies a circular disk in the x-y plane; the
/// physics engine checks these regions per contact point so a touchdown inside
/// the disk at or below the lake surface triggers a splash (crash) even when
/// the terrain height is above the global `water_level_m`.
#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct LakeRegion {
    /// Lake centre, physics frame (x east, y north).
    pub cx: f64,
    pub cy: f64,
    /// Horizontal radius of the lake disk, meters.
    pub radius_m: f64,
    /// Water surface elevation, meters. Set slightly above the terrain basin
    /// floor to avoid z-fighting between the lake mesh and the ground.
    pub surface_z: f64,
}

impl LakeRegion {
    /// True when the point (x, y) falls within the lake disk.
    #[inline]
    pub fn contains(&self, x: f64, y: f64) -> bool {
        (x - self.cx).hypot(y - self.cy) <= self.radius_m
    }
}

/// A river segment: an axis-aligned oriented bounding rectangle in the x-y
/// plane, sitting at a local water-surface elevation. A touchdown inside the
/// rectangle at or below `surface_z` triggers a splash (crash), exactly as
/// inland lakes do.
///
/// `cx`, `cy` — centre of the segment in the physics frame (x east, y north).
/// `half_along` — half-length along the flow direction (tangent), meters.
/// `half_across` — half-width across the flow (normal), meters.
/// `yaw_rad` — heading of the flow (+y = north, clockwise positive), radians.
/// `surface_z` — water surface elevation at this segment, meters.
///
/// The rectangle test is in the segment's local frame, so it handles diagonal
/// river reaches without the axis-aligned OBB gaps that an AABB would leave.
#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct RiverSegment {
    pub cx: f64,
    pub cy: f64,
    pub half_along: f64,
    pub half_across: f64,
    pub yaw_rad: f64,
    pub surface_z: f64,
}

impl RiverSegment {
    /// True when (x, y) falls inside this segment's oriented bounding rectangle.
    ///
    /// `yaw_rad` is the heading of the flow: 0 = north (+y), π/2 = east (+x),
    /// clockwise positive (matching the minimap compass convention).
    ///
    /// The flow tangent unit vector is `(sin(yaw), cos(yaw))` in world (x, y).
    /// The across unit vector is `(cos(yaw), -sin(yaw))`.
    ///
    /// We project the displacement (dx, dy) onto both axes and compare against
    /// the respective half-extents.
    #[inline]
    pub fn contains(&self, x: f64, y: f64) -> bool {
        let dx = x - self.cx;
        let dy = y - self.cy;
        let c = self.yaw_rad.cos();
        let s = self.yaw_rad.sin();
        // Flow direction: (sin, cos) = (s, c). Across: (cos, -sin) = (c, -s).
        let along  = dx * s + dy * c;
        let across = dx * c - dy * s;
        along.abs() <= self.half_along && across.abs() <= self.half_across
    }
}

/// Geo / local-frame origin metadata attached to a terrain.  Physics does not
/// use lat/lon; they are stored for display and export purposes only.
#[derive(Debug, Clone, Default, Serialize, Deserialize)]
pub struct TerrainOrigin {
    /// WGS-84 latitude of the grid origin, degrees (null → unknown).
    pub lat: Option<f64>,
    /// WGS-84 longitude of the grid origin, degrees (null → unknown).
    pub lon: Option<f64>,
    /// Altitude of the grid origin above mean sea level, metres.
    pub alt_m: f64,
    /// Local easting offset from some reference point, metres.
    pub x_m: f64,
    /// Local northing offset from some reference point, metres.
    pub y_m: f64,
}

/// Heightfield terrain: a rectangular (cols × rows) grid of heights centred
/// on the origin, sampled bilinearly.  Physics and the renderer read the same
/// grid, so the surface you see is exactly the surface you collide with.
///
/// width_m  — extent along the X (east) axis
/// height_m — extent along the Z (north) axis
/// cols     — grid columns: round(width_m  / spacing_m) + 1  (X axis)
/// rows     — grid rows:    round(height_m / spacing_m) + 1  (Z axis)
/// heights  — row-major: index iy * cols + ix; x from -width_m/2, y from -height_m/2
/// 1-byte-per-cell ground surface classification for multi-surface vehicle traction,
/// rolling resistance, wheel sink, and surface audio.
pub const SURFACE_GRASS: u8 = 0;
pub const SURFACE_ASPHALT: u8 = 1;
pub const SURFACE_GRAVEL: u8 = 2;
pub const SURFACE_SAND: u8 = 3;
pub const SURFACE_MUD: u8 = 4;

pub fn surface_name(code: u8) -> &'static str {
    match code {
        SURFACE_ASPHALT => "asphalt",
        SURFACE_GRAVEL => "gravel",
        SURFACE_SAND => "sand",
        SURFACE_MUD => "mud",
        _ => "grass",
    }
}

#[derive(Debug, Clone, Serialize)]
pub struct Terrain {
    /// Map width in metres (X / east axis).
    pub width_m: f64,
    /// Map depth in metres (Z / north axis).
    pub height_m: f64,
    /// Grid spacing, metres.
    pub spacing_m: f64,
    /// Grid columns along X: round(width_m / spacing_m) + 1.
    pub cols: usize,
    /// Grid rows along Z: round(height_m / spacing_m) + 1.
    pub rows: usize,
    /// Row-major heights: index iy * cols + ix.
    pub heights: Vec<f32>,
    /// Global ocean surface height: the renderer draws the world water plane
    /// here and a touchdown on terrain below it counts as a splash.
    pub water_level_m: f64,
    /// Inland lake regions, each at their own local surface height.
    pub lakes: Vec<LakeRegion>,
    /// River segments, each at their own local water-surface elevation.
    pub rivers: Vec<RiverSegment>,
    /// Optional north-increasing water raster. Its presence selects mesh-exact contacts.
    #[serde(skip_serializing_if = "Vec::is_empty")]
    pub surface_h: Vec<f32>,
    /// Geo / local-frame origin metadata (physics ignores lat/lon).
    pub origin: TerrainOrigin,
    /// Optional per-cell micro-terrain relief weight (0 = flat road/shoulder, 255 = full micro-relief).
    #[serde(skip)]
    pub road_mask: Vec<u8>,
    /// 1-byte-per-cell surface type raster (`SURFACE_GRASS..SURFACE_MUD`).
    #[serde(skip)]
    pub surface_type: Vec<u8>,
}

fn smoothstep(lo: f64, hi: f64, x: f64) -> f64 {
    let t = ((x - lo) / (hi - lo)).clamp(0.0, 1.0);
    t * t * (3.0 - 2.0 * t)
}

impl Terrain {
    /// None delegates the complete contact (including the floor) to the liner.
    pub fn contact_ground(&self, shapes:&crate::colliders::ColliderSet, p:DVec3)->Option<f64>{
        if shapes.bore_floor(p).is_some(){None}else{Some(crate::micro_terrain::micro_height_full(self,p.x,p.y))}
    }

    pub fn support_at(&self, shapes:&crate::colliders::ColliderSet,p:DVec3)->f64{
        shapes.bore_floor(p).unwrap_or_else(||crate::micro_terrain::micro_height_full(self,p.x,p.y))
    }

    fn analytic_height(x: f64, y: f64) -> f64 {
        // The slab plateau wins outright; the grid samples it exactly, and
        // bilinear interpolation bevels only the one-cell skirt around it.
        let pad = LaunchPad::standard();
        if x.abs() <= pad.half_extent_m && y.abs() <= pad.half_extent_m {
            return pad.top_m;
        }

        // Domain-warped coordinates: hills and the rim ring follow these so
        // nothing reads as a lattice or a circle.
        let wx = x + WARP_AMP_M * fbm2(x / WARP_WAVELENGTH_M, y / WARP_WAVELENGTH_M, 2, TERRAIN_SEED ^ 0x0001_0000);
        let wy = y + WARP_AMP_M * fbm2(x / WARP_WAVELENGTH_M, y / WARP_WAVELENGTH_M, 2, TERRAIN_SEED ^ 0x0002_0000);
        let r = x.hypot(y);
        let rw = wx.hypot(wy);

        // Rolling hills on an island base lifted above the sea; deep valleys
        // dip below WATER_LEVEL_M and flood into lakes. The spawn
        // surroundings stay gentle (but never dead flat).
        let hills = HILL_LIFT_M
            + HILL_AMP_M
                * fbm2(
                    (wx + HILL_OFFSET_M.0) / HILL_WAVELENGTH_M,
                    (wy + HILL_OFFSET_M.1) / HILL_WAVELENGTH_M,
                    5,
                    TERRAIN_SEED,
                );
        let hills =
            hills * (0.06 + 0.94 * smoothstep(CENTER_GENTLE_RADIUS_M, CENTER_FULL_RADIUS_M, r));

        // Rim mountain ring on the warped radius; t^2 keeps the foothills
        // gentle where the outer gates sit.
        let t = smoothstep(RIM_FOOT_M, RIM_CREST_M, rw);
        let rim = t
            * t
            * (RIM_BASE_M
                + RIM_VAR_M * fbm2(x / RIM_WAVELENGTH_M, y / RIM_WAVELENGTH_M, 3, TERRAIN_SEED ^ 0x0003_0000));

        // Past the ridge the island drops into the open sea. The shore band
        // uses the unwarped radius so the grid edge (and the clamp beyond
        // it) is guaranteed underwater seafloor.
        let shore = smoothstep(SHORE_START_M, SHORE_END_M, r);
        (hills + rim) * (1.0 - shore) + SEA_FLOOR_M * shore
    }

    /// Generate the default island world on a square grid.
    /// `size_m` is used for both width and height — the grid stays square.
    pub fn generate(size_m: f64, spacing_m: f64) -> Self {
        let cols = (size_m / spacing_m).round() as usize + 1;
        let rows = cols; // square
        let half = size_m / 2.0;
        let mut heights = Vec::with_capacity(cols * rows);
        for iy in 0..rows {
            for ix in 0..cols {
                let x = ix as f64 * spacing_m - half;
                let y = iy as f64 * spacing_m - half;
                heights.push(Self::analytic_height(x, y) as f32);
            }
        }
        // Three inland lakes in confirmed terrain basins, each well above sea level.
        //
        // Lake 1 (-96, -108): original mountain lake — floor ~0.08 m, surface 0.33 m,
        //   radius 14 m covers the sub-0.5 m bowl.
        //
        // Lake 2 (30, 120): north-interior basin — floor ~0.31 m, surface 0.61 m,
        //   radius 12 m covers the bowl up to the ~0.81 m contour.
        //
        // Lake 3 (150, 104): east-interior highland lake — floor ~2.56 m,
        //   surface 2.86 m, radius 10 m covers the bowl up to the ~3.06 m contour.
        let lakes = vec![
            LakeRegion {
                cx: -96.0,
                cy: -108.0,
                radius_m: 14.0,
                surface_z: 0.33,
            },
            LakeRegion {
                cx: 30.0,
                cy: 120.0,
                radius_m: 12.0,
                surface_z: 0.61,
            },
            LakeRegion {
                cx: 150.0,
                cy: 104.0,
                radius_m: 10.0,
                surface_z: 2.86,
            },
        ];
        let mut t = Self {
            width_m: size_m,
            height_m: size_m,
            spacing_m,
            cols,
            rows,
            heights,
            water_level_m: WATER_LEVEL_M,
            lakes,
            rivers: Vec::new(),
            surface_h: Vec::new(),
            origin: TerrainOrigin::default(),
            road_mask: Vec::new(),
            surface_type: Vec::new(),
        };
        t.rebuild_default_surfaces();
        t
    }

    /// Flat terrain (z = 0 everywhere): the default for engines used on
    /// their own, and identical to the pre-terrain ground plane. The water
    /// table sits far below so nothing ever splashes.
    pub fn flat() -> Self {
        Self {
            width_m: 2.0,
            height_m: 2.0,
            spacing_m: 1.0,
            cols: 3,
            rows: 3,
            heights: vec![0.0; 9],
            water_level_m: -100.0,
            lakes: Vec::new(),
            rivers: Vec::new(),
            surface_h: Vec::new(),
            origin: TerrainOrigin::default(),
            road_mask: Vec::new(),
            surface_type: Vec::new(),
        }
    }

    /// Bake a fast per-cell micro-terrain road suppression raster from flat
    /// `[x0, y0, radius0, ...]` road sample circles so paved roads and gravel
    /// shoulders never get micro-terrain bumps poking through them.
    pub fn set_road_mask_samples(&mut self, flat_xyr: &[f32]) {
        if flat_xyr.len() < 3 || self.cols < 2 || self.rows < 2 {
            self.road_mask.clear();
            return;
        }
        let mut mask = vec![255u8; self.cols * self.rows];
        let half_w = self.width_m * 0.5;
        let half_h = self.height_m * 0.5;
        let fade_m = 2.6f64;
        for chunk in flat_xyr.chunks_exact(3) {
            let rx = chunk[0] as f64;
            let ry = chunk[1] as f64;
            let rad = (chunk[2] as f64).max(1.5);
            let outer = rad + fade_m;
            let ix0 = (((rx - outer + half_w) / self.spacing_m).floor() as isize).clamp(0, self.cols as isize - 1) as usize;
            let ix1 = (((rx + outer + half_w) / self.spacing_m).ceil() as isize).clamp(0, self.cols as isize - 1) as usize;
            let iy0 = (((ry - outer + half_h) / self.spacing_m).floor() as isize).clamp(0, self.rows as isize - 1) as usize;
            let iy1 = (((ry + outer + half_h) / self.spacing_m).ceil() as isize).clamp(0, self.rows as isize - 1) as usize;
            for iy in iy0..=iy1 {
                let wy = iy as f64 * self.spacing_m - half_h;
                for ix in ix0..=ix1 {
                    let wx = ix as f64 * self.spacing_m - half_w;
                    let d = (wx - rx).hypot(wy - ry);
                    if d < outer {
                        let w = (smoothstep(rad, outer, d) * 255.0).round() as u8;
                        let idx = iy * self.cols + ix;
                        if w < mask[idx] {
                            mask[idx] = w;
                        }
                    }
                }
            }
        }
        self.road_mask = mask;
        self.rebuild_default_surfaces();
    }

    /// Populate the 1-byte-per-cell `surface_type` raster from elevation (beach sand),
    /// lake/river shorelines (wet mud), and `road_mask` (asphalt core + gravel shoulders).
    pub fn rebuild_default_surfaces(&mut self) {
        if self.cols < 2 || self.rows < 2 || self.heights.len() != self.cols * self.rows {
            self.surface_type.clear();
            return;
        }
        let n = self.cols * self.rows;
        let mut surf = vec![SURFACE_GRASS; n];
        let half_w = self.width_m * 0.5;
        let half_h = self.height_m * 0.5;
        let has_road = self.road_mask.len() == n;
        let wl = self.water_level_m;

        for iy in 0..self.rows {
            let wy = iy as f64 * self.spacing_m - half_h;
            for ix in 0..self.cols {
                let idx = iy * self.cols + ix;
                let wx = ix as f64 * self.spacing_m - half_w;
                let h = self.heights[idx] as f64;

                // 1) Coastal beaches & shallow shorelines -> Sand
                if wl > -50.0 && h <= wl + 1.85 {
                    surf[idx] = SURFACE_SAND;
                }

                // 2) Inland lake margins -> Mud
                for lake in &self.lakes {
                    let d = (wx - lake.cx).hypot(wy - lake.cy);
                    if d <= lake.radius_m + 7.5 {
                        surf[idx] = SURFACE_MUD;
                        break;
                    }
                }

                // 3) River bank margins -> Mud
                if surf[idx] != SURFACE_MUD {
                    for seg in &self.rivers {
                        let dx = wx - seg.cx;
                        let dy = wy - seg.cy;
                        let (sy, cy) = seg.yaw_rad.sin_cos();
                        let local_x = dx * cy + dy * sy;
                        let local_y = -dx * sy + dy * cy;
                        if local_x.abs() <= seg.half_along + 4.0 && local_y.abs() <= seg.half_across + 5.5 {
                            surf[idx] = SURFACE_MUD;
                            break;
                        }
                    }
                }

                // 4) Paved road core & gravel road shoulders override natural ground
                if has_road {
                    let rm = self.road_mask[idx];
                    if rm <= 72 {
                        surf[idx] = SURFACE_ASPHALT;
                    } else if rm <= 198 {
                        surf[idx] = SURFACE_GRAVEL;
                    }
                }
            }
        }
        self.surface_type = surf;
    }

    /// Paint explicit circular surface zones (`[x, y, radius, surface_code, ...]`)
    /// onto `surface_type` (e.g. gravel parking lots, gravel trails, mud bogs, sand).
    pub fn paint_surface_zones(&mut self, flat_xyrk: &[f32]) {
        if self.cols < 2 || self.rows < 2 {
            return;
        }
        if self.surface_type.len() != self.cols * self.rows {
            self.rebuild_default_surfaces();
        }
        if self.surface_type.len() != self.cols * self.rows {
            return;
        }
        let half_w = self.width_m * 0.5;
        let half_h = self.height_m * 0.5;
        for chunk in flat_xyrk.chunks_exact(4) {
            let cx = chunk[0] as f64;
            let cy = chunk[1] as f64;
            let rad = (chunk[2] as f64).max(1.0);
            let kind = (chunk[3].round() as i32).clamp(0, 4) as u8;
            let ix0 = (((cx - rad + half_w) / self.spacing_m).floor() as isize).clamp(0, self.cols as isize - 1) as usize;
            let ix1 = (((cx + rad + half_w) / self.spacing_m).ceil() as isize).clamp(0, self.cols as isize - 1) as usize;
            let iy0 = (((cy - rad + half_h) / self.spacing_m).floor() as isize).clamp(0, self.rows as isize - 1) as usize;
            let iy1 = (((cy + rad + half_h) / self.spacing_m).ceil() as isize).clamp(0, self.rows as isize - 1) as usize;
            let r2 = rad * rad;
            for iy in iy0..=iy1 {
                let wy = iy as f64 * self.spacing_m - half_h;
                let dy = wy - cy;
                for ix in ix0..=ix1 {
                    let wx = ix as f64 * self.spacing_m - half_w;
                    let dx = wx - cx;
                    if dx * dx + dy * dy <= r2 {
                        self.surface_type[iy * self.cols + ix] = kind;
                    }
                }
            }
        }
    }

    /// Nearest-cell 1-byte surface code at world `(x, y)`.
    #[inline]
    pub fn surface_at(&self, x: f64, y: f64) -> u8 {
        if self.surface_type.len() == self.cols * self.rows && self.cols >= 2 && self.rows >= 2 {
            let half_w = self.width_m * 0.5;
            let half_h = self.height_m * 0.5;
            let ix = (((x + half_w) / self.spacing_m).round() as isize).clamp(0, self.cols as isize - 1) as usize;
            let iy = (((y + half_h) / self.spacing_m).round() as isize).clamp(0, self.rows as isize - 1) as usize;
            return self.surface_type[iy * self.cols + ix];
        }
        let rw = self.road_relief_weight(x, y);
        if rw < 0.28 {
            return SURFACE_ASPHALT;
        }
        if rw < 0.78 {
            return SURFACE_GRAVEL;
        }
        SURFACE_GRASS
    }

    /// Bilinear micro-terrain relief weight in `[0.0, 1.0]` (`0.0` on paved roads).
    #[inline]
    pub fn road_relief_weight(&self, x: f64, y: f64) -> f64 {
        if self.road_mask.len() != self.cols * self.rows || self.cols < 2 || self.rows < 2 {
            return 1.0;
        }
        let half_w = self.width_m * 0.5;
        let half_h = self.height_m * 0.5;
        let gx = ((x + half_w) / self.spacing_m).clamp(0.0, (self.cols - 1) as f64);
        let gy = ((y + half_h) / self.spacing_m).clamp(0.0, (self.rows - 1) as f64);
        let ix = (gx as usize).min(self.cols - 2);
        let iy = (gy as usize).min(self.rows - 2);
        let fx = gx - ix as f64;
        let fy = gy - iy as f64;
        let s = |jx: usize, jy: usize| self.road_mask[jy * self.cols + jx] as f64;
        let w = s(ix, iy) * (1.0 - fx) * (1.0 - fy)
            + s(ix + 1, iy) * fx * (1.0 - fy)
            + s(ix, iy + 1) * (1.0 - fx) * fy
            + s(ix + 1, iy + 1) * fx * fy;
        w * (1.0 / 255.0)
    }

    /// Replace the river-segment list. Called by the WASM layer after the JS
    /// frontend traces the river mesh, so the physics knows the water surface
    /// of each reach and can trigger splash/crash on contact.
    pub fn set_river_segments(&mut self, segs: Vec<RiverSegment>) {
        self.rivers = segs;
    }

    /// Returns the effective water surface height at (x, y) for splash
    /// detection. Lakes are checked first (exact disk test), then river
    /// segments (oriented bounding rectangle), then the global ocean applies.
    /// A contact is a splash when the contact z is below this value.
    pub fn splash_level_at(&self, x: f64, y: f64) -> f64 {
        if !self.surface_h.is_empty() {
            return self.sample_grid(&self.surface_h, x, y);
        }
        for lake in &self.lakes {
            if lake.contains(x, y) {
                return lake.surface_z;
            }
        }
        for seg in &self.rivers {
            if seg.contains(x, y) {
                return seg.surface_z;
            }
        }
        self.water_level_m
    }

    /// Bilinear surface height; coordinates clamp to the terrain edge.
    ///
    /// Supports non-square grids: x maps to cols (width_m), y maps to rows (height_m).
    /// Index formula: iy * cols + ix.
    pub fn height_at(&self, x: f64, y: f64) -> f64 {
        self.sample_grid(&self.heights, x, y)
    }

    fn sample_grid(&self, grid: &[f32], x: f64, y: f64) -> f64 {
        let half_w = self.width_m  / 2.0;
        let half_h = self.height_m / 2.0;
        let max_col = (self.cols - 1) as f64;
        let max_row = (self.rows - 1) as f64;
        // Map world X → fractional column, Y → fractional row
        let gx = ((x + half_w) / self.spacing_m).clamp(0.0, max_col);
        let gy = ((y + half_h) / self.spacing_m).clamp(0.0, max_row);
        let ix = (gx as usize).min(self.cols - 2);
        let iy = (gy as usize).min(self.rows - 2);
        let fx = gx - ix as f64;
        let fy = gy - iy as f64;
        let h = |jx: usize, jy: usize| grid[jy * self.cols + jx] as f64;
        let h00 = h(ix,     iy);
        let h10 = h(ix + 1, iy);
        let h01 = h(ix,     iy + 1);
        let h11 = h(ix + 1, iy + 1);
        if !self.surface_h.is_empty() {
            // PlaneGeometry splits each quad SW to NE in physics space.
            return if fx >= fy {
                h00 + fx * (h10 - h00) + fy * (h11 - h10)
            } else {
                h00 + fy * (h01 - h00) + fx * (h11 - h01)
            };
        }
        h00 * (1.0 - fx) * (1.0 - fy) + h10 * fx * (1.0 - fy)
            + h01 * (1.0 - fx) * fy + h11 * fx * fy
    }

    /// Exact barycentric height of the rendered macro Three.js terrain mesh at `(x, y)`.
    /// Mirrors `renderer-terrain-sun.js` render-only vertex offsets (launch-pad sink
    /// and underwater shelf sink) and exact `(a, b, c) / (b, d, c)` quad triangulation
    /// so the sliding micro-terrain perimeter stitches dead-flush onto the macro mesh
    /// with zero vertical gap or see-through boundary tear.
    pub fn mesh_triangle_height_at(&self, x: f64, y: f64, sink_launch_pad: bool) -> f64 {
        let half_w = self.width_m / 2.0;
        let half_h = self.height_m / 2.0;
        let max_col = (self.cols - 1) as f64;
        let max_row = (self.rows - 1) as f64;
        let gx = ((x + half_w) / self.spacing_m).clamp(0.0, max_col);
        let gy = ((y + half_h) / self.spacing_m).clamp(0.0, max_row);
        let ix = (gx as usize).min(self.cols - 2);
        let iy = (gy as usize).min(self.rows - 2);
        let fx = gx - ix as f64;
        let fy = gy - iy as f64;
        let pad = LaunchPad::standard();
        let wl = self.water_level_m;
        let vert_h = |jx: usize, jy: usize| -> f64 {
            let mut h = self.heights[jy * self.cols + jx] as f64;
            if sink_launch_pad {
                let vx = jx as f64 * self.spacing_m - half_w;
                let vy = jy as f64 * self.spacing_m - half_h;
                if vx.abs() <= pad.half_extent_m && vy.abs() <= pad.half_extent_m {
                    h -= 0.15;
                }
            }
            if h < wl {
                h -= (0.6 - (wl - h)).max(0.0);
            }
            h
        };
        let h00 = vert_h(ix, iy);
        let h10 = vert_h(ix + 1, iy);
        let h01 = vert_h(ix, iy + 1);
        let h11 = vert_h(ix + 1, iy + 1);
        // renderer-terrain-sun.js winds each cell as (a, b, c) + (b, d, c)
        // where a=(0,0), b=(1,0), c=(0,1), d=(1,1) -> diagonal fx + fy = 1.
        if fx + fy <= 1.0 {
            h00 + fx * (h10 - h00) + fy * (h01 - h00)
        } else {
            h11 + (1.0 - fx) * (h01 - h11) + (1.0 - fy) * (h10 - h11)
        }
    }

    /// Outward surface normal from central height differences.
    pub fn normal_at(&self, x: f64, y: f64) -> DVec3 {
        let e = self.spacing_m;
        let dhdx = (self.height_at(x + e, y) - self.height_at(x - e, y)) / (2.0 * e);
        let dhdy = (self.height_at(x, y + e) - self.height_at(x, y - e)) / (2.0 * e);
        DVec3::new(-dhdx, -dhdy, 1.0).normalize()
    }
}

/// Static world geometry shared by every drone in the simulation.
#[derive(Debug, Clone)]
pub struct World {
    pub gates: Vec<Gate>,
    pub terrain: Rc<Terrain>,
    pub pad: LaunchPad,
    /// Procedural asset colliders (trees, buildings, wires, ...) pushed in
    /// by the frontend after it builds the world layout. Starts empty.
    pub colliders: Rc<crate::colliders::ColliderSet>,
}

impl World {
    pub fn default_track() -> Self {
        let terrain = Rc::new(Terrain::generate(600.0, 2.0));

        /// Gate sizes as (major radius, tube radius), small / medium / large.
        const GATE_SIZES: [(f64, f64); 3] = [(0.9, 0.06), (1.5, 0.08), (2.5, 0.12)];
        /// Keep the racing line above the rolling terrain between gates.
        /// The frontend venue tests also check these approaches against scenery.
        const GATE_GROUND_CLEARANCE_M: f64 = 2.2;
        /// Course waypoints as (x, y, size index into GATE_SIZES): a loop
        /// that starts near the spawn pad, rings the map counterclockwise
        /// over the hills, and closes back on itself. Every gate after the
        /// first sits well outside the gentle spawn area.
        const WAYPOINTS: [(f64, f64, usize); 14] = [
            (30.0, 0.0, 2), // start gate, at the edge of the gentle zone
            (73.0, 27.0, 1),
            (119.0, 58.0, 2),
            (163.0, 122.0, 1),
            (135.0, 147.0, 0),
            (53.0, 129.0, 1),
            (-50.0, 170.0, 2),
            (-136.0, 120.0, 1),
            (-160.0, 40.0, 0),
            (-154.0, -60.0, 2),
            (-90.0, -130.0, 1),
            (-12.0, -180.0, 0),
            (61.0, -143.0, 1),
            (35.0, -56.0, 2),
        ];

        let gates = WAYPOINTS
            .iter()
            .enumerate()
            .map(|(i, &(x, y, size))| {
                let (radius_m, tube_radius_m) = GATE_SIZES[size];
                // Each opening faces the next gate on the loop. The opening
                // normal is (sin yaw, cos yaw) (yaw = 0 → +y/north), so to aim
                // it at the next gate the yaw is atan2(Δeast, Δnorth). (The old
                // atan2(Δnorth, Δeast) − 90° form is the NEGATION of this and
                // mirrored every gate's opening off the racing line.)
                let (nx, ny, _) = WAYPOINTS[(i + 1) % WAYPOINTS.len()];
                let yaw_rad = (nx - x).atan2(ny - y);
                // Sit the gate on the terrain (or the water surface when the
                // ground below is flooded): ring bottom clears the surface.
                let z = terrain.height_at(x, y).max(terrain.water_level_m)
                    + radius_m
                    + tube_radius_m
                    + GATE_GROUND_CLEARANCE_M;
                Gate {
                    shape: GateShape::Octa,
                    center: DVec3::new(x, y, z),
                    yaw_rad,
                    pitch_rad: 0.0,
                    roll_rad: 0.0,
                    radius_m,
                    tube_radius_m,
                }
            })
            .collect();

        Self {
            gates,
            terrain,
            pad: LaunchPad::standard(),
            colliders: Rc::new(crate::colliders::ColliderSet::default()),
        }
    }

    /// Replace the world's collidable gates (e.g. when a custom race course is
    /// armed). `resolve_collisions` reads `self.gates` every step, so swapping
    /// the list is all it takes for the new course's frames to physically
    /// collide. Pass an empty Vec to clear (no gate physics) when a race ends.
    pub fn set_gates(&mut self, gates: Vec<Gate>) {
        self.gates = gates;
    }

    /// Resolve collisions between a drone (a sphere of `drone_radius`) and
    /// every gate tube: push out of penetration, bounce the normal velocity,
    /// scrub the tangential one. Returns true when the hit was hard enough
    /// to count as a crash; the caller disarms.
    pub fn resolve_collisions(&self, state: &mut DroneState, drone_radius: f64) -> bool {
        let mut crashed = false;
        for gate in &self.gates {
            let offset = state.position - gate.center;
            let contact_radius = gate.tube_radius_m + drone_radius;
            // Avoid basis/trigonometry work for distant gates, including square corners.
            let bound = gate.radius_m * std::f64::consts::SQRT_2 + contact_radius;
            if gate.radius_m <= 0.0 || offset.length_squared() > bound * bound {
                continue;
            }
            let (right, up, _) = gate.basis();
            let (x, y) = gate.rail(offset.dot(right), offset.dot(up));
            let radial = right * x + up * y;
            let ring_point = gate.center + radial;
            let to_drone = state.position - ring_point;
            let dist = to_drone.length();
            if dist >= contact_radius {
                continue;
            }
            let normal = if dist > 1e-9 { to_drone / dist } else { radial.normalize() };
            state.position = ring_point + normal * contact_radius;

            let v = state.linear_velocity;
            let v_n = v.dot(normal);
            if v_n < 0.0 {
                if -v_n > GATE_CRASH_SPEED {
                    crashed = true;
                }
                let v_t = v - normal * v_n;
                state.linear_velocity =
                    v_t * GATE_TANGENTIAL_KEEP - normal * v_n * GATE_RESTITUTION;
            }
        }
        // God mode: the bounce above still resolves, but the hit never
        // counts as a crash (and so never disarms the caller's FC).
        let crashed = crashed && !state.god_mode;
        if crashed {
            state.crashed = true;
        }
        crashed
    }
}

impl Default for World {
    fn default() -> Self {
        Self::default_track()
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn square_corner_is_open_and_polygon_edges_are_solid() {
        let mut world = world_with_gate();
        let g = &world.gates[0];
        let corner = g.center + DVec3::new(1.06, 0.0, 1.06);
        let mut state = state_at(corner, DVec3::ZERO);
        world.resolve_collisions(&mut state, 0.05);
        assert_eq!(state.position, corner);
        for (shape, sides) in [(GateShape::Tri, 3), (GateShape::Penta, 5), (GateShape::Hexa, 6)] {
            let g = &mut world.gates[0];
            g.shape = shape;
            g.roll_rad = 0.47;
            g.pitch_rad = -0.62;
            let (right, up, normal) = g.basis();
            let (s, c) = (std::f64::consts::PI / sides as f64).sin_cos();
            let edge = g.center + (right * c + up * s) * c * g.radius_m;
            let mut state = state_at(edge - normal * 0.05, normal * 6.0);
            assert!(world.resolve_collisions(&mut state, 0.05));
            assert!((state.position.distance(edge) - 0.13).abs() < 1e-9);
        }
    }

    fn world_with_gate() -> World {
        World {
            gates: vec![Gate {
                shape: Default::default(),
                center: DVec3::new(10.0, 0.0, 3.0),
                yaw_rad: 0.0, // opening faces +y, ring in the x-z plane
                pitch_rad: 0.0,
                roll_rad: 0.0,
                radius_m: 1.5,
                tube_radius_m: 0.08,
            }],
            terrain: Rc::new(Terrain::flat()),
            pad: LaunchPad::standard(),
            colliders: Rc::new(crate::colliders::ColliderSet::default()),
        }
    }

    fn state_at(pos: DVec3, vel: DVec3) -> DroneState {
        DroneState {
            position: pos,
            linear_velocity: vel,
            ..DroneState::default()
        }
    }

    #[test]
    fn test_flying_through_center_is_clear() {
        let world = world_with_gate();
        let mut state = state_at(DVec3::new(10.0, 0.0, 3.0), DVec3::new(0.0, 5.0, 0.0));
        let crashed = world.resolve_collisions(&mut state, 0.05);
        assert!(!crashed);
        assert_eq!(state.position, DVec3::new(10.0, 0.0, 3.0));
        assert_eq!(state.linear_velocity, DVec3::new(0.0, 5.0, 0.0));
    }

    #[test]
    fn test_penetration_is_pushed_out() {
        let world = world_with_gate();
        // 5 cm inside the tube circle at the top of the ring (x-z plane).
        let mut state = state_at(DVec3::new(10.0, 0.0, 4.45), DVec3::ZERO);
        world.resolve_collisions(&mut state, 0.05);
        let to_ring = state.position - DVec3::new(10.0, 0.0, 4.5);
        assert!(
            (to_ring.length() - 0.13).abs() < 1e-9,
            "should rest on the contact shell, at {to_ring:?}"
        );
    }

    #[test]
    fn test_slow_touch_bounces_without_crash() {
        let world = world_with_gate();
        let mut state = state_at(
            DVec3::new(10.0, -0.1, 4.45),
            DVec3::new(0.0, 1.0, 0.5), // drifting up into the tube from below
        );
        // Move so we actually contact: place right at the tube.
        state.position = DVec3::new(10.0, 0.0, 4.40);
        let crashed = world.resolve_collisions(&mut state, 0.05);
        assert!(!crashed, "a 0.5 m/s graze is not a crash");
        assert!(state.linear_velocity.z <= 0.0, "normal velocity should reflect");
    }

    #[test]
    fn test_fast_hit_crashes() {
        let world = world_with_gate();
        let mut state = state_at(
            DVec3::new(10.0, 0.0, 4.40),
            DVec3::new(0.0, 0.0, 8.0), // slamming up into the tube
        );
        let crashed = world.resolve_collisions(&mut state, 0.05);
        assert!(crashed);
        assert!(state.crashed);
        assert!(
            state.linear_velocity.z < 0.0 && state.linear_velocity.z > -8.0,
            "bounce keeps only part of the speed, got {}",
            state.linear_velocity.z
        );
    }

    #[test]
    fn test_god_mode_fast_hit_bounces_without_crash() {
        let world = world_with_gate();
        let mut state = state_at(
            DVec3::new(10.0, 0.0, 4.40),
            DVec3::new(0.0, 0.0, 8.0), // same slam as test_fast_hit_crashes
        );
        state.god_mode = true;
        let crashed = world.resolve_collisions(&mut state, 0.05);
        assert!(!crashed, "god mode must not report a crash to the caller");
        assert!(!state.crashed, "god mode must not set the crashed flag");
        assert!(
            state.linear_velocity.z < 0.0,
            "the bounce must still resolve physically, got {}",
            state.linear_velocity.z
        );
    }

    #[test]
    fn test_terrain_pad_plateau_at_spawn() {
        let t = Terrain::generate(400.0, 2.0);
        let pad = LaunchPad::standard();
        // The slab top is an exact plateau (grid-aligned), level everywhere.
        for (x, y) in [(0.0, 0.0), (-1.5, 0.0), (3.9, 3.9), (-3.9, 3.9), (2.0, -3.0)] {
            // Heights are stored as f32, so compare within f32 precision.
            assert!(
                (t.height_at(x, y) - pad.top_m).abs() < 1e-6,
                "({x},{y}) must be on the slab top"
            );
        }
        // Normals sample +-1 grid cell, so check them one cell in from the
        // edge, where the skirt bevel can't bleed into the differences.
        for (x, y) in [(0.0, 0.0), (-1.5, 0.0), (2.0, 1.0), (-2.0, -2.0)] {
            assert!(t.normal_at(x, y).z > 0.999, "slab must be level at ({x},{y})");
        }
        // Just off the slab the terrain stays gentle: no cliff to fall off.
        for (x, y) in [(10.0, 0.0), (0.0, -12.0), (8.0, 8.0), (-11.0, 5.0)] {
            assert!(t.height_at(x, y).abs() < 1.5, "({x},{y}) near spawn too rough");
        }
    }

    #[test]
    fn test_terrain_island_profile() {
        let t = Terrain::generate(600.0, 2.0);
        // Mid-island ring (clear of both the gentle center and the rim
        // foot): proper rolling hills, never mountains.
        let mut max_h: f64 = f64::MIN;
        let mut min_h: f64 = f64::MAX;
        for i in 0..256 {
            let a = i as f64 / 256.0 * std::f64::consts::TAU;
            let r = 80.0 + 50.0 * (i % 2) as f64;
            let h = t.height_at(r * a.cos(), r * a.sin());
            max_h = max_h.max(h);
            min_h = min_h.min(h);
        }
        assert!(max_h > 6.0, "hills should rise well above the base, got {max_h}");
        assert!(max_h < 22.0, "mid-island hills should not be mountains, got {max_h}");
        assert!(min_h < 1.5, "valleys should cut below the base, got {min_h}");
        assert!(min_h > -8.0, "valleys should not be chasms, got {min_h}");

        // The rim ridge rings the island: the highest point along every
        // bearing through the rim band is a real mountain.
        for i in 0..32 {
            let a = i as f64 / 32.0 * std::f64::consts::TAU;
            let mut crest: f64 = f64::MIN;
            let mut r = 170.0;
            while r <= 270.0 {
                crest = crest.max(t.height_at(r * a.cos(), r * a.sin()));
                r += 2.0;
            }
            assert!(crest > 8.0, "rim too low along bearing {i}: {crest}");
            assert!(crest < 55.0, "rim absurdly tall along bearing {i}: {crest}");
        }

        // Beyond the shore it is open sea in every direction, and the grid
        // edge clamp continues seafloor (no invisible walls, ever).
        for (x, y) in [(0.0, 298.0), (298.0, 0.0), (-298.0, 0.0), (298.0, 298.0), (1000.0, -50.0)] {
            let h = t.height_at(x, y);
            assert!(h < t.water_level_m, "({x},{y}) should be under water, got {h}");
        }
    }

    #[test]
    fn test_terrain_is_deterministic() {
        let a = Terrain::generate(600.0, 2.0);
        let b = Terrain::generate(600.0, 2.0);
        assert_eq!(a.heights, b.heights, "same seed must yield identical terrain");
    }

    #[test]
    fn test_terrain_bilinear_matches_grid_and_interpolates() {
        let t = Terrain::generate(400.0, 2.0);
        // Exactly on a grid node (90, 80): index lookup must match.
        let ix = ((90.0 + 200.0) / 2.0) as usize;
        let iy = ((80.0 + 200.0) / 2.0) as usize;
        let node = t.heights[iy * t.cols + ix] as f64;
        assert!((t.height_at(90.0, 80.0) - node).abs() < 1e-12);
        // Midpoint of a cell edge is the average of its two nodes.
        let right = t.heights[iy * t.cols + ix + 1] as f64;
        assert!((t.height_at(91.0, 80.0) - (node + right) / 2.0).abs() < 1e-12);
    }

    #[test]
    fn test_terrain_clamps_outside_bounds() {
        let t = Terrain::generate(600.0, 2.0);
        assert_eq!(t.height_at(700.0, 700.0), t.height_at(300.0, 300.0));
        assert!(t.normal_at(5000.0, 0.0).is_finite());
    }

    #[test]
    fn test_flat_terrain_is_zero_everywhere() {
        let t = Terrain::flat();
        assert_eq!(t.height_at(123.0, -456.0), 0.0);
        assert_eq!(t.normal_at(7.0, 7.0), DVec3::Z);
    }

    #[test]
    fn test_default_track_course_layout() {
        let world = World::default_track();
        assert_eq!(world.terrain.width_m, 600.0, "island map (600 m side)");
        assert!(world.gates.len() >= 10, "got {} gates", world.gates.len());

        // At least three distinct gate sizes.
        let mut radii: Vec<i64> =
            world.gates.iter().map(|g| (g.radius_m * 1000.0).round() as i64).collect();
        radii.sort_unstable();
        radii.dedup();
        assert!(radii.len() >= 3, "want >= 3 gate sizes, got {radii:?}");

        let half = world.terrain.width_m / 2.0;
        for (i, g) in world.gates.iter().enumerate() {
            let r = g.center.x.hypot(g.center.y);
            if i == 0 {
                assert!(r >= 30.0 - 1e-9, "start gate at the clearing edge");
            } else {
                assert!(r > 30.0, "gate {i} too close to the spawn pad");
            }
            assert!(g.center.x.abs() < half && g.center.y.abs() < half, "gate {i} off the map");
            // Gates sit on the terrain (or the water over a flooded valley):
            // ring bottom above the surface, not floating.
            let ground = world
                .terrain
                .height_at(g.center.x, g.center.y)
                .max(world.terrain.water_level_m);
            let bottom = g.center.z - g.radius_m - g.tube_radius_m;
            assert!(bottom > ground, "gate {i} is buried");
            assert!(bottom - ground < 3.0, "gate {i} floats too high");
        }
    }

    #[test]
    fn test_yawed_gate_collides_in_world_frame() {
        let mut world = world_with_gate();
        world.gates[0].yaw_rad = std::f64::consts::FRAC_PI_2; // opening now faces -x
        // Top of the rotated ring is still straight above the center.
        let mut state = state_at(DVec3::new(10.0, 0.0, 4.45), DVec3::ZERO);
        world.resolve_collisions(&mut state, 0.05);
        let to_ring = state.position - DVec3::new(10.0, 0.0, 4.5);
        assert!((to_ring.length() - 0.13).abs() < 1e-9, "pushed to shell: {to_ring:?}");
    }

    // BUG-1: a custom race course installed via World::set_gates must collide
    // exactly like the baked gates (same resolve_collisions path). Fly the
    // drone into the frame rail and assert it is pushed out, not passed through.
    #[test]
    fn test_set_gates_installs_collidable_frames() {
        let mut world = World::default_track();
        world.set_gates(vec![Gate {
            shape: Default::default(),
            center: DVec3::new(0.0, 0.0, 5.0),
            yaw_rad: 0.0,
            pitch_rad: 0.0,
            roll_rad: 0.0,
            radius_m: 2.0,
            tube_radius_m: 0.1,
        }]);
        // Sit 5 cm inside the top rail (ring top is at z = 5 + 2 = 7).
        let mut state = state_at(DVec3::new(0.0, 0.0, 6.95), DVec3::ZERO);
        world.resolve_collisions(&mut state, 0.05);
        let to_ring = state.position - DVec3::new(0.0, 0.0, 7.0);
        assert!(
            (to_ring.length() - 0.15).abs() < 1e-9,
            "drone must be pushed onto the rail shell (tube+drone radius), got {to_ring:?}"
        );
        // An empty set clears gate physics: nothing collides anywhere.
        world.set_gates(vec![]);
        let mut state2 = state_at(DVec3::new(0.0, 0.0, 6.95), DVec3::ZERO);
        let crashed = world.resolve_collisions(&mut state2, 0.05);
        assert!(!crashed);
        assert_eq!(state2.position, DVec3::new(0.0, 0.0, 6.95), "cleared gates must not collide");
    }

    // BUG-1: a PITCHED gate (opening tilted up) must collide on its tilted rail
    // and remain passable through its (tilted) open center — the geometry must
    // honour pitch/roll, not just yaw.
    #[test]
    fn test_pitched_gate_collides_on_tilted_rail_and_passes_center() {
        let mut world = world_with_gate();
        // 45° pitch up; opening normal tilts from +y toward +z.
        let pitch = std::f64::consts::FRAC_PI_4;
        world.gates[0] = Gate {
            shape: Default::default(),
            center: DVec3::new(10.0, 0.0, 3.0),
            yaw_rad: 0.0,
            pitch_rad: pitch,
            roll_rad: 0.0,
            radius_m: 1.5,
            tube_radius_m: 0.08,
        };
        let (right, up, fwd) = world.gates[0].basis();
        // Sanity: with yaw 0, pitch up, right stays +x, normal tilts up.
        assert!((right - DVec3::new(1.0, 0.0, 0.0)).length() < 1e-9);
        assert!(fwd.z > 0.0 && fwd.y > 0.0, "pitched-up normal leans toward +z");

        // Place a point just inside the tube at a point ON the tilted ring: the
        // "up" rail of the ring, center + up*radius, nudged 5 cm inward.
        let rail = world.gates[0].center + up * 1.5;
        let mut state = state_at(rail - up * 0.05, DVec3::ZERO);
        world.resolve_collisions(&mut state, 0.05);
        let to_rail = state.position - rail;
        assert!(
            (to_rail.length() - 0.13).abs() < 1e-9,
            "pushed onto the tilted rail shell, got {to_rail:?}"
        );

        // Flying through the (tilted) center along the opening normal is clear.
        let mut center_state = state_at(world.gates[0].center, fwd * 5.0);
        let crashed = world.resolve_collisions(&mut center_state, 0.05);
        assert!(!crashed);
        assert_eq!(center_state.position, world.gates[0].center, "open center stays passable");
        assert_eq!(center_state.linear_velocity, fwd * 5.0);
    }

    // -----------------------------------------------------------------------
    // Terrain edge cases
    // -----------------------------------------------------------------------

    #[test]
    fn test_terrain_grid_corners_exact() {
        // All four corners of the heightfield are exact grid nodes; height_at
        // must return them without any interpolation error.
        let t = Terrain::generate(400.0, 2.0);
        let half = t.width_m / 2.0;
        let last = t.cols - 1;
        let corners = [
            ((-half, -half), (0, 0)),
            ((half, -half), (last, 0)),
            ((-half, half), (0, last)),
            ((half, half), (last, last)),
        ];
        for ((x, y), (ix, iy)) in corners {
            let expected = t.heights[iy * t.cols + ix] as f64;
            let got = t.height_at(x, y);
            assert!(
                (got - expected).abs() < 1e-6,
                "corner ({x},{y}) expected {expected} got {got}"
            );
        }
    }

    #[test]
    fn test_terrain_beyond_grid_edge_clamps() {
        // Querying coordinates far outside the grid must return the same
        // value as the nearest edge — the grid clamp, not a panic or NaN.
        let t = Terrain::generate(600.0, 2.0);
        let half = t.width_m / 2.0;

        // Positive corner clamp
        let edge = t.height_at(half, half);
        assert!((t.height_at(half + 100.0, half + 100.0) - edge).abs() < 1e-6);
        assert!((t.height_at(10_000.0, 10_000.0) - edge).abs() < 1e-6);

        // Negative corner clamp
        let edge_nn = t.height_at(-half, -half);
        assert!((t.height_at(-half - 50.0, -half - 50.0) - edge_nn).abs() < 1e-6);

        // Normal must be finite even far outside.
        assert!(t.normal_at(1_000.0, 0.0).is_finite());
        assert!(t.normal_at(0.0, -2_000.0).is_finite());
    }

    #[test]
    fn test_terrain_bilinear_cell_midpoint() {
        // The midpoint of a 2x2 grid cell must equal the average of all four
        // corner samples.
        let t = Terrain::generate(400.0, 2.0);
        let half = t.width_m / 2.0;
        // Pick cell (ix=5, iy=5) in grid indices.
        let ix: usize = 5;
        let iy: usize = 5;
        let x0 = ix as f64 * t.spacing_m - half;
        let y0 = iy as f64 * t.spacing_m - half;
        let h00 = t.heights[iy * t.cols + ix] as f64;
        let h10 = t.heights[iy * t.cols + ix + 1] as f64;
        let h01 = t.heights[(iy + 1) * t.cols + ix] as f64;
        let h11 = t.heights[(iy + 1) * t.cols + ix + 1] as f64;
        let expected = (h00 + h10 + h01 + h11) / 4.0;
        let got = t.height_at(x0 + t.spacing_m * 0.5, y0 + t.spacing_m * 0.5);
        assert!(
            (got - expected).abs() < 1e-5,
            "cell midpoint bilinear expected {expected} got {got}"
        );
    }

    #[test]
    fn test_terrain_flat_zone_exactly_pad_height() {
        // The entire spawn slab (|x|,|y| <= half_extent_m) must be exactly
        // at pad.top_m (within f32 round-trip error).
        let t = Terrain::generate(400.0, 2.0);
        let pad = LaunchPad::standard();
        // Test every grid node that falls strictly inside the slab.
        let half = t.width_m / 2.0;
        for iy in 0..t.cols {
            for ix in 0..t.cols {
                let x = ix as f64 * t.spacing_m - half;
                let y = iy as f64 * t.spacing_m - half;
                if x.abs() <= pad.half_extent_m && y.abs() <= pad.half_extent_m {
                    let h = t.heights[iy * t.cols + ix] as f64;
                    assert!(
                        (h - pad.top_m).abs() < 1e-5,
                        "grid node ({x},{y}) on slab expected {:.4} got {h:.4}",
                        pad.top_m
                    );
                }
            }
        }
    }

    #[test]
    fn test_terrain_blend_monotone_from_center() {
        // As we move straight outward from origin the terrain's blend factor
        // increases: height must not spontaneously jump back down to the pad
        // level once it has started rising past it.  Sample along +x at every
        // 2 m step from r=6 to r=CENTER_FULL_RADIUS_M.
        let t = Terrain::generate(600.0, 2.0);
        let pad = LaunchPad::standard();
        // Collect heights along +x from just outside the slab to well past
        // the gentle zone.
        let samples: Vec<f64> = (0..=30)
            .map(|i| {
                let r = pad.half_extent_m + 2.0 + i as f64 * 2.0;
                t.height_at(r, 0.0)
            })
            .collect();
        // All heights must be >= the minimum nearby value; we verify no
        // sample is suspiciously back at the exact slab top (which would
        // mean the blend is broken and the analytic function returned the
        // plateau for a point outside the pad).
        for (i, &h) in samples.iter().enumerate() {
            let r = pad.half_extent_m + 2.0 + i as f64 * 2.0;
            assert!(
                (h - pad.top_m).abs() > 0.001,
                "point at r={r} is wrongly exactly at slab top"
            );
        }
        // The first sample should be close to zero (gentle zone, not the pad),
        // and the last should be noticeably above zero because the hill blend
        // has kicked in (though the exact value depends on noise).
        let first = samples[0];
        assert!(first.abs() < 2.0, "just outside pad should be near ground, got {first}");
    }

    #[test]
    fn test_terrain_pad_plateau_no_effect_outside() {
        // Points clearly outside the pad bounds must NOT be at pad.top_m.
        let t = Terrain::generate(400.0, 2.0);
        let pad = LaunchPad::standard();
        let outside_points = [
            (pad.half_extent_m + 2.0, 0.0),
            (0.0, pad.half_extent_m + 2.0),
            (-(pad.half_extent_m + 2.0), 0.0),
            (0.0, -(pad.half_extent_m + 2.0)),
            (pad.half_extent_m + 4.0, pad.half_extent_m + 4.0),
        ];
        for (x, y) in outside_points {
            let h = t.height_at(x, y);
            assert!(
                (h - pad.top_m).abs() > 0.001,
                "({x},{y}) is outside the pad but reads as pad top {h:.4}"
            );
        }
    }

    #[test]
    fn test_terrain_normal_at_grid_edge_finite_and_unit() {
        // Normals at and just outside the grid edge must be finite unit vectors.
        let t = Terrain::generate(600.0, 2.0);
        let half = t.width_m / 2.0;
        let edge_points = [
            (half, 0.0),
            (-half, 0.0),
            (0.0, half),
            (0.0, -half),
            (half, half),
            (-half, -half),
            (half + 10.0, 5.0),
            (-half - 20.0, -20.0),
        ];
        for (x, y) in edge_points {
            let n = t.normal_at(x, y);
            assert!(n.is_finite(), "normal_at({x},{y}) not finite: {n:?}");
            assert!(
                (n.length() - 1.0).abs() < 1e-9,
                "normal_at({x},{y}) not unit length: {}",
                n.length()
            );
            // The normal must point generally upward (z > 0) — the terrain
            // never overhangs.
            assert!(n.z > 0.0, "normal_at({x},{y}) points downward: {n:?}");
        }
    }

    #[test]
    fn test_terrain_height_at_exact_grid_nodes_no_interpolation_error() {
        // At every sample point the bilinear must return the stored value
        // exactly (within f32 precision).
        let t = Terrain::generate(200.0, 2.0);
        let half = t.width_m / 2.0;
        // Spot-check every 10th node to keep the test fast.
        for iy in (0..t.cols).step_by(10) {
            for ix in (0..t.cols).step_by(10) {
                let x = ix as f64 * t.spacing_m - half;
                let y = iy as f64 * t.spacing_m - half;
                let expected = t.heights[iy * t.cols + ix] as f64;
                let got = t.height_at(x, y);
                assert!(
                    (got - expected).abs() < 1e-6,
                    "grid node ({ix},{iy}) x={x} y={y}: expected {expected} got {got}"
                );
            }
        }
    }

    // -----------------------------------------------------------------------
    // Inland lake region tests
    // -----------------------------------------------------------------------

    #[test]
    fn test_lake_region_contains() {
        let lake = LakeRegion { cx: 10.0, cy: 20.0, radius_m: 5.0, surface_z: 1.0 };
        // Centre is inside.
        assert!(lake.contains(10.0, 20.0));
        // Point exactly on the edge is inside (<=).
        assert!(lake.contains(15.0, 20.0));
        // Just outside is not.
        assert!(!lake.contains(15.01, 20.0));
        // Diagonal at sqrt(25+25) ≈ 7.07 > 5 is outside.
        assert!(!lake.contains(15.0, 25.0));
    }

    #[test]
    fn test_splash_level_at_returns_ocean_outside_lake() {
        let t = Terrain::generate(600.0, 2.0);
        // The spawn pad at (0, 0) is well away from any lake.
        assert!(
            (t.splash_level_at(0.0, 0.0) - t.water_level_m).abs() < 1e-9,
            "splash level outside a lake must equal the global ocean level"
        );
        // Open sea (clamped) also uses the global level.
        assert!(
            (t.splash_level_at(400.0, 0.0) - t.water_level_m).abs() < 1e-9,
            "splash level over open sea must equal global water level"
        );
    }

    #[test]
    fn test_splash_level_at_returns_lake_surface_inside() {
        let t = Terrain::generate(600.0, 2.0);
        // Three inland lakes: (-96,-108), (30,120), (150,104).
        assert!(t.lakes.len() >= 3, "generated terrain must have at least 3 inland lakes");
        let lake = &t.lakes[0];
        let inside_z = t.splash_level_at(lake.cx, lake.cy);
        assert!(
            (inside_z - lake.surface_z).abs() < 1e-9,
            "splash level at lake centre must be the lake surface, got {inside_z}"
        );
        // A point just outside the radius reverts to the global ocean level.
        let just_outside_x = lake.cx + lake.radius_m + 0.1;
        let outside_z = t.splash_level_at(just_outside_x, lake.cy);
        assert!(
            (outside_z - t.water_level_m).abs() < 1e-9,
            "splash level just outside lake must be ocean level, got {outside_z}"
        );
    }

    #[test]
    fn test_splash_level_lake2_inside() {
        let t = Terrain::generate(600.0, 2.0);
        // Lake 2 is at (30, 120) with surface_z = 0.61.
        let lake = t.lakes.iter().find(|l| (l.cx - 30.0).abs() < 1.0 && (l.cy - 120.0).abs() < 1.0)
            .expect("lake 2 at (30,120) must exist in generated terrain");
        let inside_z = t.splash_level_at(lake.cx, lake.cy);
        assert!(
            (inside_z - lake.surface_z).abs() < 1e-9,
            "splash level at lake 2 centre must be lake surface {}, got {inside_z}",
            lake.surface_z
        );
    }

    #[test]
    fn test_splash_level_lake3_inside() {
        let t = Terrain::generate(600.0, 2.0);
        // Lake 3 is at (150, 104) with surface_z = 2.86.
        let lake = t.lakes.iter().find(|l| (l.cx - 150.0).abs() < 1.0 && (l.cy - 104.0).abs() < 1.0)
            .expect("lake 3 at (150,104) must exist in generated terrain");
        let inside_z = t.splash_level_at(lake.cx, lake.cy);
        assert!(
            (inside_z - lake.surface_z).abs() < 1e-9,
            "splash level at lake 3 centre must be lake surface {}, got {inside_z}",
            lake.surface_z
        );
    }

    #[test]
    fn test_lake_surface_above_basin_floor() {
        // The lake surface must sit above (or at) the terrain floor at the
        // lake centre — it should never be lower than the ground it floats on.
        let t = Terrain::generate(600.0, 2.0);
        for lake in &t.lakes {
            let floor = t.height_at(lake.cx, lake.cy);
            assert!(
                lake.surface_z > floor,
                "lake surface ({:.3}) must be above terrain floor ({:.3}) at ({:.0},{:.0})",
                lake.surface_z, floor, lake.cx, lake.cy
            );
        }
    }

    #[test]
    fn test_lake_is_inland_not_open_sea() {
        // The lake centre must be inside the island rim (r < SHORE_START_M)
        // and above the global ocean floor (not part of the clamp band).
        let t = Terrain::generate(600.0, 2.0);
        for lake in &t.lakes {
            let r = lake.cx.hypot(lake.cy);
            assert!(
                r < SHORE_START_M,
                "lake at ({:.0},{:.0}) is outside the island rim at r={:.0}",
                lake.cx, lake.cy, r
            );
            // The terrain at the lake centre must be above the deep sea floor.
            let floor = t.height_at(lake.cx, lake.cy);
            assert!(
                floor > SEA_FLOOR_M + 5.0,
                "lake centre is on the deep seafloor, not an inland basin: h={floor}"
            );
        }
    }

    #[test]
    fn test_flat_terrain_has_no_lakes() {
        let t = Terrain::flat();
        assert!(t.lakes.is_empty(), "flat() test terrain must have no lake regions");
        // And splash level everywhere equals the (very low) water table.
        assert_eq!(t.splash_level_at(0.0, 0.0), t.water_level_m);
    }

    #[test]
    fn test_flat_terrain_has_no_rivers() {
        let t = Terrain::flat();
        assert!(t.rivers.is_empty(), "flat() test terrain must have no river segments");
    }

    #[test]
    fn test_generated_terrain_starts_with_no_rivers() {
        let t = Terrain::generate(600.0, 2.0);
        assert!(t.rivers.is_empty(), "generated terrain has no rivers until set_river_segments is called");
    }

    // -----------------------------------------------------------------------
    // RiverSegment tests
    // -----------------------------------------------------------------------

    #[test]
    fn test_river_segment_contains_center() {
        let seg = RiverSegment {
            cx: 50.0, cy: 80.0,
            half_along: 10.0, half_across: 3.0,
            yaw_rad: 0.0, // flow direction = north (+y)
            surface_z: 1.5,
        };
        assert!(seg.contains(50.0, 80.0), "centre must be inside");
    }

    #[test]
    fn test_river_segment_contains_edge() {
        let seg = RiverSegment {
            cx: 0.0, cy: 0.0,
            half_along: 10.0, half_across: 3.0,
            yaw_rad: 0.0,
            surface_z: 1.0,
        };
        // Exactly on the boundary (<=) counts as inside.
        assert!(seg.contains(0.0, 10.0), "along boundary: inside (<=)");
        assert!(seg.contains(3.0, 0.0), "across boundary: inside (<=)");
    }

    #[test]
    fn test_river_segment_rejects_outside() {
        let seg = RiverSegment {
            cx: 0.0, cy: 0.0,
            half_along: 10.0, half_across: 3.0,
            yaw_rad: 0.0,
            surface_z: 1.0,
        };
        assert!(!seg.contains(0.0, 10.01), "just beyond along-axis");
        assert!(!seg.contains(3.01, 0.0), "just beyond across-axis");
    }

    #[test]
    fn test_river_segment_rotated_yaw() {
        // Segment heading 90 deg (pi/2): flow direction = +x (east).
        // 'along' now maps to +x, 'across' to -y (south).
        let seg = RiverSegment {
            cx: 0.0, cy: 0.0,
            half_along: 8.0, half_across: 2.0,
            yaw_rad: std::f64::consts::FRAC_PI_2,
            surface_z: 0.5,
        };
        // A point 7 m east should be along the flow (inside).
        assert!(seg.contains(7.0, 0.0), "7 m east should be inside (along-axis)");
        // A point 9 m east is beyond half_along (outside).
        assert!(!seg.contains(9.0, 0.0), "9 m east is beyond half_along");
        // A point 1.5 m north is across the flow (inside).
        assert!(seg.contains(0.0, 1.5), "1.5 m north inside across-axis");
        // A point 2.5 m north is outside across.
        assert!(!seg.contains(0.0, 2.5), "2.5 m north outside across-axis");
    }

    #[test]
    fn test_splash_level_at_with_river_segment() {
        let mut t = Terrain::flat();
        // Override water_level_m to a known low value.
        t.water_level_m = -100.0;
        let river_z = 3.0;
        t.set_river_segments(vec![RiverSegment {
            cx: 20.0, cy: 30.0,
            half_along: 5.0, half_across: 2.0,
            yaw_rad: 0.0,
            surface_z: river_z,
        }]);
        // Inside the river segment: river surface height.
        let inside = t.splash_level_at(20.0, 30.0);
        assert!(
            (inside - river_z).abs() < 1e-9,
            "inside river: expected {river_z}, got {inside}"
        );
        // Outside: global ocean level.
        let outside = t.splash_level_at(20.0, 40.0);
        assert!(
            (outside - t.water_level_m).abs() < 1e-9,
            "outside river: expected {}, got {outside}", t.water_level_m
        );
    }

    #[test]
    fn test_splash_level_lake_takes_priority_over_river() {
        // When a lake and a river segment overlap, the lake is checked first
        // and wins (lakes are checked before rivers in the loop).
        let mut t = Terrain::flat();
        t.water_level_m = -100.0;
        t.lakes = vec![LakeRegion {
            cx: 0.0, cy: 0.0, radius_m: 10.0, surface_z: 5.0,
        }];
        t.set_river_segments(vec![RiverSegment {
            cx: 0.0, cy: 0.0,
            half_along: 10.0, half_across: 10.0,
            yaw_rad: 0.0, surface_z: 2.0,
        }]);
        // At the origin, lake is checked first — lake surface_z wins.
        let z = t.splash_level_at(0.0, 0.0);
        assert!(
            (z - 5.0).abs() < 1e-9,
            "lake must take priority over river segment, got {z}"
        );
    }

    #[test]
    fn test_set_river_segments_replaces_existing() {
        let mut t = Terrain::flat();
        t.set_river_segments(vec![RiverSegment {
            cx: 0.0, cy: 0.0, half_along: 5.0, half_across: 2.0, yaw_rad: 0.0, surface_z: 1.0,
        }]);
        assert_eq!(t.rivers.len(), 1);
        // Replace with two segments.
        t.set_river_segments(vec![
            RiverSegment { cx: 10.0, cy: 0.0, half_along: 3.0, half_across: 1.5, yaw_rad: 0.0, surface_z: 0.5 },
            RiverSegment { cx: 20.0, cy: 0.0, half_along: 3.0, half_across: 1.5, yaw_rad: 0.0, surface_z: 0.3 },
        ]);
        assert_eq!(t.rivers.len(), 2, "set_river_segments must replace, not append");
    }

    #[test]
    fn height_at_known_heightfield() {
        // 3x3 flat terrain at height 5.0
        let t = Terrain {
            width_m: 2.0,
            height_m: 2.0,
            spacing_m: 1.0,
            cols: 3,
            rows: 3,
            heights: vec![5.0_f32; 9],
            water_level_m: 0.0,
            lakes: vec![],
            rivers: vec![],
            surface_h: vec![],
            origin: TerrainOrigin::default(),
            road_mask: vec![],
            surface_type: vec![],
        };
        // Centre should be exactly 5.0
        let h = t.height_at(0.0, 0.0);
        assert!((h - 5.0).abs() < 1e-6, "expected 5.0, got {h}");
        // Corner should also be 5.0 (constant field)
        let hc = t.height_at(-1.0, -1.0);
        assert!((hc - 5.0).abs() < 1e-6, "expected 5.0 at corner, got {hc}");
    }

    // -----------------------------------------------------------------------
    // Non-square terrain: height_at bilinear on a 5-col × 3-row grid
    // -----------------------------------------------------------------------

    #[test]
    fn height_at_non_square_grid_5x3() {
        // width_m=8, height_m=4, spacing_m=2 → cols=5, rows=3
        // Heights: row-major, each row has a different constant value:
        //   row 0: all 1.0
        //   row 1: all 2.0
        //   row 2: all 3.0
        //
        // Grid origin is centred at (0,0):
        //   X from -4..+4, Y from -2..+2
        let mut heights = Vec::with_capacity(5 * 3);
        for row in 0..3usize {
            for _col in 0..5usize {
                heights.push((row + 1) as f32);  // row0=1, row1=2, row2=3
            }
        }
        let t = Terrain {
            width_m: 8.0,
            height_m: 4.0,
            spacing_m: 2.0,
            cols: 5,
            rows: 3,
            heights,
            water_level_m: -10.0,
            lakes: vec![],
            rivers: vec![],
            surface_h: vec![],
            origin: TerrainOrigin::default(),
            road_mask: vec![],
            surface_type: vec![],
        };

        // At each row's centre y: row0 y=-2, row1 y=0, row2 y=+2
        assert!((t.height_at(0.0, -2.0) - 1.0).abs() < 1e-6, "row0 height");
        assert!((t.height_at(0.0,  0.0) - 2.0).abs() < 1e-6, "row1 height");
        assert!((t.height_at(0.0,  2.0) - 3.0).abs() < 1e-6, "row2 height");

        // Midpoint between row0 and row1 (y=-1) should bilinear to 1.5
        let mid_y = t.height_at(0.0, -1.0);
        assert!((mid_y - 1.5).abs() < 1e-5, "midpoint row0-row1: expected 1.5, got {mid_y}");

        // X variation: since each row is constant across all cols, height
        // must not vary along X (only Y matters here).
        assert!((t.height_at(-4.0, 0.0) - 2.0).abs() < 1e-6, "left edge row1");
        assert!((t.height_at( 4.0, 0.0) - 2.0).abs() < 1e-6, "right edge row1");

        // Clamp beyond bounds
        assert!((t.height_at(100.0, 0.0) - 2.0).abs() < 1e-6, "clamped past right");
        assert!((t.height_at(0.0, 100.0) - 3.0).abs() < 1e-6, "clamped past top");

        // cols(5) and rows(3) are different — verify the struct
        assert_eq!(t.cols, 5);
        assert_eq!(t.rows, 3);
        assert_ne!(t.cols, t.rows, "grid must be non-square for this test");
    }

}
