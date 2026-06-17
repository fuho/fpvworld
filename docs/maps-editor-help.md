# FPV Map Editor — Help

## Overview

The FPV Map Editor lets you sculpt terrain heightfields, paint zone types, and place world objects. Maps are stored locally and can be exported as `.map.json` files for use in the simulator.

## File Operations

| Action | Shortcut |
|--------|----------|
| New map | Ctrl+N |
| Open / Load | Ctrl+O |
| Save (local) | Ctrl+S |
| Export JSON | Ctrl+E |

**Save** stores the map in your browser's localStorage. **Export JSON** downloads a `.map.json` file you can share or reload later.

## Tools

| Tool | Shortcut | Description |
|------|----------|-------------|
| Select | V | Select mode (no painting) |
| Height | H | Raise terrain under brush |
| Water | W | Paint water zone |
| Zone Paint | Z | Paint zone type (Grass/Sand/Water/Gravel/Rocks) |
| Objects | O | Object placement mode (Phase 3) |

## Brush Controls

- **Radius (R)**: Size of the brush in grid cells (1–20)
- **Strength (S)**: Paint intensity (0.1–2.0)
- **Zone**: Target zone type for Zone Paint tool

## View

| Action | Shortcut |
|--------|----------|
| Toggle 2D/3D | Tab |
| Show/hide grid | G |
| Frame map | F |
| Map Properties | P |
| Help | ? |

## Map Properties

Edit map **name**, **geo-origin** (lat/lon/alt), and **dimensions** (width, height, spacing). Clicking **Resize** rebuilds the heightfield — data in the overlapping region is preserved.

Non-square maps (different width_m and height_m) are fully supported.

## Zones

| Zone | Value | Description |
|------|-------|-------------|
| Grass | 0 | Default terrain |
| Sand | 1 | Sandy surface |
| Water | 2 | Water/lake area |
| Gravel | 3 | Gravel surface |
| Rocks | 4 | Rocky terrain |

## Camera Controls

**2D mode**: scroll to zoom, drag to pan.

**3D mode**: orbit (left-drag), pan (right-drag or Ctrl+drag), zoom (scroll).

## Test Fly

Test Fly launches the simulator with your current map. Press Escape or use the sim controls to return to the editor.
