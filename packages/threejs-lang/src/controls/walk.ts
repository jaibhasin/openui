/**
 * walk.ts: finds every control of a running program, in reading order, with what a person sees near it.
 *
 * Where it sits: use.ts calls it for the host's list, and createRenderer.ts for the keyboard access to 3D
 * parts. It reads the evaluated element tree and never the page, so it finds the same on a page and
 * without one. What can't be used now is found too, with the reason (`blocked`), so that a refusal can
 * say why.
 *
 * A component of your own library is found when it has an `onClick` or an `action` prop.
 */
import { isElementNode, resolveStateField, type ElementNode } from "@openuidev/lang-core";
import type { RendererView } from "@openuidev/lang-core/runtime";
import { choicesIn, idOfTarget, isIdle, isOn, num, shareLook, sliderRange, tabsIn } from "./rules";

export type ControlKind = "button" | "toggle" | "input" | "select" | "slider" | "tab" | "part";
export type ControlValue = string | number | boolean | null;

export interface Blocked {
  code: "disabled" | "hidden";
  /** Completes "It can't be used now: …". */
  why: string;
}

export interface Found {
  kind: ControlKind;
  /** Its words on the page, or else the closest thing to a name that the program gives it. */
  name: string;
  /** Which call in the program made it. All copies that `@Each` makes share it. */
  call: string;
  el: ElementNode;
  /** The nearest Form around it. */
  form: string | undefined;
  /** Tells apart two copies of one element, as long as the elements around them stay. */
  path: string;
  blocked?: Blocked;
  /** The Repeat that draws copies of it, if one does. */
  repeat?: ElementNode;
  /** False when `name` is only the kind of component. */
  isNamed: boolean;
  /** What it runs, when it isn't a field: the action prop. */
  action?: unknown;
  /** For a tab: its value, and the path of its Tabs. */
  tab?: { value: string; tabs: string };
  /** The words a person sees around it. */
  near(): string;
  /** The current value. Undefined for what is only pressed. */
  value(): ControlValue | undefined;
}

/** A Timer, or a Tabs. */
export interface FoundElement {
  el: ElementNode;
  call: string;
  path: string;
}

export interface Walked {
  controls: Found[];
  /** Every Timer that isn't in a closed tab. */
  timers: FoundElement[];
  /** Every Tabs, also in a closed tab. */
  tabs: FoundElement[];
}

/** Which tab of a Tabs without a `$variable` is open, or undefined for the first. */
export type OpenTab = (tabs: ElementNode, path: string) => string | undefined;

/** Props that point at an element which is drawn somewhere else. */
const REFERENCES: Record<string, readonly string[]> = {
  Label: ["target"],
  Arrow: ["from", "to"],
  Select: ["items"],
};

/** One element around the control, from the inside out. */
interface Level {
  el: ElementNode;
  /** The value in `el` that leads to the control. */
  child: unknown;
  /** In a Table, the cells of its row. In a Tabs, the tab's label. */
  beside?: unknown[];
}

interface Scope {
  path: string;
  form: string | undefined;
  blocked?: Blocked;
  around: Level[];
}

