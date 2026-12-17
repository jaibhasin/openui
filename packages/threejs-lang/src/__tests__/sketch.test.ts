// Tests for Paper sketch diagrams: Node, Arrow, Sketch, and HTML placed on a Paper.
import { afterEach, describe, expect, it, vi } from "vitest";
import { z } from "zod/v4";
import { createLibrary, defineComponent } from "../library";
import type { RenderContext } from "../reconciler/context";
import { Figure } from "../scene/Figure";
import { Badge } from "../scene/notes/Badge";
import { Note } from "../scene/notes/Note";
import { Box } from "../scene/parts/primitives";
import { Arrow, ARROW_GAP } from "../sketch/Arrow";
import { Node } from "../sketch/Node";
import { FIT_MARGIN, Paper, PAPER_DEFAULT_HEIGHT, PAPER_DEFAULT_WIDTH } from "../sketch/Paper";
import { Sketch } from "../sketch/Sketch";
import { mount, stubReducedMotion, type Harness } from "./helpers";

/** An svg probe that records the context it was created with (to reach `ctx.paper`). */
const svgProbed: { ctx: RenderContext | null } = { ctx: null };
const SvgProbe = defineComponent({
  name: "SvgProbe",
  props: z.object({}),
  description: "test probe",
  component: {
    kind: "svg",
    create(ctx) {
      svgProbed.ctx = ctx;
      return document.createElementNS("http://www.w3.org/2000/svg", "g");
    },
    update() {},
    dispose() {},
  },
});

const lib = createLibrary({
  components: [Paper, Node, Arrow, Sketch, Badge, Note, Figure, Box, SvgProbe],
  root: "Paper",
});

let h: Harness;
afterEach(() => {
  h?.dispose();
  vi.restoreAllMocks();
  // @ts-expect-error reset the stub between tests
  delete window.matchMedia;
});

/** The Netflix "press play" request map: 5 Nodes, 4 Arrows. */
const boxes = {
  tv: { x: 20, y: 100, w: 110, h: 34 },
  api: { x: 180, y: 30, w: 120, h: 34 },
  auth: { x: 180, y: 170, w: 110, h: 34 },
  cache: { x: 350, y: 30, w: 110, h: 34 },
  cdn: { x: 350, y: 170, w: 110, h: 40 },
};
const netflix = [
  'root = Paper("request map", "What happens when you press play", [tv, api, auth, cache, cdn, a1, a2, a3, a4], { width: 480, height: 240 })',
  'tv = Node("Your TV", [20, 100])',
  'api = Node("API gateway", [180, 30], [120, 34], "mint")',
  'auth = Node("Auth", [180, 170], [110, 34], "peach")',
  'cache = Node("Cache", [350, 30], [110, 34], "lilac")',
  'cdn = Node("Open Connect CDN", [350, 170], [110, 40], "lemon")',
  "a1 = Arrow(tv, api)",
  "a2 = Arrow(tv, auth)",
  "a3 = Arrow(api, cache)",
  "a4 = Arrow(auth, cdn)",
].join("\n");

const arrows = () => [...h.container.querySelectorAll<SVGGElement>(".oui3-arrow")];
const visibleArrows = () => arrows().filter((g) => g.getAttribute("display") !== "none");

/** The shaft's start and end points, read from its path `d` ("M x y … x y"). */
function endsOf(g: SVGGElement): [[number, number], [number, number]] {
  const d = g.querySelector(".oui3-arrow-line")!.getAttribute("d")!;
  const nums = d.match(/-?\d+(\.\d+)?/g)!.map(Number);
  return [
    [nums[0]!, nums[1]!],
    [nums[nums.length - 2]!, nums[nums.length - 1]!],
  ];
}

/** True when (x, y) is on the box's outline (±0.5 units). */
function onEdge([x, y]: [number, number], b: { x: number; y: number; w: number; h: number }) {
  const tol = 0.5;
  const inX = x >= b.x - tol && x <= b.x + b.w + tol;
  const inY = y >= b.y - tol && y <= b.y + b.h + tol;
  const onVertical = (Math.abs(x - b.x) <= tol || Math.abs(x - (b.x + b.w)) <= tol) && inY;
  const onHorizontal = (Math.abs(y - b.y) <= tol || Math.abs(y - (b.y + b.h)) <= tol) && inX;
  return onVertical || onHorizontal;
}

