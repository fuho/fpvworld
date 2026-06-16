/**
 * Tests for bundled-challenges/index.js — validates that all curated courses
 * are structurally sound and that tier metadata is correctly shaped.
 * Exercises round-trip compatibility with gate-editor's deserializeCourse.
 */

import { describe, it, expect } from 'vitest';
import { BUNDLED_CHALLENGES, CHALLENGE_CATEGORIES } from './index.js';
import { deserializeCourse, SCHEMA_VERSION } from '../gate-editor.js';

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
