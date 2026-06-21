# World, Maps & Editors

Player-facing reference for the procedural world, race courses, and the Map Editor.
Editor architecture and the JS/Rust interface contract live in
[docs/dev/world-assets-and-editors.md](../dev/world-assets-and-editors.md) — this
page does not duplicate them.

---

## The procedural island and scenes

Three built-in scenes ship with the simulator. Select one from the **World** menu
or via the URL parameter `?scene=`:

| Scene | URL param | Description |
|-------|-----------|-------------|
| Island | `?scene=island` (default) | Open hilly island with a town, hamlets, river, lakes, roads, power lines, and a launch pad at the origin |
| Bando | `?scene=bando` | Flat 200 × 200 m abandoned warehouse complex on a concrete slab; indoor/outdoor race obstacles |
| Canyon | `?scene=canyon` | Winding canyon corridor with gate obstacles |

All three scenes are fully procedural — generated from code at startup with no
external asset files (other than the drone GLB models). Terrain, structures,
vegetation, and race gates are produced by the generators in `world-assets.js`
(see [Asset library](#asset-library-library) below for the browsable catalogue).

The island scene is the default. It has a radar/minimap overlay (toggle: **I**),
points of interest (launch pad, town, east and west hamlets), and a river with
waterfalls and road bridges.

---

## Race courses and gates

### Overview

A **course** is an ordered list of gates. Each gate has a center position, yaw,
radius, and tube radius. Gate types:

- **Fly-through** — square, hoop, ladder, limbo, start/finish arch, pylon, checkpoint
  banner (the drone must pass through the opening)
- **Turn markers** — flag pylons and slalom flags (open poles; define which side
  to pass; used for direction without a physical opening to thread)

Three gate size presets are used throughout:

| Preset | Radius | Tube radius |
|--------|--------|-------------|
| small  | 0.9 m  | 0.06 m      |
| medium | 1.5 m  | 0.08 m      |
| large  | 2.5 m  | 0.12 m      |

Race modes available in the course picker (open with **E**):

- Time Trial (1 lap)
- 3-Lap Race
- 5-Lap Race
- Gate Rush
- Elimination

### In-flight guides

Two overlays help you fly a course cleanly:

**Course guide** (`-` key — `toggleCourseViz`): floating gate-number badges above
each gate, a pulsing cyan ring on the next gate you need to hit, and a directional
arrow pointing from your current gate toward the next. Fades the arrow when you
are very close to the target gate.

**Optimal racing line** (`=` key — `toggleRacingLine`): a ribbon drawn through the
gate sequence, colored by longitudinal acceleration — red (accelerate), white
(hold), blue (brake). Built from a Catmull-Rom spline through the gate centers
with a two-pass friction-circle speed profile.

---

## Map Editor

Open the Map Editor at `/maps/editor` (or via **World → Map Editor** in the menu
bar).

### File operations

| Action | Shortcut |
|--------|----------|
| New map | Ctrl+N |
| Open / Load | Ctrl+O |
| Save (local) | Ctrl+S |
| Export JSON | Ctrl+E |
| Test Fly | Ctrl+T |
| Send to Race | Ctrl+R |

**Save** stores the map in your browser's localStorage. **Export JSON** downloads
a `.map.json` file you can share or reload later. **Send to Race** converts the
current map into a course entry in the sim's race picker (open with **E** in the
sim to start a race on it).

Built-in worlds can be loaded via **File → Load built-in map**: Island World,
Bando, or Canyon.

### Tools

| Tool | Shortcut | Description |
|------|----------|-------------|
| Select | V | Select mode (no painting) |
| Raise | H | Raise terrain under brush |
| Lower | L | Lower terrain under brush |
| Flatten | F | Pull terrain toward a target height (first-sample; hold Shift for rolling average) |
| Smooth | S | Relax/smooth terrain toward neighbour average |
| Plateau | P | Set terrain to an absolute height (Ctrl-click terrain to sample; replaces Water) |
| Zone Paint | Z | Paint zone type (Grass/Sand/Water/Gravel/Rocks) |
| Scatter | X | Scatter objects randomly within a brush radius |
| Objects | O | Object placement mode |

Left button sculpts/places; right and middle buttons orbit in 3D. Water is not a
separate tool — use **Plateau** with the target at or just below the water level;
terrain pushed below that line renders as water.

### Brush controls

- **Radius**: size of the brush in grid cells (1–20)
- **Strength**: per-stamp amount / lerp rate (0.05–1.0)
- **Falloff**: edge sharpness — exponent in 1−(d/r)^p (0.5 soft … 4 hard stamp; 2 = dome)
- **Tgt H**: Plateau target height in metres (or Ctrl-click the terrain to sample it)
- **Zone**: target zone type for Zone Paint

When the Scatter tool is active, two additional controls appear in the rail:

- **SC Radius**: scatter brush radius in metres (2–80)
- **Density**: objects per m² of brush area (0.005–0.2)

### View shortcuts

| Action | Shortcut |
|--------|----------|
| Toggle 2D/3D | Tab |
| Show/hide grid | G |
| Frame map | Home |
| Map Properties | M |
| Help | ? |
| Snap to grid | B |

**2D mode**: scroll to zoom, drag to pan.

**3D mode**: orbit (left-drag), pan (right-drag or Ctrl+drag), zoom (scroll).

### Zones

| Zone | Value | Description |
|------|-------|-------------|
| Grass | 0 | Default terrain |
| Sand | 1 | Sandy surface |
| Water | 2 | Water/lake area |
| Gravel | 3 | Gravel surface |
| Rocks | 4 | Rocky terrain |

### Map Properties

Accessed via **Map → Map Properties** (shortcut **M**) or by scrolling to the
panel on the right sidebar.

Edit the map **name**, **geo-origin** (lat/lon/alt, optional), and **dimensions**
(width, height, spacing in metres). Clicking **Resize** rebuilds the heightfield —
data in the overlapping region is preserved.

Non-square maps (different `width_m` and `height_m`) are fully supported. The
default new map is 512 × 512 m with 2 m grid spacing.

### Test Fly

**File → Test Fly** (Ctrl+T) launches the simulator with your current map loaded.
The editor borrows the renderer's canvas, so the sim opens without a page reload.
Press Escape or use the sim controls to return to the editor.

---

## Object/drone builder

The **3D Object Builder** lives at `/builder` (accessible from the menu bar under
**World → 3D builder**). It lets you assemble drone frames from a parametric part
library and compile them to a drone JSON file. The builder is a separate page from
the map editor and is outside the scope of this guide; its architecture is
described in [docs/dev/world-assets-and-editors.md](../dev/world-assets-and-editors.md).

---

## Asset library (/library)

Browse every procedural generator at `/library` (also reachable as `/assets` or
via **World → Asset library** in the menu bar). The page shows each asset in a
single orbitable 3D viewport with a 1 m axis triad and a 1 m grid for scale, a
live bounding-box readout, a seed re-roll button, and a collider wireframe overlay.

Assets are grouped by category:

| Category | Example generators |
|----------|--------------------|
| race | SquareGate, HoopGate, LadderGate, LimboGate, StartFinishArch, PylonGate, CheckpointBanner, FlagPylon, SlalomFlag |
| freestyle | BandoWall, DiveTube |
| verticality | Chimney, Smokestack, AntennaTower, Crane, WindTurbine, DutchWindmill, GrainSilo, CoolingTower |
| nature | Tree, Rocks, GrassField, HayBales |
| buildings | Building, Container |
| infrastructure | PowerPole, WireSpan, Fence, WaterTower, Bridge, PipeTunnel, Streetlight |
| vehicles | Car |
| dressing | Barrels, Pallets, Dumpster, Billboard, RoadSign, Bush, PicnicTable, TrafficCones, Bollards |
| island | PalmTree, Dock, SmallBoat, Lighthouse |
| bando | ConcreteColumn, MetalGirder, WarehouseShell, RustedPipe, DebrisPile |

All generators follow the same calling convention: `createX(seed, params?)`. The
`seed` is an integer; changing it produces a different variant of the same asset.
Collider shapes are visible in the wireframe overlay on the library page and are
the same shapes the Rust physics engine uses.
