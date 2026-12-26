// Tests for the standard functions, called from a program as a model writes them.
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { threeLibrary } from "../libraries/threeLibrary";
import { mount, type Harness } from "./helpers";

let h: Harness;
beforeEach(() => {
  h = mount(threeLibrary);
  h.update(`$list = ["a", "b", "c"]
$empty = null
$task = {id: 1, text: "Milk", done: false}
root = Text("" + $list + $empty + $task)`);
});
afterEach(() => {
  h.dispose();
  vi.restoreAllMocks();
  vi.useRealTimers();
});
const read = (expression: string) => h.renderer.read(expression);

describe("lists", () => {
  it("@Range counts from 0 and has a limit", () => {
    expect(read("@Range(3)")).toEqual([0, 1, 2]);
    expect(read("@Range(0)")).toEqual([]);
    expect(read("@Range(-2)")).toEqual([]);
    expect((read("@Range(1000000000)") as unknown[]).length).toBe(10_000);
  });

  it("@Concat joins lists, adds single items and takes null for an empty list", () => {
    expect(read('@Concat($list, ["d"])')).toEqual(["a", "b", "c", "d"]);
    expect(read('@Concat($list, "d")')).toEqual(["a", "b", "c", "d"]);
    expect(read("@Concat($empty, $task)")).toEqual([{ id: 1, text: "Milk", done: false }]);
    expect(read("@Concat($empty, $empty)")).toEqual([]);
  });

  it("@Replace changes one item, and nothing when the index is outside", () => {
    expect(read('@Replace($list, 1, "X")')).toEqual(["a", "X", "c"]);
    expect(read('@Replace($list, 7, "X")')).toEqual(["a", "b", "c"]);
    expect(read("@Replace($list, 0, null)")).toEqual([null, "b", "c"]);
    expect(read("$list")).toEqual(["a", "b", "c"]);
  });

  it("@Slice cuts lists and text", () => {
    expect(read("@Slice($list, 1)")).toEqual(["b", "c"]);
    expect(read("@Slice($list, 0, 2)")).toEqual(["a", "b"]);
    expect(read('@Slice("hello", 1, -1)')).toBe("ell");
    expect(read("@Slice($empty, 1)")).toEqual([]);
  });

  it("@Includes looks in lists and text", () => {
    expect(read('@Includes($list, "b")')).toBe(true);
    expect(read('@Includes(["5"], 5)')).toBe(true);
    expect(read('@Includes("Hello", "ell")')).toBe(true);
    expect(read('@Includes($empty, "b")')).toBe(false);
  });

  it("@Shuffle keeps every item and leaves the original alone", () => {
    const out = read("@Shuffle(@Range(50))") as number[];
    expect(out).not.toEqual(read("@Range(50)"));
    expect([...out].sort((a, b) => a - b)).toEqual(read("@Range(50)"));
    expect(read("@Shuffle($empty)")).toEqual([]);
  });

  it("@Merge changes a field and keeps the others", () => {
    expect(read("@Merge($task, {done: !$task.done})")).toEqual({ id: 1, text: "Milk", done: true });
    expect(read("$task.done")).toBe(false);
  });
});

describe("text, chance, time and numbers", () => {
  it("@Split and @Join are each other's opposite", () => {
    expect(read('@Split("a, b", ", ")')).toEqual(["a", "b"]);
    expect(read('@Split("hé👍🏽".length > 0 ? "ab👍" : "", "")')).toEqual(["a", "b", "👍"]);
    expect(read('@Join($list, "-")')).toBe("a-b-c");
    expect(read('@Join($empty, "-")')).toBe("");
  });

  it("@Lower compares what someone typed", () => {
    expect(read('@Lower("  New Delhi ") == "new delhi"')).toBe(true);
  });

  it("@Random stays within both ends and reaches them", () => {
    const seen = new Set(Array.from({ length: 200 }, () => read("@Random(1, 3)")));
    expect([...seen].sort()).toEqual([1, 2, 3]);
    expect(read("@Random(4, 4)")).toBe(4);
  });

  it("@Now gives the local date and time", () => {
    vi.useFakeTimers({ now: new Date(2026, 0, 31, 9, 5, 7) });
    expect(read("@Now()")).toEqual({
      date: "2026-01-31",
      weekday: "Saturday",
      hour: 9,
      minute: 5,
      second: 7,
      seconds: new Date(2026, 0, 31, 9, 5, 7).getTime() / 1000,
    });
    expect(read("@Now().date")).toBe("2026-01-31");
  });

  it("numbers never become Infinity or NaN", () => {
    expect(read("@Pow(2, 10)")).toBe(1024);
    expect(read("@Pow(0, -1)")).toBe(0);
    expect(read("@Sqrt(-4)")).toBe(0);
    expect(read("@Round(@Sin(30), 3)")).toBe(0.5);
    expect(read("@Round(@Cos(60), 3)")).toBe(0.5);
  });
});
