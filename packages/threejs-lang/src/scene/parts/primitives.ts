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
  clearGeometry,
  createPart,
  disposePart,
  enterAnimation,
  partOptionsSchema,
  partTail,
  readNumber,
  readOptions,
  readSize,
  readSizeNumber,
  readVec3,
  setGeometry,
  vec2Schema,
  vec3Schema,
  warnInvalid,
  type PartInstance,
  type PartProps,
} from "./common";
import { revolveClosedProfile, roundProfileCorners } from "./revolve";

/** A short, stable number for geometry keys (avoids float noise like 0.30000000000000004). */
export const k = (n: number) => +n.toFixed(5);

/**
 * Build a part component from a geometry recipe: `geometry(props, options, warn)` returns the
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
    /** Default centre when `props.at` is omitted (e.g. midpoint of `from` and `to`). */
    at?: [number, number, number];
  } | null,
  /** `flat`: a shape with no thickness (double-sided, no outline). */
  flags: { flat?: boolean } = {},
): ThreeComponent<P, PartInstance> {
  return {
    kind: "object3d",
    create(ctx) {
      const part = createPart(name, new THREE.Mesh());
      if (flags.flat) {
        // Flat shapes are seen from both sides (a clone of the shared material gets DoubleSide),
        // and an inverted hull can't outline something with no thickness.
        part.root.userData.oui3DoubleSide = true;
        part.root.userData.oui3NeedsOwnMaterial = true;
        part.root.userData.oui3NoOutline = true;
      }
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
        if (shape.orient) shape.orient(part.mesh!);
        else part.mesh!.rotation.set(0, 0, 0);
      } else if (part.geometryKey) {
        // Not enough valid input (yet): show nothing rather than a stale or broken shape.
        clearGeometry(part, ctx);
        changed = true;
      }
      const effectiveProps = props.at == null && shape?.at ? { ...props, at: shape.at } : props;
      applyPartCommon(part, effectiveProps, ctx, prev, opts.value);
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
  /** Inner hole radius, for hollow pipes, rings, sleeves and cutaway shells (default 0). */
  inner: z.number().optional(),
  /** Sweep angle in degrees (1..360, default 360); e.g. 220 makes a solid cutaway housing. */
  arc: z.number().optional(),
  /** Start angle in degrees for a partial arc (default: opens the cutaway toward +z). */
  arcStart: z.number().optional(),
  /** Span between two 3D points [x,y,z] instead of setting h, at and axis manually. */
  from: vec3Schema.optional(),
  to: vec3Schema.optional(),
  /** Smoothness around (default 48). */
  segments: z.number().optional(),
});

// The options prop is replaced in place (it keeps its position), so the prompt shows Cyl's own
// options (axis, rTop, inner, arc, …), not only the shared ones.
const cylProps = z.object({
  r: z.number().optional(),
  h: z.number().optional(),
  ...partTail,
  options: cylOptionsSchema.optional(),
});
type CylProps = z.infer<typeof cylProps>;

