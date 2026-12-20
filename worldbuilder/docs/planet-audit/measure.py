"""Measure native k=8 fields and dated k=7 snapshots. No map pixels in the statistics."""

import csv
import json
from pathlib import Path

import numpy as np
from run import CASES, ROOT, SEEDS

DOC = Path(__file__).resolve().parent
FRAMES = [0, 22, 49, 77, 99]
MESH = np.fromfile(ROOT / "base/atlas/mesh.bin", dtype="3<f4,6<i4")
LL = MESH["f0"][:, :2]
ADJ = MESH["f1"]
AREA = MESH["f0"][:, 2].astype(float)
LAT, LON = np.deg2rad(LL.astype(float)).T
POS = np.column_stack(
    [np.cos(LAT) * np.cos(LON), np.cos(LAT) * np.sin(LON), np.sin(LAT)]
)
TOPO = [
    "land_pct",
    "largest_pct",
    "continents",
    "islands",
    "median",
    "low_pct",
    "high_pct",
    "shelf_pct",
    "abyss_pct",
    "peak_count",
    "major_peaks",
    "mean_depth",
    "coast_km",
    "cliff_pct",
]


def read(out):
    return np.fromfile(out / "final.bin", "<f4").reshape(-1, 8).T


def epoch(out, k):
    return np.fromfile(out / f"epoch-{k}.bin", "<i2,u1,u1,u1,u1")["f0"].astype("f")


def write(name, rows):
    with open(DOC / name, "w", newline="") as f:
        writer = csv.DictWriter(f, fieldnames=rows[0], lineterminator="\n")
        writer.writeheader()
        for row in rows:
            writer.writerow(
                {
                    k: f"{v:.8g}" if isinstance(v, (float, np.floating)) else v
                    for k, v in row.items()
                }
            )


def stretch(land, q, r, radius, summary=None):
    # A sampled run is a chain of exposed edges with <5 degrees turn at every join.
    cells = np.where(land & land[r] & (q >= 250) & (r != np.arange(len(r))))[0]
    if not len(cells):
        return None, 0, 0
    d = POS[r[cells]] - POS[cells]
    length = np.linalg.norm(d, axis=1)
    unit = np.zeros_like(POS)
    unit[cells] = d / length[:, None]
    straight = np.zeros(len(r), bool)
    straight[cells] = (unit[cells] * unit[r[cells]]).sum(axis=1) > np.cos(np.deg2rad(5))
    km = np.zeros(len(r))
    km[cells] = length * radius
    path = km.copy()
    active = cells[straight[cells]]
    for _ in range(len(active) + 1):
        new = km[active] + path[r[active]]
        if np.array_equal(new, path[active]):
            break
        path[active] = new
    else:
        raise ValueError("Receiver cycle")
    if summary is not None:
        summary["over300_pct"] = 100 * (path[cells] >= 300).mean()
        mid = cells[abs(LL[cells, 0]) < 60]
        summary["mid_over300_pct"] = 100 * (path[mid] >= 300).mean()
        summary["mid_straight_pct"] = 100 * straight[mid].mean()
    i = int(path.argmax())
    return i, path[i], 100 * straight[cells].mean()


