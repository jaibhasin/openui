/**
 * Toggle: an on/off switch for a boolean — show or hide a part, turn spinning on.
 *
 *   $open = false
 *   t = Toggle("open", "Open the lid", $open)
 *
 * Where it sits: a leaf "html" component bound through fields.ts like Input; it writes real
 * booleans (`true`/`false`), not strings. Not part of the spec test library; added for 3D scenes.
 */
import { reactive } from "@openuidev/lang-core/runtime";
import { z } from "zod/v4";
import { defineComponent, type ThreeComponent } from "../library";
import { bindField, type FieldBinding } from "./fields";

const toggleProps = z.object({
  name: z.string(),
  label: z.string(),
  value: reactive(z.boolean().optional()),
});
type ToggleProps = z.infer<typeof toggleProps>;

interface ToggleInstance {
  root: HTMLElement;
  input: HTMLInputElement;
  caption: HTMLElement;
  field: FieldBinding;
}

const toggle: ThreeComponent<ToggleProps, ToggleInstance> = {
  kind: "html",
  updateAlways: true,
  create(ctx, props) {
    const root = document.createElement("label");
    root.className = "oui3-field oui3-toggle";
    const el = document.createElement("input");
    el.type = "checkbox";
    el.setAttribute("role", "switch");
    el.className = "oui3-toggle-input oui3-interactive";
    const track = document.createElement("span");
    track.className = "oui3-toggle-track";
    track.setAttribute("aria-hidden", "true");
    const caption = document.createElement("span");
    caption.className = "oui3-field-label";
    root.append(el, track, caption);
    const field = bindField(ctx, props, el, "toggle");
    el.addEventListener("change", () => field.write(el.checked));
    return { root, input: el, caption, field };
  },
  update(inst, props) {
    const { input: el, field } = inst;
    field.sync(props);
    el.name = String(props.name ?? "");
    inst.caption.textContent = props.label == null ? "" : String(props.label);
    const on = field.read() === true || field.read() === "true";
    if (el.checked !== on) el.checked = on;
  },
  dispose(inst) {
    inst.field.dispose();
  },
  node: (inst) => inst.root,
};

export const Toggle = defineComponent({
  name: "Toggle",
  props: toggleProps,
  description:
    "An on/off switch; bind value to a boolean $variable to show, hide or animate something.",
  component: toggle,
});
