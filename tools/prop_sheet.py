#!/usr/bin/env python3
"""Parameter-study contact sheet for the parametric prop generator.

Reproduces the analytic blade geometry from
assets/blender/parts/_prop.py and draws, per variant, three panels:
  TOP  - planform (looking down the spin axis)
  SIDE - chord ribbon projected along Y (shows pitch twist / helix)
  CUTS - 5 blade cross-sections root->tip (chord width + pitch tilt + thickness)

Each group sweeps ONE variable so its effect is isolated. Output: SVG to stdout.
    python3 tools/prop_sheet.py > /tmp/prop_sheet.svg
"""
import math
import numpy as np

# ---- Geometry (ported from _prop.py) --------------------------------------
ROOT_R = 0.07
TIP_R = 0.5
HUB_R = 0.06
CHORD_CURVE = [(0.0, 0.50), (0.18, 0.90), (0.42, 1.0),
               (0.68, 0.96), (0.86, 0.78), (1.0, None)]

BASE = dict(CHORD_MAX=0.11, TIP_CHORD_FRAC=0.18, THICK_ROOT=0.014,
            THICK_TIP=0.004, PITCH_ROOT=26.0, PITCH_TIP=10.0,
            SWEEP_DEG=38.0, SWEEP_EXP=1.3, BLADES=3)


def _interp(pts, t):
    for i in range(len(pts) - 1):
        t0, v0 = pts[i]
        t1, v1 = pts[i + 1]
        if t <= t1:
            f = (t - t0) / (t1 - t0) if t1 > t0 else 0.0
            return v0 + (v1 - v0) * f
    return pts[-1][1]


def chord(t, p):
    curve = [(tt, p["TIP_CHORD_FRAC"] if v is None else v) for tt, v in CHORD_CURVE]
    return p["CHORD_MAX"] * _interp(curve, t)


def thick(t, p):
    return p["THICK_ROOT"] + (p["THICK_TIP"] - p["THICK_ROOT"]) * t


def pitch(t, p):
    return math.radians(p["PITCH_ROOT"] + (p["PITCH_TIP"] - p["PITCH_ROOT"]) * t)


def sweep(t, p):
    return math.radians(p["SWEEP_DEG"]) * (t ** p["SWEEP_EXP"])


def Rx(a):
    c, s = math.cos(a), math.sin(a)
    return np.array([[1, 0, 0], [0, c, -s], [0, s, c]])


def Rz(a):
    c, s = math.cos(a), math.sin(a)
    return np.array([[c, -s, 0], [s, c, 0], [0, 0, 1]])


def corner(t, sy, sz, p, blade_rot):
    r = ROOT_R + (TIP_R - ROOT_R) * t
    local = np.array([0.0, sy * chord(t, p) / 2, sz * thick(t, p) / 2])
    v = Rz(sweep(t, p)) @ (Rx(pitch(t, p)) @ local + np.array([r, 0, 0]))
    return Rz(blade_rot) @ v


def blade_planform(p, blade_rot, n=26):
    ts = np.linspace(0, 1, n)
    le = [corner(t, +1, 0, p, blade_rot)[:2] for t in ts]
    te = [corner(t, -1, 0, p, blade_rot)[:2] for t in ts]
    return le + te[::-1]


def blade_side(p, blade_rot, n=26):
    ts = np.linspace(0, 1, n)
    le = [corner(t, +1, 0, p, blade_rot)[[0, 2]] for t in ts]
    te = [corner(t, -1, 0, p, blade_rot)[[0, 2]] for t in ts]
    return le + te[::-1]


def section(t, p):
    c, th, a = chord(t, p), thick(t, p), pitch(t, p)
    pts = [(-c / 2, -th / 2), (c / 2, -th / 2), (c / 2, th / 2), (-c / 2, th / 2)]
    out = []
    for u, v in pts:
        out.append((u * math.cos(a) - v * math.sin(a),
                    u * math.sin(a) + v * math.cos(a)))
    return out