def measure(case, seed, root=ROOT):
    out = root / case / seed
    s = json.loads((out / "stats.json").read_text())
    assert s["recipe"]["master_seed"] == seed and s["cells"] == 655362
    z, h, q, temp, rain, ice, rock, r = read(out)
    assert np.isfinite([z, h, q, temp, rain, ice, rock, r]).all()
    r = r.astype(int)
    dry = (z > 0) & (h == 0)
    above = z > 0

    def pct(cond):
        return 100 * AREA[cond & above].sum() / AREA[above].sum()

    name = {"case": case, "seed": seed}
    t, w, c, b = s["tectonics"], s["water"], s["climate"], s["checks"]
    row = {
        **name,
        "age_myr": t["age"],
        **{k: s[k] for k in TOPO},
        "thick_connected_pct": t["largest_thick_pct"],
        "active_plates": t["plates"],
        "plate_speed_mm_yr": t["speed"],
        "splits": t["splits"],
        "mergers": t["mergers"],
        "ocean_init_pct": 100 * s["formation"][1],
        "inventory_km3": w["total_km3"],
        "lake_land_pct": 100 * w["lake_area"] / s["land"],
        "lake_max_km2": s["lakes"][0]["area"] if s["lakes"] else 0,
        "lake_depth_m": w["deepest_lake"] or 0,
        "lake_count": w["lake_count"],
        "closed": w["closed"],
        "drawdown_m": w["drawdown"],
        "ice_water_pct": w["ice_pct"],
        "channel_km": w["channel_km"],
        **c,
        "warm_ice_pct": pct((temp > 10) & (ice > 1)),
        "links": b["links"],
        "flat_links": b["flat"],
        "uphill": b["uphill"],
        "bad_rank": b["bad_rank"],
        "wet_midpoints": b["wet_midpoints"],
        "max_mass_err": s["max_history_errors"][0],
        "max_budget_err": max(s["max_history_errors"][1], b["water"][0]),
        "max_ocean_err": max(s["max_history_errors"][2], b["water"][1]),
        "lake_err": b["lake"],
    }
    hist = []
    prev = None
    for k, data in zip(FRAMES, s["history"], strict=True):
        zz = epoch(out, k)
        record = {
            **name,
            "frame": k,
            **{
                v: data[v]
                for v in [
                    "age",
                    *TOPO,
                    "cover",
                    "ice_pct",
                    "surface_change",
                    "plates",
                    "splits",
                    "mergers",
                    "level",
                    "forcing_c",
                ]
            },
        }
        if prev is None:
            record.update(max_change_m=None, lat=None, lon=None)
        else:
            # Geography is held fixed. This is not a Lagrangian uplift measurement.
            delta = zz - prev
            i = np.abs(delta).argmax()
            record.update(max_change_m=delta[i], lat=LL[i, 0], lon=LL[i, 1])
        prev = zz
        hist.append(record)
    idx, dist, pstraight = stretch(dry, q, r, s["radius"])
    row.update(straight_km=dist, straight_pct=pstraight)
    sites = []

    def site(label, i, score, unit):
        if i is None:
            return
        i = int(i)
        sites.append(
            {
                **name,
                "kind": label,
                "index": i,
                "lat": LL[i, 0],
                "lon": LL[i, 1],
                "value": score,
                "unit": unit,
                "bed_m": z[i],
                "depth_m": h[i],
                "flow_m3s": q[i],
                "temp_c": temp[i],
                "rain_mm": rain[i],
                "ice_m": ice[i],
                "crust_km": rock[i],
            }
        )

    for label, metric, mask, unit in [
        ("Summit", z, dry, "m"),
        ("Rain", rain, dry, "mm/yr"),
        ("River", q, dry & (r != np.arange(len(r))), "m³/s"),
        ("Ice", ice, above, "m"),
        ("Deep lake", h, above & (h > 0), "m"),
        ("Ocean depth", -z, z < 0, "m"),
    ]:
        ii = np.flatnonzero(mask)
        if len(ii):
            i = ii[metric[ii].argmax()]
            site(label, i, metric[i], unit)
    site("Straight reach", idx, dist, "km")
    flat = dry & dry[r] & (z == z[r]) & (r != np.arange(len(r))) & (q >= 250)
    row["exact_flat_links"] = flat.sum()
    if flat.any():
        i = np.where(flat, q, -1).argmax()
        site("Flat flow", i, q[i], "m³/s")
    if s["lakes"]:
        lake = s["lakes"][0]
        lat, lon = lake["at"]["lat"], lake["at"]["lon"]
        i = ((LL[:, 0] - lat) ** 2 + (LL[:, 1] - lon) ** 2).argmin()
        assert abs(h[i] - lake["depth"]) < 0.01
        site("Largest lake", i, lake["area"], "km²")
    # Evaluate the land endpoint of each coast edge on the sphere.
    land = np.flatnonzero(above)
    neighbors = ADJ[land]
    bottom = np.where(neighbors >= 0, z[neighbors], np.inf).min(axis=1)
    diff = np.where(bottom <= 0, z[land] - bottom, -np.inf)
    pos = diff.argmax()
    row["coast_step_m"] = diff[pos]
    site("Coast step", land[pos], diff[pos], "m")
    row["rain_cap_pct"] = pct(rain >= 9000)
    row["max_rain_mm"] = rain[dry].max()
    row["max_flow_m3s"] = q[dry].max()
    row["highest_m"] = z.max()
    row["deepest_m"] = -z.min()
    # Changes at fixed mesh vertices distinguish rearrangement from global means.
    zz, hh, qq, tt, rr, ii, _, _ = read(root / "base" / seed)
    row["relief_mae_m"] = np.average(abs(zz - z), weights=AREA)
    row["wet_flip_pct"] = 100 * np.average((hh > 0) != (h > 0), weights=AREA)
    row["temp_mae_c"] = np.average(abs(tt - temp), weights=AREA)
    row["rain_mae_mm"] = np.average(abs(rr - rain), weights=AREA)
    row["q_changed_pct"] = 100 * np.average(abs(qq - q) > 1, weights=AREA)
    row["ice_mae_m"] = np.average(abs(ii - ice), weights=AREA)
    return row, hist, sites


