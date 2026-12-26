// Tests for createRenderer: the runtime lifecycle, streaming parity and dispose.
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { createRenderer } from "../createRenderer";
import { createNoopBackend } from "../gpu/backend";
import { __resetSharedRendererForTests } from "../gpu/sharedRenderer";
import { threeLibrary } from "../libraries/threeLibrary";
import { captured, resetSpies, spies, testLibrary } from "./testLibrary";

let container: HTMLElement;
beforeEach(() => {
  resetSpies();
  __resetSharedRendererForTests();
  container = document.createElement("div");
  document.body.appendChild(container);
});
afterEach(() => {
  container.remove();
  __resetSharedRendererForTests();
});

const program = 'root = List([a, b])\na = Box2("x")\nb = Box2("y")';
const rootHtml = (c: HTMLElement) => c.querySelector(".openui-three-root")!.innerHTML;

describe("createRenderer", () => {
  it("streaming equals batch", () => {
    const streamed = createRenderer(container, { library: testLibrary, gpu: createNoopBackend() });
    const size = Math.ceil(program.length / 5);
    for (let i = 1; i <= 5; i++) streamed.update(program.slice(0, i * size), true);
    streamed.update(program, false);
    const streamedHtml = rootHtml(container);
    streamed.dispose();

    const other = document.createElement("div");
    const batch = createRenderer(other, { library: testLibrary, gpu: createNoopBackend() });
    batch.update(program, false);
    expect(streamedHtml).toBe(rootHtml(other));
    expect(streamedHtml).toContain("x");
    expect(streamedHtml).toContain("y");
    batch.dispose();
  });

  it("delivers onParseResult and onError", () => {
    const onParseResult = vi.fn();
    const onError = vi.fn();
    const r = createRenderer(container, {
      library: testLibrary,
      gpu: createNoopBackend(),
      onParseResult,
      onError,
    });
    r.update('root = List([Nope("x"), Box2("ok")])', false);
    expect(onParseResult).toHaveBeenCalled();
    const errors = onError.mock.calls.flatMap((c) => c[0]);
    expect(errors.some((e: { code: string }) => e.code === "unknown-component")).toBe(true);
    // The rest still renders.
    expect(rootHtml(container)).toContain("ok");
    r.dispose();
  });

  it("dispose mid-stream releases everything", () => {
    const gpu = createNoopBackend();
    const r = createRenderer(container, { library: testLibrary, gpu });
    r.update(program.slice(0, 30), true);
    r.dispose();
    expect(container.querySelector(".openui-three-root")).toBeNull();
    const creates = spies.create.mock.calls.length;
    expect(() => r.update(program, false)).not.toThrow();
    expect(spies.create.mock.calls.length).toBe(creates);
    expect(container.childNodes).toHaveLength(0);
  });

  it("state change re-renders without update()", async () => {
    const r = createRenderer(container, { library: testLibrary, gpu: createNoopBackend() });
    r.update('$n = 1\nroot = List([Box2("" + $n)])', false);
    expect(container.querySelector(".box2")!.textContent).toBe("1");
    captured.ctx!.view.store.set("$n", 2);
    await Promise.resolve();
    await Promise.resolve();
    expect(container.querySelector(".box2")!.textContent).toBe("2");
    r.dispose();
  });

  it("starts WebGL with the first Figure, and keeps it until dispose", () => {
    const gpu = createNoopBackend();
    const r = createRenderer(container, { library: threeLibrary, gpu });
    r.update('root = Card("To-do", [Text("Buy milk")])', false);
    expect(gpu.canvas.isConnected).toBe(false);
    r.update('root = Card("To-do", [Figure("Box", [Box([1, 1, 1])])])', false);
    expect(gpu.canvas.isConnected).toBe(true);
    r.update('root = Card("To-do", [Text("Buy milk")])', false);
    expect(gpu.calls.dispose).toBe(0);
    r.dispose();
    expect(gpu.calls.dispose).toBe(1);
    expect(gpu.canvas.isConnected).toBe(false);
  });

  it("injects the theme once", () => {
    const a = createRenderer(container, { library: testLibrary, gpu: createNoopBackend() });
    const b = createRenderer(container, { library: testLibrary, gpu: createNoopBackend() });
    expect(document.querySelectorAll("style[data-openui-three-theme]")).toHaveLength(1);
    expect(document.querySelector("style[data-openui-three-theme]")!.textContent).toContain(
      "--oui3-ink",
    );
    a.dispose();
    b.dispose();
  });
});
