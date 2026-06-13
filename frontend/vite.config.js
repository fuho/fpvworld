import { defineConfig } from 'vite';
import { resolve } from 'path';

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
      // Serve the asset library at /assets or /library (the file is assets.html).
      name: 'asset-library-rewrite',
      configureServer(server) {
        server.middlewares.use((req, _res, next) => {
          if (['/assets', '/assets/', '/library', '/library/'].includes(req.url)) {
            req.url = '/assets.html';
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
    rollupOptions: {
      input: {
        main: resolve(__dirname, 'index.html'),
        audiolab: resolve(__dirname, 'audiolab.html'),
        assets: resolve(__dirname, 'assets.html'),
      },
    },
  },
});
