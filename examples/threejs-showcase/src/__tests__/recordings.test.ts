// Every recording in recordings/ must render with threeLibrary without errors, streamed chunk by
// chunk as the page replays it. dev-coverage is the one exception: its unknown `Sparkline` is the
// error-recovery demo, so that error (and only that one) is expected there.
import { createNoopBackend, createRenderer, threeLibrary } from "@openuidev/threejs-lang";
import { describe, expect, it } from "vitest";
import type { Recording } from "../replay";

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
