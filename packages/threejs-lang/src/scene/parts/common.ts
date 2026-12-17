/**
 * What every 3D part shares: lenient argument parsing, transforms, materials, the enter
 * animation, the ink outline hookup and click handling.
 *
 * ── The argument shape ──────────────────────────────────────────────────────────────────────
 * OpenUI Lang arguments are positional, so every part takes the same shape:
 *
 *   Box(size, at, mat, options, onClick)
 *       └ essentials ┘  └ one object ┘ └ an action ┘
 *
 * Essentials first keeps typical lines short; everything else lives in one `options` object
 * (`{ rotate: [0, 45, 0], bevel: 0.05 }`), so a model never writes runs of `null`.
 *
 * ── Leniency ────────────────────────────────────────────────────────────────────────────────
 * A model writes these values, and while streaming they arrive half-typed. Nothing here throws on
 * a bad value: a missing or invalid number falls back to its default, sizes are clamped to
 * 0.001..1000, and one `console.warn` (per renderer, component and problem, only once the stream
 * has ended) names what was wrong.
 *
 * ── Part structure ─────────────────────────────────────────────────────────────────────────
 * Each part is a `THREE.Group` (the "root": position, rotation, scale from the program) holding
 * one `THREE.Mesh` (the shape; a Cyl turns it to its axis). The mesh may hold the outline hull.
 */
import { action, tagSchemaId } from "@openuidev/lang-core";
import * as THREE from "three";
import { z } from "zod/v4";
import { tween } from "../../loop/tween";
import type { RenderContext } from "../../reconciler/context";
import type { FigureHandle } from "../Figure";
import { parseMaterial } from "../materials";
import { applyPulse } from "../motion/effects";
import { attachOutline } from "../outline";

// ─── Schemas (for the prompt; values are re-checked leniently at runtime) ───

/** A 3-number tuple, `[x, y, z]`. Invalid input becomes the default via `.catch`. */
export const vec3Schema = z.tuple([z.number(), z.number(), z.number()]);
/** A 2-number tuple, `[x, y]` (Paper units, sizes, profiles). */
export const vec2Schema = z.tuple([z.number(), z.number()]);
// Name them, so the prompt prints `at?: Vec3` rather than `any` (the prompt explains the names).
tagSchemaId(vec3Schema, "Vec3");
tagSchemaId(vec2Schema, "Vec2");

/** The options every part accepts. */
export const partOptionsSchema = z.object({
  /** Rotation in degrees about x, y, z. */
  rotate: vec3Schema.optional(),
  /** Uniform scale, or per-axis. */
  scale: z.union([z.number(), vec3Schema]).optional(),
  /** Rounded edges radius (Box, Extrude). */
  bevel: z.number().optional(),
  /** The part's name, sent with its onClick action. */
  name: z.string().optional(),
  hidden: z.boolean().optional(),
  /** 0..1; below 1 the part is see-through. */
  opacity: z.number().optional(),
  /** Gently glow to draw attention. */
  pulse: z.boolean().optional(),
  /** The ink outline (default true). */
  outline: z.boolean().optional(),
});

export type PartOptions = z.infer<typeof partOptionsSchema>;

/** The common tail of every part's props: `at, mat, options, onClick`. */
export const partTail = {
  at: vec3Schema.optional(),
  mat: z.string().optional(),
  options: partOptionsSchema.optional(),
  onClick: action().optional(),
};

/** The fields applyPartCommon reads. */
export interface PartProps {
  at?: unknown;
  mat?: unknown;
  options?: unknown;
  onClick?: unknown;
}

// ─── Lenient readers ───

export const SIZE_MIN = 0.001;
export const SIZE_MAX = 1000;
const POSITION_MAX = 1e4;

/** Result of reading a value: the usable value, and whether the input was invalid. */
export interface Read<T> {
  value: T;
  invalid: boolean;
}

const clamp = (v: number, lo: number, hi: number) => Math.min(hi, Math.max(lo, v));

