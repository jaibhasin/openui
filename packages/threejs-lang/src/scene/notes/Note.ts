/**
 * Note: a pastel sticky note, for an aside next to a 3D part or on a Paper sketch
 * ("tip: the fan pulls air from the back").
 *
 * Where it sits: an "html" component. Where it ends up depends on its parent, and so does what
 * `at` means:
 *   - Inside a Figure, the reconciler wraps the note in a CSS2DObject (an Object3D that carries
 *     a DOM element; CSS2DRenderer moves the element each frame to where that object lands on
 *     screen). `at` is a 3D point `[x, y, z]`; we set the CSS2DObject's position to it.
 *   - Inside a Paper, the reconciler appends it to the Paper's HTML area; `at` is a Paper point
 *     `[x, y]` and `positionOnPaper` places it absolutely over the drawing at that point.
 *   - In a plain layout, `at` is ignored and the note flows inline like any block.
 *
 * `placeFloating` below implements those rules; Badge shares it.
 */
import { z } from "zod/v4";
import { defineComponent, type ThreeComponent } from "../../library";
import { createTypewriter, type Typewriter } from "../../loop/typewriter";
import type { RenderContext } from "../../reconciler/context";
import { vec2Schema } from "../../sketch/Node";
import { positionOnPaper, type PaperHandle } from "../../sketch/Paper";
import { vec3Schema, warnInvalid } from "../parts/common";

/** `at` for floating HTML: a 3D point in a Figure, a Paper point `[x, y]` in a Paper. */
export const floatingAtSchema = z.union([vec3Schema, vec2Schema]);

export const NOTE_COLORS = ["lemon", "peach", "mint", "sky", "lilac"] as const;
export type NoteColor = (typeof NOTE_COLORS)[number];

const noteProps = z.object({
  text: z.string(),
  at: floatingAtSchema,
  color: z.enum(NOTE_COLORS).optional(),
});
type NoteProps = z.infer<typeof noteProps>;

/** Read `at` leniently: 2 or 3 finite numbers, else null. */
export function readFloatingAt(value: unknown): number[] | null {
  if (!Array.isArray(value) || (value.length !== 2 && value.length !== 3)) return null;
  return value.every((v) => typeof v === "number" && Number.isFinite(v))
    ? (value as number[])
    : null;
}

/** What a floating element needs to re-place itself (shared by Note and Badge). */
export interface Floating {
  el: HTMLElement;
  ctx: RenderContext;
  at: number[] | null;
  /** Unsubscribe from the Paper (re-placing when it resizes). */
  unsubscribe: () => void;
}

/** Start a floating element: inside a Paper, re-place it whenever the Paper changes size. */
export function createFloating(ctx: RenderContext, el: HTMLElement): Floating {
  const f: Floating = { el, ctx, at: null, unsubscribe: () => {} };
  const paper: PaperHandle | null = ctx.paper;
  if (paper && !ctx.figure) f.unsubscribe = paper.subscribe(() => placeFloating(f));
  return f;
}

/** Apply a new `at` (warning on an invalid one) and place the element. */
export function setFloatingAt(f: Floating, component: string, value: unknown): void {
  const at = readFloatingAt(value);
  if (value !== undefined && value !== null && !at) warnInvalid(f.ctx, component, "at");
  f.at = at;
  placeFloating(f);
}

/** Place by the rules in the header comment. */
export function placeFloating(f: Floating): void {
  const { ctx, el, at } = f;
  // In a Figure: the CSS2DObject the reconciler wrapped us in.
  const obj = ctx.figure?.css2d.objectFor(el);
  if (obj) {
    obj.position.set(at?.[0] ?? 0, at?.[1] ?? 0, at?.[2] ?? 0);
    ctx.loop.invalidate();
    return;
  }
  if (ctx.paper) {
    positionOnPaper(ctx.paper, el, at ? [at[0]!, at[1]!] : null);
  }
  // A plain layout: nothing to do, the element flows inline.
}

/** A Note: a floating element whose text types out while the reply streams. */
type NoteInstance = Floating & { typer: Typewriter };

const note: ThreeComponent<NoteProps, NoteInstance> = {
  kind: "html",
  create(ctx) {
    const el = document.createElement("div");
    el.className = "oui3-note";
    const typer = createTypewriter(ctx.loop, (text) => {
      el.textContent = text;
      ctx.loop.invalidate();
    });
    return Object.assign(createFloating(ctx, el), { typer });
  },
  update(f, props, ctx) {
    f.typer.set(typeof props.text === "string" ? props.text : "", ctx.view.isStreaming);
    let color: NoteColor = "lemon";
    if (
      typeof props.color === "string" &&
      (NOTE_COLORS as readonly string[]).includes(props.color)
    ) {
      color = props.color as NoteColor;
    } else if (props.color !== undefined && props.color !== null) {
      warnInvalid(ctx, "Note", "color");
    }
    for (const c of NOTE_COLORS) f.el.classList.toggle(`oui3-note-${c}`, c === color);
    setFloatingAt(f, "Note", props.at);
  },
  dispose(f) {
    f.unsubscribe();
    f.typer.stop();
  },
  node: (f) => f.el,
};

export const Note = defineComponent({
  name: "Note",
  props: noteProps,
  description:
    'A sticky note: Note("text", at, color = "lemon"|"peach"|"mint"|"sky"|"lilac"). In a Figure `at` is a 3D point; in a Paper, [x, y] in Paper units.',
  component: note,
});
