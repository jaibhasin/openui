/**
 * wobble: turn a list of points into an SVG path that looks drawn by hand.
 *
 * Used by every sketch shape inside a Paper (Node boxes, Arrow shafts, Photo placeholders). The
 * result is a path `d` string: "M x y" to start, then one segment per point.
 *
 * ── Seeded jitter: why the same seed gives the same wobble ───────────────────────────────
 * A hand-drawn line is never quite straight. We fake that by bending each segment a little to
 * one side. If those bends came from Math.random(), every re-render (and while streaming there
 * are dozens a second) would bend them differently, and the drawing would shimmer. Instead we
 * use a *pseudo*-random generator: a tiny formula that produces a sequence of numbers which
 * look random but are fully determined by a starting value, the "seed". We hash a string (the
 * element's componentId, stable across chunks) into that seed. Same seed → same sequence →
 * same bends, on every render and in every browser. Different elements get different seeds,
 * so they don't all wobble alike.
 *
 * ── Shape of the wobble ──────────────────────────────────────────────────────────────────
 * The points themselves are kept exactly where they are, so shapes still meet where they should
 * (an Arrow still ends at a Node's edge, a box still closes). Each segment becomes a quadratic
 * Bézier curve ("Q cx cy x y") whose control point is the segment's midpoint pushed sideways by
 * up to `amplitude` units. Short segments (a rounded corner) bend proportionally less. With
 * `amplitude` 0 the segments are plain straight lines ("L x y").
 */

/** A point in Paper units. */
export type Point = [number, number];

/** A 32-bit FNV-1a hash of a string: a quick way to turn an id into a numeric seed. */
export function hashSeed(seed: string): number {
  let h = 0x811c9dc5;
  for (let i = 0; i < seed.length; i++) {
    h ^= seed.charCodeAt(i);
    h = Math.imul(h, 0x01000193);
  }
  return h >>> 0;
}

/**
 * mulberry32: a small, fast pseudo-random generator. Each call returns the next number of the
 * sequence in [0, 1); the sequence depends only on `seed`.
 */
export function mulberry32(seed: number): () => number {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

/** Round for the path string: 2 decimals is far below a pixel and keeps strings short. */
const f = (n: number) => String(+n.toFixed(2));

/** Below this length (Paper units), a segment's bend is scaled down proportionally. */
const FULL_BEND_LENGTH = 24;

/**
 * An SVG path through `path`, with each segment bent by a seeded amount up to `amplitude`.
 * Deterministic: the same points and seed always give the same string.
 */
export function wobble(path: Point[], seed: string, amplitude = 1.2): string {
  const pts = path.filter((p) => Number.isFinite(p[0]) && Number.isFinite(p[1]));
  if (pts.length === 0) return "";
  const [x0, y0] = pts[0]!;
  let d = `M ${f(x0)} ${f(y0)}`;
  const rand = mulberry32(hashSeed(seed));
  for (let i = 1; i < pts.length; i++) {
    const [ax, ay] = pts[i - 1]!;
    const [bx, by] = pts[i]!;
    if (!(amplitude > 0)) {
      d += ` L ${f(bx)} ${f(by)}`;
      continue;
    }
    const dx = bx - ax;
    const dy = by - ay;
    const len = Math.hypot(dx, dy);
    // Draw from the generator even for a zero-length segment, so later segments' bends don't
    // depend on whether an earlier one happened to be degenerate.
    const r = rand() * 2 - 1;
    if (len === 0) {
      d += ` L ${f(bx)} ${f(by)}`;
      continue;
    }
    // The unit normal (perpendicular) of the segment: the direction we push the midpoint.
    const nx = -dy / len;
    const ny = dx / len;
    const bend = r * amplitude * Math.min(1, len / FULL_BEND_LENGTH);
    const cx = (ax + bx) / 2 + nx * bend;
    const cy = (ay + by) / 2 + ny * bend;
    d += ` Q ${f(cx)} ${f(cy)} ${f(bx)} ${f(by)}`;
  }
  return d;
}

/**
 * The outline of a rounded rectangle as points (clockwise from the top-left corner's end),
 * with each corner approximated by a few points on its arc. Feed it to `wobble`.
 */
export function roundedRectPoints(x: number, y: number, w: number, h: number, r: number): Point[] {
  const rr = Math.max(0, Math.min(r, w / 2, h / 2));
  const steps = 3;
  const pts: Point[] = [];
  // Each corner: its arc centre and the start angle (radians, SVG y points down).
  const corners: [number, number, number][] = [
    [x + w - rr, y + rr, -Math.PI / 2], // top-right
    [x + w - rr, y + h - rr, 0], // bottom-right
    [x + rr, y + h - rr, Math.PI / 2], // bottom-left
    [x + rr, y + rr, Math.PI], // top-left
  ];
  for (const [cx, cy, start] of corners) {
    for (let s = 0; s <= steps; s++) {
      const a = start + (s / steps) * (Math.PI / 2);
      pts.push([cx + rr * Math.cos(a), cy + rr * Math.sin(a)]);
    }
  }
  // Close the loop back to the first point.
  pts.push([...pts[0]!]);
  return pts;
}
