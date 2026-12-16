// Tests for forms, bindings and the new controls (Task 21): Input/Select/Slider/Toggle/Tabs,
// Form validation, and a Slider driving a Group's explode in a Figure.
import type { ActionEvent } from "@openuidev/lang-core";
import { afterEach, describe, expect, it } from "vitest";
import { createLibrary } from "../library";
import { Figure } from "../scene/Figure";
import { Group } from "../scene/Group";
import { Box } from "../scene/parts/primitives";
import { Button } from "../ui/Button";
import { Form } from "../ui/Form";
import { Input } from "../ui/Input";
import { Select, SelectItem } from "../ui/Select";
import { Slider } from "../ui/Slider";
import { Stack } from "../ui/Stack";
import { Tabs } from "../ui/Tabs";
import { Text } from "../ui/Text";
import { Toggle } from "../ui/Toggle";
import { mount, type Harness } from "./helpers";

const lib = createLibrary({
  components: [
    Stack,
    Text,
    Button,
    Form,
    Input,
    Select,
    SelectItem,
    Slider,
    Toggle,
    Tabs,
    Figure,
    Group,
    Box,
  ],
  root: "Stack",
});

let h: Harness;
afterEach(() => h?.dispose());

const one = <T extends Element = HTMLElement>(sel: string) => h.container.querySelector<T>(sel)!;
const all = <T extends Element = HTMLElement>(sel: string) => [
  ...h.container.querySelectorAll<T>(sel),
];
const texts = () => all(".oui3-text").map((t) => t.textContent);

/** Type into a text field as a user would: focus, set the value and fire `input`. */
function type(el: HTMLInputElement, value: string) {
  el.focus();
  el.value = value;
  el.dispatchEvent(new Event("input"));
}

describe("bindings", () => {
  it('$q = "" with Input("q", "Search", $q): typing sets $q and a Text of $q updates', async () => {
    h = mount(lib);
    h.update('$q = ""\nroot = Stack([Input("q", "Search", $q), Text($q)])');
    const input = one<HTMLInputElement>(".oui3-input");
    expect(input.placeholder).toBe("Search");
    type(input, "abc");
    await h.settle();
    expect(texts()).toEqual(["abc"]);
    expect(input.value).toBe("abc");
  });

  it("a store write from elsewhere updates the bound Input", async () => {
    h = mount(lib);
    h.update('$q = "x"\nroot = Stack([Input("q", "", $q), Button("Set", @Set($q, "hello"))])');
    expect(one<HTMLInputElement>(".oui3-input").value).toBe("x");
    one<HTMLButtonElement>(".oui3-button").click();
    await h.settle();
    expect(one<HTMLInputElement>(".oui3-input").value).toBe("hello");
  });

  it("Toggle flips its bound boolean", async () => {
    h = mount(lib);
    h.update('$on = false\nroot = Stack([Toggle("on", "Spin", $on), Text($on)])');
    const box = one<HTMLInputElement>(".oui3-toggle-input");
    expect(box.checked).toBe(false);
    box.click();
    await h.settle();
    expect(texts()).toEqual(["true"]);
    box.click();
    await h.settle();
    expect(texts()).toEqual(["false"]);
  });

  it("Select writes the chosen option's value", async () => {
    h = mount(lib);
    h.update(
      '$s = "m"\nroot = Stack([Select("size", [SelectItem("s", "Small"), SelectItem("m", "Medium")], $s), Text($s)])',
    );
    const select = one<HTMLSelectElement>(".oui3-select");
    expect(select.value).toBe("m");
    select.value = "s";
    select.dispatchEvent(new Event("change"));
    await h.settle();
    expect(texts()).toEqual(["s"]);
  });

  it("Slider writes numbers and drives a Group's explode", async () => {
    h = mount(lib);
    h.update(
      [
        "$explode = 0",
        "root = Stack([s, fig, Text($explode)])",
        's = Slider("e", 0, 1, 0.01, $explode)',
        'fig = Figure("t", [g])',
        "g = Group([a, b], [0,0,0], { explode: $explode })",
        "a = Box([1,1,1], [-1,0,0])",
        "b = Box([1,1,1], [1,0,0])",
      ].join("\n"),
    );
    await h.settle();
    const restX = h.meshes()[1]!.parent!.position.x;
    const before = h.meshes().map((m) => m.uuid);
    const slider = one<HTMLInputElement>(".oui3-slider");
    slider.value = "0.5";
    slider.dispatchEvent(new Event("input"));
    await h.settle();
    expect(texts()).toEqual(["0.5"]);
    // Parts are updated in place, not rebuilt, and pulled outward.
    expect(h.meshes().map((m) => m.uuid)).toEqual(before);
    expect(h.meshes()[1]!.parent!.position.x).toBeGreaterThan(restX);
  });
});