/** A finite number within [min, max], else `fallback`. Missing is not invalid. */
export function readNumber(
  value: unknown,
  fallback: number,
  min = -Infinity,
  max = Infinity,
): Read<number> {
  if (value === undefined || value === null) return { value: fallback, invalid: false };
  if (typeof value !== "number" || !Number.isFinite(value))
    return { value: fallback, invalid: true };
  const c = clamp(value, min, max);
  return { value: c, invalid: c !== value };
}

/** A 3-number array, element by element: bad or missing elements take the fallback's. */
export function readVec3(
  value: unknown,
  fallback: readonly [number, number, number],
  min = -Infinity,
  max = Infinity,
): Read<[number, number, number]> {
  if (value === undefined || value === null) return { value: [...fallback], invalid: false };
  if (!Array.isArray(value)) return { value: [...fallback], invalid: true };
  let invalid = value.length !== 3;
  const out = fallback.map((f, i) => {
    const r = readNumber(value[i], f, min, max);
    if (r.invalid || value[i] === undefined) invalid = true;
    return r.value;
  }) as [number, number, number];
  return { value: out, invalid };
}

/** A size vector: elements clamped to 0.001..1000. */
export function readSize(value: unknown, fallback: readonly [number, number, number]) {
  return readVec3(value, fallback, SIZE_MIN, SIZE_MAX);
}

/** A size scalar clamped to 0.001..1000. */
export function readSizeNumber(value: unknown, fallback: number): Read<number> {
  return readNumber(value, fallback, SIZE_MIN, SIZE_MAX);
}

/** Parse the options object, dropping invalid fields one by one rather than all of them. */
export function readOptions<T extends z.ZodObject>(schema: T, value: unknown): Read<z.infer<T>> {
  if (value === undefined || value === null) return { value: {} as z.infer<T>, invalid: false };
  if (typeof value !== "object" || Array.isArray(value)) {
    return { value: {} as z.infer<T>, invalid: true };
  }
  const out: Record<string, unknown> = {};
  let invalid = false;
  for (const [key, field] of Object.entries(schema.shape)) {
    const v = (value as Record<string, unknown>)[key];
    if (v === undefined) continue;
    const parsed = (field as z.ZodType).safeParse(v);
    if (parsed.success) out[key] = parsed.data;
    else invalid = true;
  }
  return { value: out as z.infer<T>, invalid };
}

// ─── Warnings: once per renderer, component and problem, only after streaming ───

const warned = new WeakMap<object, Set<string>>();

/** Warn once (per renderer) that `component` got a bad `what`. Silent while streaming. */
export function warnInvalid(ctx: RenderContext, component: string, what: string): void {
  if (ctx.view.isStreaming) return;
  let set = warned.get(ctx.view);
  if (!set) warned.set(ctx.view, (set = new Set()));
  const key = `${component}:${what}`;
  if (set.has(key)) return;
  set.add(key);
  console.warn(`[threejs-lang] ${component}: invalid ${what}; using a default or clamped value.`);
}

// ─── The part instance ───

export interface PartInstance {
  /** Positioned, rotated, scaled from the program; what the reconciler places. */
  root: THREE.Group;
  /** The shape (absent for Group-like parts). */
  mesh: THREE.Mesh | null;
  /** The outline hull under `mesh`, when outlines apply. */
  hull: THREE.Mesh | null;
  /** Feature-edge lines drawn on see-through parts (ghost shells), in place of the hull. */
  edges: THREE.LineSegments | null;
  /** Current geometry key in the cache (released on change and dispose). */
  geometryKey: string | null;
  /** The shared material from the cache, before any per-part tweak. */
  baseMaterial: THREE.Material | null;
  /** A per-part clone when opacity or the enter fade apply. */
  ownMaterial: THREE.Material | null;
  /** Program opacity (0..1) and the enter fade (0..1). */
  opacity: number;
  fade: number;
  /** True while the enter animation plays. */
  entering: boolean;
  options: PartOptions;
  /** The component name, for warnings. */
  component: string;
  /** Click: the current action and name (read when clicked). */
  click: { action: unknown; name: string | undefined; ctx: RenderContext } | null;
  /** Extra cleanup (effects such as pulse register here). */
  cleanups: (() => void)[];
  /** True while `options.pulse` is on: the part then needs its own material to glow. */
  pulsing: boolean;
  /** Stops the pulse and puts the base emissive back. */
  pulseStop: (() => void) | null;
}

