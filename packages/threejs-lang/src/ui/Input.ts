/**
 * Input: a one-line text field — bound to a `$variable`, or a field of the enclosing Form.
 *
 * Where it sits: a leaf "html" component; fields.ts's `bindField` does the binding, defaults,
 * validation messages and streaming lock. It is `updateAlways`: when the user types, the store
 * changes but the element's props don't, so update must still run to re-read the value.
 *
 * Prop order follows the spec library: `Input(name, placeholder, value, rules)`. There is no
 * `type` prop; an `email` rule shows the email keyboard on phones.
 */
import { reactive } from "@openuidev/lang-core/runtime";
import { z } from "zod/v4";
import { defineComponent, type ThreeComponent } from "../library";
import { bindField, setControlValue, type FieldBinding } from "./fields";

/**
 * Validation rules, e.g. `{ required: true, email: true, minLength: 3 }`. lang-core's
 * `parseStructuredRules` reads them; false or missing keys are off.
 */
export const rulesSchema = z
  .object({
    required: z.boolean().optional(),
    email: z.boolean().optional(),
    url: z.boolean().optional(),
    numeric: z.boolean().optional(),
    min: z.number().optional(),
    max: z.number().optional(),
    minLength: z.number().optional(),
    maxLength: z.number().optional(),
    pattern: z.string().optional(),
  })
  .optional();

const inputProps = z.object({
  name: z.string(),
  placeholder: z.string().optional(),
  value: reactive(z.string().optional()),
  rules: rulesSchema,
});
type InputProps = z.infer<typeof inputProps>;

interface InputInstance {
  root: HTMLElement;
  input: HTMLInputElement;
  field: FieldBinding;
}

const input: ThreeComponent<InputProps, InputInstance> = {
  kind: "html",
  updateAlways: true,
  create(ctx, props) {
    const root = document.createElement("div");
    root.className = "oui3-field oui3-input-field";
    const el = document.createElement("input");
    el.className = "oui3-input oui3-interactive";
    el.type = "text";
    root.appendChild(el);
    const field = bindField(ctx, props, el, "input");
    el.addEventListener("input", () => field.write(el.value));
    return { root, input: el, field };
  },
  update(inst, props) {
    const { input: el, field } = inst;
    field.sync(props);
    el.name = String(props.name ?? "");
    el.placeholder = props.placeholder == null ? "" : String(props.placeholder);
    const rules = (props.rules ?? {}) as Record<string, unknown>;
    el.type = rules.email ? "email" : rules.url ? "url" : "text";
    el.required = !!rules.required;
    const value = field.read();
    setControlValue(el, value == null ? "" : String(value));
  },
  dispose(inst) {
    inst.field.dispose();
  },
  node: (inst) => inst.root,
};

export const Input = defineComponent({
  name: "Input",
  props: inputProps,
  description:
    "A one-line text field; bind value to a $variable for live use, or put it in a Form with rules to collect and validate input.",
  component: input,
});
