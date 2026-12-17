// Tests for Box and Cyl: geometry, materials, identity across chunks, clicks and bad values.
import * as THREE from "three";
import { RoundedBoxGeometry } from "three/addons/geometries/RoundedBoxGeometry.js";
import { afterEach, describe, expect, it, vi } from "vitest";
import { createLibrary } from "../library";
import { Figure } from "../scene/Figure";
import { Box, Cyl, Gear, Helix } from "../scene/parts/primitives";
import { mount, type Harness } from "./helpers";

const lib = createLibrary({ components: [Figure, Box, Cyl, Gear, Helix], root: "Figure" });
let h: Harness;
afterEach(() => {
  h?.dispose();
  vi.restoreAllMocks();
});

describe("Box", () => {
  it("builds a bevelled box with the alu material", () => {
    h = mount(lib);
    h.update(
      'root = Figure("t", [b])\nb = Box([1.75, 3.55, 0.16], [0,0,0], "alu", { bevel: 0.08 })',
    );
    const meshes = h.meshes();
    expect(meshes).toHaveLength(1);
    expect(meshes[0]!.geometry).toBeInstanceOf(RoundedBoxGeometry);
    expect((meshes[0]!.material as THREE.Material).name).toBe("alu");
  });

  it("keeps the same Mesh across streamed chunks", () => {
    h = mount(lib);
    const text =
      'root = Figure("t", [b])\nb = Box([1.75, 3.55, 0.16], [0, 0.5, 0], "alu", { bevel: 0.08 })';
    // Chunks of a growing prefix: the Box appears at the first one with a size.
    const cut = text.indexOf("3.55");
    h.update(text.slice(0, cut), true);
    const first = h.meshes()[0]!;
    for (const end of [cut + 6, cut + 20, text.length]) h.update(text.slice(0, end), true);
    h.update(text, false);
    expect(h.meshes()).toHaveLength(1);
    expect(h.meshes()[0]!.uuid).toBe(first.uuid);
    expect(h.meshes()[0]!.parent!.position.y).toBe(0.5);
  });

  it("renders nonsense sizes with defaults or clamps, one warning, no throw", () => {
    const warn = vi.spyOn(console, "warn").mockImplementation(() => {});
    h = mount(lib);
    h.update(
      'root = Figure("t", [a, b, c])\na = Box("big")\nb = Box([-1, NaN, 2], [2, 0, 0])\nc = Box([1e9, 1, 1], [4, 0, 0])',
    );
    const sizes = h.meshes().map((m) => {
      m.geometry.computeBoundingBox();
      return m.geometry.boundingBox!.getSize(new THREE.Vector3());
    });
    expect(sizes).toHaveLength(3);
    expect(sizes[0]!.toArray()).toEqual([1, 1, 1]);
    // NaN is not a literal in OpenUI Lang: the parser drops it, leaving [-1, 2] (z defaults).
    expect(sizes[1]!.x).toBeCloseTo(0.001);
    for (const s of sizes) for (const v of s.toArray()) expect(v).toBeGreaterThan(0);
    expect(sizes[2]!.x).toBeCloseTo(1000);
    const boxWarnings = warn.mock.calls.filter((c) => String(c[0]).includes("Box"));
    expect(boxWarnings).toHaveLength(1);
  });
});

describe("Cyl", () => {
  it("turns to its axis", () => {
    h = mount(lib);
    h.update('root = Figure("t", [c])\nc = Cyl(0.16, 0.06, [0,0,0], "glass", { axis: "z" })');
    const mesh = h.meshes()[0]!;
    expect(mesh.geometry).toBeInstanceOf(THREE.CylinderGeometry);
    mesh.updateWorldMatrix(true, false);
    const up = new THREE.Vector3(0, 1, 0).transformDirection(mesh.matrixWorld);
    expect(up.x).toBeCloseTo(0, 6);
    expect(up.y).toBeCloseTo(0, 6);
    expect(up.z).toBeCloseTo(1, 6);
  });

  it("supports hollow inner walls, bevelled rims, partial arc cutaways and from/to struts", () => {
    h = mount(lib);
    h.update(
      'root = Figure("t", [shell, strut])\nshell = Cyl(0.5, 1.8, [0, 0, 0], "alu", { axis: "x", inner: 0.42, arc: 220, bevel: 0.02 })\nstrut = Cyl(0.04, 1, null, "steel", { from: [0, 0, 0], to: [1, 1, 0] })',
    );
    const meshes = h.meshes();
    expect(meshes).toHaveLength(2);
    expect(meshes[0]!.geometry.getAttribute("position").count).toBeGreaterThan(50);
    // Strut defaults its centre to the midpoint [0.5, 0.5, 0] and has length sqrt(2).
    expect(meshes[1]!.parent!.position.x).toBeCloseTo(0.5, 5);
    expect(meshes[1]!.parent!.position.y).toBeCloseTo(0.5, 5);
    meshes[1]!.geometry.computeBoundingBox();
    const hBox = meshes[1]!.geometry.boundingBox!;
    expect(hBox.max.y - hBox.min.y).toBeCloseTo(Math.SQRT2, 5);
  });
});

