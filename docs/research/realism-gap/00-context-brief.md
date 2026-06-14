# Context Brief — FPV Drone Simulator Physics (current state as of 2026-06-14)

> **Purpose of this document:** This is grounding material for an external deep-research
> task. It describes *exactly* what our browser-based FPV (first-person-view) quadcopter
> flight simulator currently models, so the researcher can identify the **delta** between
> our simulation and reality, and rank improvements by **realism-gain per unit of
> compute cost**. Do not assume anything we model is missing, and do not propose things
> already listed under "What we already model" unless you are improving the fidelity of
> that specific item.

---

## 0. System constraints (these bound every recommendation)

- **Runtime:** Rust physics core compiled to **WebAssembly**, running in a browser tab
  alongside a JavaScript/WebGL frontend. Single-threaded WASM (no SIMD assumed, no
  GPU compute for physics).
- **Real-time budget:** Physics runs at a **fixed 1000 Hz tick** and must keep up with
  wall-clock real time on a typical laptop *while the browser also renders 3D graphics*.
  The flight-controller loop, motor model, and integrator all share this 1 kHz tick.
- **Target:** A 5-inch freestyle/racing FPV quad is the reference platform. Thrust-to-weight
  is "toy-scale" in some presets (~2) but real tunes (Betaflight PID/rates) transfer 1:1.
- **Audience for the sim:** Real FPV pilots who fly actual quads and other sims
  (VelociDrone, Liftoff, Uncrashed). "Realism" means *feel parity* with a real quad and
  with blackbox-log-validated behavior — not academic CFD accuracy.
- **What "better realism" must respect:** any added compute has to fit inside the 1 kHz
  real-time budget in WASM. A model that is more accurate but 50× slower is only useful
  if it can be approximated or amortized.

---

## 1. Rigid-body dynamics & integration

- **Integrator:** semi-implicit (symplectic) Euler. Linear: `v += (F/m)·dt; p += v·dt`.
  Angular: `ω += (τ/I)·dt`, then `ω *= exp(-dt/τ_damp)`, then quaternion integrated via axis-angle.
- **Timestep:** fixed **1 ms (1000 Hz)**, single integration per tick, **no sub-stepping**.
- **Angular aerodynamic damping:** exponential decay with a **constant** time constant
  τ = 0.6 s (NOT speed-proportional — known simplification).
- **Engine:** fully custom (no Rapier or third-party physics engine).
- **Inertia tensor:** diagonal only (no products of inertia). Motors treated as point
  masses at arm positions; central frame/battery/FC as a flat disc (radius = arm/2).
  CG assumed at body origin (no offset).

## 2. Aerodynamics (what we model)

- **Drag:** orientation-dependent, **per-body-axis quadratic** drag:
  `F_i = -0.5·ρ·Cd·A_i·|v_i|·v_i`, computed in body frame then rotated to world.
  ρ = 1.225 kg/m³ (constant — no altitude/pressure variation). Per-axis drag areas are
  explicit per drone, or derived (edge-on fraction 0.35 of the disc area).
- **Air-relative velocity:** wind-aware — `v_air = v_drone − wind.sample(pos)`; wind affects
  drag only (not thrust).
- **Thrust:** quadratic in motor RPM, `T = k_thrust·ω²`, with **axial-inflow unloading**:
  `inflow = clamp(1 − v_axial/v_pitch, 0, 1.15)` (thrust unloads in climb, loads in
  descent, capped +15%). `v_pitch` = prop-pitch speed from RPM.
- **Ground effect:** image-rotor formula `T_boost = min(1/(1−(R/4h)²), 1.25)`, faded out by
  ~1.5 prop diameters of altitude, applied equally to all motors.
- **Propwash / Vortex Ring State:** explicit. Onset when descending faster than 3 m/s with
  low horizontal speed; intensity ramps to full by 8 m/s descent. Effects: PT1-filtered
  (15 Hz) zero-mean roll/pitch torque burble + per-motor ±10% thrust flutter, scaled by
  disc loading relative to a 5" reference (126 N/m²).

## 3. Motor / ESC / battery

- **Motor:** physically-grounded brushless electrical model. Back-EMF `V_bemf = ω/kv_rad`;
  phase current `I = (duty·V_pack − V_bemf)/R`; rotor ODE `J·dω/dt = Kt·I − Kt·I₀ − k_q·ω²`.
  Rotor inertia J (default 2e-6 kg·m²) gives a natural ~150 ms spin-up to 90%.
