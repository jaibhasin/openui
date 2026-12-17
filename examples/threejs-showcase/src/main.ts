/**
 * The showcase page: pick a recorded scene, replay it into the renderer, watch the raw stream.
 *
 * Recordings are real model output captured by scripts/record.ts (the dev sample is the one
 * hand-written exception, marked as such until real recordings replace it).
 */
import { createRenderer, threeLibrary, type ThreeRenderer } from "@openuidev/threejs-lang";
import { demoTools, streamPatch, suggestPatch } from "./edits";
import { replay, type Recording } from "./replay";
import { resolveImage } from "./resolveImage";
import { createTypewriter, type Typewriter } from "./typewriter";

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

sceneSelect.append(new Option("Choose a scene", ""));
for (const { name, rec } of recordings) {
  sceneSelect.append(new Option(rec.title || name, name));
}
sceneSelect.value = "";

let renderer: ThreeRenderer | null = null;
let playing: { stop(): void } | null = null;
/** Types the stream in progress into the Stream panel and the scene (see typewriter.ts). */
let typing: Typewriter | null = null;
/** Replays run at 5× unless the Speed menu says otherwise. */
const DEFAULT_SPEED = 5;
/** Live mode: the shortest gap between two scene redraws from the raw stream (a light throttle). */
const LIVE_SCENE_MS = 50;
/** The full program on screen (the recording once replayed, then each merged patch). */
let current = "";
let stopPatch: (() => void) | null = null;

/** A starting patch for each sample: something small worth changing. */
const SAMPLE_PATCHES: Record<string, string> = {
  "mechanical-watch":
    'caseRing = Cyl(1.55, 0.42, [0, 0.03, 0], "gold", {inner: 1.43, arc: 250, bevel: 0.025})',
};

const eventsEl = $("events");
const eventLive = $("event-live");
/** Enough to see the last few host actions without the drawer growing. */
const EVENT_LIMIT = 6;

function clearEvents() {
  eventsEl.textContent = "";
  eventLive.hidden = true;
  eventLive.textContent = "";
}

function logEvent(line: string) {
  const lines = `${line}\n${eventsEl.textContent ?? ""}`.split("\n").filter((entry) => entry.length > 0);
  eventsEl.textContent = lines.slice(0, EVENT_LIMIT).join("\n");
  eventLive.hidden = false;
  eventLive.textContent = line;
}

/** `live`: parts pop in at once (no grow-in), so a live model's scene shows as early as possible. */
function newRenderer(live = false): ThreeRenderer {
  clearEvents();
  return createRenderer(stage, {
    library: threeLibrary,
    enterAnimation: !live,
    toolProvider: demoTools,
    resolveImage,
    // What a host receives: @ToAssistant would send a chat message, @OpenUrl opens a tab.
    onAction: (event) => {
      if (event.type === "continue_conversation") {
        // A chat host would send this as the user's next message; here it fills the Ask box.
        $<HTMLInputElement>("ask").value = event.humanFriendlyMessage;
        logEvent(`continue_conversation: "${event.humanFriendlyMessage}"`);
        return;
      }
      logEvent(`${event.type}: ${JSON.stringify(event.params ?? {})}`);
      if (event.type === "open_url" && typeof event.params?.url === "string") {
        window.open(event.params.url, "_blank", "noopener");
      }
    },
    onError: (errors) => {
      if (!errors.length) return;
      console.warn("[showcase] errors", errors);
      for (const e of errors) logEvent(`error ${e.source}/${e.code}: ${e.message}`);
    },
  });
}

/**
 * Pace a new stream into the Stream panel and `r`: letters each frame, the scene 4× a second.
 * With `r` null the typewriter only feeds the panel (live mode draws the scene itself).
 */
function startTyping(r: ThreeRenderer | null, onDone?: (text: string) => void): Typewriter {
  typing?.stop();
  const t = createTypewriter({
    onText: (text) => {
      raw.textContent = text;
      raw.scrollTop = raw.scrollHeight;
    },
    onRender: (text, isStreaming) => {
      r?.update(text, isStreaming);
      if (!isStreaming) onDone?.(text);
    },
  });
  typing = t;
  return t;
}

/** True once the user edits the patch box, so a suggestion does not overwrite their text. */
let patchDirty = false;
/** The suggestion currently in the box, so a newer one can replace it and a user edit cannot. */
let suggestedPatch = "";