const UP_AXIS = new THREE.Vector3(0, 1, 0);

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
    "A cylinder of radius r and height h, upright on y (options: axis, rTop for cones/tapers, inner for hollow pipes/rings, arc < 360 for solid cutaway shells, bevel for rounded rims, from/to to span two 3D points).",
  component: partComponent<CylProps, typeof cylOptionsSchema>(
    "Cyl",
    cylOptionsSchema,
    (props, options, warn) => {
      const r = readSizeNumber(props.r, 0.5);
      let hVal = readSizeNumber(props.h, 1);
      if (r.invalid) warn("radius (r)");
      if (hVal.invalid) warn("height (h)");

      let spanDir: THREE.Vector3 | null = null;
      let midpoint: [number, number, number] | undefined;
      if (options.from && options.to) {
        const a = new THREE.Vector3(...readVec3(options.from, [0, 0, 0]).value);
        const b = new THREE.Vector3(...readVec3(options.to, [0, 1, 0]).value);
        const diff = b.clone().sub(a);
        const len = diff.length();
        if (len > 1e-6) {
          hVal = { value: len, invalid: false };
          spanDir = diff.divideScalar(len);
          const mid = a.add(b).multiplyScalar(0.5);
          midpoint = [mid.x, mid.y, mid.z];
        }
      }

      const h = hVal.value;
      const rTop = readNumber(options.rTop, r.value, 0, 1000).value;
      const segments = Math.round(readNumber(options.segments, 48, 3, 128).value);
      const maxOuter = Math.max(r.value, rTop);
      const inner = Math.min(readNumber(options.inner, 0, 0, 1000).value, maxOuter * 0.98);
      const arc = readNumber(options.arc, 360, 1, 360).value;
      const arcStart =
        options.arcStart !== undefined
          ? readNumber(options.arcStart, 0, -360, 360).value
          : undefined;
      const wallThickness =
        inner > 0
          ? Math.max(0.001, Math.min(r.value, rTop || r.value) - inner)
          : Math.min(r.value, rTop || r.value);
      const bevel = Math.min(
        readNumber(options.bevel, 0, 0, 1000).value,
        wallThickness * 0.45,
        h * 0.45,
      );

      const orient = (mesh: THREE.Mesh) => {
        if (spanDir) mesh.quaternion.setFromUnitVectors(UP_AXIS, spanDir);
        else orientToAxis(mesh, options.axis);
      };

      // Fast standard path when solid, un-bevelled and full 360°.
      if (!(inner > 1e-5) && !(bevel > 1e-5) && arc >= 359.999) {
        const key = `cyl:${k(r.value)}:${k(rTop)}:${k(h)}:${segments}`;
        return {
          key,
          make: () => new THREE.CylinderGeometry(rTop, r.value, h, segments),
          orient,
          at: midpoint,
        };
      }

      const key = `cyl-cad:${k(r.value)}:${k(rTop)}:${k(inner)}:${k(h)}:${k(bevel)}:${k(arc)}:${arcStart === undefined ? "auto" : k(arcStart)}:${segments}`;
      return {
        key,
        make: () => {
          let closedRing: [number, number][];
          if (inner > 1e-5) {
            const innerBottom = Math.min(inner, r.value * 0.98);
            const innerTop = rTop > inner ? Math.min(inner, rTop * 0.98) : Math.max(0, rTop * 0.8);
            const raw: [number, number][] = [
              [innerBottom, 0],
              [innerBottom, -h / 2],
              [r.value, -h / 2],
              [rTop, h / 2],
              [innerTop, h / 2],
              [innerBottom, 0],
            ];
            closedRing = roundProfileCorners(raw, [1, 2, 3, 4], bevel);
          } else {
            const raw: [number, number][] = [
              [0, -h / 2],
              [r.value, -h / 2],
              [rTop, h / 2],
              [0, h / 2],
              [0, -h / 2],
            ];
            closedRing = roundProfileCorners(raw, rTop > 1e-5 ? [1, 2] : [1], bevel);
          }
          return revolveClosedProfile(closedRing, { segments, arc, arcStart });
        },
        orient,
        at: midpoint,
      };
    },
  ),
});

// ─── Sphere ───

export const sphereOptionsSchema = partOptionsSchema.extend({
  /** Inner cavity radius for hollow shells and layered cutaways (planets, cells, eyes). */
  inner: z.number().optional(),
  /** Sweep angle in degrees (1..360, default 360); e.g. 260 slices out a solid cutaway wedge. */
  arc: z.number().optional(),
  /** Starting angle in degrees for a partial arc. */
  arcStart: z.number().optional(),
  /** Top hemisphere only (domes, caps, lenses, corneas). */
  dome: z.boolean().optional(),
  /** Orientation axis for domes or cutaways (default y). */
  axis: axisSchema.optional(),
});

