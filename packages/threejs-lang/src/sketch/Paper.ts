/**
 * Paper: a sheet of warm grid paper, home of the 2D sketch diagrams (Clicky's "request map" and
 * "3 input helpers" lessons: hand-drawn boxes joined by arrows, numbered badges).
 *
 * Where it sits: Paper is an "html" component (a block in the page layout, or floated inside a
 * Figure). Its children are mostly "svg" components (Node, Arrow, Sketch) drawn into its SVG,
 * plus "html" ones (Badge, Note, Photo, even a whole Figure) placed in or below the drawing.
 * Children reach the Paper through `ctx.paper`, the PaperHandle set by `childContext`.
 *
 * ── Paper units and the SVG viewBox ──────────────────────────────────────────────────────
 * An SVG `viewBox="0 0 400 220"` says: "inside this picture, the coordinates run from (0, 0) at
 * the top-left to (400, 220) at the bottom-right", whatever size the picture ends up on screen.
 * The browser scales those *user units* to fit the element's real width. So a model can write
 * `Node("API", [40, 60])` without knowing whether the chat column is 320 or 900 pixels wide; we
 * call these units *Paper units*. `width: 100%` plus `preserveAspectRatio="xMidYMid meet"` makes
 * the drawing fill the column and keep its shape.
 *
 * ── Layout of the element ────────────────────────────────────────────────────────────────
 *
 *   div.oui3-paper
 *     div.oui3-paper-title     the small top bar ("request map"), when `title` is given
 *     div.oui3-paper-heading   the big hand-drawn heading, when `heading` is given
 *     div.oui3-paper-drawing   position: relative; exactly the drawing's box
 *       svg                    viewBox in Paper units; children's SVG goes in its <g>
 *       div.oui3-paper-overlay position: absolute; inset: 0 — the same box as the svg
 *     div.oui3-paper-flow      ordinary flow below the drawing
 *
 * HTML children are first appended to the flow area (the reconciler's `host.html`), so a Figure
 * or Photo with no position simply flows below the drawing. A child that has an `at` (Badge,
 * Note) moves itself into the overlay with `positionOnPaper`, and is placed there with CSS
 * percentages (`toPercent`), so it stays glued to the drawing as it scales.
 *
 * ── Growing to fit ───────────────────────────────────────────────────────────────────────
 * An SVG clips whatever falls outside its viewBox. Models often place a caption a little past
 * the size they asked for (a Sketch at y = 224 on a 220-tall Paper), and clipping it would hide
 * half the text. So each svg child reports the box it covers with `paper.setExtent(...)`, and
 * the drawing becomes
 *
 *   width  = max(requested width,  rightmost edge  + FIT_MARGIN)
 *   height = max(requested height, bottom-most edge + FIT_MARGIN)
 *
 * It only ever grows past the requested size, never shrinks below it, and it shrinks back when
 * the child that pushed it out moves or goes away. Everything placed in percent (Badges, Notes)
 * re-places itself through `changed()` when the size moves.
 */
import { z } from "zod/v4";
import { defineComponent, type ThreeComponent } from "../library";
import type { RenderContext } from "../reconciler/context";
import { readNumber, readOptions, warnInvalid } from "../scene/parts/common";

const SVG_NS = "http://www.w3.org/2000/svg";

/** A Node's box in Paper units (top-left corner and size). */
export interface PaperBox {
  x: number;
  y: number;
  w: number;
  h: number;
}

/** What a Paper offers the components inside it (via `ctx.paper`). */
export interface PaperHandle {
  svg: SVGSVGElement;
  /** Node boxes by the Node's statementId and componentId; Arrows look their ends up here. */
  nodes: Map<string, PaperBox>;
  /** A Paper-unit point as CSS percentages of the drawing box (for absolutely placed HTML). */
  toPercent(at: [number, number]): { left: string; top: string };
  /** Tell subscribers something moved (a Node's box, the Paper's size). */
  changed(): void;
  /** Be told when something moved; returns unsubscribe. */
  subscribe(fn: () => void): () => void;
  /**
   * Report how much of the drawing a child covers, in Paper units (`null` when it goes away).
   * `owner` is any object unique to the child, usually its instance. The Paper grows its
   * drawing to fit every reported box (see "Growing to fit" above), so a Sketch written at
   * y = 224 on a 220-tall Paper is shown, not cut off by the SVG's edge.
   */
  setExtent(owner: object, box: PaperBox | null): void;
}

