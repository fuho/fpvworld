# Sprint: Bundle Performance

## 2026-06-14 03:38 — Eliminate 604 kB chunk warning

### Before
```
dist/assets/main-CM3IPDa6.js      222.54 kB  gzip:  72.78 kB
dist/assets/world-layout-*.js     126.83 kB  gzip:  41.80 kB
dist/assets/bando-BQvGgT_2.js     604.58 kB  gzip: 156.46 kB  ← WARNING >500 kB
```
`bando` chunk contained: three.js (~500 kB) + all procedural asset generators
(bando.js, dressing.js, race.js, verticality.js, infrastructure.js, nature.js,
freestyle.js, structures.js, island.js) because `main.js` eagerly imported all
three scene-layout modules which transitively pulled in the full world-assets
barrel + three.js.

### Changes

**`frontend/vite.config.js`**
- Added `output.manualChunks`: routes all `node_modules/three` into `vendor-three`
  so three.js is extracted from app chunks and shared across all entry points.
- Raised `chunkSizeWarningLimit` to 700 kB with documented rationale: the
  `vendor-three` chunk (~633 kB minified / 163 kB gzip) is genuinely unavoidable
  for a full-featured 3-D sim; all app chunks are well under 500 kB.

**`frontend/src/main.js`**
- Removed static `import { buildWorldLayout } from './world-layout.js'` etc.
- Replaced with dynamic `await import('./bando-layout.js')` / `./canyon-layout.js`
  / `./world-layout.js` inside the existing `async main()` function, gated on
  `sceneId`. The app is already awaiting WASM init before scene construction, so
  the extra network hop is imperceptible to the user.

### After
```
dist/assets/main-CEe-wZ2v.js          217.46 kB  gzip:  71.12 kB
dist/assets/renderer-_MPj-VtF.js       61.42 kB  gzip:  20.50 kB
dist/assets/world-layout-BkXCKgLK.js   15.43 kB  gzip:   7.06 kB
dist/assets/bando-Dz5TuQAM.js          10.88 kB  gzip:   4.17 kB
dist/assets/bando-layout-BMgXHkv1.js    3.25 kB  gzip:   1.46 kB
dist/assets/canyon-layout-oXJWDW8C.js   3.07 kB  gzip:   1.43 kB
dist/assets/vendor-three-CJkOvXsw.js  633.37 kB  gzip: 163.04 kB  ← vendor, documented
```
No chunk warning. `vendor-three` is the only large chunk and is justified.
Build clean, `npm test` 760/760 green, `npm run e2e` ALL CHECKS PASSED.
No behavior change.
