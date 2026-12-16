// Tests for the thin defineComponent/createLibrary wrappers over lang-core.
import { describe, expect, it } from "vitest";
import { z } from "zod/v4";
import { createLibrary, defineComponent, type ThreeComponent } from "../library";

const leaf: ThreeComponent<{ text: string }, HTMLElement> = {
  kind: "html",
  create: () => document.createElement("div"),
  update: (el, props) => void (el.textContent = props.text),
  dispose: (el) => el.remove(),
};

const A = defineComponent({
  name: "A",
  props: z.object({ text: z.string() }),
  description: "A test leaf",
  component: leaf,
});

describe("library wrappers", () => {
  it("defineComponent returns its config unchanged plus a ref", () => {
    expect(A.name).toBe("A");
    expect(A.component).toBe(leaf);
    expect(A.props.shape.text).toBeDefined();
    expect(A.ref).toBeDefined();
  });

  it("createLibrary builds a prompt naming the component", () => {
    const lib = createLibrary({ components: [A], root: "A" });
    expect(lib.prompt()).toContain("A(");
  });

  it("createLibrary throws on an unknown root", () => {
    expect(() => createLibrary({ components: [A], root: "Nope" })).toThrow();
  });
});
