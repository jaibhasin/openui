/**
 * Toggle: an on/off switch for a boolean — show or hide a part, turn spinning on.
 *
 *   $open = false
 *   t = Toggle("open", "Open the lid", $open)
 *
 * A switch in a list has no `$variable` of its own to bind to, because the list is the state. Give
 * it the item's value and say what switching does, and it always shows what the value says:
 *
 *   @Each($todos, "t", Toggle("done", t.text, t.done,
 *     @Set($todos, @Each($todos, "x", x.id == t.id ? @Merge(x, {done: !x.done}) : x))))
 *
 * There it looks like a box to tick, since a column of switches reads as settings, not as a list.
 *
 * Where it sits: a leaf "html" component bound through fields.ts like Input; it writes real
 * booleans (`true`/`false`), not strings. Not part of the spec test library; added for 3D scenes.
 */
import { action } from "@openuidev/lang-core";
import { reactive } from "@openuidev/lang-core/runtime";
import { z } from "zod/v4";
import { defineComponent, type ThreeComponent } from "../library";
import { bindField, type FieldBinding } from "./fields";

const toggleProps = z.object({
  name: z.string(),
  label: z.string(),
  value: reactive(z.boolean().optional()),
  onSwitch: action().optional(),
});
type ToggleProps = z.infer<typeof toggleProps>;

interface ToggleInstance {
  root: HTMLElement;
  input: HTMLInputElement;
  caption: HTMLElement;
  props: ToggleProps;
  field: FieldBinding;
}

const isOn = (value: unknown) => value === true || value === "true";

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
    const inst: ToggleInstance = { root, input: el, caption, props, field };
    el.addEventListener("change", () => {
      const { onSwitch, value } = inst.props;
      if (onSwitch == null) return field.write(el.checked);
      // The value belongs to the program. The browser has flipped the box already: put it back, and
      // it moves when the action changes the value.
      el.checked = isOn(value);
      void ctx.view.triggerAction(String(inst.props.label ?? ""), ctx.formName, onSwitch as never);
    });
    return inst;
  },
  update(inst, props) {
    const { input: el, field } = inst;
    inst.props = props;
    // With its own action it is no form field, so it leaves no default behind in the state.
    const controlled = props.onSwitch != null;
    inst.root.classList.toggle("oui3-toggle--item", controlled);
    field.sync(controlled ? { name: props.name } : props);
    el.name = String(props.name ?? "");
    inst.caption.textContent = props.label == null ? "" : String(props.label);
    const on = isOn(controlled ? props.value : field.read());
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
    "An on/off switch; bind value to a boolean $variable. For an item of a list, pass its value and an onSwitch action that changes the list.",
  component: toggle,
});