describe("Form", () => {
  const program = [
    "root = Stack([f])",
    'f = Form("contact", [email, send])',
    'email = Input("email", "Email", "", { required: true, email: true })',
    'send = Button("Send", @ToAssistant("Sent"))',
  ].join("\n");

  it("blocks submit with a message until the rules pass, then sends the form values", async () => {
    const events: ActionEvent[] = [];
    h = mount(lib, { onAction: (e) => events.push(e) });
    h.update(program);
    await h.settle();
    const message = one(".oui3-field-error");
    expect(message.hidden).toBe(true);

    one<HTMLButtonElement>(".oui3-button").click();
    await h.settle();
    expect(events).toHaveLength(0);
    expect(message.hidden).toBe(false);
    expect(message.textContent).not.toBe("");

    type(one<HTMLInputElement>(".oui3-input"), "a@b.co");
    await h.settle();
    expect(message.hidden).toBe(true);
    one<HTMLButtonElement>(".oui3-button").click();
    await h.settle();
    expect(events).toHaveLength(1);
    expect(events[0]).toMatchObject({
      type: "continue_conversation",
      humanFriendlyMessage: "Sent",
      formName: "contact",
      formState: { contact: { email: { value: "a@b.co" } } },
    });
  });

  it("shows a message after blur", async () => {
    h = mount(lib);
    h.update(program);
    await h.settle();
    const input = one<HTMLInputElement>(".oui3-input");
    type(input, "not-an-email");
    input.dispatchEvent(new Event("blur"));
    await h.settle();
    expect(one(".oui3-field-error").hidden).toBe(false);
    expect(input.classList.contains("oui3-invalid")).toBe(true);
  });

  it("a literal value is the field's default and is submitted", async () => {
    const events: ActionEvent[] = [];
    h = mount(lib, { onAction: (e) => events.push(e) });
    h.update(
      'root = Stack([Form("f", [Input("city", "", "Pune"), Button("Go", @ToAssistant("go"))])])',
    );
    await h.settle();
    expect(one<HTMLInputElement>(".oui3-input").value).toBe("Pune");
    one<HTMLButtonElement>(".oui3-button").click();
    await h.settle();
    expect(events[0]!.formState).toMatchObject({ f: { city: { value: "Pune" } } });
  });
});

describe("Tabs", () => {
  const items =
    '[{ value: "a", label: "A", children: [Text("first")] }, { value: "b", label: "B", children: [Text("second")] }]';

  it("mounts only the active tab's children, and switching swaps them", async () => {
    h = mount(lib);
    h.update(`$tab = "a"\nroot = Stack([Tabs(${items}, $tab)])`);
    await h.settle();
    expect(texts()).toEqual(["first"]);
    const first = one(".oui3-text");
    all<HTMLButtonElement>(".oui3-tab")[1]!.click();
    await h.settle();
    expect(texts()).toEqual(["second"]);
    expect(first.isConnected).toBe(false);
  });

  it("without a binding, the first tab is active and clicks switch locally", () => {
    h = mount(lib);
    h.update(`root = Stack([Tabs(${items})])`);
    expect(texts()).toEqual(["first"]);
    all<HTMLButtonElement>(".oui3-tab")[1]!.click();
    expect(texts()).toEqual(["second"]);
    expect(one(".oui3-tab--active").textContent).toBe("B");
  });
});

describe("streaming", () => {
  it("all inputs are disabled while streaming", () => {
    h = mount(lib);
    const program = [
      '$q = ""',
      "$e = 0",
      "$on = false",
      'root = Stack([Input("q", "", $q), Select("s", [SelectItem("a", "A")]), Slider("e", 0, 1, 0.1, $e), Toggle("on", "On", $on), Tabs([{ value: "a", label: "A", children: [] }]), Button("Go")])',
    ].join("\n");
    h.update(program, true);
    const controls = all<HTMLInputElement>("input, select, button");
    // input, select, range, checkbox, one tab, and the Button with its (hidden) share button
    expect(controls.length).toBe(7);
    expect(controls.every((c) => c.disabled)).toBe(true);
    expect(h.container.querySelector(".oui3-streaming")).not.toBeNull();
    h.update(program, false);
    expect(controls.every((c) => !c.disabled)).toBe(true);
  });

  it("typing while streaming writes nothing", async () => {
    h = mount(lib);
    h.update('$q = "x"\nroot = Stack([Input("q", "", $q), Text($q)])', true);
    type(one<HTMLInputElement>(".oui3-input"), "typed");
    await h.settle();
    expect(texts()).toEqual(["x"]);
  });
});
