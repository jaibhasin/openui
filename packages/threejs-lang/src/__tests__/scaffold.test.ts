// Smoke test for the package scaffold: the entry point loads and exposes its version.
import { describe, expect, it } from "vitest";
import * as pkg from "../index";

describe("scaffold", () => {
  it("exports a VERSION string", () => {
    expect(typeof pkg.VERSION).toBe("string");
  });
});
