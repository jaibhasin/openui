/**
 * The showcase page: pick a recorded scene, replay it into the renderer, watch the raw stream.
 *
 * Recordings are real model output captured by scripts/record.ts (the dev sample is the one
 * hand-written exception, marked as such until real recordings replace it).
 */
import {
  Box,
  createLibrary,
  createRenderer,
  Cyl,
  Figure,
  Group,
  Label,
  type ThreeRenderer,
} from "@openuidev/threejs-lang";
import { replay, type Recording } from "./replay";

// Temporary library until the package's threeLibrary exists (Task 22 replaces this).
const library = createLibrary({ components: [Figure, Box, Cyl, Group, Label], root: "Figure" });

const recordings = Object.entries(
  import.meta.glob<Recording>("../recordings/*.json", { eager: true, import: "default" }),
)
  .map(([path, rec]) => ({ name: path.split("/").pop()!.replace(/\.json$/, ""), rec }))
  .sort((a, b) => a.name.localeCompare(b.name));

const $ = <T extends HTMLElement>(id: string) => document.getElementById(id) as T;
const sceneSelect = $<HTMLSelectElement>("scene");
const speedSelect = $<HTMLSelectElement>("speed");
const stage = $("stage");
const raw = $("raw");
const promptEl = $("prompt");
const badge = $("badge");

for (const { name, rec } of recordings) {
  sceneSelect.append(new Option(rec.title || name, name));
}

let renderer: ThreeRenderer | null = null;
let playing: { stop(): void } | null = null;

function play() {
  playing?.stop();
  renderer?.dispose();
  const entry = recordings.find((r) => r.name === sceneSelect.value) ?? recordings[0];
  if (!entry) return;
  promptEl.textContent = entry.rec.prompt;
  badge.textContent = entry.name === "dev-sample" ? "dev sample (hand-written)" : entry.rec.model;
  renderer = createRenderer(stage, {
    library,
    onError: (errors) => errors.length && console.warn("[showcase] errors", errors),
  });
  const r = renderer;
  playing = replay(
    entry.rec,
    (text, isStreaming) => {
      raw.textContent = text;
      raw.scrollTop = raw.scrollHeight;
      r.update(text, isStreaming);
    },
    Number(speedSelect.value) || 1,
  );
}

sceneSelect.addEventListener("change", play);
$("replay").addEventListener("click", play);
play();
