import { observatory } from "./observatory/server.mjs";
import { defineConfig } from "vite";
const headers = {
  "Cross-Origin-Opener-Policy": "same-origin",
  "Cross-Origin-Embedder-Policy": "require-corp",
};
const server = { port: 4527, strictPort: true, host: "127.0.0.1", headers };
export default defineConfig({
  plugins: [
    {
      name: "local-observatory",
      configureServer: observatory,
      configurePreviewServer: observatory,
    },
  ],
  server: {
    ...server,
    watch: { ignored: ["**/artifacts/**", "**/target/**"] },
  },
  preview: { ...server, port: 4528 },
  worker: { format: "es" },
  build: { target: "esnext" },
});
