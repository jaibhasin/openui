/**
 * Slider: a range control for a number — the natural way to drive a 3D prop from the UI:
 *
 *   $explode = 0
 *   s = Slider("explode", 0, 1, 0.01, $explode, "Explode")
 *   g = Group([body, lid], [0, 0, 0], { explode: $explode })
 *
 * Dragging writes `$explode` (a number, not the text an <input> holds); the store change
 * re-renders, and the Group's `explode` follows. Not part of the spec test library; added for
 * 3D scenes.
 *
 * Where it sits: a leaf "html" component bound through fields.ts like Input. `min`, `max` and
 * `step` default to 0, 1 and 0.01. Missing values show the minimum without writing it.
 */
import { reactive } from "@openuidev/lang-core/runtime";
import { z } from "zod/v4";
import { defineComponent, type ThreeComponent } from "../library";
import { bindField, setControlValue, type FieldBinding } from "./fields";

const sliderProps = z.object({
  name: z.string(),
  min: z.number().optional(),
  max: z.number().optional(),
  step: z.number().optional(),
  value: reactive(z.number().optional()),
  label: z.string().optional(),
});
type SliderProps = z.infer<typeof sliderProps>;

interface SliderInstance {
  root: HTMLElement;
  caption: HTMLElement;
  input: HTMLInputElement;
  readout: HTMLElement;
  field: FieldBinding;
}

/** A finite number, or `fallback`. */
function num(value: unknown, fallback: number): number {
  const n = typeof value === "string" && value.trim() !== "" ? Number(value) : value;
  return typeof n === "number" && Number.isFinite(n) ? n : fallback;
}

const slider: ThreeComponent<SliderProps, SliderInstance> = {
  kind: "html",
  updateAlways: true,
  create(ctx, props) {
    const root = document.createElement("label");
    root.className = "oui3-field oui3-slider-field";
    const caption = document.createElement("span");
    caption.className = "oui3-field-label";
    const row = document.createElement("span");
    row.className = "oui3-slider-row";
    const el = document.createElement("input");
    el.type = "range";
    el.className = "oui3-slider oui3-interactive";
    const readout = document.createElement("span");
    readout.className = "oui3-slider-value";
    row.append(el, readout);
    root.append(caption, row);
    const field = bindField(ctx, props, el, "slider");
    el.addEventListener("input", () => field.write(Number(el.value)));
    return { root, caption, input: el, readout, field };
  },
  update(inst, props) {
    const { input: el, field } = inst;
    field.sync(props);
    let min = num(props.min, 0);
    let max = num(props.max, 1);
    if (max < min) [min, max] = [max, min];
    const step = num(props.step, 0.01);
    el.name = String(props.name ?? "");
    el.min = String(min);
    el.max = String(max);
    el.step = step > 0 ? String(step) : "any";
    const label = props.label == null ? "" : String(props.label);
    inst.caption.textContent = label;
    inst.caption.hidden = !label;
    if (label) el.setAttribute("aria-label", label);
    const value = Math.min(max, Math.max(min, num(field.read(), min)));
    setControlValue(el, String(value));
    inst.readout.textContent = String(Math.round(value * 1000) / 1000);
  },
  dispose(inst) {
    inst.field.dispose();
  },
  node: (inst) => inst.root,
};

export const Slider = defineComponent({
  name: "Slider",
  props: sliderProps,
  description:
    "A range slider for a number (min 0, max 1, step 0.01 by default); bind value to a $variable to drive a 3D prop such as explode.",
  component: slider,
});
