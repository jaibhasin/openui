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
}

const sketch: ThreeComponent<SketchProps, SketchInstance> = {
  kind: "svg",
  create(ctx) {
    const text = document.createElementNS(SVG_NS, "text");
    text.setAttribute("class", "oui3-sketch-text");
    return { text, drawnKey: "", stopFade: fadeIn(ctx, text) };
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
