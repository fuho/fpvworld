"""Compare identical saved recipes under the old and revised solvers."""

import json
from pathlib import Path

import numpy as np
from atlas import reach_sheet, relief
from controls import channel, earth, slope
from measure import ADJ, AREA, DOC, FRAMES, ROOT, SEEDS, epoch, measure, read, write
from PIL import Image

OUT = Path("artifacts/planet-revision")
CASES = {
    "base": "Young · 1 Gyr",
    "mature": "Default · 4.54 Gyr",
    "dry": "Volatiles ×0.8",
    "warm": "Greenhouse 43 °C",
    "long_atmosphere": "Longer atmosphere",
}


def largest(mask, image=None):
    """Parallel label propagation over the globe, including polar and seam edges."""
    a, k = np.where(mask[:, None] & (ADJ > np.arange(len(mask))[:, None]) & mask[ADJ])
    b = ADJ[a, k]
    labels = np.arange(len(mask))
    while True:
        lo, hi = np.minimum(labels[a], labels[b]), np.maximum(labels[a], labels[b])
        if np.array_equal(lo, hi):
            break
        np.minimum.at(labels, hi, lo)
        labels = labels[labels]
    mass = np.bincount(labels[mask], weights=AREA[mask])
    if image is not None and len(mass):
        image[mask & (labels == mass.argmax())] = 3
    return 100 * mass.max(initial=0) / max(mass.sum(), 1e-12)


def interior(mask):
    land = mask.copy()
    for _ in range(4):
        land[land] = ((ADJ[land] < 0) | land[ADJ[land]]).all(1)
    return land


def widths(mask):
    """Test whether one thin neck joins large pieces, or many tiny features disappear."""
    selected = np.zeros(len(mask), np.uint8)
    share = largest(mask, selected)
    main = selected == 3
    inside = interior(mask)
    restored = inside.copy()
    for _ in range(4):
        restored[mask] |= ((ADJ[mask] >= 0) & restored[ADJ[mask]]).any(1)
    return {
        "largest_pct": share,
        "main_split_pct": 100 - largest(inside & main),
        "narrow_pct": 100 * AREA[mask & ~restored].sum() / AREA[mask].sum(),
    }


def core(mask, render=None):
    # All cells touching water disappear synchronously. Removing four rings
    # here matches the approximate length of two rings on the plate mesh.
    land = interior(mask)
    if render is None:
        return largest(land)
    # Highlight the coastal band separately from surviving components.
    fine, path = render
    classes = mask.astype(np.uint8) + land
    share = largest(land, classes)
    palette = np.array(
        [[23, 52, 77], [246, 166, 93], [138, 158, 188], [77, 212, 184]], np.uint8
    )
    Image.fromarray(palette[classes[fine]]).save(path, lossless=True)
    return share


def main():
    data = {}
    rows = []
    snapshots = []
    coarse, fine = np.fromfile(ROOT / "lookup.bin", "<u4").reshape(2, 320, 640)
    reference = earth() > 0
    bridges = [
        dict(
            version="Earth",
            case="reference",
            seed="",
            **widths(reference),
            land_core_pct=core(reference, (fine, OUT / "earth.webp")),
        )
    ]
    for case in CASES:
        for seed in SEEDS:
            key = case + "/" + seed
            assert json.loads((ROOT / key / "recipe.json").read_text()) == json.loads(
                (OUT / key / "recipe.json").read_text()
            )
            for root in [ROOT, OUT]:
                out = root / key
                stats = json.loads((out / "stats.json").read_text())
                p, history, sites = measure(case, seed, root)
                z, h, *_ = read(out)
                new = root == OUT
                assert not (p["uphill"] or p["bad_rank"] or p["wet_midpoints"])
                if new:
                    assert "climate_convergence" not in json.loads(
                        (ROOT / key / "stats.json").read_text()
                    ), "Historical baseline overwritten"
                    assert p["max_budget_err"] < 1e-10
                    for steps, residual in stats["climate_convergence"]:
                        assert steps >= 16 and residual < (
                            0.005 if case == "long_atmosphere" else 0.1
                        )
                    for k in FRAMES:
                        relief(epoch(out, k)[coarse], False).save(
                            out / f"{k}.webp", quality=90
                        )
                    relief(z[fine], (z[fine] > 0) & (h[fine] > 0)).save(
                        out / "final.webp", quality=94
                    )
                data[key if new else "../planet-audit/" + key] = {
                    "planets": [p],
                    "history": history,
                    "sites": sites,
                }
                dry = (z > 0) & (h == 0)
                row = {"version": "after" if new else "before", **p}
                row["dry_largest_pct"] = largest(dry)
                name = "after.webp" if new else "before.webp"
                row["land_core_pct"] = core(z > 0, (fine, OUT / key / name))
                p.update({k: row[k] for k in ("land_core_pct", "dry_largest_pct")})
                snapshots.extend(
                    {"version": row["version"], **record} for record in history
                )
                values = widths(z > 0)
                assert abs(values["largest_pct"] - row["largest_pct"]) < 0.001
                bridges.append(
                    dict(
                        version=row["version"],
                        case=case,
                        seed=seed,
                        **values,
                        land_core_pct=row["land_core_pct"],
                    )
                )
                p.update(values)
                row["dry_core_pct"] = core(dry)
                row["above_200_pct"] = largest(z > 200)
                row["mid_starts_300_pct"] = slope(z, stats["radius"])["mid_over300_pct"]
                row["rain_ge9000_pct"] = row.pop("rain_cap_pct")
                for era, (steps, error) in zip(
                    ["glacial", "present"],
                    stats.get("climate_convergence", [(None, None)] * 2),
                    strict=True,
                ):
                    row[era + "_sweeps"] = steps
                    row[era + "_residual"] = error
                rows.append(row)
    write("bridges.csv", bridges)
    write("revision.csv", rows)
    write("revision-history.csv", snapshots)
    write("revised-reaches.csv", [channel(s, OUT) for s in SEEDS])
    reach_sheet(OUT, "revised-")
    payload = json.dumps(
        {"seeds": SEEDS, "data": data, "revision": CASES, "reference": bridges[0]},
        default=lambda x: x.item(),
        allow_nan=False,
        separators=(",", ":"),
    )
    (OUT / "index.html").write_text(
        (DOC / "atlas.html").read_text().replace("/*DATA*/", payload)
    )
    print("Paired comparisons", len(rows) // 2)


if __name__ == "__main__":
    main()
