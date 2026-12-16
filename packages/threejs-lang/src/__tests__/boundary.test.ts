// Tests for the per-element error boundary inside the reconciler.
import { beforeEach, describe, expect, it, vi } from "vitest";
import { withBoundary } from "../reconciler/boundary";
import { createReconciler } from "../reconciler/reconcile";
import { baseContext, el, resetSpies, testLibrary } from "./testLibrary";

let container: HTMLElement;
const host = () => ({ layer: "html" as const, parent: container });
const list = (children: unknown[]) => el("List", { children }, "root", "root");
const box = (text: string, id: string) => el("Box2", { text }, id, id);

beforeEach(() => {
  resetSpies();
  container = document.createElement("div");
});

describe("withBoundary", () => {
  it("reports a failure naming the component, or null on success", () => {
    const report = vi.fn();
    expect(withBoundary("Box", () => {}, report)).toBe(true);
    expect(report).toHaveBeenLastCalledWith(null);
    const error = new Error("x");
    expect(
      withBoundary(
        "Box",
        () => {
          throw error;
        },
        report,
      ),
    ).toBe(false);
    expect(report).toHaveBeenLastCalledWith({ component: "Box", error });
  });
});

describe("boundary in the reconciler", () => {
  it("a throwing update keeps the previous text", () => {
    const r = createReconciler(testLibrary, baseContext());
    r.render(list([box("good", "a")]), host());
    r.render(list([box("boom", "a")]), host());
    expect(container.querySelector(".box2")!.textContent).toBe("good");
  });

  it("reports the failure, then clears it after a good update", () => {
    const setRenderError = vi.fn();
    const r = createReconciler(testLibrary, baseContext(), { setRenderError });
    r.render(list([box("good", "a")]), host());
    r.render(list([box("boom", "a")]), host());
    const failure = setRenderError.mock.calls.find((c) => c[1] !== null);
    expect(failure![1].component).toBe("Box2");
    expect((failure![1].error as Error).message).toBe("boom");
    const owner = failure![0];
    r.render(list([box("fine", "a")]), host());
    expect(setRenderError).toHaveBeenLastCalledWith(owner, null);
    expect(container.querySelector(".box2")!.textContent).toBe("fine");
  });

  it("siblings still render", () => {
    const r = createReconciler(testLibrary, baseContext());
    r.render(list([box("boom", "a"), box("b", "b")]), host());
    const texts = [...container.querySelectorAll(".box2")].map((e) => e.textContent);
    expect(texts).toContain("b");
  });
});
