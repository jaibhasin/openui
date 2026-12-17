/**
 * Repeat: N copies of one part, around a circle or along a line.
 *
 *   blade = Box([0.12, 0.7, 0.02], [0, 0.45, 0], "alu")
 *   fan   = Repeat(blade, 12, { ring: { radius: 0.1, axis: "z" } })
 *
 * Fan blades, compressor stages, connector pins, keyboard keys: without Repeat the model would
 * write twelve near-identical lines.
 *
 * ── The template ────────────────────────────────────────────────────────────────────────────
 * `blade` arrives as a prop (an evaluated element), not as a mounted child. Repeat mounts it
 * itself into a *template host*: a Group that is never added to the scene. The reconciler owns
 * that template part as usual (created once, updated in place while its line streams). Repeat
 * then copies the template's objects. Copies share the template's geometry and materials, so
 * twelve blades cost one geometry on the GPU.
 *
 * The part registry entry for `blade` points at the *first copy* (not the invisible template),
 * so `Label(blade, "blade")` points at something you can see.
 */
import * as THREE from "three";
import { z } from "zod/v4";
import { defineComponent, type ThreeComponent } from "../library";
import type { RenderContext } from "../reconciler/context";
import { applyExplode, applySpin, type Axis } from "./motion/effects";
import {
  applyPartCommon,
  createPart,
  disposePart,
  enterAnimation,
  partOptionsSchema,
  readNumber,
  readOptions,
  readVec3,
  vec3Schema,
  warnInvalid,
  type PartInstance,
} from "./parts/common";

export const REPEAT_MAX = 256;

const layoutSchema = z.object({
  /** Copies evenly around a circle of `radius` about `axis` (default y), across `arc` degrees (default 360). */
  ring: z
    .object({
      radius: z.number(),
      axis: z.enum(["x", "y", "z"]).optional(),
      arc: z.number().optional(),
    })
    .optional(),
  /** Copies in a row, each `step` further along. */
  line: z.object({ step: vec3Schema }).optional(),
});

export const repeatOptionsSchema = partOptionsSchema.extend({
  spin: z.number().optional(),
  spinAxis: z.enum(["x", "y", "z"]).optional(),
  explode: z.number().optional(),
});

const repeatProps = z.object({
  /** The part to copy (a statement name). */
  part: z.any(),
  count: z.number(),
  layout: layoutSchema.optional(),
  at: vec3Schema.optional(),
  options: repeatOptionsSchema.optional(),
});
type RepeatProps = z.infer<typeof repeatProps>;

interface RepeatInstance {
  part: PartInstance;
  spinner: THREE.Group;
  templateHost: THREE.Group;
  clones: THREE.Object3D[];
  /** What the clones were copied from: rebuild them when it changes. */
  signature: string;
  /** Registry ids pointed at the first clone. */
  ids: string[];
  stopSpin: () => void;
  spinKey: string;
}

/** Each axis's outward direction for a ring (the template is moved `radius` along it). */
const RADIAL: Record<Axis, THREE.Vector3> = {
  y: new THREE.Vector3(1, 0, 0),
  x: new THREE.Vector3(0, 1, 0),
  z: new THREE.Vector3(0, 1, 0),
};
const AXIS: Record<Axis, THREE.Vector3> = {
  x: new THREE.Vector3(1, 0, 0),
  y: new THREE.Vector3(0, 1, 0),
  z: new THREE.Vector3(0, 0, 1),
};

/**
 * A copy of `source` that *shares* geometry and materials. (three's own `clone()` would also
 * deep-copy `userData` through JSON, which can't hold our part bookkeeping.) HTML overlays are
 * not copied.
 */
