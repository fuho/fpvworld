import { describe, it, expect } from 'vitest';
import { bodyBoxHeight } from './drone-mesh-helpers.js';

// Characterization tests for bodyBoxHeight — pins the numeric output of the
// pure helper extracted from Renderer._bodyBoxHeight (T3 Phase A+B).
//
// Three code paths:
//   1. Fallback: no drag_areas (or a zero entry) → h = wb * 0.12
//   2. Drag-area formula: h = sqrt(a0 * a1 / a2)
//   3. Clamps applied to both paths: result ∈ [wb * 0.08, wb * 0.6]

describe('bodyBoxHeight', () => {
  // --- fallback path (h = wb * 0.12) ---

  it('fallback: wb=0.1 → 0.12 * wb = 0.012', () => {
    expect(bodyBoxHeight({ frame: { wheelbase_m: 0.1 } })).toBeCloseTo(0.012, 10);
  });

  it('fallback: wb=0.2 → 0.12 * wb = 0.024', () => {
    expect(bodyBoxHeight({ frame: { wheelbase_m: 0.2 } })).toBeCloseTo(0.024, 10);
  });

  it('fallback: wb=0.5 → 0.12 * wb = 0.06', () => {
    expect(bodyBoxHeight({ frame: { wheelbase_m: 0.5 } })).toBeCloseTo(0.06, 10);
  });

  it('fallback: undefined drag_areas_m2 → uses wb * 0.12', () => {
    // 0.18 * 0.12 = 0.0216
    expect(bodyBoxHeight({ frame: { wheelbase_m: 0.18 }, drag_areas_m2: undefined }))
      .toBeCloseTo(0.0216, 10);
  });

  it('fallback: first drag area is zero → uses wb * 0.12', () => {
    // any zero entry skips the formula; 0.15 * 0.12 = 0.018
    expect(bodyBoxHeight({ frame: { wheelbase_m: 0.15 }, drag_areas_m2: [0, 0.01, 0.02] }))
      .toBeCloseTo(0.018, 10);
  });

  // --- drag-area formula path: h = sqrt(a0 * a1 / a2) ---

  it('drag areas: typical 5in quad (wb=0.24)', () => {
    // sqrt(0.01 * 0.008 / 0.05) = sqrt(0.0016) = 0.04
    expect(bodyBoxHeight({ frame: { wheelbase_m: 0.24 }, drag_areas_m2: [0.01, 0.008, 0.05] }))
      .toBeCloseTo(0.04, 10);
  });

  it('drag areas: toothpick (wb=0.16)', () => {
    // sqrt(0.004 * 0.003 / 0.02) ≈ 0.024495
    expect(bodyBoxHeight({ frame: { wheelbase_m: 0.16 }, drag_areas_m2: [0.004, 0.003, 0.02] }))
      .toBeCloseTo(0.024494897427831782, 10);
  });

  it('drag areas: large build (wb=0.30)', () => {
    // sqrt(0.02 * 0.018 / 0.08) ≈ 0.067082
    expect(bodyBoxHeight({ frame: { wheelbase_m: 0.30 }, drag_areas_m2: [0.02, 0.018, 0.08] }))
      .toBeCloseTo(0.0670820393249937, 10);
  });

  // --- clamp lower bound: result < wb * 0.08 → clamped to wb * 0.08 ---

  it('clamp to minimum (wb * 0.08) when formula gives tiny height', () => {
    // sqrt(0.001 * 0.001 / 0.1) = 0.00316… which is < 0.20 * 0.08 = 0.016
    expect(bodyBoxHeight({ frame: { wheelbase_m: 0.20 }, drag_areas_m2: [0.001, 0.001, 0.1] }))
      .toBeCloseTo(0.016, 10);
  });

  // --- clamp upper bound: result > wb * 0.6 → clamped to wb * 0.6 ---

  it('clamp to maximum (wb * 0.6) when formula gives huge height', () => {
    // sqrt(0.1 * 0.1 / 0.01) = sqrt(1) = 1.0, wb * 0.6 = 0.06
    expect(bodyBoxHeight({ frame: { wheelbase_m: 0.10 }, drag_areas_m2: [0.1, 0.1, 0.01] }))
      .toBeCloseTo(0.06, 10);
  });
});
