// Tests for material spec parsing and the shared material cache (Task 8, Review Focus 2).
import * as THREE from "three";
import { afterEach, describe, expect, it, vi } from "vitest";
import { createMaterialCache, parseMaterial } from "../scene/materials";

afterEach(() => vi.restoreAllMocks());

describe("parseMaterial", () => {
  it("parses presets case- and whitespace-insensitively", () => {
    expect(parseMaterial(" ALU ")).toEqual({ kind: "preset", name: "alu" });
    expect(parseMaterial("glass")).toEqual({ kind: "preset", name: "glass" });
  });

  it("parses prefixed specs and normalises the colour", () => {
    expect(parseMaterial("paint:#264C43")).toEqual({ kind: "paint", color: "#264c43" });
    expect(parseMaterial("glow:#5E8DB5")).toEqual({ kind: "glow", color: "#5e8db5" });
    expect(parseMaterial("wire:#AbC")).toEqual({ kind: "wire", color: "#aabbcc" });
  });

  it("rejects anything else", () => {
    for (const bad of ["titanium", "paint:red", "glow:", "wire:#12", "foo:#fff", ""]) {
      expect(parseMaterial(bad)).toBeNull();
    }
  });
});

describe("createMaterialCache", () => {
  it("returns the same instance for the same spec", () => {
    const cache = createMaterialCache();
    expect(cache.get("steel")).toBe(cache.get("steel"));
    expect(cache.get("alu")).toBe(cache.get(" ALU "));
    expect(cache.get("paint:#264C43")).toBe(cache.get("paint:#264c43"));
    expect(cache.get("steel")).not.toBe(cache.get("alu"));
  });

  it("uses plastic for a missing spec without warning", () => {
    const warn = vi.spyOn(console, "warn").mockImplementation(() => {});
    const cache = createMaterialCache();
    expect(cache.get(undefined)).toBe(cache.get("plastic"));
    expect(cache.get("")).toBe(cache.get("plastic"));
    expect(warn).not.toHaveBeenCalled();
  });

  it("builds MeshPhysicalMaterial tagged with its kind", () => {
    const cache = createMaterialCache();
    const glass = cache.get("glass") as THREE.MeshPhysicalMaterial;
    expect(glass).toBeInstanceOf(THREE.MeshPhysicalMaterial);
    expect(glass.transmission).toBe(1);
    expect(glass.userData.oui3Kind).toBe("preset");
    expect(glass.userData.oui3Preset).toBe("glass");
    expect(glass.name).toBe("glass");
    const wire = cache.get("wire:#ff0000") as THREE.MeshPhysicalMaterial;
    expect(wire.wireframe).toBe(true);
    expect(wire.userData.oui3Kind).toBe("wire");
  });

  it("paint:#264C43 has color #264c43", () => {
    const mat = createMaterialCache().get("paint:#264C43") as THREE.MeshPhysicalMaterial;
    expect(mat.color.getHexString()).toBe("264c43");
    expect(mat.userData.oui3Kind).toBe("paint");
  });

  it("glow:#5E8DB5 is emissive and not tone mapped", () => {
    const mat = createMaterialCache().get("glow:#5E8DB5") as THREE.MeshPhysicalMaterial;
    expect(mat.emissive.getHexString()).toBe("5e8db5");
    expect(mat.toneMapped).toBe(false);
    expect(mat.userData.oui3Kind).toBe("glow");
  });

  it("unknown specs fall back to plastic with one warning per distinct string", () => {
    const warn = vi.spyOn(console, "warn").mockImplementation(() => {});
    const cache = createMaterialCache();
    const plastic = cache.get("plastic");
    for (const bad of ["titanium", "paint:red", "glow:"]) {
      for (let i = 0; i < 3; i++) expect(cache.get(bad)).toBe(plastic);
    }
    expect(warn).toHaveBeenCalledTimes(3);
    expect(warn.mock.calls[0]![0]).toContain('"titanium"');
    expect(warn.mock.calls[1]![0]).toContain('"paint:red"');
    expect(warn.mock.calls[2]![0]).toContain('"glow:"');
  });

  it("disposeAll disposes every material and clears the cache", () => {
    const cache = createMaterialCache();
    const steel = cache.get("steel");
    const glow = cache.get("glow:#fff");
    const s1 = vi.spyOn(steel, "dispose");
    const s2 = vi.spyOn(glow, "dispose");
    cache.disposeAll();
    expect(s1).toHaveBeenCalledTimes(1);
    expect(s2).toHaveBeenCalledTimes(1);
    expect(cache.get("steel")).not.toBe(steel);
  });
});
