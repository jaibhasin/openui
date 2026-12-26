/**
 * headless.ts: runs a program without drawing it. No page, no DOM and no three.js.
 *
 * For what happens before or behind the page:
 *   - a server or a test that checks a program: does it have errors, does "7 × 8 =" give 56?
 *   - a host that acts in a saved program while it isn't on the screen
 *
 *   const p = createProgram({ library, program: 'root = Text("" + $n)\n$n = 1' });
 *   await p.run("@Set($n, $n + 1)");
 *   p.read("$n");   // 2
 *
 * It drives the same lang-core runtime as createRenderer, so a program behaves the same in both.
 * What a person would do on the page is done with `use("Add")`, as on the page (controls/use.ts), and
 * `tick()` lets every running Timer go off once. Nothing happens by itself: time stands still between calls.
 *
 * It needs a library only for its names, props and functions. `outlineOf(library)` is just that, as
 * plain JSON, and `libraryFromOutline` reads it back. So a program can run where three.js isn't
 * installed: import this file from "…/headless", which never loads it.
 */
import {
  createLibrary as createCoreLibrary,
  defineComponent as defineCoreComponent,
  isElementNode,
  isReactiveSchema,
  type Library as CoreLibrary,
  type DefinedFunction,
  type ElementNode,
  type LibraryJSONSchema,
  type OpenUIError,
} from "@openuidev/lang-core";
import { createRendererRuntime, reactive } from "@openuidev/lang-core/runtime";
import { z } from "zod/v4";
import { isPlan } from "./controls/rules";
import {
  ControlError,
  createControlDesk,
  type ProgramActionEvent,
  type ProgramControls,
} from "./controls/use";
import { isBound, type Found } from "./controls/walk";
import { createProgramReader } from "./program";

export { ControlError } from "./controls/use";
export type {
  ActionOrigin,
  Control,
  ControlErrorCode,
  ControlKind,
  ControlStep,
  ControlValue,
  ProgramActionEvent,
  ProgramControls,
  RunningTimer,
  UseResult,
} from "./controls/use";
export { standardFunctions } from "./functions/standard";

/** Any library: the full one with its drawing code, or one from an outline. */
export type ProgramLibrary = CoreLibrary<any, any>;

export interface ProgramOptions {
  library: ProgramLibrary;
  program: string;
  /** Values to start with, as `state` gave them. They win over the program's own. */
  initialState?: Record<string, unknown>;
  /** `@ToAssistant`, `@OpenUrl` and a library's own actions. */
  onAction?: (event: ProgramActionEvent) => void;
}

/** See ProgramControls for `controls`, `timers` and `use`. */
export interface Program extends ProgramControls {
  /** Everything that has gone wrong so far, each once. Empty is good. */
  readonly problems: readonly OpenUIError[];
  /** The `$variables` and form values as they are now. */
  readonly state: Record<string, unknown>;
  /** Statements that nothing shows or uses, such as a Timer that was left out of every list. */
  readonly unused: string[];
  /** Everything on the page now, in reading order, with its values worked out. */
  readonly elements: ElementNode[];
  /** What can be tapped now, by the name that `tap` takes. */
  readonly targets: string[];
  /** The value of an expression. It may name the program's statements. Throws when it is invalid. */
  read(expression: string): unknown;
  /** Run an action, written as a Button's would be. Rejects when it is invalid. */
  run(action: string): Promise<void>;
  /**
   * Press the first Button or Toggle with this label, or the first 3D part with this name (its
   * `name` option, or else its statement's). False when there is none, or it can't be pressed now. `use`
   * does more: it says why, and doesn't guess when two have the same name.
   */
  tap(name: string): Promise<boolean>;
  /** Let every running Timer go off once. Gives how many did. With `once`, only those of 0 seconds. */
  tick(once?: "once"): Promise<number>;
  dispose(): void;
}

