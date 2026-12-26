/**
 * use.ts: lets the host see and use a running program the way a person does, under the program's rules.
 *
 *   controls ──▶ walk.ts finds them, ids.ts names them ──▶ the host picks one
 *   use(...) ──▶ find it again ─▶ check it ─▶ do what its component does ─▶ the next step ─▶ draw once
 *
 * Where it sits: createRenderer.ts (a page) and headless.ts (none) each make one of these. What differs
 * between them is in `Surroundings`; everything the host can notice is here.
 *
 * Three things need care:
 *
 *   One after the other. `use` and `run` wait in one queue, so two presses at once can't both see the old
 *   state. A step looks at the program anew, so it also sees what the step before it brought up.
 *
 *   All or nothing. Between two steps nothing else can run, because nothing here waits. Events for the
 *   host are held back until the last step has passed. When a step is refused, the state goes back to
 *   what it was. The one thing that can't be taken back is a tool that was called, so a step that calls
 *   one has to be the last.
 *
 *   Who did it. lang-core asks for the `onAction` handler at the start of each action. `acting` says who
 *   is acting just then, so the handler it gets knows, even when a tool makes the rest of it wait.
 */
import {
  parseStructuredRules,
  validate,
  type ActionEvent,
  type ElementNode,
  type ParseResult,
} from "@openuidev/lang-core";
import type { RendererView } from "@openuidev/lang-core/runtime";
import { createIds } from "./ids";
import { callsTool, choicesIn, needsValidation, sliderRange, type Choice } from "./rules";
import {
  fieldOf,
  isBound,
  walk,
  type ControlKind,
  type ControlValue,
  type Found,
  type FoundElement,
  type Walked,
} from "./walk";

export type { ControlKind, ControlValue } from "./walk";

/** Something in a running program that can be used now. */
export interface Control {
  /** Keeps meaning this control while it is there. Not for saving: a program that starts again may give others. */
  id: string;
  kind: ControlKind;
  /** Its words on the page. Two controls can have the same. */
  name: string;
  /** What a person sees next to it: the rest of its row, or the text above it. */
  near?: string;
  /** What it holds now. A `tab` is true when it is open. A `button` and a `part` have none. */
  value?: ControlValue;
  /** For a slider. */
  min?: number;
  max?: number;
  step?: number;
  /** For a select. */
  choices?: Choice[];
  /** For an input: what its Form checks, such as `{ required: true, email: true }`. */
  rules?: Record<string, unknown>;
}

export interface ControlStep {
  /** An id, or a name that only one control has. */
  control: string;
  /** For an input, a select or a slider. A toggle takes true or false, or switches without one. */
  value?: string | number | boolean;
}

/** Who did it: somebody on the page, the app through `run` or `use`, or a Timer of the program. */
export type ActionOrigin = "person" | "host" | "timer";
export type ProgramActionEvent = ActionEvent & { origin: ActionOrigin };

export interface UseResult {
  /** Whether anything in the program is different now. */
  changed: boolean;
  /** What this sent to `onAction`, in order. */
  actions: ProgramActionEvent[];
}

/** A Timer that is running: the program will do something by itself. */
export interface RunningTimer {
  id: string;
  /** The time between two of its goes. 0 is once. */
  seconds: number;
  /** False when it was to go once and has gone. */
  waiting: boolean;
  /** What it says to the assistant when it goes, if it does. */
  message?: string;
}

/** The part that a page and a program without one have in common. */
export interface ProgramControls {
  /** Everything that can be used now, in reading order. Empty while the reply is streaming. */
  readonly controls: Control[];
  /** The Timers that are running now. */
  readonly timers: RunningTimer[];
  /**
   * Use a control as a person would: press it, or give it a value. With a list of steps, all of them
   * count or none does, and a later step may use what an earlier one brought up, such as a control in
   * a tab it opened. Rejects with a ControlError that says why, and then nothing has changed.
   */
  use(control: string, value?: ControlStep["value"]): Promise<UseResult>;
  use(steps: ControlStep[]): Promise<UseResult>;
}

