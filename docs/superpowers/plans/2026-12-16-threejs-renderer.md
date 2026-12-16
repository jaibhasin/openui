# threejs-lang Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** A framework-free package, `packages/threejs-lang`, that streams OpenUI Lang into three.js. It draws lit 3D parts in WebGL; labels, notes, 2D sketch diagrams and UI controls as HTML/SVG placed by three.js; and it ships a runnable example in this fork.

**Architecture:**
- `createRenderer(container, options)` wraps lang-core's `createRendererRuntime`.
- On every `update(text, isStreaming)` it reconciles the evaluated `ElementNode` tree against mounted component instances keyed by `componentId` within each parent, with an occurrence suffix for repeats (`@Each` copies share one id). Parts are created once and updated in place, never rebuilt per chunk.
- Each component is an imperative `{ kind, create, update, dispose }` object, in one of three layers:
  - `object3d`, in a Figure's scene
  - `html`, in the CSS layout or a Figure's CSS2D overlay
  - `svg`, inside a Paper
- All Figures on a page share one ref-counted `WebGLRenderer`, each drawing into a scissored viewport.

**Tech Stack:**
- TypeScript, `three`, a peer dependency including `three/addons`: `CSS2DRenderer`, `OrbitControls`, `RoundedBoxGeometry`, `RoomEnvironment`
- `zod/v4` (peer)
- `@openuidev/lang-core` (`workspace:~`)
- tsdown (build) and vitest + jsdom (tests)
- The example: vite + vanilla TS, with a tiny Node proxy server.

**Spec:** `docs/superpowers/specs/2026-12-16-threejs-renderer-design.md`. Read it first; section numbers below (§) point into it.

## Global Constraints

- **No product code in this plan.** The implementer writes every body. This plan fixes names, files, signatures, values and tests.
- **Branch `feat/threejs-lang`.** Follow `AGENTS.md`:
  - Conventional Commits `type(scope): summary`, under ~72 chars. Scope is `threejs-lang` for the package, `threejs-example` for the example.
  - One logical change per commit; each commit builds and passes tests.
  - **No `Co-Authored-By`, no "Generated with", no AI attribution of any kind.**
  - Never commit secrets (`.env`, keys).
- **No framework dependency** (no React, Vue…), §2 anti-goals.
- **lang-core owns parsing, evaluation, state, queries and actions.** Never reimplement them (§3). Only call `RendererRuntime` and `RendererView`.
- **Arguments are positional; there are no named args.** Every scene part's argument shape is: essentials (shape dims, then `at`, then `mat`), then one optional `options` object, then `onClick` last (§5.5). Actions only run from a prop whose schema is `ActionExpression`.
- **UI component prop names and order** must equal `spec/fixtures/1.0/library.json` exactly (§5.7).
- **Package name** `@openuidev/threejs-lang`, `"private": true` for now. No changeset (§2).
- **Peer deps:** `three` (`>=0.170.0`), `zod: "catalog:"`. Dependency: `@openuidev/lang-core: "workspace:~"`.
- **Comments (§5.9, required):**
  - A header comment at the top of every source file: what this file is, and where it sits in the architecture.
  - Beginner-friendly block comments that explain the concept behind each non-trivial piece: scene graph, reconciler keying, scissor viewport, raycasting, CSS2D overlay, seeded jitter.
- **Motion respects `prefers-reduced-motion`.** Animations jump to their end state instead of playing.
- **Interactions are disabled while `view.isStreaming`:** clicks, orbit, inputs.
- **Defaults when a value is missing or invalid:**
  - position `[0,0,0]`, rotation `[0,0,0]` in degrees, scale `1`, material `"plastic"`
  - bevel `0` unless given; `Box` size `[1,1,1]`
  - `Cyl` `r` `0.5` and `h` `1`, axis `"y"`
  - enter animation `250 ms`, ease-out cubic
  - `Repeat` count clamped to `1..256`; any numeric size clamped to `0.001..1000`

## Review Focus

These are failure modes the spec implies but no feature test would naturally hit. Each has a pinned test in the task named.

1. **The model writes nonsense values**: `Box("big")`, a negative or `NaN` size, `Repeat` count `100000`. The part renders with defaults or clamps, a `console.warn` names the component, and nothing throws or freezes. *(Task 10, Task 15)*
2. **Unknown material strings** (`"titanium"`, `"paint:red"`, `"glow:"`) fall back to `plastic` with one warning per distinct string. No throw. *(Task 8)*
3. **A Label or Arrow targets a part that doesn't exist yet** (forward reference mid-stream) or was removed by an edit. It stays hidden, then appears once the target mounts. It never throws. *(Task 12, Task 18)*
4. **The container is zero-size or resized** (hidden tab, window resize). No `NaN` camera aspect, and the viewport recomputes on `ResizeObserver`. *(Task 9)*
5. **`dispose()` is called mid-stream, and `update()` after dispose.** Every geometry and material created by the instance is disposed, the shared renderer's refcount drops, and later `update()` calls are silent no-ops. *(Task 7)*

---

## File Structure

```text
pnpm-workspace.yaml                         modify: add "examples/threejs-showcase"
packages/threejs-lang/
  package.json  tsconfig.json  tsconfig.test.json  tsdown.config.ts
  vitest.config.ts  eslint.config.cjs  README.md
  src/
    index.ts                    public exports only
    library.ts                  ThreeComponent contract, defineComponent/createLibrary wrappers
    createRenderer.ts           public entry: runtime + reconciler + layers + loop
    reconciler/
      context.ts                RenderContext type and child-context derivation
      reconcile.ts              keyed diff of ElementNode tree vs mounted instances
      boundary.ts               per-element error boundary
    gpu/
      backend.ts                GpuBackend interface + createNoopBackend (tests)
      sharedRenderer.ts         page-wide ref-counted WebGLRenderer + viewport registry
    loop/
      frameLoop.ts              requestAnimationFrame-on-demand scheduler
      tween.ts                  tweens, easing, reduced-motion
    scene/
      Figure.ts                 Figure component (scene, camera, lights, env, CSS2D, orbit)
      autoFrame.ts              bounding-box camera fit with easing
      materials.ts              preset parsing + cache
      outline.ts                ink outline (inverted hull) shared by every part
      geometryCache.ts          keyed geometry reuse
      parts/common.ts           shared part schema pieces, options parsing, transforms, onClick
      parts/primitives.ts       Box, Cyl, Sphere, Torus, Plane
      parts/profiles.ts         Tube, Lathe, Extrude
      Group.ts  Repeat.ts
      callouts/Label.ts  callouts/Arrow3D.ts
      motion/Flow.ts  motion/effects.ts (spin, explode, pulse)
      notes/Note.ts  notes/Badge.ts
    sketch/
      Paper.ts  Node.ts  Arrow.ts  Sketch.ts  Photo.ts  wobble.ts
    ui/
      Stack.ts Card.ts Text.ts Tag.ts Metric.ts Button.ts Table.ts (Table+Col)
      Form.ts Input.ts Select.ts (Select+SelectItem) Slider.ts Toggle.ts Tabs.ts
      fields.ts                 shared binding/default/validation glue for inputs
    libraries/
      uiLibrary.ts  sceneLibrary.ts  threeLibrary.ts  promptOptions.ts
    theme/
      theme.css                 CSS variables, paper grid, hand-drawn font
      injectTheme.ts            inject theme.css once per document
  src/__tests__/                one test file per source module, same base name
examples/threejs-showcase/
  package.json  index.html  vite.config.ts  .env.example
  src/main.ts  src/replay.ts  src/resolveImage.ts  src/edits.ts
  recordings/*.json            captured real model output (chunks + timings)
  server/proxy.ts              POST /api/generate → provider, streams text back
  scripts/record.ts            run a prompt against the live model, save a recording
```

---

## Shared interfaces (defined in Tasks 2–5; every later task uses these exact names)