# ---- Variants: each group isolates one variable ---------------------------
def var(group, label, **over):
    p = {**BASE, **over}
    return (group, label, p)


VARIANTS = [
    var("Blade count", "2 blades", BLADES=2, CHORD_MAX=0.14),
    var("Blade count", "3 blades", BLADES=3),
    var("Blade count", "4 blades", BLADES=4, CHORD_MAX=0.085),
    var("Sweep (SWEEP_DEG)", "0°  straight", SWEEP_DEG=0),
    var("Sweep (SWEEP_DEG)", "38°  default", SWEEP_DEG=38),
    var("Sweep (SWEEP_DEG)", "75°  heavy bend", SWEEP_DEG=75),
    var("Tip (TIP_CHORD_FRAC)", "0.12  pointed", TIP_CHORD_FRAC=0.12),
    var("Tip (TIP_CHORD_FRAC)", "0.18  default", TIP_CHORD_FRAC=0.18),
    var("Tip (TIP_CHORD_FRAC)", "0.50  bullnose", TIP_CHORD_FRAC=0.50),
    var("Pitch (PITCH_ROOT/TIP)", "12°/6°  low", PITCH_ROOT=12, PITCH_TIP=6),
    var("Pitch (PITCH_ROOT/TIP)", "26°/10°  default", PITCH_ROOT=26, PITCH_TIP=10),
    var("Pitch (PITCH_ROOT/TIP)", "42°/20°  high", PITCH_ROOT=42, PITCH_TIP=20),
    var("Chord (CHORD_MAX)", "0.07  narrow", CHORD_MAX=0.07),
    var("Chord (CHORD_MAX)", "0.11  default", CHORD_MAX=0.11),
    var("Chord (CHORD_MAX)", "0.16  wide", CHORD_MAX=0.16),
]

import sys
_sel = sys.argv[1] if len(sys.argv) > 1 else "all"
if _sel == "a":
    VARIANTS = [v for v in VARIANTS if v[0] in ("Blade count", "Sweep (SWEEP_DEG)",
                                                "Tip (TIP_CHORD_FRAC)")]
elif _sel == "b":
    VARIANTS = [v for v in VARIANTS if v[0] in ("Pitch (PITCH_ROOT/TIP)",
                                                "Chord (CHORD_MAX)")]

# ---- SVG layout -----------------------------------------------------------
ROW_H = 150
TOP_W, SIDE_W, CUT_W = 300, 300, 380
LEFT_W = 150
HEAD_H = 70
SHEET_W = LEFT_W + TOP_W + SIDE_W + CUT_W
SHEET_H = HEAD_H + ROW_H * len(VARIANTS) + 20

CUT_TS = [0.15, 0.32, 0.5, 0.68, 0.88]
THICK_EXAG = 4.0   # cross-section thickness exaggerated for legibility
SIDE_Z_EXAG = 2.0  # side-view vertical exaggeration


def grad(t):
    a = np.array([44, 127, 184]); b = np.array([215, 48, 31])
    c = (a + (b - a) * t).astype(int)
    return f"rgb({c[0]},{c[1]},{c[2]})"


def poly(points, sx, sy, cx, cy, fill, stroke="none", op=1.0, sw=1.0):
    pts = " ".join(f"{cx + x * sx:.1f},{cy - y * sy:.1f}" for x, y in points)
    return (f'<polygon points="{pts}" fill="{fill}" fill-opacity="{op}" '
            f'stroke="{stroke}" stroke-width="{sw}"/>')


def line(x1, y1, x2, y2, col="#bbb", sw=1.0, dash=""):
    d = f' stroke-dasharray="{dash}"' if dash else ""
    return f'<line x1="{x1:.1f}" y1="{y1:.1f}" x2="{x2:.1f}" y2="{y2:.1f}" stroke="{col}" stroke-width="{sw}"{d}/>'


