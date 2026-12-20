import argparse
import subprocess
from concurrent.futures import ThreadPoolExecutor
from pathlib import Path

from measure import ROOT, SEEDS, measure


def rerender(seed, root=ROOT):
    site = next(
        v for v in measure("base", seed, root)[2] if v["kind"] == "Straight reach"
    )
    dest = root / "base" / seed
    subprocess.run(
        [Path("target/release/examples/audit_detail").resolve(), str(site["index"])],
        cwd=dest,
        check=True,
    )
    print(seed, flush=True)


if __name__ == "__main__":
    parser = argparse.ArgumentParser()
    parser.add_argument("--out", type=Path, default=ROOT)
    args = parser.parse_args()
    subprocess.run(
        [
            "cargo",
            "build",
            "--release",
            "--offline",
            "--locked",
            "-p",
            "planet-export",
            "--example",
            "audit_detail",
        ],
        check=True,
    )
    with ThreadPoolExecutor(3) as pool:
        list(pool.map(lambda seed: rerender(seed, args.out.resolve()), SEEDS))
