// Tests for Note and Badge: placement in a Figure, colours, numbers and fallbacks.
import { CSS2DObject } from "three/addons/renderers/CSS2DRenderer.js";
import { afterEach, describe, expect, it, vi } from "vitest";
import { createLibrary } from "../library";
import { Figure } from "../scene/Figure";
import { Badge } from "../scene/notes/Badge";
import { Note } from "../scene/notes/Note";
import { Box } from "../scene/parts/primitives";
import { mount, type Harness } from "./helpers";

const lib = createLibrary({ components: [Figure, Box, Note, Badge], root: "Figure" });
let h: Harness;
afterEach(() => {
  h?.dispose();
  vi.restoreAllMocks();
});

/** The CSS2DObjects floating in the first Figure. */
const floating = () => {
  const out: CSS2DObject[] = [];
  h.figureRoot().traverse((o) => {
    if (o instanceof CSS2DObject) out.push(o);
  });
  return out;
};

describe("Note", () => {
  it("floats in a Figure as a CSS2DObject at `at`", () => {
    h = mount(lib);
    h.update(
      'root = Figure("t", [b, n])\nb = Box([1, 1, 1])\nn = Note("hot air out", [1, 2, 0.5])',
    );
    const [obj] = floating();
    expect(obj).toBeDefined();
    expect(obj!.element.classList.contains("oui3-note")).toBe(true);
    expect(obj!.element.textContent).toBe("hot air out");
    expect(obj!.position.toArray()).toEqual([1, 2, 0.5]);
    // An edit to `at` moves the same object.
    h.update('root = Figure("t", [b, n])\nb = Box([1, 1, 1])\nn = Note("hot air out", [0, 1, 0])');
    expect(floating()[0]).toBe(obj);
    expect(obj!.position.toArray()).toEqual([0, 1, 0]);
  });

  it("takes its colour class from `color`", () => {
    h = mount(lib);
    h.update('root = Figure("t", [n])\nn = Note("tip", [0, 0, 0], "mint")');
    const el = floating()[0]!.element;
    expect(el.classList.contains("oui3-note-mint")).toBe(true);
    expect(el.classList.contains("oui3-note-lemon")).toBe(false);
  });

  it("falls back to lemon for an invalid colour", () => {
    h = mount(lib);
    vi.spyOn(console, "warn").mockImplementation(() => {});
    vi.spyOn(console, "error").mockImplementation(() => {});
    h.update('root = Figure("t", [n])\nn = Note("tip", [0, 0, 0], "neon")');
    const el = floating()[0]!.element;
    expect(el.classList.contains("oui3-note-lemon")).toBe(true);
    expect([...el.classList].filter((c) => c.startsWith("oui3-note-"))).toEqual([
      "oui3-note-lemon",
    ]);
  });

  it("is placed inline (at ignored) in a plain layout", () => {
    const flat = createLibrary({ components: [Note], root: "Note" });
    h = mount(flat);
    h.update('root = Note("plain", [10, 20])');
    const el = h.container.querySelector<HTMLElement>(".oui3-note")!;
    expect(el.textContent).toBe("plain");
    expect(el.style.left).toBe("");
    expect(el.style.position).toBe("");
  });
});

describe("Badge", () => {
  it("shows `n` and floats at `at` in a Figure", () => {
    h = mount(lib);
    h.update('root = Figure("t", [b1, b2])\nb1 = Badge(1, [0, 1, 0])\nb2 = Badge(2, [1, 0])');
    const [one, two] = floating();
    expect(one!.element.classList.contains("oui3-badge")).toBe(true);
    expect(one!.element.textContent).toBe("1");
    expect(two!.element.textContent).toBe("2");
    expect(one!.position.toArray()).toEqual([0, 1, 0]);
    // A 2D `at` in a Figure lies on the z = 0 plane.
    expect(two!.position.toArray()).toEqual([1, 0, 0]);
  });
});
