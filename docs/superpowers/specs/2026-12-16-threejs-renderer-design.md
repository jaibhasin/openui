# `@openuidev/threejs-lang`: a three.js renderer for OpenUI Lang

Status: approved 2026-12-16; revised 2026-12-17 after plan review (reconciler keys, shared-canvas scrolling, ink outline) · 2026-12-16 · deadline 2026-12-19 (Burn the Chat, Renderer track)

**Open:** which model and provider the generated prompt is tuned for, and which one the example's live mode calls. This only blocks day 3's prompt tuning and the example's server proxy. Days 1–2 can start without it.

## 1. Intent and why

OpenUI Lang renders today in React, Vue, Svelte, Angular, SwiftUI, Kotlin and chat channels. None of them can draw 3D. This package adds a renderer for a stack that has none: **three.js**. A model writes a few dozen lines of OpenUI Lang, and the package streams them into a lit, shaded 3D scene, with labels, notes and normal UI controls.

The inspiration is Clicky (heyclicky). Its lessons are short JS programs (~30 lines) written against a tiny drawing API. Three real lessons are in `~/Library/Application Support/Clicky/Lessons/*/program.js`:

- 2D annotations in screen pixels: `paper()` (a grid-paper card with title and heading), `rect`, `text`, `arrow`, `underline`, `ring`, `num` badges, and `photo` polaroids.
- A 3D `figure()` built from `f.box`, `f.cyl`, `f.arrow` and `f.label`, with named materials (`alu`, `glass`, `black`, `paint:#hex`, `glow:#hex`), `bevel`, and `tilt`/`spin`.
- A timeline: `step()`, `say()` (synced to narration audio) and `askNext()` follow-ups.

The key lesson from those files is that the iPhone lesson is **six bevelled boxes and one cylinder**. Its polish comes from the materials, lighting, slow spin and leader-line labels, not from complex geometry. OpenUI Lang already is "a small language a model writes instead of hundreds of lines of code". This package gives it Clicky's visual vocabulary, made general.

**Judging (Renderer track):** spec coverage, streaming quality, the code. Others must be able to install the package and run the example.

**Success:**
1. A model, prompted with the library's generated prompt, can produce a convincing labelled 3D explainer of *an arbitrary object or process*: an iPhone, a jet engine, a Raspberry Pi, a request flow. It does this without hand-tuning per example.
2. Every spec feature a renderer is responsible for visibly works: streaming, references, state, bindings, actions, forms and validation, queries and mutations, incremental edits, error recovery.
3. Streaming looks good. Parts appear and settle in as their lines arrive. Nothing flickers or rebuilds.

## 2. Goals, non-goals, anti-goals

**Goals**
- A framework-free package, `packages/threejs-lang` (`@openuidev/threejs-lang`), on top of `@openuidev/lang-core`'s `createRendererRuntime`, the same layer `vue-lang` is built on.
- Two component libraries, shipped together and combinable:
  - **Scene library**: 3D parts drawn in WebGL, lit and shaded, plus labels and notes drawn as HTML that three.js positions.
  - **UI library**: the spec test library's 12 components (`spec/fixtures/1.0/library.json`), plus `Slider`, `Toggle` and `Tabs`, drawn as HTML that three.js positions.
