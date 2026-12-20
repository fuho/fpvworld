"""Common slope-only routing control and independent checks of the fitted paths."""

import json
from pathlib import Path

import numpy as np
from measure import ADJ, LL, POS, ROOT, SEEDS, TOPO, read, stretch, write


def earth():
    # Match planet_stats --earth to the precision of the saved vertex coordinates.
    z = np.fromfile(Path("artifacts/science/earth.raw"), "<f4").reshape(1081, 2161)
    lat, lon = LL.T
    x, y = (lon + 180) * 6, (90 - lat) * 6
    i, j = np.minimum(y.astype(int), 1079), np.minimum(x.astype(int), 2159)
    u, v = x - j, y - i

    def line(k):
        return z[k, j] * (1 - u) + z[k, j + 1] * u

    return line(i) * (1 - v) + line(i + 1) * v


def slope(z, radius, adj=ADJ):
    # No accumulation, lake filling, tie routing or discharge cutoff on either globe.
    i = np.flatnonzero(z > 0)
    j = adj[i]
    distance = np.linalg.norm(POS[i, None] - POS[j], axis=2)
    grade = np.where(j >= 0, (z[i, None] - z[j]) / distance, -np.inf)
    r = np.arange(len(z))
    r[i] = np.where(grade.max(1) > 0, j[np.arange(len(i)), grade.argmax(1)], i)
    summary = {}
    start, km, pct = stretch(z > 0, np.full(len(z), 250.0), r, radius, summary)
    return dict(
        longest_km=km, straight_pct=pct, lat=LL[start, 0], lon=LL[start, 1], **summary
    )


def channel(seed, root=ROOT):
    out = root / "base" / seed
    a = json.loads((out / "reach.json").read_text())
    ids = a["nodes"]
    z, h, q, *_, r = read(out)
    assert np.array_equal(r[ids[:-1]], ids[1:]) and np.all(h[ids] == 0)
    xy = np.array(a["fit"])
    ds = np.r_[0, np.linalg.norm(np.diff(xy, axis=0), axis=1).cumsum()]
    chord = np.linalg.norm(xy[-1] - xy[0])
    # Equal distance samples. Test a 3x3 neighbourhood because a channel can
    # be narrower than a pixel and the water field is sampled at pixel centres.
    width = a["recipe"]["extract"]["width_m"]
    x, y = [np.interp(np.linspace(0, ds[-1], 1001), ds, k) for k in xy.T]
    i, j = ((0.5 - y / width) * 512).astype(int), ((0.5 + x / width) * 512).astype(int)
    wet = np.fromfile(out / "reach.bin", "<f4").reshape(512, 512, 3)[:, :, 1] >= 0.1
    assert min(i.min(), j.min()) > 0 and max(i.max(), j.max()) < 511
    near = np.logical_or.reduce(
        [wet[i + di, j + dj] for di in [-1, 0, 1] for dj in [-1, 0, 1]]
    )
    return {
        "seed": seed,
        "start": ids[0],
        "links": len(ids) - 1,
        "drop_m": z[ids[0]] - z[ids[-1]],
        "min_drop_m": min(-np.diff(z[ids])),
        "min_q": min(q[ids[:-1]]),
        "fitted_km": ds[-1] / 1000,
        "chord_km": chord / 1000,
        "sinuosity": ds[-1] / chord,
        "pixel_m": width / 512,
        "wet_on_pct": 100 * wet[i, j].mean(),
        "wet_near_pct": 100 * near.mean(),
        "wet_window_pct": 100 * wet.mean(),
        "warm_present_km2": a["warm_present_km2"],
    }


def refinement(z, radius):
    # The first 163842 vertices survive subdivision. Each new one lies on
    # one old edge and is adjacent to both endpoints. Recover that edge set.
    n = 163842
    is_parent = (ADJ[n:] >= 0) & (ADJ[n:] < n)
    assert np.all(is_parent.sum(1) == 2)
    a, b = ADJ[n:][is_parent].reshape(-1, 2).T
    i, j = np.r_[a, b], np.r_[b, a]
    order = np.argsort(i)
    count = np.bincount(i)
    adj = np.full((n, 6), -1)
    adj[np.arange(6) < count[:, None]] = j[order]
    coarse = slope(z[:n], radius, adj)
    linear = slope(np.r_[z[:n], (z[a] + z[b]) / 2], radius)
    return {
        "coarse_pct": coarse["straight_pct"],
        "linear_pct": linear["straight_pct"],
        "coarse_over300_pct": coarse["over300_pct"],
        "linear_over300_pct": linear["over300_pct"],
        "coarse_km": coarse["longest_km"],
        "linear_km": linear["longest_km"],
    }


if __name__ == "__main__":
    rows = []
    for case in ["base", "mature", "earth"]:
        for seed in SEEDS if case != "earth" else ["GMT"]:
            if case == "earth":
                stats = json.loads((ROOT / "earth.json").read_text())
                z, radius = earth(), 6371
            else:
                out = ROOT / case / seed
                stats = json.loads((out / "stats.json").read_text())
                z, radius = read(out)[0], stats["radius"]
            rows.append(
                dict(
                    case=case,
                    seed=seed,
                    **slope(z, radius),
                    **refinement(z, radius),
                    **{k: stats[k] for k in TOPO},
                )
            )
    write("controls.csv", rows)
    write("reaches.csv", [channel(seed) for seed in SEEDS])
