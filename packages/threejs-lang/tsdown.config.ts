import { defineConfig } from "tsdown";
import packageJson from "./package.json" with { type: "json" };

export default defineConfig({
  entry: { index: "src/index.ts" },
  format: ["esm", "cjs"],
  dts: true,
  sourcemap: true,
  target: "es2022",
  outDir: "dist",
  clean: true,
  // Replaced at build time, so the bundle knows its own version without reading package.json.
  define: {
    __OPENUI_THREEJS_LANG_VERSION__: JSON.stringify(packageJson.version),
  },
  // Every bare import (three, zod, lang-core) stays external: one copy of each per app.
  deps: {
    neverBundle: [/^(?![./]|[A-Za-z]:[/\\])/],
  },
});
