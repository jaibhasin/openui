// Tests for Label: placement, forward references, removal and tag spacing.
import { afterEach, describe, expect, it, vi } from "vitest";
import { createLibrary } from "../library";
import { Label, LABEL_GAP_EM } from "../scene/callouts/Label";
import { Figure } from "../scene/Figure";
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

  it("spreads same-side tags at least 1.6 em apart", async () => {
    h = mount(lib);
    h.update(
      'root = Figure("t", [p, a, b, la, lb])\np = Probe()\na = Box([0.2,0.2,0.2], [1, 0, 0])\nb = Box([0.2,0.2,0.2], [1, 0.01, 0])\nla = Label(a, "first", { side: "right" })\nlb = Label(b, "second", { side: "right" })',
    );
    await h.settle();
    const ys = labels(h).map((el) => Number(el.dataset.screenY));
    expect(Math.abs(ys[0]! - ys[1]!)).toBeGreaterThanOrEqual(LABEL_GAP_EM * 15 - 1e-6);
  });
});
