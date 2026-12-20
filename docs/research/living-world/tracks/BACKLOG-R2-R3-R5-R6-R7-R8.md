# Living World — Queued Research Track Charters (`R5b` Deferred)

**All 8 active research tracks (`R1`, `R2`, `R3`, `R4`, `R5a`, `R6`, `R7`, `R8`) are promoted and validated to `C3` (`43/43` tests passing).** Only **deferred `R5b`** (heavy dams, reservoirs, canals, tunnels) remains queued here.

See [`../README.md`](../README.md) for the master dependency DAG and [`../CONFIDENCE-AND-OPEN-QUESTIONS.md`](../CONFIDENCE-AND-OPEN-QUESTIONS.md) for linked open questions.

---

## R2 · Living Biosphere, Timber Economy & Carrying Capacity *(Promoted → [`R2-living-biosphere.md`](R2-living-biosphere.md))*

- **Status:** Promoted and **Toy-Validated + Live Atlas (`C3`)**. Authoritative spec lives in [`R2-living-biosphere.md`](R2-living-biosphere.md).

---

## R3 · Generalized Millennia Evolution Engine *(Promoted → [`R3-millennia-evolution.md`](R3-millennia-evolution.md))*

- **Status:** Promoted to **Active (`C2`)** on `2026-12-19` per [`LW-014`](../DECISIONS.md#lw-014--evolution-first-priority--narrow-worldbuilder-v7-adapter-contract), [`LW-015`](../DECISIONS.md#lw-015--generalized-physical-capability-space-replacing-baked-earth-eras), and [`LW-017`](../DECISIONS.md#lw-017--human-baseline-biology-with-spatially-evolving-cultural-traits). Authoritative spec lives in [`R3-millennia-evolution.md`](R3-millennia-evolution.md).

---

## R5a · Lightweight Navigability Earthworks *(Promoted → [`R5a-navigability-earthworks.md`](R5a-navigability-earthworks.md))*

- **Status:** Promoted and **Toy-Validated + Live V7 (`C3`)** on `2026-12-19`. Authoritative spec lives in [`R5a-navigability-earthworks.md`](R5a-navigability-earthworks.md).

---

## R5b · Heavy Hydro-Engineering & Subsurface Structures *(Deferred per [`LW-014`](../DECISIONS.md#lw-014--evolution-first-priority--narrow-worldbuilder-v7-adapter-contract))*

- **Layer / Hook:** Layer 2 — Millennia Simulation (**Hook C / D**, emergent late-capability unlock)
- **Status:** **Deferred** — do not block `R3`, `R6`, or `R7` on dams | **Confidence:** `C1`
- **Entry Gate:** `R3` motive + binder capability (`c_motive`, `c_struct`) + `R6` settlements + `R5a` complete.
- **Open Questions:** `Q-R5-01`, `Q-R5-02`, `Q-R5-03`
- **Key Decision:** [`LW-006`](../DECISIONS.md#lw-006--hybrid-25d-heightfield--explicit-terrain-cutout--vector-collider-contract), [`LW-013`](../DECISIONS.md#lw-013--contour-detour-first-rail-routing-with-tunnel-crossover-rule)

### Goal
Add **dams, reservoirs (priority-flood backwater & siltation), canals, harbor breakwaters, and ridge-piercing tunnels** as emergent capabilities once settlements, roads, and binder/motive thresholds already exist. Reserve a lightweight `water_level_override` + `cutout_portal` hook in the export contract so nothing needs rewriting later.

---

## R6 · Multi-Scale Settlement & Rural Land-Use Morphology *(Promoted → [`R6-settlement-morphology.md`](R6-settlement-morphology.md))*

- **Status:** Promoted and **Toy-Validated + Live V7 (`C3`)** on `2026-12-19`. Authoritative spec lives in [`R6-settlement-morphology.md`](R6-settlement-morphology.md).

---

## R7 · Material- & Climate-Driven Architecture & Engineering Grammars *(Promoted → [`R7-architecture-and-engineering-grammars.md`](R7-architecture-and-engineering-grammars.md))*

- **Status:** Promoted and **Toy-Validated + Live V7 (`C3`)** on `2026-12-19`. Authoritative spec lives in [`R7-architecture-and-engineering-grammars.md`](R7-architecture-and-engineering-grammars.md).

---

## R8 · Multi-Scale Visual Realization, Streaming & Walk/Drive/Fly Physics *(Promoted → [`R8-visual-realization-and-sim-handoff.md`](R8-visual-realization-and-sim-handoff.md))*

- **Status:** Promoted and **Toy-Validated + Live V7 (`C3`)** on `2026-12-19`. Authoritative spec lives in [`R8-visual-realization-and-sim-handoff.md`](R8-visual-realization-and-sim-handoff.md).
