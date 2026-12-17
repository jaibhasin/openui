/**
 * materials.ts: turns the model's material strings (`"alu"`, `"paint:#264C43"`, …) into
 * three.js materials, and caches them so every part asking for the same string shares one.
 *
 * Where it sits: each Figure owns one MaterialCache and puts it on the RenderContext as
 * `ctx.materials`. Scene parts (Box, Cyl, Tube, …) call `ctx.materials.get(mat)` when they
 * build their mesh. The ink outline (outline.ts) reads `material.userData.oui3Kind` and
 * `material.userData.oui3Preset` to skip glass, glow and wire parts.
 *
 * ── PBR in one paragraph ─────────────────────────────────────────────────────────────────
 * Every material here is a `MeshPhysicalMaterial`, three.js's physically based rendering
 * (PBR) material. Instead of hand-picking highlight colours, you describe the surface and the
 * renderer works out how light bounces off it:
 *  - `metalness` (0..1): 0 is a dielectric (plastic, paint, ceramic) whose highlights are white
 *    and whose body colour comes from diffuse light; 1 is a bare metal, which has no diffuse
 *    colour at all and tints its reflections with `color` instead.
 *  - `roughness` (0..1): how blurry reflections are. 0 is a mirror (chrome), 1 is chalk (rubber).
 *  - `clearcoat`: a thin glossy varnish layer on top (car paint, glazed ceramic).
 *  - `transmission`: light passes through the surface (glass); `ior` and `thickness` bend it.
 *
 * ── Why metal needs an environment map ───────────────────────────────────────────────────
 * A metal shows almost nothing but reflections. With only a few point lights there is
 * nothing to reflect, so metal renders as near-black. The Figure (Task 9) therefore gives each
 * scene an environment map made from three's `RoomEnvironment` through `PMREMGenerator`: a
 * soft virtual studio that every material reflects. These presets are tuned assuming it.
 *
 * ── Why cache ────────────────────────────────────────────────────────────────────────────
 * Each distinct material is compiled into a GPU shader program and holds uniforms on the GPU.
 * A scene of 200 bolts that all say `"steel"` should cost one material, not 200. So the cache
 * hands out the SAME instance for the same (normalised) spec string.
 *
 * IMPORTANT: cached materials are shared by many meshes. Never mutate one for a single part.
 * A part that needs its own tweak (opacity < 1, a pulsing emissive) must `.clone()` it first
 * and dispose that clone itself.
 */
import * as THREE from "three";

/** The named presets the model may use. */
const PRESET_NAMES = [
  "alu",
  "steel",
  "chrome",
  "black",
  "plastic",
  "rubber",
  "glass",
  "gold",
  "copper",
  "ceramic",
] as const;

/** The default ghost tint: a cool grey. `"ghost"` alone means `"ghost:#a9b8c6"`. */
const GHOST_DEFAULT = "#a9b8c6";

type PresetName = (typeof PRESET_NAMES)[number];

/** The result of parsing a material spec string. `null` means "not a valid spec". */
export type ParsedMaterial = {
  kind: "preset" | "paint" | "glow" | "wire" | "ghost";
  name?: string;
  color?: string;
} | null;

/** Starting values for each preset. Tuned for a RoomEnvironment-lit scene. */
const PRESETS: Record<PresetName, THREE.MeshPhysicalMaterialParameters> = {
  alu: { color: "#c9ccd1", metalness: 1, roughness: 0.32 },
  steel: { color: "#8d939b", metalness: 1, roughness: 0.42 },
  chrome: { color: "#f2f4f7", metalness: 1, roughness: 0.06 },
  black: { color: "#1d1f22", metalness: 0, roughness: 0.45, clearcoat: 0.4 },
  plastic: { color: "#e9e6df", metalness: 0, roughness: 0.55 },
  rubber: { color: "#2a2a2a", metalness: 0, roughness: 0.9 },
  // Transmission makes the surface see-through while still reflecting the environment.
  glass: {
    color: "#ffffff",
    metalness: 0,
    roughness: 0.05,
    transmission: 1,
    thickness: 0.2,
    ior: 1.5,
    transparent: true,
    opacity: 1,
  },
  gold: { color: "#e3b55b", metalness: 1, roughness: 0.28 },
  copper: { color: "#c7774a", metalness: 1, roughness: 0.33 },
  ceramic: { color: "#f6f3ec", metalness: 0, roughness: 0.25, clearcoat: 0.6 },
};

/**
 * A ghost is a see-through shell: the outer casing of a cutaway, so the parts inside show. It
 * is faintly tinted, lets most light through (opacity 0.2), never hides what is behind it
 * (depthWrite off) and shows both its faces. The part also draws its feature edges (common.ts).
 *
 * Feature edges alone leave a smooth shell (a tube, a dome) with no outline along its sides, so a
 * ghost also has a Fresnel rim: like glass, it grows more opaque where you see the surface edge-on
 * (its silhouette) and stays clear where you look straight through it. We add that to three's own
 * shader with onBeforeCompile, just before it writes the final colour.
 */
export const GHOST_RIM = /* glsl */ `
  // How edge-on this point is: 0 facing the camera, 1 at the silhouette.
  float oui3Rim = 1.0 - abs(dot(normalize(vViewPosition), normal));
  diffuseColor.a = mix(diffuseColor.a, min(1.0, diffuseColor.a * 4.0), pow(oui3Rim, 2.5));
`;

