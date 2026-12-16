/**
 * Arrow: a hand-drawn line with an open "V" head, joining two points or two Nodes of a Paper
 * sketch diagram (`Arrow(api, cache)`).
 *
 * Where it sits: an "svg" component, a <g> in its Paper's drawing. When an end is a Node
 * reference it looks the Node's box up in `ctx.paper.nodes` and subscribes to the Paper, so it
 * re-routes (in place, the same elements) whenever a Node moves, appears or goes away. An end
 * whose Node isn't there yet (a forward reference mid-stream, or deleted by an edit) hides the
 * Arrow; it draws itself in once both ends exist.
 *
 * ── Where the line meets a box ───────────────────────────────────────────────────────────
 * We aim along the line between the two box centres. Walking from a box's centre along that
 * direction (dx, dy), we leave the box when we cross either its left/right side (after
 * half-width / |dx| of the way) or its top/bottom (after half-height / |dy|), whichever comes
 * first. So the exit point is centre + direction · min(hw / |dx|, hh / |dy|). We then step a
 * further 6 units out, so the line stops just short of the box, like a hand-drawn arrow.
 *
 * ── Drawing itself in ─────────────────────────────────────────────────────────────────────
 * SVG strokes can be dashed. A dash pattern of "L L" (a dash as long as the line, then a gap as
 * long) shows the whole line at offset 0 and none of it at offset L. Tweening
 * `stroke-dashoffset` from L to 0 over 300 ms therefore draws the line from its start to its end.
 * With reduced motion, the tween jumps straight to the end.
 */
import { isElementNode } from "@openuidev/lang-core";
import { z } from "zod/v4";
import { defineComponent, type ThreeComponent } from "../library";
import { tween } from "../loop/tween";
import type { RenderContext } from "../reconciler/context";
import { warnInvalid } from "../scene/parts/common";
import { readPoint, readTone, setToneClass, SVG_NS, toneSchema, vec2Schema } from "./Node";
import type { PaperBox, PaperHandle } from "./Paper";
import { wobble, type Point } from "./wobble";

const endSchema = z.union([vec2Schema, z.any()]);

const arrowProps = z.object({
  /** A point `[x, y]` or a Node reference. */
  from: endSchema,
  /** A point `[x, y]` or a Node reference. */
  to: endSchema,
  tone: toneSchema.optional(),
});
type ArrowProps = z.infer<typeof arrowProps>;

/** Gap between an arrow's end and a Node's edge, in Paper units. */
export const ARROW_GAP = 6;
const HEAD_LENGTH = 9;
const HEAD_HALF_WIDTH = 5;
const DRAW_MS = 300;

/** An end: a fixed point, a Node id, or nothing usable. */
type End = { point: Point } | { id: string } | null;

interface ArrowInstance {
  g: SVGGElement;
  line: SVGPathElement;
  head: SVGPathElement;
  ctx: RenderContext;
  paper: PaperHandle | null;
  from: End;
  to: End;
  /** 0..1 progress of the draw-in; 1 once drawn. */
  drawn: number;
  shown: boolean;
  unsubscribe: () => void;
  stopDraw: () => void;
}

const arrow: ThreeComponent<ArrowProps, ArrowInstance> = {
  kind: "svg",
  create(ctx) {
    const g = document.createElementNS(SVG_NS, "g");
    g.setAttribute("class", "oui3-arrow");
    g.setAttribute("display", "none");
    const line = document.createElementNS(SVG_NS, "path");
    line.setAttribute("class", "oui3-arrow-line");
    const head = document.createElementNS(SVG_NS, "path");
    head.setAttribute("class", "oui3-arrow-head");
    for (const p of [line, head]) {
      p.setAttribute("fill", "none");
      p.setAttribute("stroke-width", "2");
      p.setAttribute("stroke-linecap", "round");
      p.setAttribute("stroke-linejoin", "round");
    }
    g.append(line, head);
    const inst: ArrowInstance = {
      g,
      line,
      head,
      ctx,
      paper: ctx.paper,
      from: null,
      to: null,
      drawn: 0,
      shown: false,
      unsubscribe: () => {},
      stopDraw: () => {},
    };
    // Nodes moving, arriving or leaving: route again.
    if (ctx.paper) inst.unsubscribe = ctx.paper.subscribe(() => route(inst));
    return inst;
  },

  update(inst, props, ctx) {
    inst.from = readEnd(ctx, props.from);
    inst.to = readEnd(ctx, props.to);
    setToneClass(inst.g, readTone(ctx, "Arrow", props.tone, "ink"));
    route(inst);
  },

  dispose(inst) {
    inst.unsubscribe();
    inst.stopDraw();
  },

  node: (inst) => inst.g,
};

function readEnd(ctx: RenderContext, value: unknown): End {
  if (isElementNode(value)) {
    const id = value.statementId ?? value.componentId;
    return id ? { id } : null;
  }
  if (typeof value === "string") return value ? { id: value } : null;
  const p = readPoint(value);
  if (p.invalid) warnInvalid(ctx, "Arrow", "from/to");
  return p.value ? { point: p.value } : null;
}

