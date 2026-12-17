// Tests for the ink outline (inverted hull) on opaque parts.
import * as THREE from "three";
import { afterEach, describe, expect, it, vi } from "vitest";
import { createLibrary } from "../library";
import { Figure } from "../scene/Figure";
import { Box } from "../scene/parts/primitives";
import { mount, type Harness } from "./helpers";

const lib = createLibrary({ components: [Figure, Box], root: "Figure" });
let h: Harness;
afterEach(() => {
  h?.dispose();
  vi.restoreAllMocks();
});

const hullsOf = (mesh: THREE.Mesh) =>
  mesh.children.filter((c) => c.userData.oui3Outline) as THREE.Mesh[];

describe("ink outline", () => {
  it("turning the Figure's outline off and on removes and restores existing hulls", () => {
    h = mount(lib);
    const text = (on: boolean) =>
      `root = Figure("t", [b], {outline: ${on}})\nb = Box([1,1,1], [0,0,0], "alu")`;
    h.update(text(true));
    const mesh = h.meshes()[0]!;
    expect(hullsOf(mesh)).toHaveLength(1);
    h.update(text(false));
    expect(h.meshes()[0]).toBe(mesh);
    expect(hullsOf(mesh)).toHaveLength(0);
    h.update(text(true));
    expect(hullsOf(mesh)).toHaveLength(1);
  });

  it("an alu Box has exactly one back-face hull with the Figure's outline material", () => {
    h = mount(lib);
    h.update('root = Figure("t", [b])\nb = Box([1,1,1], [0,0,0], "alu")');
    const hulls = hullsOf(h.meshes()[0]!);
    expect(hulls).toHaveLength(1);
    const material = hulls[0]!.material as THREE.ShaderMaterial;
    expect(material.side).toBe(THREE.BackSide);
    expect(material.name).toBe("oui3-outline");
  });

  it("merges vertices so a plain box's hull has no duplicate positions", () => {
    h = mount(lib);
    h.update('root = Figure("t", [b])\nb = Box([1,1,1])');
    const hull = hullsOf(h.meshes()[0]!)[0]!;
    const pos = hull.geometry.getAttribute("position");
    const seen = new Set<string>();
    for (let i = 0; i < pos.count; i++) {
      seen.add(`${pos.getX(i).toFixed(4)},${pos.getY(i).toFixed(4)},${pos.getZ(i).toFixed(4)}`);
    }
    expect(seen.size).toBe(pos.count);
    expect(pos.count).toBe(8);
  });

  it("is skipped for glass, glow, outline:false and Figures with outline off", () => {
    h = mount(lib);
    h.update(
      'root = Figure("t", [a, b, c])\na = Box([1,1,1], [0,0,0], "glass")\nb = Box([1,1,1], [2,0,0], "glow:#5E8DB5")\nc = Box([1,1,1], [4,0,0], "alu", { outline: false })',
    );
    for (const m of h.meshes()) expect(hullsOf(m)).toHaveLength(0);
    h.dispose();

    h = mount(lib);
    h.update('root = Figure("t", [a], { outline: false })\na = Box([1,1,1], [0,0,0], "alu")');
    expect(hullsOf(h.meshes()[0]!)).toHaveLength(0);
  });

  it("never catches a raycast", () => {
    h = mount(lib);
    h.update('root = Figure("t", [b])\nb = Box([1,1,1], [0,0,0], "alu")');
    const mesh = h.meshes()[0]!;
    const hull = hullsOf(mesh)[0]!;
    const raycaster = new THREE.Raycaster(new THREE.Vector3(0, 0, 5), new THREE.Vector3(0, 0, -1));
    h.figureRoot().updateMatrixWorld(true);
    // Force full scale (the enter animation may still be running).
    mesh.parent!.scale.setScalar(1);
    h.figureRoot().updateMatrixWorld(true);
    const hits = raycaster.intersectObjects(h.figureRoot().children, true);
    expect(hits.length).toBeGreaterThan(0);
    expect(hits.every((hit) => hit.object !== hull)).toBe(true);
    expect(hits[0]!.object).toBe(mesh);
  });

  it("two same-size Boxes share one hull geometry, released when both go", () => {
    h = mount(lib);
    h.update('root = Figure("t", [a, b])\na = Box([1,2,1])\nb = Box([1,2,1], [3,0,0])');
    const [a, b] = h.meshes();
    const ga = hullsOf(a!)[0]!.geometry;
    expect(hullsOf(b!)[0]!.geometry).toBe(ga);
    const dispose = vi.spyOn(ga, "dispose");
    h.update('root = Figure("t", [a])\na = Box([1,2,1])');
    expect(dispose).not.toHaveBeenCalled();
    h.update('root = Figure("t", [])');
    expect(dispose).toHaveBeenCalledTimes(1);
  });

  it("sets the width to 0.006 x the framed radius", async () => {
    h = mount(lib);
    // A box whose bounding sphere radius is 2: half-diagonal sqrt(3)·s/2 = 2.
    const s = 4 / Math.sqrt(3);
    h.update(`root = Figure("t", [b])\nb = Box([${s}, ${s}, ${s}])`);
    await h.settle();
    const hull = hullsOf(h.meshes()[0]!)[0]!;
    const width = (hull.material as THREE.ShaderMaterial).uniforms.uWidth!.value as number;
    expect(width).toBeCloseTo(0.012, 4);
  });
});

