"""Measure sensitivity to narrow necks on the original k=7 survey mesh."""
import csv
from pathlib import Path
import sys
import numpy as np

root, source = map(Path, sys.argv[1:3])
mesh = np.fromfile(root / 'mesh.bin', dtype='3f,<f,6i')
area = mesh['f1'].astype('d')
area /= area.sum()
n = len(mesh)
i, k = np.where((mesh['f2'] < n) & (mesh['f2'] > np.arange(n)[:, None]))
j = mesh['f2'][i, k]
x, y, z = mesh['f0'].astype('d').T
earth = np.fromfile(source, '<f').reshape(1081,2161)
u = (180 + np.degrees(np.arctan2(y, x))) * 6
v = (90 - np.degrees(np.arctan2(z, np.hypot(x, y)))) * 6
col = np.minimum(u.astype(int),2159)
row = np.minimum(v.astype(int),1079)
u -= col
v -= row

def sizes(land):
    mask = land[i] & land[j]
    a, b = i[mask], j[mask]
    labels = np.arange(n)
    while True:
        lo = np.minimum(labels[a], labels[b])
        hi = np.maximum(labels[a], labels[b])
        if np.array_equal(lo, hi):
            break
        np.minimum.at(labels, hi, lo)
        labels = labels[labels]
    mass = np.bincount(labels[land], weights=area[land])
    return (mass >= .01).sum(), 100*mass.max(initial=0)/max(mass.sum(), 1e-12)

def measure(seed, age, z, thickness=None):
    land = z > 0
    coast = land[i] != land[j]
    jump = np.abs(z[i]-z[j])
    result = [seed,age,100*area[land].sum(),*sizes(land),*sizes(z > 200)]
    for _ in range(2):
        rim = land[i] != land[j]
        land[i[rim]] = False
        land[j[rim]] = False
        result.extend(sizes(land))
    result.extend([np.median(jump[coast]), np.mean(jump[coast]>1500)*100])
    if thickness is not None:
        change = np.abs(thickness[i]-thickness[j])
        result.extend([np.median(change[coast]),100*np.mean(change[coast & (jump>1500)]>=10) if (coast & (jump>1500)).any() else ''])
    else:
        result.extend(['',''])
    writer.writerow(result[:2]+[round(float(x),4) if x!='' else '' for x in result[2:]])

writer = csv.writer(sys.stdout,lineterminator='\n')
writer.writerow('seed age_myr land_pct continents largest_pct up200_count up200_pct rim1_count rim1_pct rim2_count rim2_pct coast_step_m coast_above1500_pct crust_step_km steep_step_ge10km_pct'.split())
def sample(r):
    return earth[r,col]*(1-u)+earth[r,col+1]*u
measure('Earth','',sample(row)*(1-v)+sample(row+1)*v)
for seed in Path('docs/plates/seeds.txt').read_text().split():
    for age in [100,300,550,800,1000]:
        data = np.fromfile(root/seed/f'{age}.bin',dtype='<i2,u1,u1,u1,u1')
        measure(seed, age, data['f0'].astype('d'), data['f1'].astype('d'))
