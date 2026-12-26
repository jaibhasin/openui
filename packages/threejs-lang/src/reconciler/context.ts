/**
 * The RenderContext: everything a component's create/update/dispose may need.
 *
 * In React or Vue a component reaches shared things (the theme, the current form, the runtime)
 * through "context" that flows down the component tree. This renderer has no framework, so the
 * reconciler builds a plain object instead and hands it to every lifecycle call. A container
 * (a Figure, a Paper, a Form) derives a *child* context for its children, overriding just the
 * fields it owns: a Figure sets `figure`, a Paper sets `paper`, a Form sets `formName`.
 *
 * Types for the handles (FigureHandle, PaperHandle, caches, frame loop) live next to the code
 * that implements them; this file only gathers them into one shape.
 */
import type { RendererView } from "@openuidev/lang-core/runtime";
import type * as THREE from "three";
import type { ActionOrigin } from "../controls/use";
import type { SharedRenderer } from "../gpu/sharedRenderer";
import type { ChildHost } from "../library";
import type { FrameLoop } from "../loop/frameLoop";
import type { FigureHandle } from "../scene/Figure";
import type { GeometryCache } from "../scene/geometryCache";
import type { MaterialCache } from "../scene/materials";
import type { PaperHandle } from "../sketch/Paper";

/**
 * A lookup from a part's id (its statementId or componentId) to the Object3D drawn for it.
 * Labels and Arrows use it to find their target; they subscribe to learn when it appears.
 */
export interface PartRegistry {
  get(id: string): THREE.Object3D | undefined;
  /** The reconciler sets entries; Repeat points its part at a clone. `undefined` deletes. */
  set(id: string, obj: THREE.Object3D | undefined): void;
  subscribe(fn: () => void): () => void;
}

export interface RenderContext {
  /** The lang-core view: actions, field values, the store and `isStreaming`. */
  view: RendererView;
  /** The nearest enclosing Figure, or null outside one. */
  figure: FigureHandle | null;
  /** The nearest enclosing Paper, or null outside one. */
  paper: PaperHandle | null;
  /** The nearest enclosing Form's name (form fields are stored under it). */
  formName: string | undefined;
  materials: MaterialCache;
  geometries: GeometryCache;
  loop: FrameLoop;
  /** The page's shared WebGL canvas. The first call starts it, so only a Figure should ask. */
  sharedRenderer(): SharedRenderer;
  parts: PartRegistry;
  /**
   * Do something as somebody other than the person on the page. `onAction` then says so. The Timer
   * uses it; a component of yours that acts by itself can too.
   */
  acting<T>(origin: ActionOrigin, act: () => T): T;
  /**
   * The ids of the element this context belongs to (set by the reconciler for each instance).
   * A sketch Node registers its box under them so Arrows can find it; `partial` is true while the
   * element's own line is still streaming (Photo waits for a final search phrase).
   */
  element?: { statementId?: string; componentId?: string; partial?: boolean };
  /** The host's image search, used by Photo for non-URL sources. */
  resolveImage?: (phrase: string) => Promise<string>;
  /** False: parts appear at once instead of growing in (createRenderer's enterAnimation). */
  enterAnimation?: boolean;
  /**
   * True for a hidden template (Repeat's part, which is copied, never shown itself): parts then
   * skip their enter animation.
   */
  inTemplate?: boolean;
  /**
   * Mount a value (an element, an array of them, text, null) into `host`, reconciled against what
   * this calling instance mounted there before. `ctx` overrides fields of the child context.
   * Passing `null` disposes everything mounted into that host.
   */
  mountChildren(value: unknown, host: ChildHost, ctx?: Partial<RenderContext>): void;
}

/** A child context: the parent's, with some fields overridden. */
export function deriveContext(
  parent: RenderContext,
  overrides?: Partial<RenderContext>,
): RenderContext {
  return overrides ? { ...parent, ...overrides } : parent;
}

/** Creates the page-wide part registry. */
export function createPartRegistry(): PartRegistry {
  const map = new Map<string, THREE.Object3D>();
  const listeners = new Set<() => void>();
  return {
    get: (id) => map.get(id),
    set(id, obj) {
      if (map.get(id) === obj) return;
      if (obj) map.set(id, obj);
      else map.delete(id);
      for (const fn of [...listeners]) fn();
    },
    subscribe(fn) {
      listeners.add(fn);
      return () => void listeners.delete(fn);
    },
  };
}