describe("ghost shells and see-through parts", () => {
  const edgesOf = (mesh: THREE.Mesh) =>
    mesh.children.filter((c) => c.name === "edges") as THREE.LineSegments[];

  it('a "ghost" part is see-through, has no hull, and draws its edges in its own shade', () => {
    h = mount(lib);
    h.update('root = Figure("t", [b])\nb = Box([1,1,1], [0,0,0], "ghost:#5E8DB5")');
    const mesh = h.meshes()[0]!;
    const material = mesh.material as THREE.MeshPhysicalMaterial;
    expect(material.transparent).toBe(true);
    expect(material.opacity).toBeLessThan(0.5);
    expect(material.depthWrite).toBe(false);
    expect(hullsOf(mesh)).toHaveLength(0);
    const [edges] = edgesOf(mesh);
    expect(edges).toBeDefined();
    expect(edges!.userData.oui3NoBounds).toBe(true);
    // Darker than the tint, but still a blue.
    const c = (edges!.material as THREE.LineBasicMaterial).color;
    expect(c.b).toBeGreaterThan(c.r);
    expect(c.getHSL({ h: 0, s: 0, l: 0 }).l).toBeLessThan(
      material.color.getHSL({ h: 0, s: 0, l: 0 }).l,
    );
  });

  it("a part faded with opacity swaps its hull for edges, and back", () => {
    h = mount(lib);
    const text = (opacity: number) =>
      `root = Figure("t", [b])\nb = Box([1,1,1], [0,0,0], "alu", {opacity: ${opacity}})`;
    h.update(text(0.3));
    const mesh = h.meshes()[0]!;
    expect(hullsOf(mesh)).toHaveLength(0);
    expect(edgesOf(mesh)).toHaveLength(1);
    h.update(text(1));
    expect(hullsOf(mesh)).toHaveLength(1);
    expect(edgesOf(mesh)).toHaveLength(0);
  });

  it('"ghost" alone is a grey ghost', async () => {
    const { parseMaterial } = await import("../scene/materials");
    expect(parseMaterial("ghost")).toEqual({ kind: "ghost", color: "#b8c4cf" });
    expect(parseMaterial("Ghost:#ABC")).toEqual({ kind: "ghost", color: "#aabbcc" });
    expect(parseMaterial("ghost:blue")).toBeNull();
  });
});
