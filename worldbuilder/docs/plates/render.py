"""Neutral equirectangular views of the Step 1 geological shader fields."""
import csv
import json
import math
import sys
from pathlib import Path
import numpy as np
from PIL import Image, ImageDraw
from concurrent.futures import ProcessPoolExecutor

if len(sys.argv) < 2:
    raise SystemExit("Usage: render.py MAP_FOLDER [SEED ...]")
root = Path(sys.argv[1])
if not root.is_dir():
    raise SystemExit('Pass the folder produced by the survey example')
seeds = Path(__file__).with_name('seeds.txt').read_text().split()
layers = ['surface', 'elevation', 'plates', 'crust', 'age']
mesh = np.fromfile(root / 'mesh.bin', dtype='3f,f,6i')
grid = np.memmap(root / 'lookup.bin', mode='r', dtype='3i,3f', shape=(1024, 2048))
F = np.float32


def sat(x):
    return np.clip(x, 0, 1)


def smooth(a, b, x):
    t = sat((x - a) / (b - a))
    return t * t * (3 - 2 * t)


def mix(a, b, x):
    return np.asarray(a, dtype=F) + (np.asarray(b, dtype=F) - np.asarray(a, dtype=F)) * x[..., None]


def arrows(im, frame, ids, radius):
    draw = ImageDraw.Draw(im, 'RGBA')

    def coord(v):
        x, y, z = v
        return (im.width * (0.5 + math.atan2(y, x) / (2 * math.pi)), im.height * (0.5 - math.atan2(z, math.hypot(x, y)) / math.pi))
    p = mesh['f0'][::397]
    omega = np.array(frame['plates'])[ids[::397], 1:]
    v = np.cross(omega, p) * 10 / radius
    side = np.cross(p, v) * 0.19
    for a, d, s in zip(p, v, side):
        if np.linalg.norm(d) < 0.006:
            continue
        q = a + d
        q /= np.linalg.norm(q)
        x, y = coord(q)
        for pt in (a, q - 0.32 * d + s, q - 0.32 * d - s):
            u, b = coord(pt)
            u += im.width * round((x - u) / im.width)
            for off in (0, -im.width, im.width):
                draw.line((x + off, y, u + off, b), (255, 255, 255, 205), width=1)


