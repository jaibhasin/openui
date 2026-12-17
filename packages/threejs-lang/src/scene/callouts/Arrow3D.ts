/**
 * Arrow3D: a thick, usually glowing arrow through 3D points: data flow, airflow, thrust, force.
 *
 *   Arrow3D([[-2, 0, 0], [0, 0.5, 0], [2, 0, 0]], "glow:#5E8DB5")
 *
 * The shaft is a tube along straight segments between the points; a cone sits on the last
 * point, pointing along the last segment. On enter it draws itself in, growing from the first
 * point to the last over 400 ms (instantly under reduced motion).
 */
import * as THREE from "three";
import { z } from "zod/v4";
import { defineComponent, type ThreeComponent } from "../../library";
import { tween } from "../../loop/tween";
import type { RenderContext } from "../../reconciler/context";
import { attachOutline } from "../outline";
import {
  applyPartCommon,
  clearGeometry,
  createPart,
  disposePart,
  readNumber,
  setGeometry,
  vec3Schema,
  warnInvalid,
  type PartInstance,
} from "../parts/common";
import { k } from "../parts/primitives";

export const ARROW_DEFAULT_MAT = "glow:#5E8DB5";

const arrowOptionsSchema = z.object({
  /** Shaft radius (default 0.018). Scale it with the object: about 1% of its size. */
  r: z.number().optional(),
  /** 0..1: see-through arrows for air, light or force over a part (default 1). */
  opacity: z.number().optional(),
  /** Bend smoothly through the points instead of turning sharp corners (default false). */
  curve: z.boolean().optional(),
});

const arrowProps = z.object({
  points: z.array(vec3Schema),
  mat: z.string().optional(),
  options: arrowOptionsSchema.optional(),
});
type ArrowProps = z.infer<typeof arrowProps>;

interface ArrowInstance {
  part: PartInstance;
  head: THREE.Mesh;
  headKey: string | null;
  headHull: THREE.Mesh | null;
  /** 0..1: how much of the arrow is drawn (the enter animation). */
  grow: number;
  stopGrow: () => void;
  /** Per-instance geometry keys: the draw-in sets a draw range, so the shaft isn't shared. */
  id: number;
}

let nextArrowId = 0;

/** Finite [x, y, z] points, consecutive duplicates removed. */
export function arrowPoints(value: unknown): THREE.Vector3[] {
  if (!Array.isArray(value)) return [];
  const out: THREE.Vector3[] = [];
  for (const p of value) {
    if (!Array.isArray(p) || p.length < 3) continue;
    if (!p.slice(0, 3).every((v) => typeof v === "number" && Number.isFinite(v))) continue;
    const v = new THREE.Vector3(p[0], p[1], p[2]);
    if (!out.length || out[out.length - 1]!.distanceToSquared(v) > 1e-12) out.push(v);
  }
  return out;
}

const UP = new THREE.Vector3(0, 1, 0);

const arrow: ThreeComponent<ArrowProps, ArrowInstance> = {
  kind: "object3d",
  create(ctx) {
    const part = createPart("Arrow3D", new THREE.Mesh());
    const head = new THREE.Mesh();
    head.name = "arrowhead";
    // Framing measures the head at full size even while it's still growing in.
    head.userData.oui3TargetScale = new THREE.Vector3(1, 1, 1);
    part.root.add(head);
    const inst: ArrowInstance = {
      part,
      head,
      headKey: null,
      headHull: null,
      grow: ctx.inTemplate ? 1 : 0,
      stopGrow: () => {},
      id: nextArrowId++,
    };
    if (ctx.inTemplate) return inst;
    inst.stopGrow = tween(ctx.loop, {
      from: 0,
      to: 1,
      ms: 400,
      onUpdate: (v) => {
        inst.grow = v;
        applyGrow(inst);
        ctx.loop.invalidate();
      },
    });
    return inst;
  },
  update(inst, props, ctx, prev) {
    const opts = arrowOptionsSchema.safeParse(props.options ?? {});
    const r = readNumber(opts.success ? opts.data.r : undefined, 0.018, 0.001, 100).value;
    const opacity = opts.success ? opts.data.opacity : undefined;
    const smooth = opts.success && opts.data.curve === true;
    const points = arrowPoints(props.points);
    const { part, head } = inst;

    if (points.length < 2) {
      warnInvalid(ctx, "Arrow3D", "points (an arrow needs at least 2)");
      clearGeometry(part, ctx);
      head.visible = false;
    } else {
      // The head: a cone 3 radii wide and 8 long, its tip at the last point.
      const headLen = r * 8;
      const last = points[points.length - 1]!;
      const { path, dir } =
        smooth && points.length > 2 ? curvedShaft(points, headLen) : straightShaft(points, headLen);
      const key = `arrow#${inst.id}:${k(r)}:${smooth ? "c" : "s"}:${points.map((p) => `${k(p.x)},${k(p.y)},${k(p.z)}`).join(";")}`;
      setGeometry(
        part,
        ctx,
        key,
        () => new THREE.TubeGeometry(path, Math.max(8, (points.length - 1) * 24), r, 12, false),
      );

      const headKey = `arrowhead:${k(r)}`;
      if (inst.headKey !== headKey) {
        head.geometry = ctx.geometries.get(headKey, () =>
          // ConeGeometry points up +y with its tip at +h/2; shift so the tip is at the origin.
          new THREE.ConeGeometry(r * 3, headLen, 20).translate(0, -headLen / 2, 0),
        );
        if (inst.headKey) ctx.geometries.release(inst.headKey);
        inst.headKey = headKey;
      }
      head.position.copy(last);
      head.quaternion.setFromUnitVectors(UP, dir);
      head.visible = true;
    }

    const mat = typeof props.mat === "string" ? props.mat : ARROW_DEFAULT_MAT;
    const prevMat =
      typeof prev.mat === "string" ? prev.mat : prev.points ? ARROW_DEFAULT_MAT : undefined;
    // Arrows never get feature edges, even when see-through (they'd draw as stripes).
    part.root.userData.oui3NoEdges = true;
    applyPartCommon(part, { mat }, ctx, { mat: prevMat }, opacity === undefined ? {} : { opacity });
    head.material = part.mesh!.material;
    syncHeadOutline(inst, ctx);
    applyGrow(inst);
    ctx.figure?.boundsChanged();
    ctx.loop.invalidate();
  },
  dispose(inst, ctx) {
    inst.stopGrow();
    removeHeadOutline(inst, ctx);
    if (inst.headKey) ctx.geometries.release(inst.headKey);
    inst.headKey = null;
    disposePart(inst.part, ctx);
  },
  node: (inst) => inst.part.root,
};

