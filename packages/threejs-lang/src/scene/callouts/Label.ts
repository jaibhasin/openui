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
 * at least 1.6 em apart instead of piling up. `side: "above"` / `"below"` puts the tag over or
 * under the object on a vertical leader instead, in a row spread so tags don't overlap: the
 * cutaway-poster look for long objects (an engine, a train, a pipeline). `tone` tints the tag
 * with one of the theme's pastels so related parts can share a colour.
 *
 * Targets are found through the part registry (ctx.parts) by the target's statement id. A target
 * that hasn't streamed in yet, or was deleted by an edit, simply hides the Label.
 */
import { isElementNode } from "@openuidev/lang-core";
import * as THREE from "three";
import type { CSS2DObject } from "three/addons/renderers/CSS2DRenderer.js";
import { z } from "zod/v4";
import { defineComponent, type ThreeComponent } from "../../library";
import { tween } from "../../loop/tween";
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

/** Minimum vertical gap between two tags on the same side, in em. */
export const LABEL_GAP_EM = 1.6;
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
  unsubscribe: () => void;
  stopGrow: () => void;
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
      unsubscribe: () => {},
      stopGrow: () => {},
    };
    // When parts appear or disappear (streaming, edits), re-check the target.
    inst.unsubscribe = ctx.parts.subscribe(() => refresh(inst));
    if (ctx.figure) join(ctx.figure, inst);
    return inst;
  },
  update(inst, props) {
    inst.tag.textContent = typeof props.text === "string" ? props.text : "";
    inst.targetId = idOf(props.target);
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
  const show = !!target && !!inst.tag.textContent && !!inst.ctx.figure;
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
  }
  inst.el.hidden = !show;
  if (inst.ctx.figure) layoutLabels(inst.ctx.figure);
  inst.ctx.loop.invalidate();
}

/** The anchor: the target's box centre, moved to the box face nearest the camera. */
function anchorOf(target: THREE.Object3D, camera: THREE.Camera): THREE.Vector3 | null {
  const box = measureParts(target, false);
  if (box.isEmpty()) {
    target.updateWorldMatrix(true, false);
    return target.getWorldPosition(new THREE.Vector3());
  }
  const centre = box.getCenter(new THREE.Vector3());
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

/** World point → viewport pixels (origin top-left). */
function toScreen(p: THREE.Vector3, camera: THREE.Camera, w: number, h: number) {
  const n = p.clone().project(camera);
  return { x: (n.x * 0.5 + 0.5) * w, y: (-n.y * 0.5 + 0.5) * h };
}

/**
 * Lay out every Label of a Figure: put each CSS2DObject on its anchor, choose sides, place tags
 * outside the object's screen bounds, and spread same-side tags at least 1.6 em apart.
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
    const anchor = anchorOf(target, camera);
    if (!anchor) continue;
    // Place the CSS2DObject (in its parent's space) on the anchor.
    obj.parent?.updateWorldMatrix(true, false);
    obj.position.copy(obj.parent ? obj.parent.worldToLocal(anchor.clone()) : anchor);
    const side = inst.side === "auto" ? figure.sideOf(anchor) : inst.side;
    const s = toScreen(anchor, camera, w, h);
    sides[side].push({ inst, obj, ax: s.x, ay: s.y, y: s.y });
    if (side === "above" || side === "below") sides[side].at(-1)!.y = s.x; // spread along x
  }

  const gap = LABEL_GAP_EM * FONT_PX;
  for (const side of ["left", "right"] as const) {
    const list = sides[side].sort((a, b) => a.ay - b.ay);
    // Top to bottom, push each tag down until it clears the previous one…
    for (let i = 1; i < list.length; i++) {
      list[i]!.y = Math.max(list[i]!.y, list[i - 1]!.y + gap);
    }
    // …then, if that pushed the stack off the bottom, slide it back up.
    const overflow = list.length ? list[list.length - 1]!.y - (h - EDGE_PX) : 0;
    if (overflow > 0) for (const p of list) p.y = Math.max(EDGE_PX, p.y - overflow);

    const tagX =
      side === "left"
        ? Math.max(EDGE_PX, minX - SIDE_MARGIN_PX)
        : Math.min(w - EDGE_PX, maxX + SIDE_MARGIN_PX);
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
