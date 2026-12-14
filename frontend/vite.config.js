import { defineConfig } from 'vite';
import { resolve } from 'path';

function serveLibrary(server) {
  server.middlewares.use((req, _res, next) => {
    if (/^\/(library|assets)\/?(\?|$)/.test(req.url)) req.url = req.url.replace(/^\/[^?]+/, '/assets.html');
    next();
  });
}

export default defineConfig({
  root: '.',
  plugins: [
    {
      // Serve the audio lab at /audiolab (the file is audiolab.html).
      name: 'audiolab-rewrite',
      configureServer(server) {
        server.middlewares.use((req, _res, next) => {
          if (req.url === '/audiolab' || req.url === '/audiolab/') {
            req.url = '/audiolab.html';
          }
          next();
        });
      },
    },
    {
      // Serve the filter lab at /filterlab (the file is filterlab.html).
      name: 'filterlab-rewrite',
      configureServer(server) {
        server.middlewares.use((req, _res, next) => {
          if (req.url === '/filterlab' || req.url === '/filterlab/') {
            req.url = '/filterlab.html';
          }
          next();
        });
      },
    },
    {
      // Serve the asset library at /assets or /library (the file is assets.html).
      name: 'asset-library-rewrite',
      configureServer: serveLibrary,
      configurePreviewServer: serveLibrary,
    },
    {
      // Serve the map editor at /maps/editor (the file is maps/editor.html).
      name: 'maps-editor-rewrite',
      configureServer(server) {
        server.middlewares.use((req, _res, next) => {
          if (req.url === '/maps/editor' || req.url === '/maps/editor/') {
            req.url = '/maps/editor.html';
          }
          next();
        });
      },
    },
    {
      // Serve the 3D object builder at /builder (the file is builder.html).
      name: 'builder-rewrite',
      configureServer(server) {
        server.middlewares.use((req, _res, next) => {
          if (req.url === '/builder' || req.url === '/builder/') {
            req.url = '/builder.html';
          }
          next();
        });
      },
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
    // three.js vendor chunk is ~633 kB minified / ~163 kB gzip — unavoidable
    // for a 3-D sim that uses the full Three.js surface area (geometry,
    // materials, lights, controls, post-FX, GLTF loader, etc.).  All other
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
        // Split three.js (and its addons) into a shared vendor chunk so it is
        // not duplicated across the main entry and the lazy-loaded scene chunks.
        // The scene-layout modules (world-layout, bando-layout, canyon-layout)
        // and their procedural asset generators are already lazy-imported in
        // main.js; rollup will collect them into a separate async chunk
        // automatically.  three.js alone accounts for ~500 kB of the previous
        // 604 kB bando chunk — pulling it into vendor keeps it cached across
        // navigations and eliminates the >500 kB warning on individual chunks.
        manualChunks(id) {
          if (id.includes('node_modules/three')) {
            return 'vendor-three';
          }
        },
      },
    },
  },
});
