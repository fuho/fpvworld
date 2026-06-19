/**
 * Tests for bundled-challenges/index.js — validates that all curated courses
 * are structurally sound and that tier metadata is correctly shaped.
 * Exercises round-trip compatibility with gate-editor's deserializeCourse.
 */

import { describe, it, expect } from 'vitest';
import {
  BUNDLED_CHALLENGES, CHALLENGE_CATEGORIES,
  isTinyDrone, TINY_DRONE_KEYS, TINY_COURSE_ID, TINY_WHEELBASE_MAX_M,
} from './index.js';
import { deserializeCourse, SCHEMA_VERSION } from '../gate-editor.js';
import { MIN_GATE_OPENING_RADIUS_M } from '../course-scale.js';

// ---------------------------------------------------------------------------
// CHALLENGE_CATEGORIES
// ---------------------------------------------------------------------------

describe('CHALLENGE_CATEGORIES', () => {
  it('is a non-empty array of strings', () => {
    expect(Array.isArray(CHALLENGE_CATEGORIES)).toBe(true);
    expect(CHALLENGE_CATEGORIES.length).toBeGreaterThan(0);
    for (const c of CHALLENGE_CATEGORIES) expect(typeof c).toBe('string');
  });

  it('contains the expected base categories', () => {
    expect(CHALLENGE_CATEGORIES).toContain('beginner');
    expect(CHALLENGE_CATEGORIES).toContain('intermediate');
    expect(CHALLENGE_CATEGORIES).toContain('advanced');
    expect(CHALLENGE_CATEGORIES).toContain('technical');
  });
});

// ---------------------------------------------------------------------------
// BUNDLED_CHALLENGES shape
// ---------------------------------------------------------------------------

describe('BUNDLED_CHALLENGES', () => {
  it('exports at least 4 challenges', () => {
    expect(BUNDLED_CHALLENGES.length).toBeGreaterThanOrEqual(4);
  });

  it('has unique ids across all challenges', () => {
    const ids = BUNDLED_CHALLENGES.map((c) => c.id);
    expect(new Set(ids).size).toBe(ids.length);
  });

  for (const challenge of BUNDLED_CHALLENGES) {
    describe(`challenge "${challenge.id}"`, () => {
      it('has a non-empty string id', () => {
        expect(typeof challenge.id).toBe('string');
        expect(challenge.id.trim()).toBeTruthy();
      });

      it('has a category in CHALLENGE_CATEGORIES', () => {
        expect(CHALLENGE_CATEGORIES).toContain(challenge.category);
      });

      it('has a non-empty description string', () => {
        expect(typeof challenge.description).toBe('string');
        expect(challenge.description.trim()).toBeTruthy();
      });

      // -----------------------------------------------------------------------
      // Tier metadata shape (documented for Manager J's medalFor() helper)
      // tiers: { gold: <ms>, silver: <ms>, bronze: <ms> }
      // Invariant: gold < silver < bronze (all positive integers/floats)
      // -----------------------------------------------------------------------
      it('has a tiers object with gold, silver, bronze in ms', () => {
        const { tiers } = challenge;
        expect(tiers).toBeTruthy();
        expect(typeof tiers.gold).toBe('number');
        expect(typeof tiers.silver).toBe('number');
        expect(typeof tiers.bronze).toBe('number');
      });

      it('has strictly ascending tier targets (gold < silver < bronze)', () => {
        const { tiers } = challenge;
        expect(tiers.gold).toBeGreaterThan(0);
        expect(tiers.silver).toBeGreaterThan(tiers.gold);
        expect(tiers.bronze).toBeGreaterThan(tiers.silver);
      });

      // -----------------------------------------------------------------------
      // Course envelope compatibility with gate-editor.js
      // -----------------------------------------------------------------------
      it('course has schema matching SCHEMA_VERSION', () => {
        expect(challenge.course.schema).toBe(SCHEMA_VERSION);
      });

      it('course has a non-empty name', () => {
        expect(typeof challenge.course.name).toBe('string');
        expect(challenge.course.name.trim()).toBeTruthy();
      });

      it('course round-trips through deserializeCourse without throwing', () => {
        expect(() => deserializeCourse(challenge.course)).not.toThrow();
      });

      it('course has at least 3 gates after deserialization', () => {
        const { gates } = deserializeCourse(challenge.course);
        expect(gates.length).toBeGreaterThanOrEqual(3);
      });

      it('every gate has a valid center (3 finite numbers)', () => {
        const { gates } = deserializeCourse(challenge.course);
        for (const g of gates) {
          expect(Array.isArray(g.center)).toBe(true);
          expect(g.center).toHaveLength(3);
          for (const v of g.center) {
            expect(Number.isFinite(v)).toBe(true);
          }
        }
      });

      it('every gate has a finite yaw_rad', () => {
        const { gates } = deserializeCourse(challenge.course);
        for (const g of gates) {
          expect(Number.isFinite(g.yaw_rad)).toBe(true);
        }
      });

      it('every gate has positive radius_m and tube_radius_m', () => {
        const { gates } = deserializeCourse(challenge.course);
        for (const g of gates) {
          expect(g.radius_m).toBeGreaterThan(0);
          expect(g.tube_radius_m).toBeGreaterThan(0);
        }
      });
    });
  }
});