/** A polyline shaft that stops where the head starts (never back past the last corner). */
function straightShaft(points: THREE.Vector3[], headLen: number) {
  const last = points[points.length - 1]!;
  const before = points[points.length - 2]!;
  const dir = last.clone().sub(before).normalize();
  const segLen = last.distanceTo(before);
  const shaftEnd = last.clone().addScaledVector(dir, -Math.min(headLen * 0.8, segLen * 0.9));
  const shaft = [...points.slice(0, -1), shaftEnd];
  const path = new THREE.CurvePath<THREE.Vector3>();
  for (let i = 1; i < shaft.length; i++) path.add(new THREE.LineCurve3(shaft[i - 1]!, shaft[i]!));
  return { path, dir };
}

/**
 * A smooth shaft: a Catmull-Rom spline through every point (it passes through each one, unlike
 * a Bézier), cut short by the head's length, with the head pointing along the curve's end.
 */
function curvedShaft(points: THREE.Vector3[], headLen: number) {
  const curve = new THREE.CatmullRomCurve3(points, false, "centripetal");
  const length = Math.max(curve.getLength(), 1e-6);
  const end = Math.max(0.05, 1 - (headLen * 0.8) / length);
  const samples: THREE.Vector3[] = [];
  const n = Math.max(16, points.length * 16);
  for (let i = 0; i <= n; i++) samples.push(curve.getPointAt((i / n) * end));
  const dir = curve.getTangentAt(1).normalize();
  return { path: new THREE.CatmullRomCurve3(samples, false, "centripetal"), dir };
}

function removeHeadOutline(inst: ArrowInstance, ctx: RenderContext): void {
  if (!inst.headHull) return;
  const key = inst.headHull.userData.oui3GeometryKey as string | undefined;
  inst.headHull.removeFromParent();
  if (key) ctx.geometries.release(`outline:${key}`);
  inst.headHull = null;
}

function syncHeadOutline(inst: ArrowInstance, ctx: RenderContext): void {
  const want = inst.head.visible && !!inst.headKey && inst.part.hull !== null;
  const hullKey = inst.headHull?.userData.oui3GeometryKey as string | undefined;
  if (inst.headHull && (!want || hullKey !== inst.headKey)) removeHeadOutline(inst, ctx);
  if (want && !inst.headHull && inst.headKey) {
    inst.headHull = attachOutline(inst.head, inst.headKey, ctx);
  }
}

/** Show the first `grow` fraction of the shaft; the head and outlines appear when done. */
function applyGrow(inst: ArrowInstance) {
  const geometry = inst.part.mesh?.geometry;
  if (geometry?.index) {
    const total = geometry.index.count;
    // Tube indices run along the length, six per quad: cut on a quad boundary.
    const n = inst.grow >= 1 ? total : Math.floor((total * inst.grow) / 6) * 6;
    geometry.setDrawRange(0, n);
  }
  const done = inst.grow >= 1;
  inst.head.scale.setScalar(done ? 1 : 0.001);
  if (inst.part.hull) inst.part.hull.visible = done && !inst.part.entering;
  if (inst.headHull) inst.headHull.visible = done && !inst.part.entering;
}

export const Arrow3D = defineComponent({
  name: "Arrow3D",
  props: arrowProps,
  description:
    'A thick 3D arrow through points [[x,y,z], …], cone head on the last point: airflow, force, light, motion, data. Use solid "paint:#hex" for crisp ink-outlined CAD arrows, or "glow:#hex" for light/heat. options: r (thickness), opacity, curve (smooth spline).',
  component: arrow,
});
