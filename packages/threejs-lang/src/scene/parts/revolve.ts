/**
 * Revolve, bevel and mirror helpers for solid CAD parts.
 *
 * Why this file exists:
 *   1. Real-world cutaways (a camera barrel, a planet's layers, a battery cell, an engine housing,
 *      a blood vessel) look muddy when drawn as a 20%-opacity "ghost" shell. Slicing a solid wall
 *      open across an `arc` (say 220°) — with inner wall thickness and flat end-caps closing the
 *      two cut faces — produces a watertight 3D solid that catches studio light and gets a crisp
 *      dark ink outline along every cut edge.
 *   2. Machined parts catch specular highlights on rounded rims (`roundProfileCorners`).
 *   3. Symmetric parts (`options.mirror`) need a reflected geometry whose triangle winding is
 *      flipped back so front faces and back-face ink outlines never turn inside out.
 */
import * as THREE from "three";
import { mergeGeometries } from "three/addons/utils/BufferGeometryUtils.js";

const BEVEL_STEPS = 4;

/**
 * Round selected corners of a 2D `[r, y]` polyline by radius `bevel` using tangent quadratic
 * Bézier arcs. Corners not listed in `roundedIndices` stay sharp.
 */
export function roundProfileCorners(
  outline: readonly (readonly [number, number])[],
  roundedIndices: readonly number[],
  bevel: number,
): [number, number][] {
  if (!(bevel > 1e-5)) return outline.map(([r, y]) => [r, y]);
  const rounded = new Set(roundedIndices);
  const out: [number, number][] = [];
  for (let i = 0; i < outline.length; i++) {
    const corner = outline[i]!;
    if (!rounded.has(i) || i === 0 || i === outline.length - 1) {
      out.push([corner[0], corner[1]]);
      continue;
    }
    const prev = outline[i - 1]!;
    const next = outline[i + 1]!;
    const ax = prev[0] - corner[0];
    const ay = prev[1] - corner[1];
    const bx = next[0] - corner[0];
    const by = next[1] - corner[1];
    const la = Math.hypot(ax, ay) || 1;
    const lb = Math.hypot(bx, by) || 1;
    const b = Math.min(bevel, la * 0.45, lb * 0.45);
    const sx = corner[0] + (ax / la) * b;
    const sy = corner[1] + (ay / la) * b;
    const ex = corner[0] + (bx / lb) * b;
    const ey = corner[1] + (by / lb) * b;
    for (let step = 0; step <= BEVEL_STEPS; step++) {
      const t = step / BEVEL_STEPS;
      const u = 1 - t;
      out.push([
        Math.max(0, u * u * sx + 2 * u * t * corner[0] + t * t * ex),
        u * u * sy + 2 * u * t * corner[1] + t * t * ey,
      ]);
    }
  }
  return out;
}

/**
 * Duplicate interior vertices where two profile segments meet at a sharp angle (> 25°), so
 * `LatheGeometry` gives flat rims crisp normals instead of blending them into curved walls.
 */
function splitSharpProfileCorners(points: readonly (readonly [number, number])[]): THREE.Vector2[] {
  if (points.length <= 2) return points.map(([r, y]) => new THREE.Vector2(Math.max(0, r), y));
  const out: THREE.Vector2[] = [new THREE.Vector2(Math.max(0, points[0]![0]), points[0]![1])];
  const cosThreshold = Math.cos(THREE.MathUtils.degToRad(25));
  for (let i = 1; i < points.length - 1; i++) {
    const prev = points[i - 1]!;
    const curr = points[i]!;
    const next = points[i + 1]!;
    const ux = curr[0] - prev[0];
    const uy = curr[1] - prev[1];
    const vx = next[0] - curr[0];
    const vy = next[1] - curr[1];
    const lu = Math.hypot(ux, uy);
    const lv = Math.hypot(vx, vy);
    const v = new THREE.Vector2(Math.max(0, curr[0]), curr[1]);
    out.push(v);
    if (lu > 1e-6 && lv > 1e-6 && (ux * vx + uy * vy) / (lu * lv) < cosThreshold) {
      out.push(v.clone());
    }
  }
  const last = points[points.length - 1]!;
  out.push(new THREE.Vector2(Math.max(0, last[0]), last[1]));
  return out;
}

export interface RevolveOptions {
  segments: number;
  /** Sweep angle in degrees (1..360, default 360). Below 360 produces a cutaway wedge. */
  arc?: number;
  /**
   * Starting angle in degrees around +y (0 = +z toward viewer). When omitted on a partial arc,
   * the cutaway opening is centred on +z so the camera looks straight inside the sliced shell.
   */
  arcStart?: number;
}

/**
 * Spin a closed counter-clockwise 2D cross-section `[[r, y], …]` (first point repeated at end)
 * around +y. When `arc < 360`, two flat triangulated cut-face caps seal the sliced ends so the
 * result is a watertight solid.
 */
