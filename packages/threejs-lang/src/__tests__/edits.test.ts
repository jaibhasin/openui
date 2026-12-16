// End-to-end through lang-core: incremental edits (mergeStatements), Query, Mutation, @Each and
// @Reset, all rendered with threeLibrary.
import { mergeStatements } from "@openuidev/lang-core";
import * as THREE from "three";
import { afterEach, describe, expect, it, vi } from "vitest";
import { threeLibrary } from "../libraries/threeLibrary";
import { Box } from "../scene/parts/primitives";
import { mount, type Harness } from "./helpers";

let h: Harness;
afterEach(() => {
  h?.dispose();
  vi.restoreAllMocks();
});

const PHONE = `root = Figure("Inside a phone", [body, screen, board, chip, battery, lChip], {tilt: 15})
body = Box([1.75, 3.55, 0.3], [0, 0, 0], "alu", {bevel: 0.12})
screen = Box([1.62, 3.4, 0.02], [0, 0, 0.16], "black", {bevel: 0.08})
board = Box([1.3, 1.1, 0.04], [0, 0.95, -0.08], "paint:#264C43", {bevel: 0.02})
chip = Box([0.43, 0.44, 0.08], [0.46, 0.52, 0.2], "paint:#343940", {bevel: 0.03})
battery = Box([1.3, 1.9, 0.08], [0, -0.6, -0.08], "paint:#c9c3b6", {bevel: 0.04})
lChip = Label(chip, "A-series chip")`;

const button = (text: string) =>
  [...h.container.querySelectorAll("button")].find((b) => b.textContent?.trim() === text)!;

async function until(check: () => boolean) {
  await vi.waitFor(() => expect(check()).toBe(true), { timeout: 1000, interval: 5 });
}

describe("incremental edits", () => {
  it("a patch to one statement changes only that mesh's material", () => {
    h = mount(threeLibrary);
    h.update(PHONE);
    const meshes = h.meshes();
    const uuids = meshes.map((m) => m.uuid);
    const materials = meshes.map((m) => m.material);

    const create = vi.spyOn(Box.component, "create");
    const merged = mergeStatements(PHONE, 'chip = Box([0.43,0.44,0.08], [0.46,0.52,0.2], "gold")');
    h.update(merged);

    const after = h.meshes();
    expect(create).not.toHaveBeenCalled();
    expect(after.map((m) => m.uuid)).toEqual(uuids);
    const changed = after.filter((m, i) => m.material !== materials[i]);
    expect(changed).toHaveLength(1);
    expect((changed[0]!.material as THREE.Material).name).toBe("gold");
    // It is the chip: the mesh whose box is 0.43 wide.
    const params = (
      changed[0]!.geometry as THREE.BufferGeometry & { parameters?: { width?: number } }
    ).parameters;
    changed[0]!.geometry.computeBoundingBox();
    const size = changed[0]!.geometry.boundingBox!.getSize(new THREE.Vector3());
    expect(params?.width ?? size.x).toBeCloseTo(0.43, 2);
  });
});

describe("queries and mutations", () => {
  it("a Query feeding a Metric shows the default, then the data", async () => {
    let resolve!: (v: unknown) => void;
    const part_specs = vi.fn(() => new Promise((r) => (resolve = r)));
    h = mount(threeLibrary, { toolProvider: { part_specs } });
    h.update(`root = Stack([m])
specs = Query("part_specs", {}, {rows: []})
m = Metric("Parts", @Count(specs.rows))`);
    const metric = () => h.container.querySelector(".oui3-metric")?.textContent ?? "";
    expect(metric()).toContain("0");
    await until(() => part_specs.mock.calls.length > 0);
    resolve({
      rows: [
        { part: "chip", value: 1 },
        { part: "lens", value: 2 },
        { part: "cell", value: 3 },
      ],
    });
    await until(() => metric().includes("3"));
    expect(part_specs).toHaveBeenCalledTimes(1);
  });

  it("a Mutation run by a Button, then @Set, gives $saved = true", async () => {
    const save_note = vi.fn(async (args: Record<string, unknown>) => args);
    h = mount(threeLibrary, { toolProvider: { save_note } });
    h.update(`$saved = false
root = Stack([b, t])
note = Mutation("save_note", {text: "hello"})
b = Button("Save", Action([@Run(note), @Set($saved, true)]))
t = Text($saved ? "saved" : "not saved")`);
    const text = () => h.container.querySelector(".oui3-text")?.textContent ?? "";
    expect(text()).toBe("not saved");
    button("Save").click();
    await until(() => text() === "saved");
    expect(save_note).toHaveBeenCalledWith({ text: "hello" });
  });
});

describe("iteration and reset", () => {
  it("@Each gives one mesh per item at its own position", () => {
    h = mount(threeLibrary);
    h.update(`root = Figure("t", [pins])
pins = @Each([0, 1, 2, 3], "i", Box([0.05, 0.2, 0.05], [i * 0.1, 0, 0], "gold"))`);
    const xs = h
      .meshes()
      .map((m) => m.parent!.position.x)
      .sort((a, b) => a - b);
    expect(xs).toHaveLength(4);
    [0, 0.1, 0.2, 0.3].forEach((x, i) => expect(xs[i]).toBeCloseTo(x, 9));
  });

  it("@Reset returns $explode to its default and the parts move back to rest", async () => {
    h = mount(threeLibrary);
    h.update(`$explode = 0
root = Stack([fig, open, close])
fig = Figure("t", [g])
g = Group([Box([0.5, 0.5, 0.5], [-0.5, 0, 0]), Box([0.5, 0.5, 0.5], [0.5, 0, 0])], [0, 0, 0], {explode: $explode})
open = Button("Open", @Set($explode, 1))
close = Button("Close", @Reset($explode))`);
    await h.settle();
    const xs = () => h.meshes().map((m) => m.parent!.position.x);
    expect(xs()).toEqual([-0.5, 0.5]);
    button("Open").click();
    await until(() => Math.abs(xs()[0]!) > 0.6);
    button("Close").click();
    await until(() => xs()[0] === -0.5 && xs()[1] === 0.5);
  });
});
