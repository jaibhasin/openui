/**
 * Profile shapes: parts made from a list of points, for anything a box or cylinder can't do.
 *
 *   Tube(points, radius)     a pipe through 3D points: wires, ducts, hoses, cables, veins
 *   Lathe(profile)           a 2D outline [radius, y] spun around an axis: nozzles, bottles,
 *                            lenses, vases, bolts — like a potter's wheel or a wood lathe
 *   Extrude(outline, depth)  a flat 2D outline [x, y] pushed into depth: brackets, blades,
 *                            gears, custom plates — like a cookie cutter through dough
 *
 * Points stream in one by one. The geometry is rebuilt (and cached by its points) as they
 * arrive, but the Mesh stays the same object, so nothing flickers. Too few valid points (a tube
 * needs 2, an outline 3) shows nothing, with one warning once the stream has ended.
 */
import * as THREE from "three";
import { z } from "zod/v4";
import { defineComponent } from "../../library";
import {
  partOptionsSchema,
  partTail,
  readNumber,
  readSizeNumber,
  SIZE_MAX,
  vec2Schema,
  vec3Schema,
} from "./common";
import { cylOptionsSchema, k, orientToAxis, partComponent } from "./primitives";

const COORD_MAX = SIZE_MAX;

/** Keep the points that are arrays of `n` finite numbers; report whether any were dropped. */
function validPoints(value: unknown, n: 2 | 3): { points: number[][]; dropped: boolean } {
  if (!Array.isArray(value)) return { points: [], dropped: value != null };
  const points: number[][] = [];
  let dropped = false;
  for (const p of value) {
    if (
      Array.isArray(p) &&
      p.length >= n &&
      p.slice(0, n).every((v) => typeof v === "number" && Number.isFinite(v))
    ) {
      points.push(p.slice(0, n).map((v: number) => Math.max(-COORD_MAX, Math.min(COORD_MAX, v))));
    } else {
      dropped = true;
    }
  }
  return { points, dropped };
}

const keyOf = (points: number[][]) => points.map((p) => p.map(k).join(",")).join(";");

// ─── Tube ───

const tubeProps = z.object({
  points: z.array(vec3Schema),
  radius: z.number().optional(),
  ...partTail,
});
type TubeProps = z.infer<typeof tubeProps>;

export const Tube = defineComponent({
  name: "Tube",
  props: tubeProps,
  description:
    "A round pipe through 3D points [[x,y,z], …] with a radius: wires, cables, ducts, hoses, bent rods.",
  component: partComponent<TubeProps, typeof partOptionsSchema>(
    "Tube",
    partOptionsSchema,
    (props, _options, warn) => {
      const { points, dropped } = validPoints(props.points, 3);
      if (dropped) warn("points");
      const radius = readSizeNumber(props.radius, 0.05);
      if (radius.invalid) warn("radius");
      if (points.length < 2) {
        warn("points (a Tube needs at least 2)");
        return null;
      }
      return {
        key: `tube:${k(radius.value)}:${keyOf(points)}`,
        make: () => {
          // A Catmull-Rom curve passes smoothly through every point (unlike a Bézier, which
          // only passes near its control points), so the model's points are where the pipe goes.
          const curve = new THREE.CatmullRomCurve3(
            points.map((p) => new THREE.Vector3(p[0], p[1], p[2])),
            false,
            "centripetal",
          );
          const segments = Math.min(512, Math.max(16, points.length * 16));
          return new THREE.TubeGeometry(curve, segments, radius.value, 16, false);
        },
      };
    },
  ),
});

// ─── Lathe ───

const latheOptionsSchema = cylOptionsSchema
  .pick({ axis: true, segments: true })
  .extend(partOptionsSchema.shape);
const latheProps = z.object({
  profile: z.array(vec2Schema),
  ...partTail,
  options: latheOptionsSchema.optional(),
});
type LatheProps = z.infer<typeof latheProps>;

export const Lathe = defineComponent({
  name: "Lathe",
  props: latheProps,
  description:
    "A round shape spun from a side profile [[radius, y], …] bottom to top (options.axis turns it): nozzles, bottles, lenses, cones, knobs.",
  component: partComponent<LatheProps, typeof latheOptionsSchema>(
    "Lathe",
    latheOptionsSchema,
    (props, options, warn) => {
      const { points, dropped } = validPoints(props.profile, 2);
      if (dropped) warn("profile");
      // A radius can't be negative: mirror it.
      const profile = points.map(([r, y]) => [Math.abs(r!), y!]);
      if (profile.length < 2) {
        warn("profile (a Lathe needs at least 2 points)");
        return null;
      }
      const segments = Math.round(readNumber(options.segments, 48, 3, 128).value);
      return {
        key: `lathe:${segments}:${keyOf(profile)}`,
        make: () =>
          new THREE.LatheGeometry(
            profile.map(([r, y]) => new THREE.Vector2(r, y)),
            segments,
          ),
        orient: (mesh) => orientToAxis(mesh, options.axis),
      };
    },
  ),
});

// ─── Extrude ───

const extrudeProps = z.object({
  outline: z.array(vec2Schema),
  depth: z.number().optional(),
  ...partTail,
});
type ExtrudeProps = z.infer<typeof extrudeProps>;

export const Extrude = defineComponent({
  name: "Extrude",
  props: extrudeProps,
  description:
    "A flat outline [[x, y], …] given thickness `depth` along z (options.bevel rounds it): brackets, blades, gears, custom plates and logos.",
  component: partComponent<ExtrudeProps, typeof partOptionsSchema>(
    "Extrude",
    partOptionsSchema,
    (props, options, warn) => {
      const { points, dropped } = validPoints(props.outline, 2);
      if (dropped) warn("outline");
      const depth = readSizeNumber(props.depth, 0.1);
      if (depth.invalid) warn("depth");
      if (points.length < 3) {
        warn("outline (an Extrude needs at least 3 points)");
        return null;
      }
      const bevel = Math.min(readNumber(options.bevel, 0, 0, 1000).value, depth.value / 2);
      return {
        key: `extrude:${k(depth.value)}:${k(bevel)}:${keyOf(points)}`,
        make: () => {
          const shape = new THREE.Shape(points.map(([x, y]) => new THREE.Vector2(x, y)));
          const geometry = new THREE.ExtrudeGeometry(shape, {
            depth: depth.value,
            bevelEnabled: bevel > 0,
            bevelSize: bevel,
            bevelThickness: bevel,
            bevelSegments: 3,
            curveSegments: 12,
          });
          // Centre the thickness on z = 0, so `at` places the middle of the plate.
          geometry.translate(0, 0, -depth.value / 2);
          return geometry;
        },
      };
    },
  ),
});