def render(seed):
    d = root / seed
    for age in [1000, 100, 300, 550, 800]:
        if not (d / f'{age}.json').exists():
            raise FileNotFoundError(f'Missing survey output for {seed} at {age} Myr')
        phys = json.loads((d / f'{age}.json').read_text())
        out = d if age == 1000 else d / str(age)
        out.mkdir(exist_ok=True)
        inputs = [d / f'{age}.{ext}' for ext in ('bin', 'env', 'json')]
        outputs = [out / (layer + '.png') for layer in layers]
        if age == 1000:
            outputs.extend(d / (layer + '-thumb.jpg') for layer in layers)
        modified = max(path.stat().st_mtime for path in inputs)
        if all(path.exists() and path.stat().st_mtime >= modified for path in outputs):
            continue
        data = np.fromfile(d / f'{age}.bin', dtype='i2,u1,u1,u1,u1')
        ids = data['f2']
        rgb = 0.51 + 0.33 * np.cos(6.28318 * (np.array([0.03, 0.34, 0.64], dtype=F) + ids[:, None] * F(0.618)))
        env = np.fromfile(d / f'{age}.env', dtype='u1').reshape(16, 32, 4)[::-1].astype(F) / 255
        k = 1 if age == 1000 else 2
        g = grid[::k, ::k]
        H, W = g.shape
        y = (np.arange(H, dtype=F) * k + 0.5) / 1024
        x = (np.arange(W, dtype=F) * k + 0.5) / 2048
        u = x * 32 - 0.5
        v = np.clip(y * 16 - 0.5, 0, 15)
        ix = np.floor(u).astype('i')
        iy = np.floor(v).astype('i')
        row = mix(env[:, ix], env[:, (ix + 1) % 32], (u - ix).astype(F))
        climate = mix(row[iy], row[np.minimum(iy + 1, 15)], (v - iy).astype(F)[:, None])

        def interp(a):
            f = a[g['f0']]
            w = g['f1']
            return np.einsum('ijk...,ijk->ij...', f, w, dtype=F, casting='unsafe')
        z = interp(data['f0'])
        h = interp(data['f1'])
        gy, gx = np.gradient(z)
        detail = sat((abs(gx) + abs(gy)) * 0.001 / k) - 0.35
        relief = 1 + np.clip((-0.93 * gx - 0.82 * gy) * 0.00095 / k, -0.31, 0.34)

        def save(key, color, shade=True):
            if shade:
                color *= relief[..., None]
            im = Image.fromarray(np.rint(sat(color) * 255).astype('u1'))
            if key == 'plates':
                arrows(im, phys, ids, phys['radius_km'])
            im.save(out / (key + '.png'), compress_level=2)
            if age == 1000:
                im.resize((560, 280), Image.Resampling.LANCZOS).save(d / (key + '-thumb.jpg'), quality=92, subsampling=0)
        sea = z < 0
        depth = np.maximum(-z, 0)
        large = smooth(-2500, 2200, z)
        temp = phys['temp'] + (0.3 - np.cos(y[:, None] * np.pi) ** 2) * phys['thermal_gradient'] - np.maximum(z, 0) * 0.0065 * phys['gravity_g']
        moisture = sat(climate[:, :, 0] * 2500 / 1730 + detail * 0.37)
        frost = smooth(0, 1, sat((-temp + detail * 9) * 0.052) + climate[:, :, 2] * 6.4)
        dry = mix([0.47, 0.4, 0.27], [0.88, 0.71, 0.46], smooth(-2, 28, temp))
        wet = mix([0.34, 0.45, 0.21], [0.055, 0.25, 0.16], smooth(0.2, 0.94, moisture))
        land = mix(mix(dry, wet, smooth(0.04, 0.49, moisture)), mix(dry, wet, climate[:, :, 1]), np.array(0.65, dtype=F))
        land = mix(land, [0.47, 0.425, 0.36], smooth(0.2, 1, z / 2900 + detail * 0.93))
        land = mix(land * (0.78 + detail * 0.46 + large * 0.41)[..., None], [0.89, 0.94, 0.95], frost) * relief[..., None]
        shelf = mix([0.12, 0.58, 0.61], [0.055, 0.32, 0.49], smooth(0, 320, depth))
        water = mix([0.018, 0.079, 0.17], shelf, np.exp(-depth * 0.00054))
        water += 0.045 * detail[..., None] + np.array([0.013, 0.029, 0.045], dtype=F) * large[..., None]
        water = mix(water, [0.73, 0.88, 0.92], smooth(12, 29, -temp + detail * 13)) + 0.065 * np.exp(-depth[..., None] / 20)
        land[sea] = water[sea]
        save('surface', land, False)
        del dry, wet, water, land, climate, shelf
        land = mix(mix([0.19, 0.46, 0.32], [0.85, 0.65, 0.36], smooth(0, 1800, z)), [1, 1, 1], smooth(1700, 4300, z))
        land[sea] = mix([0.09, 0.15, 0.37], [0.21, 0.78, 0.85], np.exp(-depth[sea] / 2500))
        save('elevation', land)
        del land
        b = data['f3']
        slab = interp(np.where(b >> 6 == 2, (b & 63).astype(F) / 63, 0))
        save('plates', mix(interp(rgb), [1, 0.51, 0.19], sat(slab * 2)))
        save('crust', mix([0.1, 0.18, 0.27], [1, 0.63, 0.32], smooth(5, 58, h)))
        a = interp(data['f4']) * 5
        basalt = mix([1, 0.34, 0.12], [0.11, 0.77, 0.71], smooth(0, 75, a))
        basalt = mix(basalt, [0.07, 0.16, 0.41], smooth(75, 180, a))
        save('age', mix(basalt, [0.49, 0.46, 0.41], smooth(17, 21, h)))
    print(seed, flush=True)


def seam_metrics(folder, writer, version):
    """Use each undirected mesh edge once and the original solid angles."""
    adjacent = mesh['f2']
    i, k = np.where((adjacent < len(mesh)) & (adjacent > np.arange(len(mesh))[:, None]))
    j = adjacent[i, k]
    area = mesh['f1'].astype('d')
    for seed in seeds:
        for age in (300, 1000):
            data = np.fromfile(folder / seed / f'{age}.bin', dtype='i2,u1,u1,u1,u1')
            ids = data['f2']
            thin = data['f1'] < 12
            shallow = thin & (data['f0'] >= -1000)
            fresh = thin & (data['f4'] == 0)
            writer.writerow([version, seed, age, np.count_nonzero(ids[i] != ids[j]),
                             format(100 * area[shallow].sum() / area.sum(), '.8g'),
                             format(100 * area[fresh].sum() / area[thin].sum(), '.8g')])


def atlas():
    csv_path = root / 'revised.csv'
    with csv_path.open() as f:
        rows = list(csv.DictReader(f))
    if len(rows) != len(seeds) * 5:
        raise ValueError('Expected all 32 seeds and five checkpoints in revised.csv')
    template = Path(__file__).with_name('atlas.html').read_text()
    original = (root.parent / 'plates-1gyr-32' / seeds[0] / 'elevation.png').exists()
    with (root / 'seams.csv').open('w', newline='') as f:
        writer = csv.writer(f, lineterminator='\n')
        writer.writerow(['version', 'seed', 'age_myr', 'boundary_edges', 'shallow_thin_pct', 'thin_under_5_myr_pct'])
        if original:
            seam_metrics(root.parent / 'plates-1gyr-32', writer, '7.1')
        seam_metrics(root, writer, '7.2')
    html = template.replace('/* SURVEY */ []', json.dumps(rows)).replace('/* ORIGINAL */ false', json.dumps(original))
    (root / 'index.html').write_text(html)


if __name__ == '__main__':
    with ProcessPoolExecutor(3) as pool:
        list(pool.map(render, sys.argv[2:] or seeds))
    if not sys.argv[2:]:
        atlas()