```ts
// library.ts
type Layer = "object3d" | "html" | "svg";
interface ThreeComponent<P, I = unknown> {
  kind: Layer;
  create(ctx: RenderContext, props: P): I;
  update(instance: I, props: P, ctx: RenderContext, prev: P): void;
  dispose(instance: I, ctx: RenderContext): void;
  /** Where children of this instance mount; omit for leaf components. */
  childHost?(instance: I): ChildHost;
}
type ChildHost =
  | { layer: "object3d"; parent: THREE.Object3D }
  | { layer: "html"; parent: HTMLElement }
  | { layer: "svg"; parent: SVGGElement; html: HTMLElement }; // html = Paper's overlay div for HTML children

// reconciler/context.ts
interface RenderContext {
  view: RendererView;                     // from lang-core runtime
  figure: FigureHandle | null;            // nearest enclosing Figure (Task 9)
  paper: PaperHandle | null;              // nearest enclosing Paper (Task 18)
  formName: string | undefined;           // nearest enclosing Form (Task 21)
  materials: MaterialCache;               // Task 8
  geometries: GeometryCache;              // Task 8
  loop: FrameLoop;                        // Task 4
  parts: PartRegistry;                    // componentId -> Object3D, for Label/Arrow targets
  resolveImage?: (phrase: string) => Promise<string>;
  mountChildren(value: unknown, host: ChildHost, ctx?: Partial<RenderContext>): void;
}

// createRenderer.ts
interface ThreeRendererOptions {
  library: Library;                       // a library built with this package's createLibrary
  toolProvider?: ToolProviderInput; initialState?: Record<string, unknown>;
  onAction?; onStateUpdate?; onError?; onParseResult?;   // same types as RendererCallbacks
  resolveImage?: (phrase: string) => Promise<string>;
  gpu?: GpuBackend;                       // tests pass createNoopBackend()
}
interface ThreeRenderer { update(text: string | null, isStreaming: boolean): void; dispose(): void; }
function createRenderer(container: HTMLElement, options: ThreeRendererOptions): ThreeRenderer;
```

---

## Day 1: core, first 3D scene

### Task 1: Package scaffold

**Files:**
- Create: everything at the top level of `packages/threejs-lang/`: package.json, the tsconfigs, tsdown and vitest configs, eslint config, README stub. Also `src/index.ts`.
- Test: `src/__tests__/scaffold.test.ts`

**Interfaces:**
- Produces: a buildable, testable empty package.

**How to do it:**
- Copy the build setup from `packages/lang-core`: tsdown with ESM+CJS, `dts`, `target es2022`, the same `neverBundle` rule, and the same scripts (`build`, `test`, `typecheck`, `lint:check`, `format:check`, `ci`).
- vitest uses `environment: "jsdom"`. `jsdom` comes from `catalog:`, `vitest` is `^4.1.0`, and `three` plus `@types/three` are dev deps.

**Steps:**
- [ ] Write `scaffold.test.ts`: importing `../index` succeeds, and `typeof VERSION === "string"`. Export a `VERSION` const in `index.ts`, defined from package.json the same way lang-core's tsdown config does it.
- [ ] Run `pnpm --filter @openuidev/threejs-lang test`. Expect FAIL (no module).
- [ ] Create the files. Run `pnpm install` at the root.
- [ ] Run the test, then `pnpm --filter @openuidev/threejs-lang build`. Expect PASS, and `dist/index.mjs` exists.
- [ ] Commit: `chore(threejs-lang): scaffold package`

### Task 2: Component contract and library wrappers

**Files:**
- Create: `src/library.ts`
- Modify: `src/index.ts` (export)
- Test: `src/__tests__/library.test.ts`

**Interfaces:**
- Consumes: lang-core's `defineComponent` and `createLibrary`.
- Produces:
  - `Layer`, `ThreeComponent`, `ChildHost` (shapes above).
  - `defineComponent<T extends $ZodObject>(cfg: { name; props: T; description; component: ThreeComponent<z.infer<T>> }): DefinedComponent<T, ThreeComponent<z.infer<T>>>`
  - `createLibrary(def: LibraryDefinition<ThreeComponent<any>>)`
  - Types `Library` and `DefinedComponent`.
  - These are thin typed pass-throughs, like `vue-lang/src/library.ts`.

