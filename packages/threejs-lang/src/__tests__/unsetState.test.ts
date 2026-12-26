// Tests for the warning about a `$name` that is read but never gets a value.
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { createRenderer } from "../createRenderer";
import { createNoopBackend } from "../gpu/backend";
import { __resetSharedRendererForTests } from "../gpu/sharedRenderer";
import { createProgram, libraryFromOutline, outlineOf, standardFunctions } from "../headless";
import { threeLibrary } from "../libraries/threeLibrary";

const outlined = libraryFromOutline(
  JSON.parse(JSON.stringify(outlineOf(threeLibrary))),
  standardFunctions,
);
const game = `root = Stack([status, move])
$turns = 0
over = $turns >= 3
status = Text($over ? "The end" : "Turn " + $turns)
move = Button("Move", $over ? Action([]) : @Set($turns, $turns + 1))`;

const warningsOf = (program: string, initialState?: Record<string, unknown>) =>
  createProgram({ library: outlined, program, initialState }).problems.filter(
    ({ code }) => code === "unset-state",
  );

describe("a $name that nothing sets", () => {
  it("is reported once, with the statement and what was meant", () => {
    expect(warningsOf(game)).toEqual([
      {
        source: "parser",
        code: "unset-state",
        severity: "warning",
        statementId: "status",
        message: "$over is read, but nothing gives it a value. Did you mean over, without the $?",
      },
    ]);
    expect(warningsOf("root = Text($score)")).toMatchObject([
      { statementId: "root", hint: "Give it a starting value: $score = ..." },
    ]);
    expect(warningsOf("root = Text($b)\n$b = $a + 1")).toMatchObject([{ statementId: "$b" }]);
  });

  it.each([
    ["a starting value", "root = Text($a)\n$a = null"],
    ["a @Set anywhere", 'root = Stack([Text($a), Button("Go", Action([@Set($a, 1)]))])'],
    ["a @Set from itself", 'root = Button("Add " + $a, @Set($a, $a + 1))'],
    ["a @Reset", 'root = Button("Clear " + $a, @Reset($a))'],
    ["a Timer", "root = Stack([Text($a), Timer(0, @Set($a, 1), $a == null)])"],
    ["an Input", 'root = Stack([Text($a), Input("x", "Name", $a)])'],
    ["a Slider", 'root = Stack([Text($a), Slider("x", 0, 9, 1, $a)])'],
    ["a Select", 'root = Stack([Text($a), Select("x", [SelectItem("s", "Small")], $a)])'],
    ["a Toggle", 'root = Stack([Text($a), Toggle("x", "On", $a)])'],
    [
      "a Tabs",
      'root = Stack([Text($a), Tabs([{value: "one", label: "One", children: [Text("1")]}], $a)])',
    ],
    [
      "a control in a loop",
      'root = Stack([Text($a), Stack(@Each([1, 2], "i", Input("x" + i, "Name", $a)))])',
    ],
    [
      "a control through a statement",
      'root = Stack([Text($a), Input("x", "Name", bound)])\nbound = $a',
    ],
    ["a field of that name", 'root = Stack([Text($a), Input("$a", "Name")])'],
  ])("is not one with %s", (_, program) => {
    const { problems } = createProgram({ library: outlined, program });
    expect(problems).toEqual([]);
  });

  it("is not one that the app gives, as saved state or for the program to show", () => {
    expect(warningsOf(game, { $over: false })).toEqual([]);
    expect(warningsOf(game, { $turns: 2 })).toHaveLength(1);
  });

  it("isn't looked for in a program that was cut off", () => {
    expect(warningsOf('root = Stack([Text($a), Button("Go", @Set(')).toEqual([]);
  });
});

describe("run and read with a $name", () => {
  it("refuse one that the program doesn't have, and change nothing", async () => {
    const p = createProgram({ library: outlined, program: game });
    await expect(p.run("@Set($nope, 1)")).rejects.toThrow("There is no $nope in the program");
    await expect(p.run("@Set($turns, $trns + 1)")).rejects.toThrow("There is no $trns");
    expect(() => p.read("$status")).toThrow("Did you mean status, without the $?");
    expect(p.state).toEqual({ $turns: 0, $over: null });
  });

  it("take one that the program only reads, or that the app gave", async () => {
    const p = createProgram({
      library: outlined,
      program: "root = Text($shown)",
      initialState: { $mine: 5 },
    });
    await p.run("@Set($shown, $mine + 1)");
    expect(p.read("$shown")).toBe(6);
  });
});

describe("on the page", () => {
  let container: HTMLElement;
  beforeEach(() => {
    __resetSharedRendererForTests();
    container = document.createElement("div");
    document.body.appendChild(container);
  });
  afterEach(() => container.remove());

  it("warns after the last chunk, draws on, and refuses the same names", async () => {
    const onError = vi.fn();
    const r = createRenderer(container, {
      library: threeLibrary,
      gpu: createNoopBackend(),
      fontUrl: null,
      onError,
    });
    for (let i = 10; i < game.length; i += 10) r.update(game.slice(0, i), true);
    r.update(game, true);
    expect(onError).not.toHaveBeenCalled();
    r.update(game, false);
    await r.use("Move");
    expect(onError).toHaveBeenCalledTimes(1);
    expect(onError.mock.calls[0]![0]).toMatchObject([
      { code: "unset-state", statementId: "status" },
    ]);
    expect(container.textContent).toContain("Turn 1");
    await expect(r.run("@Set($nope, 1)")).rejects.toThrow("There is no $nope");
    r.dispose();
  });
});
