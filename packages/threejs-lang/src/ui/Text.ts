/**
 * Text: a run of text, as body copy or a heading.
 *
 * Where it sits: a leaf "html" component. The element stays the same when `variant` changes
 * (only its class and ARIA role change), so the reconciler never has to swap DOM nodes.
 */
import { z } from "zod/v4";
import { defineComponent, type ThreeComponent } from "../library";

const textProps = z.object({
  text: z.string(),
  variant: z.enum(["body", "heading"]).optional(),
});
type TextProps = z.infer<typeof textProps>;

const text: ThreeComponent<TextProps, HTMLElement> = {
  kind: "html",
  create() {
    const el = document.createElement("div");
    el.className = "oui3-text";
    return el;
  },
  update(el, props) {
    // A bound value may arrive as a number or null; show what we have.
    const value = props.text == null ? "" : String(props.text);
    if (el.textContent !== value) el.textContent = value;
    const heading = props.variant === "heading";
    el.classList.toggle("oui3-text--heading", heading);
    el.classList.toggle("oui3-text--body", !heading);
    if (heading) {
      el.setAttribute("role", "heading");
      el.setAttribute("aria-level", "2");
    } else {
      el.removeAttribute("role");
      el.removeAttribute("aria-level");
    }
  },
  dispose() {},
};

export const Text = defineComponent({
  name: "Text",
  props: textProps,
  description: 'A run of text; use variant "heading" for a title and "body" (default) for prose.',
  component: text,
});
