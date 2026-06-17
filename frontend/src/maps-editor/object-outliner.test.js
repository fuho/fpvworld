/**
 * object-outliner.test.js — unit tests for the outliner's pure display helper.
 */
import { describe, it, expect } from 'vitest';
import { objectDisplayName } from './object-outliner.js';

describe('objectDisplayName', () => {
  it('uses an explicit name when set', () => {
    expect(objectDisplayName({ generator: 'tree', name: 'Old Oak' }, 0)).toBe('Old Oak');
  });

  it('falls back to generator label + 1-based ordinal when unnamed', () => {
    expect(objectDisplayName({ generator: 'tree' }, 0)).toBe('Tree 1');
    expect(objectDisplayName({ generator: 'square_gate' }, 4)).toBe('Square Gate 5');
  });

  it('treats a blank/whitespace name as unnamed', () => {
    expect(objectDisplayName({ generator: 'rocks', name: '   ' }, 1)).toBe('Rocks 2');
    expect(objectDisplayName({ generator: 'rocks', name: '' }, 1)).toBe('Rocks 2');
  });

  it('falls back to the raw id for an unknown generator', () => {
    expect(objectDisplayName({ generator: 'mystery' }, 0)).toBe('mystery 1');
  });

  it('handles a missing generator gracefully', () => {
    expect(objectDisplayName({}, 2)).toBe('Object 3');
  });
});
