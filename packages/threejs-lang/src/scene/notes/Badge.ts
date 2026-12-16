/**
 * Badge: a numbered step circle (①, ②, ③) — Clicky marks the order of a process with these,
 * over a 3D figure or a Paper sketch.
 *
 * Where it sits: an "html" component with the same placement rules as Note (see Note.ts): a 3D
 * point via its CSS2DObject inside a Figure, a Paper point inside a Paper (absolutely placed in
 * the Paper's overlay, centred on the point), inline in a plain layout.
 */
import { z } from "zod/v4";
import { defineComponent, type ThreeComponent } from "../../library";
import { warnInvalid } from "../parts/common";
import { createFloating, floatingAtSchema, setFloatingAt, type Floating } from "./Note";

const badgeProps = z.object({
  n: z.number(),
  at: floatingAtSchema,
});
type BadgeProps = z.infer<typeof badgeProps>;

const badge: ThreeComponent<BadgeProps, Floating> = {
  kind: "html",
  create(ctx) {
    const el = document.createElement("div");
    el.className = "oui3-badge";
    return createFloating(ctx, el);
  },
  update(f, props, ctx) {
    let text = "";
    if (typeof props.n === "number" && Number.isFinite(props.n)) text = String(props.n);
    else if (typeof props.n === "string") text = props.n;
    else if (props.n !== undefined && props.n !== null) warnInvalid(ctx, "Badge", "n");
    f.el.textContent = text;
    setFloatingAt(f, "Badge", props.at);
  },
  dispose(f) {
    f.unsubscribe();
  },
  node: (f) => f.el,
};

export const Badge = defineComponent({
  name: "Badge",
  props: badgeProps,
  description:
    "A numbered step circle: Badge(1, at). In a Figure `at` is a 3D point; in a Paper, [x, y] in Paper units (the circle is centred there).",
  component: badge,
});