export function revolveClosedProfile(
  closedRing: readonly (readonly [number, number])[],
  options: RevolveOptions,
): THREE.BufferGeometry {
  const arcDeg = Math.min(360, Math.max(1, options.arc ?? 360));
  const startDeg = options.arcStart ?? (arcDeg < 360 ? (360 - arcDeg) / 2 : 0);
  const phiStart = THREE.MathUtils.degToRad(startDeg);
  const phiLength = THREE.MathUtils.degToRad(arcDeg);
  const segs = Math.max(3, Math.round((options.segments * arcDeg) / 360));

  const lathePoints = splitSharpProfileCorners(closedRing);
  const body = new THREE.LatheGeometry(lathePoints, segs, phiStart, phiLength);
  if (arcDeg >= 359.999) return body;

  // Build the two flat cut walls from the non-duplicated polygon ring (without the closing repeat).
  const polygon = closedRing.slice(0, -1).filter(([r], idx, arr) => {
    const prev = arr[(idx - 1 + arr.length) % arr.length]!;
    return Math.hypot(r - prev[0], closedRing[idx]![1] - prev[1]) > 1e-6;
  });
  if (polygon.length < 3) return body;

  const contour = polygon.map(([r, y]) => new THREE.Vector2(Math.max(0, r), y));
  let area2 = 0;
  for (let i = 0; i < contour.length; i++) {
    const a = contour[i]!;
    const b = contour[(i + 1) % contour.length]!;
    area2 += a.x * b.y - b.x * a.y;
  }
  if (Math.abs(area2) < 1e-9) return body;
  if (area2 < 0) contour.reverse();

  const faces = THREE.ShapeUtils.triangulateShape(contour, []);
  if (!faces.length) return body;

  const startCap = buildCutCap(contour, faces, phiStart, false);
  const endCap = buildCutCap(contour, faces, phiStart + phiLength, true);
  const merged = mergeGeometries([body, startCap, endCap], false);
  body.dispose();
  startCap.dispose();
  endCap.dispose();
  return merged ?? new THREE.LatheGeometry(lathePoints, segs, phiStart, phiLength);
}

/**
 * One flat meridian cap at angle `phi`. At `phi`, `e_r = (sin φ, 0, cos φ)` and `e_y = (0, 1, 0)`,
 * so `e_r × e_y = (-cos φ, 0, sin φ)` points out of the solid at `phiStart` and into the solid at
 * `phiStart + phiLength` (where `reverse` flips triangle winding).
 */
function buildCutCap(
  contour: readonly THREE.Vector2[],
  faces: readonly number[][],
  phi: number,
  reverse: boolean,
): THREE.BufferGeometry {
  const sin = Math.sin(phi);
  const cos = Math.cos(phi);
  const nx = reverse ? cos : -cos;
  const nz = reverse ? -sin : sin;

  const positions = new Float32Array(contour.length * 3);
  const normals = new Float32Array(contour.length * 3);
  const uvs = new Float32Array(contour.length * 2);
  for (let i = 0; i < contour.length; i++) {
    const p = contour[i]!;
    positions[i * 3] = p.x * sin;
    positions[i * 3 + 1] = p.y;
    positions[i * 3 + 2] = p.x * cos;
    normals[i * 3] = nx;
    normals[i * 3 + 1] = 0;
    normals[i * 3 + 2] = nz;
    uvs[i * 2] = p.x;
    uvs[i * 2 + 1] = p.y;
  }
  const indices: number[] = [];
  for (const tri of faces) {
    if (reverse) indices.push(tri[0]!, tri[2]!, tri[1]!);
    else indices.push(tri[0]!, tri[1]!, tri[2]!);
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute("position", new THREE.BufferAttribute(positions, 3));
  g.setAttribute("normal", new THREE.BufferAttribute(normals, 3));
  g.setAttribute("uv", new THREE.BufferAttribute(uvs, 2));
  g.setIndex(indices);
  return g;
}

/**
 * Reflect `source` across the axes where `signs[i] === -1` (`[-1, 1, 1]` mirrors across x = 0).
 * Flipping an odd number of axes turns triangles inside out, so their winding is reversed back to
 * counter-clockwise: front faces stay outside, and back-face ink outlines work identically.
 */
export function mirrorGeometry(
  source: THREE.BufferGeometry,
  signs: readonly [number, number, number],
): THREE.BufferGeometry {
  const g = source.clone();
  const [sx, sy, sz] = signs;
  const pos = g.getAttribute("position");
  if (pos) {
    const p = pos.clone();
    for (let i = 0; i < p.count; i++) {
      p.setXYZ(i, p.getX(i) * sx, p.getY(i) * sy, p.getZ(i) * sz);
    }
    g.setAttribute("position", p);
  }
  const norm = g.getAttribute("normal");
  if (norm) {
    const n = norm.clone();
    for (let i = 0; i < n.count; i++) {
      n.setXYZ(i, n.getX(i) * sx, n.getY(i) * sy, n.getZ(i) * sz);
    }
    g.setAttribute("normal", n);
  }
  if (sx * sy * sz < 0) {
    if (g.index) {
      const idx = g.index.clone();
      const arr = idx.array as Uint16Array | Uint32Array;
      for (let i = 0; i + 2 < arr.length; i += 3) {
        const tmp = arr[i + 1]!;
        arr[i + 1] = arr[i + 2]!;
        arr[i + 2] = tmp;
      }
      g.setIndex(idx);
    } else if (pos) {
      for (const name of Object.keys(g.attributes)) {
        const attr = g.getAttribute(name);
        if (!attr || !("setX" in attr)) continue;
        const copy = attr.clone();
        const size = copy.itemSize;
        const arr = copy.array as Float32Array;
        for (let v = 0; v + 2 < copy.count; v += 3) {
          for (let c = 0; c < size; c++) {
            const a = (v + 1) * size + c;
            const b = (v + 2) * size + c;
            const tmp = arr[a]!;
            arr[a] = arr[b]!;
            arr[b] = tmp;
          }
        }
        g.setAttribute(name, copy);
      }
    }
  }
  g.computeBoundingBox();
  g.computeBoundingSphere();
  return g;
}
