/**
 * Label: a callout that names a part, like the labels on a product poster.
 *
 *     ●───────────  A-series chip
 *   (anchor)  leader    tag
 *
 * A dot sits on the part (its bounding-box centre, moved to the box face nearest the camera), and
 * a leader line runs sideways to a text tag placed outside the object, on the free side.
 *
 * How it's drawn: the Label is an HTML element, so the reconciler wraps it in a CSS2DObject (see
 * reconcile.ts). Each frame we move that CSS2DObject to the anchor point; CSS2DRenderer then
 * puts the (zero-size) element exactly where the anchor lands on screen. The dot is at the
 * element's origin; the line and tag are offset from there in screen pixels.
 *
 * All Labels of a Figure are laid out together each frame, so tags on the same side are spread
 * at least LABEL_GAP_EM apart, centred on their parts, instead of piling up. `side: "above"` / `"below"` puts the tag over or
 * under the object on a vertical leader instead, in a row spread so tags don't overlap: the
 * cutaway-poster look for long objects (an engine, a train, a pipeline). `tone` tints the tag
 * with one of the theme's pastels so related parts can share a colour.
 *
 * Targets are found through the part registry (ctx.parts) by the target's statement id. A target
 * that hasn't streamed in yet, or was deleted by an edit, simply hides the Label.
 *
 * While the reply streams, a tag types its text out letter by letter (LABEL_TYPE_MS a letter)
 * from the moment it appears, and carries on from where it is when more text arrives, so a
 * label reads like the rest of the stream instead of popping in whole. A Label first drawn
 * outside streaming (a finished reply, a merged edit) shows its text at once.
 */
import { isElementNode } from "@openuidev/lang-core";
import * as THREE from "three";
import type { CSS2DObject } from "three/addons/renderers/CSS2DRenderer.js";
import { z } from "zod/v4";
import { defineComponent, type ThreeComponent } from "../../library";
import { prefersReducedMotion, tween } from "../../loop/tween";
import type { RenderContext } from "../../reconciler/context";
import { measureParts } from "../autoFrame";
import type { FigureHandle } from "../Figure";

const labelOptionsSchema = z.object({
  /** Which side the tag goes on (default auto: the side of the object the part is on). */
  side: z.enum(["left", "right", "above", "below", "auto"]).optional(),
  /** A pastel fill for the tag, to colour-code parts (default: plain paper). */
  tone: z.enum(["sky", "mint", "peach", "lilac", "lemon"]).optional(),
});

type Side = "left" | "right" | "above" | "below";

const labelProps = z.object({
  /** The part to point at (a statement name, e.g. `chip`). */
  target: z.any(),
  text: z.string(),
  options: labelOptionsSchema.optional(),
});
type LabelProps = z.infer<typeof labelProps>;

/**
 * Minimum distance between the centres of two tags on the same side, in em. A tag is about
 * 1.5 em tall (15 px text, its padding and border), so 1.9 em leaves a clear 6 px between
 * neighbours and keeps their leader lines visibly apart.
 */
export const LABEL_GAP_EM = 1.9;
/** How long a tag takes to type one letter while streaming (quick, but still read as typing). */
export const LABEL_TYPE_MS = 22;
/**
 * Per-frame blend toward the true anchor and tag slot while parts move or spin. Lower = steadier
 * text, higher = tighter tracking.
 */
export const LABEL_LAYOUT_SMOOTH = 0.24;
const FONT_PX = 15;
const SIDE_MARGIN_PX = 28;
const EDGE_PX = 6;
/** Minimum gap between two tags in an above/below row. */
const TAG_GAP_PX = 10;

export interface LabelInstance {
  el: HTMLElement;
  dot: HTMLElement;
  line: SVGLineElement;
  svg: SVGSVGElement;
  tag: HTMLElement;
  ctx: RenderContext;
  targetId: string | undefined;
  side: Side | "auto";
  /** 0..1 while the leader line draws out. */
  grow: number;
  shown: boolean;
  /** The tag's full text, and how many of its letters are typed out so far. */
  text: string;
  typed: number;
  unsubscribe: () => void;
  stopGrow: () => void;
  stopTyping: () => void;
  /** Smoothed anchor and screen coords so tags don't shake when the target spins. */
  smoothAnchor: THREE.Vector3 | null;
  smoothAx: number;
  smoothAy: number;
  layoutTargetId: string | undefined;
}

