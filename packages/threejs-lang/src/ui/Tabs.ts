/**
 * Tabs: several panels behind a row of tab buttons; only the active panel is on screen.
 *
 *   Tabs([{ value: "outside", label: "Outside", children: [fig] },
 *         { value: "inside",  label: "Inside",  children: [cutaway] }], $tab)
 *
 * Where it sits: an "html" component. A tab's children live inside its item object, not in a
 * `children` prop, so the reconciler can't mount them by itself; Tabs calls
 * `ctx.mountChildren(activeItem.children, panelHost)` on every update. Mounting a different
 * tab's children into the same panel makes the reconciler dispose the old ones (their keys are
 * gone) and create the new ones — so only the active tab's 3D scenes cost GPU time. It is
 * `updateAlways`, so components in the panel (bound inputs) see every pass.
 *
 * The active tab is the bound `$variable` when `value` is a binding; otherwise Tabs keeps it
 * itself, starting from a literal `value` or the first tab.
 *
 * Why a factory: the schema of `children` inside each item can't be widened later with
 * lang-core's `extend` slots (a slot names a prop, `Parent.prop`, and these children are one
 * level deeper). So `makeTabs(childUnion)` builds Tabs for a given child union. `Tabs` below is
 * a placeholder taking anything; the libraries (Task 22) override it with
 * `makeTabs(<the real union>)`.
 */
import { isReactiveAssign, resolveStateField } from "@openuidev/lang-core";
import { reactive } from "@openuidev/lang-core/runtime";
import { z } from "zod/v4";
import { defineComponent, type DefinedComponent, type ThreeComponent } from "../library";
import type { RenderContext } from "../reconciler/context";

interface TabItem {
  value: string;
  label: string;
  children: unknown;
}

interface TabsProps {
  items?: unknown;
  value?: unknown;
}

interface TabsInstance {
  root: HTMLElement;
  bar: HTMLElement;
  panel: HTMLElement;
  /** The active tab when `value` is not a binding. */
  local: string | undefined;
  props: TabsProps;
  /** The tab buttons, by value, for reuse. */
  buttons: Map<string, HTMLButtonElement>;
}

/** The well-formed items (others are still streaming in). */
function itemsOf(items: unknown): TabItem[] {
  return (Array.isArray(items) ? items : [])
    .filter((i): i is Record<string, unknown> => !!i && typeof i === "object")
    .filter((i) => i.value != null)
    .map((i) => ({
      value: String(i.value),
      label: String(i.label ?? i.value),
      children: i.children ?? null,
    }));
}

/** The bound field when `value` is a `$binding`, else null. */
function boundField(props: TabsProps, ctx: RenderContext) {
  if (!isReactiveAssign(props.value)) return null;
  const { view } = ctx;
  return resolveStateField(
    "tabs",
    props.value,
    view.store,
    view.evaluationContext,
    () => undefined,
    () => {},
  );
}

function activeValue(inst: TabsInstance, items: TabItem[], ctx: RenderContext): string | undefined {
  const bound = boundField(inst.props, ctx);
  const wanted = bound ? bound.value : inst.local;
  const found = items.find((i) => i.value === String(wanted ?? ""));
  return (found ?? items[0])?.value;
}

function render(inst: TabsInstance, ctx: RenderContext): void {
  const items = itemsOf(inst.props.items);
  const active = activeValue(inst, items, ctx);

  // The tab bar: one button per item, in order, reused by value.
  const seen = new Set<string>();
  items.forEach((item, index) => {
    seen.add(item.value);
    let b = inst.buttons.get(item.value);
    if (!b) {
      b = document.createElement("button");
      b.type = "button";
      b.className = "oui3-tab oui3-interactive";
      b.setAttribute("role", "tab");
      const value = item.value;
      b.addEventListener("click", () => select(inst, ctx, value));
      inst.buttons.set(item.value, b);
    }
    if (b.textContent !== item.label) b.textContent = item.label;
    const on = item.value === active;
    b.classList.toggle("oui3-tab--active", on);
    b.setAttribute("aria-selected", on ? "true" : "false");
    b.disabled = ctx.view.isStreaming;
    if (inst.bar.children[index] !== b) inst.bar.insertBefore(b, inst.bar.children[index] ?? null);
  });
  for (const [value, b] of inst.buttons) {
    if (!seen.has(value)) {
      b.remove();
      inst.buttons.delete(value);
    }
  }

  // Only the active tab's children are mounted; the rest are disposed.
  const activeItem = items.find((i) => i.value === active);
  ctx.mountChildren(activeItem ? activeItem.children : null, { layer: "html", parent: inst.panel });
}

/** A tab click: write the binding (the store re-renders us) or switch locally and redraw. */
function select(inst: TabsInstance, ctx: RenderContext, value: string): void {
  if (ctx.view.isStreaming) return;
  const bound = boundField(inst.props, ctx);
  if (bound) {
    bound.setValue(value);
    return;
  }
  inst.local = value;
  render(inst, ctx);
}

/**
 * Build a Tabs component whose items' `children` accept `childUnion`. Pass a function instead
 * of a schema when the union contains Tabs itself (or anything that contains Tabs): the union is
 * then read lazily, the first time the schema is used, by which time every member exists.
 */
export function makeTabs(childUnion: z.ZodType | (() => z.ZodType)): DefinedComponent {
  const union = typeof childUnion === "function" ? childUnion : () => childUnion;
  const tabsProps = z.object({
    items: z.array(
      z.object({
        value: z.string(),
        label: z.string(),
        // A getter is zod's way of writing a recursive schema.
        get children() {
          return z.array(union());
        },
      }),
    ),
    value: reactive(z.string().optional()),
  });

  const tabs: ThreeComponent<TabsProps, TabsInstance> = {
    kind: "html",
    updateAlways: true,
    create(_ctx, props) {
      const root = document.createElement("div");
      root.className = "oui3-tabs";
      const bar = document.createElement("div");
      bar.className = "oui3-tab-bar";
      bar.setAttribute("role", "tablist");
      const panel = document.createElement("div");
      panel.className = "oui3-tab-panel";
      panel.setAttribute("role", "tabpanel");
      root.append(bar, panel);
      const local =
        !isReactiveAssign(props.value) && props.value != null ? String(props.value) : undefined;
      return { root, bar, panel, local, props, buttons: new Map() };
    },
    update(inst, props, ctx) {
      inst.props = props;
      render(inst, ctx);
    },
    dispose() {},
    node: (inst) => inst.root,
  };

  return defineComponent({
    name: "Tabs",
    props: tabsProps,
    description:
      "Panels behind a row of tabs, only the active one shown; use it to switch between views such as outside/inside or specs/3D.",
    component: tabs as ThreeComponent<z.infer<typeof tabsProps>, TabsInstance>,
  }) as unknown as DefinedComponent;
}

/** Placeholder Tabs whose tabs take any children; Task 22 overrides it with the real union. */
export const Tabs: DefinedComponent = makeTabs(z.any());
