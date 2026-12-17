// Vite config for the showcase. In dev the package is used straight from its TypeScript source
// (no build step, instant reloads); `/api` goes to the live-model proxy (server/proxy.ts).
import { fileURLToPath } from "node:url";
import { defineConfig } from "vitest/config";

const pkgSrc = fileURLToPath(new URL("../../packages/threejs-lang/src/index.ts", import.meta.url));

export default defineConfig({
  resolve: {
    alias: { "@openuidev/threejs-lang": pkgSrc },
  },
  server: {
    proxy: { "/api": "http://localhost:8787" },
    // A finished live render is written here. Ignoring it keeps Vite from reloading the page
    // and wiping the scene that just arrived.
    watch: { ignored: ["**/public/saved/**"] },
  },
  test: {
    include: ["src/**/*.test.ts"],
    environment: "jsdom",
  },
});