describe("Paper sketch diagrams", () => {
  it("renders the Netflix request map: 5 boxes, 4 arrows meeting the Node edges", () => {
    h = mount(lib);
    h.update(netflix);
    expect(h.container.querySelectorAll(".oui3-node-box")).toHaveLength(5);
    expect(h.container.querySelectorAll(".oui3-arrow-line")).toHaveLength(4);
    expect(visibleArrows()).toHaveLength(4);
    expect(h.container.querySelector(".oui3-paper svg")!.getAttribute("viewBox")).toBe(
      "0 0 480 240",
    );

    const pairs: [keyof typeof boxes, keyof typeof boxes][] = [
      ["tv", "api"],
      ["tv", "auth"],
      ["api", "cache"],
      ["auth", "cdn"],
    ];
    arrows().forEach((g, i) => {
      const [from, to] = pairs[i]!;
      const [a, b] = endsOf(g);
      const len = Math.hypot(b[0] - a[0], b[1] - a[1]);
      const ux = (b[0] - a[0]) / len;
      const uy = (b[1] - a[1]) / len;
      // Each end stops ARROW_GAP (6) units short of the box: stepping back by the gap lands on
      // the box's edge.
      expect(onEdge([a[0] - ux * ARROW_GAP, a[1] - uy * ARROW_GAP], boxes[from])).toBe(true);
      expect(onEdge([b[0] + ux * ARROW_GAP, b[1] + uy * ARROW_GAP], boxes[to])).toBe(true);
    });
  });

  it("draws Nodes as tinted wobbly boxes with centred hand text", () => {
    h = mount(lib);
    h.update(netflix);
    const api = h.container.querySelectorAll(".oui3-node")[1]!;
    expect(api.classList.contains("oui3-tone-mint")).toBe(true);
    const box = api.querySelector(".oui3-node-box")!;
    expect(box.getAttribute("fill-opacity")).toBe("0.25");
    expect(box.getAttribute("stroke-width")).toBe("2");
    const text = api.querySelector("text")!;
    expect(text.textContent).toBe("API gateway");
    expect(text.getAttribute("text-anchor")).toBe("middle");
    expect(Number(text.getAttribute("x"))).toBe(240);
    // The wobble is seeded by the componentId: re-rendering gives the same path.
    const d = box.getAttribute("d");
    h.update(netflix + "\n");
    expect(box.getAttribute("d")).toBe(d);
    // Long text wraps onto two lines.
    expect(h.container.querySelectorAll(".oui3-node")[4]!.querySelectorAll("tspan")).toHaveLength(
      2,
    );
  });

  it("hides an Arrow whose Node arrives later, then draws it (Review Focus 3)", () => {
    h = mount(lib);
    // Mid-stream, `cache` is not defined yet (lang-core leaves out the Arrow that needs it).
    const early = netflix.replace(/^cache = .*$/m, "");
    expect(() => h.update(early, true)).not.toThrow();
    expect(visibleArrows()).toHaveLength(3);
    h.update(netflix, false);
    expect(visibleArrows()).toHaveLength(4);

    // An Arrow that is mounted while its Node is not on the Paper stays hidden.
    const program = (children: string) =>
      `root = Paper("t", "h", [${children}])\nx = Node("x", [10, 10])\ny = Node("y", [200, 10])\nxy = Arrow(x, y)`;
    h.update(program("x, xy"));
    expect(arrows()).toHaveLength(1);
    expect(visibleArrows()).toHaveLength(0);
    const g = arrows()[0];
    h.update(program("x, xy, y"));
    expect(visibleArrows()).toHaveLength(1);
    expect(arrows()[0]).toBe(g);
    // Removing the Node by an edit hides the Arrow again.
    h.update(program("x, xy"));
    expect(visibleArrows()).toHaveLength(0);
  });

  it("re-routes an Arrow in place when a Node moves", () => {
    h = mount(lib);
    h.update(netflix);
    const before = arrows();
    const line = before[2]!.querySelector(".oui3-arrow-line")!;
    const d = line.getAttribute("d");
    h.update(netflix.replace('"Cache", [350, 30]', '"Cache", [350, 90]'));
    const after = arrows();
    expect(after).toHaveLength(4);
    after.forEach((g, i) => expect(g).toBe(before[i]));
    expect(after[2]!.querySelector(".oui3-arrow-line")).toBe(line);
    expect(line.getAttribute("d")).not.toBe(d);
    const [, b] = endsOf(after[2]!);
    const [a] = endsOf(after[2]!);
    const len = Math.hypot(b[0] - a[0], b[1] - a[1]);
    const end: [number, number] = [
      b[0] + ((b[0] - a[0]) / len) * ARROW_GAP,
      b[1] + ((b[1] - a[1]) / len) * ARROW_GAP,
    ];
    expect(onEdge(end, { x: 350, y: 90, w: 110, h: 34 })).toBe(true);
  });

  it("draws an Arrow in with a dash offset, or at once with reduced motion", () => {
    h = mount(lib);
    h.update(netflix);
    // No frames have run: the line is still fully dashed away.
    const line = arrows()[0]!.querySelector(".oui3-arrow-line")!;
    expect(line.getAttribute("stroke-dasharray")).toBeTruthy();
    h.dispose();

    stubReducedMotion(true);
    h = mount(lib);
    h.update(netflix);
    const still = arrows()[0]!.querySelector(".oui3-arrow-line")!;
    expect(still.getAttribute("stroke-dasharray")).toBeNull();
  });

  it("draws Sketch text in the hand font at its point", () => {
    h = mount(lib);
    h.update('root = Paper("t", "h", [s])\ns = Sketch("user taps play", [30, 200], 20)');
    const text = h.container.querySelector<SVGTextElement>(".oui3-sketch-text")!;
    expect(text.textContent).toBe("user taps play");
    expect(text.getAttribute("x")).toBe("30");
    expect(text.getAttribute("y")).toBe("200");
    expect(text.getAttribute("font-size")).toBe("20");
  });

  it("places a Badge at [8, 0] at toPercent([8, 0]) in the overlay", () => {
    h = mount(lib);
    h.update('root = Paper("t", "h", [p, b])\np = SvgProbe()\nb = Badge(1, [8, 0])');
    const paper = svgProbed.ctx!.paper!;
    const badge = h.container.querySelector<HTMLElement>(".oui3-paper-overlay > .oui3-badge")!;
    expect(badge).not.toBeNull();
    expect(badge.textContent).toBe("1");
    const { left, top } = paper.toPercent([8, 0]);
    expect(left).toBe("2%");
    expect(badge.style.left).toBe(left);
    expect(badge.style.top).toBe(top);
    expect(badge.style.position).toBe("absolute");
  });

  it("re-places a Note on the Paper when the Paper is resized", () => {
    h = mount(lib);
    const program = (w: number) =>
      `root = Paper("t", "h", [n], { width: ${w} })\nn = Note("tip", [100, 110], "mint")`;
    h.update(program(400));
    const note = h.container.querySelector<HTMLElement>(".oui3-paper-overlay > .oui3-note")!;
    expect(note.style.left).toBe("25%");
    expect(note.style.top).toBe("50%");
    h.update(program(200));
    expect(note.style.left).toBe("50%");
  });

  it("flows a Figure inside a Paper (no at) below the drawing", () => {
    h = mount(lib);
    h.update(
      'root = Paper("t", "h", [n, f])\nn = Node("a", [10, 10])\nf = Figure("3D", [Box([1, 1, 1])])',
    );
    const drawing = h.container.querySelector(".oui3-paper-drawing")!;
    const figure = h.container.querySelector(".oui3-figure")!;
    expect(figure.parentElement!.classList.contains("oui3-paper-flow")).toBe(true);
    expect(drawing.contains(figure)).toBe(false);
    // The flow area comes after the drawing.
    expect(drawing.compareDocumentPosition(figure) & window.Node.DOCUMENT_POSITION_FOLLOWING).toBe(
      window.Node.DOCUMENT_POSITION_FOLLOWING,
    );
  });

  // ── Growing to fit: an SVG clips anything past its viewBox, so the Paper grows instead ──
  it("grows the drawing so a Sketch placed below the requested height is not cut off", () => {
    h = mount(lib);
    // The leaf sample's caption: baseline at y = 224 on a default 220-tall Paper.
    h.update(
      'root = Paper("t", "h", [s])\ns = Sketch("chlorophyll catches the light", [40, 224], 15)',
    );
    const svg = h.container.querySelector(".oui3-paper svg")!;
    const [, , w, ht] = svg.getAttribute("viewBox")!.split(" ").map(Number);
    expect(w).toBe(PAPER_DEFAULT_WIDTH); // the text fits the width, so the width stays as asked
    // bottom = 224 + 0.3 × 15 = 228.5, plus the margin, rounded up
    expect(ht).toBe(Math.ceil(228.5 + FIT_MARGIN));
  });

  it("grows for a Node past the right edge, and shrinks back when it moves inside", () => {
    h = mount(lib);
    const program = (x: number) => `root = Paper("t", "h", [n])\nn = Node("far", [${x}, 20])`;
    h.update(program(350)); // default size 110 wide, so the box reaches x = 460
    const viewBox = () => h.container.querySelector(".oui3-paper svg")!.getAttribute("viewBox");
    expect(viewBox()).toBe(`0 0 ${460 + FIT_MARGIN} ${PAPER_DEFAULT_HEIGHT}`);
    h.update(program(20));
    expect(viewBox()).toBe(`0 0 ${PAPER_DEFAULT_WIDTH} ${PAPER_DEFAULT_HEIGHT}`);
  });

  it("never shrinks below the requested size, and keeps the grown size across updates", () => {
    h = mount(lib);
    const program =
      'root = Paper("t", "h", [s], { width: 500, height: 300 })\ns = Sketch("hi", [10, 290], 20)';
    h.update(program);
    const viewBox = () => h.container.querySelector(".oui3-paper svg")!.getAttribute("viewBox");
    const grown = viewBox();
    expect(grown).toBe(`0 0 500 ${Math.ceil(290 + 0.3 * 20 + FIT_MARGIN)}`);
    // Re-rendering must not flip back to 300 and grow again: watch every viewBox write.
    const svg = h.container.querySelector(".oui3-paper svg")!;
    const writes = vi.spyOn(svg, "setAttribute");
    h.update(program);
    h.update(program.replace('"hi"', '"hi!"'));
    expect(viewBox()).toBe(grown);
    expect(writes.mock.calls.filter(([name]) => name === "viewBox")).toHaveLength(0);
  });

  it("re-places Badges in percent when the drawing grows", () => {
    h = mount(lib);
    h.update(
      'root = Paper("t", "h", [b, s])\nb = Badge(1, [200, 110])\ns = Sketch("low", [10, 252], 20)',
    );
    const badge = h.container.querySelector<HTMLElement>(".oui3-paper-overlay > .oui3-badge")!;
    const height = Math.ceil(252 + 0.3 * 20 + FIT_MARGIN);
    expect(badge.style.top).toBe(`${+((110 / height) * 100).toFixed(4)}%`);
  });

  it("never throws on nonsense values", () => {
    h = mount(lib);
    const warn = vi.spyOn(console, "warn").mockImplementation(() => {});
    expect(() =>
      h.update(
        'root = Paper("t", "h", [a, ab, s], { width: "wide" })\na = Node("a", [10, 10], [-5, "x"], "neon")\nab = Arrow(a, [1])\ns = Sketch("s", [1, 2], -3)',
      ),
    ).not.toThrow();
    expect(h.container.querySelectorAll(".oui3-node-box")).toHaveLength(1);
    expect(visibleArrows()).toHaveLength(0);
    expect(warn).toHaveBeenCalled();
  });
});