describe("Gear, Helix, mirror and cut", () => {
  it("builds a Gear with an axle bore and a Helix coil", () => {
    h = mount(lib);
    h.update(
      'root = Figure("t", [g, s])\ng = Gear(0.4, 18, 0.12, [0, 0, 0], "gold", { hole: 0.1, axis: "x" })\ns = Helix(0.2, 0.9, 7, 0.025, [1, 0, 0], "copper", { axis: "x" })',
    );
    const meshes = h.meshes();
    expect(meshes).toHaveLength(2);
    expect(meshes[0]!.geometry).toBeInstanceOf(THREE.ExtrudeGeometry);
    expect(meshes[1]!.geometry).toBeInstanceOf(THREE.TubeGeometry);
  });

  it("mirror adds symmetric twin meshes with ink outlines across one or two axes", () => {
    h = mount(lib);
    h.update(
      'root = Figure("t", [foot])\nfoot = Box([0.2, 0.1, 0.3], [0.6, -0.4, 0.5], "alu", { mirror: ["x", "z"] })',
    );
    // Primary mesh + 3 reflected twins = 4 corner feet, each with an outline hull.
    const meshes = h.meshes();
    expect(meshes).toHaveLength(4);
    for (const m of meshes) {
      expect(m.children.filter((c) => c.userData.oui3Outline)).toHaveLength(1);
    }
  });

  it("cut attaches a world clipping plane on a DoubleSide material clone", () => {
    h = mount(lib);
    h.update(
      'root = Figure("t", [b])\nb = Box([1, 1, 1], [0, 0, 0], "alu", { cut: "z", cutAt: 0.1 })',
    );
    const mat = h.meshes()[0]!.material as THREE.Material;
    expect(mat.side).toBe(THREE.DoubleSide);
    expect(mat.clippingPlanes).toHaveLength(1);
    expect(mat.clippingPlanes![0]!.normal.z).toBeCloseTo(-1, 5);
    expect(mat.clippingPlanes![0]!.constant).toBeCloseTo(0.1, 5);
  });
});

describe("onClick", () => {
  const program =
    '$sel = ""\nroot = Figure("t", [chip])\nchip = Box([1,1,1], [0,0,0], "alu", { name: "chip" }, @Set($sel, "chip"))';

  function click(h: Harness, mesh: THREE.Mesh) {
    vi.spyOn(THREE.Raycaster.prototype, "intersectObjects").mockReturnValue([
      { object: mesh, distance: 1, point: new THREE.Vector3() } as THREE.Intersection,
    ]);
    const el = h.entries[0]!.element;
    // jsdom lacks pointer capture, which OrbitControls uses on pointerdown.
    el.setPointerCapture = () => {};
    el.releasePointerCapture = () => {};
    el.getBoundingClientRect = () => ({ left: 0, top: 0, width: 100, height: 100 }) as DOMRect;
    el.dispatchEvent(new MouseEvent("pointerdown", { clientX: 50, clientY: 50 }));
    el.dispatchEvent(new MouseEvent("pointerup", { clientX: 51, clientY: 50 }));
  }

  it("runs the part's action on click", async () => {
    const onStateUpdate = vi.fn();
    h = mount(lib, { onStateUpdate });
    h.update(program);
    await h.settle();
    click(h, h.meshes()[0]!);
    await h.settle();
    const last = onStateUpdate.mock.calls.at(-1)?.[0];
    expect(last?.$sel).toBe("chip");
  });

  it("does nothing while streaming", async () => {
    const onStateUpdate = vi.fn();
    h = mount(lib, { onStateUpdate });
    h.update(program, true);
    click(h, h.meshes()[0]!);
    await h.settle();
    expect(onStateUpdate.mock.calls.some((c) => c[0]?.$sel === "chip")).toBe(false);
  });
});

describe("materials while streaming", () => {
  it("doesn't warn about a half-typed material, and warns about a bad one at the end", () => {
    const warn = vi.spyOn(console, "warn").mockImplementation(() => {});
    h = mount(lib);
    h.update('root = Figure("t", [b])\nb = Box([1,1,1], [0,0,0], "pai', true);
    h.update('root = Figure("t", [b])\nb = Box([1,1,1], [0,0,0], "paint:#26', true);
    expect(warn).not.toHaveBeenCalled();
    h.update('root = Figure("t", [b])\nb = Box([1,1,1], [0,0,0], "paint:#264C43")', false);
    expect((h.meshes()[0]!.material as THREE.Material).name).toBe("paint:#264c43");
    expect(warn).not.toHaveBeenCalled();
    h.update('root = Figure("t", [b])\nb = Box([1,1,1], [0,0,0], "titanium")', false);
    expect(warn).toHaveBeenCalledTimes(1);
  });
});
