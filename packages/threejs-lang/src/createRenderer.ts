/**
 * createRenderer: the public entry point that ties everything together.
 *
 *   host page ──update(text)──▶ lang-core runtime ──tree──▶ reconciler ──▶ DOM + three.js
 *                                     ▲                                        │
 *                                     └──── store/query changes (subscribe) ───┘
 *
 * lang-core owns parsing, evaluation, state, queries and actions; this file only follows the
 * runtime's lifecycle, exactly as vue-lang's useRendererRuntime and lang-core's headless driver
 * do:
 *
 *   create   createRendererRuntime(...) once, subscribe for re-renders
 *   update   render(text, isStreaming) → reconcile the tree → mount() the first time, else commit()
 *   notify   a store or query change re-renders with the last inputs (coalesced to one microtask)
 *   dispose  unmount(), dispose every instance, release the shared WebGL renderer, remove the DOM
 *
 * The HTML root layer (div.openui-three-root) fills the container; Figures inside it register
 * viewports with the page-wide shared WebGL canvas (gpu/sharedRenderer.ts). WebGL starts with the
 * first Figure: a program of only text and controls never pays for it.
 */
import type { ElementNode, OpenUIError, ParseResult } from "@openuidev/lang-core";
import {
  createRendererRuntime,
  type RendererRuntime,
  type RendererView,
  type ToolProviderInput,
} from "@openuidev/lang-core/runtime";
import * as THREE from "three";
import {
  ControlError,
  createControlDesk,
  type ProgramActionEvent,
  type ProgramControls,
} from "./controls/use";
import type { Found } from "./controls/walk";
import type { GpuBackend } from "./gpu/backend";
import { acquireSharedRenderer, type SharedRenderer } from "./gpu/sharedRenderer";
import type { ChildHost, Library } from "./library";
import { createFrameLoop } from "./loop/frameLoop";
import { createProgramReader, type ProgramReader, type Running } from "./program";
import { createPartRegistry, type RenderContext } from "./reconciler/context";
import { createReconciler, type Reconciler } from "./reconciler/reconcile";
import { createGeometryCache } from "./scene/geometryCache";
import { createMaterialCache } from "./scene/materials";
import { createPartKeys, type PartKey } from "./scene/partKeys";
import { injectTheme } from "./theme/injectTheme";
import { createLock } from "./theme/lock";
import type { FieldBinding } from "./ui/fields";
import type { TabsInstance } from "./ui/Tabs";
import type { TimerInstance } from "./ui/Timer";

export interface ThreeRendererOptions {
  /** A library built with this package's createLibrary (e.g. threeLibrary). Fixed for life. */
  library: Library;
  toolProvider?: ToolProviderInput;
  initialState?: Record<string, unknown>;
  /** `event.origin` says who did it: a person on the page, the host, or a Timer. */
  onAction?: (event: ProgramActionEvent) => void;
  onStateUpdate?: (state: Record<string, unknown>) => void;
  onError?: (errors: OpenUIError[]) => void;
  onParseResult?: (result: ParseResult | null) => void;
  /** The host's image search for Photo: a phrase in, an image URL out. */
  resolveImage?: (phrase: string) => Promise<string>;
  /**
   * Grow and fade each new part in over 250 ms (default true). Pass false to show parts the
   * moment they stream in, e.g. for a live model where every millisecond to first sight counts.
   */
  enterAnimation?: boolean;
  /** The WebGL backend; tests pass createNoopBackend(). Only the first renderer's is used. */
  gpu?: GpuBackend;
  /** The hand-drawn font stylesheet URL; null loads none. Default: Patrick Hand (Google Fonts). */
  fontUrl?: string | null;
}

