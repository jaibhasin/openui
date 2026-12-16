/**
 * Tweens: animate one number from `from` to `to` over `ms` milliseconds.
 *
 * "Tween" is short for in-between: we compute the in-between values each frame. Progress t goes
 * linearly from 0 to 1; an *easing* function bends it so motion starts fast and settles gently
 * (ease-out), which looks natural for things arriving on screen.
 *
 * Everything here respects the user's `prefers-reduced-motion` setting: a tween then jumps
 * straight to its end value.
 */
import type { FrameLoop } from "./frameLoop";

/** Ease-out cubic: fast at first, slowing to a stop. f(0)=0, f(1)=1. */
export const easeOutCubic = (t: number): number => 1 - Math.pow(1 - t, 3);

/** True when the OS/browser asks for reduced motion. False when `matchMedia` is unavailable. */
export function prefersReducedMotion(): boolean {
  if (typeof window === "undefined" || typeof window.matchMedia !== "function") return false;
  try {
    return window.matchMedia("(prefers-reduced-motion: reduce)").matches;
  } catch {
    return false;
  }
}

export interface TweenOptions {
  from: number;
  to: number;
  ms: number;
  ease?: (t: number) => number;
  onUpdate(v: number): void;
  onDone?(): void;
}

/** Start a tween on `loop`. Returns a cancel function (onDone is then never called). */
export function tween(loop: FrameLoop, opts: TweenOptions): () => void {
  const { from, to, ms, ease = easeOutCubic, onUpdate, onDone } = opts;
  if (prefersReducedMotion() || !(ms > 0)) {
    onUpdate(to);
    onDone?.();
    return () => {};
  }
  let elapsed = 0;
  let cancelled = false;
  const stop = loop.animate((dt) => {
    if (cancelled) return false;
    elapsed += dt;
    if (elapsed >= ms) {
      // Land exactly on `to`, never a floating-point near miss.
      onUpdate(to);
      onDone?.();
      return false;
    }
    onUpdate(from + (to - from) * ease(elapsed / ms));
    return true;
  });
  return () => {
    cancelled = true;
    stop();
  };
}
