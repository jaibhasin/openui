/**
 * Sketch: free hand-drawn text in a Paper diagram ("user taps play", a step caption, a note
 * beside an arrow).
 *
 * Where it sits: an "svg" component, a <text> in its Paper's drawing. `at` is the start of the
 * first line's baseline, in Paper units (see Paper.ts); `size` is the font size in Paper units,
 * so the text scales with the drawing. A "\n" in the text starts a new line. It fades in on
 * enter, like Nodes.
 */
import { z } from "zod/v4";
import { defineComponent, type ThreeComponent } from "../library";
import { readNumber, warnInvalid } from "../scene/parts/common";
import { fadeIn, readPoint, SVG_NS, vec2Schema } from "./Node";
import type { PaperBox, PaperHandle } from "./Paper";

const sketchProps = z.object({
  text: z.string(),
  /** Where the text starts (its baseline's left end), in Paper units. */
  at: vec2Schema,
  /** Font size in Paper units (default 17). */
  size: z.number().optional(),
});
type SketchProps = z.infer<typeof sketchProps>;

export const SKETCH_DEFAULT_SIZE = 17;

interface SketchInstance {
  text: SVGTextElement;
  drawnKey: string;
  stopFade: () => void;
  paper: PaperHandle | null;
}

/** Line height, as a multiple of the font size (matches the tspans' `dy="1.2em"`). */
const LINE_HEIGHT = 1.2;
/** Average glyph width of the hand font, as a multiple of the font size (a safe estimate). */
const GLYPH_WIDTH = 0.5;

/**
 * The box a Sketch's text covers, in Paper units, estimated from its size and line lengths
 * (no layout measurement, so it works the same in tests and in every browser).
 *
 *   at = [40, 224], size 15, one 29-character line
 *     top    = 224 - 15        = 209   (the first baseline minus one font size of ascent)
 *     bottom = 224 + 0.3 × 15  = 228.5 (room for descenders under the last baseline)
 *     width  = 29 × 0.55 × 15  ≈ 239
 */
export function sketchExtent(x: number, y: number, size: number, label: string): PaperBox {
  const lines = label.split("\n");
  const longest = Math.max(0, ...lines.map((l) => l.length));
  const top = y - size;
  const bottom = y + (lines.length - 1) * LINE_HEIGHT * size + 0.3 * size;
  return { x, y: top, w: longest * GLYPH_WIDTH * size, h: bottom - top };
}

const sketch: ThreeComponent<SketchProps, SketchInstance> = {
  kind: "svg",
  create(ctx) {
    const text = document.createElementNS(SVG_NS, "text");
    text.setAttribute("class", "oui3-sketch-text");
    return { text, drawnKey: "", stopFade: fadeIn(ctx, text), paper: ctx.paper };
  },
  update(inst, props, ctx) {
    const at = readPoint(props.at);
    if (at.invalid) warnInvalid(ctx, "Sketch", "at");
    const [x, y] = at.value ?? [0, SKETCH_DEFAULT_SIZE];
    const size = readNumber(props.size, SKETCH_DEFAULT_SIZE, 4, 400);
    if (size.invalid) warnInvalid(ctx, "Sketch", "size");
    const label = typeof props.text === "string" ? props.text : "";
    const key = `${x},${y},${size.value}|${label}`;
    if (key === inst.drawnKey) return;
    inst.drawnKey = key;
    // Tell the Paper how far the text reaches, so the drawing grows instead of cutting it off.
    inst.paper?.setExtent(inst, sketchExtent(x, y, size.value, label));
    const el = inst.text;
    el.setAttribute("x", String(x));
    el.setAttribute("y", String(y));
    el.setAttribute("font-size", String(size.value));
    el.replaceChildren();
    label.split("\n").forEach((line, i) => {
      const span = document.createElementNS(SVG_NS, "tspan");
      span.setAttribute("x", String(x));
      if (i > 0) span.setAttribute("dy", "1.2em");
      span.textContent = line;
      el.append(span);
    });
  },
  dispose(inst) {
    inst.stopFade();
    inst.paper?.setExtent(inst, null);
  },
  node: (inst) => inst.text,
};

export const Sketch = defineComponent({
  name: "Sketch",
  props: sketchProps,
  description:
    'Free hand-drawn text in a Paper diagram: Sketch("user taps play", [x, y], size = 17).',
  component: sketch,
});
