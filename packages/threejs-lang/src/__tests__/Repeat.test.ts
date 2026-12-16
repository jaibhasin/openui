// Tests for Repeat: ring layout, count changes, the hidden template, streaming and the registry.
import * as THREE from "three";
import { afterEach, describe, expect, it, vi } from "vitest";
import { createLibrary } from "../library";
import { Label } from "../scene/callouts/Label";
import { Figure } from "../scene/Figure";
import { Box } from "../scene/parts/primitives";
import { Repeat } from "../scene/Repeat";
import { mount, Probe, probed, type Harness } from "./helpers";

const lib = createLibrary({ components: [Figure, Box, Repeat, Label, Probe], root: "Figure" });
let h: Harness;
afterEach(() => {
  h?.dispose();
  vi.restoreAllMocks();
});

const program = (count: string, extra = "") =>
  `root = Figure("t", [fan${extra ? ", l" : ""}, p])\np = Probe()\nblade = Box([0.1, 0.6, 0.02], [0, 0, 0], "alu")\nfan = Repeat(blade, ${count}, { ring: { radius: 1 } })${extra}`;

/** The copies: direct children of the Repeat's spinner. */
const copies = (h: Harness) => {
  // A count of the wrong type can make lang-core leave the Repeat out: no copies either way.
  const repeat = h.figureRoot().children.find((c) => c.name === "Repeat");
  return repeat?.getObjectByName("spinner")!.children ?? [];
};

describe("Repeat", () => {
  it("places 12 copies evenly around a ring, sharing one geometry", () => {
    h = mount(lib);
    h.update(program("12"));
    const cs = copies(h);
    expect(cs).toHaveLength(12);
    const angles = cs.map((c) => Math.atan2(-c.position.z, c.position.x));
    cs.forEach((c) => expect(Math.hypot(c.position.x, c.position.z)).toBeCloseTo(1, 6));
    for (let i = 1; i < 12; i++) {
      const d = (((angles[i]! - angles[i - 1]!) % (2 * Math.PI)) + 2 * Math.PI) % (2 * Math.PI);
      expect(d).toBeCloseTo(Math.PI / 6, 6);
    }
    const geometries = new Set(h.meshes().map((m) => m.geometry));
    expect(geometries.size).toBe(1);
  });

  it("count 12 → 8 drops 4 copies without disposing the geometry", () => {
    h = mount(lib);
    h.update(program("12"));
    const geometry = h.meshes()[0]!.geometry;
    const dispose = vi.spyOn(geometry, "dispose");
    const before = copies(h).slice(0, 8);
    h.update(program("8"));
    expect(copies(h)).toHaveLength(8);
    copies(h).forEach((c, i) => expect(c).toBe(before[i]));
    expect(dispose).not.toHaveBeenCalled();
  });

  it("keeps the template out of the scene", () => {
    h = mount(lib);
    h.update(program("12"));
    expect(h.meshes()).toHaveLength(12);
  });

  it("streams the template in place; copies follow the final size", () => {
    h = mount(lib);
    const full = program("6");
    const at = full.indexOf("0.6");
    h.update(full.slice(0, at), true);
    h.update(full.slice(0, at + 20), true);
    h.update(full, false);
    const sizes = h.meshes().map((m) => {
      m.geometry.computeBoundingBox();
      return m.geometry.boundingBox!.getSize(new THREE.Vector3()).y;
    });
    expect(sizes).toHaveLength(6);
    sizes.forEach((y) => expect(y).toBeCloseTo(0.6));
  });

  it("a Label on the template points at the first copy", () => {
    h = mount(lib);
    h.update(program("4", '\nl = Label(blade, "blade")'));
    h.frame();
    const label = h.container.querySelector<HTMLElement>(".oui3-label")!;
    expect(label.hidden).toBe(false);
    expect(probed.ctx!.parts.get("blade")).toBe(copies(h)[0]);
  });

  it("clamps a huge count to 256 with one warning; 0 or text renders nothing", () => {
    const warn = vi.spyOn(console, "warn").mockImplementation(() => {});
    h = mount(lib);
    h.update(program("100000"));
    expect(copies(h)).toHaveLength(256);
    expect(warn.mock.calls.filter((c) => String(c[0]).includes("Repeat"))).toHaveLength(1);
    h.update(program("0"));
    expect(copies(h)).toHaveLength(0);
    h.update(program('"x"'));
    expect(copies(h)).toHaveLength(0);
  });
});
