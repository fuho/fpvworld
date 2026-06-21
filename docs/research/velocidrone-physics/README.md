# VelociDrone physics vs. our sim — research archive

**Date:** 2026-06-13
**Origin:** A `deep-research` multi-agent workflow (97 agents, ~2.3M tokens, ~10 min) plus an
`Explore` agent inventory of our own Rust physics. This directory preserves **everything** those
agents produced so we never have to pay for this run again.

> ⚠️ **Cost note / lesson:** this was an all-Opus 97-agent fan-out launched for what was really a
> casual comparison question. Way oversized. If we ever re-run deep-research, switch the
> search/fetch/verify `agent()` calls to `model: 'haiku'` (keep only scope + synthesis on Opus) —
> ~80-90% cheaper for no quality loss on the mechanical steps. See `workflow-script.js`.

## What's in this directory

| File | Contents |
|---|---|
| `README.md` | This file — the synthesized comparison + report (start here) |
| `raw-synthesis.json` | The workflow's full structured output: 8 findings, 11 refuted, caveats, open questions, sources, stats |
| `all-extracted-claims.md` | **All 64** claims the fetch agents pulled, each with verbatim source quote (only 8 made the final report — the other 56 are here) |
| `all-verification-verdicts.json` | All 75 adversarial verification verdicts (the 3-vote refute/confirm reasoning) |
| `all-search-hits.json` | 30 raw search results (urls + snippets) across the 5 angles |
| `workflow-script.js` | The exact deep-research script that ran (for re-runs / Haiku edit) |
| `raw-agent-transcripts/` | All 97 agent `.jsonl` transcripts, verbatim — every token produced |

---

## TL;DR — how far are we from VelociDrone's physics?

**Much closer than "far away." Architecturally we share their whole philosophy, and in several
areas (battery model, per-axis drag, explicit propwash) we are at parity or ahead.** The durable
gaps are: (1) they run a real Betaflight C# port vs. our hand-written BF-parity emulation, (2)
rates breadth (KISS/FL1/QuickRates, multiple profiles), (3) an explicit ESC layer, and (4)
empirical validation against real quads. That's months-of-polish distance, **not** a
fundamental-physics gap.

**Important credibility caveat:** Most of VelociDrone's deep physics claims are **vendor marketing
with no independent audit**. The *only* hard-verified fact is the Betaflight port (GPL'd, public C#
repo, acknowledged by Betaflight's own GitHub). Claims about explicit prop-wash modeling, NACA-curve
fidelity, and the "85% gravity" default were **refuted or unsupported** under adversarial
verification. In several places we have actual working code where they have a marketing sentence.

---

## Head-to-head comparison

| Subsystem | VelociDrone (verified) | Our sim (`rust/src/...`) | Gap / verdict |
|---|---|---|---|
| **Signal chain** | battery→ESC→motor→prop, end-to-end | battery→motor→prop, end-to-end | We have **no explicit ESC layer** (throttle→duty direct) |
| **Motor model** | current, voltage, KV, coil resistance, torque | back-EMF, winding R, rotor inertia, KV, idle current, quadratic thrust (`motor.rs`) | **Par** — ours arguably more explicit (rotor-inertia spin-up lag, ~150 ms to 90%) |
| **Battery sag** | "voltage and current" (model undocumented) | 13-pt OCV curve + IR solve, implicit per-step (`battery.rs`) | **We're ahead / better documented** |
| **Flight controller** | C# port of *real* Betaflight 4.2 | hand-written BF-parity PID, exact BF scale constants, tunes transfer 1:1 (`pid.rs`) | **Their key moat** — they run literal BF code; we emulate |
| **Rates** | QuickRates, Actual, KISS, FL1 — 3 profiles/model | Actual + BF classic, single profile (`rates.rs`) | **Missing KISS, FL1, QuickRates + multi-profile** |
| **Filters / airmode** | inherited from BF port | PT1/PT3 gyro/D/FF/RC, airmode, TPA, D-min, anti-grav, I-relax | **Par / we're more transparent** |
| **Aerodynamic drag** | per-axis Drag Front/Top/Side (**global**, not per-model) | per-axis quadratic drag areas, **per-drone** (`realistic.rs`) | **We're ahead** (per-model) |
| **Prop wash / VRS** | claimed but **refuted/unsupported** in research | explicit VRS model: onset, torque burble, flutter, disc-loading (`realistic.rs`) | **We're ahead** — real code vs. unverified claim |
| **Prop thrust** | "real aero calcs, NACA curves" (unaudited); selectable profiles (aggressive/realistic/gentle) | quadratic in RPM + inflow unloading + ground effect | Theirs *may* use blade-element; **unconfirmed** |
| **Wind** | not documented | OU-process turbulence + gusts, built but **not yet wired to drag** (`wind.rs`) | We have it built — just hook it up |
| **Collisions** | Unity-based | sequential-impulse, prop damage, world colliders | **Par** |
| **Gravity** | 9.81 (the "85% default" claim was **refuted**) | 9.81 | Par |

---

## Where the real distance is (action items)

1. **The Betaflight port itself** — their durable advantage. They transpile real BF firmware to C#
   (`github.com/batcavegames/csharp_betaflight_port`), so every filter/airmode quirk and every
   future BF version comes for free and is guaranteed-faithful. We re-implement by hand (done well —
   1:1 tune transfer) but will forever chase BF parity manually. **Decision to make:** keep
   emulating, or eventually adopt the same C#-port approach (or a Rust transpile).
2. **Rates breadth** — KISS, FL1, QuickRates + multiple rate profiles. Cheap, concrete, pilots
   notice immediately.
3. **Explicit ESC model** — throttle ramping, braking, mark-space ratio. We go throttle→duty
   directly; a real (if subtle) fidelity gap.
4. **Validation, not features** — their credibility comes from pilots loading real blackbox logs and
   feeling the match. Our physics is plausibly *more* complete on paper; nobody's empirically
   validated our feel against a real quad yet. (See memory `fpv-sim-feel-feedback`.)

---

## VelociDrone — confirmed findings (survived 3-vote adversarial verification)

1. **Proprietary in-house physics/aero engine** atop Unity's rendering shell (not Unity PhysX for
   flight). "Real aerodynamics calculations for prop thrusts, naca curves for prop profiles."
   *(medium confidence, vendor self-description, vote 2-1)*
