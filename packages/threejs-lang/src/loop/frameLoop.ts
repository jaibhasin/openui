/**
 * The on-demand frame loop.
 *
 * A typical three.js demo calls `requestAnimationFrame` forever, redrawing 60 times a second even
 * when nothing moves. That wastes battery, and a chat page may hold dozens of renderers. This loop
 * only asks the browser for a frame when someone needs one:
 *
 *   invalidate()   "something changed, draw one more frame" (a prop update, a camera move)
 *   animate(fn)    "call fn every frame until it returns false" (spin, tweens, flowing particles)
 *   onFrame(fn)    "tell me whenever a frame is drawn" (labels re-measure, the canvas redraws)
 *
 * When no animation is alive and nothing was invalidated, no frame is scheduled at all: an idle
 * page costs nothing. There is one loop per `createRenderer` instance.
 */

export interface FrameLoop {
  /** Draw one more frame. Several calls before the frame coalesce into one. */
  invalidate(): void;
  /** Run `fn(dtMs)` each frame while it returns true. Returns a function that stops it early. */
  animate(fn: (dtMs: number) => boolean): () => void;
  /** Called on every drawn frame, after the animations (rendering hook). Returns an unsubscribe. */
  onFrame(fn: () => void): () => void;
}

/** The elapsed time reported for the first frame after an idle period: one nominal 60 Hz frame. */
const FIRST_FRAME_MS = 16;
/** A frame longer than this (a background tab) is reported as this, so animations don't jump. */
const MAX_FRAME_MS = 100;

export function createFrameLoop(
  raf: (cb: FrameRequestCallback) => number = (cb) => requestAnimationFrame(cb),
): FrameLoop {
  // A Set keeps insertion order, and deleting while iterating a copy is safe.
  const animators = new Set<(dtMs: number) => boolean>();
  const frameHooks = new Set<() => void>();
  let scheduled = false;
  let dirty = false;
  // The timestamp of the previous frame, or null when the loop was idle before this frame.
  let lastTime: number | null = null;

  function schedule() {
    if (scheduled) return;
    scheduled = true;
    raf(frame);
  }

  function frame(time: number) {
    scheduled = false;
    dirty = false;
    const dt =
      lastTime === null ? FIRST_FRAME_MS : Math.min(MAX_FRAME_MS, Math.max(0, time - lastTime));
    lastTime = time;

    for (const fn of [...animators]) {
      // A throwing animation is dropped rather than freezing every other one.
      let keep = false;
      try {
        keep = fn(dt);
      } catch (error) {
        console.error("[threejs-lang] animation failed", error);
      }
      if (!keep) animators.delete(fn);
    }
    for (const fn of [...frameHooks]) fn();

    // Keep going while something animates or asked for another frame during this one.
    if (animators.size > 0 || dirty) schedule();
    else lastTime = null;
  }

  return {
    invalidate() {
      dirty = true;
      schedule();
    },
    animate(fn) {
      animators.add(fn);
      schedule();
      return () => void animators.delete(fn);
    },
    onFrame(fn) {
      frameHooks.add(fn);
      return () => void frameHooks.delete(fn);
    },
  };
}
