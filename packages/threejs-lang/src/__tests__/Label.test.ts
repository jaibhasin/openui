// Tests for Label: placement, forward references, removal and tag spacing.
import { afterEach, describe, expect, it, vi } from "vitest";
import { createLibrary } from "../library";
import {
  Label,
  LABEL_GAP_EM,
  LABEL_TYPE_MS,
  spreadAround,
  untangle,
} from "../scene/callouts/Label";
import { Figure } from "../scene/Figure";
import { Group } from "../scene/Group";
import { Box } from "../scene/parts/primitives";
import { mount, Probe, probed, type Harness } from "./helpers";

const lib = createLibrary({ components: [Figure, Box, Label, Probe], root: "Figure" });
let h: Harness;
afterEach(() => {
  h?.dispose();
  vi.restoreAllMocks();
});

/** The Label elements, after drawing a frame (CSS2D adds them to the DOM when it renders). */
const labels = (h: Harness) => {
  h.frame();
  return [...h.container.querySelectorAll<HTMLElement>(".oui3-label")];
};

describe("Label", () => {
  it("shows its text on the side sideOf returns", async () => {
    h = mount(lib);
    h.update(
      'root = Figure("t", [l, p, body, chip])\np = Probe()\nl = Label(chip, "A-series chip")\nbody = Box([2, 3, 0.2])\nchip = Box([0.4, 0.4, 0.1], [0.6, 0.5, 0.15])',
    );
    await h.settle();
    const figure = probed.ctx!.figure!;
    const [el] = labels(h);
    expect(el!.hidden).toBe(false);
    expect(el!.textContent).toContain("A-series chip");
    const chip = probed.ctx!.parts.get("chip")!;
    const anchor = chip.getWorldPosition(chip.position.clone());
    expect(el!.dataset.side).toBe(figure.sideOf(anchor));
  });

  it("waits for a forward-referenced target, and hides when it's deleted", () => {
    h = mount(lib);
    const full =
      'root = Figure("t", [l, chip])\nl = Label(chip, "A-series chip")\nchip = Box([0.4, 0.4, 0.1])';
    const cut = full.indexOf("chip = Box");
    // While `chip` is unresolved lang-core leaves the Label out (or it stays hidden).
    const visible = () => labels(h).filter((el) => !el.hidden);
    expect(() => h.update(full.slice(0, cut), true)).not.toThrow();
    expect(visible()).toHaveLength(0);
    h.update(full.slice(0, cut + 12), true);
    h.update(full, false);
    expect(visible()).toHaveLength(1);
    h.update(full.replace("chip = Box([0.4, 0.4, 0.1])", "chip = null"), false);
    expect(visible()).toHaveLength(0);
  });

  it("spreads same-side tags at least LABEL_GAP_EM apart", async () => {
    h = mount(lib);
    h.update(
      'root = Figure("t", [p, a, b, la, lb])\np = Probe()\na = Box([0.2,0.2,0.2], [1, 0, 0])\nb = Box([0.2,0.2,0.2], [1, 0.01, 0])\nla = Label(a, "first", { side: "right" })\nlb = Label(b, "second", { side: "right" })',
    );
    await h.settle();
    const ys = labels(h).map((el) => Number(el.dataset.screenY));
    expect(Math.abs(ys[0]! - ys[1]!)).toBeGreaterThanOrEqual(LABEL_GAP_EM * 15 - 1e-6);
  });

  // ── spreadAround: crowded tags fan out around their parts, not only downwards ──
  const spread = (anchors: number[], gap = 28) => {
    const list = anchors.map((ay) => ({ ay, y: ay }));
    spreadAround(list, gap);
    return list.map((p) => p.y);
  };

  it("centres two crowded tags on their anchors", () => {
    // The hair dryer's "Motor" and "Fan pulls air in": anchors 4 px apart.
    const [a, b] = spread([100, 104]);
    expect(b! - a!).toBe(28);
    expect((a! + b!) / 2).toBe(102); // the pair stays centred on its parts
  });

  it("leaves tags that are already far apart where they are", () => {
    expect(spread([20, 80, 200])).toEqual([20, 80, 200]);
  });

  it("merges a group into the one above when centring makes them touch", () => {
    const ys = spread([100, 101, 102, 130]);
    for (let i = 1; i < ys.length; i++) expect(ys[i]! - ys[i - 1]!).toBeGreaterThanOrEqual(28);
    // Order never changes, so leader lines don't swap places.
    expect([...ys].sort((x, y) => x - y)).toEqual(ys);
    // The whole group is centred on its four anchors.
    const mean = (v: number[]) => v.reduce((s, x) => s + x, 0) / v.length;
    expect(mean(ys)).toBeCloseTo(mean([100, 101, 102, 130]), 9);
  });

  // ── untangle: no two leader lines on one side cross ──
  it("swaps two tags whose leader lines would cross", () => {
    // Tags on the left at x = 10. "pins" is lower but its anchor is near; "chip" is higher but far.
    const pins = { ax: 215, ay: 95, y: 85 };
    const chip = { ax: 280, ay: 80, y: 97 };
    const list = [pins, chip];
    untangle(list, 10);
    expect(chip.y).toBe(85);
    expect(pins.y).toBe(97);
    expect(list).toEqual([chip, pins]); // kept sorted by slot
  });

  it("leaves lines that don't cross alone", () => {
    const a = { ax: 200, ay: 50, y: 50 };
    const b = { ax: 200, ay: 120, y: 120 };
    untangle([a, b], 10);
    expect([a.y, b.y]).toEqual([50, 120]);
  });

  it("hides the label of a part inside a hidden Group, and shows it with the Group", async () => {
    const lib2 = createLibrary({ components: [Figure, Box, Group, Label, Probe], root: "Figure" });
    h = mount(lib2);
    const program = (hidden: boolean) =>
      `root = Figure("t", [p, g, l])\np = Probe()\ng = Group([chip], [0, 0, 0], { hidden: ${hidden} })\nchip = Box([0.4, 0.4, 0.1])\nl = Label(chip, "chip")`;
    h.update(program(true));
    await h.settle();
    expect(labels(h)[0]!.hidden).toBe(true);
    h.update(program(false));
    await h.settle();
    expect(labels(h)[0]!.hidden).toBe(false);
  });

  it("tints a tag with its tone, and clears it when the tone goes", async () => {
    h = mount(lib);
    const src = (opts: string) =>
      `root = Figure("t", [l, part])\nl = Label(part, "valve"${opts})\npart = Box([0.4, 0.4, 0.4])`;
    h.update(src(', { tone: "mint" }'));
    await h.settle();
    const tag = () => labels(h)[0]!.querySelector<HTMLElement>(".oui3-label-tag")!;
    expect(tag().dataset.tone).toBe("mint");
    h.update(src(""));
    await h.settle();
    expect(tag().dataset.tone).toBeUndefined();
  });

  it("puts above tags in one row over the object, spread so they don't overlap", async () => {
    h = mount(lib);
    h.update(
      'root = Figure("t", [p, a, b, c, la, lb, lc])\np = Probe()\na = Box([0.2,0.2,0.2], [-0.02, 0, 0])\nb = Box([0.2,0.2,0.2], [0, 0, 0])\nc = Box([0.2,0.2,0.2], [0.02, 0, 0])\nla = Label(a, "intake fan", { side: "above" })\nlb = Label(b, "compressor", { side: "above" })\nlc = Label(c, "turbine", { side: "above" })',
    );
    await h.settle();
    const els = labels(h);
    expect(els.every((el) => el.dataset.side === "above")).toBe(true);
    // One row: every tag at the same height, above its anchor.
    const tags = els.map((el) => el.querySelector<HTMLElement>(".oui3-label-tag")!);
    expect(new Set(els.map((el) => el.dataset.screenY)).size).toBe(1);
    for (const tag of tags) expect(parseFloat(tag.style.top)).toBeLessThan(0);
    // The anchors are only 0.02 apart, so the tags were pushed apart by at least their widths.
    const xs = tags.map((tag) => parseFloat(tag.style.left));
    const span = Math.max(...xs) - Math.min(...xs);
    expect(span).toBeGreaterThan(60);
  });
  it("labels a list of parts (an @Each) by its first part", async () => {
    h = mount(lib);
    h.update(
      'root = Figure("t", [pins, l])\npins = @Each([0, 1, 2], "i", Box([0.1, 0.3, 0.1], [i * 0.3, 0, 0]))\nl = Label(pins, "header pins")',
    );
    await h.settle();
    const [el] = labels(h);
    expect(el!.hidden).toBe(false);
    expect(el!.textContent).toContain("header pins");
  });

  describe("typing", () => {
    const program =
      'root = Figure("t", [l, chip])\nl = Label(chip, "A-series chip")\nchip = Box([0.4, 0.4, 0.1])';
    const tag = () => labels(h)[0]!.querySelector<HTMLElement>(".oui3-label-tag")!;

    it("types the tag out letter by letter while streaming, and keeps typing after the end", () => {
      vi.useFakeTimers();
      h = mount(lib);
      h.update(program, true);
      expect(tag().textContent).toBe("");
      const seen = new Set<string>();
      for (let ms = 0; ms < 5 * LABEL_TYPE_MS; ms += 16) {
        vi.advanceTimersByTime(16);
        seen.add(tag().textContent!);
      }
      const partial = tag().textContent!;
      expect(partial.length).toBeGreaterThan(0);
      expect(partial.length).toBeLessThan("A-series chip".length);
      expect("A-series chip".startsWith(partial)).toBe(true);
      // Many small steps, not one jump.
      expect(seen.size).toBeGreaterThan(3);
      // The reply ends mid-label: the tag finishes typing rather than jumping.
      h.update(program, false);
      expect(tag().textContent).toBe(partial);
      vi.advanceTimersByTime(20 * LABEL_TYPE_MS);
      expect(tag().textContent).toBe("A-series chip");
      vi.useRealTimers();
    });

    it("carries on from the typed letters when more of the text streams in", () => {
      vi.useFakeTimers();
      h = mount(lib);
      h.update(program.replace("A-series chip", "A-ser"), true);
      vi.advanceTimersByTime(20 * LABEL_TYPE_MS);
      expect(tag().textContent).toBe("A-ser");
      h.update(program, true);
      expect(tag().textContent).toBe("A-ser");
      vi.advanceTimersByTime(3 * LABEL_TYPE_MS);
      expect(tag().textContent!.startsWith("A-ser")).toBe(true);
      expect(tag().textContent!.length).toBeGreaterThan(5);
      vi.advanceTimersByTime(20 * LABEL_TYPE_MS);
      expect(tag().textContent).toBe("A-series chip");
      vi.useRealTimers();
    });

    it("shows a label drawn outside streaming, or an edited one, at once", () => {
      h = mount(lib);
      h.update(program, false);
      expect(tag().textContent).toBe("A-series chip");
      h.update(program.replace("A-series chip", "M-series chip"), false);
      expect(tag().textContent).toBe("M-series chip");
    });
  });
});
