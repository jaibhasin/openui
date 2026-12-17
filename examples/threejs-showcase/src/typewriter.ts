/**
 * Paces streamed text for the page: types it out smoothly and redraws the scene a few times a
 * second.
 *
 * A model (or a replay at 5×) delivers text in uneven chunks, some dozens of letters long. Shown
 * as they arrive, the Stream panel jumps in blocks; handed to the renderer one by one, a big CAD
 * scene re-renders dozens of times a second and the page stutters. The typewriter sits between
 * the stream and the page:
 *
 *   push(text)   the stream so far ──▶ typed out a few letters a frame  ──▶ onText(typed)
 *                                      (catching up on any backlog)
 *                                  ──▶ every renderEveryMs, the typed  ──▶ onRender(typed, true)
 *                                      text so far
 *   end()        once typing has caught up                              ──▶ onRender(full, false)
 *
 * The renderer always gets the typed text, never text that hasn't been typed yet, so the panel
 * and the scene stay in step. Typing never runs ahead of what has arrived, so it works the same
 * for a replay and a live model.
 */

export interface TypewriterOptions {
  /** Called each frame the typed text grows (the Stream panel). */
  onText(typed: string): void;
  /** Called at most every renderEveryMs while streaming, and once at the end with false. */
  onRender(text: string, isStreaming: boolean): void;
  /** The shortest time between two streaming onRender calls (default 250 ms: 4 a second). */
  renderEveryMs?: number;
  /**
   * How quickly typing catches up on text that has arrived: each frame types the share of the
   * backlog this time constant gives (default 120 ms), so a big chunk is typed out over about
   * that long instead of appearing at once.
   */
  catchUpMs?: number;
  /** The slowest typing, in letters a second, so the last letters never crawl (default 60). */
  minLettersPerSecond?: number;
  /** Ask for the next frame; returns a cancel function. Default: requestAnimationFrame. */
  frame?: (cb: (now: number) => void) => () => void;
}

export interface Typewriter {
  /** The full text streamed so far (it only grows, or is replaced by a new stream). */
  push(text: string): void;
  /** The stream has ended: finish typing, then render the whole text with isStreaming=false. */
  end(): void;
  /** Stop: no more callbacks. */
  stop(): void;
}

const rafFrame = (cb: (now: number) => void) => {
  const id = requestAnimationFrame(cb);
  return () => cancelAnimationFrame(id);
};

export function createTypewriter(opts: TypewriterOptions): Typewriter {
  const {
    onText,
    onRender,
    renderEveryMs = 250,
    catchUpMs = 120,
    minLettersPerSecond = 60,
    frame = rafFrame,
  } = opts;

  let target = "";
  let typed = 0;
  let ended = false;
  let stopped = false;
  let cancelFrame: (() => void) | null = null;
  let lastFrame: number | null = null;
  /** When the scene was last rendered (null: not yet), and how much text it got. */
  let lastRender: number | null = null;
  let rendered = -1;

  function schedule() {
    if (stopped || cancelFrame) return;
    cancelFrame = frame(tick);
  }

  function tick(now: number) {
    cancelFrame = null;
    if (stopped) return;
    const dt = lastFrame === null ? 16 : Math.min(now - lastFrame, 250);
    lastFrame = now;

    const backlog = target.length - typed;
    if (backlog > 0) {
      // Type a share of the backlog (catching up smoothly), but never slower than the minimum.
      const share = backlog * (1 - Math.exp(-dt / catchUpMs));
      const step = Math.max(share, (minLettersPerSecond * dt) / 1000, 1);
      typed = Math.min(target.length, typed + Math.round(step));
      onText(target.slice(0, typed));
    }

    const caughtUp = typed >= target.length;
    if (ended && caughtUp) {
      onRender(target, false);
      stopped = true;
      return;
    }
    if (typed !== rendered && (lastRender === null || now - lastRender >= renderEveryMs)) {
      lastRender = now;
      rendered = typed;
      onRender(target.slice(0, typed), true);
    }
    if (!caughtUp || typed !== rendered) schedule();
    else lastFrame = null; // idle: the next push starts timing afresh
  }

  return {
    push(text) {
      if (stopped || ended) return;
      // A stream that doesn't extend what's typed (a fresh one) starts typing again from where
      // the two agree.
      if (!text.startsWith(target.slice(0, typed))) {
        let same = 0;
        while (same < typed && same < text.length && text[same] === target[same]) same++;
        typed = same;
        rendered = -1;
      }
      target = text;
      schedule();
    },
    end() {
      if (stopped) return;
      ended = true;
      schedule();
    },
    stop() {
      stopped = true;
      cancelFrame?.();
      cancelFrame = null;
    },
  };
}
