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
import { mergeStatements } from "@openuidev/lang-core";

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
