// Tests for the UI display components and Button (Task 20): layout, text, Table rows, actions.
import type { ActionEvent } from "@openuidev/lang-core";
import { afterEach, describe, expect, it } from "vitest";
import { createLibrary } from "../library";
import { Button, CopyToClipboard } from "../ui/Button";
import { Card } from "../ui/Card";
import { formatMetric, Metric } from "../ui/Metric";
import { Stack } from "../ui/Stack";
import { Col, Table } from "../ui/Table";
import { Tag } from "../ui/Tag";
import { Text } from "../ui/Text";
import { mount, type Harness } from "./helpers";

const lib = createLibrary({
  components: [Stack, Card, Text, Tag, Metric, Button, Table, Col],
  actions: [CopyToClipboard],
  root: "Stack",
});

let h: Harness;
afterEach(() => h?.dispose());

const $ = <T extends Element = HTMLElement>(sel: string) => h.container.querySelector<T>(sel)!;
const $$ = (sel: string) => [...h.container.querySelectorAll<HTMLElement>(sel)];

describe("display components", () => {
  it('Stack([Text("a"), Text("b")], "row") lays out as a flex row', () => {
    h = mount(lib);
    h.update('root = Stack([Text("a"), Text("b")], "row")');
    const stack = $(".oui3-stack");
    expect(stack.classList.contains("oui3-stack--row")).toBe(true);
    expect([...stack.children].map((c) => c.textContent)).toEqual(["a", "b"]);
  });

  it("Stack defaults to a column", () => {
    h = mount(lib);
    h.update('root = Stack([Text("a")])');
    expect($(".oui3-stack").classList.contains("oui3-stack--column")).toBe(true);
  });

  it('Card("Title", [...]) shows the title and its children', () => {
    h = mount(lib);
    h.update('root = Stack([Card("Title", [Text("inside")])])');
    expect($(".oui3-card-title").textContent).toBe("Title");
    expect($(".oui3-card-body").textContent).toBe("inside");
  });

  it("Text variants, Tag colours and Metric formatting", () => {
    h = mount(lib);
    h.update(
      'root = Stack([Text("Big", "heading"), Tag("ok", "green"), Metric("Mass", 1250.456)])',
    );
    expect($(".oui3-text").classList.contains("oui3-text--heading")).toBe(true);
    expect($(".oui3-tag").classList.contains("oui3-tag--green")).toBe(true);
    expect($(".oui3-metric-label").textContent).toBe("Mass");
    expect($(".oui3-metric-value").textContent).toBe(formatMetric(1250.456));
    expect(formatMetric(1250.456)).toMatch(/1.?250/);
    expect(formatMetric(undefined)).toBe("—");
  });

  it("a Table with 2 Cols of 3 values renders 3 body rows", () => {
    h = mount(lib);
    h.update('root = Stack([Table([Col("Part", ["a", "b", "c"]), Col("Mass", [1, 2, 3])])])');
    expect($$(".oui3-table thead th").map((th) => th.textContent)).toEqual(["Part", "Mass"]);
    const rows = $$(".oui3-table tbody tr");
    expect(rows).toHaveLength(3);
    expect([...rows[2]!.children].map((td) => td.textContent)).toEqual(["c", "3"]);
  });

  it("Table cells can hold components, and rows shrink on edit", () => {
    h = mount(lib);
    h.update('root = Stack([Table([Col("S", [Tag("new", "green"), "old"])])])');
    expect($(".oui3-table tbody .oui3-tag").textContent).toBe("new");
    h.update('root = Stack([Table([Col("S", ["only"])])])');
    expect($$(".oui3-table tbody tr")).toHaveLength(1);
    expect($$(".oui3-tag")).toHaveLength(0);
  });
});

describe("Button", () => {
  it('@ToAssistant("Hi") fires a ContinueConversation carrying "Hi"', async () => {
    const events: ActionEvent[] = [];
    h = mount(lib, { onAction: (e) => events.push(e) });
    h.update('root = Stack([Button("Say hi", @ToAssistant("Hi"))])');
    $<HTMLButtonElement>(".oui3-button").click();
    await h.settle();
    expect(events).toHaveLength(1);
    expect(events[0]).toMatchObject({ type: "continue_conversation", humanFriendlyMessage: "Hi" });
  });

  it("with no action, sends its label", async () => {
    const events: ActionEvent[] = [];
    h = mount(lib, { onAction: (e) => events.push(e) });
    h.update('root = Stack([Button("Tell me more")])');
    $<HTMLButtonElement>(".oui3-button").click();
    await h.settle();
    expect(events[0]).toMatchObject({
      type: "continue_conversation",
      humanFriendlyMessage: "Tell me more",
    });
  });

  it("while streaming, it is disabled and clicking does nothing", async () => {
    const events: ActionEvent[] = [];
    h = mount(lib, { onAction: (e) => events.push(e) });
    h.update('root = Stack([Button("Say hi", @ToAssistant("Hi"))])', true);
    const button = $<HTMLButtonElement>(".oui3-button");
    expect(button.disabled).toBe(true);
    button.dispatchEvent(new MouseEvent("click"));
    await h.settle();
    expect(events).toHaveLength(0);
    // The same element comes alive when the reply ends.
    h.update('root = Stack([Button("Say hi", @ToAssistant("Hi"))])', false);
    expect(button.disabled).toBe(false);
  });

  it("share renders a small icon button that triggers @CopyToClipboard", async () => {
    const events: ActionEvent[] = [];
    h = mount(lib, { onAction: (e) => events.push(e) });
    h.update(
      'root = Stack([Button("Spec", @ToAssistant("x"), "primary", @CopyToClipboard("42 mm"))])',
    );
    const share = $<HTMLButtonElement>(".oui3-button--icon");
    expect(share.hidden).toBe(false);
    share.click();
    await h.settle();
    expect(events).toEqual([
      expect.objectContaining({ type: "CopyToClipboard", params: { text: "42 mm" } }),
    ]);
  });

  it("share with @OpenUrl shows a link icon and opens the url", async () => {
    const events: ActionEvent[] = [];
    h = mount(lib, { onAction: (e) => events.push(e) });
    h.update(
      'root = Stack([Button("Docs", @ToAssistant("x"), "secondary", @OpenUrl("https://a.b"))])',
    );
    const share = $<HTMLButtonElement>(".oui3-button--icon");
    expect(share.title).toBe("Open link");
    share.click();
    await h.settle();
    expect(events[0]).toMatchObject({ type: "open_url", params: { url: "https://a.b" } });
  });
});
