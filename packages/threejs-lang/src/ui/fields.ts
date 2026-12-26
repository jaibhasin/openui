/**
 * fields.ts: the shared glue between UI input components (Input, Select, Slider, Toggle) and
 * lang-core's state, defaults and validation.
 *
 * Where it sits: the reconciler (reconciler/reconcile.ts) calls each input component's
 * create/update; those call `bindField` once and `binding.sync(props)` on every pass. lang-core
 * owns the store, form state and rule checking; this file only wires DOM events to it.
 *
 * ── Two-way binding, in one paragraph ────────────────────────────────────────────────────
 * "Two-way" means the value flows both ways between the program's state and the control:
 *   state → control  `Input("q", "Search", $q)` shows whatever `$q` holds, and changes when an
 *                    `@Set($q, …)` or another bound control changes it;
 *   control → state  typing into the box writes `$q`, so a `Text($q)` elsewhere updates.
 * The `value` prop is marked `reactive(...)`, so lang-core hands us a *binding* (the `$q`
 * target) instead of its current value. `resolveStateField` turns that into
 * `{ value, setValue }`. When `value` is not a binding (a literal, or nothing), the control is
 * a *form field*: its value lives in the store under the enclosing Form's name
 * (`view.getFieldValue(formName, name)`), and a literal `value` is its default.
 *
 * ── Defaults ─────────────────────────────────────────────────────────────────────────────
 * `Input("email", "Email", "me@x.co")` should start with that text *and* submit it even if the
 * user never touches it, so the default must be written into form state. `view.applyDefault`
 * does that once streaming ends, only if the field has no value yet; calling it every pass is
 * safe (it is a no-op after the first write).
 *
 * ── How form validation flows ────────────────────────────────────────────────────────────
 *   1. A Form creates one FieldValidator (lang-core `createFieldValidator`) and registers it in
 *      a small registry here, keyed by the runtime's store and the form's name.
 *   2. Each field with `rules` (e.g. `{ required: true, email: true }`, parsed by lang-core's
 *      `parseStructuredRules`) registers itself with that validator: its name, rules and a
 *      getter for its current value.
 *   3. Blur → `validateField` (the message appears under the field). Focus or typing →
 *      `clearFieldError` (the message goes away while the user fixes it).
 *   4. A Button inside the Form calls `validateForm()` before running its action: every
 *      registered field is checked, every message is shown, and the action is skipped if any
 *      field fails.
 * The validator keeps its errors in a "cell" we own; when the cell changes we notify the fields
 * so each one redraws its message. A field outside any Form gets a private validator, so blur
 * still shows its messages.
 *
 * ── Why inputs are disabled while streaming ──────────────────────────────────────────────
 * While the model is still writing, the program is incomplete: a Form's later fields or the
 * Button's action may not exist yet, and lang-core does not persist defaults until the reply
 * ends. Letting the user type or submit then would act on a half-written UI, so every control is
 * disabled while `view.isStreaming` (the spec requires it) and comes alive when the reply ends.
 */
import { isReactiveAssign, parseStructuredRules, resolveStateField } from "@openuidev/lang-core";
import {
  createFieldValidator,
  type FieldErrors,
  type FieldValidator,
  type RendererView,
} from "@openuidev/lang-core/runtime";
import type { RenderContext } from "../reconciler/context";

// ─── Form validation registry ───

/** One Form's validation: lang-core's validator plus change notifications for the fields. */
export interface FormValidation {
  validator: FieldValidator;
  /** Called after any error changes; returns the unsubscribe. */
  subscribe(fn: () => void): () => void;
}

/** A validator whose errors live in a plain variable; listeners hear every change. */
export function createFormValidation(): FormValidation {
  let errors: FieldErrors = {};
  const listeners = new Set<() => void>();
  const validator = createFieldValidator({
    get: () => errors,
    update(next) {
      const value = typeof next === "function" ? next(errors) : next;
      if (value === errors) return;
      errors = value;
      for (const fn of [...listeners]) fn();
    },
  });
  return {
    validator,
    subscribe(fn) {
      listeners.add(fn);
      return () => void listeners.delete(fn);
    },
  };
}

type Store = RendererView["store"];

/**
 * The Forms on screen, by runtime store, then form name.
 *
 * RenderContext only carries the nearest Form's *name* (`ctx.formName`), which is what lang-core
 * needs for field values. Fields and Buttons also need that Form's validator; rather than add a
 * field to the shared context, Forms register here and descendants look themselves up by
 * `(ctx.view.store, ctx.formName)`. The store is created once per renderer, so two renderers on
 * one page never see each other's forms; a WeakMap lets a disposed renderer's entries go away.
 */
const formsByStore = new WeakMap<Store, Map<string, FormValidation>>();

/** Register a Form's validation under its name; returns the unregister function. */
export function registerForm(store: Store, name: string, form: FormValidation): () => void {
  let forms = formsByStore.get(store);
  if (!forms) formsByStore.set(store, (forms = new Map()));
  const map = forms;
  map.set(name, form);
  return () => {
    // Only remove our own entry: a second Form with the same name may have replaced it.
    if (map.get(name) === form) map.delete(name);
  };
}

