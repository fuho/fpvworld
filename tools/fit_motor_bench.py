#!/usr/bin/env python3
"""Fit sim motor parameters (max_thrust, resistance_ohm, idle_current_a)
from factory thrust-bench tables.

Data source: docs/research/drones.md (factory dyno tables, transcribed verbatim from the
manufacturers' test-report images). Stdlib only.

Model contract (rust/src/motor.rs):
  - Full duty at nominal pack voltage settles at omega_max =
    LOADED_SPEED_FRACTION (0.85) * kv_rad * V, where thrust = max_thrust.
  - Electrical: I_phase = (duty*V - omega/kv_rad) / R; the ESC is a buck
    converter so the battery sees I_bat = duty * I_phase.
  - Mechanical steady state: kt*I_phase = k_q*omega^2 + kt*I0, with k_q
    calibrated so the full-duty current is V*(1-0.85)/R.

Fit recipe (per the duty->omega^2->thrust mapping, duty ~ sqrt(T/T_max)):
  - max_thrust from the 100%-throttle row.
  - Per-row effective duty d_i = sqrt(T_i / T_100).
  - Modeled battery current per row, combining the electrical relation at the
    calibration point with the torque-balance idle offset:
        I_phase(d) = (0.15*V/R - I0) * d^2 + I0      (torque balance)
        I_bat(d)   = d * I_phase(d) = (0.15*V*d^2)/R + I0 * d*(1 - d^2)
    which is linear in (1/R, I0): basis x_i = 0.15*V_i*d_i^2 and
    w_i = d_i*(1 - d_i^2). At d=1 the idle term vanishes and
    I_bat = V*0.15/R, matching motor.rs full-throttle current.
  - Least squares for (1/R, I0) over all rows; if I0 comes out negative
    (bench curve shallower than the d^2 law), clamp I0 = 0 and refit 1/R
    alone -- the lowest-throttle residual is then reported as zero idle.
"""

G = 9.80665  # m/s^2

# Per drone: rows are (throttle %, thrust grams, battery amps, volts).
# Voltage is per-row where the factory sheet logs pack sag, else constant.
DRONES = [
    {
        "key": "air65",
        "name": "BetaFPV Air65 (Racing)",
        "motor": "0702SE II 27000KV + Gemfan 1219S-3 @ 4.0 V (1S)",
        "kv": 27000.0,
        "cells": 1,
        "rows": [
            (10, 0.70, 0.22, 4.0),
            (20, 2.76, 0.77, 4.0),
            (30, 5.94, 1.39, 4.0),
            (40, 9.65, 1.92, 4.0),
            (50, 13.69, 2.42, 4.0),
            (60, 18.35, 2.90, 4.0),
            (70, 22.40, 3.34, 4.0),
            (80, 26.90, 3.86, 4.0),
            (90, 30.92, 4.32, 4.0),
            (100, 35.40, 5.20, 4.0),
        ],
    },
    {
        "key": "cinelog35_v2",
        "name": "GEPRC CineLog35 V2",
        "motor": "SPEEDX2 2105.5 2650KV + Gemfan D76 (ducted) @ 24 V (6S)",
        "kv": 2650.0,
        "cells": 6,
        # GEPRC publishes only 50%/100% rows; no 2650KV+90mm row exists, the
        # ducted D76 prop is the closest 6S anchor (docs/research/drones.md).
        "rows": [
            (50, 350.0, 5.7, 24.0),
            (100, 926.0, 24.1, 24.0),
        ],
    },
    {
        "key": "ft5_mkii",
        "name": "T-Motor FT5 MKII V2 HD (6S)",
        "motor": "Velox V2306 V2 1950KV + T5143S @ 6S (per-row sag)",
        "kv": 1950.0,
        "cells": 6,
        "rows": [
            (50, 533.88, 7.85, 23.76),
            (55, 615.65, 9.60, 23.65),
            (60, 721.05, 11.95, 23.55),
            (65, 825.15, 14.38, 23.47),
            (70, 919.54, 17.01, 23.38),
            (75, 1021.85, 19.73, 23.26),
            (80, 1110.25, 22.42, 23.14),
            (85, 1208.75, 25.25, 23.02),
            (90, 1305.38, 28.51, 22.87),
            (95, 1369.33, 31.88, 22.68),
            (100, 1485.74, 34.85, 22.51),
        ],
    },
    {
        "key": "chimera7_pro",
        "name": "iFlight Chimera7 Pro V2",
        "motor": "XING2 2809 1250KV + Gemfan GF7040 @ 6S (per-row sag)",
        "kv": 1250.0,
        "cells": 6,
        # GF7040 is the closest published match to the stock HQ 7.5x3.7x3.
        "rows": [
            (50, 579.0, 5.00, 23.94),
            (60, 794.0, 7.77, 23.89),
            (70, 1094.0, 11.78, 23.84),
            (80, 1432.0, 17.10, 23.76),
            (90, 1722.0, 23.22, 23.67),
            (100, 2092.0, 30.36, 23.59),
        ],
    },
    {
        "key": "nazgul5_v3",
        "name": "iFlight Nazgul5 V3 (6S)",
        "motor": "XING-E Pro 2207 1800KV + 5.1x3.1x3 @ 24 V (6S)",
        "kv": 1800.0,
        "cells": 6,
        "rows": [
            (50, 593.0, 6.00, 24.0),
            (60, 767.0, 9.20, 24.0),
            (70, 1069.0, 13.33, 24.0),
            (80, 1262.0, 18.55, 24.0),
            (90, 1405.0, 23.88, 24.0),
            (100, 1603.0, 29.88, 24.0),
        ],
    },
]