export function walk(root: unknown, view: RendererView, openTab: OpenTab): Walked {
  const out: Walked = { controls: [], timers: [], tabs: [] };
  const copies = new Map<string, number>();

  /** Everything in a prop: elements, lists of them, and plain objects that hold some. */
  function visit(value: unknown, scope: Scope): void {
    if (Array.isArray(value)) for (const item of value) visit(item, scope);
    else if (isElementNode(value)) visitElement(value, scope);
    else if (value && typeof value === "object" && isPlainObject(value)) {
      for (const item of Object.values(value)) visit(item, scope);
    }
  }

  function visitElement(el: ElementNode, scope: Scope): void {
    const props = el.props as Record<string, any>;
    const call = el.componentId ?? el.statementId ?? el.typeName;
    const key = `${scope.path}/${call}`;
    const copy = copies.get(key) ?? 0;
    copies.set(key, copy + 1);
    const path = `${key}#${copy}`;
    const { form } = scope;

    const add = (
      kind: ControlKind,
      names: unknown[],
      more: {
        blocked?: Blocked | false;
        action?: unknown;
        tab?: Found["tab"];
        value?: Found["value"];
      },
      id = "",
    ) => {
      const { blocked, value = () => undefined, ...rest } = more;
      const name = firstWords(names, el.typeName);
      out.controls.push({
        kind,
        name,
        call: call + id,
        el,
        form,
        path: path + id,
        blocked: scope.blocked ?? (blocked || undefined),
        near: () => wordsNear(el, scope.around, name),
        value,
        isNamed: names.some((words) => String(words ?? "").trim() !== ""),
        repeat: scope.around.filter((level) => level.el.typeName === "Repeat").at(-1)?.el,
        ...rest,
      });
    };
    const idle = (action: unknown) => isIdle(action) && NOTHING_TO_DO;
    const inside = (child: unknown, more: Partial<Scope> & { beside?: unknown[] } = {}) => {
      const { beside, ...rest } = more;
      const around = [{ el, child, beside }, ...scope.around];
      visit(child, { ...scope, path, around, ...rest });
    };
    const field = () => fieldOf(el, form, view).value;

    switch (el.typeName) {
      case "Button":
        add("button", [props.label], { action: props.action, blocked: idle(props.action) });
        if (props.share) {
          add("button", [shareLook(props.share).title], { action: props.share }, ".share");
          const button = out.controls.at(-1)!;
          button.near = () => short(String(props.label ?? ""));
        }
        return;
      case "Toggle":
        if (props.onSwitch == null) {
          add("toggle", [props.label, props.name], { value: () => isOn(field()) });
        } else {
          const { onSwitch: action, value } = props;
          add("toggle", [props.label, props.name], {
            action,
            blocked: idle(action),
            value: () => isOn(value),
          });
        }
        return;
      case "Input":
        add("input", [props.placeholder, props.name], { value: () => String(field() ?? "") });
        return;
      case "Select":
        add("select", [props.name], {
          value: () => {
            const value = String(field() ?? "");
            return choicesIn(props.items).some((c) => c.value === value) ? value : null;
          },
        });
        return;
      case "Slider":
        add("slider", [props.label, props.name], {
          value: () => {
            const { min, max } = sliderRange(props);
            return Math.min(max, Math.max(min, num(field(), min)));
          },
        });
        return;
      case "Timer":
        if (!scope.blocked) out.timers.push({ el, call, path });
        return;
      case "Tabs": {
        const items = tabsIn(props.items);
        out.tabs.push({ el, call, path });
        const wanted = isBound(props.value) ? field() : openTab(el, path);
        const open = items.find((item) => item.value === String(wanted ?? "")) ?? items[0];
        for (const item of items) {
          const tab = { value: item.value, tabs: path };
          add("tab", [item.label], { tab, value: () => item === open }, `.${item.value}`);
        }
        for (const item of items) {
          const closed: Blocked = {
            code: "hidden",
            why: `it is in the tab "${item.label}", which isn't open`,
          };
          inside(item.children, {
            beside: [item.label],
            path: `${path}.${item.value}`,
            blocked: scope.blocked ?? (item === open ? undefined : closed),
          });
        }
        return;
      }
      case "Table": {
        const columns = (Array.isArray(props.columns) ? props.columns : [])
          .filter((c) => isElementNode(c) && c.typeName === "Col")
          .map((c) => (Array.isArray(c.props.data) ? (c.props.data as unknown[]) : []));
        const rows = Math.max(0, ...columns.map((data) => data.length));
        for (let r = 0; r < rows; r++) {
          const beside = columns.map((data) => data[r]);
          for (const [c, cell] of beside.entries()) {
            if (cell && typeof cell === "object") {
              inside(cell, { beside, path: `${path}.${r}.${c}` });
            }
          }
        }
        return;
      }
    }

    const hidden = isHidden(el);
    const blocked = scope.blocked ?? (hidden ? HIDDEN : undefined);
    const act = props.onClick ?? props.action;
    if (act != null) {
      const names = [props.label, props.options?.name, el.statementId];
      add(props.onClick != null ? "part" : "button", names, {
        action: act,
        blocked: blocked ?? idle(act),
      });
    }
    const skip = REFERENCES[el.typeName];
    for (const [key, value] of Object.entries(props)) {
      if (value && typeof value === "object" && !skip?.includes(key)) {
        inside(value, { blocked, form: el.typeName === "Form" ? textOf(props.name) : form });
      }
    }
  }

  visit(root, { path: "", form: undefined, around: [] });
  return out;
}

/** The field of an Input, Select, Slider, Toggle or Tabs, read and written as the component does. */
export function fieldOf(el: ElementNode, form: string | undefined, view: RendererView) {
  return resolveStateField(
    String(el.props.name ?? ""),
    el.props.value,
    view.store,
    view.evaluationContext,
    (name) => view.getFieldValue(form, name),
    (name, next) => view.setFieldValue(form, el.typeName.toLowerCase(), name, next),
  );
}

