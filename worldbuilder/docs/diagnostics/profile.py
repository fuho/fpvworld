"""Plot measured centre-line heights from the 10 km summit windows."""
from pathlib import Path
import sys
import numpy as np

root = Path(sys.argv[1])
replay = Path(sys.argv[2]) if len(sys.argv) > 2 else None
comparison = "with revised glacial transport" if replay else "without regional glacial excavation and deposition"
print(f"""<svg xmlns="http://www.w3.org/2000/svg" width="960" height="456" viewBox="0 0 960 456" role="img" aria-labelledby="heading">
<title id="heading">Two 10 km profiles at the same Atlas summit with original transport and {comparison}</title>
<rect width="960" height="456" rx="14" fill="#121b25"/>
<g fill="#e1ecf6" font-family="system-ui, sans-serif">
<text x="34" y="36" font-size="21" font-weight="600">Where the small hills come from</text>
<text x="34" y="62" font-size="14" fill="#aabed2">Atlas · 24.1301° N, 44.9491° E · Mesoscale · west to east at row 384 · elevations in metres</text>""")
for start, color, label, mode in [
        (110, '#f6bc83', 'Previous solver' if replay else 'Normal solver', 'base'),
        (285, '#66dec2', 'Distributed glacial transport' if replay else 'Regional glacial quarrying disabled', 'no_quarry')]:
    raw = root / f'summit-4-{mode}.raw'
    if mode == 'no_quarry' and replay:
        raw = replay / 'summit-4-base.raw'
    z = np.fromfile(raw, '<f4').reshape(768,768,6)[384,:,0]
    highs = ((z[1:-1] > z[:-2]) & (z[1:-1] > z[2:])).sum()
    print(f'<text x="83" y="{start-13}" font-size="15" fill="{color}">{label}</text>')
    print(f'<text x="914" y="{start-13}" font-size="13" text-anchor="end">{highs} local highs along the line</text>')
    for h in [5850,6000,6150]:
        y = start + (6150-h)*0.4
        print(f'<path d="M83 {y}h831" stroke="#324356"/><text x="70" y="{y+4}" text-anchor="end" font-size="12">{h}</text>')
    assert z.min() > 5850 and z.max() < 6150
    points = ' '.join(f'{83+831*(i+.5)/len(z):.1f},{start+(6150-h)*.4:.1f}' for i,h in enumerate(z))
    print(f'<polyline points="{points}" stroke="{color}" stroke-width="1.7" fill="none" stroke-linejoin="round"/>')
for km in range(0,11,2):
    print(f'<text x="{83+83.1*km}" y="434" font-size="12" text-anchor="middle">{km} km</text>')
print('</g></svg>')
