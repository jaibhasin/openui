/**
 * The showcase page: pick a recorded scene, replay it into the renderer, watch the raw stream.
 *
 * Recordings are real model output captured by scripts/record.ts (the dev sample is the one
 * hand-written exception, marked as such until real recordings replace it).
 */
import { createRenderer, threeLibrary, type ThreeRenderer } from "@openuidev/threejs-lang";
import { demoTools } from "./edits";
import { SCENE_MODELS, modelLabel, sceneModel, type SceneModelId } from "./models";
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
const stage = $("stage");
const raw = $("raw");
const promptEl = $("prompt");
const badge = $("badge");
const scenesList = $("scenes-list");
const scenesButton = $<HTMLButtonElement>("scenes");
const scenesPanel = $("scenes-panel");
const modelButton = $<HTMLButtonElement>("model-btn");
const modelMenu = $("model-menu");

let renderer: ThreeRenderer | null = null;
let playing: { stop(): void } | null = null;
/** Types the stream in progress into the Stream panel and the scene (see typewriter.ts). */
let typing: Typewriter | null = null;
/** The scene on the stage, when it came from a recording. */
let selectedName = "";
/** Replays stay at 5×. The speed menu is gone. */
const DEFAULT_SPEED = 5;
let selectedModel: SceneModelId = "claude-sonnet-5-5";
/** Live mode: the shortest gap between two scene redraws from the raw stream (a light throttle). */
const LIVE_SCENE_MS = 50;
/** The full program on screen (the recording once replayed, or the latest live reply). */
let current = "";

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

/** Empty stage: no recorded scene is playing. */
function showBlank() {
  playing?.stop();
  typing?.stop();
  liveAbort?.abort();
  renderer?.dispose();
  renderer = newRenderer(true);
  promptEl.textContent = "";
  badge.textContent = "";
  raw.textContent = "";
  current = "";
  selectedName = "";
  renderScenes();
}

function play(name = selectedName) {
  const entry = recordings.find((r) => r.name === name);
  if (!entry) {
    showBlank();
    return;
  }
  selectedName = name;
  playing?.stop();
  typing?.stop();
  liveAbort?.abort();
  renderer?.dispose();
  promptEl.textContent = entry.rec.prompt;
  badge.textContent = entry.name.startsWith("dev-") ? "dev sample" : modelLabel(entry.rec.model);
  renderer = newRenderer();
  raw.textContent = "";
  const t = startTyping(renderer, (text) => {
    current = text;
  });
  playing = replay(
    entry.rec,
    (text, isStreaming) => {
      current = text;
      if (isStreaming) t.push(text);
      else t.end();
    },
    DEFAULT_SPEED,
  );
  renderScenes();
}

// ─── Live mode: stream a real model through the proxy (server/proxy.ts) ───

/** The live conversation so far, so follow-ups ("make the fan blades red") have context. */
const history: { role: "user" | "assistant"; content: string }[] = [];
let liveAbort: AbortController | null = null;

/** Drop the scene on screen. The shared canvas goes with the renderer, so nothing of it remains. */
function blankStage() {
  playing?.stop();
  typing?.stop();
  renderer?.dispose();
  stage.replaceChildren();
  renderer = newRenderer(true);
  current = "";
  selectedName = "";
  renderScenes();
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
  let model = modelLabel(selectedModel);
  const waiting = setInterval(() => {
    const s = Math.round((Date.now() - started) / 1000);
    badge.textContent = `${model} thinking ${s}s`;
    raw.textContent = `// ${model} is thinking (${s}s). The program streams in once it starts writing.`;
  }, 1000);
  try {
    const res = await fetch("/api/generate", {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ prompt, history, model: selectedModel }),
      signal: abort.signal,
    });
    if (!res.ok || !res.body) throw new Error(`proxy answered ${res.status}`);
    model = modelLabel(res.headers.get("x-model") ?? selectedModel);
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

$("replay").addEventListener("click", () => {
  history.length = 0;
  play();
  setOpen(scenesButton, scenesPanel, false);
});

scenesButton.addEventListener("click", () => {
  setOpen(modelButton, modelMenu, false);
  setOpen(scenesButton, scenesPanel, scenesPanel.hidden);
});

scenesList.addEventListener("click", (event) => {
  const item = (event.target as HTMLElement).closest<HTMLButtonElement>("[data-name]");
  if (!item) return;
  history.length = 0;
  play(item.dataset.name);
  setOpen(scenesButton, scenesPanel, false);
});

modelButton.addEventListener("click", () => {
  setOpen(scenesButton, scenesPanel, false);
  setOpen(modelButton, modelMenu, modelMenu.hidden);
});

modelMenu.addEventListener("click", (event) => {
  const item = (event.target as HTMLElement).closest<HTMLButtonElement>("[data-model]");
  const id = item?.dataset.model;
  if (!id || !sceneModel(id)) return;
  setModel(id as SceneModelId);
  setOpen(modelButton, modelMenu, false);
});

