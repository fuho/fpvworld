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

  // Playtest bug: the figure-8 ideal line stayed dead flat through the turns
  // (no bank). The course now cants the apex gates into each lobe's turn. This
  // FAILS if the bank is dropped (e.g. applied before scaleCourseGates, which
  // strips roll_rad) — i.e. it asserts the real fix is present.
  it('banks the figure-8 apex gates into the turns (roll_rad present)', () => {
    const { gates } = deserializeCourse(whoop.course);
    const banked = gates.filter((g) => Number.isFinite(g.roll_rad) && g.roll_rad !== 0);
    // The double-loop has at least two hard apex turns (one per lobe).
    expect(banked.length).toBeGreaterThanOrEqual(2);
    // Bank stays within a sane lean (≤ 45°), never NaN.
    for (const g of banked) {
      expect(Math.abs(g.roll_rad)).toBeLessThanOrEqual(Math.PI / 4 + 1e-9);
    }
    // The two lobes turn in OPPOSITE directions, so the banks must include
    // both signs (a left-lobe lean and a right-lobe lean) — a flat or
    // single-direction course fails this.
    expect(banked.some((g) => g.roll_rad > 0)).toBe(true);
    expect(banked.some((g) => g.roll_rad < 0)).toBe(true);
  });
});

// ---------------------------------------------------------------------------
// Gate placement vs the live island terrain (playtest bug: buried / in-water
// gates). The authoritative ground heights below come from the Rust terrain
// generator (Terrain::generate(600, 2), the production island) sampled at each
// gate's XY — see the data-fix audit. water_level is −1 m. A fly-through gate's
// opening BOTTOM is center_z − radius_m; it must sit a sensible clearance above
// the local floor = max(ground, water_level). These tests FAIL if a gate is
// lowered back into the terrain/water — i.e. they assert the real bug is gone.
// ---------------------------------------------------------------------------

