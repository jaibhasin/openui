// Every recording in recordings/ must render with threeLibrary without errors, streamed chunk by
// chunk as the page replays it. dev-coverage is the one exception: its unknown `Sparkline` is the
// error-recovery demo, so that error (and only that one) is expected there.
import { createNoopBackend, createRenderer, threeLibrary } from "@openuidev/threejs-lang";
import { afterEach, describe, expect, it, vi } from "vitest";
import { replay, type Recording } from "../replay";
import { createTypewriter } from "../typewriter";

const recordings = Object.entries(
  import.meta.glob<Recording>("../../recordings/*.json", { eager: true, import: "default" }),
).map(
  ([path, rec]) =>
    [
      path
        .split("/")
        .pop()!
        .replace(/\.json$/, ""),
      rec,
    ] as const,
);

const expected: Record<string, RegExp[]> = { "dev-coverage": [/Sparkline/] };

describe("recordings", () => {
  it("finds the recordings", () => {
    expect(recordings.length).toBeGreaterThan(0);
  });

  it.each(recordings)("%s streams and renders without unexpected errors", (name, rec) => {
    const container = document.createElement("div");
    document.body.appendChild(container);
    const messages = new Set<string>();
    const r = createRenderer(container, {
      library: threeLibrary,
      gpu: createNoopBackend(),
      fontUrl: null,
      onError: (errors) => errors.forEach((e) => messages.add(e.message)),
    });
    let text = "";
    for (const chunk of rec.chunks) r.update((text += chunk.text), true);
    r.update(text, false);

    const allowed = expected[name] ?? [];
    const unexpected = [...messages].filter((m) => !allowed.some((re) => re.test(m)));
    expect(unexpected).toEqual([]);
    for (const re of allowed) expect([...messages].some((m) => re.test(m))).toBe(true);
    expect(container.querySelector(".openui-three-root")!.children.length).toBeGreaterThan(0);

    r.dispose();
    container.remove();
  });
});

// The page's own path for the watch: replay at the default 5×, typed out by the typewriter, the
// scene redrawn a few times a second, ending on the whole program.
describe("mechanical-watch replay at 5×", () => {
  afterEach(() => vi.useRealTimers());

  it("types smoothly, throttles scene renders, and ends on the full program", () => {
    vi.useFakeTimers();
    const rec = recordings.find(([name]) => name === "mechanical-watch")![1];
    const full = rec.chunks.map((c) => c.text).join("");
    const container = document.createElement("div");
    document.body.appendChild(container);
    const messages: string[] = [];
    const r = createRenderer(container, {
      library: threeLibrary,
      gpu: createNoopBackend(),
      fontUrl: null,
      onError: (errors) => errors.forEach((e) => messages.push(e.message)),
    });
    const texts: string[] = [];
    const renders: [string, boolean][] = [];
    let clock = 0;
    const tw = createTypewriter({
      onText: (t) => texts.push(t),
      onRender: (t, streaming) => {
        renders.push([t, streaming]);
        r.update(t, streaming);
      },
      // 60 frames a second on the fake clock.
      frame: (cb) => {
        const id = setTimeout(() => cb((clock += 16)), 16);
        return () => clearTimeout(id);
      },
    });
    replay(rec, (text, streaming) => (streaming ? tw.push(text) : tw.end()), 5);

    const seconds = rec.chunks.at(-1)!.t / 5 / 1000;
    vi.advanceTimersByTime(seconds * 1000 + 2000);

    expect(renders.at(-1)).toEqual([full, false]);
    // About 4 scene renders a second, not one per chunk (the watch has hundreds).
    expect(renders.length).toBeLessThanOrEqual(Math.ceil(seconds * 4) + 4);
    expect(renders.length).toBeGreaterThan(seconds * 2);
    expect(rec.chunks.length).toBeGreaterThan(renders.length * 5);
    // The panel grows a little each frame, never in big blocks, and ends on the whole program.
    expect(texts.at(-1)).toBe(full);
    const steps = texts.slice(1).map((t, i) => t.length - texts[i]!.length);
    expect(Math.max(...steps)).toBeLessThan(Math.max(...rec.chunks.map((c) => c.text.length)) * 2);
    expect(texts.length).toBeGreaterThan(seconds * 40);
    // It finishes close to the replay's own length, so the scene keeps pace with the recording.
    expect(clock).toBeLessThan(seconds * 1000 + 1000);
    expect(messages).toEqual([]);
    expect(container.querySelector(".openui-three-root")!.children.length).toBeGreaterThan(0);

    r.dispose();
    container.remove();
  });
});
