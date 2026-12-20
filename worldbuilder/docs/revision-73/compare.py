"""Run in worldbuilder after generating planet_stats JSON in final/ and mass/."""
import csv
import json
from pathlib import Path
import statistics
import sys

root = Path(sys.argv[1])
docs = Path(__file__).parent
before = [r for r in csv.DictReader((docs.parent / 'diagnostics/global.csv').open())
          if r['case'] == 'final']
fields = ('land_pct continents islands largest_pct cliff_pct low_pct median '
          'mean_depth shelf_pct abyss_pct peak_count').split()


def read(case, index):
    s = json.loads((root / case / f'{index}.json').read_text())
    w, t = s['water'], s['tectonics']
    assert s['seed'] == before[index]['seed']
    assert t['age'] == float(before[index]['age_myr'])
    row = {k: s[k] for k in fields}
    row.update(lake_pct=100*w['lake_area']/s['land'], lake_km3=w['lake_volume'],
               largest_lake_km2=s['lakes'][0]['area'], plates=t['plates'],
               deep_reserve_pct=t['deep_pct'], largest_thick_pct=t['largest_thick_pct'],
               basin_age_myr=t['basin_age_myr'], lake_water_pct=w['lake_pct'],
               total_km3=w['total_km3'], geometry_error_pct=w['geometry_error_pct'])
    return {k: round(v, 9 if k == 'geometry_error_pct' else 5) for k, v in row.items()}


def report(name, rows):
    with (docs / name).open('w', newline='') as f:
        writer = csv.DictWriter(f, fieldnames=rows[0].keys(), lineterminator='\n')
        writer.writeheader()
        writer.writerows(rows)


assert len(before) == 33 and before[0]['seed'] == 'atlas'
after = [read('final', i) for i in range(len(before))]
paired = []
for r, s in zip(before, after):
    pair = dict(seed=r['seed'], age_myr=r['age_myr'])
    for k, v in s.items():
        if k in r:
            pair['old_' + k] = r[k]
        pair[k] = v
    paired.append(pair)
report('paired.csv', paired)


def median(rows, key):
    return round(statistics.median(float(s[key]) for s in rows[1:]), 6)


for k in after[0]:
    if k in before[0]:
        print(k, median(before, k), median(after, k), after[0][k],
              sum(float(a[k]) < float(b[k]) for a, b in zip(after[1:], before[1:])))
    else:
        print(k, median(after, k), max(v[k] for v in after))
control = []
for i in [1, 2, 3, 14, 29]:
    repeat = read('mass', i)
    assert abs(repeat['total_km3'] - after[i]['total_km3']) < 0.001
    for factor, row in [(1.28, repeat), (1, after[i])]:
        control.append(dict(seed=before[i]['seed'], factor=factor, **row))
report('fixed-water.csv', control)
