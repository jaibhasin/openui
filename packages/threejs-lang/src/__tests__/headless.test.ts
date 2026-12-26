// @vitest-environment node
// Tests for programs that run without a page: no DOM, and with an outline no drawing code either.
import type { ActionEvent } from "@openuidev/lang-core";
import { describe, expect, it } from "vitest";
import {
  createProgram,
  libraryFromOutline,
  outlineOf,
  standardFunctions,
  type ProgramOptions,
} from "../headless";
import { threeLibrary } from "../libraries/threeLibrary";

const outlined = libraryFromOutline(
  JSON.parse(JSON.stringify(outlineOf(threeLibrary))),
  standardFunctions,
);
const todo = `root = Card("To-do", [Input("draft", "Add a task", $draft), add, list])
$todos = []
$draft = ""
add = Button("Add", $draft == "" ? Action([]) : Action([@Set($todos, @Concat($todos, {text: $draft, done: false})), @Reset($draft)]))
list = Stack(@Each($todos, "t", Toggle("done", t.text, t.done, @Set($todos, @Each($todos, "x", x.text == t.text ? @Merge(x, {done: !x.done}) : x)))))`;

describe.each([
  ["the full library", threeLibrary],
  ["its outline", outlined],
])("createProgram with %s", (_, library) => {
  const start = (program: string, more: Partial<ProgramOptions> = {}) =>
    createProgram({ library, program, ...more });

  it("is used by name, as a person would", async () => {
    const p = start(todo, { initialState: { $draft: "Milk" } });
    expect(p.targets).toEqual(["Add"]);
    expect(await p.tap("Add")).toBe(true);
    expect(p.state).toEqual({ $draft: "", $todos: [{ text: "Milk", done: false }] });
    expect(await p.tap("Add")).toBe(false); // nothing is typed, so it has nothing to do
    expect(await p.tap("Milk")).toBe(true);
    expect(p.read('@Count(@Filter($todos, "done", "==", true))')).toBe(1);
    expect(p.problems).toEqual([]);
  });

  it("is acted in by the host, and goes on from a saved state", async () => {
    const first = start(todo);
    await first.run('@Set($todos, @Concat($todos, {text: "Bread", done: false}))');
    const second = start(todo, { initialState: first.state });
    expect(second.read("$todos.text")).toEqual(["Bread"]);
    await expect(second.run("@Set($todos,")).rejects.toThrow();
    await expect(second.run("$draft")).rejects.toThrow(/not an action/);
  });

  it("switches a Toggle that is bound to a variable, and taps a 3D part", async () => {
    const p = start(`root = Stack([fig, Toggle("on", "Light", $on)])
$on = false
$taps = 0
fig = Figure("Lamp", [lamp, Box([1, 1, 1], [0, 0, 0], "alu", {name: "base"}, @Set($taps, $taps + 10))])
lamp = Sphere(0.3, [0, 1, 0], $on ? "glow:#FFD27F" : "glass", {}, @Set($taps, $taps + 1))`);
    expect(p.targets).toEqual(["lamp", "base", "Light"]);
    for (const name of p.targets) await p.tap(name);
    expect(p.state).toMatchObject({ $on: true, $taps: 11 });
  });

  it("lets time pass only when asked", async () => {
    const p = start(`root = Stack([setup, clock, Button("Again", @Reset($deck))])
$deck = null
$left = 2
setup = Timer(0, @Set($deck, @Shuffle(@Range(9))), $deck == null)
clock = Timer(1, @Set($left, $left - 1), $left > 0)`);
    expect(p.state.$deck).toBeNull();
    expect(await p.tick("once")).toBe(1);
    expect(p.state.$deck).toHaveLength(9);
    expect(p.state.$left).toBe(2);
    expect(await p.tick()).toBe(1); // the clock, and not the setup again
    await p.tick();
    expect(await p.tick()).toBe(0);
    await p.tap("Again");
    expect(await p.tick("once")).toBe(1);
  });

  it("collects what is wrong", async () => {
    const events: ActionEvent[] = [];
    const p = start(
      `root = Stack([Text($n), missing, Sparkline([1]), ask])
$n = 1
ask = Button("Ask", @ToAssistant("What now?"))`,
      { onAction: (e) => events.push(e) },
    );
    const said = p.problems.map((e) => e.message).join("\n");
    expect(said).toContain("missing");
    expect(said).toContain("Sparkline");
    await p.tap("Ask");
    expect(events[0]?.humanFriendlyMessage).toBe("What now?");
  });

  it("shows what is on the page, and what was left off it", () => {
    const p = start(`root = Stack([Text("Score " + $n, "heading")])
$n = 3
tick = Timer(1, @Set($n, $n + 1))`);
    expect(p.elements.map((e) => e.typeName)).toEqual(["Stack", "Text"]);
    expect(p.elements[1]!.props).toMatchObject({ text: "Score 3" });
    expect(p.unused).toEqual(["tick"]);
  });
});
