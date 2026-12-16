/**
 * The ink outline: a thin dark line around every opaque part, so the 3D reads like a technical
 * illustration and matches the hand-drawn Paper sketches.
 *
 * ── The inverted-hull trick ─────────────────────────────────────────────────────────────────
 * Each part gets a second mesh (its "hull") as a child: the same shape, pushed slightly outward
 * along its normals, drawn with *back faces only* (`side: BackSide`). From the camera, the hull's
 * back faces sit behind the part everywhere except at the silhouette, where they peek out past
 * the edge — a rim of ink. It costs one extra draw per part and no post-processing pass.
 *
 * Widths are in world units, set from the Figure's size on every auto-frame, so a phone and a jet
 * engine get the same visual line weight.
 */
import * as THREE from "three";

/** Outline width as a fraction of the Figure's bounding radius. */
export const OUTLINE_WIDTH_RATIO = 0.006;

const vertexShader = /* glsl */ `
  uniform float uWidth;
  void main() {
    // Push each vertex outward along its (smoothed) normal, in world space.
    vec4 worldPos = modelMatrix * vec4(position, 1.0);
    vec3 worldNormal = normalize(mat3(modelMatrix) * normal);
    worldPos.xyz += worldNormal * uWidth;
    gl_Position = projectionMatrix * viewMatrix * worldPos;
  }
`;

const fragmentShader = /* glsl */ `
  uniform vec3 uColor;
  void main() {
    gl_FragColor = vec4(uColor, 1.0);
    #include <colorspace_fragment>
  }
`;

/** The ink material a Figure's hulls share. `color` is a CSS colour (the theme's --oui3-ink). */
export function createOutlineMaterial(color: string): THREE.ShaderMaterial {
  const c = new THREE.Color();
  try {
    c.setStyle(color);
  } catch {
    c.set("#2b2a28");
  }
  return new THREE.ShaderMaterial({
    name: "oui3-outline",
    uniforms: { uWidth: { value: 0.01 }, uColor: { value: c } },
    vertexShader,
    fragmentShader,
    side: THREE.BackSide,
  });
}

/** Set the hull width from the Figure's bounding radius: uWidth = 0.006 × radius. */
export function setOutlineWidth(material: THREE.ShaderMaterial, figureRadius: number): void {
  const r = Number.isFinite(figureRadius) && figureRadius > 0 ? figureRadius : 1;
  material.uniforms.uWidth!.value = OUTLINE_WIDTH_RATIO * r;
}
