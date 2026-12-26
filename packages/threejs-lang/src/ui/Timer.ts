/**
 * Timer: runs an action on its own, again and again or once, so a program can move without a tap.
 *
 *   tick  = Timer(1, @Set($left, $left - 1), $running && $left > 0)   a countdown
 *   step  = Timer(0.05, @Set($x, $x + $speed), $running)              a simulation
 *   setup = Timer(0, @Set($deck, @Shuffle(cards)), $deck == null)     once, before anything is tapped
 *
 * The last one matters more than it looks. A `$variable`'s starting value is worked out by the
 * parser, which doesn't know a library's functions, so `$deck = @Shuffle(cards)` is null. Seconds 0
 * fills such a value as soon as the reply is complete, and again whenever it is reset to null.
 *
 * Where it sits: an "html" component that shows nothing (a hidden span). It owns one timeout, and
 * runs its action through `view.triggerAction` exactly as a Button does.
 *
 * When it doesn't run: while the reply streams (the program is half-written), while `running` is
 * false, and while the page is hidden. Ticks missed in a hidden page are skipped, not caught up, so
 * a game waits for you. Something that must keep real time compares `@Now().seconds` instead.
 */
import { action } from "@openuidev/lang-core";
import { z } from "zod/v4";
import { defineComponent, type ThreeComponent } from "../library";
import type { RenderContext } from "../reconciler/context";

const timerProps = z.object({
  seconds: z.number(),
  action: action(),
  running: z.boolean().optional(),
});
type TimerProps = z.infer<typeof timerProps>;

/** As often as a screen redraws. Anything faster can't be seen and only costs battery. */
const SHORTEST_MS = 1000 / 60;

export interface TimerInstance {
  el: HTMLElement;
  props: TimerProps;
  /** The pending tick, or null while it stands still. */
  timeout: ReturnType<typeof setTimeout> | null;
  /** When the pending tick is due, so ticks don't drift by the time each one takes. */
  due: number;
  /** What the running timer was started with; a change starts it again. */
  startedWith: string | null;
}

/** The time between ticks, 0 for "once", or null for a number that makes no sense. */
function interval(seconds: unknown): number | null {
  if (typeof seconds !== "number" || !Number.isFinite(seconds) || seconds < 0) return null;
  return seconds === 0 ? 0 : Math.max(SHORTEST_MS, seconds * 1000);
}

function stop(inst: TimerInstance): void {
  if (inst.timeout !== null) clearTimeout(inst.timeout);
  inst.timeout = null;
  inst.startedWith = null;
}

function schedule(inst: TimerInstance, ctx: RenderContext, ms: number): void {
  inst.timeout = setTimeout(
    () => {
      inst.timeout = null;
      // The next one first: the action may stop this timer, and that has to win.
      if (ms > 0) {
        const late = performance.now() - inst.due;
        inst.due += late > ms ? late + ms : ms;
        schedule(inst, ctx, ms);
      }
      if (ms > 0 && inst.el.ownerDocument.hidden) return;
      ctx.acting("timer", () => {
        void ctx.view.triggerAction("", ctx.formName, inst.props.action as never);
      });
    },
    Math.max(0, inst.due - performance.now()),
  );
}

const timer: ThreeComponent<TimerProps, TimerInstance> = {
  kind: "html",
  create(_ctx, props) {
    const el = document.createElement("span");
    el.className = "oui3-timer";
    el.hidden = true;
    return { el, props, timeout: null, due: 0, startedWith: null };
  },
  update(inst, props, ctx) {
    inst.props = props;
    const ms = interval(props.seconds);
    // Only a plain false or null stops it: leaving `running` out means "always".
    const running = props.running === undefined || !!props.running;
    if (ctx.view.isStreaming || !running || ms === null || props.action == null) return stop(inst);
    const key = String(ms);
    if (inst.startedWith === key) return;
    stop(inst);
    inst.startedWith = key;
    inst.due = performance.now() + ms;
    schedule(inst, ctx, ms);
  },
  dispose: stop,
  node: (inst) => inst.el,
};

export const Timer = defineComponent({
  name: "Timer",
  props: timerProps,
  description:
    "Shows nothing and runs its action every so many seconds while running is true (default), for countdowns and simulations. Seconds 0 runs it once at the start: a $variable that begins random starts as null and is filled with Timer(0, @Set($deck, @Shuffle(cards)), $deck == null).",
  component: timer,
});
