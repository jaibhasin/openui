// Tests for wobble: deterministic seeded jitter for hand-drawn sketch paths.
import { describe, expect, it } from "vitest";
import { roundedRectPoints, wobble, type Point } from "../sketch/wobble";

const square: Point[] = [
  [0, 0],
  [100, 0],
  [100, 50],
  [0, 50],
  [0, 0],
];

describe("wobble", () => {
  it("gives an identical string for the same seed", () => {
    expect(wobble(square, "api")).toBe(wobble(square, "api"));
  });

  it("gives a different string for a different seed", () => {
    expect(wobble(square, "api")).not.toBe(wobble(square, "cache"));
  });

  it("draws straight segments with amplitude 0", () => {
    expect(wobble(square, "api", 0)).toBe("M 0 0 L 100 0 L 100 50 L 0 50 L 0 0");
  });

  it("keeps the points themselves exact and bends at most `amplitude`", () => {
    const d = wobble(
      [
        [0, 0],
        [100, 0],
      ],
      "x",
      2,
    );
    const m = d.match(/^M 0 0 Q ([\d.-]+) ([\d.-]+) 100 0$/);
    expect(m).not.toBeNull();
    expect(Number(m![1])).toBeCloseTo(50, 5);
    expect(Math.abs(Number(m![2]))).toBeLessThanOrEqual(2);
  });

  it("ignores non-finite points and returns '' for none", () => {
    expect(wobble([], "x")).toBe("");
    expect(
      wobble(
        [
          [0, 0],
          [NaN, 1],
          [5, 5],
        ],
        "x",
        0,
      ),
    ).toBe("M 0 0 L 5 5");
  });

  it("roundedRectPoints closes the loop inside the rect", () => {
    const pts = roundedRectPoints(10, 20, 110, 34, 8);
    expect(pts[0]).toEqual(pts[pts.length - 1]);
    for (const [x, y] of pts) {
      expect(x).toBeGreaterThanOrEqual(10 - 1e-9);
      expect(x).toBeLessThanOrEqual(120 + 1e-9);
      expect(y).toBeGreaterThanOrEqual(20 - 1e-9);
      expect(y).toBeLessThanOrEqual(54 + 1e-9);
    }
  });
});
