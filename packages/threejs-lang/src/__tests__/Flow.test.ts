// Tests for Flow particles.
import * as THREE from "three";
import { afterEach, describe, expect, it, vi } from "vitest";
import { createLibrary } from "../library";
import { Figure } from "../scene/Figure";
import { Flow, FlowSystem } from "../scene/motion/Flow";
import { mount, stubReducedMotion, type Harness } from "./helpers";

const lib = createLibrary({ components: [Figure, Flow], root: "Figure" });
let h: Harness;
afterEach(() => {
  h?.dispose();
  stubReducedMotion(false);
  vi.restoreAllMocks();
});

const v = (x: number, y: number, z: number) => new THREE.Vector3(x, y, z);

describe("FlowSystem", () => {
  it("spreads particles evenly along the arc length", () => {
    const s = new FlowSystem();
    s.set([v(0, 0, 0), v(1, 0, 0), v(1, 1, 0)], 0.6, 4); // length 2
    expect([0, 1, 2, 3].map((i) => s.distanceOf(i))).toEqual([0, 0.5, 1, 1.5]);
    const pos = s.geometry.getAttribute("position");
    expect([pos.getX(2), pos.getY(2)]).toEqual([1, 0]); // the corner
    expect(pos.getY(3)).toBeCloseTo(0.5, 6);
  });

  it("advances by speed·dt and wraps at the end", () => {
    const s = new FlowSystem();
    s.set([v(0, 0, 0), v(2, 0, 0)], 0.5, 2); // length 2
    s.step(1000); // 0.5 units
    expect(s.distanceOf(0)).toBeCloseTo(0.5, 6);
    expect(s.distanceOf(1)).toBeCloseTo(1.5, 6);
    s.step(2000); // 1 more unit: particle 1 goes past 2 and wraps to 0.5
    expect(s.distanceOf(0)).toBeCloseTo(1.5, 6);
    expect(s.distanceOf(1)).toBeCloseTo(0.5, 6);
    const pos = s.geometry.getAttribute("position");
    expect(pos.getX(1)).toBeCloseTo(0.5, 5);
  });
});

describe("Flow", () => {
  it("renders count points on the path", () => {
    h = mount(lib);
    h.update('root = Figure("t", [f])\nf = Flow([[0,0,0], [2,0,0]], "#7FB7E6", {count: 10})');
    let points: THREE.Points | undefined;
    h.figureRoot().traverse((o) => {
      if ((o as THREE.Points).isPoints) points = o as THREE.Points;
    });
    expect(points).toBeDefined();
    expect(points!.geometry.drawRange.count).toBe(10);
    expect((points!.material as THREE.PointsMaterial).color.getHexString()).toBe("7fb7e6");
  });

  it("under reduced motion the positions don't change between frames", async () => {
    stubReducedMotion(true);
    const frames: FrameRequestCallback[] = [];
    vi.stubGlobal("requestAnimationFrame", (cb: FrameRequestCallback) => frames.push(cb));
    h = mount(lib);
    h.update('root = Figure("t", [f])\nf = Flow([[0,0,0], [2,0,0]])');
    let points!: THREE.Points;
    h.figureRoot().traverse((o) => {
      if ((o as THREE.Points).isPoints) points = o as THREE.Points;
    });
    const before = Array.from(points.geometry.getAttribute("position").array);
    for (let t = 1; t <= 10; t++) for (const cb of frames.splice(0)) cb(t * 16);
    expect(frames).toHaveLength(0); // nothing keeps the loop alive
    expect(Array.from(points.geometry.getAttribute("position").array)).toEqual(before);
    vi.unstubAllGlobals();
  });

  it("moves between frames without reduced motion", () => {
    const frames: FrameRequestCallback[] = [];
    vi.stubGlobal("requestAnimationFrame", (cb: FrameRequestCallback) => frames.push(cb));
    h = mount(lib);
    h.update('root = Figure("t", [f])\nf = Flow([[0,0,0], [2,0,0]])');
    let points!: THREE.Points;
    h.figureRoot().traverse((o) => {
      if ((o as THREE.Points).isPoints) points = o as THREE.Points;
    });
    const before = Array.from(points.geometry.getAttribute("position").array);
    for (let t = 1; t <= 10; t++) for (const cb of frames.splice(0)) cb(t * 16);
    expect(Array.from(points.geometry.getAttribute("position").array)).not.toEqual(before);
    vi.unstubAllGlobals();
  });
});
