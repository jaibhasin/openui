/**
 * Auto-framing: point a Figure's camera so the whole object fits nicely in view.
 *
 * Clicky's figures always look framed, whatever the model drew, and the object fills its
 * viewport. We measure the parts (a bounding box) and then, looking along the camera's current
 * direction, back the camera away until every corner of the box is inside both fields of view
 * with a small margin. Fitting the corners (rather than a sphere around the box) is what lets a
 * long, flat object such as a board or a tool fill a wide viewport instead of sitting small in
 * the middle of it.
 *
 * A spinning Figure turns its parts about the root's y axis, so its box changes shape as it
 * turns. There we fit the cylinder the box sweeps instead, which looks the same at every angle,
 * so the framing doesn't "breathe" as the object spins.
 *
 * As parts stream in the box grows; the Figure eases the camera from its old spot to the new one
 * (see Figure.ts) instead of jumping.
 */
import * as THREE from "three";

/** The direction the camera looks from when it has none yet: a pleasant three-quarter view. */
const DEFAULT_DIRECTION = new THREE.Vector3(0.55, 0.42, 1).normalize();

/** Extra choices for fitCamera. */
export interface FitOptions {
  /** The parts spin about the y axis: fit the cylinder they sweep, not today's box. */
  spinning?: boolean;
  /**
   * Per-part world-space corner points (from `measurePartCorners`). Fitting real part corners
   * instead of the whole scene's outer AABB avoids empty-air padding on cross-shaped objects
   * (e.g. a watch with straps, an aircraft with wings, a cross-section with a long stem).
   */
  points?: readonly THREE.Vector3[];
}

/**
 * Where to put `camera` so `box` fits at `aspect` (width / height). The camera keeps its current
 * viewing direction (from its target `lookFrom` toward its position); without one it uses a
 * three-quarter view. `margin` > 1 leaves room around the object (1.25 = 25%).
 */
export function fitCamera(
  camera: THREE.PerspectiveCamera,
  box: THREE.Box3,
  aspect: number,
  margin = 1.25,
  lookFrom?: THREE.Vector3,
  options: FitOptions = {},
): { position: THREE.Vector3; target: THREE.Vector3 } {
  const fitBox = options.spinning ? sweptBox(box) : box;
  const target = fitBox.getCenter(new THREE.Vector3());

  // Vertical field of view, and the horizontal one it implies at this aspect (as tangents).
  const vFov = THREE.MathUtils.degToRad(camera.fov);
  const safeAspect = Number.isFinite(aspect) && aspect > 0 ? aspect : 1;
  const tanV = Math.tan(vFov / 2);
  const tanH = tanV * safeAspect;

  const direction = lookFrom ? camera.position.clone().sub(lookFrom) : DEFAULT_DIRECTION.clone();
  if (direction.lengthSq() < 1e-12) direction.copy(DEFAULT_DIRECTION);
  direction.normalize();

  // The camera's own axes when it looks at the target from `direction`.
  const back = direction; // points from the target toward the camera
  const worldUp =
    Math.abs(back.y) > 0.999 ? new THREE.Vector3(0, 0, -1) : new THREE.Vector3(0, 1, 0);
  const right = new THREE.Vector3().crossVectors(worldUp, back).normalize();
  const up = new THREE.Vector3().crossVectors(back, right).normalize();

  // A corner at (x, y) across and z toward the camera, seen from distance d, sits at depth d - z;
  // it is in view when |x| <= (d - z) * tan(h/2) / margin. Solve each point for the least d.
  const fitPoints =
    !options.spinning && options.points && options.points.length > 0
      ? options.points
      : corners(fitBox);
  let distance = 0;
  const rel = new THREE.Vector3();
  for (const c of fitPoints) {
    rel.subVectors(c, target);
    const x = Math.abs(rel.dot(right));
    const y = Math.abs(rel.dot(up));
    const z = rel.dot(back);
    distance = Math.max(distance, z + (x * margin) / tanH, z + (y * margin) / tanV);
  }
  // Never closer than just outside the box itself (a flat box seen edge-on, or a tiny one).
  const radius = Math.max(fitBox.getSize(rel).length() / 2, 1e-3);
  distance = Math.max(distance, radius * 1.05);

  return { position: target.clone().addScaledVector(direction, distance), target };
}

