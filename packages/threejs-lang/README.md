# openui-threejs — One prompt, live 3D.

> Streams OpenUI Lang into lit three.js scenes while the model is still typing.

[![npm](https://img.shields.io/npm/v/openui-threejs?label=npm&color=cb3837)](https://www.npmjs.com/package/openui-threejs)
[![three.js](https://img.shields.io/badge/three.js-%E2%89%A50.170-000000?logo=threedotjs)](https://threejs.org)
[![OpenUI Lang](https://img.shields.io/badge/built%20on-OpenUI%20Lang-1f6feb)](https://www.openui.com/docs/openui-lang/syntax)
[![Burn the Chat](https://img.shields.io/badge/Burn%20the%20Chat-Renderer%20track-ff5a1f)](https://www.burnthechat.com)
[![license](https://img.shields.io/badge/license-MIT-7c3aed)](https://github.com/jaibhasin/openui/blob/feat/threejs-lang/LICENSE)
[![site](https://img.shields.io/badge/site-openui--threejs--site.vercel.app-14b8a6)](https://openui-threejs-site.vercel.app/)
[![demo video](https://img.shields.io/badge/demo-YouTube-ff0000?logo=youtube)](https://youtu.be/7Uheo9pr99M)

[![Watch the demo: one prompt becomes a live 3D scene](https://img.youtube.com/vi/7Uheo9pr99M/maxresdefault.jpg)](https://youtu.be/7Uheo9pr99M)

**[Watch the demo on YouTube](https://youtu.be/7Uheo9pr99M)** · [Live demo site](https://openui-threejs-site.vercel.app/)

A framework-free renderer that streams [OpenUI Lang](https://openui.com) into lit three.js scenes,
2D sketch diagrams, photos and HTML UI controls. A model writes a short program; this package draws
it while the program is still arriving, updating parts in place rather than redrawing the page.

```
model reply (streaming)        ──▶  createRenderer(...).update(text, isStreaming)
root = Stack([title, fig])          ┌───────────────────────────────┐
fig = Figure("Fan", [hub, …])       │  Text heading                 │  HTML layer (CSS flexbox)
hub = Cyl(0.1, 0.3, …, "alu")       │  ┌─ Figure ────────────────┐  │
blades = Repeat(blade, 5, …)        │  │   lit 3D parts + Labels │  │  WebGL (one shared canvas)
…                                   │  └─────────────────────────┘  │
                                    │  [Slider]  [Toggle]  [Button] │  HTML controls
                                    └───────────────────────────────┘
```

## Install

```sh
npm install openui-threejs three zod
```

It's on npm as [`openui-threejs`](https://www.npmjs.com/package/openui-threejs). `three` (0.170 or
newer) and `zod` are peer dependencies. OpenUI's parser and runtime,
[`@openuidev/lang-core`](https://www.npmjs.com/package/@openuidev/lang-core), are built in.

Inside this monorepo, the same package is `@openuidev/threejs-lang`: depend on it with
`"@openuidev/threejs-lang": "workspace:*"` and build it with
`pnpm --filter @openuidev/threejs-lang build`.

## Usage

```ts
import { createRenderer, promptOptions, scenePromptLibrary, threeLibrary } from "openui-threejs";

// Scene prompt: Figure, shapes, and a short control set. Render with the full library.
const systemPrompt = scenePromptLibrary.prompt(promptOptions);
// Spec coverage (forms, tables, sketch diagrams): threeLibrary.prompt(fullPromptOptions)

const r = createRenderer(document.getElementById("reply")!, {
  library: threeLibrary,
  onAction: (e) => console.log(e.type, e.params), // @ToAssistant, @OpenUrl, …
});
for await (const text of streamFromYourModel(systemPrompt)) r.update(text, true); // full text so far
r.update(finalText, false); // once more when the reply ends
// later: r.dispose();
```

Other options of `createRenderer(container, options)`:

| Option                                                  | What it does                                                                                                                                       |
| ------------------------------------------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------- |
| `library`                                               | `threeLibrary` (everything), `uiLibrary` (HTML only), `sceneLibrary` (a Figure root), or your own from `createLibrary` / `.extend()`.              |
| `toolProvider`                                          | The tools `Query` / `Mutation` call (an object of async functions, or an MCP client).                                                              |
| `initialState`                                          | Starting values for `$variables`.                                                                                                                  |
| `onAction`, `onStateUpdate`, `onError`, `onParseResult` | Passed to lang-core's runtime. `onAction` also gets `event.origin`; `onError` also gets unknown components, bad props and names that nothing sets. |
| `resolveImage`                                          | `(phrase) => Promise<url>` for `Photo("desk fan")`. Without it a Photo shows a placeholder.                                                        |
| `gpu`                                                   | The WebGL backend; tests pass `createNoopBackend()`.                                                                                               |
| `fontUrl`                                               | The hand-drawn font's stylesheet; `null` loads none.                                                                                               |

**Theming:** everything sits under `.openui-three-root`; override the CSS variables there
(`--oui3-bg`, `--oui3-ink`, `--oui3-paper`, `--oui3-sky`, `--oui3-mint`, `--oui3-peach`,
`--oui3-lilac`, `--oui3-lemon`, `--oui3-font-hand`, `--oui3-font-ui`, `--oui3-radius`, …).

## Components

`threeLibrary` has 39 components. Arguments are positional; `?` marks an optional one. `Vec3` is
`[x, y, z]` in metres with y up; `Vec2` is `[x, y]`. Every 3D part shares the same `options`:
`{rotate (degrees), scale, bevel, name, hidden, opacity, pulse, outline}`.

**Layout and display (HTML)**

| Component | Arguments                                 | Example                                                      |
| --------- | ----------------------------------------- | ------------------------------------------------------------ |
| Stack     | `children[], direction?`                  | `root = Stack([title, fig, controls])`                       |
| Card      | `title, children?[]`                      | `Card("Specs", [weight, table])`                             |
| Tabs      | `items[{value, label, children}], value?` | `Tabs([{value: "a", label: "Specs", children: [m1]}], $tab)` |
| Text      | `text, variant?`                          | `Text("How a heat pump works", "heading")`                   |
| Tag       | `text, color?`                            | `Tag("in stock", "green")`                                   |
| Metric    | `label, value`                            | `Metric("Weight (g)", 171)`                                  |
| Table     | `columns[]`                               | `Table([Col("Part", names), Col("Grams", grams)])`           |
| Col       | `label, data?[]`                          | `Col("Part", ["Lens", "Sensor"])`                            |

**Forms and controls (HTML)**

| Component  | Arguments                                 | Example                                                                    |
| ---------- | ----------------------------------------- | -------------------------------------------------------------------------- |
| Form       | `name, children[]`                        | `Form("note", [field, save])`                                              |
| Input      | `name, placeholder?, value?, rules?`      | `Input("email", "you@example.com", $email, {required: true, email: true})` |
| Select     | `name, items[], value?`                   | `Select("size", [s, m], $size)`                                            |
| SelectItem | `value, label`                            | `SelectItem("m", "Medium")`                                                |
| Slider     | `name, min?, max?, step?, value?, label?` | `Slider("explode", 0, 1, 0.01, $explode, "Explode")`                       |
| Toggle     | `name, label, value?, onSwitch?`          | `Toggle("showCase", "Show case", $showCase)`                               |
| Button     | `label, action?, variant?, share?`        | `Button("Reset", @Reset($explode), "secondary")`                           |
| Timer      | `seconds, action, running?`               | `Timer(1, @Set($left, $left - 1), $left > 0)`                              |

Enter in a Form presses its first primary Button. A Button whose action is `Action([])` has nothing to
do, so it is disabled. A Toggle bound to a `$variable` writes it by itself; one that stands for an item of
a list says in `onSwitch` how to change the list. `Timer` draws nothing: it runs its action every so many
seconds while `running` holds (0 seconds means once), and stands still while the page is hidden or the
reply is still streaming.

**3D figure, shapes and assemblies**

| Component | Arguments                                                                             | Example                                                                       |
| --------- | ------------------------------------------------------------------------------------- | ----------------------------------------------------------------------------- |
| Figure    | `title?, children[], options?{tilt, turn, spin, height, background, outline, shadow}` | `Figure("Desk fan", [fan, lHub], {height: 320, tilt: 25})`                    |
| Box       | `size?, at?, mat?, options?, onClick?`                                                | `Box([1.6, 0.06, 1], [0, 0, 0], "paint:#2F6B3A")`                             |
| Cyl       | `r?, h?, at?, mat?, options?{axis, rTop, segments, …}, onClick?`                      | `Cyl(0.02, 0.12, [0, 0.09, 0.4], "gold")`                                     |
| Sphere    | `r?, at?, mat?, options?, onClick?`                                                   | `Sphere(0.07, [0, 0, 0], "chrome")`                                           |
| Torus     | `r?, tube?, at?, mat?, options?, onClick?` (flat in x–z)                              | `Torus(0.4, 0.02, [0, 0, 0], "steel", {rotate: [90, 0, 0]})`                  |
| Plane     | `size?(Vec2), at?, mat?, options?, onClick?`                                          | `Plane([2, 2], [0, 0, 0], "ceramic")`                                         |
| Tube      | `points[], radius?, at?, mat?, options?, onClick?`                                    | `Tube([[0, 0, 0], [0, 0.6, 0], [0.3, 0.9, 0]], 0.02, [0, 0, 0], "chrome")`    |
| Lathe     | `profile[](Vec2 r,y), at?, mat?, options?{axis, segments, …}, onClick?`               | `Lathe([[0, 0], [0.3, 0], [0.08, 0.09]], [0, 0, 0], "black")`                 |
| Extrude   | `outline[](Vec2), depth?, at?, mat?, options?, onClick?`                              | `Extrude([[0, 0], [0.2, -0.05], [0.2, 0.05]], 0.01, [0, 0, 0], "plastic")`    |
| Group     | `children[], at?, options?{spin, spinAxis, explode, …}, onClick?`                     | `Group([pcb, chip], [0, 0, 0], {explode: $explode})`                          |
| Repeat    | `part, count, layout?{ring \| line}, at?, options?`                                   | `Repeat(blade, 5, {ring: {radius: 0.17, axis: "z"}}, [0, 0, 0], {spin: 1.5})` |

Materials (`mat`) are presets — `alu`, `steel`, `chrome`, `black`, `plastic`, `rubber`, `glass`,
`gold`, `copper`, `ceramic` — `paint:#hex`, `glow:#hex` for lit-up parts, `wire:#hex` for a
wireframe, or `ghost` / `ghost:#hex` for a see-through casing in a cutaway (it keeps a visible rim
and edges).

**Cutaways and exploded views** compose from these: make the casing `ghost`, place the internals
inside it, and put the layers in a `Group` with `options.explode` bound to a Slider.

**Callouts and motion (inside a Figure)**

| Component | Arguments                                      | Example                                                                                       |
| --------- | ---------------------------------------------- | --------------------------------------------------------------------------------------------- |
| Label     | `target, text, options?{side, tone}`           | `Label(coil, "heating coil", {tone: "peach", side: "above"})`                                 |
| Arrow3D   | `points[], mat?, options?{r, opacity, curve}`  | `Arrow3D([[0, 0, 0], [0.5, 0.3, 0], [1, 0, 0]], "glow:#5E8DB5", {opacity: 0.5, curve: true})` |
| Flow      | `path[], color?, options?{speed, count, size}` | `Flow([[0, 0, 0.1], [0, 0, 0.9]], "#7FB7E6")`                                                 |
| Note      | `text, at(Vec3 or Vec2), color?`               | `Note("air flows out the front", [0.7, 1.1, 0.3], "sky")`                                     |
| Badge     | `n, at(Vec3 or Vec2)`                          | `Badge(1, [0.2, 0.3, 0])`                                                                     |

**Sketch diagrams and photos**

| Component | Arguments                                               | Example                                                            |
| --------- | ------------------------------------------------------- | ------------------------------------------------------------------ |
| Paper     | `title?, heading?, children[], options?{width, height}` | `Paper("plant kitchen", "How a leaf makes food", [sun, leaf, a1])` |
| Node      | `text, at, size?, tone?`                                | `Node("CDN", [300, 120], [120, 60], "mint")`                       |
| Arrow     | `from (Vec2 or Node), to, tone?`                        | `Arrow(app, cdn, "ink")`                                           |
| Sketch    | `text, at, size?`                                       | `Sketch("cached here", [320, 200])`                                |
| Photo     | `source, caption?, tilt?`                               | `Photo("espresso machine portafilter", "The real part", -2)`       |

The full signatures and descriptions are what `threeLibrary.prompt(fullPromptOptions)` puts in
the model's system prompt. Live demos send `scenePromptLibrary.prompt(promptOptions)` instead,
so the model is not taught tables, forms, or sketch diagrams. `threeLibrary.toSpec()` returns
the full library as data.

## Widgets with rules of their own

A program can hold a whole small app: a list that is typed into, a game with an opponent, a simulation.
Its state sits in `$variables`, its rules are plain expressions over them, and a tap runs `@Set`. For that,
both libraries add a few general functions to the ones OpenUI Lang has built in:

| For    | Functions                                                                                 |
| ------ | ----------------------------------------------------------------------------------------- |
| Lists  | `@Range @Concat @Replace(list, index, value) @Slice @Includes @Shuffle @Merge`            |
| Text   | `@Split @Join @Lower`                                                                     |
| Chance | `@Random(min, max)`                                                                       |
| Time   | `@Now()`, with `.date .hour .minute .seconds …`, for clocks that stay right after a pause |
| Sums   | `@Pow @Sqrt @Sin @Cos` (degrees)                                                          |

```
root = Stack([fig, bar])
$side = "Heads"
$turns = 0
fig = Figure("Coin", [coin])
coin = Cyl(1, 0.16, [0, 0, 0], $side == "Heads" ? "gold" : "steel", {rotate: [0, $turns * 40, 0]})
bar = Stack([Button("Toss", Action([@Set($side, @Random(0, 1) == 1 ? "Heads" : "Tails"), @Set($turns, $turns + 1)])), Text($side)], "row")
```

The page around it can keep such a widget and act on it:

```ts
const r = createRenderer(el, {
  library: threeLibrary,
  initialState: saved, // the values it had last time
  onStateUpdate: (state) => save(state),
});
r.update(program, false);
await r.run('@Set($side, "Tails")'); // what a Button with this action would do
r.read("$side"); // "Tails": the value of any expression, with the program's own names
```

A program also runs without a page, so a server or a test can check one before anybody sees it. This
entry loads no three.js:

```ts
import { createProgram } from "openui-threejs/headless";

const p = createProgram({ library, program, initialState });
await p.use("Toss"); // as on the page, see below
await p.tick(); // every running Timer goes off once
p.read("$turns"); // 1
p.problems; // what is wrong with the program: unknown names, bad arguments, failing sums
```

A `$variable` that the program reads, but that nothing in it ever sets, is a warning in `problems` and in
`onError`: `$over is read, but nothing gives it a value. Did you mean over, without the $?` It has the code
`unset-state`, and the program goes on. If setting it is your app's part, give it in `initialState`, also
when it is `null`. `run` and `read` refuse a `$name` that is neither in the program nor in `initialState`.

A `$variable`'s starting value is worked out by the parser, which knows only the built-in functions. A
random start therefore goes in a Timer: `Timer(0, @Set($deck, @Shuffle(cards)), $deck == null)`.

## Using a program from outside

An app can see and use a running program the way a person does: for a voice command, a test, or an
assistant that plays its turn. It goes through the program's own rules. It is the same on the page
(`createRenderer`) and without one (`createProgram`). The renderer never calls a model itself.

```ts
r.controls;
// [{ id: "#rows.0:2", kind: "button", name: "Delete", near: "rent" },
//  { id: "#seats", kind: "slider", name: "Seats", value: 1, min: 1, max: 10, step: 1 }, …]

await r.use("square 5"); // press what has this name
await r.use("#rows.0:2"); // or this id, when several have the name
await r.use("Seats", 4); // give a field its value
const { changed, actions } = await r.use([
  { control: "Email", value: "asha@example.com" },
  { control: "Send" },
]);
```

- **`controls`** has everything that can be used now, in reading order: `button`, `toggle`, `input`,
  `select`, `slider`, `tab`, and `part` for a 3D part with an `onClick`. What is disabled, hidden or in a
  closed tab is left out. A component of your own library is in it when it has an `onClick` or an `action`.
- **An id stays with its item.** When a row is deleted or moved while you think, its id goes with it. An id
  whose item is gone is refused, and never means the row that took its place. Don't save ids: a program that
  starts again may give others.
- **`use` takes the path of a real press**, checks of the Form included. It rejects with a `ControlError`
  whose message can go to a model as it is, and whose `code` says what kind it is: `ambiguous`, `disabled`,
  `hidden`, `value`, `form`, … After that, nothing has changed.
- **A list of steps counts as a whole or not at all.** Each step sees what the one before it did, so it can
  open a tab and then press inside it. `onAction` hears of them once all have passed. A step that calls a
  tool can't be taken back, so it has to be the last.
- **One after the other.** `use` and `run` wait for each other, so two presses at once can't both start
  from the old state.
- **`event.origin`** in `onAction` is `"person"`, `"host"` (from `use`, `run` or `tap`) or `"timer"`.
- **`timers`** has the Timers that are running, `waiting` when one is about to do something by itself, and
  the `message` it would send with `@ToAssistant`.

```ts
const unlock = r.lock(); // on a page: people can't use it, the app can
try {
  await r.use(await askTheModel(r.controls));
} finally {
  unlock();
}
```

While it is locked, Timers go on. A slider that is being dragged stops at its last value, and half-typed
text stays: the cursor comes back to its place afterwards. Two locks need two unlocks. Another program in
`update()`, or `dispose()`, ends every lock.

`run('@Set(…)')` is for what the program has no control for. It skips the program's rules.

## Keyboard and screen readers

A 3D part that can be pressed is reached with Tab like any control. In a Figure the arrow keys go to the
next part in that direction, Home and End to the first and the last, and Enter or Space presses it. A
screen reader reads the part's `name` and the Labels that point at it, and says when it can't be pressed.

## How it works

```
update(text) ─▶ lang-core runtime ─▶ element tree ─▶ reconciler ─▶ three layers
                (parse, $state,       (componentId,   keyed diff:     ├─ html:     DOM in a CSS flex layout
                 Query, actions)       props, partial) create /        ├─ object3d: meshes in each Figure's scene
                                                       update in place ├─ svg:      Paper diagrams
                                                       / dispose       └─ CSS2D labels anchored to 3D parts
```

- **Reconciler** (`src/reconciler`). Each `update()` renders the program and walks the tree. Nodes
  are matched to mounted instances by `componentId` within their parent, so a line that keeps
  streaming updates the same mesh rather than making a new one. Repeated ids (from `@Each`) get an
  occurrence suffix. Unchanged nodes are skipped (`rendersSame`). New nodes play a short
  scale-and-fade, and removed ones are disposed. A component that throws keeps its last good
  instance and reports the error (an error boundary).
- **Layers**. A component says where it lives: `html` (normal DOM), `object3d` (a three.js
  object in the nearest Figure's scene), or `svg` (a Paper). HTML placed inside a Figure, such as
  a Label, Note or Card, is anchored to 3D with `CSS2DObject`.
- **One shared WebGL renderer**. Every Figure on the page, from every `createRenderer`, draws into
  one fixed, transparent canvas through its own scissored viewport. A chat with many replies
  therefore uses a single WebGL context, and a page without a Figure never starts one. Figures out of
  view are skipped. The canvas redraws on
  scroll and resize, and is clipped to the Figure's scrolling ancestor.
- **On-demand frames**. A frame is drawn only after a change or while something animates (spin,
  flow, enter animations, camera easing), so an idle page costs nothing. Motion respects
  `prefers-reduced-motion`.
- **Auto-framing**. The camera eases to fit every corner of the growing scene's box from a
  three-quarter view, keeping a strip beside it for callout tags; a spinning scene is fitted by
  the cylinder it sweeps, so it never drifts out of view. A soft contact shadow sits under the
  object. The user can orbit once the reply has finished streaming.

## Known limits

- A popup that opens over a Figure (a Select's list, for example) draws under its 3D, because the
  shared canvas sits above the page.
- The 3D can trail a fast scroll by one frame.
- `Photo` needs a host `resolveImage`; the example's one uses Wikimedia Commons.
- A pointer still presses a part with `hidden: true`. The keyboard and `use` don't.
- `Action([@Set($n, 1), @ToAssistant("n is " + $n)])` sends the `$n` from before the press: the message is
  written when the button is drawn. Values in a later `@Set` and choices between actions are new.
- The language has no recursion and no running total over a list, so a widget can't search moves ahead: a
  chess engine doesn't fit in it.

## Spec coverage

What spec §5.8 asks the example to show, and where each one is. The samples are in
[`examples/threejs-showcase/recordings`](../../examples/threejs-showcase/recordings). The
spec-fixture tests (`src/__tests__/spec-fixtures.test.ts`) also render every program in
`spec/fixtures/1.0`.

| Feature                                                       | Shown in                                                                                                                                                                                                                                                                        |
| ------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Streaming, forward references                                 | every sample ([dev-cutaway](../../examples/threejs-showcase/recordings/dev-cutaway.json))                                                                                                                                                                                       |
| `$state` with `@Set` / `@Reset`                               | [dev-tools](../../examples/threejs-showcase/recordings/dev-tools.json) (`@Set`), [dev-coverage](../../examples/threejs-showcase/recordings/dev-coverage.json) (`@Reset`)                                                                                                        |
| `$binding` on Input, Slider, Toggle driving 3D                | [dev-tools](../../examples/threejs-showcase/recordings/dev-tools.json) (Input), [dev-ui-3d](../../examples/threejs-showcase/recordings/dev-ui-3d.json) and [dev-coverage](../../examples/threejs-showcase/recordings/dev-coverage.json) (Slider → `explode`, Toggle → `hidden`) |
| `@ToAssistant`, `@OpenUrl`, `@Run`, `Action([...])`           | [dev-coverage](../../examples/threejs-showcase/recordings/dev-coverage.json) (`@ToAssistant`, `@OpenUrl`, `Action`), [dev-tools](../../examples/threejs-showcase/recordings/dev-tools.json) (`@Run`)                                                                            |
| A 3D part with `onClick`                                      | [dev-coverage](../../examples/threejs-showcase/recordings/dev-coverage.json) (tap the chip)                                                                                                                                                                                     |
| Forms with validation                                         | [dev-tools](../../examples/threejs-showcase/recordings/dev-tools.json) (an empty note is blocked)                                                                                                                                                                               |
| `Query` (loading, then data) and `Mutation`                   | [dev-tools](../../examples/threejs-showcase/recordings/dev-tools.json)                                                                                                                                                                                                          |
| `@Each` generating repeated parts                             | [dev-coverage](../../examples/threejs-showcase/recordings/dev-coverage.json) (gold pins)                                                                                                                                                                                        |
| Incremental edit with `mergeStatements`                       | the example's **Patch** box ([`src/edits.ts`](../../examples/threejs-showcase/src/edits.ts))                                                                                                                                                                                    |
| Error recovery (unknown component reported, the rest renders) | [dev-coverage](../../examples/threejs-showcase/recordings/dev-coverage.json) (`Sparkline`)                                                                                                                                                                                      |

The other shapes, callouts and Photo are in
[dev-gallery](../../examples/threejs-showcase/recordings/dev-gallery.json) and
[dev-sketch](../../examples/threejs-showcase/recordings/dev-sketch.json).

## Development

```sh
pnpm --filter @openuidev/threejs-lang test
pnpm --filter @openuidev/threejs-lang run ci   # lint, format, tests, typecheck
```

Use `run ci`: a bare `pnpm --filter … ci` runs pnpm's own `ci` command instead of the script.

To pack `openui-threejs` for npm, give the version an entry in [CHANGELOG.md](CHANGELOG.md), run the
script, and publish the file it prints:

```sh
pnpm --filter @openuidev/threejs-lang run pack:npm 0.2.0
npm publish packages/threejs-lang/npm/openui-threejs-0.2.0.tgz
```
