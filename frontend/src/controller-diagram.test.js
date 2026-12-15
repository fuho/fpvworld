import { describe, it, expect } from 'vitest';
import {
  CONTROLLER_SHAPES,
  getFeaturedControllerPresets,
  shapeForController,
  buildControllerSvg,
} from './controller-diagram.js';
import { ControllerMapping } from './controller-mapping.js';

describe('controller-diagram', () => {
  it('provides 5 featured popular controllers (3 FPV + 2 gaming controllers)', () => {
    const featured = getFeaturedControllerPresets();
    expect(featured.length).toBe(5);
    expect(featured.map((p) => p.shape)).toEqual(['pocket', 'boxer', 'dji', 'xbox', 'playstation']);
    expect(featured.filter((p) => p.kind === 'radio').length).toBe(3);
    expect(featured.filter((p) => p.kind === 'gamepad').length).toBe(2);
    expect(featured.filter((p) => p.throttleMode === 'centered').length).toBe(2);
  });

  it('auto-selects matching visual diagram shape for all 5 controllers and falls back to pocket', () => {
    expect(shapeForController('Radiomaster Pocket Joystick')).toBe('pocket');
    expect(shapeForController('RadioMaster Boxer EdgeTX')).toBe('boxer');
    expect(shapeForController('DJI FPV Remote Controller 3')).toBe('dji');
    expect(shapeForController('Xbox Wireless Controller')).toBe('xbox');
    expect(shapeForController('DualSense Wireless Controller')).toBe('playstation');
    expect(shapeForController('Unknown USB Device')).toBe('pocket');
  });

  it('generates valid SVG line drawings with left/right gimbals and clickable hotspots for every shape', () => {
    for (const shapeId of Object.keys(CONTROLLER_SHAPES)) {
      const svg = buildControllerSvg(shapeId);
      expect(svg).toContain('<svg');
      expect(svg).toContain('id="cd-dot-l"');
      expect(svg).toContain('id="cd-dot-r"');
      expect(svg).toContain('cd-hotspot');
      expect(svg).toContain('THR / YAW');
      expect(svg).toContain('PITCH / ROLL');
    }
  });

  it('reflects live remapped roles from a ControllerMapping on the SVG labels', () => {
    const mapping = new ControllerMapping('Xbox Wireless Controller', 4, 16);
    mapping.setButtonRole(4, 'turtleMode');
    const svg = buildControllerSvg('xbox', { mapping });
    expect(svg).toContain('Turtle Flip');
  });
});
