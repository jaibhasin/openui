/**
 * partKeys.ts: lets a keyboard and a screen reader reach the 3D parts that can be pressed.
 *
 * A canvas is one picture to both of them. So each Figure gets a real, invisible <button> for every part
 * with an `onClick`, from the same list that the host gets (controls/walk.ts):
 *
 *   Tab           into the Figure, to the part that was reached last, and out again
 *   arrow keys    to the nearest part in that direction, as it looks on the screen now
 *   Home, End     the first and the last part
 *   Enter, Space  press it, which runs what a tap runs
 *
 * One stop for the whole Figure, because a board can have 64 squares. The button lies over its part, so
 * the focus ring shows which one it is, and a screen reader finds it by touch too. Pointers go through it
 * to the picture. A part that has nothing to do now, such as a taken square, stays in reach and says that
 * it is disabled; if it went away, the focus would be lost after every move.
 */
import * as THREE from "three";
import type { FigureHandle } from "./Figure";

export interface PartKey {
  /** The same for the same part each time. */
  key: string;
  figure: FigureHandle;
  /** Where it is in the scene. */
  object: THREE.Object3D;
  name: string;
  near: string;
  disabled: boolean;
  /** Runs its action, if it has one to run now. */
  press(): void;
}

export interface PartKeys {
  /** Something was drawn again: the parts may be other ones, or do something else. */
  changed(): void;
  dispose(): void;
}

interface Entry {
  part: PartKey;
  button: HTMLButtonElement;
}

interface Keys {
  root: HTMLElement;
  entries: Entry[];
  /** The one that Tab reaches. */
  current: string | null;
  stop: () => void;
}

/** Small parts still need a ring that can be seen. */
const SMALLEST_PX = 20;
/** Without focus nobody sees the buttons, so they follow the parts only this often. */
const FOLLOW_MS = 500;
/** A simulation draws 60 times a second. Nobody presses Tab that often. */
const SYNC_MS = 200;

/** `partsNow`: the parts there are, in reading order. Null while that can't be told. */
export function createPartKeys(partsNow: () => PartKey[] | null): PartKeys {
  const figures = new Map<FigureHandle, Keys>();
  let synced = -Infinity;
  let waiting: ReturnType<typeof setTimeout> | null = null;

  function sync(): void {
    if (waiting !== null) clearTimeout(waiting);
    waiting = null;
    const parts = partsNow();
    if (!parts) return;
    synced = performance.now();
    const byFigure = new Map<FigureHandle, PartKey[]>();
    for (const part of parts) {
      byFigure.set(part.figure, [...(byFigure.get(part.figure) ?? []), part]);
    }
    for (const [figure, keys] of figures) if (!byFigure.has(figure)) close(figure, keys);
    for (const [figure, own] of byFigure) update(figure, own);
  }

  function open(figure: FigureHandle): Keys {
    const root = figure.element.ownerDocument.createElement("div");
    root.className = "oui3-part-keys";
    root.setAttribute("role", "group");
    figure.element.append(root);
    let followed = -Infinity;
    const keys: Keys = {
      root,
      entries: [],
      current: null,
      stop: figure.onRender(() => {
        const now = performance.now();
        if (!hasFocus(keys) && now - followed < FOLLOW_MS) return;
        followed = now;
        for (const entry of keys.entries) place(entry);
      }),
    };
    root.addEventListener("keydown", (e) => {
      if (e.altKey || e.ctrlKey || e.metaKey) return;
      const at = keys.entries.findIndex(({ button }) => button === e.target);
      const next = at < 0 ? undefined : neighbour(keys.entries, at, e.key);
      if (next === undefined) return;
      e.preventDefault(); // or the page scrolls
      reach(keys, next);
      next?.button.focus();
    });
    root.addEventListener("focusin", (e) => {
      const entry = keys.entries.find(({ button }) => button === e.target);
      if (entry) reach(keys, entry);
      for (const each of keys.entries) place(each);
    });
    figures.set(figure, keys);
    return keys;
  }

  function close(figure: FigureHandle, keys: Keys): void {
    keys.stop();
    keys.root.remove();
    figures.delete(figure);
  }

  function update(figure: FigureHandle, parts: PartKey[]): void {
    const keys = figures.get(figure) ?? open(figure);
    const old = new Map(keys.entries.map((entry) => [entry.part.key, entry]));
    const focused = keys.entries.findIndex(({ button }) => button === activeIn(keys.root));
    const title = figure.element.parentElement?.querySelector(".oui3-figure-title")?.textContent;
    setAttribute(keys.root, "aria-label", title || "3D figure");

    const names = new Map<string, number>();
    for (const { name } of parts) names.set(name, (names.get(name) ?? 0) + 1);
    const copies = new Map<string, number>();
    keys.entries = parts.map((part) => {
      const entry = old.get(part.key) ?? { part, button: createButton(keys) };
      old.delete(part.key);
      entry.part = part;
      const nth = (copies.get(part.name) ?? 0) + 1;
      copies.set(part.name, nth);
      const isOnlyOne = names.get(part.name) === 1;
      const words = isOnlyOne ? part.name : `${part.name} ${nth}`;
      const label = part.near && part.near !== title ? `${words}, ${part.near}` : words;
      setAttribute(entry.button, "aria-label", label);
      setAttribute(entry.button, "aria-disabled", String(part.disabled));
      return entry;
    });
    for (const [i, { button }] of keys.entries.entries()) {
      // Moving a button in the page takes its focus away, so only when it has to.
      if (keys.root.children[i] !== button) {
        keys.root.insertBefore(button, keys.root.children[i] ?? null);
      }
    }
    for (const { button } of old.values()) button.remove();

    const current = keys.entries.find(({ part }) => part.key === keys.current);
    const beside = keys.entries[Math.min(Math.max(focused, 0), keys.entries.length - 1)];
    reach(keys, current ?? beside ?? null);
    // The part that had the focus is gone: go on beside it.
    if (focused >= 0 && !hasFocus(keys)) beside?.button.focus();
  }

  function createButton(keys: Keys): HTMLButtonElement {
    const button = keys.root.ownerDocument.createElement("button");
    button.type = "button";
    button.className = "oui3-part-key";
    button.addEventListener("click", (e) => {
      e.stopPropagation();
      keys.entries.find((one) => one.button === button)?.part.press();
    });
    return button;
  }

  return {
    changed() {
      const isUsed = [...figures.values()].some(hasFocus);
      const wait = synced + SYNC_MS - performance.now();
      if (isUsed || wait <= 0) sync();
      else waiting ??= setTimeout(sync, wait);
    },
    dispose() {
      if (waiting !== null) clearTimeout(waiting);
      for (const [figure, keys] of figures) close(figure, keys);
    },
  };
}

