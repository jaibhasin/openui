/**
 * Tag: a small coloured pill for a status or category ("in stock", "beta").
 *
 * Where it sits: a leaf "html" component. Colours map to the theme's pastels in ui.css.
 */
import { z } from "zod/v4";
import { defineComponent, type ThreeComponent } from "../library";

const tagProps = z.object({
  text: z.string(),
  color: z.enum(["gray", "green", "red"]).optional(),
});
type TagProps = z.infer<typeof tagProps>;

const COLORS = ["gray", "green", "red"] as const;

const tag: ThreeComponent<TagProps, HTMLElement> = {
  kind: "html",
  create() {
    const el = document.createElement("span");
    el.className = "oui3-tag";
    return el;
  },
  update(el, props) {
    const value = props.text == null ? "" : String(props.text);
    if (el.textContent !== value) el.textContent = value;
    const color = COLORS.includes(props.color as never) ? props.color : "gray";
    for (const c of COLORS) el.classList.toggle(`oui3-tag--${c}`, c === color);
  },
  dispose() {},
};

export const Tag = defineComponent({
  name: "Tag",
  props: tagProps,
  description: "A small coloured label for a status or category (gray, green or red).",
  component: tag,
});
