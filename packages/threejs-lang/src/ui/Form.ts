/**
 * Form: groups inputs under a form name, so their values travel together in the action event
 * (`event.formState`) and are validated together before a Button submits.
 *
 * Where it sits: an "html" container. Its <form> element is the child host, and its child
 * context sets `formName`, so every Input/Select/… below it stores its value under that name
 * (`view.setFieldValue(formName, …)`). It also owns one FieldValidator, registered in fields.ts
 * so descendants can find it; fields.ts explains the validation flow step by step.
 *
 * Enter in a text field presses the Form's main Button: its first primary one, as a web page's
 * Enter presses the first submit button. It is a real click, so the rules are checked and the
 * action runs in one place only (Button.ts). A Form without a primary Button ignores Enter.
 */
import { z } from "zod/v4";
import { defineComponent, type ThreeComponent } from "../library";
import { createFormValidation, registerForm, type FormValidation } from "./fields";

const formProps = z.object({
  name: z.string(),
  children: z.array(z.any()),
});
type FormProps = z.infer<typeof formProps>;

interface FormInstance {
  el: HTMLFormElement;
  name: string | undefined;
  validation: FormValidation;
  /** Removes this Form's registration (set when registered). */
  unregister: (() => void) | null;
  /** The store and name it is registered under, to re-register when either changes. */
  registeredKey: [unknown, string] | null;
}

function pressMainButton(form: HTMLFormElement, e: KeyboardEvent): void {
  // While someone composes Japanese or Hindi, Enter only accepts the word they are typing.
  if (e.key !== "Enter" || e.isComposing) return;
  const field = e.target as HTMLElement;
  // A field of a Form inside this one belongs to that one.
  if (!field.matches(".oui3-input") || field.closest("form") !== form) return;
  e.preventDefault();
  const buttons = [...form.querySelectorAll<HTMLButtonElement>(".oui3-button--primary")];
  buttons.find((button) => button.closest("form") === form)?.click();
}

const form: ThreeComponent<FormProps, FormInstance> = {
  kind: "html",
  create() {
    const el = document.createElement("form");
    el.className = "oui3-form";
    el.noValidate = true;
    // The browser's own submit would reload the page.
    el.addEventListener("submit", (e) => e.preventDefault());
    el.addEventListener("keydown", (e) => pressMainButton(el, e));
    return {
      el,
      name: undefined,
      validation: createFormValidation(),
      unregister: null,
      registeredKey: null,
    };
  },
  update(inst, props, ctx) {
    const name = props.name == null ? undefined : String(props.name);
    inst.name = name;
    const store = ctx.view.store;
    const key = inst.registeredKey;
    if (!key || key[0] !== store || key[1] !== name) {
      inst.unregister?.();
      inst.unregister = null;
      inst.registeredKey = null;
      if (name) {
        inst.unregister = registerForm(store, name, inst.validation);
        inst.registeredKey = [store, name];
      }
    }
  },
  dispose(inst) {
    inst.unregister?.();
  },
  node: (inst) => inst.el,
  childHost: (inst) => ({ layer: "html", parent: inst.el }),
  childContext: (inst) => ({ formName: inst.name }),
};

export const Form = defineComponent({
  name: "Form",
  props: formProps,
  description:
    "Groups inputs under a form name so a Button submits their values together, after validating their rules.",
  component: form,
});