/** The validation of the Form enclosing `ctx`, if any. */
export function findForm(ctx: RenderContext): FormValidation | undefined {
  if (!ctx.formName) return undefined;
  return formsByStore.get(ctx.view.store)?.get(ctx.formName);
}

// ─── bindField ───

/** The props every bound control shares. `value` is a binding, a literal default, or absent. */
export interface FieldProps {
  name?: string;
  value?: unknown;
  rules?: unknown;
}

export interface FieldBinding {
  /** The current value: the bound `$variable`, else the form field, else the literal default. */
  read(): unknown;
  /** Write a value from the control (user input): to the `$variable` or the form field. */
  write(value: unknown): void;
  /**
   * Call from the component's `update` on every pass: takes the latest props, applies the
   * default, (un)registers validation, redraws the message and disables while streaming.
   */
  sync(props: FieldProps): void;
  /** Take the message away: the value has been put right by somebody else. */
  clearError(): void;
  /** Remove listeners, the message element and the validation registration. */
  dispose(): void;
}

/**
 * Bind one control element (`<input>`, `<select>`) to its field.
 *
 * `el` is the control itself: we listen to its focus/blur for validation, toggle `disabled`
 * while streaming, and put the validation message right after it (so `el` must already be in
 * its wrapper). `componentType` is stored with form-field values, as lang-core's form state
 * expects (`{ value, componentType }`).
 */
export function bindField(
  ctx: RenderContext,
  props: FieldProps,
  el: HTMLInputElement | HTMLSelectElement,
  componentType = "input",
): FieldBinding {
  let current = props;
  let validation: FormValidation | null = null;
  let localValidation: FormValidation | null = null;
  let unsubscribe: (() => void) | null = null;
  let registeredName: string | null = null;

  const message = el.ownerDocument.createElement("span");
  message.className = "oui3-field-error";
  message.setAttribute("role", "alert");
  message.hidden = true;
  el.after(message);

  const name = () => String(current.name ?? "");
  const rules = () => parseStructuredRules(current.rules);

  /** The lang-core field for the current props, resolved fresh (the view may have changed). */
  function field() {
    const { view, formName } = ctx;
    return resolveStateField(
      name(),
      current.value,
      view.store,
      view.evaluationContext,
      (fieldName) => view.getFieldValue(formName, fieldName),
      (fieldName, next) => view.setFieldValue(formName, componentType, fieldName, next),
    );
  }

  function showMessage() {
    const error = validation?.validator.getFieldError(name());
    message.textContent = error ?? "";
    message.hidden = !error;
    el.classList.toggle("oui3-invalid", !!error);
    el.setAttribute("aria-invalid", error ? "true" : "false");
  }

  function onBlur() {
    // A lock takes the focus away, and gives it back. The person hasn't left the field.
    if (el.closest("[inert]")) return;
    const r = rules();
    if (r.length && validation && !ctx.view.isStreaming) {
      validation.validator.validateField(name(), binding.read(), r);
    }
  }
  function onFocus() {
    if (rules().length) validation?.validator.clearFieldError(name());
  }
  el.addEventListener("blur", onBlur);
  el.addEventListener("focus", onFocus);

  function unregister() {
    if (registeredName !== null) validation?.validator.unregisterField(registeredName);
    registeredName = null;
  }

  const binding: FieldBinding = {
    read: () => field().value,
    write(value) {
      if (ctx.view.isStreaming) return;
      field().setValue(value);
      if (rules().length) validation?.validator.clearFieldError(name());
    },
    sync(props) {
      current = props;
      const { view, formName } = ctx;

      // Disabled while the reply streams (see the header comment).
      el.disabled = view.isStreaming;

      // A literal value is the form field's default, persisted once streaming ends.
      if (!isReactiveAssign(props.value) && name()) {
        view.applyDefault({
          formName,
          componentType,
          name: name(),
          existingValue: view.getFieldValue(formName, name()),
          defaultValue: props.value ?? undefined,
        });
      }

      // The enclosing Form's validator, or a private one outside any Form.
      const next = findForm(ctx) ?? (localValidation ??= createFormValidation());
      if (next !== validation) {
        unregister();
        unsubscribe?.();
        validation = next;
        unsubscribe = next.subscribe(showMessage);
      }

      // Register for validateForm only once the field is complete and has rules (as react-ui).
      const r = rules();
      if (!view.isStreaming && r.length && name()) {
        if (registeredName !== null && registeredName !== name()) unregister();
        validation.validator.registerField(name(), r, () => binding.read());
        registeredName = name();
      } else {
        unregister();
      }
      showMessage();
    },
    clearError: () => validation?.validator.clearFieldError(name()),
    dispose() {
      el.removeEventListener("blur", onBlur);
      el.removeEventListener("focus", onFocus);
      unregister();
      unsubscribe?.();
      unsubscribe = null;
      message.remove();
    },
  };
  return binding;
}

/** Set a control's text value only when it differs, so the caret isn't reset while typing. */
export function setControlValue(el: HTMLInputElement | HTMLSelectElement, value: string): void {
  if (el.value !== value) el.value = value;
}
