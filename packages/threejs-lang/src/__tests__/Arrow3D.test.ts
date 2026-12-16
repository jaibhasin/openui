// Tests for Arrow3D (shaft + cone head) and the pulse effect.
import * as THREE from "three";
import { afterEach, describe, expect, it, vi } from "vitest";
import { createLibrary } from "../library";
import { createFrameLoop } from "../loop/frameLoop";
import { Arrow3D } from "../scene/callouts/Arrow3D";
import { Figure } from "../scene/Figure";
import { applyPulse, PULSE_MS } from "../scene/motion/effects";
import { Box } from "../scene/parts/primitives";
import { fakeRaf, mount, stubReducedMotion, type Harness } from "./helpers";

const lib = createLibrary({ components: [Figure, Arrow3D, Box], root: "Figure" });
let h: Harness;
afterEach(() => {
  h?.dispose();
  stubReducedMotion(false);
  vi.restoreAllMocks();
});

describe("Arrow3D", () => {
  it("has a tube and a cone, the cone at the last point pointing along the last segment", () => {
    h = mount(lib);
    h.update('root = Figure("t", [a])\na = Arrow3D([[0,0,0], [1,0,0], [1,2,0]])');
    const meshes = h.meshes();
    const tube = meshes.find((m) => m.geometry instanceof THREE.TubeGeometry);
    const cone = meshes.find((m) => m.geometry instanceof THREE.ConeGeometry);
    expect(tube).toBeDefined();
    expect(cone).toBeDefined();
    expect(cone!.position.toArray()).toEqual([1, 2, 0]);
    // The cone's local +y (its tip direction) is the last segment's direction, +y here.
    const dir = new THREE.Vector3(0, 1, 0).applyQuaternion(cone!.quaternion);
    expect(dir.x).toBeCloseTo(0, 6);
    expect(dir.y).toBeCloseTo(1, 6);
    // The tip (the origin of the translated cone) sits on the last point.
    cone!.geometry.computeBoundingBox();
    expect(cone!.geometry.boundingBox!.max.y).toBeCloseTo(0, 6);
  });

  it("points along a diagonal last segment", () => {
    h = mount(lib);
    h.update('root = Figure("t", [a])\na = Arrow3D([[0,0,0], [1,1,1]])');
    const cone = h.meshes().find((m) => m.geometry instanceof THREE.ConeGeometry)!;
    const dir = new THREE.Vector3(0, 1, 0).applyQuaternion(cone.quaternion);
    const want = new THREE.Vector3(1, 1, 1).normalize();
    expect(dir.distanceTo(want)).toBeLessThan(1e-6);
  });

  it("defaults to a glow material with no outline", () => {
    h = mount(lib);
    h.update('root = Figure("t", [a])\na = Arrow3D([[0,0,0], [1,0,0]])');
    const tube = h.meshes().find((m) => m.geometry instanceof THREE.TubeGeometry)!;
    const mat = tube.material as THREE.Material;
    expect(
      mat.userData.oui3Kind ?? (mat.userData.oui3Source as THREE.Material)?.userData.oui3Kind,
    ).toBe("glow");
    expect(tube.children.filter((c) => c.userData.oui3Outline)).toHaveLength(0);
  });

  it("draws in: the shaft's draw range grows to the full length", () => {
    h = mount(lib);
    h.update('root = Figure("t", [a])\na = Arrow3D([[0,0,0], [2,0,0]])');
    const tube = h.meshes().find((m) => m.geometry instanceof THREE.TubeGeometry)!;
    const total = tube.geometry.index!.count;
    expect(tube.geometry.drawRange.count).toBeLessThan(total);
  });

  it("under reduced motion it's drawn at once", () => {
    stubReducedMotion(true);
    h = mount(lib);
    h.update('root = Figure("t", [a])\na = Arrow3D([[0,0,0], [2,0,0]])');
    const tube = h.meshes().find((m) => m.geometry instanceof THREE.TubeGeometry)!;
    expect(tube.geometry.drawRange.count).toBe(tube.geometry.index!.count);
  });

  it("one point renders nothing and warns once, after streaming", () => {
    const warn = vi.spyOn(console, "warn").mockImplementation(() => {});
    h = mount(lib);
    h.update('root = Figure("t", [a])\na = Arrow3D([[0,0,0]])', true);
    expect(warn).not.toHaveBeenCalled();
    h.update('root = Figure("t", [a])\na = Arrow3D([[0,0,0]])', false);
    const cone = h.meshes().find((m) => m.name === "arrowhead")!;
    expect(cone.visible).toBe(false);
    expect(warn.mock.calls.filter((c) => String(c[0]).includes("Arrow3D"))).toHaveLength(1);
  });
});

describe("pulse", () => {
  it("breathes 0 → 0.6 → 0 over 1.6 s on the part's own material", () => {
    const f = fakeRaf();
    const loop = createFrameLoop(f.raf);
    const base = new THREE.MeshStandardMaterial({ color: "#ff0000" });
    const own = base.clone();
    const stop = applyPulse(
      () => own,
      () => base,
      loop,
    );
    for (let i = 0; i < 50; i++) f.step(16); // 800 ms: the peak
    expect(own.emissiveIntensity).toBeCloseTo(0.6, 2);
    expect(own.emissive.getHexString()).toBe("ff0000");
    for (let i = 0; i < 50; i++) f.step(16); // 1600 ms: back down
    expect(own.emissiveIntensity).toBeCloseTo(0, 2);
    stop();
    expect(base.emissiveIntensity).toBe(1); // the shared one is never touched
    expect(PULSE_MS).toBe(1600);
  });

  it("a pulsing part returns to its base emissive when pulse turns false", async () => {
    h = mount(lib);
    const text = (p: boolean) =>
      `root = Figure("t", [b])\nb = Box([1,1,1], [0,0,0], "paint:#5E8DB5", {pulse: ${p}})`;
    h.update(text(true));
    const mesh = h.meshes()[0]!;
    const own = mesh.material as THREE.MeshStandardMaterial;
    const base = own.userData.oui3Source as THREE.MeshStandardMaterial;
    expect(base).toBeDefined();
    own.emissiveIntensity = 0.4; // as if mid-breath
    h.update(text(false));
    // Back on the shared material (the enter fade may still use a clone with base values).
    const now = mesh.material as THREE.MeshStandardMaterial;
    expect(now.emissiveIntensity).toBe(base.emissiveIntensity);
    expect(now.emissive.equals(base.emissive)).toBe(true);
  });
});
