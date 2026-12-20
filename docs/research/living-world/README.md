# WorldBuilder — Living World Research Program

**Program Start:** `2026-12-19`  
**Target Baseline:** WorldBuilder V7.1.0 (`codex/worldbuilder-v7`, cache namespace `worldbuilder-7.1.0`, read-only adapter per [`LW-014`](DECISIONS.md#lw-014--evolution-first-priority--narrow-worldbuilder-v7-adapter-contract), [`LW-024`](DECISIONS.md#lw-024--ground-truth-worldbuilder-v7-238bc51--oc_html_fpv_sim-physics-contracts) & [`LW-028`](DECISIONS.md#lw-028--whole-system-r1r8-consistency-audit--worldbuilder-v710-planet-living-drop-in-interface); drop-in spec: [`PLANET-LIVING-CRATE-SPEC.md`](PLANET-LIVING-CRATE-SPEC.md))  
**Downstream Consumer:** `oc_html_fpv_sim` (walk, drive, and fly payoff layer after interactive millennia evolution)

---

## 1. Program Mission & Scope

Transform WorldBuilder from a deterministic abiotic planet generator (ending at terrain, hydrology, and scalar `BIO`) into a **mathematically grounded, millennia-evolved living planet** with:

- Authentic material & energy genesis (stone, aggregates, clay, lime/cement/pozzolana, glass, metals, fuels, hydropower, timber, potable springs, salt).
- Emergent human geography (settlements, polities, resource basins, eras, collapse, ruins, multi-era palimpsests).
- Physically plausible civil infrastructure (footpaths, roads, railways, canals, bridges, dams, reservoirs, quarries, terraces, ports).
- Material- and climate-driven vernacular architecture and structural engineering grammars.
- Seamless visual and physical handoff for walking, driving, and FPV flying at `0.25 m`–`2,000 km` scale.

This corpus is **research and mathematical specification**, not production Rust/TypeScript code. Every track advances sequentially from literature grounding → mathematical specification → standalone deterministic toy prototype → Rust/WASM integration → visual/playtest verification.

---

## 2. Pipeline Coupling Architecture (Hooks A–D)

Living systems are **not** bolted on after Stage 5. Four coupled hooks align with WorldBuilder's `~4×` scale ladder (`V6-08`) and persistent logarithmic timeline (`V6-12`):

```text
Existing WorldBuilder V6.1 (Stages -1..5 · Abiotic + Scalar BIO)
  ├── Hook A · Stages 1–2 Enrichment (k=8 ~28 km → L2 ~4.9 km → L4 ~1.22 km)
  │     Geochemistry, metallogeny, fossil/evaporite basins, rock quarryability,
  │     fluvial grain sorting, hydropower, aquifers/springs, biogeography
  │
  ├── Hook B · Stage 5B: Living Biosphere (L8 ~76 m → L14 ~1.19 m + macro priors)
  │     Upgrade scalar BIO + 4 biome weights into Plant Functional Types (PFTs),
  │     standing timber volume, arability, fisheries, & harvest/regrowth dynamics
  │
  ├── Hook C · Stage 6: Anthropocene / Millennia Simulation (10 kyr → 1 yr)
  │     ├── 6.1 Planetary/Regional History (k=8 → L4): demography, eras,
  │     │       polities, resource basins, collapse & palimpsest
  │     ├── 6.2 Regional Engineering (L4 → L8): anisotropic roads/rail/canals,
  │     │       dam siting & backwater reservoirs, ports, bridges, quarries
  │     └── 6.3 Settlement Morphology (L10 ~19.1 m → L12 ~4.8 m): growth rings,
  │             street tensors, parcels, rural fields, vernacular prices
  │
  └── Hook D · Stage 7: Terrain Stamping, Grammars & Sim Export (L14 → 0.25 m)
        Earthwork cut/fill, footpath wear, procedural 3D architecture/bridges/
        dams, ruins/weathering, + vector/instance/cutout export for walk/drive/fly
```

| Hook | WorldBuilder Stages | Spatial Ladder | Timeline Band (`V6-12`) | Primary Tracks |
|---|---|---|---|---|
| **Hook A** | Stages 1–2 | `k=8` (`~28 km`) → `L2` (`~4.9 km`) → `L4` (`~1.22 km`) | `Myr` → `10 kyr` | [`R1`](tracks/R1-geochemistry-and-materials.md) |
| **Hook B** | Stage 5B | `L8` (`~76 m`) → `L14` (`~1.19 m`) + macro priors | `1 kyr` → `yr` | [`R2`](tracks/R2-living-biosphere.md) |
| **Hook C** | Stage 6.1–6.3 | `k=8` → `L12` (`~4.8 m`) | `10 kyr` → `yr` | [`R3`](tracks/R3-millennia-evolution.md), [`R4`](tracks/R4-transport-and-material-economics.md), [`R5a`](tracks/R5a-navigability-earthworks.md) / [`R5b`](tracks/BACKLOG-R2-R3-R5-R6-R7-R8.md#r5b--heavy-hydro-engineering--subsurface-structures-deferred-per-lw-014), [`R6`](tracks/R6-settlement-morphology.md) |
| **Hook D** | Stage 7 | `L14` (`~1.19 m`) → `0.25 m` export | `yr` (present + ruins) | [`R7`](tracks/R7-architecture-and-engineering-grammars.md), [`R8`](tracks/R8-visual-realization-and-sim-handoff.md) |

### Non-Negotiable WorldBuilder Invariants

Every track must uphold these invariants (also recorded in [`DECISIONS.md`](DECISIONS.md)):

1. **Cross-engine bit-exact parity:** pure-Rust `libm`, `blake3` + `SplitMix64` keyed by `(stage, TileId)`, `BTreeMap` (never `HashMap` iteration order), order-invariant disjoint parallelism (`planet_core::rows()`).
2. **Mass conservation:** global liquid-equivalent water `< 1e-9`; Stage 5 `column_budget()` `<= 2e-7` (earthworks and reservoirs must explicitly conserve or account for mass flux).
3. **Planet-fixed invariance & vector independence:** `export::invariant` holds (extract box width/height/heading never changes world state at a planetary coordinate; planet-fixed `R_cube` rotation); vector outputs are independent of raster export spacing.
4. **Memory & export ceilings:** WASM linear heap `< 1.2 GB`; keep the packed 30-byte `Sample` struct untouched (`LW-002`).
5. **Epistemic honesty:** every reduced-order proxy, empirical constant, and unverified assumption is explicitly labelled and never presented as exact physics.

---

## 3. Confidence Scale (`C0`–`C5`)

Used uniformly across the dashboard, [`DECISIONS.md`](DECISIONS.md), [`CONFIDENCE-AND-OPEN-QUESTIONS.md`](CONFIDENCE-AND-OPEN-QUESTIONS.md), and every track spec. **Never silently inflate a confidence rating.**

| Level | Label | Required Evidence |
|---|---|---|
| **`C0`** | Speculative | Concept or hypothesis only; no grounding or equations yet. |
| **`C1`** | Literature-Grounded | Domain physics, geology, or economics identified and cited, not yet bound to WorldBuilder fields. |
| **`C2`** | Mathematically Specified | Equations, units, edge-case guards, and explicit WorldBuilder V6.1 field bindings written; untested in code. |
| **`C3`** | Toy-Validated | Verified in a standalone deterministic prototype on synthetic + Atlas (`codex/worldbuilder-v6.1`) fixtures. |
| **`C4`** | Integrated & Invariant-Verified | Implemented in Rust/WASM; passes BLAKE3 parity, `export::invariant`, mass conservation, and `< 1.2 GB` heap ceiling. |
| **`C5`** | Visually & Playtest-Verified | Verified visually across Globe → Flight → Ground LODs and physically playtested (walk/drive/fly) in `oc_html_fpv_sim`. |

---

## 4. Master Progress & Confidence Dashboard

| Track | Layer | Name | Status | Confidence | Entry Gate / Deps | Spec / Deliverable | Next Milestone |
|---|---|---|---|---|---|---|---|
| **R1** | L1 Physical | Geochemistry, Metallogeny & Aggregate Sorting | **Toy-Validated + Calibrated V7 (`C3`)** | `C3` (`382` live ores, `18` pozz.) | None | [`tracks/R1-geochemistry-and-materials.md`](tracks/R1-geochemistry-and-materials.md)<br>[`reports/phase6-calibration-and-coupled-atlas.md`](reports/phase6-calibration-and-coupled-atlas.md) | Wire folded-strata ores into V7+ Stages 1–2 (`C3 → C4`) |
| **R2** | L1 Physical | Living Biosphere, Timber Economy & Carrying Capacity | **Toy-Validated + Live V7 (`C3`)** | `C3` (synth + `atlas` + `75°`) | `R1` (`C3` ✓) | [`tracks/R2-living-biosphere.md`](tracks/R2-living-biosphere.md)<br>[`reports/phase1-r2-and-atlas-validation.md`](reports/phase1-r2-and-atlas-validation.md) | Wire into `R6` moist-bank farms (`C3 → C4`) |
| **R3** | L2 Simulation | Generalized Millennia Evolution Engine | **Coupled `R1+R2+R4+R3` + Polities/WASM (`C3`)** | `C3` (`526.0 ms` WASM, `49` pol., `168/80` zs-ruins) | `R1` ✓, `R2` ✓, `R4` ✓ | [`tracks/R3-millennia-evolution.md`](tracks/R3-millennia-evolution.md)<br>[`reports/phase9-clarity-and-full-coupling.md`](reports/phase9-clarity-and-full-coupling.md)<br>[`reports/atlas-evolution-workbench.html`](reports/atlas-evolution-workbench.html) | Live V7+ Evolution UI integration (`C3 → C4`) |
| **R4** | L2 Simulation | Anisotropic Transport & Material Price Tensor | **Toy-Validated + 12-Edge/8-Corner (`C3`)** | `C3` (`0.0000%` 12-edge/8-corner seams) | `R1` ✓, `R2` ✓ | [`tracks/R4-transport-and-material-economics.md`](tracks/R4-transport-and-material-economics.md)<br>[`reports/phase9-clarity-and-full-coupling.md`](reports/phase9-clarity-and-full-coupling.md) | Live multi-tile V7+ dump integration (`C3 → C4`) |
| **R5a** | L2 Simulation | Lightweight Road Grading, Bridges & Quarries | **Toy-Validated + 2D DEM Switchbacks (`C3`)** | `C3` (2D batters, DEM hairpins `9.9e-16` err) | `R3` ✓, `R4` ✓, `R7` (`C3`) | [`tracks/R5a-navigability-earthworks.md`](tracks/R5a-navigability-earthworks.md)<br>[`reports/phase7-r5a-r6-deep-validation.md`](reports/phase7-r5a-r6-deep-validation.md)<br>[`reports/r5a-earthworks-viewer.html`](reports/r5a-earthworks-viewer.html) | Wire 2D edits & bridges into V7+ (`C3 → C4`) |
| **R5b** | L2 Simulation | Heavy Hydro-Engineering (Dams, Reservoirs, Tunnels) | **Deferred** (`LW-014`) | `C1` (16 B hooks specified) | `R8` slice complete | [`tracks/BACKLOG-R2-R3-R5-R6-R7-R8.md`](tracks/BACKLOG-R2-R3-R5-R6-R7-R8.md#r5b--heavy-hydro-engineering--subsurface-structures-deferred-per-lw-014) | Unlock late-capability dams using reserved `16 B` hooks |
| **R6** | L2 Simulation | Multi-Scale Settlement & Rural Morphology | **Toy-Validated + Unified/Cube Seams (`C3`)** | `C3` (excl-aware `290` lots, `R4` shift, cube exact) | `R3` ✓, `R4` ✓, `R7` (`C3`) | [`tracks/R6-settlement-morphology.md`](tracks/R6-settlement-morphology.md)<br>[`reports/phase9-clarity-and-full-coupling.md`](reports/phase9-clarity-and-full-coupling.md)<br>[`reports/r6-morphology-viewer.html`](reports/r6-morphology-viewer.html) | Live V7+ multi-center integration (`C3 → C4`) |
| **R7** | L3 Realization | Material- & Climate-Driven Architecture Grammars | **Toy-Validated + Mechanics/AST (`C3`)** | `C3` (mechanics + AST + `20 B` IR) | `R1` ✓, `R3` ✓, `R4` ✓ | [`tracks/R7-architecture-and-engineering-grammars.md`](tracks/R7-architecture-and-engineering-grammars.md)<br>[`reports/phase8-r7-r8-deep-validation.md`](reports/phase8-r7-r8-deep-validation.md) | Wire AST & structural solver into V7+ (`C3 → C4`) |
| **R8** | L3 Realization | Evolution Workbench, Streaming & Walk/Drive/Fly Handoff | **Toy-Validated + Instanced LOD2/`MapDoc` v2 (`C3`)** | `C3` (`240`-tri kits, `353` colliders, `5` roofs) | `R5a` ✓, `R6` ✓, `R7` ✓ | [`tracks/R8-visual-realization-and-sim-handoff.md`](tracks/R8-visual-realization-and-sim-handoff.md)<br>[`reports/phase9-clarity-and-full-coupling.md`](reports/phase9-clarity-and-full-coupling.md)<br>[`reports/r8-3d-city-viewer.html`](reports/r8-3d-city-viewer.html) | Register `palette.js` generators in `oc_html_fpv_sim` (`C3 → C5`) |

### Dependency DAG

```text
LAYER 1: PHYSICAL & ECOLOGICAL FOUNDATIONS
  [R1: Geochemistry & Materials] ──┐
  [R2: Living Biosphere & Timber] ─┼──► LAYER 2: MILLENNIA SIMULATION
                                   │      [R3: Demography, Eras & Palimpsest]
                                   │      [R4: Transport & Material Price Tensor]
                                   │      [R5: Anthropogenic Geomorphology & Dams]
                                   │      [R6: Urban & Rural Morphology]
                                   │                        │
                                   │                        ▼
                                   └──► LAYER 3: GEOMETRY, VISUALS & SIM HANDOFF
                                          [R7: Architecture & Engineering Grammars]
                                          [R8: Streaming, LOD & Walk/Drive/Fly Physics]
```

---

## 5. Governance & Update Protocol

1. **Log every architectural or mathematical choice** in [`DECISIONS.md`](DECISIONS.md) using the ADR template (status, confidence, reversibility, reasoning, rejected alternatives, invariant impact, revisit trigger). Never leave design rationale solely in chat or commit messages.
2. **Track uncertainty explicitly** in [`CONFIDENCE-AND-OPEN-QUESTIONS.md`](CONFIDENCE-AND-OPEN-QUESTIONS.md). When a question is resolved by prototype or measurement, record the evidence and bump the track's confidence level in the dashboard above.
3. **No silent confidence inflation:** A section stays at `C2` until a runnable deterministic prototype passes its fixture tests (`C3`), and stays at `C3` until integrated into Rust/WASM passing parity/invariance/memory gates (`C4`).
4. **Promote queued tracks cleanly:** When activating a queued track (`R2`, `R3`, `R5`, `R6`, `R7`, `R8`), create `tracks/R<N>-<slug>.md`, update its link and status in this README, and link its resolved/new open questions.
5. **Ground against `codex/worldbuilder-v6.1`:** All WorldBuilder field names, structs, and invariants referenced in this corpus come from branch `codex/worldbuilder-v6.1` (and [`../../worldbuilder-v6-spec.md`](../../worldbuilder-v6-spec.md)). Re-verify field bindings if WorldBuilder V6.x refactors `Planet`, `Climate`, `Sample`, or `STACKS`.

---

## 6. File Map

| File | Purpose |
|---|---|
| [`README.md`](README.md) | Master program index, Hooks A–D map, confidence rubric, progress dashboard, governance |
| [`DECISIONS.md`](DECISIONS.md) | ADR-style decision & reasoning ledger (`LW-001`–`LW-028`, with User-Confirmed tenets) |
| [`PLANET-LIVING-CRATE-SPEC.md`](PLANET-LIVING-CRATE-SPEC.md) | Drop-in `worldbuilder/crates/living/` (`planet-living`) API, zero-copy `V7Adapter`, `k=5/k=6` aggregation & WASM/OPFS spec |
| [`CONFIDENCE-AND-OPEN-QUESTIONS.md`](CONFIDENCE-AND-OPEN-QUESTIONS.md) | Subsystem confidence breakdown, open questions register (`Q-R1-01`…`Q-R8-03`), risk mitigations |
| [`tracks/R1-geochemistry-and-materials.md`](tracks/R1-geochemistry-and-materials.md) | **Toy-Validated + Live V7 (`C3`)** Track `R1`: material & energy taxonomy, calibrated math, live `atlas` findings |
| [`tracks/R2-living-biosphere.md`](tracks/R2-living-biosphere.md) | **Toy-Validated + Live V7 (`C3`)** Track `R2`: 5-PFT transfer function, timber ODE, obliquity modulation, live `atlas`/`75°` |
| [`tracks/R3-millennia-evolution.md`](tracks/R3-millennia-evolution.md) | **Toy-Validated + Live V7 (`C3`)** Track `R3`: generalized capability vector, evolving cultural traits, `10 kyr` live `atlas` |
| [`tracks/R4-transport-and-material-economics.md`](tracks/R4-transport-and-material-economics.md) | **Toy-Validated + Live V7 (`C3`)** Track `R4`: anisotropic cost field, hierarchical routing, Physarum evolution, $P_m(x, t)$ |
| [`tracks/R5a-navigability-earthworks.md`](tracks/R5a-navigability-earthworks.md) | **Toy-Validated + Live V7 (`C3`)** Track `R5a`: road grading, `AnthroMassLedger`, bridges, quarries, reserved `R5b` hooks |
| [`tracks/R6-settlement-morphology.md`](tracks/R6-settlement-morphology.md) | **Toy-Validated + Live V7 (`C3`)** Track `R6`: 4-fold tensor field, City-Core Frame, `24 B` parcels, moist-bank rural |
| [`tracks/R7-architecture-and-engineering-grammars.md`](tracks/R7-architecture-and-engineering-grammars.md) | **Toy-Validated + Live V7 (`C3`)** Track `R7`: 7 structural systems, `20 B` IR, bridges, ruins, PBR coupling |
| [`tracks/R8-visual-realization-and-sim-handoff.md`](tracks/R8-visual-realization-and-sim-handoff.md) | **Toy-Validated + Live V7 (`C3`)** Track `R8`: `WBLW_V1\0`, `8 KiB` cutout, `MapDoc` v2 adapter, Evolution diff |
| [`tracks/BACKLOG-R2-R3-R5-R6-R7-R8.md`](tracks/BACKLOG-R2-R3-R5-R6-R7-R8.md) | Deferred `R5b` (heavy dams, reservoirs, canals, tunnels) charter (`R1`–`R8` all promoted) |
| [`reports/phase0-r1-r4-validation.md`](reports/phase0-r1-r4-validation.md) | Empirical Phase 0 validation report (`R1`/`R4` gates, exact metrics, BLAKE3 digests, bugs caught) |
| [`reports/phase1-r2-and-atlas-validation.md`](reports/phase1-r2-and-atlas-validation.md) | Empirical Phase 1 validation report (`R2-A..R2-E` + live WorldBuilder V7 `1154a9f` `atlas` & `tilted-river`) |
| [`reports/phase2-r3-evolution-validation.md`](reports/phase2-r3-evolution-validation.md) | Empirical Phase 2 validation report (`R3-A..R3-E` + live `10 kyr` `atlas` benchmark & slider sensitivity) |
| [`reports/phase3-r7-grammars-validation.md`](reports/phase3-r7-grammars-validation.md) | Empirical Phase 3 validation report (`R7-A..R7-E` + live V7 pitch/PBR/megacity IR check) |
| [`reports/phase4-r6-r5a-validation.md`](reports/phase4-r6-r5a-validation.md) | Empirical Phase 4 validation report (`R6-A..R6-E`, `R5a-A..R5a-E`, all 7 math tracks at `C3`) |
| [`reports/phase5-r8-realization-and-c4-blueprint.md`](reports/phase5-r8-realization-and-c4-blueprint.md) | Empirical Phase 5 validation report (`R8-A..R8-E`) + **`W1–W4` `C3 → C4` WorldBuilder V7+ blueprint** |
| [`reports/phase6-calibration-and-coupled-atlas.md`](reports/phase6-calibration-and-coupled-atlas.md) | Empirical Phase 6 report (`LW-023` audit, folded-strata `R1` ores, coupled `R1+R4+R3` live `atlas`) |
| [`reports/phase7-r5a-r6-deep-validation.md`](reports/phase7-r5a-r6-deep-validation.md) | Empirical Phase 7 report (2D batters, switchbacks, RK2/half-edge/OBB `R6`) |
| [`reports/phase8-r7-r8-deep-validation.md`](reports/phase8-r7-r8-deep-validation.md) | Empirical Phase 8 report (structural mechanics, split/CGA AST, `Mesh3D`, `MapDoc` v2) |
| [`reports/phase9-clarity-and-full-coupling.md`](reports/phase9-clarity-and-full-coupling.md) | **Phase 9 clarity closure report** (V7 `238bc51`, polities/endogenous ruins, real `R2→R3`, WASM parity, 4-planet suite, `scale_bridge.rs` 12-edge/8-corner seams, unified valley, instanced LOD2) |
| [`reports/phase10-system-audit-and-v71-interface.md`](reports/phase10-system-audit-and-v71-interface.md) | **Phase 10 whole-system audit** (`A1`–`A7`, `MapDoc` `ZONE`/North parity fix, Gate B pre-landing GO/WAIT matrix) |
| [`reports/atlas-evolution-workbench.html`](reports/atlas-evolution-workbench.html) | Standalone Evolution Workbench (`2.62 MiB`, Polities & Borders + 4-Planet Switcher) |
| [`reports/r5a-earthworks-viewer.html`](reports/r5a-earthworks-viewer.html) | Standalone `R5a` 2D earthworks & switchback viewer (`0.09 MiB`) |
| [`reports/r6-morphology-viewer.html`](reports/r6-morphology-viewer.html) | Standalone `R6` RK2/half-edge/OBB morphology viewer (`0.18 MiB`) |
| [`reports/r8-3d-city-viewer.html`](reports/r8-3d-city-viewer.html) | Standalone unified valley WebGL 2 viewer (`0.47 MiB`, 5 `R7` roofs, hollow ruins, 6 distinct instanced LOD2 kit VAOs) |
| [`reports/atlas-living-city-mapdoc-v2.json`](reports/atlas-living-city-mapdoc-v2.json) | Flat-schema `MapDoc` v2 export (`111,785 B`, `292` objs, North-up + exact `ZONE`, `map-doc.js` `PASS`) |
| [`reports/atlas-living-city-colliders.json`](reports/atlas-living-city-colliders.json) | `oc_html_fpv_sim.colliders.v1` JSON (`34,695 B`, `353` shapes: `292` box, `60` cylinder, `1` tunnel) |
| [`prototypes/phase0/`](prototypes/phase0/Cargo.toml) | Standalone pure-Rust deterministic prototype crate (`living-world-phase0`, **63 tests**, `wasm32` release parity verified via `bench_wasm.mjs`) + [`fixtures/`](prototypes/phase0/fixtures/MANIFEST.md) |