2. **Full quad signal chain end-to-end** — battery (V & I) → ESC with "real ESC code" (throttle
   ramping, braking, mark-space ratios) → motors (current, voltage, KV, coil resistance, torque).
   *(medium, 3-0)*
3. **Flight controller is a genuine C# port of Betaflight** — backed by hard primary evidence: the
   GPLv3 EULA points to `github.com/batcavegames/csharp_betaflight_port`, and Betaflight's own
   GitHub issue #3750 acknowledges VelociDrone "using betaflight code." Only the FC is ported; the
   aero/thrust engine is theirs. *(high, 3-0)*
4. **Two FC models** — "Legacy" (simple in-house) + "BetaFlight" (4.2), with a setup page mimicking
   Betaflight Configurator (PID profiles, rate profiles, FF transition, TPA/breakpoint,
   anti-gravity, throttle mid/expo). *(high, 3-0)*
5. **Rates:** QuickRates, Actual, KISS, FL1; three rate profiles per model; editable PIDs. *(high, 3-0)*
6. **Per-axis drag:** Drag Front (fwd-back), Drag Top (vertical), Drag Side (lateral) — confirmed by
   dev (Bat Cave Games) support article. Nuance: these sliders are **global**, not per-model. *(high, 3-0)*
7. **Reviewer consensus:** physics regarded as better than older sims FPV Freerider and the DCL
   simulator. *(medium — but broader rankings vs Liftoff/TRYP/Uncrashed were refuted)*
8. **General drone-racing-physics theory** (arXiv:2301.01755, UZH/ETH survey — *background only, not
   VelociDrone-specific*): thrust & drag-torque ∝ rotor-speed²; blade-element-momentum (BEM)
   improves accuracy and runs real-time; motors are open-loop PWM/throttle controlled so
   RPM = f(throttle, voltage, drag torque); for racing LiPos (>100 A, 50-100 C) Peukert models are
   inapplicable — one-time-constant (OTC) graybox equivalent-circuit models better capture sag.

> **The other 56 extracted claims** (with verbatim source quotes) live in `all-extracted-claims.md`.

## VelociDrone — REFUTED / unsupported claims (do NOT cite as fact)

- VelociDrone runs **unmodified Betaflight firmware** — false; it's a **C# port**. *(0-3)*
- Copying real BF settings reproduces **identical** flight behavior. *(0-3 / 2-1)*
- Default gravity is **85%** / setting 100% matches real. *(0-3)*
- With BF defaults, hover point & momentum feel **nearly identical** to a real 5-inch. *(0-3)*
- VelociDrone **explicitly models prop wash / aerodynamic flutter**. *(0-3 / 1-2)*
- Definitive realism ranking vs Liftoff/TRYP/Uncrashed ("race-tuned" etc.). *(1-2)*
- "Highest physics accuracy / most realistic of all sims reviewed." *(1-2 / 0-3)*

## Open questions (research could not resolve)

1. Does VelociDrone's aero engine actually implement **BEM**, or just thrust ∝ rpm²? Unconfirmed;
   NACA-curve claim unaudited.
