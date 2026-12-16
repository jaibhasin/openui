// Tests for Box and Cyl: geometry, materials, identity across chunks, clicks and bad values.
import * as THREE from "three";
import { RoundedBoxGeometry } from "three/addons/geometries/RoundedBoxGeometry.js";
import { afterEach, describe, expect, it, vi } from "vitest";
import { createLibrary } from "../library";
import { Figure } from "../scene/Figure";
import { Box, Cyl } from "../scene/parts/primitives";
import { mount, type Harness } from "./helpers";

const lib = createLibrary({ components: [Figure, Box, Cyl], root: "Figure" });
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
