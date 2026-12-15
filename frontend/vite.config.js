import { defineConfig } from 'vite';
import { resolve } from 'path';

const CLEAN_REWRITES = [
  [/^\/audiolab\/?(\?|$)/, '/audiolab.html'],
  [/^\/filterlab\/?(\?|$)/, '/filterlab.html'],
  [/^\/(library|assets)\/?(\?|$)/, '/assets.html'],
  [/^\/maps\/editor\/?(\?|$)/, '/maps/editor.html'],
  [/^\/builder\/?(\?|$)/, '/builder.html'],
];

function applyCleanRewrites(server) {
  server.middlewares.use((req, _res, next) => {
    if (req.url) {
      for (const [pattern, target] of CLEAN_REWRITES) {
        if (pattern.test(req.url)) {
          req.url = req.url.replace(/^\/[^?]+/, target);
          break;
        }
      }
    }
    next();
  });
}

export default defineConfig({
  root: '.',
  plugins: [
    {
      // Mirror production clean URL rewrites in both `vite dev` and `vite preview`.
      name: 'clean-url-rewrites',
      configureServer: applyCleanRewrites,
      configurePreviewServer: applyCleanRewrites,
    },
  ],
  resolve: {
    alias: {
      '@wasm': resolve(__dirname, '../rust/pkg'),
    },
  },
  server: {
    open: true,
    port: 3000,
    fs: {
      allow: [resolve(__dirname, '..')],
    },
  },
  build: {
    outDir: 'dist',
    emptyOutDir: true,
    // Keep production artifacts clean — never ship source maps to browsers.
    sourcemap: false,
    // three.js vendor chunk is ~633 kB minified / ~163 kB gzip — unavoidable
    // for a 3-D sim that uses the full Three.js surface area (geometry,
    // materials, lights, controls, post-FX, GLTF loader, etc.). All other
    // chunks are well under 500 kB after the scene-layout code-split.
    chunkSizeWarningLimit: 700,
    rollupOptions: {
      input: {
        main: resolve(__dirname, 'index.html'),
        audiolab: resolve(__dirname, 'audiolab.html'),
        filterlab: resolve(__dirname, 'filterlab.html'),
        assets: resolve(__dirname, 'assets.html'),
        mapsEditor: resolve(__dirname, 'maps/editor.html'),
        builder: resolve(__dirname, 'builder.html'),
      },
      output: {
        manualChunks(id) {
          if (id.includes('node_modules/three')) {
            return 'vendor-three';
          }
        },
      },
    },
  },
});
