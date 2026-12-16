// Tests for the on-demand frame loop: it schedules frames only when something asked for one.
import { describe, expect, it } from "vitest";
import { createFrameLoop } from "../loop/frameLoop";
import { fakeRaf } from "./helpers";

describe("frameLoop", () => {
  it("schedules nothing while idle", () => {
    const f = fakeRaf();
    createFrameLoop(f.raf);
    expect(f.pending()).toBe(0);
  });

  it("invalidate schedules exactly one frame", () => {
    const f = fakeRaf();
    const loop = createFrameLoop(f.raf);
    let frames = 0;
    loop.onFrame(() => frames++);
    loop.invalidate();
    loop.invalidate();
    expect(f.pending()).toBe(1);
    f.step();
    expect(frames).toBe(1);
    expect(f.pending()).toBe(0);
  });

  it("an animate fn returning false stops the scheduling", () => {
    const f = fakeRaf();
    const loop = createFrameLoop(f.raf);
    let calls = 0;
    loop.animate(() => ++calls < 3);
    for (let i = 0; i < 10 && f.pending(); i++) f.step();
    expect(calls).toBe(3);
    expect(f.pending()).toBe(0);
  });

  it("passes the elapsed time to animate callbacks", () => {
    const f = fakeRaf();
    const loop = createFrameLoop(f.raf);
    const dts: number[] = [];
    loop.animate((dt) => (dts.push(dt), dts.length < 3));
    f.step(16);
    f.step(20);
    f.step(10);
    expect(dts.slice(1)).toEqual([20, 10]);
  });

  it("the returned stop function removes an animate callback", () => {
    const f = fakeRaf();
    const loop = createFrameLoop(f.raf);
    let calls = 0;
    const stop = loop.animate(() => (calls++, true));
    f.step();
    stop();
    f.step();
    f.step();
    expect(calls).toBe(1);
  });
});
