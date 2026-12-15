// Centralised HUD color tokens for the OSD / race-HUD overlays.
//
// Default palette — the original green/amber/red that FPV veterans expect.
// Colorblind-safe palettes swap only the "armed / ok" green and the
// "crash / critical" red, which are the colours most problematic for
// deuteranopia and protanopia viewers. Amber stays amber (it reads well in
// both deficiencies). The "dim" blue-white and background strokes are neutral
// and unchanged across all palettes.
//
// Palette names match the values stored under fpvsim.a11y.cbPalette:
//   'off'          — default green/red (no change from the original)
//   'deuteranopia' — blue replaces green, orange replaces red
//   'protanopia'   — blue replaces green, orange replaces red
//                    (protanopia and deuteranopia share the same safe swap:
//                     blue and orange are distinguishable by both)
//
// Usage: import { getHudColors } from './hud-colors.js' and call it once per
// render frame (or cache the result when the setting doesn't change).

// Source of truth for which palette is active. Updated by a11y.js when the
// user changes the setting; read by getHudColors() below.
let _palette = 'off';

export function setHudPalette(palette) {
  _palette = palette || 'off';
}

export function getHudPalette() {
  return _palette;
}

// Well-known safe swap colours. "IBM color-blind safe" / "Wong" palette
// references: https://davidmathlogic.com/colorblind/
//   Blue   #0072B2 — unambiguous to deuteranopes + protanopes
//   Orange #E69F00 — pairs with blue; stands out equally
const PALETTES = {
  off: {
    COLOR_OK:           '#00ff88', // green  — armed, battery good, horizon lines
    COLOR_WARN:         '#ffaa00', // amber  — low battery, crosshair
    COLOR_CRIT:         '#ff3344', // red    — critical, crash
    COLOR_DIM:          '#88ccff', // blue-white — secondary readouts
    COLOR_SPLIT_FASTER: '#00ff88', // green  — sector faster than PB (racing convention)
    COLOR_SPLIT_SLOWER: '#cc44ff', // purple — sector slower than PB (racing convention)
  },
  clean: {
    COLOR_OK:           '#eef6ff', // crisp DJI-style soft white — low eye fatigue
    COLOR_WARN:         '#e6b566', // muted warm amber
    COLOR_CRIT:         '#f07178', // muted coral red
    COLOR_DIM:          '#a8bfd4', // cool slate mist
    COLOR_SPLIT_FASTER: '#5eead4', // soft seafoam teal
    COLOR_SPLIT_SLOWER: '#f07178', // muted coral
  },
  deuteranopia: {
    COLOR_OK:           '#0072B2', // blue   — replaces green (armed, ok)
    COLOR_WARN:         '#E69F00', // orange — amber is already safe; shift slightly
    COLOR_CRIT:         '#E69F00', // orange — replaces red (crash/critical; red invisible to deuteranopes)
    COLOR_DIM:          '#88ccff',
    COLOR_SPLIT_FASTER: '#0072B2', // blue   — faster (green→blue swap)
    COLOR_SPLIT_SLOWER: '#E69F00', // orange — slower (purple→orange; distinguishable by deuteranopes)
  },
  protanopia: {
    COLOR_OK:           '#0072B2', // blue   — replaces green
    COLOR_WARN:         '#E69F00', // orange
    COLOR_CRIT:         '#E69F00', // orange — replaces red (red invisible to protanopes)
    COLOR_DIM:          '#88ccff',
    COLOR_SPLIT_FASTER: '#0072B2', // blue   — faster
    COLOR_SPLIT_SLOWER: '#E69F00', // orange — slower
  },
};

// Return the active color token set. Safe to call every frame — O(1) lookup.
export function getHudColors() {
  return PALETTES[_palette] || PALETTES.off;
}
