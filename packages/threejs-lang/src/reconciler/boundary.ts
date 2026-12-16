/**
 * The per-element error boundary.
 *
 * A model writes the program, so a component can receive values that make it throw (a NaN that
 * slips through, a shape three.js rejects). One bad element must not take the whole scene down.
 * The reconciler runs every create and update through `withBoundary`:
 *
 *   - create throws  → the element renders nothing (and is retried with the next props)
 *   - update throws  → the last good instance and props stay on screen
 *
 * Either way the failure goes to the lang-core runtime via `setRenderError`, which turns it into
 * an `onError` report once streaming ends (mid-stream failures are expected and ignored). The
 * next successful call clears it with `null`. This mirrors vue-lang's RenderNode boundary.
 */
import type { RenderFailure } from "@openuidev/lang-core/runtime";

export type { RenderFailure };

/**
 * Run `run`; report `{ component: key, error }` if it throws, else `null`. Returns true on success.
 * `key` names the component in the report.
 */
export function withBoundary(
  key: string,
  run: () => void,
  report: (failure: RenderFailure | null) => void,
): boolean {
  try {
    run();
  } catch (error) {
    report({ component: key, error });
    return false;
  }
  report(null);
  return true;
}
