# Phase 2b — Editor Chrome

**Branch**: feature/editor-chrome  
**Base**: feature/world-editors @ 6546a27

## Deliverables

| File | Description |
|------|-------------|
| frontend/src/maps-editor/editor-menu-bar.js | Menu bar (File/Edit/View/Map/Object/Help) |
| frontend/src/maps-editor/map-properties.js | Map Properties panel + resize/remap logic |
| frontend/src/maps-editor/help-panel.js | Help overlay panel |
| frontend/src/maps-editor/map-properties.test.js | Unit tests for resize/remap |
| docs/maps-editor-help.md | Help content (markdown) |
| docs/sprint/editor-chrome-2b.md | This doc |

## Modified

| File | Change |
|------|--------|
| frontend/src/maps-editor/main.js | Grid store, menu bar init, map props mount, help panel mount, toast, save-local-only fix |
| frontend/maps/editor.html | Hide old flat toolbar |
| tools/e2e/smoke.mjs | 2b chrome assertions (menu bar present, map-props has fields) |

## Menu Structure

```
File      New (Ctrl+N) | Open (Ctrl+O) | --- | Save (Ctrl+S) | Export (Ctrl+E) | --- | Test Fly
Edit      Undo [disabled] | Redo [disabled] | --- | Brush Radius | Brush Strength
View      2D/3D (Tab) | --- | Grid (G) | Frame Map (F)
Map       Map Properties (P)
Object    Object Palette (Phase 3)
Help      Help (?)
```

## Non-square Map Resize

Editing width_m/height_m/spacing_m and clicking Resize:
1. Computes new cols = Math.round(width_m/spacing_m)+1, rows = Math.round(height_m/spacing_m)+1
2. Allocates new Float32Array + Uint8Array
3. Copies overlapping region (min(oldCols,newCols) x min(oldRows,newRows)) — data preserved
4. Patches doc in-place, calls onDocChanged(doc, true) -> rebuild(doc, scene)
5. Setting width_m != height_m produces a genuinely rectangular PlaneGeometry (terrain-mesh.js already non-square aware)

## Save vs Export Semantics

- **Save (Ctrl+S)**: saveLocal(doc) -> localStorage only. Shows toast "Saved to localStorage". No download.
- **Export JSON (Ctrl+E)**: toFile(doc) -> browser download of .map.json. No localStorage write.

## Grid Toggle

- GridHelper stored in module-level `_grid` in main.js.
- Toggled by View -> Grid (shortcut G).
- Persisted in localStorage key `fpvsim.editor.grid` ('0'=hidden, '1'=visible).
- Restored on init.

## Verification

- npm test: all existing tests pass + new map-properties.test.js green
- npm run build: clean build
- npm run e2e: new assertions (#editor-menu-bar present, #map-props has input fields)

## Assumed vs Verified

- Assumed: style.css does not exist as a separate file; menu CSS injected by editor-menu-bar.js.
- Verified by unit tests: remapHeightfield logic (5 cases).
- Not e2e verified (no Playwright session): grid toggle localStorage, save toast, help panel toggle, Ctrl+S/N/O/E shortcuts.
