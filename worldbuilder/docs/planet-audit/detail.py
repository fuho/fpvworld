import subprocess
import sys
from concurrent.futures import ThreadPoolExecutor
from pathlib import Path

from run import ROOT, SEEDS


def run(seed):
    out = ROOT / "base" / seed
    subprocess.run(
        [Path("target/release/examples/audit_detail").resolve(), *sys.argv[1:]],
        cwd=out,
        check=True,
    )


if __name__ == "__main__":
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
        list(pool.map(run, SEEDS))