- One merged default library (`threeLibrary`) whose `.prompt()` teaches a model to use both.
- An example app that anyone can run **from this fork** (decided 2026-12-16): clone it, run `pnpm install && pnpm dev`, and the example uses the workspace package directly (`workspace:` link, or the example joins the root workspace; builder's choice). It replays several recorded streams and optionally calls a live model. Publishing to npm, the package's final name and scope, and an upstream PR are deferred. `@openuidev/threejs-lang` is a working name only, and no changeset or `examples.json` entry is needed yet.

**Non-goals**
- Narration, audio, and Clicky's `step()`/`say()` timeline. Streaming order already reveals a scene piece by piece. Audio belongs to the host.
- **Overlay mode: deferred, not rejected** (decided 2026-12-16). This means a see-through background, with Figures, Paper, rings and underlines placed at exact pixel positions over whatever is behind the window. Clicky uses it to draw on top of the user's real screen, and the user's future desktop agent will need it. For now the renderer draws on its own surface with normal layout.
  - Don't build anything that would block adding it later. Keep positioning in one layout module, and keep the background colour a theme variable.
- Porting all ~96 components of `@openuidev/react-ui` (charts, carousels, date pickers, modals…).
- Server rendering.
- Loading external 3D model files (glTF). Stretch goal only, if time remains.

**Anti-goals** (failure even if it technically works)
- Rebuilding the scene, or re-creating geometry, on every streamed chunk: flicker, lost camera position, dropped frames.
- Shapes or prompts tuned to one demo object. Anything only the iPhone needs does not go in.
- A React (or any framework) dependency. That would make it an add-on, not a renderer.
- Code a beginner can't follow. The repo owner wants clear, beginner-friendly comments throughout (see section 5).

## 3. Constraints

- **Three days.** Order the work so a working, demo-able slice exists by the end of day 1 (section 8).
- **OpenUI Lang arguments are positional**, in the order the library lists props. Optional trailing args may be left out, and `null` skips one in the middle (spec/overview.md 2.1). Scene components must put the essentials first, so typical lines stay short: `chip = Box([0.43, 0.44, 0.08], [0.46, 0.52, 0.2], "paint:#343940")`.
- **Component and prop names must not collide** with reserved names (spec/language.md 1.3).
- **`lang-core` owns parsing, evaluation, state, queries and actions.** This package must not reimplement any of them. It renders `RendererTree.root` (an `ElementNode` tree) and calls `RendererView` (`triggerAction`, `getFieldValue`, `setFieldValue`, `applyDefault`, `isStreaming`).
- **`ElementNode.componentId`** is the stable identity of a component call across chunks. `ElementNode.partial` marks a call still streaming in.
- **Monorepo conventions:** pnpm workspace, `catalog:` versions, vitest, eslint and prettier, `tsdown` or vite for the build (match whichever the nearest framework-free package uses). No changeset until publishing is decided (section 2).
- **`three` is a peer dependency**, and so is `zod` (as in vue-lang).
- **WebGL is not available in jsdom.** Logic must be testable without a GPU (section 7).

## 4. Approaches considered

| | Approach | Trade-off | Verdict |
|---|---|---|---|
| A | **Scene in WebGL; labels, notes and UI as HTML placed by three.js** (`CSS2DRenderer` / `CSS3DRenderer`, both in `three/addons`) | Inputs, selects, typing, accessibility and crisp text come free. HTML can't be lit, and always draws over the 3D shapes. That's the same as Clicky's labels, so it's acceptable. | **Chosen** by the user |
| B | Everything in WebGL (text meshes, mesh buttons, hidden inputs) | Uniformly lit, and can sit behind parts. Roughly twice the UI work, and dropdowns, scrolling and text wrapping all hand-built. It would eat the time the scene library and streaming polish need. | Dropped |
| C | `react-lang` + React Three Fiber | Fastest to build, but judged as a React add-on, not a new renderer. | Dropped |
| D | Three.js for scenes, the existing Vue renderer for UI on top | The UI wouldn't be drawn by this renderer at all. | Dropped |

The split the user approved:

| Layer | Example | Drawn with | Lit and shaded? |
|---|---|---|---|
| 3D parts | iPhone body, chip, lens, engine, fan | WebGL | Yes |
| Labels, paper cards, notes, buttons, inputs | "A-series chip", "From sign-in to streaming" | HTML placed by three.js | No (same as Clicky) |

## 5. The design (decided)

### 5.1 Public API (framework-free)

```ts
import { createRenderer, threeLibrary } from "@openuidev/threejs-lang";

const r = createRenderer(containerEl, {
  library: threeLibrary,        // or a custom library built with defineComponent/createLibrary
  toolProvider, initialState,   // passed straight to createRendererRuntime
  onAction, onStateUpdate, onError, onParseResult,
});
r.update(responseText, isStreaming);   // call on every chunk, and once with isStreaming=false
r.dispose();                            // release GPU resources, listeners, DOM
```

Re-export `defineComponent`, `createLibrary`, and the two libraries separately (`sceneLibrary`, `uiLibrary`), so hosts can extend them or use just one. The builder decides whether to also ship a `<openui-three>` custom element as a convenience.

### 5.2 Component contract

A component is an imperative object with a lifecycle, not a framework component:

```ts
defineComponent({
  name, props /* zod */, description,
  component: {
    kind: "object3d" | "html",                 // which layer it lives in
    create(ctx) -> instance,                   // build Object3D / HTMLElement once
    update(instance, props, ctx),              // apply new props in place; must be cheap
    dispose(instance),
  },
});
```

`ctx` gives access to the `RendererView` (actions, field values, `isStreaming`), the parent figure (camera and scene), shared geometry and material caches, and a `mountChildren(value)` helper. That helper is the equivalent of `renderNode` in the other bindings.

### 5.3 Reconciler (the core of streaming quality)

- On each `update()`, call `runtime.render(text, isStreaming)`, walk `tree.root`, and diff against the mounted instances, **keyed by `componentId`, scoped to each parent**.
  - `componentId` is not unique on its own. `@Each` evaluates one template per item, and every copy keeps the template's `componentId`. A statement referenced twice gives two copies too. So a repeated id within one parent gets an occurrence suffix (`pins.1#0`, `pins.1#1`, …), and nested child arrays (what `@Each` returns) are flattened in order first (added 2026-12-17, after review).
  - Same key, same type: call `update()` in place. When lang-core's `rendersSame` says nothing changed, skip.
  - New key: `create()`, then play the enter animation (section 5.6).
  - Gone key: `dispose()`, with a short exit fade.
- Follow the runtime lifecycle exactly as `vue-lang/src/useRendererRuntime.ts` does: `mount()` once, `commit()` after each render, re-render on `subscribe()`, and `unmount()` on dispose.
- A component that throws becomes an error boundary. Keep its last good instance and report through `runtime.setRenderError` (see vue-lang `RenderNode.ts`).
- Render loop: `requestAnimationFrame` only while something animates (spin, enter animations, flow, camera easing) or after a change. Otherwise idle, so an open page costs nothing.

### 5.4 Layout model

- **The root is a UI `Stack`** (the spec library's root), laid out with normal CSS flexbox in an HTML layer that fills the container.
- **`Figure(title, children, …)`** is the bridge. It is an HTML block in the layout that hosts a 3D viewport. Its children are 3D parts, plus HTML components anchored into 3D (`Label`, `Note`, and any UI component).
  - For example, a `Card` placed inside a Figure, with an `at` position, floats beside the part.
- **One `WebGLRenderer` per page, shared by every Figure of every `createRenderer` instance** (decided). Each Figure is drawn into its own scissored viewport. A chat transcript with one renderer per reply then still uses a single WebGL context, well under the browser's ~16-context cap.
  - It is reference-counted: the first instance creates it, and the last `dispose()` releases it.
  - A host may pass its own renderer in instead.
  - Figures scrolled out of view are skipped each frame (IntersectionObserver).
  - The shared canvas is fixed to the viewport, so it must redraw whenever a Figure moves on screen: on any scroll (including nested scroll containers), window resize, and Figure resize. Otherwise the idle loop leaves the 3D behind while the page scrolls. The canvas sits above the page with `pointer-events: none`, each Figure's label layer sits above the canvas, and a Figure's viewport is clipped to its nearest scrolling ancestor so 3D never paints past a panel's edge (added 2026-12-17, after review).
  - Each Figure has its own scene, camera, lights and environment.
- **HTML inside a Figure** uses `CSS2DObject` (screen-facing, like Clicky's labels). Panels that tilt with the camera (`CSS3DObject`, a `facing: "scene"` option) are a stretch goal (section 6).
- **Auto-framing.** Each Figure fits its camera to the bounding box of its parts, easing smoothly as parts stream in. Clicky's figures always look framed. Orbit, zoom and pan work by drag once streaming ends (`OrbitControls`).

### 5.5 Scene library

The set must be general enough for *any* object. Exact positional order is the builder's (section 6), with essentials first.

- **Primitives:**
  - `Box` (size, with `bevel` via `RoundedBoxGeometry`), `Cyl` (radius, height, `axis` x/y/z, optional top radius for cones), `Sphere`, `Torus`, `Plane`
  - `Tube` (a path of points: pipes, wires, ducts)
  - `Lathe` (a 2D profile spun around an axis: nozzles, bottles, lenses)
  - `Extrude` (a 2D outline and a depth: brackets, blades, custom plates)
- **Composition:** `Group(children, at, options, onClick)` (rotation, scale, spin and explode live in `options`, per the argument-shape rule below), so a model can build a "fan" out of blades and move, spin or explode it as one. `Repeat`, which places N copies around a circle or along a line (fan blades, compressor stages, pins, ports), so a model doesn't write 12 near-identical lines.
- **Argument shape (decided; OpenUI Lang has no named arguments).** Every part takes its essentials positionally: shape dimensions, then `at`, then `mat`. Then comes one optional **options object** for everything else (`rotate`, `scale`, `bevel`, `name`, `hidden`, `opacity`, `spin`, `explode`, …), then `onClick` last.
  - `onClick` stays positional because the spec only runs actions from a prop whose schema is an `ActionExpression` (language.md 6.3). An action written inside an object would just be data.
  - Values in the options object may read state, for example `Group([blades], [0,0,0], { spin: $speed, explode: $explode })`.
  - So a typical line stays short and never needs runs of `null`.
- **Materials,** as named presets on `MeshPhysicalMaterial` with a shared `RoomEnvironment` environment map, which gives the metal look:
  - `alu`, `steel`, `chrome`, `black`, `plastic`, `rubber`, `glass`, `gold`, `copper`, `ceramic`
  - `paint:#hex`, `glow:#hex` (emissive), `wire:#hex` (wireframe, for cutaways)
- **Ink outline (decided by the user, 2026-12-17).** Every opaque part gets a thin dark outline in the theme's ink colour, so the 3D reads as a technical illustration and matches the hand-drawn `Paper` sketches. It's the inverted-hull technique: a back-face copy of the mesh pushed out along smoothed normals. Glass, `glow:`, `wire:` and translucent parts get none. A Figure can turn it off with `{ outline: false }`, and a part with `{ outline: false }` in its options. (This is our own choice: Clicky's shipped code has no outline.)
- **Callouts:**
  - `Label(target, text)`: a leader line from a part's anchor out to a text tag, placed on the free side of the figure, like Clicky's iPhone labels.
  - `Arrow3D(points, mat)`: a thick, optionally glowing path with an arrowhead (data flow, airflow, thrust).
- **2D notes in a Figure:** `Note(text, at, color)` (sticky note), `Badge(n, at)` (numbered step), `Paper(title, heading, children)` (Clicky's grid-paper card; also usable in the layout outside figures, and the home of 2D sketch diagrams, below).
- **2D sketch diagrams** (added 2026-12-16). Two of the three Clicky lessons are not 3D at all. They are hand-drawn boxes joined by arrows on grid paper, with numbered badges (Netflix request map, Swift "3 input helpers"). These draw in **SVG** inside a `Paper`, in the same hand-drawn style:
  - `Node(text, at, size, tone)`: a labelled sketch box with a light fill (`tone`: sky, mint, peach, lilac, lemon, ink).
  - `Arrow(from, to, tone)`: a 2D line with an arrowhead. `from` and `to` are either points or Node references, and an arrow attached to Nodes follows them and meets their edges.
  - `Sketch(text, at, size)`: free hand-drawn text.
  - `Badge(n, at)`: a numbered step circle (shared with Figures).
  - Coordinates are in the Paper's own units (0,0 top-left), so a model lays out a diagram without knowing pixel sizes. The Paper scales to fit.
  - An optional slight wobble on the lines (a seeded jitter, the same every render) gives the hand-drawn feel without flicker.
  - Streaming: a Node fades in, and an Arrow draws itself along its length.
- **Photos** (added 2026-12-16): `Photo(source, caption, tilt)`, a tilted polaroid card with a caption.
  - `source` is either an image URL or a **search phrase**. This is how Clicky works: its model wrote `"iPhone logic board teardown"`, and the Clicky app searched for it and saved `photos/iphone-logic-board-teardown.jpg`.
  - The renderer never searches the web itself. A host passes `resolveImage(phrase) => Promise<url>` to `createRenderer`.
  - Without a resolver, or while one is loading, the Photo shows a sketched placeholder with the caption.
  - The example app implements `resolveImage` with a free image search that needs no key, such as the Wikimedia Commons API. The builder picks the service and caches the results.
  - The model itself needs no web-search tool; it only has to name what the photo should show.
- **Motion:**
  - `spin` on Figure and Group: continuous rotation (an idle turntable, a running fan)
  - `explode` (0–1) on Group: parts move outward from the centre, and the value can come from state
  - `Flow(path, color, speed)`: particles moving along a path (air, fuel, data)
  - `pulse`, a highlight on a part
  - All motion respects `prefers-reduced-motion`.

### 5.6 Streaming behaviour

- A part enters with a short scale-and-fade (~250 ms). A Label's leader line draws out.
- A `partial` node renders with what it has. A `Box` with only its size gets the default position and material, then updates in place as the rest of the line streams in.
- An unresolved reference renders nothing yet (spec "not yet, not error").
- While `view.isStreaming`, interactions are disabled (clicks, orbit, inputs), as the spec requires.
- Camera auto-framing eases toward the growing scene instead of jumping.

### 5.7 UI library (HTML)

- **Components:**
  - the spec test library's 12: `Stack`, `Card`, `Text`, `Tag`, `Metric`, `Button`, `Form`, `Input`, `Select`, `SelectItem`, `Table`, `Col`
  - plus `Slider`, `Toggle` and `Tabs`
- Prop names and order must match `spec/fixtures/1.0/library.json` exactly, so any program written for that library renders unchanged.
- **Forms and validation** follow spec sections 5.3 and 5.4: the rules `required`, `email`, `url`, `numeric`, `minLength`, `maxLength`, `min`, `max` and `pattern`. Submit is blocked until the rules pass.
- **Two-way `$binding`** goes through `view.getFieldValue` / `setFieldValue`.
- **Visual style:** one look across both libraries, taken from Clicky — warm grid paper, a hand-drawn font, soft pastel tones. It is applied with CSS variables, so a host can re-theme.

### 5.8 Spec coverage the example must show working

Streaming; forward references; `$state` with `@Set`/`@Reset`; `$binding` on Input, Slider and Toggle driving 3D props (for example, a Slider bound to `$explode` drives `Group(parts, at, { explode: $explode })`); `@ToAssistant`, `@OpenUrl`, `@Run`, `Action([...])`; a 3D part with `onClick`; forms with validation; `Query` (loading, then data feeding a Label or Metric) and `Mutation`; `@Each` generating repeated parts; incremental edit with `mergeStatements` (for example, "make the chip gold" patches one statement, and only that part updates); error recovery (an unknown component is reported, and the rest renders).

### 5.9 Code comments

The repo owner asked for precise comments on everything: a header comment per file explaining its role in the architecture, and beginner-friendly block comments explaining the concept behind each piece (what a scene graph is, why the reconciler keys by `componentId`, what a scissored viewport is). This is a requirement, not a nice-to-have.

## 6. Left to the builder

- Exact positional prop order and defaults per component, following "essentials first". Write the library description and examples so the generated prompt teaches good habits: units (1 unit ≈ the object's natural size), centred at the origin, y up.
- Build tool (`tsdown` vs vite) and file layout inside the package.
- Whether to ship the `<openui-three>` custom element.
- Exact animation timings and easing, and lighting rig details.
- The recorded demo streams must be real output from the live model, captured and saved, never hand-written (decided). Otherwise the "works with any example" claim isn't honest. The live mode calls the model through a small server-side proxy, so the API key never reaches the browser bundle (decided).
- How the example app is structured (vite + vanilla TS is expected), which recorded scenes it includes (at least one 3D object explainer with a Photo, one 2D sketch diagram on Paper in the Netflix-lesson style, and one mixed UI + 3D interactive), and how the optional live-model mode reads its API key (from an env var, never committed).
- Stretch items if time remains: glTF loading, hover tooltips, `CSS3DObject` panels.

## 7. Testing

- **Unit (vitest + jsdom, no GPU):** inject the WebGL renderer behind an interface so tests use a no-op renderer.
  - Assert on the three.js scene graph and the HTML layer directly: the reconciler keeps instance identity across chunks, the update and dispose counts are right, a partial node updates in place, unresolved references render nothing, and an error boundary keeps the last good instance.
- **Streaming parity:** feed a program in chunks and as a whole, and check the mounted scene graph is the same.
- **UI library vs spec:** render programs from `spec/fixtures/1.0/*/input.oui` with `uiLibrary`. They must render without component errors, with bindings and actions wired.
- **Visual check:** run the example in a real browser and screenshot each recorded scene mid-stream and at the end.

## 8. Order of work (3 days)

1. **Day 1:**
   - Package skeleton and reconciler.
   - `Figure`, the shared renderer, auto-framing.
   - `Box`, `Cyl`, `Group`, the materials, `Label`.
   - A first streamed scene in the example.
2. **Day 2:** the rest of the scene library (`Tube`, `Lathe`, `Extrude`, `Repeat`, `Arrow3D`, `Flow`, `Note`, `Paper`, motion), the 2D sketch diagrams (`Node`, `Arrow`, `Sketch`, `Badge`), `Photo` with `resolveImage`, and the UI library with forms, bindings and actions.
3. **Day 3:**
   - Queries, mutations and incremental edits in the example.
   - Prompt quality: run a live model on new objects and fix whatever it gets wrong.
   - Tests, README, demo recording.
