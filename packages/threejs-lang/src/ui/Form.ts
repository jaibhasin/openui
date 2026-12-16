/**
 * Form: groups inputs under a form name, so their values travel together in the action event
 * (`event.formState`) and are validated together before a Button submits.
 *
 * Where it sits: an "html" container. Its <form> element is the child host, and its child
 * context sets `formName`, so every Input/Select/… below it stores its value under that name
 * (`view.setFieldValue(formName, …)`). It also owns one FieldValidator, registered in fields.ts
 * so descendants can find it; fields.ts explains the validation flow step by step.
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

const form: ThreeComponent<FormProps, FormInstance> = {
  kind: "html",
  create() {
    const el = document.createElement("form");
    el.className = "oui3-form";
    el.noValidate = true;
    // Enter in a text field would submit the page; submitting is a Button's job.
    el.addEventListener("submit", (e) => e.preventDefault());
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
