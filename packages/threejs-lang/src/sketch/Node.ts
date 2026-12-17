/**
 * Node: a labelled, hand-drawn box in a Paper sketch diagram ("API gateway", "Cache", …).
 *
 *   ╭──────────────╮
 *   │  API gateway │   a wobbly rounded rect, light pastel fill, 2-unit stroke in the tone,
 *   ╰──────────────╯   centred text in the hand font
 *
 * Where it sits: an "svg" component, a <g> in its Paper's drawing. It registers its box in
 * `ctx.paper.nodes` under its statement and component ids, so an `Arrow(api, cache)` can look
 * both ends up and meet their edges, and calls `paper.changed()` whenever the box moves, so
 * those Arrows re-route. Coordinates are Paper units (see Paper.ts); `at` is the box's top-left.
 *
 * Also home to the small readers the other sketch components share (points, tones).
 */
import { z } from "zod/v4";
import { defineComponent, type ThreeComponent } from "../library";
import { tween } from "../loop/tween";
import type { RenderContext } from "../reconciler/context";
import { readNumber, vec2Schema, warnInvalid } from "../scene/parts/common";
import type { PaperBox, PaperHandle } from "./Paper";
import { roundedRectPoints, wobble, type Point } from "./wobble";

export const SVG_NS = "http://www.w3.org/2000/svg";

// ─── Shared schema pieces and lenient readers ───

/** A Paper point `[x, y]`. */
export { vec2Schema };

export const TONES = ["sky", "mint", "peach", "lilac", "lemon", "ink"] as const;
export type Tone = (typeof TONES)[number];
export const toneSchema = z.enum(TONES);

/** A 2-number array, else `null` (missing or invalid; `invalid` says which). */
export function readPoint(value: unknown): { value: Point | null; invalid: boolean } {
  if (value === undefined || value === null) return { value: null, invalid: false };
  if (
    !Array.isArray(value) ||
    value.length < 2 ||
    typeof value[0] !== "number" ||
    typeof value[1] !== "number" ||
    !Number.isFinite(value[0]) ||
    !Number.isFinite(value[1])
  ) {
    return { value: null, invalid: true };
  }
  return { value: [value[0], value[1]], invalid: false };
}

/** A tone name, else `fallback` (with a warning naming the component when it was invalid). */
export function readTone(ctx: RenderContext, component: string, value: unknown, fallback: Tone) {
  if (value === undefined || value === null) return fallback;
  if (typeof value === "string" && (TONES as readonly string[]).includes(value)) {
    return value as Tone;
  }
  warnInvalid(ctx, component, "tone");
  return fallback;
}

/** Set an element's `oui3-tone-*` class, replacing the previous one. */
export function setToneClass(el: Element, tone: Tone) {
  for (const t of TONES) el.classList.toggle(`oui3-tone-${t}`, t === tone);
}

/** The enter fade (opacity 0 → 1) for sketch elements; returns a cancel function. */
export function fadeIn(ctx: RenderContext, el: SVGElement | HTMLElement, ms = 250): () => void {
  el.style.opacity = "0";
  return tween(ctx.loop, {
    from: 0,
    to: 1,
    ms,
    onUpdate: (v) => (el.style.opacity = String(+v.toFixed(3))),
    onDone: () => (el.style.opacity = ""),
  });
}

// ─── Node ───

const nodeProps = z.object({
  text: z.string(),
  /** Top-left corner in Paper units. */
  at: vec2Schema,
  /** `[w, h]` in Paper units (default [110, 34]). */
  size: vec2Schema.optional(),
  tone: toneSchema.optional(),
});
type NodeProps = z.infer<typeof nodeProps>;

export const NODE_DEFAULT_SIZE: readonly [number, number] = [110, 34];
const FONT = 14;
/** A rough average glyph width of the hand font, as a fraction of the font size. */
const GLYPH = 0.5;
const PAD = 8;

interface NodeInstance {
  g: SVGGElement;
  box: SVGPathElement;
  text: SVGTextElement;
  ctx: RenderContext;
  paper: PaperHandle | null;
  /** The box registered in `paper.nodes` (one object, mutated in place). */
  rect: PaperBox;
  /** Ids it is registered under. */
  ids: string[];
  /** The last drawn geometry + text, so an unchanged update does no DOM work. */
  drawnKey: string;
  stopFade: () => void;
}