/**
 * Why a control wasn't used:
 *   unknown     nothing has this name or id, or its item is gone
 *   ambiguous   several have this name
 *   disabled    it has nothing to do now
 *   hidden      it isn't on the page now: hidden, or in a closed tab
 *   value       this value doesn't fit it
 *   form        its Form isn't filled in right
 *   order       it calls a tool, so it has to be the last step
 *   failed      the tool it called failed
 *   unavailable no program is running, or the reply is still streaming
 */
export type ControlErrorCode =
  | "unknown"
  | "ambiguous"
  | "disabled"
  | "hidden"
  | "value"
  | "form"
  | "order"
  | "failed"
  | "unavailable";

export class ControlError extends Error {
  readonly code: ControlErrorCode;
  /** Which step was refused, from 0. */
  step = 0;
  constructor(code: ControlErrorCode, message: string) {
    super(message);
    this.name = "ControlError";
    this.code = code;
  }
}

/** What a page and a program without one do each in their own way. */
export interface Surroundings {
  /** Take in every change so far. Throws a ControlError when nothing can be used. */
  settle(): void;
  /** The program with the state as it is this moment. It isn't drawn. */
  now(): { root: ElementNode | null; view: RendererView };
  parsed(): ParseResult | null;
  /** The open tab of a Tabs without a `$variable`. */
  openTab(tabs: ElementNode, path: string): string | undefined;
  setTab(tabs: ElementNode, path: string, value: string): void;
  /** Whether this Timer still has a go ahead of it. */
  isWaiting(timer: FoundElement): boolean;
  /** These fields were filled in and passed: messages about them are out of date. */
  passed(fields: Found[]): void;
  onAction?: () => ((event: ProgramActionEvent) => void) | undefined;
  onStateUpdate?: () => ((state: Record<string, unknown>) => void) | undefined;
}

export interface ControlDesk extends ProgramControls {
  /** Do this as `origin`. Everything it starts belongs to it. */
  acting<T>(origin: ActionOrigin, act: () => T): T;
  /** After everything that waits. Starts at once when nothing does. */
  inTurn<T>(work: () => Promise<T>): Promise<T>;
  /** The callbacks to give to lang-core in place of the host's own. */
  readonly handlers: {
    onAction: (event: ActionEvent) => void;
    onStateUpdate: (state: Record<string, unknown>) => void;
  };
  walk(): Walked;
  /** `use` for one that `walk` has just found, at once: the caller sees to its turn. */
  useFound(it: Found): Promise<UseResult>;
}

type State = Record<string, unknown>;

/** One `use` that is under way. */
interface Batch {
  actions: ProgramActionEvent[];
  /** Tabs that it opened: the page hears of them at the end. */
  tabs: Map<string, string>;
  /** What every Tabs had open before, by path. */
  tabsBefore: Map<string, string | undefined>;
  /** Whether the state changed meanwhile, by whoever it was. */
  heard: boolean;
}