- **Reaction torque (yaw):** real — `τ_react = Kt·(I − I₀)`, i.e. EM drive torque minus
  friction (NOT a fake thrust-difference yaw). Spin-up transients add torque kicks.
- **ESC:** per-motor pipeline — throttle curve (ESC-side expo) → deadband → PT1 slew
  (τ ≈ 3–20 ms) → active braking → clamp to [min,max]. Treats duty as continuous 0–1.
- **Battery:** 13-point LiPo OCV lookup + implicit internal-resistance solve per step
  (sag ≈ 0.9 V/cell at max C). Voltage feeds back into motor current → thrust.
- **Prop damage:** strikes > 2 m/s chip props; thrust scales (1−d)³, drag-torque (1−d)⁴,
  with RPM/current/yaw following proportionally.

## 4. Flight controller (Betaflight-compatible, hand-ported)

- **Loop rate:** 1 kHz (shared with physics). **PID on rate** with **exact Betaflight scale
  constants** so real tunes transfer 1:1; blackbox/CLI values map directly.
- **D on measurement** (not error); **I-term relax** (15 Hz / 40 deg/s); anti-windup ±0.3.
- **Rate curves:** Actual + Betaflight-classic verbatim from BF `rc.c`; also Raceflight,
  KISS, QuickRates. Stored as raw BF integers.
- **Throttle-dependent terms:** TPA, anti-gravity (throttle HPF), D-min ("damped light"),
  feedforward (from stick commands only).
- **Modes:** Acro / Angle (60° limit, level P) / Horizon (fades at 0.75 stick). Airmode toggle.
- **RC link:** modeled packet rate (default 150 Hz, ELRS/CRSF-like) + PT3 RC smoothing.
- **Filtering present:** PT1/PT3 on gyro-derived D-term (fixed 100 Hz LPF), FF (50 Hz),
  RC smoothing.

## 5. Environment & collisions

- Gravity 9.81 m/s² (constant). Wind: steady vector + 3-axis Ornstein-Uhlenbeck turbulence
  + 1-cosine gusts (MIL-F-8785C-style). Couples into drag via relative airspeed only.
- Collisions: heightfield terrain (bilinear) + procedural world colliders (box/capsule/torus
  gates). Sequential-impulse contact, 4 iterations/step, restitution 0.25, Coulomb friction
  (μ 0.7 powered / 1.6 tumbling), ploughing drag. Crash detection + disarm logic.

---

## 6. KNOWN GAPS (what we deliberately do NOT model yet)

**Aerodynamics**
- No blade-element method (BEM) — thrust is `k·ω²`, not per-blade-section integration.
- No angle-of-attack-based body/frame lift, no translational lift / forward-flight lift.
- No blade stall, no blade flapping, no advancing/retreating-blade asymmetry.
- No gyroscopic precession from spinning rotors.
- Constant air density (no altitude/temperature/pressure effects).
- Angular aero damping is constant-τ, not speed/orientation-dependent.

**Rotor↔rotor and rotor↔body interaction**
- No mutual prop interaction, no prop-on-prop or prop-on-frame wake.
- No fuselage/arm interference drag beyond the lumped per-axis areas.

**Flight-controller / sensor realism**
- No gyro **notch filters** (fixed or dynamic) and no **RPM filter** — sim has perfect RPM
  knowledge, bidirectional DShot not modeled.
- Gyro noise is white Gaussian only — no structured motor-harmonic noise or frame resonance.
- Single fixed D-term LPF (no dual/dynamic LPF like BF).
- No attitude estimator / complementary filter — FC levels off the *true* orientation.

**Inertia / structure**
- Diagonal inertia only (no products of inertia, no CG offset, no flex).

**Electrical**
- ESC duty is continuous (no DShot bitrate/PWM quantization). Constant idle current
  (not speed-dependent). No motor thermal model or current limiting.

---

## 7. Prior internal finding (for the researcher's calibration)

An internal comparison against VelociDrone (a commercial sim pilots consider realistic)
concluded we are **at parity or ahead** on: battery sag model, per-axis drag, explicit
propwash, and wind. Their durable advantage is that they transpile **real Betaflight
firmware** (C# port) whereas we hand-emulate it (done to 1:1 tune transfer), plus they have
**empirical pilot validation via real blackbox logs** — which we lack. We are NOT looking
for confirmation that we're "good"; we want the honest remaining distance to reality and
the cheapest high-impact ways to close it.
