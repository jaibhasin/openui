/**
 * program.ts: lets the host page act in a running program, and ask it something.
 *
 * A person uses a program through its Buttons. A host may want to as well: a voice command that adds
 * a to-do, an assistant that plays its move, a test that checks who has won. Without this it would
 * have to write into the state from outside and know how the program keeps it. Instead it says what
 * it wants in the program's own language, and may use the program's own statements by name:
 *
 *   renderer.run('@Set($todos, @Concat($todos, {id: 9, text: "Milk", done: false}))')
 *   renderer.read("winner")      // a statement
 *   renderer.read("$todos")      // a variable
 *
 * How: the source is put behind the program as its root and parsed with a tiny library that has one
 * component, `Host(value)`. lang-core then does all the work it does for a real prop: it inlines the
 * statements the source names, checks the calls and evaluates. The program on the page isn't touched.
 */
import type { ActionPlan, ParseResult } from "@openuidev/lang-core";
import {
  createLibrary as createCoreLibrary,
  createParser,
  defineComponent as defineCoreComponent,
  evaluateElementProps,
  type OpenUIError,
} from "@openuidev/lang-core";
import type { RendererView } from "@openuidev/lang-core/runtime";
import { z } from "zod/v4";
import type { Library } from "./library";

const Host = defineCoreComponent({
  name: "Host",
  props: z.object({ value: z.any() }),
  description: "Carries one expression from the host page",
  component: null,
});

/** The program on the page, or running without one. */
export interface Running {
  program: string;
  parsed: ParseResult | null;
  view: RendererView;
}

export interface ProgramReader {
  /** The value of an expression in the running program. Throws when it can't be worked out. */
  read(source: string, running: Running): unknown;
  /** The steps of an action. Throws when the source is no action, or an invalid one. */
  plan(source: string, running: Running): ActionPlan;
}

export function createProgramReader(library: Library): ProgramReader {
  const host = createCoreLibrary({
    components: [Host],
    functions: Object.values(library.functions ?? {}),
    actions: Object.values(library.actions ?? {}),
    root: "Host",
  });
  const parser = createParser(host.toJSONSchema(), "Host");

  /**
   * Names in the source that the program doesn't have. One that the program only reads is fine: setting
   * it may be the app's part. So is one that the app gave in `initialState`.
   */
  function unknownNames(names: string[], { program, parsed, view }: Running): string[] {
    const known = { ...parsed?.stateDeclarations, ...view.store.getSnapshot() };
    return names
      .filter((name) => !Object.hasOwn(known, name))
      .map((name) => {
        const plain = name.slice(1);
        const { meta } = parser.parse(`${program}\nroot = Host(${plain})`);
        const meant = meta.unresolved.includes(plain)
          ? ""
          : `. Did you mean ${plain}, without the $?`;
        return `There is no ${name} in the program${meant}`;
      });
  }

  function read(source: string, running: Running): unknown {
    const { program, view } = running;
    // A later statement of the same name replaces the earlier one, so this is the only root.
    const { root, meta, stateDeclarations } = parser.parse(
      `${program}\nroot = Host(${source.trim()}\n)`,
    );
    const errors: Pick<OpenUIError, "message">[] = [...meta.errors];
    if (meta.incomplete) errors.push({ message: "It ends in the middle" });
    for (const name of meta.unresolved) errors.push({ message: `There is no statement "${name}"` });
    for (const message of unknownNames(Object.keys(stateDeclarations), running)) {
      errors.push({ message });
    }
    if (!root || errors.length > 0) throw problem(source, errors);
    const failures: OpenUIError[] = [];
    const evaluated = evaluateElementProps(root, {
      ctx: view.evaluationContext,
      library: host,
      store: view.store,
      errors: failures,
    });
    if (failures.length > 0) throw problem(source, failures);
    return evaluated.props.value;
  }

  return {
    read,
    plan(source, running) {
      const value = read(source, running) as ActionPlan | null;
      if (!value || typeof value !== "object" || !Array.isArray(value.steps)) {
        throw problem(source, [{ message: "It is not an action, such as @Set($count, 1)" }]);
      }
      return value;
    },
  };
}

function problem(source: string, errors: { message: string }[]): Error {
  const reasons = [...new Set(errors.map((e) => e.message))].join("; ");
  return new Error(`Can't evaluate \`${source.trim()}\`: ${reasons || "it has no value"}`);
}
