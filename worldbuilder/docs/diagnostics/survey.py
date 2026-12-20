"""Condense native planet_stats JSON outputs. Run in worldbuilder."""
import csv
import json
from pathlib import Path
import sys


def load(path):
    return json.loads(path.read_text())


def record(s):
    keys = ('land_pct continents islands single_cell_islands island_pct largest_pct '
            'coast_km coastal_pct cliff_pct low_pct high_pct median mean_height '
            'peak_count major_peaks mean_depth shelf_pct abyss_pct mean_grade rugged_pct')
    out = {k: s[k] for k in keys.split()}
    out.update(peak_m=s['summits'][0]['height'], low_m=s['depths'][0]['height'])
    if 'water' in s:
        w = s['water']
        t = s['tectonics']
        out.update(lake_pct=100*w['lake_area']/s['land'], lake_km3=w['lake_volume'],
                   plates=t['plates'], dominant_plate_pct=t['dominant_pct'], splits=t['splits'],
                   mergers=t['mergers'], speed_mm_yr=t['speed'], thick_pct=t['thick_pct'],
                   deep_reserve_pct=t['deep_pct'])
        if 'largest_thick_pct' in t:
            out.update(largest_thick_pct=t['largest_thick_pct'], basin_age_myr=t['basin_age_myr'],
                       lake_count=w['lake_count'], largest_lake_km2=s['lakes'][0]['area'])
    return {k: round(v, 5) for k,v in out.items()}


root = Path(sys.argv[1])
seeds = ['atlas', *Path('docs/plates/seeds.txt').read_text().splitlines()]
rows = []
for case in ('final', 'nostretch'):
    for idx, seed in enumerate(seeds):
        s = load(root / case / f'{idx}.json')
        assert s['seed'] == seed
        rows.append(dict(case=case, seed=seed, age_myr=s['tectonics']['age'], **record(s)))
rows.append(dict(case='reference', seed='Earth', **record(load(root / 'global/earth.json'))))
writer = csv.DictWriter(sys.stdout, fieldnames=rows[0].keys(), lineterminator='\n')
writer.writeheader()
writer.writerows(rows)