const node: ThreeComponent<NodeProps, NodeInstance> = {
  kind: "svg",
  create(ctx) {
    const g = document.createElementNS(SVG_NS, "g");
    g.setAttribute("class", "oui3-node");
    const box = document.createElementNS(SVG_NS, "path");
    box.setAttribute("class", "oui3-node-box");
    box.setAttribute("fill-opacity", "0.25");
    box.setAttribute("stroke-width", "2");
    const text = document.createElementNS(SVG_NS, "text");
    text.setAttribute("class", "oui3-node-text");
    text.setAttribute("text-anchor", "middle");
    text.setAttribute("dominant-baseline", "central");
    text.setAttribute("font-size", String(FONT));
    g.append(box, text);
    return {
      g,
      box,
      text,
      ctx,
      paper: ctx.paper,
      rect: { x: 0, y: 0, w: NODE_DEFAULT_SIZE[0], h: NODE_DEFAULT_SIZE[1] },
      ids: [],
      drawnKey: "",
      stopFade: fadeIn(ctx, g),
    };
  },

  update(inst, props, ctx) {
    const at = readPoint(props.at);
    if (at.invalid) warnInvalid(ctx, "Node", "at");
    const [x, y] = at.value ?? [0, 0];
    const size = readNodeSize(ctx, props.size);
    const tone = readTone(ctx, "Node", props.tone, "sky");
    setToneClass(inst.g, tone);
    const label = typeof props.text === "string" ? props.text : "";

    const r = inst.rect;
    const moved = r.x !== x || r.y !== y || r.w !== size[0] || r.h !== size[1];
    Object.assign(r, { x, y, w: size[0], h: size[1] });

    const key = `${x},${y},${size[0]},${size[1]}|${label}`;
    if (key !== inst.drawnKey) {
      inst.drawnKey = key;
      const seed = ctx.element?.componentId ?? "node";
      inst.box.setAttribute("d", wobble(roundedRectPoints(x, y, r.w, r.h, 8), seed));
      drawLabel(inst.text, label, x + r.w / 2, y + r.h / 2, r.w);
    }

    // (Re)register under this element's ids: they only change if the program renames it.
    const ids = [...new Set([ctx.element?.statementId, ctx.element?.componentId])].filter(
      (id): id is string => !!id,
    );
    const idsChanged = ids.join("\n") !== inst.ids.join("\n");
    if (idsChanged) unregister(inst);
    if (inst.paper) for (const id of ids) inst.paper.nodes.set(id, r);
    inst.ids = ids;
    // Tell the Paper how far this box reaches, so the drawing grows to show all of it.
    inst.paper?.setExtent(inst, { ...r });
    if ((moved || idsChanged) && inst.paper) inst.paper.changed();
  },

  dispose(inst) {
    inst.stopFade();
    unregister(inst);
    inst.paper?.setExtent(inst, null);
    inst.paper?.changed();
  },

  node: (inst) => inst.g,
};

/** Remove our box from the Paper's map (only entries still pointing at our box). */
function unregister(inst: NodeInstance) {
  if (!inst.paper) return;
  for (const id of inst.ids) {
    if (inst.paper.nodes.get(id) === inst.rect) inst.paper.nodes.delete(id);
  }
  inst.ids = [];
}

function readNodeSize(ctx: RenderContext, value: unknown): [number, number] {
  if (value === undefined || value === null) return [...NODE_DEFAULT_SIZE];
  const valid = Array.isArray(value) && value.length === 2;
  const w = readNumber(valid ? value[0] : undefined, NODE_DEFAULT_SIZE[0], 4, 4000);
  const h = readNumber(valid ? value[1] : undefined, NODE_DEFAULT_SIZE[1], 4, 4000);
  if (!valid || w.invalid || h.invalid) warnInvalid(ctx, "Node", "size");
  return [w.value, h.value];
}

/**
 * Centre `label` at (cx, cy). Text too wide for the box is split at the space nearest its middle
 * into two lines (SVG text doesn't wrap by itself). Widths are estimated from the character
 * count, since measuring text needs layout the drawing may not have yet.
 */
function drawLabel(el: SVGTextElement, label: string, cx: number, cy: number, w: number) {
  el.replaceChildren();
  el.setAttribute("x", String(cx));
  el.setAttribute("y", String(cy));
  const fits = label.length * FONT * GLYPH <= w - PAD * 2;
  const lines = fits ? [label] : splitInTwo(label);
  lines.forEach((line, i) => {
    const span = document.createElementNS(SVG_NS, "tspan");
    span.setAttribute("x", String(cx));
    // Two lines sit half a line above and below the centre.
    const offset = lines.length === 1 ? 0 : (i - 0.5) * 1.1;
    span.setAttribute("dy", i === 0 ? `${offset}em` : "1.1em");
    span.textContent = line;
    el.append(span);
  });
}

function splitInTwo(label: string): string[] {
  const mid = label.length / 2;
  let best = -1;
  for (let i = 0; i < label.length; i++) {
    if (label[i] === " " && (best < 0 || Math.abs(i - mid) < Math.abs(best - mid))) best = i;
  }
  if (best < 0) return [label];
  return [label.slice(0, best), label.slice(best + 1)];
}

export const Node = defineComponent({
  name: "Node",
  props: nodeProps,
  description:
    'A hand-drawn labelled box in a Paper diagram: Node("API", [x, y] top-left, [w, h] = [110, 34], tone = "sky"|"mint"|"peach"|"lilac"|"lemon"|"ink"). Join Nodes with Arrow.',
  component: node,
});