def detail(seed, follow=False):
    out = ROOT / "base" / seed
    if follow:
        out = out / "follow"
    site = json.loads((out / "site.json").read_text())
    if follow:
        centers = json.loads((out / "centers.json").read_text())
    for file in sorted(out.glob("[2345]-*.bin")):
        stage, case = file.stem.split("-")
        d = site["spacing"][int(stage) - 2]

        def load(path):
            return np.fromfile(path, "<f4").reshape(128, 128, 16)

        a, b = load(file), load(out / f"{stage}-base.bin")
        assert np.isfinite(a).all()
        z = a[:, :, 15]
        dy, dx = np.gradient(z, d)
        lat, lon = centers[int(stage) - 2] if follow else (site["lat"], site["lon"])
        yield {
            "seed": seed,
            "stage": stage,
            "case": case,
            "lat": lat,
            "lon": lon,
            "source_cell": site["cell"],
            "globe_flow": site["q"],
            "width_m": 128 * d,
            "min_z": z.min(),
            "max_z": z.max(),
            "grade_p95": np.percentile(np.hypot(dx, dy) * 100, 95),
            "wet_pct": 100 * (a[:, :, 3] >= 0.1).mean(),
            "max_water": a[:, :, 3].max(),
            "max_q": a[:, :, 4].max(),
            "mean_bio": a[:, :, 9].mean(),
            "changed_pct": 100 * np.any(a != b, axis=2).mean(),
            "height_mae_m": abs(z - b[:, :, 15]).mean(),
            "water_mae_m": abs(a[:, :, 3] - b[:, :, 3]).mean(),
            "q_mae": abs(a[:, :, 4] - b[:, :, 4]).mean(),
            "bio_mae": abs(a[:, :, 9] - b[:, :, 9]).mean(),
            "rock_changed_pct": 100 * (a[:, :, 10] != b[:, :, 10]).mean(),
        }


def main():
    rows = []
    history = []
    sites = []
    for case in CASES:
        for seed in SEEDS:
            row, h, s = measure(case, seed)
            rows.append(row)
            history.extend(h)
            sites.extend(s)
    details = [row for seed in SEEDS for row in detail(seed)]
    tracked = [
        row for seed in SEEDS for row in detail(seed, True) if row["stage"] != "2"
    ]
    assert len(details) == 60 and len(tracked) == 40
    write("follow.csv", tracked)
    write("planets.csv", rows)
    write("history.csv", history)
    write("sites.csv", sites)
    write("terrain.csv", details)
    effects = []
    for case in CASES:
        if case in ["base", "mature"]:
            continue
        for key in list(rows[0])[3:]:
            if key.startswith("max_") and key.endswith("_err"):
                continue
            changes = np.array([r[key] for r in rows if r["case"] == case]) - np.array(
                [r[key] for r in rows if r["case"] == "base"]
            )
            if np.all(changes == 0):
                continue
            effects.append(
                {
                    "case": case,
                    "metric": key,
                    "minimum": changes.min(),
                    "median": np.median(changes),
                    "maximum": changes.max(),
                    "higher": (changes > 0).sum(),
                    "lower": (changes < 0).sum(),
                }
            )
    write("effects.csv", effects)


if __name__ == "__main__":
    main()
