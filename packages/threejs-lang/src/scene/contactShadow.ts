/**
 * The contact shadow: a soft dark patch on an invisible floor under a Figure's object, so it
 * looks like it rests in a lit studio rather than floating in space.
 *
 * Real-time shadow maps (a second render from the light's point of view) are costly and give a
 * hard edge. Product renders instead fake the soft "ambient occlusion" shadow right under an
 * object, and that is what we do: one horizontal plane with a radial gradient, dark in the
 * middle and fading to nothing at the rim, sized to the object's footprint on every auto-frame.
 *
 * The gradient is built in code as a tiny texture (no canvas), and the plane never counts
 * toward framing and never catches clicks.
 */
import * as THREE from "three";

/** How dark the middle of the shadow is (0..1). */
const SHADOW_OPACITY = 0.32;
const TEXTURE_SIZE = 64;

let gradient: THREE.DataTexture | null = null;

/** A shared RGBA texture: black, with alpha falling from 1 at the centre to 0 at the edge. */
function gradientTexture(): THREE.DataTexture {
  if (gradient) return gradient;
  const n = TEXTURE_SIZE;
  const data = new Uint8Array(n * n * 4);
  for (let y = 0; y < n; y++)
    for (let x = 0; x < n; x++) {
      const dx = (x + 0.5) / n - 0.5;
      const dy = (y + 0.5) / n - 0.5;
      const d = Math.min(1, Math.hypot(dx, dy) * 2); // 0 centre … 1 rim
      const a = Math.pow(1 - d, 1.8); // a soft falloff, darker in the middle
      data.set([0, 0, 0, Math.round(a * 255)], (y * n + x) * 4);
    }
  gradient = new THREE.DataTexture(data, n, n, THREE.RGBAFormat);
  gradient.magFilter = THREE.LinearFilter;
  gradient.minFilter = THREE.LinearFilter;
  gradient.needsUpdate = true;
  return gradient;
}

export interface ContactShadow {
  mesh: THREE.Mesh;
  /** Fit the shadow under `box` (round when the object spins); hide it for an empty box. */
  fit(box: THREE.Box3, spinning: boolean): void;
  dispose(): void;
}

export function createContactShadow(): ContactShadow {
  const material = new THREE.MeshBasicMaterial({
    map: gradientTexture(),
    transparent: true,
    opacity: SHADOW_OPACITY,
    depthWrite: false,
    toneMapped: false,
  });
  const geometry = new THREE.PlaneGeometry(1, 1).rotateX(-Math.PI / 2);
  const mesh = new THREE.Mesh(geometry, material);
  mesh.name = "contact-shadow";
  mesh.raycast = () => {};
  mesh.userData.oui3NoBounds = true;
  mesh.renderOrder = -1; // under everything else that is transparent
  mesh.visible = false;

  return {
    mesh,
    fit(box, spinning) {
      if (box.isEmpty()) {
        mesh.visible = false;
        return;
      }
      const size = box.getSize(new THREE.Vector3());
      const centre = box.getCenter(new THREE.Vector3());
      let w = size.x;
      let d = size.z;
      if (spinning) {
        // The object turns about y through the origin: shadow the whole circle it sweeps.
        let r = 0;
        for (const x of [box.min.x, box.max.x])
          for (const z of [box.min.z, box.max.z]) r = Math.max(r, Math.hypot(x, z));
        w = d = 2 * r;
        centre.x = centre.z = 0;
      }
      // A little wider than the footprint, and never a sliver for a thin, tall object.
      const floor = Math.max(w, d, size.y * 0.5) * 0.35;
      mesh.scale.set(Math.max(w * 1.25, floor), 1, Math.max(d * 1.25, floor));
      mesh.position.set(centre.x, box.min.y - size.y * 0.002, centre.z);
      mesh.visible = true;
    },
    dispose() {
      geometry.dispose();
      material.dispose();
    },
  };
}