/** Labels per Figure, laid out together. */
const labelsByFigure = new WeakMap<
  FigureHandle,
  { labels: Set<LabelInstance>; stop: () => void }
>();

function idOf(target: unknown): string | undefined {
  if (isElementNode(target)) return target.statementId ?? target.componentId;
  // A list of parts (what `@Each` gives): point at its first one, as a poster labels a row of
  // pins by one of them. (@Each copies share an id; the first copy owns the registry entry.)
  if (Array.isArray(target)) {
    for (const item of target.flat(Infinity)) {
      const id = idOf(item);
      if (id) return id;
    }
    return undefined;
  }
  if (typeof target === "string") return target;
  return undefined;
}

const label: ThreeComponent<LabelProps, LabelInstance> = {
  kind: "html",
  create(ctx) {
    const el = document.createElement("div");
    el.className = "oui3-label";
    el.hidden = true;
    const dot = document.createElement("span");
    dot.className = "oui3-label-dot";
    const svg = document.createElementNS("http://www.w3.org/2000/svg", "svg");
    svg.setAttribute("class", "oui3-label-line");
    const line = document.createElementNS("http://www.w3.org/2000/svg", "line");
    svg.append(line);
    const tag = document.createElement("span");
    tag.className = "oui3-label-tag";
    el.append(svg, dot, tag);

    const inst: LabelInstance = {
      el,
      dot,
      line,
      svg,
      tag,
      ctx,
      targetId: undefined,
      side: "auto",
      grow: 0,
      shown: false,
      text: "",
      typed: 0,
      unsubscribe: () => {},
      stopGrow: () => {},
      stopTyping: () => {},
      smoothAnchor: null,
      smoothAx: 0,
      smoothAy: 0,
      layoutTargetId: undefined,
    };
    // When parts appear or disappear (streaming, edits), re-check the target.
    inst.unsubscribe = ctx.parts.subscribe(() => refresh(inst));
    if (ctx.figure) join(ctx.figure, inst);
    return inst;
  },
  update(inst, props) {
    const text = typeof props.text === "string" ? props.text : "";
    // Keep the letters already typed if the text only grew; restart from where it differs.
    let same = 0;
    const limit = Math.min(inst.typed, text.length);
    while (same < limit && inst.text[same] === text[same]) same++;
    // Outside streaming a new or edited tag appears whole; one still typing finishes its typing.
    const typing = inst.shown && inst.typed < inst.text.length && same === inst.typed;
    inst.text = text;
    inst.typed = inst.ctx.view.isStreaming || typing ? same : text.length;
    inst.tag.textContent = text.slice(0, inst.typed);
    const nextTarget = idOf(props.target);
    if (nextTarget !== inst.targetId) resetLayoutSmooth(inst);
    inst.targetId = nextTarget;
    const options = labelOptionsSchema.safeParse(props.options ?? {});
    inst.side = (options.success && options.data.side) || "auto";
    // Above/below tags need room over and under the object; the Figure reads this to frame.
    inst.el.dataset.place = inst.side;
    const tone = options.success ? options.data.tone : undefined;
    if (tone) inst.tag.dataset.tone = tone;
    else delete inst.tag.dataset.tone;
    refresh(inst);
  },
  dispose(inst) {
    inst.unsubscribe();
    inst.stopGrow();
    inst.stopTyping();
    const figure = inst.ctx.figure;
    const group = figure && labelsByFigure.get(figure);
    if (group) {
      group.labels.delete(inst);
      if (group.labels.size === 0) {
        group.stop();
        labelsByFigure.delete(figure!);
      }
    }
  },
  node: (inst) => inst.el,
};

