// Tests for stream replay timing.
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { replay, type Recording } from "../replay";

const rec: Recording = {
  title: "t",
  prompt: "p",
  model: "m",
  chunks: [
    { t: 0, text: "root = " },
    { t: 100, text: "Figure(" },
    { t: 250, text: '"x", [])' },
  ],
};

beforeEach(() => vi.useFakeTimers());
afterEach(() => vi.useRealTimers());

describe("replay", () => {
  it("feeds growing prefixes at the recorded times", () => {
    const onChunk = vi.fn();
    replay(rec, onChunk);
    vi.advanceTimersByTime(0);
    expect(onChunk).toHaveBeenLastCalledWith("root = ", true);
    vi.advanceTimersByTime(99);
    expect(onChunk).toHaveBeenCalledTimes(1);
    vi.advanceTimersByTime(1);
    expect(onChunk).toHaveBeenLastCalledWith("root = Figure(", true);
  });

  it("ends with the full text and isStreaming=false", () => {
    const onChunk = vi.fn();
    replay(rec, onChunk, 2);
    vi.advanceTimersByTime(125);
    expect(onChunk.mock.calls.at(-1)).toEqual(['root = Figure("x", [])', false]);
    const streamingCalls = onChunk.mock.calls.filter((c) => c[1] === true);
    expect(streamingCalls.at(-1)![0]).toBe('root = Figure("x", [])');
  });

  it("stop() prevents further calls", () => {
    const onChunk = vi.fn();
    const r = replay(rec, onChunk);
    vi.advanceTimersByTime(0);
    r.stop();
    vi.advanceTimersByTime(1000);
    expect(onChunk).toHaveBeenCalledTimes(1);
  });
});