export function createPart(component: string, mesh: THREE.Mesh | null): PartInstance {
  const root = new THREE.Group();
  root.name = component;
  if (mesh) root.add(mesh);
  const part: PartInstance = {
    root,
    mesh,
    hull: null,
    edges: null,
    geometryKey: null,
    baseMaterial: null,
    ownMaterial: null,
    opacity: 1,
    fade: 1,
    entering: false,
    options: {},
    component,
    click: null,
    cleanups: [],
    pulsing: false,
    pulseStop: null,
  };
  root.userData.oui3Part = part;
  return part;
}

/**
 * Swap the part's geometry to the cached one for `key` (made with `make` the first time),
 * releasing the old key. The mesh stays the same object: only `mesh.geometry` changes.
 * Returns true when the geometry changed.
 */
export function setGeometry(
  part: PartInstance,
  ctx: RenderContext,
  key: string,
  make: () => THREE.BufferGeometry,
): boolean {
  if (!part.mesh || part.geometryKey === key) return false;
  const geometry = ctx.geometries.get(key, make);
  const old = part.geometryKey;
  part.mesh.geometry = geometry;
  part.geometryKey = key;
  if (old) ctx.geometries.release(old);
  syncOutline(part, ctx);
  return true;
}

/** Show nothing (fewer valid points than a shape needs). */
export function clearGeometry(part: PartInstance, ctx: RenderContext): void {
  if (!part.mesh || !part.geometryKey) return;
  ctx.geometries.release(part.geometryKey);
  part.geometryKey = null;
  part.mesh.geometry = EMPTY_GEOMETRY;
  syncOutline(part, ctx);
}

const EMPTY_GEOMETRY = new THREE.BufferGeometry();

/**
 * Apply what every part shares: `at`, `options.rotate/scale/hidden/opacity`, `mat` and
 * `onClick`. Calls `ctx.figure.boundsChanged()` when the transform changed.
 */
export function applyPartCommon(
  part: PartInstance,
  props: PartProps,
  ctx: RenderContext,
  prev: PartProps,
  options: PartOptions = readOptions(partOptionsSchema, props.options).value,
): void {
  const { root, component } = part;
  part.options = options;

  const at = readVec3(props.at, [0, 0, 0], -POSITION_MAX, POSITION_MAX);
  if (at.invalid && props.at !== undefined) warnInvalid(ctx, component, "position (at)");
  const rot = readVec3(options.rotate, [0, 0, 0]);
  const scale = readScale(options.scale);
  if (scale.invalid) warnInvalid(ctx, component, "scale");

  const target = new THREE.Vector3(...scale.value);
  const transformChanged =
    !(root.userData.oui3Rest as THREE.Vector3 | undefined)?.equals(
      new THREE.Vector3(...at.value),
    ) ||
    !sameRotation(root.rotation, rot.value) ||
    !(root.userData.oui3TargetScale as THREE.Vector3 | undefined)?.equals(target) ||
    root.visible === !!options.hidden;

  // The rest position is `at`; a parent Group's explode adds an offset on top (effects.ts).
  const rest = new THREE.Vector3(...at.value);
  root.userData.oui3Rest = rest;
  root.position.copy(rest);
  const offset = root.userData.oui3Offset as THREE.Vector3 | undefined;
  if (offset) root.position.add(offset);
  root.rotation.set(
    THREE.MathUtils.degToRad(rot.value[0]),
    THREE.MathUtils.degToRad(rot.value[1]),
    THREE.MathUtils.degToRad(rot.value[2]),
  );
  root.userData.oui3TargetScale = target;
  if (!part.entering) root.scale.copy(target);
  root.visible = !options.hidden;

  // Material: the shared preset, or a per-part clone for opacity and the enter fade.
  if (part.mesh) {
    if (props.mat !== prev.mat || !part.baseMaterial) {
      const spec = typeof props.mat === "string" ? props.mat : undefined;
      // Mid-stream a material string may be half-typed ("pai", "paint:#26"): keep the current
      // material until it parses, instead of flashing plastic and warning about it.
      const halfTyped = ctx.view.isStreaming && !!spec && !parseMaterial(spec);
      if (!halfTyped || !part.baseMaterial) {
        part.baseMaterial = ctx.materials.get(halfTyped ? undefined : spec);
      }
    }
    const opacity = readNumber(options.opacity, 1, 0, 1);
    if (opacity.invalid) warnInvalid(ctx, component, "opacity");
    part.opacity = opacity.value;
    // A hidden Repeat template never pulses: its copies share its material.
    const wantPulse = !!options.pulse && !ctx.inTemplate;
    if (!wantPulse && part.pulseStop) {
      part.pulseStop();
      part.pulseStop = null;
    }
    part.pulsing = wantPulse;
    refreshMaterial(part);
    if (wantPulse && !part.pulseStop) {
      part.pulseStop = applyPulse(
        () => part.ownMaterial,
        () => part.baseMaterial,
        ctx.loop,
      );
    }
    syncOutline(part, ctx);
  }

  // Click: remembered on the part; the Figure's click manager reads it when clicked.
  if (props.onClick != null && ctx.figure) {
    part.click = { action: props.onClick, name: options.name, ctx };
    ensureClicks(ctx.figure);
  } else {
    part.click = null;
  }

  if (transformChanged) ctx.figure?.boundsChanged();
}