/** The box around the cylinder `box` sweeps when it turns about the y axis through the origin. */
function sweptBox(box: THREE.Box3): THREE.Box3 {
  let r = 0;
  for (const x of [box.min.x, box.max.x])
    for (const z of [box.min.z, box.max.z]) r = Math.max(r, Math.hypot(x, z));
  return new THREE.Box3(new THREE.Vector3(-r, box.min.y, -r), new THREE.Vector3(r, box.max.y, r));
}

function corners(box: THREE.Box3): THREE.Vector3[] {
  const out: THREE.Vector3[] = [];
  for (const x of [box.min.x, box.max.x])
    for (const y of [box.min.y, box.max.y])
      for (const z of [box.min.z, box.max.z]) out.push(new THREE.Vector3(x, y, z));
  return out;
}

/**
 * The bounding box of `root`'s parts in `root`'s parent space, measured as if every part had
 * finished its enter animation (parts store their target scale in `userData.oui3TargetScale`)
 * and ignoring the root's own spin, so the framing stays steady.
 */
export function measureParts(root: THREE.Object3D, ignoreRotation = true): THREE.Box3 {
  const swapped: { obj: THREE.Object3D; scale: THREE.Vector3 }[] = [];
  root.traverse((obj) => {
    const target = obj.userData.oui3TargetScale as THREE.Vector3 | undefined;
    if (target && !obj.scale.equals(target)) {
      swapped.push({ obj, scale: obj.scale.clone() });
      obj.scale.copy(target);
    }
  });
  const rotation = root.rotation.clone();
  if (ignoreRotation) root.rotation.set(0, 0, 0);
  root.updateMatrixWorld(true);

  const box = new THREE.Box3();
  // `traverseVisible` skips a hidden object *and everything inside it*. (A plain `traverse`
  // that returns early on `!obj.visible` still walks into the children, so the parts of a
  // hidden Group, e.g. `Group(parts, at, { hidden: !$showBoard })`, used to be framed and
  // shadowed while nothing was drawn.)
  root.traverseVisible((obj) => {
    // Outline hulls and the contact shadow don't count toward the framing.
    if (obj.userData.oui3NoBounds) return;
    const mesh = obj as THREE.Mesh;
    if (!mesh.geometry) return;
    if (!mesh.geometry.boundingBox) mesh.geometry.computeBoundingBox();
    const local = mesh.geometry.boundingBox;
    if (!local || local.isEmpty()) return;
    box.union(local.clone().applyMatrix4(mesh.matrixWorld));
  });

  root.rotation.copy(rotation);
  for (const { obj, scale } of swapped) obj.scale.copy(scale);
  root.updateMatrixWorld(true);
  return box;
}

/**
 * The 8 transformed bounding-box corners of every visible part under `root` (at full target scale,
 * ignoring `root`'s own spin). Much tighter than the 8 corners of the single union AABB for
 * asymmetric or cross-shaped assemblies.
 */
export function measurePartCorners(root: THREE.Object3D, ignoreRotation = true): THREE.Vector3[] {
  const swapped: { obj: THREE.Object3D; scale: THREE.Vector3 }[] = [];
  root.traverse((obj) => {
    const target = obj.userData.oui3TargetScale as THREE.Vector3 | undefined;
    if (target && !obj.scale.equals(target)) {
      swapped.push({ obj, scale: obj.scale.clone() });
      obj.scale.copy(target);
    }
  });
  const rotation = root.rotation.clone();
  if (ignoreRotation) root.rotation.set(0, 0, 0);
  root.updateMatrixWorld(true);

  const pts: THREE.Vector3[] = [];
  root.traverseVisible((obj) => {
    if (obj.userData.oui3NoBounds) return;
    const mesh = obj as THREE.Mesh;
    if (!mesh.geometry) return;
    if (!mesh.geometry.boundingBox) mesh.geometry.computeBoundingBox();
    const local = mesh.geometry.boundingBox;
    if (!local || local.isEmpty()) return;
    for (const c of corners(local)) pts.push(c.applyMatrix4(mesh.matrixWorld));
  });

  root.rotation.copy(rotation);
  for (const { obj, scale } of swapped) obj.scale.copy(scale);
  root.updateMatrixWorld(true);
  return pts;
}
