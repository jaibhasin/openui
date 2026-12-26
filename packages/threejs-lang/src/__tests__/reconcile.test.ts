// Tests for the keyed reconciler: identity across chunks, skips, keys, order and layers.
import * as THREE from "three";
import { CSS2DObject } from "three/addons/renderers/CSS2DRenderer.js";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { createReconciler } from "../reconciler/reconcile";
import { baseContext, el, resetSpies, spies, testLibrary } from "./testLibrary";

let container: HTMLElement;
const host = () => ({ layer: "html" as const, parent: container });
const count = (spy: typeof spies.create, name: string) =>
  spy.mock.calls.filter((c) => c[0] === name).length;

beforeEach(() => {
  resetSpies();
  container = document.createElement("div");
});
afterEach(() => vi.restoreAllMocks());

const list = (children: unknown[]) => el("List", { children }, "root", "root");
const box = (text: string, id: string) => el("Box2", { text }, id, id);

describe("reconcile", () => {
  it("keeps instance identity across chunks", () => {
    const r = createReconciler(testLibrary, baseContext());
    r.render(list([box("a", "a")]), host());
    const first = container.querySelector(".box2");
    r.render(list([box("a", "a"), box("b", "b")]), host());
    const boxes = container.querySelectorAll(".box2");
    expect(boxes).toHaveLength(2);
    expect(boxes[0]).toBe(first);
    expect(count(spies.create, "Box2")).toBe(2);
  });

  it("skips update when rendersSame", () => {
    const r = createReconciler(testLibrary, baseContext());
    r.render(list([box("a", "a")]), host());
    const updates = spies.update.mock.calls.length;
    r.render(list([box("a", "a")]), host());
    expect(spies.update.mock.calls.length).toBe(updates);
  });

  it("finds what is on the page for an element of the last tree, also after an equal one", () => {
    const r = createReconciler(testLibrary, baseContext());
    r.render(list([box("a", "a")]), host());
    const second = box("a", "a");
    r.render(list([second]), host());
    expect((r.find(second)!.instance as HTMLElement).textContent).toBe("a");
    expect(r.find(box("a", "a"))).toBeUndefined();
  });

  it("tries a failed update again under an equal parent", () => {
    const r = createReconciler(testLibrary, baseContext());
    r.render(list([box("a", "a")]), host());
    r.render(list([box("boom", "a")]), host());
    const tried = () => count(spies.update, "Box2");
    const before = tried();
    r.render(list([box("boom", "a")]), host());
    expect(tried()).toBe(before + 1);
  });

  it("partial node updates in place", () => {
    const r = createReconciler(testLibrary, baseContext());
    r.render(list([{ ...box("Mon", "a"), partial: true }]), host());
    const first = container.querySelector(".box2")!;
    r.render(list([box("Monthly", "a")]), host());
    expect(count(spies.create, "Box2")).toBe(1);
    expect(container.querySelector(".box2")).toBe(first);
    expect(first.textContent).toBe("Monthly");
  });

  it("type change at same key replaces instance", () => {
    const r = createReconciler(testLibrary, baseContext());
    r.render(list([box("a", "a")]), host());
    r.render(list([el("Para", { text: "a" }, "a", "a")]), host());
    expect(count(spies.dispose, "Box2")).toBe(1);
    expect(count(spies.create, "Para")).toBe(1);
    expect(container.querySelector(".box2")).toBeNull();
    expect(container.querySelector("p")!.textContent).toBe("a");
  });

  it("removed key is disposed", () => {
    const r = createReconciler(testLibrary, baseContext());
    r.render(list([box("a", "a"), box("b", "b")]), host());
    r.render(list([box("a", "a")]), host());
    expect(count(spies.dispose, "Box2")).toBe(1);
    expect(container.querySelectorAll(".box2")).toHaveLength(1);
    expect(r.instanceCount()).toBe(2);
  });

  it("sibling order follows source order", () => {
    const r = createReconciler(testLibrary, baseContext());
    r.render(list([box("a", "a"), box("b", "b"), box("c", "c")]), host());
    r.render(list([box("c", "c"), box("a", "a"), box("b", "b")]), host());
    const texts = [...container.querySelectorAll(".box2")].map((e) => e.textContent);
    expect(texts).toEqual(["c", "a", "b"]);
    expect(count(spies.create, "Box2")).toBe(3);
  });

  it("nested arrays are flattened", () => {
    const r = createReconciler(testLibrary, baseContext());
    r.render(list([[box("a", "a"), box("b", "b")], box("c", "c")]), host());
    const texts = [...container.querySelectorAll(".box2")].map((e) => e.textContent);
    expect(texts).toEqual(["a", "b", "c"]);
  });

  it("repeated componentId gets distinct instances", () => {
    const r = createReconciler(testLibrary, baseContext());
    const pins = (n: number) =>
      list([Array.from({ length: n }, (_, i) => el("Box2", { text: `p${i}` }, "pins.1"))]);
    r.render(pins(4), host());
    const firstFour = [...container.querySelectorAll(".box2")];
    expect(firstFour).toHaveLength(4);
    expect(count(spies.create, "Box2")).toBe(4);

    r.render(pins(5), host());
    const five = [...container.querySelectorAll(".box2")];
    expect(count(spies.create, "Box2")).toBe(5);
    expect(five.slice(0, 4)).toEqual(firstFour);
    for (let i = 0; i < 4; i++) expect(five[i]).toBe(firstFour[i]);

    r.render(pins(3), host());
    expect(count(spies.dispose, "Box2")).toBe(2);
    const three = [...container.querySelectorAll(".box2")];
    expect(three).toHaveLength(3);
    for (let i = 0; i < 3; i++) expect(three[i]).toBe(firstFour[i]);
  });

  it("unresolved child renders nothing", () => {
    const r = createReconciler(testLibrary, baseContext());
    r.render(list([null, { type: "ref", name: "later" }, box("a", "a"), undefined]), host());
    expect(container.querySelector(".list")!.childNodes).toHaveLength(1);
  });

  it("strings in an HTML slot render as text nodes", () => {
    const r = createReconciler(testLibrary, baseContext());
    r.render(list(["hello ", 42]), host());
    expect(container.querySelector(".list")!.textContent).toBe("hello 42");
  });

  it("object3d outside a Figure is skipped with one warning", () => {
    const warn = vi.spyOn(console, "warn").mockImplementation(() => {});
    const r = createReconciler(testLibrary, baseContext());
    r.render(list([el("Cube", {}, "c1"), el("Cube", {}, "c2")]), host());
    r.render(list([el("Cube", {}, "c1"), el("Cube", {}, "c2")]), host());
    expect(container.querySelector(".list")!.childNodes).toHaveLength(0);
    expect(warn).toHaveBeenCalledTimes(1);
    expect(String(warn.mock.calls[0]![0])).toContain("Cube");
  });

  it("html child of an object3d host is wrapped in a CSS2DObject", () => {
    const css2d = { add: vi.fn(), remove: vi.fn() };
    const r = createReconciler(testLibrary, baseContext({ figure: { css2d } as never }));
    const group = new THREE.Group();
    r.render(el("Scene3", { children: [box("label", "l"), el("Cube", {}, "c")] }, "root"), {
      layer: "object3d",
      parent: group,
    });
    const scene = group.children[0]!;
    const wrapped = scene.children.find((c) => c instanceof CSS2DObject) as CSS2DObject;
    expect(wrapped).toBeDefined();
    expect(wrapped.element.textContent).toBe("label");
    expect(css2d.add).toHaveBeenCalledWith(wrapped);
    expect(scene.children.some((c) => c instanceof THREE.Mesh)).toBe(true);
  });

  it("registers object3d parts by statementId and componentId", () => {
    const base = baseContext();
    const r = createReconciler(testLibrary, base);
    const group = new THREE.Group();
    r.render(el("Scene3", { children: [el("Cube", {}, "chip", "chip")] }, "root"), {
      layer: "object3d",
      parent: group,
    });
    expect(base.parts.get("chip")).toBeInstanceOf(THREE.Mesh);
    r.render(el("Scene3", { children: [] }, "root"), { layer: "object3d", parent: group });
    expect(base.parts.get("chip")).toBeUndefined();
  });

  it("dispose disposes every instance", () => {
    const r = createReconciler(testLibrary, baseContext());
    r.render(list([box("a", "a"), box("b", "b")]), host());
    r.dispose();
    expect(count(spies.dispose, "Box2")).toBe(2);
    expect(count(spies.dispose, "List")).toBe(1);
    expect(r.instanceCount()).toBe(0);
    expect(container.childNodes).toHaveLength(0);
  });
});