/** The centre of a box. */
const centre = (b: PaperBox): Point => [b.x + b.w / 2, b.y + b.h / 2];

/**
 * Where the ray from the box centre in direction (ux, uy) (a unit vector) leaves the box, then
 * `gap` units further along. See the header comment.
 */
export function edgePoint(box: PaperBox, ux: number, uy: number, gap: number): Point {
  const [cx, cy] = centre(box);
  const tx = ux === 0 ? Infinity : box.w / 2 / Math.abs(ux);
  const ty = uy === 0 ? Infinity : box.h / 2 / Math.abs(uy);
  const t = Math.min(tx, ty) + gap;
  return [cx + ux * t, cy + uy * t];
}

/** Compute both ends from the current props and Node boxes, and draw (or hide). */
function route(inst: ArrowInstance) {
  const ends = resolveEnds(inst);
  if (!ends) {
    hide(inst);
    return;
  }
  const [a, b] = ends;
  const len = Math.hypot(b[0] - a[0], b[1] - a[1]);
  if (!(len > 0.5)) {
    // The boxes overlap (or touch): there is no line to draw between them.
    hide(inst);
    return;
  }
  const seed = inst.ctx.element?.componentId ?? "arrow";
  inst.line.setAttribute("d", wobble([a, b], seed));
  inst.line.dataset.length = String(len);

  // The open "V": two short strokes back from the tip, either side of the line.
  const ux = (b[0] - a[0]) / len;
  const uy = (b[1] - a[1]) / len;
  const bx = b[0] - ux * HEAD_LENGTH;
  const by = b[1] - uy * HEAD_LENGTH;
  const nx = -uy * HEAD_HALF_WIDTH;
  const ny = ux * HEAD_HALF_WIDTH;
  inst.head.setAttribute("d", wobble([[bx + nx, by + ny], b, [bx - nx, by - ny]], seed, 0));

  inst.g.removeAttribute("display");
  if (!inst.shown) {
    inst.shown = true;
    inst.drawn = 0;
    inst.stopDraw();
    inst.stopDraw = tween(inst.ctx.loop, {
      from: 0,
      to: 1,
      ms: DRAW_MS,
      onUpdate: (v) => {
        inst.drawn = v;
        applyDraw(inst);
      },
    });
  }
  applyDraw(inst);
  inst.ctx.loop.invalidate();
}

function resolveEnds(inst: ArrowInstance): [Point, Point] | null {
  const { from, to, paper } = inst;
  if (!from || !to) return null;
  const boxOf = (end: End) => (end && "id" in end ? paper?.nodes.get(end.id) : undefined);
  const fromBox = boxOf(from);
  const toBox = boxOf(to);
  if ("id" in from && !fromBox) return null;
  if ("id" in to && !toBox) return null;
  // Aim centre to centre (a point's "centre" is itself).
  const ca = fromBox ? centre(fromBox) : (from as { point: Point }).point;
  const cb = toBox ? centre(toBox) : (to as { point: Point }).point;
  const len = Math.hypot(cb[0] - ca[0], cb[1] - ca[1]);
  if (!(len > 0)) return null;
  const ux = (cb[0] - ca[0]) / len;
  const uy = (cb[1] - ca[1]) / len;
  const a = fromBox ? edgePoint(fromBox, ux, uy, ARROW_GAP) : ca;
  const b = toBox ? edgePoint(toBox, -ux, -uy, ARROW_GAP) : cb;
  return [a, b];
}

/** Apply the draw-in progress: the dash offset of the line, then the head once it's there. */
function applyDraw(inst: ArrowInstance) {
  if (inst.drawn >= 1) {
    inst.line.removeAttribute("stroke-dasharray");
    inst.line.removeAttribute("stroke-dashoffset");
    inst.head.removeAttribute("opacity");
    return;
  }
  // The wobble makes the path a little longer than the straight distance: pad the dash.
  const L = Number(inst.line.dataset.length) * 1.05 + 1;
  inst.line.setAttribute("stroke-dasharray", `${L} ${L}`);
  inst.line.setAttribute("stroke-dashoffset", String(+(L * (1 - inst.drawn)).toFixed(2)));
  inst.head.setAttribute("opacity", inst.drawn > 0.85 ? "1" : "0");
}

function hide(inst: ArrowInstance) {
  inst.g.setAttribute("display", "none");
  // Draw in again when it reappears.
  inst.shown = false;
  inst.stopDraw();
}

export const Arrow = defineComponent({
  name: "Arrow",
  props: arrowProps,
  description:
    'A hand-drawn arrow in a Paper diagram: Arrow(fromNode, toNode, tone = "ink"). Each end is a Node or a point [x, y]; it meets the Nodes\' edges.',
  component: arrow,
});