function shareCopy(source: THREE.Object3D, part: unknown): THREE.Object3D {
  let copy: THREE.Object3D;
  if ((source as THREE.Mesh).isMesh) {
    const mesh = source as THREE.Mesh;
    const m = new THREE.Mesh(mesh.geometry, mesh.material);
    m.renderOrder = mesh.renderOrder;
    if (mesh.userData.oui3Outline) {
      m.raycast = () => {};
      m.userData.oui3Outline = true;
      m.userData.oui3NoBounds = true;
    }
    copy = m;
  } else if ((source as { isCSS2DObject?: boolean }).isCSS2DObject) {
    return new THREE.Object3D();
  } else {
    copy = new THREE.Group();
  }
  copy.name = source.name;
  copy.visible = source.visible;
  if (!source.matrixAutoUpdate) {
    copy.matrixAutoUpdate = false;
    copy.matrix.copy(source.matrix);
  } else {
    copy.position.copy(source.position);
    copy.quaternion.copy(source.quaternion);
    copy.scale.copy(source.scale);
  }
  // A click on a copy runs the template part's onClick.
  if (source.userData.oui3Part) copy.userData.oui3Part = part;
  for (const child of source.children) copy.add(shareCopy(child, part));
  return copy;
}

/** A string that changes whenever the template's look or transform changes. */
function signatureOf(obj: THREE.Object3D): string {
  const parts: string[] = [];
  obj.updateMatrix();
  obj.traverse((o) => {
    o.updateMatrix();
    const mesh = o as THREE.Mesh;
    const mat = mesh.material as THREE.Material | undefined;
    parts.push(
      `${o.id}:${o.visible}:${mesh.geometry?.uuid ?? ""}:${mat?.uuid ?? ""}:${o.matrix.elements.map((e) => e.toFixed(5)).join(",")}`,
    );
  });
  return parts.join("|");
}

const repeat: ThreeComponent<RepeatProps, RepeatInstance> = {
  kind: "object3d",
  create(ctx) {
    const part = createPart("Repeat", null);
    const spinner = new THREE.Group();
    spinner.name = "spinner";
    part.root.add(spinner);
    const templateHost = new THREE.Group();
    templateHost.name = "repeat-template";
    enterAnimation(part, ctx);
    return {
      part,
      spinner,
      templateHost,
      clones: [],
      signature: "",
      ids: [],
      stopSpin: () => {},
      spinKey: "",
    };
  },

  update(inst, props, ctx, prev) {
    const opts = readOptions(repeatOptionsSchema, props.options);
    if (opts.invalid) warnInvalid(ctx, "Repeat", "options");
    applyPartCommon(inst.part, props, ctx, prev, opts.value);

    // Mount (or update) the template part, hidden, with no enter animation.
    ctx.mountChildren(
      props.part,
      { layer: "object3d", parent: inst.templateHost },
      { inTemplate: true },
    );
    const template = inst.templateHost.children[0] ?? null;

    // Count: clamped to 1..256; nonsense renders nothing.
    let count = 0;
    if (typeof props.count === "number" && Number.isFinite(props.count)) {
      count = Math.round(props.count);
      if (count > REPEAT_MAX) {
        warnInvalid(ctx, "Repeat", `count (at most ${REPEAT_MAX})`);
        count = REPEAT_MAX;
      }
      if (count < 1) count = 0;
    } else if (props.count !== undefined) {
      warnInvalid(ctx, "Repeat", "count");
    }

    // Rebuild every copy when the template changed; otherwise only add or drop copies.
    const signature = template ? signatureOf(template) : "";
    if (signature !== inst.signature || !template) {
      for (const c of inst.clones) c.removeFromParent();
      inst.clones = [];
      inst.signature = signature;
    }
    if (template) {
      const templatePart = template.userData.oui3Part;
      while (inst.clones.length < count) {
        const copy = shareCopy(template, templatePart);
        inst.spinner.add(copy);
        inst.clones.push(copy);
      }
    }
    while (inst.clones.length > count) inst.clones.pop()!.removeFromParent();

    if (template) layout(inst, template, props.layout);

    // Spin and explode, as on Group.
    const spin = readNumber(opts.value.spin, 0, -60, 60).value;
    const axis: Axis = opts.value.spinAxis ?? "y";
    const spinKey = `${spin}:${axis}`;
    if (spinKey !== inst.spinKey) {
      inst.spinKey = spinKey;
      inst.stopSpin();
      inst.spinner.rotation.set(0, 0, 0);
      inst.stopSpin = applySpin(inst.spinner, spin, axis, ctx.loop);
    }
    applyExplode(inst.spinner, readNumber(opts.value.explode, 0, 0, 1).value);

    // The registry: the template's ids point at the first copy.
    const node = props.part as { statementId?: string; componentId?: string } | undefined;
    const ids = [...new Set([node?.statementId, node?.componentId])].filter(Boolean) as string[];
    const first = inst.clones[0];
    for (const id of inst.ids) if (!ids.includes(id)) clearId(ctx.parts, id, inst);
    for (const id of ids) {
      if (first) ctx.parts.set(id, first);
      else clearId(ctx.parts, id, inst);
    }
    inst.ids = ids;

    ctx.figure?.boundsChanged();
    ctx.loop.invalidate();
  },

  dispose(inst, ctx) {
    inst.stopSpin();
    for (const id of inst.ids) clearId(ctx.parts, id, inst);
    ctx.mountChildren(null, { layer: "object3d", parent: inst.templateHost });
    for (const c of inst.clones) c.removeFromParent();
    inst.clones = [];
    disposePart(inst.part, ctx);
  },

  node: (inst) => inst.part.root,
};

