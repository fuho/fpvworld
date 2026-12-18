"""Run from the workbook directory after building the release CLI."""
from pathlib import Path
import json
import struct
import subprocess
import sys
import tempfile

cli = Path(sys.argv[1]) if len(sys.argv) > 1 else Path("target/release/planet-cli")
with tempfile.TemporaryDirectory(dir="artifacts") as directory:
    for recipe in sorted(Path("examples").glob("*.json")):
        dest = Path(directory) / recipe.stem
        subprocess.run([cli, recipe, dest], check=True)
        meta = json.loads((dest / "manifest.json").read_text())
        n = meta["frame"]["grid_w"] * meta["frame"]["grid_h"]
        def mean(channel, fmt, unit=1):
            plane = meta["channels"][channel]
            data = (dest / plane["file"]).read_bytes()
            return sum(struct.unpack_from(f"<{n}{fmt}", data, plane["offset"])) / n / unit

        biomass = mean("biomass", "H", 65535)
        humus = mean("humus_depth_m", "e")
        print(recipe.stem, n, biomass, humus, mean("total_height_m", "f"), meta["blake3"])
        if recipe.stem == "bare-river":
            assert biomass == humus == 0
        if recipe.stem == "river":
            assert biomass > 0 and humus > 0
