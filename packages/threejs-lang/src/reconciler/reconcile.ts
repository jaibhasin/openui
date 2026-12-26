/**
 * The reconciler: turns lang-core's evaluated element tree into live three.js objects and DOM,
 * and keeps them in sync as the model streams more text.
 *
 * ── Why a reconciler ──────────────────────────────────────────────────────────────────────
 * On every streamed chunk lang-core gives us a fresh tree of plain objects (ElementNodes). The
 * naive approach — throw the old scene away and build a new one — would re-create every mesh,
 * flicker, and reset the camera dozens of times a second. Instead we *diff*: we compare the new
 * tree with what is already mounted and only create, update or dispose what changed. React and
 * Vue do the same with their virtual DOM; this is a small, purpose-built version.
 *
 * ── Keys: how we know "this is the same element as last time" ──────────────────────────────
 * Each ElementNode carries a `componentId`: the statement name (`chip`) or `name.n` for the nth
 * call inside a statement. It is stable across chunks, so it is our key. Two wrinkles:
 *   1. It is not unique. `@Each` evaluates one template per item and every copy keeps the
 *      template's id; a statement referenced twice gives two copies too. So within one parent we
 *      count occurrences and key `pins.1#0`, `pins.1#1`, … The first copy is `#0`, so adding a
 *      copy never renames an earlier one.
 *   2. Children may be nested arrays (what `@Each` returns). We flatten them in order first.
 * Keys are scoped per parent: each mounted instance keeps its own map of children.
 *
 * ── Layers ────────────────────────────────────────────────────────────────────────────────
 * A component's `kind` says what it produces (an Object3D, an HTML element, an SVG element),
 * and a host says what it accepts. Most pairs place the node directly; an HTML element inside a
 * 3D host is wrapped in a CSS2DObject so it floats at that point of the scene (see the table in
 * `place`).
 */
import { isElementNode, type ElementNode } from "@openuidev/lang-core";
import { rendersSame } from "@openuidev/lang-core/runtime";
import * as THREE from "three";
import { CSS2DObject } from "three/addons/renderers/CSS2DRenderer.js";
import type { ChildHost, Library, ThreeComponent } from "../library";
import { withBoundary, type RenderFailure } from "./boundary";
import { deriveContext, type RenderContext } from "./context";

export type { PartRegistry } from "./context";

export interface Reconciler {
  /** A full pass from the root. */
  render(root: ElementNode | null, host: ChildHost): void;
  /** Dispose every instance. */
  dispose(): void;
  /** What is on the page for an element of the tree that was rendered last. */
  find(node: ElementNode): MountedInstance | undefined;
  /** Number of mounted element instances (test hook). */
  instanceCount(): number;
}

export interface MountedInstance {
  instance: unknown;
  comp: ThreeComponent<any, any>;
  ctx: RenderContext;
}

/** Options for wiring render errors to the runtime (Task 6). */
export interface ReconcilerOptions {
  /** Report or clear (null) one element's render failure; `owner` identifies the element. */
  setRenderError?(owner: object, failure: RenderFailure | null): void;
}

/** One mounted element: its component, instance, last good props and its own child slots. */
interface Mounted {
  kind: "element";
  key: string;
  typeName: string;
  node: ElementNode;
  comp: ThreeComponent<any, any>;
  instance: unknown;
  /** The props of the last successful update (what is on screen). */
  props: Record<string, unknown>;
  /** The streaming flag of the last update: components disable inputs while streaming. */
  streaming: boolean;
  /** The node placed in the host (the instance's node, or a CSS2DObject wrapping it). */
  placed: THREE.Object3D | Node | null;
  /** This instance's context; mutated in place each pass so closures always see fresh values. */
  ctx: RenderContext;
  /** Slots this instance mounted children into, by host parent. */
  slots: Map<object, Slot>;
  /** Ids this instance registered in `parts`. */
  registered: string[];
  /** True until an update succeeds: what is on screen is older than the program. */
  failed: boolean;
  /** False when create threw: nothing is shown and update is never called. */
  alive: boolean;
}

