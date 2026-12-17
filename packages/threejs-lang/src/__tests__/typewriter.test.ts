// Tests for the typewriter: smooth letter-by-letter reveal that keeps up with the stream.
import { afterEach, describe, expect, it, vi } from "vitest";
import { createLibrary } from "../library";
import { createFrameLoop } from "../loop/frameLoop";
import { createTypewriter, LABEL_PACE, sharedPrefix, typeStep } from "../loop/typewriter";
import { Label } from "../scene/callouts/Label";
import { Figure } from "../scene/Figure";
import { Note } from "../scene/notes/Note";
import { Box } from "../scene/parts/primitives";
import { fakeRaf, mount, stubReducedMotion, type Harness } from "./helpers";

afterEach(() => {
  delete (window as { matchMedia?: unknown }).matchMedia;
  vi.unstubAllGlobals();
});

describe("typeStep", () => {
  const pace = { cps: 60, catchUpMs: 200 };

  it("types at least the steady speed and never overshoots", () => {
    expect(typeStep(0, 100, 100, pace)).toBeGreaterThanOrEqual(6);
    expect(typeStep(0, 3, 1000, pace)).toBe(3);
    expect(typeStep(5, 5, 16, pace)).toBe(5);
    expect(typeStep(9, 5, 16, pace)).toBe(5);
  });

  it("speeds up when far behind, so the lag stays under about catchUpMs", () => {
    // 1000 characters behind: one 16 ms frame closes 8% of the gap, far more than 60 cps.
    expect(typeStep(0, 1000, 16, pace)).toBeCloseTo(80);
    let pos = 0;
    let ms = 0;
    while (pos < 1000 && ms < 5000) {
      pos = typeStep(pos, 1000, 16, pace);
      ms += 16;
    }
    expect(pos).toBe(1000);
    expect(ms).toBeLessThan(1500);
  });

  it("sharedPrefix counts the common start", () => {
    expect(sharedPrefix("Main spring", "Main spoke")).toBe(7);
    expect(sharedPrefix("", "abc")).toBe(0);
    expect(sharedPrefix("abc", "abc")).toBe(3);
  });
});

describe("createTypewriter", () => {
  it("reveals one or a few letters per frame while animating", () => {
    const f = fakeRaf();
    const shown: string[] = [];
    const tw = createTypewriter(createFrameLoop(f.raf), (s) => shown.push(s));
    tw.set("Balance wheel", true);
    expect(shown).toEqual([]);
    f.flush(16);
    expect(shown.at(-1)).toBe("Balance wheel");
    // Smooth: every step adds at most a couple of letters, each a prefix of the last.
    for (let i = 1; i < shown.length; i++) {
      expect(shown[i]!.startsWith(shown[i - 1]!)).toBe(true);
      expect(shown[i]!.length - shown[i - 1]!.length).toBeLessThanOrEqual(3);
    }
    expect(shown.length).toBeGreaterThan(4);
  });

  it("shows text at once when not animating, and runs on when the stream ends mid-typing", () => {
    const f = fakeRaf();
    let shown = "";
    const tw = createTypewriter(createFrameLoop(f.raf), (s) => (shown = s));
    tw.set("Mainspring", false);
    expect(shown).toBe("Mainspring");

    tw.set("Mainspring barrel", true);
    f.step(16);
    // The final, non-streaming update arrives while typing: it keeps typing, no snap.
    tw.set("Mainspring barrel stores energy", false);
    expect(shown.length).toBeLessThan("Mainspring barrel stores energy".length);
    f.flush(16);
    expect(shown).toBe("Mainspring barrel stores energy");
  });

  it("cuts back to the shared start when the text is edited", () => {
    const f = fakeRaf();
    let shown = "";
    const tw = createTypewriter(createFrameLoop(f.raf), (s) => (shown = s));
    tw.set("Escape wheel", false);
    tw.set("Escapement", true);
    expect(shown).toBe("Escape");
    f.flush(16);
    expect(shown).toBe("Escapement");
  });

  it("jumps straight to the text under reduced motion", () => {
    stubReducedMotion(true);
    const f = fakeRaf();
    let shown = "";
    createTypewriter(createFrameLoop(f.raf), (s) => (shown = s), LABEL_PACE).set(
      "Hairspring",
      true,
    );
    expect(shown).toBe("Hairspring");
    expect(f.pending()).toBe(0);
  });
});

describe("streamed labels type out", () => {
  let h: Harness;
  afterEach(() => h?.dispose());

  it("Label and Note text types toward the streamed text, then settles on it", () => {
    const f = fakeRaf();
    vi.stubGlobal("requestAnimationFrame", f.raf);
    const lib = createLibrary({ components: [Figure, Box, Label, Note], root: "Figure" });
    h = mount(lib);
    const program =
      'root = Figure("Watch", [b, l, n])\nb = Box([1, 1, 1])\nl = Label(b, "Balance wheel")\nn = Note("Ticks five times a second", [0, 1, 0])';
    h.update(program, true);
    h.frame();
    const tag = h.container.querySelector(".oui3-label-tag")!;
    const note = h.container.querySelector(".oui3-note")!;
    // Mid-typing: a non-empty prefix, not yet the whole text.
    f.step(16);
    f.step(16);
    expect("Balance wheel".startsWith(tag.textContent!)).toBe(true);
    expect(tag.textContent!.length).toBeLessThan("Balance wheel".length);
    expect("Ticks five times a second".startsWith(note.textContent!)).toBe(true);
    h.update(program, false);
    f.flush(16);
    expect(tag.textContent).toBe("Balance wheel");
    expect(note.textContent).toBe("Ticks five times a second");
  });

  it("a finished program renders its text at once", () => {
    const lib = createLibrary({ components: [Figure, Box, Label], root: "Figure" });
    h = mount(lib);
    h.update('root = Figure("t", [b, l])\nb = Box([1, 1, 1])\nl = Label(b, "Crown")', false);
    h.frame();
    expect(h.container.querySelector(".oui3-label-tag")!.textContent).toBe("Crown");
  });
});