// ---------------------------------------------------------------------------
// Tiny-whoop course + drone-class hint
// ---------------------------------------------------------------------------

describe('Whoop Bowl (tiny-scale course)', () => {
  const whoop = BUNDLED_CHALLENGES.find((c) => c.id === TINY_COURSE_ID);

  it('is registered as a bundled challenge', () => {
    expect(whoop).toBeTruthy();
    expect(whoop.course.name).toBe('Whoop Bowl');
  });

  it('has a tight footprint — full XY span fits a small room (~10 m)', () => {
    const { gates } = deserializeCourse(whoop.course);
    const xs = gates.map((g) => g.center[0]);
    const ys = gates.map((g) => g.center[1]);
    const spanX = Math.max(...xs) - Math.min(...xs);
    const spanY = Math.max(...ys) - Math.min(...ys);
    expect(spanX).toBeLessThan(10); // 1:4 of a ~36 m authored width
    expect(spanY).toBeLessThan(10);
  });

  it('gates are flyable: opening radius clamped at the micro minimum', () => {
    const { gates } = deserializeCourse(whoop.course);
    for (const g of gates) {
      // At 1:4 the authored small gates shrink below the micro spec and clamp
      // up — every gate must be at least the flyable minimum.
      expect(g.radius_m).toBeGreaterThanOrEqual(MIN_GATE_OPENING_RADIUS_M - 1e-9);
    }
  });

  it('sits low like an indoor track (all gates under ~2 m altitude)', () => {
    const { gates } = deserializeCourse(whoop.course);
    for (const g of gates) {
      expect(g.center[2]).toBeLessThan(2);
      expect(g.center[2]).toBeGreaterThan(0);
    }
  });
});

describe('isTinyDrone', () => {
  it('matches curated library keys (case-insensitive)', () => {
    for (const k of TINY_DRONE_KEYS) {
      expect(isTinyDrone(k)).toBe(true);
      expect(isTinyDrone(k.toUpperCase())).toBe(true);
    }
  });

  it('rejects non-tiny library keys', () => {
    expect(isTinyDrone('mini_freestyle')).toBe(false);
    expect(isTinyDrone('ft5_mkii')).toBe(false);
  });

  it('matches a config object by wheelbase under the ceiling', () => {
    expect(isTinyDrone({ frame: { wheelbase_m: 0.065 } })).toBe(true); // whoop
    expect(isTinyDrone({ frame: { wheelbase_m: 0.142 } })).toBe(true); // cinelog35
    expect(isTinyDrone({ frame: { wheelbase_m: TINY_WHEELBASE_MAX_M } })).toBe(true);
  });

  it('rejects a config object with a 5"-class wheelbase', () => {
    expect(isTinyDrone({ frame: { wheelbase_m: 0.22 } })).toBe(false);
    expect(isTinyDrone({ frame: { wheelbase_m: 0.232 } })).toBe(false);
  });

  it('is tolerant of garbage input', () => {
    expect(isTinyDrone(null)).toBe(false);
    expect(isTinyDrone(undefined)).toBe(false);
    expect(isTinyDrone(42)).toBe(false);
    expect(isTinyDrone({})).toBe(false);
    expect(isTinyDrone({ frame: {} })).toBe(false);
    expect(isTinyDrone({ frame: { wheelbase_m: 0 } })).toBe(false);
  });
});

// ---------------------------------------------------------------------------
// Flag Chicane (turn-marker course) — the bundled course that demonstrates the
// flag/pylon turn-marker gate type. The iconic-tracks feature authors flags the
// same way, so this is the canonical example of the data format.
// ---------------------------------------------------------------------------

describe('Flag Chicane (turn-marker course)', () => {
  const chicane = BUNDLED_CHALLENGES.find((c) => c.id === 'flag-chicane');

  it('is registered as a bundled challenge', () => {
    expect(chicane).toBeTruthy();
    expect(chicane.course.name).toBe('Flag Chicane');
  });

  it('contains both fly-through gates and flag turn markers', () => {
    const { gates } = deserializeCourse(chicane.course);
    const flags = gates.filter((g) => g.type === 'flag');
    const flythrough = gates.filter((g) => g.type === 'square' || g.type === 'round');
    expect(flags.length).toBeGreaterThanOrEqual(2);
    expect(flythrough.length).toBeGreaterThanOrEqual(2);
  });

  it('every flag marker carries a normalized left|right side', () => {
    const { gates } = deserializeCourse(chicane.course);
    for (const g of gates.filter((x) => x.type === 'flag')) {
      expect(['left', 'right']).toContain(g.side);
    }
  });
});
