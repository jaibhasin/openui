// Tests for Figure: viewport registration, children placement, resize, orbit and layering.
import * as THREE from "three";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { z } from "zod/v4";
import { createRenderer } from "../createRenderer";
import { createNoopBackend } from "../gpu/backend";
import { __resetSharedRendererForTests, acquireSharedRenderer } from "../gpu/sharedRenderer";
import { createLibrary, defineComponent } from "../library";
import type { RenderContext } from "../reconciler/context";
import { Figure } from "../scene/Figure";
import { Cube } from "./testLibrary";

/** A 3D probe part that records the context it was created with. */
const seen: { ctx: RenderContext | null; obj: THREE.Object3D | null } = { ctx: null, obj: null };
const Probe = defineComponent({
  name: "Probe",
  props: z.object({}),
  description: "test",
  component: {
    kind: "object3d",
    create(ctx) {
      seen.ctx = ctx;
      return (seen.obj = new THREE.Mesh(new THREE.BoxGeometry(1, 1, 1)));
    },
    update() {},
    dispose() {},
  },
});
const lib = createLibrary({ components: [Figure, Probe, Cube], root: "Figure" });

/** Collects ResizeObserver instances so a test can fire them. */
class FakeResizeObserver {
  static all: FakeResizeObserver[] = [];
  targets: Element[] = [];
  constructor(public cb: ResizeObserverCallback) {
    FakeResizeObserver.all.push(this);
  }
  observe(el: Element) {
    this.targets.push(el);
  }
  unobserve() {}
  disconnect() {}
  fire(el: Element, width: number, height: number) {
    this.cb([{ target: el, contentRect: { width, height } } as never], this as never);
  }
}

let container: HTMLElement;
beforeEach(() => {
  __resetSharedRendererForTests();
  FakeResizeObserver.all = [];
  seen.ctx = null;
  container = document.createElement("div");
  document.body.appendChild(container);
});
afterEach(() => {
  container.remove();
  __resetSharedRendererForTests();
  vi.unstubAllGlobals();
});

const program = 'root = Figure("Phone", [p])\np = Probe()';

describe("Figure", () => {
  it("registers exactly one viewport and unregisters it on dispose", () => {
    const gpu = createNoopBackend();
    const r = createRenderer(container, { library: lib, gpu });
    const shared = acquireSharedRenderer(gpu);
    const unregister = vi.fn();
    const register = vi.spyOn(shared, "register").mockImplementation(() => unregister);
    r.update(program, true);
    r.update(program, false);
    expect(register).toHaveBeenCalledTimes(1);
    r.dispose();
    expect(unregister).toHaveBeenCalledTimes(1);
    shared.release();
  });

  it("mounts children under the figure root and shows the title", () => {
    const r = createRenderer(container, { library: lib, gpu: createNoopBackend() });
    r.update(program, false);
    const handle = seen.ctx!.figure!;
    expect(seen.obj!.parent).toBe(handle.root);
    expect(handle.scene.children).toContain(handle.root);
    expect(container.querySelector(".oui3-figure-title")!.textContent).toBe("Phone");
    r.dispose();
  });

  it("keeps a finite aspect at zero size, then follows a resize", () => {
    vi.stubGlobal("ResizeObserver", FakeResizeObserver);
    const r = createRenderer(container, { library: lib, gpu: createNoopBackend() });
    r.update(program, false);
    const handle = seen.ctx!.figure!;
    const ro = FakeResizeObserver.all.find((o) => o.targets.includes(handle.element))!;
    ro.fire(handle.element, 0, 0);
    expect(Number.isFinite(handle.camera.aspect)).toBe(true);
    ro.fire(handle.element, 400, 200);
    expect(handle.camera.aspect).toBe(2);
    r.dispose();
  });

  it("disables orbit while streaming and enables it after the stream ends", () => {
    const r = createRenderer(container, { library: lib, gpu: createNoopBackend() });
    r.update(program, true);
    expect(seen.ctx!.figure!.controls.enabled).toBe(false);
    r.update(program, false);
    expect(seen.ctx!.figure!.controls.enabled).toBe(true);
    r.dispose();
  });

  it("draws the label layer above the shared canvas", () => {
    const r = createRenderer(container, { library: lib, gpu: createNoopBackend() });
    r.update(program, false);
    const labels = container.querySelector<HTMLElement>(".oui3-figure-labels")!;
    const canvas = acquireSharedRenderer();
    expect(zIndex(labels.style.zIndex)).toBeGreaterThan(
      zIndex(canvas.canvas.style.zIndex || "var(--oui3-canvas-z, 10)"),
    );
    canvas.release();
    r.dispose();
  });

  it("looks from the front, or from the side that `turn` asks for", async () => {
    const r = createRenderer(container, { library: lib, gpu: createNoopBackend() });
    /** How many degrees to the right of the front the camera stands. */
    const seenFrom = async (options: string) => {
      r.update(`root = Figure("Board", [p], ${options})\np = Probe()`, false);
      await Promise.resolve();
      const { x, z } = seen.ctx!.figure!.camera.position;
      return Math.round((Math.atan2(x, z) * 180) / Math.PI);
    };
    expect(await seenFrom("{tilt: 60, turn: 0}")).toBe(0);
    expect(await seenFrom("{tilt: 60, turn: -90}")).toBe(-90);
    expect(await seenFrom("{tilt: 60}")).toBe(29);
    r.dispose();
  });

  it("frames the camera on the parts after they mount", async () => {
    const r = createRenderer(container, { library: lib, gpu: createNoopBackend() });
    r.update('root = Figure("t", [c, p])\nc = Cube(4)\np = Probe()', false);
    for (let i = 0; i < 3; i++) await Promise.resolve();
    const handle = seen.ctx!.figure!;
    expect(handle.bounds().isEmpty()).toBe(false);
    // The camera looks at the cube from a distance that fits a size-4 cube.
    expect(handle.camera.position.length()).toBeGreaterThan(4);
    r.dispose();
  });
});

/** Evaluate `var(--x, 10)` / `calc(var(--x, 10) + 1)` with the variables at their defaults. */
function zIndex(css: string): number {
  const expr = css.replace(/var\(--[\w-]+,\s*([^)]+)\)/g, "$1").replace(/calc\((.*)\)/, "$1");
  return Function(`return (${expr});`)() as number;
}
