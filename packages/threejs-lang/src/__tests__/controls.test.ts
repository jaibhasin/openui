// The host's controls, on a page and without one. Every test in the first part runs in both.
import { afterEach, describe, expect, it, vi } from "vitest";
import type { ProgramActionEvent, ProgramControls } from "../controls/use";
import type { ThreeRendererOptions } from "../createRenderer";
import { createProgram } from "../headless";
import { threeLibrary } from "../libraries/threeLibrary";
import { mount, type Harness } from "./helpers";

interface Running extends ProgramControls {
  read(expression: string): unknown;
  run(action: string): Promise<void>;
}
interface Setup {
  p: Running;
  events: ProgramActionEvent[];
}

let open: (() => void)[] = [];
afterEach(() => {
  for (const close of open) close();
  open = [];
  vi.useRealTimers();
});

function onPage(program: string, more: Partial<ThreeRendererOptions> = {}): Setup & { h: Harness } {
  const events: ProgramActionEvent[] = [];
  const h = mount(threeLibrary, { onAction: (e) => events.push(e), ...more });
  open.push(() => h.dispose());
  h.update(program);
  return { p: h.renderer, events, h };
}
function withoutPage(program: string): Setup {
  const events: ProgramActionEvent[] = [];
  const p = createProgram({ library: threeLibrary, program, onAction: (e) => events.push(e) });
  open.push(() => p.dispose());
  expect(p.problems).toEqual([]);
  return { p, events };
}

const BOARD = `root = Stack([fig, says, again])
$cells = ["","","","","","","","",""]
$turn = "X"
lines = [[0,1,2],[3,4,5],[6,7,8],[0,3,6],[1,4,7],[2,5,8],[0,4,8],[2,4,6]]
marks = @Each(lines, "l", $cells[l[0]] + $cells[l[1]] + $cells[l[2]])
winner = @Includes(marks, "XXX") ? "X" : @Includes(marks, "OOO") ? "O" : ""
over = winner != "" || !@Includes($cells, "")
fig = Figure("Board", @Each(@Range(9), "i", Box([1, 0.1, 1], [i % 3 - 1, 0, @Floor(i / 3) - 1], "alu", {name: "square " + (i + 1)}, over || $cells[i] != "" ? Action([]) : Action([@Set($cells, @Replace($cells, i, $turn)), @Set($turn, $turn == "X" ? "O" : "X")]))))
says = Text(over ? "Winner: " + winner : $turn + " to play")
again = Button("Play again", @Reset($cells, $turn))`;

const TODO = `root = Card("Today", [list, count])
$todos = [{id: 1, text: "milk", done: false}, {id: 2, text: "rent", done: false}, {id: 3, text: "mom", done: false}]
list = Stack(@Each($todos, "t", Stack([Toggle("done", t.text, t.done, @Set($todos, @Each($todos, "x", x.id == t.id ? @Merge(x, {done: !x.done}) : x))), Button("Delete", @Set($todos, @Filter($todos, "id", "!=", t.id)))], "row")))
count = Text(@Count($todos) + " left")`;

const FORM = `root = Card("Sign up", [f])
$mail = ""
$plan = "a"
$seats = 1
$news = false
f = Form("signup", [Input("mail", "Email", $mail, {required: true, email: true}), Select("plan", [SelectItem("a", "Basic"), SelectItem("b", "Pro")], $plan), Slider("seats", 1, 10, 1, $seats, "Seats"), Toggle("news", "News", $news), send])
send = Button("Send", Action([@Set($news, false), @ToAssistant("sent")]))`;

const COUNTERS = `root = Stack(@Each($items, "t", Stack([Text(t.name + " " + t.n), Button("+", @Set($items, @Each($items, "x", x.name == t.name ? @Merge(x, {n: t.n + 1}) : x)))], "row")))
$items = [{name: "tea", n: 0}, {name: "cake", n: 0}]`;

const texts = (p: Running) => p.read("$todos.text");
const idOf = (p: Running, name: string, near: string) =>
  p.controls.find((c) => c.name === name && c.near === near)!.id;
const refusal = async (asked: Promise<unknown>) => {
  const error = await asked.then(
    () => null,
    (e: { code: string; step: number; message: string }) => e,
  );
  expect(error).not.toBeNull();
  return error!;
};

