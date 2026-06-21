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

### realism-gap/

Physics fidelity deep-research: what the sim is missing vs. real quads, ranked
by realism-gain per unit of compute cost inside a 1 kHz WASM tick.

**Origin:** 97-agent deep-research run, ~2.3 M tokens, 2026-06-14. Full workflow
at `realism-gap/workflow-script.js` (switch `agent()` calls to `model:'haiku'`
before any re-run — 80–90 % cheaper with no quality loss on mechanical steps).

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
| `all-extracted-claims.md` | All 64 claims with verbatim source quotes |
| `all-search-hits.json` | 30 raw search results across 5 research angles |
| `all-verification-verdicts.json` | 75 adversarial verification verdicts |
| `raw-synthesis.json` | Full structured workflow output |
| `workflow-script.js` | Exact script that ran (see cost note above) |
| `raw-agent-transcripts/` | All 97 agent `.jsonl` transcripts, verbatim |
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

## History

Archived run-logs and retrospectives live in [`docs/history/`](../history/).
See `docs/history/README.md` for the index.

Autonomous loop operations are documented in
[`docs/auto-loop/README.md`](../auto-loop/README.md).
