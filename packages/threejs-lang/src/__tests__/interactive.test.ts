// Tests for programs people use: Timer, Enter in a Form, idle Buttons, switches in a list, and the
// host's run() and read().
import type { ActionEvent } from "@openuidev/lang-core";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { threeLibrary } from "../libraries/threeLibrary";
import { mount, type Harness } from "./helpers";

let h: Harness;
let events: ActionEvent[];
beforeEach(() => {
  events = [];
  h = mount(threeLibrary, { onAction: (e) => events.push(e) });
});
afterEach(() => {
  h.dispose();
  vi.useRealTimers();
});
const one = <T extends Element = HTMLElement>(sel: string) => h.container.querySelector<T>(sel)!;
const button = (label: string) =>
  [...h.container.querySelectorAll<HTMLButtonElement>(".oui3-button")].find(
    (b) => b.textContent === label,
  )!;
const type = (el: HTMLInputElement, value: string) => {
  el.value = value;
  el.dispatchEvent(new Event("input"));
};
const press = (el: Element, key: string, init: KeyboardEventInit = {}) =>
  el.dispatchEvent(new KeyboardEvent("keydown", { key, bubbles: true, cancelable: true, ...init }));

describe("Timer", () => {
  beforeEach(() => vi.useFakeTimers());
  const wait = (ms: number) => vi.advanceTimersByTimeAsync(ms);
  const countdown = `$left = 3
root = Stack([Text($left), tick])
tick = Timer(1, @Set($left, $left - 1), $left > 0)`;

  it("ticks while running is true, then stands still", async () => {
    h.update(countdown);
    expect(h.renderer.read("$left")).toBe(3);
    await wait(1000);
    expect(h.renderer.read("$left")).toBe(2);
    await wait(10_000);
    expect(h.renderer.read("$left")).toBe(0);
  });

  it("waits for the end of the reply, and stops with the renderer", async () => {
    const program = 'root = Stack([Timer(1, @ToAssistant("tick"))])';
    h.update(program, true);
    await wait(5000);
    expect(events).toHaveLength(0);
    h.update(program, false);
    await wait(2000);
    expect(events).toHaveLength(2);
    h.renderer.dispose();
    await wait(5000);
    expect(events).toHaveLength(2);
  });

  it("keeps its rhythm: a tick is not late because the one before it was", async () => {
    h.update("$n = 0\nroot = Stack([Timer(0.1, @Set($n, $n + 1))])");
    await wait(1000);
    expect(h.renderer.read("$n")).toBe(10);
  });

  it("seconds 0 fills a random starting value once, and again after a reset", async () => {
    h.update(`$deck = null
root = Stack([deal, Button("Again", @Reset($deck))])
deal = Timer(0, @Set($deck, @Shuffle(@Range(20))), $deck == null)`);
    await wait(0);
    const first = h.renderer.read("$deck");
    expect(first).toHaveLength(20);
    await wait(5000);
    expect(h.renderer.read("$deck")).toEqual(first);
    button("Again").click();
    await wait(0);
    expect(h.renderer.read("$deck")).toHaveLength(20);
    expect(h.renderer.read("$deck")).not.toEqual(first);
  });

  it("pauses while the page is hidden, without catching up", async () => {
    const hidden = vi.spyOn(document, "hidden", "get").mockReturnValue(true);
    h.update("$n = 0\nroot = Stack([Timer(1, @Set($n, $n + 1))])");
    await wait(5000);
    hidden.mockReturnValue(false);
    expect(h.renderer.read("$n")).toBe(0);
    await wait(1000);
    expect(h.renderer.read("$n")).toBe(1);
    hidden.mockRestore();
  });

  it("does nothing for a negative or missing time", async () => {
    h.update("$n = 0\nroot = Stack([Timer(-1, @Set($n, 1)), Timer($nothing, @Set($n, 1))])");
    await wait(5000);
    expect(h.renderer.read("$n")).toBe(0);
  });
});

