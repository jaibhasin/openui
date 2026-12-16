// Shared test helpers (not a test file itself).

/** A fake requestAnimationFrame: callbacks queue until `step()` runs them. */
export function fakeRaf() {
  const queue: FrameRequestCallback[] = [];
  let now = 0;
  const raf = (cb: FrameRequestCallback) => (queue.push(cb), queue.length);
  return {
    raf,
    pending: () => queue.length,
    /** Run the queued frame callbacks `ms` after the previous step. */
    step(ms = 16) {
      now += ms;
      const run = queue.splice(0);
      for (const cb of run) cb(now);
    },
    /** Step until nothing is queued (at most `max` frames). */
    flush(ms = 16, max = 1000) {
      for (let i = 0; i < max && queue.length; i++) this.step(ms);
    },
  };
}

/** Make `matchMedia("(prefers-reduced-motion: reduce)")` answer `reduce`. */
export function stubReducedMotion(reduce: boolean) {
  window.matchMedia = ((query: string) => ({
    matches: reduce && query.includes("reduce"),
    media: query,
    addEventListener() {},
    removeEventListener() {},
  })) as unknown as typeof window.matchMedia;
}
