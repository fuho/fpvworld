# Research Index

This directory is the project's research corpus: deep-research outputs, physics
comparisons, real-drone reference dossiers, and audio calibration datasets.
Nothing here is implementation — implementation lives in `rust/src/physics/` and
the frontend. Cross-references to implementation are noted where relevant.

For the full documentation index see [`docs/README.md`](../README.md).

---

## Players

| Doc | Notes |
|---|---|
| [Getting Started & Controls](../guide/getting-started.md) | Controls, arming, first flight |
| [Flight Modes, Drones & Tuning](../guide/flight-modes-and-tuning.md) | Mode selection, drone roster, tuning |
| [Blackbox & FPV Video Filters](../guide/blackbox-and-filters.md) | Blackbox recorder, `/filterlab` |
| [World, Maps & Editors](../guide/world-and-maps.md) | Tracks, asset library, map editor |

---

## Developers

| Doc | Notes |
|---|---|
| [Architecture Overview](../dev/architecture.md) | Module map, data-flow, WASM boundary |
| [Dev Loop, Testing & Tooling](../dev/dev-loop-and-testing.md) | `vitest`, `cargo test`, gate-check |
| [Physics Internals](../dev/physics-internals.md) | Rust physics subsystem; cinewhoop vibration root-cause lives here |
| [Betaflight Alignment](../dev/betaflight-alignment.md) | PID loop, gyro pipeline, rates |
| [Blackbox Format & Recorder](../dev/blackbox-format.md) | `.bbl` schema, recorder design |
| [Headless Physics & Tuning Harness](../dev/headless-harness.md) | Native Rust harness, deterministic replay |
| [World Assets & Editors (Dev)](../dev/world-assets-and-editors.md) | Procedural generators, collider pipeline |

---

## Research corpus

### [living-world/](living-world/README.md)

WorldBuilder Living World research program: turning WorldBuilder V6.1's abiotic planet pipeline into a deterministic, millennia-evolved world with resource genesis, living biosphere, human geography, civil infrastructure (roads, bridges, dams, quarries, cities), vernacular architecture grammars, and walk/drive/fly export for `oc_html_fpv_sim`.

**Status:** Started `2026-12-19` — **Research & `C3` prototyping COMPLETE (Phases 0–5 + live WorldBuilder V7 `1154a9f`):** All **8 active tracks (`R1`, `R2`, `R3`, `R4`, `R5a`, `R6`, `R7`, `R8`)** passed **43/43** deterministic prototype + live-fixture tests (`living-world-phase0`, zero warnings). Only deferred `R5b` (dams/tunnels) & `W1–W4` `C4`/`C5` integration remain. Decisions: `LW-001`–`LW-022`.