function sameRotation(e: THREE.Euler, deg: [number, number, number]): boolean {
  const r = deg.map((d) => THREE.MathUtils.degToRad(d));
  return (
    Math.abs(e.x - r[0]!) < 1e-9 && Math.abs(e.y - r[1]!) < 1e-9 && Math.abs(e.z - r[2]!) < 1e-9
  );
}

function readScale(value: unknown): Read<[number, number, number]> {
  if (typeof value === "number") {
    const r = readNumber(value, 1, SIZE_MIN, SIZE_MAX);
    return { value: [r.value, r.value, r.value], invalid: r.invalid };
  }
  return readVec3(value, [1, 1, 1], SIZE_MIN, SIZE_MAX);
}

/**
 * Pick the mesh's material: the shared one when fully opaque, else a per-part clone. Shared
 * materials must never be changed for one part, so any per-part look goes on the clone.
 */
export function refreshMaterial(part: PartInstance): void {
  const mesh = part.mesh;
  const base = part.baseMaterial;
  if (!mesh || !base) return;
  const alpha = part.opacity * part.fade;
  const needsOwn = alpha < 1 || part.pulsing || !!part.root.userData.oui3NeedsOwnMaterial;
  if (!needsOwn) {
    if (part.ownMaterial) {
      part.ownMaterial.dispose();
      part.ownMaterial = null;
    }
    mesh.material = base;
    return;
  }
  if (!part.ownMaterial || part.ownMaterial.userData.oui3Source !== base) {
    part.ownMaterial?.dispose();
    part.ownMaterial = base.clone();
    part.ownMaterial.userData.oui3Source = base;
    // clone() doesn't carry shader tweaks (the ghost rim): share the base's.
    part.ownMaterial.onBeforeCompile = base.onBeforeCompile;
    part.ownMaterial.customProgramCacheKey = base.customProgramCacheKey;
  }
  const own = part.ownMaterial;
  if (part.root.userData.oui3DoubleSide) own.side = THREE.DoubleSide;
  own.transparent = alpha < 1 || base.transparent;
  own.opacity = alpha * base.opacity;
  own.depthWrite = alpha >= 1 && base.depthWrite;
  own.needsUpdate = true;
  mesh.material = own;
}

