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
import { mergeVertices } from "three/addons/utils/BufferGeometryUtils.js";
import type { RenderContext } from "../reconciler/context";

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

/**
 * A hull geometry for `geometry`: positions only, with duplicate vertices merged and normals
 * recomputed. A plain box has *split* normals — each corner is stored three times, once per face,
 * each pointing a different way — so pushing those vertices out tears the hull open at the
 * corners. Merging them gives one averaged (smoothed) normal per corner, and the hull stays shut.
 */
export function makeHullGeometry(geometry: THREE.BufferGeometry): THREE.BufferGeometry {
  const positionsOnly = new THREE.BufferGeometry();
  const position = geometry.getAttribute("position");
  if (position) positionsOnly.setAttribute("position", position.clone());
  if (geometry.index) positionsOnly.setIndex(geometry.index.clone());
  const merged = mergeVertices(positionsOnly, 1e-4);
  positionsOnly.dispose();
  merged.computeVertexNormals();
  return merged;
}

/**
 * Add an ink hull to `mesh`, sharing the hull geometry under `"outline:" + geometryKey` in the
 * geometry cache. Returns null when outlines don't apply (no Figure, or turned off). The hull
 * never catches clicks and never counts toward auto-framing.
 */
export function attachOutline(
  mesh: THREE.Mesh,
  geometryKey: string,
  ctx: RenderContext,
): THREE.Mesh | null {
  const figure = ctx.figure;
  if (!figure || !figure.outline.enabled) return null;
  const source = mesh.geometry;
  const hullGeometry = ctx.geometries.get(`outline:${geometryKey}`, () => makeHullGeometry(source));
  const hull = new THREE.Mesh(hullGeometry, figure.outline.material);
  hull.name = "outline";
  hull.raycast = () => {};
  hull.userData.oui3NoBounds = true;
  hull.userData.oui3Outline = true;
  hull.userData.oui3GeometryKey = geometryKey;
  // Draw just before the part, so the part's front faces cover the hull's inner side.
  hull.renderOrder = mesh.renderOrder - 1;
  mesh.add(hull);
  return hull;
}
