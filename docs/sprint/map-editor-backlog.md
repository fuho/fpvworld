# Map Editor — Path to First Users

Branch: `feature/world-editors` (merged from `feature/map-editor`)  
Date: 2026-06-17

---

## Current State

A working end-to-end map editor exists at `/maps/editor`. The MapDoc model is frozen and fully tested (34 unit tests). Top-down 2D paint mode covers height raise/lower/flatten, zone painting (grass/sand/water/gravel/rocks), and water-carve. 3D mode supports orbit camera, click-to-place from a 7-item palette, and Delete to remove objects; the transform gizmo is attached visually but drag interaction is not wired (`objects-3d.js` line 65 comment). Test-fly spawns a cinelog35 at 10 m, pushes terrain via `set_terrain_from_json`, runs a 1 kHz physics loop, and exits on Esc — but the drone is invisible (no renderer readback, `test-fly.js` lines 119–127). Object colliders are not pushed to the physics sim during test-fly (empty array, `test-fly.js` line 66). Right-click = lower is not wired (hardcoded `'raise'` in `topdown.js` line 287). The gizmo `scale` mode is uniform-only.

---

## Gaps vs the Owner's Vision

| Vision item | Gap |
|---|---|
| "Freely draw/manipulate land shape" | Height brush only raises; right-click lower not wired; no smooth/erode brush |
| "Resize objects" | Uniform scale only via gizmo; non-uniform resize not possible |
| "Place/rotate/RESIZE objects" | Gizmo drag not wired — T/R/S keys set mode but no actual transform happens |
| "3D mode useful for different tasks" | 3D view shows placed objects but editing them is inert (gizmo visual only) |
| "Top-down mode useful for different tasks" | 2D lacks visual feedback for selected brush radius / active brush overlay |
| "Fly an ideal drone to test layout" | Physics runs but drone is invisible — zero visual feedback during test-fly |
| Object collision in test-fly | Placed gates/buildings have no colliders in the sim; drone flies through them |
| Undo/redo | No history; every mistake requires re-sculpting |
| Map name editing | `activeDoc.name` set at create time only, no UI to rename |

---

## Prioritized Next Features

| Priority | Feature | Why it matters for first users | Effort | Model |
|---|---|---|---|---|
| **P0** | Wire gizmo drag in `objects-3d.js` | T/R/S keys set mode but transforms do nothing — 3D editing is broken for users | s | haiku |
| **P0** | Drone visual in test-fly | Physics runs but the drone is invisible — users see nothing and get confused | s | haiku |
| **P0** | Right-click = lower in `topdown.js` paint | Height sculpt is raise-only; lowering valleys is fundamental to map making | xs | haiku |
| **P1** | Brush radius cursor overlay (2D mode) | No visual feedback for brush size; users can't see what they're about to paint | s | haiku |
| **P1** | Object colliders pushed to sim in `test-fly.js` | Placed gates/buildings are phantom; the "test" fly doesn't test the actual layout | m | sonnet |
| **P1** | Undo/redo (single-level minimum) | Any sculpt mistake = re-do everything; file an issue against edit-core for history primitive | m | sonnet |
| **P1** | Map name field in sidebar | Every saved map is called "New Map"; basic file hygiene | xs | haiku |
| **P1** | Drone selection in test-fly (not hardcoded cinelog35) | Owner vision: "fly an ideal drone" — at minimum offer a few drone choices | s | haiku |
| **P2** | Non-uniform object scale (x/y/z) | Vision says "RESIZE objects" — uniform scale is limiting for gate sizing | m | sonnet |
| **P2** | Smooth / erode brush modes | Harsh terrain edges from raise/lower only; needed for natural-looking hills | s | haiku |
| **P2** | Altitude HUD strip during test-fly | `get_drone_state` already stubbed in `test-fly.js` line 125; just un-comment + display | xs | haiku |
| **P2** | Thumbnail preview on Save | JSON saves are anonymous; thumbnails make file management viable | m | sonnet |
| **P2** | Object property editor (seed / params tweak) | Palette places with random seed; user can't tweak a placed tree's density | m | sonnet |

---

## First-Users Readiness Checklist

- [x] Gizmo drag wired in `objects-3d.js` (T/R/S translate/rotate/scale all functional) — DONE
- [x] Drone visible in test-fly (at minimum a simple mesh following sim position) — DONE
- [x] Right-click lowers terrain in 2D mode — DONE
- [ ] Brush radius cursor visible in 2D view
- [ ] At least one placed object type (gate) has a collider pushed to sim on test-fly
- [ ] Save/Load round-trip confirmed working (place objects, save, reload, objects restored)
- [ ] Map name editable in UI
- [ ] No console errors on a fresh New → sculpt → place → save → test-fly loop

---

## Cross-Tool Synergy

The map editor's test-fly currently hardcodes `cinelog35` in `test-fly.js`. Once the **Object Builder** can produce a drone JSON, the map editor's test-fly should offer a "use builder drone" option: read `sessionStorage.builder_test_drone` (same key the builder already writes, `builder/main.js` line 326) and pass it to `add_drone_from_json` instead of `add_drone('cinelog35')`. This closes the full loop — a pilot builds their custom quad in the builder, then flies it around their custom map. The integration point is `test-fly.js`'s drone spawn block (lines 72–79).