2. How does it model **voltage sag** specifically (OTC equiv-circuit vs simple curve)? Undocumented.
3. Does it explicitly model **prop wash / turbulence** as distinct forces? Refuted/unsupported — open.
4. A reliable **neutral head-to-head realism ranking** among the major sims remains unestablished.

## Key sources

- `velocidrone.com/features` *(primary — vendor)*
- `velocidrone.co.uk/desktop_manual` *(primary — manual)*
- `batcavegames.freshdesk.com/.../16000062372` *(primary — dev support: Drag Top/Front/Side)*
- `github.com/batcavegames/csharp_betaflight_port` + Betaflight GitHub issue #3750 *(primary — the port)*
- `arxiv.org/pdf/2301.01755` *(primary — UZH/ETH "Autonomous Drone Racing: A Survey", IEEE T-RO 2024)*
- getfpv.com, oscarliang.com, fpvdroneguide.com, blog.unmanned.tech, apollomaniacs.com *(blogs)*

Full source list with quality ratings + claim counts in `raw-synthesis.json` → `sources`.

---

## Our own sim — physics inventory (from the Explore agent)

Source of truth: `rust/src/physics/realistic.rs`, `motor.rs`, `battery.rs`, `pid.rs`, `rates.rs`,
`wind.rs`, `drone.rs`, `world.rs`, `config.rs`.

- **Integrator:** semi-implicit (symplectic) Euler, fixed **1 kHz** dt, no substepping. FC loop at
  1 kHz; RC link decoupled (default 150 Hz). Exact axis-angle quaternion integration. Angular
  damping = first-order exp decay, τ=0.6 s (not speed-proportional — a known simplification).
- **Motor (`motor.rs`):** electrical model — back-EMF `V=ω/kv_rad`, phase current
  `I=(duty·V_pack−V_bemf)/R`, rotor dynamics `J·dω/dt = Kt·I − Kt·I0 − k_q·ω²`. Thrust **quadratic in
  RPM** `T=k_thrust·ω²`. Spin-up lag from rotor inertia (~150 ms to 90%). RPM ceiling clamp. Reaction
  torque drives yaw. Damage: `k_thrust·survival³`, `k_q·survival⁴`.
- **Battery (`battery.rs`):** 13-pt OCV-vs-SoC lookup; per-cell IR `= 0.9V/(Ah·C)`; terminal voltage
  solved implicitly per step → realistic sag.
- **Aero (`realistic.rs`):** per-axis quadratic drag `F=−0.5·ρ·Cd·A_i·|v_i|·v_i`, ρ=1.225. Thrust
  unloading via per-motor axial inflow [0,1.15]. Ground effect (inverted-rotor image, →1.25×).
  **Propwash/VRS:** onset >3 m/s descent, torque burble (15 Hz PT1) + ±10% thrust flutter, scaled by
  disc loading. *(No translational lift, AoA, blade-flapping, gyroscopic, or mutual-prop effects.)*
- **FC (`pid.rs`, `rates.rs`):** P/I/D(+FF) with **exact Betaflight scale constants** (P 0.032029,
  I 0.244381, D 0.000529, FF 0.013754 ×0.01, all /1000) → real tunes transfer 1:1. D-on-measurement.
  Filters: gyro 100 Hz PT1, D-term 100 Hz PT1, FF 50 Hz PT1, RC smoothing PT3. Rates: Actual + BF
  classic w/ expo+superrate. Modes: Acro/Angle/Horizon. Airmode, TPA, D-min, anti-gravity, I-term
  relax all implemented. *(No gyro/D notch filters; no notch.)*
- **Inertia (`drone.rs`):** diagonal 3×3 tensor, motors as point masses at arm positions + central
  disc. *(No off-diagonal / tilted-frame inertia.)*
- **Collisions (`realistic.rs`, `world.rs`):** heightfield bilinear + sequential-impulse (4 iter),
  restitution 0.25, μ=0.7 powered / 1.6 tumbling, prop damage on >2 m/s strike, world colliders
  (box/capsule/torus gates).
- **Wind (`wind.rs`):** steady + 3× Ornstein-Uhlenbeck turbulence + MIL-F-8785C gusts, deterministic.
  **Built but NOT yet wired into the drag model** (see `docs/history/wind-integration-patch-guide.md`).
- **Gravity:** 9.81 m/s² (`config.rs`).

**Known gaps in our model:** no translational lift, no angle-of-attack/blade stall, no blade-element
(just rpm²), no gyroscopic precession, no off-diagonal inertia, no D-term notch, no explicit ESC
layer, angular damping not speed-proportional, wind not yet integrated.
