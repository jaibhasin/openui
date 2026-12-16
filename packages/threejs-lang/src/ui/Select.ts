/**
 * Select and SelectItem: a dropdown of options — `Select("size", [SelectItem("s", "Small"), …])`.
 *
 * Where it sits: Select is a leaf "html" component bound through fields.ts like Input. Its
 * `items` arrive as SelectItem ElementNodes; Select reads their props and draws the <option>s
 * itself, so SelectItems are never mounted as components inside it. Until a value is chosen, a
 * placeholder option is shown, so the store isn't filled with a value the user never picked.
 */
import { isElementNode } from "@openuidev/lang-core";
import { reactive } from "@openuidev/lang-core/runtime";
import { z } from "zod/v4";
import { defineComponent, type ThreeComponent } from "../library";
import { bindField, setControlValue, type FieldBinding } from "./fields";

const selectItemProps = z.object({
  value: z.string(),
  label: z.string(),
});
type SelectItemProps = z.infer<typeof selectItemProps>;

/** SelectItem outside a Select shows its label as plain text. */
const selectItem: ThreeComponent<SelectItemProps, HTMLElement> = {
  kind: "html",
  create() {
    const el = document.createElement("span");
    el.className = "oui3-select-item";
    return el;
  },
  update(el, props) {
    el.textContent = String(props.label ?? props.value ?? "");
  },
  dispose() {},
};

export const SelectItem = defineComponent({
  name: "SelectItem",
  props: selectItemProps,
  description: "One option of a Select: the stored value and the label shown.",
  component: selectItem,
});

const selectProps = z.object({
  name: z.string(),
  items: z.array(SelectItem.ref),
  value: reactive(z.string().optional()),
});
type SelectProps = z.infer<typeof selectProps>;

interface SelectInstance {
  root: HTMLElement;
  select: HTMLSelectElement;
  placeholder: HTMLOptionElement;
  field: FieldBinding;
  /** The options last drawn, to redraw only when they change. */
  optionsKey: string;
}

function optionsOf(items: unknown): { value: string; label: string }[] {
  return (Array.isArray(items) ? items : [])
    .filter((i) => isElementNode(i) && i.typeName === "SelectItem")
    .map((i) => {
      const p = (i as { props: Record<string, unknown> }).props;
      const value = String(p.value ?? "");
      return { value, label: String(p.label ?? value) };
    });
}

const select: ThreeComponent<SelectProps, SelectInstance> = {
  kind: "html",
  updateAlways: true,
  create(ctx, props) {
    const root = document.createElement("div");
    root.className = "oui3-field oui3-select-field";
    const el = document.createElement("select");
    el.className = "oui3-select oui3-interactive";
    const placeholder = document.createElement("option");
    placeholder.value = "";
    placeholder.textContent = "Choose…";
    placeholder.disabled = true;
    el.appendChild(placeholder);
    root.appendChild(el);
    const field = bindField(ctx, props, el, "select");
    el.addEventListener("change", () => field.write(el.value));
    return { root, select: el, placeholder, field, optionsKey: "" };
  },
  update(inst, props) {
    const { select: el, field } = inst;
    field.sync(props);
    el.name = String(props.name ?? "");
    const options = optionsOf(props.items);
    const key = JSON.stringify(options);
    if (key !== inst.optionsKey) {
      inst.optionsKey = key;
      while (el.options.length > 1) el.remove(1);
      for (const o of options) el.add(new Option(o.label, o.value));
    }
    const value = field.read();
    const text = value == null ? "" : String(value);
    // A value with no matching option (yet, while streaming) shows the placeholder.
    setControlValue(el, options.some((o) => o.value === text) ? text : "");
  },
  dispose(inst) {
    inst.field.dispose();
  },
  node: (inst) => inst.root,
};

export const Select = defineComponent({
  name: "Select",
  props: selectProps,
  description:
    "A dropdown of SelectItem options; bind value to a $variable, or put it in a Form to submit the choice.",
  component: select,
});
