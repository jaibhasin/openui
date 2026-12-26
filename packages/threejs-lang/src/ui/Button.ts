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
import { action, defineAction, steps } from "@openuidev/lang-core";
import { z } from "zod/v4";
import { isIdle, needsValidation, shareLook } from "../controls/rules";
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

/** Run the main action. `ctx` is mutated in place each pass, so these reads are current. */
function click(inst: ButtonInstance, ctx: RenderContext): void {
  const { view, formName } = ctx;
  if (view.isStreaming) return;
  const { props } = inst;
  const form = findForm(ctx);
  if (form && needsValidation(props.variant, props.action)) {
    if (!form.validator.validateForm()) return;
  }
  void view.triggerAction(String(props.label ?? ""), formName, props.action as never);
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
      const { icon, title } = shareLook(props.share);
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
