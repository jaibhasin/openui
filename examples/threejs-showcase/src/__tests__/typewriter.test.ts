// Tests for the typewriter: smooth letter-by-letter typing and throttled scene renders.
import { describe, expect, it, vi } from "vitest";
import { createTypewriter, type TypewriterOptions } from "../typewriter";

/** A manual frame clock: `step(ms)` runs the queued frame callback `ms` later. */
function frames() {
  let now = 0;
  let queued: ((now: number) => void) | null = null;
  return {
    frame: ((cb) => {
      queued = cb;
      return () => (queued = null);
    }) as NonNullable<TypewriterOptions["frame"]>,
    step(ms = 16) {
      now += ms;
      const cb = queued;
      queued = null;
      cb?.(now);
    },
    pending: () => queued !== null,
  };
}

function setup(options: Partial<TypewriterOptions> = {}) {
  const clock = frames();
  const texts: string[] = [];
  const renders: [string, boolean][] = [];
  const tw = createTypewriter({
    onText: (t) => texts.push(t),
    onRender: (t, s) => renders.push([t, s]),
    frame: clock.frame,
    ...options,
  });
  return { clock, texts, renders, tw };
}

describe("createTypewriter", () => {
  it("types a big chunk out over several frames, as growing prefixes", () => {
    const { clock, texts, tw } = setup();
    const chunk = 'root = Figure("Watch", [case, dial, hands])\n';
    tw.push(chunk);
    clock.step();
    expect(texts.at(-1)!.length).toBeGreaterThan(0);
    expect(texts.at(-1)!.length).toBeLessThan(chunk.length);
    for (let i = 0; i < 60; i++) clock.step();
    expect(texts.at(-1)).toBe(chunk);
    expect(texts.length).toBeGreaterThan(5);
    for (let i = 1; i < texts.length; i++) {
      expect(texts[i]!.startsWith(texts[i - 1]!)).toBe(true);
      // Small steps: never more than a handful of letters a frame for one chunk.
      expect(texts[i]!.length - texts[i - 1]!.length).toBeLessThanOrEqual(8);
    }
  });

  it("never types ahead of what has arrived", () => {
    const { clock, texts, tw } = setup();
    tw.push("abc");
    for (let i = 0; i < 20; i++) clock.step();
    expect(texts.at(-1)).toBe("abc");
    tw.push("abcdef");
    for (let i = 0; i < 20; i++) clock.step();
    expect(texts.at(-1)).toBe("abcdef");
  });

  it("renders the scene at most every renderEveryMs while streaming, with the typed text", () => {
    const { clock, texts, renders, tw } = setup({ renderEveryMs: 250 });
    const full = "x".repeat(2000);
    // Text arrives in small pieces every frame for two seconds.
    for (let i = 1; i <= 125; i++) {
      tw.push(full.slice(0, i * 16));
      clock.step(16);
    }
    expect(renders.length).toBeGreaterThanOrEqual(6);
    expect(renders.length).toBeLessThanOrEqual(9);
    // Each render is text that was typed (shown in the panel), not text still to come.
    for (const [text, streaming] of renders) {
      expect(streaming).toBe(true);
      expect(texts).toContain(text);
    }
  });

  it("ends with the whole text and isStreaming=false, once typing catches up", () => {
    const { clock, texts, renders, tw } = setup();
    const full = 'a = Box([1, 1, 1])\nb = Label(a, "case")';
    tw.push(full);
    tw.end();
    clock.step();
    expect(renders.some(([, s]) => s === false)).toBe(false);
    for (let i = 0; i < 100 && clock.pending(); i++) clock.step();
    expect(texts.at(-1)).toBe(full);
    expect(renders.at(-1)).toEqual([full, false]);
    expect(renders.filter(([, s]) => s === false)).toHaveLength(1);
    expect(clock.pending()).toBe(false);
  });

  it("stop() ends all callbacks", () => {
    const { clock, texts, renders, tw } = setup();
    tw.push("hello world, this is a stream");
    clock.step();
    const n = texts.length;
    const m = renders.length;
    tw.stop();
    tw.end();
    for (let i = 0; i < 20; i++) clock.step();
    expect(texts.length).toBe(n);
    expect(renders.length).toBe(m);
  });

  it("uses requestAnimationFrame by default", () => {
    vi.useFakeTimers();
    try {
      const onRender = vi.fn();
      const tw = createTypewriter({ onText: () => {}, onRender });
      tw.push("abc");
      tw.end();
      vi.advanceTimersByTime(500);
      expect(onRender).toHaveBeenLastCalledWith("abc", false);
    } finally {
      vi.useRealTimers();
    }
  });
});
