// Tests for Group: children placement, explode (incl. from state) and spin.
import * as THREE from "three";
import { afterEach, describe, expect, it, vi } from "vitest";
import { createLibrary } from "../library";
import { createFrameLoop } from "../loop/frameLoop";
import { Figure } from "../scene/Figure";
import { Group } from "../scene/Group";
import { applySpin } from "../scene/motion/effects";
import { Box } from "../scene/parts/primitives";
import { fakeRaf, mount, Probe, probed, type Harness } from "./helpers";

const lib = createLibrary({ components: [Figure, Group, Box, Probe], root: "Figure" });
let h: Harness;
afterEach(() => {
  h?.dispose();
  vi.restoreAllMocks();
});

const parts = (explode: string) =>
  `root = Figure("t", [g, p])\np = Probe()\ng = Group([a, b], [0,0,0], { explode: ${explode} })\na = Box([1,1,1], [-1,0,0])\nb = Box([1,1,1], [1,0,0])`;
/** The part roots (Groups) of the Boxes inside the Group, in order. */
const boxRoots = (h: Harness) => h.meshes().map((m) => m.parent!);

describe("Group", () => {
  it("mounts its children inside it", () => {
    h = mount(lib);
    h.update(parts("0"));
    const group = h.figureRoot().children.find((c) => c.name === "Group")!;
    expect(boxRoots(h).every((r) => r.parent!.parent === group)).toBe(true);
  });

  it("explode 0 → 1 → 0 returns children exactly to rest", async () => {
    h = mount(lib);
    h.update(parts("0"));
    await h.settle();
    const rest = boxRoots(h).map((r) => r.position.clone());
    h.update(parts("1"));
    await h.settle();
    const out = boxRoots(h).map((r) => r.position.clone());
    expect(out[0]!.x).toBeLessThan(rest[0]!.x);
    expect(out[1]!.x).toBeGreaterThan(rest[1]!.x);
    h.update(parts("0"));
    await h.settle();
    boxRoots(h).forEach((r, i) => expect(r.position.equals(rest[i]!)).toBe(true));
  });

  it("explode read from $e follows the store without re-creating children", async () => {
    h = mount(lib);
    h.update("$e = 0\n" + parts("$e"));
    await h.settle();
    const before = h.meshes().map((m) => m.uuid);
    const restX = boxRoots(h)[1]!.position.x;
    probed.ctx!.view.store.set("$e", 0.5);
    await h.settle();
    expect(h.meshes().map((m) => m.uuid)).toEqual(before);
    expect(boxRoots(h)[1]!.position.x).toBeGreaterThan(restX);
  });

  it("a spin of 1 turns 2π over 10 s", () => {
    const f = fakeRaf();
    const loop = createFrameLoop(f.raf);
    const obj = new THREE.Object3D();
    const stop = applySpin(obj, 1, "y", loop);
    for (let i = 0; i < 625; i++) f.step(16);
    stop();
    expect(obj.rotation.y).toBeCloseTo(Math.PI * 2, 6);
  });
});