export function createControlDesk(around: Surroundings): ControlDesk {
  const ids = createIds();
  let origin: ActionOrigin = "person";
  let batch: Batch | null = null;
  let last: Promise<unknown> | null = null;

  // ─── Who does it, and when ───

  function acting<T>(who: ActionOrigin, act: () => T): T {
    const before = origin;
    origin = who;
    try {
      return act();
    } finally {
      origin = before;
    }
  }

  const handlers = {
    /** Read by lang-core as an action starts, so it stands for who starts it. */
    get onAction() {
      const by = origin;
      const held = by === "host" ? batch : null;
      return (event: ActionEvent) => {
        const signed: ProgramActionEvent = { ...event, origin: by };
        if (held && held === batch) held.actions.push(signed);
        else around.onAction?.()?.(signed);
      };
    },
    onStateUpdate(state: State) {
      if (batch) batch.heard = true;
      else around.onStateUpdate?.()?.(state);
    },
  };

  function inTurn<T>(work: () => Promise<T>): Promise<T> {
    const done = last ? last.then(work, work) : work();
    const settled = done.then(
      () => {},
      () => {},
    );
    last = settled;
    void settled.then(() => {
      if (last === settled) last = null;
    });
    return done;
  }

  // ─── Looking ───

  function look(): Walked & { view: RendererView } {
    const { root, view } = around.now();
    const walked = walk(root, view, (el, path) => {
      const opened = batch?.tabs.get(path);
      if (opened !== undefined) return opened;
      if (!batch) return around.openTab(el, path);
      if (!batch.tabsBefore.has(path)) batch.tabsBefore.set(path, around.openTab(el, path));
      return batch.tabsBefore.get(path);
    });
    return { ...walked, view };
  }

  const idsOf = (found: Found[], ours?: boolean) =>
    ids.of(found, around.parsed()?.root ?? null, ours);

  function isReady(): boolean {
    try {
      around.settle();
      return true;
    } catch (error) {
      if (error instanceof ControlError) return false;
      throw error;
    }
  }

  // ─── Using ───

  async function perform(
    steps: { control: string | Found; value?: ControlStep["value"] }[],
  ): Promise<UseResult> {
    around.settle();
    const { store, queryManager } = around.now().view;
    const before = store.getSnapshot();
    const queries = queryManager.getSnapshot();
    const toolNames = (around.parsed()?.mutationStatements ?? []).map((m) => m.statementId);
    const tools = toolResults(toolNames, queryManager);
    const held: Batch = { actions: [], tabs: new Map(), tabsBefore: new Map(), heard: false };
    const filled = new Set<string>();
    const waits: Promise<void>[] = [];
    let at = 0;
    /** The state as these steps left it. */
    let ours: State | undefined;

    batch = held;
    try {
      for (; at < steps.length; at++) {
        const { controls, view } = look();
        // After the first, only our own step has happened, so the same rows are still the same rows.
        const names = idsOf(controls, at > 0);
        const { control } = steps[at]!;
        const it = typeof control === "object" ? control : pick(controls, names, control);
        const isLast = at === steps.length - 1;
        const wait = act(it, steps[at]!.value, controls, view, isLast, filled);
        wait?.catch(() => {}); // it is heard below, unless a later step is refused first
        if (wait) waits.push(wait);
      }
      at = steps.length - 1;
      idsOf(look().controls, true);
      ours = store.getSnapshot();
      await Promise.all(waits);
      const failure = failedTool(tools, toolResults(toolNames, queryManager));
      if (failure) throw new ControlError("failed", failure);
    } catch (error) {
      // Put back what these steps changed, but not what somebody else has changed since.
      const now = store.getSnapshot();
      ours ??= now;
      for (const key of Object.keys(ours)) {
        if (!Object.is(ours[key], before[key]) && Object.is(now[key], ours[key])) {
          store.set(key, before[key]);
        }
      }
      finish(held, before);
      if (error instanceof ControlError) {
        error.step = at;
        if (steps.length > 1) error.message = `Step ${at + 1}: ${error.message}`;
      }
      throw error;
    }

    const after = store.getSnapshot();
    const changed =
      !sameState(before, after) || held.tabs.size > 0 || queryManager.getSnapshot() !== queries;
    finish(held, before);
    // From the outside in: a Tabs in a tab is only there once that tab is open.
    for (const [path, value] of held.tabs) {
      const tabs = look().tabs.find((one) => one.path === path);
      if (tabs) around.setTab(tabs.el, path, value);
      around.settle();
    }
    if (filled.size > 0) around.passed(look().controls.filter(({ path }) => filled.has(path)));
    for (const event of held.actions) around.onAction?.()?.(event);
    return { changed, actions: held.actions };
  }

  /** Draw what there is now, and tell the host of the state once. */
  function finish(held: Batch, before: State): void {
    batch = null;
    around.settle();
    const { store } = around.now().view;
    if (held.heard && !isSame(before, store.getSnapshot())) {
      around.onStateUpdate?.()?.(store.getSnapshot());
    }
  }

  /** Do one step. Gives a promise when it runs an action: that one may call a tool. */
  function act(
    it: Found,
    value: ControlStep["value"],
    all: Found[],
    view: RendererView,
    isLast: boolean,
    filled: Set<string>,
  ): Promise<void> | undefined {
    const { kind, name, el, form, action } = it;
    const props = el.props as Record<string, any>;
    const run = (label: string, what: unknown) => {
      if (callsTool(what) && !isLast) {
        throw new ControlError(
          "order",
          `"${name}" calls a tool, which can't be taken back, so it has to be the last step`,
        );
      }
      return acting("host", () => view.triggerAction(label, form, what as never));
    };
    const write = (next: unknown) => {
      fieldOf(el, form, view).setValue(next);
      filled.add(it.path);
    };
    const given = value !== undefined && value !== null;
    const wrong = (takes: string) =>
      new ControlError("value", `"${name}" takes ${takes}, not ${JSON.stringify(value)}`);

    switch (kind) {
      case "button": {
        if (given) throw wrong("no value");
        if (form && el.typeName === "Button" && action === props.action) {
          if (needsValidation(props.variant, action)) {
            const fields = all.filter((f) => f.form === form && !f.blocked && f.kind === "input");
            for (const field of fields) {
              const problem = validate(field.value(), parseStructuredRules(field.el.props.rules));
              if (problem) {
                throw new ControlError(
                  "form",
                  `"${name}" can't be pressed yet: "${field.name}" isn't right. ${problem}`,
                );
              }
              filled.add(field.path);
            }
          }
        }
        return run(String(props.label ?? ""), action);
      }
      case "part":
        if (given) throw wrong("no value");
        return run(String(props.options?.name ?? ""), action);
      case "tab": {
        if (given) throw wrong("no value");
        if (it.value() === true) return;
        if (isBound(props.value)) fieldOf(el, form, view).setValue(it.tab!.value);
        else batch!.tabs.set(it.tab!.tabs, it.tab!.value);
        return;
      }
      case "toggle": {
        if (given && typeof value !== "boolean") throw wrong("true or false");
        if (value === it.value()) return;
        if (action === undefined) return write(!it.value()) as undefined;
        return run(String(props.label ?? ""), action);
      }
      case "input": {
        const isNumber = typeof value === "number" && Number.isFinite(value);
        if (typeof value !== "string" && !isNumber) throw wrong("text");
        // One line, and no blanks around an address: that is all a browser lets such a field hold.
        let text = String(value).replace(/[\r\n]+/g, "");
        if (props.rules?.email || props.rules?.url) text = text.trim();
        return write(text) as undefined;
      }
      case "select": {
        const choices = choicesIn(props.items);
        const isLabel = choices.filter((c) => c.label === value);
        const choice =
          choices.find((c) => c.value === value) ?? (isLabel.length === 1 ? isLabel[0] : undefined);
        if (!choice) throw wrong(`one of ${quoted(choices.map((c) => c.value))}`);
        return write(choice.value) as undefined;
      }
      case "slider": {
        const { min, max, step } = sliderRange(props);
        if (typeof value !== "number" || !(value >= min && value <= max)) {
          throw wrong(`a number from ${min} to ${max}`);
        }
        return write(toStep(value, min, max, step)) as undefined;
      }
    }
  }

  return {
    acting,
    inTurn,
    handlers,
    walk: look,
    useFound: (it) => perform([{ control: it }]),
    get controls() {
      if (!isReady()) return [];
      const { controls } = look();
      const names = idsOf(controls);
      return controls.flatMap((it, i) => (it.blocked ? [] : [describe(it, names[i]!)]));
    },
    get timers() {
      if (!isReady()) return [];
      return look().timers.flatMap((timer) => {
        const { seconds, action, running } = timer.el.props as Record<string, any>;
        const isRunning = running === undefined || !!running;
        if (!isRunning || typeof seconds !== "number" || !(seconds >= 0) || !action) return [];
        const says = (action.steps ?? []).find((s: any) => s.type === "continue_conversation");
        return [
          {
            id: `#${timer.call}`,
            seconds,
            waiting: around.isWaiting(timer),
            ...(says ? { message: String(says.message ?? "") } : {}),
          },
        ];
      });
    },
    use(which: string | ControlStep[], value?: ControlStep["value"]) {
      const steps = Array.isArray(which) ? which : [{ control: which, value }];
      return inTurn(async () => {
        // Not at once: this may be called from onAction, in the middle of somebody's action.
        await Promise.resolve();
        return perform(steps);
      });
    },
  };
}

