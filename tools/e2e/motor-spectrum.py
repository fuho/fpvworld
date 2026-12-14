"""Compare Web Audio renders with the six-second CC0 lab excerpts.

Run node tools/e2e/motor-render.mjs first. Requires numpy and ffmpeg.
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
    power = np.abs(np.fft.rfft(active * np.hanning(4096), axis=1))**2
    hz = np.fft.rfftfreq(4096, 1 / 48000)
    audible = power[:, (hz >= 80) & (hz < 14000)]
    total = audible.sum(axis=1)
    tone = np.lib.stride_tricks.sliding_window_view(audible, 5, axis=1).sum(axis=2).max(axis=1)
    edges = [80, 500, 2000, 6000, 14000]
    bands = [power[:, (hz >= a) & (hz < b)].sum(axis=1) for a, b in zip(edges, edges[1:])]
    print(f"{path.name:16}", *(f"{np.median(100 * e / total):7.1f}" for e in bands + [tone]))


if __name__ == "__main__":
    directory = Path(sys.argv[1] if len(sys.argv) > 1 else "tools/e2e/artifacts/audio")
    print("File (share %)    80-500  500-2k    2-6k   6-14k    tone")
    for test, clip in [("five", 524331), ("micro", 677833), ("ramp", 383904)]:
        measure(directory / f"{test}.f32")
        measure(Path("frontend/public/audio") / f"{clip}.mp3")