/** Add, keep or remove the ink hull to match the part's material and options. */
export function syncOutline(part: PartInstance, ctx: RenderContext): void {
  const mesh = part.mesh;
  if (!mesh) return;
  syncEdges(part, ctx);
  const want = outlineApplies(part, ctx.figure);
  const key = part.geometryKey;
  const hullKey = part.hull?.userData.oui3GeometryKey as string | undefined;
  if (part.hull && (!want || hullKey !== key)) {
    part.hull.removeFromParent();
    if (hullKey) ctx.geometries.release(`outline:${hullKey}`);
    part.hull = null;
  }
  if (want && !part.hull && key) {
    part.hull = attachOutline(mesh, key, ctx);
    if (part.hull) part.hull.visible = !part.entering;
  }
}

/**
 * See-through parts can't use the ink hull (it would show through them), but a ghosted shell
 * with no lines at all disappears. Like a cutaway illustration, we draw its feature edges
 * instead: the lines where faces meet at an angle (EdgesGeometry), in a darker shade of the
 * part's own colour.
 */
function syncEdges(part: PartInstance, ctx: RenderContext): void {
  const mesh = part.mesh!;
  const want = edgesApply(part, ctx.figure);
  const key = part.geometryKey;
  const edgesKey = part.edges?.userData.oui3GeometryKey as string | undefined;
  if (part.edges && (!want || edgesKey !== key)) removeEdges(part, ctx);
  if (want && !part.edges && key) {
    const source = mesh.geometry;
    const geometry = ctx.geometries.get(`edges:${key}`, () => new THREE.EdgesGeometry(source, 25));
    const material = new THREE.LineBasicMaterial({
      transparent: true,
      opacity: 0.6,
      depthWrite: false,
    });
    const edges = new THREE.LineSegments(geometry, material);
    edges.name = "edges";
    edges.raycast = () => {};
    edges.userData.oui3NoBounds = true;
    edges.userData.oui3GeometryKey = key;
    edges.visible = !part.entering;
    mesh.add(edges);
    part.edges = edges;
  }
  if (part.edges) {
    // A darker shade of the part's colour (ink when it has none), kept in step with its material.
    const base = (part.baseMaterial as THREE.MeshStandardMaterial | null)?.color;
    const colour = (part.edges.material as THREE.LineBasicMaterial).color;
    colour.set(EDGE_INK);
    if (base) colour.lerp(base, 0.45);
  }
}

const EDGE_INK = new THREE.Color("#2b2a28");

function removeEdges(part: PartInstance, ctx: RenderContext): void {
  const edges = part.edges;
  if (!edges) return;
  const key = edges.userData.oui3GeometryKey as string | undefined;
  edges.removeFromParent();
  (edges.material as THREE.Material).dispose();
  if (key) ctx.geometries.release(`edges:${key}`);
  part.edges = null;
}

function edgesApply(part: PartInstance, figure: FigureHandle | null): boolean {
  if (part.root.userData.oui3NoOutline || part.root.userData.oui3NoEdges) return false;
  if (!figure || !figure.outline.enabled || part.options.outline === false) return false;
  const kind = part.baseMaterial?.userData.oui3Kind;
  if (kind === "ghost") return true;
  if (kind === "glow" || kind === "wire") return false;
  if (part.baseMaterial?.userData.oui3Preset === "glass") return false;
  return part.opacity < 1;
}

function outlineApplies(part: PartInstance, figure: FigureHandle | null): boolean {
  if (part.root.userData.oui3NoOutline) return false;
  if (!figure || !figure.outline.enabled || part.options.outline === false) return false;
  if (part.opacity < 1) return false;
  const kind = part.baseMaterial?.userData.oui3Kind;
  if (kind === "glow" || kind === "wire" || kind === "ghost") return false;
  if (part.baseMaterial?.userData.oui3Preset === "glass") return false;
  return true;
}

// ─── Enter animation ───

const ENTER_MS = 250;

/**
 * The enter animation: the part grows from almost nothing to its size while fading in (250 ms,
 * ease-out). Its outline appears when it's done, so the ink line doesn't pop in ahead of the
 * shape. Under reduced motion the part simply appears.
 */