describe('gate placement clears the island terrain (no buried / in-water gates)', () => {
  const WATER_LEVEL_M = -1.0;
  // Minimum clearance from the opening bottom to the floor. The Rust default
  // track uses 0.8 m; we hold gates to at least 0.4 m (small whoop-room margin),
  // which still catches any gate sunk INTO the surface (clearance < 0).
  const MIN_CLEARANCE_M = 0.4;

  // Authoritative ground heights at each gate XY, measured from the production
  // Rust terrain generator. Keyed by course id -> array aligned to gate order.
  const GROUND = {
    'shoreline-sprint': [-1.81, 0.10, 1.96, 5.95, 3.16],
    'island-circuit':   [-1.96, 0.64, 3.05, 4.04, 2.63, 4.97, 6.61, 6.21, 2.06, -1.19],
    'cliff-dive':       [-1.04, -2.23, 0.44, 5.27, 5.84, 0.92, 0.19],
  };

  for (const [id, grounds] of Object.entries(GROUND)) {
    const challenge = BUNDLED_CHALLENGES.find((c) => c.id === id);
    it(`"${id}" is registered`, () => {
      expect(challenge).toBeTruthy();
    });
    it(`"${id}" — every gate opening clears the local floor by ≥ ${MIN_CLEARANCE_M} m`, () => {
      const { gates } = deserializeCourse(challenge.course);
      expect(gates.length).toBe(grounds.length); // guards the oracle stays aligned
      gates.forEach((g, i) => {
        const floor = Math.max(grounds[i], WATER_LEVEL_M);
        const openingBottom = g.center[2] - g.radius_m;
        expect(openingBottom - floor).toBeGreaterThanOrEqual(MIN_CLEARANCE_M);
      });
    });
  }

  it('Flag Chicane ideal line misses the island settlement footprint', () => {
    // The settlement clusters at ≈(0,40) with buildings spanning x∈[−18,+14],
    // y∈[40,60]. The S-weave must not route a gate INTO that box, or the ideal
    // line drives through a house (the reported bug). The fix bows the weave
    // west of the settlement (all gates x ≤ −10 once it climbs past y≥18).
    const chicane = BUNDLED_CHALLENGES.find((c) => c.id === 'flag-chicane');
    const { gates } = deserializeCourse(chicane.course);
    const inSettlement = gates.filter(
      (g) => g.center[0] >= -18 && g.center[0] <= 14
          && g.center[1] >= 40 && g.center[1] <= 60,
    );
    expect(inSettlement).toEqual([]);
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

// ---------------------------------------------------------------------------
// Iconic real-world tracks (feature B6) — recreations of famous FPV courses.
// These tests assert the FAITHFUL signatures of each layout (gate/flag counts,
// gate vocabulary, footprint, finish gate), not coverage padding.
// ---------------------------------------------------------------------------

describe('Iconic tracks (B6)', () => {
  const byId = (id) => BUNDLED_CHALLENGES.find((c) => c.id === id);

  function span(gates, axis) {
    const v = gates.map((g) => g.center[axis]);
    return Math.max(...v) - Math.min(...v);
  }

  describe('MultiGP UTT (the standard candle)', () => {
    const utt = byId('multigp-utt');

    it('is registered and named "MultiGP UTT"', () => {
      expect(utt).toBeTruthy();
      expect(utt.course.name).toBe('MultiGP UTT');
    });

    it('is the canonical 5 gates + 5 flags layout', () => {
      const { gates } = deserializeCourse(utt.course);
      const flythrough = gates.filter((g) => g.type !== 'flag');
      const flags = gates.filter((g) => g.type === 'flag');
      expect(flythrough).toHaveLength(5);
      expect(flags).toHaveLength(5);
    });

    it('uses faithful MultiGP Standard 5×5 gates (≈0.76 m opening radius)', () => {
      const { gates } = deserializeCourse(utt.course);
      for (const g of gates.filter((x) => x.type === 'square')) {
        expect(g.radius_m).toBeCloseTo(0.76, 2);
      }
    });

    it('every flag carries a valid left|right side', () => {
      const { gates } = deserializeCourse(utt.course);
      for (const g of gates.filter((x) => x.type === 'flag')) {
        expect(['left', 'right']).toContain(g.side);
      }
    });

    it('fits a football-field footprint (under ~50 m wide, under ~100 m long)', () => {
      const { gates } = deserializeCourse(utt.course);
      expect(span(gates, 0)).toBeLessThan(50); // E–W width
      expect(span(gates, 1)).toBeLessThan(100); // N–S length
    });
  });

  describe('Allianz Stadium (DRL stadium archetype)', () => {
    const t = byId('allianz-stadium');

    it('is registered and ends through a hero LED finish gate', () => {
      expect(t).toBeTruthy();
      const { gates } = deserializeCourse(t.course);
      expect(gates[gates.length - 1].type).toBe('finish');
    });

    it('uses DRL shaped apertures (tri/penta/hexa)', () => {
      const { gates } = deserializeCourse(t.course);
      const shapes = new Set(gates.map((g) => g.type));
      expect(shapes.has('tri')).toBe(true);
      expect(shapes.has('penta')).toBe(true);
      expect(shapes.has('hexa')).toBe(true);
    });

    it('has big vertical range (climbs into the stands, >10 m of altitude)', () => {
      const { gates } = deserializeCourse(t.course);
      expect(span(gates, 2)).toBeGreaterThan(10);
    });
  });

  describe('BMW Welt Showroom (DRL indoor showroom)', () => {
    const t = byId('bmw-welt-showroom');

    it('is registered and ends through a hero LED finish gate', () => {
      expect(t).toBeTruthy();
      const { gates } = deserializeCourse(t.course);
      expect(gates[gates.length - 1].type).toBe('finish');
    });

    it('is built entirely from fly-through shaped/round/finish gates (no flags)', () => {
      const { gates } = deserializeCourse(t.course);
      expect(gates.some((g) => g.type === 'flag')).toBe(false);
    });

    it('stays within an indoor footprint (under ~50 m, under ~10 m ceiling)', () => {
      const { gates } = deserializeCourse(t.course);
      expect(span(gates, 0)).toBeLessThan(50);
      expect(span(gates, 1)).toBeLessThan(50);
      expect(Math.max(...gates.map((g) => g.center[2]))).toBeLessThan(10);
    });
  });

  describe('Gates of Hell (vertical gauntlet)', () => {
    const t = byId('gates-of-hell');

    it('is registered and ends through a finish gate', () => {
      expect(t).toBeTruthy();
      const { gates } = deserializeCourse(t.course);
      expect(gates[gates.length - 1].type).toBe('finish');
    });

    it('is dominated by vertical range, not horizontal (z span >> xy span)', () => {
      const { gates } = deserializeCourse(t.course);
      const vz = span(gates, 2);
      expect(vz).toBeGreaterThan(15);
      expect(vz).toBeGreaterThan(span(gates, 0));
      expect(vz).toBeGreaterThan(span(gates, 1));
    });
  });
});