function offerPatch(program: string, sceneName: string, allowFallback: boolean) {
  if (patchDirty) return;
  const next = suggestPatch(program, allowFallback ? (SAMPLE_PATCHES[sceneName] ?? "") : "");
  if (!next || next === suggestedPatch) return;
  if (patchEl.value && patchEl.value !== suggestedPatch) return;
  suggestedPatch = next;
  patchEl.value = next;
}

/** Empty stage: no recorded scene is playing. */
function showBlank() {
  playing?.stop();
  typing?.stop();
  stopPatch?.();
  liveAbort?.abort();
  renderer?.dispose();
  renderer = newRenderer(true);
  promptEl.textContent = "";
  badge.textContent = "";
  raw.textContent = "";
  current = "";
  patchDirty = false;
  suggestedPatch = "";
  patchEl.value = "";
}

function play() {
  const entry = recordings.find((r) => r.name === sceneSelect.value);
  if (!entry) {
    showBlank();
    return;
  }
  playing?.stop();
  typing?.stop();
  stopPatch?.();
  liveAbort?.abort();
  renderer?.dispose();
  promptEl.textContent = entry.rec.prompt;
  badge.textContent = entry.name.startsWith("dev-") ? "dev sample (hand-written)" : entry.rec.model;
  patchDirty = false;
  suggestedPatch = "";
  patchEl.value = "";
  renderer = newRenderer();
  raw.textContent = "";
  const t = startTyping(renderer, (text) => {
    current = text;
    offerPatch(text, entry.name, true);
  });
  playing = replay(
    entry.rec,
    (text, isStreaming) => {
      current = text;
      offerPatch(text, entry.name, !isStreaming);
      if (isStreaming) t.push(text);
      else t.end();
    },
    Number(speedSelect.value) || DEFAULT_SPEED,
  );
}

/** Stream the patch box's statements (shown growing in the Stream panel), then merge them. */
function applyPatchBox() {
  const patch = patchEl.value.trim();
  const r = renderer;
  if (!patch || !r) return;
  playing?.stop();
  typing?.stop();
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

// ─── Live mode: stream a real model through the proxy (server/proxy.ts) ───

/** The live conversation so far, so follow-ups ("make the fan blades red") have context. */
const history: { role: "user" | "assistant"; content: string }[] = [];
let liveAbort: AbortController | null = null;

/** Drop the scene on screen. The shared canvas goes with the renderer, so nothing of it remains. */
function blankStage() {
  playing?.stop();
  typing?.stop();
  stopPatch?.();
  renderer?.dispose();
  stage.replaceChildren();
  renderer = newRenderer(true);
  current = "";
  patchDirty = false;
  suggestedPatch = "";
  patchEl.value = "";
}

async function ask(prompt: string) {
  liveAbort?.abort();
  const abort = (liveAbort = new AbortController());
  // Every ask, including a follow-up, starts from an empty sheet. `history` is kept and sent
  // below, so the model still knows what the previous scene was.
  blankStage();
  const r = renderer!;
  promptEl.textContent = prompt;
  badge.textContent = "live…";
  // Clear the previous scene's program so the panel never shows stale text under a new prompt.
  raw.textContent = "// sending…";
  let text = "";
  // Live: the panel types for display only; the scene is drawn from the raw stream below, so it
  // never waits for the typing.
  const t = startTyping(null);
  // Redraw at most once a frame-ish (LIVE_SCENE_MS), with all the text received so far.
  let sceneTimer: ReturnType<typeof setTimeout> | null = null;
  let drawnAt = 0;
  const drawLive = () => {
    sceneTimer = null;
    drawnAt = Date.now();
    if (!abort.signal.aborted) r.update(text, true);
  };
  const scheduleLive = () => {
    if (sceneTimer) return;
    const wait = drawnAt + LIVE_SCENE_MS - Date.now();
    if (wait <= 0) drawLive();
    else sceneTimer = setTimeout(drawLive, wait);
  };
  const stopLive = () => {
    if (sceneTimer) clearTimeout(sceneTimer);
    sceneTimer = null;
  };
  // The model thinks silently before it writes (it can be minutes on a big model at high effort),
  // so tick a timer in the badge and the stream panel until the first chunk arrives.
  const started = Date.now();
  let model = "model";
  const waiting = setInterval(() => {
    const s = Math.round((Date.now() - started) / 1000);
    badge.textContent = `${model} thinking ${s}s`;
    raw.textContent = `// ${model} is thinking (${s}s). The program streams in once it starts writing.`;
  }, 1000);
  try {
    const res = await fetch("/api/generate", {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ prompt, history }),
      signal: abort.signal,
    });
    if (!res.ok || !res.body) throw new Error(`proxy answered ${res.status}`);
    model = res.headers.get("x-model") ?? "live";
    const decoder = new TextDecoder();
    const reader = res.body.getReader();
    for (;;) {
      const { done, value } = await reader.read();
      if (done) break;
      if (!text) {
        clearInterval(waiting);
        badge.textContent = model;
      }
      text += decoder.decode(value, { stream: true });
      // Typed into the panel a few letters a frame; the scene draws from the raw text at once.
      t.push(text);
      scheduleLive();
    }
    stopLive();
    // An empty reply means the proxy hit an API error after accepting; it logs the reason.
    if (!text) throw new Error("the model sent nothing back; see the proxy terminal for why");
    // Always draw the final text, right away; the panel finishes typing on its own.
    r.update(text, false);
    t.end();
    current = text;
    offerPatch(text, "", true);
    history.push({ role: "user", content: prompt }, { role: "assistant", content: text });
    const savedName = res.headers.get("x-recording");
    if (savedName) await addSavedScene(savedName);
  } catch (error) {
    stopLive();
    if (abort.signal.aborted) return;
    t.stop();
    badge.textContent = "live mode unavailable";
    raw.textContent = `${text}\n\n// ${String(error)}\n// Start the proxy: pnpm --filter threejs-showcase proxy`;
  } finally {
    clearInterval(waiting);
  }
}

