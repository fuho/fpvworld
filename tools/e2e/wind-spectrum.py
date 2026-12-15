"""Compare Web Audio wind renders against the six-second CC0 field wind excerpts.

Run node tools/e2e/wind-render.mjs first. Requires numpy and ffmpeg.
"""
import subprocess
import sys
from pathlib import Path

import numpy as np


def measure(path):
    args = ["ffmpeg", "-v", "error"]
    if path.suffix == ".f32":
        args += ["-ar", "48000", "-ac", "1", "-f", "f32le"]
    args += ["-i", str(path), "-ar", "48000", "-ac", "1", "-f", "f32le", "pipe:1"]
    pcm = np.frombuffer(subprocess.check_output(args), dtype="<f4")
    frames = np.lib.stride_tricks.sliding_window_view(pcm, 4096)[::1024]
    rms2 = np.mean(frames**2, axis=1)
    if not np.isfinite(rms2).all() or rms2.max() < 1e-10:
        raise ValueError(f"{path} contains invalid or silent audio")
    active = frames[rms2 > rms2.max() * 10 ** (-15 / 10)]
    power = np.abs(np.fft.rfft(active * np.hanning(4096), axis=1)) ** 2
    hz = np.fft.rfftfreq(4096, 1 / 48000)
    full = power[:, (hz >= 20) & (hz < 14000)].sum(axis=1)
    aud = power[:, (hz >= 80) & (hz < 14000)].sum(axis=1)
    sub = np.median(100 * power[:, (hz >= 20) & (hz < 80)].sum(axis=1) / np.maximum(full, 1e-18))
    edges = [80, 500, 2000, 6000, 14000]
    bands = [np.median(100 * power[:, (hz >= a) & (hz < b)].sum(axis=1) / np.maximum(aud, 1e-18)) for a, b in zip(edges, edges[1:])]
    spec_med = np.median(power, axis=0)
    m = (hz >= 100) & (hz <= 4000)
    slope = np.polyfit(np.log2(hz[m]), 10 * np.log10(np.maximum(spec_med[m], 1e-18)), 1)[0]
    env = np.sqrt(np.maximum(rms2, 1e-12))
    dr_db = 20 * np.log10(np.percentile(env, 95) / max(np.percentile(env, 10), 1e-9))
    print(f"{path.name:18} {sub:6.1f}% | {bands[0]:6.1f} {bands[1]:6.1f} {bands[2]:6.1f} {bands[3]:6.1f} | {slope:6.1f} dB/o | {dr_db:4.1f} dB")


if __name__ == "__main__":
    directory = Path(sys.argv[1] if len(sys.argv) > 1 else "tools/e2e/artifacts/audio")
    print("File                20-80  | 80-500 500-2k   2-6k  6-14k |   slope     | dyn")
    for test, clip in [("wind_gust", 665641), ("wind_buffet", 653425), ("wind_rush", 390740)]:
        measure(directory / f"{test}.f32")
        measure(Path("frontend/public/audio") / f"{clip}.mp3")