export function createProgram({
  library,
  program,
  initialState,
  onAction,
}: ProgramOptions): Program {
  const problems = new Map<string, OpenUIError>();
  const note = (errors: OpenUIError[]) => {
    for (const e of errors) problems.set(`${e.statementId}|${e.message}`, e);
  };
  const runtime = createRendererRuntime({
    library,
    reportUnsetState: true,
    initialState: () => initialState,
    callbacks: () => ({ onAction: desk.handlers.onAction, onError: note }),
  });
  const reader = createProgramReader(library);
  /** The Timers of 0 seconds that have gone off, until they have stood still in between. */
  const firstRuns = new Set<string>();
  /** The open tab of each Tabs without a `$variable`. */
  const openTabs = new Map<string, string>();
  let disposed = false;

  const desk = createControlDesk({
    settle() {
      if (disposed) throw new ControlError("unavailable", "No program is running");
      refresh();
    },
    now: () => {
      const { view, tree } = runtime.render(program, false);
      return { view, root: tree.root };
    },
    parsed: () => runtime.getParseResult(),
    openTab: ({ props }, path) =>
      openTabs.get(path) ?? (typeof props.value === "string" ? props.value : undefined),
    setTab: (_el, path, value) => void openTabs.set(path, value),
    isWaiting: ({ el, path }) => el.props.seconds !== 0 || !firstRuns.has(path),
    passed: () => {},
    onAction: () => onAction,
  });

  let out = runtime.render(program, false);
  runtime.mount();
  const refresh = () => {
    out = runtime.render(program, false);
    runtime.commit();
    out = runtime.render(program, false);
    applyDefaults();
  };
  /** A field that starts with a text holds that text, touched or not. On the page the field sees to it. */
  function applyDefaults() {
    const { view } = out;
    for (const { kind, el, form, action, blocked } of desk.walk().controls) {
      const { name, value } = el.props as { name?: unknown; value?: unknown };
      if (!FIELDS.has(kind) || blocked || action !== undefined || !name || isBound(value)) continue;
      view.applyDefault({
        formName: form,
        componentType: kind,
        name: String(name),
        existingValue: view.getFieldValue(form, String(name)),
        defaultValue: value ?? undefined,
      });
    }
    out = runtime.render(program, false);
  }
  refresh();
  const { meta } = runtime.getParseResult() ?? {};
  for (const name of meta?.unresolved ?? []) {
    note([
      {
        source: "parser",
        code: "runtime-error",
        statementId: name,
        message: `There is no statement "${name}"`,
      },
    ]);
  }

  const running = () => ({ program, parsed: runtime.getParseResult(), view: out.view });

  /** Every element on the page now, in reading order. */
  function* elements(value: unknown = out.tree.root): Generator<ElementNode> {
    if (Array.isArray(value)) {
      for (const item of value) yield* elements(item);
    } else if (isElementNode(value)) {
      yield value;
      for (const prop of Object.values(value.props)) yield* elements(prop);
    } else if (value && typeof value === "object" && !isPlan(value)) {
      for (const item of Object.values(value)) yield* elements(item);
    }
  }

  /** What `tap` finds: Buttons, Toggles and parts with a name of their own. */
  const tappable = ({ kind, isNamed, blocked, el, action }: Found) =>
    isNamed &&
    !blocked &&
    (kind === "button" || kind === "toggle" || kind === "part") &&
    (action === undefined || action !== el.props.share);

  return {
    get problems() {
      return [...problems.values()];
    },
    get state() {
      const all = Object.entries(out.view.store.getSnapshot() as Record<string, unknown>);
      return Object.fromEntries(all.filter(([name]) => !name.startsWith("__")));
    },
    unused: meta?.orphaned ?? [],
    get elements() {
      return [...elements()];
    },
    get targets() {
      const found = desk.walk().controls.filter(tappable);
      return [...new Set(found.map(({ name }) => name))];
    },
    get controls() {
      return desk.controls;
    },
    get timers() {
      return desk.timers;
    },
    use: desk.use,
    read: (expression) => reader.read(expression, running()),
    run: (action) =>
      desk.inTurn(async () => {
        const plan = reader.plan(action, running());
        await desk.acting("host", () => out.view.triggerAction("", undefined, plan));
        refresh();
      }),
    tap: (name) =>
      desk.inTurn(async () => {
        const target = desk.walk().controls.find((it) => tappable(it) && it.name === name);
        if (!target) return false;
        try {
          await desk.useFound(target);
          return true;
        } catch (error) {
          if (error instanceof ControlError) return false;
          throw error;
        }
      }),
    tick: (once) =>
      desk.inTurn(async () => {
        let count = 0;
        const { timers } = desk.walk();
        const here = new Set(timers.map(({ path }) => path));
        for (const path of firstRuns) if (!here.has(path)) firstRuns.delete(path);
        for (const { el, path } of timers) {
          const { seconds, action, running } = el.props as Record<string, unknown>;
          if (!isPlan(action)) continue;
          // As on the page: 0 seconds is once, until it has stood still in between.
          if (running !== undefined && !running) {
            firstRuns.delete(path);
            continue;
          }
          if (seconds === 0 ? firstRuns.has(path) : once) continue;
          if (seconds === 0) firstRuns.add(path);
          count++;
          await desk.acting("timer", () => out.view.triggerAction("", undefined, action));
        }
        if (count > 0) refresh();
        return count;
      }),
    dispose() {
      disposed = true;
      runtime.unmount();
    },
  };
}

const FIELDS = new Set(["input", "select", "slider", "toggle"]);

// ─── A library without its drawing code ───

/** What the language needs to know about a library, as plain JSON. */
export interface LibraryOutline {
  root?: string;
  schema: LibraryJSONSchema;
  /** Component name → the props that bind a `$variable`, such as a Slider's `value`. */
  bindings: Record<string, string[]>;
}

export function outlineOf(library: ProgramLibrary): LibraryOutline {
  const bindings: LibraryOutline["bindings"] = {};
  for (const [name, { props }] of Object.entries(library.components)) {
    const shape = ((props as { shape?: object }).shape ?? {}) as Record<string, unknown>;
    const bound = Object.keys(shape).filter((key) => isReactiveSchema(shape[key]));
    if (bound.length > 0) bindings[name] = bound;
  }
  return { root: library.root, schema: library.toJSONSchema(), bindings };
}

/** Functions have code, which an outline can't hold: give the library's own ones again. */
export function libraryFromOutline(
  { root, schema, bindings }: LibraryOutline,
  functions: DefinedFunction<any, any>[] = [],
): ProgramLibrary {
  const names = Object.keys(schema.properties ?? {});
  const library = createCoreLibrary({
    components: names.map((name) =>
      defineCoreComponent({
        name,
        description: "",
        component: null,
        props: z.object(
          Object.fromEntries((bindings[name] ?? []).map((key) => [key, reactive(z.any())])),
        ),
      }),
    ),
    functions,
    root,
  });
  // The parser checks a program against the real schema, not against these empty props.
  return { ...library, toJSONSchema: () => schema };
}