/** Clear a registry entry if it still points at one of this Repeat's copies. */
function clearId(parts: RenderContext["parts"], id: string, inst: RepeatInstance) {
  const current = parts.get(id);
  if (current && inst.clones.includes(current)) parts.set(id, undefined);
}

/** Place the copies: around a ring, along a line, or (by default) in a row along x. */
function layout(inst: RepeatInstance, template: THREE.Object3D, value: unknown): void {
  const parsed = layoutSchema.safeParse(value ?? {});
  const spec = parsed.success ? parsed.data : {};
  const n = inst.clones.length;
  const basePos = template.position.clone();
  const baseQuat = template.quaternion.clone();

  if (spec.ring) {
    const radius = readNumber(spec.ring.radius, 1, 0, 1000).value;
    const axis: Axis = spec.ring.axis ?? "y";
    const arcDeg = readNumber(spec.ring.arc, 360, 1, 360).value;
    const arcRad = THREE.MathUtils.degToRad(arcDeg);
    const stepDenominator = arcDeg >= 359.999 ? n : Math.max(1, n - 1);
    inst.clones.forEach((clone, i) => {
      // Rotate the template, pushed out by `radius`, around the axis: the template's own
      // transform first, then the turn, so every copy faces outward (or stays pitched) the same way.
      const angle = n <= 1 ? 0 : (i / stepDenominator) * arcRad;
      const turn = new THREE.Quaternion().setFromAxisAngle(AXIS[axis], angle);
      const pos = basePos.clone().addScaledVector(RADIAL[axis], radius).applyQuaternion(turn);
      setRest(clone, pos);
      clone.quaternion.copy(turn).multiply(baseQuat);
    });
    return;
  }

  let step: THREE.Vector3;
  if (spec.line) {
    step = new THREE.Vector3(...readVec3(spec.line.step, [1, 0, 0]).value);
  } else {
    // No layout: a row along x, spaced by the part's width plus a quarter.
    const size = new THREE.Box3().setFromObject(template).getSize(new THREE.Vector3());
    step = new THREE.Vector3(Math.max(size.x * 1.25, 0.1), 0, 0);
  }
  inst.clones.forEach((clone, i) => {
    setRest(clone, basePos.clone().addScaledVector(step, i));
    clone.quaternion.copy(baseQuat);
  });
}

/** Set a copy's rest position (explode offsets are measured from it). */
function setRest(obj: THREE.Object3D, pos: THREE.Vector3) {
  obj.userData.oui3Rest = pos.clone();
  obj.position.copy(pos);
}

export const Repeat = defineComponent({
  name: "Repeat",
  props: repeatProps,
  description:
    "N copies of one part, in a ring (layout.ring: { radius, axis }) or a line (layout.line: { step }): anything repeated around a circle or along a row.",
  component: repeat,
});