/** A text node mounted for a string or number in an HTML slot. */
interface MountedText {
  kind: "text";
  key: string;
  placed: Text;
}

type Entry = Mounted | MountedText;

/** Children mounted into one host by one owner. */
interface Slot {
  host: ChildHost;
  entries: Map<string, Entry>;
  /** The entries in source order. */
  order: Entry[];
}

export function createReconciler(
  library: Library,
  base: Omit<RenderContext, "mountChildren">,
  options: ReconcilerOptions = {},
): Reconciler {
  // The root's slots (the root owner is not an element).
  const rootSlots = new Map<object, Slot>();
  let liveCount = 0;
  // One warning per component name for children that can't live in their host.
  const warnedPlacement = new Set<string>();
  const byNode = new WeakMap<ElementNode, Mounted>();
  // Instances mid exit-animation, disposed when they finish (or when the reconciler is disposed).
  const exiting = new Set<() => void>();

  function setRenderError(owner: object, failure: RenderFailure | null) {
    options.setRenderError?.(owner, failure);
  }

  // ── Context ─────────────────────────────────────────────────────────────────────────────

  /** A context whose mountChildren reconciles into `slots` (the owner's). */
  function bindContext(
    parent: Omit<RenderContext, "mountChildren">,
    slots: Map<object, Slot>,
    target?: RenderContext,
  ): RenderContext {
    const ctx = (target ?? {}) as RenderContext;
    // Copy the fields, then bind mountChildren to this owner.
    Object.assign(ctx, parent);
    ctx.mountChildren = (value, host, overrides) =>
      reconcileSlot(slots, value, host, deriveContext(ctx, overrides));
    return ctx;
  }

  // ── Flatten and key ─────────────────────────────────────────────────────────────────────

  type Item = { key: string; value: ElementNode | string };

  /** Flatten nested arrays (source order), drop unresolved values, and assign keys. */
  function keyed(value: unknown): Item[] {
    const flat: unknown[] = [];
    const walk = (v: unknown) => {
      if (Array.isArray(v)) v.forEach(walk);
      else flat.push(v);
    };
    walk(value);
    const seen = new Map<string, number>();
    const items: Item[] = [];
    flat.forEach((v, index) => {
      let item: ElementNode | string;
      if (isElementNode(v)) item = v;
      else if (typeof v === "string" || typeof v === "number") item = String(v);
      else return; // null, undefined, booleans, unresolved references: render nothing yet
      const baseKey = typeof item !== "string" && item.componentId ? item.componentId : `#${index}`;
      const n = seen.get(baseKey) ?? 0;
      seen.set(baseKey, n + 1);
      items.push({ key: `${baseKey}#${n}`, value: item });
    });
    return items;
  }

  // ── Reconcile one slot ──────────────────────────────────────────────────────────────────

  function reconcileSlot(
    slots: Map<object, Slot>,
    value: unknown,
    host: ChildHost,
    parentCtx: RenderContext,
    isEqual = false,
  ): void {
    let slot = slots.get(host.parent);
    if (!slot) {
      if (value == null) return;
      slot = { host, entries: new Map(), order: [] };
      slots.set(host.parent, slot);
    }
    slot.host = host;
    const items = keyed(value);
    const next: Entry[] = [];
    const nextKeys = new Set(items.map((i) => i.key));

    // Remove entries whose key is gone first, so their nodes don't disturb ordering.
    for (const [key, entry] of slot.entries) {
      if (!nextKeys.has(key)) {
        slot.entries.delete(key);
        removeEntry(entry, slot.host, true);
      }
    }

    for (const { key, value: item } of items) {
      const existing = slot.entries.get(key);
      let entry: Entry | null;
      if (typeof item === "string") {
        entry = reconcileText(existing, key, item, host);
      } else {
        entry = reconcileElement(existing, key, item, host, parentCtx, isEqual);
      }
      if (existing && existing !== entry) removeEntry(existing, slot.host, false);
      if (entry) {
        slot.entries.set(key, entry);
        next.push(entry);
      } else {
        slot.entries.delete(key);
      }
    }
    slot.order = next;
    order(slot);
    if (slot.entries.size === 0 && value == null) slots.delete(host.parent);
  }

  function reconcileText(
    existing: Entry | undefined,
    key: string,
    text: string,
    host: ChildHost,
  ): Entry | null {
    // Text only means something in an HTML host.
    if (host.layer !== "html") return null;
    if (existing?.kind === "text") {
      if (existing.placed.data !== text) existing.placed.data = text;
      return existing;
    }
    const node = document.createTextNode(text);
    host.parent.appendChild(node);
    return { kind: "text", key, placed: node };
  }

  function reconcileElement(
    existing: Entry | undefined,
    key: string,
    node: ElementNode,
    host: ChildHost,
    parentCtx: RenderContext,
    isEqual: boolean,
  ): Entry | null {
    const def = library.components[node.typeName];
    if (!def) return null; // unknown component: lang-core reports it; render nothing
    const comp = def.component as ThreeComponent<any, any>;

    // Same key, same type: update in place.
    if (existing?.kind === "element" && existing.typeName === node.typeName) {
      updateElement(existing, node, parentCtx, isEqual);
      return existing;
    }

    // New key (or a type change, which the caller disposes): create.
    if (!accepts(host, comp.kind)) {
      if (!warnedPlacement.has(node.typeName)) {
        warnedPlacement.add(node.typeName);
        console.warn(
          `[threejs-lang] ${node.typeName} can't be placed here (a ${comp.kind} component in a ${host.layer} container); skipped.`,
        );
      }
      return null;
    }
    return createElement(key, node, comp, host, parentCtx);
  }

  function createElement(
    key: string,
    node: ElementNode,
    comp: ThreeComponent<any, any>,
    host: ChildHost,
    parentCtx: RenderContext,
  ): Mounted {
    const slots = new Map<object, Slot>();
    const m: Mounted = {
      kind: "element",
      key,
      typeName: node.typeName,
      node,
      comp,
      instance: undefined,
      props: {},
      streaming: parentCtx.view.isStreaming,
      placed: null,
      ctx: undefined as unknown as RenderContext,
      slots,
      registered: [],
      failed: true,
      alive: false,
    };
    m.ctx = bindContext(parentCtx, slots);
    // Tell the component its own ids (bindContext copied the parent's; overwrite them).
    m.ctx.element = {
      statementId: node.statementId,
      componentId: node.componentId,
      partial: node.partial,
    };
    byNode.set(node, m);
    const props = node.props;
    withBoundary(
      m.typeName,
      () => {
        m.instance = comp.create(m.ctx, props);
        m.alive = true;
        liveCount++;
        m.placed = place(m, host);
        register(m);
        // The first update gets empty previous props: apply everything.
        comp.update(m.instance, props, m.ctx, {});
        m.props = props;
        m.failed = false;
      },
      (failure) => setRenderError(m, failure),
    );
    if (m.alive) mountOwnChildren(m);
    return m;
  }

  /** `isEqual`: the element around it has shown that this one's props are equal to the last ones. */
  function updateElement(
    m: Mounted,
    node: ElementNode,
    parentCtx: RenderContext,
    isEqual: boolean,
  ): void {
    bindContext(parentCtx, m.slots, m.ctx);
    // As in createElement: this instance's own ids, not the parent's copied in by bindContext.
    m.ctx.element = {
      statementId: node.statementId,
      componentId: node.componentId,
      partial: node.partial,
    };
    m.node = node;
    byNode.set(node, m);
    if (!m.alive) {
      // create threw before: try again with the new props.
      withBoundary(
        m.typeName,
        () => {
          m.instance = m.comp.create(m.ctx, node.props);
          m.alive = true;
          liveCount++;
          m.placed = place(m, currentHostOf(m));
          register(m);
          m.comp.update(m.instance, node.props, m.ctx, {});
          m.props = node.props;
          m.failed = false;
        },
        (failure) => setRenderError(m, failure),
      );
      if (m.alive) mountOwnChildren(m);
      return;
    }
    const streaming = parentCtx.view.isStreaming;
    const equal = (isEqual && !m.failed) || rendersSame(m.props, node.props);
    if (!equal || m.streaming !== streaming || m.comp.updateAlways) {
      m.failed = true;
      withBoundary(
        m.typeName,
        () => {
          m.comp.update(m.instance, node.props, m.ctx, m.props);
          // Only a successful update becomes the shown props: a throw keeps the last good ones.
          m.props = node.props;
          m.streaming = streaming;
          m.failed = false;
        },
        (failure) => setRenderError(m, failure),
      );
    } else {
      // Equal, but with the elements of this tree in it: `find` has to know those.
      m.props = node.props;
    }
    // Recurse even on a skip: the context (streaming, a form name) may have changed below.
    mountOwnChildren(m, equal);
  }

  // The host an element was placed into, remembered for a retried create.
  const hostOf = new WeakMap<Mounted, ChildHost>();
  function currentHostOf(m: Mounted): ChildHost {
    return hostOf.get(m)!;
  }

  /** Mount `props.children` into the component's child host, when it has one. */
  function mountOwnChildren(m: Mounted, isEqual = false): void {
    const { comp } = m;
    if (!comp.childHost || !m.alive) return;
    const childHost = comp.childHost(m.instance);
    const overrides = comp.childContext?.(m.instance, m.ctx);
    const ctx = deriveContext(m.ctx, overrides);
    reconcileSlot(m.slots, m.props.children, childHost, ctx, isEqual);
  }

  // ── Placement ───────────────────────────────────────────────────────────────────────────

  /**
   * Which component kinds a host accepts:
   *
   *   child kind → host layer   what happens
   *   object3d   → object3d     parent.add(obj)
   *   html       → html         appended in order
   *   svg        → svg          appended in order
   *   html       → object3d     wrapped in a CSS2DObject (floats at that point of the 3D scene)
   *   html       → svg          appended to the Paper's overlay div (host.html)
   *   anything else             skipped, with one warning per component name
   */
  function accepts(host: ChildHost, kind: ThreeComponent<any>["kind"]): boolean {
    if (kind === host.layer) return true;
    return kind === "html" && (host.layer === "object3d" || host.layer === "svg");
  }

  function nodeOf(m: Mounted): THREE.Object3D | Element {
    return (m.comp.node ? m.comp.node(m.instance) : m.instance) as THREE.Object3D | Element;
  }

  function place(m: Mounted, host: ChildHost): THREE.Object3D | Node {
    hostOf.set(m, host);
    const node = nodeOf(m);
    if (host.layer === "object3d") {
      if (m.comp.kind === "html") {
        // A CSS2DObject is an Object3D that carries a DOM element: CSS2DRenderer moves the element
        // each frame to where the object's position lands on screen.
        const wrapper = new CSS2DObject(node as HTMLElement);
        host.parent.add(wrapper);
        m.ctx.figure?.css2d.add(wrapper);
        return wrapper;
      }
      host.parent.add(node as THREE.Object3D);
      return node as THREE.Object3D;
    }
    const parent = host.layer === "svg" && m.comp.kind === "html" ? host.html : host.parent;
    parent.appendChild(node as Element);
    return node as Element;
  }

  function unplace(entry: Entry): void {
    const placed = entry.placed;
    if (!placed) return;
    if (placed instanceof THREE.Object3D) {
      if (placed instanceof CSS2DObject) {
        (entry as Mounted).ctx.figure?.css2d.remove(placed);
        // CSS2DObject removes its element from the DOM when it leaves the scene graph.
        placed.element.remove();
      }
      placed.removeFromParent();
    } else {
      (placed as ChildNode).remove();
    }
  }

  /** Put the slot's placed nodes in source order within their parents. */
  function order(slot: Slot): void {
    const { host } = slot;
    if (host.layer === "object3d") {
      const ours = slot.order.map((e) => e.placed).filter(Boolean) as THREE.Object3D[];
      const parent = host.parent;
      const current = parent.children.filter((c) => ours.includes(c));
      if (current.every((c, i) => c === ours[i])) return;
      // Rebuild the children array: other objects keep their place, ours follow source order.
      const set = new Set(ours);
      let i = 0;
      parent.children = parent.children.map((c) => (set.has(c) ? ours[i++]! : c));
      return;
    }
    // DOM: insert each node right after the previous one of this slot. Nodes sharing a parent
    // with other slots (a Paper's overlay) stay contiguous among themselves.
    const byParent = new Map<Node, Node[]>();
    for (const e of slot.order) {
      const n = e.placed as Node | null;
      if (!n || n instanceof THREE.Object3D || !n.parentNode) continue;
      const list = byParent.get(n.parentNode) ?? [];
      list.push(n);
      byParent.set(n.parentNode, list);
    }
    for (const [parent, nodes] of byParent) {
      for (let i = 1; i < nodes.length; i++) {
        const prev = nodes[i - 1]!;
        if (prev.nextSibling !== nodes[i]) parent.insertBefore(nodes[i]!, prev.nextSibling);
      }
    }
  }

  // ── Part registry ───────────────────────────────────────────────────────────────────────

  function register(m: Mounted): void {
    if (m.comp.kind !== "object3d" || !m.alive) return;
    // Only the first occurrence of an id owns the registry entry (`@Each` copies share ids).
    if (!m.key.endsWith("#0")) return;
    const obj = nodeOf(m) as THREE.Object3D;
    for (const id of new Set([m.node.statementId, m.node.componentId])) {
      if (!id) continue;
      m.ctx.parts.set(id, obj);
      m.registered.push(id);
    }
  }

  function unregister(m: Mounted): void {
    const obj = m.alive ? (nodeOf(m) as THREE.Object3D) : undefined;
    for (const id of m.registered) {
      const current = m.ctx.parts.get(id);
      if (current === obj) m.ctx.parts.set(id, undefined);
    }
    m.registered = [];
  }

  // ── Removal ─────────────────────────────────────────────────────────────────────────────

  /** Remove an entry from its host and dispose it; `animate` lets the component play an exit. */
  function removeEntry(entry: Entry, _host: ChildHost, animate: boolean): void {
    if (entry.kind === "text") {
      unplace(entry);
      return;
    }
    const m = entry;
    const finish = () => {
      exiting.delete(finish);
      disposeMounted(m);
    };
    if (animate && m.alive && m.comp.exit) {
      exiting.add(finish);
      // Children are disposed with the parent when the exit finishes.
      let finished = false;
      const started = m.comp.exit(m.instance, m.ctx, () => {
        if (!finished) {
          finished = true;
          finish();
        }
      });
      if (started) {
        unregister(m);
        return;
      }
      exiting.delete(finish);
    }
    disposeMounted(m);
  }

  /** Dispose an element and everything below it: children first, then itself. */
  function disposeMounted(m: Mounted): void {
    for (const slot of m.slots.values()) {
      for (const child of slot.order) {
        if (child.kind === "element") disposeMounted(child);
        else unplace(child);
      }
      slot.entries.clear();
      slot.order = [];
    }
    m.slots.clear();
    unregister(m);
    if (m.alive) {
      unplace(m);
      try {
        m.comp.dispose(m.instance, m.ctx);
      } catch (error) {
        console.error(`[threejs-lang] ${m.typeName} failed to dispose`, error);
      }
      m.alive = false;
      liveCount--;
    }
    setRenderError(m, null);
  }

  // ── Public API ──────────────────────────────────────────────────────────────────────────

  let rootCtx: RenderContext | null = null;

  return {
    render(root, host) {
      // A fresh root context each pass: `base` may hold a new view.
      rootCtx = bindContext(base, rootSlots, rootCtx ?? undefined);
      reconcileSlot(rootSlots, root, host, rootCtx);
    },
    dispose() {
      for (const finish of [...exiting]) finish();
      for (const slot of rootSlots.values()) {
        for (const entry of slot.order) {
          if (entry.kind === "element") disposeMounted(entry);
          else unplace(entry);
        }
      }
      rootSlots.clear();
    },
    find(node) {
      const m = byNode.get(node);
      return m?.alive ? m : undefined;
    },
    instanceCount: () => liveCount,
  };
}