function join(figure: FigureHandle, inst: LabelInstance) {
  let group = labelsByFigure.get(figure);
  if (!group) {
    const labels = new Set<LabelInstance>();
    group = { labels, stop: figure.onRender(() => layoutLabels(figure)) };
    labelsByFigure.set(figure, group);
  }
  group.labels.add(inst);
}

/** Show or hide a label as its target and text come and go; start the draw-out on first show. */
function refresh(inst: LabelInstance) {
  const target = inst.targetId ? inst.ctx.parts.get(inst.targetId) : undefined;
  const show = !!target && !!inst.text && !!inst.ctx.figure;
  if (show && !inst.shown) {
    inst.shown = true;
    inst.grow = 0;
    inst.stopGrow();
    inst.stopGrow = tween(inst.ctx.loop, {
      from: 0,
      to: 1,
      ms: 250,
      onUpdate: (v) => (inst.grow = v),
    });
  } else if (!show) {
    inst.shown = false;
    resetLayoutSmooth(inst);
  }
  inst.el.hidden = !show;
  if (show) typeOn(inst);
  if (inst.ctx.figure) layoutLabels(inst.ctx.figure);
  inst.ctx.loop.invalidate();
}

/** Type the rest of a shown tag's text, a letter every LABEL_TYPE_MS (reduced motion: at once). */
function typeOn(inst: LabelInstance) {
  inst.stopTyping();
  inst.stopTyping = () => {};
  const from = inst.typed;
  const to = inst.text.length;
  if (from >= to) return;
  inst.stopTyping = tween(inst.ctx.loop, {
    from,
    to,
    ms: (to - from) * LABEL_TYPE_MS,
    ease: (t) => t,
    onUpdate: (v) => {
      const n = Math.floor(v);
      if (n === inst.typed) return;
      inst.typed = n;
      inst.tag.textContent = inst.text.slice(0, n);
    },
  });
}

/** True when the target or anything inside it is driven by a Group's `spin` (spinner node). */
function spinsWithTarget(target: THREE.Object3D): boolean {
  if (target.name === "spinner") return true;
  let spinning = false;
  target.traverse((o) => {
    if (o.name === "spinner") spinning = true;
  });
  if (spinning) return true;
  for (let o: THREE.Object3D | null = target.parent; o; o = o.parent) {
    if (o.name === "spinner") return true;
  }
  return false;
}

function resetLayoutSmooth(inst: LabelInstance) {
  inst.smoothAnchor = null;
  inst.layoutTargetId = undefined;
}

/** Blend a smoothed value toward `to` once per layout pass. */
function smoothScalar(from: number, to: number, t: number): number {
  return from + (to - from) * t;
}

/**
 * The anchor: the target's box centre, on the nearest box face toward the camera.
 * Under a spinning Group we keep the centre so the face does not hop as the mesh turns.
 */
function anchorOf(target: THREE.Object3D, camera: THREE.Camera): THREE.Vector3 | null {
  const box = measureParts(target, false);
  if (box.isEmpty()) {
    target.updateWorldMatrix(true, false);
    return target.getWorldPosition(new THREE.Vector3());
  }
  const centre = box.getCenter(new THREE.Vector3());
  if (spinsWithTarget(target)) return centre;
  const camPos = camera.getWorldPosition(new THREE.Vector3());
  let best = centre;
  let bestDist = Infinity;
  for (const axis of ["x", "y", "z"] as const) {
    for (const end of [box.min[axis], box.max[axis]]) {
      const face = centre.clone();
      face[axis] = end;
      const d = face.distanceToSquared(camPos);
      if (d < bestDist) {
        bestDist = d;
        best = face;
      }
    }
  }
  return best;
}

