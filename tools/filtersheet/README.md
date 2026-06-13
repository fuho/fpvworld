# filtersheet — FPV filter contact sheets

Bakes an N×N grid of the `/filterlab` feed, sweeping two filter params, with an
**identical pinned pose + shader clock + seed in every cell** — so only the two
swept params change. Use it to pick a tuning by eye, then paste the winner back
into `FILTER_PARAMS` via the lab's **Copy as code**.

Self-contained (mirrors `tools/e2e/smoke.mjs`): it builds `dist/`, boots its own
`vite preview` on a free port, and drives its own headless Chromium. It never
touches a running dev server or the shared editor browser.

## One-time setup

Playwright + Chromium aren't a project dependency (kept out of `package.json`):

```sh
cd frontend && npm i -D playwright && npx playwright install chromium
```

`sharp` is optional — if it resolves, you also get a single stitched `sheet.png`;
otherwise you get labeled cell PNGs + an `index.html` montage.

## Run

```sh
cd frontend
npm run filtersheet -- --mode analog --axisA snow 0 1 --axisB signalManual 0 1 --n 5
npm run filtersheet -- --mode digital --axisA cliff 0.1 0.6 --axisB signalManual 0 1 --n 5
```

| flag | meaning | default |
| --- | --- | --- |
| `--mode` | `digital` \| `analog` | `digital` |
| `--axisA <id> <min> <max>` | rows (param id + range) | required |
| `--axisB <id> <min> <max>` | columns | required |
| `--n` | grid size per axis (2–9) | `5` |
| `--signal` | fixed manual signal 0..1 (unless an axis sweeps it) | `0.9` |
| `--craft` | craft preset name | first preset |
| `--seed` / `--time` | pinned shader noise seed / clock seconds | `1` / `1000` |
| `--out` | output dir | `tools/filtersheet/artifacts` |

`signalManual` is a pseudo-param for the manual link-signal slider, so you can
sweep the whole degradation arc against any other knob (e.g.
`--axisA chroma 0 6 --axisB signalManual 0 1`).

Param ids are the `FILTER_PARAMS` entries in `frontend/src/fpv-filter.js`
(`distortion`, `vignette`, `snow`, `chroma`, `cliff`, `cliffWidth`, `sharpen`,
`bandHi`, `macro`, …).

## Output

`tools/filtersheet/artifacts/`:
- `cells/rI_cJ.png` — one screenshot per grid cell
- `index.html` — labeled montage (open in a browser)
- `sheet.png` — single labeled grid image (only if `sharp` is installed)

## Env

- `SHEET_BASE_URL=http://localhost:3001` — sheet an already-running server
  (point at `/`; the tool appends `/filterlab.html`), skips build+preview.
- `SHEET_SKIP_BUILD=1` — reuse the existing `dist/`.
