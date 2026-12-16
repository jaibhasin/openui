import { readFileSync } from "node:fs";
import { defineConfig } from "vitest/config";

const packageJson = JSON.parse(readFileSync(new URL("./package.json", import.meta.url), "utf8"));

export default defineConfig({
  define: {
    __OPENUI_THREEJS_LANG_VERSION__: JSON.stringify(packageJson.version),
  },
  test: {
    include: ["src/**/*.test.ts"],
    environment: "jsdom",
  },
});
