import { describe, it, expect } from 'vitest';
import {
  SCORING,
  GATE_TYPES,
  DEFAULT_GATE_TYPE,
  gateTypeSpec,
  isFlyThrough,
  isTurnMarker,
  gateShape,
  normalizeSide,
  leftVector,
  normalizeGate,
} from './gate-types.js';

describe('gate-types vocabulary', () => {
  it('defaults to a fly-through square', () => {
    expect(DEFAULT_GATE_TYPE).toBe('square');
    expect(GATE_TYPES.square.scoring).toBe(SCORING.FLY_THROUGH);
    expect(GATE_TYPES.square.shape).toBe('square');
  });

  it('classifies fly-through gates (square/champ/round/hoop/shaped/finish)', () => {
    for (const t of ['square', 'champ', 'round', 'hoop', 'whoop', 'whoop_hoop', 'tri', 'penta', 'hexa', 'finish']) {
      expect(isFlyThrough({ type: t })).toBe(true);
      expect(isTurnMarker({ type: t })).toBe(false);
    }
  });

  it('classifies flag/pylon as turn markers', () => {
    for (const t of ['flag', 'pylon']) {
      expect(isTurnMarker({ type: t })).toBe(true);
      expect(isFlyThrough({ type: t })).toBe(false);
    }
  });

  it('treats a missing/unknown type as the default square (backward compat)', () => {
    expect(isFlyThrough({})).toBe(true);          // legacy gate, no type field
    expect(isFlyThrough({ type: 'bogus' })).toBe(true);
    expect(gateTypeSpec('bogus')).toBe(GATE_TYPES.square);
    expect(gateShape({})).toBe('square');
  });

  it('maps round and hoop to the same round silhouette', () => {
    expect(gateShape({ type: 'round' })).toBe('round');
    expect(gateShape({ type: 'hoop' })).toBe('round');
  });
});

describe('normalizeSide', () => {
  it('passes left/right through (case-insensitive)', () => {
    expect(normalizeSide('left')).toBe('left');
    expect(normalizeSide('RIGHT')).toBe('right');
    expect(normalizeSide('Right')).toBe('right');
  });
  it('defaults anything else to left', () => {
    expect(normalizeSide(undefined)).toBe('left');
    expect(normalizeSide('sideways')).toBe('left');
    expect(normalizeSide(null)).toBe('left');
  });
});

describe('leftVector', () => {
  it('is the pilot-left for yaw=0 (facing +y/north → left is -x/west)', () => {
    const l = leftVector(0);
    expect(l[0]).toBeCloseTo(-1, 9);
    expect(l[1]).toBeCloseTo(0, 9);
    expect(l[2]).toBe(0);
  });
  it('is perpendicular to the forward axis', () => {
    const yaw = 0.7;
    const fwd = [Math.sin(yaw), Math.cos(yaw), 0];
    const l = leftVector(yaw);
    const dot = fwd[0] * l[0] + fwd[1] * l[1] + fwd[2] * l[2];
    expect(dot).toBeCloseTo(0, 9);
  });
});

describe('normalizeGate', () => {
  it('fills a default square type and drops any stray side', () => {
    const g = normalizeGate({ center: [0, 0, 0], yaw_rad: 0, radius_m: 2, side: 'left' });
    expect(g.type).toBe('square');
    expect('side' in g).toBe(false);
  });

  it('keeps a flag type and normalizes its side', () => {
    const g = normalizeGate({ center: [0, 0, 0], yaw_rad: 0, type: 'flag', side: 'RIGHT' });
    expect(g.type).toBe('flag');
    expect(g.side).toBe('right');
  });

  it('defaults a sideless flag to left', () => {
    const g = normalizeGate({ center: [0, 0, 0], yaw_rad: 0, type: 'flag' });
    expect(g.side).toBe('left');
  });

  it('falls back unknown types to square and never mutates the input', () => {
    const input = { center: [1, 2, 3], yaw_rad: 0.5, type: 'nope' };
    const g = normalizeGate(input);
    expect(g.type).toBe('square');
    expect(input.type).toBe('nope'); // untouched
    expect(g.center).toEqual([1, 2, 3]);
  });
});