export const paperOptionsSchema = z.object({
  /** Drawing width in Paper units (default 400). */
  width: z.number().optional(),
  /** Drawing height in Paper units (default 220). */
  height: z.number().optional(),
});

const paperProps = z.object({
  /** The small top bar, e.g. "request map". */
  title: z.string().optional(),
  /** The big hand-drawn heading. */
  heading: z.string().optional(),
  children: z.array(z.any()),
  options: paperOptionsSchema.optional(),
});
type PaperProps = z.infer<typeof paperProps>;

export const PAPER_DEFAULT_WIDTH = 400;
export const PAPER_DEFAULT_HEIGHT = 220;
/** Room left past the furthest child when the drawing grows to fit, in Paper units. */
export const FIT_MARGIN = 8;

interface PaperInstance {
  el: HTMLElement;
  titleEl: HTMLElement;
  headingEl: HTMLElement;
  svg: SVGSVGElement;
  layer: SVGGElement;
  overlay: HTMLElement;
  flow: HTMLElement;
  /** The size the program asked for (options.width / height, or the defaults). */
  requestedWidth: number;
  requestedHeight: number;
  /** The size actually drawn: the requested one, grown to fit the children (see fit()). */
  width: number;
  height: number;
  /** The box each svg child covers, keyed by the child's own instance. */
  extents: Map<object, PaperBox>;
  handle: PaperHandle;
  listeners: Set<() => void>;
}

/** The overlay and flow area of each handle, for `positionOnPaper` (kept off the handle). */
const zones = new WeakMap<PaperHandle, { overlay: HTMLElement; flow: HTMLElement }>();

/**
 * Place an HTML child of a Paper: with `at`, absolutely over the drawing at that Paper point;
 * without, back in the flow area below the drawing. Used by Badge and Note.
 */
export function positionOnPaper(
  paper: PaperHandle,
  el: HTMLElement,
  at: [number, number] | null,
): void {
  const zone = zones.get(paper);
  if (!zone) return;
  if (at) {
    if (el.parentElement !== zone.overlay) zone.overlay.appendChild(el);
    const { left, top } = paper.toPercent(at);
    el.style.position = "absolute";
    el.style.left = left;
    el.style.top = top;
    el.classList.add("oui3-on-paper");
  } else {
    if (el.parentElement === zone.overlay) zone.flow.appendChild(el);
    el.style.position = "";
    el.style.left = "";
    el.style.top = "";
    el.classList.remove("oui3-on-paper");
  }
}

/** A percentage string with a few decimals (no float noise like 2.0000000000000004%). */
const pct = (v: number) => `${+v.toFixed(4)}%`;

