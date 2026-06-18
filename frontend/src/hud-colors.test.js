// Tests for hud-colors.js — the centralised HUD colour token module.
//
// Why these tests matter:
//   - The colorblind palettes exist precisely because some players cannot
//     distinguish the default green/red. A regression that maps the wrong
//     colour to COLOR_CRIT (e.g. sending a deuteranope the original red)
//     removes an accessibility guarantee.
//   - The 'off' fallback must hold for any unknown or null palette name so
//     that storage corruption never leaves the HUD invisible.
//   - The module is stateful (active palette persists across calls), so
//     isolation between tests requires explicit resets.

import { describe, it, expect, beforeEach, afterEach } from 'vitest';
import { setHudPalette, getHudPalette, getHudColors } from './hud-colors.js';

// Reset to the default palette between every test so state doesn't bleed.
beforeEach(() => setHudPalette('off'));
afterEach(() => setHudPalette('off'));

describe('getHudPalette / setHudPalette', () => {
  it('starts at off', () => {
    expect(getHudPalette()).toBe('off');
  });

  it('stores the palette name set by the caller', () => {
    setHudPalette('deuteranopia');
    expect(getHudPalette()).toBe('deuteranopia');
  });

  it('treats null as off', () => {
    setHudPalette(null);
    expect(getHudPalette()).toBe('off');
  });
});

describe('getHudColors — default palette (off)', () => {
  it('returns the canonical FPV green for COLOR_OK', () => {
    expect(getHudColors().COLOR_OK).toBe('#00ff88');
  });

  it('returns the canonical FPV red for COLOR_CRIT', () => {
    expect(getHudColors().COLOR_CRIT).toBe('#ff3344');
  });

  it('returns amber for COLOR_WARN', () => {
    expect(getHudColors().COLOR_WARN).toBe('#ffaa00');
  });

  it('returns four token keys', () => {
    const keys = Object.keys(getHudColors());
    expect(keys).toContain('COLOR_OK');
    expect(keys).toContain('COLOR_WARN');
    expect(keys).toContain('COLOR_CRIT');
    expect(keys).toContain('COLOR_DIM');
  });
});

describe('getHudColors — deuteranopia palette', () => {
  beforeEach(() => setHudPalette('deuteranopia'));

  it('replaces the default green with blue (#0072B2) for COLOR_OK', () => {
    // A deuteranope cannot distinguish the original #00ff88 from red.
    // The safe swap is blue (#0072B2) which is unambiguous.
    expect(getHudColors().COLOR_OK).toBe('#0072B2');
  });

  it('replaces the default red with orange (#E69F00) for COLOR_CRIT', () => {
    // Deuteranopes cannot see red; orange is distinguishable.
    expect(getHudColors().COLOR_CRIT).toBe('#E69F00');
  });

  it('leaves COLOR_DIM unchanged relative to the default', () => {
    // Secondary readouts (blue-white) are safe across all deficiencies.
    setHudPalette('off');
    const defaultDim = getHudColors().COLOR_DIM;
    setHudPalette('deuteranopia');
    expect(getHudColors().COLOR_DIM).toBe(defaultDim);
  });
});

describe('getHudColors — protanopia palette', () => {
  beforeEach(() => setHudPalette('protanopia'));

  it('replaces the default green with blue for COLOR_OK', () => {
    expect(getHudColors().COLOR_OK).toBe('#0072B2');
  });

  it('replaces the default red with orange for COLOR_CRIT', () => {
    // Protanopes also cannot see red; the same orange swap applies.
    expect(getHudColors().COLOR_CRIT).toBe('#E69F00');
  });
});

describe('getHudColors — fallback for unknown palette', () => {
  it('returns the default palette for an unrecognised name', () => {
    setHudPalette('tritanopia'); // not in the palette map
    expect(getHudColors().COLOR_OK).toBe('#00ff88');
    expect(getHudColors().COLOR_CRIT).toBe('#ff3344');
  });

  it('returns the default palette for an empty string', () => {
    setHudPalette('');
    // Empty string sets _palette to '' (falsy → off via || 'off')
    expect(getHudColors().COLOR_OK).toBe('#00ff88');
  });
});
