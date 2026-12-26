/**
 * rules.ts: what the controls do, without a page: when a Button is idle, which numbers fit a Slider.
 *
 * Where it sits: the components in ui/ and scene/ use these when a person acts, and walk.ts and use.ts
 * when the host does. So both follow one set of rules. No DOM and no three.js in here, because a
 * program without a page (headless.ts) needs them too.
 */
import { ACTION_STEPS, isElementNode, type ActionPlan } from "@openuidev/lang-core";

export const isPlan = (value: unknown): value is ActionPlan =>
  typeof value === "object" && value !== null && Array.isArray((value as ActionPlan).steps);

/** An action plan with no steps: there is nothing to press for. */
export const isIdle = (action: unknown): boolean => isPlan(action) && action.steps.length === 0;

/** Whether an action calls one of the host's tools to change something. */
export const callsTool = (action: unknown): boolean =>
  isPlan(action) &&
  action.steps.some((s) => s.type === ACTION_STEPS.Run && s.refType === "mutation");

/**
 * Whether a Button must have the enclosing Form checked first, as react-ui's Button decides: always for
 * a legacy action object or none, and for an action plan only when it sends something (ToAssistant, a
 * library action, a Mutation). A plain `@Set` needs no valid form, and nor does a secondary Button.
 */
export function needsValidation(variant: unknown, action: unknown): boolean {
  if (variant === "secondary") return false;
  if (!isPlan(action)) return true;
  return (
    callsTool(action) ||
    action.steps.some((s) => s.type === ACTION_STEPS.ToAssistant || s.type === "custom_action")
  );
}

/** The share button's icon and name: an arrow for a link, two squares for copy. */
export function shareLook(share: unknown): { icon: string; title: string } {
  const isUrl = isPlan(share)
    ? share.steps[0]?.type === ACTION_STEPS.OpenUrl
    : (share as { type?: string } | undefined)?.type === "open_url";
  return isUrl ? { icon: "↗", title: "Open link" } : { icon: "⧉", title: "Copy" };
}

export const isOn = (value: unknown): boolean => value === true || value === "true";

/** A finite number, or `fallback`. */
export function num(value: unknown, fallback: number): number {
  const n = typeof value === "string" && value.trim() !== "" ? Number(value) : value;
  return typeof n === "number" && Number.isFinite(n) ? n : fallback;
}

/** A Slider's limits. `step` 0 is any number. */
export function sliderRange(props: Record<string, unknown>): {
  min: number;
  max: number;
  step: number;
} {
  const [a, b] = [num(props.min, 0), num(props.max, 1)];
  return { min: Math.min(a, b), max: Math.max(a, b), step: Math.max(0, num(props.step, 0.01)) };
}

export interface Choice {
  value: string;
  label: string;
}

/** What a Select offers: the props of its SelectItems. */
export function choicesIn(items: unknown): Choice[] {
  return (Array.isArray(items) ? items : [])
    .filter((i) => isElementNode(i) && i.typeName === "SelectItem")
    .map((i) => {
      const p = (i as { props: Record<string, unknown> }).props;
      const value = String(p.value ?? "");
      return { value, label: String(p.label ?? value) };
    });
}

export interface TabItem {
  value: string;
  label: string;
  children: unknown;
}

/** The well-formed items of a Tabs (others are still streaming in). */
export function tabsIn(items: unknown): TabItem[] {
  return (Array.isArray(items) ? items : [])
    .filter((i): i is Record<string, unknown> => !!i && typeof i === "object")
    .filter((i) => i.value != null)
    .map((i) => ({
      value: String(i.value),
      label: String(i.label ?? i.value),
      children: i.children ?? null,
    }));
}

/** The id of the part that a Label points at. */
export function idOfTarget(target: unknown): string | undefined {
  if (isElementNode(target)) return target.statementId ?? target.componentId;
  // A list of parts (what `@Each` gives): point at its first one, as a poster labels a row of
  // pins by one of them. (@Each copies share an id; the first copy owns the registry entry.)
  if (Array.isArray(target)) {
    for (const item of target.flat(Infinity)) {
      const id = idOfTarget(item);
      if (id) return id;
    }
    return undefined;
  }
  return typeof target === "string" ? target : undefined;
}