// ─── Finding the one that is meant ───

/** So many names help. More is a wall. */
const MOST_NAMES = 20;
const quoted = (names: string[]) => {
  const some = names.slice(0, MOST_NAMES).map((name) => `"${name}"`);
  return some.join(", ") + (names.length > MOST_NAMES ? ", …" : "");
};

function pick(found: Found[], ids: string[], which: unknown): Found {
  const usable = found.filter((it) => !it.blocked);
  const at = ids.indexOf(which as string);
  const named = found.filter((it) => it.name === which);
  const ready = named.filter((it) => !it.blocked);
  const it = at >= 0 ? found[at]! : ready.length === 1 ? ready[0]! : named[0];

  if (at < 0 && ready.length > 1) {
    const each = ready.slice(0, MOST_NAMES).map((one) => {
      const near = one.near();
      return `${ids[found.indexOf(one)]}${near ? ` (${near})` : ""}`;
    });
    throw new ControlError(
      "ambiguous",
      `${ready.length} controls are called "${which}". Use an id: ${each.join(", ")}`,
    );
  }
  if (!it) {
    const names = [...new Set(usable.map((one) => one.name))];
    const why =
      typeof which === "string" && which.startsWith("#")
        ? `Nothing has the id "${which}" now. It may be gone, so list the controls again`
        : `Nothing is called "${String(which)}". There is ${quoted(names) || "nothing to use"}`;
    throw new ControlError("unknown", why);
  }
  if (it.blocked) {
    throw new ControlError(it.blocked.code, `"${it.name}" can't be used now: ${it.blocked.why}`);
  }
  return it;
}

