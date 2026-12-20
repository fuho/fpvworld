"""Join the two survey directories without duplicating any raster files."""
import csv
import json
import os
from pathlib import Path
import sys
from urllib.parse import quote

previous, current = map(Path, sys.argv[1:])
docs = Path(__file__).parent
template = (docs.parent / 'plates/atlas.html').read_text()
seeds = (docs.parent / 'plates/seeds.txt').read_text().split()


def read(path):
    with path.open() as f:
        return {(r['seed'], r['age_myr']): r for r in csv.DictReader(f)}


old = read(docs.parent / 'diagnostics/bridges.csv')
new = read(docs / 'bridges.csv')
survey = read(current / 'revised.csv')
rows = []
paired = []
for seed in seeds:
    for age in ['100', '300', '550', '800', '1000']:
        key = seed, age
        rows.append(survey[key])
        row = dict(new[key])
        for name in ['largest_pct', 'continents', 'rim2_pct']:
            row['old_' + name] = old[key][name]
        paired.append(row)
        for layer in ['surface', 'elevation', 'plates', 'age', 'crust']:
            for root in [previous, current]:
                folder = root / seed
                if age != '1000':
                    folder /= age
                elif root == current:
                    assert (folder / f'{layer}-thumb.jpg').stat().st_size
                assert (folder / f'{layer}.png').stat().st_size


def embed(value):
    return json.dumps(value, separators=(',', ':')).replace('<', r'\u003c')


base = quote(os.path.relpath(previous, current)) + '/'
html = template.replace('/* SURVEY */ []', embed(rows)).replace('/* ORIGINAL */ false', 'true')
html = html.replace('/* PAIRED */ []', embed(paired))
versions = dict(old='7.2', current='7.3', base=base)
html = html.replace('/* VERSIONS */ null', embed(versions))
assert '/* VERSIONS */' not in html
(current / 'index.html').write_text(html)
