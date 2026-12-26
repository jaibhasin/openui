/**
 * Button: the UI library's way to run an action — talk to the assistant, open a URL, set
 * state, run a Mutation — plus an optional small "share" button beside it.
 *
 * Where it sits: a leaf "html" component. On click it calls lang-core's
 * `view.triggerAction(label, formName, action)`; lang-core runs the steps (and, with no action,
 * sends the label to the assistant as a ContinueConversation). Nothing here interprets actions.
 *
 * Inside a Form, a primary Button first asks the Form's validator to check every field
 * (fields.ts explains the flow). If any field fails, its message appears and the action is not
 * run. Like every control, the Button is disabled while the reply streams.
 *
 * A Button whose action has no steps, `Action([])`, has nothing to do right now and is disabled
 * too: a taken square, "Next" on the last page. (No action at all still talks to the assistant.)
 */
import { ACTION_STEPS, action, defineAction, steps, type ActionPlan } from "@openuidev/lang-core";
import { z } from "zod/v4";
import { defineComponent, type ThreeComponent } from "../library";
import type { RenderContext } from "../reconciler/context";
import { findForm } from "./fields";

/**
 * The library action behind `share: @CopyToClipboard("…")`. Host apps handle it in `onAction`
 * (`event.type === "CopyToClipboard"`). The libraries (Task 22) register it with
 * `createLibrary({ actions: [CopyToClipboard] })`.
 */
export const CopyToClipboard = defineAction({
  name: "CopyToClipboard",
  description: "Copies text to the clipboard",
  params: z.object({ text: z.string() }),
});

const buttonProps = z.object({
  label: z.string(),
  action: action().optional(),
  variant: z.enum(["primary", "secondary"]).optional(),
  // A restricted action slot: only these two actions (prints as @CopyToClipboard | @OpenUrl).
  share: z.union([CopyToClipboard.ref, steps.OpenUrl.ref]).optional(),
});
type ButtonProps = z.infer<typeof buttonProps>;

interface ButtonInstance {
  root: HTMLElement;
  main: HTMLButtonElement;
  share: HTMLButtonElement;
  props: ButtonProps;
}

/**
 * Whether clicking must validate the enclosing form first, as react-ui's Button decides: always
 * for a legacy action object or none, and for an action plan only when it sends something
 * (ToAssistant, a library action, a Mutation) — a plain `@Set` needs no valid form.
 */
function needsValidation(plan: unknown): boolean {
  const stepsOf = (plan as ActionPlan | undefined)?.steps;
  if (!Array.isArray(stepsOf)) return true;
  return stepsOf.some(
    (s) =>
      s.type === ACTION_STEPS.ToAssistant ||
      s.type === "custom_action" ||
      (s.type === ACTION_STEPS.Run && s.refType === "mutation"),
  );
}

/** An action plan with no steps: there is nothing to press for. */
function isIdle(plan: unknown): boolean {
  const stepsOf = (plan as ActionPlan | null | undefined)?.steps;
  return Array.isArray(stepsOf) && stepsOf.length === 0;
}

/** Run the main action. `ctx` is mutated in place each pass, so these reads are current. */
function click(inst: ButtonInstance, ctx: RenderContext): void {
  const { view, formName } = ctx;
  if (view.isStreaming) return;
  const { props } = inst;
  const form = findForm(ctx);
  const primary = props.variant !== "secondary";
  if (form && primary && needsValidation(props.action)) {
    if (!form.validator.validateForm()) return;
  }
  void view.triggerAction(String(props.label ?? ""), formName, props.action as never);
}

/** The share icon: an arrow for a link, two squares for copy. */
function shareIcon(share: unknown): { icon: string; title: string } {
  const first = (share as ActionPlan | undefined)?.steps?.[0];
  const isUrl =
    first?.type === ACTION_STEPS.OpenUrl ||
    (share as { type?: string } | undefined)?.type === "open_url";
  return isUrl ? { icon: "↗", title: "Open link" } : { icon: "⧉", title: "Copy" };
}

const button: ThreeComponent<ButtonProps, ButtonInstance> = {
  kind: "html",
  create(ctx, props) {
    const root = document.createElement("span");
    root.className = "oui3-button-group";
    const main = document.createElement("button");
    main.type = "button";
    main.className = "oui3-button oui3-interactive";
    const share = document.createElement("button");
    share.type = "button";
    share.className = "oui3-button oui3-button--icon oui3-button--secondary oui3-interactive";
    share.hidden = true;
    root.append(main, share);
    const inst: ButtonInstance = { root, main, share, props };
    main.addEventListener("click", () => click(inst, ctx));
    share.addEventListener("click", () => {
      if (ctx.view.isStreaming || !inst.props.share) return;
      void ctx.view.triggerAction(
        String(inst.props.label ?? ""),
        ctx.formName,
        inst.props.share as never,
      );
    });
    return inst;
  },
  update(inst, props, ctx) {
    inst.props = props;
    const label = props.label == null ? "" : String(props.label);
    if (inst.main.textContent !== label) inst.main.textContent = label;
    const secondary = props.variant === "secondary";
    inst.main.classList.toggle("oui3-button--secondary", secondary);
    inst.main.classList.toggle("oui3-button--primary", !secondary);
    const streaming = ctx.view.isStreaming;
    inst.main.disabled = streaming || isIdle(props.action);
    inst.share.disabled = streaming;
    inst.share.hidden = !props.share;
    if (props.share) {
      const { icon, title } = shareIcon(props.share);
      inst.share.textContent = icon;
      inst.share.title = title;
      inst.share.setAttribute("aria-label", title);
    }
  },
  dispose() {},
  node: (inst) => inst.root,
};

export const Button = defineComponent({
  name: "Button",
  props: buttonProps,
  description:
    "A clickable button that runs an action (default: sends its label to the assistant); share adds a small copy/open-link button.",
  component: button,
});