/** Ease the anchor toward the live point so callout text stays readable while parts move. */
function smoothLayoutPoint(
  inst: LabelInstance,
  anchor: THREE.Vector3,
  screenX: number,
  screenY: number,
): { anchor: THREE.Vector3; ax: number; ay: number } {
  const t = prefersReducedMotion() ? 1 : LABEL_LAYOUT_SMOOTH;
  if (inst.layoutTargetId !== inst.targetId || !inst.smoothAnchor) {
    inst.layoutTargetId = inst.targetId;
    inst.smoothAnchor = anchor.clone();
    inst.smoothAx = screenX;
    inst.smoothAy = screenY;
    return { anchor: inst.smoothAnchor, ax: screenX, ay: screenY };
  }
  inst.smoothAnchor.lerp(anchor, t);
  inst.smoothAx = smoothScalar(inst.smoothAx, screenX, t);
  inst.smoothAy = smoothScalar(inst.smoothAy, screenY, t);
  return { anchor: inst.smoothAnchor, ax: inst.smoothAx, ay: inst.smoothAy };
}

/** World point → viewport pixels (origin top-left). */
function toScreen(p: THREE.Vector3, camera: THREE.Camera, w: number, h: number) {
  const n = p.clone().project(camera);
  return { x: (n.x * 0.5 + 0.5) * w, y: (-n.y * 0.5 + 0.5) * h };
}

/**
 * Lay out every Label of a Figure: put each CSS2DObject on its anchor, choose sides, place tags
 * outside the object's screen bounds, and spread same-side tags LABEL_GAP_EM apart (spreadAround).
 */
export function layoutLabels(figure: FigureHandle): void {
  const group = labelsByFigure.get(figure);
  if (!group) return;
  const size = figure.size();
  const w = size.width || 400;
  const h = size.height || 300;
  const camera = figure.camera;
  camera.updateMatrixWorld();

  // The object's screen bounds: project the corners of the framed box.
  const bounds = figure.bounds().clone();
  figure.root.updateMatrixWorld(true);
  let minX = w / 2;
  let maxX = w / 2;
  let minY = h / 2;
  let maxY = h / 2;
  if (!bounds.isEmpty()) {
    const box = bounds.applyMatrix4(figure.root.matrixWorld);
    minX = Infinity;
    maxX = -Infinity;
    minY = Infinity;
    maxY = -Infinity;
    for (const x of [box.min.x, box.max.x])
      for (const y of [box.min.y, box.max.y])
        for (const z of [box.min.z, box.max.z]) {
          const s = toScreen(new THREE.Vector3(x, y, z), camera, w, h);
          minX = Math.min(minX, s.x);
          maxX = Math.max(maxX, s.x);
          minY = Math.min(minY, s.y);
          maxY = Math.max(maxY, s.y);
        }
  }

  type Placed = { inst: LabelInstance; obj: CSS2DObject; ax: number; ay: number; y: number };
  const sides: Record<Side, Placed[]> = { left: [], right: [], above: [], below: [] };

  for (const inst of group.labels) {
    if (!inst.shown || !inst.targetId) continue;
    const target = inst.ctx.parts.get(inst.targetId);
    const obj = figure.css2d.objectFor(inst.el);
    if (!target || !obj) continue;
    // A part inside a hidden Group (`{ hidden: !$showBoard }`) isn't drawn, so its label
    // shouldn't be either. Checked every frame, so it reappears as soon as the Group is shown.
    const seen = isShown(target);
    inst.el.hidden = !seen;
    if (!seen) continue;
    const rawAnchor = anchorOf(target, camera);
    if (!rawAnchor) continue;
    const rawScreen = toScreen(rawAnchor, camera, w, h);
    const { anchor, ax, ay } = smoothLayoutPoint(inst, rawAnchor, rawScreen.x, rawScreen.y);
    // Place the CSS2DObject (in its parent's space) on the smoothed anchor.
    obj.parent?.updateWorldMatrix(true, false);
    obj.position.copy(obj.parent ? obj.parent.worldToLocal(anchor.clone()) : anchor);
    const side = inst.side === "auto" ? figure.sideOf(anchor) : inst.side;
    sides[side].push({ inst, obj, ax, ay, y: ay });
    if (side === "above" || side === "below") sides[side].at(-1)!.y = ax; // spread along x
  }

  const gap = LABEL_GAP_EM * FONT_PX;
  for (const side of ["left", "right"] as const) {
    const list = sides[side].sort((a, b) => a.ay - b.ay);
    spreadAround(list, gap);
    // If the stack runs off the bottom, slide it back up (and never past the top).
    const overflow = list.length ? list[list.length - 1]!.y - (h - EDGE_PX) : 0;
    if (overflow > 0) for (const p of list) p.y = Math.max(EDGE_PX, p.y - overflow);

    const tagX =
      side === "left"
        ? Math.max(EDGE_PX, minX - SIDE_MARGIN_PX)
        : Math.min(w - EDGE_PX, maxX + SIDE_MARGIN_PX);
    untangle(list, tagX);
    for (const p of list) draw(p.inst, side, tagX - p.ax, p.y - p.ay, p.y);
  }

  // Above and below: one row of tags over (or under) the object, each on a vertical leader,
  // pushed apart left to right so they don't overlap, then slid back inside the viewport.
  for (const side of ["above", "below"] as const) {
    const list = sides[side].sort((a, b) => a.ax - b.ax);
    const widths = list.map((p) => tagWidth(p.inst));
    for (let i = 1; i < list.length; i++) {
      const need = (widths[i - 1]! + widths[i]!) / 2 + TAG_GAP_PX;
      list[i]!.y = Math.max(list[i]!.y, list[i - 1]!.y + need);
    }
    if (list.length) {
      const right = list.at(-1)!.y + widths.at(-1)! / 2 - (w - EDGE_PX);
      if (right > 0) for (const p of list) p.y -= right;
      const left = EDGE_PX - (list[0]!.y - widths[0]! / 2);
      if (left > 0) for (const p of list) p.y += left;
    }
    const tagY =
      side === "above"
        ? Math.max(EDGE_PX + FONT_PX, minY - SIDE_MARGIN_PX)
        : Math.min(h - EDGE_PX - FONT_PX, maxY + SIDE_MARGIN_PX);
    for (const p of list) draw(p.inst, side, p.y - p.ax, tagY - p.ay, tagY);
  }
}

