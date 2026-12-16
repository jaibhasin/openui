/**
 * Auto-framing: point a Figure's camera so the whole object fits nicely in view.
 *
 * Clicky's figures always look framed, whatever the model drew. We do that by measuring the
 * parts (a bounding box), wrapping the box in a sphere, and backing the camera away along its
 * current viewing direction until the sphere fits the narrower of the two fields of view, with a
 * margin. A sphere is used rather than the box itself so the framing doesn't "breathe" as the
 * object spins: a sphere looks the same from every side.
 *
 * As parts stream in the box grows; the Figure eases the camera from its old spot to the new one
 * (see Figure.ts) instead of jumping.
 */
import * as THREE from "three";

/** The direction the camera looks from when it has none yet: a pleasant three-quarter view. */
const DEFAULT_DIRECTION = new THREE.Vector3(0.55, 0.42, 1).normalize();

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
): { position: THREE.Vector3; target: THREE.Vector3 } {
  const sphere = box.getBoundingSphere(new THREE.Sphere());
  const target = sphere.center.clone();
  const radius = Math.max(sphere.radius, 1e-3);

  // Vertical field of view in radians, and the horizontal one it implies at this aspect.
  const vFov = THREE.MathUtils.degToRad(camera.fov);
  const safeAspect = Number.isFinite(aspect) && aspect > 0 ? aspect : 1;
  const hFov = 2 * Math.atan(Math.tan(vFov / 2) * safeAspect);
  const fov = Math.min(vFov, hFov);
  // A sphere of radius r fits a cone of half-angle a at distance r / sin(a).
  const distance = (radius * margin) / Math.sin(fov / 2);

  const direction = lookFrom ? camera.position.clone().sub(lookFrom) : DEFAULT_DIRECTION.clone();
  if (direction.lengthSq() < 1e-12) direction.copy(DEFAULT_DIRECTION);
  direction.normalize();

  return { position: target.clone().addScaledVector(direction, distance), target };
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
  root.traverse((obj) => {
    // Outline hulls, hidden parts and templates don't count toward the framing.
    if (obj.userData.oui3NoBounds || !obj.visible) return;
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