describe("Enter in a Form", () => {
  const todo = `$items = []
$draft = ""
root = Stack([add, Text(@Join($items, ","))])
add = Form("add", [Input("draft", "Add", $draft), Button("Clear", @Reset($items), "secondary"), save])
save = Button("Add", $draft == "" ? Action([]) : Action([@Set($items, @Concat($items, $draft)), @Set($draft, "")]))`;

  it("presses the main Button and keeps the cursor in the field", async () => {
    h.update(todo);
    const input = one<HTMLInputElement>(".oui3-input");
    input.focus();
    type(input, "Milk");
    await h.settle();
    press(input, "Enter");
    await h.settle();
    expect(h.renderer.read("$items")).toEqual(["Milk"]);
    expect(input.value).toBe("");
    expect(document.activeElement).toBe(input);
    press(input, "Enter"); // an empty field: the Button is idle
    await h.settle();
    expect(h.renderer.read("$items")).toEqual(["Milk"]);
  });

  it("ignores Enter that accepts a composed word, and other keys", async () => {
    h.update(todo);
    const input = one<HTMLInputElement>(".oui3-input");
    type(input, "दूध");
    await h.settle();
    press(input, "Enter", { isComposing: true });
    press(input, "a");
    await h.settle();
    expect(h.renderer.read("$items")).toEqual([]);
  });

  it("checks the rules first", async () => {
    h.update(
      'root = Form("f", [Input("mail", "Mail", "", {required: true}), Button("Send", @ToAssistant("Sent"))])',
    );
    await h.settle();
    press(one(".oui3-input"), "Enter");
    await h.settle();
    expect(events).toHaveLength(0);
    expect(one(".oui3-field-error").hidden).toBe(false);
  });
});

describe("Button", () => {
  it("is disabled while its action has no steps", async () => {
    h.update('$taken = false\nroot = Button("Take", $taken ? Action([]) : @Set($taken, true))');
    expect(button("Take").disabled).toBe(false);
    button("Take").click();
    await h.settle();
    expect(button("Take").disabled).toBe(true);
    expect(events).toHaveLength(0);
  });
});

describe("Toggle in a list", () => {
  it("shows the item's value and changes the list with onSwitch", async () => {
    h.update(`$todos = [{id: 1, text: "Milk", done: false}, {id: 2, text: "Bread", done: true}]
root = Stack(@Each($todos, "t", Toggle("done", t.text, t.done, @Set($todos, @Each($todos, "x", x.id == t.id ? @Merge(x, {done: !x.done}) : x)))))`);
    await h.settle();
    const boxes = () => [...h.container.querySelectorAll<HTMLInputElement>(".oui3-toggle-input")];
    expect(boxes().map((b) => b.checked)).toEqual([false, true]);
    expect(boxes()[0]!.closest(".oui3-toggle--item")).not.toBeNull(); // a box to tick, not a switch
    boxes()[0]!.click();
    await h.settle();
    expect(boxes().map((b) => b.checked)).toEqual([true, true]);
    expect(h.renderer.read("$todos.done")).toEqual([true, true]);
    // The first item goes: what is left moves up with its own value, and no field is left behind.
    await h.renderer.run('@Set($todos, @Filter($todos, "id", "!=", 1))');
    expect(boxes().map((b) => b.checked)).toEqual([true]);
    expect(h.renderer.read("$todos")).toHaveLength(1);
  });
});

describe("run and read", () => {
  const board = `$cells = ["", "", ""]
root = Stack([Text(winner), Button("Again", @Reset($cells))])
full = @Count(@Filter($cells, "", "==", "")) == 0
winner = full ? "Done" : "Playing"`;

  it("reads variables, statements and expressions", () => {
    h.update(board);
    expect(h.renderer.read("winner")).toBe("Playing");
    expect(h.renderer.read("$cells.length + 1")).toBe(4);
    expect(h.renderer.read("[winner, full]")).toEqual(["Playing", false]);
  });

  it("runs an action that uses the program's statements, and draws before it resolves", async () => {
    h.update(board);
    await h.renderer.run(
      'Action([@Set($cells, ["X", "O", "X"]), @Set($cells, full ? @Replace($cells, 0, "!") : $cells)])',
    );
    expect(h.renderer.read("$cells")).toEqual(["!", "O", "X"]);
    expect(one(".oui3-text").textContent).toBe("Done");
  });

  it("says what is wrong and changes nothing", async () => {
    h.update(board);
    await expect(h.renderer.run("@Set($cells, @Nope(1))")).rejects.toThrow("@Nope");
    await expect(h.renderer.run("$cells")).rejects.toThrow("not an action");
    await expect(h.renderer.run("@Set($cells, [1")).rejects.toThrow("ends in the middle");
    expect(() => h.renderer.read("loser")).toThrow('no statement "loser"');
    expect(h.renderer.read("$cells")).toEqual(["", "", ""]);
  });

  it("needs a finished program", async () => {
    expect(() => h.renderer.read("1")).toThrow("No program");
    h.update(board, true);
    await expect(h.renderer.run("@Reset($cells)")).rejects.toThrow("streaming");
    h.update(board, false);
    h.renderer.dispose();
    await expect(h.renderer.run("@Reset($cells)")).rejects.toThrow("No program");
  });

  it("sends @ToAssistant to the host, as a Button does", async () => {
    h.update(board);
    await h.renderer.run('@ToAssistant("Your turn")');
    expect(events[0]).toMatchObject({ humanFriendlyMessage: "Your turn" });
  });
});