/**
 * Space tags on one side at least `gap` apart, keeping each crowded group centred on its own
 * anchors, so close parts fan their lines out up *and* down instead of all being pushed down.
 *
 * `list` is sorted by anchor y (`ay`); each item's `y` is where its tag goes.
 *
 *   two anchors at y 100 and 104, gap 28
 *     push down only:   tags at 100, 128   (the lower line bends far down, the upper stays flat)
 *     centred (this):   tags at  88, 116   (the pair's middle stays at 102, both lines bend)
 *
 * How: walk top to bottom and merge a tag into the group above it while they'd overlap. A
 * group's tags sit `gap` apart, and the group is centred on the mean of its anchors. Merging
 * can make a group overlap the one above, so it merges again (each tag is merged at most once
 * per group, so this stays linear in practice). Order never changes, so lines don't cross
 * because of the spreading.
 */
export function spreadAround(list: { ay: number; y: number }[], gap: number): void {
  type Group = { first: number; count: number; anchorSum: number; top: number };
  const groups: Group[] = [];
  const centredTop = (g: Group) => g.anchorSum / g.count - ((g.count - 1) * gap) / 2;
  for (let i = 0; i < list.length; i++) {
    let g: Group = { first: i, count: 1, anchorSum: list[i]!.ay, top: list[i]!.ay };
    // While this group starts closer than `gap` below the previous group's last tag, merge.
    while (groups.length) {
      const prev = groups[groups.length - 1]!;
      const prevBottom = prev.top + (prev.count - 1) * gap;
      if (g.top >= prevBottom + gap) break;
      groups.pop();
      g = {
        first: prev.first,
        count: prev.count + g.count,
        anchorSum: prev.anchorSum + g.anchorSum,
        top: 0,
      };
      g.top = centredTop(g);
    }
    groups.push(g);
  }
  for (const g of groups) {
    for (let k = 0; k < g.count; k++) list[g.first + k]!.y = g.top + k * gap;
  }
}

