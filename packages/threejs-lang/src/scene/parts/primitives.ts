/**
 * Primitive parts: the basic shapes most objects are built from.
 *
 * A model builds an iPhone out of six bevelled boxes and one cylinder; the polish comes from
 * materials, lighting and labels, not from complex geometry. Each primitive here follows the
 * part argument shape (common.ts): its dimensions, then `at`, `mat`, `options`, `onClick`.
 *
 * Geometry is cached by every value that shapes it, so twelve identical screws share one
 * geometry, and a streamed size change swaps the mesh's geometry without making a new mesh.
 */
import * as THREE from "three";
import { RoundedBoxGeometry } from "three/addons/geometries/RoundedBoxGeometry.js";
import { z } from "zod/v4";
import { defineComponent, type ThreeComponent } from "../../library";
import {
  applyPartCommon,
  createPart,
  disposePart,
  enterAnimation,
  partOptionsSchema,
  partTail,
  readNumber,
  readOptions,
  readSize,
  readSizeNumber,
  setGeometry,
  vec3Schema,
  warnInvalid,
  type PartInstance,
  type PartProps,
} from "./common";

/** A short, stable number for geometry keys (avoids float noise like 0.30000000000000004). */
export const k = (n: number) => +n.toFixed(5);

/**
 * Build a part component from a geometry recipe: `geometry(props, options, ctx)` returns the
 * cache key and a maker, or null to show nothing. Everything else is shared.
 */
export function partComponent<P extends PartProps, O extends z.ZodObject>(
  name: string,
  optionsSchema: O,
  geometry: (
    props: P,
    options: z.infer<O>,
    warn: (what: string) => void,
  ) => {
    key: string;
    make: () => THREE.BufferGeometry;
    orient?: (mesh: THREE.Mesh) => void;
  } | null,
): ThreeComponent<P, PartInstance> {
  return {
    kind: "object3d",
    create(ctx) {
      const part = createPart(name, new THREE.Mesh());
      enterAnimation(part, ctx);
      return part;
    },
    update(part, props, ctx, prev) {
      const opts = readOptions(optionsSchema, props.options);
      if (opts.invalid) warnInvalid(ctx, name, "options");
      const warn = (what: string) => warnInvalid(ctx, name, what);
      const shape = geometry(props, opts.value, warn);
      let changed = false;
      if (shape) {
        changed = setGeometry(part, ctx, shape.key, shape.make);
        shape.orient?.(part.mesh!);
      }
      applyPartCommon(part, props, ctx, prev, opts.value);
      if (changed) ctx.figure?.boundsChanged();
      ctx.loop.invalidate();
    },
    dispose(part, ctx) {
      disposePart(part, ctx);
    },
    node: (part) => part.root,
  };
}

// ─── Box ───

const boxProps = z.object({ size: vec3Schema.optional(), ...partTail });
type BoxProps = z.infer<typeof boxProps>;

export const Box = defineComponent({
  name: "Box",
  props: boxProps,
  description:
    "A box [width, height, depth]; options.bevel rounds its edges. The workhorse for bodies, boards, screens and chips.",
  component: partComponent<BoxProps, typeof partOptionsSchema>(
    "Box",
    partOptionsSchema,
    (props, options, warn) => {
      const size = readSize(props.size, [1, 1, 1]);
      if (size.invalid && props.size !== undefined) warn("size");
      const [w, h, d] = size.value;
      const bevel = readNumber(options.bevel, 0, 0, 1000).value;
      // Clamp the bevel so it never exceeds half the thinnest side.
      const radius = Math.min(bevel, Math.min(w, h, d) / 2);
      const key = `box:${k(w)}:${k(h)}:${k(d)}:${k(radius)}`;
      return {
        key,
        make: () =>
          radius > 0 ? new RoundedBoxGeometry(w, h, d, 4, radius) : new THREE.BoxGeometry(w, h, d),
      };
    },
  ),
});

// ─── Cyl ───

const axisSchema = z.enum(["x", "y", "z"]);
export const cylOptionsSchema = partOptionsSchema.extend({
  /** The axis the cylinder runs along (default y, upright). */
  axis: axisSchema.optional(),
  /** Top radius, for cones and tapers (default: the same as r). */
  rTop: z.number().optional(),
  /** Smoothness around (default 48). */
  segments: z.number().optional(),
});

const cylProps = z.object({ r: z.number().optional(), h: z.number().optional(), ...partTail });
type CylProps = z.infer<typeof cylProps>;

/**
 * Turn a y-up mesh to run along `axis`. three.js builds cylinders standing on y; a rotation of
 * -90° about z lays it along x, +90° about x lays it along z.
 */
export function orientToAxis(mesh: THREE.Mesh, axis: "x" | "y" | "z" | undefined): void {
  if (axis === "x") mesh.rotation.set(0, 0, -Math.PI / 2);
  else if (axis === "z") mesh.rotation.set(Math.PI / 2, 0, 0);
  else mesh.rotation.set(0, 0, 0);
}

export const Cyl = defineComponent({
  name: "Cyl",
  props: cylProps,
  description:
    "A cylinder of radius r and height h, upright on y (options.axis turns it; options.rTop makes a cone). For lenses, shafts, buttons, pipes.",
  component: partComponent<CylProps, typeof cylOptionsSchema>(
    "Cyl",
    cylOptionsSchema,
    (props, options, warn) => {
      const r = readSizeNumber(props.r, 0.5);
      const h = readSizeNumber(props.h, 1);
      if (r.invalid) warn("radius (r)");
      if (h.invalid) warn("height (h)");
      const rTop = readNumber(options.rTop, r.value, 0, 1000).value;
      const segments = Math.round(readNumber(options.segments, 48, 3, 128).value);
      const key = `cyl:${k(r.value)}:${k(rTop)}:${k(h.value)}:${segments}`;
      return {
        key,
        make: () => new THREE.CylinderGeometry(rTop, r.value, h.value, segments),
        orient: (mesh) => orientToAxis(mesh, options.axis),
      };
    },
  ),
});