def text(x, y, s, size=12, col="#222", anchor="start", weight="normal"):
    return (f'<text x="{x:.1f}" y="{y:.1f}" font-size="{size}" fill="{col}" '
            f'text-anchor="{anchor}" font-family="Helvetica,Arial" '
            f'font-weight="{weight}">{s}</text>')


out = [f'<svg xmlns="http://www.w3.org/2000/svg" width="{SHEET_W}" height="{SHEET_H}" '
       f'viewBox="0 0 {SHEET_W} {SHEET_H}">',
       f'<rect width="{SHEET_W}" height="{SHEET_H}" fill="white"/>']

# Column headers.
out.append(text(SHEET_W / 2, 24, "Parametric prop — parameter study", 18,
                "#111", "middle", "bold"))
cols = [(LEFT_W + TOP_W / 2, "TOP  (planform)"),
        (LEFT_W + TOP_W + SIDE_W / 2, "SIDE  (pitch twist, z×%g)" % SIDE_Z_EXAG),
        (LEFT_W + TOP_W + SIDE_W + CUT_W / 2,
         "5 SECTIONS root→tip  (thickness×%g)" % THICK_EXAG)]
for cx, name in cols:
    out.append(text(cx, 52, name, 13, "#444", "middle", "bold"))

prev_group = None
for i, (group, label, p) in enumerate(VARIANTS):
    y0 = HEAD_H + i * ROW_H
    ymid = y0 + ROW_H / 2
    if group != prev_group:
        out.append(line(0, y0, SHEET_W, y0, "#999", 1.5))
        out.append(text(10, y0 + 20, group, 13, "#0a6", "start", "bold"))
        prev_group = group
    else:
        out.append(line(LEFT_W, y0, SHEET_W, y0, "#eee", 1.0))
    out.append(text(10, ymid + 18, label, 12, "#333"))

    # TOP panel.
    cx = LEFT_W + TOP_W / 2
    s_top = (TOP_W * 0.46) / 0.55
    out.append(line(cx, y0 + 10, cx, y0 + ROW_H - 10, "#eee", 1))
    out.append(line(LEFT_W + 10, ymid, LEFT_W + TOP_W - 10, ymid, "#eee", 1))
    for k in range(p["BLADES"]):
        br = k * 2 * math.pi / p["BLADES"]
        out.append(poly(blade_planform(p, br), s_top, s_top, cx, ymid,
                        "#6aa6d8", "#2c6", 0.9, 1.0))
    out.append(f'<circle cx="{cx:.1f}" cy="{ymid:.1f}" r="{HUB_R * s_top:.1f}" '
               f'fill="#888" stroke="#333" stroke-width="1"/>')

    # SIDE panel.
    cx = LEFT_W + TOP_W + SIDE_W / 2
    out.append(line(LEFT_W + TOP_W + 10, ymid, LEFT_W + TOP_W + SIDE_W - 10, ymid, "#eee", 1))
    for k in range(p["BLADES"]):
        br = k * 2 * math.pi / p["BLADES"]
        pts = [(x, z) for x, z in blade_side(p, br)]
        out.append(poly(pts, s_top, s_top * SIDE_Z_EXAG, cx, ymid,
                        "#d8a06a", "#a60", 0.5, 0.8))

    # CUTS panel: 5 sections side by side.
    base_x = LEFT_W + TOP_W + SIDE_W + 25
    slot = (CUT_W - 40) / len(CUT_TS)
    sec_s = 260
    for j, t in enumerate(CUT_TS):
        scx = base_x + slot * (j + 0.5)
        out.append(line(scx - slot * 0.4, ymid, scx + slot * 0.4, ymid, "#ddd", 0.8))
        out.append(poly(section(t, p), sec_s, sec_s * THICK_EXAG, scx, ymid,
                        grad(j / (len(CUT_TS) - 1)), "#333", 0.95, 0.8))
        rr = (ROOT_R + (TIP_R - ROOT_R) * t) / TIP_R
        out.append(text(scx, y0 + ROW_H - 8, f"r/R {rr:.2f}", 9, "#777", "middle"))

out.append('</svg>')
print("\n".join(out))