function addGhostRim(mat: THREE.Material): void {
  mat.onBeforeCompile = (shader) => {
    shader.fragmentShader = shader.fragmentShader.replace(
      "#include <opaque_fragment>",
      `${GHOST_RIM}\n#include <opaque_fragment>`,
    );
  };
  mat.customProgramCacheKey = () => "oui3-ghost-rim";
}
function ghostParams(color: string): THREE.MeshPhysicalMaterialParameters {
  return {
    color,
    metalness: 0,
    roughness: 0.35,
    transparent: true,
    opacity: 0.2,
    depthWrite: false,
    side: THREE.DoubleSide,
  };
}

const HEX_RE = /^#([0-9a-f]{3}|[0-9a-f]{6})$/;

/** Normalise `#rgb` / `#rrggbb` (any case) to lowercase `#rrggbb`, or null if invalid. */
function normalizeHex(raw: string): string | null {
  const hex = raw.trim().toLowerCase();
  const m = HEX_RE.exec(hex);
  if (!m) return null;
  const digits = m[1]!;
  if (digits.length === 6) return hex;
  return "#" + [...digits].map((d) => d + d).join("");
}

/**
 * Parse a material spec. Preset names are case- and whitespace-insensitive.
 * `paint:`, `glow:`, `wire:` and `ghost:` need a `#rgb` or `#rrggbb` colour. Anything else is
 * `null`.
 */
export function parseMaterial(spec: string): ParsedMaterial {
  const s = spec.trim().toLowerCase();
  if ((PRESET_NAMES as readonly string[]).includes(s)) return { kind: "preset", name: s };
  if (s === "ghost") return { kind: "ghost", color: GHOST_DEFAULT };
  const colon = s.indexOf(":");
  if (colon < 0) return null;
  const prefix = s.slice(0, colon).trim();
  if (prefix !== "paint" && prefix !== "glow" && prefix !== "wire" && prefix !== "ghost")
    return null;
  const color = normalizeHex(s.slice(colon + 1));
  if (!color) return null;
  return { kind: prefix, color };
}

/** Canonical cache key for a parsed spec, so `"ALU "` and `"alu"` share one material. */
function keyOf(parsed: NonNullable<ParsedMaterial>): string {
  return parsed.kind === "preset" ? parsed.name! : `${parsed.kind}:${parsed.color}`;
}

/** Build a brand-new material for a valid parsed spec. */
function build(parsed: NonNullable<ParsedMaterial>, key: string): THREE.MeshPhysicalMaterial {
  let mat: THREE.MeshPhysicalMaterial;
  switch (parsed.kind) {
    case "preset":
      mat = new THREE.MeshPhysicalMaterial(PRESETS[parsed.name as PresetName]);
      break;
    case "ghost":
      mat = new THREE.MeshPhysicalMaterial(ghostParams(parsed.color!));
      addGhostRim(mat);
      break;
    case "paint":
      // A painted, slightly glossy surface: mostly dielectric with a varnish layer.
      mat = new THREE.MeshPhysicalMaterial({
        color: parsed.color,
        metalness: 0.1,
        roughness: 0.38,
        clearcoat: 0.5,
      });
      break;
    case "glow":
      // Emissive surfaces emit their own light. `toneMapped: false` keeps the colour
      // saturated instead of letting tone mapping wash it toward white/grey.
      mat = new THREE.MeshPhysicalMaterial({
        color: parsed.color,
        emissive: parsed.color,
        emissiveIntensity: 1.5,
        toneMapped: false,
      });
      break;
    case "wire":
      // Wireframe draws only triangle edges: useful for cutaways and ghosted parts.
      mat = new THREE.MeshPhysicalMaterial({ color: parsed.color, wireframe: true });
      break;
  }
  mat.name = key;
  mat.userData.oui3Kind = parsed.kind;
  if (parsed.kind === "preset") mat.userData.oui3Preset = parsed.name;
  return mat;
}

/** A per-Figure store of shared materials. */
export interface MaterialCache {
  /** The shared material for `spec`; `plastic` when missing or invalid. */
  get(spec: string | undefined): THREE.Material;
  /** Dispose every material this cache created, and forget them. */
  disposeAll(): void;
}

export function createMaterialCache(): MaterialCache {
  const byKey = new Map<string, THREE.Material>();
  // Remembers bad strings we've already warned about, so a streaming model that repeats
  // `"titanium"` on every re-render produces one warning, not hundreds.
  const warned = new Set<string>();

  const getKey = (key: string, parsed: NonNullable<ParsedMaterial>): THREE.Material => {
    let mat = byKey.get(key);
    if (!mat) {
      mat = build(parsed, key);
      byKey.set(key, mat);
    }
    return mat;
  };
  const plastic = () => getKey("plastic", { kind: "preset", name: "plastic" });

  return {
    get(spec) {
      if (spec === undefined || spec.trim() === "") return plastic();
      const parsed = parseMaterial(spec);
      if (!parsed) {
        if (!warned.has(spec)) {
          warned.add(spec);
          console.warn(`[threejs-lang] Unknown material "${spec}", using plastic`);
        }
        return plastic();
      }
      return getKey(keyOf(parsed), parsed);
    },
    disposeAll() {
      for (const mat of byKey.values()) mat.dispose();
      byKey.clear();
    },
  };
}
