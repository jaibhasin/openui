/**
 * Incremental edits and tools for the showcase.
 *
 * Edits: instead of re-sending the whole program, a model can send only the statements that
 * change (a *patch*), e.g. `chip = Box([0.43,0.44,0.08], [0.46,0.52,0.2], "gold")`. lang-core's
 * `mergeStatements` replaces the statements with those names and keeps everything else, so the
 * renderer sees an almost identical program and only touches what changed.
 *
 * While a patch is still streaming it may be half a statement, so the merge waits until the
 * patch stream has ended: `streamPatch` shows the patch text growing, then merges once.
 */
import { mergeStatements, split, tokenize } from "@openuidev/lang-core";

/** The program after applying `patch` (statements in the patch replace those of the same name). */
export function applyPatch(current: string, patch: string): string {
  return mergeStatements(current, patch);
}

/**
 * Stream `patch` a couple of letters at a time (typed out, as a model would), calling `onPatchText` with the patch so far,
 * then call `onMerged` once with the merged program. Returns a stop function.
 */
export function streamPatch(
  current: string,
  patch: string,
  onPatchText: (text: string) => void,
  onMerged: (program: string) => void,
  chunkMs = 16,
  lettersPerChunk = 2,
): () => void {
  let i = 0;
  const timer = setInterval(() => {
    i = Math.min(patch.length, i + lettersPerChunk);
    onPatchText(patch.slice(0, i));
    if (i >= patch.length) {
      clearInterval(timer);
      onMerged(applyPatch(current, patch));
    }
  }, chunkMs);
  return () => clearInterval(timer);
}

/** Named materials, swapped for a contrasting one so a patch is obvious on screen. */
const MATERIAL_SWAP: Record<string, string> = {
  alu: "copper",
  steel: "copper",
  chrome: "gold",
  black: "copper",
  plastic: "copper",
  rubber: "gold",
  glass: "copper",
  gold: "steel",
  copper: "gold",
  ceramic: "copper",
};

const MATERIAL_RE =
  /"(alu|steel|chrome|black|plastic|rubber|glass|gold|copper|ceramic|paint:#[0-9a-fA-F]{3,8}|#[0-9a-fA-F]{6})"/;

/** Calls that are labels or chrome, not a part you can see change colour. */
const SKIP_CALL = new Set([
  "Text",
  "Button",
  "Label",
  "Slider",
  "Toggle",
  "Stack",
  "Note",
  "Badge",
  "Flow",
  "Arrow3D",
]);

/** A streamed program is often cut mid-call. Those slices are not safe to merge. */
function balanced(source: string): boolean {
  let depth = 0;
  let quote: '"' | "'" | null = null;
  let escaped = false;
  for (const char of source) {
    if (escaped) {
      escaped = false;
      continue;
    }
    if (quote) {
      if (char === "\\") escaped = true;
      else if (char === quote) quote = null;
      continue;
    }
    if (char === '"' || char === "'") quote = char;
    else if (char === "(" || char === "[" || char === "{") depth++;
    else if (char === ")" || char === "]" || char === "}") depth--;
    if (depth < 0) return false;
  }
  return depth === 0 && quote === null;
}

function swapMaterial(statement: string): string | null {
  const match = statement.match(MATERIAL_RE);
  if (!match || match.index == null) return null;
  const spec = match[1]!;
  let next: string;
  if (spec.startsWith("paint:")) {
    next = spec.toLowerCase() === "paint:#e24b3b" ? "paint:#2f6f4e" : "paint:#e24b3b";
  } else if (spec.startsWith("#")) {
    next = spec.toLowerCase() === "#e24b3b" ? "#2f6f4e" : "#e24b3b";
  } else {
    next = MATERIAL_SWAP[spec] ?? "copper";
  }
  if (next === spec) return null;
  return (
    statement.slice(0, match.index) + `"${next}"` + statement.slice(match.index + match[0].length)
  );
}

/**
 * One statement from `program` with a single material changed, so Stream patch has something
 * real to merge. `fallback` is used when the program has no paintable part yet.
 */
export function suggestPatch(program: string, fallback = ""): string {
  let statements: { id: string; start?: number; end?: number }[];
  try {
    statements = split(tokenize(program));
  } catch {
    return fallback;
  }
  const ranked: string[] = [];
  for (const stmt of statements) {
    if (stmt.start == null || stmt.id === "root" || stmt.id.startsWith("$")) continue;
    const raw = program.slice(stmt.start, stmt.end ?? program.length).trim();
    const call = raw.match(/=\s*([A-Za-z]\w*)\s*\(/);
    const swapped = swapMaterial(raw);
    if (!swapped || !balanced(swapped)) continue;
    if (call && SKIP_CALL.has(call[1]!)) ranked.push(swapped);
    else return swapped;
  }
  return ranked[0] ?? fallback;
}

const delay = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms));

/**
 * The demo's tools, as a function map (lang-core accepts one as a tool provider):
 *   part_specs  a query: a short table of part specs, after a 600 ms "network" delay
 *   save_note   a mutation: echoes what it was given
 */
export const demoTools = {
  async part_specs(): Promise<{ rows: { part: string; value: string }[] }> {
    await delay(600);
    return {
      rows: [
        { part: "Frame", value: "aluminium, 1.6 kg" },
        { part: "Gears", value: "2 × 11-speed" },
        { part: "Tyres", value: "28 mm" },
      ],
    };
  },
  async save_note(args: Record<string, unknown>): Promise<Record<string, unknown>> {
    await delay(200);
    return { saved: true, ...args };
  },
};
