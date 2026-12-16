/**
 * The component contract and the library wrappers.
 *
 * In this renderer a component is not a React/Vue component: it is a small imperative object with
 * a lifecycle. The reconciler (reconciler/reconcile.ts) calls
 *
 *   create(ctx, props)            once, when the element first appears — build the Object3D/DOM
 *   update(inst, props, ctx, prev) whenever its props change — mutate in place, keep it cheap
 *   dispose(inst, ctx)            when the element disappears — free GPU memory, listeners, DOM
 *
 * `kind` says which layer the instance lives in:
 *   "object3d"  a three.js object inside a Figure's scene (lit, shaded 3D)
 *   "html"      a DOM element: in the page layout, or floated over a Figure via CSS2D
 *   "svg"       an SVG element inside a Paper's drawing
 *
 * defineComponent/createLibrary are thin typed pass-throughs to lang-core, which owns schemas,
 * prompts and parsing; we only fix the `component` slot's type to ThreeComponent.
 */
import {
  createLibrary as coreCreateLibrary,
  defineComponent as coreDefineComponent,
  type DefinedComponent as CoreDefinedComponent,
  type Library as CoreLibrary,
  type LibraryDefinition as CoreLibraryDefinition,
  type LibraryExtension as CoreLibraryExtension,
  type DefinedAction,
} from "@openuidev/lang-core";
import type * as THREE from "three";
import type { z } from "zod/v4";
import type { $ZodObject } from "zod/v4/core";
import type { RenderContext } from "./reconciler/context";

export type { ComponentGroup, PromptOptions, SubComponentOf } from "@openuidev/lang-core";

/** Which drawing layer a component lives in. */
export type Layer = "object3d" | "html" | "svg";

/** Where a container's children mount. */
export type ChildHost =
  | { layer: "object3d"; parent: THREE.Object3D }
  | { layer: "html"; parent: HTMLElement }
  /** `html` is the Paper's overlay div, where HTML children (Badge, Photo…) go. */
  | { layer: "svg"; parent: SVGGElement; html: HTMLElement };

/** The imperative lifecycle object every component provides. `I` is its instance type. */
export interface ThreeComponent<P, I = unknown> {
  kind: Layer;
  /** Build the instance once. Props may be partial while streaming. */
  create(ctx: RenderContext, props: P): I;
  /** Apply new props in place. `prev` is the props of the last successful update. */
  update(instance: I, props: P, ctx: RenderContext, prev: P): void;
  /** Release everything the instance created. */
  dispose(instance: I, ctx: RenderContext): void;
  /** Where children of this instance mount; omit for leaf components. */
  childHost?(instance: I): ChildHost;
  /**
   * Context overrides for the children mounted into `childHost` (a Figure sets `figure`, a Form
   * sets `formName`).
   */
  childContext?(instance: I, ctx: RenderContext): Partial<RenderContext>;
  /**
   * Call `update` on every pass, even when the props render the same. For components that read
   * the store directly (bound inputs), whose props don't change when the user types.
   */
  updateAlways?: boolean;
  /**
   * The root node the reconciler places in the parent host: an Object3D for "object3d", an
   * Element for "html"/"svg". Omit when the instance itself is that node.
   */
  node?(instance: I): THREE.Object3D | Element;
  /**
   * Optional exit animation: call `done` when finished, then the reconciler disposes. Return
   * false (or omit) to be disposed at once.
   */
  exit?(instance: I, ctx: RenderContext, done: () => void): boolean;
}

type AnyAction = DefinedAction<any, string>;

export type DefinedComponent<T extends $ZodObject = $ZodObject> = CoreDefinedComponent<
  T,
  ThreeComponent<z.infer<T>, any>
>;
export type Library<A extends AnyAction = AnyAction> = CoreLibrary<ThreeComponent<any, any>, A>;
export type LibraryDefinition<A extends AnyAction = AnyAction> = CoreLibraryDefinition<
  ThreeComponent<any, any>,
  A
>;
export type LibraryExtension<A extends AnyAction = AnyAction> = CoreLibraryExtension<
  ThreeComponent<any, any>,
  A
>;

/**
 * Define a component: its name, zod props (their key order is the positional argument order),
 * a one-sentence description for the prompt, and its lifecycle object.
 */
export function defineComponent<T extends $ZodObject>(cfg: {
  name: string;
  props: T;
  description: string;
  component: ThreeComponent<z.infer<T>, any>;
}): DefinedComponent<T> {
  return coreDefineComponent<T, ThreeComponent<z.infer<T>, any>>(cfg);
}

/** Create a library from components (and optional functions/actions); `.extend()` derives one. */
export function createLibrary<A extends AnyAction = never>(
  def: LibraryDefinition<A>,
): Required<Library<A>> {
  return coreCreateLibrary<ThreeComponent<any, any>, A>(def);
}