describe.each([
  ["on a page", onPage],
  ["without a page", withoutPage],
])("controls %s", (_, start: (program: string) => Setup) => {
  it("lists every kind with what a person sees of it", () => {
    const { p } = start(FORM);
    expect(p.controls).toEqual([
      {
        id: "#f.0",
        kind: "input",
        name: "Email",
        near: "Sign up",
        value: "",
        rules: { required: true, email: true },
      },
      {
        id: "#f.1",
        kind: "select",
        name: "plan",
        near: "Sign up",
        value: "a",
        choices: [
          { value: "a", label: "Basic" },
          { value: "b", label: "Pro" },
        ],
      },
      {
        id: "#f.4",
        kind: "slider",
        name: "Seats",
        near: "Sign up",
        value: 1,
        min: 1,
        max: 10,
        step: 1,
      },
      { id: "#f.5", kind: "toggle", name: "News", near: "Sign up", value: false },
      { id: "#send", kind: "button", name: "Send", near: "Sign up" },
    ]);
  });

  it("tells copies apart by their row, and refuses to guess", async () => {
    const { p } = start(TODO);
    expect(p.controls.map((c) => `${c.name}/${c.near}`)).toEqual([
      "milk/Today",
      "Delete/milk",
      "rent/Today",
      "Delete/rent",
      "mom/Today",
      "Delete/mom",
    ]);
    const error = await refusal(p.use("Delete"));
    expect(error.code).toBe("ambiguous");
    expect(error.message).toContain(`${idOf(p, "Delete", "rent")} (rent)`);
    await p.use(idOf(p, "Delete", "rent"));
    expect(texts(p)).toEqual(["milk", "mom"]);
  });

  it("an id stays with its item when somebody else changes the list", async () => {
    const { p } = start(TODO);
    const [milk, rent, mom] = ["milk", "rent", "mom"].map((near) => idOf(p, "Delete", near));
    // While the host thinks: the first row goes, the other two swap, and a new one comes on top.
    await p.run(
      `@Set($todos, [{id: 9, text: "new", done: false}, {id: 3, text: "mom", done: false}, {id: 2, text: "rent", done: false}])`,
    );
    expect((await refusal(p.use(milk!))).code).toBe("unknown");
    expect(texts(p)).toEqual(["new", "mom", "rent"]);
    await p.use(rent!);
    expect(texts(p)).toEqual(["new", "mom"]);
    expect(idOf(p, "Delete", "mom")).toBe(mom);
    expect(idOf(p, "Delete", "new")).not.toBe(milk);
  });

  it("an item put in the place of another isn't taken for it, even alone in its list", async () => {
    const { p } = start(TODO);
    await p.run(`@Set($todos, [{id: 1, text: "milk", done: false}])`);
    const milk = idOf(p, "Delete", "milk");
    await p.run(`@Set($todos, [{id: 2, text: "rent", done: false}])`);
    expect((await refusal(p.use(milk))).message).toContain("list the controls again");
    expect(texts(p)).toEqual(["rent"]);
  });

  it("an id outlives the changes that the host makes through it", async () => {
    const { p } = start(COUNTERS);
    const plus = idOf(p, "+", "cake 0");
    await p.use([{ control: plus }, { control: plus }]);
    await p.use(plus);
    expect(p.read("$items.n")).toEqual([0, 3]);
  });

  it("presses 3D parts under the widget's own rules", async () => {
    const { p } = start(BOARD);
    expect(p.controls.filter((c) => c.kind === "part")).toHaveLength(9);
    expect(await p.use("square 1")).toEqual({ changed: true, actions: [] });
    const error = await refusal(p.use("square 1"));
    expect(error).toMatchObject({
      code: "disabled",
      message: `"square 1" can't be used now: it has nothing to do`,
    });
    expect(p.controls.filter((c) => c.kind === "part")).toHaveLength(8);
    expect(p.read("$cells[0] + $turn")).toBe("XO");
  });

  it("does two presses at once one after the other", async () => {
    const { p } = start(BOARD);
    const both = await Promise.allSettled([p.use("square 5"), p.use("square 5")]);
    expect(both.map((r) => r.status)).toEqual(["fulfilled", "rejected"]);
    expect(p.read("$turn")).toBe("O");
    const { p: counters } = start(COUNTERS);
    const plus = idOf(counters, "+", "tea 0");
    await Promise.all([
      counters.use(plus),
      counters.run("@Set($items, @Concat($items, {name: 'x', n: 0}))".replaceAll("'", '"')),
    ]);
    expect(counters.read("$items.n")).toEqual([1, 0, 0]);
  });

  it("checks a value against what the control takes", async () => {
    const { p } = start(FORM);
    const wrong = async (name: string, value: any) => {
      const error = await refusal(p.use(name, value));
      expect(error.code).toBe("value");
      return error.message;
    };
    expect(await wrong("Seats", 99)).toBe(`"Seats" takes a number from 1 to 10, not 99`);
    expect(await wrong("Seats", "4")).toContain("a number");
    expect(await wrong("Seats", undefined)).toContain("a number");
    expect(await wrong("plan", "z")).toBe(`"plan" takes one of "a", "b", not "z"`);
    expect(await wrong("News", "yes")).toContain("true or false");
    expect(await wrong("Email", true)).toContain("text");
    expect(await wrong("Send", 1)).toContain("no value");
    expect(p.read("[$mail, $plan, $seats, $news]")).toEqual(["", "a", 1, false]);

    await p.use("Seats", 3.6); // stands on whole numbers, as it would under a finger
    await p.use("plan", "Pro"); // the words a person sees are fine too
    await p.use("News", true);
    expect(await p.use("News", true)).toMatchObject({ changed: false });
    await p.use("News");
    await p.use("Email", " a@b.co\n");
    expect(p.read("[$mail, $plan, $seats, $news]")).toEqual(["a@b.co", "b", 4, false]);
  });

  it("keeps decimals clean on a slider", async () => {
    const { p } = start(`root = Slider("x", 0, 1, 0.1, $x)\n$x = 0`);
    await p.use("x", 0.31);
    expect(p.read("$x")).toBe(0.3);
  });

  it("checks the Form before a press, and says what is wrong", async () => {
    const { p, events } = start(FORM);
    await p.use("Email", "nope");
    const error = await refusal(p.use("Send"));
    expect(error).toMatchObject({
      code: "form",
      message: `"Send" can't be pressed yet: "Email" isn't right. Please enter a valid email`,
    });
    expect(events).toEqual([]);
  });

  it("does all of the steps or none, and only then tells the host", async () => {
    const { p, events } = start(FORM);
    const error = await refusal(
      p.use([
        { control: "Email", value: "a@b.co" },
        { control: "News", value: true },
        { control: "Send" },
        { control: "Seats", value: 99 },
      ]),
    );
    expect(error).toMatchObject({ code: "value", step: 3 });
    expect(error.message).toMatch(/^Step 4: "Seats" takes/);
    expect(p.read("[$mail, $seats, $news]")).toEqual(["", 1, false]);
    expect(events).toEqual([]);

    const result = await p.use([
      { control: "Email", value: "a@b.co" },
      { control: "Seats", value: 4 },
      { control: "Send" },
    ]);
    expect(result.changed).toBe(true);
    expect(result.actions).toEqual(events);
    expect(events).toMatchObject([
      { humanFriendlyMessage: "sent", origin: "host", formName: "signup" },
    ]);
  });

  it("says whether anything changed", async () => {
    const { p } =
      start(`root = Stack([Button("Ask", @ToAssistant("hm")), Button("Same", @Set($list, @Filter($list, "", ">", 0))), Button("Zero", @Reset($n))])
$list = [1, 2]
$n = 0`);
    expect(await p.use("Ask")).toMatchObject({
      changed: false,
      actions: [{ humanFriendlyMessage: "hm" }],
    });
    expect(await p.use("Same")).toEqual({ changed: false, actions: [] });
    expect(await p.use("Zero")).toEqual({ changed: false, actions: [] });
  });

  it("leaves out what is in a closed tab, and opens it on the way", async () => {
    for (const bound of ["", ", $tab"]) {
      const { p } = start(
        `root = Tabs([{value: "a", label: "One", children: [Button("In one", @Set($n, 1))]}, {value: "b", label: "Two", children: [Button("In two", @Set($n, 2)), Tabs([{value: "c", label: "Three", children: []}, {value: "d", label: "Four", children: [Button("In four", @Set($n, 4))]}])]}]${bound})
$tab = "a"
$n = 0`,
      );
      expect(p.controls.map((c) => [c.name, c.value])).toEqual([
        ["One", true],
        ["Two", false],
        ["In one", undefined],
      ]);
      const closed = await refusal(p.use("In two"));
      expect(closed).toMatchObject({ code: "hidden" });
      expect(closed.message).toContain(`in the tab "Two"`);
      // Refused at the end: the tab closes again.
      await refusal(p.use([{ control: "Two" }, { control: "In two" }, { control: "In one" }]));
      expect(p.controls.map((c) => c.name)).toEqual(["One", "Two", "In one"]);
      expect(p.read("$n")).toBe(0);
      const steps = ["Two", "Four", "In four"].map((control) => ({ control }));
      expect(await p.use(steps)).toMatchObject({ changed: true });
      expect(p.read("$n")).toBe(4);
      expect(p.controls.map((c) => c.name)).toEqual([
        "One",
        "Two",
        "In two",
        "Three",
        "Four",
        "In four",
      ]);
      expect(await p.use("Two")).toMatchObject({ changed: false });
    }
  });

  it("gives hidden and disabled controls their own reason, by id too", async () => {
    const { p } = start(`root = Stack([fig, next, Button("Show", @Set($shut, false))])
$shut = true
fig = Figure("Box", [lid, Group([inner], [0, 0, 0], {hidden: $shut})])
lid = Box([1, 1, 1], [0, 0, 0], "alu", {hidden: $shut}, @Set($shut, true))
inner = Box([1, 1, 1], [0, 0, 0], "alu", {}, @Set($shut, true))
next = Button("Next", Action([]))`);
    expect(p.controls.map((c) => c.name)).toEqual(["Show"]);
    for (const [id, code] of [
      ["#lid", "hidden"],
      ["#inner", "hidden"],
      ["#next", "disabled"],
      ["#gone", "unknown"],
    ]) {
      expect((await refusal(p.use(id!))).code).toBe(code);
    }
    expect((await refusal(p.use("nothing"))).message).toBe(
      `Nothing is called "nothing". There is "Show"`,
    );
    await p.use("Show");
    expect(p.controls.map((c) => c.id)).toEqual(["#lid", "#inner", "#root.0"]);
  });

  it("reaches controls without a name, in a table, and beside a Label", async () => {
    const { p } = start(`root = Stack([fig, table, Button("", @Set($last, "blank"))])
$last = ""
rows = [{n: "tea"}, {n: "cake"}]
table = Table([Col("What", rows.n), Col("", @Each(rows, "r", Button("Buy", @Set($last, r.n))))])
fig = Figure("Engine", [a, Label(a, "the piston"), Box([1, 1, 1], [2, 0, 0], "alu", {}, @Set($last, "box"))])
a = Cyl(1, 1, [0, 0, 0], "alu", {}, @Set($last, "a"))`);
    expect(p.controls.map(({ id, name, near }) => [id, name, near])).toEqual([
      ["#a", "a", "the piston"],
      ["#fig.1", "Box", "Engine"],
      ["#table.2:1", "Buy", "tea"],
      ["#table.2:2", "Buy", "cake"],
      ["#root.0", "Button", undefined],
    ]);
    for (const [id, last] of [
      ["#fig.1", "box"],
      ["#table.2:2", "cake"],
      ["#root.0", "blank"],
    ]) {
      await p.use(id!);
      expect(p.read("$last")).toBe(last);
    }
  });

  it("chooses an action by the state that the ones before it left", async () => {
    const { p, events } =
      start(`root = Button("Go", Action([@Set($n, $n + 1), $n == 1 ? @ToAssistant("one") : @ToAssistant("more")]))
$n = 0`);
    await p.use("Go");
    await p.use("Go");
    expect(events.map((e) => e.humanFriendlyMessage)).toEqual(["one", "more"]);
  });

  it("tells which Timers are about to do something", async () => {
    const { p } =
      start(`root = Stack([Timer(5, @Set($n, $n + 1), $on), move, Timer(1, @Set($n, 0), false)])
$on = true
$n = 0
move = Timer(60, @ToAssistant("Your turn"), $on)`);
    expect(p.timers).toEqual([
      { id: "#root.0", seconds: 5, waiting: true },
      { id: "#move", seconds: 60, waiting: true, message: "Your turn" },
    ]);
    await p.run("@Set($on, false)");
    expect(p.timers).toEqual([]);
  });

  it("run says that the host did it", async () => {
    const { p, events } = start(`root = Text("")`);
    await p.run('@ToAssistant("hello")');
    expect(events).toMatchObject([{ origin: "host", humanFriendlyMessage: "hello" }]);
  });
});

