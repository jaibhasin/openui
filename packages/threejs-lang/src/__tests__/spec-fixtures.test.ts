// Every spec program fixture (spec/fixtures/1.0) renders through uiLibrary without a component
// failing: errors may come from the parser or the runtime (that's what many fixtures test), but
// never from a component's own render, and nothing is logged with console.error.
import { defineFunction, mergeStatements, type OpenUIError } from "@openuidev/lang-core";
import { afterEach, describe, expect, it, vi } from "vitest";
import { z } from "zod/v4";
import { uiLibrary } from "../libraries/uiLibrary";
import { mount, type Harness } from "./helpers";

const files = import.meta.glob<string>(
  "../../../../spec/fixtures/1.0/*/*/{input.oui,chunks.json,patch.oui,expected.json}",
  { query: "?raw", import: "default", eager: true },
);

interface Case {
  name: string;
  input?: string;
  chunks?: string[];
  patch?: string;
  expected: { root: unknown };
}

const cases = new Map<string, Partial<Case>>();
for (const [path, text] of Object.entries(files)) {
  const parts = path.split("/");
  const name = `${parts.at(-3)}/${parts.at(-2)}`;
  const file = parts.at(-1)!;
  const c = cases.get(name) ?? { name };
  if (file === "input.oui") c.input = text;
  if (file === "chunks.json") c.chunks = JSON.parse(text) as string[];
  if (file === "patch.oui") c.patch = text;
  if (file === "expected.json") c.expected = JSON.parse(text) as Case["expected"];
  cases.set(name, c);
}
const programs = [...cases.values()].filter(
  (c): c is Case => !!c.expected && (c.input !== undefined || c.chunks !== undefined),
);

// The fixture README: a runner supplies @Upper; @CopyToClipboard is uiLibrary's own action.
const Upper = defineFunction({
  name: "Upper",
  description: "The text in upper case",
  params: z.object({ text: z.string() }),
  returns: z.string(),
  fn: ({ text }: { text: string }) => String(text ?? "").toUpperCase(),
});
const library = uiLibrary.extend({ functions: { add: [Upper] } });

let h: Harness | undefined;
afterEach(() => {
  h?.dispose();
  h = undefined;
  vi.restoreAllMocks();
});

describe("spec fixtures through uiLibrary", () => {
  it("finds the fixtures", () => {
    expect(programs.length).toBeGreaterThan(50);
  });

  for (const c of programs) {
    it(c.name, async () => {
      const consoleError = vi.spyOn(console, "error");
      vi.spyOn(console, "warn").mockImplementation(() => {});
      const errors: OpenUIError[] = [];
      h = mount(library, {
        onError: (e) => errors.push(...e),
        toolProvider: { listTickets: async () => ({ rows: [] }), createTicket: async () => ({}) },
      });

      let text: string;
      if (c.chunks) {
        text = "";
        for (const chunk of c.chunks) h.update((text += chunk), true);
      } else {
        text = c.input!;
      }
      if (c.patch !== undefined) text = mergeStatements(text, c.patch);
      h.update(text, false);
      await h.settle();

      expect(consoleError).not.toHaveBeenCalled();
      const failures = errors.filter(
        (e) => e.code === "render-error" || !["parser", "runtime"].includes(e.source),
      );
      expect(failures).toEqual([]);

      const root = h.container.querySelector(".openui-three-root")!;
      if (c.expected.root === null) expect(root.children).toHaveLength(0);
      else expect(root.children.length).toBeGreaterThan(0);
    });
  }
});
