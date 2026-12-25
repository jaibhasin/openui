// Shared test helpers (not a test file itself).

/** A fake requestAnimationFrame: callbacks queue until `step()` runs them. */
export function fakeRaf() {
  const queue: FrameRequestCallback[] = [];
  let now = 0;
  const raf = (cb: FrameRequestCallback) => (queue.push(cb), queue.length);
  return {
    raf,
    pending: () => queue.length,
    /** Run the queued frame callbacks `ms` after the previous step. */
    step(ms = 16) {
      now += ms;
      const run = queue.splice(0);
      for (const cb of run) cb(now);
    },
    /** Step until nothing is queued (at most `max` frames). */
    flush(ms = 16, max = 1000) {
      for (let i = 0; i < max && queue.length; i++) this.step(ms);
    },
  };
}

/** Make `matchMedia("(prefers-reduced-motion: reduce)")` answer `reduce`. */
export function stubReducedMotion(reduce: boolean) {
  window.matchMedia = ((query: string) => ({
    matches: reduce && query.includes("reduce"),
    media: query,
    addEventListener() {},
    removeEventListener() {},
  })) as unknown as typeof window.matchMedia;
}

// ─── A harness that mounts programs and captures each Figure's scene ───

import * as THREE from "three";
import { vi } from "vitest";
import { createRenderer, type ThreeRendererOptions } from "../createRenderer";
import { createNoopBackend } from "../gpu/backend";
import {
  __resetSharedRendererForTests,
  acquireSharedRenderer,
  type ViewportEntry,
} from "../gpu/sharedRenderer";

export interface Harness {
  container: HTMLElement;
  renderer: ReturnType<typeof createRenderer>;
  /** Registered Figure viewports, in registration order. */
  entries: ViewportEntry[];
  /** The parts root (Group "figure-root") of the nth Figure. */
  figureRoot(n?: number): THREE.Group;
  /** Every non-outline mesh under the nth Figure's root. */
  meshes(n?: number): THREE.Mesh[];
  update(text: string, streaming?: boolean): void;
  /** Run queued microtasks (re-frames, store re-renders). */
  settle(): Promise<void>;
  /** Draw one frame of every Figure as the shared renderer would, at `width`×`height`. */
  frame(width?: number, height?: number): void;
  dispose(): void;
}

export function mount(
  library: ThreeRendererOptions["library"],
  options: Partial<ThreeRendererOptions> = {},
): Harness {
  __resetSharedRendererForTests();
  const container = document.createElement("div");
  document.body.appendChild(container);
  const gpu = createNoopBackend();
  const entries: ViewportEntry[] = [];
  const renderer = createRenderer(container, { library, gpu, fontUrl: null, ...options });
  // The renderer starts it with its first Figure. Tests watch it from the beginning.
  const shared = acquireSharedRenderer(gpu);
  const register = shared.register.bind(shared);
  vi.spyOn(shared, "register").mockImplementation((entry) => {
    entries.push(entry);
    return register(entry);
  });
  const figureRoot = (n = 0) => entries[n]!.scene.getObjectByName("figure-root") as THREE.Group;
  return {
    container,
    renderer,
    entries,
    figureRoot,
    meshes(n = 0) {
      const out: THREE.Mesh[] = [];
      figureRoot(n).traverse((o) => {
        if ((o as THREE.Mesh).isMesh && !o.userData.oui3Outline) out.push(o as THREE.Mesh);
      });
      return out;
    },
    update: (text, streaming = false) => renderer.update(text, streaming),
    frame(width = 400, height = 300) {
      for (const entry of entries) entry.beforeRender?.({ x: 0, y: 0, width, height });
    },
    async settle() {
      for (let i = 0; i < 5; i++) await Promise.resolve();
    },
    dispose() {
      renderer.dispose();
      shared.release();
      container.remove();
      __resetSharedRendererForTests();
    },
  };
}

/** Feed `text` in `n` roughly equal streaming chunks, then once with isStreaming=false. */
export function stream(h: Harness, text: string, n = 3): void {
  const size = Math.ceil(text.length / n);
  for (let i = 1; i <= n; i++) h.update(text.slice(0, i * size), true);
  h.update(text, false);
}

// ─── A probe part that records the context it was created with ───

import { z } from "zod/v4";
import { defineComponent } from "../library";
import type { RenderContext } from "../reconciler/context";

export const probed: { ctx: RenderContext | null } = { ctx: null };
export const Probe = defineComponent({
  name: "Probe",
  props: z.object({}),
  description: "test probe",
  component: {
    kind: "object3d",
    create(ctx) {
      probed.ctx = ctx;
      return new THREE.Group();
    },
    update() {},
    dispose() {},
  },
});
