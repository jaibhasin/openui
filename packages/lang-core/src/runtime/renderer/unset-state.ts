/**
 * Finds each `$name` that a program reads although nothing ever gives it a value, such as `$over` where
 * the program has a statement called `over`. It reads as null for good, so the program goes on and
 * quietly shows the wrong thing.
 */
import type { Library } from "../../library";
import { walkAST, type ASTNode } from "../../parser/ast";
import { parsedStatements } from "../../parser/parser";
import type { OpenUIError, ParseResult } from "../../parser/types";
import { isReactiveSchema } from "../../reactive";

type Components = Pick<Library, "components">;

/** By result: its errors, one per name. State the app restores counts too, but only the caller knows it. */
const cache = new WeakMap<ParseResult, Map<string, OpenUIError>>();

/** Warnings for `result`, which has to be the whole program. `given` holds the app's own `$name`s. */
export function unsetState(
  result: ParseResult,
  library: Components,
  given: Record<string, unknown> = {},
): OpenUIError[] {
  // Cut off in the middle: what sets the name may be in the part that is missing.
  if (result.meta.incomplete) return [];
  if (!cache.has(result)) cache.set(result, find(result, library));
  return [...cache.get(result)!].flatMap(([name, error]) =>
    Object.hasOwn(given, name) ? [] : [error],
  );
}

function find(result: ParseResult, { components }: Components): Map<string, OpenUIError> {
  const { statements, cat } = parsedStatements.get(result) ?? {};
  /** Where each name is read first. */
  const reads = new Map<string, string>();
  const set = new Set<string>();

  /** A control writes to the `$name` it is given, also through a statement or a choice. */
  const bind = (node: ASTNode | undefined, seen = new Set<string>()): void => {
    if (node?.k === "StateRef") set.add(node.n);
    if (node?.k === "Ternary") [node.then, node.else].forEach((branch) => bind(branch, seen));
    if (node?.k === "Ref" && !seen.has(node.n)) bind(statements?.get(node.n), seen.add(node.n));
  };

  for (const [id, expression] of statements ?? []) {
    if (id.startsWith("$")) set.add(id);
    walkAST(expression, (node) => {
      if (node.k === "StateRef" && !reads.has(node.n)) reads.set(node.n, id);
      if (node.k === "Assign") set.add(node.target);
      // A field called "$name" keeps its value there.
      if (node.k === "Str") set.add(node.v);
      if (node.k !== "Comp") return;
      if (node.name === "Set") bind(node.args[0]);
      if (node.name === "Reset") node.args.forEach((arg) => bind(arg));
      const shape = components[node.name]?.props?.shape;
      cat?.get(node.name)?.params.forEach((param, i) => {
        if (isReactiveSchema(shape?.[param.name])) bind(node.args[i]);
      });
    });
  }

  const errors = new Map<string, OpenUIError>();
  for (const [name, statementId] of reads) {
    if (set.has(name)) continue;
    const plain = name.slice(1);
    const meant = statements?.has(plain) ? ` Did you mean ${plain}, without the $?` : "";
    errors.set(name, {
      source: "parser",
      code: "unset-state",
      severity: "warning",
      statementId,
      message: `${name} is read, but nothing gives it a value.${meant}`,
      ...(!meant && { hint: `Give it a starting value: ${name} = ...` }),
    });
  }
  return errors;
}