LOADED_SPEED_FRACTION = 0.85


def fit_drone(drone):
    rows = drone["rows"]
    t100 = max(r[1] for r in rows)
    max_thrust_n = t100 * G / 1000.0

    # Effective duty per row from the duty -> omega^2 -> thrust mapping.
    pts = []
    for thr, grams, amps, volts in rows:
        d = (grams / t100) ** 0.5
        x = (1.0 - LOADED_SPEED_FRACTION) * volts * d * d  # coeff of 1/R
        w = d * (1.0 - d * d)  # coeff of I0
        pts.append((thr, grams, amps, volts, d, x, w))

    # 2-parameter linear least squares: I = a*x + b*w, a = 1/R, b = I0.
    sxx = sum(p[5] * p[5] for p in pts)
    sww = sum(p[6] * p[6] for p in pts)
    sxw = sum(p[5] * p[6] for p in pts)
    six = sum(p[2] * p[5] for p in pts)
    siw = sum(p[2] * p[6] for p in pts)
    det = sxx * sww - sxw * sxw
    if abs(det) > 1e-12:
        a = (six * sww - siw * sxw) / det
        b = (siw * sxx - six * sxw) / det
    else:
        a, b = six / sxx, 0.0
    clamped = False
    if b < 0.0:
        # Bench curve is shallower than the d^2 law; the residual at the
        # lowest-throttle row is negative, so idle clamps to zero.
        clamped = True
        a, b = six / sxx, 0.0
    resistance = 1.0 / a
    idle = b
    return max_thrust_n, resistance, idle, clamped, pts


def main():
    print("Motor bench fit -> DroneConfig motor params")
    print("model: I_bat(d) = 0.15*V*d^2/R + I0*d*(1-d^2),  d = sqrt(T/Tmax)")
    print("=" * 72)
    for drone in DRONES:
        max_thrust_n, r, idle, clamped, pts = fit_drone(drone)
        print()
        print(f"{drone['name']}  [{drone['key']}]")
        print(f"  bench: {drone['motor']}")
        print(
            f"  fitted: max_thrust = {max_thrust_n:.3f} N/motor, "
            f"resistance_ohm = {r:.4f}, idle_current_a = {idle:.3f}"
            + ("  (idle clamped to 0)" if clamped else "")
        )
        full_v = pts[-1][3]
        print(
            f"  full-throttle model current: {0.15 * full_v / r:.1f} A "
            f"@ {full_v:.2f} V (bench {pts[-1][2]:.1f} A)"
        )
        print("   thr%   duty   thrust(g)   bench(A)   model(A)    err")
        for thr, grams, amps, volts, d, x, w in pts:
            model = x / r + idle * w
            err = model - amps
            print(
                f"   {thr:3d}%  {d:5.3f}  {grams:9.1f}  {amps:9.2f}"
                f"  {model:9.2f}  {err:+6.2f}"
            )
    print()
    print("Sanity: R should be tens of milliohm to ~1 ohm; idle sub-amp to ~1 A.")


if __name__ == "__main__":
    main()
