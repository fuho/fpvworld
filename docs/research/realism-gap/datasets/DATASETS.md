# Calibration Datasets — Provenance & Usage (Epic 4)

> External empirical data for validating/calibrating the realism epics. Obtained 2026-06-15.
> The bulk UIUC archive is **gitignored** (87 MB) — reproduce it with the command below; the
> quad-relevant **subset** and the MQTB motor tables are tracked.

## 1. UIUC Propeller Database

- **Source:** https://m-selig.ae.illinois.edu/props/propDB.html (UIUC Applied Aerodynamics Group).
- **Full archive (gitignored):** `uiuc-propeller/UIUC-propDB.zip`
  - Reproduce: `curl -o UIUC-propDB.zip https://m-selig.ae.illinois.edu/props/download/UIUC-propDB.zip`
  - MD5 (verified on download): `a41e484f1fd0fb6ff80b76e27410808b` (87 MB, 3673 files).
- **Tracked subset:** `uiuc-propeller/quad-props-3in-5in/` — every 3"–5" prop (the smallest UIUC
  carries). 12 props at 5" (da4002 5x1.58/2.65/3.75/4.92, da4022/da4052 5x3.75, GWS 5x3/5x4.3,
  micro 5x3.5, MIT 5x4) + 5 props at 3–4" (GWS 3x2/3x3/4x2.5/4x4, micro 4x2.7).
- **File format** (per prop):
  - `*_geom.txt` — blade geometry: `r/R  c/R  beta` (radial station, chord ratio, twist angle).
  - `*_static_*.txt` — static (J=0) sweep: `RPM  CT  CP`.
  - `*_<rpm>.txt` — advance-ratio sweep at a fixed RPM: `J  CT  CP  eta`
    (J = advance ratio = V/(nD); CT, CP = thrust/power coefficients; eta = efficiency).
- **How Epic 4/7 uses it:** fit the surrogate `C_T(J)` / `C_P(J)` polynomial surfaces (the
  `(μ, λ)` map) against the advance-ratio sweeps — this gives the *shape* of thrust vs forward
  speed (translational lift, Epic 3) and the static thrust coefficient anchor.
- **⚠ Reynolds caveat (important):** UIUC rigs spin these props at ~1.5k–7k RPM (Re ~ 5×10⁴). A
  5" racing quad spins 20k–30k RPM (Re ~ 2×10⁵). Use UIUC for the **functional form** (how CT/CP
  vary with advance ratio J) and as a sanity anchor — **not** as Re-matched absolute coefficients.
  Final absolute scaling must be tied to thrust-stand data (MQTB) or our own `k_thrust`.
- **⚠ Coverage gap:** nothing below 3". True sub-3" whoop props (31–40 mm) have **no public
  wind-tunnel data** anywhere; for the whoop/cinewhoop presets, lean on MQTB-style thrust-stand
  points + the existing `k·ω²` anchor, and flag the fit as extrapolated.
- **License:** no explicit license on the site; data is published for research use, copyright
  "UIUC Applied Aerodynamics Group". Treat as research reference — cite, don't redistribute as
  our own.

## 2. MiniQuadTestBench (MQTB) — motor thrust-stand tables

- **Source:** https://www.miniquadtestbench.com/ (per-motor pages; data in
  `assets/components/motordata/motorinfo.php?uid=<id>`).
- **Tracked:** `mqtb/motor-uid-235.html` (Xilo 2207 2550kv), `mqtb/motor-uid-259.html`
  (Emax Eco 2306 2400kv), `mqtb/motor-uid-287.html` (Five33 Headsup 2207 1950kv).
  These cover the 2207/2306-class stators our 5" reference uses.
- **Format:** raw HTML; numeric data lives in table cells
  `<td class="thrust">…</td>`, `<td class="amps">…</td>`, `<td class="volts">…</td>`,
  `<td class="rpms">…</td>`, at throttle points 100/75/50/25/IDLE, per prop tested.
- **How Epic 4 uses it:** steady-state cross-check of the electrical motor model — at a given
  pack voltage and throttle, simulated thrust/current/RPM should land near these points. Anchors
  `Kv`, `Kt`, `R`, and absolute `k_thrust`.
- **⚠ Gap — no transients:** MQTB publishes only steady-state operating points, not spin-up time
  series, so motor inertia `J` (the ~150 ms spin-to-90% constant) is **not** calibratable from
  this — keep the modeled `J ≈ 2e-6 kg·m²` assumption until a transient bench log is sourced.
- **More motors:** add by curling other `uid`s (see `motor-explorer.html`). Kept to 3 here to be
  polite to the host; expand if a specific motor needs matching.
- **License:** no explicit terms on the data; research reference only.

## 3. Known remaining data needs (not obtained — out of reach AFK)
- **Transient motor spin-up logs** (thrust/RPM vs time) for `J` calibration.
- **Real Betaflight blackbox logs** of a strapped-down throttle sweep (for the Epic 1 gyro-noise
  spectrogram targets) and of punch-out maneuvers (Epic 5 bounce-back) — these come from a real
  quad, not a public dataset. This is the tier-3 validation the harness automates against.
- **Sub-3" whoop prop aero** — no public source exists.
