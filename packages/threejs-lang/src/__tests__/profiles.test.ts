// Tests for the point-based shapes (Tube, Lathe, Extrude) and the extra primitives.
import * as THREE from "three";
import { afterEach, describe, expect, it, vi } from "vitest";
import { createLibrary } from "../library";
import { Figure } from "../scene/Figure";
import { Plane, Sphere, Torus } from "../scene/parts/primitives";
import { Extrude, Lathe, Tube } from "../scene/parts/profiles";
import { mount, type Harness } from "./helpers";

const lib = createLibrary({
  components: [Figure, Sphere, Torus, Plane, Tube, Lathe, Extrude],
  root: "Figure",
});
let h: Harness;
afterEach(() => {
  h?.dispose();
  vi.restoreAllMocks();
});

const cases: [string, new (...a: never[]) => THREE.BufferGeometry][] = [
  ["Sphere(0.4)", THREE.SphereGeometry],
  ["Torus(0.5, 0.1)", THREE.TorusGeometry],
  ["Plane([2, 1])", THREE.PlaneGeometry],
  ["Tube([[0,0,0], [1,1,0], [2,0,0]], 0.05)", THREE.TubeGeometry],
  ["Lathe([[0.1, 0], [0.3, 0.5], [0.2, 1]])", THREE.LatheGeometry],
  ["Extrude([[0,0], [1,0], [1,1], [0,1]], 0.2)", THREE.ExtrudeGeometry],
];

describe("shapes", () => {
  for (const [call, Geometry] of cases) {
    it(`${call} builds one ${Geometry.name} and keeps its Mesh across chunks`, () => {
      h = mount(lib);
      const text = `root = Figure("t", [p])\np = ${call}`;
      h.update(text.slice(0, text.length - 3), true);
      const first = h.meshes()[0];
      h.update(text.slice(0, text.length - 1), true);
      h.update(text, false);
      const meshes = h.meshes();
      expect(meshes).toHaveLength(1);
      expect(meshes[0]!.geometry).toBeInstanceOf(Geometry);
      if (first) expect(meshes[0]!.uuid).toBe(first.uuid);
    });
  }

  it("too few points render nothing and warn once", () => {
    const warn = vi.spyOn(console, "warn").mockImplementation(() => {});
    h = mount(lib);
    h.update('root = Figure("t", [a, b])\na = Tube([[0,0,0]])\nb = Extrude([[0,0],[1,0]])');
    for (const m of h.meshes()) {
      expect(m.geometry.getAttribute("position")).toBeUndefined();
    }
    const tube = warn.mock.calls.filter((c) => String(c[0]).includes("Tube"));
    const extrude = warn.mock.calls.filter((c) => String(c[0]).includes("Extrude"));
    expect(tube).toHaveLength(1);
    expect(extrude).toHaveLength(1);
  });

  it("a Lathe profile streaming point by point updates the same Mesh", () => {
    h = mount(lib);
    const head = 'root = Figure("t", [v])\nv = Lathe([[0.1, 0], [0.3, 0.5]';
    h.update(head + "])", true);
    const mesh = h.meshes()[0]!;
    const g1 = mesh.geometry;
    h.update(head + ", [0.2, 1]])", true);
    h.update(head + ", [0.2, 1], [0.25, 1.2]])", false);
    expect(h.meshes()[0]).toBe(mesh);
    expect(mesh.geometry).not.toBe(g1);
    expect(mesh.geometry).toBeInstanceOf(THREE.LatheGeometry);
  });

  it("a Plane is double-sided and has no outline", () => {
    h = mount(lib);
    h.update('root = Figure("t", [p])\np = Plane([2, 1], [0,0,0], "paint:#5E8DB5")');
    const mesh = h.meshes()[0]!;
    expect((mesh.material as THREE.Material).side).toBe(THREE.DoubleSide);
    expect(mesh.children.filter((c) => c.userData.oui3Outline)).toHaveLength(0);
  });

  it("supports solid cutaway Sphere/Lathe shells and horizontal Extrude plates with mirror", () => {
    h = mount(lib);
    h.update(
      'root = Figure("t", [crust, shell, wing])\ncrust = Sphere(0.8, [0,0,0], "paint:#4A8FE7", { inner: 0.55, arc: 260 })\nshell = Lathe([[0.3, -0.5], [0.45, 0], [0.35, 0.5]], [2,0,0], "alu", { thick: 0.04, arc: 220, axis: "x" })\nwing = Extrude([[0, 0.2], [0.8, 0.2], [0.5, 1.3], [0.1, 1.3]], 0.05, [0, 0, 0], "paint:#7FB7E6", { axis: "y", bevel: 0.01, mirror: "z" })',
    );
    // crust (1) + shell (1) + wing with mirror:"z" (2) = 4 solid meshes.
    const meshes = h.meshes();
    expect(meshes).toHaveLength(4);
    for (const m of meshes) {
      expect(m.geometry.getAttribute("position").count).toBeGreaterThan(20);
    }
  });
});