$<HTMLFormElement>("live").addEventListener("submit", (e) => {
  e.preventDefault();
  const input = $<HTMLInputElement>("ask");
  const prompt = input.value.trim();
  if (prompt) void ask(prompt);
});

sceneSelect.addEventListener("change", () => {
  if (suppressSceneChange) return;
  history.length = 0;
  play();
});
$("apply-patch").addEventListener("click", applyPatchBox);
patchEl.addEventListener("input", () => {
  patchDirty = true;
});
$("replay").addEventListener("click", () => {
  history.length = 0;
  play();
});

const codeButton = $<HTMLButtonElement>("code");
const drawer = $("drawer");
function setProgramOpen(open: boolean) {
  drawer.hidden = !open;
  codeButton.setAttribute("aria-expanded", String(open));
}
codeButton.addEventListener("click", () => setProgramOpen(drawer.hidden));

function setPresent(on: boolean) {
  document.body.classList.toggle("is-present", on);
  $("exit-present").hidden = !on;
  // Leave focus on the hidden dock button, so the corner control stays invisible until hovered.
  if (on && document.activeElement instanceof HTMLElement) document.activeElement.blur();
}
$("present").addEventListener("click", () => setPresent(true));
$("exit-present").addEventListener("click", () => setPresent(false));

document.addEventListener("keydown", (event) => {
  const typing = event.target instanceof HTMLElement && event.target.closest("input, textarea");
  if (event.key === "Escape") {
    setPresent(false);
    return;
  }
  if (typing || event.metaKey || event.ctrlKey || event.altKey) return;
  if (event.key === "f" || event.key === "F") {
    setPresent(!document.body.classList.contains("is-present"));
  }
  if (event.key === "r" || event.key === "R") {
    history.length = 0;
    play();
  }
});

let suppressSceneChange = false;

/** Pull one saved live render into the Scene menu. Selecting it does not replay it. */
async function addSavedScene(name: string, select = true) {
  if (!recordings.some((entry) => entry.name === name)) {
    const res = await fetch(`/api/recordings/${encodeURIComponent(name)}`, { cache: "no-store" });
    if (!res.ok) return;
    const rec = (await res.json()) as Recording;
    if (!rec || !Array.isArray(rec.chunks)) return;
    recordings.push({ name, rec });
    sceneSelect.append(new Option(rec.title || name, name));
  }
  if (select) {
    suppressSceneChange = true;
    sceneSelect.value = name;
    suppressSceneChange = false;
  }
}

/** Scenes saved by earlier asks. A missing list just means none yet, or the proxy is down. */
async function loadSavedScenes() {
  try {
    const res = await fetch("/api/recordings", { cache: "no-store" });
    if (!res.ok) return;
    const names = (await res.json()) as unknown;
    if (!Array.isArray(names)) return;
    for (const name of names) {
      if (typeof name === "string") await addSavedScene(name, false);
    }
  } catch {
    // The bundled scenes still play when the proxy is not running.
  }
}

void loadSavedScenes();
showBlank();
