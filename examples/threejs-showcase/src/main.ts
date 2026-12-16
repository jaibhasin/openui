/**
 * The showcase page: pick a recorded scene, replay it into the renderer, watch the raw stream.
 *
 * Recordings are real model output captured by scripts/record.ts (the dev sample is the one
 * hand-written exception, marked as such until real recordings replace it).
 */
import { createRenderer, threeLibrary, type ThreeRenderer } from "@openuidev/threejs-lang";
import { demoTools, streamPatch } from "./edits";
import { replay, type Recording } from "./replay";

const recordings = Object.entries(
  import.meta.glob<Recording>("../recordings/*.json", { eager: true, import: "default" }),
)
  .map(([path, rec]) => ({
    name: path
      .split("/")
      .pop()!
      .replace(/\.json$/, ""),
    rec,
  }))
  .sort((a, b) => a.name.localeCompare(b.name));

const $ = <T extends HTMLElement>(id: string) => document.getElementById(id) as T;
const sceneSelect = $<HTMLSelectElement>("scene");
const speedSelect = $<HTMLSelectElement>("speed");
const stage = $("stage");
const raw = $("raw");
const promptEl = $("prompt");
const badge = $("badge");
const patchEl = $<HTMLTextAreaElement>("patch");

for (const { name, rec } of recordings) {
  sceneSelect.append(new Option(rec.title || name, name));
}

let renderer: ThreeRenderer | null = null;
let playing: { stop(): void } | null = null;
/** The full program on screen (the recording once replayed, then each merged patch). */
let current = "";
let stopPatch: (() => void) | null = null;

/** A starting patch for each sample: something small worth changing. */
const SAMPLE_PATCHES: Record<string, string> = {
  "dev-sample": 'chip = Box([0.43, 0.44, 0.08], [0.2, 1.0, -0.02], "gold", { bevel: 0.03 })',
  "dev-ui-3d": 'chip = Box([0.16, 0.16, 0.03], [0, 0.45, 0.03], "copper", {pulse: true})',
  "dev-sketch": 'cdn = Node("CDN edge (cached)", [150, 156], [110, 34], "mint")',
};

function play() {
  playing?.stop();
  stopPatch?.();
  renderer?.dispose();
  const entry = recordings.find((r) => r.name === sceneSelect.value) ?? recordings[0];
  if (!entry) return;
  promptEl.textContent = entry.rec.prompt;
  badge.textContent = entry.name.startsWith("dev-") ? "dev sample (hand-written)" : entry.rec.model;
  patchEl.value = SAMPLE_PATCHES[entry.name] ?? "";
  renderer = createRenderer(stage, {
    library: threeLibrary,
    toolProvider: demoTools,
    onError: (errors) => errors.length && console.warn("[showcase] errors", errors),
  });
  const r = renderer;
  playing = replay(
    entry.rec,
    (text, isStreaming) => {
      raw.textContent = text;
      raw.scrollTop = raw.scrollHeight;
      current = text;
      r.update(text, isStreaming);
    },
    Number(speedSelect.value) || 1,
  );
}

/** Stream the patch box's statements (shown growing in the Stream panel), then merge them. */
function applyPatchBox() {
  const patch = patchEl.value.trim();
  const r = renderer;
  if (!patch || !r) return;
  playing?.stop();
  stopPatch?.();
  stopPatch = streamPatch(
    current,
    patch,
    (text) => (raw.textContent = `${current}\n\n// patch (streaming)\n${text}`),
    (program) => {
      current = program;
      raw.textContent = program;
      r.update(program, false);
    },
  );
}

sceneSelect.addEventListener("change", play);
$("apply-patch").addEventListener("click", applyPatchBox);
$("replay").addEventListener("click", play);
play();