| File | Contents |
|---|---|
| [`living-world/README.md`](living-world/README.md) | Master program index, Hooks A–D pipeline map, `C0`–`C5` confidence rubric, progress dashboard, governance |
| [`living-world/DECISIONS.md`](living-world/DECISIONS.md) | ADR-style decision & reasoning ledger (`LW-001`–`LW-022`, with User-Confirmed tenets) |
| [`living-world/CONFIDENCE-AND-OPEN-QUESTIONS.md`](living-world/CONFIDENCE-AND-OPEN-QUESTIONS.md) | Subsystem confidence breakdown, open questions register (`Q-R1-01`…`Q-R8-03`), risk mitigations |
| [`living-world/tracks/R1-geochemistry-and-materials.md`](living-world/tracks/R1-geochemistry-and-materials.md) | **Toy-Validated + Live V7 (`C3`)** Track `R1`: material & energy taxonomy, calibrated math, live `atlas` findings |
| [`living-world/tracks/R2-living-biosphere.md`](living-world/tracks/R2-living-biosphere.md) | **Toy-Validated + Live V7 (`C3`)** Track `R2`: 5-PFT transfer function, timber ODE, obliquity, live `atlas`/`75°` |
| [`living-world/tracks/R3-millennia-evolution.md`](living-world/tracks/R3-millennia-evolution.md) | **Toy-Validated + Live V7 (`C3`)** Track `R3`: generalized capability vector, evolving cultural traits, `10 kyr` `atlas` |
| [`living-world/tracks/R4-transport-and-material-economics.md`](living-world/tracks/R4-transport-and-material-economics.md) | **Toy-Validated + Live V7 (`C3`)** Track `R4`: anisotropic cost field, Physarum evolution, $P_m(x, t)$, live divide |
| [`living-world/tracks/R5a-navigability-earthworks.md`](living-world/tracks/R5a-navigability-earthworks.md) | **Toy-Validated + Live V7 (`C3`)** Track `R5a`: road grading, `AnthroMassLedger`, bridges, quarries, `R5b` hooks |
| [`living-world/tracks/R6-settlement-morphology.md`](living-world/tracks/R6-settlement-morphology.md) | **Toy-Validated + Live V7 (`C3`)** Track `R6`: 4-fold tensor field, City-Core Frame, `24 B` parcels, moist-bank rural |
| [`living-world/tracks/R7-architecture-and-engineering-grammars.md`](living-world/tracks/R7-architecture-and-engineering-grammars.md) | **Toy-Validated + Live V7 (`C3`)** Track `R7`: 7 structural systems, `20 B` IR, bridges, ruins, PBR coupling |
| [`living-world/tracks/R8-visual-realization-and-sim-handoff.md`](living-world/tracks/R8-visual-realization-and-sim-handoff.md) | **Toy-Validated + Live V7 (`C3`)** Track `R8`: `WBLW_V1\0`, `8 KiB` cutout, `MapDoc` v2 adapter, Evolution diff |
| [`living-world/tracks/BACKLOG-R2-R3-R5-R6-R7-R8.md`](living-world/tracks/BACKLOG-R2-R3-R5-R6-R7-R8.md) | Deferred `R5b` (heavy dams, reservoirs, canals, tunnels) charter (`R1`–`R8` all promoted) |
| [`living-world/reports/phase0-r1-r4-validation.md`](living-world/reports/phase0-r1-r4-validation.md) | Phase 0 empirical validation report (`R1`/`R4` gates, exact metrics, BLAKE3 digests, bugs caught) |
| [`living-world/reports/phase1-r2-and-atlas-validation.md`](living-world/reports/phase1-r2-and-atlas-validation.md) | Phase 1 empirical validation report (`R2` + live WorldBuilder V7 `1154a9f` `atlas` & `tilted-river`) |
| [`living-world/reports/phase2-r3-evolution-validation.md`](living-world/reports/phase2-r3-evolution-validation.md) | Phase 2 empirical validation report (`R3` + live `10 kyr` `atlas` benchmark & slider sensitivity) |
| [`living-world/reports/phase3-r7-grammars-validation.md`](living-world/reports/phase3-r7-grammars-validation.md) | Phase 3 empirical validation report (`R7` + live V7 pitch/PBR/megacity IR check) |
| [`living-world/reports/phase4-r6-r5a-validation.md`](living-world/reports/phase4-r6-r5a-validation.md) | Phase 4 empirical validation report (`R6`/`R5a` gates — all 7 math tracks at `C3`) |
| [`living-world/reports/phase5-r8-realization-and-c4-blueprint.md`](living-world/reports/phase5-r8-realization-and-c4-blueprint.md) | Phase 5 report (`R8`) + **`W1–W4` `C3 → C4` WorldBuilder V7+ integration blueprint** |
| [`living-world/prototypes/phase0/Cargo.toml`](living-world/prototypes/phase0/Cargo.toml) | Standalone pure-Rust prototype crate (43 tests) + [`fixtures/`](living-world/prototypes/phase0/fixtures/MANIFEST.md) |

---

### realism-gap/

Physics fidelity deep-research: what the sim is missing vs. real quads, ranked
by realism-gain per unit of compute cost inside a 1 kHz WASM tick.

**Origin:** 97-agent deep-research run, ~2.3 M tokens, 2026-06-14. The workflow
script is not archived here (compare: `velocidrone-physics/workflow-script.js`
for the format). To re-run, switch `agent()` calls to `model:'haiku'` —
80–90 % cheaper with no quality loss on mechanical steps.

| File | Contents |
|---|---|
| `00-context-brief.md` | Grounding brief fed to the external researcher |
| `01-research-prompt.md` | Initial deep-research prompt |
| `02-gemini-report.md` | First Gemini synthesis |
| `03-review.md` | Internal review of first report |
| `04-followup-research-prompt.md` | Follow-up targeting gaps from review |
| `05-gemini-report-part2.md` | Second Gemini report |
| `06-review-part2.md` | Internal review of part 2 |
| `07-gemini-report-part2-v2.md` | Revised second report |
| `08-review-part2-v2.md` | Internal review of revised part 2 |
| `09-roadmap.md` | Ranked realism-gap roadmap — 8 epics |
| `10-plan-epic1-gyro-noise.md` | Epic 1 spec: RPM-keyed gyro noise + frame resonance |
| `11-execution-plan.md` | Execution plan across all 8 epics |
| `IMPLEMENTATION-LOG.md` | Running log of shipped epics |
| `datasets/` | Reference calibration datasets (see `datasets/DATASETS.md`) |

