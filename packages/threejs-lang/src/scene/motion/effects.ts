/**
 * Motion effects shared by parts: spin (a turntable or a running fan) and explode (pull an
 * assembly apart to show how it fits together).
 *
 * Both respect `prefers-reduced-motion`: spin doesn't run, and explode jumps instead of moving
 * (explode is driven by a value, often a Slider, so it never animates on its own anyway).
 */
import * as THREE from "three";
import type { FrameLoop } from "../../loop/frameLoop";
import { prefersReducedMotion } from "../../loop/tween";
import { measureParts } from "../autoFrame";

export type Axis = "x" | "y" | "z";

/**
 * Rotate `obj` about `axis` at `revPer10s` revolutions per 10 seconds, every frame, until the
 * returned stop function is called. Does nothing for 0 or under reduced motion.
 */
export function applySpin(
  obj: THREE.Object3D,
  revPer10s: number,
  axis: Axis,
  loop: FrameLoop,
): () => void {
  if (!Number.isFinite(revPer10s) || revPer10s === 0 || prefersReducedMotion()) return () => {};
  // Radians per millisecond: one revolution is 2π, spread over 10 000 ms / revPer10s.
  const speed = (Math.PI * 2 * revPer10s) / 10000;
  return loop.animate((dt) => {
    obj.rotation[axis] += speed * dt;
    return true;
  });
}

/**
 * Move each direct child of `group` outward from the group's centre: along
 * (child centre − group centre), normalised, times `amount` (0..1) times the group's radius.
 *
 * Positions are offsets from each child's *rest* position (its `at`, stored on the child by
 * applyPartCommon, or remembered on first use), so `explode 0` puts everything back exactly.
 */
export function applyExplode(group: THREE.Object3D, amount: number): void {
  const a = Number.isFinite(amount) ? Math.min(1, Math.max(0, amount)) : 0;
  const children = group.children.filter((c) => !c.userData.oui3NoBounds);

  // Back to rest first, so the measurement doesn't depend on the previous explode.
  for (const child of children) {
    if (!child.userData.oui3Rest) child.userData.oui3Rest = child.position.clone();
    child.userData.oui3Offset = undefined;
    child.position.copy(child.userData.oui3Rest as THREE.Vector3);
  }
  if (a === 0) return;

  // Measure every child (at full size, in the group's own space).
  group.updateMatrixWorld(true);
  const toLocal = new THREE.Matrix4().copy(group.matrixWorld).invert();
  const all = new THREE.Box3();
  const centres = children.map((child) => {
    const box = measureParts(child, false).applyMatrix4(toLocal);
    if (box.isEmpty()) return null;
    all.union(box);
    return box.getCenter(new THREE.Vector3());
  });
  if (all.isEmpty()) return;
  const centre = all.getCenter(new THREE.Vector3());
  const radius = all.getBoundingSphere(new THREE.Sphere()).radius;

  children.forEach((child, i) => {
    const c = centres[i];
    if (!c) return;
    const dir = c.clone().sub(centre);
    // A child right at the centre stays put (there is no "outward" for it).
    if (dir.lengthSq() < 1e-12) return;
    const offset = dir.normalize().multiplyScalar(a * radius);
    child.userData.oui3Offset = offset;
    child.position.copy(child.userData.oui3Rest as THREE.Vector3).add(offset);
  });
}

/** One pulse lasts this long: emissive 0 → 0.6 → 0. */
export const PULSE_MS = 1600;
export const PULSE_PEAK = 0.6;

type Emissive = THREE.Material & { emissive?: THREE.Color; emissiveIntensity?: number };

/**
 * Make a part's emissive glow breathe: every frame, `getMaterial()` (the part's own material
 * clone, never a shared one) gets `base + 0.6 · sin²(π t / 1.6 s)` emissive intensity, so it
 * rises from its base to +0.6 and back each 1.6 s. A material with no emissive colour (black)
 * glows in its own colour. The returned stop function puts the base values back.
 *
 * Under reduced motion the part holds a steady +0.3 instead of breathing.
 */
export function applyPulse(
  getMaterial: () => THREE.Material | null,
  getBase: () => THREE.Material | null,
  loop: FrameLoop,
): () => void {
  let t = 0;
  const write = (extra: number) => {
    const m = getMaterial() as Emissive | null;
    const base = getBase() as Emissive | null;
    if (!m || !base || !m.emissive || !base.emissive) return;
    const baseColor = base.emissive;
    const black = baseColor.r === 0 && baseColor.g === 0 && baseColor.b === 0;
    const glow = (base as Emissive & { color?: THREE.Color }).color;
    m.emissive.copy(black && glow ? glow : baseColor);
    // A black emissive has an effective base of 0, whatever its intensity says.
    const baseIntensity = black ? 0 : (base.emissiveIntensity ?? 1);
    m.emissiveIntensity = baseIntensity + extra;
  };
  const restore = () => {
    const m = getMaterial() as Emissive | null;
    const base = getBase() as Emissive | null;
    if (!m || !base || m === base || !m.emissive || !base.emissive) return;
    m.emissive.copy(base.emissive);
    m.emissiveIntensity = base.emissiveIntensity ?? 1;
  };
  if (prefersReducedMotion()) {
    write(PULSE_PEAK / 2);
    loop.invalidate();
    return restore;
  }
  const stop = loop.animate((dt) => {
    t = (t + dt) % PULSE_MS;
    write(PULSE_PEAK * Math.sin((Math.PI * t) / PULSE_MS) ** 2);
    return true;
  });
  return () => {
    stop();
    restore();
    loop.invalidate();
  };
}
