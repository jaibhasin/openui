/**
 * Builds and packs the renderer for npm as `openui-threejs`, a community package.
 *
 * Inside this monorepo the package keeps its workspace name, so the showcase and the tests don't change.
 * This script builds into npm/out/, writes a package.json for npm and a README made from the repo's, then
 * runs `npm pack`. Publish the file it prints with `npm publish <file>`.
 *
 *   node packages/threejs-lang/npm/pack.mjs 0.2.0
 *
 * lang-core is built into the package instead of being a dependency. This repository's copy has a fix that
 * isn't in any release on npm: a nested `@Each` that reuses the variable name of the loop around it. Once a
 * release has it, make lang-core a dependency again, so that an app has one copy.
 */
import { execFileSync } from "node:child_process";
import { cpSync, mkdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

const here = dirname(fileURLToPath(import.meta.url));
const pkgDir = join(here, "..");
const repoRoot = join(pkgDir, "..", "..");
const out = join(here, "out");

const version = process.argv[2];
if (!/^\d+\.\d+\.\d+(-[\w.]+)?$/.test(version ?? "")) {
  console.error("usage: node npm/pack.mjs <version>   (for example 0.2.0)");
  process.exit(1);
}
const changelog = readFileSync(join(pkgDir, "CHANGELOG.md"), "utf8");
if (!changelog.includes(`## ${version}\n`)) {
  console.error(`CHANGELOG.md has no entry for ${version}`);
  process.exit(1);
}

const src = JSON.parse(readFileSync(join(pkgDir, "package.json"), "utf8"));
const REPO = "https://github.com/jaibhasin/openui";
const TREE = `${REPO}/tree/feat/threejs-lang`;

const pkg = {
  name: "openui-threejs",
  version,
  description:
    "Community renderer that streams OpenUI Lang into lit three.js scenes, sketch diagrams and HTML UI. Built for Burn the Chat, OpenUI's buildathon; not an official OpenUI package.",
  license: "MIT",
  author: "Jai Bhasin (https://jaibhasin.com)",
  homepage: "https://openui-threejs-site.vercel.app/",
  repository: { type: "git", url: `git+${REPO}.git`, directory: "packages/threejs-lang" },
  bugs: { url: `${REPO}/issues` },
  type: "module",
  main: src.main,
  module: src.module,
  types: src.types,
  sideEffects: false,
  exports: src.exports,
  files: ["dist", "README.md", "CHANGELOG.md", "LICENSE"],
  keywords: [...src.keywords, "three", "3d", "openui-lang-renderer"],
  peerDependencies: { three: src.peerDependencies.three, zod: "^3.25.0 || ^4.0.0" },
  engines: { node: ">=18" },
};

/** Replaces a part of the README that has to be there, so a reworded README can't slip through half changed. */
function swap(text, from, to) {
  const next = text.replace(from, to);
  if (next === text) throw new Error(`README.md no longer has ${from}`);
  return next;
}

let readme = readFileSync(join(pkgDir, "README.md"), "utf8");
// Only for people who work in the monorepo, or read the source.
readme = swap(readme, /\nInside this monorepo, [\s\S]*?(?=\n## )/, "");
readme = swap(readme, /\n## Spec coverage[\s\S]*$/, "");
readme = swap(
  readme,
  "\n## Install\n",
  "\n> A community package, built for [Burn the Chat](https://burnthechat.com), OpenUI's buildathon. It is not an official OpenUI package.\n\n## Install\n",
);
readme = readme.replace(/@openuidev\/threejs-lang/g, "openui-threejs");
readme = readme.replace(/\]\(\.\.\/\.\.\//g, `](${TREE}/`);
readme = readme.replace(/\]\(src\//g, `](${TREE}/packages/threejs-lang/src/`);
readme += `
## More

The spec coverage table, the fixture tests and the live showcase are in the
[source repository](${TREE}/packages/threejs-lang).

## License

MIT. This package is built on OpenUI (MIT, © Thesys Inc.) and contains its parser and runtime; see LICENSE.
`;

// The repo's MIT notice, with the renderer's author added.
const license = swap(
  readFileSync(join(repoRoot, "LICENSE"), "utf8"),
  /^(Copyright \(c\) .*Thesys Inc\.)$/m,
  "$1\nCopyright (c) 2026 Jai Bhasin",
);

rmSync(out, { recursive: true, force: true });
mkdirSync(out, { recursive: true });
// lang-core first: the package takes in its dist/, and an old one would bring old behaviour with it.
const build = (cwd, env = {}) =>
  execFileSync("pnpm", ["exec", "tsdown", "--logLevel", "warn"], {
    cwd,
    env: { ...process.env, ...env },
    stdio: ["ignore", "inherit", "inherit"],
  });
build(join(repoRoot, "packages", "lang-core"));
build(pkgDir, { OPENUI_THREEJS_NPM_VERSION: version });
writeFileSync(join(out, "package.json"), `${JSON.stringify(pkg, null, 2)}\n`);
writeFileSync(join(out, "README.md"), readme);
writeFileSync(join(out, "LICENSE"), license);
cpSync(join(pkgDir, "CHANGELOG.md"), join(out, "CHANGELOG.md"));

const file = execFileSync("npm", ["pack", "--pack-destination", here], {
  cwd: out,
  encoding: "utf8",
})
  .trim()
  .split("\n")
  .pop();
console.log(join(here, file));