document.addEventListener("click", (event) => {
  const target = event.target as Node;
  if (!scenesButton.contains(target) && !scenesPanel.contains(target)) {
    setOpen(scenesButton, scenesPanel, false);
  }
  if (!modelButton.contains(target) && !modelMenu.contains(target)) {
    setOpen(modelButton, modelMenu, false);
  }
});

const drawer = $("drawer");
const programMin = $<HTMLButtonElement>("program-min");
const programLine = $("program-line");

function syncProgramLine() {
  const lines = (raw.textContent ?? "")
    .split("\n")
    .map((line) => line.trim())
    .filter((line) => line.length > 0);
  programLine.textContent = lines.at(-1) || "Waiting for a stream";
}
new MutationObserver(syncProgramLine).observe(raw, {
  childList: true,
  characterData: true,
  subtree: true,
});

function setProgramMinimized(minimized: boolean) {
  drawer.classList.toggle("is-min", minimized);
  programMin.setAttribute("aria-expanded", String(!minimized));
  programMin.setAttribute("aria-label", minimized ? "Expand program" : "Minimize program");
}
programMin.addEventListener("click", (event) => {
  event.stopPropagation();
  setProgramMinimized(!drawer.classList.contains("is-min"));
});
drawer.addEventListener("click", () => {
  if (drawer.classList.contains("is-min")) setProgramMinimized(false);
});

document.addEventListener("keydown", (event) => {
  const typing = event.target instanceof HTMLElement && event.target.closest("input, textarea");
  if (event.key === "Escape") {
    if (!scenesPanel.hidden || !modelMenu.hidden) {
      setOpen(scenesButton, scenesPanel, false);
      setOpen(modelButton, modelMenu, false);
      return;
    }
    if (!drawer.classList.contains("is-min")) setProgramMinimized(true);
    return;
  }
  if (typing || event.metaKey || event.ctrlKey || event.altKey) return;
  if (event.key === "r" || event.key === "R") {
    history.length = 0;
    play();
  }
});

/** Pull one saved live render into the past-scenes list. Selecting it does not replay it. */
async function addSavedScene(name: string, select = true) {
  if (!recordings.some((entry) => entry.name === name)) {
    const res = await fetch(`/api/recordings/${encodeURIComponent(name)}`, { cache: "no-store" });
    if (!res.ok) return;
    const rec = (await res.json()) as Recording;
    if (!rec || !Array.isArray(rec.chunks)) return;
    recordings.push({ name, rec });
  }
  if (select) selectedName = name;
  renderScenes();
}

function setOpen(button: HTMLButtonElement, panel: HTMLElement, open: boolean) {
  panel.hidden = !open;
  button.setAttribute("aria-expanded", String(open));
}

function setModel(id: SceneModelId) {
  selectedModel = id;
  $("model-label").textContent = modelLabel(id);
  for (const option of modelMenu.querySelectorAll<HTMLButtonElement>("[data-model]")) {
    option.setAttribute("aria-selected", String(option.dataset.model === id));
  }
}

/** Newest saved replies first, then the bundled samples. */
function orderedScenes() {
  return [...recordings].sort((a, b) => {
    const aSaved = /^\d{4}-/.test(a.name);
    const bSaved = /^\d{4}-/.test(b.name);
    if (aSaved !== bSaved) return aSaved ? -1 : 1;
    return aSaved ? b.name.localeCompare(a.name) : a.name.localeCompare(b.name);
  });
}

function renderScenes() {
  scenesList.replaceChildren();
  for (const { name, rec } of orderedScenes()) {
    const item = document.createElement("li");
    const button = document.createElement("button");
    button.type = "button";
    button.className = "scene-item";
    button.dataset.name = name;
    if (name === selectedName) button.setAttribute("aria-current", "true");
    const title = document.createElement("span");
    title.textContent = rec.title || name;
    const meta = document.createElement("small");
    meta.textContent = modelLabel(rec.model);
    button.append(title, meta);
    item.append(button);
    scenesList.append(item);
  }
}

function renderModels() {
  modelMenu.replaceChildren();
  let vendor = "";
  for (const model of SCENE_MODELS) {
    if (model.vendor !== vendor) {
      vendor = model.vendor;
      const group = document.createElement("li");
      group.className = "model-group";
      group.textContent = vendor === "anthropic" ? "Anthropic" : "OpenAI";
      modelMenu.append(group);
    }
    const item = document.createElement("li");
    const button = document.createElement("button");
    button.type = "button";
    button.className = "model-option";
    button.dataset.model = model.id;
    button.setAttribute("role", "option");
    const name = document.createElement("span");
    name.textContent = `${model.label} ${model.version}`;
    button.append(name);
    item.append(button);
    modelMenu.append(item);
  }
  setModel(selectedModel);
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

renderModels();
void loadSavedScenes();
showBlank();