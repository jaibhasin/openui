/**
 * Flow: little glowing points streaming along a path: air through a fan, blood through a
 * vessel, packets along a wire.
 *
 *   Flow([[-2, 0, 0], [0, 1, 0], [2, 0, 0]], "#7FB7E6", {speed: 0.6, count: 24})
 *
 * The particles are spread evenly along the path's length and all move at `speed` units per
 * second, wrapping from the end back to the start. Under reduced motion they stay put, still
 * spread evenly, so the path is drawn but nothing moves.
 */
import * as THREE from "three";
import { z } from "zod/v4";
import { defineComponent, type ThreeComponent } from "../../library";
import { prefersReducedMotion } from "../../loop/tween";
import { arrowPoints } from "../callouts/Arrow3D";
import { readNumber, vec3Schema, warnInvalid } from "../parts/common";

const flowOptionsSchema = z.object({
  /** Units per second along the path (default 0.6). */
  speed: z.number().optional(),
  /** How many particles (default 24). */
  count: z.number().optional(),
  /** Particle size in scene units (default 0.03). */
  size: z.number().optional(),
});

const flowProps = z.object({
  path: z.array(vec3Schema),
  color: z.string().optional(),
  options: flowOptionsSchema.optional(),
});
type FlowProps = z.infer<typeof flowProps>;

export const FLOW_DEFAULT_COLOR = "#7FB7E6";
const MAX_COUNT = 2000;

/**
 * The particle state, separate from the component so it can be tested on its own: `set` takes
 * the path and options, `step(dtMs)` moves every particle along by `speed · dt`.
 */
export class FlowSystem {
  readonly geometry = new THREE.BufferGeometry();
  private curve: THREE.CurvePath<THREE.Vector3> | null = null;
  private length = 0;
  /** How far along the path (in units) the first particle is. */
  private travelled = 0;
  speed = 0.6;
  count = 0;

  set(path: THREE.Vector3[], speed: number, count: number): void {
    this.speed = speed;
    if (path.length < 2) {
      this.curve = null;
      this.length = 0;
    } else {
      const curve = new THREE.CurvePath<THREE.Vector3>();
      for (let i = 1; i < path.length; i++) curve.add(new THREE.LineCurve3(path[i - 1]!, path[i]!));
      this.curve = curve;
      this.length = curve.getLength();
      // Framing uses the path itself, not wherever the particles happen to be.
      this.geometry.boundingBox = new THREE.Box3().setFromPoints(path);
      this.geometry.boundingSphere = this.geometry.boundingBox.getBoundingSphere(
        new THREE.Sphere(),
      );
    }
    const n = this.curve ? count : 0;
    if (n !== this.count || !this.geometry.getAttribute("position")) {
      this.count = n;
      this.geometry.setAttribute(
        "position",
        new THREE.BufferAttribute(new Float32Array(Math.max(n, 1) * 3), 3),
      );
      this.geometry.setDrawRange(0, n);
    }
    this.place();
  }

  /** Advance by `dtMs` milliseconds. */
  step(dtMs: number): void {
    if (!this.curve || this.length <= 0) return;
    this.travelled = (this.travelled + (this.speed * dtMs) / 1000) % this.length;
    if (this.travelled < 0) this.travelled += this.length;
    this.place();
  }

  /** Arc-length position (0..length) of particle `i`. */
  distanceOf(i: number): number {
    if (this.length <= 0) return 0;
    return (this.travelled + (i / this.count) * this.length) % this.length;
  }

  private place(): void {
    const attr = this.geometry.getAttribute("position") as THREE.BufferAttribute;
    if (!this.curve || !attr) return;
    const p = new THREE.Vector3();
    for (let i = 0; i < this.count; i++) {
      this.curve.getPointAt(this.distanceOf(i) / this.length, p);
      attr.setXYZ(i, p.x, p.y, p.z);
    }
    attr.needsUpdate = true;
  }
}

function isColor(value: string): boolean {
  return /^#([0-9a-f]{3}|[0-9a-f]{6})$/i.test(value) || value.toLowerCase() in THREE.Color.NAMES;
}

interface FlowInstance {
  system: FlowSystem;
  points: THREE.Points;
  material: THREE.PointsMaterial;
  stop: (() => void) | null;
}

const flow: ThreeComponent<FlowProps, FlowInstance> = {
  kind: "object3d",
  create() {
    const system = new FlowSystem();
    const material = new THREE.PointsMaterial({
      color: FLOW_DEFAULT_COLOR,
      size: 0.03,
      sizeAttenuation: true,
      transparent: true,
      depthWrite: false,
    });
    const points = new THREE.Points(system.geometry, material);
    points.name = "Flow";
    return { system, points, material, stop: null };
  },
  update(inst, props, ctx) {
    const opts = flowOptionsSchema.safeParse(props.options ?? {});
    const o = opts.success ? opts.data : {};
    if (!opts.success) warnInvalid(ctx, "Flow", "options");
    const speed = readNumber(o.speed, 0.6, -100, 100).value;
    const count = Math.round(readNumber(o.count, 24, 1, MAX_COUNT).value);
    const size = readNumber(o.size, 0.03, 0.001, 10).value;
    const path = arrowPoints(props.path);
    if (path.length < 2) warnInvalid(ctx, "Flow", "path (a flow needs at least 2 points)");

    inst.system.set(path, speed, count);
    inst.material.size = size;
    const color = typeof props.color === "string" ? props.color : FLOW_DEFAULT_COLOR;
    if (isColor(color)) inst.material.color.set(color);
    else if (!ctx.view.isStreaming) {
      // Mid-stream "#7F" is half a colour: keep the current one until it's complete.
      warnInvalid(ctx, "Flow", "color");
      inst.material.color.set(FLOW_DEFAULT_COLOR);
    }

    const moving = inst.system.count > 0 && speed !== 0 && !prefersReducedMotion();
    if (moving && !inst.stop) {
      inst.stop = ctx.loop.animate((dt) => {
        inst.system.step(dt);
        return true;
      });
    } else if (!moving && inst.stop) {
      inst.stop();
      inst.stop = null;
    }
    ctx.figure?.boundsChanged();
    ctx.loop.invalidate();
  },
  dispose(inst) {
    inst.stop?.();
    inst.stop = null;
    inst.system.geometry.dispose();
    inst.material.dispose();
  },
  node: (inst) => inst.points,
};

export const Flow = defineComponent({
  name: "Flow",
  props: flowProps,
  description:
    "Particles streaming along a path of 3D points: airflow, liquid, data packets. options {speed, count, size}.",
  component: flow,
});
