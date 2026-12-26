import { readFileSync } from "node:fs";
import { defineConfig } from "tsdown";
import packageJson from "./package.json" with { type: "json" };

export default defineConfig({
  entry: { index: "src/index.ts", headless: "src/headless.ts" },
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
  // `import css from "./theme.css?raw"`: inline the file's text as a string, as vite does.
  plugins: [
    {
      name: "raw-text",
      resolveId(id: string, importer?: string) {
        if (!id.endsWith("?raw") || !importer) return null;
        return new URL(id.slice(0, -4), `file://${importer}`).pathname + "?raw";
      },
      load(id: string) {
        if (!id.endsWith("?raw")) return null;
        return `export default ${JSON.stringify(readFileSync(id.slice(0, -4), "utf8"))};`;
      },
    },
  ],
  deps: {
    neverBundle: [/^(?![./]|[A-Za-z]:[/\\])/],
  },
});
