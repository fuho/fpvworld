"""Check the evidence bundle independently of the specific parameter results."""

import json

import numpy as np
from atlas import rows
from measure import CASES, FRAMES, LL, ROOT, SEEDS, read
from PIL import Image

worlds = {(c, s) for c in CASES for s in SEEDS}
planets = rows("planets")
assert len(planets) == len(worlds)
assert {(r["case"], r["seed"]) for r in planets} == worlds
assert len(rows("history")) == len(worlds) * len(FRAMES)
sites = rows("sites")
for r in planets:
    case, seed = r["case"], r["seed"]
    out = ROOT / case / seed
    recipe = json.loads((out / "recipe.json").read_text())
    assert recipe["master_seed"] == seed
    assert recipe["overrides"] == {"planet.age_gyr": 1, **CASES[case]}
    assert (
        recipe.get("solvers", {}).get("stage1_climate") == "climate.three_layer_long.v1"
    ) == (case == "long_atmosphere")
    history = [v for v in rows("history") if (v["case"], v["seed"]) == (case, seed)]
    assert [int(v["frame"]) for v in history] == FRAMES
    assert np.all(np.diff([float(v["age"]) for v in history]) > 0)
    assert float(history[-1]["age"]) == float(r["age_myr"])
    for k in [*FRAMES, "final"]:
        with Image.open(out / f"{k}.webp") as img:
            img.load()
            assert img.size == (640, 320)
    assert int(r["bad_rank"]) == int(r["uphill"]) == int(r["wet_midpoints"]) == 0, (
        case,
        seed,
    )
    assert float(r["max_budget_err"]) < 1e-10
    selected = [v for v in sites if (v["case"], v["seed"]) == (case, seed)]
    fields = read(out)
    assert len({v["kind"] for v in selected}) == len(selected) >= 9
    for v in selected:
        i = int(v["index"])
        assert np.allclose(LL[i], [float(v["lat"]), float(v["lon"])], atol=1e-5, rtol=0)
        assert np.isclose(fields[0, i], float(v["bed_m"]))
    if case == "base":
        a = json.loads((out / "reach.json").read_text())
        assert a["nodes"][0] == int(
            next(v for v in selected if v["kind"] == "Straight reach")["index"]
        )
        for name in ["base", "d8", "smooth"]:
            path = f"2-{name}.bin"
            assert (out / path).read_bytes() == (out / "follow" / path).read_bytes()
assert len(rows("reaches")) == len(SEEDS)
assert "/*DATA*/" not in (ROOT / "index.html").read_text()
print(
    f"Verified {len(worlds)} runs, {len(sites)} sites and {len(worlds) * (1 + len(FRAMES))} maps"
)
