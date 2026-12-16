/**
 * Group: several parts that move, spin or explode as one.
 *
 * In a scene graph a group is a node whose children are positioned relative to it, so a model
 * can build a fan from blades, then place, spin or pull apart the whole fan with one line:
 *
 *   fan = Group([hub, blades], [0, 1, 0], { spin: 2, explode: $explode })
 *
 * Structure: the part root (at, rotate, scale) → a spinner (rotates for `spin`) → the children.
 * Spin lives on its own node so it never fights the program's `rotate`.
 */
import * as THREE from "three";
import { z } from "zod/v4";
import { defineComponent, type ThreeComponent } from "../library";
import { applyExplode, applySpin, type Axis } from "./motion/effects";
import {
  applyPartCommon,
  createPart,
  disposePart,
  enterAnimation,
  partOptionsSchema,
  partTail,
  readNumber,
  readOptions,
  warnInvalid,
  type PartInstance,
} from "./parts/common";

export const groupOptionsSchema = partOptionsSchema.extend({
  /** Revolutions per 10 s (a running fan: 5–20). */
  spin: z.number().optional(),
  /** The spin axis (default y). */
  spinAxis: z.enum(["x", "y", "z"]).optional(),
  /** 0..1: pull the children outward from the centre (read it from a $state for a slider). */
  explode: z.number().optional(),
});

const groupProps = z.object({
  children: z.array(z.any()),
  at: partTail.at,
  options: groupOptionsSchema.optional(),
  onClick: partTail.onClick,
});
type GroupProps = z.infer<typeof groupProps>;

interface GroupInstance {
  part: PartInstance;
  spinner: THREE.Group;
  stopSpin: () => void;
  spinKey: string;
  explode: number;
  explodeQueued: boolean;
  disposed: boolean;
}

const group: ThreeComponent<GroupProps, GroupInstance> = {
  kind: "object3d",
  create(ctx) {
    const part = createPart("Group", null);
    const spinner = new THREE.Group();
    spinner.name = "spinner";
    part.root.add(spinner);
    enterAnimation(part, ctx);
    return {
      part,
      spinner,
      stopSpin: () => {},
      spinKey: "",
      explode: 0,
      explodeQueued: false,
      disposed: false,
    };
  },
  update(inst, props, ctx, prev) {
    const opts = readOptions(groupOptionsSchema, props.options);
    if (opts.invalid) warnInvalid(ctx, "Group", "options");
    applyPartCommon(inst.part, props, ctx, prev, opts.value);

    const spin = readNumber(opts.value.spin, 0, -60, 60).value;
    const axis: Axis = opts.value.spinAxis ?? "y";
    const spinKey = `${spin}:${axis}`;
    if (spinKey !== inst.spinKey) {
      inst.spinKey = spinKey;
      inst.stopSpin();
      inst.spinner.rotation.set(0, 0, 0);
      inst.stopSpin = applySpin(inst.spinner, spin, axis, ctx.loop);
    }

    // Explode after this pass, once the children have mounted or moved to their new `at`.
    inst.explode = readNumber(opts.value.explode, 0, 0, 1).value;
    if (!inst.explodeQueued) {
      inst.explodeQueued = true;
      queueMicrotask(() => {
        inst.explodeQueued = false;
        if (inst.disposed) return;
        applyExplode(inst.spinner, inst.explode);
        ctx.figure?.boundsChanged();
        ctx.loop.invalidate();
      });
    }
    ctx.loop.invalidate();
  },
  dispose(inst, ctx) {
    inst.disposed = true;
    inst.stopSpin();
    disposePart(inst.part, ctx);
  },
  node: (inst) => inst.part.root,
  childHost: (inst) => ({ layer: "object3d", parent: inst.spinner }),
};

export const Group = defineComponent({
  name: "Group",
  props: groupProps,
  description:
    "Groups parts so they move, rotate, spin (options.spin) or explode apart (options.explode 0..1) together.",
  component: group,
});