/**
 * Swap tag slots on one side until no two leader lines cross.
 *
 * Tags sit in one column (x = `tagX`), sorted by their anchors' height. That keeps lines apart
 * when the anchors are roughly in a column too, but not when they're far apart sideways:
 *
 *   tag "header pins" (y 85)  ──────────────┐            the pins' anchor is lower, but the
 *   tag "processor"   (y 97)  ──────────┐   └─ pin (y 95)  chip's anchor is further right and
 *                                       └──────── chip (y 80)  higher, so the two lines cross.
 *
 * Swapping the two tags' slots (their y positions, so the spacing stays) uncrosses them. Repeat
 * over neighbours like a bubble sort, at most n passes, until a pass swaps nothing.
 */
export function untangle(list: { ax: number; ay: number; y: number }[], tagX: number): void {
  for (let pass = 0; pass < list.length; pass++) {
    let swapped = false;
    for (let i = 0; i + 1 < list.length; i++) {
      const a = list[i]!;
      const b = list[i + 1]!;
      if (segmentsCross(tagX, a.y, a.ax, a.ay, tagX, b.y, b.ax, b.ay)) {
        [a.y, b.y] = [b.y, a.y];
        // Keep `list` sorted by slot, so neighbours stay neighbours on the next pass.
        list[i] = b;
        list[i + 1] = a;
        swapped = true;
      }
    }
    if (!swapped) return;
  }
}

/** Do segments (x1,y1)–(x2,y2) and (x3,y3)–(x4,y4) cross (strictly, not just touch)? */
function segmentsCross(
  x1: number,
  y1: number,
  x2: number,
  y2: number,
  x3: number,
  y3: number,
  x4: number,
  y4: number,
): boolean {
  // Which side of the line through one segment each end of the other lies on (sign of a 2D
  // cross product). They cross when each segment's ends lie on opposite sides of the other.
  const side = (ax: number, ay: number, bx: number, by: number, px: number, py: number) =>
    Math.sign((bx - ax) * (py - ay) - (by - ay) * (px - ax));
  return (
    side(x1, y1, x2, y2, x3, y3) * side(x1, y1, x2, y2, x4, y4) < 0 &&
    side(x3, y3, x4, y4, x1, y1) * side(x3, y3, x4, y4, x2, y2) < 0
  );
}

/** Is this object drawn: it and every parent visible? (A hidden Group hides its parts.) */
function isShown(obj: THREE.Object3D): boolean {
  for (let o: THREE.Object3D | null = obj; o; o = o.parent) if (!o.visible) return false;
  return true;
}

/** A tag's width in pixels (estimated from its text before the browser has laid it out). */
function tagWidth(inst: LabelInstance): number {
  return inst.tag.offsetWidth || (inst.tag.textContent?.length ?? 0) * FONT_PX * 0.5 + 12;
}

/** Draw one label: the line from the dot to (dx, dy), and the tag there. */
function draw(inst: LabelInstance, side: Side, dx: number, dy: number, screenY: number) {
  const g = inst.grow;
  inst.el.dataset.side = side;
  inst.el.dataset.screenY = screenY.toFixed(1);
  inst.line.setAttribute("x1", "0");
  inst.line.setAttribute("y1", "0");
  inst.line.setAttribute("x2", (dx * g).toFixed(1));
  inst.line.setAttribute("y2", (dy * g).toFixed(1));
  inst.tag.style.left = `${dx}px`;
  inst.tag.style.top = `${dy}px`;
  // The tag grows away from the line: right-aligned on the left side.
  inst.tag.style.transform =
    side === "left"
      ? "translate(-100%, -50%)"
      : side === "right"
        ? "translate(0, -50%)"
        : side === "above"
          ? "translate(-50%, -100%)"
          : "translate(-50%, 0)";
  inst.tag.style.opacity = String(g);
}

export const Label = defineComponent({
  name: "Label",
  props: labelProps,
  description:
    'A callout with a leader line from a part to its name: Label(part, "name"). Label the 3–5 parts that matter. options: side ("left" | "right" | "above" | "below"; above/below suit long objects) and tone (a pastel tag colour to colour-code related parts).',
  component: label,
});