describe("controls without a page", () => {
  it("sends the text a field starts with, as the page does", async () => {
    const program = `root = Form("f", [Input("mail", "Mail", "a@b.co", {required: true}), Button("Send", @ToAssistant("go"))])`;
    for (const start of [onPage, withoutPage]) {
      const { p, events } = start(program);
      await p.use("Send");
      expect(events[0]!.formState).toEqual({
        f: { mail: { value: "a@b.co", componentType: "input" } },
      });
    }
  });

  it("taps as before, and no longer past a Form or into a closed tab", async () => {
    const { p } = withoutPage(FORM);
    const program = p as ReturnType<typeof createProgram>;
    expect(program.targets).toEqual(["News", "Send"]);
    expect(await program.tap("Send")).toBe(false);
    await p.use("Email", "a@b.co");
    expect(await program.tap("Send")).toBe(true);
    expect(await program.tap("Nope")).toBe(false);
  });

  it("knows when a Timer that goes once has gone", async () => {
    const { p, events } = withoutPage(
      `root = Timer(0, @ToAssistant("Your turn"), $yours)\n$yours = true`,
    );
    const program = p as ReturnType<typeof createProgram>;
    expect(p.timers[0]).toMatchObject({ waiting: true });
    await program.tick("once");
    expect(p.timers[0]).toMatchObject({ waiting: false });
    expect(events).toMatchObject([{ origin: "timer" }]);
    program.dispose();
    expect(p.controls).toEqual([]);
    expect((await refusal(p.use("x"))).code).toBe("unavailable");
  });
});

