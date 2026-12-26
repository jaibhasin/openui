// A tiny component library and context factory shared by the reconciler tests (not a test file).
import type { ElementNode } from "@openuidev/lang-core";
import type { RendererView } from "@openuidev/lang-core/runtime";
import * as THREE from "three";
import { vi, type Mock } from "vitest";
import { z } from "zod/v4";
import { createNoopBackend } from "../gpu/backend";
import { acquireSharedRenderer } from "../gpu/sharedRenderer";
import { createLibrary, defineComponent, type ThreeComponent } from "../library";
import { createFrameLoop } from "../loop/frameLoop";
import { createPartRegistry, type RenderContext } from "../reconciler/context";
import { createGeometryCache } from "../scene/geometryCache";
import { createMaterialCache } from "../scene/materials";

export const spies: { create: Mock; update: Mock; dispose: Mock } = {
  create: vi.fn(),
  update: vi.fn(),
  dispose: vi.fn(),
};

/** The context the last Box2 was created with (to reach the view in tests). */
export const captured: { ctx: RenderContext | null } = { ctx: null };

export function resetSpies() {
  for (const s of Object.values(spies)) s.mockClear();
}

/** A leaf <div> showing props.text. Throws in update when text === "boom" (boundary tests). */
const box2: ThreeComponent<{ text?: string }, HTMLElement> = {
  kind: "html",
  create(ctx, props) {
    spies.create("Box2", props);
    captured.ctx = ctx;
    const el = document.createElement("div");
    el.className = "box2";
    return el;
  },
  update(el, props) {
    spies.update("Box2", props);
    if (props.text === "boom") throw new Error("boom");
    el.textContent = String(props.text ?? "");
  },
  dispose(_el) {
    spies.dispose("Box2");
  },
};

/** A container <section> whose children mount inside it. */
const list: ThreeComponent<{ children?: unknown[] }, HTMLElement> = {
  kind: "html",
  create(_ctx, props) {
    spies.create("List", props);
    const el = document.createElement("section");
    el.className = "list";
    return el;
  },
  update(_el, props) {
    spies.update("List", props);
  },
  dispose() {
    spies.dispose("List");
  },
  childHost: (el) => ({ layer: "html", parent: el }),
};

/** A leaf <p>: a different type for the type-change test. */
const para: ThreeComponent<{ text?: string }, HTMLElement> = {
  kind: "html",
  create(_ctx, props) {
    spies.create("Para", props);
    return document.createElement("p");
  },
  update(el, props) {
    spies.update("Para", props);
    el.textContent = String(props.text ?? "");
  },
  dispose() {
    spies.dispose("Para");
  },
};

/** A 3D leaf. */
const cube: ThreeComponent<{ size?: number }, THREE.Mesh> = {
  kind: "object3d",
  create(_ctx, props) {
    spies.create("Cube", props);
    return new THREE.Mesh(new THREE.BoxGeometry(1, 1, 1));
  },
  update(mesh, props) {
    spies.update("Cube", props);
    mesh.scale.setScalar(props.size ?? 1);
  },
  dispose(mesh) {
    spies.dispose("Cube");
    mesh.geometry.dispose();
  },
};

/** A 3D container (a stand-in for Figure/Group) whose children mount under its Group. */
const scene3: ThreeComponent<{ children?: unknown[] }, THREE.Group> = {
  kind: "object3d",
  create: () => new THREE.Group(),
  update() {},
  dispose() {},
  childHost: (g) => ({ layer: "object3d", parent: g }),
};

const any = z.array(z.any()).optional();
export const Box2 = defineComponent({
  name: "Box2",
  props: z.object({ text: z.string().optional() }),
  description: "Leaf",
  component: box2,
});
export const List = defineComponent({
  name: "List",
  props: z.object({ children: any }),
  description: "Container",
  component: list,
});
export const Para = defineComponent({
  name: "Para",
  props: z.object({ text: z.string().optional() }),
  description: "Paragraph",
  component: para,
});
export const Cube = defineComponent({
  name: "Cube",
  props: z.object({ size: z.number().optional() }),
  description: "3D leaf",
  component: cube,
});
export const Scene3 = defineComponent({
  name: "Scene3",
  props: z.object({ children: any }),
  description: "3D container",
  component: scene3,
});

export const testLibrary = createLibrary({
  components: [List, Box2, Para, Cube, Scene3],
  root: "List",
});

/** Build an ElementNode by hand (what lang-core's evaluator produces). */
export function el(
  typeName: string,
  props: Record<string, unknown>,
  componentId?: string,
  statementId?: string,
): ElementNode {
  return { type: "element", typeName, props, partial: false, componentId, statementId };
}

/** A base context with a fake view and real caches. */
export function baseContext(
  overrides: Partial<RenderContext> = {},
): Omit<RenderContext, "mountChildren"> {
  const view = {
    isStreaming: false,
    triggerAction: vi.fn(),
    getFieldValue: vi.fn(),
    setFieldValue: vi.fn(),
    applyDefault: vi.fn(),
  } as unknown as RendererView;
  return {
    view,
    figure: null,
    paper: null,
    formName: undefined,
    materials: createMaterialCache(),
    geometries: createGeometryCache(),
    loop: createFrameLoop(() => 0),
    sharedRenderer: () => acquireSharedRenderer(createNoopBackend()),
    parts: createPartRegistry(),
    acting: (_origin, act) => act(),
    ...overrides,
  };
}