const sphereProps = z.object({
  r: z.number().optional(),
  ...partTail,
  options: sphereOptionsSchema.optional(),
});
type SphereProps = z.infer<typeof sphereProps>;

export const Sphere = defineComponent({
  name: "Sphere",
  props: sphereProps,
  description:
    "A sphere of radius r: balls, bulbs, joints, planets, cells, atoms (options: dome for a hemisphere cap/lens, inner + arc < 360 for solid layered cutaways).",
  component: partComponent<SphereProps, typeof sphereOptionsSchema>(
    "Sphere",
    sphereOptionsSchema,
    (props, options, warn) => {
      const r = readSizeNumber(props.r, 0.5);
      if (r.invalid) warn("radius (r)");
      const inner = Math.min(readNumber(options.inner, 0, 0, 1000).value, r.value * 0.98);
      const arc = readNumber(options.arc, 360, 1, 360).value;
      const arcStart =
        options.arcStart !== undefined
          ? readNumber(options.arcStart, 0, -360, 360).value
          : undefined;
      const dome = options.dome === true;

      if (!(inner > 1e-5) && !dome && arc >= 359.999) {
        return {
          key: `sphere:${k(r.value)}`,
          make: () => new THREE.SphereGeometry(r.value, 48, 32),
          orient: (mesh) => orientToAxis(mesh, options.axis),
        };
      }

      const key = `sphere-cad:${k(r.value)}:${k(inner)}:${dome ? 1 : 0}:${k(arc)}:${arcStart === undefined ? "auto" : k(arcStart)}`;
      return {
        key,
        make: () => {
          // Sample the meridian from bottom (-90° or 0° for a dome) up to the top pole (+90°).
          const steps = dome ? 16 : 32;
          const startLat = dome ? 0 : -Math.PI / 2;
          const endLat = Math.PI / 2;
          const ring: [number, number][] = [];
          for (let i = 0; i <= steps; i++) {
            const lat = startLat + ((endLat - startLat) * i) / steps;
            ring.push([Math.max(0, r.value * Math.cos(lat)), r.value * Math.sin(lat)]);
          }
          if (inner > 1e-5) {
            for (let i = steps; i >= 0; i--) {
              const lat = startLat + ((endLat - startLat) * i) / steps;
              ring.push([Math.max(0, inner * Math.cos(lat)), inner * Math.sin(lat)]);
            }
          } else if (dome) {
            ring.push([0, 0]);
          }
          ring.push([ring[0]![0], ring[0]![1]]);
          return revolveClosedProfile(ring, { segments: 48, arc, arcStart });
        },
        orient: (mesh) => orientToAxis(mesh, options.axis),
      };
    },
  ),
});

// ─── Torus ───

export const torusOptionsSchema = partOptionsSchema.extend({
  /** Ring normal axis (default y: lies flat in x–z). */
  axis: axisSchema.optional(),
  /** Sweep angle in degrees (1..360, default 360) for arches, handles and C-rings. */
  arc: z.number().optional(),
});

const torusProps = z.object({
  r: z.number().optional(),
  tube: z.number().optional(),
  ...partTail,
  options: torusOptionsSchema.optional(),
});
type TorusProps = z.infer<typeof torusProps>;

export const Torus = defineComponent({
  name: "Torus",
  props: torusProps,
  description:
    "A ring (doughnut) of radius r and tube thickness `tube`, lying flat in x–z unless options.axis or rotate turns it (options.arc < 360 makes an arch or C-ring): rings, tyres, seals, coils, handles.",
  component: partComponent<TorusProps, typeof torusOptionsSchema>(
    "Torus",
    torusOptionsSchema,
    (props, options, warn) => {
      const r = readSizeNumber(props.r, 0.5);
      const tube = readSizeNumber(props.tube, 0.15);
      if (r.invalid) warn("radius (r)");
      if (tube.invalid) warn("tube");
      const arc = readNumber(options.arc, 360, 1, 360).value;
      const arcRad = THREE.MathUtils.degToRad(arc);
      return {
        key: `torus:${k(r.value)}:${k(tube.value)}:${k(arc)}`,
        // three builds a torus in x–y (hole along z); rotateX(+90°) lays it flat around y.
        make: () =>
          new THREE.TorusGeometry(r.value, tube.value, 24, 64, arcRad).rotateX(Math.PI / 2),
        orient: (mesh) => orientToAxis(mesh, options.axis),
      };
    },
  ),
});

