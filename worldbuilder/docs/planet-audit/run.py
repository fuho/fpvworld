"""Rebuild native sweeps from the worldbuilder directory."""

import argparse
import json
import subprocess
import time
from concurrent.futures import ThreadPoolExecutor
from pathlib import Path

ROOT = Path("artifacts/planet-audit").resolve()
seeds = Path("docs/plates/seeds.txt").read_text().splitlines()
SEEDS = ["atlas"] + [seeds[n - 1] for n in (1, 3, 20, 27)]
CASES = {
    "base": {},
    "mature": {"planet.age_gyr": 4.54},
    "dry": {"origins.volatiles": 0.8},
    "wet": {"origins.volatiles": 1.2},
    "slow": {"tectonics.vigor": 0.5},
    "fast": {"tectonics.vigor": 1.5},
    "cold": {"atmo.greenhouse_warming_c": 23},
    "warm": {"atmo.greenhouse_warming_c": 43},
    "cool_mantle": {"planet.mantle_heat_mult": 0.65},
    "hot_mantle": {"planet.mantle_heat_mult": 1.35},
    "untilted": {"orbit.axial_tilt_deg": 0},
    "glacial_off": {"climate.glacial_intensity": 0},
    "long_atmosphere": {},
}


def solve(pair):
    case, seed = pair
    out = ROOT / case / seed
    out.mkdir(exist_ok=True, parents=True)
    recipe = {
        "schema_version": 3,
        "master_seed": seed,
        "overrides": {"planet.age_gyr": 1, **CASES[case]},
    }
    if case == "long_atmosphere":
        recipe["solvers"] = {"stage1_climate": "climate.three_layer_long.v1"}
    (out / "recipe.json").write_text(json.dumps(recipe))
    if case == "base" and seed == "atlas":
        (out / "mesh").touch()
    start = time.monotonic()
    subprocess.run(
        [Path("target/release/examples/planet_audit").resolve()], cwd=out, check=True
    )
    print(case, seed, round(time.monotonic() - start, 1), flush=True)


if __name__ == "__main__":
    parser = argparse.ArgumentParser()
    parser.add_argument("--out", type=Path, default=ROOT)
    parser.add_argument("--jobs", type=int, default=5)
    parser.add_argument("cases", nargs="*")
    args = parser.parse_args()
    ROOT = args.out.resolve()
    subprocess.run(
        [
            "cargo",
            "build",
            "--release",
            "--locked",
            "--offline",
            "-p",
            "planet-export",
            "--example",
            "planet_audit",
        ],
        check=True,
    )
    with ThreadPoolExecutor(args.jobs) as pool:
        list(pool.map(solve, [(c, s) for c in args.cases or CASES for s in SEEDS]))
