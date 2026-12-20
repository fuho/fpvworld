"""Evaluate sample-scale and longer-wavelength sharpness on rough.rs output."""
import csv
from pathlib import Path
import sys
import numpy as np


def measure(path, display):
    site, stage, mode = path.stem.split('-')
    if display:
        n, dx = (768, 10000 / 768) if stage == '4' else (896, 1000 / 896)
    else:
        n = 192
        dx = 19.1413202658171 if stage == '4' else 1.1963325166135688
    v = np.fromfile(path, '<f').reshape(n, n, 6).astype('d')
    h, bed, sediment, organic, water, _ = v.transpose(2, 0, 1)
    dry = (water < 0.05) & (h > 0)

    def center(z, k=1):
        return z[k:-k, k:-k]

    def neighbors(z, k=1):
        return [z[k:-k, :-2*k], z[k:-k, 2*k:], z[:-2*k, k:-k], z[2*k:, k:-k]]

    def residual(z, k=1):
        return abs(center(z, k) - np.mean(neighbors(z, k), axis=0))

    def percentile(z, q=95, k=1):
        sample = z[center(dry, k)]
        return np.percentile(sample, q) if len(sample) else np.nan

    grade = np.max(np.abs(neighbors(h) - center(h)), axis=0) / dx
    local = center(h) > np.maximum.reduce([
        h[1+y:n-1+y, 1+x:n-1+x] for y in (-1, 0, 1) for x in (-1, 0, 1) if x or y
    ])
    highs = local[center(dry)]
    data = dict(site=site, stage=stage, mode=mode, spacing_m=dx,
                dry_pct=100*center(dry).mean(), range_m=np.ptp(h),
                maxima_per_10k=1e4*highs.mean() if len(highs) else np.nan,
                p95_edge_grade_pct=100*percentile(grade),
                p99_edge_grade_pct=100*percentile(grade, 99),
                p95_spike_m=percentile(residual(h)), p99_spike_m=percentile(residual(h), 99),
                p95_bed_m=percentile(residual(bed)), p95_sediment_m=percentile(residual(sediment)),
                p95_organic_m=percentile(residual(organic)))
    for k in (4, 16):
        data[f'p95_residual_{k}_cells_m'] = percentile(residual(h,k), k=k)
        data[f'p99_residual_{k}_cells_m'] = percentile(residual(h,k), 99, k)
    return data


writer = None
for path in sorted(Path(sys.argv[1]).glob('*.raw')):
    data = measure(path, 'display' in sys.argv[2:])
    if writer is None:
        writer = csv.DictWriter(sys.stdout, fieldnames=data.keys(), lineterminator='\n')
        writer.writeheader()
    writer.writerow({k: round(v, 5) if not isinstance(v, str) else v for k,v in data.items()})
