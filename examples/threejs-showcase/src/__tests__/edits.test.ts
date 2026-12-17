import { afterEach, describe, expect, it, vi } from "vitest";
import { applyPatch, demoTools, streamPatch, suggestPatch } from "../edits";

afterEach(() => vi.useRealTimers());

const program = `root = Stack([a, b])
a = Text("one")
b = Text("two")`;

describe("applyPatch", () => {
  it("replaces the patched statement and keeps the rest", () => {
    const merged = applyPatch(program, 'b = Text("TWO")');
    expect(merged).toContain('a = Text("one")');
    expect(merged).toContain('b = Text("TWO")');
    expect(merged).not.toContain('"two"');
  });

  it("streamPatch shows the patch growing and merges once, at the end", () => {
    vi.useFakeTimers();
    const texts: string[] = [];
    const merged = vi.fn();
    streamPatch(program, 'b = Text("TWO")', (t) => texts.push(t), merged);
    vi.advanceTimersByTime(60);
    expect(merged).not.toHaveBeenCalled();
    vi.advanceTimersByTime(1000);
    expect(merged).toHaveBeenCalledTimes(1);
    expect(merged.mock.calls[0]![0]).toContain('b = Text("TWO")');
    expect(texts.at(-1)).toBe('b = Text("TWO")');
  });
});

describe("suggestPatch", () => {
  const program = `root = Stack([cup, caption])
cup = Cyl(0.4, 0.5, [0, 0, 0], "steel")
caption = Text("steel")`;

  it("changes one part's material and leaves captions alone", () => {
    expect(suggestPatch(program, "fallback")).toBe('cup = Cyl(0.4, 0.5, [0, 0, 0], "copper")');
  });

  it("uses the fallback when nothing in the program can change colour", () => {
    expect(suggestPatch('root = Text("hi")', 'caseRing = Cyl(1, "gold")')).toBe(
      'caseRing = Cyl(1, "gold")',
    );
  });

  it("still merges through the existing patch path", () => {
    const patch = suggestPatch(program, "");
    const merged = applyPatch(program, patch);
    expect(merged).toContain('"copper"');
    expect(merged).toContain('caption = Text("steel")');
  });
});

describe("demoTools", () => {
  it("part_specs answers after 600 ms; save_note echoes", async () => {
    vi.useFakeTimers();
    const rows = demoTools.part_specs();
    await vi.advanceTimersByTimeAsync(599);
    let done = false;
    void rows.then(() => (done = true));
    await Promise.resolve();
    expect(done).toBe(false);
    await vi.advanceTimersByTimeAsync(1);
    expect((await rows).rows).toHaveLength(3);
    const saved = demoTools.save_note({ text: "hi" });
    await vi.advanceTimersByTimeAsync(200);
    expect(await saved).toEqual({ saved: true, text: "hi" });
  });
});
