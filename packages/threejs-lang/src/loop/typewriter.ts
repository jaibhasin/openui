/**
 * Typewriter: reveal text letter by letter, smoothly, while it streams in.
 *
 * Used by Note and the Figure title, so their text types out like Label tags (which pace their
 * own letters, see Label.ts) instead of jumping chunk by chunk.
 *
 * A model's text arrives in chunks of a few to a few dozen characters, often in bursts. Writing
 * each chunk straight to the screen makes words jump in blocks. A typewriter keeps two strings:
 * the *target* (everything received so far) and what is *shown*, and each frame moves the shown
 * text a few letters closer to the target:
 *
 *   received  "Main spring stor"            (target, grows in chunks)
 *   shown     "Main spr"  → "Main spri" → "Main sprin" → …   (one frame each)
 *
 * The pace (typeStep) is a steady minimum speed, raised when the shown text falls behind, so the
 * text reads like quick typing but never lags the stream by more than about `catchUpMs`.
 *
 * If the target changes into something that doesn't extend the shown text (an edit), the shown
 * text is cut back to the part they share and types on from there.
 */
import type { FrameLoop } from "./frameLoop";
import { prefersReducedMotion } from "./tween";

export interface TypePace {
  /** The slowest typing speed, in characters per second. */
  cps: number;
  /** How quickly a backlog is worked off: the shown text closes the gap within about this long. */
  catchUpMs: number;
}

/** Labels and notes: short strings, so a calm, readable pace. */
export const LABEL_PACE: TypePace = { cps: 60, catchUpMs: 220 };

/**
 * How far typing gets in one frame: from `shown` characters (fractional) toward `target`
 * characters, after `dtMs`. Never overshoots, never goes backwards.
 */
export function typeStep(shown: number, target: number, dtMs: number, pace: TypePace): number {
  const remaining = target - shown;
  if (remaining <= 0) return target;
  const dt = Math.max(0, dtMs);
  const steady = (pace.cps * dt) / 1000;
  const catchUp = remaining * Math.min(1, dt / Math.max(1, pace.catchUpMs));
  return Math.min(target, shown + Math.max(steady, catchUp));
}

/** Length of the common start of two strings. */
export function sharedPrefix(a: string, b: string): number {
  const n = Math.min(a.length, b.length);
  let i = 0;
  while (i < n && a.charCodeAt(i) === b.charCodeAt(i)) i++;
  return i;
}

export interface Typewriter {
  /**
   * Set the full text. With `animate`, the shown text types toward it; without, it appears at
   * once (unless typing is already under way, which then just runs on to the new text, so the
   * last chunk of a stream doesn't snap).
   */
  set(text: string, animate: boolean): void;
  /** The full text last set (what will be shown once typing catches up). */
  readonly target: string;
  /** Show the full text now and stop typing. */
  finish(): void;
  /** Stop typing (for dispose). */
  stop(): void;
}

/**
 * A typewriter on `loop` that calls `write` with the text to show. `write` is only called when
 * the shown text changes.
 */
export function createTypewriter(
  loop: FrameLoop,
  write: (shown: string) => void,
  pace: TypePace = LABEL_PACE,
): Typewriter {
  let target = "";
  let shown = "";
  let pos = 0;
  let stopAnim: (() => void) | null = null;

  const show = (next: string) => {
    if (next === shown) return;
    shown = next;
    write(shown);
  };

  function finish() {
    stopAnim?.();
    stopAnim = null;
    pos = target.length;
    show(target);
  }

  return {
    get target() {
      return target;
    },
    set(text, animate) {
      target = text;
      if ((!animate && !stopAnim) || prefersReducedMotion()) return finish();
      // Keep what's shown as far as it agrees with the new text.
      pos = Math.min(pos, sharedPrefix(shown, target));
      show(target.slice(0, Math.floor(pos)));
      if (pos >= target.length) return finish();
      if (stopAnim) return;
      stopAnim = loop.animate((dt) => {
        pos = typeStep(pos, target.length, dt, pace);
        show(target.slice(0, Math.floor(pos)));
        if (pos < target.length) return true;
        stopAnim = null;
        return false;
      });
    },
    finish,
    stop() {
      stopAnim?.();
      stopAnim = null;
    },
  };
}
