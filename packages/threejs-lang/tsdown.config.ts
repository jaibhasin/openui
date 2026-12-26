import { readFileSync } from "node:fs";
import { defineConfig } from "tsdown";
import packageJson from "./package.json" with { type: "json" };

/**
 * `npm/pack.mjs` sets this to the version it packs. That build also takes lang-core in, because the
 * package has to work with this repository's copy of it, which can be ahead of the one on npm.
 */
const npmVersion = process.env.OPENUI_THREEJS_NPM_VERSION;

export default defineConfig({
  entry: { index: "src/index.ts", headless: "src/headless.ts" },
  format: ["esm", "cjs"],
  dts: true,
  sourcemap: true,
  target: "es2022",
  outDir: npmVersion ? "npm/out/dist" : "dist",
  clean: true,
  // Replaced at build time, so the bundle knows its own version without reading package.json.
  define: {
    __OPENUI_THREEJS_LANG_VERSION__: JSON.stringify(npmVersion ?? packageJson.version),
  },
  // Bare imports (three, zod, and here lang-core) stay external: one copy of each per app.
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
  deps: npmVersion
    ? {
        alwaysBundle: [/^@openuidev\/lang-core/],
        neverBundle: [/^(?!@openuidev\/lang-core)(?![./]|[A-Za-z]:[/\\])/],
      }
    : { neverBundle: [/^(?![./]|[A-Za-z]:[/\\])/] },
});