function activeIn(root: HTMLElement): Element | null {
  // Inside a shadow root, the document only knows its host.
  return (root.getRootNode() as Document | ShadowRoot).activeElement;
}

const hasFocus = (keys: Keys) => keys.root.contains(activeIn(keys.root));

function setAttribute(el: Element, name: string, value: string): void {
  if (el.getAttribute(name) !== value) el.setAttribute(name, value);
}

/** Make this the part that Tab comes to. */
function reach(keys: Keys, entry: Entry | null): void {
  keys.current = entry?.part.key ?? null;
  for (const each of keys.entries) {
    const tabIndex = each === entry ? 0 : -1;
    if (each.button.tabIndex !== tabIndex) each.button.tabIndex = tabIndex;
  }
}

// ─── Where a part is on the screen ───

interface Rect {
  left: number;
  top: number;
  width: number;
  height: number;
}

const box = new THREE.Box3();
const corner = new THREE.Vector3();

/** The box around a part in the Figure's viewport, or null when it can't be told. */
function rectOf({ figure, object }: PartKey): Rect | null {
  const { width, height } = figure.size();
  box.setFromObject(object);
  if (box.isEmpty() || !(width > 0) || !(height > 0)) return null;
  let [left, top, right, bottom] = [Infinity, Infinity, -Infinity, -Infinity];
  for (let i = 0; i < 8; i++) {
    corner.set(
      i & 1 ? box.max.x : box.min.x,
      i & 2 ? box.max.y : box.min.y,
      i & 4 ? box.max.z : box.min.z,
    );
    corner.project(figure.camera);
    if (corner.z > 1) return null; // behind the camera
    const [x, y] = [((corner.x + 1) / 2) * width, ((1 - corner.y) / 2) * height];
    [left, right] = [Math.min(left, x), Math.max(right, x)];
    [top, bottom] = [Math.min(top, y), Math.max(bottom, y)];
  }
  // Inside the viewport, so a ring around a part that sticks out is still a ring.
  [left, right] = [Math.max(2, left), Math.min(width - 2, right)];
  [top, bottom] = [Math.max(2, top), Math.min(height - 2, bottom)];
  const w = Math.max(SMALLEST_PX, right - left);
  const h = Math.max(SMALLEST_PX, bottom - top);
  return { left: (left + right - w) / 2, top: (top + bottom - h) / 2, width: w, height: h };
}

function place({ part, button }: Entry): void {
  const rect = rectOf(part);
  if (!rect) return;
  const { style } = button;
  style.transform = `translate(${rect.left.toFixed(1)}px, ${rect.top.toFixed(1)}px)`;
  style.width = `${rect.width.toFixed(1)}px`;
  style.height = `${rect.height.toFixed(1)}px`;
}

const DIRECTIONS: Record<string, [number, number]> = {
  ArrowLeft: [-1, 0],
  ArrowRight: [1, 0],
  ArrowUp: [0, -1],
  ArrowDown: [0, 1],
};

/** Where a key leads from the part at `at`: a part, null for nowhere, undefined for another kind of key. */
function neighbour(entries: Entry[], at: number, key: string): Entry | null | undefined {
  if (key === "Home") return entries[0]!;
  if (key === "End") return entries.at(-1)!;
  const direction = DIRECTIONS[key];
  if (!direction) return undefined;
  const [dx, dy] = direction;
  const centres = entries.map(({ part }) => {
    const rect = rectOf(part);
    return rect && { x: rect.left + rect.width / 2, y: rect.top + rect.height / 2 };
  });
  const from = centres[at];
  // Nothing has been drawn yet: then the order in the program has to do.
  if (!from) return entries[at + (dx + dy)] ?? entries[at]!;
  let best: Entry | null = null;
  let least = Infinity;
  centres.forEach((to, i) => {
    if (!to || i === at) return;
    const [x, y] = [to.x - from.x, to.y - from.y];
    const ahead = x * dx + y * dy;
    const aside = Math.abs(x * dy) + Math.abs(y * dx);
    // Within 60 degrees of straight on, and a step aside costs double.
    if (ahead <= 1 || aside > ahead * 1.75) return;
    const far = ahead + aside * 2;
    if (far < least) [best, least] = [entries[i]!, far];
  });
  return best ?? entries[at]!;
}
