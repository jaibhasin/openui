# threejs-showcase

A one-page demo of [`@openuidev/threejs-lang`](../../packages/threejs-lang). It replays recorded
model replies with their real timing (at 5×), so
you can watch a 3D scene, a sketch diagram or a form build up while the program streams in. With an
Anthropic API key, it can also ask a live model.

Replays and live replies go through the same pacing (`src/typewriter.ts`): the Stream panel types
the text out a few letters a frame instead of jumping chunk by chunk, Label tags in the scene type
out too, and the scene redraws about 4 times a second, plus once with the final text, so a big CAD
scene streams in without the page stuttering.

```
┌ [Ask for a scene…]  Model ▾  Scenes  ↑ ┐
│                                            │ PROMPT   the recording's ask   │
│   the rendered reply                       │ STREAM   text as it arrives    │
│   (createRenderer + threeLibrary)          │ HOST EVENTS  actions, errors   │
│                                            │ PATCH    stream an edit in     │
└────────────────────────────────────────────┴────────────────────────────────┘
```

## Run it

```sh
git clone -b feat/threejs-lang https://github.com/jaibhasin/openui.git
cd openui
pnpm install
pnpm --filter threejs-showcase dev        # http://localhost:5173
```

The dev server imports the package's source directly, so edits to `packages/threejs-lang/src`
reload at once without a build.

## What to try

| Sample         | What it shows                                                                                                                                                               |
| -------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `dev-cutaway`  | A hair dryer cutaway streaming in: a ghost shell, parts inside, toned labels, airflow arrows, a sticky note                                                                 |
| `dev-ui-3d`    | An exploded keyboard key: HTML controls beside a Figure, a Slider driving `explode`, `pulse`                                                                                |
| `dev-sketch`   | A Paper diagram (how a leaf makes food): Nodes, Arrows, Sketch notes, Badges                                                                                                |
| `dev-tools`    | Bike specs: `Query` (loading, then data), `Mutation`, a validated Form, `@Set`, `@Run`, `@Each`                                                                             |
| `dev-coverage` | Explode Slider, show/hide Toggle, `@Reset`, a clickable 3D part, `@ToAssistant`, `@OpenUrl`, `@Each` pins, and an unknown component that is reported while the rest renders |
| `dev-gallery`  | Lathe, Tube, Extrude, Torus, Repeat with spin, Flow, Arrow3D, Note, Photo, Tabs                                                                                             |

- **Host events** lists what a host app would receive. A `@ToAssistant` click fills the Ask box,
  `@OpenUrl` opens a tab, and parse or validation errors appear here too.
- **Patch** streams replacement statements into the current reply, such as
  `chip = Box([0.4, 0.08, 0.4], [0, 0.07, 0], "gold", {name: "chip"})`. They are merged with
  `mergeStatements`, so only that part updates.
- `Query` and `Mutation` call the demo tools in [`src/edits.ts`](src/edits.ts) (`part_specs`,
  `save_note`).
- `Photo` looks images up on Wikimedia Commons ([`src/resolveImage.ts`](src/resolveImage.ts)). It
  shows a placeholder if that site can't be reached.

> **The samples are hand-written.** They are named `dev-*`, and the badge in the top bar says so.
> They stand in until real model recordings are made (below).

## Live mode (optional)

Live mode sends your prompt to Claude through a small local proxy. The key stays on your machine,
and the browser never sees it.

```sh
cd examples/threejs-showcase
cp .env.example .env          # then set ANTHROPIC_API_KEY=… (never commit .env)
pnpm --filter threejs-showcase proxy     # builds the package, serves :8787
pnpm --filter threejs-showcase dev       # in another terminal; /api goes to the proxy
```

Instead of a key in `.env`, you can sign in with `ant auth login`; the SDK picks up that profile.

| Variable            | Default           |                                               |
| ------------------- | ----------------- | --------------------------------------------- |
| `ANTHROPIC_API_KEY` | none              | Required unless you use an `ant auth` profile |
| `THREEJS_MODEL`     | `claude-sonnet-5-5` | Fallback if the page does not send a known model. The bar can pick Sonnet 5.5, Opus 5.5, Fable 5.2, GPT Sol, Luna, or Astra. GPT models need `OPENAI_API_KEY`. |
| `THREEJS_EFFORT`    | `medium`          | `low`, `medium`, `high`, …                    |
| `PORT`              | `8787`            | The proxy's port                              |

The system prompt is `threeLibrary.prompt(promptOptions)`. The proxy streams the reply back as
plain text, and the page feeds it to `renderer.update()` chunk by chunk.

The model thinks silently before it writes the first line, and the page shows a "thinking" timer
until then. How long that takes depends on the model and effort: `claude-fable-5-2` at `high` took
about two minutes before its first line on a jet-engine prompt. For quick turns while you try
prompts, keep the default `claude-opus-5-5` at `medium`, or lower the effort.

### Recording a reply

With the proxy running:

```sh
pnpm --filter threejs-showcase record espresso "how does an espresso machine work?" "Espresso machine"
```

This writes `recordings/espresso.json` with the chunk timings, and it appears in the Scene menu.
Pick subjects of your own for recordings: the point is to show that the renderer handles any
object, process or system the model chooses to draw.

Every reply to **Ask** is saved as well, so a paid answer is never lost. The proxy writes each
finished reply once, to `public/saved/<date-time>-<prompt>.json`, adds it to
`public/saved/index.json` and prints the path. The Scene menu reads that list, so the new scene
appears there at once, without a reload (Vite ignores `public/saved/`, so your conversation
stays). To make one a built-in recording instead, move it into `recordings/` and remove its name
from `index.json`:

```sh
mv public/saved/2026-12-17-153012-how-a-fighter-jet-engine-works.json recordings/fighter-jet.json
```

Saved timings start at the first line, so a replay skips the model's thinking time. A follow-up
is saved with "(follow-up)" in its title; it was written after the earlier turns and may build
on them.

## Tests

```sh
pnpm --filter threejs-showcase test        # replays every recording, checks the edit flow
pnpm --filter threejs-showcase typecheck
```