function describe(it: Found, id: string): Control {
  const { kind, name, el } = it;
  const props = el.props as Record<string, any>;
  const near = it.near();
  const value = it.value();
  return {
    id,
    kind,
    name,
    ...(near ? { near } : {}),
    ...(value !== undefined ? { value } : {}),
    ...(kind === "slider" ? sliderRange(props) : {}),
    ...(kind === "select" ? { choices: choicesIn(props.items) } : {}),
    ...(kind === "input" && props.rules ? { rules: props.rules } : {}),
  };
}

/** The nearest value that the slider can stand at. */
function toStep(value: number, min: number, max: number, step: number): number {
  if (step === 0) return value;
  const most = Math.floor((max - min) / step + 1e-9);
  const steps = Math.min(most, Math.round((value - min) / step));
  // As many decimals as the numbers have: 0.1 * 3 is not 0.3.
  return Number((min + steps * step).toPrecision(12));
}

// ─── Before and after ───

/** The outcome of every tool that the program can call to change something, by statement. */
function toolResults(tools: string[], from: RendererView["queryManager"]) {
  return new Map(tools.map((name) => [name, from.getMutationResult(name)]));
}

/** What went wrong with a tool since `before`, if anything did. */
function failedTool(
  before: ReturnType<typeof toolResults>,
  now: ReturnType<typeof toolResults>,
): string | undefined {
  for (const [name, result] of now) {
    if (result === before.get(name)) continue;
    if (result?.status === "error") return `"${name}" failed: ${String(result.error)}`;
  }
  return undefined;
}

const isSame = (a: State, b: State) =>
  [...Object.keys(a), ...Object.keys(b)].every((key) => Object.is(a[key], b[key]));

/** An action may write a new list with the same items: then nothing has changed. */
function sameState(a: State, b: State): boolean {
  return [...new Set([...Object.keys(a), ...Object.keys(b)])].every((key) => {
    if (Object.is(a[key], b[key])) return true;
    try {
      return JSON.stringify(a[key]) === JSON.stringify(b[key]);
    } catch {
      return false;
    }
  });
}
