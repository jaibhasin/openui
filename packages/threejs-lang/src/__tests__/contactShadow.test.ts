// Tests for the contact shadow under a Figure's object.
import * as THREE from "three";
import { afterEach, describe, expect, it } from "vitest";
import { createLibrary } from "../library";
import { Figure } from "../scene/Figure";
import { Group } from "../scene/Group";
import { Box } from "../scene/parts/primitives";
import { mount, Probe, probed, type Harness } from "./helpers";

const lib = createLibrary({ components: [Figure, Box, Probe], root: "Figure" });
let h: Harness;
afterEach(() => h?.dispose());

const shadowOf = () =>
  probed.ctx!.figure!.scene.getObjectByName("contact-shadow") as THREE.Mesh | undefined;

describe("contact shadow", () => {
  it("lies just under the object, a little wider than its footprint", async () => {
    h = mount(lib);
    h.update('root = Figure("t", [p, b])\np = Probe()\nb = Box([2, 1, 1], [0, 0.5, 0])');
    await h.settle();
    const shadow = shadowOf()!;
    expect(shadow.visible).toBe(true);
    expect(shadow.position.y).toBeLessThan(0);
    expect(shadow.position.y).toBeGreaterThan(-0.05);
    expect(shadow.scale.x).toBeGreaterThan(2);
    expect(shadow.scale.z).toBeGreaterThan(1);
    expect(shadow.scale.x).toBeGreaterThan(shadow.scale.z);
    // Not a part: no framing, no clicks.
    expect(shadow.userData.oui3NoBounds).toBe(true);
    expect(probed.ctx!.figure!.root.getObjectByName("contact-shadow")).toBeUndefined();
  });

  it("turns off with { shadow: false }", async () => {
    h = mount(lib);
    h.update('root = Figure("t", [p, b], {shadow: false})\np = Probe()\nb = Box([1, 1, 1])');
    await h.settle();
    expect((shadowOf()!.material as THREE.Material).visible).toBe(false);
  });

  it("shows no shadow for the parts of a hidden Group, and appears once it is shown", async () => {
    // The circuit-board sample: `hidden: !$showBoard` is true until `$showBoard = true` streams
    // in at the very end. The shadow used to show under the hidden board.
    const lib2 = createLibrary({ components: [Figure, Box, Group, Probe], root: "Figure" });
    h = mount(lib2);
    const program = (hidden: boolean) =>
      `root = Figure("t", [p, g])\np = Probe()\ng = Group([b], [0, 0, 0], { hidden: ${hidden} })\nb = Box([2, 1, 1])`;
    h.update(program(true));
    await h.settle();
    expect(shadowOf()!.visible).toBe(false);
    h.update(program(false));
    await h.settle();
    expect(shadowOf()!.visible).toBe(true);
  });

  it("is round under a spinning object", async () => {
    h = mount(lib);
    h.update('root = Figure("t", [p, b], {spin: 1})\np = Probe()\nb = Box([2, 0.2, 0.4])');
    await h.settle();
    const shadow = shadowOf()!;
    expect(shadow.scale.x).toBeCloseTo(shadow.scale.z);
  });
});
