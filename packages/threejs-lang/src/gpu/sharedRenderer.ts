/**
 * The page-wide shared renderer: one canvas, one WebGL context, every Figure.
 *
 * Where it sits: each Figure (scene/Figure.ts) registers a ViewportEntry here: its DOM box,
 * scene and camera. On each frame the SharedRenderer measures every registered box and asks the
 * GpuBackend (gpu/backend.ts) to paint that scene into that box of one fixed, full-viewport
 * canvas. Every createRenderer() instance on the page uses the same SharedRenderer.
 *
 * Why only one WebGL context? Browsers cap live WebGL contexts at about 16 per page and silently
 * kill the oldest beyond that. A chat transcript can easily hold dozens of replies, each with a
 * Figure; with one context each, early Figures would go blank. One shared context, drawn into
 * per-Figure scissored viewports, stays well under the cap however many Figures exist.
 */
import type * as THREE from "three";
import { createWebGLBackend, type GpuBackend, type ViewportRect } from "./backend";

/** One Figure's registration: where it is on the page and what to draw there. */
export interface ViewportEntry {
  /** The DOM box the 3D appears in; measured every frame. */
  element: HTMLElement;
  scene: THREE.Scene;
  camera: THREE.Camera;
  /** Whether the box is on screen. An IntersectionObserver keeps this current where available. */
  visible: boolean;
  /**
   * Optional hook run right before this entry is drawn, with its final on-screen rect (for
   * example: update the camera aspect, render the CSS2D label layer).
   */
  beforeRender?(rect: ViewportRect): void;
}

export interface SharedRenderer {
  /** The shared canvas (already appended to document.body). */
  readonly canvas: HTMLCanvasElement;
  /** Start drawing an entry; returns the function that stops drawing it. */
  register(view: ViewportEntry): () => void;
  /** Ask for one frame. Many calls before the frame runs still produce one frame. */
  requestFrame(): void;
  /** Drop this holder's reference; the last release disposes the backend and canvas. */
  release(): void;
  /** The backend's shared environment map (see GpuBackend.environment), or null. */
  environment(): THREE.Texture | null;
}

/*
 * Reference counting.
 *
 * Nobody "owns" the shared renderer. Each createRenderer() calls acquireSharedRenderer() once
 * (count + 1) and release() once on dispose (count - 1). The first acquire builds it; when the
 * count returns to zero the WebGL context is freed and the canvas removed, and the next acquire
 * starts fresh.
 */
let shared: (SharedRenderer & { teardown(): void }) | null = null;
let refCount = 0;

/**
 * Get the page's shared renderer, creating it on first use. `gpu` lets a host (or a test) supply
 * its own backend; it is only used when the shared renderer is first created. `raf` is
 * requestAnimationFrame, replaceable in tests.
 */
export function acquireSharedRenderer(
  gpu?: GpuBackend,
  raf: (cb: FrameRequestCallback) => number = (cb) => requestAnimationFrame(cb),
): SharedRenderer {
  if (!shared) shared = createSharedRenderer(gpu ?? createWebGLBackend(), raf);
  refCount++;
  return shared;
}

/** Test helper: tear down the singleton regardless of its refcount. */
export function __resetSharedRendererForTests(): void {
  shared?.teardown();
  shared = null;
  refCount = 0;
}

interface Registered {
  entry: ViewportEntry;
  /** Nearest scrollable ancestor, found once at register; null means only the window scrolls. */
  clipParent: HTMLElement | null;
}