`datasets/` contains `mqtb/` (MiniQuadTestBench motor snapshots) and
`uiuc-propeller/` (UIUC Propeller Database extracts).

---

### velocidrone-physics/

Comparison of VelociDrone's physics model against our Rust implementation.

**Origin:** `deep-research` multi-agent run, 2026-06-13. Oversized for the
question — re-run on `haiku` for the mechanical steps (80–90 % cheaper).

**TL;DR:** Much closer than expected. We share the same architecture and are at
parity or ahead on battery model, per-axis drag, and explicit propwash. Durable
gaps: VelociDrone runs a real Betaflight C# port; we have a hand-written
emulation. Plus rates breadth (KISS/FL1/QuickRates), an explicit ESC delay layer,
and empirical validation against real quads. That is months-of-polish distance,
not a fundamental physics gap. Most of VelociDrone's deep-physics marketing claims
were refuted or unsupported under adversarial verification.

| File | Contents |
|---|---|
| `README.md` | Synthesized comparison + full report (start here) |
| `raw-synthesis.json` | Full structured workflow output |
| `all-extracted-claims.md` | All 64 claims with verbatim source quotes |
| `all-verification-verdicts.json` | 75 adversarial verification verdicts |
| `all-search-hits.json` | 30 raw search results |
| `workflow-script.js` | Exact workflow script (see cost note above) |
| `raw-agent-transcripts/` | All agent `.jsonl` transcripts, verbatim |

---

### race-design.md

FPV race-mode design document. Sources: MultiGP official rules, MultiGP IO 2026
pilot manual, MultiGP Mayhem Team Rules, DRL, World Drone Prix coverage. Covers
start/arming procedure, gate sequence, gate types and dimensions, Tiny-Whoop
racing specifics, iconic tracks, and recommended in-game ruleset options.

---

### cinewhoop-vibration.md

**Pointer only.** Root-cause analysis and fix for violent hover vibration on
small ducted cinewhoops (CineLog35 etc.) at stock PIDs. Content lives in
[`docs/dev/physics-internals.md`](../dev/physics-internals.md) — full diagnosis
(gyro transport delay → phase-margin collapse → motor limit cycle), `vibe_trace`
harness numbers, and fix details.

---

### [drones.md](drones.md) — Real-Drone Reference Dossiers

Manufacturer specs, motor electrical parameters, static thrust tables, Betaflight
target names, and camera FOV notes for the six sim drones (CineLog35 V2, Air65,
Meteor65 Pro, Chimera7 Pro V2, Nazgul5 V3, FT5 MKII V2). Gaps are marked
NOT FOUND rather than guessed. Includes mapping notes to sim `DroneConfig` fields
(`frame.wheelbase_m`, `total_mass_g`, `motors[].kv`, `max_thrust`, `fov_deg`).

---

### [audio-references.md](audio-references.md) — Audio Reference Datasets

Vetted sources for tuning the procedural motor-audio synth. Use with `/audiolab`:
load a recording, A/B against the synth, match the spectra.

Three CC0 Freesound items (677833, 524331, 383852/383904) are the only assets
legally shippable as samples. DREGON is personal/academic use only. DroneAudioSet
is MIT. Includes a `bbl2wav` → blackbox-to-audio pipeline pointer.

---

### [blood-lang-spike.md](blood-lang-spike.md) — Blood Language Rewrite Spike

Empirical evaluation of rewriting FPVWorld / WorldBuilder in Blood
(`anomalyco/blood` `0.0.24`), based on a ported 1 kHz flight-control vertical
slice on branch `spike/blood-lang` (`f422e18`). **Verdict: do not rewrite** —
bit-exact `f64` parity and ~22 ms/1M-step V8 WASM speed match Rust, and
incremental builds are sub-100 ms, but single-threaded WASM blocks WorldBuilder,
manual C-ABI marshaling replaces `wasm-bindgen`, and Blood is pre-alpha with
known ownership-checker gaps and unaudited `blake3`.

---

## History

Archived run-logs and retrospectives live in [`docs/history/`](../history/).
See `docs/history/README.md` for the index.

Autonomous loop operations are documented in
[`docs/auto-loop/README.md`](../auto-loop/README.md).
