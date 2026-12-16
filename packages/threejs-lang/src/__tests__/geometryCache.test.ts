// Tests for the ref-counted geometry cache (Task 8).
import * as THREE from "three";
import { describe, expect, it, vi } from "vitest";
import { createGeometryCache } from "../scene/geometryCache";

describe("createGeometryCache", () => {
  it("returns the same geometry for the same key and calls make once", () => {
    const cache = createGeometryCache();
    const make = vi.fn(() => new THREE.BoxGeometry(1, 1, 1));
    const a = cache.get("box:1,1,1", make);
    const b = cache.get("box:1,1,1", make);
    expect(a).toBe(b);
    expect(make).toHaveBeenCalledTimes(1);
    expect(cache.count("box:1,1,1")).toBe(2);
    expect(cache.get("box:2,2,2", () => new THREE.BoxGeometry(2, 2, 2))).not.toBe(a);
  });

  it("disposes only when the last holder releases", () => {
    const cache = createGeometryCache();
    const geo = cache.get("s", () => new THREE.SphereGeometry(1));
    cache.get("s", () => new THREE.SphereGeometry(1));
    const dispose = vi.spyOn(geo, "dispose");
    cache.release("s");
    expect(dispose).not.toHaveBeenCalled();
    expect(cache.count("s")).toBe(1);
    cache.release("s");
    expect(dispose).toHaveBeenCalledTimes(1);
    expect(cache.count("s")).toBe(0);
    // A fresh get after full release builds a new geometry.
    expect(cache.get("s", () => new THREE.SphereGeometry(1))).not.toBe(geo);
  });

  it("release of an unknown key is a no-op", () => {
    const cache = createGeometryCache();
    expect(() => cache.release("nope")).not.toThrow();
  });

  it("disposeAll disposes everything", () => {
    const cache = createGeometryCache();
    const a = cache.get("a", () => new THREE.BoxGeometry());
    const b = cache.get("b", () => new THREE.BoxGeometry());
    const da = vi.spyOn(a, "dispose");
    const db = vi.spyOn(b, "dispose");
    cache.disposeAll();
    expect(da).toHaveBeenCalledTimes(1);
    expect(db).toHaveBeenCalledTimes(1);
    expect(cache.count("a")).toBe(0);
  });
});