/** See ProgramControls for `controls`, `timers` and `use`. */
export interface ThreeRenderer extends ProgramControls {
  /** Call on every chunk, and once more with isStreaming=false when the reply ends. */
  update(text: string | null, isStreaming: boolean): void;
  /**
   * Run an action in the running program, written as a Button's would be:
   * `run('@Set($count, $count + 1)')`. It may name the program's variables and statements. For a
   * voice command or an assistant that acts in the UI. Rejects, and changes nothing, when the action
   * is invalid or the reply is still streaming.
   */
  run(action: string): Promise<void>;
  /**
   * The current value of an expression in the running program: `read("$todos")`, `read("winner")`.
   * Throws when it is invalid or nothing has been drawn yet.
   */
  read(expression: string): unknown;
  /**
   * Keep people out while the host works in the program: no pointer, no keyboard. The host's own `use`
   * and `run` go on working, and so do Timers. Half-typed text stays, and typing goes on where it was
   * afterwards. Gives the function that opens it again. With several locks, all of them have to be
   * opened. Another program, or dispose(), opens every lock.
   */
  lock(): () => void;
  /** Release GPU resources, listeners and DOM. Later calls do nothing. */
  dispose(): void;
}

export function createRenderer(
  container: HTMLElement,
  options: ThreeRendererOptions,
): ThreeRenderer {
  // Options are read live (as vue-lang reads props), so a host may mutate callbacks later.
  const opts = options;
  const runtime: RendererRuntime = createRendererRuntime({
    library: opts.library,
    reportUnsetState: true,
    initialState: () => opts.initialState,
    toolProvider: () => opts.toolProvider,
    callbacks: () => ({
      ...desk.handlers,
      onError: opts.onError,
      onParseResult: opts.onParseResult,
    }),
  });

  // Held from the first Figure until dispose, so removing and adding one doesn't restart WebGL.
  let shared: SharedRenderer | null = null;
  const doc = container.ownerDocument;
  injectTheme(doc, { fontUrl: opts.fontUrl });
  const root = doc.createElement("div");
  root.className = "openui-three-root";
  container.appendChild(root);
  const host: ChildHost = { layer: "html", parent: root };

  const loop = createFrameLoop();
  // Every drawn frame of this renderer (animations, tweens) also redraws the shared canvas.
  const stopFrameHook = loop.onFrame(() => shared?.requestFrame());

  // The base context; `view` is replaced on each render (lang-core keeps its identity while
  // text streams, but a new response may bring a new one).
  const base: Omit<RenderContext, "mountChildren"> = {
    view: null as unknown as RendererView,
    figure: null,
    paper: null,
    formName: undefined,
    materials: createMaterialCache(),
    geometries: createGeometryCache(),
    loop,
    sharedRenderer: () => (shared ??= acquireSharedRenderer(opts.gpu)),
    parts: createPartRegistry(),
    acting: (origin, act) => desk.acting(origin, act),
    resolveImage: opts.resolveImage,
    enterAnimation: opts.enterAnimation,
  };
  const partKeys = createPartKeys(() =>
    base.view.isStreaming ? null : desk.walk().controls.flatMap(toPartKey),
  );
  const lock = createLock(root, () => render());
  const reconciler: Reconciler = createReconciler(opts.library, base, {
    setRenderError: (owner, failure) => runtime.setRenderError(owner, failure),
  });

  let text: string | null = null;
  let streaming = false;
  let hasInputs = false;
  let mounted = false;
  let disposed = false;
  let scheduled = false;
  /** The tree on the page, or null when it has to be drawn again in any case. */
  let drawn: ElementNode | null = null;

  function render() {
    if (disposed || !hasInputs) return;
    let out = runtime.render(text, streaming);
    draw(out.view, out.tree.root);
    if (!mounted) {
      mounted = true;
      runtime.mount();
    } else {
      runtime.commit();
    }
    // The commit may have registered queries or applied defaults: draw what they changed.
    const after = runtime.render(text, streaming);
    if (after !== out) {
      out = after;
      draw(out.view, out.tree.root);
    }
  }

  function draw(view: RendererView, tree: Parameters<Reconciler["render"]>[0]) {
    base.view = view;
    root.classList.toggle("oui3-streaming", view.isStreaming);
    reconciler.render(tree, host);
    drawn = tree;
    loop.invalidate();
    // A program without 3D never has parts to press. While it streams, nothing can be pressed yet.
    if (shared && !view.isStreaming) partKeys.changed();
  }

  // ─── Controls: for the host, and for the keyboard ───

  const desk = createControlDesk({
    settle() {
      if (disposed || !mounted || text === null) {
        throw new ControlError("unavailable", "No program is running");
      }
      if (streaming || base.view.isStreaming) {
        throw new ControlError("unavailable", "The reply is still streaming");
      }
      if (runtime.render(text, false).tree.root !== drawn) render();
    },
    now() {
      const { view, tree } = runtime.render(text, streaming);
      return { view, root: tree.root };
    },
    parsed: () => runtime.getParseResult(),
    openTab: (el) => (reconciler.find(el)?.instance as TabsInstance | undefined)?.local,
    setTab(el, _path, value) {
      const tabs = reconciler.find(el)?.instance as TabsInstance | undefined;
      if (tabs) tabs.local = value;
      drawn = null;
    },
    isWaiting({ el }) {
      return !!(reconciler.find(el)?.instance as TimerInstance | undefined)?.timeout;
    },
    passed(fields) {
      for (const { el } of fields) {
        const field = reconciler.find(el)?.instance as { field?: FieldBinding } | undefined;
        field?.field?.clearError();
      }
    },
    onAction: () => opts.onAction,
    onStateUpdate: () => opts.onStateUpdate,
  });

  /** What the keyboard needs to know of a 3D part. Nothing for other controls, or for a hidden one. */
  function toPartKey(part: Found): PartKey[] {
    // The part that a Repeat copies is never shown itself.
    const shown = part.kind === "part" ? reconciler.find(part.repeat ?? part.el) : undefined;
    if (!shown?.ctx.figure || part.blocked?.code === "hidden") return [];
    const object = shown.comp.node?.(shown.instance) ?? shown.instance;
    if (!(object instanceof THREE.Object3D)) return [];
    const words = (part.el.props.options as { name?: unknown } | undefined)?.name;
    return [
      {
        key: part.path,
        figure: shown.ctx.figure,
        object,
        name: part.name,
        near: part.near(),
        disabled: part.blocked !== undefined,
        press() {
          // What it does may have changed since.
          const now = desk.walk().controls.find((it) => it.path === part.path);
          if (!now || now.blocked || base.view.isStreaming) return;
          void base.view.triggerAction(String(words ?? ""), now.form, now.action as never);
        },
      },
    ];
  }

  // Store and query notifications: render again with the last inputs, once per microtask.
  const unsubscribe = runtime.subscribe(() => {
    if (scheduled || disposed) return;
    scheduled = true;
    queueMicrotask(() => {
      scheduled = false;
      render();
    });
  });

  let reader: ProgramReader | null = null;
  /** The program and how to read it, for run() and read(). */
  function running(): { reader: ProgramReader; now: Running } {
    if (disposed || !mounted || text === null) throw new Error("No program is running");
    reader ??= createProgramReader(opts.library);
    return { reader, now: { program: text, parsed: runtime.getParseResult(), view: base.view } };
  }

  return {
    get controls() {
      return desk.controls;
    },
    get timers() {
      return desk.timers;
    },
    use: desk.use,
    lock: lock.close,
    run: (action) =>
      desk.inTurn(async () => {
        const { reader, now } = running();
        if (streaming) throw new Error("The reply is still streaming");
        const plan = reader.plan(action, now);
        await desk.acting("host", () => base.view.triggerAction("", undefined, plan));
        // Notifications draw on the next microtask. Whoever awaits this sees the result on the page.
        render();
      }),
    read(expression) {
      const { reader, now } = running();
      return reader.read(expression, now);
    },
    update(nextText, isStreaming) {
      if (disposed) return;
      if (nextText !== text) lock.openAll();
      text = nextText;
      streaming = isStreaming;
      hasInputs = true;
      render();
    },
    dispose() {
      if (disposed) return;
      disposed = true;
      unsubscribe();
      runtime.unmount();
      lock.openAll();
      partKeys.dispose();
      reconciler.dispose();
      stopFrameHook();
      base.materials.disposeAll();
      base.geometries.disposeAll();
      root.remove();
      shared?.release();
    },
  };
}
