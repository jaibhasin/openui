/**
 * lock.ts: keeps people out of a rendered program while the host works in it.
 *
 * `inert` does nearly all of it: no pointer, no focus, nothing for a screen reader to press. What it leaves:
 *   - It takes the focus away. The field that had it gets it back afterwards, with the cursor in its place.
 *   - A press, a key or a drag that was on its way when the lock closed still ends in an event. That stops
 *     here, so a slider that is being dragged stays at its last value.
 * It is only for people. The host acts through controls/use.ts, which needs no events.
 */
export interface Lock {
  /** Close it, and get the function that opens it again. The last one to open really opens it. */
  close(): () => void;
  openAll(): void;
}

const LATE = ["click", "keydown", "beforeinput", "input", "change"];

/** `redraw`: a drag that went on for a moment has moved its slider, though not the value. */
export function createLock(root: HTMLElement, redraw: () => void): Lock {
  const closed = new Set<symbol>();
  let giveBack: (() => void) | null = null;

  const stop = (e: Event) => {
    e.stopImmediatePropagation();
    if (e.cancelable) e.preventDefault();
  };

  function shut(): void {
    const active = (root.getRootNode() as Document | ShadowRoot)
      .activeElement as HTMLElement | null;
    giveBack = active && root.contains(active) ? remember(active) : null;
    for (const type of LATE) root.addEventListener(type, stop, true);
    root.setAttribute("inert", "");
    root.setAttribute("aria-busy", "true");
    if (giveBack) active!.blur();
  }

  function open(): void {
    for (const type of LATE) root.removeEventListener(type, stop, true);
    root.removeAttribute("inert");
    root.removeAttribute("aria-busy");
    redraw();
    giveBack?.();
    giveBack = null;
  }

  return {
    close() {
      const mine = Symbol("lock");
      if (closed.size === 0) shut();
      closed.add(mine);
      return () => {
        if (closed.delete(mine) && closed.size === 0) open();
      };
    },
    openAll() {
      if (closed.size === 0) return;
      closed.clear();
      open();
    },
  };
}

/** How to put the focus back, unless the person has gone on somewhere else by then. */
function remember(field: HTMLElement): () => void {
  const { selectionStart, selectionEnd } = field as HTMLInputElement;
  return () => {
    const doc = field.ownerDocument;
    if (!field.isConnected || (doc.activeElement && doc.activeElement !== doc.body)) return;
    field.focus({ preventScroll: true });
    // Email fields have a cursor but don't tell where it is.
    if (selectionStart == null) return;
    (field as HTMLInputElement).setSelectionRange(selectionStart, selectionEnd);
  };
}