/** Whether a prop is tied to a `$variable`. */
export const isBound = (value: unknown): boolean =>
  (value as { __reactive?: unknown } | null | undefined)?.__reactive === "assign";

const NOTHING_TO_DO: Blocked = { code: "disabled", why: "it has nothing to do" };
const HIDDEN: Blocked = { code: "hidden", why: "it is hidden" };

/** A 3D part that isn't drawn, or a Repeat of nothing. */
function isHidden({ typeName, props }: ElementNode): boolean {
  if ((props.options as { hidden?: unknown } | undefined)?.hidden) return true;
  return typeName === "Repeat" && !(Number(props.count) >= 0.5);
}

function isPlainObject(value: object): boolean {
  const proto = Object.getPrototypeOf(value);
  return proto === Object.prototype || proto === null;
}

const textOf = (value: unknown) => (value == null ? undefined : String(value));

function firstWords(names: unknown[], otherwise: string): string {
  for (const name of names) {
    const words = String(name ?? "").trim();
    if (words) return words;
  }
  return otherwise;
}

// ─── The words around a control ───

/** Enough to tell two rows apart. */
const LONGEST = 80;
const short = (words: string) => {
  const text = words.replace(/\s+/g, " ").trim();
  return text.length > LONGEST ? `${text.slice(0, LONGEST - 1).trimEnd()}…` : text;
};

/**
 * What a person would say to tell this control from another with the same name. In a row of any kind that
 * is the rest of the row: "Delete" near "milk". In a column it is the text just above it, or a heading
 * further up. With neither, it is the title of what it is in. A 3D part has the Labels that point at it.
 */
function wordsNear(el: ElementNode, around: Level[], name: string): string {
  let child: ElementNode = el;
  const ids = new Set([el.statementId, el.componentId]);
  for (const level of around) {
    const { props, typeName } = level.el;
    const items = level.beside ?? [level.child].flat(Infinity);
    const labels = items
      .filter((i): i is ElementNode => isElementNode(i) && i.typeName === "Label")
      .filter((i) => ids.has(idOfTarget(i.props.target)))
      .map((i) => String(i.props.text ?? ""));
    const isRow = level.beside !== undefined || props.direction === "row";
    const words =
      labels.join(" ") ||
      (isRow ? wordsBeside(items, child) : wordsAbove(items, child)) ||
      String(props.title ?? "");
    if (words.trim() && words.trim() !== name) return short(words);
    // Around a Figure is the rest of the page, which says nothing about one of its parts.
    if (typeName === "Figure") return "";
    child = level.el;
    ids.add(child.statementId).add(child.componentId);
  }
  return "";
}

function wordsBeside(items: unknown[], child: ElementNode): string {
  const others = items.filter((item) => item !== child);
  const texts = others.map((item) => wordsIn(item)).filter(Boolean);
  if (texts.length > 0) return texts.join(" ");
  // A list item is often only a switch with the item's text, and Buttons that act on it.
  const switches = others.filter((i) => isElementNode(i) && i.typeName === "Toggle");
  return switches.map((i) => String((i as ElementNode).props.label ?? "")).join(" ");
}

function wordsAbove(items: unknown[], child: ElementNode): string {
  let isNext = true;
  for (let i = items.indexOf(child) - 1; i >= 0; i--) {
    const item = items[i];
    const isText = isElementNode(item) && /^(Text|Tag|Metric)$/.test(item.typeName);
    if (isText && (isNext || item.props.variant === "heading")) return wordsIn(item);
    if (!isText) isNext = false;
  }
  return "";
}

/** The text in a value, without the words on controls. */
function wordsIn(value: unknown): string {
  if (typeof value === "string" || typeof value === "number") return String(value);
  if (Array.isArray(value)) return value.map(wordsIn).filter(Boolean).join(" ");
  if (!isElementNode(value)) return "";
  const { text, label, value: shown, title, children } = value.props as Record<string, unknown>;
  switch (value.typeName) {
    case "Text":
    case "Tag":
    case "Note":
      return String(text ?? "");
    case "Metric":
      return `${label ?? ""} ${shown ?? ""}`.trim();
    default:
      return [wordsIn(title), wordsIn(children)].filter(Boolean).join(" ");
  }
}