function createSharedRenderer(
  gpu: GpuBackend,
  raf: (cb: FrameRequestCallback) => number,
): SharedRenderer & { teardown(): void } {
  const entries: Registered[] = [];
  let framePending = false;
  let disposed = false;
  let lastSize = { w: -1, h: -1, dpr: -1 };
  let resizeObserver: ResizeObserver | null = null;
  let intersectionObserver: IntersectionObserver | null = null;

  document.body.appendChild(gpu.canvas);

  const requestFrame = () => {
    if (framePending || disposed) return;
    framePending = true;
    raf(drawFrame);
  };

  /*
   * Why redraw on scroll and resize?
   *
   * The canvas is position: fixed, so it does not move when the page scrolls, but the Figure
   * boxes do. The frame loop is idle when nothing animates, so without these listeners a
   * scroll would leave the 3D painted where the box used to be. Scroll is listened for in the
   * capture phase on window: scroll events do not bubble, but capture still sees scrolls of
   * nested containers (a chat panel, a sidebar).
   */
  const onMove = () => requestFrame();

  const attachListeners = () => {
    window.addEventListener("scroll", onMove, { capture: true, passive: true });
    window.addEventListener("resize", onMove);
    if (typeof ResizeObserver !== "undefined") resizeObserver = new ResizeObserver(onMove);
    if (typeof IntersectionObserver !== "undefined") {
      intersectionObserver = new IntersectionObserver((records) => {
        for (const record of records) {
          const reg = entries.find((r) => r.entry.element === record.target);
          if (reg) reg.entry.visible = record.isIntersecting;
        }
        requestFrame();
      });
    }
  };

  const detachListeners = () => {
    window.removeEventListener("scroll", onMove, { capture: true });
    window.removeEventListener("resize", onMove);
    resizeObserver?.disconnect();
    intersectionObserver?.disconnect();
    resizeObserver = null;
    intersectionObserver = null;
  };

  function drawFrame() {
    framePending = false;
    if (disposed) return;

    const w = window.innerWidth;
    const h = window.innerHeight;
    const dpr = window.devicePixelRatio || 1;
    if (w !== lastSize.w || h !== lastSize.h || dpr !== lastSize.dpr) {
      gpu.setSize(w, h, dpr);
      lastSize = { w, h, dpr };
    }
    gpu.clear();

    // Copy: a beforeRender hook could unregister an entry mid-loop.
    for (const { entry, clipParent } of [...entries]) {
      if (!entry.visible) continue;
      const full = toRect(entry.element.getBoundingClientRect());
      if (full.width <= 0 || full.height <= 0) continue;
      const clipped = clipParent
        ? intersect(full, toRect(clipParent.getBoundingClientRect()))
        : full;
      if (!clipped) continue;
      entry.beforeRender?.(full);
      gpu.renderViewport(entry.scene, entry.camera, clipped, full);
    }
  }

  const unregister = (reg: Registered) => {
    const i = entries.indexOf(reg);
    if (i === -1) return;
    entries.splice(i, 1);
    resizeObserver?.unobserve(reg.entry.element);
    intersectionObserver?.unobserve(reg.entry.element);
    if (entries.length === 0) detachListeners();
    // Repaint so the removed Figure's last picture is cleared from the canvas.
    requestFrame();
  };

  const teardown = () => {
    if (disposed) return;
    disposed = true;
    entries.length = 0;
    detachListeners();
    gpu.dispose();
    gpu.canvas.remove();
  };

  const self: SharedRenderer & { teardown(): void } = {
    canvas: gpu.canvas,
    requestFrame,
    environment: () => (disposed ? null : (gpu.environment?.() ?? null)),
    register(entry) {
      if (disposed) return () => {};
      const reg: Registered = { entry, clipParent: findScrollParent(entry.element) };
      if (entries.length === 0) attachListeners();
      entries.push(reg);
      resizeObserver?.observe(entry.element);
      intersectionObserver?.observe(entry.element);
      requestFrame();
      return () => unregister(reg);
    },
    release() {
      // A stale handle (from before a reset or a full release) must not touch the new instance.
      if (shared !== self || refCount <= 0) return;
      refCount--;
      if (refCount === 0) {
        teardown();
        shared = null;
      }
    },
    teardown,
  };
  return self;
}

/*
 * Clipping to the scroll parent.
 *
 * A Figure inside a scrolling panel can be half scrolled out of it. The DOM hides that half
 * (overflow clips it), but our canvas sits above the page and knows nothing about the panel, so
 * it would paint the 3D right over the panel's edge. We therefore intersect the Figure's box
 * with its nearest scrollable ancestor's box and paint only the overlap (the scissor), while
 * keeping the full box as the viewport so the picture is not squashed.
 */
function findScrollParent(element: HTMLElement): HTMLElement | null {
  const clips = /^(auto|scroll|hidden|overlay)$/;
  for (let el = element.parentElement; el; el = el.parentElement) {
    if (el === document.body || el === document.documentElement) return null;
    const style = getComputedStyle(el);
    if (clips.test(style.overflow) || clips.test(style.overflowX) || clips.test(style.overflowY)) {
      return el;
    }
  }
  return null;
}

function toRect(r: DOMRect): ViewportRect {
  return { x: r.left, y: r.top, width: r.width, height: r.height };
}

/** The overlap of two rects, or null when they do not overlap. */
function intersect(a: ViewportRect, b: ViewportRect): ViewportRect | null {
  const x = Math.max(a.x, b.x);
  const y = Math.max(a.y, b.y);
  const right = Math.min(a.x + a.width, b.x + b.width);
  const bottom = Math.min(a.y + a.height, b.y + b.height);
  if (right <= x || bottom <= y) return null;
  return { x, y, width: right - x, height: bottom - y };
}