describe("controls on a page", () => {
  const button = (h: Harness, label: string) =>
    [...h.container.querySelectorAll<HTMLButtonElement>(".oui3-button")].find(
      (b) => b.textContent === label,
    )!;

  it("waits for the end of the reply", async () => {
    const { h, p } = onPage(TODO);
    h.update(TODO + " ", true);
    expect(p.controls).toEqual([]);
    expect(p.timers).toEqual([]);
    expect((await refusal(p.use("milk"))).message).toBe("The reply is still streaming");
    h.update(TODO + " ");
    expect(p.controls).toHaveLength(6);
    h.renderer.dispose();
    expect(p.controls).toEqual([]);
    expect((await refusal(p.use("milk"))).message).toBe("No program is running");
  });

  it("says who did it", async () => {
    vi.useFakeTimers();
    const { h, p, events } = onPage(
      `root = Stack([Button("Ask", @ToAssistant("a")), Timer(1, @ToAssistant("t"))])`,
    );
    button(h, "Ask").click();
    await p.use("Ask");
    await vi.advanceTimersByTimeAsync(1000);
    expect(events.map((e) => [e.humanFriendlyMessage, e.origin])).toEqual([
      ["a", "person"],
      ["a", "host"],
      ["t", "timer"],
    ]);
  });

  it("may be used from onAction: the person's own action ends first", async () => {
    let h!: Harness;
    let done: Promise<unknown> | undefined;
    const program = `root = Stack([Button("Move", Action([@ToAssistant("your turn"), @Set($log, $log + "person ")])), Button("Reply", @Set($log, $log + "host "))])
$log = ""`;
    ({ h } = onPage(program, {
      onAction: () => (done = h.renderer.use("Reply")),
    }));
    button(h, "Move").click();
    await done;
    expect(h.renderer.read("$log")).toBe("person host ");
  });

  it("draws once, tells of the state once, and takes the field's message away", async () => {
    const states: unknown[] = [];
    const { h, p } = onPage(FORM, { onStateUpdate: (s) => states.push(s) });
    button(h, "Send").click(); // the person tries first
    const message = h.container.querySelector<HTMLElement>(".oui3-field-error")!;
    expect(message.hidden).toBe(false);
    await refusal(p.use([{ control: "Email", value: "x" }, { control: "Send" }]));
    expect(states).toEqual([]);
    expect(message.hidden).toBe(false);
    await p.use([
      { control: "Email", value: "a@b.co" },
      { control: "Seats", value: 4 },
    ]);
    expect(states).toMatchObject([{ $mail: "a@b.co", $seats: 4 }]);
    expect(message.hidden).toBe(true);
    expect(h.container.querySelector<HTMLInputElement>(".oui3-input")!.value).toBe("a@b.co");
  });

  describe("with a tool", () => {
    const SAVE = `root = Stack([Input("t", "Note", $t), Button("Save", Action([@Set($busy, true), @Run(save), @Set($saved, $t)])), Button("After", @Set($after, true))])
$t = ""
$busy = false
$saved = ""
$after = false
save = Mutation("save", {text: $t})`;

    it("waits for it, and the next use waits too", async () => {
      let finish!: () => void;
      const save = vi.fn(() => new Promise<unknown>((resolve) => (finish = () => resolve({}))));
      const { p } = onPage(SAVE, { toolProvider: { save } });
      const order: string[] = [];
      const first = p.use([{ control: "Note", value: "hi" }, { control: "Save" }]).then((r) => {
        order.push("save");
        return r;
      });
      const second = p.use("After").then(() => order.push("after"));
      await vi.waitFor(() => expect(save).toHaveBeenCalledWith({ text: "hi" }));
      expect(p.read("$after")).toBe(false);
      finish();
      expect((await first).changed).toBe(true);
      await second;
      expect(order).toEqual(["save", "after"]);
      expect(p.read("[$saved, $after]")).toEqual(["hi", true]);
    });

    it("puts its own changes back when it fails, and leaves the person's", async () => {
      let fail!: () => void;
      const save = () =>
        new Promise<unknown>((_, reject) => (fail = () => reject(new Error("no space"))));
      const { h, p } = onPage(SAVE, { toolProvider: { save } });
      const asked = refusal(p.use([{ control: "Note", value: "hi" }, { control: "Save" }]));
      await vi.waitFor(() => expect(fail).toBeDefined());
      button(h, "After").click(); // meanwhile
      fail();
      expect(await asked).toMatchObject({
        code: "failed",
        message: `Step 2: "save" failed: no space`,
      });
      expect(p.read("[$t, $busy, $saved, $after]")).toEqual(["", false, "", true]);
    });

    it("refuses it before the last step, because it can't be taken back", async () => {
      const save = vi.fn(async () => ({}));
      const { p } = onPage(SAVE, { toolProvider: { save } });
      const error = await refusal(p.use([{ control: "Save" }, { control: "After" }]));
      expect(error.code).toBe("order");
      expect(save).not.toHaveBeenCalled();
      expect(p.read("$busy")).toBe(false);
    });
  });

  describe("lock", () => {
    const root = (h: Harness) => h.container.querySelector<HTMLElement>(".openui-three-root")!;

    it("keeps people out and lets the host in", async () => {
      const { h, p } = onPage(TODO);
      const unlock = h.renderer.lock();
      expect(root(h).hasAttribute("inert")).toBe(true);
      button(h, "Delete").click();
      expect(texts(p)).toHaveLength(3);
      await p.use(idOf(p, "Delete", "milk"));
      expect(texts(p)).toEqual(["rent", "mom"]);
      unlock();
      button(h, "Delete").click();
      expect(texts(p)).toEqual(["mom"]);
    });

    it("opens with the last one, and each opens once", () => {
      const { h } = onPage(TODO);
      const [a, b] = [h.renderer.lock(), h.renderer.lock()];
      a();
      a();
      expect(root(h).hasAttribute("inert")).toBe(true);
      b();
      expect(root(h).hasAttribute("inert")).toBe(false);
    });

    it("ends with the program, so a host that forgot it can't leave it shut", () => {
      const { h } = onPage(TODO);
      const old = h.renderer.lock();
      h.update(TODO); // the same one again
      expect(root(h).hasAttribute("inert")).toBe(true);
      h.update(FORM);
      expect(root(h).hasAttribute("inert")).toBe(false);
      const unlock = h.renderer.lock();
      old(); // from before: opens nothing
      expect(root(h).hasAttribute("inert")).toBe(true);
      h.renderer.dispose();
      unlock();
    });

    it("gives half-typed text its cursor back, without a message about it", async () => {
      const { h, p } = onPage(FORM.replace("email: true", "minLength: 5"));
      const input = h.container.querySelector<HTMLInputElement>(".oui3-input")!;
      input.focus();
      input.value = "jai";
      input.dispatchEvent(new Event("input", { bubbles: true }));
      input.setSelectionRange(1, 1);
      const unlock = h.renderer.lock();
      expect(document.activeElement).not.toBe(input);
      await p.use("Seats", 5);
      unlock();
      expect(document.activeElement).toBe(input);
      expect([input.value, input.selectionStart]).toEqual(["jai", 1]);
      expect(h.container.querySelector<HTMLElement>(".oui3-field-error")!.hidden).toBe(true);
    });

    it("lets Timers go on, and stops a drag at its last value", async () => {
      vi.useFakeTimers();
      const { h, p } = onPage(`root = Stack([Slider("v", 0, 10, 1, $v), Timer(1, @Set($n, $n + 1))])
$v = 3
$n = 0`);
      const slider = h.container.querySelector<HTMLInputElement>(".oui3-slider")!;
      const unlock = h.renderer.lock();
      slider.value = "8";
      slider.dispatchEvent(new Event("input", { bubbles: true }));
      await vi.advanceTimersByTimeAsync(2000);
      expect(p.read("[$v, $n]")).toEqual([3, 2]);
      unlock();
      expect(slider.value).toBe("3");
    });
  });

  describe("3D parts for the keyboard", () => {
    const keys = (h: Harness) => [
      ...h.container.querySelectorAll<HTMLButtonElement>(".oui3-part-key"),
    ];
    const press = (el: Element, key: string) =>
      el.dispatchEvent(new KeyboardEvent("keydown", { key, bubbles: true, cancelable: true }));

    it("has a named button for every part, and one stop for Tab", async () => {
      const { h, p } = onPage(BOARD);
      h.frame();
      expect(keys(h).map((k) => k.getAttribute("aria-label"))).toEqual(
        [1, 2, 3, 4, 5, 6, 7, 8, 9].map((n) => `square ${n}`),
      );
      expect(keys(h).filter((k) => k.tabIndex === 0)).toHaveLength(1);
      expect(h.container.querySelector(".oui3-part-keys")!.getAttribute("aria-label")).toBe(
        "Board",
      );
      keys(h)[4]!.focus();
      expect(keys(h)[4]!.tabIndex).toBe(0);
      keys(h)[4]!.click();
      await h.settle();
      expect(p.read("$cells[4]")).toBe("X");
      // Taken now: it says so, keeps the focus, and does nothing more.
      expect(keys(h)[4]!.getAttribute("aria-disabled")).toBe("true");
      expect(document.activeElement).toBe(keys(h)[4]);
      keys(h)[4]!.click();
      await h.settle();
      expect(p.read("$turn")).toBe("O");
    });

    it("moves with the arrows as the parts lie on the screen", () => {
      const flat = "{tilt: 60, turn: 0}";
      const { h } = onPage(
        BOARD.replace(
          'Action([@Set($cells, @Replace($cells, i, $turn)), @Set($turn, $turn == "X" ? "O" : "X")]))))',
          `@Reset($turn))), ${flat})`,
        ),
      );
      h.frame(600, 400);
      const all = keys(h);
      all[4]!.focus();
      // Seen from the front right: right is the next square, down is towards the viewer.
      for (const [key, to] of [
        ["ArrowRight", 5],
        ["ArrowLeft", 4],
        ["ArrowDown", 7],
        ["Home", 0],
        ["End", 8],
      ] as const) {
        press(document.activeElement!, key);
        expect([key, all.indexOf(document.activeElement as HTMLButtonElement)]).toEqual([key, to]);
      }
    });

    it("leaves nothing behind when parts, or the Figure, go", async () => {
      const { h, p } = onPage(`root = Stack([$on ? fig : null, Button("Off", @Set($on, false))])
$on = true
$two = true
fig = Figure("F", [Box([1, 1, 1], [0, 0, 0], "alu", {name: "a"}, @Set($two, !$two)), $two ? b : null, Sphere(1, [0, 3, 0])])
b = Box([1, 1, 1], [2, 0, 0], "alu", {name: "b"}, @Set($two, false))`);
      expect(keys(h)).toHaveLength(2);
      keys(h)[1]!.focus();
      await p.use("b");
      expect(keys(h)).toHaveLength(1);
      expect(document.activeElement).toBe(keys(h)[0]);
      await p.use("Off");
      expect(keys(h)).toHaveLength(0);
      expect(h.container.querySelector(".oui3-part-keys")).toBeNull();
    });

    it("finds a part that is copied by a Repeat, once", () => {
      const { h, p } = onPage(`root = Figure("Wheel", [Repeat(blade, 5, {ring: {radius: 1}})])
blade = Box([1, 1, 1], [0, 0, 0], "alu", {name: "blade"}, @Set($n, 1))
$n = 0`);
      expect(p.controls).toMatchObject([{ kind: "part", name: "blade", id: "#blade" }]);
      expect(keys(h)).toHaveLength(1);
    });
  });
});
