/**
 * geometryCache.ts: shares identical geometries between parts.
 *
 * Where it sits: each Figure owns one GeometryCache and exposes it as `ctx.geometries`.
 * A part builds a key from its shape and dimensions (e.g. `"box:1,1,1:bevel0"`) and asks
 * `ctx.geometries.get(key, () => new THREE.BoxGeometry(1, 1, 1))`. When the part is disposed
 * it calls `ctx.geometries.release(key)`.
 *
 * ── Why share geometry ───────────────────────────────────────────────────────────────────
 * A BufferGeometry's vertex data lives in GPU buffers. `Repeat(… 64 bolts …)` should upload
 * one bolt's vertices once and draw it 64 times, not upload 64 copies. Meshes only reference
 * a geometry, so many meshes can safely point at the same one.
 *
 * ── Ref counting ─────────────────────────────────────────────────────────────────────────
 * Because a geometry is shared, no single part may dispose it: others may still be drawing
 * it. Instead we count holders. Every `get` adds one to the key's count, every `release`
 * subtracts one, and only when the count reaches zero (the last holder let go) do we free
 * the GPU memory with `geometry.dispose()` and forget the key.
 *
 * Cached geometries must not be mutated by a single part (e.g. translated or scaled in place);
 * transform the mesh instead.
 */
import * as THREE from "three";

export interface GeometryCache {
  /** The shared geometry for `key`, creating it with `make` on first use. Adds one holder. */
  get<T extends THREE.BufferGeometry>(key: string, make: () => T): T;
  /** Drop one holder of `key`; disposes the geometry when none remain. Unknown key: no-op. */
  release(key: string): void;
  /** Dispose every cached geometry regardless of holders, and forget them. */
  disposeAll(): void;
  /** Test hook: current holder count for `key` (0 when not cached). */
  count(key: string): number;
}

export function createGeometryCache(): GeometryCache {
  const entries = new Map<string, { geometry: THREE.BufferGeometry; refs: number }>();

  return {
    get<T extends THREE.BufferGeometry>(key: string, make: () => T): T {
      let entry = entries.get(key);
      if (!entry) {
        entry = { geometry: make(), refs: 0 };
        entries.set(key, entry);
      }
      entry.refs++;
      return entry.geometry as T;
    },
    release(key) {
      const entry = entries.get(key);
      if (!entry) return;
      entry.refs--;
      if (entry.refs <= 0) {
        entry.geometry.dispose();
        entries.delete(key);
      }
    },
    disposeAll() {
      for (const entry of entries.values()) entry.geometry.dispose();
      entries.clear();
    },
    count(key) {
      return entries.get(key)?.refs ?? 0;
    },
  };
}
