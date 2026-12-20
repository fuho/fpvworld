"""Render measured fields as an offline, paired world atlas."""

import csv
import json

import numpy as np
from measure import CASES, DOC, FRAMES, ROOT, SEEDS, epoch, read
from PIL import Image, ImageDraw, ImageFont


def rows(name):
    with open(DOC / (name + ".csv")) as f:
        return list(csv.DictReader(f))


def relief(z, lake):
    levels = [-7000, -4000, -1000, 0, 0.01, 500, 1400, 2700, 4500, 7600]
    palette = np.array(
        [
            [10, 28, 58],
            [27, 64, 100],
            [58, 120, 143],
            [121, 186, 183],
            [79, 128, 86],
            [141, 166, 99],
            [212, 181, 114],
            [165, 104, 75],
            [210, 180, 158],
            [255, 253, 248],
        ]
    )
    color = np.stack([np.interp(z, levels, c) for c in palette.T], axis=2)
    dy, dx = np.gradient(z)
    color *= (1 + 0.24 * np.tanh((dy + dx) / 800))[:, :, None]
    color[lake] = [41, 220, 246]
    return Image.fromarray(color.clip(0, 255).astype("uint8"))


def reach_sheet(root=ROOT, prefix=""):
    # Keep the actual water raster visible. Mark endpoints only.
    sheet = Image.new("RGB", (1496, 880), "#101e29")
    pen = ImageDraw.Draw(sheet)

    def label(x, y, msg, size=20, color="#ecf4f4", bold=False):
        for name in [
            "Arial Bold.ttf" if bold else "Arial.ttf",
            "DejaVuSans-Bold.ttf" if bold else "DejaVuSans.ttf",
        ]:
            try:
                font = ImageFont.truetype(name, size)
                break
            except OSError:
                font = ImageFont.load_default()
        pen.text((x, y), msg, font=font, fill=color)

    label(
        32, 22, "Longest nearly straight river on each baseline planet", 31, bold=True
    )
    label(
        32,
        68,
        "Continental terrain at 1 Gyr    /    Cyan marks water at least 10 cm deep. White rings mark the ends of the fitted path.",
        20,
        "#b3c9cf",
    )
    for n, r in enumerate(rows(prefix + "reaches")):
        x, y = 32 + (n % 3) * 484, 120 + (n // 3) * 376
        out = root / "base" / r["seed"]
        a = json.loads((out / "reach.json").read_text())
        width = a["recipe"]["extract"]["width_m"]
        z, h, _ = (
            np.fromfile(out / "reach.bin", "<f4")
            .reshape(512, 512, 3)
            .transpose(2, 0, 1)
        )
        dy, dx = np.gradient(z)
        rgb = (
            np.array([161, 149, 116]) * (1 + 0.36 * np.tanh((dx + dy) / 60))[:, :, None]
        )
        rgb[z <= 0] = [31, 70, 94]
        rgb[(z > 0) & (h >= 0.1)] = [12, 238, 255]
        tile = Image.fromarray(rgb.astype("uint8")).resize(
            (316, 316), Image.Resampling.LANCZOS
        )
        sheet.paste(tile, (x, y + 34))
        label(x, y, r["seed"], 20, bold=True)
        for u, v in np.array(a["fit"])[[0, -1]]:
            xx, yy = x + 316 * (0.5 + u / width), y + 34 + 316 * (0.5 - v / width)
            for radius, color in [(8, "#192938"), (7, "white")]:
                pen.ellipse(
                    (xx - radius, yy - radius, xx + radius, yy + radius),
                    outline=color,
                    width=2,
                )
        for k, (key, title, unit) in enumerate(
            [
                ("fitted_km", "Fitted path", "km"),
                ("drop_m", "Total drop", "m"),
                ("sinuosity", "Path / chord", ""),
            ]
        ):
            label(x + 332, y + 57 + k * 89, title, 16, "#b3c9cf")
            value = float(r[key])
            label(
                x + 332,
                y + 81 + k * 89,
                f"{value:.4f}" if not unit else f"{value:,.0f} {unit}",
                21,
                bold=True,
            )
        label(x + 332, y + 324, f"{width / 1000:.0f} km wide", 16, "#b3c9cf")
    label(1000, 567, "Selection on the globe", 23, bold=True)
    for k, line in enumerate(
        [
            "Follow exposed channels carrying ≥250 m³/s.",
            "Stop when a turn reaches 5° or a lake or sea",
            "interrupts the run. Select the longest run,",
            "then render the surrounding region.",
            "",
            "The maps show simulated water directly.",
            "No centreline has been drawn over it.",
        ]
    ):
        label(1000, 615 + 29 * k, line, 19, "#c7ddd9")
    sheet.save(DOC / (prefix + "reaches.png"))


def generate():
    data = {}
    for name in ["planets", "sites", "history"]:
        for row in rows(name):
            key = row.pop("case") + "/" + row.pop("seed")
            data.setdefault(key, {}).setdefault(name, []).append(row)
    coarse, fine = np.fromfile(ROOT / "lookup.bin", "<u4").reshape(2, 320, 640)
    for case in CASES:
        for seed in SEEDS:
            out = ROOT / case / seed
            for k in FRAMES:
                relief(epoch(out, k)[coarse], False).save(out / f"{k}.webp", quality=90)
            z, h, *_ = read(out)
            relief(z[fine], (z[fine] > 0) & (h[fine] > 0)).save(
                out / "final.webp", quality=94
            )
    payload = json.dumps({"seeds": SEEDS, "data": data}, separators=(",", ":"))
    (ROOT / "index.html").write_text(
        (DOC / "atlas.html").read_text().replace("/*DATA*/", payload)
    )


if __name__ == "__main__":
    reach_sheet()
    generate()