**Steps:**
- [ ] Write the tests:
  - `defineComponent` returns `name`, `props` and `component` unchanged, plus a `ref`.
  - `createLibrary({components:[A], root:"A"}).prompt()` contains `A(`.
  - `createLibrary` with an unknown root throws (lang-core's message).
- [ ] Run. Expect FAIL.
- [ ] Implement.
- [ ] Run. Expect PASS.
- [ ] Commit: `feat(threejs-lang): add component contract and library wrappers`

### Task 3: GPU backend and the shared page renderer

**Files:**
- Create: `src/gpu/backend.ts`, `src/gpu/sharedRenderer.ts`
- Test: `src/__tests__/sharedRenderer.test.ts`

**Interfaces:**
- Produces:
  ```ts
  interface GpuBackend {            // the only place that touches WebGL
    canvas: HTMLCanvasElement;
    setSize(w: number, h: number, dpr: number): void;
    renderViewport(scene: THREE.Scene, camera: THREE.Camera, rect: ViewportRect): void; // scissor+viewport
    clear(): void;
    dispose(): void;
  }
  interface ViewportRect { x: number; y: number; width: number; height: number } // CSS px, page-relative
  function createWebGLBackend(): GpuBackend;   // WebGLRenderer({antialias, alpha:true}), sRGB, ACES tone mapping
  function createNoopBackend(): GpuBackend & { calls: { renderViewport: number; dispose: number } };
  function acquireSharedRenderer(gpu?: GpuBackend, raf = requestAnimationFrame): SharedRenderer;   // refcount++; tests pass a fake raf
  interface SharedRenderer {
    register(view: ViewportEntry): () => void;   // returns unregister
    requestFrame(): void;
    release(): void;                              // refcount--, dispose backend at 0
  }
  interface ViewportEntry { element: HTMLElement; scene: THREE.Scene; camera: THREE.Camera; visible: boolean }
  ```
- **The canvas:** one fixed-position, full-viewport canvas appended to `document.body`, with `pointer-events: none` and `z-index: var(--oui3-canvas-z, 10)`. It is transparent everywhere except inside Figure viewports.
  - **Layering:** each Figure's CSS2D label layer gets `z-index: calc(var(--oui3-canvas-z, 10) + 1)`, so labels and notes draw above the 3D (Task 9 does this).
  - Known limit, to note in the README: a popup (for example a Select dropdown) that opens over a Figure is drawn under that Figure's 3D.
- **Redraw on movement.** The frame loop idles, but the canvas is fixed, so a page scroll would leave the 3D behind its Figure box. While at least one entry is registered, listen for:
  - `scroll` on `window` with `{ capture: true, passive: true }`, which also catches nested scroll containers
  - `resize` on `window`
  - a `ResizeObserver` on each registered element
  Each calls `requestFrame()`. Several events in one frame coalesce into one `raf`. Remove every listener when the last entry unregisters.
- **Each frame:**
  - Read every registered entry's `element.getBoundingClientRect()`.
  - Skip entries that are invisible or zero-size. An `IntersectionObserver` sets `visible`; where IO is missing (jsdom), treat entries as visible.
  - **Clip** the rect to the nearest scrollable ancestor's client rect (`overflow` auto, scroll or hidden), found once at `register`. A Figure scrolled half out of a panel then never paints over the panel's edge. Skip the entry if the clipped rect is empty.
  - Call `renderViewport` for the rest.
  - The 3D can trail a scroll by one frame. That is the accepted cost of one shared canvas.

**Steps:**
- [ ] Write the tests (noop backend):
  - Two `acquireSharedRenderer()` calls return the same instance.
  - The backend is disposed only after both have called `release()`.
  - After `register` of two entries and one frame, `calls.renderViewport === 2`.
  - A zero-size entry is skipped.
  - Calling `unregister` stops its renders.
  - `scroll redraws`: with nothing animating, dispatching `scroll` on a nested `div` (not `window`) schedules exactly one fake `raf`; running it calls `renderViewport` once per entry. Three scroll events before the frame still give one `raf`.
  - `resize redraws`: a `window` `resize` schedules one frame.
  - `listeners removed`: after the last `unregister`, a `scroll` schedules nothing.
  - `clipped to scroll parent`: an entry whose rect is `{ y: -50, height: 200 }` inside a scroll parent at `{ y: 0, height: 400 }` renders with `{ y: 0, height: 150 }`. One fully outside it isn't rendered.
- [ ] Run. Expect FAIL. Implement. Run. Expect PASS.
- [ ] Commit: `feat(threejs-lang): add shared ref-counted WebGL renderer`

### Task 4: On-demand frame loop and tweens

**Files:**
- Create: `src/loop/frameLoop.ts`, `src/loop/tween.ts`
- Test: `src/__tests__/frameLoop.test.ts`, `src/__tests__/tween.test.ts`

**Interfaces:**
- Produces:
  ```ts
  interface FrameLoop {
    invalidate(): void;                              // draw one more frame
    animate(fn: (dtMs: number) => boolean): () => void; // runs each frame while fn returns true
    onFrame(fn: () => void): () => void;             // called every drawn frame (rendering hook)
  }
  function createFrameLoop(raf = requestAnimationFrame): FrameLoop;
  function tween(loop: FrameLoop, opts: { from: number; to: number; ms: number; ease?: (t:number)=>number; onUpdate(v:number):void; onDone?(): void }): () => void;
  const easeOutCubic: (t: number) => number;
  function prefersReducedMotion(): boolean;          // matchMedia, false when unavailable
  ```
- The loop requests a frame only while some `animate` callback is alive or `invalidate()` was called since the last frame. Otherwise it schedules nothing.

**Steps:**
- [ ] Write the tests, with a fake `raf` that queues callbacks:
  - No `raf` call when idle.
  - `invalidate()` schedules exactly one frame.
  - An `animate` fn returning `false` on its 3rd call stops the scheduling.
  - `tween` reaches `to` exactly at `ms` and calls `onDone` once.
  - With `prefersReducedMotion()` stubbed to true, `tween` calls `onUpdate(to)` immediately, then `onDone`.
- [ ] Run. Expect FAIL. Implement. Run. Expect PASS.
- [ ] Commit: `feat(threejs-lang): add on-demand frame loop and tweens`

### Task 5: Reconciler

**Files:**
- Create: `src/reconciler/context.ts`, `src/reconciler/reconcile.ts`
- Test: `src/__tests__/reconcile.test.ts`

**Interfaces:**
- Consumes: Tasks 2 and 4. `isElementNode` and `ElementNode` from lang-core; `rendersSame` from `@openuidev/lang-core/runtime`.
- Produces:
  ```ts
  function createReconciler(library: Library, base: Omit<RenderContext, "mountChildren">): Reconciler;
  interface Reconciler {
    render(root: ElementNode | null, host: ChildHost): void;   // full pass from the root
    dispose(): void;                                            // dispose every instance
    instanceCount(): number;                                    // test hook
  }
  interface PartRegistry {
    get(id: string): THREE.Object3D | undefined;
    set(id: string, obj: THREE.Object3D | undefined): void;   // the reconciler sets entries; Repeat (Task 15) points its part at a clone
    subscribe(fn: () => void): () => void;
  }
  ```

**Rules** (these are the decisions; the body is the implementer's):
- **Flatten first.** A children value may hold nested arrays. `@Each` returns an array, so `Figure("t", [pins])` gives `[[Box, Box, Box, Box]]`. Flatten recursively, keeping source order, before keying. This matches how vue-lang's `renderDeep` walks nested arrays.
- **Key**, scoped to the parent instance (each instance keeps its own child map):
  - The base key is `componentId`. For nodes without one, it is `"#" + index` within the flattened list.
  - `componentId` alone is **not unique**. In lang-core, `@Each` evaluates the template once per item, and every copy keeps the template's `componentId` (`substituteRef` copies node fields, `evaluator.ts:566`). A statement referenced twice in one parent repeats too.
  - So count occurrences per base key in this pass: the key is `base + "#" + n`, giving `pins.1#0`, `pins.1#1`, …. The first occurrence is `#0` too, so adding a copy never renames an earlier one.
- **Same key, same `typeName`:** call `update(instance, props, ctx, prevProps)` unless `rendersSame(prevProps, props)`. On a skip, don't call `update`, but still recurse into children, because a child may have changed.
- **Same key, different `typeName`:** dispose the old instance and create a new one.
- **New key:** `create`, then attach to the host for its layer, then `update` once with the full props.
- **Key absent from this pass:** `dispose`, after the component's own exit animation if it starts one.
- **Ordering:** siblings in an array keep source order in the host: `appendChild` / `insertBefore` for HTML and SVG, `add` order for `object3d`.
- **Placement by layer.** Match the child's `kind` against the host's `layer`:

  | Child kind → host layer | What happens |
  |---|---|
  | `object3d` → `object3d` | `parent.add(obj)` |
  | `html` → `html` | append / insert in order |
  | `svg` → `svg` | append / insert in order |
  | `html` → `object3d` (inside a Figure) | wrap the element in a `CSS2DObject` and add it to the host `parent`, so it follows that 3D object. Label and Note then position themselves. |
  | `html` → `svg` (inside a Paper) | append to `host.html`, the Paper's overlay div. The component positions itself from its `at` in Paper units via `ctx.paper`, or flows below the drawing if it has no `at`. |
  | anything else (an `object3d` part under a plain `Stack`, an `svg` Node outside a Paper) | skip it, and report once via `console.warn` with the component name |
- **Unresolved references** (non-element values where an element is expected) render nothing.
- **Strings and numbers in an HTML children slot** render as text nodes.
- **Registry:** the reconciler records every `object3d` instance's root `Object3D` in `parts` under its `statementId` (and `componentId`), and notifies subscribers on each change.

**Steps:**
- [ ] Write the tests. Use a test library of two HTML components (`Box2`, a leaf `<div>` showing `props.text`; `List`, a container with a `children` array) and the jsdom container.
  - `keeps instance identity across chunks`: render a `List` with one child, then with two. The first child's DOM node `===` the earlier one, and `create` was called 2 times total, not 3.
  - `skips update when rendersSame`: render the same tree twice, and the `update` spy count doesn't grow.
  - `partial node updates in place`: `Box2` props `{text:"Mon"}` then `{text:"Monthly"}` give one `create` and an updated `textContent`.
  - `type change at same key replaces instance`: `create` is called for the new type, and `dispose` for the old.
  - `removed key is disposed`: drop a child, and `dispose` is called once.
  - `sibling order follows source order`.
  - `nested arrays are flattened`: a `List` whose children are `[[a, b], c]` renders 3 children in order a, b, c.
  - `repeated componentId gets distinct instances`: 4 children that all carry `componentId: "pins.1"` (what `@Each` produces) create 4 instances. Growing to 5 creates exactly 1 more and keeps the first 4 DOM nodes `===` the earlier ones. Shrinking to 3 disposes exactly 1, the last.
  - `unresolved child renders nothing`: a children array containing `null` or a string ref.
  - `object3d outside a Figure is skipped with one warning`.
  - `html child of an object3d host is wrapped in a CSS2DObject`. Use a stub object3d container component and a stub `figure.css2d`.
- [ ] Run. Expect FAIL. Implement. Run. Expect PASS.
- [ ] Commit: `feat(threejs-lang): add keyed reconciler`

### Task 6: Error boundary

**Files:**
- Create: `src/reconciler/boundary.ts`
- Modify: `src/reconciler/reconcile.ts`
- Test: `src/__tests__/boundary.test.ts`

**Interfaces:**
- Consumes: `RendererRuntime.setRenderError(owner, failure | null)`. `RenderFailure` comes from lang-core runtime.
- Produces: `withBoundary(key, run: () => void, report: (failure | null) => void): void`. It is used by the reconciler around each element's `create` and `update`.

**Behaviour:** mirror `vue-lang/src/RenderNode.ts`.
- If `create` throws, the element renders nothing.
- If `update` throws, keep the last good instance and props as shown.
- Either way, call `setRenderError(owner, failure)`, which the runtime ignores while streaming. Clear it (`null`) after the next successful update.

**Steps:**
- [ ] Write the tests:
  - A component whose `update` throws for `text === "boom"` keeps showing the previous text.
  - `setRenderError` is called with a failure naming the component, then with `null` after a good update.
  - Sibling components still render.
- [ ] Run. Expect FAIL. Implement. Run. Expect PASS.
- [ ] Commit: `feat(threejs-lang): add per-element error boundary`

### Task 7: `createRenderer`, wiring the runtime lifecycle

**Files:**
- Create: `src/createRenderer.ts`, `src/theme/theme.css`, `src/theme/injectTheme.ts`
- Modify: `src/index.ts`
- Test: `src/__tests__/createRenderer.test.ts`

**Interfaces:**
- Consumes: Tasks 2–6, and `createRendererRuntime` from `@openuidev/lang-core/runtime`.
- Produces: `createRenderer`, `ThreeRendererOptions` and `ThreeRenderer` (shapes above).

**Lifecycle:** follow `packages/vue-lang/src/useRendererRuntime.ts` exactly.
- **On create:**
  - `createRendererRuntime({ library, initialState: () => opts.initialState, toolProvider: () => opts.toolProvider, callbacks: () => ({...}) })`
  - `acquireSharedRenderer(opts.gpu)`
  - create the HTML root layer (`div.openui-three-root`) inside `container`
  - `injectTheme(document)`
  - `runtime.mount()`
  - `runtime.subscribe(() => rerender())`
- **`update(text, isStreaming)`:**
  - Store the inputs.
  - Call `runtime.render(text, isStreaming)`, then the reconciler with `tree.root` and the root HTML host, then `runtime.commit()`.
  - The `view` goes into the context.
- **`dispose()`:**
  - `runtime.unmount()`, reconciler `dispose()`, shared renderer `release()`, remove the root layer.
  - Any later `update` is a no-op.
- **Theme CSS variables:** `--oui3-paper`, `--oui3-ink`, `--oui3-grid`, `--oui3-font-hand`, plus the tones `--oui3-sky`, `--oui3-mint`, `--oui3-peach`, `--oui3-lilac`, `--oui3-lemon`. The page background comes from `--oui3-bg`, which keeps the future overlay mode possible (§2).
- **Font:** load a hand-drawn webfont through an `@font-face` URL the host can override. Default to a Google Fonts hand font, such as "Patrick Hand" (the builder may pick a similar one), with a `cursive` fallback.

**Steps:**
- [ ] Write the tests (noop GPU backend, test library from Task 5):
  - `streaming equals batch`: feed `root = List([a, b])\na = Box2("x")\nb = Box2("y")` in 5 chunks with `isStreaming=true`, then once with `false`. The resulting HTML equals a single batch render of the full text.
  - `onParseResult and onError are delivered`: an unknown component gives `onError` with code `unknown-component`.
  - `dispose mid-stream releases everything` (Review Focus 5): after dispose, `noop.calls.dispose === 1` (only instance), the container has no root layer, and `update()` after dispose doesn't throw and creates nothing.
  - `state change re-renders`: `$n = 1` and `root = Box2("" + $n)`. Calling `view.store` to set `$n = 2` updates the text without calling `update()`.
- [ ] Run. Expect FAIL. Implement. Run. Expect PASS.
- [ ] Commit: `feat(threejs-lang): add createRenderer with runtime lifecycle`

### Task 8: Materials and geometry cache

**Files:**
- Create: `src/scene/materials.ts`, `src/scene/geometryCache.ts`
- Test: `src/__tests__/materials.test.ts`, `src/__tests__/geometryCache.test.ts`

**Interfaces:**
- Produces:
  ```ts
  interface MaterialCache { get(spec: string | undefined): THREE.Material; disposeAll(): void }
  function createMaterialCache(): MaterialCache;
  function parseMaterial(spec: string): { kind: "preset" | "paint" | "glow" | "wire"; name?: string; color?: string } | null;
  interface GeometryCache { get<T extends THREE.BufferGeometry>(key: string, make: () => T): T; release(key: string): void; disposeAll(): void }
  function createGeometryCache(): GeometryCache;   // ref-counted per key
  ```
- **Presets** (all `MeshPhysicalMaterial`; values are starting points, tune visually): `alu`, `steel`, `chrome`, `black`, `plastic`, `rubber`, `glass` (transmission), `gold`, `copper`, `ceramic`.
- **Prefixed specs:**
  - `paint:#hex` is a painted, slightly glossy surface.
  - `glow:#hex` is emissive, with `toneMapped: false`.
  - `wire:#hex` is a wireframe.
- Each Figure scene's environment map comes from `RoomEnvironment` via `PMREMGenerator`. That wiring is in Task 9.

**Steps:**
- [ ] Write the tests:
  - The same spec string returns the same material instance.
  - `paint:#264C43` has color `#264c43`.
  - `glow:#5E8DB5` has emissive set and `toneMapped === false`.
  - Review Focus 2: unknown `"titanium"`, `"paint:red"` and `"glow:"` each return the `plastic` instance, with exactly one `console.warn` per distinct string even when requested 3 times.
  - The geometry cache returns the same geometry for the same key, and disposes it only when the last holder releases.
- [ ] Run. Expect FAIL. Implement. Run. Expect PASS.
- [ ] Commit: `feat(threejs-lang): add material presets and geometry cache`

### Task 9: Figure

**Files:**
- Create: `src/scene/Figure.ts`, `src/scene/autoFrame.ts`
- Test: `src/__tests__/Figure.test.ts`, `src/__tests__/autoFrame.test.ts`

**Interfaces:**
- Consumes: Tasks 3, 4, 5 and 8.
- Produces:
  - The component `Figure`: `kind: "html"`, `childHost` returns `{ layer: "object3d", parent: figure.root }`.
  - Props, in order: `title: string?`, `children: array`, `options: { tilt?: number /*deg about x*/, spin?: number /*rev per 10s*/, height?: number /*CSS px, default 360*/, background?: string, outline?: boolean /*ink outline on parts, default true*/ }?`
  - ```ts
    interface FigureHandle {
      scene: THREE.Scene; camera: THREE.PerspectiveCamera; root: THREE.Group;
      css2d: { add(obj: CSS2DObject): void; remove(obj: CSS2DObject): void };
      element: HTMLElement;               // the viewport box
      boundsChanged(): void;              // parts call this after geometry/transform change
      sideOf(worldPoint: THREE.Vector3): "left" | "right";   // for Label placement
      outline: { enabled: boolean; material: THREE.ShaderMaterial };  // one ink material per Figure (Task 10)
    }
    function fitCamera(camera: THREE.PerspectiveCamera, box: THREE.Box3, aspect: number, margin = 1.25): { position: THREE.Vector3; target: THREE.Vector3 };
    ```
- **Layout of a Figure:**
  - An HTML block: a title bar in the paper style, plus a viewport `div`.
  - The viewport registers with the shared renderer. The Figure's `CSS2DRenderer` DOM element is layered over the viewport, with `z-index: calc(var(--oui3-canvas-z, 10) + 1)` so labels draw above the shared canvas (Task 3).
  - The viewport box itself has a transparent background, so whatever is behind the Figure (the paper, a Card) shows through the canvas. If the Figure's `background` option is set, use it as `scene.background`, which three.js fills only inside the scissored viewport.
  - The child context sets `figure` to this handle.
- **Lights:** `RoomEnvironment` env map, plus one key directional light and one soft fill.
- **Auto-frame:** on `boundsChanged`, compute `Box3.setFromObject(root)` and tween the camera to `fitCamera(...)` over 400 ms. Never jump, except on the first fit.
- **Orbit:** `OrbitControls` on the viewport element. `enabled = !view.isStreaming`. The first user drag stops the auto-frame from moving the camera again.
- **Spin:** the root rotates about y at `spin` revolutions per 10 s while spin > 0. It registers an `animate` callback on the loop.
- **ResizeObserver** on the viewport. Aspect = width/height, and the camera stays untouched when either is 0 (Review Focus 4).

**Steps:**
- [ ] Write the tests:
  - `fitCamera` for a unit box at aspect 1 gives a target at the origin, and a camera distance at which the box fits in the view frustum with margin 1.25 (assert the box's projected corners are within NDC ±1).
  - The Figure registers exactly one viewport and unregisters it on dispose.
  - Children mount under `handle.root`.
  - Review Focus 4: a zero-size viewport leaves `camera.aspect` finite, and after a resize to 400×200, `camera.aspect === 2`.
  - Orbit is disabled while streaming and enabled after `update(text, false)`.
  - The CSS2D layer's computed `z-index` is above the canvas's.
- [ ] Run. Expect FAIL. Implement. Run. Expect PASS.
- [ ] Commit: `feat(threejs-lang): add Figure with shared viewport and auto-framing`

### Task 10: Part base, ink outline, `Box` and `Cyl`

**Files:**
- Create: `src/scene/parts/common.ts`, `src/scene/outline.ts`, `src/scene/parts/primitives.ts` (Box and Cyl now, more in Task 14)
- Test: `src/__tests__/primitives.test.ts`, `src/__tests__/outline.test.ts`

**Interfaces:**
- Consumes: Tasks 4, 8 and 9.
- Produces:
  - `vec3Schema`, a zod 3-number tuple, lenient: invalid input becomes the default via `.catch`.
  - `partOptionsSchema`, a zod object: `rotate?: vec3 (degrees)`, `scale?: number | vec3`, `bevel?: number`, `name?: string`, `hidden?: boolean`, `opacity?: number 0..1`, `pulse?: boolean`.
  - `applyPartCommon(obj, props, ctx, prev)`. It applies `at` / `rotate` / `scale` / `hidden` / `opacity` / `mat`, calls `ctx.figure.boundsChanged()` when the transform or size changed, and registers `onClick`.
  - `enterAnimation(obj, ctx)`: scale 0.001 → target plus opacity fade, 250 ms ease-out.
  - `onClick`: one raycaster per Figure on viewport `pointerup` (move < 4 px). It finds the nearest part with an `onClick` and calls `view.triggerAction(name ?? "", ctx.formName, action)`. Ignored while streaming.
- **Box** props: `size: vec3 = [1,1,1]`, `at: vec3?`, `mat: string?`, `options: partOptions?`, `onClick: ActionExpression?`. With `bevel > 0` it uses `RoundedBoxGeometry(w,h,d,segments 4, radius = min(bevel, min(w,h,d)/2))`.
- **Cyl** props: `r: number = 0.5`, `h: number = 1`, `at`, `mat`, `options` (extra keys: `axis: "x"|"y"|"z" = "y"`, `rTop?: number` for cones, `segments?: number = 48`), `onClick`.
- The geometry key includes every geometry-shaping value. A changed size releases the old key and gets the new one; the mesh is the same and only its `geometry` is swapped.
- **Ink outline** (§5.5, the user's decision; `src/scene/outline.ts`):
  ```ts
  function createOutlineMaterial(color: string): THREE.ShaderMaterial; // side: BackSide; vertex shader pushes position along normal by uniform uWidth
  function attachOutline(mesh: THREE.Mesh, geometryKey: string, ctx: RenderContext): THREE.Mesh | null; // null when outlines don't apply
  function setOutlineWidth(material: THREE.ShaderMaterial, figureRadius: number): void; // uWidth = 0.006 × radius
  ```
  - **How it works (inverted hull):** a second mesh, a child of the part, drawn with back faces only and pushed slightly outward. Only its rim shows around the part, which reads as an ink line.
  - **Smoothed normals.** Hard-edged geometry (a plain `Box`) has split normals at the corners, so a pushed hull cracks open there. The outline uses its own copy of the geometry with only `position` kept, merged with `mergeVertices`, then `computeVertexNormals()`. Get it from the geometry cache under `"outline:" + geometryKey`, so it's shared and released with the part's geometry.
  - **Width** is in world units relative to the Figure, so it looks the same at any object size. The Figure calls `setOutlineWidth` on each auto-frame.
  - **Colour:** `--oui3-ink`, read once per Figure from computed style.
  - **Skipped** when `figure.outline.enabled` is false, when the part has `options.outline === false`, for `glass`, `glow:` and `wire:` materials, and when `opacity < 1`.
  - The outline mesh's `raycast` is a no-op, so clicks hit the part, not the hull. It stays hidden until the part's enter animation finishes, so it doesn't pop in ahead of the fade.
  - Add `outline?: boolean` to `partOptionsSchema`.

**Steps:**
- [ ] Write the tests (Figure with noop backend):
  - `Box([1.75, 3.55, 0.16], [0,0,0], "alu", { bevel: 0.08 })` creates one part mesh (plus its outline child, tested in `outline.test.ts`) with a `RoundedBoxGeometry` and the `alu` material.
  - Streaming the same line in 3 chunks keeps the same `Mesh` instance (uuid equal).
  - `Cyl(0.16, 0.06, [0,0,0], "glass", { axis: "z" })` is rotated so its axis is z: the mesh's world up vector maps to +z within 1e-6.
  - `onClick` with `@Set($sel, "chip")`: simulate a `pointerup` on the viewport with the raycaster stubbed to hit the mesh, and `$sel` becomes `"chip"`. While streaming, nothing happens.
  - Review Focus 1: `Box("big")`, `Box([-1, NaN, 2])` and `Box([1e9,1,1])` render with default or clamped sizes (`0.001..1000`), with one `console.warn` naming `Box`, and no throw.
  - `outline.test.ts`:
    - An `alu` Box has exactly one child mesh whose material is the Figure's outline material, with `side === THREE.BackSide`.
    - The outline geometry of a plain `Box` (no bevel) has no duplicate positions, which proves the merge ran.
    - A `glass` Box, a `glow:#5E8DB5` Box, a Box with `{ outline: false }`, and any Box in a Figure with `{ outline: false }` each have no outline child.
    - A raycast that hits the outline's area returns the part, never the outline mesh.
    - Two Boxes with the same size share one outline geometry. Disposing both releases it.
    - After auto-framing a scene of radius 2, `uWidth` is `0.012`.
- [ ] Run. Expect FAIL. Implement. Run. Expect PASS.
- [ ] Commit twice: `feat(threejs-lang): add part base with Box and Cyl`, then `feat(threejs-lang): add ink outline to opaque parts`

### Task 11: `Group` with spin and explode

**Files:**
- Create: `src/scene/Group.ts`, `src/scene/motion/effects.ts`
- Test: `src/__tests__/Group.test.ts`

**Interfaces:**
- Produces:
  - **Group** props: `children: array`, `at`, `options: partOptions & { spin?: number /*rev per 10s*/, spinAxis?: "x"|"y"|"z", explode?: number 0..1 }`, `onClick`. Its `childHost` is its own `THREE.Group`.
  - `applySpin(obj, revPer10s, axis, loop): () => void`
  - `applyExplode(group, amount)`: each direct child moves from its rest position along (child centre − group centre), normalised, × amount × group radius. Rest positions are stored on first use, so explode 0 restores them exactly.

**Steps:**
- [ ] Write the tests:
  - Children mount inside the group.
  - With `explode` 0 → 1 → 0, the child positions return exactly to rest.
  - With `explode` read from `$e`, writing `$e = 0.5` directly to `view.store` (no Slider yet) updates the positions without re-creating children.
  - A `spin` of 1 rotates by 2π over 10 s of fake frames.
- [ ] Run. Expect FAIL. Implement. Run. Expect PASS.
- [ ] Commit: `feat(threejs-lang): add Group with spin and explode`

### Task 12: `Label`

**Files:**
- Create: `src/scene/callouts/Label.ts`
- Test: `src/__tests__/Label.test.ts`

**Interfaces:**
- Consumes: `ctx.parts` (registry), `FigureHandle.css2d` and `sideOf`.
- Produces: the **Label** component, `kind: "html"`, mounted into the Figure's CSS2D layer. Props: `target: part reference`, `text: string`, `options: { side?: "left"|"right"|"auto" = "auto" }?`.
  - `target` arrives as the evaluated ElementNode of a part. Look up the mounted Object3D by its `componentId` or `statementId` in `ctx.parts`.
- **What it draws:**
  - A dot at the target's anchor: the bounding-box centre projected onto the face nearest the camera.
  - An SVG leader line to a text tag on the chosen side, outside the figure's projected bounds, like the iPhone poster.
  - Tags on the same side are spaced so they don't overlap (sort by projected y, then enforce a min gap of 1.6 em).
- **Updates:** reposition on every drawn frame (`loop.onFrame`) while visible. The leader line draws out over 250 ms on enter.

**Steps:**
- [ ] Write the tests:
  - A Label whose target exists shows its text and is placed on the side `sideOf` returns.
  - Review Focus 3: `root = Figure("t", [l, chip])`, `l = Label(chip, "A-series chip")`, with `chip` arriving 2 chunks later. The Label is hidden (no throw), then visible once `chip` mounts. After an edit that deletes `chip` (`chip = null`), it is hidden again.
  - Two Labels with near-equal y on the same side end at least 1.6 em apart.
- [ ] Run. Expect FAIL. Implement. Run. Expect PASS.
- [ ] Commit: `feat(threejs-lang): add Label callouts with leader lines`

### Task 13: Example app skeleton with replay

**Files:**
- Modify: `pnpm-workspace.yaml` (add `"examples/threejs-showcase"`)
- Create: `examples/threejs-showcase/{package.json,index.html,vite.config.ts,src/main.ts,src/replay.ts}`
- Test: `examples/threejs-showcase/src/__tests__/replay.test.ts`

**Interfaces:**
- Consumes: `createRenderer`. Until Task 22 provides `threeLibrary`, `main.ts` builds a temporary library with `createLibrary({ components: [Figure, Box, Cyl, Group, Label], root: "Figure" })`, and Task 22 replaces it.
- Produces:
  - A recording file format: `{ title: string, prompt: string, model: string, chunks: { t: number /*ms since start*/, text: string }[] }`.
  - `replay(recording, onChunk(text, isStreaming), speed = 1): { stop(): void }`. It feeds accumulated text at the recorded times, then calls once with `isStreaming=false`.
- **Recordings must be real model output** (§6). Until Task 25 records real ones, the example loads `recordings/dev-sample.json`. Mark it in the UI as "dev sample (hand-written)", and delete it in Task 25.
- **The page:** a scene picker (one entry per file in `recordings/`), a "Replay" button, a speed control (1×, 2×, 4×), and a raw-text pane showing the stream.

**Steps:**
- [ ] Write the tests:
  - `replay` with fake timers calls `onChunk` with growing prefixes at the recorded times.
  - The last call has `isStreaming=false` and the full text.
  - `stop()` prevents further calls.
- [ ] Run. Expect FAIL. Implement. Run. Expect PASS.
- [ ] Run `pnpm install && pnpm --filter threejs-showcase dev`. Open it in a browser, check that the dev sample streams into a lit, bevelled box scene with a Label, and take a screenshot.
- [ ] Commit: `feat(threejs-example): add showcase app with stream replay`

**End of Day 1 check:** a streamed 3D scene renders in the browser, with parts appearing and settling and no flicker.

---

## Day 2: full scene library, sketch diagrams, UI library

### Task 14: More primitives and profile shapes

**Files:**
- Modify: `src/scene/parts/primitives.ts`
- Create: `src/scene/parts/profiles.ts`
- Test: `src/__tests__/primitives.test.ts`, `src/__tests__/profiles.test.ts`

**Interfaces:**
- Produces, each with the Task 10 argument shape (`…dims, at, mat, options, onClick`):
  - `Sphere(r = 0.5, …)`
  - `Torus(r = 0.5, tube = 0.15, …)`
  - `Plane(size: [w, h] = [1,1], …)`
  - `Tube(points: vec3[], radius = 0.05, …)`: a `CatmullRomCurve3` through the points; fewer than 2 valid points renders nothing.
  - `Lathe(profile: [r, y][], …)`: `LatheGeometry`, 48 segments; option `axis` as in Cyl.
  - `Extrude(outline: [x, y][], depth = 0.1, …)`: a `Shape` + `ExtrudeGeometry`, with `bevel` from options; fewer than 3 points renders nothing.

**Steps:**
- [ ] Write the tests:
  - For each shape, one part mesh (outline children aside) with the expected geometry class, and the same mesh kept across chunks.
  - `Tube([[0,0,0]])` and `Extrude([[0,0],[1,0]])` render nothing and warn once.
  - A `Lathe` profile streaming in point by point updates the geometry in place (same Mesh).
- [ ] Run. Expect FAIL. Implement. Run. Expect PASS.
- [ ] Commit: `feat(threejs-lang): add sphere, torus, plane, tube, lathe, extrude`

### Task 15: `Repeat`

**Files:**
- Create: `src/scene/Repeat.ts`
- Test: `src/__tests__/Repeat.test.ts`

**Interfaces:**
- Produces: **Repeat** props: `part: one part element`, `count: number`, `layout: { ring?: { radius: number; axis?: "x"|"y"|"z" }, line?: { step: vec3 } }`, `at`, `options: partOptions & { spin?, explode? }`.
  - **The part arrives as a prop, not a mounted child.** In `Repeat(blade, 12, …)`, `blade` is the evaluated ElementNode in `props.part`. Nothing has mounted it yet. So `Repeat` mounts it itself:
    - On create, make a **template host**: a `THREE.Group` that is never added to the scene.
    - On every create and update, call `ctx.mountChildren(props.part, { layer: "object3d", parent: templateHost })`. The reconciler then owns the template part as usual: it's created once and updated in place while it streams, with no enter animation (the template is never visible).
    - Clone from the template's single child, and rebuild the clones whenever the template changed. Clones are cheap: they share geometry and material, so nothing is copied.
  - With `ring`, each clone faces outward (rotated by i·360/count about the axis). The template's own transform is applied first.
  - **Registry:** after each rebuild, call `ctx.parts.set(id, firstClone)` for the part's statementId and componentId, so the entry points at the **first clone**, not the hidden template. A `Label(blade, …)` then points at something visible.
  - On dispose, `mountChildren(null, templateHost)` disposes the template part, then the clones are removed.

**Steps:**
- [ ] Write the tests:
  - `Repeat(blade, 12, { ring: { radius: 1 } })` gives 12 children at radius 1, evenly spaced (angles 30° apart, ±1e-6), all sharing one geometry instance.
  - Changing count 12 → 8 disposes 4 clones without touching the geometry.
  - `template is not in the scene`: no object under the Figure's root is the template part itself, only clones (12 part meshes, not 13; outline children aside).
  - `template streams in place`: `blade = Box([0.1, 0.6, 0.02], …)` arriving in 3 chunks creates the template part once, and the clones follow the final size.
  - `Label targets a clone`: `Label(blade, "blade")` is visible and anchored to the first clone.
  - Review Focus 1: count `100000` is clamped to 256 with one warning, `0` or `"x"` renders nothing.
- [ ] Run. Expect FAIL. Implement. Run. Expect PASS.
- [ ] Commit: `feat(threejs-lang): add Repeat for ring and line copies`

### Task 16: `Arrow3D`, `Flow` and `pulse`

**Files:**
- Create: `src/scene/callouts/Arrow3D.ts`, `src/scene/motion/Flow.ts`
- Modify: `src/scene/motion/effects.ts` (pulse)
- Test: `src/__tests__/Arrow3D.test.ts`, `src/__tests__/Flow.test.ts`

**Interfaces:**
- Produces:
  - **Arrow3D** props: `points: vec3[] (≥2)`, `mat: string = "glow:#5E8DB5"`, `options: { r?: number = 0.018 }`. A tube along a polyline (straight segments; the corners use a small fillet or plain joints, builder's choice), with a cone head on the last segment. It draws itself in on enter, by growing along its length over 400 ms.
  - **Flow** props: `path: vec3[]`, `color: string = "#7FB7E6"`, `options: { speed?: number /*units per s*/ = 0.6, count?: number = 24, size?: number = 0.03 }`. `Points` moving along the path, wrapping at the end. It is static (spread evenly) under reduced motion.
  - `pulse`: when `options.pulse` is true on any part, its emissive intensity breathes, 0 → 0.6 → 0 over 1.6 s.

**Steps:**
- [ ] Write the tests:
  - Arrow3D has a tube and a cone, and the cone is at the last point, pointing along the last segment.
  - Flow particles advance by `speed·dt` along the arc length and wrap.
  - Under reduced motion, positions don't change between frames.
  - A pulsing part returns to its base emissive when `pulse` turns false.
- [ ] Run. Expect FAIL. Implement. Run. Expect PASS.
- [ ] Commit: `feat(threejs-lang): add Arrow3D, Flow particles and pulse`

### Task 17: `Note` and `Badge`

**Files:**
- Create: `src/scene/notes/Note.ts`, `src/scene/notes/Badge.ts`
- Test: `src/__tests__/notes.test.ts`

**Interfaces:**
- Produces:
  - **Note** (`kind: "html"`) props: `text: string`, `at: vec3 | [x, y]`, `color: "lemon"|"peach"|"mint"|"sky"|"lilac" = "lemon"`. A sticky note.
    - Inside a Figure, `at` is a 3D point and the note uses CSS2D.
    - Inside a Paper or the layout, `[x, y]` is Paper units, or it's ignored in a plain layout.
  - **Badge** (`kind: "html"`) props: `n: number`, `at: vec3 | [x, y]`. A numbered circle, with the same placement rules as Note. In a Paper it is positioned over the drawing in Paper units (Task 18 provides `ctx.paper`).

**Steps:**
- [ ] Write the tests:
  - In a Figure, Note creates a `CSS2DObject` at `at`.
  - The colour class follows `color`.
  - Badge text equals `n`.
  - An invalid `color` falls back to lemon.
- [ ] Run. Expect FAIL. Implement. Run. Expect PASS.
- [ ] Commit: `feat(threejs-lang): add sticky Note and step Badge`

### Task 18: `Paper` and sketch diagrams

**Files:**
- Create: `src/sketch/{Paper.ts,Node.ts,Arrow.ts,Sketch.ts,wobble.ts}`
- Test: `src/__tests__/wobble.test.ts`, `src/__tests__/sketch.test.ts`

**Interfaces:**
- Produces:
  - **Paper** (`kind: "html"`) props: `title: string?` (the small top bar, e.g. "request map"), `heading: string?` (the big hand-drawn heading), `children: array`, `options: { width?: number = 400 /*paper units*/, height?: number = 220 }?`.
    - The body is an `<svg viewBox="0 0 width height">` that scales to the box width, with an overlay `div` of the same box on top.
    - `childHost` returns `{ layer: "svg", parent: <g>, html: overlay }`.
    - The child context sets `paper` to a handle.
  - `PaperHandle { svg: SVGSVGElement; nodes: Map<string, { x; y; w; h }>; toPercent(at: [number, number]): { left: string; top: string }; changed(): void; subscribe(fn): () => void }`
  - **Node** (`kind: "svg"`) props: `text: string`, `at: [x, y]`, `size: [w, h] = [110, 34]`, `tone: "sky"|"mint"|"peach"|"lilac"|"lemon"|"ink" = "sky"`.
    - A wobbly rounded rect at fill-opacity 0.25, a 2 px stroke in the tone, and centred hand-font text, like the Netflix poster.
    - It registers its box in `paper.nodes` under its statementId/componentId.
  - **Arrow** (`kind: "svg"`) props: `from: [x, y] | Node ref`, `to: [x, y] | Node ref`, `tone = "ink"`.
    - With Node refs, the endpoints are where the centre-to-centre line meets each Node's box edge, plus a 6-unit gap.
    - It re-routes on `paper.subscribe`. The arrowhead is an open "V".
    - It draws itself in (stroke-dashoffset) over 300 ms.
  - **Sketch** props: `text: string`, `at: [x, y]`, `size: number = 17`. Hand-font text.
  - `wobble(path: [x, y][], seed: string, amplitude = 1.2): string`. It returns an SVG path `d` whose jitter is deterministic for the same seed. The seed is the componentId, so the jitter never changes between renders.

**Steps:**
- [ ] Write the tests:
  - `wobble` with the same seed gives an identical string, a different seed a different one, and amplitude 0 gives straight segments.
  - The Netflix-style program (Paper with 5 Nodes and 4 Arrows) renders 5 rects and 4 paths, and each Arrow endpoint is on its Node's edge (±0.5 units).
  - Review Focus 3: an Arrow whose `to` Node arrives later is hidden, then drawn. Moving a Node (an edit to `at`) re-routes its Arrows without re-creating them.
  - A Badge inside a Paper at `[8, 0]` is placed at `toPercent([8, 0])` in the overlay.
  - A Figure inside a Paper (no `at`) flows below the drawing.
- [ ] Run. Expect FAIL. Implement. Run. Expect PASS.
- [ ] Commit: `feat(threejs-lang): add Paper with sketch Node, Arrow, Sketch`

### Task 19: `Photo` and `resolveImage`

**Files:**
- Create: `src/sketch/Photo.ts`
- Test: `src/__tests__/Photo.test.ts`

**Interfaces:**
- Consumes: `ctx.resolveImage` (from `ThreeRendererOptions.resolveImage`).
- Produces: **Photo** (`kind: "html"`) props: `source: string` (a URL or a search phrase), `caption: string?`, `tilt: number = 0` (degrees).
  - A polaroid frame with a tape strip, rotated by `tilt`, with the caption in the hand font.
  - **Rules:**
    - If `source` starts with `http://`, `https://` or `data:`, use it directly.
    - Otherwise, call `resolveImage(source)`, at most once per distinct phrase per renderer (memoised promise).
    - Until the image loads, or with no resolver, or after a failure, show a sketched placeholder with the caption.
    - Ignore results from a stale phrase (the source changed while loading).
  - Debounce resolution until the `source` string has stopped changing for 300 ms or the node is no longer `partial`, so a half-streamed phrase isn't searched.

**Steps:**
- [ ] Write the tests:
  - URL sources never call the resolver.
  - A phrase calls it once even across 5 re-renders.
  - A partial node with a growing phrase calls it only for the final phrase.
  - A rejection shows the placeholder.
  - A stale result is ignored.
- [ ] Run. Expect FAIL. Implement. Run. Expect PASS.
- [ ] Commit: `feat(threejs-lang): add Photo with host image resolver`

### Task 20: UI library, part 1 (display and actions)

**Files:**
- Create: `src/ui/{Stack.ts,Card.ts,Text.ts,Tag.ts,Metric.ts,Button.ts,Table.ts}`
- Test: `src/__tests__/ui-display.test.ts`

**Interfaces:**
- Produces HTML components whose **prop names, order, enums and required keys are copied from `spec/fixtures/1.0/library.json` `$defs`**: Stack, Card, Text, Tag, Metric, Button, Table, Col. Read the file; don't guess.
- **Button:**
  - On click, calls `view.triggerAction(label, ctx.formName, props.action)`. With no action, lang-core fires ContinueConversation.
  - Disabled while `view.isStreaming`.
  - Its `share` prop (`@CopyToClipboard` / `@OpenUrl`) renders as a small secondary icon button that triggers that action.
- **Table:** renders `Col` children as columns. Each Col's data array becomes the column cells.
- **Styling:** CSS classes prefixed `oui3-`, using only theme variables.

**Steps:**
- [ ] Write the tests:
  - `Stack([Text("a"), Text("b")], "row")` lays out as a flex row.
  - `Card("Title", [...])` shows the title.
  - A Button with `@ToAssistant("Hi")` calls `onAction` with a ContinueConversation/ToAssistant event carrying `"Hi"`. While streaming, clicking does nothing.
  - A Table with 2 Cols of 3 values renders 3 body rows.
- [ ] Run. Expect FAIL. Implement. Run. Expect PASS.
- [ ] Commit: `feat(threejs-lang): add UI display components and Button`

### Task 21: UI library, part 2 (forms, bindings, new controls)

**Files:**
- Create: `src/ui/{fields.ts,Form.ts,Input.ts,Select.ts,Slider.ts,Toggle.ts,Tabs.ts}`
- Test: `src/__tests__/ui-forms.test.ts`

**Interfaces:**
- Consumes: `view.getFieldValue`, `setFieldValue` and `applyDefault`. `createFieldValidator`, `parseStructuredRules` and `validate` from lang-core.
- Produces:
  - **Form, Input, Select, SelectItem**, with props copied from `library.json`. Form's child context sets `formName`.
  - `bindField(ctx, props, el): { read(): unknown; write(v: unknown): void }` in `fields.ts`. This is the one place that handles `$binding` props vs form fields, defaults via `applyDefault`, and validation messages.
  - **Slider** props: `name: string`, `min: number = 0`, `max: number = 1`, `step: number = 0.01`, `value: $binding<number>?`, `label: string?`
  - **Toggle** props: `name: string`, `label: string`, `value: $binding<boolean>?`
  - **Tabs** props: `items: { value: string; label: string; children: array }[]`, `value: $binding<string>?`. Only the active tab's children are mounted; switching tabs mounts the new ones and disposes the old.
    - Export a factory `makeTabs(childUnion: z.ZodType): DefinedComponent`, plus `Tabs = makeTabs(<the Stack children union>)`. A tab's children sit inside each item object, so `extend` slots can't reach them. Task 22 overrides `Tabs` with a wider union instead.
  - **Binding props:** wrap them with `reactive(...)`, imported from `@openuidev/lang-core/runtime`, the way vue-lang's test library does (`value: reactive(z.string().optional())`). Don't call `markReactive` directly. The prompt then prints `$binding<…>`.
- **Prop order check:** `Input` is `name, placeholder, value, rules` in `library.json`. There is **no `type` prop**. `Form` is `name, children`.
- **Validation rules** (§5.7): `required`, `email`, `url`, `numeric`, `minLength`, `maxLength`, `min`, `max`, `pattern`.
  - A submit Button inside a Form is blocked until every field passes.
  - Messages show under each field after blur or after a submit attempt.

**Steps:**
- [ ] Write the tests:
  - `$q = ""` with `Input("q", "Search", $q)`: typing "abc" sets `$q` to "abc", and a Text showing `$q` updates.
  - A Form whose `email` Input has `{ required: true, email: true }`: submitting while empty shows a message and fires no action. After "a@b.co", the action fires with the form values.
  - `Slider("e", 0, 1, 0.01, $explode)` driving `Group(parts, [0,0,0], { explode: $explode })`: setting the slider to 0.5 moves the children (integration with Task 11).
  - Toggle flips its bound boolean.
  - Tabs mounts only the active tab's children.
  - All inputs are disabled while streaming.
- [ ] Run. Expect FAIL. Implement. Run. Expect PASS.
- [ ] Commit: `feat(threejs-lang): add forms, bindings, Slider, Toggle, Tabs`

### Task 22: Assemble libraries and prompt

**Files:**
- Create: `src/libraries/{uiLibrary.ts,sceneLibrary.ts,threeLibrary.ts,promptOptions.ts}`
- Modify: `src/index.ts`, `examples/threejs-showcase/src/main.ts` (switch to `threeLibrary`, delete the temp library)
- Test: `src/__tests__/libraries.test.ts`

**Interfaces:**
- Produces:
  - `uiLibrary`: the 12 spec components plus Slider, Toggle and Tabs, `root: "Stack"`. Its component children unions are exactly those in `library.json` plus the three new ones.
  - `sceneLibrary`: every scene and sketch component, `root: "Figure"`.
  - `threeLibrary`, built with lang-core's real `extend` shape (`library.ts`, `LibraryExtension`):
    ```ts
    uiLibrary.extend({
      components: {
        add: [
          { component: Figure, slots: ["Stack.children", "Card.children", "Form.children"] },
          // …the same for Paper, Photo and Note; parts and sketch items are added with no slots
        ],
        override: [makeTabs(/* the Stack children union, widened with Figure | Paper | Photo | Note */)],
      },
    })
    ```
    - Parts only go into `Figure.children`, `Group.children` and `Repeat.part`; sketch items only into `Paper.children`.
    - `Tabs` needs the `override`, because a slot names a prop (`Parent.prop`) and a tab's children are inside each item object, not a prop of `Tabs`.
  - `promptOptions`: library-level guidance plus 3 short worked examples (a 3D object, a sketch diagram, mixed UI + 3D). Pass them to `.prompt(promptOptions)`. Check `PromptOptions` in lang-core for the exact field names.
  - Guidance must teach: y is up, the object is centred at the origin, 1 unit ≈ the object's natural size, essentials first then one options object, use `Group`/`Repeat` for repeated parts, label the 3–5 parts that matter, and prefer `paint:#hex` for coloured parts.
  - Each component's `description` is one sentence saying when to use it.

**Steps:**
- [ ] Write the tests:
  - `uiLibrary.toJSONSchema().$defs` has, for each of the 12 spec components, the same property keys **in the same order** and the same `required` as `spec/fixtures/1.0/library.json` `$defs`.
  - `threeLibrary.prompt(promptOptions)` contains `Figure(`, `Box(`, `Paper(`, `Node(`, `Stack(`, and no component name that collides with the reserved names in language.md §1.3.
  - Parsing `root = Stack([Figure("t", [Box([1,1,1])])])` with `threeLibrary` gives no errors.
  - Parsing a `Figure` inside a `Form`, a `Card`, and one tab of a `Tabs` gives no errors in each case.
  - `uiLibrary` itself is unchanged by `extend`: its `toJSONSchema()` is the same before and after `threeLibrary` is built.
- [ ] Run. Expect FAIL. Implement. Run. Expect PASS.
- [ ] Commit: `feat(threejs-lang): assemble ui, scene and three libraries`

**End of Day 2 check:** in the browser, the dev sample plus one hand-checked sketch-diagram sample and one UI+3D sample render. Take screenshots.

---

## Day 3: spec coverage, real model, polish

### Task 23: Incremental edits, queries and mutations in the example

**Files:**
- Create: `examples/threejs-showcase/src/edits.ts`
- Modify: `examples/threejs-showcase/src/main.ts`
- Test: `src/__tests__/edits.test.ts` (in the package)

**Interfaces:**
- Consumes: `mergeStatements` from lang-core.
- Produces: an example helper `applyPatch(current: string, patch: string): string` that calls `mergeStatements` once the patch stream has ended.
- **The example UI:**
  - A "Patch" box that streams a patch, then merges it.
  - A tool provider with one query tool (`part_specs` → `{ rows: [{ part, value }] }` after a 600 ms delay) and one mutation tool (`save_note` → echoes).

**Steps:**
- [ ] Write the package tests:
  - Render the iPhone-like program, then apply the patch `chip = Box([0.43,0.44,0.08], [0.46,0.52,0.2], "gold")`. Only the chip mesh's material changes: every other mesh keeps its uuid and no `create` is called.
  - A `Query("part_specs", {}, { rows: [] })` feeding a `Metric` shows the default, then the data after the fake tool resolves.
  - A `Mutation` run by a Button through `Action([@Run(m), @Set($saved, true)])` gives `$saved === true` after success.
  - `@Each`: `root = Figure("t", [pins])` with `pins = @Each([0,1,2,3], "i", Box([0.05,0.2,0.05], [i * 0.1, 0, 0], "gold"))` gives 4 part meshes at x = 0, 0.1, 0.2, 0.3, end to end through lang-core. This guards the Task 5 occurrence keys against the real evaluator.
  - `@Reset`: a Button with `@Reset($explode)` returns `$explode` to its declared default, and the Group's children move back to rest.
- [ ] Run. Expect FAIL. Implement the example helpers (no package changes should be needed; if a test fails because of the package, fix the package in a separate commit). Run. Expect PASS.
- [ ] Commit: `feat(threejs-example): add patch edits, query and mutation demo`

### Task 24: Spec fixtures render through `uiLibrary`

**Files:**
- Test: `src/__tests__/spec-fixtures.test.ts`

**Interfaces:**
- Consumes: `spec/fixtures/1.0/**/input.oui` and `chunks.json` (see `spec/fixtures/1.0/README.md` for the layout).

**Steps:**
- [ ] Write the test. For every program fixture:
  - Render it with `uiLibrary` (streaming cases: chunk by chunk, then the end).
  - Assert no `console.error`, no render-boundary failure, and that the errors reported via `onError` all have `source: "parser"` or `"runtime"`, never a component render failure.
  - Skip cases whose `expected.json` has `root: null`, beyond asserting that nothing renders.
  - Register `@Upper` and `@CopyToClipboard` as the fixture README says.
- [ ] Run. Fix any component that fails, each fix in its own commit (`fix(threejs-lang): …`).
- [ ] Commit the test: `test(threejs-lang): render every spec fixture through uiLibrary`

### Task 25: Live model proxy, recorder, image resolver, real recordings

**Blocked on the spec's one open question:** which model and provider. Ask the user before starting this task.

**Files:**
- Create: `examples/threejs-showcase/server/proxy.ts`, `scripts/record.ts`, `src/resolveImage.ts`, `.env.example`, and `recordings/*.json`.
- Delete: `recordings/dev-sample.json`

**Interfaces:**
- Produces:
  - **The proxy:** `POST /api/generate { prompt, history? }`. It streams `text/plain` chunks back. The system prompt is `threeLibrary.prompt(promptOptions)`. The key comes from an env var named for the chosen provider (e.g. `ANTHROPIC_API_KEY`), and is listed in `.env.example` with no value. vite proxies `/api` to it in dev.
  - **`record.ts <name> "<prompt>"`:** calls the proxy, timestamps every chunk, and writes `recordings/<name>.json` in the Task 13 format.
  - **`resolveImage(phrase)`:** the Wikimedia Commons API (`action=query&generator=search&gsrnamespace=6&prop=imageinfo&iiprop=url&iiurlwidth=800`), taking the first result's thumb URL. It caches in `localStorage` by phrase.
  - **Recordings to capture:**
    - `iphone` ("how is a processor integrated in an iPhone"), with a Photo
    - `jet-engine` ("how does a jet engine work")
    - `netflix-requests` ("how does Netflix load a show, as a diagram")
    - `raspberry-pi-camera` ("how does the camera ribbon connect to a Raspberry Pi 5")
    - one mixed UI + 3D (`explode-slider`: "let me explore the parts of a desk fan with a slider to pull it apart")

**Steps:**
- [ ] Implement the proxy and `resolveImage`. Run the example in live mode with a typed prompt, and check that it streams into the renderer.
- [ ] Record the 5 scenes, delete the dev sample, and check that each replays.
- [ ] Commit (twice):
  - `feat(threejs-example): add live model proxy and image resolver`
  - `feat(threejs-example): add real model recordings`

### Task 26: Prompt tuning on unseen objects

**Steps:**
- [ ] With live mode, try 6 objects not used anywhere so far (e.g. a bicycle gear system, a hard drive, a heart valve, a wind turbine, a coffee machine, a DNS lookup diagram). Screenshot each.
- [ ] For each failure (floating parts, unlabelled scenes, giant sizes, wrong argument order, `null` runs), change **only** `promptOptions` or component descriptions. Never special-case an object (§2 anti-goal). Re-run the failing object to confirm.
- [ ] Commit: `docs(threejs-lang): tune prompt guidance from live runs`

### Task 27: README, visual check, demo

**Files:**
- Modify: `packages/threejs-lang/README.md`
- Create: `examples/threejs-showcase/README.md`

**Steps:**
- [ ] Package README:
  - What it is; install from the fork; a 10-line `createRenderer` usage sample.
  - A component reference table: name, positional args, one example line, generated from the libraries' `toSpec()` at build time or written by hand.
  - The architecture overview (reconciler, layers, shared renderer).
  - Known limits: a popup opening over a Figure draws under its 3D, and the 3D can trail a fast scroll by one frame (Task 3).
  - The spec-coverage checklist (§5.8), each item linked to the example that shows it.
- [ ] Example README: clone, `pnpm install`, `pnpm --filter threejs-showcase dev`, and optional `.env` setup for live mode.
- [ ] Run `pnpm --filter @openuidev/threejs-lang ci`. Expect all lint, format, tests and typecheck to PASS.
- [ ] Visual check: replay each recording at 1× in a browser and screenshot it mid-stream and at the end. There must be no flicker, the labels must not overlap, and the camera must stay framed.
- [ ] Record the demo video from the replays.
- [ ] Commit: `docs(threejs-lang): add README and example guide`
