# Deep Research Prompt — paste into Gemini Pro

> Paste the prompt below into Gemini's Deep Research. **Attach or paste
> `00-context-brief.md` first** (it describes exactly what our simulator already models).
> The prompt is written to make Gemini find the *delta to reality* and rank fixes by
> realism-per-compute, not to re-explain drone physics from scratch.

---

## PROMPT

You are an expert in multirotor flight dynamics, propeller aerodynamics, brushless-motor
modeling, and real-time physics simulation. I have built a browser-based FPV quadcopter
flight simulator (Rust compiled to WebAssembly, fixed 1000 Hz physics tick, single-threaded,
running alongside WebGL rendering in a browser tab). The attached context brief documents
**exactly** what the simulator currently models and what it deliberately omits. Read it
carefully — treat everything listed under "What we already model" as DONE, and do not
propose re-doing it unless you are increasing the fidelity of that specific component.

**My goal:** understand how far our simulation is from physical reality, and identify the
improvements that buy the most realism for the least computational cost, so I can pick what
to build next.

Produce a structured, deeply-cited research report that does the following:

### 1. Quantify the gap to reality, subsystem by subsystem
For each subsystem — (a) rotor/propeller aerodynamics & thrust, (b) airframe/body
aerodynamics & drag, (c) brushless motor + ESC + battery electrical dynamics, (d) rigid-body
dynamics & integration, (e) flight-controller/sensor realism (gyro noise, filtering, RPM
filter, attitude estimation), (f) environment (wind, ground effect, air density) — assess:
- How close is our current model to measured real-world behavior of a 5" FPV quad?
- What is the *dominant* source of error in that subsystem (the thing a pilot would feel)?
- Cite peer-reviewed papers, university thesis work, established models (e.g. blade-element
  momentum theory, Bell-Hiller, momentum theory for VRS, motor electrical models), and any
  empirical FPV/drone datasets where possible.

### 2. Rank improvements by realism-gain ÷ compute-cost
Build a prioritized table of concrete improvements we could make. For **each** improvement give:
- **What it is** and the specific physical phenomenon it captures that we currently miss.
- **Expected realism impact** — would a real FPV pilot actually *feel* this, in what flight
  regime (hover, fast forward flight, hard cornering, dives/VRS, punch-outs, near-ground)?
  Rate High/Medium/Low and justify.
- **Computational cost** at 1000 Hz in single-threaded WASM: rough FLOPs/operations per tick,
  whether it adds per-motor/per-blade inner loops, memory/state cost, and whether it can be
  precomputed, table-driven, or amortized below 1 kHz. Rate Cheap/Moderate/Expensive.
- **Implementation approach** — the actual equations/algorithm, and a cheaper approximation
  if the full model is too costly for real-time (e.g. a lookup-table or polynomial surrogate
  for a blade-element integral).
- A final **priority score** (realism ÷ cost) and a one-line recommendation.

### 3. Specifically adjudicate these candidate improvements
Tell me, for each, whether it's worth it and how to do it cheaply in real-time:
- **Blade-element momentum theory (BEMT)** for thrust/torque vs our current `k·ω²` —
  including how to approximate it with a table or polynomial so it fits 1 kHz.
- **Translational lift / forward-flight inflow** and **angle-of-attack body lift** —
  how much do these matter for FPV feel, and what's the cheapest credible model?
- **Vortex Ring State / propwash** — is our empirical burble model defensible, or is there a
  cheap physics-based momentum-theory model that's clearly better?
- **Gyroscopic precession** from rotor angular momentum — magnitude for a 5" quad, is it
  perceptible, cost to add?
- **Structured gyro noise + dynamic notch + RPM filter** — to make tuning/filtering behave
  like a real Betaflight quad. How is real gyro noise spectrally structured (motor harmonics,
  frame resonance), and what's the minimal model that makes the FC's filters matter?
- **Speed/orientation-dependent angular aerodynamic damping** vs our constant-τ decay.
- **Off-diagonal inertia / CG offset** — does it matter for a roughly-symmetric quad?
- **Battery/voltage and ESC fidelity** (DShot quantization, speed-dependent idle current,
  thermal) — perceptible or negligible?

### 4. Validation methodology
How do credible drone simulators *prove* realism? Describe how to validate our sim against
reality cheaply: real **Betaflight blackbox logs**, thrust-stand / motor-bench datasets,
published prop/motor coefficient tables, step-response and frequency-response comparisons.
Point me to specific public datasets, thrust-stand data sources, prop databases (e.g. APC,
UIUC propeller database), and motor data I could use to calibrate and verify each subsystem.

### 5. Output format
- Lead with an **executive summary**: the 3–5 highest-leverage improvements (the
  realism-per-compute winners) in priority order, each one sentence.
- Then the per-subsystem gap analysis (section 1).
- Then the full prioritized improvement table (section 2 + 3 merged).
- Then validation methodology + dataset pointers (section 4).
- Cite sources inline throughout; prefer primary literature, established aero/motor models,
  and real measured data over blog posts. Flag clearly where the literature is thin and you
  are reasoning by analogy.

Be honest and specific. I do not want reassurance that the sim is "good enough" — I want the
real remaining distance to physical reality and the cheapest credible path to close it under
a hard real-time, single-threaded, in-browser compute budget.
