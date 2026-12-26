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
 * What a person would do on the page is done by name: `tap("Add")` presses that Button, `tick()`
 * lets every running Timer go off once. Nothing happens by itself: time stands still between calls.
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
  resolveStateField,
  type ActionEvent,
  type ActionPlan,
  type Library as CoreLibrary,
  type DefinedFunction,
  type ElementNode,
  type LibraryJSONSchema,
  type OpenUIError,
} from "@openuidev/lang-core";
import { createRendererRuntime, reactive } from "@openuidev/lang-core/runtime";
import { z } from "zod/v4";
import { createProgramReader } from "./program";

export { standardFunctions } from "./functions/standard";

/** Any library: the full one with its drawing code, or one from an outline. */
export type ProgramLibrary = CoreLibrary<any, any>;

export interface ProgramOptions {
  library: ProgramLibrary;
  program: string;
  /** Values to start with, as `state` gave them. They win over the program's own. */
  initialState?: Record<string, unknown>;
  /** `@ToAssistant`, `@OpenUrl` and a library's own actions. */
  onAction?: (event: ActionEvent) => void;
}

export interface Program {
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
   * `name` option, or else its statement's). False when there is none, or it has nothing to do.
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
    initialState: () => initialState,
    callbacks: () => ({ onAction, onError: note }),
  });
  const reader = createProgramReader(library);
  const firstRuns = new Set<string>();

  let out = runtime.render(program, false);
  runtime.mount();
  const refresh = () => {
    out = runtime.render(program, false);
    runtime.commit();
    out = runtime.render(program, false);
  };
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

  interface Target {
    name: string;
    press(): Promise<void>;
  }
  function* targets(): Generator<Target> {
    for (const el of elements()) {
      const { label, options, name, value } = el.props as Record<string, any>;
      const act = el.props.onClick ?? el.props.onSwitch ?? el.props.action;
      const words = String(label ?? options?.name ?? el.statementId ?? "");
      if (el.typeName === "Timer" || !words) continue;
      if (isPlan(act) && act.steps.length > 0) {
        yield { name: words, press: () => out.view.triggerAction(words, undefined, act) };
      } else if (el.typeName === "Toggle" && !isPlan(act)) {
        const { view } = out;
        const field = resolveStateField(
          name,
          value,
          view.store,
          view.evaluationContext,
          (key) => view.getFieldValue(undefined, key),
          (key, next) => view.setFieldValue(undefined, "Toggle", key, next),
        );
        yield { name: words, press: async () => field.setValue(field.value !== true) };
      }
    }
  }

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
      return [...new Set([...targets()].map(({ name }) => name))];
    },
    read: (expression) => reader.read(expression, program, out.view),
    async run(action) {
      await out.view.triggerAction("", undefined, reader.plan(action, program, out.view));
      refresh();
    },
    async tap(name) {
      const target = [...targets()].find((t) => t.name === name);
      await target?.press();
      refresh();
      return target !== undefined;
    },
    async tick(once) {
      let count = 0;
      for (const el of elements()) {
        const { seconds, action, running } = el.props as Record<string, unknown>;
        if (el.typeName !== "Timer" || !isPlan(action)) continue;
        const key = el.statementId ?? "";
        // As on the page: 0 seconds is once, until it has stood still in between.
        if (running !== undefined && !running) {
          firstRuns.delete(key);
          continue;
        }
        if (seconds === 0 ? firstRuns.has(key) : once) continue;
        if (seconds === 0) firstRuns.add(key);
        count++;
        await out.view.triggerAction("", undefined, action);
      }
      if (count > 0) refresh();
      return count;
    },
    dispose: () => runtime.unmount(),
  };
}

const isPlan = (value: unknown): value is ActionPlan =>
  typeof value === "object" && value !== null && Array.isArray((value as ActionPlan).steps);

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