// ─── Plane ───

const planeProps = z.object({ size: vec2Schema.optional(), ...partTail });
type PlaneProps = z.infer<typeof planeProps>;

export const Plane = defineComponent({
  name: "Plane",
  props: planeProps,
  description:
    "A flat rectangle [width, height] facing +z (rotate it to lay it down): floors, labels, screens, cut planes.",
  component: partComponent<PlaneProps, typeof partOptionsSchema>(
    "Plane",
    partOptionsSchema,
    (props, _options, warn) => {
      const size = readSize(
        Array.isArray(props.size) ? [props.size[0], props.size[1], 1] : props.size,
        [1, 1, 1],
      );
      if (size.invalid && props.size !== undefined) warn("size");
      const [w, h] = size.value;
      return { key: `plane:${k(w)}:${k(h)}`, make: () => new THREE.PlaneGeometry(w, h) };
    },
    { flat: true },
  ),
});

// ─── Gear ───

export const gearOptionsSchema = partOptionsSchema.extend({
  /** Axle axis (default z: faces the viewer; "x" or "y" mounts on horizontal/vertical shafts). */
  axis: axisSchema.optional(),
  /** Central axle hole radius (default 0). */
  hole: z.number().optional(),
  /** Radial tooth height (default 0.14 × r). */
  tooth: z.number().optional(),
});

const gearProps = z.object({
  r: z.number().optional(),
  teeth: z.number().optional(),
  depth: z.number().optional(),
  ...partTail,
  options: gearOptionsSchema.optional(),
});
type GearProps = z.infer<typeof gearProps>;

function orientFromZ(mesh: THREE.Mesh, axis: "x" | "y" | "z" | undefined): void {
  if (axis === "x") mesh.rotation.set(0, Math.PI / 2, 0);
  else if (axis === "y") mesh.rotation.set(Math.PI / 2, 0, 0);
  else mesh.rotation.set(0, 0, 0);
}