export function enterAnimation(part: PartInstance, ctx: RenderContext): void {
  // A hidden template (Repeat) is never seen: its copies appear at full size at once.
  if (ctx.inTemplate) return;
  part.entering = true;
  part.fade = 0;
  part.root.scale.setScalar(0.001);
  const stop = tween(ctx.loop, {
    from: 0,
    to: 1,
    ms: ENTER_MS,
    onUpdate(t) {
      const target = part.root.userData.oui3TargetScale as THREE.Vector3 | undefined;
      part.root.scale.copy(target ?? new THREE.Vector3(1, 1, 1)).multiplyScalar(Math.max(t, 0.001));
      part.fade = t;
      refreshMaterial(part);
    },
    onDone() {
      part.entering = false;
      part.fade = 1;
      const target = part.root.userData.oui3TargetScale as THREE.Vector3 | undefined;
      if (target) part.root.scale.copy(target);
      refreshMaterial(part);
      if (part.hull) part.hull.visible = true;
      if (part.edges) part.edges.visible = true;
      ctx.loop.invalidate();
    },
  });
  part.cleanups.push(stop);
}

/** Release everything a part holds: geometry, hull, own material, effects. */
export function disposePart(part: PartInstance, ctx: RenderContext): void {
  for (const fn of part.cleanups.splice(0)) fn();
  part.pulseStop?.();
  part.pulseStop = null;
  if (part.hull) {
    const hullKey = part.hull.userData.oui3GeometryKey as string | undefined;
    part.hull.removeFromParent();
    if (hullKey) ctx.geometries.release(`outline:${hullKey}`);
    part.hull = null;
  }
  removeEdges(part, ctx);
  if (part.geometryKey) ctx.geometries.release(part.geometryKey);
  part.geometryKey = null;
  part.ownMaterial?.dispose();
  part.ownMaterial = null;
  part.click = null;
  ctx.figure?.boundsChanged();
}

// ─── Clicks: one raycaster per Figure ───

/**
 * Raycasting is how 3D apps find what's under the mouse: shoot a ray from the camera through the
 * pointer's position and list the meshes it passes through, nearest first. We walk up from each
 * hit to the first part with an `onClick`, and run that part's action through lang-core.
 *
 * One listener per Figure (not per part) handles every click: a `pointerup` that moved less than
 * 4 px since `pointerdown` (so ending an orbit drag isn't a click). Ignored while streaming.
 */
const clickManagers = new WeakMap<FigureHandle, true>();

function ensureClicks(figure: FigureHandle): void {
  if (clickManagers.has(figure)) return;
  clickManagers.set(figure, true);
  const el = figure.element;
  let down: { x: number; y: number } | null = null;
  el.addEventListener("pointerdown", (e) => (down = { x: e.clientX, y: e.clientY }));
  el.addEventListener("pointerup", (e) => {
    const start = down;
    down = null;
    if (start && Math.hypot(e.clientX - start.x, e.clientY - start.y) >= 4) return;
    const part = pickPart(figure, e.clientX, e.clientY);
    const click = part?.click;
    if (!click || click.ctx.view.isStreaming) return;
    click.ctx.view.triggerAction(click.name ?? "", click.ctx.formName, click.action as never);
  });
}

/** The nearest part with an onClick under a viewport point (client px), or null. */
export function pickPart(
  figure: FigureHandle,
  clientX: number,
  clientY: number,
): PartInstance | null {
  const rect = figure.element.getBoundingClientRect();
  if (!(rect.width > 0) || !(rect.height > 0)) return null;
  const ndc = new THREE.Vector2(
    ((clientX - rect.left) / rect.width) * 2 - 1,
    -((clientY - rect.top) / rect.height) * 2 + 1,
  );
  const raycaster = new THREE.Raycaster();
  raycaster.setFromCamera(ndc, figure.camera);
  const hits = raycaster.intersectObjects(figure.root.children, true);
  for (const hit of hits) {
    for (let o: THREE.Object3D | null = hit.object; o; o = o.parent) {
      const part = o.userData.oui3Part as PartInstance | undefined;
      if (part?.click) return part;
    }
  }
  return null;
}