const paper: ThreeComponent<PaperProps, PaperInstance> = {
  kind: "html",

  create() {
    const el = document.createElement("div");
    el.className = "oui3-paper oui3-grid-paper";
    const titleEl = document.createElement("div");
    titleEl.className = "oui3-paper-title";
    const headingEl = document.createElement("div");
    headingEl.className = "oui3-paper-heading";
    const drawing = document.createElement("div");
    drawing.className = "oui3-paper-drawing";
    const svg = document.createElementNS(SVG_NS, "svg");
    svg.setAttribute("class", "oui3-paper-svg");
    svg.setAttribute("width", "100%");
    svg.setAttribute("preserveAspectRatio", "xMidYMid meet");
    const layer = document.createElementNS(SVG_NS, "g");
    layer.setAttribute("class", "oui3-paper-layer");
    svg.append(layer);
    const overlay = document.createElement("div");
    overlay.className = "oui3-paper-overlay";
    drawing.append(svg, overlay);
    const flow = document.createElement("div");
    flow.className = "oui3-paper-flow";
    el.append(titleEl, headingEl, drawing, flow);

    const listeners = new Set<() => void>();
    const inst = {
      el,
      titleEl,
      headingEl,
      svg,
      layer,
      overlay,
      flow,
      requestedWidth: PAPER_DEFAULT_WIDTH,
      requestedHeight: PAPER_DEFAULT_HEIGHT,
      width: PAPER_DEFAULT_WIDTH,
      height: PAPER_DEFAULT_HEIGHT,
      extents: new Map(),
      listeners,
    } as Omit<PaperInstance, "handle"> as PaperInstance;
    inst.handle = {
      svg,
      nodes: new Map(),
      toPercent: ([x, y]) => ({
        left: pct((x / inst.width) * 100),
        top: pct((y / inst.height) * 100),
      }),
      changed() {
        // Copy first: a listener may unsubscribe (or subscribe another) while we notify.
        for (const fn of [...listeners]) fn();
      },
      subscribe(fn) {
        listeners.add(fn);
        return () => void listeners.delete(fn);
      },
      setExtent(owner, box) {
        if (box) inst.extents.set(owner, box);
        else inst.extents.delete(owner);
        fit(inst);
      },
    };
    zones.set(inst.handle, { overlay, flow });
    fit(inst, true);
    return inst;
  },

  update(inst, props, ctx) {
    setText(inst.titleEl, props.title);
    setText(inst.headingEl, props.heading);
    const opts = readOptions(paperOptionsSchema, props.options);
    if (opts.invalid) warnInvalid(ctx, "Paper", "options");
    inst.requestedWidth = readSide(ctx, opts.value.width, PAPER_DEFAULT_WIDTH, "width");
    inst.requestedHeight = readSide(ctx, opts.value.height, PAPER_DEFAULT_HEIGHT, "height");
    // The children's extents from the last pass are still known, so this keeps the grown size
    // instead of shrinking to the requested one and growing again on every update.
    fit(inst);
  },

  dispose(inst) {
    inst.listeners.clear();
    inst.handle.nodes.clear();
    inst.extents.clear();
  },

  node: (inst) => inst.el,
  childHost: (inst) => ({ layer: "svg", parent: inst.layer, html: inst.flow }),
  // Children see this Paper, and no outer Figure: they are drawn in 2D here. (A Figure inside the
  // Paper sets its own.)
  childContext: (inst) => ({ paper: inst.handle, figure: null }),
};

/**
 * Size the drawing: the requested size, grown so every child's reported box fits with
 * FIT_MARGIN to spare. Rewrites the viewBox and aspect only when the size changes, then tells
 * subscribers (Badges and Notes are placed in percent of this size, so they must re-place).
 *
 *   requested 400 × 220, a Sketch covering y 209..228  →  drawn 400 × 236
 */
function fit(inst: PaperInstance, force = false) {
  let right = 0;
  let bottom = 0;
  for (const b of inst.extents.values()) {
    right = Math.max(right, b.x + b.w);
    bottom = Math.max(bottom, b.y + b.h);
  }
  const width = Math.max(inst.requestedWidth, Math.ceil(right + FIT_MARGIN));
  const height = Math.max(inst.requestedHeight, Math.ceil(bottom + FIT_MARGIN));
  if (!force && width === inst.width && height === inst.height) return;
  inst.width = width;
  inst.height = height;
  inst.svg.setAttribute("viewBox", `0 0 ${width} ${height}`);
  // Let the browser size the drawing box from the aspect ratio (the svg's own height is auto).
  inst.el.style.setProperty("--oui3-paper-aspect", `${width} / ${height}`);
  // Positions in percent depend on the size: tell Badges and Notes to re-place themselves.
  if (!force) inst.handle.changed();
}

function setText(el: HTMLElement, value: unknown) {
  const text = typeof value === "string" ? value : "";
  if (el.textContent !== text) el.textContent = text;
  el.hidden = !text;
}

/** A drawing side in Paper units: 10..4000, else the default (with a warning). */
function readSide(ctx: RenderContext, value: unknown, fallback: number, what: string): number {
  const r = readNumber(value, fallback, 10, 4000);
  if (r.invalid) warnInvalid(ctx, "Paper", what);
  return r.value;
}

export const Paper = defineComponent({
  name: "Paper",
  props: paperProps,
  description:
    'A sheet of grid paper for 2D sketch diagrams: Paper("small title", "Big heading", [nodes, arrows, badges], { width: 400, height: 220 }). Children use Paper units, (0,0) top-left.',
  component: paper,
});
