// Tests for tweens: exact end values, one onDone, and the reduced-motion shortcut.
import { afterEach, describe, expect, it, vi } from "vitest";
import { createFrameLoop } from "../loop/frameLoop";
import { easeOutCubic, prefersReducedMotion, tween } from "../loop/tween";
import { fakeRaf, stubReducedMotion } from "./helpers";

afterEach(() => {
  // jsdom has no matchMedia; remove any stub a test installed.
  delete (window as { matchMedia?: unknown }).matchMedia;
});

describe("tween", () => {
  it("reaches `to` exactly at `ms` and calls onDone once", () => {
    const f = fakeRaf();
    const loop = createFrameLoop(f.raf);
    const values: number[] = [];
    const done = vi.fn();
    tween(loop, { from: 0, to: 10, ms: 100, onUpdate: (v) => values.push(v), onDone: done });
    for (let i = 0; i < 20 && f.pending(); i++) f.step(25);
    expect(values.at(-1)).toBe(10);
    expect(values.every((v) => v >= 0 && v <= 10)).toBe(true);
    expect(done).toHaveBeenCalledTimes(1);
    expect(f.pending()).toBe(0);
  });

  it("jumps to the end under reduced motion", () => {
    stubReducedMotion(true);
    const f = fakeRaf();
    const loop = createFrameLoop(f.raf);
    const update = vi.fn();
    const done = vi.fn();
    tween(loop, { from: 0, to: 5, ms: 250, onUpdate: update, onDone: done });
    expect(update).toHaveBeenCalledWith(5);
    expect(done).toHaveBeenCalledTimes(1);
  });

  it("can be cancelled", () => {
    const f = fakeRaf();
    const loop = createFrameLoop(f.raf);
    const done = vi.fn();
    const cancel = tween(loop, { from: 0, to: 1, ms: 100, onUpdate: () => {}, onDone: done });
    f.step(10);
    cancel();
    for (let i = 0; i < 20 && f.pending(); i++) f.step(25);
    expect(done).not.toHaveBeenCalled();
  });

  it("easeOutCubic maps 0→0 and 1→1", () => {
    expect(easeOutCubic(0)).toBe(0);
    expect(easeOutCubic(1)).toBe(1);
    expect(easeOutCubic(0.5)).toBeGreaterThan(0.5);
  });

  it("prefersReducedMotion is false without matchMedia", () => {
    expect(prefersReducedMotion()).toBe(false);
  });
});