export const Gear = defineComponent({
  name: "Gear",
  props: gearProps,
  description:
    "A toothed spur gear of outer radius r, tooth count `teeth` and thickness `depth` (options: axis, hole for an axle bore, bevel): clockwork, transmissions, motors, turbines, dials.",
  component: partComponent<GearProps, typeof gearOptionsSchema>(
    "Gear",
    gearOptionsSchema,
    (props, options, warn) => {
      const r = readSizeNumber(props.r, 0.4);
      const teethRead = readNumber(props.teeth, 16, 4, 160);
      const depth = readSizeNumber(props.depth, 0.1);
      if (r.invalid) warn("radius (r)");
      if (teethRead.invalid) warn("teeth");
      if (depth.invalid) warn("depth");
      const teeth = Math.round(teethRead.value);
      const tooth = Math.min(
        readNumber(options.tooth, r.value * 0.15, r.value * 0.02, r.value * 0.48).value,
        r.value * 0.48,
      );
      const rootR = r.value - tooth;
      const hole = Math.min(readNumber(options.hole, 0, 0, 1000).value, rootR * 0.88);
      const defaultBevel = Math.min(0.012, depth.value * 0.18, tooth * 0.25);
      const bevel = Math.min(
        readNumber(options.bevel, defaultBevel, 0, 1000).value,
        depth.value * 0.42,
        tooth * 0.4,
      );
      const key = `gear:${k(r.value)}:${teeth}:${k(depth.value)}:${k(tooth)}:${k(hole)}:${k(bevel)}`;
      return {
        key,
        make: () => {
          const shape = new THREE.Shape();
          // Four angular steps per tooth give tapered trapezoidal gear teeth rather than square blocks.
          const step = (Math.PI * 2) / teeth;
          for (let i = 0; i < teeth; i++) {
            const a0 = i * step;
            const pts: [number, number][] = [
              [rootR, a0],
              [r.value, a0 + step * 0.16],
              [r.value, a0 + step * 0.46],
              [rootR, a0 + step * 0.62],
            ];
            pts.forEach(([rad, ang], idx) => {
              const x = rad * Math.cos(ang);
              const y = rad * Math.sin(ang);
              if (i === 0 && idx === 0) shape.moveTo(x, y);
              else shape.lineTo(x, y);
            });
          }
          shape.closePath();
          if (hole > 1e-5) {
            const bore = new THREE.Path();
            bore.absarc(0, 0, hole, 0, Math.PI * 2, true);
            shape.holes.push(bore);
          }
          const g = new THREE.ExtrudeGeometry(shape, {
            depth: depth.value,
            bevelEnabled: bevel > 1e-5,
            bevelSize: bevel,
            bevelThickness: bevel,
            bevelSegments: 2,
            curveSegments: 8,
          });
          g.translate(0, 0, -depth.value / 2);
          return g;
        },
        orient: (mesh) => orientFromZ(mesh, options.axis),
      };
    },
  ),
});

// ─── Helix ───

export const helixOptionsSchema = partOptionsSchema.extend({
  /** Coil axis (default y, upright; "x" or "z" lays it along that axis). */
  axis: axisSchema.optional(),
});

const helixProps = z.object({
  r: z.number().optional(),
  h: z.number().optional(),
  coils: z.number().optional(),
  wire: z.number().optional(),
  ...partTail,
  options: helixOptionsSchema.optional(),
});
type HelixProps = z.infer<typeof helixProps>;

class HelixCurve extends THREE.Curve<THREE.Vector3> {
  constructor(
    private readonly radius: number,
    private readonly height: number,
    private readonly turns: number,
  ) {
    super();
  }
  override getPoint(t: number, target = new THREE.Vector3()): THREE.Vector3 {
    const angle = t * this.turns * Math.PI * 2;
    return target.set(
      this.radius * Math.cos(angle),
      -this.height / 2 + this.height * t,
      this.radius * Math.sin(angle),
    );
  }
}

export const Helix = defineComponent({
  name: "Helix",
  props: helixProps,
  description:
    "A helical coil of radius r, length h, `coils` turns and wire radius `wire` (options.axis turns it): springs, shock absorbers, electromagnetic coils, inductors, filaments, DNA strands.",
  component: partComponent<HelixProps, typeof helixOptionsSchema>(
    "Helix",
    helixOptionsSchema,
    (props, options, warn) => {
      const r = readSizeNumber(props.r, 0.2);
      const h = readSizeNumber(props.h, 0.8);
      const coils = readNumber(props.coils, 6, 0.25, 80);
      const wire = readSizeNumber(props.wire, 0.025);
      if (r.invalid) warn("radius (r)");
      if (h.invalid) warn("height (h)");
      if (coils.invalid) warn("coils");
      if (wire.invalid) warn("wire");
      const key = `helix:${k(r.value)}:${k(h.value)}:${k(coils.value)}:${k(wire.value)}`;
      return {
        key,
        make: () => {
          const tubularSegments = Math.min(1600, Math.max(24, Math.round(coils.value * 32)));
          return new THREE.TubeGeometry(
            new HelixCurve(r.value, h.value, coils.value),
            tubularSegments,
            wire.value,
            12,
            false,
          );
        },
        orient: (mesh) => orientToAxis(mesh, options.axis),
      };
    },
  ),
});
