import { defineConfig } from "vite";
const headers = {
  "Cross-Origin-Opener-Policy": "same-origin",
  "Cross-Origin-Embedder-Policy": "require-corp",
};
const server = { port: 4525, strictPort: true, host: "127.0.0.1", headers };
export default defineConfig({
  server,
  preview: { ...server, port:4526 },
  worker: { format: "es" },
  build: { target: "esnext" },
});
